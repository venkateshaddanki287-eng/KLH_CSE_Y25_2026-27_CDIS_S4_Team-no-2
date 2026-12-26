import type { SqlExecutor, SqlValue } from '../db/types.js';
import { normalizeTaskStatus } from '../lib/permissions.js';
import type { Task, TaskStatus } from '../types/domain.js';

interface TaskRow extends Record<string, unknown> {
  id: string;
  organization_id: string;
  workspace_id: string;
  project_id: string;
  title: string;
  description: string;
  assignee_id: string | null;
  status: string;
  due_date: string;
  created_at: string;
  updated_at: string;
}

function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    organizationId: row.organization_id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    title: row.title,
    description: row.description,
    assigneeId: row.assignee_id ?? '',
    status: normalizeTaskStatus(row.status),
    dueDate: row.due_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const tasksRepo = {
  async listByOrg(
    tx: SqlExecutor,
    orgId: string,
    filters: { projectId?: string; workspaceId?: string; status?: TaskStatus; assigneeId?: string } = {},
  ): Promise<Task[]> {
    const clauses: string[] = ['organization_id = ?'];
    const params: SqlValue[] = [orgId];

    if (filters.projectId) {
      clauses.push('project_id = ?');
      params.push(filters.projectId);
    }
    if (filters.workspaceId) {
      clauses.push('workspace_id = ?');
      params.push(filters.workspaceId);
    }
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.assigneeId) {
      clauses.push('assignee_id = ?');
      params.push(filters.assigneeId);
    }

    const rows = await tx.query<TaskRow>(
      `SELECT id, organization_id, workspace_id, project_id, title, description, assignee_id, status, due_date, created_at, updated_at
       FROM tasks
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at ASC`,
      params,
    );
    return rows.map(toTask);
  },

  async findByIdInOrg(tx: SqlExecutor, orgId: string, taskId: string): Promise<Task | null> {
    const row = await tx.queryOne<TaskRow>(
      `SELECT id, organization_id, workspace_id, project_id, title, description, assignee_id, status, due_date, created_at, updated_at
       FROM tasks
       WHERE organization_id = ? AND id = ?`,
      [orgId, taskId],
    );
    return row ? toTask(row) : null;
  },

  async create(
    tx: SqlExecutor,
    input: {
      id: string;
      organizationId: string;
      workspaceId: string;
      projectId: string;
      title: string;
      description: string;
      assigneeId: string;
      dueDate: string;
      now: string;
    },
  ): Promise<Task> {
    const assignee = input.assigneeId ? input.assigneeId : null;
    await tx.execute(
      `INSERT INTO tasks
        (id, organization_id, workspace_id, project_id, title, description, assignee_id, status, due_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?)`,
      [
        input.id,
        input.organizationId,
        input.workspaceId,
        input.projectId,
        input.title,
        input.description,
        assignee,
        input.dueDate,
        input.now,
        input.now,
      ],
    );
    return {
      id: input.id,
      organizationId: input.organizationId,
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      title: input.title,
      description: input.description,
      assigneeId: input.assigneeId,
      status: 'todo',
      dueDate: input.dueDate,
      createdAt: input.now,
      updatedAt: input.now,
    };
  },

  async updateDetails(
    tx: SqlExecutor,
    input: {
      organizationId: string;
      id: string;
      title: string;
      description: string;
      assigneeId: string;
      dueDate: string;
      now: string;
    },
  ): Promise<Task | null> {
    const assignee = input.assigneeId ? input.assigneeId : null;
    const res = await tx.execute(
      `UPDATE tasks
       SET title = ?, description = ?, assignee_id = ?, due_date = ?, updated_at = ?
       WHERE organization_id = ? AND id = ?`,
      [input.title, input.description, assignee, input.dueDate, input.now, input.organizationId, input.id],
    );
    if (res.changes === 0) return null;
    return this.findByIdInOrg(tx, input.organizationId, input.id);
  },

  async updateStatus(
    tx: SqlExecutor,
    input: { organizationId: string; id: string; status: TaskStatus; now: string },
  ): Promise<Task | null> {
    const res = await tx.execute(
      `UPDATE tasks SET status = ?, updated_at = ? WHERE organization_id = ? AND id = ?`,
      [input.status, input.now, input.organizationId, input.id],
    );
    if (res.changes === 0) return null;
    return this.findByIdInOrg(tx, input.organizationId, input.id);
  },

  async unassignMemberInOrg(tx: SqlExecutor, orgId: string, userId: string, now: string): Promise<void> {
    await tx.execute(
      `UPDATE tasks SET assignee_id = NULL, updated_at = ? WHERE organization_id = ? AND assignee_id = ?`,
      [now, orgId, userId],
    );
  },

  async moveTasksOnProjectRelocation(
    tx: SqlExecutor,
    orgId: string,
    projectId: string,
    workspaceId: string,
  ): Promise<void> {
    await tx.execute(
      'UPDATE tasks SET workspace_id = ? WHERE organization_id = ? AND project_id = ?',
      [workspaceId, orgId, projectId],
    );
  },

  async deleteByIdInOrg(tx: SqlExecutor, orgId: string, taskId: string): Promise<number> {
    const res = await tx.execute('DELETE FROM tasks WHERE organization_id = ? AND id = ?', [orgId, taskId]);
    return res.changes;
  },
};
