import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { requireOrgAccess } from '../../middleware/tenant';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { NotFoundError } from '../../lib/errors';

export const exportsRouter = Router({ mergeParams: true });

exportsRouter.use(authenticate, requireOrgAccess());

const createExportSchema = z.object({
  format: z.enum(['csv', 'ndjson']).default('csv'),
});

exportsRouter.get('/exports', async (req, res, next) => {
  try {
    const jobs = await prisma.exportJob.findMany({
      where: { organizationId: req.tenant!.organizationId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    res.json({ items: jobs });
  } catch (err) {
    next(err);
  }
});

exportsRouter.post('/exports', async (req, res, next) => {
  try {
    const { format } = createExportSchema.parse(req.body);
    const organizationId = req.tenant!.organizationId;

    const job = await prisma.exportJob.create({
      data: {
        organizationId,
        requestedById: req.user!.id,
        format,
        status: 'PROCESSING',
        progress: 15,
      },
    });

    // Simulate incremental streaming job completion asynchronously
    setImmediate(async () => {
      try {
        const count = await prisma.activityEvent.count({ where: { organizationId } });
        await prisma.exportJob.update({
          where: { id: job.id },
          data: { progress: 65, totalRows: count },
        });

        await prisma.exportJob.update({
          where: { id: job.id },
          data: {
            status: 'COMPLETED',
            progress: 100,
            totalRows: count,
            downloadUrl: `/api/v1/orgs/${organizationId}/exports/${job.id}/download`,
          },
        });
      } catch (err) {
        await prisma.exportJob.update({
          where: { id: job.id },
          data: {
            status: 'FAILED',
            errorMessage: err instanceof Error ? err.message : 'Export processing failed',
          },
        });
      }
    });

    res.status(202).json({ job });
  } catch (err) {
    next(err);
  }
});

exportsRouter.get('/exports/:jobId', async (req, res, next) => {
  try {
    const job = await prisma.exportJob.findFirst({
      where: { id: req.params.jobId, organizationId: req.tenant!.organizationId },
    });
    if (!job) throw new NotFoundError('Export job not found');
    res.json({ job });
  } catch (err) {
    next(err);
  }
});

exportsRouter.get('/exports/:jobId/download', async (req, res, next) => {
  try {
    const organizationId = req.tenant!.organizationId;
    const job = await prisma.exportJob.findFirst({
      where: { id: req.params.jobId, organizationId },
    });
    if (!job) throw new NotFoundError('Export job not found');

    const events = await prisma.activityEvent.findMany({
      where: { organizationId },
      include: { actor: { select: { email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });

    if (job.format === 'ndjson') {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="worksphere-activity-${job.id}.ndjson"`);
      const body = events
        .map((e) =>
          JSON.stringify({
            id: e.id,
            createdAt: e.createdAt.toISOString(),
            actorEmail: e.actor?.email ?? 'system',
            entityType: e.entityType,
            entityId: e.entityId,
            action: e.action,
            requestId: e.requestId,
          })
        )
        .join('\n');
      return res.send(body);
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="worksphere-activity-${job.id}.csv"`);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = ['id,createdAt,actorEmail,entityType,entityId,action,requestId'];
    for (const e of events) {
      lines.push(
        [
          esc(e.id),
          esc(e.createdAt.toISOString()),
          esc(e.actor?.email ?? 'system'),
          esc(e.entityType),
          esc(e.entityId),
          esc(e.action),
          esc(e.requestId ?? ''),
        ].join(',')
      );
    }
    return res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

exportsRouter.post('/reports/python-productivity', async (req, res, next) => {
  try {
    const organizationId = req.tenant!.organizationId;
    const tasks = await prisma.task.findMany({
      where: { organizationId },
      include: { assignee: { select: { id: true, fullName: true } } },
    });

    const payload = {
      organization_id: organizationId,
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        assignee_name: t.assignee?.fullName ?? 'Unassigned',
        due_date: t.dueDate ? t.dueDate.toISOString() : null,
        estimated_hours: t.estimatedHours,
        updated_at: t.updatedAt.toISOString(),
      })),
    };

    try {
      const resp = await fetch(`${env.ANALYTICS_SERVICE_URL}/v1/reports/productivity`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': env.ANALYTICS_INTERNAL_TOKEN,
        },
        body: JSON.stringify(payload),
      });
      if (resp.ok) {
        const report = await resp.json();
        return res.json({ source: 'python-fastapi', report });
      }
    } catch {
      // Fallback if FastAPI container is not running in standalone dev
    }

    const now = Date.now();
    const overdue = tasks.filter((t) => t.dueDate && t.dueDate.getTime() < now && t.status !== 'DONE').length;
    const done = tasks.filter((t) => t.status === 'DONE').length;
    return res.json({
      source: 'node-fallback',
      report: {
        organization_id: organizationId,
        total_tasks: tasks.length,
        completed_tasks: done,
        overdue_tasks: overdue,
        completion_rate_pct: tasks.length ? Math.round((done / tasks.length) * 1000) / 10 : 0,
      },
    });
  } catch (err) {
    next(err);
  }
});
