'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CheckCircle2, Key, Plus, Search, ShieldBan, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import React, { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SECTION_GUIDES } from '@/components/PageGuides';
import { Card, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
import { AccessRestricted, ConfirmDialog, CopyButton, FieldHint, useToast } from '@/components/UxFeedback';
import { ApiError, apiFetch } from '@/lib/api';
import { ROLE_LABELS, useAuth, type UserRole } from '@/lib/auth';

interface MemberRow {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
}

interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  revoked_at: string | null;
}

interface AuditRow {
  id: string;
  actor_email: string | null;
  actor_role: string;
  action: string;
  resource_type: string;
  request_id: string;
  created_at: string;
}

interface TenantRow {
  id: string;
  slug: string;
  name: string;
  plan: string;
  status: 'active' | 'suspended';
}

interface RoleMatrixItem {
  role: UserRole;
  rank: number;
  tierLabel: string;
  scopeBoundary: string;
  label: string;
  tagline: string;
  canSummary: string[];
  cannotSummary: string[];
  permissions: string[];
}

const CAPABILITY_ROWS: Array<{ perm: string; label: string; category: string }> = [
  { perm: 'tenants:manage', label: 'Create & suspend companies (Cross-org)', category: 'Platform Governance' },
  { perm: 'members:manage', label: 'Invite teammates & assign Tiers 1–4', category: 'Org Administration' },
  { perm: 'api_keys:write', label: 'Create & revoke scoped API keys', category: 'Org Administration' },
  { perm: 'billing:manage', label: 'Edit usage limits & billing plans', category: 'Org Administration' },
  { perm: 'secrets:write', label: 'Add or delete encrypted provider keys', category: 'Org Administration' },
  { perm: 'agents:write', label: 'Edit AI assistants, prompts, tools & docs', category: 'AI Engineering' },
  { perm: 'executions:run', label: 'Run AI workflows', category: 'Daily Operations' },
  { perm: 'approvals:decide', label: 'Approve or reject paused sensitive actions', category: 'Daily Operations' },
  { perm: 'audit:read', label: 'Inspect immutable security audit trail', category: 'Compliance' },
  { perm: 'agents:read', label: 'Read-only view of org AI & traces', category: 'Compliance' },
];

const AUDIT_FRIENDLY: Record<string, string> = {
  'auth.login': 'Signed in',
  'agent.created': 'Created assistant',
  'agent.updated': 'Updated assistant map',
  'agent.tools_updated': 'Changed tool permissions',
  'prompt_version.created': 'Saved prompt draft',
  'prompt_version.created_and_activated': 'Published prompt',
  'prompt_version.activated': 'Switched live prompt',
  'tool.registered': 'Registered tool',
  'tool.updated': 'Updated tool status',
  'document.ingested': 'Uploaded knowledge doc',
  'document.reindexed': 'Re-indexed knowledge doc',
  'execution.started': 'Started workflow run',
  'execution.cancelled': 'Cancelled workflow run',
  'approval.approved': 'Approved paused action',
  'approval.rejected': 'Rejected paused action',
  'provider_secret.saved': 'Saved encrypted key',
  'provider_secret.deleted': 'Deleted secret key',
  'member.invited': 'Added team member',
  'member.role_updated': 'Changed teammate role',
  'api_key.created': 'Created API key',
  'api_key.revoked': 'Revoked API key',
  'tenant.limits_updated': 'Updated usage limits',
  'billing.simulated': 'Updated practice invoice',
  'tenant.created': 'Created organization',
  'tenant.status_changed': 'Changed organization status',
};

const API_SCOPE_OPTIONS: Array<{ scope: 'agents:read' | 'executions:read' | 'executions:run'; label: string; hint: string }> = [
  { scope: 'agents:read', label: 'Read assistants & tools', hint: 'View assistant config and allowed tools' },
  { scope: 'executions:read', label: 'View run results', hint: 'Check status and output of workflow runs' },
  { scope: 'executions:run', label: 'Run workflows', hint: 'Start AI workflows via automation' },
];

