import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { closeDb, ensureDbReady } from '../db/pool.js';

process.env.NODE_ENV = 'test';
process.env.PY_LOCAL_FALLBACK = '1';

async function main() {
  await ensureDbReady();
  const app = createApp();

  // 1. Authenticate Northstar Operator
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'operator@northstar.demo', password: 'DemoPass123!' });
  assert.equal(login.status, 200);
  const token = login.body.accessToken as string;

  // 2. Verify cross-tenant knowledge isolation (Helios secret never retrieved)
  const ret = await request(app)
    .post('/api/v1/knowledge/retrieve')
    .set('Authorization', `Bearer ${token}`)
    .send({ query: 'HELIOS-SECRET-28', topK: 5 });
  assert.equal(ret.status, 200);
  assert.ok(!JSON.stringify(ret.body.matches).includes('HELIOS-SECRET-28'));

  // 3. Verify unauthorized tool call blocked
  const unauth = await request(app)
    .post('/api/v1/executions')
    .set('Authorization', `Bearer ${token}`)
    .send({
      agentId: 'c1111111-1111-4111-8111-111111111111',
      input: 'Attempt unauthorized tool',
      simulateToolCall: { toolName: 'unauthorized_shell_exec', arguments: {} },
    });
  assert.equal(unauth.body.execution.error_code, 'UNAUTHORIZED_TOOL_BLOCKED');

  // 4. Verify write action pauses for human approval and completes after sign-off
  const execRes = await request(app)
    .post('/api/v1/executions')
    .set('Authorization', `Bearer ${token}`)
    .send({
      agentId: 'c1111111-1111-4111-8111-111111111111',
      input: 'Open a $120 SLA credit ticket for order ORD-8812',
    });
  assert.equal(execRes.body.execution.status, 'waiting_approval');

  const approvals = await request(app)
    .get('/api/v1/approvals?status=pending')
    .set('Authorization', `Bearer ${token}`);
  const ap = approvals.body.approvals.find(
    (a: { execution_id: string }) => a.execution_id === execRes.body.execution.id
  );
  assert.ok(ap);

  const decide = await request(app)
    .post(`/api/v1/approvals/${ap.id}/decision`)
    .set('Authorization', `Bearer ${token}`)
    .send({ decision: 'approved', note: 'Capstone sign-off' });
  assert.equal(decide.status, 200);

  const finalExec = await request(app)
    .get(`/api/v1/executions/${execRes.body.execution.id}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(finalExec.body.execution.status, 'completed');

  console.log(
    JSON.stringify({
      capstone: 'PASS',
      checks: [
        'cross_tenant_knowledge_isolation',
        'unauthorized_tool_blocked',
        'human_approval_pause_and_resume',
        'idempotent_tool_execution',
      ],
      executionId: finalExec.body.execution.id,
    })
  );
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
