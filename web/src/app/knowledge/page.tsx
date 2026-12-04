'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search, Upload } from 'lucide-react';
import React, { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SECTION_GUIDES } from '@/components/PageGuides';
import { Card, ErrorBanner, PageHeader, StatusPill } from '@/components/UiPrimitives';
import { ConfirmDialog, CopyButton, FieldHint, useToast } from '@/components/UxFeedback';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface DocumentRow {
  id: string;
  title: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  status: string;
  chunk_count: number;
  last_indexed_at: string;
}

interface SearchMatch {
  id: string;
  document_title?: string;
  content: string;
  score: number;
}

export default function KnowledgePage() {
  const { tenant, can } = useAuth();
  const qc = useQueryClient();
  const { showToast } = useToast();

  const [title, setTitle] = useState('');
  const [filename, setFilename] = useState('support-handbook.md');
  const [mimeType, setMimeType] = useState<'text/markdown' | 'text/plain' | 'text/csv' | 'application/json'>('text/markdown');
  const [content, setContent] = useState('');
  const [searchQuery, setSearchQuery] = useState('hardware replacement days');
  const [docFilter, setDocFilter] = useState('');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    details?: string[];
    confirmLabel: string;
    action: () => void;
  } | null>(null);

  const docsQ = useQuery({
    queryKey: ['knowledge-docs', tenant?.id],
    queryFn: () => apiFetch<{ documents: DocumentRow[] }>('/api/v1/knowledge/documents'),
  });

  const chunksQ = useQuery({
    queryKey: ['knowledge-chunks', tenant?.id, selectedDocId],
    enabled: Boolean(selectedDocId),
    queryFn: () =>
      apiFetch<{ chunks: Array<{ id: string; chunk_index: number; content: string; token_count: number }> }>(
        `/api/v1/knowledge/documents/${selectedDocId}/chunks`
      ),
  });

  const uploadMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/knowledge/documents', {
        method: 'POST',
        body: JSON.stringify({ title, filename, mimeType, content }),
      }),
    onSuccess: () => {
      setTitle('');
      setContent('');
      setError(null);
      setPendingConfirm(null);
      setNotice('Document saved and indexed into private organization sections.');
      showToast({ title: 'Document added to library', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['knowledge-docs', tenant?.id] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Upload failed.');
    },
  });

  const reindexMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/knowledge/documents/${id}/reindex`, { method: 'POST' }),
    onSuccess: () => {
      setPendingConfirm(null);
      setNotice('Document re-processed and ready for search.');
      showToast({ title: 'Document re-indexed', tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['knowledge-docs', tenant?.id] });
      if (selectedDocId) void qc.invalidateQueries({ queryKey: ['knowledge-chunks', tenant?.id, selectedDocId] });
    },
    onError: (err) => {
      setPendingConfirm(null);
      setError(err instanceof ApiError ? err.message : 'Re-index failed.');
    },
  });

  const searchMut = useMutation({
    mutationFn: () =>
      apiFetch<{ matches: SearchMatch[] }>('/api/v1/knowledge/retrieve', {
        method: 'POST',
        body: JSON.stringify({ query: searchQuery, topK: 4 }),
      }),
  });

  const visibleDocs = (docsQ.data?.documents ?? []).filter((d) =>
    `${d.title} ${d.filename}`.toLowerCase().includes(docFilter.trim().toLowerCase())
  );

  return (
    <AppShell>
      <PageHeader
        title="Knowledge library"
        description="Upload company handbooks, policies, and FAQs. Files stay strictly isolated inside your workspace."
        guide={SECTION_GUIDES.knowledge}
      />

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        details={pendingConfirm?.details}
        confirmLabel={pendingConfirm?.confirmLabel}
        loading={uploadMut.isPending || reindexMut.isPending}
        onConfirm={() => pendingConfirm?.action()}
        onCancel={() => setPendingConfirm(null)}
      />

      <ErrorBanner message={error} />
      {notice ? (
        <div className="mb-4 rounded-lg border border-emerald-600/20 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <h2 className="text-base font-semibold text-ink">Test company knowledge search</h2>
            <p className="mt-1 text-xs leading-relaxed text-secondary">
              Preview the exact answers your AI finds inside {tenant?.name ?? 'your company'} files.
            </p>
            <div className="mt-3 flex gap-2">
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ask a question like: what is our refund window?"
                className="h-9 flex-1 rounded-lg border border-black/[0.12] px-3 text-sm"
              />
              <button
                type="button"
                onClick={() => searchMut.mutate()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover"
              >
                <Search className="h-4 w-4" strokeWidth={1.5} />
                Search
              </button>
            </div>
            {searchMut.data ? (
              <div className="mt-4 space-y-2">
                {searchMut.data.matches.map((m) => (
                  <div key={m.id} className="rounded-lg border border-black/[0.08] bg-paper p-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-ink">{m.document_title ?? 'Document'}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-accent tabular-nums">
                          {m.score >= 0.45 ? 'Strong match' : 'Partial match'} ({m.score.toFixed(2)})
                        </span>
                        <CopyButton value={m.content} label="Copy snippet" />
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-secondary">{m.content}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-ink">Indexed documents</h2>
                <p className="text-xs text-secondary">Click any document title to inspect its readable text sections.</p>
              </div>
              <input
                value={docFilter}
                onChange={(e) => setDocFilter(e.target.value)}
                placeholder="Filter files..."
                aria-label="Filter documents"
                className="h-8 rounded-lg border border-black/[0.12] px-2.5 text-xs"
              />
            </div>
            <div className="mt-3 divide-y divide-black/[0.06]">
              {visibleDocs.map((doc) => (
                <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedDocId(selectedDocId === doc.id ? null : doc.id)}
                        className="text-sm font-medium text-ink hover:text-accent hover:underline"
                      >
                        {doc.title}
                      </button>
                      <StatusPill status={doc.status} />
                    </div>
                    <div className="mt-1 font-mono text-xs text-muted tabular-nums">
                      {doc.filename} · {doc.chunk_count} sections · {Math.max(1, Math.round(doc.size_bytes / 1024))} KB
                    </div>
                  </div>
                  {can('knowledge:write') ? (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingConfirm({
                          title: `Re-index "${doc.title}"?`,
                          description: 'Rebuild searchable text sections for this document.',
                          confirmLabel: 'Re-index now',
                          action: () => reindexMut.mutate(doc.id),
                        })
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-black/[0.1] px-3 text-xs font-medium text-secondary hover:bg-raised"
                    >
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Re-index
                    </button>
                  ) : null}
                </div>
              ))}
            </div>

            {chunksQ.data ? (
              <div className="mt-4 border-t border-black/[0.08] pt-4">
                <div className="text-xs font-medium text-ink">Indexed chunks preview</div>
                <div className="mt-2 space-y-2">
                  {chunksQ.data.chunks.map((c) => (
                    <div key={c.id} className="rounded-lg border border-black/[0.06] bg-paper p-2.5 text-xs text-secondary">
                      <span className="mr-2 font-mono text-accent">#{c.chunk_index}</span>
                      {c.content}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </Card>
        </div>

        <div className="lg:col-span-5">
          <Card>
            <div className="flex items-center gap-2">
              <Upload className="h-4 w-4 text-accent" strokeWidth={1.5} />
              <h2 className="text-base font-medium text-ink">Add knowledge document</h2>
            </div>
            <p className="mt-1 text-xs text-secondary">
              Paste text or load a file (.txt, .md, .csv, .json). The Python pipeline splits and indexes it automatically.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-ink">Document title</label>
                <input
                  value={title}
                  disabled={!can('knowledge:write')}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Shipping & Escalation Guide"
                  className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 text-sm disabled:bg-raised"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink">Filename</label>
                  <input
                    value={filename}
                    disabled={!can('knowledge:write')}
                    onChange={(e) => setFilename(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] px-3 font-mono text-xs disabled:bg-raised"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink">Format</label>
                  <select
                    value={mimeType}
                    disabled={!can('knowledge:write')}
                    onChange={(e) => setMimeType(e.target.value as typeof mimeType)}
                    className="mt-1 h-9 w-full rounded-lg border border-black/[0.12] bg-surface px-2.5 text-xs"
                  >
                    <option value="text/markdown">Markdown (.md)</option>
                    <option value="text/plain">Plain text (.txt)</option>
                    <option value="text/csv">CSV (.csv)</option>
                    <option value="application/json">JSON (.json)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink">Or choose a local file</label>
                <input
                  type="file"
                  accept=".txt,.md,.csv,.json"
                  disabled={!can('knowledge:write')}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setFilename(f.name);
                    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ''));
                    setContent(await f.text());
                  }}
                  className="mt-1 block w-full text-xs text-secondary"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink">Document content</label>
                <textarea
                  rows={6}
                  value={content}
                  disabled={!can('knowledge:write')}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Paste policy, runbook, or product documentation..."
                  className="mt-1 w-full rounded-lg border border-black/[0.12] p-3 text-sm disabled:bg-raised"
                />
              </div>
              <button
                type="button"
                disabled={!can('knowledge:write') || uploadMut.isPending || title.length < 2 || content.length < 5}
                onClick={() =>
                  setPendingConfirm({
                    title: `Upload & index "${title}"?`,
                    description: `Add "${filename}" to ${tenant?.name ?? 'your workspace'} knowledge library.`,
                    details: [
                      'Automatically split into searchable sections',
                      'Visible strictly to authorized users inside your organization',
                    ],
                    confirmLabel: 'Upload & index',
                    action: () => uploadMut.mutate(),
                  })
                }
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              >
                <Upload className="h-4 w-4" strokeWidth={1.5} />
                {uploadMut.isPending ? 'Indexing...' : 'Upload & index'}
              </button>
              <FieldHint>Only AI builders and Organization owners can upload or re-index documents.</FieldHint>
            </div>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
