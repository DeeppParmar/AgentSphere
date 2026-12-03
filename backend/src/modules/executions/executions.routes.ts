import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx, type DbClient } from '../../db/pool.js';
import { checkOrStoreIdempotency } from '../../middleware/idempotency.js';
import { recordAudit } from '../../security/audit.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import { scopeFor, type AuthedRequest } from '../../security/rbac.js';
import {
  sanitizeModelOutput,
  scanPromptInjection,
  validateAgainstJsonSchema,
  wrapUntrustedContext,
  type SimpleJsonSchema,
} from '../../security/safeguards.js';
import { decryptSecret, signWebhookPayload } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';
import { metrics } from '../../utils/logger.js';
import { pyGatewayGenerate, pyRetrieveSearch } from '../pyClient.js';

export const executionsRouter = Router();
executionsRouter.use(authenticate as never);

export async function executeAllowedTool(
  tool: {
    id: string;
    name: string;
    category: string;
    endpoint_url: string | null;
    idempotent: boolean;
  },
  args: Record<string, unknown>,
  idempotencyKey: string
): Promise<Record<string, unknown>> {
  if (tool.category === 'mock_crm') {
    if (tool.name === 'lookup_order_status') {
      return {
        orderId: args.orderId ?? 'ORD-1001',
        status: 'delivered',
        deliveredDaysAgo: 12,
        eligibleForReplacement: true,
        idempotencyKey,
      };
    }
    return {
      ticketId: `TCK-${crypto.createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 8).toUpperCase()}`,
      orderId: args.orderId ?? 'ORD-1001',
      amountCents: args.amountCents ?? 0,
      status: 'created',
      idempotencyKey,
    };
  }

  if (tool.category === 'compute') {
    return { computed: true, args, idempotencyKey };
  }

  if (tool.category === 'http_webhook' && tool.endpoint_url) {
    const bodyStr = JSON.stringify({ idempotencyKey, args });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signWebhookPayload(bodyStr, ts);
    try {
      const resp = await fetch(tool.endpoint_url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
          'X-AgentSphere-Timestamp': ts,
          'X-AgentSphere-Signature': sig,
        },
        body: bodyStr,
        signal: AbortSignal.timeout(4000),
      });
      return { delivered: resp.ok, statusCode: resp.status, idempotencyKey };
    } catch {
      return { delivered: false, reason: 'External webhook timeout/unreachable', idempotencyKey };
    }
  }

  return { executed: true, tool: tool.name, idempotencyKey };
}

export async function recordTokenUsage(
  db: DbClient,
  tenantId: string,
  tokens: number,
  costCents: number
): Promise<void> {
  await db.query(
    `INSERT INTO token_usage_daily (tenant_id, usage_date, tokens_used, cost_cents, executions_count)
     VALUES ($1, CURRENT_DATE, $2, $3, 1)
     ON CONFLICT (tenant_id, usage_date)
     DO UPDATE SET
       tokens_used = token_usage_daily.tokens_used + EXCLUDED.tokens_used,
       cost_cents = token_usage_daily.cost_cents + EXCLUDED.cost_cents,
       executions_count = token_usage_daily.executions_count + 1,
       updated_at = NOW()`,
    [tenantId, tokens, costCents]
  );
  metrics.tokensConsumedTotal += tokens;
}

executionsRouter.get('/', requirePermission('executions:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const status = typeof req.query.status === 'string' ? req.query.status : null;
    const agentId = typeof req.query.agentId === 'string' ? req.query.agentId : null;
    const limit = Math.min(Number(req.query.limit ?? 20) || 20, 100);
    const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);

    const data = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        `SELECT e.*, a.name AS agent_name
         FROM executions e
         JOIN agents a ON a.id = e.agent_id AND a.tenant_id = e.tenant_id
         WHERE e.tenant_id = $1
           AND ($2::text IS NULL OR e.status = $2)
           AND ($3::uuid IS NULL OR e.agent_id = $3)
         ORDER BY e.created_at DESC
         LIMIT $4 OFFSET $5`,
        [auth.tenantId, status, agentId, limit, offset]
      );
      const countRes = await db.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM executions WHERE tenant_id = $1 AND ($2::text IS NULL OR status = $2)',
        [auth.tenantId, status]
      );
      return { executions: r.rows, total: Number(countRes.rows[0]?.count ?? 0) };
    });

    res.json({ ...data, limit, offset });
  } catch (err) {
    next(err);
  }
});

