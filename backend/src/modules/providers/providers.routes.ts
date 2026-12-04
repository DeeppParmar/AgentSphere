import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../db/pool.js';
import { recordAudit } from '../../security/audit.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import { scopeFor, type AuthedRequest } from '../../security/rbac.js';
import { encryptSecret, maskSecret, signWebhookPayload, verifyWebhookSignature } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';
import { pyProvidersHealth } from '../pyClient.js';

export const providersRouter = Router();
providersRouter.use(authenticate as never);

providersRouter.get('/health', requirePermission('agents:read') as never, async (_req, res, next) => {
  try {
    const providers = await pyProvidersHealth();
    res.json({ providers });
  } catch (err) {
    next(err);
  }
});

providersRouter.get('/secrets', requirePermission('secrets:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const rows = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        `SELECT id, provider, label, key_masked, is_active, created_at, updated_at
         FROM provider_secrets
         WHERE tenant_id = $1
         ORDER BY created_at DESC`,
        [auth.tenantId]
      );
      return r.rows;
    });
    res.json({ secrets: rows });
  } catch (err) {
    next(err);
  }
});

providersRouter.post('/secrets', requirePermission('secrets:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({
      provider: z.enum(['openai', 'mock-primary', 'mock-fallback', 'webhook']),
      label: z.string().min(2).max(80),
      apiKey: z.string().min(8).max(300),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid secret.');

    const d = parsed.data;
    const encrypted = encryptSecret(d.apiKey);
    const masked = maskSecret(d.apiKey);

    const saved = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO provider_secrets (tenant_id, provider, label, encrypted_key, key_masked, is_active, created_by)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6)
         ON CONFLICT (tenant_id, provider, label)
         DO UPDATE SET encrypted_key = EXCLUDED.encrypted_key, key_masked = EXCLUDED.key_masked, is_active = TRUE, updated_at = NOW()
         RETURNING id, provider, label, key_masked, is_active, created_at, updated_at`,
        [auth.tenantId, d.provider, d.label, encrypted, masked, auth.userId]
      );
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'provider_secret.saved',
        resourceType: 'provider_secret',
        resourceId: r.rows[0].id,
        requestId: (req as AuthedRequest).requestId,
        metadata: { provider: d.provider, label: d.label, masked },
      });
      return r.rows[0];
    });

    res.status(201).json({ secret: saved });
  } catch (err) {
    next(err);
  }
});

providersRouter.delete('/secrets/:id', requirePermission('secrets:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query('DELETE FROM provider_secrets WHERE tenant_id = $1 AND id = $2 RETURNING id', [
        auth.tenantId,
        req.params.id,
      ]);
      if (!r.rows[0]) throw new AppError(404, 'SECRET_NOT_FOUND', 'Provider key not found.');
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'provider_secret.deleted',
        resourceType: 'provider_secret',
        resourceId: req.params.id,
        requestId: (req as AuthedRequest).requestId,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Signed webhook verification endpoint (Assessment 08 / Learning Outcome 5)
providersRouter.post('/webhooks/verify', requirePermission('agents:read') as never, (req, res, next) => {
  try {
    const schema = z.object({
      payload: z.string().min(1),
      timestamp: z.string().min(1),
      signature: z.string().min(10).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid webhook payload.');

    const { payload, timestamp, signature } = parsed.data;
    const expected = signWebhookPayload(payload, timestamp);
    if (!signature) {
      res.json({ verified: false, signedExample: expected });
      return;
    }
    const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
    if (Number.isNaN(ageSeconds) || ageSeconds > 300) {
      throw new AppError(401, 'WEBHOOK_REPLAY_EXPIRED', 'Webhook timestamp outside 5-minute replay window.');
    }
    const ok = verifyWebhookSignature(payload, timestamp, signature);
    if (!ok) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook HMAC signature verification failed.');
    }
    res.json({ verified: true });
  } catch (err) {
    next(err);
  }
});
