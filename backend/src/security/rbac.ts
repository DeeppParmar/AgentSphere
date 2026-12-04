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
  | 'api_keys:read'
  | 'api_keys:write'
  | 'usage:read'
  | 'billing:manage'
  | 'audit:read'
  | 'members:read'
  | 'members:manage'
  | 'tenants:manage';

export const ALLOWED_API_KEY_SCOPES = ['agents:read', 'executions:read', 'executions:run'] as const;
export type ApiKeyScope = (typeof ALLOWED_API_KEY_SCOPES)[number];
const ALLOWED_API_KEY_SCOPE_SET = new Set<string>(ALLOWED_API_KEY_SCOPES);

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
  'api_keys:read',
  'api_keys:write',
  'usage:read',
  'billing:manage',
  'audit:read',
  'members:read',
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
  auditor: new Set(['agents:read', 'executions:read', 'usage:read', 'audit:read', 'members:read']),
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

export interface RoleDefinitionMeta {
  role: UserRole;
  label: string;
  tagline: string;
  canSummary: string[];
  cannotSummary: string[];
  permissions: Permission[];
}

export const ROLE_DEFINITIONS: RoleDefinitionMeta[] = [
  {
    role: 'organization_owner',
    label: 'Organization owner',
    tagline: 'Full control over your own company workspace, team roles, API keys, and budgets.',
    canSummary: [
      'Create & edit AI assistants, prompts, tools, and knowledge files',
      'Approve or reject paused sensitive actions',
      'Set daily/monthly token limits & billing simulation',
      'Invite teammates, update team roles, manage provider keys & API keys, view audit logs',
    ],
    cannotSummary: ['Cannot view or manage other companies / platform tenants'],
    permissions: Array.from(ROLE_PERMISSIONS.organization_owner),
  },
  {
    role: 'ai_builder',
    label: 'AI builder',
    tagline: 'Builds and tests AI workflows, instructions, tools, and knowledge documents.',
    canSummary: [
      'Create & edit AI assistants and workflow maps',
      'Write/activate prompt versions, register tools, upload knowledge documents',
      'Run test workflows & see masked status of provider keys',
    ],
    cannotSummary: [
      'Cannot approve paused write actions',
      'Cannot add/remove provider keys, create API keys, change team roles, edit billing, or view audit logs',
    ],
    permissions: Array.from(ROLE_PERMISSIONS.ai_builder),
  },
  {
    role: 'workflow_operator',
    label: 'Workflow operator',
    tagline: 'Day-to-day operator who runs AI tasks and reviews paused write actions.',
    canSummary: [
      'Run AI workflows & inspect step-by-step execution traces',
      'Approve or reject paused sensitive actions with reviewer notes',
      'View organization usage & quota gauges',
    ],
    cannotSummary: [
      'Cannot edit AI instructions, tools, or knowledge files',
      'Cannot view or edit provider keys, API keys, team roles, billing, or audit logs',
    ],
    permissions: Array.from(ROLE_PERMISSIONS.workflow_operator),
  },
  {
    role: 'auditor',
    label: 'Auditor',
    tagline: 'Read-only compliance reviewer for oversight, traces, and immutable audit history.',
    canSummary: [
      'Read-only view of agents, prompts, tools, knowledge, traces, approvals, usage, team list, and audit logs',
    ],
    cannotSummary: [
      'Cannot create, edit, delete, run, approve, or change anything',
      'Cannot view provider secret keys or organization API keys',
    ],
    permissions: Array.from(ROLE_PERMISSIONS.auditor),
  },
  {
    role: 'platform_admin',
    label: 'Platform administrator',
    tagline: 'Platform-wide governance role for managing all company workspaces.',
    canSummary: [
      'Create, inspect, suspend, and reactivate any organization workspace',
      'Full governance & safety oversight across the platform',
    ],
    cannotSummary: ['Should only be assigned to trusted platform operators'],
    permissions: Array.from(ROLE_PERMISSIONS.platform_admin),
  },
];

export function hasPermission(auth: AuthContext, permission: Permission): boolean {
  if (auth.authType === 'api_key') {
    if (!ALLOWED_API_KEY_SCOPE_SET.has(permission)) {
      return false;
    }
    const scopes = auth.apiKeyScopes ?? [];
    if (!scopes.includes(permission)) {
      return false;
    }
  }
  return ROLE_PERMISSIONS[auth.role]?.has(permission) ?? false;
}

export function getEffectivePermissions(auth: AuthContext): Permission[] {
  const base = Array.from(ROLE_PERMISSIONS[auth.role] ?? []);
  return base.filter((p) => hasPermission(auth, p));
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
