import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../db/pool.js';
import { recordAudit } from '../../security/audit.js';
import { authenticate, requirePermission } from '../../security/authMiddleware.js';
import { scopeFor, type AuthedRequest } from '../../security/rbac.js';
import { AppError } from '../../utils/errors.js';

export const agentsRouter = Router();
agentsRouter.use(authenticate as never);

const workflowSchema = z.object({
  nodes: z.array(
    z.object({
      id: z.string().min(1),
      type: z.enum(['trigger', 'knowledge_retrieval', 'model_call', 'approval_gate', 'tool_call', 'output']),
      label: z.string().min(1).max(80),
      summary: z.string().max(180).default(''),
      x: z.number(),
      y: z.number(),
    })
  ),
  edges: z.array(
    z.object({
      id: z.string().min(1),
      source: z.string().min(1),
      target: z.string().min(1),
      label: z.string().max(60).optional(),
    })
  ),
});

const defaultWorkflow = {
  nodes: [
    { id: 'n1', type: 'trigger', label: 'User Request', summary: 'Starts when a message arrives', x: 40, y: 120 },
    { id: 'n2', type: 'knowledge_retrieval', label: 'Search Knowledge', summary: 'Finds tenant-only facts', x: 280, y: 120 },
    { id: 'n3', type: 'model_call', label: 'AI Reasoning', summary: 'Drafts response or selects tool', x: 520, y: 120 },
    { id: 'n4', type: 'approval_gate', label: 'Human Approval', summary: 'Pauses for write actions', x: 760, y: 120 },
    { id: 'n5', type: 'output', label: 'Verified Output', summary: 'Returns safe grounded answer', x: 1000, y: 120 },
  ],
  edges: [
    { id: 'e1', source: 'n1', target: 'n2', label: 'Input' },
    { id: 'e2', source: 'n2', target: 'n3', label: 'Context' },
    { id: 'e3', source: 'n3', target: 'n4', label: 'If write' },
    { id: 'e4', source: 'n4', target: 'n5', label: 'Approved' },
  ],
};

agentsRouter.get('/', requirePermission('agents:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const status = typeof req.query.status === 'string' ? req.query.status : null;
    const limit = Math.min(Number(req.query.limit ?? 20) || 20, 100);
    const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);

    const data = await withTenantTx(scopeFor(auth), async (db) => {
      const r = await db.query(
        `SELECT a.*, pv.version_number AS active_prompt_version, pv.title AS active_prompt_title
         FROM agents a
         LEFT JOIN prompt_versions pv ON pv.id = a.active_prompt_id
         WHERE a.tenant_id = $1
           AND ($2::text IS NULL OR a.status = $2)
         ORDER BY a.created_at DESC
         LIMIT $3 OFFSET $4`,
        [auth.tenantId, status, limit, offset]
      );
      const countRes = await db.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM agents WHERE tenant_id = $1 AND ($2::text IS NULL OR status = $2)',
        [auth.tenantId, status]
      );
      return { items: r.rows, total: Number(countRes.rows[0]?.count ?? 0) };
    });

    res.json({ agents: data.items, total: data.total, limit, offset });
  } catch (err) {
    next(err);
  }
});

