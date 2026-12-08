import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { ConflictError, UnauthorizedError, ValidationError } from '../../lib/errors';

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(100),
  organizationName: z.string().min(2).max(100),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function signAccessToken(user: {
  id: string;
  email: string;
  fullName: string;
  platformRole: 'PLATFORM_ADMIN' | 'USER';
}) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      fullName: user.fullName,
      platformRole: user.platformRole,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
  );
}

async function issueTokenPair(
  user: {
    id: string;
    email: string;
    fullName: string;
    platformRole: 'PLATFORM_ADMIN' | 'USER';
  },
  meta?: { userAgent?: string; ipAddress?: string; familyId?: string }
) {
  const accessToken = signAccessToken(user);
  const rawRefresh = `${uuidv4()}.${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = hashToken(rawRefresh);
  const familyId = meta?.familyId ?? uuidv4();
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86400 * 1000);

  const created = await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash,
      familyId,
      expiresAt,
      userAgent: meta?.userAgent,
      ipAddress: meta?.ipAddress,
    },
  });

  return { accessToken, refreshToken: rawRefresh, tokenId: created.id, expiresAt };
}

export const authService = {
  async register(input: z.infer<typeof registerSchema>, meta?: { userAgent?: string; ipAddress?: string }) {
    const email = input.email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const slugBase = input.organizationName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const slug = `${slugBase || 'org'}-${crypto.randomBytes(3).toString('hex')}`;

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          fullName: input.fullName.trim(),
        },
      });
      const org = await tx.organization.create({
        data: {
          name: input.organizationName.trim(),
          slug,
        },
      });
      const membership = await tx.membership.create({
        data: {
          organizationId: org.id,
          userId: user.id,
          role: 'ORG_OWNER',
        },
      });
      return { user, org, membership };
    });

    const tokens = await issueTokenPair(result.user, meta);
    return {
      user: {
        id: result.user.id,
        email: result.user.email,
        fullName: result.user.fullName,
        platformRole: result.user.platformRole,
        avatarColor: result.user.avatarColor,
      },
      memberships: [
        {
          organizationId: result.org.id,
          organizationName: result.org.name,
          organizationSlug: result.org.slug,
          role: result.membership.role,
        },
      ],
      ...tokens,
    };
  },

  async login(input: z.infer<typeof loginSchema>, meta?: { userAgent?: string; ipAddress?: string }) {
    const email = input.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          include: { organization: true },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const tokens = await issueTokenPair(user, meta);
    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        platformRole: user.platformRole,
        avatarColor: user.avatarColor,
      },
      memberships: user.memberships.map((m) => ({
        organizationId: m.organizationId,
        organizationName: m.organization.name,
        organizationSlug: m.organization.slug,
        role: m.role,
      })),
      ...tokens,
    };
  },

  async refresh(rawRefresh: string, meta?: { userAgent?: string; ipAddress?: string }) {
    const tokenHash = hashToken(rawRefresh);
    const existing = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing) {
      throw new UnauthorizedError('Invalid refresh token');
    }

    // Reuse detection: if token was already revoked, revoke entire family!
    if (existing.revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedError('Refresh token reuse detected; session family revoked');
    }

    if (existing.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedError('Refresh token expired');
    }

    const nextTokens = await issueTokenPair(existing.user, {
      ...meta,
      familyId: existing.familyId,
    });

    await prisma.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        replacedByTokenId: nextTokens.tokenId,
      },
    });

    return nextTokens;
  },

  async logout(rawRefresh: string) {
    if (!rawRefresh) {
      throw new ValidationError('refreshToken is required');
    }
    const tokenHash = hashToken(rawRefresh);
    await prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revoked: true };
  },

  async me(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          include: { organization: true },
        },
      },
    });
    if (!user) throw new UnauthorizedError('User not found');

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      platformRole: user.platformRole,
      avatarColor: user.avatarColor,
      memberships: user.memberships.map((m) => ({
        organizationId: m.organizationId,
        organizationName: m.organization.name,
        organizationSlug: m.organization.slug,
        role: m.role,
      })),
    };
  },
};
