# WorkSphere Architecture & Engineering Decisions

## 1. Service Boundaries & Authoritative Data Ownership

WorkSphere uses a modular multi-service architecture with clear ownership boundaries to avoid duplicating authoritative business data:

| Service | Technology | Responsibilities | Owned Data / State |
| :--- | :--- | :--- | :--- |
| **Web UI (`apps/web`)** | Next.js 15 App Router, TypeScript, TanStack Query, Tailwind CSS | Responsive multi-role UI, Kanban board, Conflict Resolver modal, Analytics charts, Incident Drill UI | Ephemeral client state & UI query cache |
| **Core API (`apps/api`)** | Node.js, Express, TypeScript, Prisma ORM | Auth (JWT + refresh rotation), tenant RBAC, projects, tasks, optimistic locking, audit log, webhooks, SSE | **System of Record (PostgreSQL)** — all core tables |
| **Analytics & Integration (`services/analytics`)** | Python 3.12, FastAPI, HTTPX, Pydantic | Constant-memory NDJSON/CSV streaming exports, overdue & productivity reports, outbound webhook retry client | Stateless compute (processes streamed payloads) |
| **Cache & Ephemeral Layer** | Redis 7 | Analytics response cache, rate limiting counters, fast job deduplication (`SET NX`) | Ephemeral TTL keys (safe fallback to PostgreSQL) |
| **Edge Proxy (`nginx`)** | Nginx 1.27 | HTTP reverse proxy, security headers, single-origin routing, SSE proxy buffering control | None |


---

## 2. System Architecture Diagram

```mermaid
flowchart LR
    Browser["Browser (Next.js App Router)"] -->|"HTTP / SSE"| Nginx["Nginx Reverse Proxy"]
    Nginx -->|"/"| Web["Next.js Web App (:3000)"]
    Nginx -->|"/api/v1/*"| API["Node.js Express Core API (:4000)"]
    Nginx -->|"/analytics/*"| Py["Python FastAPI Service (:8000)"]

    API -->|"Prisma Transactions"| PG[("PostgreSQL 17 (System of Record)")]
    API -->|"Cache / NX Locks"| Redis[("Redis 7")]
    API -->|"HTTPX / REST"| Py
    Py -->|"Retries + Idempotency Key"| Sink["External Email / Webhook Sink"]
```

---

## 3. PostgreSQL Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    Organization ||--o{ Membership : has
    User ||--o{ Membership : holds
    User ||--o{ RefreshToken : owns
    Organization ||--o{ Invitation : sends
    Organization ||--o{ Team : organizes
    Organization ||--o{ Project : owns
    Project ||--o{ Milestone : tracks
    Project ||--o{ Task : contains
    Task ||--o{ Subtask : breaks_down
    Task ||--o{ Comment : receives
    Task ||--o{ Attachment : stores
    Organization ||--o{ ActivityEvent : records
    Organization ||--o{ Notification : delivers
    Organization ||--o{ WebhookEvent : ingests
    Organization ||--o{ ExportJob : runs
```

---

## 4. Concurrency Control & Idempotent Notification Flow

To solve the domain-specific challenge (*two users editing the same task concurrently without silent overwrites, preserving complete activity history, and avoiding duplicate notifications on job retries*):

```mermaid
sequenceDiagram
    participant U1 as User A (Draft v1)
    participant U2 as User B (Draft v1)
    participant API as Express Core API
    participant DB as PostgreSQL
    participant Redis as Redis Cache

    U1->>API: PATCH /tasks/T1 (expectedVersion: 1, status: IN_PROGRESS)
    API->>DB: BEGIN TX -> UPDATE Task SET status=..., version=version+1 WHERE id=T1 AND version=1
    DB-->>API: 1 row updated (now v2)
    API->>DB: INSERT ActivityEvent (previousState v1 -> newState v2)
    API->>DB: COMMIT
    API->>Redis: SET NX notif:idem:T1:v2:notify:assignee
    API->>DB: INSERT Notification (UNIQUE idempotencyKey)
    API-->>U1: 200 OK (Task v2)

    U2->>API: PATCH /tasks/T1 (expectedVersion: 1, status: DONE)
    API->>DB: UPDATE Task ... WHERE id=T1 AND version=1
    DB-->>API: 0 rows updated
    API-->>U2: 409 Conflict (currentTask v2 + conflictingFields + proposedChanges)
```

---

## 5. ORM & Trade-Off Justifications

- **Prisma ORM over raw SQL**: Chosen for type-safe queries, declarative schema migrations, and clean `$transaction` boundaries while preserving atomic `updateMany` optimistic-locking checks.
- **TanStack Query over Redux Toolkit**: Server state (projects, tasks, analytics, audit events) benefits from automatic cache invalidation, background refetching, and minimal boilerplate; Auth context manages session/tenant state cleanly.
- **Dual-Layer Idempotency (Redis + PostgreSQL)**: Redis `SET NX` prevents redundant work under normal load; PostgreSQL `UNIQUE(idempotencyKey)` guarantees zero duplicate notifications even during a complete Redis outage.

