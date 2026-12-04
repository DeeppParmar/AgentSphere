import crypto from 'node:crypto';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { ensureDbReady, rawQuery } from '../../db/pool.js';
import { recordAudit } from '../../security/audit.js';
import { authenticate, signAccessToken, signRefreshToken } from '../../security/authMiddleware.js';
import { getEffectivePermissions, ROLE_PERMISSIONS, type AuthedRequest, type UserRole } from '../../security/rbac.js';
import { sha256Hex, verifyPassword } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  tenantSlug: z.string().min(2).max(64).optional(),
});

authRouter.post('/login', async (req, res, next) => {
  try {
    await ensureDbReady();
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Please enter a valid email and password.');
    }
    const { email, password, tenantSlug } = parsed.data;

    const userRes = await rawQuery<{
      id: string;
      email: string;
      full_name: string;
      password_hash: string;
      is_platform_admin: boolean;
    }>('SELECT id, email, full_name, password_hash, is_platform_admin FROM users WHERE LOWER(email) = LOWER($1)', [email]);

    const user = userRes.rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const membershipRes = await rawQuery<{
      tenant_id: string;
      tenant_slug: string;
      tenant_name: string;
      tenant_status: string;
      role: UserRole;
    }>(
      `SELECT m.tenant_id, t.slug AS tenant_slug, t.name AS tenant_name, t.status AS tenant_status, m.role
       FROM tenant_memberships m
       JOIN tenants t ON t.id = m.tenant_id
       WHERE m.user_id = $1
       ORDER BY t.created_at ASC`,
      [user.id]
    );

    const membership = tenantSlug
      ? membershipRes.rows.find((m) => m.tenant_slug === tenantSlug)
      : membershipRes.rows[0];

    if (!membership) {
      throw new AppError(403, 'NO_TENANT_ACCESS', 'User does not belong to the requested organization.');
    }
    if (membership.tenant_status !== 'active' && !user.is_platform_admin) {
      throw new AppError(403, 'TENANT_SUSPENDED', 'Organization workspace is currently suspended.');
    }

    const familyId = crypto.randomUUID();
    const jti = crypto.randomUUID();
    const refreshToken = signRefreshToken({ sub: user.id, tenantId: membership.tenant_id, familyId, jti });
    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      fullName: user.full_name,
      tenantId: membership.tenant_id,
      role: membership.role,
      isPlatformAdmin: user.is_platform_admin,
    });

    await rawQuery(
      `INSERT INTO refresh_tokens (user_id, tenant_id, token_hash, family_id, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days')`,
      [user.id, membership.tenant_id, sha256Hex(refreshToken), familyId]
    );

    await rawQuery(
      `INSERT INTO audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, request_id, metadata)
       VALUES ($1, $2, $3, 'auth.login', 'user', $4, $5, '{"method":"password"}'::jsonb)`,
      [membership.tenant_id, user.id, membership.role, user.id, (req as AuthedRequest).requestId ?? 'req']
    );

    res.cookie('as_refresh', refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.nodeEnv === 'production',
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: membership.role,
        isPlatformAdmin: user.is_platform_admin,
        permissions: Array.from(ROLE_PERMISSIONS[membership.role] ?? []),
      },
      tenant: {
        id: membership.tenant_id,
        slug: membership.tenant_slug,
        name: membership.tenant_name,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    await ensureDbReady();
    const token = req.cookies?.as_refresh as string | undefined;
    if (!token) {
      throw new AppError(401, 'NO_REFRESH_TOKEN', 'Refresh cookie missing.');
    }

    let decoded: { sub: string; tenantId: string; familyId: string };
    try {
      decoded = jwt.verify(token, env.jwtRefreshSecret) as { sub: string; tenantId: string; familyId: string };
    } catch {
      throw new AppError(401, 'INVALID_REFRESH', 'Refresh token invalid or expired.');
    }

    const tokenHash = sha256Hex(token);
    const existingRes = await rawQuery<{ id: string; revoked_at: string | null; expires_at: string }>(
      'SELECT id, revoked_at, expires_at FROM refresh_tokens WHERE token_hash = $1',
      [tokenHash]
    );
    const row = existingRes.rows[0];
    if (!row || row.revoked_at || new Date(row.expires_at).getTime() < Date.now()) {
      // Reuse detection: revoke entire token family
      await rawQuery('UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL', [
        decoded.familyId,
      ]);
      throw new AppError(401, 'REFRESH_REVOKED', 'Refresh session revoked. Please sign in again.');
    }

    // Rotate refresh token
    await rawQuery('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1', [row.id]);

    const userRes = await rawQuery<{
      id: string;
      email: string;
      full_name: string;
      is_platform_admin: boolean;
      role: UserRole;
    }>(
      `SELECT u.id, u.email, u.full_name, u.is_platform_admin, m.role
       FROM users u
       JOIN tenant_memberships m ON m.user_id = u.id AND m.tenant_id = $2
       WHERE u.id = $1`,
      [decoded.sub, decoded.tenantId]
    );
    const user = userRes.rows[0];
    if (!user) {
      throw new AppError(401, 'USER_NOT_FOUND', 'User membership no longer exists.');
    }

    const newRefresh = signRefreshToken({
      sub: user.id,
      tenantId: decoded.tenantId,
      familyId: decoded.familyId,
      jti: crypto.randomUUID(),
    });
    const newAccess = signAccessToken({
      sub: user.id,
      email: user.email,
      fullName: user.full_name,
      tenantId: decoded.tenantId,
      role: user.role,
      isPlatformAdmin: user.is_platform_admin,
    });

    await rawQuery(
      `INSERT INTO refresh_tokens (user_id, tenant_id, token_hash, family_id, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days')`,
      [user.id, decoded.tenantId, sha256Hex(newRefresh), decoded.familyId]
    );

    res.cookie('as_refresh', newRefresh, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.nodeEnv === 'production',
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({ accessToken: newAccess });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    await ensureDbReady();
    const token = req.cookies?.as_refresh as string | undefined;
    if (token) {
      await rawQuery('UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1', [sha256Hex(token)]);
    }
    res.clearCookie('as_refresh', { path: '/api/v1/auth' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticate as never, async (req, res, next) => {
  try {
    const authed = (req as AuthedRequest).auth!;
    const tenantRes = await rawQuery<{ id: string; slug: string; name: string; plan: string; status: string }>(
      'SELECT id, slug, name, plan, status FROM tenants WHERE id = $1',
      [authed.tenantId]
    );
    res.json({
      user: {
        id: authed.userId,
        email: authed.email,
        fullName: authed.fullName,
        role: authed.role,
        isPlatformAdmin: authed.isPlatformAdmin,
        permissions: getEffectivePermissions(authed),
      },
      tenant: tenantRes.rows[0] ?? null,
    });
  } catch (err) {
    next(err);
  }
});

// Helper used by audit routes inside non-tenant-scoped auth flow
export { recordAudit };
