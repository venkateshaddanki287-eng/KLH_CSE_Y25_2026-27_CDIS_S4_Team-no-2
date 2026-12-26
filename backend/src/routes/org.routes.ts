import { Router } from 'express';
import type { SqlDatabase } from '../db/types.js';
import { isValidId } from '../lib/id.js';
import { badRequest } from '../lib/errors.js';
import { createOrganizationSchema, updateOrganizationSchema } from '../lib/validation.js';
import { createRequireAuth } from '../middleware/auth.js';
import { createRequireTenant } from '../middleware/tenant.js';
import { orgService } from '../services/org.service.js';

export function createOrgRouter(db: SqlDatabase): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const requireTenant = createRequireTenant(db);

  router.get('/organizations', requireAuth, async (_req, res, next) => {
    try {
      const organizations = await orgService.listActiveForUser(db, res.locals.auth!.userId);
      res.json({ organizations });
    } catch (err) {
      next(err);
    }
  });

  router.get('/organizations/invitations', requireAuth, async (_req, res, next) => {
    try {
      const invitations = await orgService.listInvitationsForUser(db, res.locals.auth!.userId);
      res.json({ invitations });
    } catch (err) {
      next(err);
    }
  });

  router.post('/organizations', requireAuth, async (req, res, next) => {
    try {
      const auth = res.locals.auth!;
      const input = createOrganizationSchema.parse(req.body);
      const payload = await orgService.create(db, auth.sessionId, auth.user, input);
      res.status(201).json(payload);
    } catch (err) {
      next(err);
    }
  });

  router.post('/organizations/:orgId/join', requireAuth, async (req, res, next) => {
    try {
      const auth = res.locals.auth!;
      const orgId = String(req.params.orgId ?? '');
      if (!isValidId(orgId)) throw badRequest('Invalid organization id.');
      const payload = await orgService.join(db, auth.sessionId, auth.user, orgId);
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  router.get('/organizations/:orgId', requireAuth, requireTenant, (_req, res) => {
    res.json({ organization: res.locals.tenant!.organization });
  });

  router.patch('/organizations/:orgId', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const input = updateOrganizationSchema.parse(req.body);
      const organization = await orgService.update(db, res.locals.tenant!, input);
      res.json({ organization });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
