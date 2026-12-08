import { prisma } from '../../lib/prisma';
import { redisCache } from '../../lib/redis';
import { sseBroadcaster } from '../../lib/sse';
import { metrics } from '../../lib/metrics';
import { logger } from '../../lib/logger';
import { chaos } from '../../lib/chaos';
import { env } from '../../config/env';

export interface NotificationJobPayload {
  organizationId: string;
  recipientId: string;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  idempotencyKey: string;
  sendEmail?: boolean;
}

class NonRetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonRetryableError';
  }
}

async function deliverEmailWithRetry(payload: NotificationJobPayload): Promise<{ delivered: boolean; attempts: number }> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (chaos.getState().simulateEmailFailure) {
        throw new Error('503_SIMULATED_EMAIL_PROVIDER_OUTAGE');
      }
      if (env.NODE_ENV === 'test') {
        return { delivered: true, attempts: attempt };
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1500);
      const resp = await fetch(env.EMAIL_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': payload.idempotencyKey,
        },
        body: JSON.stringify({
          toUserId: payload.recipientId,
          subject: payload.title,
          body: payload.message,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (resp.status >= 400 && resp.status < 500) {
        // Non-retryable 4xx error — never retry invalid client payloads
        throw new NonRetryableError(`Email sink rejected payload with ${resp.status}`);
      }
      if (!resp.ok) {
        throw new Error(`Email sink HTTP ${resp.status}`);
      }
      return { delivered: true, attempts: attempt };
    } catch (err) {
      if (err instanceof NonRetryableError) {
        logger.warn('email_non_retryable_failure', { error: err.message, key: payload.idempotencyKey });
        return { delivered: false, attempts: attempt };
      }
      metrics.recordEmailRetry();
      if (attempt === maxAttempts) {
        logger.warn('email_delivery_exhausted_retries', {
          key: payload.idempotencyKey,
          attempts: attempt,
          error: err instanceof Error ? err.message : String(err),
        });
        return { delivered: false, attempts: attempt };
      }
      await new Promise((r) => setTimeout(r, 50 * Math.pow(2, attempt - 1)));
    }
  }
  return { delivered: false, attempts: maxAttempts };
}

export const notificationsService = {
  /**
   * Idempotent notification dispatch:
   * Layer 1: Redis NX fast deduplication (if Redis is healthy)
   * Layer 2: PostgreSQL unique constraint on Notification.idempotencyKey (guarantees correctness even during Redis outage!)
   */
  async dispatchIdempotentNotification(payload: NotificationJobPayload) {
    const cacheKey = `notif:idem:${payload.idempotencyKey}`;
    try {
      const acquired = await redisCache.setIfNotExists(cacheKey, '1', 3600);
      if (!acquired) {
        metrics.recordNotificationDeduplicated();
        logger.info('notification_deduplicated_redis', { idempotencyKey: payload.idempotencyKey });
        return { created: false, deduplicated: true, layer: 'redis' };
      }
    } catch {
      // Redis outage: gracefully fall through to DB unique key check
    }

    const existing = await prisma.notification.findUnique({
      where: { idempotencyKey: payload.idempotencyKey },
    });
    if (existing) {
      metrics.recordNotificationDeduplicated();
      logger.info('notification_deduplicated_db', { idempotencyKey: payload.idempotencyKey });
      return { created: false, deduplicated: true, layer: 'database', notification: existing };
    }

    try {
      const created = await prisma.notification.create({
        data: {
          organizationId: payload.organizationId,
          recipientId: payload.recipientId,
          title: payload.title,
          message: payload.message,
          entityType: payload.entityType,
          entityId: payload.entityId,
          idempotencyKey: payload.idempotencyKey,
        },
      });

      metrics.recordNotificationSent();
      sseBroadcaster.publishToUser(payload.organizationId, payload.recipientId, 'notification.created', created);

      let emailResult: { delivered: boolean; attempts: number } | undefined;
      if (payload.sendEmail) {
        emailResult = await deliverEmailWithRetry(payload);
      }

      return { created: true, deduplicated: false, notification: created, emailResult };
    } catch (err: unknown) {
      // Handle race condition on unique idempotencyKey
      if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === 'P2002') {
        metrics.recordNotificationDeduplicated();
        return { created: false, deduplicated: true, layer: 'database_unique' };
      }
      throw err;
    }
  },

  async listForUser(organizationId: string, userId: string, limit = 30) {
    return prisma.notification.findMany({
      where: { organizationId, recipientId: userId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 100),
    });
  },

  async markRead(organizationId: string, userId: string, notificationId: string) {
    return prisma.notification.updateMany({
      where: { id: notificationId, organizationId, recipientId: userId },
      data: { readAt: new Date() },
    });
  },

  async markAllRead(organizationId: string, userId: string) {
    return prisma.notification.updateMany({
      where: { organizationId, recipientId: userId, readAt: null },
      data: { readAt: new Date() },
    });
  },
};
