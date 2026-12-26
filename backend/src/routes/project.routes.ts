import { Router } from 'express';
import type { SqlDatabase } from '../db/types.js';
import { createProjectSchema, updateProjectSchema } from '../lib/validation.js';
import { createRequireAuth } from '../middleware/auth.js';
import { createRequireTenant } from '../middleware/tenant.js';
import { projectService } from '../services/project.service.js';

export function createProjectRouter(db: SqlDatabase): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const requireTenant = createRequireTenant(db);

  router.get('/organizations/:orgId/projects', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const workspaceId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId : undefined;
      const projects = await projectService.list(db, res.locals.tenant!, workspaceId);
      res.json({ projects });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/organizations/:orgId/projects/:projectId',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        const project = await projectService.getById(
          db,
          res.locals.tenant!,
          String(req.params.projectId),
        );
        res.json({ project });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/organizations/:orgId/projects', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const input = createProjectSchema.parse(req.body);
      const project = await projectService.create(db, res.locals.tenant!, input);
      res.status(201).json({ project });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/organizations/:orgId/projects/:projectId',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        const input = updateProjectSchema.parse(req.body);
        const project = await projectService.update(
          db,
          res.locals.tenant!,
          String(req.params.projectId),
          input,
        );
        res.json({ project });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/organizations/:orgId/projects/:projectId',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        await projectService.remove(db, res.locals.tenant!, String(req.params.projectId));
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
