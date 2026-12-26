import type { SqlExecutor } from '../db/types.js';
import type { Workspace } from '../types/domain.js';

interface WorkspaceRow extends Record<string, unknown> {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  admin_user_id: string | null;
  is_private: number;
  created_at: string;
}

interface WorkspaceMemberRow extends Record<string, unknown> {
  workspace_id: string;
  user_id: string;
}

async function attachMembers(tx: SqlExecutor, orgId: string, rows: WorkspaceRow[]): Promise<Workspace[]> {
  if (rows.length === 0) return [];
  const members = await tx.query<WorkspaceMemberRow>(
    'SELECT workspace_id, user_id FROM workspace_members WHERE organization_id = ?',
    [orgId],
  );
  const byWorkspace = new Map<string, string[]>();
  for (const row of members) {
    const list = byWorkspace.get(row.workspace_id) ?? [];
    list.push(row.user_id);
    byWorkspace.set(row.workspace_id, list);
  }
  return rows.map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    description: row.description,
    adminUserId: row.admin_user_id ?? '',
    memberIds: byWorkspace.get(row.id) ?? [],
    isPrivate: Number(row.is_private) === 1,
    createdAt: row.created_at,
  }));
}

export const workspacesRepo = {
  async listByOrg(tx: SqlExecutor, orgId: string): Promise<Workspace[]> {
    const rows = await tx.query<WorkspaceRow>(
      `SELECT id, organization_id, name, description, admin_user_id, is_private, created_at
       FROM workspaces
       WHERE organization_id = ?
       ORDER BY created_at ASC`,
      [orgId],
    );
    return attachMembers(tx, orgId, rows);
  },

  async findByIdInOrg(tx: SqlExecutor, orgId: string, workspaceId: string): Promise<Workspace | null> {
    const row = await tx.queryOne<WorkspaceRow>(
      `SELECT id, organization_id, name, description, admin_user_id, is_private, created_at
       FROM workspaces
       WHERE organization_id = ? AND id = ?`,
      [orgId, workspaceId],
    );
    if (!row) return null;
    const [mapped] = await attachMembers(tx, orgId, [row]);
    return mapped ?? null;
  },

  async create(
    tx: SqlExecutor,
    input: {
      id: string;
      organizationId: string;
      name: string;
      description: string;
      adminUserId: string;
      isPrivate: boolean;
      createdAt: string;
    },
  ): Promise<Workspace> {
    await tx.execute(
      `INSERT INTO workspaces (id, organization_id, name, description, admin_user_id, is_private, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        input.id,
        input.organizationId,
        input.name,
        input.description,
        input.adminUserId,
        input.isPrivate ? 1 : 0,
        input.createdAt,
      ],
    );
    await tx.execute(
      `INSERT INTO workspace_members (organization_id, workspace_id, user_id) VALUES (?, ?, ?)`,
      [input.organizationId, input.id, input.adminUserId],
    );
    return {
      id: input.id,
      organizationId: input.organizationId,
      name: input.name,
      description: input.description,
      adminUserId: input.adminUserId,
      memberIds: [input.adminUserId],
      isPrivate: input.isPrivate,
      createdAt: input.createdAt,
    };
  },

  async update(
    tx: SqlExecutor,
    input: { organizationId: string; id: string; name: string; description: string; isPrivate: boolean },
  ): Promise<Workspace | null> {
    const res = await tx.execute(
      `UPDATE workspaces SET name = ?, description = ?, is_private = ? WHERE organization_id = ? AND id = ?`,
      [input.name, input.description, input.isPrivate ? 1 : 0, input.organizationId, input.id],
    );
    if (res.changes === 0) return null;
    return this.findByIdInOrg(tx, input.organizationId, input.id);
  },

  async deleteByIdInOrg(tx: SqlExecutor, orgId: string, workspaceId: string): Promise<number> {
    const res = await tx.execute('DELETE FROM workspaces WHERE organization_id = ? AND id = ?', [orgId, workspaceId]);
    return res.changes;
  },

  async reassignRemovedMember(
    tx: SqlExecutor,
    orgId: string,
    removedUserId: string,
    fallbackAdminUserId: string,
  ): Promise<void> {
    await tx.execute(
      'UPDATE workspaces SET admin_user_id = ? WHERE organization_id = ? AND admin_user_id = ?',
      [fallbackAdminUserId, orgId, removedUserId],
    );
    await tx.execute(
      'DELETE FROM workspace_members WHERE organization_id = ? AND user_id = ?',
      [orgId, removedUserId],
    );
  },
};
