'use client';

import React from 'react';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-black/[0.08] pb-4">
      <div>
        <h1 className="text-[28px] font-medium leading-[1.15] tracking-[-0.015em] text-ink">{title}</h1>
        <p className="mt-1 text-sm text-secondary">{description}</p>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-xl border border-black/[0.08] bg-surface p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ${className}`}>
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  comparison,
  accent,
}: {
  label: string;
  value: string;
  comparison: string;
  accent?: boolean;
}) {
  return (
    <div className="rounded-xl border border-black/[0.08] bg-surface p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <div className="text-[13px] font-normal text-secondary">{label}</div>
      <div className={`mt-2 text-[28px] font-medium leading-none tabular-nums ${accent ? 'text-accent' : 'text-ink'}`}>
        {value}
      </div>
      <div className="mt-2 text-xs text-muted tabular-nums">{comparison}</div>
    </div>
  );
}

const STATUS_MAP: Record<string, { label: string; dot: string; text: string }> = {
  active: { label: 'Active', dot: 'bg-emerald-600', text: 'text-emerald-700' },
  completed: { label: 'Completed', dot: 'bg-emerald-600', text: 'text-emerald-700' },
  indexed: { label: 'Indexed', dot: 'bg-emerald-600', text: 'text-emerald-700' },
  approved: { label: 'Approved', dot: 'bg-emerald-600', text: 'text-emerald-700' },
  healthy: { label: 'Healthy', dot: 'bg-emerald-600', text: 'text-emerald-700' },
  simulated_paid: { label: 'Paid (Simulated)', dot: 'bg-emerald-600', text: 'text-emerald-700' },
  waiting_approval: { label: 'Needs approval', dot: 'bg-amber-500', text: 'text-amber-700' },
  pending: { label: 'Pending', dot: 'bg-amber-500', text: 'text-amber-700' },
  simulated_open: { label: 'Open (Simulated)', dot: 'bg-amber-500', text: 'text-amber-700' },
  running: { label: 'Running', dot: 'bg-accent', text: 'text-accent' },
  draft: { label: 'Draft', dot: 'bg-zinc-400', text: 'text-secondary' },
  archived: { label: 'Archived', dot: 'bg-zinc-400', text: 'text-muted' },
  failed: { label: 'Failed', dot: 'bg-red-600', text: 'text-red-700' },
  rejected: { label: 'Rejected', dot: 'bg-red-600', text: 'text-red-700' },
  cancelled: { label: 'Cancelled', dot: 'bg-zinc-500', text: 'text-secondary' },
  suspended: { label: 'Suspended', dot: 'bg-red-600', text: 'text-red-700' },
};

export function StatusPill({ status }: { status: string }) {
  const cfg = STATUS_MAP[status] ?? { label: status.replaceAll('_', ' '), dot: 'bg-zinc-400', text: 'text-secondary' };
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-black/[0.08] bg-raised px-2 py-0.5 text-xs font-medium ${cfg.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-black/[0.12] bg-surface px-6 py-12 text-center">
      <div className="text-base font-medium text-ink">{title}</div>
      <p className="mt-1 max-w-md text-sm text-secondary">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="mb-4 rounded-lg border border-red-600/20 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      {message}
    </div>
  );
}
