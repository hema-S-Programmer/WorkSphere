import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireOrgAccess } from '../../middleware/tenant';
import {
  createTeamSchema,
  inviteSchema,
  organizationsService,
  updateRoleSchema,
} from './organizations.service';
import { z } from 'zod';

export const organizationsRouter = Router({ mergeParams: true });

organizationsRouter.post('/invitations/accept', authenticate, async (req, res, next) => {
  try {
    const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
    const membership = await organizationsService.acceptInvitation(
      token,
      req.user!.id,
      req.user!.email
    );
    res.json({ membership });
  } catch (err) {
    next(err);
  }
});

organizationsRouter.get('/orgs/:orgId', authenticate, requireOrgAccess(), async (req, res, next) => {
  try {
    const org = await organizationsService.getOrganization(req.tenant!.organizationId);
    res.json({ organization: org, role: req.tenant!.role });
  } catch (err) {
    next(err);
  }
});

organizationsRouter.get(
  '/orgs/:orgId/members',
  authenticate,
  requireOrgAccess(),
  async (req, res, next) => {
    try {
      const items = await organizationsService.listMembers(req.tenant!.organizationId);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.patch(
  '/orgs/:orgId/members/:userId/role',
  authenticate,
  requireOrgAccess(['ORG_OWNER']),
  async (req, res, next) => {
    try {
      const { role } = updateRoleSchema.parse(req.body);
      const updated = await organizationsService.updateMemberRole(
        req.tenant!.organizationId,
        (req.params.userId as string),
        role,
        req.user!.id,
        req.requestId
      );
      res.json({ membership: updated });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.get(
  '/orgs/:orgId/invitations',
  authenticate,
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (req, res, next) => {
    try {
      const items = await organizationsService.listInvitations(req.tenant!.organizationId);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.post(
  '/orgs/:orgId/invitations',
  authenticate,
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (req, res, next) => {
    try {
      const input = inviteSchema.parse(req.body);
      const invitation = await organizationsService.createInvitation(
        req.tenant!.organizationId,
        input,
        req.user!.id,
        req.requestId
      );
      res.status(201).json({ invitation });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.get(
  '/orgs/:orgId/teams',
  authenticate,
  requireOrgAccess(),
  async (req, res, next) => {
    try {
      const items = await organizationsService.listTeams(req.tenant!.organizationId);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.post(
  '/orgs/:orgId/teams',
  authenticate,
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (req, res, next) => {
    try {
      const input = createTeamSchema.parse(req.body);
      const team = await organizationsService.createTeam(
        req.tenant!.organizationId,
        input,
        req.user!.id,
        req.requestId
      );
      res.status(201).json({ team });
    } catch (err) {
      next(err);
    }
  }
);

organizationsRouter.post(
  '/orgs/:orgId/teams/:teamId/members',
  authenticate,
  requireOrgAccess(['ORG_OWNER', 'PROJECT_MANAGER']),
  async (req, res, next) => {
    try {
      const { userId } = z.object({ userId: z.string().min(1) }).parse(req.body);
      const member = await organizationsService.addTeamMember(
        req.tenant!.organizationId,
        (req.params.teamId as string),
        userId
      );
      res.status(201).json({ member });
    } catch (err) {
      next(err);
    }
  }
);



