import type { SqlDatabase } from '../db/types.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { resolveId } from '../lib/id.js';
import { canManageWork } from '../lib/permissions.js';
import { projectsRepo } from '../repositories/projects.repo.js';
import { tasksRepo } from '../repositories/tasks.repo.js';
import { workspacesRepo } from '../repositories/workspaces.repo.js';
import type { Project, TenantContext } from '../types/domain.js';
import { auditService } from './audit.service.js';

export const projectService = {
  async list(db: SqlDatabase, tenant: TenantContext, workspaceId?: string): Promise<Project[]> {
    return db.withTransaction(
      async (tx) => {
        const projects = await projectsRepo.listByOrg(tx, tenant.organization.id, workspaceId);
        if (canManageWork(tenant.role)) return projects;
        const assignedTasks = await tasksRepo.listByOrg(tx, tenant.organization.id, {
          assigneeId: tenant.userId,
        });
        const visibleIds = new Set(assignedTasks.map((t) => t.projectId));
        return projects.filter((p) => visibleIds.has(p.id));
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async getById(db: SqlDatabase, tenant: TenantContext, projectId: string): Promise<Project> {
    return db.withTransaction(
      async (tx) => {
        const project = await projectsRepo.findByIdInOrg(tx, tenant.organization.id, projectId);
        if (!project) throw notFound('Project could not be found.');
        if (!canManageWork(tenant.role)) {
          const assigned = await tasksRepo.listByOrg(tx, tenant.organization.id, {
            projectId,
            assigneeId: tenant.userId,
          });
          if (assigned.length === 0) throw notFound('Project could not be found.');
        }
        return project;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async create(
    db: SqlDatabase,
    tenant: TenantContext,
    input: { id?: string; workspaceId: string; name: string; description: string },
  ): Promise<Project> {
    if (!canManageWork(tenant.role)) {
      throw forbidden('Project could not be created.');
    }
    const id = resolveId('prj', input.id);
    return db.withTransaction(
      async (tx) => {
        const workspace = await workspacesRepo.findByIdInOrg(
          tx,
          tenant.organization.id,
          input.workspaceId,
        );
        if (!workspace) {
          throw badRequest('Choose a workspace in this organization.', 'INVALID_WORKSPACE');
        }
        const existing = await projectsRepo.findByIdInOrg(tx, tenant.organization.id, id);
        if (existing) throw conflict('A project with this id already exists.');

        const project = await projectsRepo.create(tx, {
          id,
          organizationId: tenant.organization.id,
          workspaceId: workspace.id,
          name: input.name.trim(),
          description: input.description.trim(),
          createdAt: new Date().toISOString(),
        });
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'project.created',
          resourceType: 'project',
          resourceId: project.id,
          resourceName: project.name,
          details: 'Project created.',
        });
        return project;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async update(
    db: SqlDatabase,
    tenant: TenantContext,
    projectId: string,
    input: { workspaceId?: string; name: string; description: string },
  ): Promise<Project> {
    if (!canManageWork(tenant.role)) {
      throw forbidden('Project could not be saved.');
    }
    return db.withTransaction(
      async (tx) => {
        const current = await projectsRepo.findByIdInOrg(tx, tenant.organization.id, projectId);
        if (!current) throw notFound('Project could not be found.');

        const targetWorkspaceId = input.workspaceId ?? current.workspaceId;
        if (targetWorkspaceId !== current.workspaceId) {
          const workspace = await workspacesRepo.findByIdInOrg(
            tx,
            tenant.organization.id,
            targetWorkspaceId,
          );
          if (!workspace) {
            throw badRequest('Choose a workspace in this organization.', 'INVALID_WORKSPACE');
          }
        }

        const updated = await projectsRepo.update(tx, {
          organizationId: tenant.organization.id,
          id: projectId,
          workspaceId: targetWorkspaceId,
          name: input.name.trim(),
          description: input.description.trim(),
        });
        if (!updated) throw notFound('Project could not be found.');
        if (targetWorkspaceId !== current.workspaceId) {
          await tasksRepo.moveTasksOnProjectRelocation(
            tx,
            tenant.organization.id,
            projectId,
            targetWorkspaceId,
          );
        }
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'project.updated',
          resourceType: 'project',
          resourceId: updated.id,
          resourceName: updated.name,
          details: 'Project saved.',
        });
        return updated;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async remove(db: SqlDatabase, tenant: TenantContext, projectId: string): Promise<void> {
    if (!canManageWork(tenant.role)) {
      throw forbidden('You cannot delete this project.');
    }
    await db.withTransaction(
      async (tx) => {
        const existing = await projectsRepo.findByIdInOrg(tx, tenant.organization.id, projectId);
        if (!existing) throw notFound('Project could not be found.');
        await projectsRepo.deleteByIdInOrg(tx, tenant.organization.id, projectId);
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'project.deleted',
          resourceType: 'project',
          resourceId: existing.id,
          resourceName: existing.name,
          details: 'Project deleted.',
        });
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },
};
