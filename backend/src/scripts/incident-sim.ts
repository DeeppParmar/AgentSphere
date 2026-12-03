import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { closeDb, ensureDbReady } from '../db/pool.js';

process.env.NODE_ENV = 'test';
process.env.PY_LOCAL_FALLBACK = '1';

async function main() {
  await ensureDbReady();
  const app = createApp();
  const agentId = 'c1111111-1111-4111-8111-111111111111';

  const ownerLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'owner@northstar.demo', password: 'DemoPass123!' });
  const token = ownerLogin.body.accessToken as string;

  // Scenario 1: Token-cost spike blocked by daily quota
  // Run once to push today's usage above 1,000 tokens (780 seeded + ~285), then enforce 1,000 limit
  await request(app)
    .post('/api/v1/executions')
    .set('Authorization', `Bearer ${token}`)
    .send({ agentId, input: 'Baseline token usage run' });
  const limRes = await request(app)
    .patch('/api/v1/tenants/current')
    .set('Authorization', `Bearer ${token}`)
    .send({ dailyTokenLimit: 1000 });
  assert.equal(limRes.status, 200);
  const spike = await request(app)
    .post('/api/v1/executions')
    .set('Authorization', `Bearer ${token}`)
    .send({ agentId, input: 'Spike test' });
  assert.equal(spike.status, 429);
  assert.equal(spike.body.error.code, 'DAILY_QUOTA_EXCEEDED');
  await request(app)
    .patch('/api/v1/tenants/current')
    .set('Authorization', `Bearer ${token}`)
    .send({ dailyTokenLimit: 120000 });

  // Scenario 2: Runaway agent loop halted by loop & max_steps guard
  const loop = await request(app)
    .post('/api/v1/executions')
    .set('Authorization', `Bearer ${token}`)
    .send({ agentId, input: 'Runaway loop test', simulateLoop: true });
  assert.equal(loop.body.execution.error_code, 'MAX_STEPS_OR_LOOP_GUARD');

  // Scenario 3: Primary provider outage handled via fallback provider
  const outage = await request(app)
    .post('/api/v1/executions')
    .set('Authorization', `Bearer ${token}`)
    .send({ agentId, input: 'Warranty check during outage', simulateOutage: true });
  assert.equal(outage.body.execution.status, 'completed');

  // Scenario 4: Cross-tenant retrieval prevented
  const cross = await request(app)
    .post('/api/v1/knowledge/retrieve')
    .set('Authorization', `Bearer ${token}`)
    .send({ query: 'HELIOS-SECRET-28', topK: 5 });
  assert.ok(!JSON.stringify(cross.body.matches).includes('HELIOS-SECRET-28'));

  // Scenario 5: Incorrect / unauthorized tool execution blocked
  const badTool = await request(app)
    .post('/api/v1/executions')
    .set('Authorization', `Bearer ${token}`)
    .send({
      agentId,
      input: 'Try invalid tool',
      simulateToolCall: { toolName: 'create_support_ticket', arguments: { orderId: 'BAD', amountCents: -1 } },
    });
  assert.equal(badTool.body.execution.error_code, 'MALFORMED_MODEL_OUTPUT');

  console.log(
    JSON.stringify({
      incidentSimulation: 'PASS',
      scenariosVerified: [
        '1_token_cost_spike_quota_429',
        '2_runaway_agent_loop_guard',
        '3_provider_outage_fallback',
        '4_cross_tenant_retrieval_isolated',
        '5_malformed_and_unauthorized_tool_blocked',
      ],
    })
  );
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
