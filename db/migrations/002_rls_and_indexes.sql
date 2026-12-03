-- 002_rls_and_indexes.sql: Performance indexes, immutable audit triggers, and PostgreSQL RLS

-- Measured query pattern indexes (pagination, filtering, tenant isolation)
CREATE INDEX IF NOT EXISTS idx_agents_tenant_status ON agents (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prompt_versions_agent ON prompt_versions (tenant_id, agent_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_tools_tenant_active ON tools (tenant_id, is_active, name);
CREATE INDEX IF NOT EXISTS idx_documents_tenant_status ON documents (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chunks_tenant_doc ON document_chunks (tenant_id, document_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_executions_tenant_created ON executions (tenant_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_executions_tenant_status ON executions (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_steps_execution ON execution_steps (execution_id, step_index);
CREATE INDEX IF NOT EXISTS idx_approvals_tenant_status ON approval_events (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_tenant_date ON token_usage_daily (tenant_id, usage_date DESC);
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_logs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status_next ON background_jobs (status, next_run_at);

-- Immutable audit log protection (prevent UPDATE or DELETE)
CREATE OR REPLACE FUNCTION prevent_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_no_update ON audit_logs;
CREATE TRIGGER trg_audit_no_update
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

-- Helper function for tenant RLS check
CREATE OR REPLACE FUNCTION app_tenant_match(row_tenant UUID)
RETURNS BOOLEAN AS $$
BEGIN
  IF current_setting('app.platform_admin', true) = 'true' THEN
    RETURN TRUE;
  END IF;
  IF current_setting('app.current_tenant_id', true) IS NULL OR current_setting('app.current_tenant_id', true) = '' THEN
    RETURN FALSE;
  END IF;
  RETURN row_tenant = current_setting('app.current_tenant_id', true)::UUID;
END;
$$ LANGUAGE plpgsql STABLE;

-- Enable RLS across all tenant-scoped tables
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE prompt_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_tool_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE execution_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE token_usage_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE background_jobs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'api_keys', 'provider_secrets', 'agents', 'prompt_versions', 'tools',
    'agent_tool_permissions', 'documents', 'document_chunks', 'executions',
    'execution_steps', 'approval_events', 'token_usage_daily',
    'billing_invoices', 'idempotency_keys', 'background_jobs'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I', tbl, tbl);
    EXECUTE format('CREATE POLICY tenant_isolation_%I ON %I USING (app_tenant_match(tenant_id)) WITH CHECK (app_tenant_match(tenant_id))', tbl, tbl);
  END LOOP;
END $$;
