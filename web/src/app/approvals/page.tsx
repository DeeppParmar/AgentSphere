'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import Link from 'next/link';
import React, { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Card, EmptyState, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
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
  const [notes, setNotes] = useState<Record<string, string>>({});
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
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['approvals', tenant?.id] });
      void qc.invalidateQueries({ queryKey: ['usage-summary', tenant?.id] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Unable to record approval decision.'),
  });

  const rows = approvalsQ.data?.approvals ?? [];

  return (
    <AppShell>
      <PageHeader
        title="Human approvals"
        description="Sensitive write actions pause here until an authorized reviewer approves or rejects the payload."
      />

      <ErrorBanner message={error} />

      {rows.length === 0 ? (
        <EmptyState
          title="No approval requests yet"
          description="When an agent requests a write tool such as creating a refund ticket, it pauses safely here for sign-off."
        />
      ) : (
        <div className="space-y-4">
          {rows.map((ap) => (
            <Card key={ap.id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-ink">{ap.agent_name}</span>
                    <span className="font-mono text-xs text-accent">{ap.tool_name}</span>
                    <StatusPill status={ap.status} />
                  </div>
                  <p className="text-xs text-secondary">Request: {ap.execution_input}</p>
                </div>
                <Link
                  href={`/executions?id=${ap.execution_id}`}
                  className="text-xs font-medium text-accent hover:underline"
                >
                  Inspect trace
                </Link>
              </div>

              <pre className="mt-3 overflow-x-auto rounded-lg border border-black/[0.06] bg-paper p-3 font-mono text-xs text-ink">
                {JSON.stringify(ap.requested_payload, null, 2)}
              </pre>

              {ap.status === 'pending' && can('approvals:decide') ? (
                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input
                    value={notes[ap.id] ?? ''}
                    onChange={(e) => setNotes({ ...notes, [ap.id]: e.target.value })}
                    placeholder="Optional reviewer note"
                    className="h-9 flex-1 rounded-lg border border-black/[0.12] px-3 text-sm"
                  />
                  <button
                    type="button"
                    disabled={decideMut.isPending}
                    onClick={() => decideMut.mutate({ id: ap.id, decision: 'approved' })}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" strokeWidth={1.5} />
                    Approve & execute
                  </button>
                  <button
                    type="button"
                    disabled={decideMut.isPending}
                    onClick={() => decideMut.mutate({ id: ap.id, decision: 'rejected' })}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-red-600/20 bg-red-50 px-4 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
                  >
                    <X className="h-4 w-4" strokeWidth={1.5} />
                    Reject
                  </button>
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
