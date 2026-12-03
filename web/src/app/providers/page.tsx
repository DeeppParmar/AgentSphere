'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Card, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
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

  const [provider, setProvider] = useState<'openai' | 'mock-primary' | 'mock-fallback' | 'webhook'>('openai');
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const healthQ = useQuery({
    queryKey: ['provider-health', tenant?.id],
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
      setNotice('Key encrypted with AES-256-GCM and stored safely. Plaintext is never returned.');
      void qc.invalidateQueries({ queryKey: ['provider-secrets', tenant?.id] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Unable to save provider key.'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/providers/secrets/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['provider-secrets', tenant?.id] }),
  });

  return (
    <AppShell>
      <PageHeader
        title="Model providers & secret vault"
        description="Manage encrypted AI provider keys and inspect FastAPI gateway availability and fallback readiness."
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
          <h2 className="text-base font-medium text-ink">Encrypted provider credentials</h2>
          <p className="mt-1 text-xs text-secondary">
            Only masked previews appear after saving. Decryption happens strictly inside server execution boundaries.
          </p>
          {can('secrets:read') ? (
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
                      onClick={() => deleteMut.mutate(s.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-black/[0.1] text-secondary hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-xs text-muted">
              Your role cannot view or manage provider credentials.
            </p>
          )}
        </Card>

        <Card className="lg:col-span-5">
          <h2 className="text-base font-medium text-ink">Store encrypted API key</h2>
          <div className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-ink">Provider</label>
              <select
                value={provider}
                disabled={!can('secrets:write')}
                onChange={(e) => setProvider(e.target.value as typeof provider)}
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] bg-surface px-3 text-sm"
              >
                <option value="openai">OpenAI compatible</option>
                <option value="mock-primary">Mock Primary</option>
                <option value="mock-fallback">Mock Fallback</option>
                <option value="webhook">External Webhook Secret</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">Label</label>
              <input
                value={label}
                disabled={!can('secrets:write')}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Production gateway key"
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
              />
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
            </div>
            <button
              type="button"
              disabled={!can('secrets:write') || saveMut.isPending || label.length < 2 || apiKey.length < 8}
              onClick={() => saveMut.mutate()}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
            >
              <Plus className="h-4 w-4" strokeWidth={1.5} />
              Encrypt & store key
            </button>
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
