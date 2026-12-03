# Known Limitations, Trade-offs & Mock Boundaries

## 1. Mock & Sandbox Boundaries (Per Assessment Section 6 & 13)
- **Model Providers (`mock-primary`, `mock-fallback`)**: Deterministic sandbox adapters run by default so all tests, evaluations, and demos work reproducibly without paid API keys. Supplying `OPENAI_API_KEY` (globally or per-tenant encrypted secret) enables live OpenAI-compatible completions.
- **Billing Simulation**: Subscription plans, overage fees, and monthly invoices (`billing_invoices`) are simulated for capacity metering only. No real payment processor or card data is used.
- **CRM & External Tools**: `lookup_order_status` and `create_support_ticket` operate against deterministic sandbox handlers; `http_webhook` performs real outbound signed HTTP calls with SSRF validation.

## 2. Architectural Trade-offs
- **PostgreSQL + PGlite Dual Driver**: Standard `pg` Pool connects to PostgreSQL 16 / Neon / Supabase when `DATABASE_URL` is configured; `@electric-sql/pglite` provides zero-setup PostgreSQL 16 compatibility locally and in ephemeral serverless demos. On Vercel Serverless without `DATABASE_URL`, `/tmp` storage is ephemeral across cold starts—set `DATABASE_URL` for persistent production deployments.
- **64-dim Deterministic Embeddings**: Provides fast, reproducible vector + keyword hybrid retrieval in both Node and Python without external GPU/embedding dependencies; swappable for external embedding APIs inside `py/app/pipeline.py`.
- **Redis Optionality**: Uses `REDIS_URL` when configured and falls back cleanly to PostgreSQL `idempotency_keys` and `background_jobs` tables in serverless environments without Redis.
