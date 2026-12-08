import crypto from 'crypto';
import { OrgRole } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors';

export const inviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(['ORG_OWNER', 'PROJECT_MANAGER', 'MEMBER']).default('MEMBER'),
});

export const updateRoleSchema = z.object({
  role: z.enum(['ORG_OWNER', 'PROJECT_MANAGER', 'MEMBER']),
});

export const createTeamSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(400).optional(),
});

export const organizationsService = {
  async getOrganization(organizationId: string) {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      include: {
        _count: {
          select: { memberships: true, projects: true, tasks: true, teams: true },
        },
      },
    });
    if (!org) throw new NotFoundError('Organization not found');
    return org;
  },

  async listMembers(organizationId: string) {
    const memberships = await prisma.membership.findMany({
      where: { organizationId },
      include: {
        user: {
          select: { id: true, email: true, fullName: true, avatarColor: true, isActive: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((m) => ({
      membershipId: m.id,
      userId: m.user.id,
      email: m.user.email,
      fullName: m.user.fullName,
      avatarColor: m.user.avatarColor,
      role: m.role,
      joinedAt: m.createdAt,
    }));
  },

  async updateMemberRole(organizationId: string, targetUserId: string, role: OrgRole, actorId: string, requestId?: string) {
    const membership = await prisma.membership.findUnique({
      where: { organizationId_userId: { organizationId, userId: targetUserId } },
    });
    if (!membership) throw new NotFoundError('Member not found in organization');

    if (membership.role === 'ORG_OWNER' && role !== 'ORG_OWNER') {
      const ownerCount = await prisma.membership.count({
        where: { organizationId, role: 'ORG_OWNER' },
      });
      if (ownerCount <= 1) {
        throw new ValidationError('Organization must retain at least one ORG_OWNER');
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const m = await tx.membership.update({
        where: { id: membership.id },
        data: { role },
      });
      await tx.activityEvent.create({
        data: {
          organizationId,
          actorId,
          entityType: 'MEMBERSHIP',
          entityId: m.id,
          action: 'ROLE_UPDATED',
          previousState: { role: membership.role },
          newState: { role },
          requestId,
        },
      });
      return m;
    });

    return updated;
  },

  async createInvitation(organizationId: string, input: z.infer<typeof inviteSchema>, invitedById: string, requestId?: string) {
    const email = input.email.toLowerCase().trim();
    const existingMember = await prisma.membership.findFirst({
      where: { organizationId, user: { email } },
    });
    if (existingMember) {
      throw new ConflictError('User is already a member of this organization');
    }

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 86400 * 1000);

    const invitation = await prisma.$transaction(async (tx) => {
      const inv = await tx.invitation.create({
        data: {
          organizationId,
          email,
          role: input.role,
          token,
          invitedById,
          expiresAt,
        },
      });
      await tx.activityEvent.create({
        data: {
          organizationId,
          actorId: invitedById,
          entityType: 'INVITATION',
          entityId: inv.id,
          action: 'INVITATION_SENT',
          newState: { email, role: input.role },
          requestId,
        },
      });
      return inv;
    });

    return invitation;
  },

  async listInvitations(organizationId: string) {
    return prisma.invitation.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
  },

  async acceptInvitation(token: string, userId: string, userEmail: string) {
    const invitation = await prisma.invitation.findUnique({ where: { token } });
    if (!invitation || invitation.status !== 'PENDING') {
      throw new NotFoundError('Invitation is invalid or no longer pending');
    }
    if (invitation.expiresAt.getTime() < Date.now()) {
      throw new ValidationError('Invitation has expired');
    }
    if (invitation.email.toLowerCase() !== userEmail.toLowerCase()) {
      throw new ValidationError('Invitation email does not match signed-in account');
    }

    return prisma.$transaction(async (tx) => {
      const membership = await tx.membership.upsert({
        where: {
          organizationId_userId: {
            organizationId: invitation.organizationId,
            userId,
          },
        },
        update: { role: invitation.role },
        create: {
          organizationId: invitation.organizationId,
          userId,
          role: invitation.role,
        },
      });
      await tx.invitation.update({
        where: { id: invitation.id },
        data: { status: 'ACCEPTED' },
      });
      return membership;
    });
  },

  async listTeams(organizationId: string) {
    return prisma.team.findMany({
      where: { organizationId },
      include: {
        members: {
          include: {
            user: { select: { id: true, fullName: true, email: true, avatarColor: true } },
          },
        },
      },
      orderBy: { name: 'asc' },
    });
  },

  async createTeam(organizationId: string, input: z.infer<typeof createTeamSchema>, actorId: string, requestId?: string) {
    const existing = await prisma.team.findUnique({
      where: { organizationId_name: { organizationId, name: input.name.trim() } },
    });
    if (existing) throw new ConflictError('A team with this name already exists');

    return prisma.$transaction(async (tx) => {
      const team = await tx.team.create({
        data: {
          organizationId,
          name: input.name.trim(),
          description: input.description,
        },
      });
      await tx.activityEvent.create({
        data: {
          organizationId,
          actorId,
          entityType: 'TEAM',
          entityId: team.id,
          action: 'TEAM_CREATED',
          newState: { name: team.name },
          requestId,
        },
      });
      return team;
    });
  },

  async addTeamMember(organizationId: string, teamId: string, userId: string) {
    const team = await prisma.team.findFirst({ where: { id: teamId, organizationId } });
    if (!team) throw new NotFoundError('Team not found in organization');
    const membership = await prisma.membership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
    });
    if (!membership) throw new ValidationError('User must belong to organization before joining a team');

    return prisma.teamMember.upsert({
      where: { teamId_userId: { teamId, userId } },
      update: {},
      create: { teamId, userId },
    });
  },
};
