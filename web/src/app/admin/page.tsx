'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Key, Plus, Trash2, UserPlus } from 'lucide-react';
import React, { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Card, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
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
  status: string;
}

export default function AdminPage() {
  const { user, tenant, can, switchTenant } = useAuth();
  const qc = useQueryClient();

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<'ai_builder' | 'workflow_operator' | 'auditor' | 'organization_owner'>('ai_builder');
  const [keyName, setKeyName] = useState('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgSlug, setNewOrgSlug] = useState('');
  const [error, setError] = useState<string | null>(null);

  const membersQ = useQuery({
    queryKey: ['members', tenant?.id],
    queryFn: () => apiFetch<{ members: MemberRow[] }>('/api/v1/tenants/members'),
  });

  const keysQ = useQuery({
    queryKey: ['api-keys', tenant?.id],
    queryFn: () => apiFetch<{ apiKeys: ApiKeyRow[] }>('/api/v1/tenants/api-keys'),
  });

  const auditQ = useQuery({
    queryKey: ['audit-logs', tenant?.id],
    enabled: can('audit:read'),
    queryFn: () => apiFetch<{ logs: AuditRow[] }>('/api/v1/audit-logs?limit=25'),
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
      void qc.invalidateQueries({ queryKey: ['members', tenant?.id] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Unable to add member.'),
  });

  const roleMut = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      apiFetch(`/api/v1/tenants/members/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['members', tenant?.id] }),
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Unable to update role.'),
  });

  const createKeyMut = useMutation({
    mutationFn: () =>
      apiFetch<{ plaintextKey: string }>('/api/v1/tenants/api-keys', {
        method: 'POST',
        body: JSON.stringify({ name: keyName, scopes: ['agents:read', 'executions:run'] }),
      }),
    onSuccess: (res) => {
      setKeyName('');
      setRevealedKey(res.plaintextKey);
      void qc.invalidateQueries({ queryKey: ['api-keys', tenant?.id] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Unable to create API key.'),
  });

  const revokeKeyMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/tenants/api-keys/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['api-keys', tenant?.id] }),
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
      void qc.invalidateQueries({ queryKey: ['all-tenants'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Unable to create organization.'),
  });

  return (
    <AppShell>
      <PageHeader
        title="Organization, roles & audit log"
        description="Assign plain-language team roles, issue scoped API keys, and inspect immutable security records."
      />

      <ErrorBanner message={error} />

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <h2 className="text-base font-medium text-ink">Team members & roles</h2>
          <p className="mt-1 text-xs text-secondary">
            Every role controls exactly what a team member can configure, approve, or audit.
          </p>
          <div className="mt-4 divide-y divide-black/[0.06]">
            {(membersQ.data?.members ?? []).map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="text-sm font-medium text-ink">{m.full_name}</div>
                  <div className="text-xs text-muted">{m.email}</div>
                  <div className="mt-0.5 text-xs text-secondary">{ROLE_LABELS[m.role]?.summary}</div>
                </div>
                {can('members:manage') && m.role !== 'platform_admin' ? (
                  <select
                    aria-label={`Role for ${m.full_name}`}
                    value={m.role}
                    onChange={(e) => roleMut.mutate({ userId: m.id, role: e.target.value })}
                    className="h-8 rounded-lg border border-black/[0.12] bg-surface px-2.5 text-xs"
                  >
                    <option value="organization_owner">Organization owner</option>
                    <option value="ai_builder">AI builder</option>
                    <option value="workflow_operator">Workflow operator</option>
                    <option value="auditor">Auditor</option>
                  </select>
                ) : (
                  <span className="rounded-md border border-black/[0.08] bg-raised px-2.5 py-1 text-xs font-medium text-ink">
                    {ROLE_LABELS[m.role]?.label ?? m.role}
                  </span>
                )}
              </div>
            ))}
          </div>

          {can('members:manage') ? (
            <div className="mt-4 grid gap-2 border-t border-black/[0.08] pt-4 sm:grid-cols-4">
              <input
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Full name"
                className="h-9 rounded-lg border border-black/[0.12] px-3 text-xs"
              />
              <input
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Email"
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
                <option value="auditor">Auditor</option>
                <option value="organization_owner">Organization owner</option>
              </select>
              <button
                type="button"
                disabled={!inviteEmail || !inviteName || inviteMut.isPending}
                onClick={() => inviteMut.mutate()}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              >
                <UserPlus className="h-3.5 w-3.5" strokeWidth={1.5} />
                Add member
              </button>
            </div>
          ) : null}
        </Card>

        <Card className="lg:col-span-5">
          <div className="flex items-center gap-2">
            <Key className="h-4 w-4 text-accent" strokeWidth={1.5} />
            <h2 className="text-base font-medium text-ink">Scoped API keys</h2>
          </div>
          <p className="mt-1 text-xs text-secondary">
            API keys are hashed before storage and restricted to this organization only.
          </p>
          {revealedKey ? (
            <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="font-medium">Copy this key now — it will not be shown again:</div>
              <div className="mt-1 break-all font-mono">{revealedKey}</div>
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
                    onClick={() => revokeKeyMut.mutate(k.id)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded border border-black/[0.1] text-secondary hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          {can('api_keys:write') ? (
            <div className="mt-3 flex gap-2 border-t border-black/[0.08] pt-3">
              <input
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="Automation runner key"
                className="h-9 flex-1 rounded-lg border border-black/[0.12] px-3 text-xs"
              />
              <button
                type="button"
                disabled={keyName.length < 2 || createKeyMut.isPending}
                onClick={() => createKeyMut.mutate()}
                className="inline-flex h-9 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                Create key
              </button>
            </div>
          ) : null}
        </Card>
      </div>

      {user?.role === 'platform_admin' ? (
        <Card className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] pb-3">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-accent" strokeWidth={1.5} />
              <h2 className="text-base font-medium text-ink">Platform organizations (Platform administrator)</h2>
            </div>
            <div className="flex gap-2">
              <input
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder="Organization name"
                className="h-8 rounded-lg border border-black/[0.12] px-2.5 text-xs"
              />
              <input
                value={newOrgSlug}
                onChange={(e) => setNewOrgSlug(e.target.value)}
                placeholder="slug"
                className="h-8 w-28 rounded-lg border border-black/[0.12] px-2.5 font-mono text-xs"
              />
              <button
                type="button"
                disabled={!newOrgName || !newOrgSlug}
                onClick={() => createTenantMut.mutate()}
                className="h-8 rounded-lg bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              >
                Create tenant
              </button>
            </div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(allTenantsQ.data?.tenants ?? []).map((t) => (
              <div key={t.id} className="flex items-center justify-between rounded-lg border border-black/[0.08] bg-paper p-3">
                <div>
                  <div className="text-sm font-medium text-ink">{t.name}</div>
                  <div className="font-mono text-xs text-muted">
                    {t.slug} · {t.plan}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill status={t.status} />
                  <button
                    type="button"
                    onClick={() => {
                      switchTenant({ id: t.id, slug: t.slug, name: t.name });
                      void qc.invalidateQueries();
                    }}
                    className="h-7 rounded border border-black/[0.1] bg-surface px-2.5 text-xs font-medium text-ink hover:bg-raised"
                  >
                    {tenant?.id === t.id ? 'Active' : 'Inspect'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card className="mt-6">
        <h2 className="text-base font-medium text-ink">Immutable audit trail</h2>
        <p className="mt-1 text-xs text-secondary">
          Append-only log of sign-ins, prompt changes, safety blocks, tool approvals, and role updates.
        </p>
        {can('audit:read') ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-black/[0.08] text-muted">
                  <th className="py-2 pr-4">Action</th>
                  <th className="py-2 pr-4">Actor</th>
                  <th className="py-2 pr-4">Role</th>
                  <th className="py-2 pr-4">Resource</th>
                  <th className="py-2">Request ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06]">
                {(auditQ.data?.logs ?? []).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-4 font-mono text-ink">{log.action}</td>
                    <td className="py-2.5 pr-4 text-secondary">{log.actor_email ?? 'system'}</td>
                    <td className="py-2.5 pr-4 text-secondary">{log.actor_role.replaceAll('_', ' ')}</td>
                    <td className="py-2.5 pr-4 text-secondary">{log.resource_type}</td>
                    <td className="py-2.5 font-mono text-muted">{log.request_id}</td>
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
    </AppShell>
  );
}
