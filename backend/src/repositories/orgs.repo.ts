import type { SqlExecutor } from '../db/types.js';
import type { Organization, OrganizationStatus, WorkspaceVisibility } from '../types/domain.js';

interface OrganizationRow extends Record<string, unknown> {
  id: string;
  name: string;
  description: string;
  status: OrganizationStatus;
  allow_member_invites: number;
  default_workspace_visibility: WorkspaceVisibility;
}

function toOrganization(row: OrganizationRow): Organization {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    settings: {
      allowMemberInvites: Number(row.allow_member_invites) === 1,
      defaultWorkspaceVisibility: row.default_workspace_visibility,
    },
  };
}

export const orgsRepo = {
  async findById(tx: SqlExecutor, id: string): Promise<Organization | null> {
    const row = await tx.queryOne<OrganizationRow>(
      `SELECT id, name, description, status, allow_member_invites, default_workspace_visibility
       FROM organizations
       WHERE id = ?`,
      [id],
    );
    return row ? toOrganization(row) : null;
  },

  async findForUser(
    tx: SqlExecutor,
    userId: string,
    statuses: readonly ('active' | 'invited')[] = ['active', 'invited'],
  ): Promise<Organization[]> {
    const placeholders = statuses.map(() => '?').join(', ');
    const rows = await tx.query<OrganizationRow>(
      `SELECT DISTINCT o.id, o.name, o.description, o.status, o.allow_member_invites, o.default_workspace_visibility
       FROM organizations o
       INNER JOIN memberships m ON m.organization_id = o.id
       WHERE m.user_id = ? AND m.status IN (${placeholders}) AND o.status = 'active'
       ORDER BY o.name ASC`,
      [userId, ...statuses],
    );
    return rows.map(toOrganization);
  },

  async create(
    tx: SqlExecutor,
    input: {
      id: string;
      name: string;
      description: string;
      allowMemberInvites?: boolean;
      defaultWorkspaceVisibility?: WorkspaceVisibility;
      now: string;
    },
  ): Promise<Organization> {
    const allowMemberInvites = input.allowMemberInvites ?? true;
    const defaultWorkspaceVisibility = input.defaultWorkspaceVisibility ?? 'public';
    await tx.execute(
      `INSERT INTO organizations
        (id, name, description, status, allow_member_invites, default_workspace_visibility, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?, ?)`,
      [
        input.id,
        input.name,
        input.description,
        allowMemberInvites ? 1 : 0,
        defaultWorkspaceVisibility,
        input.now,
        input.now,
      ],
    );
    return {
      id: input.id,
      name: input.name,
      description: input.description,
      status: 'active',
      settings: { allowMemberInvites, defaultWorkspaceVisibility },
    };
  },

  async update(
    tx: SqlExecutor,
    input: {
      id: string;
      name: string;
      description: string;
      allowMemberInvites: boolean;
      defaultWorkspaceVisibility: WorkspaceVisibility;
      now: string;
    },
  ): Promise<Organization | null> {
    const res = await tx.execute(
      `UPDATE organizations
       SET name = ?, description = ?, allow_member_invites = ?, default_workspace_visibility = ?, updated_at = ?
       WHERE id = ?`,
      [
        input.name,
        input.description,
        input.allowMemberInvites ? 1 : 0,
        input.defaultWorkspaceVisibility,
        input.now,
        input.id,
      ],
    );
    if (res.changes === 0) return null;
    return this.findById(tx, input.id);
  },
};
