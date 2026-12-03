'use client';

import {
  BookOpen,
  Bot,
  CheckCircle2,
  Play,
  Plus,
  Send,
  ShieldCheck,
  Wrench,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';

export type WorkflowNodeType =
  | 'trigger'
  | 'knowledge_retrieval'
  | 'model_call'
  | 'approval_gate'
  | 'tool_call'
  | 'output';

export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType;
  label: string;
  summary: string;
  x: number;
  y: number;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface WorkflowDefinition {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface StepOverlay {
  nodeId?: string | null;
  status: string;
  latencyMs?: number;
  tokensUsed?: number;
}

const NODE_META: Record<
  WorkflowNodeType,
  { kindLabel: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }
> = {
  trigger: { kindLabel: 'Start', icon: Play },
  knowledge_retrieval: { kindLabel: 'Knowledge', icon: BookOpen },
  model_call: { kindLabel: 'AI step', icon: Bot },
  approval_gate: { kindLabel: 'Approval', icon: ShieldCheck },
  tool_call: { kindLabel: 'Tool action', icon: Wrench },
  output: { kindLabel: 'Reply', icon: Send },
};

const NODE_WIDTH = 176;
const NODE_HEIGHT = 76;

/**
 * Automatically arranges workflow nodes into clean layered columns so connectors never overlap cards.
 */
function computeCleanLayout(def: WorkflowDefinition): WorkflowNode[] {
  if (!def.nodes.length) return [];
  const depth = new Map<string, number>();
  for (const n of def.nodes) depth.set(n.id, 0);

  for (let pass = 0; pass < def.nodes.length; pass++) {
    for (const edge of def.edges) {
      const sd = depth.get(edge.source) ?? 0;
      const td = depth.get(edge.target) ?? 0;
      if (td <= sd) depth.set(edge.target, sd + 1);
    }
  }

  const columns = new Map<number, WorkflowNode[]>();
  for (const node of def.nodes) {
    const col = depth.get(node.id) ?? 0;
    const list = columns.get(col) ?? [];
    list.push(node);
    columns.set(col, list);
  }

  const positioned: WorkflowNode[] = [];
  for (const [col, nodesInCol] of columns.entries()) {
    const colX = 24 + col * 224;
    const totalH = nodesInCol.length * NODE_HEIGHT + (nodesInCol.length - 1) * 24;
    const startY = Math.max(24, Math.round((240 - totalH) / 2));
    nodesInCol.forEach((n, idx) => {
      positioned.push({
        ...n,
        x: colX,
        y: startY + idx * (NODE_HEIGHT + 24),
      });
    });
  }
  return positioned;
}

export function WorkflowGraph({
  definition,
  selectedNodeId,
  onSelectNode,
  onAddNode,
  stepOverlays = [],
  readOnly = false,
}: {
  definition: WorkflowDefinition;
  selectedNodeId?: string | null;
  onSelectNode?: (node: WorkflowNode) => void;
  onAddNode?: (type: WorkflowNodeType) => void;
  stepOverlays?: StepOverlay[];
  readOnly?: boolean;
}) {
  const [zoom, setZoom] = useState(1);
  const [hasCustomZoom, setHasCustomZoom] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  const nodes = useMemo(() => computeCleanLayout(definition), [definition]);
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const maxX = Math.max(720, ...nodes.map((n) => n.x + NODE_WIDTH + 32));
  const maxY = Math.max(248, ...nodes.map((n) => n.y + NODE_HEIGHT + 28));

  React.useEffect(() => {
    if (hasCustomZoom || !containerRef.current) return;
    const width = containerRef.current.clientWidth;
    if (width > 0 && maxX > width) {
      setZoom(Math.max(0.65, Number(((width - 16) / maxX).toFixed(2))));
    }
  }, [hasCustomZoom, maxX]);

  const overlayByNode = useMemo(() => {
    const m = new Map<string, StepOverlay>();
    for (const s of stepOverlays) {
      if (s.nodeId) m.set(s.nodeId, s);
    }
    return m;
  }, [stepOverlays]);

  return (
    <div className="rounded-xl border border-black/[0.08] bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-ink">Workflow map</span>
          <span className="text-xs text-muted tabular-nums">
            {nodes.length} steps · {definition.edges.length} links
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {!readOnly && onAddNode ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowAddMenu((v) => !v)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-black/[0.08] bg-raised px-3 text-xs font-medium text-ink transition-colors hover:bg-black/[0.04]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                Add step
              </button>
              {showAddMenu ? (
                <div className="absolute right-0 top-9 z-20 w-48 rounded-lg border border-black/[0.08] bg-surface p-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
                  {(Object.keys(NODE_META) as WorkflowNodeType[]).map((t) => {
                    const Icon = NODE_META[t].icon;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          onAddNode(t);
                          setShowAddMenu(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-ink hover:bg-raised"
                      >
                        <Icon className="h-3.5 w-3.5 text-secondary" strokeWidth={1.5} />
                        {NODE_META[t].kindLabel}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => {
              setHasCustomZoom(true);
              setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(2))));
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-black/[0.08] text-secondary hover:bg-raised"
          >
            <ZoomOut className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
          <span className="w-11 text-center font-mono text-xs text-muted tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => {
              setHasCustomZoom(true);
              setZoom((z) => Math.min(1.3, Number((z + 0.1).toFixed(2))));
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-black/[0.08] text-secondary hover:bg-raised"
          >
            <ZoomIn className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            aria-label="Fit workflow map"
            onClick={() => {
              setHasCustomZoom(false);
              const width = containerRef.current?.clientWidth ?? maxX;
              setZoom(width < maxX ? Math.max(0.65, Number(((width - 16) / maxX).toFixed(2))) : 1);
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-black/[0.08] text-secondary hover:bg-raised"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="overflow-x-auto bg-paper"
        style={{
          backgroundImage: 'radial-gradient(rgba(24,24,27,0.09) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      >
        <div
          className="relative origin-top-left transition-transform duration-150 ease-craft"
          style={{ width: maxX * zoom, height: maxY * zoom }}
        >
          <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top left', width: maxX, height: maxY }}>
            <svg width={maxX} height={maxY} className="pointer-events-none absolute inset-0">
              <defs>
                <marker id="arrow-muted" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,1 L7,4 L0,7" fill="none" stroke="rgba(24,24,27,0.32)" strokeWidth="1.3" />
                </marker>
                <marker id="arrow-accent" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,1 L7,4 L0,7" fill="none" stroke="#0f766e" strokeWidth="1.5" />
                </marker>
              </defs>
              {definition.edges.map((edge) => {
                const src = nodeMap.get(edge.source);
                const tgt = nodeMap.get(edge.target);
                if (!src || !tgt) return null;

                const x1 = src.x + NODE_WIDTH;
                const y1 = src.y + NODE_HEIGHT / 2;
                const x2 = tgt.x;
                const y2 = tgt.y + NODE_HEIGHT / 2;
                const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
                const pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                const active = Boolean(overlayByNode.get(src.id) && overlayByNode.get(tgt.id));
                const midX = (x1 + x2) / 2;
                const midY = (y1 + y2) / 2 - 8;

                return (
                  <g key={edge.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={active ? '#0f766e' : 'rgba(24,24,27,0.22)'}
                      strokeWidth={active ? 2 : 1.5}
                      markerEnd={active ? 'url(#arrow-accent)' : 'url(#arrow-muted)'}
                    />
                    {edge.label ? (
                      <g transform={`translate(${midX}, ${midY})`}>
                        <rect
                          x={-34}
                          y={-10}
                          width={68}
                          height={18}
                          rx={5}
                          fill="#faf9f6"
                          stroke="rgba(24,24,27,0.1)"
                        />
                        <text
                          textAnchor="middle"
                          y={3}
                          fontSize={10}
                          fill="#52525b"
                          fontFamily="var(--font-sans)"
                        >
                          {edge.label}
                        </text>
                      </g>
                    ) : null}
                  </g>
                );
              })}
            </svg>

            {nodes.map((node, index) => {
              const meta = NODE_META[node.type] ?? NODE_META.model_call;
              const Icon = meta.icon;
              const overlay = overlayByNode.get(node.id);
              const isSelected = selectedNodeId === node.id;

              let borderClass = 'border-black/[0.1]';
              let dotClass = 'bg-zinc-300';
              if (overlay?.status === 'completed') {
                borderClass = 'border-emerald-600/40';
                dotClass = 'bg-emerald-600';
              } else if (overlay?.status === 'waiting_approval') {
                borderClass = 'border-amber-500/50';
                dotClass = 'bg-amber-500';
              } else if (overlay?.status === 'failed' || overlay?.status === 'rejected') {
                borderClass = 'border-red-600/50';
                dotClass = 'bg-red-600';
              }
              if (isSelected) {
                borderClass = 'border-accent ring-2 ring-accent/15';
              }

              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onSelectNode?.(node)}
                  style={{ left: node.x, top: node.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
                  className={`absolute flex flex-col justify-between rounded-xl border bg-surface p-3 text-left shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-colors duration-150 ease-craft hover:bg-raised/40 ${borderClass}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs text-secondary">
                      <Icon className="h-3.5 w-3.5 text-accent" strokeWidth={1.5} />
                      <span>{meta.kindLabel}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] text-muted tabular-nums">
                        {index + 1}/{nodes.length}
                      </span>
                      <span className={`h-2 w-2 rounded-full ${dotClass}`} />
                    </div>
                  </div>
                  <div>
                    <div className="truncate text-[13px] font-medium text-ink">{node.label}</div>
                    <div className="truncate text-[11px] text-muted">
                      {overlay?.latencyMs !== undefined ? `${overlay.latencyMs} ms · ` : ''}
                      {node.summary || 'Configured step'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.08] px-4 py-2 text-xs text-muted">
        <span>Click any step card to inspect or adjust its configuration.</span>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.5} />
            Completed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Human approval pause
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-red-600" />
            Blocked / failed
          </span>
        </div>
      </div>
    </div>
  );
}
