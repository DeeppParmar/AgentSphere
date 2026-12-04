import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { ensureDbReady, rawQuery, withTenantTx } from '../../db/pool.js';
import { recordAudit } from '../../security/audit.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import {
  ALLOWED_API_KEY_SCOPES,
  ROLE_DEFINITIONS,
  ROLE_RANK,
  scopeFor,
  type AuthedRequest,
  type UserRole,
} from '../../security/rbac.js';
import { hashPassword, sha256Hex } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';

export const tenantsRouter = Router();
tenantsRouter.use(authenticate as never);

tenantsRouter.get('/current', async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const tenant = await withTenantTx(scopeFor(auth), async (db) => {
      const result = await db.query(
        `SELECT id, slug, name, plan, status, daily_token_limit, monthly_token_limit, monthly_budget_cents, max_concurrent_runs, created_at
         FROM tenants WHERE id = $1`,
        [auth.tenantId]
      );
      return result.rows[0] ?? null;
    });
    if (!tenant) throw new AppError(404, 'TENANT_NOT_FOUND', 'Organization not found.');
    res.json({ tenant });
  } catch (err) {
    next(err);
  }
});

tenantsRouter.get('/roles-matrix', requirePermission('members:read') as never, (_req, res) => {
  res.json({ roles: ROLE_DEFINITIONS, allowedApiKeyScopes: ALLOWED_API_KEY_SCOPES });
});

const updateTenantSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  dailyTokenLimit: z.number().int().min(1000).max(50_000_000).optional(),
  monthlyTokenLimit: z.number().int().min(10000).max(500_000_000).optional(),
  monthlyBudgetCents: z.number().int().min(100).max(10_000_000).optional(),
  maxConcurrentRuns: z.number().int().min(1).max(100).optional(),
});

tenantsRouter.patch('/current', requirePermission('billing:manage') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const parsed = updateTenantSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid input.');

    const updated = await withTenantTx(scopeFor(auth), async (db) => {
      const d = parsed.data;
      const r = await db.query(
        `UPDATE tenants
         SET name = COALESCE($2, name),
             daily_token_limit = COALESCE($3, daily_token_limit),
             monthly_token_limit = COALESCE($4, monthly_token_limit),
             monthly_budget_cents = COALESCE($5, monthly_budget_cents),
             max_concurrent_runs = COALESCE($6, max_concurrent_runs),
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, slug, name, plan, status, daily_token_limit, monthly_token_limit, monthly_budget_cents, max_concurrent_runs`,
        [auth.tenantId, d.name ?? null, d.dailyTokenLimit ?? null, d.monthlyTokenLimit ?? null, d.monthlyBudgetCents ?? null, d.maxConcurrentRuns ?? null]
      );
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'tenant.limits_updated',
        resourceType: 'tenant',
        resourceId: auth.tenantId,
        requestId: (req as AuthedRequest).requestId,
        metadata: d,
      });
      return r.rows[0];
    });
    res.json({ tenant: updated });
  } catch (err) {
    next(err);
  }
});

// Platform administrator cross-tenant endpoints
tenantsRouter.get('/', requirePermission('tenants:manage') as never, async (_req, res, next) => {
  try {
    await ensureDbReady();
    const r = await rawQuery(
      `SELECT id, slug, name, plan, status, daily_token_limit, monthly_token_limit, monthly_budget_cents, max_concurrent_runs, created_at
       FROM tenants ORDER BY created_at ASC`
    );
    res.json({ tenants: r.rows });
  } catch (err) {
    next(err);
  }
});

