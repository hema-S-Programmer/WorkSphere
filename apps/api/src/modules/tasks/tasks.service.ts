import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors';
import { redisCache } from '../../lib/redis';
import { sseBroadcaster } from '../../lib/sse';
import { notificationsService } from '../notifications/notifications.service';
import { env } from '../../config/env';

export const createTaskSchema = z.object({
  projectId: z.string().min(1),
  milestoneId: z.string().min(1).optional(),
  title: z.string().min(2).max(200),
  description: z.string().max(4000).optional(),
  status: z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']).default('TODO'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  assigneeId: z.string().min(1).nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  estimatedHours: z.number().min(0.5).max(500).default(4),
});

export const updateTaskSchema = z.object({
  expectedVersion: z.number().int().positive(),
  title: z.string().min(2).max(200).optional(),
  description: z.string().max(4000).nullable().optional(),
  status: z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  assigneeId: z.string().min(1).nullable().optional(),
  milestoneId: z.string().uuid().nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  position: z.number().int().min(0).optional(),
  estimatedHours: z.number().min(0.5).max(500).optional(),
});

export const createSubtaskSchema = z.object({
  title: z.string().min(1).max(200),
});

export const createCommentSchema = z.object({
  body: z.string().min(1).max(2000),
});

function pickTaskSnapshot(t: {
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assigneeId: string | null;
  dueDate: Date | null;
  estimatedHours: number;
  version: number;
}) {
  return {
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    assigneeId: t.assigneeId,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    estimatedHours: t.estimatedHours,
    version: t.version,
  };
}

