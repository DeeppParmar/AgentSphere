# AgentSphere

Multi-Tenant AI Agent, Knowledge & Workflow Automation Platform (Project 09).

## Architecture
- **Frontend (`web/`)**: Next.js 15 App Router, TypeScript, Tailwind CSS, TanStack Query, React Hook Form + Zod, Recharts, Lucide icons.
- **Core Business API (`backend/`)**: Node.js 22, Express, TypeScript, Zod, PostgreSQL (`pg` + `@electric-sql/pglite` fallback), AES-256-GCM secret encryption, RBAC, RLS, bounded orchestration engine.
- **Python Service (`py/` & `api/py/`)**: Python 3, FastAPI, Pydantic, HTTPX, pytest — document extraction/chunking, embeddings, hybrid retrieval, model gateway with streaming & fallback.
- **Serverless Ready**: Configured via `vercel.json` so Next.js, Express (`/api/[[...route]]`), and FastAPI (`/api/py/*`) deploy seamlessly on Vercel Serverless, as well as Docker Compose (`docker-compose.yml`, `docker-compose.prod.yml`).

## Prerequisites
- Node.js 22+
- Python 3.12+
- Optional: Docker Desktop & PostgreSQL 16 / Redis 7

## Quick Start (Local Production Build)
1. Install dependencies & build backend:
   ```bash
   cd backend && npm install && npm run build
   ```
2. Install Python dependencies & start FastAPI gateway:
   ```bash
   cd py && pip install -r requirements.txt && python -m uvicorn app.main:app --port 8000
   ```
3. Install, build, and start Next.js (includes unified serverless API bridge):
   ```bash
   cd web && npm install && npm run build && npm run start
   ```
4. Open `http://localhost:3000` (API docs at `http://localhost:3000/api/docs`).

## Seeded Demo Accounts (Password: `DemoPass123!`)
- `owner@northstar.demo` — Organization owner (Northstar Operations)
- `builder@northstar.demo` — AI builder (Northstar Operations)
- `operator@northstar.demo` — Workflow operator (Northstar Operations)
- `auditor@northstar.demo` — Auditor (Northstar Operations, read-only)
- `admin@agentsphere.demo` — Platform administrator (cross-tenant)
- `owner@helios.demo` — Organization owner (Helios Retail Group — isolated second tenant)

## Testing & Verification
- Backend safety & integration suite: `cd backend && npm test`
- Python FastAPI suite & benchmark: `cd py && pytest && python benchmark.py`
- Capstone & 5-scenario Incident Simulation: `cd backend && node dist/scripts/capstone.js && node dist/scripts/incident-sim.js`
- End-to-End Playwright + axe-core accessibility: `cd web && npx playwright test`

## Documentation
- [Assessments A01–A15 Matrix](docs/A01-A15.md)
- [OpenAPI Specification](docs/openapi.yaml) & [Postman Collection](docs/postman_collection.json)
- [Architecture, ER & Data-Flow Diagrams](docs/diagrams/architecture.md)
- [Vercel & Docker Deployment Guide](docs/DEPLOY.md)
- [Incident RCA (INCIDENT-001)](docs/INCIDENT-001.md)
- [Limitations & Trade-offs](docs/LIMITATIONS.md)
