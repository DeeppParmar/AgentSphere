# AgentSphere Architecture, ER & Data-Flow Diagrams

## 1. System Architecture
```mermaid
flowchart LR
  User["Browser / API Client"] --> Web["Next.js App Router (web/)"]
  Web -->|"REST /api/v1/* (Serverless bridge or proxy)"| Api["Express Business API (backend/)"]
  Api -->|"Document chunking, embeddings, model gateway"| Py["FastAPI Gateway & Pipeline (py/ + api/py)"]
  Api -->|"Parameterized queries + RLS"| Pg["PostgreSQL 16 (or PGlite fallback)"]
  Api -->|"Cache & queues (optional)"| Redis["Redis 7"]
  Py -->|"Optional external LLM"| OpenAI["OpenAI-Compatible Provider"]
```

## 2. Database Entity-Relationship Diagram
```mermaid
erDiagram
  TENANTS ||--o{ TENANT_MEMBERSHIPS : has
  USERS ||--o{ TENANT_MEMBERSHIPS : joins
  TENANTS ||--o{ AGENTS : owns
  AGENTS ||--o{ PROMPT_VERSIONS : versions
  TENANTS ||--o{ TOOLS : registers
  AGENTS ||--o{ AGENT_TOOL_PERMISSIONS : allows
  TOOLS ||--o{ AGENT_TOOL_PERMISSIONS : permitted_in
  TENANTS ||--o{ DOCUMENTS : stores
  DOCUMENTS ||--o{ DOCUMENT_CHUNKS : splits_into
  AGENTS ||--o{ EXECUTIONS : runs
  EXECUTIONS ||--o{ EXECUTION_STEPS : records
  EXECUTIONS ||--o{ APPROVAL_EVENTS : pauses_for
  TENANTS ||--o{ TOKEN_USAGE_DAILY : meters
  TENANTS ||--o{ BILLING_INVOICES : bills_simulated
  TENANTS ||--o{ PROVIDER_SECRETS : encrypts
  TENANTS ||--o{ API_KEYS : scopes
  TENANTS ||--o{ AUDIT_LOGS : audits
```

## 3. Bounded Orchestration & Safety Data Flow
```mermaid
sequenceDiagram
  participant U as Operator / Client
  participant API as Express Orchestrator
  participant DB as PostgreSQL (RLS)
  participant PY as FastAPI Gateway

  U->>API: POST /api/v1/executions (input)
  API->>API: Scan prompt injection & validate input
  API->>DB: Check tenant status, concurrency, daily/monthly quotas
  API->>DB: Query tenant-only document chunks (RLS bound)
  API->>PY: POST /retrieval/search (hybrid vector + keyword)
  PY-->>API: Top-k tenant chunks
  API->>PY: POST /gateway/generate (wrapped untrusted context)
  PY-->>API: Tool call request or final answer
  API->>API: Verify tool allowlist & JSON Schema validation
  alt Tool requires human approval
    API->>DB: Persist waiting_approval step + approval_event
    API-->>U: 201 waiting_approval
    U->>API: POST /api/v1/approvals/:id/decision (approved)
    API->>API: Execute tool idempotently & finalize execution
  else Safe read / direct answer
    API->>DB: Persist steps, audit log, & increment token_usage_daily
    API-->>U: 201 completed
  end
```