agentsRouter.get('/:id', requirePermission('agents:read') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const data = await withTenantTx(scopeFor(auth), async (db) => {
      const agentRes = await db.query(
        `SELECT a.*, pv.version_number AS active_prompt_version, pv.system_prompt AS active_system_prompt, pv.title AS active_prompt_title
         FROM agents a
         LEFT JOIN prompt_versions pv ON pv.id = a.active_prompt_id
         WHERE a.tenant_id = $1 AND a.id = $2`,
        [auth.tenantId, req.params.id]
      );
      if (!agentRes.rows[0]) throw new AppError(404, 'AGENT_NOT_FOUND', 'Agent not found.');

      const toolsRes = await db.query(
        `SELECT t.id, t.name, t.description, t.category, t.risk_level, t.requires_approval, atp.allowed
         FROM agent_tool_permissions atp
         JOIN tools t ON t.id = atp.tool_id AND t.tenant_id = atp.tenant_id
         WHERE atp.tenant_id = $1 AND atp.agent_id = $2 AND atp.allowed = TRUE`,
        [auth.tenantId, req.params.id]
      );

      return { agent: agentRes.rows[0], allowedTools: toolsRes.rows };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

const createAgentSchema = z.object({
  name: z.string().min(2).max(100),
  slug: z.string().min(2).max(80).regex(/^[a-z0-9-]+$/).optional(),
  description: z.string().max(400).default(''),
  modelProvider: z.enum(['mock-primary', 'mock-fallback', 'openai']).default('mock-primary'),
  modelName: z.string().min(2).max(80).default('gpt-4o-mini'),
  temperature: z.number().min(0).max(2).default(0.2),
  maxSteps: z.number().int().min(1).max(15).default(6),
  requireApprovalForWrites: z.boolean().default(true),
  systemPrompt: z.string().min(5).max(8000),
  workflowDefinition: workflowSchema.optional(),
  allowedToolIds: z.array(z.string().uuid()).default([]),
});

agentsRouter.post('/', requirePermission('agents:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const parsed = createAgentSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid agent input.');
    const d = parsed.data;
    const slug =
      d.slug ??
      d.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') +
        '-' +
        Math.floor(100 + Math.random() * 900);

    const created = await withTenantTx(scopeFor(auth), async (db) => {
      const agentRes = await db.query<{ id: string }>(
        `INSERT INTO agents (tenant_id, name, slug, description, model_provider, model_name, temperature, max_steps, require_approval_for_writes, workflow_definition, status, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, 'active', $11)
         RETURNING *`,
        [
          auth.tenantId,
          d.name,
          slug,
          d.description,
          d.modelProvider,
          d.modelName,
          d.temperature,
          d.maxSteps,
          d.requireApprovalForWrites,
          JSON.stringify(d.workflowDefinition ?? defaultWorkflow),
          auth.userId,
        ]
      );
      const agent = agentRes.rows[0];

      const promptRes = await db.query<{ id: string }>(
        `INSERT INTO prompt_versions (tenant_id, agent_id, version_number, title, system_prompt, change_summary, status, release_tag, created_by)
         VALUES ($1, $2, 1, 'Initial prompt', $3, 'Created with agent', 'active', 'v1.0.0', $4)
         RETURNING id`,
        [auth.tenantId, agent.id, d.systemPrompt, auth.userId]
      );

      await db.query('UPDATE agents SET active_prompt_id = $3 WHERE tenant_id = $1 AND id = $2', [
        auth.tenantId,
        agent.id,
        promptRes.rows[0].id,
      ]);

      for (const toolId of d.allowedToolIds) {
        const tCheck = await db.query('SELECT id FROM tools WHERE tenant_id = $1 AND id = $2', [auth.tenantId, toolId]);
        if (!tCheck.rows[0]) {
          throw new AppError(400, 'INVALID_TOOL', 'Tool does not exist in this organization.');
        }
        await db.query(
          `INSERT INTO agent_tool_permissions (tenant_id, agent_id, tool_id, allowed, granted_by)
           VALUES ($1, $2, $3, TRUE, $4)`,
          [auth.tenantId, agent.id, toolId, auth.userId]
        );
      }

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'agent.created',
        resourceType: 'agent',
        resourceId: agent.id,
        requestId: (req as AuthedRequest).requestId,
        metadata: { name: d.name, slug },
      });

      const finalAgent = await db.query('SELECT * FROM agents WHERE tenant_id = $1 AND id = $2', [auth.tenantId, agent.id]);
      return finalAgent.rows[0];
    });

    res.status(201).json({ agent: created });
  } catch (err) {
    next(err);
  }
});

