'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import Link from 'next/link';
import React, { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SECTION_GUIDES } from '@/components/PageGuides';
import { Card, EmptyState, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
import { ConfirmDialog, FieldHint, useToast } from '@/components/UxFeedback';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface ApprovalRow {
  id: string;
  execution_id: string;
  agent_name: string;
  execution_input: string;
  tool_name: string;
  requested_payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  decision_note: string | null;
  created_at: string;
}

export default function ApprovalsPage() {
  const { tenant, can } = useAuth();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [pendingDecision, setPendingDecision] = useState<{
    approval: ApprovalRow;
    decision: 'approved' | 'rejected';
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const approvalsQ = useQuery({
    queryKey: ['approvals', tenant?.id],
    queryFn: () => apiFetch<{ approvals: ApprovalRow[] }>('/api/v1/approvals'),
  });

  const decideMut = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' }) =>
      apiFetch(`/api/v1/approvals/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, note: notes[id] ?? '' }),
      }),
    onSuccess: (_res, vars) => {
      setError(null);
      setPendingDecision(null);
      showToast({
        title: vars.decision === 'approved' ? 'Action approved and executed' : 'Action rejected safely',
        tone: vars.decision === 'approved' ? 'success' : 'info',
      });
      void qc.invalidateQueries({ queryKey: ['approvals', tenant?.id] });
      void qc.invalidateQueries({ queryKey: ['usage-summary', tenant?.id] });
    },
    onError: (err) => {
      setPendingDecision(null);
      setError(err instanceof ApiError ? err.message : 'Unable to record approval decision.');
    },
  });

  const rows = (approvalsQ.data?.approvals ?? []).filter((r) =>
    statusFilter === 'all' ? true : r.status === statusFilter
  );

  return (
    <AppShell>
      <PageHeader
        title="Human approvals"
        description="Sensitive AI actions pause here until an authorized team member reviews the details and approves or rejects."
        guide={SECTION_GUIDES.approvals}
      />

      <ConfirmDialog
        open={Boolean(pendingDecision)}
        title={
          pendingDecision?.decision === 'approved'
            ? `Approve and run "${pendingDecision.approval.tool_name}"?`
            : `Reject "${pendingDecision?.approval.tool_name}"?`
        }
        description={
          pendingDecision?.decision === 'approved'
            ? `This will immediately run the paused action requested by "${pendingDecision.approval.agent_name}" and log your sign-off.`
            : 'This action will stay blocked and the workflow run will be marked cancelled.'
        }
        details={
          pendingDecision
            ? Object.entries(pendingDecision.approval.requested_payload).map(
                ([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`
              )
            : undefined
        }
        consequence={
          pendingDecision?.decision === 'approved'
            ? 'Once approved, this action executes immediately and your name is permanently recorded in the audit log.'
            : undefined
        }
        tone={pendingDecision?.decision === 'rejected' ? 'danger' : 'warning'}
        confirmLabel={pendingDecision?.decision === 'approved' ? 'Confirm & run action' : 'Confirm rejection'}
        loading={decideMut.isPending}
        onConfirm={() => {
          if (pendingDecision) {
            decideMut.mutate({ id: pendingDecision.approval.id, decision: pendingDecision.decision });
          }
        }}
        onCancel={() => setPendingDecision(null)}
      />

      <ErrorBanner message={error} />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-black/[0.1] bg-surface p-1 text-xs">
          {(
            [
              { id: 'all', label: 'All requests' },
              { id: 'pending', label: 'Waiting for review' },
              { id: 'approved', label: 'Approved' },
              { id: 'rejected', label: 'Rejected' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-md px-3 py-1 font-medium transition-colors ${
                statusFilter === f.id ? 'bg-accent text-white' : 'text-secondary hover:bg-raised hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        {!can('approvals:decide') ? (
          <span className="text-xs font-medium text-secondary">
            Read-only view — only Workflow operators and Organization owners can approve actions.
          </span>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No approval requests match this view"
          description="When an agent requests a sensitive action such as issuing a credit or support ticket, it pauses safely here for sign-off."
        />
      ) : (
        <div className="space-y-4">
          {rows.map((ap) => (
            <Card key={ap.id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-ink">{ap.agent_name}</span>
                    <span className="rounded bg-raised px-2 py-0.5 font-mono text-xs text-accent">{ap.tool_name}</span>
                    <StatusPill status={ap.status} />
                  </div>
                  <p className="text-[13px] text-secondary">Original request: {ap.execution_input}</p>
                </div>
                <Link
                  href={`/executions?id=${ap.execution_id}`}
                  className="text-xs font-medium text-accent hover:underline"
                >
                  Inspect trace
                </Link>
              </div>

              <div className="mt-3 rounded-lg border border-black/[0.08] bg-paper p-3.5">
                <div className="text-xs font-semibold uppercase tracking-wide text-secondary">Requested action details</div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {Object.entries(ap.requested_payload).map(([key, val]) => (
                    <div key={key} className="rounded border border-black/[0.06] bg-surface px-2.5 py-1.5 text-xs">
                      <span className="font-medium text-secondary">{key}: </span>
                      <span className="font-mono text-ink">{typeof val === 'object' ? JSON.stringify(val) : String(val)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {ap.status === 'pending' && can('approvals:decide') ? (
                <div className="mt-4">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      value={notes[ap.id] ?? ''}
                      onChange={(e) => setNotes({ ...notes, [ap.id]: e.target.value })}
                      placeholder="Optional reviewer note (saved in audit log)"
                      className="h-9 flex-1 rounded-lg border border-black/[0.12] px-3 text-sm"
                    />
                    <button
                      type="button"
                      disabled={decideMut.isPending}
                      onClick={() => setPendingDecision({ approval: ap, decision: 'approved' })}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                    >
                      <Check className="h-4 w-4" strokeWidth={1.5} />
                      Approve & execute
                    </button>
                    <button
                      type="button"
                      disabled={decideMut.isPending}
                      onClick={() => setPendingDecision({ approval: ap, decision: 'rejected' })}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-red-600/20 bg-red-50 px-4 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
                    >
                      <X className="h-4 w-4" strokeWidth={1.5} />
                      Reject
                    </button>
                  </div>
                  <FieldHint>Clicking Approve &amp; execute opens a final confirmation summary before running.</FieldHint>
                </div>
              ) : ap.decision_note ? (
                <div className="mt-3 text-xs text-secondary">Reviewer note: {ap.decision_note}</div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </AppShell>
  );
}
