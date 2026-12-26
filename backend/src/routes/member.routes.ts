import { Router } from 'express';
import type { SqlDatabase } from '../db/types.js';
import { inviteMemberSchema, updateMembershipSchema } from '../lib/validation.js';
import { createRequireAuth } from '../middleware/auth.js';
import { createRequireTenant } from '../middleware/tenant.js';
import { memberService } from '../services/member.service.js';

export function createMemberRouter(db: SqlDatabase): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const requireTenant = createRequireTenant(db);

  router.get('/organizations/:orgId/members', requireAuth, requireTenant, async (_req, res, next) => {
    try {
      const members = await memberService.list(db, res.locals.tenant!);
      res.json({ members });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/organizations/:orgId/members/invite',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        const input = inviteMemberSchema.parse(req.body);
        const member = await memberService.invite(db, res.locals.tenant!, input);
        res.status(201).json(member);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/organizations/:orgId/members/:membershipId',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        const input = updateMembershipSchema.parse(req.body);
        const membership = await memberService.updateRole(
          db,
          res.locals.tenant!,
          String(req.params.membershipId),
          input.role,
        );
        res.json({ membership });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/organizations/:orgId/members/:membershipId',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        const result = await memberService.remove(
          db,
          res.locals.tenant!,
          String(req.params.membershipId),
        );
        res.json({ ok: true, ...result });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
