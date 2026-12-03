-- 003_supabase_hardening.sql: Fix function search_path and enable RLS across all public tables for Supabase Security Advisor compliance

CREATE OR REPLACE FUNCTION prevent_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and immutable';
END;
$$;

CREATE OR REPLACE FUNCTION app_tenant_match(row_tenant UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('app.platform_admin', true) = 'true' THEN
    RETURN TRUE;
  END IF;
  IF current_setting('app.current_tenant_id', true) IS NULL OR current_setting('app.current_tenant_id', true) = '' THEN
    RETURN FALSE;
  END IF;
  RETURN row_tenant = current_setting('app.current_tenant_id', true)::UUID;
END;
$$;

ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'audit_logs' AND policyname = 'tenant_isolation_audit_logs') THEN
    CREATE POLICY tenant_isolation_audit_logs ON audit_logs USING (app_tenant_match(tenant_id)) WITH CHECK (app_tenant_match(tenant_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'schema_migrations' AND policyname = 'internal_only_schema_migrations') THEN
    CREATE POLICY internal_only_schema_migrations ON schema_migrations USING (FALSE) WITH CHECK (FALSE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'tenants' AND policyname = 'tenant_isolation_tenants') THEN
    CREATE POLICY tenant_isolation_tenants ON tenants USING (app_tenant_match(id)) WITH CHECK (app_tenant_match(id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users' AND policyname = 'internal_only_users') THEN
    CREATE POLICY internal_only_users ON users USING (FALSE) WITH CHECK (FALSE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'tenant_memberships' AND policyname = 'tenant_isolation_tenant_memberships') THEN
    CREATE POLICY tenant_isolation_tenant_memberships ON tenant_memberships USING (app_tenant_match(tenant_id)) WITH CHECK (app_tenant_match(tenant_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'refresh_tokens' AND policyname = 'internal_only_refresh_tokens') THEN
    CREATE POLICY internal_only_refresh_tokens ON refresh_tokens USING (FALSE) WITH CHECK (FALSE);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
  END IF;
END $$;
