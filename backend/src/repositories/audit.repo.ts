import type { SqlExecutor, SqlValue } from '../db/types.js';
import type { AuditLog } from '../types/domain.js';

interface AuditRow extends Record<string, unknown> {
  id: string;
  organization_id: string;
  actor_id: string | null;
  actor_name: string;
  action_type: string;
  resource_type: string;
  resource_id: string;
  resource_name: string;
  details: string;
  timestamp: string;
}

function toAuditLog(row: AuditRow): AuditLog {
  return {
    id: row.id,
    organizationId: row.organization_id,
    actorId: row.actor_id ?? '',
    actorName: row.actor_name,
    actionType: row.action_type,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    resourceName: row.resource_name,
    details: row.details,
    timestamp: row.timestamp,
  };
}

export const auditRepo = {
  async create(tx: SqlExecutor, entry: AuditLog): Promise<AuditLog> {
    await tx.execute(
      `INSERT INTO audit_logs
        (id, organization_id, actor_id, actor_name, action_type, resource_type, resource_id, resource_name, details, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id,
        entry.organizationId,
        entry.actorId || null,
        entry.actorName,
        entry.actionType,
        entry.resourceType,
        entry.resourceId,
        entry.resourceName,
        entry.details,
        entry.timestamp,
      ],
    );
    return entry;
  },

  async listByOrg(
    tx: SqlExecutor,
    orgId: string,
    options: { limit?: number; offset?: number; actionType?: string } = {},
  ): Promise<AuditLog[]> {
    const limit = Math.min(Math.max(Number(options.limit ?? 50), 1), 200);
    const offset = Math.max(Number(options.offset ?? 0), 0);
    const clauses: string[] = ['organization_id = ?'];
    const params: SqlValue[] = [orgId];

    if (options.actionType) {
      clauses.push('action_type = ?');
      params.push(options.actionType);
    }

    params.push(limit, offset);

    const rows = await tx.query<AuditRow>(
      `SELECT id, organization_id, actor_id, actor_name, action_type, resource_type, resource_id, resource_name, details, timestamp
       FROM audit_logs
       WHERE ${clauses.join(' AND ')}
       ORDER BY timestamp DESC, id DESC
       LIMIT ? OFFSET ?`,
      params,
    );
    return rows.map(toAuditLog);
  },
};
