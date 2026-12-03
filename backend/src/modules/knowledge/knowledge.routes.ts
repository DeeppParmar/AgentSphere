import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../db/pool.js';
import { checkOrStoreIdempotency } from '../../middleware/idempotency.js';
import { recordAudit } from '../../security/audit.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import { scopeFor, type AuthedRequest } from '../../security/rbac.js';
import { AppError } from '../../utils/errors.js';
import { pyExtractAndChunk, pyRetrieveSearch } from '../pyClient.js';

export const knowledgeRouter = Router();
knowledgeRouter.use(authenticate as never);

knowledgeRouter.get('/documents', requirePermission('agents:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const limit = Math.min(Number(req.query.limit ?? 20) || 20, 100);
    const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);

    const data = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        `SELECT id, tenant_id, title, filename, mime_type, size_bytes, content_sha256, metadata, status, chunk_count, error_message, last_indexed_at, created_at
         FROM documents
         WHERE tenant_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [auth.tenantId, limit, offset]
      );
      const c = await db.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM documents WHERE tenant_id = $1', [
        auth.tenantId,
      ]);
      return { documents: r.rows, total: Number(c.rows[0]?.count ?? 0) };
    });

    res.json({ ...data, limit, offset });
  } catch (err) {
    next(err);
  }
});

knowledgeRouter.get('/documents/:id/chunks', requirePermission('agents:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const chunks = await withTenantTx(scopeFor(auth), async (db) => {
      const doc = await db.query('SELECT id, title, status FROM documents WHERE tenant_id = $1 AND id = $2', [
        auth.tenantId,
        req.params.id,
      ]);
      if (!doc.rows[0]) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
      const r = await db.query(
        `SELECT id, chunk_index, content, token_count, metadata, created_at
         FROM document_chunks
         WHERE tenant_id = $1 AND document_id = $2
         ORDER BY chunk_index ASC`,
        [auth.tenantId, req.params.id]
      );
      return { document: doc.rows[0], chunks: r.rows };
    });
    res.json(chunks);
  } catch (err) {
    next(err);
  }
});

const uploadSchema = z.object({
  title: z.string().min(2).max(150),
  filename: z.string().min(1).max(200),
  mimeType: z.enum(['text/plain', 'text/markdown', 'text/csv', 'application/json', 'application/pdf']),
  content: z.string().min(5).max(5_000_000),
  chunkSize: z.number().int().min(100).max(4000).default(400),
  chunkOverlap: z.number().int().min(0).max(1000).default(60),
  metadata: z.record(z.unknown()).default({}),
});

knowledgeRouter.post('/documents', requirePermission('knowledge:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const parsed = uploadSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid document.');

    const d = parsed.data;
    if (d.chunkOverlap >= d.chunkSize) {
      throw new AppError(400, 'VALIDATION_ERROR', 'chunkOverlap must be smaller than chunkSize.');
    }

    const chunked = await pyExtractAndChunk({
      filename: d.filename,
      mime_type: d.mimeType,
      raw_content: d.content,
      chunk_size: d.chunkSize,
      chunk_overlap: d.chunkOverlap,
      metadata: d.metadata,
    });

    const idemKey = req.header('idempotency-key');
    const result = await withTenantTx(scopeFor(auth), async (db) => {
      return checkOrStoreIdempotency(db, auth.tenantId, idemKey, req.method, req.originalUrl, parsed.data, async () => {
        const docRes = await db.query<{ id: string }>(
          `INSERT INTO documents (tenant_id, title, filename, mime_type, size_bytes, content_sha256, raw_text, metadata, status, chunk_count, last_indexed_at, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'indexed', $9, NOW(), $10)
           RETURNING id, tenant_id, title, filename, mime_type, size_bytes, content_sha256, status, chunk_count, last_indexed_at, created_at`,
          [
            auth.tenantId,
            d.title,
            d.filename,
            d.mimeType,
            Buffer.byteLength(d.content, 'utf8'),
            chunked.content_sha256,
            d.content,
            JSON.stringify(d.metadata),
            chunked.chunk_count,
            auth.userId,
          ]
        );
        const doc = docRes.rows[0];

        for (const ch of chunked.chunks) {
          await db.query(
            `INSERT INTO document_chunks (tenant_id, document_id, chunk_index, content, token_count, metadata, embedding)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
            [auth.tenantId, doc.id, ch.chunk_index, ch.content, ch.token_count, JSON.stringify(ch.metadata), ch.embedding]
          );
        }

        await recordAudit(db, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.role,
          action: 'document.ingested',
          resourceType: 'document',
          resourceId: doc.id,
          requestId: (req as AuthedRequest).requestId,
          metadata: { filename: d.filename, chunkCount: chunked.chunk_count },
        });

        return { status: 201, payload: { document: doc } };
      });
    });

    res.status(result.status).json(result.payload);
  } catch (err) {
    next(err);
  }
});

