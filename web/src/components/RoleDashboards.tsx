'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  FileText,
  Play,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ROLE_DASHBOARD_GUIDES } from '@/components/PageGuides';
import { Card, ErrorBanner, PageHeader, StatCard, StatusPill } from '@/components/UiPrimitives';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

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

interface AgentSummaryRow {
  id: string;
  name: string;
  description: string;
  model_provider: string;
  model_name: string;
  max_steps: number;
  require_approval_for_writes: boolean;
  status: string;
}

interface TenantSummaryRow {
  id: string;
  slug: string;
  name: string;
  plan: string;
  status: 'active' | 'suspended';
  daily_token_limit: number;
  monthly_token_limit: number;
  monthly_budget_cents: number;
}

interface ApprovalSummaryRow {
  id: string;
  execution_id: string;
  agent_name: string;
  execution_input: string;
  tool_name: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

interface AuditSummaryRow {
  id: string;
  actor_email: string | null;
  actor_role: string;
  action: string;
  resource_type: string;
  request_id: string;
  created_at: string;
}

interface ToolSummaryRow {
  id: string;
  name: string;
  risk_level: 'read' | 'write';
  requires_approval: boolean;
  is_active: boolean;
}

function RecentRunsList({ executions, emptyLabel }: { executions: ExecutionRow[]; emptyLabel: string }) {
  return (
    <div className="divide-y divide-black/[0.06]">
      {executions.map((ex) => (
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
      {executions.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted">{emptyLabel}</p>
      ) : null}
    </div>
  );
}

/**
 * Tier 5 · Platform Administrator home view: multi-company workspace lifecycle and read-only audit oversight.
 */
export function PlatformAdminDashboard() {
  const { tenant } = useAuth();

  const tenantsQ = useQuery({
    queryKey: ['platform-tenants'],
    queryFn: () => apiFetch<{ tenants: TenantSummaryRow[] }>('/api/v1/tenants'),
  });

  const usageQ = useQuery({
    queryKey: ['usage-summary', tenant?.id],
    queryFn: () => apiFetch<UsageSummary>('/api/v1/usage/summary'),
  });

  const auditQ = useQuery({
    queryKey: ['platform-audit-preview', tenant?.id],
    queryFn: () => apiFetch<{ logs: AuditSummaryRow[] }>('/api/v1/audit-logs?limit=6'),
  });

  const tenants = tenantsQ.data?.tenants ?? [];
  const activeCount = tenants.filter((t) => t.status === 'active').length;
  const suspendedCount = tenants.length - activeCount;

  return (
    <>
      <PageHeader
        title="Platform control center"
        description="Cross-organization lifecycle and compliance oversight. Customer secrets, prompts, billing plans, and approvals remain isolated inside each company."
        guide={ROLE_DASHBOARD_GUIDES.platform_admin}
        actions={
          <Link
            href="/admin"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
          >
            <Building2 className="h-4 w-4" strokeWidth={1.5} />
            <span>Manage organizations</span>
          </Link>
        }
      />

      <div className="mb-6 flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
        <ShieldOff className="h-4 w-4 shrink-0 text-amber-700" strokeWidth={1.5} />
        <span>
          <strong>Strict Governance Boundary:</strong> Tier 5 Platform Admin oversees company status and audit logs only — customer provider keys, API keys, billing changes, prompt contents, and approvals are blocked.
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Managed organizations"
          value={String(tenants.length)}
          comparison={`${activeCount} active · ${suspendedCount} suspended`}
          accent
        />
        <StatCard
          label="Monitored workspace"
          value={tenant?.name ?? 'Northstar'}
          comparison={`Plan: ${usageQ.data?.limits.plan ?? 'growth'}`}
        />
        <StatCard
          label="Monthly usage (current org)"
          value={(usageQ.data?.month.tokensUsed ?? 0).toLocaleString()}
          comparison={`Daily cap ${(usageQ.data?.limits.daily_token_limit ?? 0).toLocaleString()}`}
        />
        <StatCard
          label="Database isolation"
          value="RLS Active"
          comparison="PostgreSQL row-level tenant guard"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-medium text-ink">Registered company workspaces</h2>
              <p className="text-xs text-secondary">Multi-tenant organizations hosted on AgentSphere</p>
            </div>
            <Link href="/admin" className="text-xs font-medium text-accent hover:underline">
              Create or suspend →
            </Link>
          </div>
          <div className="divide-y divide-black/[0.06]">
            {tenants.map((org) => (
              <div key={org.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="text-sm font-medium text-ink">{org.name}</div>
                  <div className="mt-0.5 font-mono text-xs text-muted">
                    slug: {org.slug} · plan: {org.plan} · daily limit {org.daily_token_limit.toLocaleString()}
                  </div>
                </div>
                <StatusPill status={org.status} />
              </div>
            ))}
            {tenants.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">Loading platform workspaces...</p>
            ) : null}
          </div>
        </Card>

        <Card className="lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-medium text-ink">Recent governance events</h2>
              <p className="text-xs text-secondary">Read-only security audit trail preview</p>
            </div>
            <Link href="/admin" className="text-xs font-medium text-accent hover:underline">
              Full log
            </Link>
          </div>
          <div className="divide-y divide-black/[0.06]">
            {(auditQ.data?.logs ?? []).map((row) => (
              <div key={row.id} className="py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink">{row.action}</span>
                  <span className="rounded bg-raised px-1.5 py-0.5 font-mono text-[11px] text-secondary">
                    {row.actor_role}
                  </span>
                </div>
                <div className="mt-0.5 text-muted">
                  {row.actor_email ?? 'system'} · {row.resource_type}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}

/**
 * Tier 3 · AI Builder home view: engineering workspace focused on agents, prompts, tools, knowledge, and test runs.
 */
export function AiBuilderDashboard() {
  const { tenant } = useAuth();

  const agentsQ = useQuery({
    queryKey: ['builder-agents', tenant?.id],
    queryFn: () => apiFetch<{ agents: AgentSummaryRow[]; total: number }>('/api/v1/agents?limit=20'),
  });

  const toolsQ = useQuery({
    queryKey: ['builder-tools', tenant?.id],
    queryFn: () => apiFetch<{ tools: ToolSummaryRow[] }>('/api/v1/tools'),
  });

  const docsQ = useQuery({
    queryKey: ['builder-docs', tenant?.id],
    queryFn: () => apiFetch<{ documents: Array<{ id: string; title: string; status: string }> }>('/api/v1/knowledge/documents'),
  });

  const execQ = useQuery({
    queryKey: ['builder-execs', tenant?.id],
    queryFn: () => apiFetch<{ executions: ExecutionRow[]; total: number }>('/api/v1/executions?limit=5'),
  });

  const tools = toolsQ.data?.tools ?? [];
  const approvalGatedCount = tools.filter((t) => t.requires_approval).length;

  return (
    <>
      <PageHeader
        title="AI engineering studio"
        description={`Build assistants, prompt rules, tool allowlists, and private knowledge for ${tenant?.name ?? 'your company'}.`}
        guide={ROLE_DASHBOARD_GUIDES.ai_builder}
        actions={
          <Link
            href="/agents"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
          >
            <span>Open workflow builder</span>
            <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} />
          </Link>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-black/[0.08] bg-surface px-4 py-3 text-xs">
        <span className="font-medium text-ink">Engineering shortcuts:</span>
        <Link href="/prompts" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
          Compare & rollback prompts
        </Link>
        <Link href="/tools" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
          Register tool
        </Link>
        <Link href="/knowledge" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
          Upload knowledge doc
        </Link>
        <Link href="/providers" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
          Check model engines
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="AI assistants"
          value={String(agentsQ.data?.total ?? 0)}
          comparison="Configurable workflow maps"
          accent
        />
        <StatCard
          label="Registered safety tools"
          value={String(tools.length)}
          comparison={`${approvalGatedCount} require human sign-off`}
        />
        <StatCard
          label="Knowledge documents"
          value={String(docsQ.data?.documents.length ?? 0)}
          comparison="Private company RAG sources"
        />
        <StatCard
          label="Recorded test runs"
          value={String(execQ.data?.total ?? 0)}
          comparison="Inspect step traces after edits"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-medium text-ink">Assistants you design</h2>
              <p className="text-xs text-secondary">Jump directly into workflow maps or instruction versions</p>
            </div>
            <Link href="/agents" className="text-xs font-medium text-accent hover:underline">
              All assistants →
            </Link>
          </div>
          <div className="space-y-3">
            {(agentsQ.data?.agents ?? []).map((agent) => (
              <div key={agent.id} className="rounded-xl border border-black/[0.08] bg-paper p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-ink">{agent.name}</div>
                    <p className="mt-0.5 text-xs text-secondary">{agent.description}</p>
                  </div>
                  <StatusPill status={agent.status} />
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-2.5 text-xs">
                  <span className="font-mono text-muted">
                    {agent.model_provider} · {agent.model_name} · max {agent.max_steps} steps
                  </span>
                  <div className="flex items-center gap-3">
                    <Link href="/prompts" className="font-medium text-ink hover:text-accent">
                      Prompts
                    </Link>
                    <Link href="/agents" className="font-medium text-accent hover:underline">
                      Edit workflow map
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-medium text-ink">Recent sandbox runs</h2>
              <p className="text-xs text-secondary">Verify prompt changes and tool calls</p>
            </div>
            <Link href="/executions" className="text-xs font-medium text-accent hover:underline">
              View all
            </Link>
          </div>
          <RecentRunsList executions={execQ.data?.executions ?? []} emptyLabel="No test runs recorded yet." />
        </Card>
      </div>
    </>
  );
}

/**
 * Tier 2 · Workflow Operator home view: daily operational desk for running approved workflows and deciding approvals.
 */
export function WorkflowOperatorDashboard() {
  const { tenant } = useAuth();
  const router = useRouter();
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [promptText, setPromptText] = useState('What is the warranty replacement window for standard hardware?');
  const [launchError, setLaunchError] = useState<string | null>(null);

  const agentsQ = useQuery({
    queryKey: ['op-agents', tenant?.id],
    queryFn: () => apiFetch<{ agents: AgentSummaryRow[] }>('/api/v1/agents?limit=20'),
  });

  const approvalsQ = useQuery({
    queryKey: ['op-approvals', tenant?.id],
    queryFn: () => apiFetch<{ approvals: ApprovalSummaryRow[] }>('/api/v1/approvals'),
  });

  const execQ = useQuery({
    queryKey: ['op-execs', tenant?.id],
    queryFn: () => apiFetch<{ executions: ExecutionRow[]; total: number }>('/api/v1/executions?limit=6'),
  });

  useEffect(() => {
    if (!selectedAgentId && agentsQ.data?.agents[0]) {
      setSelectedAgentId(agentsQ.data.agents[0].id);
    }
  }, [agentsQ.data, selectedAgentId]);

  const runMut = useMutation({
    mutationFn: () =>
      apiFetch<{ execution: { id: string } }>('/api/v1/executions', {
        method: 'POST',
        body: JSON.stringify({ agentId: selectedAgentId, input: promptText }),
      }),
    onSuccess: (res) => {
      router.push(`/executions?id=${res.execution.id}`);
    },
    onError: (err) => {
      setLaunchError(err instanceof ApiError ? err.message : 'Unable to start workflow.');
    },
  });

  const approvals = approvalsQ.data?.approvals ?? [];
  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const recentExecs = execQ.data?.executions ?? [];
  const completedCount = recentExecs.filter((e) => e.status === 'completed').length;
  const blockedCount = recentExecs.filter((e) => e.status === 'failed' || e.status === 'rejected').length;

  return (
    <>
      <PageHeader
        title="Daily operations & approvals desk"
        description={`Launch approved AI workflows and review paused sensitive requests for ${tenant?.name ?? 'your team'}.`}
        guide={ROLE_DASHBOARD_GUIDES.workflow_operator}
        actions={
          <Link
            href="/approvals"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
          >
            <ShieldCheck className="h-4 w-4" strokeWidth={1.5} />
            <span>Open approval queue ({pendingApprovals.length})</span>
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Waiting for your decision"
          value={String(pendingApprovals.length)}
          comparison="Sensitive writes paused safely"
          accent
        />
        <StatCard
          label="Active assistants ready"
          value={String((agentsQ.data?.agents ?? []).filter((a) => a.status === 'active').length)}
          comparison="Approved for daily launches"
        />
        <StatCard
          label="Completed recent runs"
          value={String(completedCount)}
          comparison="Out of last 6 runs"
        />
        <StatCard
          label="Blocked or stopped"
          value={String(blockedCount)}
          comparison="Rejected or safety-stopped"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-medium text-ink">Pending human approvals</h2>
              <p className="text-xs text-secondary">Requests paused before making external changes</p>
            </div>
            <Link href="/approvals" className="text-xs font-medium text-accent hover:underline">
              Review & decide →
            </Link>
          </div>
          <div className="space-y-3">
            {pendingApprovals.slice(0, 4).map((item) => (
              <div key={item.id} className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-ink">{item.tool_name}</span>
                  <StatusPill status="awaiting_approval" />
                </div>
                <p className="mt-1 text-xs text-secondary">{item.execution_input}</p>
                <div className="mt-2.5 flex items-center justify-between text-xs">
                  <span className="text-muted">Assistant: {item.agent_name}</span>
                  <Link href="/approvals" className="font-medium text-accent hover:underline">
                    Decide in queue →
                  </Link>
                </div>
              </div>
            ))}
            {pendingApprovals.length === 0 ? (
              <div className="rounded-xl border border-dashed border-black/[0.12] bg-paper p-6 text-center text-xs text-secondary">
                No paused actions right now. All sensitive requests are resolved.
              </div>
            ) : null}
          </div>
        </Card>

        <div className="space-y-6 lg:col-span-6">
          <Card>
            <h2 className="text-base font-medium text-ink">Run an approved workflow</h2>
            <p className="mt-0.5 text-xs text-secondary">
              Send a live request to an active AI assistant without altering prompts or workflow configuration.
            </p>
            <ErrorBanner message={launchError} />
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="op-agent" className="block text-xs font-medium text-ink">
                  Approved assistant
                </label>
                <select
                  id="op-agent"
                  value={selectedAgentId}
                  onChange={(e) => setSelectedAgentId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] bg-surface px-3 text-sm text-ink"
                >
                  {(agentsQ.data?.agents ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="op-prompt" className="block text-xs font-medium text-ink">
                  Customer request or task
                </label>
                <textarea
                  id="op-prompt"
                  rows={2}
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-black/[0.12] bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={!selectedAgentId || !promptText.trim() || runMut.isPending}
                onClick={() => {
                  setLaunchError(null);
                  runMut.mutate();
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
              >
                <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{runMut.isPending ? 'Starting...' : 'Start workflow'}</span>
              </button>
            </div>
          </Card>

          <Card>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-base font-medium text-ink">Recent workflow runs</h2>
              <Link href="/executions" className="text-xs font-medium text-accent hover:underline">
                View traces
              </Link>
            </div>
            <RecentRunsList executions={recentExecs.slice(0, 4)} emptyLabel="No workflow runs recorded yet." />
          </Card>
        </div>
      </div>
    </>
  );
}

/**
 * Tier 1 · Auditor home view: strict read-only compliance summary, audit log stream, and trace inspection.
 */
export function AuditorDashboard() {
  const { tenant } = useAuth();

  const auditQ = useQuery({
    queryKey: ['auditor-home-logs', tenant?.id],
    queryFn: () => apiFetch<{ logs: AuditSummaryRow[] }>('/api/v1/audit-logs?limit=8'),
  });

  const execQ = useQuery({
    queryKey: ['auditor-home-execs', tenant?.id],
    queryFn: () => apiFetch<{ executions: ExecutionRow[]; total: number }>('/api/v1/executions?limit=5'),
  });

  const usageQ = useQuery({
    queryKey: ['auditor-home-usage', tenant?.id],
    queryFn: () => apiFetch<UsageSummary>('/api/v1/usage/summary'),
  });

  const monthPct = usageQ.data
    ? Math.min(100, Math.round((usageQ.data.month.tokensUsed / usageQ.data.limits.monthly_token_limit) * 100))
    : 0;

  return (
    <>
      <PageHeader
        title="Compliance & audit overview"
        description={`Read-only security verification and execution traceability for ${tenant?.name ?? 'your organization'}.`}
        guide={ROLE_DASHBOARD_GUIDES.auditor}
        actions={
          <Link
            href="/admin"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
          >
            <FileText className="h-4 w-4" strokeWidth={1.5} />
            <span>Open full audit trail</span>
          </Link>
        }
      />

      <div className="mb-6 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" strokeWidth={1.5} />
        <span>
          <strong>Read-Only Compliance Isolation:</strong> You have verified access to audit trails, run traces, and usage figures — all create/edit actions, workflow launches, secret keys, and API keys are strictly disabled.
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Recent audit events"
          value={String(auditQ.data?.logs.length ?? 0)}
          comparison="Append-only · tamper protected"
          accent
        />
        <StatCard
          label="Logged workflow runs"
          value={String(execQ.data?.total ?? 0)}
          comparison="Inspect inputs & tool calls read-only"
        />
        <StatCard
          label="Pending human approvals"
          value={String(usageQ.data?.pendingApprovals ?? 0)}
          comparison="Sensitive writes paused for sign-off"
        />
        <StatCard
          label="Monthly quota used"
          value={`${monthPct}%`}
          comparison={`${(usageQ.data?.month.tokensUsed ?? 0).toLocaleString()} tokens consumed`}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-medium text-ink">Latest immutable audit entries</h2>
              <p className="text-xs text-secondary">Every login, run, edit, and approval sign-off</p>
            </div>
            <Link href="/admin" className="text-xs font-medium text-accent hover:underline">
              Search full trail →
            </Link>
          </div>
          <div className="divide-y divide-black/[0.06]">
            {(auditQ.data?.logs ?? []).map((row) => (
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div>
                  <span className="font-medium text-ink">{row.action}</span>
                  <span className="ml-2 text-muted">({row.resource_type})</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-secondary">{row.actor_email ?? 'system'}</span>
                  <span className="rounded bg-raised px-1.5 py-0.5 font-mono text-[11px] text-secondary">
                    {row.actor_role}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-medium text-ink">Execution traces to review</h2>
              <p className="text-xs text-secondary">Read-only step-by-step records</p>
            </div>
            <Link href="/executions" className="text-xs font-medium text-accent hover:underline">
              Inspect all
            </Link>
          </div>
          <RecentRunsList executions={execQ.data?.executions ?? []} emptyLabel="No execution traces logged." />
        </Card>
      </div>
    </>
  );
}

/**
 * Tier 4 · Organization Owner home view: executive workspace KPIs, spend, chart, and quick links across all org controls.
 */
export function OwnerDashboard() {
  const { tenant } = useAuth();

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

  const monthPct = usageQ.data
    ? Math.min(100, Math.round((usageQ.data.month.tokensUsed / usageQ.data.limits.monthly_token_limit) * 100))
    : 0;

  return (
    <>
      <PageHeader
        title={`${tenant?.name ?? 'Workspace'} overview`}
        description="Executive control across your organization: AI spend & plans, assistants, human approvals, team access, and security logs."
        guide={ROLE_DASHBOARD_GUIDES.organization_owner}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/usage"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-black/[0.12] bg-surface px-3.5 text-sm font-medium text-ink transition-colors hover:bg-raised"
            >
              <span>Billing & plans</span>
            </Link>
            <Link
              href="/agents"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
            >
              <span>Open agent builder</span>
              <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} />
            </Link>
          </div>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-black/[0.08] bg-surface px-4 py-3 text-xs">
        <span className="font-medium text-ink">Owner shortcuts:</span>
        <Link href="/approvals" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
          Review approvals ({usageQ.data?.pendingApprovals ?? 0})
        </Link>
        <Link href="/providers" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
          Encrypted key vault
        </Link>
        <Link href="/admin" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
          Team roles & API keys
        </Link>
        <Link href="/knowledge" className="rounded-lg border border-black/[0.1] bg-paper px-2.5 py-1 font-medium text-ink hover:bg-raised">
          Upload knowledge doc
        </Link>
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
          <RecentRunsList executions={execQ.data?.executions ?? []} emptyLabel="No runs recorded yet." />
        </Card>
      </div>
    </>
  );
}
