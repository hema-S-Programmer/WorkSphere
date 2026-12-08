import { NextFunction, Request, Response } from 'express';
import { OrgRole } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ForbiddenError, UnauthorizedError } from '../lib/errors';
import { chaos } from '../lib/chaos';

export function requireOrgAccess(allowedRoles?: OrgRole[]) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return next(new UnauthorizedError());
      }
      const organizationId = Array.isArray(req.params.orgId) ? req.params.orgId[0] : req.params.orgId;
      if (!organizationId) {
        return next(new ForbiddenError('Organization context is required'));
      }

      await chaos.maybeInjectDbLatency();

      const membership = await prisma.membership.findUnique({
        where: {
          organizationId_userId: {
            organizationId,
            userId: req.user.id,
          },
        },
      });

      if (!membership) {
        return next(
          new ForbiddenError('Cross-tenant access denied: user is not a member of this organization')
        );
      }

      if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(membership.role)) {
        return next(
          new ForbiddenError(`Role ${membership.role} is not permitted for this operation`)
        );
      }

      req.tenant = {
        organizationId,
        role: membership.role,
      };
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