tenantsRouter.post('/', requirePermission('tenants:manage') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({
      name: z.string().min(2).max(120),
      slug: z.string().min(2).max(60).regex(/^[a-z0-9-]+$/),
      plan: z.enum(['starter', 'growth', 'enterprise']).default('growth'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid tenant.');

    const created = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO tenants (slug, name, plan) VALUES ($1, $2, $3)
         RETURNING id, slug, name, plan, status, daily_token_limit, monthly_token_limit, monthly_budget_cents, max_concurrent_runs`,
        [parsed.data.slug, parsed.data.name, parsed.data.plan]
      );
      await recordAudit(db, {
        tenantId: r.rows[0].id,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'tenant.created',
        resourceType: 'tenant',
        resourceId: r.rows[0].id,
        requestId: (req as AuthedRequest).requestId,
        metadata: parsed.data,
      });
      return r.rows[0];
    });
    res.status(201).json({ tenant: created });
  } catch (err) {
    next(err);
  }
});

tenantsRouter.patch('/:id/status', requirePermission('tenants:manage') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({ status: z.enum(['active', 'suspended']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid status.');

    const updated = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        'UPDATE tenants SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING id, slug, name, status',
        [req.params.id, parsed.data.status]
      );
      if (!r.rows[0]) throw new AppError(404, 'TENANT_NOT_FOUND', 'Organization not found.');
      await recordAudit(db, {
        tenantId: req.params.id,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'tenant.status_changed',
        resourceType: 'tenant',
        resourceId: req.params.id,
        requestId: (req as AuthedRequest).requestId,
        metadata: parsed.data,
      });
      return r.rows[0];
    });
    res.json({ tenant: updated });
  } catch (err) {
    next(err);
  }
});

// Member & role management (strictly scoped, no silent override or self-promotion)
tenantsRouter.get('/members', requirePermission('members:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const rows = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        `SELECT u.id, u.email, u.full_name, m.role, m.created_at
         FROM tenant_memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.tenant_id = $1
         ORDER BY m.created_at ASC`,
        [auth.tenantId]
      );
      return r.rows;
    });
    res.json({ members: rows });
  } catch (err) {
    next(err);
  }
});

tenantsRouter.post('/members', requirePermission('members:manage') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({
      email: z.string().email(),
      fullName: z.string().min(2).max(100),
      role: z.enum(['organization_owner', 'ai_builder', 'workflow_operator', 'auditor']),
      password: z.string().min(8).default('DemoPass123!'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid member.');

    const member = await withTenantTx(scopeFor(auth), async (db) => {
      const existing = await db.query<{ id: string; is_platform_admin: boolean }>(
        'SELECT id, is_platform_admin FROM users WHERE LOWER(email) = LOWER($1)',
        [parsed.data.email]
      );
      let userId = existing.rows[0]?.id;
      if (userId) {
        if (existing.rows[0].is_platform_admin && auth.role !== 'platform_admin') {
          throw new AppError(403, 'PROTECTED_ACCOUNT', 'Platform administrator accounts cannot be modified at the organization level.');
        }
        const inThisTenant = await db.query<{ role: string }>(
          'SELECT role FROM tenant_memberships WHERE tenant_id = $1 AND user_id = $2',
          [auth.tenantId, userId]
        );
        if (inThisTenant.rows[0]) {
          throw new AppError(409, 'MEMBER_ALREADY_EXISTS', 'This user is already in your organization. Change their role from the member list instead.');
        }
        const otherTenant = await db.query<{ tenant_id: string }>(
          'SELECT tenant_id FROM tenant_memberships WHERE user_id = $1 AND tenant_id <> $2 LIMIT 1',
          [userId, auth.tenantId]
        );
        if (otherTenant.rows[0] && auth.role !== 'platform_admin') {
          throw new AppError(403, 'CROSS_TENANT_USER_DENIED', 'For organization isolation, this email belongs to another workspace.');
        }
      } else {
        const ins = await db.query<{ id: string }>(
          'INSERT INTO users (email, full_name, password_hash) VALUES ($1, $2, $3) RETURNING id',
          [parsed.data.email, parsed.data.fullName, hashPassword(parsed.data.password)]
        );
        userId = ins.rows[0].id;
      }

      await db.query(
        'INSERT INTO tenant_memberships (tenant_id, user_id, role) VALUES ($1, $2, $3)',
        [auth.tenantId, userId, parsed.data.role]
      );
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'member.invited',
        resourceType: 'user',
        resourceId: userId,
        requestId: (req as AuthedRequest).requestId,
        metadata: { email: parsed.data.email, role: parsed.data.role },
      });
      return { id: userId, email: parsed.data.email, full_name: parsed.data.fullName, role: parsed.data.role };
    });

    res.status(201).json({ member });
  } catch (err) {
    next(err);
  }
});

tenantsRouter.patch('/members/:userId/role', requirePermission('members:manage') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    if (req.params.userId === auth.userId) {
      throw new AppError(403, 'SELF_ROLE_CHANGE_DENIED', 'You cannot change your own role. Ask another Organization owner.');
    }

    const schema = z.object({
      role: z.enum(['organization_owner', 'ai_builder', 'workflow_operator', 'auditor']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid role.');

    const updated = await withTenantTx(scopeFor(auth), async (db) => {
      const currentRes = await db.query<{ role: string }>(
        'SELECT role FROM tenant_memberships WHERE tenant_id = $1 AND user_id = $2',
        [auth.tenantId, req.params.userId]
      );
      const current = currentRes.rows[0];
      if (!current) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member does not belong to this organization.');
      if (current.role === 'platform_admin' || (ROLE_RANK[current.role as UserRole] ?? 0) > ROLE_RANK[auth.role]) {
        throw new AppError(403, 'PROTECTED_ROLE', 'You cannot modify a role higher than or above your workspace tier.');
      }
      if (ROLE_RANK[parsed.data.role] > ROLE_RANK[auth.role]) {
        throw new AppError(403, 'HIERARCHY_VIOLATION', 'You cannot assign a role higher than your own hierarchy tier.');
      }
      if (current.role === 'organization_owner' && parsed.data.role !== 'organization_owner') {
        const ownersCount = await db.query<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM tenant_memberships WHERE tenant_id = $1 AND role = 'organization_owner'",
          [auth.tenantId]
        );
        if (Number(ownersCount.rows[0]?.count ?? 0) <= 1) {
          throw new AppError(409, 'LAST_OWNER_REQUIRED', 'Every organization must keep at least one Organization owner.');
        }
      }

      const r = await db.query(
        `UPDATE tenant_memberships SET role = $3
         WHERE tenant_id = $1 AND user_id = $2
         RETURNING user_id, role`,
        [auth.tenantId, req.params.userId, parsed.data.role]
      );
      await db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL',
        [auth.tenantId, req.params.userId]
      );
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'member.role_updated',
        resourceType: 'user',
        resourceId: req.params.userId,
        requestId: (req as AuthedRequest).requestId,
        metadata: { previousRole: current.role, nextRole: parsed.data.role },
      });
      return r.rows[0];
    });
    res.json({ member: updated });
  } catch (err) {
    next(err);
  }
});

// Scoped API keys (read-only/execution automation only; strictly gated)
tenantsRouter.get('/api-keys', requirePermission('api_keys:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const rows = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        `SELECT id, name, key_prefix, scopes, revoked_at, expires_at, last_used_at, created_at
         FROM api_keys WHERE tenant_id = $1 ORDER BY created_at DESC`,
        [auth.tenantId]
      );
      return r.rows;
    });
    res.json({ apiKeys: rows });
  } catch (err) {
    next(err);
  }
});

tenantsRouter.post('/api-keys', requirePermission('api_keys:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({
      name: z.string().min(2).max(80),
      scopes: z.array(z.enum(ALLOWED_API_KEY_SCOPES)).min(1).default(['agents:read', 'executions:run']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Provide an API key name and allowed automation scopes (${ALLOWED_API_KEY_SCOPES.join(', ')}).`
      );
    }

    const rawKey = `ags_${crypto.randomBytes(18).toString('hex')}`;
    const prefix = rawKey.slice(0, 12);

    const created = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO api_keys (tenant_id, name, key_prefix, key_hash, scopes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, name, key_prefix, scopes, created_at`,
        [auth.tenantId, parsed.data.name, prefix, sha256Hex(rawKey), parsed.data.scopes, auth.userId]
      );
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'api_key.created',
        resourceType: 'api_key',
        resourceId: r.rows[0].id,
        requestId: (req as AuthedRequest).requestId,
        metadata: { name: parsed.data.name, scopes: parsed.data.scopes },
      });
      return r.rows[0];
    });

    res.status(201).json({ apiKey: created, plaintextKey: rawKey });
  } catch (err) {
    next(err);
  }
});

tenantsRouter.delete('/api-keys/:id', requirePermission('api_keys:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        'UPDATE api_keys SET revoked_at = NOW() WHERE tenant_id = $1 AND id = $2 RETURNING id',
        [auth.tenantId, req.params.id]
      );
      if (!r.rows[0]) throw new AppError(404, 'API_KEY_NOT_FOUND', 'API key not found.');
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'api_key.revoked',
        resourceType: 'api_key',
        resourceId: req.params.id,
        requestId: (req as AuthedRequest).requestId,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
