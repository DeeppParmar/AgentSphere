'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ShieldAlert } from 'lucide-react';
import React, { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Card, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface ToolRow {
  id: string;
  name: string;
  description: string;
  category: 'retrieval' | 'http_webhook' | 'compute' | 'mock_crm';
  risk_level: 'read' | 'write';
  requires_approval: boolean;
  endpoint_url: string | null;
  input_schema: Record<string, unknown>;
  idempotent: boolean;
  is_active: boolean;
}

export default function ToolsPage() {
  const { tenant, can } = useAuth();
  const qc = useQueryClient();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<'retrieval' | 'http_webhook' | 'compute' | 'mock_crm'>('mock_crm');
  const [riskLevel, setRiskLevel] = useState<'read' | 'write'>('read');
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [endpointUrl, setEndpointUrl] = useState('');
  const [schemaText, setSchemaText] = useState(
    '{\n  "type": "object",\n  "required": ["referenceId"],\n  "properties": {\n    "referenceId": { "type": "string", "minLength": 3 }\n  }\n}'
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const toolsQ = useQuery({
    queryKey: ['tools', tenant?.id],
    queryFn: () => apiFetch<{ tools: ToolRow[] }>('/api/v1/tools'),
  });

  const createMut = useMutation({
    mutationFn: () => {
      let parsedSchema: Record<string, unknown>;
      try {
        parsedSchema = JSON.parse(schemaText);
      } catch {
        throw new Error('Input contract must be valid JSON.');
      }
      return apiFetch('/api/v1/tools', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description,
          category,
          riskLevel,
          requiresApproval,
          endpointUrl: category === 'http_webhook' ? endpointUrl : null,
          inputSchema: parsedSchema,
          idempotent: true,
        }),
      });
    },
    onSuccess: () => {
      setName('');
      setDescription('');
      setEndpointUrl('');
      setError(null);
      setNotice('Tool registered and verified.');
      void qc.invalidateQueries({ queryKey: ['tools', tenant?.id] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : (err as Error).message),
  });

  const toggleActiveMut = useMutation({
    mutationFn: (tool: ToolRow) =>
      apiFetch(`/api/v1/tools/${tool.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !tool.is_active }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['tools', tenant?.id] }),
  });

  return (
    <AppShell>
      <PageHeader
        title="Tool registry"
        description="Actions your agents can perform. Every tool has a strict input contract and safety policy."
      />

      <ErrorBanner message={error} />
      {notice ? (
        <div className="mb-4 rounded-lg border border-emerald-600/20 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          {(toolsQ.data?.tools ?? []).map((t) => (
            <Card key={t.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-medium text-ink">{t.name}</span>
                    <StatusPill status={t.is_active ? 'active' : 'archived'} />
                    <span className="rounded bg-raised px-2 py-0.5 text-[11px] text-secondary">
                      {t.risk_level === 'write' || t.requires_approval ? 'Requires approval' : 'Read-only'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-secondary">{t.description}</p>
                </div>
                {can('tools:write') ? (
                  <button
                    type="button"
                    onClick={() => toggleActiveMut.mutate(t)}
                    className="h-8 rounded-lg border border-black/[0.1] px-3 text-xs font-medium text-secondary hover:bg-raised"
                  >
                    {t.is_active ? 'Disable' : 'Enable'}
                  </button>
                ) : null}
              </div>
              <pre className="mt-3 overflow-x-auto rounded-lg border border-black/[0.06] bg-paper p-3 font-mono text-[11px] text-secondary">
                {JSON.stringify(t.input_schema, null, 2)}
              </pre>
            </Card>
          ))}
        </div>

        <div className="lg:col-span-5">
          <Card>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-accent" strokeWidth={1.5} />
              <h2 className="text-base font-medium text-ink">Register a tool</h2>
            </div>
            <p className="mt-1 text-xs text-secondary">
              External webhooks automatically block private or localhost addresses to protect internal systems.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-ink">Tool identifier (snake_case)</label>
                <input
                  value={name}
                  disabled={!can('tools:write')}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="check_warranty_claim"
                  className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 font-mono text-sm disabled:bg-raised"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink">Plain-English description</label>
                <input
                  value={description}
                  disabled={!can('tools:write')}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Checks whether a customer warranty claim is open"
                  className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink">Type</label>
                  <select
                    value={category}
                    disabled={!can('tools:write')}
                    onChange={(e) => setCategory(e.target.value as typeof category)}
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] bg-surface px-2.5 text-sm"
                  >
                    <option value="mock_crm">CRM adapter</option>
                    <option value="http_webhook">External webhook</option>
                    <option value="compute">Compute helper</option>
                    <option value="retrieval">Knowledge lookup</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink">Risk level</label>
                  <select
                    value={riskLevel}
                    disabled={!can('tools:write')}
                    onChange={(e) => setRiskLevel(e.target.value as typeof riskLevel)}
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] bg-surface px-2.5 text-sm"
                  >
                    <option value="read">Read-only</option>
                    <option value="write">Write / mutating</option>
                  </select>
                </div>
              </div>
              {category === 'http_webhook' ? (
                <div>
                  <label className="block text-xs font-medium text-ink">Webhook endpoint URL</label>
                  <input
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder="https://api.example.com/hooks/agentsphere"
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm"
                  />
                </div>
              ) : null}
              <label className="flex items-center gap-2 text-xs text-secondary">
                <input
                  type="checkbox"
                  checked={requiresApproval}
                  onChange={(e) => setRequiresApproval(e.target.checked)}
                  className="h-4 w-4 accent-[#0f766e]"
                />
                Pause and require human approval before running
              </label>
              <div>
                <label className="block text-xs font-medium text-ink">Input JSON schema</label>
                <textarea
                  rows={5}
                  value={schemaText}
                  disabled={!can('tools:write')}
                  onChange={(e) => setSchemaText(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-black/[0.12] p-2.5 font-mono text-xs disabled:bg-raised"
                />
              </div>
              <button
                type="button"
                disabled={!can('tools:write') || createMut.isPending || name.length < 2}
                onClick={() => createMut.mutate()}
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              >
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                {createMut.isPending ? 'Registering...' : 'Register tool'}
              </button>
            </div>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
