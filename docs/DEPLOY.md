# AgentSphere Deployment Guide (Vercel Serverless & Docker Production)

## 1. Vercel Serverless Deployment (Primary)
AgentSphere runs 100% serverless on Vercel using a single Git repository:
1. Connect `https://github.com/DeeppParmar/AgentSphere` in Vercel (`Root Directory`: `.`).
2. `vercel.json` builds:
   - **Next.js App Router (`web/`)**
   - **Express Business API** inside Next.js Node.js Serverless Route Handler (`web/src/app/api/[[...route]]/route.ts`)
   - **Python 3 FastAPI Gateway & Pipeline** as a Vercel Python Serverless Function (`api/py/index.py`, rewritten from `/api/py/*`)
3. Configure Environment Variables in Vercel Project Settings:
   - `DATABASE_URL`: Managed PostgreSQL connection string (Neon, Supabase, or Vercel Postgres) for durable persistence across cold starts. (If unset, PGlite in `/tmp/.agentsphere-pglite` boots automatically for ephemeral demos.)
   - `JWT_ACCESS_SECRET`: Random 32+ char string
   - `JWT_REFRESH_SECRET`: Random 32+ char string
   - `ENCRYPTION_MASTER_KEY`: 64-char hex key (`openssl rand -hex 32`)
   - `WEBHOOK_SIGNING_SECRET`: Random 32+ char string
   - `OPENAI_API_KEY`: Optional (uses deterministic sandbox adapters when unset)
   - `REDIS_URL`: Optional Upstash Redis URL

## 2. Docker Compose Production Stack (Caddy HTTPS)
1. Copy `.env.example` to `.env` and populate production secrets.
2. Run:
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
3. Caddy terminates TLS automatically for `$APP_DOMAIN` and enforces HSTS, `X-Frame-Options: DENY`, and `nosniff`.

## 3. Backup & Restore Verification
Run encrypted snapshot & checksum restore verification:
```bash
cd backend && node dist/scripts/backup-restore.js
```
