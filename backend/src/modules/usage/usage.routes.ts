import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../db/pool.js';
import { recordAudit } from '../../security/audit.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import { scopeFor, type AuthedRequest } from '../../security/rbac.js';
import { AppError } from '../../utils/errors.js';

export const usageRouter = Router();
usageRouter.use(authenticate as never);

const PLAN_PRICING: Record<
  string,
  { label: string; baseFeeCents: number; includedTokens: number; overagePer1kCents: number; summary: string }
> = {
  starter: {
    label: 'Starter',
    baseFeeCents: 2900,
    includedTokens: 500_000,
    overagePer1kCents: 2,
    summary: 'For small pilot teams getting started with safe AI workflows.',
  },
  growth: {
    label: 'Growth',
    baseFeeCents: 9900,
    includedTokens: 2_500_000,
    overagePer1kCents: 1.5,
    summary: 'For growing operations needing higher token quotas and multi-agent tools.',
  },
  enterprise: {
    label: 'Enterprise',
    baseFeeCents: 29900,
    includedTokens: 10_000_000,
    overagePer1kCents: 1,
    summary: 'High-volume governance with the lowest overage rate and top concurrency.',
  },
};

usageRouter.get('/summary', requirePermission('usage:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const summary = await withTenantTx(scopeFor(auth), async (db) => {
      const tenantRes = await db.query<{
        plan: string;
        daily_token_limit: number;
        monthly_token_limit: number;
        monthly_budget_cents: number;
        max_concurrent_runs: number;
      }>(
        'SELECT plan, daily_token_limit, monthly_token_limit, monthly_budget_cents, max_concurrent_runs FROM tenants WHERE id = $1',
        [auth.tenantId]
      );
      const tenant = tenantRes.rows[0];

      const seriesRes = await db.query<{
        usage_date: string;
        tokens_used: number;
        cost_cents: string;
        executions_count: number;
      }>(
        `SELECT usage_date::text, tokens_used, cost_cents, executions_count
         FROM token_usage_daily
         WHERE tenant_id = $1 AND usage_date >= CURRENT_DATE - 13
         ORDER BY usage_date ASC`,
        [auth.tenantId]
      );

      const todayRes = await db.query<{ tokens_used: number; cost_cents: string; executions_count: number }>(
        `SELECT COALESCE(tokens_used, 0) AS tokens_used, COALESCE(cost_cents, 0) AS cost_cents, COALESCE(executions_count, 0) AS executions_count
         FROM token_usage_daily WHERE tenant_id = $1 AND usage_date = CURRENT_DATE`,
        [auth.tenantId]
      );

      const monthRes = await db.query<{ tokens_used: string; cost_cents: string; executions_count: string }>(
        `SELECT COALESCE(SUM(tokens_used), 0)::text AS tokens_used,
                COALESCE(SUM(cost_cents), 0)::text AS cost_cents,
                COALESCE(SUM(executions_count), 0)::text AS executions_count
         FROM token_usage_daily
         WHERE tenant_id = $1 AND date_trunc('month', usage_date) = date_trunc('month', CURRENT_DATE)`,
        [auth.tenantId]
      );

      const pendingApprovalsRes = await db.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM approval_events WHERE tenant_id = $1 AND status = 'pending'",
        [auth.tenantId]
      );

      return {
        limits: tenant,
        today: {
          tokensUsed: Number(todayRes.rows[0]?.tokens_used ?? 0),
          costCents: Number(todayRes.rows[0]?.cost_cents ?? 0),
          executionsCount: Number(todayRes.rows[0]?.executions_count ?? 0),
        },
        month: {
          tokensUsed: Number(monthRes.rows[0]?.tokens_used ?? 0),
          costCents: Number(monthRes.rows[0]?.cost_cents ?? 0),
          executionsCount: Number(monthRes.rows[0]?.executions_count ?? 0),
        },
        pendingApprovals: Number(pendingApprovalsRes.rows[0]?.count ?? 0),
        dailySeries: seriesRes.rows.map((r) => ({
          date: r.usage_date.slice(0, 10),
          tokensUsed: Number(r.tokens_used),
          costCents: Number(r.cost_cents),
          executionsCount: Number(r.executions_count),
        })),
      };
    });

    res.json(summary);
  } catch (err) {
    next(err);
  }
});

usageRouter.get('/billing/invoices', requirePermission('usage:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const invoices = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query('SELECT * FROM billing_invoices WHERE tenant_id = $1 ORDER BY period_month DESC', [
        auth.tenantId,
      ]);
      return r.rows;
    });
    res.json({
      invoices,
      planCatalog: PLAN_PRICING,
      simulationNotice: 'Billing figures are simulated for capacity planning and demonstration. No real charges occur.',
    });
  } catch (err) {
    next(err);
  }
});

usageRouter.post('/billing/simulate', requirePermission('billing:manage') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({
      plan: z.enum(['starter', 'growth', 'enterprise']).optional(),
      markPaid: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid billing simulation options.');

    const invoice = await withTenantTx(scopeFor(auth), async (db) => {
      if (parsed.data.plan) {
        await db.query('UPDATE tenants SET plan = $2, updated_at = NOW() WHERE id = $1', [
          auth.tenantId,
          parsed.data.plan,
        ]);
      }
      const tRes = await db.query<{ plan: string }>('SELECT plan FROM tenants WHERE id = $1', [auth.tenantId]);
      const plan = tRes.rows[0]?.plan ?? 'growth';
      const pricing = PLAN_PRICING[plan] ?? PLAN_PRICING.growth;

      const mRes = await db.query<{ tokens: string; runs: string }>(
        `SELECT COALESCE(SUM(tokens_used), 0)::text AS tokens, COALESCE(SUM(executions_count), 0)::text AS runs
         FROM token_usage_daily
         WHERE tenant_id = $1 AND date_trunc('month', usage_date) = date_trunc('month', CURRENT_DATE)`,
        [auth.tenantId]
      );
      const tokens = Number(mRes.rows[0]?.tokens ?? 0);
      const runs = Number(mRes.rows[0]?.runs ?? 0);
      const overageTokens = Math.max(0, tokens - pricing.includedTokens);
      const usageFeeCents = Math.round((overageTokens / 1000) * pricing.overagePer1kCents);
      const totalCents = pricing.baseFeeCents + usageFeeCents;
      const period = new Date().toISOString().slice(0, 7);
      const status = parsed.data.markPaid ? 'simulated_paid' : 'simulated_open';

      const invRes = await db.query(
        `INSERT INTO billing_invoices (tenant_id, period_month, plan, base_fee_cents, usage_fee_cents, total_cents, tokens_billed, runs_billed, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (tenant_id, period_month)
         DO UPDATE SET
           plan = EXCLUDED.plan,
           base_fee_cents = EXCLUDED.base_fee_cents,
           usage_fee_cents = EXCLUDED.usage_fee_cents,
           total_cents = EXCLUDED.total_cents,
           tokens_billed = EXCLUDED.tokens_billed,
           runs_billed = EXCLUDED.runs_billed,
           status = EXCLUDED.status,
           generated_at = NOW()
         RETURNING *`,
        [auth.tenantId, period, plan, pricing.baseFeeCents, usageFeeCents, totalCents, tokens, runs, status]
      );

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'billing.simulated',
        resourceType: 'billing_invoice',
        resourceId: period,
        requestId: (req as AuthedRequest).requestId,
        metadata: { plan, totalCents, status },
      });

      return invRes.rows[0];
    });

    res.json({ invoice });
  } catch (err) {
    next(err);
  }
});
