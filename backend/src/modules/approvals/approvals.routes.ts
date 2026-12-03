import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../db/pool.js';
import { recordAudit } from '../../security/audit.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import { scopeFor, type AuthedRequest } from '../../security/rbac.js';
import { sanitizeModelOutput } from '../../security/safeguards.js';
import { AppError } from '../../utils/errors.js';
import { metrics } from '../../utils/logger.js';
import { executeAllowedTool } from '../executions/executions.routes.js';

export const approvalsRouter = Router();
approvalsRouter.use(authenticate as never);

approvalsRouter.get('/', requirePermission('executions:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const status = typeof req.query.status === 'string' ? req.query.status : null;

    const rows = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        `SELECT ap.*, e.input_text AS execution_input, a.name AS agent_name
         FROM approval_events ap
         JOIN executions e ON e.id = ap.execution_id AND e.tenant_id = ap.tenant_id
         JOIN agents a ON a.id = e.agent_id AND a.tenant_id = e.tenant_id
         WHERE ap.tenant_id = $1
           AND ($2::text IS NULL OR ap.status = $2)
         ORDER BY CASE WHEN ap.status = 'pending' THEN 0 ELSE 1 END, ap.created_at DESC`,
        [auth.tenantId, status]
      );
      return r.rows;
    });

    res.json({ approvals: rows });
  } catch (err) {
    next(err);
  }
});

const decisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: z.string().max(400).default(''),
});

approvalsRouter.post('/:id/decision', requirePermission('approvals:decide') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Provide approved or rejected decision.');

    const result = await withTenantTx(scopeFor(auth), async (db) => {
      const apRes = await db.query<{
        id: string;
        execution_id: string;
        step_index: number;
        tool_id: string | null;
        tool_name: string;
        requested_payload: Record<string, unknown>;
        status: string;
      }>('SELECT * FROM approval_events WHERE tenant_id = $1 AND id = $2', [auth.tenantId, req.params.id]);

      const approval = apRes.rows[0];
      if (!approval) throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Approval request not found.');
      if (approval.status !== 'pending') {
        return { approval, alreadyDecided: true };
      }

      const updAp = await db.query(
        `UPDATE approval_events
         SET status = $3, decision_note = $4, decided_by = $5, decided_at = NOW()
         WHERE tenant_id = $1 AND id = $2
         RETURNING *`,
        [auth.tenantId, approval.id, parsed.data.decision, parsed.data.note, auth.userId]
      );

      if (parsed.data.decision === 'rejected') {
        await db.query(
          `UPDATE execution_steps SET status = 'rejected', output_payload = $3::jsonb, completed_at = NOW()
           WHERE execution_id = $1 AND step_index = $2`,
          [approval.execution_id, approval.step_index, JSON.stringify({ rejectedBy: auth.email, note: parsed.data.note })]
        );
        await db.query(
          `UPDATE executions
           SET status = 'cancelled', output_text = $3, error_code = 'APPROVAL_REJECTED', error_message = 'Action rejected by human reviewer.', completed_at = NOW()
           WHERE tenant_id = $1 AND id = $2`,
          [auth.tenantId, approval.execution_id, `Action '${approval.tool_name}' was rejected by ${auth.fullName}.`]
        );
      } else {
        await db.query(
          `UPDATE execution_steps SET status = 'completed', output_payload = $3::jsonb, completed_at = NOW()
           WHERE execution_id = $1 AND step_index = $2`,
          [approval.execution_id, approval.step_index, JSON.stringify({ approvedBy: auth.email, note: parsed.data.note })]
        );

        // Execute the approved tool idempotently
        const toolRes = await db.query<{
          id: string;
          name: string;
          category: string;
          endpoint_url: string | null;
          idempotent: boolean;
        }>('SELECT id, name, category, endpoint_url, idempotent FROM tools WHERE tenant_id = $1 AND id = $2', [
          auth.tenantId,
          approval.tool_id,
        ]);

        const toolIdemKey = `${approval.execution_id}:${approval.step_index}:approved:${approval.tool_id}`;
        const toolOutput = toolRes.rows[0]
          ? await executeAllowedTool(toolRes.rows[0], approval.requested_payload, toolIdemKey)
          : { executed: true, toolName: approval.tool_name, idempotencyKey: toolIdemKey };

        const nextIdx = approval.step_index + 1;
        await db.query(
          `INSERT INTO execution_steps (tenant_id, execution_id, step_index, step_type, node_id, status, tool_id, idempotency_key, input_payload, output_payload, completed_at)
           VALUES ($1, $2, $3, 'tool_call', 'n5', 'completed', $4, $5, $6::jsonb, $7::jsonb, NOW())
           ON CONFLICT (execution_id, step_index) DO NOTHING`,
          [
            auth.tenantId,
            approval.execution_id,
            nextIdx,
            approval.tool_id,
            toolIdemKey,
            JSON.stringify(approval.requested_payload),
            JSON.stringify(toolOutput),
          ]
        );

        const finalOutput = sanitizeModelOutput(
          `Approved by ${auth.fullName}. Executed ${approval.tool_name}: ${JSON.stringify(toolOutput)}`
        );
        await db.query(
          `INSERT INTO execution_steps (tenant_id, execution_id, step_index, step_type, node_id, status, input_payload, output_payload, completed_at)
           VALUES ($1, $2, $3, 'output', 'n6', 'completed', '{}'::jsonb, $4::jsonb, NOW())
           ON CONFLICT (execution_id, step_index) DO NOTHING`,
          [auth.tenantId, approval.execution_id, nextIdx + 1, JSON.stringify({ answer: finalOutput })]
        );

        await db.query(
          `UPDATE executions SET status = 'completed', output_text = $3, current_step = $4, completed_at = NOW()
           WHERE tenant_id = $1 AND id = $2`,
          [auth.tenantId, approval.execution_id, finalOutput, nextIdx + 2]
        );
        metrics.executionsCompletedTotal += 1;
      }

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: `approval.${parsed.data.decision}`,
        resourceType: 'approval_event',
        resourceId: approval.id,
        requestId: (req as AuthedRequest).requestId,
        metadata: { executionId: approval.execution_id, toolName: approval.tool_name, note: parsed.data.note },
      });

      return { approval: updAp.rows[0], alreadyDecided: false };
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});
