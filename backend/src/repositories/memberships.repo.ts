import type { SqlExecutor } from '../db/types.js';
import { normalizeRole } from '../lib/permissions.js';
import type { Membership, MembershipStatus, Role } from '../types/domain.js';

interface MembershipRow extends Record<string, unknown> {
  id: string;
  organization_id: string;
  user_id: string;
  role: string;
  status: MembershipStatus;
  joined_at: string;
}

interface WorkspaceMemberRow extends Record<string, unknown> {
  organization_id: string;
  workspace_id: string;
  user_id: string;
}

async function attachWorkspaceIds(tx: SqlExecutor, rows: MembershipRow[]): Promise<Membership[]> {
  if (rows.length === 0) return [];
  const orgIds = [...new Set(rows.map((r) => r.organization_id))];
  const placeholders = orgIds.map(() => '?').join(', ');
  const wsMembers = await tx.query<WorkspaceMemberRow>(
    `SELECT organization_id, workspace_id, user_id
     FROM workspace_members
     WHERE organization_id IN (${placeholders})`,
    orgIds,
  );
  const byKey = new Map<string, string[]>();
  for (const wm of wsMembers) {
    const key = `${wm.organization_id}:${wm.user_id}`;
    const list = byKey.get(key) ?? [];
    list.push(wm.workspace_id);
    byKey.set(key, list);
  }
  return rows.map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    userId: row.user_id,
    role: normalizeRole(row.role),
    status: row.status,
    workspaceIds: byKey.get(`${row.organization_id}:${row.user_id}`) ?? [],
    joinedAt: row.joined_at,
  }));
}

export const membershipsRepo = {
  async findByIdInOrg(tx: SqlExecutor, orgId: string, membershipId: string): Promise<Membership | null> {
    const row = await tx.queryOne<MembershipRow>(
      `SELECT id, organization_id, user_id, role, status, joined_at
       FROM memberships
       WHERE organization_id = ? AND id = ?`,
      [orgId, membershipId],
    );
    if (!row) return null;
    const [mapped] = await attachWorkspaceIds(tx, [row]);
    return mapped ?? null;
  },

  async findByOrgAndUser(tx: SqlExecutor, orgId: string, userId: string): Promise<Membership | null> {
    const row = await tx.queryOne<MembershipRow>(
      `SELECT id, organization_id, user_id, role, status, joined_at
       FROM memberships
       WHERE organization_id = ? AND user_id = ?`,
      [orgId, userId],
    );
    if (!row) return null;
    const [mapped] = await attachWorkspaceIds(tx, [row]);
    return mapped ?? null;
  },

  async findActiveByOrgAndUser(tx: SqlExecutor, orgId: string, userId: string): Promise<Membership | null> {
    const row = await tx.queryOne<MembershipRow>(
      `SELECT m.id, m.organization_id, m.user_id, m.role, m.status, m.joined_at
       FROM memberships m
       INNER JOIN organizations o ON o.id = m.organization_id
       WHERE m.organization_id = ? AND m.user_id = ? AND m.status = 'active' AND o.status = 'active'`,
      [orgId, userId],
    );
    if (!row) return null;
    const [mapped] = await attachWorkspaceIds(tx, [row]);
    return mapped ?? null;
  },

  async findForUser(
    tx: SqlExecutor,
    userId: string,
    statuses: readonly MembershipStatus[] = ['active', 'invited'],
  ): Promise<Membership[]> {
    const placeholders = statuses.map(() => '?').join(', ');
    const rows = await tx.query<MembershipRow>(
      `SELECT m.id, m.organization_id, m.user_id, m.role, m.status, m.joined_at
       FROM memberships m
       INNER JOIN organizations o ON o.id = m.organization_id
       WHERE m.user_id = ? AND m.status IN (${placeholders}) AND o.status = 'active'
       ORDER BY m.joined_at ASC`,
      [userId, ...statuses],
    );
    return attachWorkspaceIds(tx, rows);
  },

  async listByOrg(tx: SqlExecutor, orgId: string, includeInvited: boolean): Promise<Membership[]> {
    const statusClause = includeInvited ? "status IN ('active', 'invited')" : "status = 'active'";
    const rows = await tx.query<MembershipRow>(
      `SELECT id, organization_id, user_id, role, status, joined_at
       FROM memberships
       WHERE organization_id = ? AND ${statusClause}
       ORDER BY joined_at ASC`,
      [orgId],
    );
    return attachWorkspaceIds(tx, rows);
  },

  async create(
    tx: SqlExecutor,
    input: { id: string; organizationId: string; userId: string; role: Role; status: MembershipStatus; joinedAt: string },
  ): Promise<Membership> {
    await tx.execute(
      `INSERT INTO memberships (id, organization_id, user_id, role, status, joined_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.id, input.organizationId, input.userId, input.role, input.status, input.joinedAt],
    );
    return {
      id: input.id,
      organizationId: input.organizationId,
      userId: input.userId,
      role: input.role,
      workspaceIds: [],
      status: input.status,
      joinedAt: input.joinedAt,
    };
  },

  async activate(tx: SqlExecutor, orgId: string, membershipId: string, joinedAt: string): Promise<Membership | null> {
    const res = await tx.execute(
      `UPDATE memberships SET status = 'active', joined_at = ?
       WHERE organization_id = ? AND id = ? AND status = 'invited'`,
      [joinedAt, orgId, membershipId],
    );
    if (res.changes === 0) return null;
    return this.findByIdInOrg(tx, orgId, membershipId);
  },

  async updateRole(tx: SqlExecutor, orgId: string, membershipId: string, role: Role): Promise<Membership | null> {
    const res = await tx.execute(
      `UPDATE memberships SET role = ? WHERE organization_id = ? AND id = ? AND status != 'inactive'`,
      [role, orgId, membershipId],
    );
    if (res.changes === 0) return null;
    return this.findByIdInOrg(tx, orgId, membershipId);
  },

  async deleteByIdInOrg(tx: SqlExecutor, orgId: string, membershipId: string): Promise<number> {
    const res = await tx.execute('DELETE FROM memberships WHERE organization_id = ? AND id = ?', [
      orgId,
      membershipId,
    ]);
    return res.changes;
  },
};
