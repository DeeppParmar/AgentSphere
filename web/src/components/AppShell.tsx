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
import { AccessRestricted } from '@/components/UxFeedback';
import { ROLE_LABELS, useAuth, type UserRole } from '@/lib/auth';

interface NavItem {
  href: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  roles: UserRole[];
  requiredAny?: string[];
  roleLabels?: Partial<Record<UserRole, string>>;
}

const ALL_USER_ROLES: UserRole[] = [
  'platform_admin',
  'organization_owner',
  'ai_builder',
  'workflow_operator',
  'auditor',
];

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Workspace',
    items: [
      {
        href: '/dashboard',
        label: 'Overview',
        hint: 'Your role-focused home view',
        icon: LayoutDashboard,
        roles: ALL_USER_ROLES,
        roleLabels: {
          platform_admin: 'Platform Control',
          organization_owner: 'Executive Overview',
          ai_builder: 'Engineering Studio',
          workflow_operator: 'Operations Desk',
          auditor: 'Compliance Overview',
        },
      },
      {
        href: '/agents',
        label: 'Agents & Workflows',
        hint: 'Design & run AI assistants',
        icon: Bot,
        roles: ['organization_owner', 'ai_builder'],
        requiredAny: ['agents:write'],
      },
      {
        href: '/prompts',
        label: 'Prompt Versions',
        hint: 'AI rules & history',
        icon: FileCode2,
        roles: ['organization_owner', 'ai_builder'],
        requiredAny: ['prompts:write'],
      },
      {
        href: '/tools',
        label: 'Tool Registry',
        hint: 'Allowed actions & safety',
        icon: Wrench,
        roles: ['organization_owner', 'ai_builder'],
        requiredAny: ['tools:write'],
      },
      {
        href: '/knowledge',
        label: 'Knowledge Library',
        hint: 'Private company docs',
        icon: BookOpen,
        roles: ['organization_owner', 'ai_builder'],
        requiredAny: ['knowledge:write'],
      },
    ],
  },
  {
    title: 'Operations',
    items: [
      {
        href: '/executions',
        label: 'Execution Traces',
        hint: 'Step-by-step run history',
        icon: Activity,
        roles: ['organization_owner', 'ai_builder', 'workflow_operator', 'auditor'],
        requiredAny: ['executions:read'],
      },
      {
        href: '/approvals',
        label: 'Human Approvals',
        hint: 'Review paused actions',
        icon: ShieldCheck,
        roles: ['organization_owner', 'workflow_operator'],
        requiredAny: ['approvals:decide'],
      },
      {
        href: '/usage',
        label: 'Usage & Billing',
        hint: 'Budgets & limits',
        icon: CreditCard,
        roles: ['platform_admin', 'organization_owner', 'auditor'],
        requiredAny: ['usage:read'],
        roleLabels: {
          platform_admin: 'Quota Oversight',
          auditor: 'Usage Review',
        },
      },
    ],
  },
  {
    title: 'Governance',
    items: [
      {
        href: '/providers',
        label: 'Providers & Safety',
        hint: 'AI engines & key vault',
        icon: ShieldAlert,
        roles: ['organization_owner', 'ai_builder'],
        requiredAny: ['secrets:read'],
      },
      {
        href: '/admin',
        label: 'Organization & Roles',
        hint: 'Team permissions & logs',
        icon: Users,
        roles: ['platform_admin', 'organization_owner', 'auditor'],
        requiredAny: ['members:read', 'members:manage', 'audit:read', 'tenants:manage'],
      },
    ],
  },
];

export function isRouteAllowedForRole(role: UserRole, pathname: string): boolean {
  const matched = NAV_GROUPS.flatMap((g) => g.items).find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );
  if (!matched) return true;
  return matched.roles.includes(role);
}

function allowedRolesSummary(pathname: string): string {
  const matched = NAV_GROUPS.flatMap((g) => g.items).find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );
  if (!matched) return 'Authorized workspace roles';
  return matched.roles.map((r) => ROLE_LABELS[r].label).join(', ');
}

const ROLE_SCOPE_BADGE: Record<string, string> = {
  platform_admin: 'Tier 5 · Platform governance',
  organization_owner: 'Tier 4 · Workspace owner',
  ai_builder: 'Tier 3 · AI engineering',
  workflow_operator: 'Tier 2 · Daily ops & approvals',
  auditor: 'Tier 1 · Read-only audit',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, tenant, loading, logout, can } = useAuth();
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
  const routeAllowed = isRouteAllowedForRole(user.role, pathname);

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        item.roles.includes(user.role) &&
        (!item.requiredAny || item.requiredAny.some((perm) => can(perm)))
    ),
  })).filter((group) => group.items.length > 0);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto px-4 py-4">
      <div>
        <div className="flex items-center justify-between px-2 pb-4">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-xs font-medium text-white">
              AS
            </span>
            <span className="text-[16px] font-semibold tracking-[-0.01em] text-ink">AgentSphere</span>
          </Link>
        </div>

        <div className="mb-4 rounded-xl border border-black/[0.08] bg-raised px-3 py-2.5">
          <div className="text-[11px] font-medium uppercase tracking-wide text-secondary">
            {user.role === 'platform_admin' ? 'Platform Governance' : 'Organization'}
          </div>
          <div className="truncate text-[13px] font-semibold text-ink">
            {user.role === 'platform_admin' ? 'All Company Workspaces' : (tenant?.name ?? 'Workspace')}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-1.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-accent">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              {roleInfo.label}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-secondary">{ROLE_SCOPE_BADGE[user.role] ?? 'Scoped role'}</div>
        </div>

        <nav aria-label="Primary navigation" className="space-y-4">
          {visibleGroups.map((group) => (
            <div key={group.title}>
              <div className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wide text-secondary">
                {group.title}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const displayLabel = item.roleLabels?.[user.role] ?? item.label;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={item.hint}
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
                      <span className="truncate">{displayLabel}</span>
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
          <div className="mx-auto max-w-[1440px] px-6 py-6 lg:px-8 lg:py-8">
            {routeAllowed ? (
              children
            ) : (
              <div className="space-y-4">
                <AccessRestricted
                  title="Outside your role workspace"
                  reason={`Your signed-in role (${roleInfo.label}) only displays tools and controls required for your responsibilities.`}
                  allowedRoles={allowedRolesSummary(pathname)}
                />
                <div className="text-center">
                  <Link
                    href="/dashboard"
                    className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover"
                  >
                    Return to my role overview
                  </Link>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