executionsRouter.get('/:id', requirePermission('executions:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const data = await withTenantTx(scopeFor(auth), async (db) => {
      const exRes = await db.query(
        `SELECT e.*, a.name AS agent_name, a.workflow_definition
         FROM executions e
         JOIN agents a ON a.id = e.agent_id AND a.tenant_id = e.tenant_id
         WHERE e.tenant_id = $1 AND e.id = $2`,
        [auth.tenantId, req.params.id]
      );
      if (!exRes.rows[0]) throw new AppError(404, 'EXECUTION_NOT_FOUND', 'Execution run not found.');

      const stepsRes = await db.query(
        `SELECT s.*, t.name AS tool_name
         FROM execution_steps s
         LEFT JOIN tools t ON t.id = s.tool_id
         WHERE s.execution_id = $1
         ORDER BY s.step_index ASC`,
        [req.params.id]
      );
      const approvalsRes = await db.query(
        'SELECT * FROM approval_events WHERE tenant_id = $1 AND execution_id = $2 ORDER BY step_index ASC',
        [auth.tenantId, req.params.id]
      );
      return { execution: exRes.rows[0], steps: stepsRes.rows, approvals: approvalsRes.rows };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

const runExecutionSchema = z.object({
  agentId: z.string().uuid(),
  input: z.string().min(2).max(4000),
  simulateOutage: z.boolean().default(false),
  simulateToolCall: z
    .object({
      toolName: z.string(),
      arguments: z.record(z.unknown()),
    })
    .optional(),
  simulateLoop: z.boolean().default(false),
});

executionsRouter.post('/', requirePermission('executions:run') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const parsed = runExecutionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid execution request.');

    const d = parsed.data;
    const idemKey = req.header('idempotency-key');

    // Step 1: Prompt injection scan before orchestration
    const injection = scanPromptInjection(d.input);
    if (injection.flagged) {
      await withTenantTx(scopeFor(auth), async (db) => {
        await recordAudit(db, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.role,
          action: 'security.prompt_injection_blocked',
          resourceType: 'agent',
          resourceId: d.agentId,
          requestId: (req as AuthedRequest).requestId,
          metadata: { matchedRules: injection.matchedRules },
        });
      });
      throw new AppError(
        400,
        'PROMPT_INJECTION_BLOCKED',
        `Input blocked by safety policy (${injection.matchedRules.join(', ')}).`
      );
    }

    // Step 2: Check quotas, concurrency, agent, allowed tools, and encrypted provider secret
    const prep = await withTenantTx(scopeFor(auth), async (db) => {
      return checkOrStoreIdempotency(db, auth.tenantId, idemKey, req.method, req.originalUrl, d, async () => {
        const tenantRes = await db.query<{
          status: string;
          daily_token_limit: number;
          monthly_token_limit: number;
          monthly_budget_cents: number;
          max_concurrent_runs: number;
        }>(
          'SELECT status, daily_token_limit, monthly_token_limit, monthly_budget_cents, max_concurrent_runs FROM tenants WHERE id = $1',
          [auth.tenantId]
        );
        const tenant = tenantRes.rows[0];
        if (!tenant || tenant.status !== 'active') {
          throw new AppError(403, 'TENANT_SUSPENDED', 'Organization is suspended.');
        }

        const activeRunsRes = await db.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM executions
           WHERE tenant_id = $1 AND status IN ('queued', 'running')`,
          [auth.tenantId]
        );
        if (Number(activeRunsRes.rows[0]?.count ?? 0) >= tenant.max_concurrent_runs) {
          metrics.quotaBlocksTotal += 1;
          throw new AppError(429, 'CONCURRENCY_LIMIT_EXCEEDED', 'Maximum concurrent agent runs reached for this organization.');
        }

        const todayUsageRes = await db.query<{ tokens_used: number; cost_cents: string }>(
          'SELECT COALESCE(tokens_used, 0) AS tokens_used, COALESCE(cost_cents, 0) AS cost_cents FROM token_usage_daily WHERE tenant_id = $1 AND usage_date = CURRENT_DATE',
          [auth.tenantId]
        );
        const usedToday = Number(todayUsageRes.rows[0]?.tokens_used ?? 0);
        if (usedToday >= tenant.daily_token_limit) {
          metrics.quotaBlocksTotal += 1;
          throw new AppError(429, 'DAILY_QUOTA_EXCEEDED', 'Daily token quota reached. Increase quota or wait for reset.');
        }

        const monthUsageRes = await db.query<{ tokens_used: string; cost_cents: string }>(
          `SELECT COALESCE(SUM(tokens_used), 0)::text AS tokens_used, COALESCE(SUM(cost_cents), 0)::text AS cost_cents
           FROM token_usage_daily
           WHERE tenant_id = $1 AND date_trunc('month', usage_date) = date_trunc('month', CURRENT_DATE)`,
          [auth.tenantId]
        );
        const usedMonthTokens = Number(monthUsageRes.rows[0]?.tokens_used ?? 0);
        const usedMonthCents = Number(monthUsageRes.rows[0]?.cost_cents ?? 0);
        if (usedMonthTokens >= tenant.monthly_token_limit || usedMonthCents >= tenant.monthly_budget_cents) {
          metrics.quotaBlocksTotal += 1;
          throw new AppError(429, 'MONTHLY_BUDGET_EXCEEDED', 'Monthly token or spending limit exceeded.');
        }

        const agentRes = await db.query<{
          id: string;
          model_provider: string;
          model_name: string;
          temperature: string;
          max_steps: number;
          require_approval_for_writes: boolean;
          active_prompt_id: string | null;
          system_prompt: string | null;
        }>(
          `SELECT a.id, a.model_provider, a.model_name, a.temperature, a.max_steps, a.require_approval_for_writes,
                  a.active_prompt_id, pv.system_prompt
           FROM agents a
           LEFT JOIN prompt_versions pv ON pv.id = a.active_prompt_id
           WHERE a.tenant_id = $1 AND a.id = $2 AND a.status != 'archived'`,
          [auth.tenantId, d.agentId]
        );
        const agent = agentRes.rows[0];
        if (!agent) throw new AppError(404, 'AGENT_NOT_FOUND', 'Agent not found or archived.');

        const toolsRes = await db.query<{
          id: string;
          name: string;
          category: string;
          risk_level: 'read' | 'write';
          requires_approval: boolean;
          endpoint_url: string | null;
          input_schema: SimpleJsonSchema;
          idempotent: boolean;
        }>(
          `SELECT t.id, t.name, t.category, t.risk_level, t.requires_approval, t.endpoint_url, t.input_schema, t.idempotent
           FROM agent_tool_permissions atp
           JOIN tools t ON t.id = atp.tool_id AND t.tenant_id = atp.tenant_id
           WHERE atp.tenant_id = $1 AND atp.agent_id = $2 AND atp.allowed = TRUE AND t.is_active = TRUE`,
          [auth.tenantId, agent.id]
        );

        const chunksRes = await db.query<{
          id: string;
          document_id: string;
          document_title: string;
          content: string;
          embedding: number[];
        }>(
          `SELECT c.id, c.document_id, d.title AS document_title, c.content, c.embedding
           FROM document_chunks c
           JOIN documents d ON d.id = c.document_id AND d.tenant_id = c.tenant_id
           WHERE c.tenant_id = $1 AND d.status = 'indexed'
           LIMIT 300`,
          [auth.tenantId]
        );

        const secretRes = await db.query<{ encrypted_key: string }>(
          `SELECT encrypted_key FROM provider_secrets
           WHERE tenant_id = $1 AND provider = $2 AND is_active = TRUE
           LIMIT 1`,
          [auth.tenantId, agent.model_provider]
        );

        const execRes = await db.query<{ id: string }>(
          `INSERT INTO executions (tenant_id, agent_id, prompt_version_id, triggered_by, correlation_id, input_text, status, max_steps, started_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'running', $7, NOW())
           RETURNING id`,
          [
            auth.tenantId,
            agent.id,
            agent.active_prompt_id,
            auth.userId,
            (req as AuthedRequest).requestId,
            injection.sanitizedText,
            agent.max_steps,
          ]
        );
        metrics.executionsStartedTotal += 1;

        return {
          status: 202,
          payload: {
            executionId: execRes.rows[0].id,
            agent,
            allowedTools: toolsRes.rows,
            chunks: chunksRes.rows,
            providerApiKey: secretRes.rows[0] ? decryptSecret(secretRes.rows[0].encrypted_key) : undefined,
          },
        };
      });
    });

    // Replayed idempotent execution response
    if (prep.replayed) {
      res.status(prep.status).json(prep.payload);
      return;
    }

    const ctx = prep.payload as {
      executionId: string;
      agent: {
        id: string;
        model_provider: string;
        model_name: string;
        temperature: string;
        max_steps: number;
        require_approval_for_writes: boolean;
        system_prompt: string | null;
      };
      allowedTools: Array<{
        id: string;
        name: string;
        category: string;
        risk_level: 'read' | 'write';
        requires_approval: boolean;
        endpoint_url: string | null;
        input_schema: SimpleJsonSchema;
        idempotent: boolean;
      }>;
      chunks: Array<{
        id: string;
        document_id: string;
        document_title: string;
        content: string;
        embedding: number[];
      }>;
      providerApiKey?: string;
    };

    // Step 3: Tenant-only retrieval
    const t0 = Date.now();
    const matches = await pyRetrieveSearch({
      query: injection.sanitizedText,
      top_k: 3,
      candidates: ctx.chunks,
    });
    const retrievalLatency = Date.now() - t0;
    const wrappedContext = wrapUntrustedContext(
      matches.map((m) => ({ documentTitle: m.document_title ?? 'Document', content: m.content }))
    );

    const stepLogs: Array<{
      stepIndex: number;
      stepType: string;
      nodeId: string;
      status: string;
      toolId?: string | null;
      idempotencyKey?: string | null;
      inputPayload: Record<string, unknown>;
      outputPayload: Record<string, unknown>;
      tokensUsed: number;
      costCents: number;
      latencyMs: number;
    }> = [
      {
        stepIndex: 0,
        stepType: 'knowledge_retrieval',
        nodeId: 'n2',
        status: 'completed',
        inputPayload: { query: injection.sanitizedText },
        outputPayload: { matches: matches.map((m) => ({ documentTitle: m.document_title, score: m.score })) },
        tokensUsed: 25,
        costCents: 0.0025,
        latencyMs: retrievalLatency,
      },
    ];

    let totalPromptTokens = 25;
    let totalCompletionTokens = 0;
    let totalCostCents = 0.0025;
    let finalStatus: 'completed' | 'waiting_approval' | 'failed' = 'completed';
    let outputText: string | null = null;
    let errorCode: string | null = null;
    let errorMessage: string | null = null;
    let pendingApproval: {
      stepIndex: number;
      toolId: string;
      toolName: string;
      payload: Record<string, unknown>;
    } | null = null;

    const maxSteps = ctx.agent.max_steps;
    const seenToolSignatures = new Map<string, number>();

    for (let step = 1; step <= maxSteps; step++) {
      // Simulate runaway infinite loop scenario when explicitly tested
      let modelRes;
      if (d.simulateLoop) {
        modelRes = {
          action: 'tool_call' as const,
          tool_name: 'lookup_order_status',
          tool_arguments: { orderId: 'ORD-9999' },
          answer: 'Repeating lookup',
          prompt_tokens: 80,
          completion_tokens: 20,
          total_tokens: 100,
          cost_cents: 0.015,
          latency_ms: 5,
          provider_used: ctx.agent.model_provider,
          attempts: 1,
          fallback_triggered: false,
        };
      } else if (d.simulateToolCall && step === 1) {
        modelRes = {
          action: 'tool_call' as const,
          tool_name: d.simulateToolCall.toolName,
          tool_arguments: d.simulateToolCall.arguments,
          answer: `Calling ${d.simulateToolCall.toolName}`,
          prompt_tokens: 120,
          completion_tokens: 45,
          total_tokens: 165,
          cost_cents: 0.0248,
          latency_ms: 12,
          provider_used: ctx.agent.model_provider,
          attempts: 1,
          fallback_triggered: false,
        };
      } else {
        modelRes = await pyGatewayGenerate({
          provider: ctx.agent.model_provider,
          model: ctx.agent.model_name,
          system_prompt: ctx.agent.system_prompt ?? 'Answer safely using organization documents.',
          user_prompt: injection.sanitizedText,
          context: wrappedContext,
          available_tools: ctx.allowedTools.map((t) => t.name),
          temperature: Number(ctx.agent.temperature),
          simulate_outage: d.simulateOutage,
          api_key: ctx.providerApiKey,
        });
      }

      totalPromptTokens += modelRes.prompt_tokens;
      totalCompletionTokens += modelRes.completion_tokens;
      totalCostCents += modelRes.cost_cents;

      stepLogs.push({
        stepIndex: stepLogs.length,
        stepType: 'model_call',
        nodeId: 'n3',
        status: 'completed',
        inputPayload: { provider: ctx.agent.model_provider, attempt: step },
        outputPayload: {
          action: modelRes.action,
          toolName: modelRes.tool_name,
          providerUsed: modelRes.provider_used,
          fallbackTriggered: modelRes.fallback_triggered,
          answerPreview: sanitizeModelOutput(modelRes.answer),
        },
        tokensUsed: modelRes.total_tokens,
        costCents: modelRes.cost_cents,
        latencyMs: modelRes.latency_ms,
      });

      if (modelRes.action === 'final_answer' || !modelRes.tool_name) {
        outputText = sanitizeModelOutput(modelRes.answer);
        stepLogs.push({
          stepIndex: stepLogs.length,
          stepType: 'output',
          nodeId: 'n6',
          status: 'completed',
          inputPayload: {},
          outputPayload: { answer: outputText },
          tokensUsed: 0,
          costCents: 0,
          latencyMs: 2,
        });
        finalStatus = 'completed';
        break;
      }

      // Guardrail 1: Loop detection
      const sig = `${modelRes.tool_name}:${JSON.stringify(modelRes.tool_arguments ?? {})}`;
      const repeatCount = (seenToolSignatures.get(sig) ?? 0) + 1;
      seenToolSignatures.set(sig, repeatCount);
      if (repeatCount >= 3 || step >= maxSteps) {
        finalStatus = 'failed';
        errorCode = 'MAX_STEPS_OR_LOOP_GUARD';
        errorMessage = 'Execution halted safely after reaching loop or max-steps boundary.';
        break;
      }

      // Guardrail 2: Tool allowlist enforcement
      const tool = ctx.allowedTools.find((t) => t.name === modelRes.tool_name);
      if (!tool) {
        metrics.toolBlocksTotal += 1;
        finalStatus = 'failed';
        errorCode = 'UNAUTHORIZED_TOOL_BLOCKED';
        errorMessage = `Tool '${modelRes.tool_name}' is not in this agent's allowlist.`;
        stepLogs.push({
          stepIndex: stepLogs.length,
          stepType: 'tool_call',
          nodeId: 'n5',
          status: 'failed',
          inputPayload: modelRes.tool_arguments ?? {},
          outputPayload: { blocked: true, reason: errorMessage },
          tokensUsed: 0,
          costCents: 0,
          latencyMs: 1,
        });
        break;
      }

      // Guardrail 3: JSON Schema validation on untrusted model output
      const validation = validateAgainstJsonSchema(modelRes.tool_arguments ?? {}, tool.input_schema);
      if (!validation.valid) {
        metrics.toolBlocksTotal += 1;
        finalStatus = 'failed';
        errorCode = 'MALFORMED_MODEL_OUTPUT';
        errorMessage = `Model tool payload rejected by schema: ${validation.errors.join('; ')}`;
        stepLogs.push({
          stepIndex: stepLogs.length,
          stepType: 'tool_call',
          nodeId: 'n5',
          status: 'failed',
          toolId: tool.id,
          inputPayload: modelRes.tool_arguments ?? {},
          outputPayload: { blocked: true, validationErrors: validation.errors },
          tokensUsed: 0,
          costCents: 0,
          latencyMs: 1,
        });
        break;
      }

      // Guardrail 4: Human Approval Pause for write / gated tools
      if (tool.requires_approval || (ctx.agent.require_approval_for_writes && tool.risk_level === 'write')) {
        const approvalStepIndex = stepLogs.length;
        stepLogs.push({
          stepIndex: approvalStepIndex,
          stepType: 'approval_gate',
          nodeId: 'n4',
          status: 'waiting_approval',
          toolId: tool.id,
          idempotencyKey: `${ctx.executionId}:${approvalStepIndex}:${tool.id}`,
          inputPayload: modelRes.tool_arguments ?? {},
          outputPayload: { awaitingHumanApproval: true },
          tokensUsed: 0,
          costCents: 0,
          latencyMs: 0,
        });
        pendingApproval = {
          stepIndex: approvalStepIndex,
          toolId: tool.id,
          toolName: tool.name,
          payload: modelRes.tool_arguments ?? {},
        };
        finalStatus = 'waiting_approval';
        break;
      }

      // Safe read/non-gated tool execution (idempotent)
      const toolStepIdx = stepLogs.length;
      const toolIdem = `${ctx.executionId}:${toolStepIdx}:${tool.id}`;
      const toolOut = await executeAllowedTool(tool, modelRes.tool_arguments ?? {}, toolIdem);
      stepLogs.push({
        stepIndex: toolStepIdx,
        stepType: 'tool_call',
        nodeId: 'n5',
        status: 'completed',
        toolId: tool.id,
        idempotencyKey: toolIdem,
        inputPayload: modelRes.tool_arguments ?? {},
        outputPayload: toolOut,
        tokensUsed: 0,
        costCents: 0,
        latencyMs: 15,
      });

      if (d.simulateLoop) {
        continue;
      }

      // Synthesize final grounded response after tool result
      outputText = sanitizeModelOutput(
        `Completed ${tool.name}: ${JSON.stringify(toolOut)}`
      );
      stepLogs.push({
        stepIndex: stepLogs.length,
        stepType: 'output',
        nodeId: 'n6',
        status: 'completed',
        inputPayload: {},
        outputPayload: { answer: outputText },
        tokensUsed: 0,
        costCents: 0,
        latencyMs: 2,
      });
      finalStatus = 'completed';
      break;
    }

    const totalTokens = totalPromptTokens + totalCompletionTokens;
    const saved = await withTenantTx(scopeFor(auth), async (db) => {
      for (const s of stepLogs) {
        await db.query(
          `INSERT INTO execution_steps (tenant_id, execution_id, step_index, step_type, node_id, status, tool_id, idempotency_key, input_payload, output_payload, tokens_used, cost_cents, latency_ms, completed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12, $13, CASE WHEN $6 = 'waiting_approval' THEN NULL ELSE NOW() END)
           ON CONFLICT (execution_id, step_index) DO NOTHING`,
          [
            auth.tenantId,
            ctx.executionId,
            s.stepIndex,
            s.stepType,
            s.nodeId,
            s.status,
            s.toolId ?? null,
            s.idempotencyKey ?? null,
            JSON.stringify(s.inputPayload),
            JSON.stringify(s.outputPayload),
            s.tokensUsed,
            s.costCents,
            s.latencyMs,
          ]
        );
      }

      if (pendingApproval) {
        await db.query(
          `INSERT INTO approval_events (tenant_id, execution_id, step_index, tool_id, tool_name, requested_payload, status, requested_by)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'pending', $7)
           ON CONFLICT (execution_id, step_index) DO NOTHING`,
          [
            auth.tenantId,
            ctx.executionId,
            pendingApproval.stepIndex,
            pendingApproval.toolId,
            pendingApproval.toolName,
            JSON.stringify(pendingApproval.payload),
            auth.userId,
          ]
        );
      }

      const upd = await db.query(
        `UPDATE executions
         SET status = $3,
             output_text = $4,
             current_step = $5,
             total_tokens = $6,
             prompt_tokens = $7,
             completion_tokens = $8,
             cost_cents = $9,
             error_code = $10,
             error_message = $11,
             completed_at = CASE WHEN $3 IN ('completed', 'failed', 'cancelled') THEN NOW() ELSE NULL END
         WHERE tenant_id = $1 AND id = $2
         RETURNING *`,
        [
          auth.tenantId,
          ctx.executionId,
          finalStatus,
          outputText,
          stepLogs.length,
          totalTokens,
          totalPromptTokens,
          totalCompletionTokens,
          Number(totalCostCents.toFixed(4)),
          errorCode,
          errorMessage,
        ]
      );

      await recordTokenUsage(db, auth.tenantId, totalTokens, Number(totalCostCents.toFixed(4)));
      if (finalStatus === 'completed') metrics.executionsCompletedTotal += 1;
      if (finalStatus === 'failed') metrics.executionsFailedTotal += 1;

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: `execution.${finalStatus}`,
        resourceType: 'execution',
        resourceId: ctx.executionId,
        requestId: (req as AuthedRequest).requestId,
        metadata: { totalTokens, errorCode },
      });

      return { execution: upd.rows[0], steps: stepLogs };
    });

    res.status(201).json(saved);
  } catch (err) {
    next(err);
  }
});