export const tasksService = {
  async list(
    organizationId: string,
    filters: { projectId?: string; status?: string; assigneeId?: string; search?: string; page: number; pageSize: number }
  ) {
    const skip = (filters.page - 1) * filters.pageSize;
    const where: Record<string, unknown> = { organizationId };
    if (filters.projectId) where.projectId = filters.projectId;
    if (filters.status) where.status = filters.status;
    if (filters.assigneeId) where.assigneeId = filters.assigneeId;
    if (filters.search) {
      where.title = { contains: filters.search, mode: 'insensitive' };
    }

    const [items, total] = await Promise.all([
      prisma.task.findMany({
        where,
        include: {
          assignee: { select: { id: true, fullName: true, email: true, avatarColor: true } },
          project: { select: { id: true, key: true, name: true } },
          _count: { select: { subtasks: true, comments: true, attachments: true } },
        },
        orderBy: [{ position: 'asc' }, { updatedAt: 'desc' }],
        skip,
        take: filters.pageSize,
      }),
      prisma.task.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page: filters.page,
        pageSize: filters.pageSize,
        total,
        totalPages: Math.ceil(total / filters.pageSize),
      },
    };
  },

  async getById(organizationId: string, taskId: string) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, organizationId },
      include: {
        project: { select: { id: true, key: true, name: true } },
        milestone: { select: { id: true, title: true } },
        assignee: { select: { id: true, fullName: true, email: true, avatarColor: true } },
        createdBy: { select: { id: true, fullName: true, email: true } },
        subtasks: { orderBy: { createdAt: 'asc' } },
        comments: {
          include: {
            author: { select: { id: true, fullName: true, email: true, avatarColor: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
        attachments: {
          include: {
            uploadedBy: { select: { id: true, fullName: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!task) throw new NotFoundError('Task not found');

    const history = await prisma.activityEvent.findMany({
      where: { organizationId, entityType: 'TASK', entityId: taskId },
      include: { actor: { select: { id: true, fullName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return { task, history };
  },

  async create(
    organizationId: string,
    input: z.infer<typeof createTaskSchema>,
    actorId: string,
    requestId?: string
  ) {
    const project = await prisma.project.findFirst({
      where: { id: input.projectId, organizationId },
    });
    if (!project) throw new NotFoundError('Project not found in organization');

    if (input.assigneeId) {
      const member = await prisma.membership.findUnique({
        where: { organizationId_userId: { organizationId, userId: input.assigneeId } },
      });
      if (!member) throw new ValidationError('Assignee must be a member of the organization');
    }

    const created = await prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          organizationId,
          projectId: input.projectId,
          milestoneId: input.milestoneId,
          title: input.title,
          description: input.description,
          status: input.status,
          priority: input.priority,
          assigneeId: input.assigneeId ?? null,
          createdById: actorId,
          dueDate: input.dueDate ? new Date(input.dueDate) : null,
          estimatedHours: input.estimatedHours,
        },
        include: {
          assignee: { select: { id: true, fullName: true, email: true, avatarColor: true } },
          project: { select: { id: true, key: true, name: true } },
        },
      });

      await tx.activityEvent.create({
        data: {
          organizationId,
          actorId,
          entityType: 'TASK',
          entityId: task.id,
          action: 'TASK_CREATED',
          newState: pickTaskSnapshot(task),
          requestId,
        },
      });

      return task;
    });

    await redisCache.del(`analytics:${organizationId}`).catch(() => undefined);
    sseBroadcaster.publishToOrg(organizationId, 'task.created', created);

    if (created.assigneeId && created.assigneeId !== actorId) {
      await notificationsService.dispatchIdempotentNotification({
        organizationId,
        recipientId: created.assigneeId,
        title: `Assigned: ${created.title}`,
        message: `You were assigned to task "${created.title}" in ${created.project.key}.`,
        entityType: 'TASK',
        entityId: created.id,
        idempotencyKey: `task:${created.id}:created:assignee:${created.assigneeId}`,
        sendEmail: true,
      });
    }

    return created;
  },

  async update(
    organizationId: string,
    taskId: string,
    input: z.infer<typeof updateTaskSchema>,
    actorId: string,
    requestId?: string
  ) {
    if (input.assigneeId) {
      const member = await prisma.membership.findUnique({
        where: { organizationId_userId: { organizationId, userId: input.assigneeId } },
      });
      if (!member) throw new ValidationError('Assignee must be a member of the organization');
    }

    const outcome = await prisma.$transaction(async (tx) => {
      const before = await tx.task.findFirst({
        where: { id: taskId, organizationId },
      });
      if (!before) {
        return { kind: 'NOT_FOUND' as const };
      }

      if (before.version !== input.expectedVersion) {
        return { kind: 'CONFLICT' as const, current: before };
      }

      const updateData: Record<string, unknown> = {
        version: { increment: 1 },
      };
      if (input.title !== undefined) updateData.title = input.title;
      if (input.description !== undefined) updateData.description = input.description;
      if (input.status !== undefined) updateData.status = input.status;
      if (input.priority !== undefined) updateData.priority = input.priority;
      if (input.assigneeId !== undefined) updateData.assigneeId = input.assigneeId;
      if (input.milestoneId !== undefined) updateData.milestoneId = input.milestoneId;
      if (input.position !== undefined) updateData.position = input.position;
      if (input.estimatedHours !== undefined) updateData.estimatedHours = input.estimatedHours;
      if (input.dueDate !== undefined) {
        updateData.dueDate = input.dueDate ? new Date(input.dueDate) : null;
      }

      const atomic = await tx.task.updateMany({
        where: {
          id: taskId,
          organizationId,
          version: input.expectedVersion,
        },
        data: updateData,
      });

      if (atomic.count === 0) {
        const latest = await tx.task.findFirst({ where: { id: taskId, organizationId } });
        if (!latest) return { kind: 'NOT_FOUND' as const };
        return { kind: 'CONFLICT' as const, current: latest };
      }

      const after = await tx.task.findFirstOrThrow({
        where: { id: taskId, organizationId },
        include: {
          assignee: { select: { id: true, fullName: true, email: true, avatarColor: true } },
          project: { select: { id: true, key: true, name: true } },
        },
      });

      await tx.activityEvent.create({
        data: {
          organizationId,
          actorId,
          entityType: 'TASK',
          entityId: taskId,
          action: 'TASK_UPDATED',
          previousState: pickTaskSnapshot(before),
          newState: pickTaskSnapshot(after),
          requestId,
        },
      });

      return { kind: 'UPDATED' as const, before, after };
    });

    if (outcome.kind === 'NOT_FOUND') {
      throw new NotFoundError('Task not found');
    }

    if (outcome.kind === 'CONFLICT') {
      const serverSnap = pickTaskSnapshot(outcome.current);
      const conflictingFields: string[] = [];
      if (input.title !== undefined && input.title !== outcome.current.title) conflictingFields.push('title');
      if (input.description !== undefined && input.description !== outcome.current.description)
        conflictingFields.push('description');
      if (input.status !== undefined && input.status !== outcome.current.status) conflictingFields.push('status');
      if (input.priority !== undefined && input.priority !== outcome.current.priority)
        conflictingFields.push('priority');
      if (input.assigneeId !== undefined && input.assigneeId !== outcome.current.assigneeId)
        conflictingFields.push('assigneeId');

      throw new ConflictError(
        `Stale task version: expected v${input.expectedVersion}, but server is at v${outcome.current.version}. Resolve conflict before saving.`,
        {
          expectedVersion: input.expectedVersion,
          actualVersion: outcome.current.version,
          conflictingFields,
          currentTask: serverSnap,
          proposedChanges: {
            title: input.title,
            description: input.description,
            status: input.status,
            priority: input.priority,
            assigneeId: input.assigneeId,
          },
        }
      );
    }

    const { before, after } = outcome;
    await redisCache.del(`analytics:${organizationId}`).catch(() => undefined);
    sseBroadcaster.publishToOrg(organizationId, 'task.updated', after);

    // Notify assignee idempotently on assignment or status change
    if (after.assigneeId && after.assigneeId !== actorId) {
      const reason =
        before.assigneeId !== after.assigneeId
          ? `You were assigned to "${after.title}"`
          : `Task "${after.title}" moved to ${after.status}`;
      await notificationsService.dispatchIdempotentNotification({
        organizationId,
        recipientId: after.assigneeId,
        title: `Task Update (${after.project.key})`,
        message: reason,
        entityType: 'TASK',
        entityId: after.id,
        idempotencyKey: `task:${after.id}:v${after.version}:notify:${after.assigneeId}`,
        sendEmail: true,
      });
    }

    return after;
  },

  async remove(organizationId: string, taskId: string, actorId: string, requestId?: string) {
    const existing = await prisma.task.findFirst({ where: { id: taskId, organizationId } });
    if (!existing) throw new NotFoundError('Task not found');

    await prisma.$transaction(async (tx) => {
      await tx.task.delete({ where: { id: taskId } });
      await tx.activityEvent.create({
        data: {
          organizationId,
          actorId,
          entityType: 'TASK',
          entityId: taskId,
          action: 'TASK_DELETED',
          previousState: pickTaskSnapshot(existing),
          requestId,
        },
      });
    });

    await redisCache.del(`analytics:${organizationId}`).catch(() => undefined);
    sseBroadcaster.publishToOrg(organizationId, 'task.deleted', { id: taskId });
    return { deleted: true };
  },

  async addSubtask(organizationId: string, taskId: string, title: string) {
    const task = await prisma.task.findFirst({ where: { id: taskId, organizationId } });
    if (!task) throw new NotFoundError('Task not found');
    return prisma.subtask.create({ data: { taskId, title } });
  },

  async toggleSubtask(organizationId: string, taskId: string, subtaskId: string, completed: boolean) {
    const task = await prisma.task.findFirst({ where: { id: taskId, organizationId } });
    if (!task) throw new NotFoundError('Task not found');
    const sub = await prisma.subtask.findFirst({ where: { id: subtaskId, taskId } });
    if (!sub) throw new NotFoundError('Subtask not found');
    return prisma.subtask.update({ where: { id: subtaskId }, data: { completed } });
  },

  async addComment(organizationId: string, taskId: string, authorId: string, body: string, requestId?: string) {
    const task = await prisma.task.findFirst({ where: { id: taskId, organizationId } });
    if (!task) throw new NotFoundError('Task not found');

    const comment = await prisma.$transaction(async (tx) => {
      const c = await tx.comment.create({
        data: { organizationId, taskId, authorId, body },
        include: {
          author: { select: { id: true, fullName: true, email: true, avatarColor: true } },
        },
      });
      await tx.activityEvent.create({
        data: {
          organizationId,
          actorId: authorId,
          entityType: 'COMMENT',
          entityId: c.id,
          action: 'COMMENT_ADDED',
          newState: { taskId, preview: body.slice(0, 120) },
          requestId,
        },
      });
      return c;
    });

    sseBroadcaster.publishToOrg(organizationId, 'comment.created', { taskId, comment });
    return comment;
  },

  async saveAttachment(
    organizationId: string,
    taskId: string,
    uploadedById: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer }
  ) {
    const task = await prisma.task.findFirst({ where: { id: taskId, organizationId } });
    if (!task) throw new NotFoundError('Task not found');

    const dir = path.resolve(env.UPLOAD_DIR, organizationId);
    fs.mkdirSync(dir, { recursive: true });
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageKey = `${organizationId}/${uuidv4()}-${safeName}`;
    const fullPath = path.resolve(env.UPLOAD_DIR, storageKey);
    fs.writeFileSync(fullPath, file.buffer);

    return prisma.attachment.create({
      data: {
        organizationId,
        taskId,
        uploadedById,
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        storageKey,
      },
    });
  },

  async getAttachment(organizationId: string, attachmentId: string) {
    const att = await prisma.attachment.findFirst({
      where: { id: attachmentId, organizationId },
    });
    if (!att) throw new NotFoundError('Attachment not found');
    const fullPath = path.resolve(env.UPLOAD_DIR, att.storageKey);
    if (!fs.existsSync(fullPath)) throw new NotFoundError('Attachment file missing on storage');
    return { attachment: att, fullPath };
  },
};

