'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, StopCircle } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SECTION_GUIDES } from '@/components/PageGuides';
import { Card, EmptyState, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
import { ConfirmDialog, CopyButton, useToast } from '@/components/UxFeedback';
import { WorkflowGraph, type WorkflowDefinition } from '@/components/WorkflowGraph';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const STEP_LABELS: Record<string, string> = {
  knowledge_retrieval: 'Searched company knowledge',
  model_call: 'AI analyzed & planned reply',
  tool_call: 'Ran approved action tool',
  approval_gate: 'Paused for human approval',
  output: 'Delivered final answer',
};

interface ExecutionSummary {
  id: string;
  agent_name: string;
  input_text: string;
  output_text: string | null;
  status: string;
  total_tokens: number;
  cost_cents: string;
  error_message: string | null;
  created_at: string;
}

interface ExecutionDetail {
  execution: ExecutionSummary & { workflow_definition: WorkflowDefinition; correlation_id: string };
  steps: Array<{
    id: string;
    step_index: number;
    step_type: string;
    node_id: string | null;
    status: string;
    tool_name?: string | null;
    input_payload: Record<string, unknown>;
    output_payload: Record<string, unknown>;
    tokens_used: number;
    latency_ms: number;
  }>;
}

function ExecutionsInner() {
  const { tenant, can } = useAuth();
  const params = useSearchParams();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(params.get('id'));
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'waiting_approval' | 'completed' | 'failed'>('all');
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const listQ = useQuery({
    queryKey: ['executions', tenant?.id],
    queryFn: () => apiFetch<{ executions: ExecutionSummary[] }>('/api/v1/executions?limit=25'),
  });

  useEffect(() => {
    const paramId = params.get('id');
    if (paramId) {
      setSelectedId(paramId);
    } else if (!selectedId && listQ.data?.executions[0]) {
      setSelectedId(listQ.data.executions[0].id);
    }
  }, [params, listQ.data, selectedId]);

  const detailQ = useQuery({
    queryKey: ['execution-detail', tenant?.id, selectedId],
    enabled: Boolean(selectedId),
    queryFn: () => apiFetch<ExecutionDetail>(`/api/v1/executions/${selectedId}`),
  });

  const cancelMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/executions/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      setError(null);
      setCancelTargetId(null);
      showToast({ title: 'Workflow run cancelled', tone: 'info' });
      void qc.invalidateQueries({ queryKey: ['executions', tenant?.id] });
      void qc.invalidateQueries({ queryKey: ['execution-detail', tenant?.id, selectedId] });
    },
    onError: (err) => {
      setCancelTargetId(null);
      setError(err instanceof ApiError ? err.message : 'Unable to cancel execution.');
    },
  });

  const detail = detailQ.data;
  const visibleExecs = (listQ.data?.executions ?? []).filter((ex) => {
    const matchesText = `${ex.agent_name} ${ex.input_text}`.toLowerCase().includes(searchText.trim().toLowerCase());
    if (!matchesText) return false;
    if (statusFilter !== 'all' && ex.status !== statusFilter) return false;
    return true;
  });

  return (
    <AppShell>
      <PageHeader
        title="Execution traces"
        description="Follow every workflow run step by step—what company documents were used, what paused for approval, and final answers."
        guide={SECTION_GUIDES.executions}
      />

      <ConfirmDialog
        open={Boolean(cancelTargetId)}
        title="Cancel this workflow run?"
        description="Stopping this run immediately marks it as cancelled and rejects any pending tool execution for this run."
        tone="danger"
        confirmLabel="Cancel run"
        loading={cancelMut.isPending}
        onConfirm={() => {
          if (cancelTargetId) cancelMut.mutate(cancelTargetId);
        }}
        onCancel={() => setCancelTargetId(null)}
      />

      <ErrorBanner message={error} />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" strokeWidth={1.5} />
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search runs by question or assistant..."
            aria-label="Search executions"
            className="h-9 w-full rounded-lg border border-black/[0.12] bg-surface pl-9 pr-3 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-black/[0.1] bg-surface p-1 text-xs">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'waiting_approval', label: 'Needs approval' },
              { id: 'completed', label: 'Completed' },
              { id: 'failed', label: 'Failed' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                statusFilter === f.id ? 'bg-accent text-white' : 'text-secondary hover:bg-raised hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-2.5 lg:col-span-4">
          {visibleExecs.length === 0 ? (
            <EmptyState
              title="No matching workflow runs"
              description="Adjust your search or status filter, or start a new run from Agents & Workflows."
            />
          ) : (
            visibleExecs.map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => setSelectedId(ex.id)}
                className={`w-full rounded-xl border p-4 text-left transition-colors ${
                  selectedId === ex.id
                    ? 'border-accent bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.05)]'
                    : 'border-black/[0.08] bg-surface hover:bg-raised/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-ink">{ex.agent_name}</span>
                  <StatusPill status={ex.status} />
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-secondary">{ex.input_text}</p>
                <div className="mt-2 font-mono text-[11px] text-muted tabular-nums">
                  {ex.total_tokens.toLocaleString()} tokens · ${(Number(ex.cost_cents) / 100).toFixed(4)}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="space-y-6 lg:col-span-8">
          {detail ? (
            <>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-ink">{detail.execution.agent_name}</h2>
                      <StatusPill status={detail.execution.status} />
                      <CopyButton value={detail.execution.correlation_id} label="Copy Trace ID" />
                    </div>
                    <p className="mt-1.5 text-sm text-secondary">{detail.execution.input_text}</p>
                    <div className="mt-2 font-mono text-xs text-muted tabular-nums">
                      Trace {detail.execution.correlation_id} · {detail.execution.total_tokens.toLocaleString()} tokens
                    </div>
                  </div>
                  {can('executions:run') &&
                  ['queued', 'running', 'waiting_approval'].includes(detail.execution.status) ? (
                    <button
                      type="button"
                      onClick={() => setCancelTargetId(detail.execution.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-600/20 bg-red-50 px-3 text-xs font-medium text-red-700 hover:bg-red-100"
                    >
                      <StopCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Cancel run
                    </button>
                  ) : null}
                </div>

                {detail.execution.output_text ? (
                  <div className="mt-4 rounded-lg border border-black/[0.08] bg-paper p-3.5">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wide text-secondary">Final reply</span>
                      <CopyButton value={detail.execution.output_text} label="Copy reply" />
                    </div>
                    <div className="text-sm leading-relaxed text-ink">{detail.execution.output_text}</div>
                  </div>
                ) : null}
                {detail.execution.error_message ? (
                  <div className="mt-3 rounded-lg border border-red-600/20 bg-red-50 p-3 text-xs text-red-800">
                    {detail.execution.error_message}
                  </div>
                ) : null}
              </Card>

              {detail.execution.workflow_definition?.nodes?.length ? (
                <WorkflowGraph
                  definition={detail.execution.workflow_definition}
                  stepOverlays={detail.steps.map((s) => ({
                    nodeId: s.node_id,
                    status: s.status,
                    latencyMs: s.latency_ms,
                    tokensUsed: s.tokens_used,
                  }))}
                  readOnly
                />
              ) : null}

              <Card>
                <h3 className="text-sm font-semibold text-ink">Step-by-step execution log</h3>
                <p className="mt-0.5 text-xs text-secondary">Every automated check and tool call recorded in order.</p>
                <div className="mt-3 space-y-3">
                  {detail.steps.map((s) => (
                    <div key={s.id} className="rounded-lg border border-black/[0.08] bg-paper p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-medium text-accent">Step {s.step_index + 1}</span>
                          <span className="text-xs font-semibold text-ink">
                            {STEP_LABELS[s.step_type] ?? s.step_type.replaceAll('_', ' ')}
                            {s.tool_name ? ` (${s.tool_name})` : ''}
                          </span>
                          <StatusPill status={s.status} />
                        </div>
                        <span className="font-mono text-xs text-muted tabular-nums">
                          {s.tokens_used} tokens · {s.latency_ms} ms
                        </span>
                      </div>
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium text-secondary hover:text-ink">
                          View technical step data (JSON)
                        </summary>
                        <pre className="mt-2 overflow-x-auto rounded border border-black/[0.06] bg-surface p-2 text-[11px] text-secondary">
                          {JSON.stringify({ input: s.input_payload, output: s.output_payload }, null, 2)}
                        </pre>
                      </details>
                    </div>
                  ))}
                </div>
              </Card>
            </>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}

export default function ExecutionsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-secondary">Loading execution traces...</div>}>
      <ExecutionsInner />
    </Suspense>
  );
}
