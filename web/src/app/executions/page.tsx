'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StopCircle } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Card, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
import { WorkflowGraph, type WorkflowDefinition } from '@/components/WorkflowGraph';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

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
  const [selectedId, setSelectedId] = useState<string | null>(params.get('id'));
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
      void qc.invalidateQueries({ queryKey: ['executions', tenant?.id] });
      void qc.invalidateQueries({ queryKey: ['execution-detail', tenant?.id, selectedId] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Unable to cancel execution.'),
  });

  const detail = detailQ.data;

  return (
    <AppShell>
      <PageHeader
        title="Execution traces"
        description="Inspect every workflow run step by step, including knowledge lookups, tool checks, and latency."
      />

      <ErrorBanner message={error} />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-2.5 lg:col-span-4">
          {(listQ.data?.executions ?? []).map((ex) => (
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
          ))}
        </div>

        <div className="space-y-6 lg:col-span-8">
          {detail ? (
            <>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-medium text-ink">{detail.execution.agent_name}</h2>
                      <StatusPill status={detail.execution.status} />
                    </div>
                    <p className="mt-1 text-sm text-secondary">{detail.execution.input_text}</p>
                    <div className="mt-2 font-mono text-xs text-muted tabular-nums">
                      Trace {detail.execution.correlation_id} · {detail.execution.total_tokens.toLocaleString()} tokens
                    </div>
                  </div>
                  {can('executions:run') &&
                  ['queued', 'running', 'waiting_approval'].includes(detail.execution.status) ? (
                    <button
                      type="button"
                      onClick={() => cancelMut.mutate(detail.execution.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-600/20 bg-red-50 px-3 text-xs font-medium text-red-700 hover:bg-red-100"
                    >
                      <StopCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Cancel run
                    </button>
                  ) : null}
                </div>

                {detail.execution.output_text ? (
                  <div className="mt-4 rounded-lg border border-black/[0.08] bg-paper p-3 text-sm text-ink">
                    {detail.execution.output_text}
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
                <h3 className="text-sm font-medium text-ink">Step-by-step execution log</h3>
                <div className="mt-3 space-y-3">
                  {detail.steps.map((s) => (
                    <div key={s.id} className="rounded-lg border border-black/[0.08] bg-paper p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-muted">Step {s.step_index + 1}</span>
                          <span className="text-xs font-medium text-ink">
                            {s.step_type.replaceAll('_', ' ')}
                            {s.tool_name ? ` (${s.tool_name})` : ''}
                          </span>
                          <StatusPill status={s.status} />
                        </div>
                        <span className="font-mono text-xs text-muted tabular-nums">
                          {s.tokens_used} tok · {s.latency_ms} ms
                        </span>
                      </div>
                      <pre className="mt-2 overflow-x-auto text-[11px] text-secondary">
                        {JSON.stringify({ input: s.input_payload, output: s.output_payload }, null, 2)}
                      </pre>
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