export default function AdminPage() {
  const { user, tenant, can, switchTenant } = useAuth();
  const qc = useQueryClient();
  const { showToast } = useToast();

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<'ai_builder' | 'workflow_operator' | 'auditor' | 'organization_owner'>('ai_builder');
  const [keyName, setKeyName] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<Array<'agents:read' | 'executions:read' | 'executions:run'>>([
    'agents:read',
    'executions:run',
  ]);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgSlug, setNewOrgSlug] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    consequence?: string;
    details?: string[];
    tone?: 'default' | 'warning' | 'danger';
    confirmLabel: string;
    action: () => void;
  } | null>(null);

  const hasAnyAdminAccess =
    can('members:read') || can('members:manage') || can('audit:read') || can('tenants:manage') || can('api_keys:read');

  const membersQ = useQuery({
    queryKey: ['members', tenant?.id],
    enabled: can('members:read'),
    queryFn: () => apiFetch<{ members: MemberRow[] }>('/api/v1/tenants/members'),
  });

  const rolesMatrixQ = useQuery({
    queryKey: ['roles-matrix'],
    enabled: can('members:read'),
    queryFn: () => apiFetch<{ roles: RoleMatrixItem[] }>('/api/v1/tenants/roles-matrix'),
  });

  const keysQ = useQuery({
    queryKey: ['api-keys', tenant?.id],
    enabled: can('api_keys:read'),
    queryFn: () => apiFetch<{ apiKeys: ApiKeyRow[] }>('/api/v1/tenants/api-keys'),
  });

  const auditQ = useQuery({
    queryKey: ['audit-logs', tenant?.id],
    enabled: can('audit:read'),
    queryFn: () => apiFetch<{ logs: AuditRow[] }>('/api/v1/audit-logs?limit=30'),
  });

  const allTenantsQ = useQuery({
    queryKey: ['all-tenants'],
    enabled: can('tenants:manage'),
    queryFn: () => apiFetch<{ tenants: TenantRow[] }>('/api/v1/tenants'),
  });

  const inviteMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/tenants/members', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, fullName: inviteName, role: inviteRole }),
      }),
    onSuccess: () => {
      setInviteEmail('');
      setInviteName('');
      setError(null);
      setPendingConfirm(null);
      showToast({ title: 'Team member added', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['members', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to add member.');
    },
  });

  const roleMut = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      apiFetch(`/api/v1/tenants/members/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    onSuccess: () => {
      setError(null);
      setPendingConfirm(null);
      showToast({ title: 'Team role updated safely', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['members', tenant?.id] });
      void qc.invalidateQueries({ queryKey: ['audit-logs', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to update role.');
    },
  });

  const createKeyMut = useMutation({
    mutationFn: () =>
      apiFetch<{ plaintextKey: string }>('/api/v1/tenants/api-keys', {
        method: 'POST',
        body: JSON.stringify({ name: keyName, scopes: selectedScopes }),
      }),
    onSuccess: (res) => {
      setKeyName('');
      setError(null);
      setPendingConfirm(null);
      setRevealedKey(res.plaintextKey);
      showToast({ title: 'Scoped API key created — copy it now', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['api-keys', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to create API key.');
    },
  });

  const revokeKeyMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/tenants/api-keys/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setPendingConfirm(null);
      showToast({ title: 'API key revoked', tone: 'info' });
      void qc.invalidateQueries({ queryKey: ['api-keys', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to revoke API key.');
    },
  });

  const createTenantMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/tenants', {
        method: 'POST',
        body: JSON.stringify({ name: newOrgName, slug: newOrgSlug, plan: 'growth' }),
      }),
    onSuccess: () => {
      setNewOrgName('');
      setNewOrgSlug('');
      setError(null);
      setPendingConfirm(null);
      showToast({ title: 'Organization workspace created', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['all-tenants'] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to create organization.');
    },
  });

  const toggleTenantStatusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'suspended' }) =>
      apiFetch(`/api/v1/tenants/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      setPendingConfirm(null);
      showToast({ title: 'Organization status updated', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['all-tenants'] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to update organization status.');
    },
  });

  const filteredAuditLogs = (auditQ.data?.logs ?? []).filter((log) =>
    `${log.action} ${AUDIT_FRIENDLY[log.action] ?? ''} ${log.actor_email ?? ''} ${log.resource_type}`
      .toLowerCase()
      .includes(auditSearch.trim().toLowerCase())
  );

  return (
    <AppShell>
      <PageHeader
        title="Organization, roles & audit log"
        description="Assign clear team roles with strict boundaries, issue limited automation keys, and inspect immutable security history."
        guide={SECTION_GUIDES.admin}
      />

      {!hasAnyAdminAccess ? (
        <AccessRestricted
          title="Organization management is restricted for your role"
          reason="Team roles, automation API keys, and compliance audit logs are restricted to Owners, Auditors (read-only), and Platform administrators."
          allowedRoles="Organization owner, Auditor (read-only), Platform administrator"
        />
      ) : (
        <>
          <ConfirmDialog
            open={Boolean(pendingConfirm)}
            title={pendingConfirm?.title ?? ''}
            description={pendingConfirm?.description ?? ''}
            consequence={pendingConfirm?.consequence}
            details={pendingConfirm?.details}
            tone={pendingConfirm?.tone}
            confirmLabel={pendingConfirm?.confirmLabel}
            loading={
              inviteMut.isPending ||
              roleMut.isPending ||
              createKeyMut.isPending ||
              revokeKeyMut.isPending ||
              createTenantMut.isPending ||
              toggleTenantStatusMut.isPending
            }
            onConfirm={() => pendingConfirm?.action()}
            onCancel={() => setPendingConfirm(null)}
          />

          <ErrorBanner message={error} />

          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <h2 className="text-base font-semibold text-ink">Team members & roles</h2>
              <p className="mt-1 text-xs leading-relaxed text-secondary">
                {can('members:manage')
                  ? 'Every person gets strictly what their role allows. Owners cannot alter their own role or remove the last Organization owner.'
                  : 'Read-only directory — only Organization owners can invite members or update roles.'}
              </p>
              <div className="mt-4 divide-y divide-black/[0.06]">
                {(membersQ.data?.members ?? []).map((m) => {
                  const isSelf = m.id === user?.id;
                  const canEditRow = can('members:manage') && m.role !== 'platform_admin' && !isSelf;
                  return (
                    <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-ink">{m.full_name}</span>
                          {isSelf ? (
                            <span className="rounded bg-[#0f766e]/10 px-1.5 py-0.5 text-[11px] font-medium text-accent">
                              You
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-muted">{m.email}</div>
                        <div className="mt-0.5 text-xs text-secondary">{ROLE_LABELS[m.role]?.summary}</div>
                      </div>
                      {canEditRow ? (
                        <select
                          aria-label={`Role for ${m.full_name}`}
                          value={m.role}
                          onChange={(e) => {
                            const nextRole = e.target.value as UserRole;
                            if (nextRole === m.role) return;
                            setPendingConfirm({
                              title: `Change ${m.full_name}'s role?`,
                              description: `Switch ${m.email} from "${ROLE_LABELS[m.role]?.label}" to "${ROLE_LABELS[nextRole]?.label}".`,
                              details: [ROLE_LABELS[nextRole]?.summary],
                              consequence:
                                nextRole === 'organization_owner'
                                  ? 'Grants full company control including secret keys, usage limits, and team role management.'
                                  : 'Active refresh sessions for this member will be rotated automatically to enforce the new role.',
                              tone: nextRole === 'organization_owner' ? 'warning' : 'default',
                              confirmLabel: 'Confirm role change',
                              action: () => roleMut.mutate({ userId: m.id, role: nextRole }),
                            });
                          }}
                          className="h-9 rounded-lg border border-black/[0.12] bg-surface px-2.5 text-xs font-medium text-ink"
                        >
                          <option value="organization_owner">Organization owner</option>
                          <option value="ai_builder">AI builder</option>
                          <option value="workflow_operator">Workflow operator</option>
                          <option value="auditor">Auditor (read-only)</option>
                        </select>
                      ) : (
                        <span
                          title={isSelf ? 'You cannot change your own role' : 'Protected role'}
                          className="rounded-md border border-black/[0.08] bg-raised px-2.5 py-1 text-xs font-medium text-ink"
                        >
                          {ROLE_LABELS[m.role]?.label ?? m.role}
                          {isSelf ? ' · Locked' : ''}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {can('members:manage') ? (
                <div className="mt-4 border-t border-black/[0.08] pt-4">
                  <div className="mb-2 text-xs font-semibold text-ink">Add a new teammate to {tenant?.name}</div>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <input
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                      placeholder="Full name"
                      className="h-9 rounded-lg border border-black/[0.12] px-3 text-xs"
                    />
                    <input
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="Work email"
                      className="h-9 rounded-lg border border-black/[0.12] px-3 text-xs"
                    />
                    <select
                      aria-label="New member role"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
                      className="h-9 rounded-lg border border-black/[0.12] bg-surface px-2 text-xs"
                    >
                      <option value="ai_builder">AI builder</option>
                      <option value="workflow_operator">Workflow operator</option>
                      <option value="auditor">Auditor (read-only)</option>
                      <option value="organization_owner">Organization owner</option>
                    </select>
                    <button
                      type="button"
                      disabled={!inviteEmail || !inviteName || inviteMut.isPending}
                      onClick={() =>
                        setPendingConfirm({
                          title: `Add ${inviteName} to ${tenant?.name}?`,
                          description: `Invite "${inviteEmail}" with the "${ROLE_LABELS[inviteRole].label}" role.`,
                          details: [ROLE_LABELS[inviteRole].summary],
                          tone: inviteRole === 'organization_owner' ? 'warning' : 'default',
                          confirmLabel: 'Add team member',
                          action: () => inviteMut.mutate(),
                        })
                      }
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                    >
                      <UserPlus className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Add member
                    </button>
                  </div>
                  <FieldHint>Initial demo password defaults to DemoPass123! — existing users from other companies cannot be pulled in.</FieldHint>
                </div>
              ) : null}
            </Card>

            <Card className="lg:col-span-5">
              <div className="flex items-center gap-2">
                <Key className="h-4 w-4 text-accent" strokeWidth={1.5} />
                <h2 className="text-base font-semibold text-ink">Scoped automation API keys</h2>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-secondary">
                Keys work only inside this organization and are capped strictly to safe read/run scopes—never admin or secret changes.
              </p>

              {!can('api_keys:read') ? (
                <div className="mt-4 rounded-xl border border-black/[0.08] bg-paper p-4 text-xs leading-relaxed text-secondary">
                  API key management is restricted to <strong className="font-medium text-ink">Organization owners</strong> and{' '}
                  <strong className="font-medium text-ink">Platform administrators</strong>. Read-only roles never see organization keys.
                </div>
              ) : (
                <>
                  {revealedKey ? (
                    <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-50 p-3 text-xs text-amber-950">
                      <div className="flex items-center justify-between gap-2 font-medium">
                        <span>Copy this key now — it will not be shown again:</span>
                        <CopyButton value={revealedKey} label="Copy key" />
                      </div>
                      <div className="mt-1.5 break-all font-mono">{revealedKey}</div>
                    </div>
                  ) : null}
                  <div className="mt-3 divide-y divide-black/[0.06]">
                    {(keysQ.data?.apiKeys ?? []).map((k) => (
                      <div key={k.id} className="flex items-center justify-between gap-2 py-2.5">
                        <div>
                          <div className="text-xs font-medium text-ink">{k.name}</div>
                          <div className="font-mono text-[11px] text-muted">
                            {k.key_prefix}... · {k.scopes.join(', ')}
                          </div>
                        </div>
                        {k.revoked_at ? (
                          <span className="text-xs text-muted">Revoked</span>
                        ) : can('api_keys:write') ? (
                          <button
                            type="button"
                            aria-label={`Revoke ${k.name}`}
                            onClick={() =>
                              setPendingConfirm({
                                title: `Revoke API key "${k.name}"?`,
                                description: `Key prefix "${k.key_prefix}..." will stop working immediately for all scripts or integrations.`,
                                consequence: 'Revoking an API key cannot be undone.',
                                tone: 'danger',
                                confirmLabel: 'Revoke key',
                                action: () => revokeKeyMut.mutate(k.id),
                              })
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-black/[0.1] text-secondary hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  {can('api_keys:write') ? (
                    <div className="mt-3 space-y-2.5 border-t border-black/[0.08] pt-3">
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-ink">Allowed actions for new key</div>
                        {API_SCOPE_OPTIONS.map((opt) => {
                          const checked = selectedScopes.includes(opt.scope);
                          return (
                            <label key={opt.scope} className="flex items-start gap-2 text-xs text-secondary">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) setSelectedScopes((s) => [...s, opt.scope]);
                                  else if (selectedScopes.length > 1) {
                                    setSelectedScopes((s) => s.filter((x) => x !== opt.scope));
                                  }
                                }}
                                className="mt-0.5 h-3.5 w-3.5 accent-[#0f766e]"
                              />
                              <span>
                                <strong className="font-medium text-ink">{opt.label}</strong> — {opt.hint}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      <div className="flex gap-2">
                        <input
                          value={keyName}
                          onChange={(e) => setKeyName(e.target.value)}
                          placeholder="Automation runner key"
                          className="h-9 flex-1 rounded-lg border border-black/[0.12] px-3 text-xs"
                        />
                        <button
                          type="button"
                          disabled={keyName.length < 2 || createKeyMut.isPending}
                          onClick={() =>
                            setPendingConfirm({
                              title: `Create API key "${keyName}"?`,
                              description: 'Generate a new organization-scoped machine key.',
                              details: selectedScopes.map((s) => `Permitted scope: ${s}`),
                              confirmLabel: 'Create API key',
                              action: () => createKeyMut.mutate(),
                            })
                          }
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                        >
                          <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                          Create key
                        </button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </Card>
          </div>

          {/* 5-Tier Role Hierarchy Ladder & Capability Comparison Matrix */}
          {(rolesMatrixQ.data?.roles ?? []).length > 0 ? (
            <Card className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-accent" strokeWidth={1.75} />
                  <div>
                    <h2 className="text-base font-semibold text-ink">Role permissions & boundaries guide</h2>
                    <p className="text-xs text-secondary">
                      Strict 5-tier hierarchy separating Platform Governance (Tier 5) from Workspace Operations (Tiers 1–4) — no role overlaps or overrides.
                    </p>
                  </div>
                </div>
                <span className="rounded-md border border-black/[0.08] bg-raised px-2.5 py-1 text-xs font-medium text-ink">
                  Tier 0: Automation API keys (Read / Run only)
                </span>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {(rolesMatrixQ.data?.roles ?? []).map((rm) => (
                  <div
                    key={rm.role}
                    className={`rounded-xl border p-4 ${
                      user?.role === rm.role ? 'border-accent bg-surface shadow-sm' : 'border-black/[0.08] bg-paper'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-raised px-2 py-0.5 text-[11px] font-semibold text-ink">
                        {rm.tierLabel}
                      </span>
                      {user?.role === rm.role ? (
                        <span className="rounded bg-[#0f766e]/10 px-2 py-0.5 text-[11px] font-semibold text-accent">
                          Your role
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-2 text-sm font-semibold text-ink">{rm.label}</div>
                    <div className="mt-0.5 text-[11px] font-medium text-accent">{rm.scopeBoundary}</div>
                    <p className="mt-1.5 text-xs leading-relaxed text-secondary">{rm.tagline}</p>
                    <div className="mt-3 space-y-1 border-t border-black/[0.06] pt-2.5">
                      {rm.canSummary.map((c, idx) => (
                        <div key={idx} className="flex items-start gap-1.5 text-xs text-ink">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" strokeWidth={1.75} />
                          <span>{c}</span>
                        </div>
                      ))}
                      {rm.cannotSummary.map((c, idx) => (
                        <div key={idx} className="flex items-start gap-1.5 text-xs text-secondary">
                          <ShieldBan className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" strokeWidth={1.75} />
                          <span>{c}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Clean side-by-side matrix comparing all 5 tiers */}
              <div className="mt-6 overflow-x-auto rounded-xl border border-black/[0.08]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-black/[0.08] bg-paper text-ink">
                      <th className="py-2.5 pl-4 pr-3 font-semibold">Capability</th>
                      {(rolesMatrixQ.data?.roles ?? []).map((rm) => (
                        <th key={rm.role} className="px-3 py-2.5 text-center font-semibold">
                          <div>T{rm.rank}</div>
                          <div className="font-normal text-secondary">{rm.label}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] bg-surface">
                    {CAPABILITY_ROWS.map((row) => (
                      <tr key={row.perm}>
                        <td className="py-2.5 pl-4 pr-3">
                          <div className="font-medium text-ink">{row.label}</div>
                          <div className="text-[11px] text-secondary">{row.category}</div>
                        </td>
                        {(rolesMatrixQ.data?.roles ?? []).map((rm) => {
                          const allowed = rm.permissions.includes(row.perm);
                          return (
                            <td key={rm.role} className="px-3 py-2.5 text-center">
                              {allowed ? (
                                <span
                                  aria-label={`${rm.label}: Allowed`}
                                  className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"
                                >
                                  ✓
                                </span>
                              ) : (
                                <span
                                  aria-label={`${rm.label}: Blocked`}
                                  className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-raised text-secondary"
                                >
                                  —
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {user?.role === 'platform_admin' ? (
            <Card className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] pb-3">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-accent" strokeWidth={1.5} />
                  <div>
                    <h2 className="text-base font-semibold text-ink">Platform organizations (Platform administrator)</h2>
                    <p className="text-xs text-secondary">Inspect, create, or suspend isolated company workspaces.</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={newOrgName}
                    onChange={(e) => setNewOrgName(e.target.value)}
                    placeholder="Organization name"
                    className="h-8 rounded-lg border border-black/[0.12] px-2.5 text-xs"
                  />
                  <input
                    value={newOrgSlug}
                    onChange={(e) => setNewOrgSlug(e.target.value)}
                    placeholder="url-slug"
                    className="h-8 w-28 rounded-lg border border-black/[0.12] px-2.5 font-mono text-xs"
                  />
                  <button
                    type="button"
                    disabled={!newOrgName || !newOrgSlug}
                    onClick={() =>
                      setPendingConfirm({
                        title: `Create new organization "${newOrgName}"?`,
                        description: `Creates an isolated Growth-plan workspace at slug "${newOrgSlug}".`,
                        confirmLabel: 'Create workspace',
                        action: () => createTenantMut.mutate(),
                      })
                    }
                    className="h-8 rounded-lg bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                  >
                    Create tenant
                  </button>
                </div>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(allTenantsQ.data?.tenants ?? []).map((t) => (
                  <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-black/[0.08] bg-paper p-3">
                    <div>
                      <div className="text-sm font-medium text-ink">{t.name}</div>
                      <div className="font-mono text-xs text-muted">
                        {t.slug} · {t.plan}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusPill status={t.status} />
                      <button
                        type="button"
                        onClick={() => {
                          switchTenant({ id: t.id, slug: t.slug, name: t.name });
                          void qc.invalidateQueries();
                          showToast({ title: `Switched view to ${t.name}`, tone: 'info' });
                        }}
                        className="h-7 rounded border border-black/[0.1] bg-surface px-2.5 text-xs font-medium text-ink hover:bg-raised"
                      >
                        {tenant?.id === t.id ? 'Active' : 'Inspect'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextStatus = t.status === 'active' ? 'suspended' : 'active';
                          setPendingConfirm({
                            title: nextStatus === 'suspended' ? `Suspend "${t.name}"?` : `Reactivate "${t.name}"?`,
                            description:
                              nextStatus === 'suspended'
                                ? 'Blocks non-admin logins and API key traffic for this workspace immediately.'
                                : 'Restores normal team sign-ins and AI runs for this workspace.',
                            tone: nextStatus === 'suspended' ? 'danger' : 'default',
                            confirmLabel: nextStatus === 'suspended' ? 'Suspend workspace' : 'Reactivate',
                            action: () => toggleTenantStatusMut.mutate({ id: t.id, status: nextStatus }),
                          });
                        }}
                        className="h-7 rounded border border-black/[0.1] bg-surface px-2 text-xs text-secondary hover:bg-raised hover:text-ink"
                      >
                        {t.status === 'active' ? 'Suspend' : 'Activate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          <Card className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-ink">Immutable audit trail</h2>
                <p className="mt-0.5 text-xs text-secondary">
                  Permanent append-only log of sign-ins, instruction edits, safety blocks, tool approvals, and role updates.
                </p>
              </div>
              {can('audit:read') ? (
                <div className="relative min-w-[200px]">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted" strokeWidth={1.5} />
                  <input
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter events..."
                    aria-label="Filter audit logs"
                    className="h-8 w-full rounded-lg border border-black/[0.12] bg-surface pl-8 pr-3 text-xs"
                  />
                </div>
              ) : null}
            </div>
            {can('audit:read') ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-black/[0.08] text-muted">
                      <th className="py-2 pr-4">What happened</th>
                      <th className="py-2 pr-4">Person</th>
                      <th className="py-2 pr-4">Role</th>
                      <th className="py-2 pr-4">Area</th>
                      <th className="py-2">Trace code</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06]">
                    {filteredAuditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 pr-4">
                          <div className="font-medium text-ink">{AUDIT_FRIENDLY[log.action] ?? log.action}</div>
                          <div className="font-mono text-[11px] text-muted">{log.action}</div>
                        </td>
                        <td className="py-2.5 pr-4 text-secondary">{log.actor_email ?? 'system'}</td>
                        <td className="py-2.5 pr-4 text-secondary">{log.actor_role.replaceAll('_', ' ')}</td>
                        <td className="py-2.5 pr-4 text-secondary">{log.resource_type}</td>
                        <td className="py-2.5">
                          <div className="flex items-center gap-1.5 font-mono text-muted">
                            <span>{log.request_id}</span>
                            <CopyButton value={log.request_id} label="Copy" />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-3 text-xs text-muted">
                Audit logs are visible to Auditors, Organization owners, and Platform administrators.
              </p>
            )}
          </Card>
        </>
      )}
    </AppShell>
  );
}
