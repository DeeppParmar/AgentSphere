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

export const ROLE_LABELS: Record<UserRole, { label: string; summary: string }> = {
  organization_owner: {
    label: 'Organization owner',
    summary: 'Manages team roles, usage budgets, billing simulation, API keys, and approvals',
  },
  ai_builder: {
    label: 'AI builder',
    summary: 'Designs agents, edits prompts, connects tools, uploads knowledge, and runs tests',
  },
  workflow_operator: {
    label: 'Workflow operator',
    summary: 'Runs workflows, inspects execution traces, and approves or rejects paused tool calls',
  },
  auditor: {
    label: 'Auditor',
    summary: 'Read-only access to execution traces, prompt history, usage reports, and audit logs',
  },
  platform_admin: {
    label: 'Platform administrator',
    summary: 'Oversees all organizations, suspends or creates tenants, and monitors provider health',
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
