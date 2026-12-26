import type { SqlDatabase } from '../db/types.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { resolveId } from '../lib/id.js';
import { canManageWork } from '../lib/permissions.js';
import { workspacesRepo } from '../repositories/workspaces.repo.js';
import type { TenantContext, Workspace } from '../types/domain.js';
import { auditService } from './audit.service.js';

export const workspaceService = {
  async list(db: SqlDatabase, tenant: TenantContext): Promise<Workspace[]> {
    return db.withTransaction(
      async (tx) => {
        const all = await workspacesRepo.listByOrg(tx, tenant.organization.id);
        if (canManageWork(tenant.role)) return all;
        return all.filter((ws) => !ws.isPrivate || ws.memberIds.includes(tenant.userId));
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async getById(db: SqlDatabase, tenant: TenantContext, workspaceId: string): Promise<Workspace> {
    return db.withTransaction(
      async (tx) => {
        const ws = await workspacesRepo.findByIdInOrg(tx, tenant.organization.id, workspaceId);
        if (!ws) throw notFound('Workspace could not be found.');
        if (!canManageWork(tenant.role) && ws.isPrivate && !ws.memberIds.includes(tenant.userId)) {
          throw forbidden('You do not have access to this workspace.');
        }
        return ws;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async create(
    db: SqlDatabase,
    tenant: TenantContext,
    input: { id?: string; name: string; description: string; isPrivate: boolean },
  ): Promise<Workspace> {
    if (!canManageWork(tenant.role)) {
      throw forbidden('Workspace could not be created.');
    }
    const id = resolveId('ws', input.id);
    return db.withTransaction(
      async (tx) => {
        const existing = await workspacesRepo.findByIdInOrg(tx, tenant.organization.id, id);
        if (existing) throw conflict('A workspace with this id already exists.');

        const ws = await workspacesRepo.create(tx, {
          id,
          organizationId: tenant.organization.id,
          name: input.name.trim(),
          description: input.description.trim(),
          adminUserId: tenant.userId,
          isPrivate: input.isPrivate,
          createdAt: new Date().toISOString(),
        });
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'workspace.created',
          resourceType: 'workspace',
          resourceId: ws.id,
          resourceName: ws.name,
          details: 'Workspace created.',
        });
        return ws;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async update(
    db: SqlDatabase,
    tenant: TenantContext,
    workspaceId: string,
    input: { name: string; description: string; isPrivate: boolean },
  ): Promise<Workspace> {
    if (!canManageWork(tenant.role)) {
      throw forbidden('Workspace could not be saved.');
    }
    return db.withTransaction(
      async (tx) => {
        const updated = await workspacesRepo.update(tx, {
          organizationId: tenant.organization.id,
          id: workspaceId,
          name: input.name.trim(),
          description: input.description.trim(),
          isPrivate: input.isPrivate,
        });
        if (!updated) throw notFound('Workspace could not be found.');
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'workspace.updated',
          resourceType: 'workspace',
          resourceId: updated.id,
          resourceName: updated.name,
          details: 'Workspace saved.',
        });
        return updated;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async remove(db: SqlDatabase, tenant: TenantContext, workspaceId: string): Promise<void> {
    if (!canManageWork(tenant.role)) {
      throw forbidden('You cannot delete this workspace.');
    }
    await db.withTransaction(
      async (tx) => {
        const existing = await workspacesRepo.findByIdInOrg(tx, tenant.organization.id, workspaceId);
        if (!existing) throw notFound('Workspace could not be found.');
        // Foreign keys with ON DELETE CASCADE remove workspace_members, projects, and tasks atomically.
        await workspacesRepo.deleteByIdInOrg(tx, tenant.organization.id, workspaceId);
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'workspace.deleted',
          resourceType: 'workspace',
          resourceId: existing.id,
          resourceName: existing.name,
          details: 'Workspace deleted.',
        });
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },
};
