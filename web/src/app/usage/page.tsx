'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, Download, FileText, Receipt, RefreshCw, Save, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SECTION_GUIDES } from '@/components/PageGuides';
import { Card, ErrorBanner, PageHeader, StatCard, StatusPill } from '@/components/UiPrimitives';
import { ConfirmDialog, CopyButton, FieldHint, useToast } from '@/components/UxFeedback';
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
  generated_at?: string;
}

interface PlanSpec {
  label: string;
  baseFeeCents: number;
  includedTokens: number;
  overagePer1kCents: number;
  summary: string;
}

function UsageProgressBar({
  label,
  used,
  limit,
  formatValue,
}: {
  label: string;
  used: number;
  limit: number;
  formatValue?: (n: number) => string;
}) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const barColor = pct >= 90 ? 'bg-red-600' : pct >= 70 ? 'bg-amber-500' : 'bg-accent';
  const fmt = formatValue ?? ((n: number) => n.toLocaleString());

  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-ink">{label}</span>
        <span className="font-mono text-secondary tabular-nums">
          {fmt(used)} / {fmt(limit)} ({pct}%)
        </span>
      </div>
      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-raised">
        <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function UsagePage() {
  const { tenant, can } = useAuth();
  const qc = useQueryClient();
  const { showToast } = useToast();

  const [dailyLimit, setDailyLimit] = useState(120000);
  const [monthlyLimit, setMonthlyLimit] = useState(2500000);
  const [budgetDollars, setBudgetDollars] = useState('199.00');
  const [maxConcurrent, setMaxConcurrent] = useState(8);
  const [selectedPlan, setSelectedPlan] = useState<'starter' | 'growth' | 'enterprise'>('growth');
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    consequence?: string;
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
    queryFn: () =>
      apiFetch<{
        invoices: InvoiceRow[];
        planCatalog?: Record<'starter' | 'growth' | 'enterprise', PlanSpec>;
        simulationNotice: string;
      }>('/api/v1/usage/billing/invoices'),
  });

  useEffect(() => {
    if (summaryQ.data?.limits) {
      setDailyLimit(summaryQ.data.limits.daily_token_limit);
      setMonthlyLimit(summaryQ.data.limits.monthly_token_limit);
      setBudgetDollars((summaryQ.data.limits.monthly_budget_cents / 100).toFixed(2));
      setMaxConcurrent(summaryQ.data.limits.max_concurrent_runs);
      setSelectedPlan(summaryQ.data.limits.plan);
    }
  }, [summaryQ.data]);

  const parsedBudgetCents = Math.max(100, Math.round((Number(budgetDollars) || 0) * 100));

  const saveLimitsMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/tenants/current', {
        method: 'PATCH',
        body: JSON.stringify({
          dailyTokenLimit: dailyLimit,
          monthlyTokenLimit: monthlyLimit,
          monthlyBudgetCents: parsedBudgetCents,
          maxConcurrentRuns: maxConcurrent,
        }),
      }),
    onSuccess: () => {
      setError(null);
      setPendingConfirm(null);
      setNotice('Usage limits saved and enforced on all subsequent runs.');
      showToast({ title: 'Budget & usage caps updated', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['usage-summary', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to save limits.');
    },
  });

  const simulateMut = useMutation({
    mutationFn: ({ plan, markPaid }: { plan: 'starter' | 'growth' | 'enterprise'; markPaid: boolean }) =>
      apiFetch<{ invoice: InvoiceRow }>('/api/v1/usage/billing/simulate', {
        method: 'POST',
        body: JSON.stringify({ plan, markPaid }),
      }),
    onSuccess: (res) => {
      setError(null);
      setPendingConfirm(null);
      setSelectedPlan(res.invoice.plan as 'starter' | 'growth' | 'enterprise');
      if (selectedInvoice && selectedInvoice.id === res.invoice.id) {
        setSelectedInvoice(res.invoice);
      }
      setNotice(`Practice billing statement for ${res.invoice.period_month} updated.`);
      showToast({
        title: res.invoice.status === 'simulated_paid' ? 'Practice invoice marked paid' : 'Practice invoice recalculated',
        tone: 'success',
      });
      void qc.invalidateQueries({ queryKey: ['billing-invoices', tenant?.id] });
      void qc.invalidateQueries({ queryKey: ['usage-summary', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Unable to simulate billing.');
    },
  });

  const planCatalog: Record<'starter' | 'growth' | 'enterprise', PlanSpec> = invoicesQ.data?.planCatalog ?? {
    starter: {
      label: 'Starter',
      baseFeeCents: 2900,
      includedTokens: 500_000,
      overagePer1kCents: 2,
      summary: 'For small pilot teams getting started with safe AI workflows.',
    },
    growth: {
      label: 'Growth',
      baseFeeCents: 9900,
      includedTokens: 2_500_000,
      overagePer1kCents: 1.5,
      summary: 'For growing operations needing higher token quotas and multi-agent tools.',
    },
    enterprise: {
      label: 'Enterprise',
      baseFeeCents: 29900,
      includedTokens: 10_000_000,
      overagePer1kCents: 1,
      summary: 'High-volume governance with the lowest overage rate and top concurrency.',
    },
  };

  const downloadReceipt = (inv: InvoiceRow) => {
    const spec = planCatalog[inv.plan as 'starter' | 'growth' | 'enterprise'];
    const lines = [
      'AgentSphere Practice Billing Receipt (No Real Charge)',
      '======================================================',
      `Organization:    ${tenant?.name ?? 'Workspace'}`,
      `Billing Period:  ${inv.period_month}`,
      `Plan Tier:       ${spec?.label ?? inv.plan}`,
      `Status:          ${inv.status === 'simulated_paid' ? 'Paid (Practice)' : 'Open (Practice)'}`,
      `Workflow Runs:   ${inv.runs_billed.toLocaleString()}`,
      `Tokens Billed:   ${inv.tokens_billed.toLocaleString()} (Included: ${(spec?.includedTokens ?? 0).toLocaleString()})`,
      `Base Plan Fee:   $${(inv.base_fee_cents / 100).toFixed(2)}`,
      `Usage Overage:   $${(inv.usage_fee_cents / 100).toFixed(2)}`,
      `Total Amount:    $${(inv.total_cents / 100).toFixed(2)} USD`,
    ].join('\n');

    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agentsphere-statement-${inv.period_month}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast({ title: 'Statement downloaded', tone: 'success' });
  };

  const activePlan = summaryQ.data?.limits.plan ?? selectedPlan;

  return (
    <AppShell>
      <PageHeader
        title="Usage limits & billing simulation"
        description="Monitor live usage gauges, protect budgets with hard safety caps, switch practice plans, and inspect itemized monthly statements."
        guide={SECTION_GUIDES.usage}
      />

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        consequence={pendingConfirm?.consequence}
        details={pendingConfirm?.details}
        tone={pendingConfirm?.tone}
        confirmLabel={pendingConfirm?.confirmLabel}
        loading={saveLimitsMut.isPending || simulateMut.isPending}
        onConfirm={() => pendingConfirm?.action()}
        onCancel={() => setPendingConfirm(null)}
      />

      {/* Itemized Practice Invoice Receipt Modal */}
      {selectedInvoice ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]"
          onClick={() => setSelectedInvoice(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="invoice-receipt-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-black/[0.1] bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-black/[0.08] pb-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0f766e]/10 text-accent">
                  <Receipt className="h-5 w-5" strokeWidth={1.75} />
                </span>
                <div>
                  <h2 id="invoice-receipt-title" className="text-base font-semibold text-ink">
                    Monthly Statement · {selectedInvoice.period_month}
                  </h2>
                  <p className="text-xs text-secondary">{tenant?.name} · Practice mode (no real card charged)</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close invoice receipt"
                onClick={() => setSelectedInvoice(null)}
                className="rounded-lg p-1 text-secondary hover:bg-raised hover:text-ink"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 rounded-xl border border-black/[0.08] bg-paper p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-secondary">Plan tier</span>
                <span className="font-medium capitalize text-ink">{selectedInvoice.plan}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-secondary">Statement status</span>
                <StatusPill status={selectedInvoice.status} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-secondary">Completed runs billed</span>
                <span className="font-mono text-ink tabular-nums">{selectedInvoice.runs_billed.toLocaleString()} runs</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-secondary">Total AI usage billed</span>
                <span className="font-mono text-ink tabular-nums">{selectedInvoice.tokens_billed.toLocaleString()} tokens</span>
              </div>
              <div className="border-t border-black/[0.08] pt-2.5 flex items-center justify-between">
                <span className="text-secondary">Base monthly subscription</span>
                <span className="font-mono text-ink tabular-nums">${(selectedInvoice.base_fee_cents / 100).toFixed(2)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-secondary">Token overage charges</span>
                <span className="font-mono text-ink tabular-nums">${(selectedInvoice.usage_fee_cents / 100).toFixed(2)}</span>
              </div>
              <div className="border-t border-black/[0.08] pt-2.5 flex items-center justify-between text-base font-semibold">
                <span className="text-ink">Total simulated amount</span>
                <span className="font-mono text-accent tabular-nums">${(selectedInvoice.total_cents / 100).toFixed(2)} USD</span>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadReceipt(selectedInvoice)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-black/[0.12] bg-surface px-3 text-xs font-medium text-ink hover:bg-raised"
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Download .txt
                </button>
                <CopyButton
                  value={`${tenant?.name} | ${selectedInvoice.period_month} | ${selectedInvoice.plan} | $${(selectedInvoice.total_cents / 100).toFixed(2)}`}
                  label="Copy summary"
                />
              </div>
              {can('billing:manage') && selectedInvoice.status !== 'simulated_paid' ? (
                <button
                  type="button"
                  onClick={() => {
                    const inv = selectedInvoice;
                    setPendingConfirm({
                      title: `Mark ${inv.period_month} statement as paid?`,
                      description: `Records payment status for your $${(inv.total_cents / 100).toFixed(2)} ${inv.plan} practice invoice.`,
                      consequence: 'Practice mode only — no external card or bank charge is executed.',
                      confirmLabel: 'Confirm simulated payment',
                      action: () =>
                        simulateMut.mutate({
                          plan: inv.plan as 'starter' | 'growth' | 'enterprise',
                          markPaid: true,
                        }),
                    });
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover"
                >
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                  Mark invoice paid
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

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
          label="Monthly workflow runs"
          value={String(summaryQ.data?.month.executionsCount ?? 0)}
          comparison={`Max ${maxConcurrent} parallel runs`}
        />
        <StatCard
          label="Active practice plan"
          value={planCatalog[activePlan]?.label ?? activePlan}
          comparison={`$${((planCatalog[activePlan]?.baseFeeCents ?? 9900) / 100).toFixed(0)}/mo · Simulation mode`}
        />
      </div>

      {/* Quota Health Progress Gauges */}
      <Card className="mt-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-ink">Live budget & quota health</h2>
            <p className="text-xs text-secondary">
              Server guardrails block new workflow runs automatically before exceeding any limit below.
            </p>
          </div>
          {!can('billing:manage') ? (
            <span className="rounded-md border border-black/[0.08] bg-raised px-2.5 py-1 text-xs font-medium text-secondary">
              Read-only · Only Organization owners (Tier 4) edit budgets or plans
            </span>
          ) : null}
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          <UsageProgressBar
            label="Daily token usage"
            used={summaryQ.data?.today.tokensUsed ?? 0}
            limit={summaryQ.data?.limits.daily_token_limit ?? dailyLimit}
          />
          <UsageProgressBar
            label="Monthly token quota"
            used={summaryQ.data?.month.tokensUsed ?? 0}
            limit={summaryQ.data?.limits.monthly_token_limit ?? monthlyLimit}
          />
          <UsageProgressBar
            label="Monthly spend cap"
            used={summaryQ.data?.month.costCents ?? 0}
            limit={summaryQ.data?.limits.monthly_budget_cents ?? parsedBudgetCents}
            formatValue={(cents) => `$${(cents / 100).toFixed(2)}`}
          />
        </div>
      </Card>

      {/* Practice Subscription Plan Tiers */}
      <Card className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] pb-3">
          <div>
            <h2 className="text-base font-semibold text-ink">Plans & practice pricing</h2>
            <p className="text-xs text-secondary">Compare included monthly tokens and overage rates across plans.</p>
          </div>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {(['starter', 'growth', 'enterprise'] as const).map((tierKey) => {
            const spec = planCatalog[tierKey];
            const isCurrent = activePlan === tierKey;
            return (
              <div
                key={tierKey}
                className={`flex flex-col justify-between rounded-xl border p-4 ${
                  isCurrent ? 'border-accent bg-paper shadow-sm' : 'border-black/[0.08] bg-surface'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{spec.label}</span>
                    {isCurrent ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#0f766e]/10 px-2 py-0.5 text-[11px] font-semibold text-accent">
                        <Check className="h-3 w-3" strokeWidth={2} />
                        Current plan
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-2 text-2xl font-semibold text-ink tabular-nums">
                    ${(spec.baseFeeCents / 100).toFixed(0)}
                    <span className="text-xs font-normal text-secondary"> / month (simulated)</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-secondary">{spec.summary}</p>
                  <ul className="mt-3 space-y-1 text-xs text-ink">
                    <li>• {(spec.includedTokens / 1_000_000).toFixed(1)}M included tokens / mo</li>
                    <li>• {(spec.overagePer1kCents / 100).toFixed(3)} USD per 1k overage tokens</li>
                  </ul>
                </div>
                {can('billing:manage') ? (
                  <button
                    type="button"
                    disabled={simulateMut.isPending || isCurrent}
                    onClick={() =>
                      setPendingConfirm({
                        title: `Switch practice plan to ${spec.label}?`,
                        description: `Updates ${tenant?.name}'s simulated plan from "${planCatalog[activePlan]?.label}" to "${spec.label}" ($${(spec.baseFeeCents / 100).toFixed(2)}/mo) and recalculates this month's practice statement.`,
                        details: [
                          `Included quota: ${spec.includedTokens.toLocaleString()} tokens`,
                          `Base fee: $${(spec.baseFeeCents / 100).toFixed(2)} / month`,
                          'Practice simulation only — zero real billing',
                        ],
                        confirmLabel: `Switch to ${spec.label}`,
                        action: () => simulateMut.mutate({ plan: tierKey, markPaid: false }),
                      })
                    }
                    className={`mt-4 inline-flex h-9 w-full items-center justify-center rounded-lg text-xs font-medium transition-colors ${
                      isCurrent
                        ? 'border border-black/[0.08] bg-raised text-secondary'
                        : 'bg-accent text-white hover:bg-accent-hover'
                    }`}
                  >
                    {isCurrent ? 'Active plan' : `Choose ${spec.label}`}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <h2 className="text-base font-semibold text-ink">Hard usage limits</h2>
          <p className="mt-1 text-xs leading-relaxed text-secondary">
            {can('billing:manage')
              ? 'New AI runs are blocked server-side before exceeding these limits.'
              : 'Read-only preview — only Organization owners (Tier 4) can modify budget caps.'}
          </p>
          <div className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-ink">Daily AI usage limit (tokens)</label>
              <input
                type="number"
                value={dailyLimit}
                disabled={!can('billing:manage')}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm tabular-nums disabled:bg-raised"
              />
              <FieldHint>Stops extra runs after ~{Math.round((dailyLimit * 0.75) / 1000).toLocaleString()}k words per day.</FieldHint>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">Monthly AI usage limit (tokens)</label>
              <input
                type="number"
                value={monthlyLimit}
                disabled={!can('billing:manage')}
                onChange={(e) => setMonthlyLimit(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm tabular-nums disabled:bg-raised"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">Monthly budget cap ($ USD)</label>
              <input
                type="number"
                step="1"
                min="1"
                value={budgetDollars}
                disabled={!can('billing:manage')}
                onChange={(e) => setBudgetDollars(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm tabular-nums disabled:bg-raised"
              />
              <FieldHint>Equivalent to {parsedBudgetCents.toLocaleString()} cents / month.</FieldHint>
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
                    title: 'Save new organization limits?',
                    description: 'Updated safety caps take effect immediately on all subsequent AI workflow runs.',
                    details: [
                      `Daily cap: ${dailyLimit.toLocaleString()} tokens`,
                      `Monthly cap: ${monthlyLimit.toLocaleString()} tokens`,
                      `Monthly budget ceiling: $${(parsedBudgetCents / 100).toFixed(2)}`,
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
                      description: `Recomputes this month's itemized statement under the "${planCatalog[selectedPlan]?.label}" plan.`,
                      details: [
                        `Base fee: $${((planCatalog[selectedPlan]?.baseFeeCents ?? 9900) / 100).toFixed(2)}`,
                        `Tokens this month: ${(summaryQ.data?.month.tokensUsed ?? 0).toLocaleString()}`,
                      ],
                      confirmLabel: 'Recalculate statement',
                      action: () => simulateMut.mutate({ plan: selectedPlan, markPaid: false }),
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
                      description: `Records simulated payment on "${planCatalog[selectedPlan]?.label}" for this month. Zero real charges happen.`,
                      confirmLabel: 'Mark paid (practice)',
                      action: () => simulateMut.mutate({ plan: selectedPlan, markPaid: true }),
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
                  <th className="py-2 pr-3">Period</th>
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3 text-right">Base + Overage</th>
                  <th className="py-2 pr-3 text-right">Tokens</th>
                  <th className="py-2 pr-3 text-right">Total</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06]">
                {(invoicesQ.data?.invoices ?? []).map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-3 pr-3 font-mono text-xs text-ink tabular-nums">{inv.period_month}</td>
                    <td className="py-3 pr-3 capitalize text-secondary">{inv.plan}</td>
                    <td className="py-3 pr-3 text-right font-mono text-xs text-secondary tabular-nums">
                      ${(inv.base_fee_cents / 100).toFixed(0)} + ${(inv.usage_fee_cents / 100).toFixed(2)}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono text-xs text-ink tabular-nums">
                      {inv.tokens_billed.toLocaleString()}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono text-xs font-medium text-ink tabular-nums">
                      ${(inv.total_cents / 100).toFixed(2)}
                    </td>
                    <td className="py-3 pr-3">
                      <StatusPill status={inv.status} />
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedInvoice(inv)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-black/[0.1] bg-surface px-2.5 text-xs font-medium text-ink hover:bg-raised"
                      >
                        <FileText className="h-3.5 w-3.5 text-accent" strokeWidth={1.5} />
                        View
                      </button>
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
