import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { requireOrgAccess } from '../../middleware/tenant';
import {
  createMilestoneSchema,
  createProjectSchema,
  projectsService,
  updateProjectSchema,
} from './projects.service';

export const projectsRouter = Router({ mergeParams: true });

projectsRouter.use(authenticate, requireOrgAccess());

projectsRouter.get('/analytics', async (req, res, next) => {
  try {
    const data = await projectsService.getAnalytics(req.tenant!.organizationId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

projectsRouter.get('/projects', async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(String(req.query.pageSize ?? '20'), 10) || 20));
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const result = await projectsService.list(req.tenant!.organizationId, page, pageSize, status);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

projectsRouter.get('/projects/:projectId', async (req, res, next) => {
  try {
    const project = await projectsService.getById(
      req.tenant!.organizationId,
      req.params.projectId
    );
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

projectsRouter.post(
  '/projects',
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (req, res, next) => {
    try {
      const input = createProjectSchema.parse(req.body);
      const project = await projectsService.create(
        req.tenant!.organizationId,
        input,
        req.user!.id,
        req.requestId
      );
      res.status(201).json({ project });
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.patch(
  '/projects/:projectId',
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (req, res, next) => {
    try {
      const input = updateProjectSchema.parse(req.body);
      const project = await projectsService.update(
        req.tenant!.organizationId,
        (req.params.projectId as string),
        input,
        req.user!.id,
        req.requestId
      );
      res.json({ project });
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.post(
  '/projects/:projectId/milestones',
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (req, res, next) => {
    try {
      const input = createMilestoneSchema.parse(req.body);
      const milestone = await projectsService.createMilestone(
        req.tenant!.organizationId,
        (req.params.projectId as string),
        input
      );
      res.status(201).json({ milestone });
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.patch(
  '/projects/:projectId/milestones/:milestoneId',
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (req, res, next) => {
    try {
      const { completed } = z.object({ completed: z.boolean() }).parse(req.body);
      const milestone = await projectsService.toggleMilestone(
        req.tenant!.organizationId,
        (req.params.projectId as string),
        (req.params.milestoneId as string),
        completed
      );
      res.json({ milestone });
    } catch (err) {
      next(err);
    }
  }
);


