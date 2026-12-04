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

export const ROLE_RANK: Record<UserRole, number> = {
  auditor: 1,
  workflow_operator: 2,
  ai_builder: 3,
  organization_owner: 4,
  platform_admin: 5,
};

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
  // Platform Admin governs multi-tenant workspaces & read-only oversight only (no customer ops/secrets/billing edits)
  platform_admin: new Set(['tenants:manage', 'agents:read', 'executions:read', 'usage:read', 'audit:read', 'members:read']),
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
  rank: number;
  tierLabel: string;
  scopeBoundary: string;
  label: string;
  tagline: string;
  canSummary: string[];
  cannotSummary: string[];
  permissions: Permission[];
}

export const ROLE_DEFINITIONS: RoleDefinitionMeta[] = [
  {
    role: 'platform_admin',
    rank: 5,
    tierLabel: 'Tier 5 · Platform Governance',
    scopeBoundary: 'Cross-company infrastructure & compliance oversight only',
    label: 'Platform administrator',
    tagline: 'Governs company workspaces (create, suspend, inspect) without touching customer secrets, billing, or approvals.',
    canSummary: [
      'Create, inspect, suspend, and reactivate company workspaces across the platform',
      'Read-only oversight of organization usage, member rosters, traces, and audit logs',
    ],
    cannotSummary: [
      'Cannot view or edit customer secret keys or API keys',
      'Cannot alter customer AI prompts, tools, approvals, or billing plans',
    ],
    permissions: Array.from(ROLE_PERMISSIONS.platform_admin),
  },
  {
    role: 'organization_owner',
    rank: 4,
    tierLabel: 'Tier 4 · Workspace Owner',
    scopeBoundary: 'Full control strictly inside a single company workspace',
    label: 'Organization owner',
    tagline: 'Owns your company workspace: team roles (Tiers 1–4), billing limits, encrypted keys, API keys, and approvals.',
    canSummary: [
      'Manage company team roles (Tiers 1–4), encrypted provider keys, and automation API keys',
      'Configure hard token limits, budgets, plans, and simulated billing statements',
      'Approve or reject paused sensitive actions and configure AI workflows',
    ],
    cannotSummary: [
      'Strictly locked inside one company — cannot view or manage other companies',
      'Cannot change own role, remove last owner, or modify Platform admins',
    ],
    permissions: Array.from(ROLE_PERMISSIONS.organization_owner),
  },
  {
    role: 'ai_builder',
    rank: 3,
    tierLabel: 'Tier 3 · AI Engineering',
    scopeBoundary: 'Builds & tests AI agents, prompts, tools, and knowledge inside workspace',
    label: 'AI builder',
    tagline: 'Designs assistants, edits instruction history, registers tools, and uploads private company documents.',
    canSummary: [
      'Create & edit AI assistants, workflow maps, and versioned prompts',
      'Register action tools, upload knowledge documents, and run test workflows',
      'Check AI engine health and masked provider key presence',
    ],
    cannotSummary: [
      'Separation of duties: cannot approve own paused write actions',
      'Cannot add/delete secret keys, create API keys, manage team roles, edit billing, or view audit logs',
    ],
    permissions: Array.from(ROLE_PERMISSIONS.ai_builder),
  },
  {
    role: 'workflow_operator',
    rank: 2,
    tierLabel: 'Tier 2 · Daily Operations',
    scopeBoundary: 'Executes AI workflows & decides human-in-the-loop approvals',
    label: 'Workflow operator',
    tagline: 'Day-to-day operator who runs workflows and approves or rejects paused sensitive tool actions.',
    canSummary: [
      'Run approved AI workflows and inspect step-by-step execution traces',
      'Approve or reject paused sensitive actions with reviewer notes',
      'Monitor organization usage quotas',
    ],
    cannotSummary: [
      'Cannot modify AI prompts, assistants, tools, or company knowledge files',
      'Cannot access secrets, API keys, team roles, billing, or audit logs',
    ],
    permissions: Array.from(ROLE_PERMISSIONS.workflow_operator),
  },
  {
    role: 'auditor',
    rank: 1,
    tierLabel: 'Tier 1 · Compliance Read-Only',
    scopeBoundary: 'Strict read-only oversight with zero mutations or key visibility',
    label: 'Auditor',
    tagline: 'Independent read-only reviewer for execution traces, team roster, usage reports, and immutable audit logs.',
    canSummary: [
      'Read-only inspection of agents, prompts, tools, documents, run traces, usage, team roles, and audit logs',
    ],
    cannotSummary: [
      'Cannot create, edit, delete, run, approve, or change any setting',
      'Cannot view provider secret keys or automation API keys',
    ],
    permissions: Array.from(ROLE_PERMISSIONS.auditor),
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
