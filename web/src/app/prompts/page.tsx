'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, GitCompare, Plus } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Card, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface AgentOption {
  id: string;
  name: string;
}

interface PromptVersion {
  id: string;
  version_number: number;
  title: string;
  system_prompt: string;
  change_summary: string;
  behavior_breaking: boolean;
  status: string;
  release_tag: string;
  created_at: string;
}

export default function PromptsPage() {
  const { tenant, can } = useAuth();
  const qc = useQueryClient();
  const [agentId, setAgentId] = useState<string>('');
  const [compareFrom, setCompareFrom] = useState<string>('');
  const [compareTo, setCompareTo] = useState<string>('');
  const [title, setTitle] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [changeSummary, setChangeSummary] = useState('');
  const [behaviorBreaking, setBehaviorBreaking] = useState(false);
  const [activateNow, setActivateNow] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const agentsQ = useQuery({
    queryKey: ['agents-list', tenant?.id],
    queryFn: () => apiFetch<{ agents: AgentOption[] }>('/api/v1/agents'),
  });

  useEffect(() => {
    if (!agentId && agentsQ.data?.agents[0]) {
      setAgentId(agentsQ.data.agents[0].id);
    }
  }, [agentsQ.data, agentId]);

  const promptsQ = useQuery({
    queryKey: ['prompts', tenant?.id, agentId],
    enabled: Boolean(agentId),
    queryFn: () => apiFetch<{ prompts: PromptVersion[] }>(`/api/v1/prompts/agent/${agentId}`),
  });

  useEffect(() => {
    const list = promptsQ.data?.prompts ?? [];
    if (list.length >= 2) {
      setCompareTo(list[0].id);
      setCompareFrom(list[1].id);
    }
  }, [promptsQ.data]);

  const diffQ = useQuery({
    queryKey: ['prompt-diff', agentId, compareFrom, compareTo],
    enabled: Boolean(agentId && compareFrom && compareTo && compareFrom !== compareTo),
    queryFn: () =>
      apiFetch<{ lines: Array<{ type: string; text: string }> }>(
        `/api/v1/prompts/agent/${agentId}/diff?fromId=${compareFrom}&toId=${compareTo}`
      ),
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/prompts/agent/${agentId}`, {
        method: 'POST',
        body: JSON.stringify({ title, systemPrompt, changeSummary, behaviorBreaking, activateNow }),
      }),
    onSuccess: () => {
      setTitle('');
      setSystemPrompt('');
      setChangeSummary('');
      setError(null);
      setNotice('New prompt version saved.');
      void qc.invalidateQueries({ queryKey: ['prompts', tenant?.id, agentId] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to save prompt version.'),
  });

  const activateMut = useMutation({
    mutationFn: (promptId: string) =>
      apiFetch(`/api/v1/prompts/agent/${agentId}/${promptId}/activate`, { method: 'POST' }),
    onSuccess: () => {
      setNotice('Active prompt version updated.');
      void qc.invalidateQueries({ queryKey: ['prompts', tenant?.id, agentId] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not activate prompt.'),
  });

  return (
    <AppShell>
      <PageHeader
        title="Prompt versions"
        description="Track every instruction update with release tags, change comparisons, and instant rollback."
        actions={
          <select
            aria-label="Select agent"
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
            className="h-9 rounded-lg border border-black/[0.12] bg-surface px-3 text-sm text-ink"
          >
            {(agentsQ.data?.agents ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        }
      />

      <ErrorBanner message={error} />
      {notice ? (
        <div className="mb-4 rounded-lg border border-emerald-600/20 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          {(promptsQ.data?.prompts ?? []).map((p) => (
            <Card key={p.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-medium text-accent">v{p.version_number}</span>
                    <h3 className="text-sm font-medium text-ink">{p.title}</h3>
                    <StatusPill status={p.status} />
                    {p.behavior_breaking ? (
                      <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                        Behavior change
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-secondary">{p.change_summary || 'No change summary recorded'}</p>
                </div>
                {can('prompts:write') && p.status !== 'active' ? (
                  <button
                    type="button"
                    onClick={() => activateMut.mutate(p.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-black/[0.1] bg-raised px-3 text-xs font-medium text-ink hover:bg-black/[0.05]"
                  >
                    <Check className="h-3.5 w-3.5 text-accent" strokeWidth={1.5} />
                    Activate / Rollback
                  </button>
                ) : null}
              </div>
              <pre className="mt-3 whitespace-pre-wrap rounded-lg border border-black/[0.06] bg-paper p-3 font-mono text-xs text-ink">
                {p.system_prompt}
              </pre>
            </Card>
          ))}

          {diffQ.data ? (
            <Card>
              <div className="mb-3 flex items-center gap-2">
                <GitCompare className="h-4 w-4 text-accent" strokeWidth={1.5} />
                <h3 className="text-sm font-medium text-ink">Version comparison</h3>
              </div>
              <div className="space-y-1 font-mono text-xs">
                {diffQ.data.lines.map((ln, idx) => (
                  <div
                    key={idx}
                    className={`rounded px-2 py-1 ${
                      ln.type === 'added'
                        ? 'bg-emerald-50 text-emerald-800'
                        : ln.type === 'removed'
                        ? 'bg-red-50 text-red-800'
                        : 'text-secondary'
                    }`}
                  >
                    {ln.type === 'added' ? '+ ' : ln.type === 'removed' ? '- ' : '  '}
                    {ln.text}
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </div>

        <div className="lg:col-span-5">
          <Card>
            <h2 className="text-base font-medium text-ink">Create new prompt version</h2>
            <p className="mt-1 text-xs text-secondary">
              Published prompts remain immutable so auditors can trace every historical response.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-ink">Version title</label>
                <input
                  value={title}
                  disabled={!can('prompts:write')}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Clarify refund approval rule"
                  className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink">System instructions</label>
                <textarea
                  rows={5}
                  value={systemPrompt}
                  disabled={!can('prompts:write')}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  placeholder="Write clear, verifiable rules for the agent..."
                  className="mt-1 w-full rounded-lg border border-black/[0.12] p-3 text-sm disabled:bg-raised"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink">Change summary</label>
                <input
                  value={changeSummary}
                  disabled={!can('prompts:write')}
                  onChange={(e) => setChangeSummary(e.target.value)}
                  placeholder="Why this update is needed"
                  className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-secondary">
                <input
                  type="checkbox"
                  checked={behaviorBreaking}
                  onChange={(e) => setBehaviorBreaking(e.target.checked)}
                  className="h-4 w-4 accent-[#0f766e]"
                />
                Mark as behavior-changing release
              </label>
              <label className="flex items-center gap-2 text-xs text-secondary">
                <input
                  type="checkbox"
                  checked={activateNow}
                  onChange={(e) => setActivateNow(e.target.checked)}
                  className="h-4 w-4 accent-[#0f766e]"
                />
                Activate immediately for this agent
              </label>
              <button
                type="button"
                disabled={!can('prompts:write') || createMut.isPending || title.length < 2 || systemPrompt.length < 5}
                onClick={() => createMut.mutate()}
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              >
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                {createMut.isPending ? 'Saving...' : 'Save prompt version'}
              </button>
            </div>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
