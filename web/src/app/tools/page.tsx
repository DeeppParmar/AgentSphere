'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, ShieldAlert } from 'lucide-react';
import React, { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SECTION_GUIDES } from '@/components/PageGuides';
import { Card, EmptyState, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
import { ConfirmDialog, FieldHint, useToast } from '@/components/UxFeedback';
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

const CATEGORY_FRIENDLY: Record<ToolRow['category'], { label: string; help: string }> = {
  mock_crm: { label: 'CRM / Business system', help: 'Looks up or updates orders & support tickets.' },
  http_webhook: { label: 'External app link (Webhook)', help: 'Calls a verified outside URL with a signed message.' },
  compute: { label: 'Calculator / Logic helper', help: 'Runs fast deterministic calculations or formatting.' },
  retrieval: { label: 'Document search', help: 'Searches your private company knowledge library.' },
};

const SCHEMA_PRESETS: Array<{ label: string; help: string; value: string }> = [
  {
    label: 'Simple ID lookup',
    help: 'Requires one text ID (like orderId)',
    value: '{\n  "type": "object",\n  "required": ["referenceId"],\n  "properties": {\n    "referenceId": { "type": "string", "minLength": 3 }\n  }\n}',
  },
  {
    label: 'Ticket / Credit request',
    help: 'Requires orderId, reason & dollar amount',
    value: '{\n  "type": "object",\n  "required": ["orderId", "reason", "amountCents"],\n  "properties": {\n    "orderId": { "type": "string", "minLength": 3 },\n    "reason": { "type": "string", "minLength": 3 },\n    "amountCents": { "type": "number", "minimum": 1 }\n  }\n}',
  },
  {
    label: 'No inputs needed',
    help: 'Accepts an empty object',
    value: '{\n  "type": "object",\n  "properties": {}\n}',
  },
];

function summarizeSchemaFields(schema: Record<string, unknown>): string {
  const props = (schema.properties ?? {}) as Record<string, { type?: string }>;
  const reqSet = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
  const keys = Object.keys(props);
  if (keys.length === 0) return 'No input fields required';
  return keys
    .map((k) => `${k}${reqSet.has(k) ? ' (required)' : ' (optional)'}`)
    .join(' · ');
}

export default function ToolsPage() {
  const { tenant, can } = useAuth();
  const qc = useQueryClient();
  const { showToast } = useToast();

  const [toolSearch, setToolSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<'retrieval' | 'http_webhook' | 'compute' | 'mock_crm'>('mock_crm');
  const [riskLevel, setRiskLevel] = useState<'read' | 'write'>('read');
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [endpointUrl, setEndpointUrl] = useState('');
  const [schemaText, setSchemaText] = useState(SCHEMA_PRESETS[0].value);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    consequence?: string;
    tone?: 'default' | 'warning';
    confirmLabel: string;
    action: () => void;
  } | null>(null);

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
        throw new Error('Input rules must be valid JSON format (try a starter template above).');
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
      setPendingConfirm(null);
      setNotice('Tool registered and verified.');
      showToast({ title: 'Tool added to directory', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['tools', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  const toggleActiveMut = useMutation({
    mutationFn: (tool: ToolRow) =>
      apiFetch(`/api/v1/tools/${tool.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !tool.is_active }),
      }),
    onSuccess: (_res, tool) => {
      setPendingConfirm(null);
      showToast({ title: `${tool.name} ${tool.is_active ? 'disabled' : 'enabled'}`, tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['tools', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to update tool status.');
    },
  });

  const filteredTools = (toolsQ.data?.tools ?? []).filter((t) => {
    const matchesSearch = `${t.name} ${t.description}`.toLowerCase().includes(toolSearch.trim().toLowerCase());
    if (!matchesSearch) return false;
    if (statusFilter === 'active') return t.is_active;
    if (statusFilter === 'disabled') return !t.is_active;
    return true;
  });

  return (
    <AppShell>
      <PageHeader
        title="Tool registry"
        description="Actions your AI assistants can run. Each action clearly shows what it reads or changes and whether human sign-off is required."
        guide={SECTION_GUIDES.tools}
      />

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        consequence={pendingConfirm?.consequence}
        tone={pendingConfirm?.tone}
        confirmLabel={pendingConfirm?.confirmLabel}
        loading={createMut.isPending || toggleActiveMut.isPending}
        onConfirm={() => pendingConfirm?.action()}
        onCancel={() => setPendingConfirm(null)}
      />

      <ErrorBanner message={error} />
      {notice ? (
        <div className="mb-4 rounded-lg border border-emerald-600/20 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" strokeWidth={1.5} />
          <input
            value={toolSearch}
            onChange={(e) => setToolSearch(e.target.value)}
            placeholder="Search tools by name or purpose..."
            aria-label="Search tools"
            className="h-9 w-full rounded-lg border border-black/[0.12] bg-surface pl-9 pr-3 text-xs"
          />
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-black/[0.1] bg-surface p-1 text-xs">
          {(['all', 'active', 'disabled'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`rounded-md px-3 py-1 font-medium capitalize transition-colors ${
                statusFilter === tab ? 'bg-accent text-white' : 'text-secondary hover:bg-raised hover:text-ink'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          {filteredTools.length === 0 ? (
            <EmptyState
              title="No matching tools"
              description="Try clearing the search box or switching the Active/Disabled filter above."
            />
          ) : (
            filteredTools.map((t) => {
              const catInfo = CATEGORY_FRIENDLY[t.category] ?? { label: t.category, help: '' };
              const needsHumanOk = t.risk_level === 'write' || t.requires_approval;
              return (
                <Card key={t.id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-ink">{t.name}</span>
                        <StatusPill status={t.is_active ? 'active' : 'archived'} />
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                            needsHumanOk ? 'bg-amber-50 text-amber-900' : 'bg-raised text-secondary'
                          }`}
                        >
                          {needsHumanOk ? 'Makes changes · Needs human OK' : 'Safe read-only lookup'}
                        </span>
                      </div>
                      <p className="text-[13px] leading-relaxed text-ink">{t.description}</p>
                      <p className="text-xs text-secondary">
                        <strong>Category:</strong> {catInfo.label} — {catInfo.help}
                      </p>
                      <p className="text-xs text-secondary">
                        <strong>Required inputs:</strong> {summarizeSchemaFields(t.input_schema)}
                      </p>
                    </div>
                    {can('tools:write') ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            title: t.is_active ? `Disable "${t.name}"?` : `Re-enable "${t.name}"?`,
                            description: t.is_active
                              ? 'AI assistants will no longer be able to call this tool until re-enabled.'
                              : 'Assistants allowed to use this tool will be able to request it again.',
                            tone: t.is_active ? 'warning' : 'default',
                            confirmLabel: t.is_active ? 'Disable tool' : 'Enable tool',
                            action: () => toggleActiveMut.mutate(t),
                          })
                        }
                        className="h-8 rounded-lg border border-black/[0.1] bg-surface px-3 text-xs font-medium text-ink hover:bg-raised"
                      >
                        {t.is_active ? 'Disable' : 'Enable'}
                      </button>
                    ) : null}
                  </div>
                  <details className="mt-3 rounded-lg border border-black/[0.06] bg-paper px-3 py-2">
                    <summary className="cursor-pointer text-xs font-medium text-secondary hover:text-ink">
                      View technical input rules (JSON format)
                    </summary>
                    <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-secondary">
                      {JSON.stringify(t.input_schema, null, 2)}
                    </pre>
                  </details>
                </Card>
              );
            })
          )}
        </div>

        <div className="lg:col-span-5">
          <Card>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-accent" strokeWidth={1.5} />
              <h2 className="text-base font-semibold text-ink">Add a new action tool</h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-secondary">
              {can('tools:write')
                ? 'Define what an assistant is allowed to run. External webhooks automatically block local or private network URLs.'
                : 'Read-only view — only AI builders and Organization owners can register or disable tools.'}
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-ink">Short system name (lowercase & underscores)</label>
                <input
                  value={name}
                  disabled={!can('tools:write')}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="check_warranty_claim"
                  className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 font-mono text-sm disabled:bg-raised"
                />
                <FieldHint>Used internally by the AI to pick this action (e.g. lookup_order_status).</FieldHint>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink">What is this tool used for?</label>
                <input
                  value={description}
                  disabled={!can('tools:write')}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Checks whether a customer warranty claim is open"
                  className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
                />
                <FieldHint>Clear explanation helping both your team and the AI know when to use it.</FieldHint>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink">Category</label>
                  <select
                    value={category}
                    disabled={!can('tools:write')}
                    onChange={(e) => setCategory(e.target.value as typeof category)}
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] bg-surface px-2.5 text-sm"
                  >
                    <option value="mock_crm">CRM / Business system</option>
                    <option value="http_webhook">External app link</option>
                    <option value="compute">Calculator helper</option>
                    <option value="retrieval">Document lookup</option>
                  </select>
                  <FieldHint>Where this action runs.</FieldHint>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink">Safety risk level</label>
                  <select
                    value={riskLevel}
                    disabled={!can('tools:write')}
                    onChange={(e) => {
                      const v = e.target.value as typeof riskLevel;
                      setRiskLevel(v);
                      if (v === 'write') setRequiresApproval(true);
                    }}
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] bg-surface px-2.5 text-sm"
                  >
                    <option value="read">Reads data only (safe)</option>
                    <option value="write">Makes real changes (sensitive)</option>
                  </select>
                  <FieldHint>Write tools should pause for sign-off.</FieldHint>
                </div>
              </div>
              {category === 'http_webhook' ? (
                <div>
                  <label className="block text-xs font-medium text-ink">External app URL (HTTPS)</label>
                  <input
                    value={endpointUrl}
                    disabled={!can('tools:write')}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder="https://api.example.com/hooks/agentsphere"
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
                  />
                  <FieldHint>Private or localhost addresses are blocked automatically for security.</FieldHint>
                </div>
              ) : null}
              <label className="flex items-start gap-2 rounded-lg border border-black/[0.08] bg-paper p-2.5 text-xs text-secondary">
                <input
                  type="checkbox"
                  disabled={!can('tools:write')}
                  checked={requiresApproval}
                  onChange={(e) => setRequiresApproval(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#0f766e]"
                />
                <span>
                  <strong className="font-medium text-ink">Pause for human approval first</strong> — stops the AI and waits in Human Approvals before executing.
                </span>
              </label>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-ink">Expected inputs (starter presets)</label>
                  <div className="flex flex-wrap gap-1">
                    {SCHEMA_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={!can('tools:write')}
                        title={preset.help}
                        onClick={() => setSchemaText(preset.value)}
                        className="rounded border border-black/[0.1] bg-paper px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-raised disabled:opacity-50"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={schemaText}
                  disabled={!can('tools:write')}
                  onChange={(e) => setSchemaText(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-black/[0.12] p-2.5 font-mono text-xs disabled:bg-raised"
                />
                <FieldHint>Click a starter preset above so the system verifies every required field automatically.</FieldHint>
              </div>
              <button
                type="button"
                disabled={!can('tools:write') || createMut.isPending || name.length < 2 || description.length < 3}
                onClick={() =>
                  setPendingConfirm({
                    title: `Register tool "${name}"?`,
                    description: `Add this ${riskLevel === 'write' ? 'change-making (write)' : 'read-only'} tool to ${tenant?.name ?? 'your workspace'}.`,
                    consequence:
                      riskLevel === 'write' || requiresApproval
                        ? 'This tool is marked to pause for human approval before executing.'
                        : 'Read-only lookup — still must be checked on each assistant allowlist before it can be used.',
                    tone: riskLevel === 'write' ? 'warning' : 'default',
                    confirmLabel: 'Register tool',
                    action: () => createMut.mutate(),
                  })
                }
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