knowledgeRouter.post('/documents/:id/reindex', requirePermission('knowledge:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const docRow = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query<{
        id: string;
        filename: string;
        mime_type: string;
        raw_text: string;
        metadata: Record<string, unknown>;
      }>('SELECT id, filename, mime_type, raw_text, metadata FROM documents WHERE tenant_id = $1 AND id = $2', [
        auth.tenantId,
        req.params.id,
      ]);
      if (!r.rows[0]) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
      return r.rows[0];
    });

    const chunkSize = Number(req.body?.chunkSize ?? 400);
    const chunkOverlap = Number(req.body?.chunkOverlap ?? 60);
    const chunked = await pyExtractAndChunk({
      filename: docRow.filename,
      mime_type: docRow.mime_type,
      raw_content: docRow.raw_text,
      chunk_size: chunkSize,
      chunk_overlap: chunkOverlap,
      metadata: docRow.metadata,
    });

    const updated = await withTenantTx(scopeFor(auth), async (db) => {
      await db.query('DELETE FROM document_chunks WHERE tenant_id = $1 AND document_id = $2', [
        auth.tenantId,
        docRow.id,
      ]);
      for (const ch of chunked.chunks) {
        await db.query(
          `INSERT INTO document_chunks (tenant_id, document_id, chunk_index, content, token_count, metadata, embedding)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
          [auth.tenantId, docRow.id, ch.chunk_index, ch.content, ch.token_count, JSON.stringify(ch.metadata), ch.embedding]
        );
      }
      const r = await db.query(
        `UPDATE documents
         SET content_sha256 = $3, chunk_count = $4, status = 'indexed', last_indexed_at = NOW(), updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2
         RETURNING id, title, filename, status, chunk_count, content_sha256, last_indexed_at`,
        [auth.tenantId, docRow.id, chunked.content_sha256, chunked.chunk_count]
      );
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'document.reindexed',
        resourceType: 'document',
        resourceId: docRow.id,
        requestId: (req as AuthedRequest).requestId,
        metadata: { chunkCount: chunked.chunk_count },
      });
      return r.rows[0];
    });

    res.json({ document: updated });
  } catch (err) {
    next(err);
  }
});

knowledgeRouter.post('/retrieve', requirePermission('agents:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({
      query: z.string().min(1).max(1000),
      topK: z.number().int().min(1).max(15).default(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Provide a search query.');

    const candidates = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query<{
        id: string;
        document_id: string;
        document_title: string;
        content: string;
        embedding: number[];
      }>(
        `SELECT c.id, c.document_id, d.title AS document_title, c.content, c.embedding
         FROM document_chunks c
         JOIN documents d ON d.id = c.document_id AND d.tenant_id = c.tenant_id
         WHERE c.tenant_id = $1 AND d.status = 'indexed'
         LIMIT 500`,
        [auth.tenantId]
      );
      return r.rows;
    });

    const matches = await pyRetrieveSearch({
      query: parsed.data.query,
      top_k: parsed.data.topK,
      candidates,
    });

    res.json({ query: parsed.data.query, tenantId: auth.tenantId, matches });
  } catch (err) {
    next(err);
  }
});
