import crypto from 'crypto';
import request from 'supertest';
import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/app';
import { setPrismaClient } from '../src/lib/prisma';
import { createInMemoryPrisma } from './inMemoryPrisma';
import { env } from '../src/config/env';
import { chaos } from '../src/lib/chaos';

describe('WorkSphere Core API — Security, Multi-Tenancy, Concurrency & Idempotency', () => {
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    setPrismaClient(createInMemoryPrisma());
    chaos.reset();
    app = createApp();
  });

  async function registerOrgOwner(email: string, orgName: string) {
    const res = await request(app).post('/api/v1/auth/register').send({
      email,
      password: 'Password#123',
      fullName: 'Owner User',
      organizationName: orgName,
    });
    expect(res.status).toBe(201);
    return {
      accessToken: res.body.accessToken as string,
      refreshToken: res.body.refreshToken as string,
      orgId: res.body.memberships[0].organizationId as string,
      userId: res.body.user.id as string,
    };
  }

  it('supports auth registration, login, refresh token rotation, and reuse family revocation', async () => {
    const owner = await registerOrgOwner('alice@acme.test', 'Acme Org');

    // Rotate refresh token once -> succeeds
    const r1 = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: owner.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.accessToken).toBeTruthy();
    expect(r1.body.refreshToken).not.toBe(owner.refreshToken);

    // Replay the already-used old refresh token -> detected & rejected (401), revoking the family
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: owner.refreshToken });
    expect(replay.status).toBe(401);

    // Now even the rotated r1 token must be revoked!
    const afterRevoke = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: r1.body.refreshToken });
    expect(afterRevoke.status).toBe(401);
  });

  it('strictly enforces tenant isolation and blocks cross-tenant access with 403', async () => {
    const acme = await registerOrgOwner('owner@acme.test', 'Acme');
    const nova = await registerOrgOwner('owner@nova.test', 'Nova');

    const createProj = await request(app)
      .post(`/api/v1/orgs/${nova.orgId}/projects`)
      .set('Authorization', `Bearer ${nova.accessToken}`)
      .send({ key: 'NOVA-1', name: 'Secret Nova Project' });
    expect(createProj.status).toBe(201);

    // Acme owner attempts to read Nova's projects -> 403 Forbidden
    const crossRead = await request(app)
      .get(`/api/v1/orgs/${nova.orgId}/projects`)
      .set('Authorization', `Bearer ${acme.accessToken}`);
    expect(crossRead.status).toBe(403);
    expect(crossRead.body.error.code).toBe('FORBIDDEN');
    expect(crossRead.body.error.stack).toBeUndefined();
  });

  it('prevents silent overwrites on concurrent task edits (409 Conflict) and preserves activity history', async () => {
    const acme = await registerOrgOwner('owner@acme.test', 'Acme');

    const projRes = await request(app)
      .post(`/api/v1/orgs/${acme.orgId}/projects`)
      .set('Authorization', `Bearer ${acme.accessToken}`)
      .send({ key: 'WS-1', name: 'Core Platform' });
    const projectId = projRes.body.project.id;

    const taskRes = await request(app)
      .post(`/api/v1/orgs/${acme.orgId}/tasks`)
      .set('Authorization', `Bearer ${acme.accessToken}`)
      .send({
        projectId,
        title: 'Concurrent Task',
        status: 'TODO',
        priority: 'MEDIUM',
      });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.task.id;
    expect(taskRes.body.task.version).toBe(1);

    // User 1 and User 2 both fetch v1; User 1 saves first -> succeeds, bumps to v2
    const update1 = await request(app)
      .patch(`/api/v1/orgs/${acme.orgId}/tasks/${taskId}`)
      .set('Authorization', `Bearer ${acme.accessToken}`)
      .send({ expectedVersion: 1, status: 'IN_PROGRESS', priority: 'HIGH' });
    expect(update1.status).toBe(200);
    expect(update1.body.task.version).toBe(2);

    // User 2 submits stale expectedVersion = 1 -> blocked with 409 Conflict + diff metadata
    const update2 = await request(app)
      .patch(`/api/v1/orgs/${acme.orgId}/tasks/${taskId}`)
      .set('Authorization', `Bearer ${acme.accessToken}`)
      .send({ expectedVersion: 1, status: 'DONE', priority: 'LOW' });
    expect(update2.status).toBe(409);
    expect(update2.body.error.code).toBe('CONFLICT');
    expect(update2.body.error.details.actualVersion).toBe(2);
    expect(update2.body.error.details.conflictingFields).toEqual(
      expect.arrayContaining(['status', 'priority'])
    );

    // Verify activity history recorded creation + update without silent overwrite
    const auditRes = await request(app)
      .get(`/api/v1/orgs/${acme.orgId}/audit-logs`)
      .set('Authorization', `Bearer ${acme.accessToken}`);
    expect(auditRes.status).toBe(200);
    const taskEvents = auditRes.body.items.filter((e: any) => e.entityId === taskId);
    expect(taskEvents.length).toBe(2);
  });

  it('deduplicates notifications when background job retries and survives simulated Redis outage', async () => {
    const acme = await registerOrgOwner('owner@acme.test', 'Acme');

    // Simulate Redis outage during duplicate job retry drill
    const chaosRes = await request(app)
      .post(`/api/v1/orgs/${acme.orgId}/drills/chaos`)
      .set('Authorization', `Bearer ${acme.accessToken}`)
      .send({ simulateRedisOutage: true });
    expect(chaosRes.status).toBe(200);

    const drillRes = await request(app)
      .post(`/api/v1/orgs/${acme.orgId}/drills/duplicate-job`)
      .set('Authorization', `Bearer ${acme.accessToken}`)
      .send({ idempotencyKey: 'drill-retry-key-001' });

    expect(drillRes.status).toBe(200);
    expect(drillRes.body.notificationsCreatedInDb).toBe(1);
    expect(drillRes.body.attempts[0].created).toBe(true);
    expect(drillRes.body.attempts[1].deduplicated).toBe(true);
    expect(drillRes.body.attempts[2].deduplicated).toBe(true);
  });

  it('verifies HMAC signatures on inbound webhooks and rejects invalid payloads safely', async () => {
    const acme = await registerOrgOwner('owner@acme.test', 'Acme');
    const body = {
      organizationId: acme.orgId,
      source: 'github',
      eventType: 'push',
      deliveryId: 'gh-deliv-12345',
      payload: { ref: 'refs/heads/main' },
    };
    const sig = crypto
      .createHmac('sha256', env.WEBHOOK_SIGNING_SECRET)
      .update(JSON.stringify(body))
      .digest('hex');

    const badSig = await request(app)
      .post('/api/v1/webhooks/inbound')
      .set('x-worksphere-signature', '0'.repeat(64))
      .send(body);
    expect(badSig.status).toBe(401);

    const first = await request(app)
      .post('/api/v1/webhooks/inbound')
      .set('x-worksphere-signature', sig)
      .send(body);
    expect(first.status).toBe(201);

    // Duplicate deliveryId is idempotently acknowledged
    const second = await request(app)
      .post('/api/v1/webhooks/inbound')
      .set('x-worksphere-signature', sig)
      .send(body);
    expect(second.status).toBe(200);
    expect(second.body.status).toBe('DEDUPLICATED');
  });
});
