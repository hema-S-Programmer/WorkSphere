import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { UnauthorizedError } from '../../lib/errors';

export const webhooksRouter = Router();

const webhookBodySchema = z.object({
  organizationId: z.string().uuid(),
  source: z.string().min(1).max(60),
  eventType: z.string().min(1).max(80),
  deliveryId: z.string().min(4).max(120),
  payload: z.record(z.unknown()),
});

webhooksRouter.post('/inbound', async (req, res, next) => {
  try {
    const sig = req.header('x-worksphere-signature');
    const rawBody = JSON.stringify(req.body);
    const expectedSig = crypto
      .createHmac('sha256', env.WEBHOOK_SIGNING_SECRET)
      .update(rawBody)
      .digest('hex');

    if (!sig || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      throw new UnauthorizedError('Invalid webhook HMAC signature');
    }

    const input = webhookBodySchema.parse(req.body);

    const existing = await prisma.webhookEvent.findUnique({
      where: { deliveryId: input.deliveryId },
    });
    if (existing) {
      return res.json({ status: 'DEDUPLICATED', deliveryId: input.deliveryId });
    }

    const created = await prisma.webhookEvent.create({
      data: {
        organizationId: input.organizationId,
        source: input.source,
        eventType: input.eventType,
        deliveryId: input.deliveryId,
        payload: input.payload as never,
      },
    });

    return res.status(201).json({ status: 'PROCESSED', webhookEventId: created.id });
  } catch (err) {
    next(err);
  }
});
