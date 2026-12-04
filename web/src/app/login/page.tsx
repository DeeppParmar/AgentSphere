'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ErrorBanner } from '@/components/UiPrimitives';
import { ApiError } from '@/lib/api';
import { ROLE_LABELS, useAuth, type UserRole } from '@/lib/auth';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginForm = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS: Array<{
  email: string;
  org: string;
  role: UserRole;
  tenantSlug: string;
  badge: string;
}> = [
  { email: 'owner@northstar.demo', org: 'Northstar Operations', role: 'organization_owner', tenantSlug: 'northstar', badge: 'Tier 4 · Owner' },
  { email: 'builder@northstar.demo', org: 'Northstar Operations', role: 'ai_builder', tenantSlug: 'northstar', badge: 'Tier 3 · Builder' },
  { email: 'operator@northstar.demo', org: 'Northstar Operations', role: 'workflow_operator', tenantSlug: 'northstar', badge: 'Tier 2 · Operator' },
  { email: 'auditor@northstar.demo', org: 'Northstar Operations', role: 'auditor', tenantSlug: 'northstar', badge: 'Tier 1 · Audit' },
  { email: 'admin@agentsphere.demo', org: 'Platform Governance', role: 'platform_admin', tenantSlug: 'northstar', badge: 'Tier 5 · Platform' },
  { email: 'owner@helios.demo', org: 'Helios Retail Group', role: 'organization_owner', tenantSlug: 'helios', badge: 'Tier 4 · Second org' },
];

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: 'owner@northstar.demo', password: 'DemoPass123!' },
  });

  const onSubmit = async (values: LoginForm, tenantSlug?: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await login(values.email, values.password, tenantSlug);
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-paper px-6 py-12">
      <div className="mx-auto grid max-w-5xl items-center gap-10 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="mb-6 flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-xs font-semibold text-white">
              AS
            </span>
            <span className="text-[18px] font-semibold tracking-[-0.01em] text-ink">AgentSphere</span>
          </div>

          <h1 className="text-[32px] font-medium leading-[1.15] tracking-[-0.02em] text-ink">
            AI workflows with clear human control
          </h1>
          <p className="mt-3 text-sm leading-6 text-secondary">
            Configure organization agents, ground answers in private documents, pause sensitive tool actions for review, and track token budgets in one workspace.
          </p>

          <form
            onSubmit={handleSubmit((vals) => void onSubmit(vals))}
            className="mt-6 space-y-4 rounded-xl border border-black/[0.08] bg-surface p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
          >
            <ErrorBanner message={error} />

            <div>
              <label htmlFor="email" className="block text-[13px] font-medium text-ink">
                Work email
              </label>
              <input
                id="email"
                type="email"
                {...register('email')}
                className="mt-1.5 h-10 w-full rounded-lg border border-black/[0.12] bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
              />
              {errors.email ? <p className="mt-1 text-xs text-red-600">{errors.email.message}</p> : null}
            </div>

            <div>
              <label htmlFor="password" className="block text-[13px] font-medium text-ink">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  {...register('password')}
                  className="h-10 w-full rounded-lg border border-black/[0.12] bg-surface pl-3 pr-10 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-secondary hover:bg-raised hover:text-ink"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" strokeWidth={1.5} /> : <Eye className="h-4 w-4" strokeWidth={1.5} />}
                </button>
              </div>
              {errors.password ? <p className="mt-1 text-xs text-red-600">{errors.password.message}</p> : null}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              <span>{submitting ? 'Signing in...' : 'Sign in to workspace'}</span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </form>
        </div>

        <div className="lg:col-span-7">
          <div className="rounded-xl border border-black/[0.08] bg-surface p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <div className="flex items-center justify-between gap-2 border-b border-black/[0.08] pb-3">
              <div>
                <h2 className="text-base font-medium text-ink">Role-based demo workspaces</h2>
                <p className="text-xs text-secondary">
                  Select any role below to sign in immediately with seeded organization data (password: DemoPass123!)
                </p>
              </div>
              <ShieldCheck className="h-5 w-5 text-accent" strokeWidth={1.5} />
            </div>

            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((acct) => {
                const info = ROLE_LABELS[acct.role];
                return (
                  <button
                    key={acct.email}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setValue('email', acct.email);
                      setValue('password', 'DemoPass123!');
                      void onSubmit({ email: acct.email, password: 'DemoPass123!' }, acct.tenantSlug);
                    }}
                    className="flex flex-col justify-between rounded-lg border border-black/[0.08] bg-paper p-3.5 text-left transition-colors hover:border-accent/40 hover:bg-raised"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="whitespace-nowrap text-[13px] font-medium text-ink">{info.label}</span>
                        <span className="truncate font-mono text-[11px] text-accent">{acct.org}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-secondary">{info.summary}</p>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-muted">{acct.email}</span>
                      <span className="rounded border border-black/[0.08] bg-surface px-1.5 py-0.5 text-[11px] font-medium text-ink">
                        {acct.badge}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
