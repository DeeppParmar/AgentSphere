'use client';

import {
  Activity,
  BookOpen,
  Bot,
  CreditCard,
  FileCode2,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { ROLE_LABELS, useAuth } from '@/lib/auth';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  permission?: string;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Workspace',
    items: [
      { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
      { href: '/agents', label: 'Agents & Workflows', icon: Bot },
      { href: '/prompts', label: 'Prompt Versions', icon: FileCode2 },
      { href: '/tools', label: 'Tool Registry', icon: Wrench },
      { href: '/knowledge', label: 'Knowledge Library', icon: BookOpen },
    ],
  },
  {
    title: 'Operations',
    items: [
      { href: '/executions', label: 'Execution Traces', icon: Activity },
      { href: '/approvals', label: 'Human Approvals', icon: ShieldCheck },
      { href: '/usage', label: 'Usage & Billing', icon: CreditCard },
    ],
  },
  {
    title: 'Governance',
    items: [
      { href: '/providers', label: 'Providers & Safety', icon: ShieldAlert },
      { href: '/admin', label: 'Organization & Roles', icon: Users },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, tenant, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper text-sm text-secondary">
        Loading workspace...
      </div>
    );
  }

  const roleInfo = ROLE_LABELS[user.role];

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between px-4 py-4">
      <div>
        <div className="flex items-center justify-between px-2 pb-4">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-xs font-medium text-white">
              AS
            </span>
            <span className="text-[16px] font-semibold tracking-[-0.01em] text-ink">AgentSphere</span>
          </Link>
        </div>

        <div className="mb-4 rounded-lg border border-black/[0.08] bg-raised px-3 py-2.5">
          <div className="text-xs text-muted">Organization</div>
          <div className="truncate text-[13px] font-medium text-ink">{tenant?.name ?? 'Workspace'}</div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-accent">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            <span>{roleInfo.label}</span>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="mb-1.5 px-2 text-xs font-medium text-muted">{group.title}</div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[14px] transition-colors duration-150 ease-craft ${
                        active
                          ? 'bg-surface font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.08]'
                          : 'text-secondary hover:bg-black/[0.04] hover:text-ink'
                      }`}
                    >
                      <span className="flex h-5 w-5 items-center justify-center">
                        <Icon
                          className={`h-4 w-4 ${active ? 'text-accent' : 'text-muted'}`}
                          strokeWidth={1.5}
                        />
                      </span>
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="border-t border-black/[0.08] pt-3">
        <div className="px-2 pb-2">
          <div className="truncate text-[13px] font-medium text-ink">{user.fullName}</div>
          <div className="truncate text-xs text-muted">{user.email}</div>
        </div>
        <button
          type="button"
          onClick={async () => {
            await logout();
            router.push('/login');
          }}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm text-secondary transition-colors hover:bg-black/[0.04] hover:text-ink"
        >
          <LogOut className="h-4 w-4 text-muted" strokeWidth={1.5} />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-paper">
      {/* Mobile top bar */}
      <div className="flex h-14 items-center justify-between border-b border-black/[0.08] bg-surface px-4 lg:hidden">
        <span className="text-[15px] font-semibold text-ink">AgentSphere</span>
        <button
          type="button"
          aria-label="Toggle navigation"
          onClick={() => setMobileOpen((v) => !v)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-black/[0.08] text-ink"
        >
          {mobileOpen ? <X className="h-4 w-4" strokeWidth={1.5} /> : <Menu className="h-4 w-4" strokeWidth={1.5} />}
        </button>
      </div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="w-64 border-r border-black/[0.08] bg-paper">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation"
            className="flex-1 bg-black/20"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      ) : null}

      <div className="flex">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-black/[0.08] bg-paper lg:block">
          {sidebarContent}
        </aside>
        <main className="min-w-0 flex-1">
          <div className="mx-auto max-w-[1440px] px-6 py-6 lg:px-8 lg:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
