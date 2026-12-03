import type { Request } from 'express';
import { AppError } from '../utils/errors.js';

export type UserRole =
  | 'organization_owner'
  | 'ai_builder'
  | 'workflow_operator'
  | 'auditor'
  | 'platform_admin';

export type Permission =
  | 'agents:read'
  | 'agents:write'
  | 'prompts:write'
  | 'tools:write'
  | 'knowledge:write'
  | 'executions:read'
  | 'executions:run'
  | 'approvals:decide'
  | 'secrets:read'
  | 'secrets:write'
  | 'api_keys:write'
  | 'usage:read'
  | 'billing:manage'
  | 'audit:read'
  | 'members:manage'
  | 'tenants:manage';

const ALL_PERMS: Permission[] = [
  'agents:read',
  'agents:write',
  'prompts:write',
  'tools:write',
  'knowledge:write',
  'executions:read',
  'executions:run',
  'approvals:decide',
  'secrets:read',
  'secrets:write',
  'api_keys:write',
  'usage:read',
  'billing:manage',
  'audit:read',
  'members:manage',
  'tenants:manage',
];

export const ROLE_PERMISSIONS: Record<UserRole, Set<Permission>> = {
  organization_owner: new Set(ALL_PERMS.filter((p) => p !== 'tenants:manage')),
  ai_builder: new Set([
    'agents:read',
    'agents:write',
    'prompts:write',
    'tools:write',
    'knowledge:write',
    'executions:read',
    'executions:run',
    'secrets:read',
    'usage:read',
  ]),
  workflow_operator: new Set([
    'agents:read',
    'executions:read',
    'executions:run',
    'approvals:decide',
    'usage:read',
  ]),
  auditor: new Set(['agents:read', 'executions:read', 'usage:read', 'audit:read']),
  platform_admin: new Set(ALL_PERMS),
};

export interface AuthContext {
  userId: string | null;
  email: string;
  fullName: string;
  role: UserRole;
  tenantId: string;
  isPlatformAdmin: boolean;
  authType: 'jwt' | 'api_key';
  apiKeyScopes?: string[];
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      auth?: AuthContext;
    }
  }
}

export type AuthedRequest = Request & {
  requestId?: string;
  auth?: AuthContext;
};

export function hasPermission(auth: AuthContext, permission: Permission): boolean {
  if (auth.authType === 'api_key') {
    const scopes = auth.apiKeyScopes ?? [];
    if (!scopes.includes(permission) && !scopes.includes('*')) {
      return false;
    }
  }
  return ROLE_PERMISSIONS[auth.role]?.has(permission) ?? false;
}

export function assertPermission(req: AuthedRequest, permission: Permission): AuthContext {
  if (!req.auth) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  if (!hasPermission(req.auth, permission)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      `Your role (${req.auth.role.replace('_', ' ')}) does not have permission to perform this action.`
    );
  }
  return req.auth;
}

export function scopeFor(auth: AuthContext): { tenantId: string; isPlatformAdmin: boolean } {
  return {
    tenantId: auth.tenantId,
    isPlatformAdmin: auth.isPlatformAdmin && auth.role === 'platform_admin',
  };
}
