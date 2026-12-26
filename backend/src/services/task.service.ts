import type { SqlDatabase, SqlExecutor } from '../db/types.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { resolveId } from '../lib/id.js';
import { canManageWork } from '../lib/permissions.js';
import { membershipsRepo } from '../repositories/memberships.repo.js';
import { projectsRepo } from '../repositories/projects.repo.js';
import { tasksRepo } from '../repositories/tasks.repo.js';
import type { Task, TaskStatus, TenantContext } from '../types/domain.js';
import { auditService } from './audit.service.js';

async function assertValidAssignee(tx: SqlExecutor, orgId: string, assigneeId: string): Promise<void> {
  if (!assigneeId) return;
  const membership = await membershipsRepo.findActiveByOrgAndUser(tx, orgId, assigneeId);
  if (!membership) {
    throw badRequest('Choose an assignee from this organization.', 'INVALID_ASSIGNEE');
  }
}

export const taskService = {
  async list(
    db: SqlDatabase,
    tenant: TenantContext,
    filters: { projectId?: string; workspaceId?: string; status?: TaskStatus },
  ): Promise<Task[]> {
    return db.withTransaction(
      async (tx) => {
        return tasksRepo.listByOrg(tx, tenant.organization.id, {
          ...filters,
          assigneeId: canManageWork(tenant.role) ? undefined : tenant.userId,
        });
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async getById(db: SqlDatabase, tenant: TenantContext, taskId: string): Promise<Task> {
    return db.withTransaction(
      async (tx) => {
        const task = await tasksRepo.findByIdInOrg(tx, tenant.organization.id, taskId);
        if (!task) throw notFound('Task could not be found.');
        if (!canManageWork(tenant.role) && task.assigneeId !== tenant.userId) {
          throw forbidden('You cannot view this task.');
        }
        return task;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async create(
    db: SqlDatabase,
    tenant: TenantContext,
    input: {
      id?: string;
      projectId: string;
      title: string;
      description: string;
      assigneeId: string;
      dueDate: string;
    },
  ): Promise<Task> {
    if (!canManageWork(tenant.role)) {
      throw forbidden('Task could not be created.');
    }
    const id = resolveId('tsk', input.id);
    return db.withTransaction(
      async (tx) => {
        const project = await projectsRepo.findByIdInOrg(tx, tenant.organization.id, input.projectId);
        if (!project) {
          throw badRequest('Choose a project and assignee from this organization.', 'INVALID_PROJECT');
        }
        await assertValidAssignee(tx, tenant.organization.id, input.assigneeId);

        const existing = await tasksRepo.findByIdInOrg(tx, tenant.organization.id, id);
        if (existing) throw conflict('A task with this id already exists.');

        const task = await tasksRepo.create(tx, {
          id,
          organizationId: tenant.organization.id,
          workspaceId: project.workspaceId,
          projectId: project.id,
          title: input.title.trim(),
          description: input.description.trim(),
          assigneeId: input.assigneeId,
          dueDate: input.dueDate,
          now: new Date().toISOString(),
        });
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'task.created',
          resourceType: 'task',
          resourceId: task.id,
          resourceName: task.title,
          details: 'Task created.',
        });
        return task;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async updateDetails(
    db: SqlDatabase,
    tenant: TenantContext,
    taskId: string,
    input: { title: string; description: string; assigneeId: string; dueDate: string },
  ): Promise<Task> {
    if (!canManageWork(tenant.role)) {
      throw forbidden('Task could not be saved.');
    }
    return db.withTransaction(
      async (tx) => {
        const existing = await tasksRepo.findByIdInOrg(tx, tenant.organization.id, taskId);
        if (!existing) throw notFound('Task could not be found.');
        await assertValidAssignee(tx, tenant.organization.id, input.assigneeId);

        const updated = await tasksRepo.updateDetails(tx, {
          organizationId: tenant.organization.id,
          id: taskId,
          title: input.title.trim(),
          description: input.description.trim(),
          assigneeId: input.assigneeId,
          dueDate: input.dueDate,
          now: new Date().toISOString(),
        });
        if (!updated) throw notFound('Task could not be found.');

        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'task.updated',
          resourceType: 'task',
          resourceId: updated.id,
          resourceName: updated.title,
          details: 'Task saved.',
        });
        return updated;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async moveStatus(
    db: SqlDatabase,
    tenant: TenantContext,
    taskId: string,
    status: TaskStatus,
  ): Promise<Task> {
    return db.withTransaction(
      async (tx) => {
        const existing = await tasksRepo.findByIdInOrg(tx, tenant.organization.id, taskId);
        if (!existing) throw notFound('Task could not be found.');
        if (!canManageWork(tenant.role) && existing.assigneeId !== tenant.userId) {
          throw forbidden('You cannot update this task.');
        }

        const updated = await tasksRepo.updateStatus(tx, {
          organizationId: tenant.organization.id,
          id: taskId,
          status,
          now: new Date().toISOString(),
        });
        if (!updated) throw notFound('Task could not be found.');

        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'task.updated',
          resourceType: 'task',
          resourceId: updated.id,
          resourceName: updated.title,
          details: `Status changed to ${status}.`,
        });
        return updated;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async remove(db: SqlDatabase, tenant: TenantContext, taskId: string): Promise<void> {
    if (!canManageWork(tenant.role)) {
      throw forbidden('You cannot delete this task.');
    }
    await db.withTransaction(
      async (tx) => {
        const existing = await tasksRepo.findByIdInOrg(tx, tenant.organization.id, taskId);
        if (!existing) throw notFound('Task could not be found.');
        await tasksRepo.deleteByIdInOrg(tx, tenant.organization.id, taskId);
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'task.deleted',
          resourceType: 'task',
          resourceId: existing.id,
          resourceName: existing.title,
          details: 'Task deleted.',
        });
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },
};
