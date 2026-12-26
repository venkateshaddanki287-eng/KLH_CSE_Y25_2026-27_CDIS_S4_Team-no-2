import { Router } from 'express';
import { config } from '../config.js';
import type { SqlDatabase } from '../db/types.js';
import { forbidden } from '../lib/errors.js';
import { isAdminRole } from '../lib/permissions.js';
import { telemetry } from '../lib/telemetry.js';
import { createRequireAuth } from '../middleware/auth.js';
import { createRequireTenant } from '../middleware/tenant.js';

export function createHealthRouter(db: SqlDatabase): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const requireTenant = createRequireTenant(db);

  router.get('/health', async (_req, res) => {
    const dbOk = await db.ping();
    const status = dbOk ? 200 : 503;
    res.status(status).json({
      status: dbOk ? 'ok' : 'degraded',
      service: 'cloudspace-backend',
      dbClient: db.client,
      database: dbOk ? 'connected' : 'unavailable',
      storageDriver: config.storage.driver,
      demoAuthEnabled: config.enableDemoAuth,
      instanceId: telemetry.instanceId,
      availabilityZone: telemetry.availabilityZone,
      uptimeSeconds: Math.floor((Date.now() - telemetry.startedAt) / 1000),
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/ready', async (_req, res) => {
    const dbOk = await db.ping();
    res.status(dbOk ? 200 : 503).json({ ready: dbOk });
  });

  // Aggregate metrics only (safe for ALB/monitoring; never exposes individual tenant IDs).
  router.get('/metrics', (_req, res) => {
    res.json(telemetry.getAggregateSnapshot());
  });

  // Tenant-scoped activity metrics (strictly admin-only within the authenticated organization).
  router.get('/organizations/:orgId/metrics', requireAuth, requireTenant, (req, res, next) => {
    const tenant = res.locals.tenant!;
    if (!isAdminRole(tenant.role)) {
      next(forbidden('Only organization admins can view tenant activity metrics.'));
      return;
    }
    res.json({
      organizationId: tenant.organization.id,
      instanceId: telemetry.instanceId,
      availabilityZone: telemetry.availabilityZone,
      activity: telemetry.getTenantSnapshot(tenant.organization.id),
    });
    void req;
  });

  return router;
}
