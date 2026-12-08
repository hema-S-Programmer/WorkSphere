import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';

describe('PostgreSQL Schema & Migration Integration Tests (PGlite)', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, '../prisma/migrations/0001_init/migration.sql'),
      'utf8'
    );
    await db.exec(migrationSql);
  });

  afterAll(async () => {
    await db.close();
  });

  it('enforces multi-tenant foreign keys, unique constraints, and optimistic locking in PostgreSQL', async () => {
    const orgId = '11111111-1111-4111-8111-111111111111';
    const userId = 'aaaa1111-1111-4111-8111-111111111111';
    const projectId = '44441111-1111-4111-8111-111111111111';
    const taskId = '66661111-1111-4111-8111-111111111111';

    await db.query(`INSERT INTO "Organization" (id, name, slug) VALUES ($1, $2, $3)`, [
      orgId,
      'Acme Cloud',
      'acme-cloud',
    ]);
    await db.query(
      `INSERT INTO "User" (id, email, "passwordHash", "fullName") VALUES ($1, $2, $3, $4)`,
      [userId, 'owner@acme.demo', 'hash', 'Aarav Mehta']
    );
    await db.query(
      `INSERT INTO "Membership" (id, "organizationId", "userId", role) VALUES ($1, $2, $3, 'ORG_OWNER')`,
      ['m1', orgId, userId]
    );

    // Duplicate membership must violate unique constraint
    await expect(
      db.query(
        `INSERT INTO "Membership" (id, "organizationId", "userId", role) VALUES ($1, $2, $3, 'MEMBER')`,
        ['m2', orgId, userId]
      )
    ).rejects.toThrow();

    await db.query(
      `INSERT INTO "Project" (id, "organizationId", key, name) VALUES ($1, $2, $3, $4)`,
      [projectId, orgId, 'WS-1', 'WorkSphere Core']
    );
    await db.query(
      `INSERT INTO "Task" (id, "organizationId", "projectId", title, "createdById") VALUES ($1, $2, $3, $4, $5)`,
      [taskId, orgId, projectId, 'Concurrent Task', userId]
    );

    // User A updates with expected version = 1 -> succeeds
    const updateA = await db.query(
      `UPDATE "Task" SET status = 'IN_PROGRESS', version = version + 1 WHERE id = $1 AND "organizationId" = $2 AND version = $3 RETURNING version`,
      [taskId, orgId, 1]
    );
    expect(updateA.rows[0]).toEqual({ version: 2 });

    // User B updates concurrently with stale expected version = 1 -> 0 rows updated
    const updateB = await db.query(
      `UPDATE "Task" SET status = 'DONE', version = version + 1 WHERE id = $1 AND "organizationId" = $2 AND version = $3 RETURNING version`,
      [taskId, orgId, 1]
    );
    expect(updateB.rows.length).toBe(0);
  });

  it('enforces unique idempotencyKey on Notification table to prevent duplicate notifications', async () => {
    const orgId = '11111111-1111-4111-8111-111111111111';
    const userId = 'aaaa1111-1111-4111-8111-111111111111';
    const key = 'task:66661111:v2:notify:aaaa1111';

    await db.query(
      `INSERT INTO "Notification" (id, "organizationId", "recipientId", title, message, "idempotencyKey") VALUES ($1, $2, $3, $4, $5, $6)`,
      ['n1', orgId, userId, 'Task Update', 'Moved to IN_PROGRESS', key]
    );

    await expect(
      db.query(
        `INSERT INTO "Notification" (id, "organizationId", "recipientId", title, message, "idempotencyKey") VALUES ($1, $2, $3, $4, $5, $6)`,
        ['n2', orgId, userId, 'Task Update', 'Moved to IN_PROGRESS', key]
      )
    ).rejects.toThrow();
  });
});
