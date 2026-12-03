import type { NextFunction, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { rawQuery } from '../db/pool.js';
import { sha256Hex } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import type { AuthContext, AuthedRequest, Permission, UserRole } from './rbac.js';
import { assertPermission } from './rbac.js';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  fullName: string;
  tenantId: string;
  role: UserRole;
  isPlatformAdmin: boolean;
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.jwtAccessSecret, { expiresIn: '20m' });
}

export function signRefreshToken(payload: { sub: string; tenantId: string; familyId: string; jti: string }): string {
  return jwt.sign(payload, env.jwtRefreshSecret, { expiresIn: '7d' });
}

export async function authenticate(req: AuthedRequest, _res: Response, next: NextFunction): Promise<void> {
  try {
    const apiKeyHeader = req.header('x-api-key');
    const authHeader = req.header('authorization');

    if (apiKeyHeader) {
      const keyHash = sha256Hex(apiKeyHeader.trim());
      const res = await rawQuery<{
        id: string;
        tenant_id: string;
        name: string;
        scopes: string[];
        revoked_at: string | null;
        expires_at: string | null;
        tenant_status: string;
      }>(
        `SELECT k.id, k.tenant_id, k.name, k.scopes, k.revoked_at, k.expires_at, t.status AS tenant_status
         FROM api_keys k
         JOIN tenants t ON t.id = k.tenant_id
         WHERE k.key_hash = $1`,
        [keyHash]
      );
      const row = res.rows[0];
      if (!row || row.revoked_at) {
        throw new AppError(401, 'INVALID_API_KEY', 'API key is invalid or revoked.');
      }
      if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
        throw new AppError(401, 'EXPIRED_API_KEY', 'API key has expired.');
      }
      if (row.tenant_status !== 'active') {
        throw new AppError(403, 'TENANT_SUSPENDED', 'Organization workspace is suspended.');
      }
      const requestedTenant = req.header('x-tenant-id');
      if (requestedTenant && requestedTenant !== row.tenant_id) {
        throw new AppError(403, 'TENANT_SCOPE_VIOLATION', 'API key cannot access another organization.');
      }
      await rawQuery('UPDATE api_keys SET last_used_at = NOW() WHERE id = $1', [row.id]);
      req.auth = {
        userId: null,
        email: `apikey:${row.name}`,
        fullName: row.name,
        role: 'ai_builder',
        tenantId: row.tenant_id,
        isPlatformAdmin: false,
        authType: 'api_key',
        apiKeyScopes: row.scopes,
      };
      next();
      return;
    }

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'UNAUTHORIZED', 'Missing bearer token or API key.');
    }

    const token = authHeader.slice(7).trim();
    let decoded: AccessTokenPayload;
    try {
      decoded = jwt.verify(token, env.jwtAccessSecret) as AccessTokenPayload;
    } catch {
      throw new AppError(401, 'INVALID_TOKEN', 'Session expired or invalid token.');
    }

    const requestedTenant = req.header('x-tenant-id');
    let effectiveTenantId = decoded.tenantId;
    if (requestedTenant && requestedTenant !== decoded.tenantId) {
      if (!decoded.isPlatformAdmin || decoded.role !== 'platform_admin') {
        throw new AppError(403, 'TENANT_SCOPE_VIOLATION', 'Cross-organization access is denied.');
      }
      const tenantCheck = await rawQuery<{ id: string }>('SELECT id FROM tenants WHERE id = $1', [requestedTenant]);
      if (tenantCheck.rowCount === 0) {
        throw new AppError(404, 'TENANT_NOT_FOUND', 'Requested organization does not exist.');
      }
      effectiveTenantId = requestedTenant;
    }

    const auth: AuthContext = {
      userId: decoded.sub,
      email: decoded.email,
      fullName: decoded.fullName,
      role: decoded.role,
      tenantId: effectiveTenantId,
      isPlatformAdmin: decoded.isPlatformAdmin,
      authType: 'jwt',
    };
    req.auth = auth;
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(permission: Permission) {
  return (req: AuthedRequest, _res: Response, next: NextFunction): void => {
    try {
      assertPermission(req, permission);
      next();
    } catch (err) {
      next(err);
    }
  };
}
