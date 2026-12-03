import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../db/pool.js';
import { recordAudit } from '../../security/audit.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import { scopeFor, type AuthedRequest } from '../../security/rbac.js';
import { isSafeExternalWebhookUrl } from '../../security/safeguards.js';
import { AppError } from '../../utils/errors.js';

export const toolsRouter = Router();
toolsRouter.use(authenticate as never);

toolsRouter.get('/', requirePermission('agents:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const rows = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        'SELECT * FROM tools WHERE tenant_id = $1 ORDER BY is_active DESC, name ASC',
        [auth.tenantId]
      );
      return r.rows;
    });
    res.json({ tools: rows });
  } catch (err) {
    next(err);
  }
});

const toolSchema = z.object({
  name: z.string().min(2).max(80).regex(/^[a-z0-9_]+$/),
  description: z.string().min(3).max(300),
  category: z.enum(['retrieval', 'http_webhook', 'compute', 'mock_crm']),
  riskLevel: z.enum(['read', 'write']).default('read'),
  requiresApproval: z.boolean().default(false),
  endpointUrl: z.string().url().nullable().optional(),
  inputSchema: z.record(z.unknown()).default({ type: 'object', properties: {} }),
  outputSchema: z.record(z.unknown()).default({ type: 'object', properties: {} }),
  idempotent: z.boolean().default(true),
});

toolsRouter.post('/', requirePermission('tools:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const parsed = toolSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid tool.');

    const d = parsed.data;
    if (d.category === 'http_webhook') {
      if (!d.endpointUrl || !isSafeExternalWebhookUrl(d.endpointUrl)) {
        throw new AppError(
          400,
          'UNSAFE_ENDPOINT',
          'Webhook URL must use HTTPS/HTTP and cannot target loopback or private network addresses.'
        );
      }
    }

    const created = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO tools (tenant_id, name, description, category, risk_level, requires_approval, endpoint_url, input_schema, output_schema, idempotent)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)
         RETURNING *`,
        [
          auth.tenantId,
          d.name,
          d.description,
          d.category,
          d.riskLevel,
          d.requiresApproval,
          d.endpointUrl ?? null,
          JSON.stringify(d.inputSchema),
          JSON.stringify(d.outputSchema),
          d.idempotent,
        ]
      );
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'tool.registered',
        resourceType: 'tool',
        resourceId: r.rows[0].id,
        requestId: (req as AuthedRequest).requestId,
        metadata: { name: d.name, riskLevel: d.riskLevel, requiresApproval: d.requiresApproval },
      });
      return r.rows[0];
    });

    res.status(201).json({ tool: created });
  } catch (err) {
    next(err);
  }
});

toolsRouter.patch('/:id', requirePermission('tools:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({
      description: z.string().min(3).max(300).optional(),
      riskLevel: z.enum(['read', 'write']).optional(),
      requiresApproval: z.boolean().optional(),
      isActive: z.boolean().optional(),
      inputSchema: z.record(z.unknown()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid tool update.');

    const updated = await withTenantTx(scopeFor(auth), async (db) => {
      const d = parsed.data;
      const r = await db.query(
        `UPDATE tools
         SET description = COALESCE($3, description),
             risk_level = COALESCE($4, risk_level),
             requires_approval = COALESCE($5, requires_approval),
             is_active = COALESCE($6, is_active),
             input_schema = COALESCE($7::jsonb, input_schema),
             version = version + 1,
             updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2
         RETURNING *`,
        [
          auth.tenantId,
          req.params.id,
          d.description ?? null,
          d.riskLevel ?? null,
          d.requiresApproval ?? null,
          d.isActive ?? null,
          d.inputSchema ? JSON.stringify(d.inputSchema) : null,
        ]
      );
      if (!r.rows[0]) throw new AppError(404, 'TOOL_NOT_FOUND', 'Tool not found.');
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'tool.updated',
        resourceType: 'tool',
        resourceId: req.params.id,
        requestId: (req as AuthedRequest).requestId,
        metadata: d,
      });
      return r.rows[0];
    });

    res.json({ tool: updated });
  } catch (err) {
    next(err);
  }
});
