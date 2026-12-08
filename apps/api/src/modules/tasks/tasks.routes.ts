import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { requireOrgAccess } from '../../middleware/tenant';
import {
  createCommentSchema,
  createSubtaskSchema,
  createTaskSchema,
  tasksService,
  updateTaskSchema,
} from './tasks.service';
import { ValidationError } from '../../lib/errors';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB limit
});

export const tasksRouter = Router({ mergeParams: true });

tasksRouter.use(authenticate, requireOrgAccess());

tasksRouter.get('/tasks', async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.pageSize ?? '50'), 10) || 50));
    const result = await tasksService.list(req.tenant!.organizationId, {
      projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      assigneeId: typeof req.query.assigneeId === 'string' ? req.query.assigneeId : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      page,
      pageSize,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

tasksRouter.get('/tasks/:taskId', async (req, res, next) => {
  try {
    const detail = await tasksService.getById(req.tenant!.organizationId, req.params.taskId);
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

tasksRouter.post('/tasks', async (req, res, next) => {
  try {
    const input = createTaskSchema.parse(req.body);
    const task = await tasksService.create(
      req.tenant!.organizationId,
      input,
      req.user!.id,
      req.requestId
    );
    res.status(201).json({ task });
  } catch (err) {
    next(err);
  }
});

tasksRouter.patch('/tasks/:taskId', async (req, res, next) => {
  try {
    const ifMatch = req.header('if-match');
    const bodyWithVersion =
      req.body?.expectedVersion !== undefined
        ? req.body
        : ifMatch
          ? { ...req.body, expectedVersion: parseInt(ifMatch.replace(/"/g, ''), 10) }
          : req.body;

    const input = updateTaskSchema.parse(bodyWithVersion);
    const task = await tasksService.update(
      req.tenant!.organizationId,
      (req.params.taskId as string),
      input,
      req.user!.id,
      req.requestId
    );
    res.json({ task });
  } catch (err) {
    next(err);
  }
});

tasksRouter.delete(
  '/tasks/:taskId',
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (req, res, next) => {
    try {
      const result = await tasksService.remove(
        req.tenant!.organizationId,
        (req.params.taskId as string),
        req.user!.id,
        req.requestId
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

tasksRouter.post('/tasks/:taskId/subtasks', async (req, res, next) => {
  try {
    const { title } = createSubtaskSchema.parse(req.body);
    const subtask = await tasksService.addSubtask(
      req.tenant!.organizationId,
      (req.params.taskId as string),
      title
    );
    res.status(201).json({ subtask });
  } catch (err) {
    next(err);
  }
});

tasksRouter.patch('/tasks/:taskId/subtasks/:subtaskId', async (req, res, next) => {
  try {
    const { completed } = z.object({ completed: z.boolean() }).parse(req.body);
    const subtask = await tasksService.toggleSubtask(
      req.tenant!.organizationId,
      (req.params.taskId as string),
      req.params.subtaskId,
      completed
    );
    res.json({ subtask });
  } catch (err) {
    next(err);
  }
});

tasksRouter.post('/tasks/:taskId/comments', async (req, res, next) => {
  try {
    const { body } = createCommentSchema.parse(req.body);
    const comment = await tasksService.addComment(
      req.tenant!.organizationId,
      (req.params.taskId as string),
      req.user!.id,
      body,
      req.requestId
    );
    res.status(201).json({ comment });
  } catch (err) {
    next(err);
  }
});

tasksRouter.post('/tasks/:taskId/attachments', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      throw new ValidationError('No file uploaded');
    }
    const attachment = await tasksService.saveAttachment(
      req.tenant!.organizationId,
      (req.params.taskId as string),
      req.user!.id,
      req.file
    );
    res.status(201).json({ attachment });
  } catch (err) {
    next(err);
  }
});

tasksRouter.get('/attachments/:attachmentId/download', async (req, res, next) => {
  try {
    const { attachment, fullPath } = await tasksService.getAttachment(
      req.tenant!.organizationId,
      req.params.attachmentId
    );
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${attachment.fileName}"`);
    res.sendFile(fullPath);
  } catch (err) {
    next(err);
  }
});

