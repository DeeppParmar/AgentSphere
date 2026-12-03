import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../db/pool.js';
import { recordAudit } from '../../security/audit.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import { scopeFor, type AuthedRequest } from '../../security/rbac.js';
import { AppError } from '../../utils/errors.js';

export const promptsRouter = Router();
promptsRouter.use(authenticate as never);

promptsRouter.get('/agent/:agentId', requirePermission('agents:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const rows = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        `SELECT * FROM prompt_versions
         WHERE tenant_id = $1 AND agent_id = $2
         ORDER BY version_number DESC`,
        [auth.tenantId, req.params.agentId]
      );
      return r.rows;
    });
    res.json({ prompts: rows });
  } catch (err) {
    next(err);
  }
});

promptsRouter.post('/agent/:agentId', requirePermission('prompts:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({
      title: z.string().min(2).max(120),
      systemPrompt: z.string().min(5).max(8000),
      changeSummary: z.string().max(300).default(''),
      behaviorBreaking: z.boolean().default(false),
      releaseTag: z.string().max(40).optional(),
      activateNow: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid prompt.');

    const created = await withTenantTx(scopeFor(auth), async (db) => {
      const ag = await db.query('SELECT id FROM agents WHERE tenant_id = $1 AND id = $2', [auth.tenantId, req.params.agentId]);
      if (!ag.rows[0]) throw new AppError(404, 'AGENT_NOT_FOUND', 'Agent not found.');

      const maxRes = await db.query<{ max_ver: number }>(
        'SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM prompt_versions WHERE tenant_id = $1 AND agent_id = $2',
        [auth.tenantId, req.params.agentId]
      );
      const nextVer = Number(maxRes.rows[0]?.max_ver ?? 0) + 1;
      const d = parsed.data;
      const status = d.activateNow ? 'active' : 'draft';

      if (d.activateNow) {
        await db.query(
          `UPDATE prompt_versions SET status = 'archived'
           WHERE tenant_id = $1 AND agent_id = $2 AND status = 'active'`,
          [auth.tenantId, req.params.agentId]
        );
      }

      const ins = await db.query<{ id: string }>(
        `INSERT INTO prompt_versions (tenant_id, agent_id, version_number, title, system_prompt, change_summary, behavior_breaking, status, release_tag, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          auth.tenantId,
          req.params.agentId,
          nextVer,
          d.title,
          d.systemPrompt,
          d.changeSummary,
          d.behaviorBreaking,
          status,
          d.releaseTag ?? `v1.${nextVer}.0`,
          auth.userId,
        ]
      );

      if (d.activateNow) {
        await db.query('UPDATE agents SET active_prompt_id = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2', [
          auth.tenantId,
          req.params.agentId,
          ins.rows[0].id,
        ]);
      }

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: d.activateNow ? 'prompt_version.created_and_activated' : 'prompt_version.created',
        resourceType: 'prompt_version',
        resourceId: ins.rows[0].id,
        requestId: (req as AuthedRequest).requestId,
        metadata: { versionNumber: nextVer, behaviorBreaking: d.behaviorBreaking },
      });

      return ins.rows[0];
    });

    res.status(201).json({ prompt: created });
  } catch (err) {
    next(err);
  }
});

promptsRouter.post('/agent/:agentId/:promptId/activate', requirePermission('prompts:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const activated = await withTenantTx(scopeFor(auth), async (db) => {
      const target = await db.query<{ id: string; version_number: number }>(
        'SELECT id, version_number FROM prompt_versions WHERE tenant_id = $1 AND agent_id = $2 AND id = $3',
        [auth.tenantId, req.params.agentId, req.params.promptId]
      );
      if (!target.rows[0]) throw new AppError(404, 'PROMPT_NOT_FOUND', 'Prompt version not found.');

      await db.query(
        `UPDATE prompt_versions SET status = 'archived'
         WHERE tenant_id = $1 AND agent_id = $2 AND status = 'active'`,
        [auth.tenantId, req.params.agentId]
      );
      const upd = await db.query(
        `UPDATE prompt_versions SET status = 'active', reviewed_by = COALESCE(reviewed_by, $4)
         WHERE tenant_id = $1 AND agent_id = $2 AND id = $3
         RETURNING *`,
        [auth.tenantId, req.params.agentId, req.params.promptId, auth.userId]
      );
      await db.query('UPDATE agents SET active_prompt_id = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2', [
        auth.tenantId,
        req.params.agentId,
        req.params.promptId,
      ]);

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'prompt_version.activated',
        resourceType: 'prompt_version',
        resourceId: req.params.promptId,
        requestId: (req as AuthedRequest).requestId,
        metadata: { versionNumber: target.rows[0].version_number },
      });

      return upd.rows[0];
    });

    res.json({ prompt: activated });
  } catch (err) {
    next(err);
  }
});

promptsRouter.get('/agent/:agentId/diff', requirePermission('agents:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const fromId = String(req.query.fromId ?? '');
    const toId = String(req.query.toId ?? '');
    if (!fromId || !toId) throw new AppError(400, 'VALIDATION_ERROR', 'Provide fromId and toId query parameters.');

    const diffData = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query<{ id: string; version_number: number; title: string; system_prompt: string }>(
        `SELECT id, version_number, title, system_prompt
         FROM prompt_versions
         WHERE tenant_id = $1 AND agent_id = $2 AND id IN ($3, $4)`,
        [auth.tenantId, req.params.agentId, fromId, toId]
      );
      const fromRow = r.rows.find((x) => x.id === fromId);
      const toRow = r.rows.find((x) => x.id === toId);
      if (!fromRow || !toRow) throw new AppError(404, 'PROMPT_NOT_FOUND', 'One or both prompt versions were not found.');

      const fromLines = fromRow.system_prompt.split('\n');
      const toLines = toRow.system_prompt.split('\n');
      const lines = [
        ...fromLines.filter((l) => !toLines.includes(l)).map((text) => ({ type: 'removed', text })),
        ...toLines.map((text) => ({
          type: fromLines.includes(text) ? 'unchanged' : 'added',
          text,
        })),
      ];
      return { from: fromRow, to: toRow, lines };
    });

    res.json(diffData);
  } catch (err) {
    next(err);
  }
});
