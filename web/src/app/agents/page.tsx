'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Plus, Save, Search, Wrench } from 'lucide-react';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SECTION_GUIDES } from '@/components/PageGuides';
import { Card, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
import { ConfirmDialog, CopyButton, FieldHint, useToast } from '@/components/UxFeedback';
import {
  WorkflowGraph,
  type WorkflowDefinition,
  type WorkflowNode,
  type WorkflowNodeType,
} from '@/components/WorkflowGraph';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface AgentRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  model_provider: 'mock-primary' | 'mock-fallback' | 'openai';
  model_name: string;
  temperature: string;
  max_steps: number;
  require_approval_for_writes: boolean;
  workflow_definition: WorkflowDefinition;
  status: string;
  version: number;
  active_prompt_version?: number;
}

interface ToolRow {
  id: string;
  name: string;
  description: string;
  risk_level: 'read' | 'write';
  requires_approval: boolean;
}

export default function AgentsPage() {
  const { tenant, can } = useAuth();
  const qc = useQueryClient();
  const router = useRouter();
  const { showToast } = useToast();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [agentSearch, setAgentSearch] = useState('');
  const [selectedNode, setSelectedNode] = useState<WorkflowNode | null>(null);
  const [draftGraph, setDraftGraph] = useState<WorkflowDefinition>({ nodes: [], edges: [] });
  const [testInput, setTestInput] = useState('What is the replacement window for standard hardware?');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // Confirm modal state
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    consequence?: string;
    details?: string[];
    tone?: 'default' | 'warning' | 'danger';
    confirmLabel: string;
    action: () => void;
  } | null>(null);

  // Create form state
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPrompt, setNewPrompt] = useState('Answer user questions accurately using verified organization knowledge.');
  const [newMaxSteps, setNewMaxSteps] = useState(6);

  const agentsQ = useQuery({
    queryKey: ['agents', tenant?.id],
    queryFn: () => apiFetch<{ agents: AgentRow[] }>('/api/v1/agents'),
  });

  const detailQ = useQuery({
    queryKey: ['agent-detail', tenant?.id, selectedId],
    enabled: Boolean(selectedId),
    queryFn: () => apiFetch<{ agent: AgentRow; allowedTools: ToolRow[] }>(`/api/v1/agents/${selectedId}`),
  });

  const toolsQ = useQuery({
    queryKey: ['tools', tenant?.id],
    queryFn: () => apiFetch<{ tools: ToolRow[] }>('/api/v1/tools'),
  });

  useEffect(() => {
    if (!selectedId && agentsQ.data?.agents[0]) {
      setSelectedId(agentsQ.data.agents[0].id);
    }
  }, [agentsQ.data, selectedId]);

  useEffect(() => {
    if (detailQ.data?.agent.workflow_definition) {
      setDraftGraph(detailQ.data.agent.workflow_definition);
      setSelectedNode(detailQ.data.agent.workflow_definition.nodes[0] ?? null);
    }
  }, [detailQ.data]);

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch<{ agent: AgentRow }>('/api/v1/agents', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          description: newDesc,
          systemPrompt: newPrompt,
          maxSteps: newMaxSteps,
        }),
      }),
    onSuccess: (res) => {
      setShowCreate(false);
      setNewName('');
      setNewDesc('');
      setSelectedId(res.agent.id);
      setPendingConfirm(null);
      setNotice('Assistant created with initial v1 rules and workflow map.');
      showToast({ title: 'AI assistant created', description: `${res.agent.name} is ready to test.`, tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['agents'] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Failed to create assistant.');
    },
  });

  const saveGraphMut = useMutation({
    mutationFn: () => {
      if (!detailQ.data) throw new Error('No assistant selected');
      return apiFetch<{ agent: AgentRow }>(`/api/v1/agents/${detailQ.data.agent.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          version: detailQ.data.agent.version,
          workflowDefinition: draftGraph,
        }),
      });
    },
    onSuccess: () => {
      setError(null);
      setPendingConfirm(null);
      setNotice('Workflow map saved.');
      showToast({ title: 'Workflow map saved', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['agent-detail', tenant?.id, selectedId] });
      void qc.invalidateQueries({ queryKey: ['agents'] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Could not save workflow map.');
    },
  });

  const changeStatusMut = useMutation({
    mutationFn: (nextStatus: 'active' | 'draft' | 'archived') => {
      if (!detailQ.data) throw new Error('No assistant selected');
      return apiFetch<{ agent: AgentRow }>(`/api/v1/agents/${detailQ.data.agent.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          version: detailQ.data.agent.version,
          status: nextStatus,
        }),
      });
    },
    onSuccess: (res) => {
      setPendingConfirm(null);
      setError(null);
      showToast({ title: `Assistant marked ${res.agent.status}`, tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['agent-detail', tenant?.id, selectedId] });
      void qc.invalidateQueries({ queryKey: ['agents'] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Could not update assistant status.');
    },
  });

  const toggleToolMut = useMutation({
    mutationFn: (nextIds: string[]) =>
      apiFetch(`/api/v1/agents/${selectedId}/tools`, {
        method: 'PUT',
        body: JSON.stringify({ toolIds: nextIds }),
      }),
    onSuccess: () => {
      setPendingConfirm(null);
      setNotice('Allowed tools updated.');
      showToast({ title: 'Tool permissions updated', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['agent-detail', tenant?.id, selectedId] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Failed to update allowed tools.');
    },
  });

  const runMut = useMutation({
    mutationFn: () =>
      apiFetch<{ execution: { id: string } }>('/api/v1/executions', {
        method: 'POST',
        body: JSON.stringify({ agentId: selectedId, input: testInput }),
      }),
    onSuccess: (res) => {
      router.push(`/executions?id=${res.execution.id}`);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to run workflow.'),
  });

  const addNodeToGraph = (type: WorkflowNodeType) => {
    const newId = `n${draftGraph.nodes.length + 1}_${Date.now().toString().slice(-3)}`;
    const prevLast = draftGraph.nodes[draftGraph.nodes.length - 1];
    const newNode: WorkflowNode = {
      id: newId,
      type,
      label: `New ${type.replace('_', ' ')}`,
      summary: 'Configured step',
      x: 40,
      y: 120,
    };
    const newEdges = prevLast
      ? [...draftGraph.edges, { id: `e_${Date.now()}`, source: prevLast.id, target: newId, label: 'Next' }]
      : draftGraph.edges;
    setDraftGraph({ nodes: [...draftGraph.nodes, newNode], edges: newEdges });
    setSelectedNode(newNode);
  };

  const updateSelectedNode = (patch: Partial<WorkflowNode>) => {
    if (!selectedNode) return;
    const nextNodes = draftGraph.nodes.map((n) => (n.id === selectedNode.id ? { ...n, ...patch } : n));
    setDraftGraph({ ...draftGraph, nodes: nextNodes });
    setSelectedNode({ ...selectedNode, ...patch });
  };

  const activeAgent = detailQ.data?.agent;
  const allowedSet = new Set((detailQ.data?.allowedTools ?? []).map((t) => t.id));
  const filteredAgents = (agentsQ.data?.agents ?? []).filter((ag) =>
    `${ag.name} ${ag.description}`.toLowerCase().includes(agentSearch.trim().toLowerCase())
  );

  return (
    <AppShell>
      <PageHeader
        title="Agents & workflow builder"
        description="Design how each AI assistant searches company documents, uses approved tools, and pauses for human review."
        guide={SECTION_GUIDES.agents}
        actions={
          can('agents:write') ? (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover"
            >
              <Plus className="h-4 w-4" strokeWidth={1.5} />
              New agent
            </button>
          ) : null
        }
      />

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        consequence={pendingConfirm?.consequence}
        details={pendingConfirm?.details}
        tone={pendingConfirm?.tone}
        confirmLabel={pendingConfirm?.confirmLabel}
        loading={createMut.isPending || saveGraphMut.isPending || toggleToolMut.isPending || changeStatusMut.isPending}
        onConfirm={() => pendingConfirm?.action()}
        onCancel={() => setPendingConfirm(null)}
      />

      <ErrorBanner message={error} />
      {notice ? (
        <div className="mb-4 rounded-lg border border-emerald-600/20 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      ) : null}

      {showCreate ? (
        <Card className="mb-6">
          <h2 className="text-base font-medium text-ink">Create new AI agent</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-ink">Agent name</label>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Order Triage Assistant"
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm"
              />
              <FieldHint>Friendly name shown across dashboards and run logs.</FieldHint>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">Safety step limit (1–15)</label>
              <input
                type="number"
                min={1}
                max={15}
                value={newMaxSteps}
                onChange={(e) => setNewMaxSteps(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm tabular-nums"
              />
              <FieldHint>Stops the assistant automatically after this many steps to prevent loops.</FieldHint>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-ink">What does this assistant help with?</label>
              <input
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Helps team members look up warranty policies and draft customer responses"
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-ink">Starting rules (v1 instructions)</label>
              <textarea
                rows={3}
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-black/[0.12] p-3 text-sm"
              />
              <FieldHint>Clear rules the assistant always follows first before answering.</FieldHint>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="h-9 rounded-lg border border-black/[0.1] px-3 text-sm text-secondary hover:bg-raised"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={createMut.isPending || newName.trim().length < 2}
              onClick={() =>
                setPendingConfirm({
                  title: 'Create new AI assistant?',
                  description: `Create "${newName.trim()}" inside ${tenant?.name ?? 'your workspace'}.`,
                  details: [
                    `Starting instruction version: v1.0.0`,
                    `Safety step limit: ${newMaxSteps} steps`,
                    'Only tools you approve afterwards will be usable',
                  ],
                  confirmLabel: 'Create assistant',
                  action: () => createMut.mutate(),
                })
              }
              className="h-9 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
            >
              {createMut.isPending ? 'Creating...' : 'Create agent'}
            </button>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold uppercase tracking-wide text-secondary">Organization agents</div>
            <span className="text-xs text-muted tabular-nums">{filteredAgents.length}</span>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted" strokeWidth={1.5} />
            <input
              value={agentSearch}
              onChange={(e) => setAgentSearch(e.target.value)}
              placeholder="Filter assistants..."
              aria-label="Filter agents"
              className="h-9 w-full rounded-lg border border-black/[0.12] bg-surface pl-8 pr-3 text-xs"
            />
          </div>
          {filteredAgents.map((ag) => (
            <button
              key={ag.id}
              type="button"
              onClick={() => setSelectedId(ag.id)}
              className={`w-full rounded-xl border p-4 text-left transition-colors ${
                selectedId === ag.id
                  ? 'border-accent bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.05)]'
                  : 'border-black/[0.08] bg-surface hover:bg-raised/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-ink">{ag.name}</span>
                <StatusPill status={ag.status} />
              </div>
              <p className="mt-1 line-clamp-2 text-xs text-secondary">{ag.description}</p>
              <div className="mt-2 font-mono text-[11px] text-muted tabular-nums">
                {ag.model_provider} · max {ag.max_steps} steps
              </div>
            </button>
          ))}
        </div>

        <div className="space-y-6 lg:col-span-9">
          {activeAgent ? (
            <>
              <Card className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-ink">{activeAgent.name}</h2>
                    <StatusPill status={activeAgent.status} />
                    <CopyButton value={activeAgent.id} label="Copy ID" />
                  </div>
                  <p className="mt-0.5 text-xs text-secondary">
                    Active instruction: v{activeAgent.active_prompt_version ?? 1} · Max {activeAgent.max_steps} steps ·{' '}
                    {activeAgent.require_approval_for_writes ? 'Human sign-off required for edits' : 'Auto tools enabled'}
                  </p>
                </div>
                {can('agents:write') ? (
                  <div className="flex items-center gap-2">
                    <label htmlFor="agent-status-select" className="text-xs font-medium text-secondary">
                      Status:
                    </label>
                    <select
                      id="agent-status-select"
                      value={activeAgent.status}
                      onChange={(e) => {
                        const next = e.target.value as 'active' | 'draft' | 'archived';
                        setPendingConfirm({
                          title: `Change "${activeAgent.name}" status?`,
                          description: `Switch this assistant from "${activeAgent.status}" to "${next}".`,
                          consequence:
                            next === 'archived'
                              ? 'Archived assistants stay in history but cannot accept new workflow runs.'
                              : undefined,
                          tone: next === 'archived' ? 'warning' : 'default',
                          confirmLabel: `Set as ${next}`,
                          action: () => changeStatusMut.mutate(next),
                        });
                      }}
                      className="h-8 rounded-lg border border-black/[0.12] bg-surface px-2.5 text-xs font-medium text-ink"
                    >
                      <option value="active">Active</option>
                      <option value="draft">Draft</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                ) : null}
              </Card>

              <WorkflowGraph
                definition={draftGraph}
                selectedNodeId={selectedNode?.id}
                onSelectNode={(n) => setSelectedNode(n)}
                onAddNode={can('agents:write') ? addNodeToGraph : undefined}
                readOnly={!can('agents:write')}
              />

              <div className="grid gap-6 md:grid-cols-2">
                <Card>
                  <div className="flex items-center justify-between border-b border-black/[0.08] pb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-ink">Selected step settings</h3>
                      <p className="text-xs text-secondary">Click any step box above to edit its name or role</p>
                    </div>
                    {can('agents:write') ? (
                      <button
                        type="button"
                        disabled={saveGraphMut.isPending}
                        onClick={() =>
                          setPendingConfirm({
                            title: 'Save workflow map changes?',
                            description: `Update the workflow steps for "${activeAgent.name}".`,
                            details: [`${draftGraph.nodes.length} steps and ${draftGraph.edges.length} connections will be saved.`],
                            confirmLabel: 'Save workflow map',
                            action: () => saveGraphMut.mutate(),
                          })
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" strokeWidth={1.5} />
                        {saveGraphMut.isPending ? 'Saving...' : 'Save map'}
                      </button>
                    ) : null}
                  </div>
                  {selectedNode ? (
                    <div className="mt-4 space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-secondary">Step title</label>
                        <input
                          value={selectedNode.label}
                          disabled={!can('agents:write')}
                          onChange={(e) => updateSelectedNode({ label: e.target.value })}
                          className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
                        />
                        <FieldHint>Short name shown inside the box on the visual map.</FieldHint>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-secondary">What happens here</label>
                        <input
                          value={selectedNode.summary}
                          disabled={!can('agents:write')}
                          onChange={(e) => updateSelectedNode({ summary: e.target.value })}
                          className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
                        />
                        <FieldHint>Plain-English summary so anyone can understand this step.</FieldHint>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-4 text-xs text-muted">Click a step in the workflow map above to inspect or edit it.</p>
                  )}
                </Card>

                <Card>
                  <div className="flex items-center gap-2 border-b border-black/[0.08] pb-3">
                    <Wrench className="h-4 w-4 text-accent" strokeWidth={1.5} />
                    <h3 className="text-sm font-semibold text-ink">Allowed actions (safety allowlist)</h3>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-secondary">
                    The AI can only call actions checked below. Actions marked &ldquo;Needs approval&rdquo; always pause for human sign-off.
                  </p>
                  <div className="mt-3 space-y-2">
                    {(toolsQ.data?.tools ?? []).map((tool) => {
                      const checked = allowedSet.has(tool.id);
                      const isSensitive = tool.requires_approval || tool.risk_level === 'write';
                      return (
                        <label
                          key={tool.id}
                          className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-black/[0.08] p-2.5 hover:bg-raised/50"
                        >
                          <div className="flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!can('agents:write')}
                              onChange={(e) => {
                                const enabling = e.target.checked;
                                const next = new Set(allowedSet);
                                if (enabling) next.add(tool.id);
                                else next.delete(tool.id);
                                setPendingConfirm({
                                  title: enabling ? `Allow "${tool.name}" for this assistant?` : `Remove "${tool.name}" access?`,
                                  description: enabling
                                    ? `"${activeAgent.name}" will be permitted to request this action during runs.`
                                    : `"${activeAgent.name}" will immediately lose access to "${tool.name}".`,
                                  consequence:
                                    enabling && isSensitive
                                      ? 'This is a write action — whenever triggered, it will pause in Human Approvals until reviewed.'
                                      : undefined,
                                  tone: enabling && isSensitive ? 'warning' : 'default',
                                  confirmLabel: enabling ? 'Grant tool access' : 'Remove access',
                                  action: () => toggleToolMut.mutate(Array.from(next)),
                                });
                              }}
                              className="mt-0.5 h-4 w-4 accent-[#0f766e]"
                            />
                            <div>
                              <div className="font-mono text-xs font-medium text-ink">{tool.name}</div>
                              <div className="text-xs text-secondary">{tool.description}</div>
                            </div>
                          </div>
                          <span className="shrink-0 rounded bg-raised px-2 py-0.5 text-[11px] font-medium text-secondary">
                            {isSensitive ? 'Needs approval' : 'Safe read-only'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </Card>
              </div>

              {can('executions:run') ? (
                <Card>
                  <h3 className="text-sm font-medium text-ink">Run this workflow now</h3>
                  <p className="mt-1 text-xs text-secondary">
                    Try asking about a warranty policy or requesting a ticket like &ldquo;Open a $150 SLA credit ticket for order ORD-4021&rdquo; to see human approval pause in action.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      value={testInput}
                      onChange={(e) => setTestInput(e.target.value)}
                      aria-label="Workflow prompt input"
                      className="h-10 flex-1 rounded-lg border border-black/[0.12] px-3 text-sm"
                    />
                    <button
                      type="button"
                      disabled={runMut.isPending || testInput.trim().length < 2}
                      onClick={() => runMut.mutate()}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-accent px-5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                    >
                      <Play className="h-4 w-4" strokeWidth={1.5} />
                      <span>{runMut.isPending ? 'Running...' : 'Run workflow'}</span>
                    </button>
                  </div>
                </Card>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}
