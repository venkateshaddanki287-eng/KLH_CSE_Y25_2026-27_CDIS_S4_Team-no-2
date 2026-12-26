import type { SqlExecutor } from '../db/types.js';
import { forbidden } from '../lib/errors.js';
import { generateId } from '../lib/id.js';
import { isAdminRole } from '../lib/permissions.js';
import { auditRepo } from '../repositories/audit.repo.js';
import type { AuditLog, TenantContext } from '../types/domain.js';

export const auditService = {
  async record(
    tx: SqlExecutor,
    input: {
      organizationId: string;
      actorId: string;
      actorName: string;
      actionType: string;
      resourceType?: string;
      resourceId: string;
      resourceName: string;
      details: string;
    },
  ): Promise<AuditLog> {
    return auditRepo.create(tx, {
      id: generateId('aud'),
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorName: input.actorName,
      actionType: input.actionType,
      resourceType: input.resourceType ?? input.actionType.split('.')[0] ?? 'resource',
      resourceId: input.resourceId,
      resourceName: input.resourceName,
      details: input.details,
      timestamp: new Date().toISOString(),
    });
  },

  async list(
    tx: SqlExecutor,
    tenant: TenantContext,
    options: { limit?: number; offset?: number; actionType?: string },
  ): Promise<AuditLog[]> {
    if (!isAdminRole(tenant.role)) {
      throw forbidden('Only organization admins can view audit logs.');
    }
    return auditRepo.listByOrg(tx, tenant.organization.id, options);
  },
};
