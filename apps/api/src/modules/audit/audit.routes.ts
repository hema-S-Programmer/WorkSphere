import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireOrgAccess } from '../../middleware/tenant';
import { prisma } from '../../lib/prisma';

export const auditRouter = Router({ mergeParams: true });

auditRouter.use(authenticate, requireOrgAccess());

auditRouter.get('/audit-logs', async (req, res, next) => {
  try {
    const organizationId = req.tenant!.organizationId;
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.pageSize ?? '25'), 10) || 25));
    const entityType = typeof req.query.entityType === 'string' && req.query.entityType ? req.query.entityType : undefined;
    const action = typeof req.query.action === 'string' && req.query.action ? req.query.action : undefined;

    const where = {
      organizationId,
      ...(entityType ? { entityType } : {}),
      ...(action ? { action } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.activityEvent.findMany({
        where,
        include: {
          actor: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.activityEvent.count({ where }),
    ]);

    res.json({
      items,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    });
  } catch (err) {
    next(err);
  }
});

auditRouter.get('/audit-logs/export.csv', async (req, res, next) => {
  try {
    const organizationId = req.tenant!.organizationId;
    const events = await prisma.activityEvent.findMany({
      where: { organizationId },
      include: { actor: { select: { email: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit-${organizationId}.csv"`);

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = ['id,createdAt,actorEmail,entityType,entityId,action,requestId,previousState,newState'];
    for (const ev of events) {
      lines.push(
        [
          esc(ev.id),
          esc(ev.createdAt.toISOString()),
          esc(ev.actor?.email ?? 'system'),
          esc(ev.entityType),
          esc(ev.entityId),
          esc(ev.action),
          esc(ev.requestId ?? ''),
          esc(ev.previousState ? JSON.stringify(ev.previousState) : ''),
          esc(ev.newState ? JSON.stringify(ev.newState) : ''),
        ].join(',')
      );
    }
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});
