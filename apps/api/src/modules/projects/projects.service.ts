import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ConflictError, NotFoundError } from '../../lib/errors';
import { redisCache } from '../../lib/redis';

export const createProjectSchema = z.object({
  key: z
    .string()
    .min(2)
    .max(12)
    .regex(/^[A-Z0-9-]+$/, 'Project key must contain uppercase letters, numbers, or hyphens'),
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional(),
  teamId: z.string().uuid().optional(),
  status: z.enum(['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED']).default('ACTIVE'),
  targetDate: z.string().datetime().optional(),
});

export const updateProjectSchema = createProjectSchema.partial();

export const createMilestoneSchema = z.object({
  title: z.string().min(2).max(120),
  description: z.string().max(600).optional(),
  dueDate: z.string().datetime().optional(),
});

export const projectsService = {
  async list(organizationId: string, page = 1, pageSize = 20, status?: string) {
    const skip = (page - 1) * pageSize;
    const where = {
      organizationId,
      ...(status ? { status: status as never } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.project.findMany({
        where,
        include: {
          team: { select: { id: true, name: true } },
          _count: { select: { tasks: true, milestones: true } },
        },
        orderBy: { updatedAt: 'desc' },
        skip,
        take: pageSize,
      }),
      prisma.project.count({ where }),
    ]);

    return {
      items,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  },

  async getById(organizationId: string, projectId: string) {
    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId },
      include: {
        team: true,
        milestones: { orderBy: { dueDate: 'asc' } },
        _count: { select: { tasks: true } },
      },
    });
    if (!project) throw new NotFoundError('Project not found');
    return project;
  },

  async create(organizationId: string, input: z.infer<typeof createProjectSchema>, actorId: string, requestId?: string) {
    const existing = await prisma.project.findUnique({
      where: { organizationId_key: { organizationId, key: input.key } },
    });
    if (existing) throw new ConflictError(`Project key ${input.key} already exists`);

    const created = await prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: {
          organizationId,
          key: input.key,
          name: input.name,
          description: input.description,
          teamId: input.teamId,
          status: input.status,
          targetDate: input.targetDate ? new Date(input.targetDate) : undefined,
        },
      });
      await tx.activityEvent.create({
        data: {
          organizationId,
          actorId,
          entityType: 'PROJECT',
          entityId: project.id,
          action: 'PROJECT_CREATED',
          newState: { key: project.key, name: project.name, status: project.status },
          requestId,
        },
      });
      return project;
    });

    await redisCache.del(`analytics:${organizationId}`).catch(() => undefined);
    return created;
  },

  async update(
    organizationId: string,
    projectId: string,
    input: z.infer<typeof updateProjectSchema>,
    actorId: string,
    requestId?: string
  ) {
    const existing = await prisma.project.findFirst({ where: { id: projectId, organizationId } });
    if (!existing) throw new NotFoundError('Project not found');

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.project.update({
        where: { id: projectId },
        data: {
          ...input,
          targetDate: input.targetDate ? new Date(input.targetDate) : undefined,
        },
      });
      await tx.activityEvent.create({
        data: {
          organizationId,
          actorId,
          entityType: 'PROJECT',
          entityId: p.id,
          action: 'PROJECT_UPDATED',
          previousState: { name: existing.name, status: existing.status },
          newState: { name: p.name, status: p.status },
          requestId,
        },
      });
      return p;
    });

    await redisCache.del(`analytics:${organizationId}`).catch(() => undefined);
    return updated;
  },

  async createMilestone(organizationId: string, projectId: string, input: z.infer<typeof createMilestoneSchema>) {
    const project = await prisma.project.findFirst({ where: { id: projectId, organizationId } });
    if (!project) throw new NotFoundError('Project not found');

    return prisma.milestone.create({
      data: {
        projectId,
        title: input.title,
        description: input.description,
        dueDate: input.dueDate ? new Date(input.dueDate) : undefined,
      },
    });
  },

  async toggleMilestone(organizationId: string, projectId: string, milestoneId: string, completed: boolean) {
    const project = await prisma.project.findFirst({ where: { id: projectId, organizationId } });
    if (!project) throw new NotFoundError('Project not found');

    const milestone = await prisma.milestone.findFirst({ where: { id: milestoneId, projectId } });
    if (!milestone) throw new NotFoundError('Milestone not found');

    return prisma.milestone.update({
      where: { id: milestoneId },
      data: { completed },
    });
  },

  async getAnalytics(organizationId: string) {
    const cacheKey = `analytics:${organizationId}`;
    try {
      const cached = await redisCache.get(cacheKey);
      if (cached) {
        return { ...JSON.parse(cached), cacheHit: true };
      }
    } catch {
      // Redis outage: gracefully compute from PostgreSQL
    }

    const tasks = await prisma.task.findMany({
      where: { organizationId },
      include: {
        assignee: { select: { id: true, fullName: true } },
        project: { select: { id: true, name: true, key: true } },
      },
    });

    const now = Date.now();
    const byStatus = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
    const byPriority = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 };
    const workloadMap = new Map<string, { name: string; total: number; done: number; overdue: number; hours: number }>();

    let overdueCount = 0;
    for (const t of tasks) {
      byStatus[t.status] += 1;
      byPriority[t.priority] += 1;
      const isOverdue = Boolean(t.dueDate && t.dueDate.getTime() < now && t.status !== 'DONE');
      if (isOverdue) overdueCount += 1;

      const assigneeName = t.assignee?.fullName ?? 'Unassigned';
      const assigneeKey = t.assignee?.id ?? 'unassigned';
      const current = workloadMap.get(assigneeKey) ?? {
        name: assigneeName,
        total: 0,
        done: 0,
        overdue: 0,
        hours: 0,
      };
      current.total += 1;
      if (t.status === 'DONE') current.done += 1;
      if (isOverdue) current.overdue += 1;
      current.hours += t.estimatedHours;
      workloadMap.set(assigneeKey, current);
    }

    const totalTasks = tasks.length;
    const completionRate = totalTasks > 0 ? Math.round((byStatus.DONE / totalTasks) * 100) : 0;

    // Synthetic 7-day burn-down trend derived from current tasks
    const remaining = totalTasks - byStatus.DONE;
    const burndown = Array.from({ length: 7 }, (_, i) => {
      const dayOffset = 6 - i;
      const d = new Date(now - dayOffset * 86400000).toISOString().slice(0, 10);
      return {
        date: d,
        ideal: Math.max(0, Math.round(totalTasks - (totalTasks * (i + 1)) / 7)),
        actual: Math.max(remaining, Math.round(remaining + dayOffset * 0.6)),
      };
    });

    const summary = {
      totalTasks,
      overdueCount,
      completionRate,
      byStatus,
      byPriority,
      workload: Array.from(workloadMap.values()),
      burndown,
      cacheHit: false,
    };

    await redisCache.set(cacheKey, JSON.stringify(summary), 30).catch(() => undefined);
    return summary;
  },
};
