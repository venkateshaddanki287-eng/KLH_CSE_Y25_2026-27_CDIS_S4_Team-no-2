import type { Request, Response, NextFunction } from 'express';
import type { SqlDatabase } from '../db/types.js';
import { forbidden, notFound, unauthorized } from '../lib/errors.js';
import { isValidId } from '../lib/id.js';
import { membershipsRepo } from '../repositories/memberships.repo.js';
import { orgsRepo } from '../repositories/orgs.repo.js';

export function createRequireTenant(db: SqlDatabase) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const auth = res.locals.auth;
      if (!auth) throw unauthorized();

      const orgIdParam = req.params.orgId;
      const orgId = typeof orgIdParam === 'string' && orgIdParam ? orgIdParam : auth.activeOrganizationId;
      if (!orgId || !isValidId(orgId)) {
        throw forbidden('Select an active organization to continue.', 'NO_ACTIVE_ORG');
      }

      const org = await orgsRepo.findById(db, orgId);
      if (!org) throw notFound('Organization could not be found.');
      if (org.status !== 'active') throw forbidden('This organization is currently suspended.', 'ORG_SUSPENDED');

      const membership = await membershipsRepo.findActiveByOrgAndUser(db, orgId, auth.userId);
      if (!membership) {
        throw forbidden('You do not have access to this organization.', 'ORG_ACCESS_DENIED');
      }

      res.locals.tenant = {
        userId: auth.userId,
        user: auth.user,
        organization: org,
        membership,
        role: membership.role,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
