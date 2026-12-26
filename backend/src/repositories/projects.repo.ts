import type { SqlExecutor } from '../db/types.js';
import type { Project } from '../types/domain.js';

interface ProjectRow extends Record<string, unknown> {
  id: string;
  organization_id: string;
  workspace_id: string;
  name: string;
  description: string;
  created_at: string;
}

function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    organizationId: row.organization_id,
    workspaceId: row.workspace_id,
    name: row.name,
    description: row.description,
    createdAt: row.created_at,
  };
}

export const projectsRepo = {
  async listByOrg(tx: SqlExecutor, orgId: string, workspaceId?: string): Promise<Project[]> {
    if (workspaceId) {
      const rows = await tx.query<ProjectRow>(
        `SELECT id, organization_id, workspace_id, name, description, created_at
         FROM projects
         WHERE organization_id = ? AND workspace_id = ?
         ORDER BY created_at ASC`,
        [orgId, workspaceId],
      );
      return rows.map(toProject);
    }
    const rows = await tx.query<ProjectRow>(
      `SELECT id, organization_id, workspace_id, name, description, created_at
       FROM projects
       WHERE organization_id = ?
       ORDER BY created_at ASC`,
      [orgId],
    );
    return rows.map(toProject);
  },

  async findByIdInOrg(tx: SqlExecutor, orgId: string, projectId: string): Promise<Project | null> {
    const row = await tx.queryOne<ProjectRow>(
      `SELECT id, organization_id, workspace_id, name, description, created_at
       FROM projects
       WHERE organization_id = ? AND id = ?`,
      [orgId, projectId],
    );
    return row ? toProject(row) : null;
  },

  async create(
    tx: SqlExecutor,
    input: { id: string; organizationId: string; workspaceId: string; name: string; description: string; createdAt: string },
  ): Promise<Project> {
    await tx.execute(
      `INSERT INTO projects (id, organization_id, workspace_id, name, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.id, input.organizationId, input.workspaceId, input.name, input.description, input.createdAt],
    );
    return { ...input };
  },

  async update(
    tx: SqlExecutor,
    input: { organizationId: string; id: string; workspaceId: string; name: string; description: string },
  ): Promise<Project | null> {
    const res = await tx.execute(
      `UPDATE projects SET workspace_id = ?, name = ?, description = ? WHERE organization_id = ? AND id = ?`,
      [input.workspaceId, input.name, input.description, input.organizationId, input.id],
    );
    if (res.changes === 0) return null;
    return this.findByIdInOrg(tx, input.organizationId, input.id);
  },

  async deleteByIdInOrg(tx: SqlExecutor, orgId: string, projectId: string): Promise<number> {
    const res = await tx.execute('DELETE FROM projects WHERE organization_id = ? AND id = ?', [orgId, projectId]);
    return res.changes;
  },
};
