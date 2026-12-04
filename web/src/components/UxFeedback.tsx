'use client';

import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  HelpCircle,
  Info,
  Lock,
  Sparkles,
  X,
} from 'lucide-react';
import React, { createContext, useCallback, useContext, useEffect, useId, useState } from 'react';

/* -------------------------------------------------------------------------- */
/* Toast feedback system                                                       */
/* -------------------------------------------------------------------------- */

export type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface ToastContextValue {
  showToast: (toast: Omit<ToastItem, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed bottom-4 left-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-surface p-3.5 shadow-lg ${
              t.tone === 'error'
                ? 'border-red-600/25'
                : t.tone === 'success'
                ? 'border-emerald-700/25'
                : 'border-black/[0.12]'
            }`}
          >
            {t.tone === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" strokeWidth={1.75} />
            ) : t.tone === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" strokeWidth={1.75} />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-ink">{t.title}</div>
              {t.description ? <p className="mt-0.5 text-xs text-secondary">{t.description}</p> : null}
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismiss(t.id)}
              className="rounded p-0.5 text-secondary hover:bg-raised hover:text-ink"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) return { showToast: () => {} };
  return ctx;
}

/* -------------------------------------------------------------------------- */
/* Reusable Confirmation Dialog Box for CRUD & Sensitive Actions              */
/* -------------------------------------------------------------------------- */

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  consequence?: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'warning' | 'danger';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  consequence,
  details,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'default',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!loading) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-black/[0.1] bg-surface p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                tone === 'danger'
                  ? 'bg-red-50 text-red-700'
                  : tone === 'warning'
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-[#0f766e]/10 text-[#0f766e]'
              }`}
            >
              {tone === 'default' ? (
                <CheckCircle2 className="h-5 w-5" strokeWidth={1.75} />
              ) : (
                <AlertTriangle className="h-5 w-5" strokeWidth={1.75} />
              )}
            </span>
            <div>
              <h2 id={titleId} className="text-[17px] font-semibold leading-snug text-ink">
                {title}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-secondary">{description}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            aria-label="Close confirmation dialog"
            onClick={onCancel}
            className="rounded-lg p-1 text-secondary hover:bg-raised hover:text-ink disabled:opacity-40"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {details && details.length > 0 ? (
          <ul className="mt-4 space-y-1.5 rounded-xl border border-black/[0.08] bg-paper p-3.5 text-[13px] text-ink">
            {details.map((item, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {consequence ? (
          <div
            className={`mt-4 rounded-xl border p-3 text-[13px] leading-relaxed ${
              tone === 'danger'
                ? 'border-red-600/20 bg-red-50 text-red-900'
                : 'border-amber-600/25 bg-amber-50 text-amber-950'
            }`}
          >
            {consequence}
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-black/[0.12] bg-surface px-4 text-sm font-medium text-ink hover:bg-raised disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`inline-flex h-10 items-center justify-center rounded-lg px-4 text-sm font-medium text-white transition-colors disabled:opacity-50 ${
              tone === 'danger'
                ? 'bg-red-700 hover:bg-red-800'
                : tone === 'warning'
                ? 'bg-amber-700 hover:bg-amber-800'
                : 'bg-accent hover:bg-accent-hover'
            }`}
          >
            {loading ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Section Intro Popup (first-visit brief explainer + full ? Guide modal)     */
/* -------------------------------------------------------------------------- */

export interface SectionGuideConfig {
  pageKey: string;
  title: string;
  plainSummary: string;
  highlights: string[];
  glossary: Array<{ term: string; meaning: string }>;
  accessNote: string;
}

export function SectionGuideControls({ guide }: { guide: SectionGuideConfig }) {
  const [showBriefPopup, setShowBriefPopup] = useState(false);
  const [showFullModal, setShowFullModal] = useState(false);
  const modalTitleId = useId();
  const storageKey = `agentsphere_guide_seen_v1_${guide.pageKey}`;

  useEffect(() => {
    try {
      const seen = window.localStorage.getItem(storageKey);
      if (!seen) {
        setShowBriefPopup(true);
      }
    } catch {
      // Ignore storage access errors in restricted browsers
    }
  }, [storageKey]);

  useEffect(() => {
    if (!showFullModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowFullModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showFullModal]);

  const dismissBrief = (remember: boolean) => {
    setShowBriefPopup(false);
    if (remember) {
      try {
        window.localStorage.setItem(storageKey, '1');
      } catch {}
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setShowBriefPopup(false);
          setShowFullModal(true);
        }}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-black/[0.12] bg-surface px-3 text-[13px] font-medium text-ink transition-colors hover:bg-raised"
      >
        <HelpCircle className="h-4 w-4 text-accent" strokeWidth={1.75} />
        <span>How this works</span>
      </button>

      {/* Non-blocking first-visit brief popup explainer */}
      {showBriefPopup && !showFullModal ? (
        <aside
          aria-label={`Quick guide for ${guide.title}`}
          className="fixed bottom-4 right-4 z-30 w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-[#0f766e]/25 bg-surface p-4 shadow-xl"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0f766e]/10 text-[#0f766e]">
                <Sparkles className="h-4 w-4" strokeWidth={1.75} />
              </span>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-accent">Quick guide</div>
                <div className="text-sm font-semibold text-ink">{guide.title}</div>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close quick guide"
              onClick={() => dismissBrief(true)}
              className="rounded-lg p-1 text-secondary hover:bg-raised hover:text-ink"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
          <p className="mt-2.5 text-[13px] leading-relaxed text-secondary">{guide.plainSummary}</p>
          <ul className="mt-2.5 space-y-1 text-xs text-ink">
            {guide.highlights.slice(0, 3).map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-black/[0.06] pt-2.5">
            <button
              type="button"
              onClick={() => {
                dismissBrief(true);
                setShowFullModal(true);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
              Simple terms & roles
            </button>
            <button
              type="button"
              onClick={() => dismissBrief(true)}
              className="inline-flex h-8 items-center rounded-lg bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover"
            >
              Got it
            </button>
          </div>
        </aside>
      ) : null}

      {/* Full guide modal opened on demand */}
      {showFullModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]"
          onClick={() => setShowFullModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-black/[0.1] bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-black/[0.08] pb-3.5">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-accent">Simple section guide</div>
                <h2 id={modalTitleId} className="mt-0.5 text-lg font-semibold text-ink">
                  {guide.title}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close guide modal"
                onClick={() => setShowFullModal(false)}
                className="rounded-lg p-1 text-secondary hover:bg-raised hover:text-ink"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-ink">{guide.plainSummary}</p>

            <div className="mt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-secondary">What you can do here</h3>
              <ul className="mt-2 space-y-2 text-[13px] text-ink">
                {guide.highlights.map((h, i) => (
                  <li key={i} className="flex items-start gap-2 rounded-lg bg-paper px-3 py-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>

            {guide.glossary.length > 0 ? (
              <div className="mt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-secondary">Plain-English terms</h3>
                <div className="mt-2 divide-y divide-black/[0.06] rounded-xl border border-black/[0.08] bg-paper">
                  {guide.glossary.map((g, i) => (
                    <div key={i} className="px-3.5 py-2.5">
                      <div className="text-[13px] font-medium text-ink">{g.term}</div>
                      <div className="mt-0.5 text-xs leading-relaxed text-secondary">{g.meaning}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="mt-4 rounded-xl border border-[#0f766e]/20 bg-[#0f766e]/5 p-3 text-xs leading-relaxed text-ink">
              <strong className="font-medium">Who can make changes here:</strong> {guide.accessNote}
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowFullModal(false)}
                className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover"
              >
                Close guide
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Small UI/UX Micro-Functions (Copy, Hints, Role Guard Banner)               */
/* -------------------------------------------------------------------------- */

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const { showToast } = useToast();

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      showToast({ title: 'Copied to clipboard', tone: 'success' });
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast({ title: 'Could not copy automatically', tone: 'error' });
    }
  };

  return (
    <button
      type="button"
      onClick={() => void onCopy()}
      aria-label={label}
      className="inline-flex h-7 items-center gap-1 rounded-md border border-black/[0.1] bg-surface px-2 text-xs font-medium text-secondary transition-colors hover:bg-raised hover:text-ink"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-700" strokeWidth={1.75} /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  );
}

export function FieldHint({ children }: { children: React.ReactNode }) {
  return <p className="mt-1 text-xs leading-relaxed text-secondary">{children}</p>;
}

export function AccessRestricted({
  title,
  reason,
  allowedRoles,
}: {
  title: string;
  reason: string;
  allowedRoles: string;
}) {
  return (
    <div className="rounded-xl border border-black/[0.08] bg-surface p-8 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-raised text-ink">
        <Lock className="h-5 w-5" strokeWidth={1.5} />
      </div>
      <h2 className="mt-3 text-base font-semibold text-ink">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-secondary">{reason}</p>
      <p className="mt-3 text-xs font-medium text-accent">Available to: {allowedRoles}</p>
    </div>
  );
}
