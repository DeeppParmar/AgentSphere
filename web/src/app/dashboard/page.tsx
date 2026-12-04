'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import React from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '@/components/AppShell';
import { SECTION_GUIDES } from '@/components/PageGuides';
import { Card, PageHeader, StatCard, StatusPill } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { ROLE_LABELS, useAuth } from '@/lib/auth';

interface UsageSummary {
  limits: {
    plan: string;
    daily_token_limit: number;
    monthly_token_limit: number;
    monthly_budget_cents: number;
    max_concurrent_runs: number;
  };
  today: { tokensUsed: number; costCents: number; executionsCount: number };
  month: { tokensUsed: number; costCents: number; executionsCount: number };
  pendingApprovals: number;
  dailySeries: Array<{ date: string; tokensUsed: number; costCents: number; executionsCount: number }>;
}

interface ExecutionRow {
  id: string;
  agent_name: string;
  input_text: string;
  status: string;
  total_tokens: number;
  created_at: string;
}

export default function DashboardPage() {
  const { user, tenant, can } = useAuth();

  const usageQ = useQuery({
    queryKey: ['usage-summary', tenant?.id],
    queryFn: () => apiFetch<UsageSummary>('/api/v1/usage/summary'),
  });

  const execQ = useQuery({
    queryKey: ['executions-recent', tenant?.id],
    queryFn: () => apiFetch<{ executions: ExecutionRow[]; total: number }>('/api/v1/executions?limit=5'),
  });

  const agentsQ = useQuery({
    queryKey: ['agents-count', tenant?.id],
    queryFn: () => apiFetch<{ agents: Array<{ id: string; status: string }>; total: number }>('/api/v1/agents?limit=50'),
  });

  const roleMeta = user ? ROLE_LABELS[user.role] : null;
  const monthPct = usageQ.data
    ? Math.min(100, Math.round((usageQ.data.month.tokensUsed / usageQ.data.limits.monthly_token_limit) * 100))
    : 0;

  return (
    <AppShell>
      <PageHeader
        title={`${tenant?.name ?? 'Workspace'} overview`}
        description={roleMeta ? `Signed in as ${roleMeta.label} — ${roleMeta.summary}` : 'Organization AI activity'}
        guide={SECTION_GUIDES.dashboard}
        actions={
          <Link
            href="/agents"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
          >
            <span>Open agent builder</span>
            <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} />
          </Link>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-black/[0.08] bg-surface px-4 py-3 text-xs">
        <span className="font-medium text-ink">Quick actions for your role:</span>
        {can('executions:run') ? (
          <Link href="/agents" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
            Run an AI assistant
          </Link>
        ) : null}
        {can('approvals:decide') ? (
          <Link href="/approvals" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
            Review approvals ({usageQ.data?.pendingApprovals ?? 0})
          </Link>
        ) : null}
        {can('knowledge:write') ? (
          <Link href="/knowledge" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
            Upload knowledge doc
          </Link>
        ) : null}
        {can('audit:read') ? (
          <Link href="/admin" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
            View security audit log
          </Link>
        ) : null}
        {!can('agents:write') && !can('approvals:decide') ? (
          <Link href="/executions" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
            Browse run traces (read-only)
          </Link>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Monthly AI usage (tokens)"
          value={(usageQ.data?.month.tokensUsed ?? 0).toLocaleString()}
          comparison={`${monthPct}% of ${(usageQ.data?.limits.monthly_token_limit ?? 0).toLocaleString()} monthly limit (~750 words / 1k)`}
          accent
        />
        <StatCard
          label="Estimated monthly spend"
          value={`$${((usageQ.data?.month.costCents ?? 0) / 100).toFixed(2)}`}
          comparison={`Practice budget cap $${((usageQ.data?.limits.monthly_budget_cents ?? 0) / 100).toFixed(2)} / month`}
        />
        <StatCard
          label="Active AI assistants"
          value={String(agentsQ.data?.agents.filter((a) => a.status === 'active').length ?? 0)}
          comparison={`${agentsQ.data?.total ?? 0} total configured`}
        />
        <StatCard
          label="Actions awaiting review"
          value={String(usageQ.data?.pendingApprovals ?? 0)}
          comparison="Sensitive writes paused for human sign-off"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-medium text-ink">Daily token usage</h2>
              <p className="text-xs text-secondary">Tokens consumed across agent workflows over the last 14 days</p>
            </div>
            <span className="font-mono text-xs text-muted tabular-nums">
              Daily limit {(usageQ.data?.limits.daily_token_limit ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={usageQ.data?.dailySeries ?? []} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="tealWash" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0f766e" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="#0f766e" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(24,24,27,0.06)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: '#71717a' }}
                  tickFormatter={(v: string) => v.slice(5)}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#71717a' }}
                  axisLine={false}
                  tickLine={false}
                  width={52}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    border: '1px solid rgba(24,24,27,0.1)',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="tokensUsed"
                  name="Tokens"
                  stroke="#0f766e"
                  strokeWidth={2}
                  fill="url(#tealWash)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="lg:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-medium text-ink">Recent workflow runs</h2>
              <p className="text-xs text-secondary">Latest executions and approval pauses</p>
            </div>
            <Link href="/executions" className="text-xs font-medium text-accent hover:underline">
              View all
            </Link>
          </div>
          <div className="divide-y divide-black/[0.06]">
            {(execQ.data?.executions ?? []).map((ex) => (
              <Link
                key={ex.id}
                href={`/executions?id=${ex.id}`}
                className="block py-3 transition-colors hover:bg-raised/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[13px] font-medium text-ink">{ex.agent_name}</span>
                  <StatusPill status={ex.status} />
                </div>
                <p className="mt-1 truncate text-xs text-secondary">{ex.input_text}</p>
                <div className="mt-1 font-mono text-[11px] text-muted tabular-nums">
                  {ex.total_tokens.toLocaleString()} tokens
                </div>
              </Link>
            ))}
            {execQ.data?.executions.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">No runs recorded yet.</p>
            ) : null}
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
