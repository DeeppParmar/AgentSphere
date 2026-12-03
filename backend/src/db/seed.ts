import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encryptSecret, hashPassword, maskSecret, sha256Hex } from '../utils/crypto.js';
import { rawQuery, withTenantTx, closeDb } from './pool.js';
import { runMigrations } from './migrate.js';

// Deterministic 64-dim bag-of-words unit vector matching Python FastAPI embedder
export function computeDeterministicEmbedding(text: string): number[] {
  const vec = new Array<number>(64).fill(0);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);

  for (const tok of tokens) {
    const hash = sha256Hex(tok);
    const idx = parseInt(hash.slice(0, 4), 16) % 64;
    const sign = parseInt(hash.slice(4, 6), 16) % 2 === 0 ? 1 : -1;
    vec[idx] += sign;
  }

  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export async function seedIfEmpty(): Promise<boolean> {
  const existing = await rawQuery<{ count: string }>('SELECT COUNT(*)::text AS count FROM tenants');
  if (Number(existing.rows[0]?.count ?? 0) > 0) {
    return false;
  }
  await runSeed();
  return true;
}

export async function runSeed(): Promise<void> {
  const demoPassHash = hashPassword('DemoPass123!');

  // Fixed deterministic UUIDs for repeatable demos & integration tests
  const northstarId = '11111111-1111-4111-8111-111111111111';
  const heliosId = '22222222-2222-4222-8222-222222222222';

  const ownerId = 'aaaa1111-1111-4111-8111-111111111111';
  const builderId = 'aaaa2222-2222-4222-8222-222222222222';
  const operatorId = 'aaaa3333-3333-4333-8333-333333333333';
  const auditorId = 'aaaa4444-4444-4444-8444-444444444444';
  const platformAdminId = 'aaaa5555-5555-4555-8555-555555555555';
  const heliosOwnerId = 'bbbb1111-1111-4111-8111-111111111111';

  await rawQuery(
    `INSERT INTO tenants (id, slug, name, plan, status, daily_token_limit, monthly_token_limit, monthly_budget_cents, max_concurrent_runs)
     VALUES
       ($1, 'northstar', 'Northstar Operations', 'growth', 'active', 120000, 2500000, 19900, 8),
       ($2, 'helios', 'Helios Retail Group', 'enterprise', 'active', 500000, 10000000, 49900, 20)
     ON CONFLICT (id) DO NOTHING`,
    [northstarId, heliosId]
  );

  await rawQuery(
    `INSERT INTO users (id, email, full_name, password_hash, is_platform_admin)
     VALUES
       ($1, 'owner@northstar.demo', 'Elena Vance', $7, FALSE),
       ($2, 'builder@northstar.demo', 'Marcus Chen', $7, FALSE),
       ($3, 'operator@northstar.demo', 'Priya Patel', $7, FALSE),
       ($4, 'auditor@northstar.demo', 'David Morales', $7, FALSE),
       ($5, 'admin@agentsphere.demo', 'Sora Takahashi', $7, TRUE),
       ($6, 'owner@helios.demo', 'Claire Bennett', $7, FALSE)
     ON CONFLICT (id) DO NOTHING`,
    [ownerId, builderId, operatorId, auditorId, platformAdminId, heliosOwnerId, demoPassHash]
  );

  await rawQuery(
    `INSERT INTO tenant_memberships (tenant_id, user_id, role)
     VALUES
       ($1, $3, 'organization_owner'),
       ($1, $4, 'ai_builder'),
       ($1, $5, 'workflow_operator'),
       ($1, $6, 'auditor'),
       ($1, $7, 'platform_admin'),
       ($2, $7, 'platform_admin'),
       ($2, $8, 'organization_owner')
     ON CONFLICT (tenant_id, user_id) DO NOTHING`,
    [northstarId, heliosId, ownerId, builderId, operatorId, auditorId, platformAdminId, heliosOwnerId]
  );

  // Seed Northstar Operations workspace
  await withTenantTx({ tenantId: northstarId, isPlatformAdmin: false, skipEnsure: true }, async (db) => {
    const agentId = 'c1111111-1111-4111-8111-111111111111';
    const promptV1Id = 'd1111111-1111-4111-8111-111111111111';
    const promptV2Id = 'd2222222-2222-4222-8222-222222222222';
    const toolSearchId = 'e1111111-1111-4111-8111-111111111111';
    const toolOrderId = 'e2222222-2222-4222-8222-222222222222';
    const toolTicketId = 'e3333333-3333-4333-8333-333333333333';
    const docPolicyId = 'f1111111-1111-4111-8111-111111111111';
    const execDoneId = '91111111-1111-4111-8111-111111111111';
    const execWaitId = '92222222-2222-4222-8222-222222222222';

    const workflowDef = {
      nodes: [
        { id: 'n1', type: 'trigger', label: 'Customer Request', summary: 'Receives order or policy question', x: 40, y: 120 },
        { id: 'n2', type: 'knowledge_retrieval', label: 'Search Support Policy', summary: 'Finds relevant Northstar policy clauses', x: 280, y: 120 },
        { id: 'n3', type: 'model_call', label: 'Analyze & Draft Reply', summary: 'Evaluates policy and selects next tool', x: 520, y: 120 },
        { id: 'n4', type: 'approval_gate', label: 'Human Approval', summary: 'Pauses before issuing refund or ticket', x: 760, y: 60 },
        { id: 'n5', type: 'tool_call', label: 'Create Support Ticket', summary: 'Logs verified escalation in CRM', x: 760, y: 200 },
        { id: 'n6', type: 'output', label: 'Send Verified Answer', summary: 'Delivers grounded response with citations', x: 1000, y: 120 },
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n2', label: 'Input' },
        { id: 'e2', source: 'n2', target: 'n3', label: 'Context' },
        { id: 'e3', source: 'n3', target: 'n4', label: 'Write action' },
        { id: 'e4', source: 'n4', target: 'n5', label: 'Approved' },
        { id: 'e5', source: 'n5', target: 'n6', label: 'Receipt' },
        { id: 'e6', source: 'n3', target: 'n6', label: 'Read-only reply' },
      ],
    };

    await db.query(
      `INSERT INTO agents (id, tenant_id, name, slug, description, model_provider, model_name, temperature, max_steps, require_approval_for_writes, active_prompt_id, workflow_definition, status, created_by)
       VALUES ($1, $2, 'Support Triage Specialist', 'support-triage', 'Answers customer warranty questions using Northstar policy docs and escalates refunds for human sign-off.', 'mock-primary', 'gpt-4o-mini', 0.20, 6, TRUE, $3, $4::jsonb, 'active', $5)
       ON CONFLICT (id) DO NOTHING`,
      [agentId, northstarId, promptV2Id, JSON.stringify(workflowDef), builderId]
    );

    await db.query(
      `INSERT INTO prompt_versions (id, tenant_id, agent_id, version_number, title, system_prompt, change_summary, behavior_breaking, status, release_tag, created_by, reviewed_by)
       VALUES
         ($1, $2, $3, 1, 'Initial triage prompt', 'You are the Northstar Support Specialist. Answer concisely using verified policy documents only.', 'Baseline release', FALSE, 'archived', 'v1.0.0', $4, $5),
         ($6, $2, $3, 2, 'Strict policy + approval guardrail', 'You are the Northstar Support Specialist. Cite policy sections, never invent refund rules, and always request human approval before calling create_support_ticket.', 'Added mandatory citation and approval check before ticket creation', TRUE, 'active', 'v1.1.0', $4, $5)
       ON CONFLICT (id) DO NOTHING`,
      [promptV1Id, northstarId, agentId, builderId, ownerId, promptV2Id]
    );

    await db.query(
      `INSERT INTO tools (id, tenant_id, name, description, category, risk_level, requires_approval, input_schema, output_schema, idempotent)
       VALUES
         ($1, $2, 'search_knowledge', 'Searches indexed Northstar policy and SLA documents', 'retrieval', 'read', FALSE, '{"type":"object","required":["query"],"properties":{"query":{"type":"string","minLength":2}}}'::jsonb, '{"type":"object","properties":{"matches":{"type":"array"}}}'::jsonb, TRUE),
         ($3, $2, 'lookup_order_status', 'Reads fulfillment status and warranty eligibility for an order ID', 'mock_crm', 'read', FALSE, '{"type":"object","required":["orderId"],"properties":{"orderId":{"type":"string","pattern":"^ORD-[0-9]+$"}}}'::jsonb, '{"type":"object","properties":{"status":{"type":"string"},"eligible":{"type":"boolean"}}}'::jsonb, TRUE),
         ($4, $2, 'create_support_ticket', 'Creates an escalated refund or replacement ticket in CRM', 'mock_crm', 'write', TRUE, '{"type":"object","required":["orderId","reason","amountCents"],"properties":{"orderId":{"type":"string"},"reason":{"type":"string","minLength":4},"amountCents":{"type":"integer","minimum":1,"maximum":500000}}}'::jsonb, '{"type":"object","properties":{"ticketId":{"type":"string"}}}'::jsonb, TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [toolSearchId, northstarId, toolOrderId, toolTicketId]
    );

    await db.query(
      `INSERT INTO agent_tool_permissions (tenant_id, agent_id, tool_id, allowed, granted_by)
       VALUES
         ($1, $2, $3, TRUE, $6),
         ($1, $2, $4, TRUE, $6),
         ($1, $2, $5, TRUE, $6)
       ON CONFLICT (tenant_id, agent_id, tool_id) DO NOTHING`,
      [northstarId, agentId, toolSearchId, toolOrderId, toolTicketId, ownerId]
    );

    const policyText =
      'Northstar Operations Return and SLA Policy (2026). Standard hardware orders qualify for full replacement within 30 days of delivery. Priority SLA credits over $100 require Operations Owner or Workflow Operator approval before issuing a ticket.';
    await db.query(
      `INSERT INTO documents (id, tenant_id, title, filename, mime_type, size_bytes, content_sha256, raw_text, metadata, status, chunk_count, last_indexed_at, created_by)
       VALUES ($1, $2, 'Northstar Return & SLA Policy', 'northstar-sla-policy.md', 'text/markdown', $3, $4, $5, '{"department":"support","region":"us-east"}'::jsonb, 'indexed', 1, NOW(), $6)
       ON CONFLICT (id) DO NOTHING`,
      [docPolicyId, northstarId, Buffer.byteLength(policyText), sha256Hex(policyText), policyText, builderId]
    );

    await db.query(
      `INSERT INTO document_chunks (tenant_id, document_id, chunk_index, content, token_count, metadata, embedding)
       VALUES ($1, $2, 0, $3, 38, '{"source":"northstar-sla-policy.md"}'::jsonb, $4)
       ON CONFLICT (tenant_id, document_id, chunk_index) DO NOTHING`,
      [northstarId, docPolicyId, policyText, computeDeterministicEmbedding(policyText)]
    );

    // Encrypted demo provider secret & scoped API key
    const demoSecret = 'sk-demo-northstar-sandbox-key-9012';
    await db.query(
      `INSERT INTO provider_secrets (tenant_id, provider, label, encrypted_key, key_masked, is_active, created_by)
       VALUES ($1, 'mock-primary', 'Default Northstar Gateway', $2, $3, TRUE, $4)
       ON CONFLICT (tenant_id, provider, label) DO NOTHING`,
      [northstarId, encryptSecret(demoSecret), maskSecret(demoSecret), ownerId]
    );

    const rawApiKey = 'ags_ns_demo_77112233445566778899';
    await db.query(
      `INSERT INTO api_keys (tenant_id, name, key_prefix, key_hash, scopes, created_by)
       VALUES ($1, 'CI Evaluation Runner', 'ags_ns_demo', $2, ARRAY['agents:read', 'executions:write'], $3)
       ON CONFLICT (key_hash) DO NOTHING`,
      [northstarId, sha256Hex(rawApiKey), ownerId]
    );

    // Completed execution trace + one pending human approval execution
    await db.query(
      `INSERT INTO executions (id, tenant_id, agent_id, prompt_version_id, triggered_by, correlation_id, input_text, output_text, status, current_step, max_steps, total_tokens, prompt_tokens, completion_tokens, cost_cents, started_at, completed_at)
       VALUES
         ($1, $2, $3, $4, $5, 'req-seed-001', 'What is the replacement window for standard hardware?', 'Standard hardware orders qualify for full replacement within 30 days of delivery under the Northstar Return & SLA Policy.', 'completed', 3, 6, 420, 290, 130, 0.0840, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '2 hours' + INTERVAL '2 seconds'),
         ($6, $2, $3, $4, $5, 'req-seed-002', 'Please open a $150 SLA credit ticket for order ORD-4021.', NULL, 'waiting_approval', 3, 6, 360, 240, 120, 0.0720, NOW() - INTERVAL '18 minutes', NULL)
       ON CONFLICT (id) DO NOTHING`,
      [execDoneId, northstarId, agentId, promptV2Id, operatorId, execWaitId]
    );

    await db.query(
      `INSERT INTO execution_steps (tenant_id, execution_id, step_index, step_type, node_id, status, tool_id, idempotency_key, input_payload, output_payload, tokens_used, cost_cents, latency_ms, completed_at)
       VALUES
         ($1, $2, 0, 'knowledge_retrieval', 'n2', 'completed', $3, 'seed-step-0', '{"query":"replacement window"}'::jsonb, '{"matches":1}'::jsonb, 40, 0.0040, 28, NOW() - INTERVAL '2 hours'),
         ($1, $2, 1, 'model_call', 'n3', 'completed', NULL, 'seed-step-1', '{"prompt":"replacement window"}'::jsonb, '{"answer":"30 days"}'::jsonb, 380, 0.0800, 195, NOW() - INTERVAL '2 hours'),
         ($1, $2, 2, 'output', 'n6', 'completed', NULL, 'seed-step-2', '{}'::jsonb, '{"delivered":true}'::jsonb, 0, 0, 4, NOW() - INTERVAL '2 hours'),
         ($1, $4, 0, 'knowledge_retrieval', 'n2', 'completed', $3, 'seed-w-0', '{"query":"SLA credit"}'::jsonb, '{"matches":1}'::jsonb, 35, 0.0035, 22, NOW() - INTERVAL '18 minutes'),
         ($1, $4, 1, 'model_call', 'n3', 'completed', NULL, 'seed-w-1', '{"intent":"create_support_ticket"}'::jsonb, '{"tool":"create_support_ticket","orderId":"ORD-4021","amountCents":15000}'::jsonb, 325, 0.0685, 210, NOW() - INTERVAL '18 minutes'),
         ($1, $4, 2, 'approval_gate', 'n4', 'waiting_approval', $5, 'seed-w-2', '{"orderId":"ORD-4021","reason":"Priority SLA delay credit","amountCents":15000}'::jsonb, '{}'::jsonb, 0, 0, 0, NULL)
       ON CONFLICT (execution_id, step_index) DO NOTHING`,
      [northstarId, execDoneId, toolSearchId, execWaitId, toolTicketId]
    );

    await db.query(
      `INSERT INTO approval_events (tenant_id, execution_id, step_index, tool_id, tool_name, requested_payload, status, requested_by)
       VALUES ($1, $2, 2, $3, 'create_support_ticket', '{"orderId":"ORD-4021","reason":"Priority SLA delay credit","amountCents":15000}'::jsonb, 'pending', $4)
       ON CONFLICT (execution_id, step_index) DO NOTHING`,
      [northstarId, execWaitId, toolTicketId, operatorId]
    );

    // 7 days of realistic usage history + current month simulated invoice
    const days = [
      [6, 14200, 2.84, 19],
      [5, 18900, 3.78, 24],
      [4, 16100, 3.22, 21],
      [3, 22400, 4.48, 31],
      [2, 19800, 3.96, 26],
      [1, 24600, 4.92, 34],
      [0, 780, 0.156, 2],
    ];
    for (const [offset, tokens, cents, runs] of days) {
      await db.query(
        `INSERT INTO token_usage_daily (tenant_id, usage_date, tokens_used, cost_cents, executions_count)
         VALUES ($1, (CURRENT_DATE - $2::integer), $3, $4, $5)
         ON CONFLICT (tenant_id, usage_date) DO NOTHING`,
        [northstarId, offset, tokens, cents, runs]
      );
    }

    const period = new Date().toISOString().slice(0, 7);
    await db.query(
      `INSERT INTO billing_invoices (tenant_id, period_month, plan, base_fee_cents, usage_fee_cents, total_cents, tokens_billed, runs_billed, status)
       VALUES ($1, $2, 'growth', 9900, 24, 9924, 116780, 157, 'simulated_open')
       ON CONFLICT (tenant_id, period_month) DO NOTHING`,
      [northstarId, period]
    );

    await db.query(
      `INSERT INTO audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, request_id, metadata)
       VALUES ($1, $2, 'ai_builder', 'prompt_version.activated', 'prompt_version', $3, 'req-seed-audit-1', '{"versionNumber":2,"releaseTag":"v1.1.0"}'::jsonb)`,
      [northstarId, builderId, promptV2Id]
    );
  });

  // Seed Helios Retail Group (second isolated tenant)
  await withTenantTx({ tenantId: heliosId, isPlatformAdmin: false, skipEnsure: true }, async (db) => {
    const heliosAgentId = 'c2222222-2222-4222-8222-222222222222';
    const heliosPromptId = 'd3333333-3333-4333-8333-333333333333';
    const heliosDocId = 'f2222222-2222-4222-8222-222222222222';
    const heliosText =
      'Helios Retail Confidential Wholesale Pricing: Tier-1 distributors receive an exclusive 28% confidential margin code HELIOS-SECRET-28.';

    await db.query(
      `INSERT INTO agents (id, tenant_id, name, slug, description, model_provider, model_name, active_prompt_id, status, created_by)
       VALUES ($1, $2, 'Helios Wholesale Advisor', 'helios-wholesale', 'Internal wholesale pricing assistant for Helios Retail Group.', 'mock-primary', 'gpt-4o-mini', $3, 'active', $4)
       ON CONFLICT (id) DO NOTHING`,
      [heliosAgentId, heliosId, heliosPromptId, heliosOwnerId]
    );

    await db.query(
      `INSERT INTO prompt_versions (id, tenant_id, agent_id, version_number, title, system_prompt, status, release_tag, created_by)
       VALUES ($1, $2, $3, 1, 'Helios wholesale prompt', 'Answer Helios wholesale questions using internal Helios documents only.', 'active', 'v1.0.0', $4)
       ON CONFLICT (id) DO NOTHING`,
      [heliosPromptId, heliosId, heliosAgentId, heliosOwnerId]
    );

    await db.query(
      `INSERT INTO documents (id, tenant_id, title, filename, mime_type, size_bytes, content_sha256, raw_text, status, chunk_count, last_indexed_at, created_by)
       VALUES ($1, $2, 'Helios Wholesale Confidential Margin', 'helios-confidential.txt', 'text/plain', $3, $4, $5, 'indexed', 1, NOW(), $6)
       ON CONFLICT (id) DO NOTHING`,
      [heliosDocId, heliosId, Buffer.byteLength(heliosText), sha256Hex(heliosText), heliosText, heliosOwnerId]
    );

    await db.query(
      `INSERT INTO document_chunks (tenant_id, document_id, chunk_index, content, token_count, metadata, embedding)
       VALUES ($1, $2, 0, $3, 22, '{"classification":"confidential"}'::jsonb, $4)
       ON CONFLICT (tenant_id, document_id, chunk_index) DO NOTHING`,
      [heliosId, heliosDocId, heliosText, computeDeterministicEmbedding(heliosText)]
    );
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(() => seedIfEmpty())
    .then((seeded) => {
      console.log(JSON.stringify({ ok: true, seeded }));
      return closeDb();
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
