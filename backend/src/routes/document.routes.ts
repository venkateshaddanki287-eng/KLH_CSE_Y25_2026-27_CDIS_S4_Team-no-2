import { Router } from 'express';
import type { SqlDatabase } from '../db/types.js';
import { createDocumentSchema } from '../lib/validation.js';
import { createRequireAuth } from '../middleware/auth.js';
import { createRequireTenant } from '../middleware/tenant.js';
import { documentService } from '../services/document.service.js';

export function createDocumentRouter(db: SqlDatabase): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const requireTenant = createRequireTenant(db);

  router.get('/organizations/:orgId/documents', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const documents = await documentService.list(db, res.locals.tenant!, {
        workspaceId: typeof req.query.workspaceId === 'string' ? req.query.workspaceId : undefined,
        projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
        taskId: typeof req.query.taskId === 'string' ? req.query.taskId : undefined,
      });
      res.json({ documents });
    } catch (err) {
      next(err);
    }
  });

  router.post('/organizations/:orgId/documents', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const input = createDocumentSchema.parse(req.body);
      const result = await documentService.initiateUpload(db, res.locals.tenant!, input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/organizations/:orgId/documents/:docId/download-url',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        const result = await documentService.getDownloadUrl(
          db,
          res.locals.tenant!,
          String(req.params.docId),
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/organizations/:orgId/documents/:docId',
    requireAuth,
    requireTenant,
    async (req, res, next) => {
      try {
        await documentService.remove(db, res.locals.tenant!, String(req.params.docId));
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
