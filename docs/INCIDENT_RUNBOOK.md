# WorkSphere Incident Response & Drill Runbook

This runbook documents the 6 mandatory incident drills, expected system behavior, verification steps, and recovery paths. All 6 drills can also be executed live from the **Incident Drills** page (`/drills`) in the WorkSphere UI.

---

## Drill 1: Database Latency Spike
- **Injection**: `POST /api/v1/orgs/:orgId/drills/chaos` with `{ "dbLatencyMs": 1500 }` (or slider in `/drills`).
- **Observed Symptom**: Request latency metrics spike; structured JSON logs show elevated `latencyMs` per `requestId`.
- **Mitigation & Recovery**: Analytics queries served from Redis cache (`analytics:<orgId>`) remain fast; reset `dbLatencyMs: 0` via `/drills/reset` or inspect slow queries using Prisma query logs and composite indexes `(organizationId, projectId, status)`.

## Drill 2: Redis Outage
- **Injection**: `POST /api/v1/orgs/:orgId/drills/chaos` with `{ "simulateRedisOutage": true }` (or stop Redis container).
- **Observed Symptom**: `/ready` reports `redis: "degraded-fallback"`, while `/health` remains `200 OK`.
- **Mitigation & Recovery**: Rate limiting fails open, analytics falls back cleanly to PostgreSQL, and notification deduplication falls back to the PostgreSQL `Notification_idempotencyKey_key` unique constraint. Recover Redis and reset chaos flag.

## Drill 3: Duplicate Background Job Retries
- **Injection**: `POST /api/v1/orgs/:orgId/drills/duplicate-job` executes 3 consecutive retries with the identical `idempotencyKey`.
- **Expected Result**: Attempt 1 creates 1 `Notification` row; Attempts 2 and 3 return `deduplicated: true`. `notificationsCreatedInDb === 1`.

## Drill 4: External Email Provider Failure (503 vs 400)
- **Injection**: `POST /api/v1/orgs/:orgId/drills/chaos` with `{ "simulateEmailFailure": true }`.
- **Expected Result**: Email webhook dispatcher performs bounded exponential backoff (max 3 attempts) and logs `email_delivery_exhausted_retries` without failing or rolling back core task updates. Non-retryable `4xx` responses abort immediately after 1 attempt (`non_retryable: true`).

## Drill 5: Stale Task Updates (Concurrent Edit Race)
- **Injection**: Click **Test Conflict** on any Kanban card in `/projects`, or send two `PATCH /tasks/:taskId` calls with the same `expectedVersion`.
- **Expected Result**: First succeeds and increments `version`; second fails with `409 Conflict` containing `currentTask`, `actualVersion`, and `conflictingFields`. User resolves via side-by-side Conflict Resolver modal.

## Drill 6: Attempted Cross-Tenant Access
- **Injection**: Click **Run Cross-Tenant Access Probe (403)** in `/drills`, or send an Acme user's Bearer JWT to Nova's `orgId`.
- **Expected Result**: `requireOrgAccess()` middleware rejects with `403 FORBIDDEN`, increments `tenantDeniedTotal` metric, and returns zero tenant data or stack traces.
