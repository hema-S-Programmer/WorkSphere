import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { requireOrgAccess } from '../../middleware/tenant';
import { chaos } from '../../lib/chaos';
import { metrics } from '../../lib/metrics';
import { redisCache } from '../../lib/redis';
import { notificationsService } from '../notifications/notifications.service';
import { prisma } from '../../lib/prisma';

export const drillsRouter = Router({ mergeParams: true });

drillsRouter.use(authenticate, requireOrgAccess());

drillsRouter.get('/drills/status', async (req, res, next) => {
  try {
    res.json({
      chaos: chaos.getState(),
      redisHealthy: redisCache.isHealthy(),
      metrics: metrics.snapshot(),
    });
  } catch (err) {
    next(err);
  }
});

drillsRouter.post(
  '/drills/chaos',
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (req, res, next) => {
    try {
      const schema = z.object({
        dbLatencyMs: z.number().int().min(0).max(5000).optional(),
        simulateRedisOutage: z.boolean().optional(),
        simulateEmailFailure: z.boolean().optional(),
      });
      const patch = schema.parse(req.body);
      const nextState = chaos.updateState(patch);
      res.json({ chaos: nextState });
    } catch (err) {
      next(err);
    }
  }
);

drillsRouter.post(
  '/drills/reset',
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (_req, res) => {
    chaos.reset();
    res.json({ chaos: chaos.getState() });
  }
);

drillsRouter.post('/drills/duplicate-job', async (req, res, next) => {
  try {
    const organizationId = req.tenant!.organizationId;
    const { idempotencyKey } = z
      .object({ idempotencyKey: z.string().min(4).default(`drill-dup-${Date.now()}`) })
      .parse(req.body ?? {});

    const attempts = [];
    for (let i = 1; i <= 3; i++) {
      const result = await notificationsService.dispatchIdempotentNotification({
        organizationId,
        recipientId: req.user!.id,
        title: 'Incident Drill: Deduplicated Notification',
        message: `Triggered 3 retries for key ${idempotencyKey}; only 1 notification should exist.`,
        entityType: 'DRILL',
        entityId: idempotencyKey,
        idempotencyKey,
        sendEmail: true,
      });
      attempts.push({ attempt: i, created: result.created, deduplicated: result.deduplicated });
    }

    const totalMatching = await prisma.notification.count({
      where: { idempotencyKey },
    });

    res.json({
      idempotencyKey,
      attempts,
      notificationsCreatedInDb: totalMatching,
    });
  } catch (err) {
    next(err);
  }
});
