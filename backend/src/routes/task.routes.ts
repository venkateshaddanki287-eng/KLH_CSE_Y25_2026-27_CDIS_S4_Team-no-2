import { Router } from 'express';
import type { SqlDatabase } from '../db/types.js';
import { isValidTaskStatus } from '../lib/permissions.js';
import { createTaskSchema, moveTaskSchema, updateTaskSchema } from '../lib/validation.js';
import { createRequireAuth } from '../middleware/auth.js';
import { createRequireTenant } from '../middleware/tenant.js';
import { taskService } from '../services/task.service.js';

export function createTaskRouter(db: SqlDatabase): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const requireTenant = createRequireTenant(db);

  router.get('/organizations/:orgId/tasks', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
      const workspaceId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId : undefined;
      const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
      const status = rawStatus && isValidTaskStatus(rawStatus) ? rawStatus : undefined;
      const tasks = await taskService.list(db, res.locals.tenant!, { projectId, workspaceId, status });
      res.json({ tasks });
    } catch (err) {
      next(err);
    }
  });

  router.get('/organizations/:orgId/tasks/:taskId', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const task = await taskService.getById(db, res.locals.tenant!, String(req.params.taskId));
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.post('/organizations/:orgId/tasks', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const input = createTaskSchema.parse(req.body);
      const task = await taskService.create(db, res.locals.tenant!, input);
      res.status(201).json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/organizations/:orgId/tasks/:taskId', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const input = updateTaskSchema.parse(req.body);
      const task = await taskService.updateDetails(
        db,
        res.locals.tenant!,
        String(req.params.taskId),
        input,
      );
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/organizations/:orgId/tasks/:taskId/status',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        const input = moveTaskSchema.parse(req.body);
        const task = await taskService.moveStatus(
          db,
          res.locals.tenant!,
          String(req.params.taskId),
          input.status,
        );
        res.json({ task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/organizations/:orgId/tasks/:taskId', requireAuth, requireTenant, async (req, res, next) => {
    try {
      await taskService.remove(db, res.locals.tenant!, String(req.params.taskId));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
