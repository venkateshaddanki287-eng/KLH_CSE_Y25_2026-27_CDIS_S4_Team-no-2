import { Router } from 'express';
import type { SqlDatabase } from '../db/types.js';
import { createWorkspaceSchema, updateWorkspaceSchema } from '../lib/validation.js';
import { createRequireAuth } from '../middleware/auth.js';
import { createRequireTenant } from '../middleware/tenant.js';
import { workspaceService } from '../services/workspace.service.js';

export function createWorkspaceRouter(db: SqlDatabase): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const requireTenant = createRequireTenant(db);

  router.get('/organizations/:orgId/workspaces', requireAuth, requireTenant, async (_req, res, next) => {
    try {
      const workspaces = await workspaceService.list(db, res.locals.tenant!);
      res.json({ workspaces });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/organizations/:orgId/workspaces/:workspaceId',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        const workspace = await workspaceService.getById(
          db,
          res.locals.tenant!,
          String(req.params.workspaceId),
        );
        res.json({ workspace });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/organizations/:orgId/workspaces', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const input = createWorkspaceSchema.parse(req.body);
      const workspace = await workspaceService.create(db, res.locals.tenant!, input);
      res.status(201).json({ workspace });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/organizations/:orgId/workspaces/:workspaceId',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        const input = updateWorkspaceSchema.parse(req.body);
        const workspace = await workspaceService.update(
          db,
          res.locals.tenant!,
          String(req.params.workspaceId),
          input,
        );
        res.json({ workspace });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/organizations/:orgId/workspaces/:workspaceId',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        await workspaceService.remove(db, res.locals.tenant!, String(req.params.workspaceId));
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
