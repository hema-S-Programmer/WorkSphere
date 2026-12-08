# WorkSphere — Multi-Tenant Project & Delivery Platform

WorkSphere is a full-stack, multi-tenant B2B project management and delivery platform built with **Next.js App Router**, **Node.js / Express + Prisma**, **PostgreSQL**, **Redis**, and a **Python FastAPI** streaming analytics & integration service.

## Key Capabilities

- **Strict Multi-Tenant Isolation & RBAC**: Server-side tenant membership verification (`ORG_OWNER`, `PROJECT_MANAGER`, `MEMBER`) across every route; cross-tenant probes return `403 FORBIDDEN`.
- **Secure Authentication**: JWT access tokens + hashed refresh token rotation with automatic token-family revocation on replay detection.
- **Optimistic Concurrency Control + Conflict Resolver UI**: Every task carries an atomic `version` column. Concurrent stale updates return `409 Conflict` with server snapshot and conflicting fields, opening an interactive side-by-side merge modal.
- **Idempotent Background Notifications**: Dual-layer deduplication via Redis `SET NX` and PostgreSQL unique `idempotencyKey` prevents duplicate notifications when jobs retry—even during a Redis outage.
- **Live Kanban & Real-Time Notifications**: Server-Sent Events (`/api/v1/orgs/:orgId/stream`) push live board updates and unread notifications.
- **Interactive Analytics & Python Streaming Exports**: Burn-down chart, workflow breakdown, team workload table, constant-memory NDJSON/CSV streaming exports (`worksphere_analytics`), and async export progress tracking.
- **Audit Log Explorer**: Immutable `ActivityEvent` trail with JSON state diffs and tenant-scoped CSV export.
- **Incident-Drill Simulator (`/drills`)**: Interactive chaos controls for DB latency, Redis outage, email 503 retries, duplicate job deduplication, and cross-tenant security probes.



## Project Structure

```text
worksphere/
├── apps/
│   ├── api/                 # Node.js / Express REST API, Prisma schema & migrations
│   └── web/                 # Next.js 15 App Router frontend + Vitest + Playwright
├── services/
│   └── analytics/           # Python 3.12 FastAPI + streaming package + Pytest
├── nginx/                   # Reverse proxy config
├── docs/                    # Architecture diagrams, Incident Runbook, Postman collection
├── .github/workflows/       # GitHub Actions CI/CD pipeline
├── docker-compose.yml       # Full stack orchestration
└── .env.example             # Safe placeholder configuration
```

---

## Prerequisites

- Node.js 22+ & npm 10+
- Python 3.12+ & pip
- Docker & Docker Compose (for full containerized stack)

---

## Quick Start (Docker Compose — Recommended)


Create `.env` only if it does not already exist.

**Windows PowerShell:**
```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

**Linux / macOS:**
```bash
test -f .env || cp .env.example .env
```

After configuring the required environment values, start the services:

```bash
docker compose up --build -d
```
Seed synthetic demo data (2 organizations: **Acme Cloud** and **Nova Labs**):

```bash
docker compose exec api npx prisma db seed
```

Access the stack via Nginx:
- **Web App**: `http://localhost`
- **API Swagger Docs**: `http://localhost/api/v1/docs`
- **Python FastAPI Docs**: `http://localhost/analytics/docs`
- **Health Check**: `http://localhost/health`

Demo Accounts (Password: `WorkSphere#2026`):
- `owner@acme.demo` (`ORG_OWNER` — Acme Cloud)
- `pm@acme.demo` (`PROJECT_MANAGER` — Acme Cloud)
- `member@acme.demo` (`MEMBER` — Acme Cloud)
- `owner@nova.demo` (`ORG_OWNER` — Nova Labs, isolated tenant)

---

## Local Development (Without Docker)

### 1. Node.js Core API (`apps/api`)
```bash
cd apps/api
npm install
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run dev
```

### 2. Python FastAPI Service (`services/analytics`)
```bash
cd services/analytics
pip install -r requirements.txt
uvicorn worksphere_analytics.main:app --reload --port 8000
```

### 3. Next.js Frontend (`apps/web`)
```bash
cd apps/web
npm install
npm run dev
```

---

## Running Automated Tests

### Node.js API + PostgreSQL Integration Tests
Runs real PostgreSQL schema/constraint tests via PGlite and full Supertest API tests:
```bash
cd apps/api
npm run lint
npm test
```

### Python Streaming & FastAPI Tests
```bash
cd services/analytics
pytest -v
python -m worksphere_analytics.benchmark
```

### Frontend Component & E2E Tests
```bash
cd apps/web
npm run lint
npm test
npx playwright test
```

---

## Documentation & Evidence

- [Architecture & Diagrams](docs/ARCHITECTURE.md)
- [Incident Response & Drill Runbook](docs/INCIDENT_RUNBOOK.md)
- [Postman Collection](docs/postman_collection.json)
- OpenAPI Spec served live at `/api/v1/docs` and `/api/v1/openapi.json`

## Mocked / Sandbox Integrations & Known Limitations

- **Outbound Email Delivery**: Uses the built-in FastAPI `/v1/integrations/mock-email-sink` sandbox endpoint rather than a live SMTP/SES provider, keeping all tests deterministic without external credentials.
- **TLS Certificates**: Nginx includes production security headers and proxy rules; attach your Let's Encrypt / managed TLS certificate in production DNS environments.

