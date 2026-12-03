import { Router } from 'express';
import { ensureDbReady, rawQuery } from '../../db/pool.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import type { AuthedRequest } from '../../security/rbac.js';

export const auditRouter = Router();
auditRouter.use(authenticate as never);

auditRouter.get('/', requirePermission('audit:read') as never, async (req, res, next) => {
  try {
    await ensureDbReady();
    const auth = (req as AuthedRequest).auth!;
    const limit = Math.min(Number(req.query.limit ?? 50) || 50, 200);
    const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);

    const r = await rawQuery(
      `SELECT l.id, l.tenant_id, l.actor_user_id, u.email AS actor_email, l.actor_role,
              l.action, l.resource_type, l.resource_id, l.request_id, l.metadata, l.created_at
       FROM audit_logs l
       LEFT JOIN users u ON u.id = l.actor_user_id
       WHERE l.tenant_id = $1
       ORDER BY l.created_at DESC
       LIMIT $2 OFFSET $3`,
      [auth.tenantId, limit, offset]
    );
    const countRes = await rawQuery<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM audit_logs WHERE tenant_id = $1',
      [auth.tenantId]
    );

    res.json({ logs: r.rows, total: Number(countRes.rows[0]?.count ?? 0), limit, offset });
  } catch (err) {
    next(err);
  }
});
