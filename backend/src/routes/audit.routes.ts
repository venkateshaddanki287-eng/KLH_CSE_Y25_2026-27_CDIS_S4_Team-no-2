import { Router } from 'express';
import type { SqlDatabase } from '../db/types.js';
import { auditQuerySchema } from '../lib/validation.js';
import { createRequireAuth } from '../middleware/auth.js';
import { createRequireTenant } from '../middleware/tenant.js';
import { auditService } from '../services/audit.service.js';

export function createAuditRouter(db: SqlDatabase): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const requireTenant = createRequireTenant(db);

  router.get('/organizations/:orgId/audit-logs', requireAuth, requireTenant, async (req, res, next) => {
    try {
      const tenant = res.locals.tenant!;
      const query = auditQuerySchema.parse(req.query);
      const auditLogs = await db.withTransaction(
        (tx) => auditService.list(tx, tenant, query),
        { organizationId: tenant.organization.id, userId: tenant.userId },
      );
      res.json({ auditLogs });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