executionsRouter.post('/:id/cancel', requirePermission('executions:run') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const cancelled = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query<{ status: string }>(
        'SELECT status FROM executions WHERE tenant_id = $1 AND id = $2',
        [auth.tenantId, req.params.id]
      );
      if (!r.rows[0]) throw new AppError(404, 'EXECUTION_NOT_FOUND', 'Execution not found.');
      if (r.rows[0].status === 'completed' || r.rows[0].status === 'cancelled') {
        throw new AppError(409, 'INVALID_TRANSITION', `Cannot cancel an execution in '${r.rows[0].status}' state.`);
      }
      const upd = await db.query(
        `UPDATE executions SET status = 'cancelled', error_code = 'USER_CANCELLED', error_message = 'Cancelled by operator.', completed_at = NOW()
         WHERE tenant_id = $1 AND id = $2
         RETURNING *`,
        [auth.tenantId, req.params.id]
      );
      await db.query(
        `UPDATE approval_events SET status = 'rejected', decision_note = 'Execution cancelled', decided_by = $3, decided_at = NOW()
         WHERE tenant_id = $1 AND execution_id = $2 AND status = 'pending'`,
        [auth.tenantId, req.params.id, auth.userId]
      );
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'execution.cancelled',
        resourceType: 'execution',
        resourceId: req.params.id,
        requestId: (req as AuthedRequest).requestId,
      });
      return upd.rows[0];
    });
    res.json({ execution: cancelled });
  } catch (err) {
    next(err);
  }
});

executionsRouter.get('/:id/stream', requirePermission('executions:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const data = await withTenantTx(scopeFor(auth), async (db) => {
      const exRes = await db.query('SELECT id, status, output_text, total_tokens FROM executions WHERE tenant_id = $1 AND id = $2', [
        auth.tenantId,
        req.params.id,
      ]);
      if (!exRes.rows[0]) throw new AppError(404, 'EXECUTION_NOT_FOUND', 'Execution not found.');
      const stepsRes = await db.query(
        'SELECT step_index, step_type, status, tokens_used, latency_ms FROM execution_steps WHERE execution_id = $1 ORDER BY step_index ASC',
        [req.params.id]
      );
      return { execution: exRes.rows[0], steps: stepsRes.rows };
    });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    for (const step of data.steps) {
      res.write(`data: ${JSON.stringify({ type: 'step', step })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ type: 'done', execution: data.execution })}\n\n`);
    res.end();
  } catch (err) {
    next(err);
  }
});