agentsRouter.patch('/:id', requirePermission('agents:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({
      version: z.number().int().min(1),
      name: z.string().min(2).max(100).optional(),
      description: z.string().max(400).optional(),
      modelProvider: z.enum(['mock-primary', 'mock-fallback', 'openai']).optional(),
      modelName: z.string().min(2).max(80).optional(),
      temperature: z.number().min(0).max(2).optional(),
      maxSteps: z.number().int().min(1).max(15).optional(),
      requireApprovalForWrites: z.boolean().optional(),
      status: z.enum(['draft', 'active', 'archived']).optional(),
      workflowDefinition: workflowSchema.optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid update.');

    const updated = await withTenantTx(scopeFor(auth), async (db) => {
      const current = await db.query<{ version: number }>('SELECT version FROM agents WHERE tenant_id = $1 AND id = $2', [
        auth.tenantId,
        req.params.id,
      ]);
      if (!current.rows[0]) throw new AppError(404, 'AGENT_NOT_FOUND', 'Agent not found.');
      if (current.rows[0].version !== parsed.data.version) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Agent was modified by another user. Refresh and try again.', {
          currentVersion: current.rows[0].version,
        });
      }

      const d = parsed.data;
      const r = await db.query(
        `UPDATE agents
         SET name = COALESCE($3, name),
             description = COALESCE($4, description),
             model_provider = COALESCE($5, model_provider),
             model_name = COALESCE($6, model_name),
             temperature = COALESCE($7, temperature),
             max_steps = COALESCE($8, max_steps),
             require_approval_for_writes = COALESCE($9, require_approval_for_writes),
             status = COALESCE($10, status),
             workflow_definition = COALESCE($11::jsonb, workflow_definition),
             version = version + 1,
             updated_at = NOW()
         WHERE tenant_id = $1 AND id = $2
         RETURNING *`,
        [
          auth.tenantId,
          req.params.id,
          d.name ?? null,
          d.description ?? null,
          d.modelProvider ?? null,
          d.modelName ?? null,
          d.temperature ?? null,
          d.maxSteps ?? null,
          d.requireApprovalForWrites ?? null,
          d.status ?? null,
          d.workflowDefinition ? JSON.stringify(d.workflowDefinition) : null,
        ]
      );

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'agent.updated',
        resourceType: 'agent',
        resourceId: req.params.id,
        requestId: (req as AuthedRequest).requestId,
        metadata: { version: d.version + 1 },
      });
      return r.rows[0];
    });

    res.json({ agent: updated });
  } catch (err) {
    next(err);
  }
});

agentsRouter.put('/:id/tools', requirePermission('agents:write') as never, async (req, res, next) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const schema = z.object({ toolIds: z.array(z.string().uuid()) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'toolIds must be an array of tool UUIDs.');

    await withTenantTx(scopeFor(auth), async (db) => {
      const ag = await db.query('SELECT id FROM agents WHERE tenant_id = $1 AND id = $2', [auth.tenantId, req.params.id]);
      if (!ag.rows[0]) throw new AppError(404, 'AGENT_NOT_FOUND', 'Agent not found.');

      await db.query('DELETE FROM agent_tool_permissions WHERE tenant_id = $1 AND agent_id = $2', [
        auth.tenantId,
        req.params.id,
      ]);

      for (const toolId of parsed.data.toolIds) {
        const tool = await db.query('SELECT id FROM tools WHERE tenant_id = $1 AND id = $2', [auth.tenantId, toolId]);
        if (!tool.rows[0]) {
          throw new AppError(403, 'CROSS_TENANT_TOOL_DENIED', 'Cannot grant a tool outside your organization.');
        }
        await db.query(
          `INSERT INTO agent_tool_permissions (tenant_id, agent_id, tool_id, allowed, granted_by)
           VALUES ($1, $2, $3, TRUE, $4)`,
          [auth.tenantId, req.params.id, toolId, auth.userId]
        );
      }

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'agent.tools_updated',
        resourceType: 'agent',
        resourceId: req.params.id,
        requestId: (req as AuthedRequest).requestId,
        metadata: { toolIds: parsed.data.toolIds },
      });
    });

    res.json({ ok: true, toolIds: parsed.data.toolIds });
  } catch (err) {
    next(err);
  }
});
