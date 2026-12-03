# INCIDENT-001 — AI Safety & Reliability Incident Simulation (RCA)

This document records root-cause analysis and verified prevention controls for all 5 Assessment 15 incident scenarios (`backend/src/scripts/incident-sim.ts`, evidence in `evidence/incident-sim.log`).

## Scenario 1: Token-Cost Spike
- **Symptom**: High-volume or long-context prompts exhaust daily/monthly token spend without bound.
- **Root Cause**: Unchecked pre-execution admission allows runs after quota exhaustion.
- **Prevention**: Pre-flight quota check in `executions.routes.ts` validates `token_usage_daily` against `tenants.daily_token_limit`, `monthly_token_limit`, and `monthly_budget_cents` inside a transaction, returning HTTP `429 DAILY_QUOTA_EXCEEDED` / `MONTHLY_BUDGET_EXCEEDED` and incrementing `agentsphere_quota_blocks_total`.

## Scenario 2: Runaway Agent Loop
- **Symptom**: Model repeatedly emits identical tool calls without converging.
- **Root Cause**: Unbounded `while (true)` orchestration without step caps or call-signature tracking.
- **Prevention**: Hard `max_steps` cap (`1..15`) plus `seenToolSignatures` loop detector halts execution cleanly at 3 identical calls (`MAX_STEPS_OR_LOOP_GUARD`).

## Scenario 3: Model Provider Outage
- **Symptom**: Primary provider times out or returns 5xx errors during active workflows.
- **Root Cause**: Single-provider coupling without retry or fallback.
- **Prevention**: FastAPI `generate_with_policy` (`py/app/gateway.py`) applies bounded retries with backoff and automatically routes to `mock-fallback` (`fallback_triggered: true`).

## Scenario 4: Cross-Tenant Knowledge Retrieval
- **Symptom**: Vector search returns chunks belonging to another organization.
- **Root Cause**: Missing tenant predicate or shared vector namespace without isolation.
- **Prevention**: Composite FKs `(tenant_id, document_id)` + PostgreSQL RLS (`app_tenant_match(tenant_id)`) + explicit `WHERE c.tenant_id = $1` guarantee zero cross-tenant chunks (`HELIOS-SECRET-28` never returned to Northstar).

## Scenario 5: Incorrect / Unauthorized Tool Execution
- **Symptom**: Model outputs an unlisted tool name or malformed parameters (e.g., negative `amountCents`).
- **Root Cause**: Treating model JSON output as trusted input.
- **Prevention**: Server-side `agent_tool_permissions` allowlist check (`UNAUTHORIZED_TOOL_BLOCKED`), strict JSON Schema validation (`MALFORMED_MODEL_OUTPUT`), and mandatory `waiting_approval` pause for write tools.
