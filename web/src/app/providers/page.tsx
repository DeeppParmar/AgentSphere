'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SECTION_GUIDES } from '@/components/PageGuides';
import { Card, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
import { AccessRestricted, ConfirmDialog, FieldHint, useToast } from '@/components/UxFeedback';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface SecretRow {
  id: string;
  provider: string;
  label: string;
  key_masked: string;
  is_active: boolean;
  updated_at: string;
}

export default function ProvidersPage() {
  const { tenant, can } = useAuth();
  const qc = useQueryClient();
  const { showToast } = useToast();

  const [provider, setProvider] = useState<'openai' | 'mock-primary' | 'mock-fallback' | 'webhook'>('openai');
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    consequence?: string;
    tone?: 'default' | 'warning' | 'danger';
    confirmLabel: string;
    action: () => void;
  } | null>(null);

  const healthQ = useQuery({
    queryKey: ['provider-health', tenant?.id],
    enabled: can('secrets:read'),
    queryFn: () => apiFetch<{ providers: Array<{ id: string; status: string; mode: string }> }>('/api/v1/providers/health'),
  });

  const secretsQ = useQuery({
    queryKey: ['provider-secrets', tenant?.id],
    enabled: can('secrets:read'),
    queryFn: () => apiFetch<{ secrets: SecretRow[] }>('/api/v1/providers/secrets'),
  });

  const saveMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/providers/secrets', {
        method: 'POST',
        body: JSON.stringify({ provider, label, apiKey }),
      }),
    onSuccess: () => {
      setLabel('');
      setApiKey('');
      setError(null);
      setPendingConfirm(null);
      setNotice('Key encrypted with AES-256-GCM and stored safely. The full secret is never displayed again.');
      showToast({ title: 'API key encrypted and stored', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['provider-secrets', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to save provider key.');
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/providers/secrets/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setPendingConfirm(null);
      showToast({ title: 'Stored API key deleted', tone: 'info' });
      void qc.invalidateQueries({ queryKey: ['provider-secrets', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to remove key.');
    },
  });

  return (
    <AppShell>
      <PageHeader
        title="Model providers & secret vault"
        description="Check live AI engine health and store external API keys using encrypted vault storage."
        guide={SECTION_GUIDES.providers}
      />

      {!can('secrets:read') ? (
        <AccessRestricted
          title="Provider vault is restricted for your role"
          reason="To prevent secret exposure, only authorized builders and company owners can inspect AI engine credentials."
          allowedRoles="Organization owner, AI builder, Platform administrator"
        />
      ) : (
        <>
          <ConfirmDialog
            open={Boolean(pendingConfirm)}
            title={pendingConfirm?.title ?? ''}
            description={pendingConfirm?.description ?? ''}
            consequence={pendingConfirm?.consequence}
            tone={pendingConfirm?.tone}
            confirmLabel={pendingConfirm?.confirmLabel}
            loading={saveMut.isPending || deleteMut.isPending}
            onConfirm={() => pendingConfirm?.action()}
            onCancel={() => setPendingConfirm(null)}
          />

          <ErrorBanner message={error} />
          {notice ? (
            <div className="mb-4 rounded-lg border border-emerald-600/20 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
              {notice}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-3">
            {(healthQ.data?.providers ?? []).map((p) => (
              <Card key={p.id}>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-medium text-ink">{p.id}</span>
                  <StatusPill status={p.status === 'healthy' || p.status === 'configured' ? 'healthy' : 'pending'} />
                </div>
                <div className="mt-2 text-xs text-secondary">Mode: {p.mode}</div>
              </Card>
            ))}
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <h2 className="text-base font-semibold text-ink">Encrypted provider credentials</h2>
              <p className="mt-1 text-xs leading-relaxed text-secondary">
                Only masked previews (like sk-d...9012) appear after saving. Decryption happens strictly inside the server.
              </p>
              <div className="mt-4 divide-y divide-black/[0.06]">
                {(secretsQ.data?.secrets ?? []).map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-3 py-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <KeyRound className="h-4 w-4 text-accent" strokeWidth={1.5} />
                        <span className="text-sm font-medium text-ink">{s.label}</span>
                        <span className="font-mono text-xs text-muted">{s.provider}</span>
                      </div>
                      <div className="mt-1 font-mono text-xs text-secondary">{s.key_masked}</div>
                    </div>
                    {can('secrets:write') ? (
                      <button
                        type="button"
                        aria-label={`Remove ${s.label}`}
                        onClick={() =>
                          setPendingConfirm({
                            title: `Delete secret key "${s.label}"?`,
                            description: `Permanently delete the ${s.provider} key (${s.key_masked}).`,
                            consequence: 'Assistants relying on this key will fall back or fail until a replacement is saved.',
                            tone: 'danger',
                            confirmLabel: 'Delete key',
                            action: () => deleteMut.mutate(s.id),
                          })
                        }
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-black/[0.1] text-secondary hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </Card>

            <Card className="lg:col-span-5">
              <h2 className="text-base font-semibold text-ink">Store encrypted API key</h2>
              <p className="mt-1 text-xs text-secondary">
                {can('secrets:write')
                  ? 'Save a new provider secret or overwrite an existing label cleanly.'
                  : 'Read-only view — only Organization owners can store or remove secret keys.'}
              </p>
              <div className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-ink">AI service provider</label>
                  <select
                    value={provider}
                    disabled={!can('secrets:write')}
                    onChange={(e) => setProvider(e.target.value as typeof provider)}
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] bg-surface px-3 text-sm"
                  >
                    <option value="openai">OpenAI compatible</option>
                    <option value="mock-primary">Mock Primary (built-in)</option>
                    <option value="mock-fallback">Mock Fallback (backup)</option>
                    <option value="webhook">External Webhook Secret</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink">Friendly label</label>
                  <input
                    value={label}
                    disabled={!can('secrets:write')}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Production gateway key"
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
                  />
                  <FieldHint>Helps your team identify what this key is used for.</FieldHint>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink">Secret key</label>
                  <input
                    type="password"
                    value={apiKey}
                    disabled={!can('secrets:write')}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="sk-..."
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 font-mono text-sm disabled:bg-raised"
                  />
                  <FieldHint>Encrypted immediately before saving — never shown in plain text again.</FieldHint>
                </div>
                <button
                  type="button"
                  disabled={!can('secrets:write') || saveMut.isPending || label.length < 2 || apiKey.length < 8}
                  onClick={() =>
                    setPendingConfirm({
                      title: `Encrypt & save "${label}"?`,
                      description: `Store encrypted ${provider} key inside ${tenant?.name ?? 'your workspace'}.`,
                      consequence: 'If another key exists with this same provider & label, it will be replaced.',
                      tone: 'warning',
                      confirmLabel: 'Encrypt & save key',
                      action: () => saveMut.mutate(),
                    })
                  }
                  className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" strokeWidth={1.5} />
                  Encrypt & store key
                </button>
              </div>
            </Card>
          </div>
        </>
      )}
    </AppShell>
  );
}
