'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, getAccessToken, setAccessToken, setActiveTenantOverride } from './api';

export type UserRole =
  | 'organization_owner'
  | 'ai_builder'
  | 'workflow_operator'
  | 'auditor'
  | 'platform_admin';

export interface AuthUser {
  id: string | null;
  email: string;
  fullName: string;
  role: UserRole;
  isPlatformAdmin: boolean;
  permissions: string[];
}

export interface AuthTenant {
  id: string;
  slug: string;
  name: string;
  plan?: string;
  status?: string;
}

export const ROLE_LABELS: Record<
  UserRole,
  { rank: number; tierLabel: string; label: string; summary: string }
> = {
  platform_admin: {
    rank: 5,
    tierLabel: 'Tier 5 · Platform Governance',
    label: 'Platform administrator',
    summary: 'Cross-company workspace lifecycle & oversight (does not touch customer keys, approvals, or billing)',
  },
  organization_owner: {
    rank: 4,
    tierLabel: 'Tier 4 · Workspace Owner',
    label: 'Organization owner',
    summary: 'Full control inside one organization: team roles (Tiers 1–4), billing, keys, API keys & approvals',
  },
  ai_builder: {
    rank: 3,
    tierLabel: 'Tier 3 · AI Engineering',
    label: 'AI builder',
    summary: 'Designs AI assistants, edits prompts, connects tools, uploads knowledge, and runs tests',
  },
  workflow_operator: {
    rank: 2,
    tierLabel: 'Tier 2 · Daily Operations',
    label: 'Workflow operator',
    summary: 'Runs approved workflows, inspects traces, and approves or rejects paused write actions',
  },
  auditor: {
    rank: 1,
    tierLabel: 'Tier 1 · Compliance Read-Only',
    label: 'Auditor',
    summary: 'Strict read-only review of traces, prompts, team list, usage, and immutable audit logs',
  },
};

interface AuthContextValue {
  user: AuthUser | null;
  tenant: AuthTenant | null;
  loading: boolean;
  login: (email: string, password: string, tenantSlug?: string) => Promise<void>;
  logout: () => Promise<void>;
  switchTenant: (tenant: AuthTenant) => void;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tenant, setTenant] = useState<AuthTenant | null>(null);
  const [loading, setLoading] = useState(true);

  const hydrate = useCallback(async () => {
    try {
      const token = getAccessToken();
      if (!token) {
        setLoading(false);
        return;
      }
      const data = await apiFetch<{ user: AuthUser; tenant: AuthTenant }>('/api/v1/auth/me');
      setUser(data.user);
      setTenant(data.tenant);
    } catch {
      setAccessToken(null);
      setUser(null);
      setTenant(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const login = useCallback(async (email: string, password: string, tenantSlug?: string) => {
    setActiveTenantOverride(null);
    const data = await apiFetch<{ accessToken: string; user: AuthUser; tenant: AuthTenant }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, tenantSlug }),
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    setTenant(data.tenant);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } catch {}
    setAccessToken(null);
    setActiveTenantOverride(null);
    setUser(null);
    setTenant(null);
  }, []);

  const switchTenant = useCallback((nextTenant: AuthTenant) => {
    setActiveTenantOverride(nextTenant.id);
    setTenant(nextTenant);
  }, []);

  const can = useCallback(
    (permission: string) => {
      if (!user) return false;
      return user.permissions.includes(permission);
    },
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, tenant, loading, login, logout, switchTenant, can }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
