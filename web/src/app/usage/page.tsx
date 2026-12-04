'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Save } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SECTION_GUIDES } from '@/components/PageGuides';
import { Card, ErrorBanner, PageHeader, StatCard, StatusPill } from '@/components/UiPrimitives';
import { ConfirmDialog, FieldHint, useToast } from '@/components/UxFeedback';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface InvoiceRow {
  id: string;
  period_month: string;
  plan: string;
  base_fee_cents: number;
  usage_fee_cents: number;
  total_cents: number;
  tokens_billed: number;
  runs_billed: number;
  status: string;
}

export default function UsagePage() {
  const { tenant, can } = useAuth();
  const qc = useQueryClient();
  const { showToast } = useToast();

  const [dailyLimit, setDailyLimit] = useState(120000);
  const [monthlyLimit, setMonthlyLimit] = useState(2500000);
  const [budgetCents, setBudgetCents] = useState(19900);
  const [maxConcurrent, setMaxConcurrent] = useState(8);
  const [selectedPlan, setSelectedPlan] = useState<'starter' | 'growth' | 'enterprise'>('growth');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    details?: string[];
    tone?: 'default' | 'warning';
    confirmLabel: string;
    action: () => void;
  } | null>(null);

  const summaryQ = useQuery({
    queryKey: ['usage-summary', tenant?.id],
    queryFn: () =>
      apiFetch<{
        limits: {
          plan: 'starter' | 'growth' | 'enterprise';
          daily_token_limit: number;
          monthly_token_limit: number;
          monthly_budget_cents: number;
          max_concurrent_runs: number;
        };
        today: { tokensUsed: number; costCents: number; executionsCount: number };
        month: { tokensUsed: number; costCents: number; executionsCount: number };
      }>('/api/v1/usage/summary'),
  });

  const invoicesQ = useQuery({
    queryKey: ['billing-invoices', tenant?.id],
    queryFn: () => apiFetch<{ invoices: InvoiceRow[]; simulationNotice: string }>('/api/v1/usage/billing/invoices'),
  });

  useEffect(() => {
    if (summaryQ.data?.limits) {
      setDailyLimit(summaryQ.data.limits.daily_token_limit);
      setMonthlyLimit(summaryQ.data.limits.monthly_token_limit);
      setBudgetCents(summaryQ.data.limits.monthly_budget_cents);
      setMaxConcurrent(summaryQ.data.limits.max_concurrent_runs);
      setSelectedPlan(summaryQ.data.limits.plan);
    }
  }, [summaryQ.data]);

  const saveLimitsMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/tenants/current', {
        method: 'PATCH',
        body: JSON.stringify({
          dailyTokenLimit: dailyLimit,
          monthlyTokenLimit: monthlyLimit,
          monthlyBudgetCents: budgetCents,
          maxConcurrentRuns: maxConcurrent,
        }),
      }),
    onSuccess: () => {
      setError(null);
      setPendingConfirm(null);
      setNotice('Usage limits saved and enforced on all subsequent runs.');
      showToast({ title: 'Organization limits updated', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['usage-summary', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to save limits.');
    },
  });

  const simulateMut = useMutation({
    mutationFn: (markPaid: boolean) =>
      apiFetch('/api/v1/usage/billing/simulate', {
        method: 'POST',
        body: JSON.stringify({ plan: selectedPlan, markPaid }),
      }),
    onSuccess: () => {
      setError(null);
      setPendingConfirm(null);
      setNotice('Practice billing statement updated.');
      showToast({ title: 'Practice invoice updated', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['billing-invoices', tenant?.id] });
      void qc.invalidateQueries({ queryKey: ['usage-summary', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to simulate billing.');
    },
  });

  return (
    <AppShell>
      <PageHeader
        title="Usage limits & billing simulation"
        description="Control daily AI usage ceilings, simultaneous run limits, and practice monthly statements safely."
        guide={SECTION_GUIDES.usage}
      />

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        details={pendingConfirm?.details}
        tone={pendingConfirm?.tone}
        confirmLabel={pendingConfirm?.confirmLabel}
        loading={saveLimitsMut.isPending || simulateMut.isPending}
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
        <StatCard
          label="Today's token usage"
          value={(summaryQ.data?.today.tokensUsed ?? 0).toLocaleString()}
          comparison={`Daily cap ${dailyLimit.toLocaleString()} tokens`}
          accent
        />
        <StatCard
          label="Monthly runs"
          value={String(summaryQ.data?.month.executionsCount ?? 0)}
          comparison={`Max ${maxConcurrent} concurrent runs`}
        />
        <StatCard
          label="Current plan"
          value={selectedPlan.charAt(0).toUpperCase() + selectedPlan.slice(1)}
          comparison="Simulated billing mode"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <h2 className="text-base font-semibold text-ink">Hard usage limits</h2>
          <p className="mt-1 text-xs leading-relaxed text-secondary">
            {can('billing:manage')
              ? 'New AI runs are blocked automatically before exceeding these caps.'
              : 'Read-only preview — only Organization owners can adjust budget caps or plan settings.'}
          </p>
          <div className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-ink">Daily AI usage cap (tokens)</label>
              <input
                type="number"
                value={dailyLimit}
                disabled={!can('billing:manage')}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm tabular-nums disabled:bg-raised"
              />
              <FieldHint>Stops extra traffic after ~{Math.round((dailyLimit * 0.75) / 1000).toLocaleString()}k words per day.</FieldHint>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">Monthly AI usage cap (tokens)</label>
              <input
                type="number"
                value={monthlyLimit}
                disabled={!can('billing:manage')}
                onChange={(e) => setMonthlyLimit(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm tabular-nums disabled:bg-raised"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">
                Monthly budget cap (cents · equals ${(budgetCents / 100).toFixed(2)})
              </label>
              <input
                type="number"
                value={budgetCents}
                disabled={!can('billing:manage')}
                onChange={(e) => setBudgetCents(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm tabular-nums disabled:bg-raised"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">Simultaneous runs allowed</label>
              <input
                type="number"
                value={maxConcurrent}
                disabled={!can('billing:manage')}
                onChange={(e) => setMaxConcurrent(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm tabular-nums disabled:bg-raised"
              />
              <FieldHint>Prevents too many parallel workflow runs at once.</FieldHint>
            </div>
            {can('billing:manage') ? (
              <button
                type="button"
                disabled={saveLimitsMut.isPending}
                onClick={() =>
                  setPendingConfirm({
                    title: 'Update organization usage limits?',
                    description: 'These limits take effect immediately on all subsequent AI runs.',
                    details: [
                      `Daily cap: ${dailyLimit.toLocaleString()} tokens`,
                      `Monthly cap: ${monthlyLimit.toLocaleString()} tokens`,
                      `Monthly spend ceiling: $${(budgetCents / 100).toFixed(2)}`,
                      `Max parallel runs: ${maxConcurrent}`,
                    ],
                    tone: 'warning',
                    confirmLabel: 'Save usage limits',
                    action: () => saveLimitsMut.mutate(),
                  })
                }
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              >
                <Save className="h-4 w-4" strokeWidth={1.5} />
                Save usage limits
              </button>
            ) : null}
          </div>
        </Card>

        <Card className="lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] pb-3">
            <div>
              <h2 className="text-base font-medium text-ink">Billing simulation</h2>
              <p className="text-xs text-secondary">{invoicesQ.data?.simulationNotice}</p>
            </div>
            {can('billing:manage') ? (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Simulated plan"
                  value={selectedPlan}
                  onChange={(e) => setSelectedPlan(e.target.value as typeof selectedPlan)}
                  className="h-8 rounded-lg border border-black/[0.12] bg-surface px-2.5 text-xs"
                >
                  <option value="starter">Starter ($29/mo)</option>
                  <option value="growth">Growth ($99/mo)</option>
                  <option value="enterprise">Enterprise ($299/mo)</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setPendingConfirm({
                      title: 'Recalculate practice statement?',
                      description: `Switch simulated plan to "${selectedPlan}" and refresh this month's practice invoice.`,
                      confirmLabel: 'Recalculate',
                      action: () => simulateMut.mutate(false),
                    })
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-black/[0.1] bg-raised px-3 text-xs font-medium text-ink hover:bg-black/[0.05]"
                >
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Recalculate
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPendingConfirm({
                      title: 'Mark practice invoice as paid?',
                      description: `Updates the current "${selectedPlan}" statement status to Paid (Practice). Zero real money is charged.`,
                      confirmLabel: 'Mark paid (practice)',
                      action: () => simulateMut.mutate(true),
                    })
                  }
                  className="inline-flex h-8 items-center rounded-lg bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover"
                >
                  Mark simulated paid
                </button>
              </div>
            ) : null}
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-black/[0.08] text-xs font-medium text-muted">
                  <th className="py-2 pr-4">Period</th>
                  <th className="py-2 pr-4">Plan</th>
                  <th className="py-2 pr-4 text-right">Tokens</th>
                  <th className="py-2 pr-4 text-right">Total</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06]">
                {(invoicesQ.data?.invoices ?? []).map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-3 pr-4 font-mono text-xs text-ink tabular-nums">{inv.period_month}</td>
                    <td className="py-3 pr-4 capitalize text-secondary">{inv.plan}</td>
                    <td className="py-3 pr-4 text-right font-mono text-xs text-ink tabular-nums">
                      {inv.tokens_billed.toLocaleString()}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-xs font-medium text-ink tabular-nums">
                      ${(inv.total_cents / 100).toFixed(2)}
                    </td>
                    <td className="py-3">
                      <StatusPill status={inv.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
