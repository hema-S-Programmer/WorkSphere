import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { authenticate } from '../../middleware/auth';
import { requireOrgAccess } from '../../middleware/tenant';
import { notificationsService } from './notifications.service';
import { sseBroadcaster } from '../../lib/sse';

export const notificationsRouter = Router({ mergeParams: true });

notificationsRouter.use(authenticate, requireOrgAccess());

notificationsRouter.get('/stream', (req, res) => {
  const organizationId = req.tenant!.organizationId;
  const userId = req.user!.id;
  const clientId = uuidv4();

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ clientId, organizationId })}\n\n`);
  sseBroadcaster.addClient({ id: clientId, organizationId, userId, res });

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseBroadcaster.removeClient(clientId);
  });
});

notificationsRouter.get('/notifications', async (req, res, next) => {
  try {
    const items = await notificationsService.listForUser(
      req.tenant!.organizationId,
      req.user!.id
    );
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/notifications/:id/read', async (req, res, next) => {
  try {
    await notificationsService.markRead(
      req.tenant!.organizationId,
      req.user!.id,
      req.params.id
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/notifications/read-all', async (req, res, next) => {
  try {
    await notificationsService.markAllRead(req.tenant!.organizationId, req.user!.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
