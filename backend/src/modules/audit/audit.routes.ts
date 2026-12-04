import { Router } from 'express';
import { withTenantTx } from '../../db/pool.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import { scopeFor, type AuthedRequest } from '../../security/rbac.js';

export const auditRouter = Router();
auditRouter.use(authenticate as never);

auditRouter.get('/', requirePermission('audit:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const limit = Math.min(Number(req.query.limit ?? 50) || 50, 200);
    const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);

    const data = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        `SELECT l.id, l.tenant_id, l.actor_user_id, u.email AS actor_email, l.actor_role,
                l.action, l.resource_type, l.resource_id, l.request_id, l.metadata, l.created_at
         FROM audit_logs l
         LEFT JOIN users u ON u.id = l.actor_user_id
         WHERE l.tenant_id = $1
         ORDER BY l.created_at DESC
         LIMIT $2 OFFSET $3`,
        [auth.tenantId, limit, offset]
      );
      const countRes = await db.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM audit_logs WHERE tenant_id = $1',
        [auth.tenantId]
      );
      return { logs: r.rows, total: Number(countRes.rows[0]?.count ?? 0) };
    });

    res.json({ logs: data.logs, total: data.total, limit, offset });
  } catch (err) {
    next(err);
  }
});
