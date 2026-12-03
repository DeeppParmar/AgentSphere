'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Plus, Save, Wrench } from 'lucide-react';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Card, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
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

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<WorkflowNode | null>(null);
  const [draftGraph, setDraftGraph] = useState<WorkflowDefinition>({ nodes: [], edges: [] });
  const [testInput, setTestInput] = useState('What is the replacement window for standard hardware?');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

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
      setNotice('Agent created with initial v1 prompt and workflow map.');
      void qc.invalidateQueries({ queryKey: ['agents'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to create agent.'),
  });

  const saveGraphMut = useMutation({
    mutationFn: () => {
      if (!detailQ.data) throw new Error('No agent selected');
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
      setNotice('Workflow map saved.');
      void qc.invalidateQueries({ queryKey: ['agent-detail', tenant?.id, selectedId] });
      void qc.invalidateQueries({ queryKey: ['agents'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save workflow map.'),
  });

  const toggleToolMut = useMutation({
    mutationFn: (nextIds: string[]) =>
      apiFetch(`/api/v1/agents/${selectedId}/tools`, {
        method: 'PUT',
        body: JSON.stringify({ toolIds: nextIds }),
      }),
    onSuccess: () => {
      setNotice('Tool allowlist updated.');
      void qc.invalidateQueries({ queryKey: ['agent-detail', tenant?.id, selectedId] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to update allowed tools.'),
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

  return (
    <AppShell>
      <PageHeader
        title="Agents & workflow builder"
        description="Design how each AI assistant searches knowledge, uses approved tools, and pauses for human review."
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
            </div>
            <div>
              <label className="block text-xs font-medium text-ink">Max workflow steps (safety cap)</label>
              <input
                type="number"
                min={1}
                max={15}
                value={newMaxSteps}
                onChange={(e) => setNewMaxSteps(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-ink">Plain-English purpose</label>
              <input
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Helps team members look up warranty policies and draft customer responses"
                className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-ink">Initial system instructions (v1)</label>
              <textarea
                rows={3}
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-black/[0.12] p-3 text-sm"
              />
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
              onClick={() => createMut.mutate()}
              className="h-9 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
            >
              {createMut.isPending ? 'Creating...' : 'Create agent'}
            </button>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-3">
          <div className="text-xs font-medium text-muted">Organization agents</div>
          {(agentsQ.data?.agents ?? []).map((ag) => (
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
                    <h3 className="text-sm font-medium text-ink">Selected step settings</h3>
                    {can('agents:write') ? (
                      <button
                        type="button"
                        disabled={saveGraphMut.isPending}
                        onClick={() => saveGraphMut.mutate()}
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
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-secondary">What happens here</label>
                        <input
                          value={selectedNode.summary}
                          disabled={!can('agents:write')}
                          onChange={(e) => updateSelectedNode({ summary: e.target.value })}
                          className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="mt-4 text-xs text-muted">Click a step in the workflow map above to edit it.</p>
                  )}
                </Card>

                <Card>
                  <div className="flex items-center gap-2 border-b border-black/[0.08] pb-3">
                    <Wrench className="h-4 w-4 text-accent" strokeWidth={1.5} />
                    <h3 className="text-sm font-medium text-ink">Allowed tools (safety allowlist)</h3>
                  </div>
                  <p className="mt-2 text-xs text-secondary">
                    The agent can only invoke tools checked below. Write actions pause for human sign-off.
                  </p>
                  <div className="mt-3 space-y-2">
                    {(toolsQ.data?.tools ?? []).map((tool) => {
                      const checked = allowedSet.has(tool.id);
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
                                const next = new Set(allowedSet);
                                if (e.target.checked) next.add(tool.id);
                                else next.delete(tool.id);
                                toggleToolMut.mutate(Array.from(next));
                              }}
                              className="mt-0.5 h-4 w-4 accent-[#0f766e]"
                            />
                            <div>
                              <div className="font-mono text-xs font-medium text-ink">{tool.name}</div>
                              <div className="text-xs text-secondary">{tool.description}</div>
                            </div>
                          </div>
                          <span className="shrink-0 rounded bg-raised px-2 py-0.5 text-[11px] text-secondary">
                            {tool.requires_approval || tool.risk_level === 'write' ? 'Needs approval' : 'Read-only'}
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
