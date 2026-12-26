import { config } from '../config.js';
import type { SqlDatabase } from '../db/types.js';
import { badRequest, notFound } from '../lib/errors.js';
import { generateId } from '../lib/id.js';
import { documentsRepo } from '../repositories/documents.repo.js';
import { projectsRepo } from '../repositories/projects.repo.js';
import { tasksRepo } from '../repositories/tasks.repo.js';
import { workspacesRepo } from '../repositories/workspaces.repo.js';
import type { DocumentRecord, TenantContext } from '../types/domain.js';
import { auditService } from './audit.service.js';
import { storageService } from './storage.service.js';

export const documentService = {
  async list(
    db: SqlDatabase,
    tenant: TenantContext,
    filters: { workspaceId?: string; projectId?: string; taskId?: string },
  ): Promise<DocumentRecord[]> {
    return db.withTransaction(
      (tx) => documentsRepo.listByOrg(tx, tenant.organization.id, filters),
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async initiateUpload(
    db: SqlDatabase,
    tenant: TenantContext,
    input: {
      workspaceId?: string | null;
      projectId?: string | null;
      taskId?: string | null;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
    },
  ): Promise<{ document: DocumentRecord; uploadUrl: string | null }> {
    if (input.sizeBytes > config.storage.maxUploadBytes) {
      throw badRequest(`File exceeds maximum size of ${config.storage.maxUploadBytes} bytes.`);
    }

    const { backend, bucketName } = storageService.getActiveBackend();
    const docId = generateId('doc');
    const { sanitizedName, objectKey } = storageService.buildTenantKey(
      tenant.organization.id,
      docId,
      input.fileName,
    );

    const document = await db.withTransaction(
      async (tx) => {
        if (input.workspaceId) {
          const ws = await workspacesRepo.findByIdInOrg(tx, tenant.organization.id, input.workspaceId);
          if (!ws) throw badRequest('Choose a workspace in this organization.');
        }
        if (input.projectId) {
          const project = await projectsRepo.findByIdInOrg(tx, tenant.organization.id, input.projectId);
          if (!project) throw badRequest('Choose a project in this organization.');
        }
        if (input.taskId) {
          const task = await tasksRepo.findByIdInOrg(tx, tenant.organization.id, input.taskId);
          if (!task) throw badRequest('Choose a task in this organization.');
        }

        const created = await documentsRepo.create(tx, {
          id: docId,
          organizationId: tenant.organization.id,
          workspaceId: input.workspaceId ?? null,
          projectId: input.projectId ?? null,
          taskId: input.taskId ?? null,
          uploadedBy: tenant.userId,
          fileName: sanitizedName,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          storageBackend: backend,
          bucketName,
          objectKey,
          createdAt: new Date().toISOString(),
        });

        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'document.created',
          resourceType: 'document',
          resourceId: created.id,
          resourceName: created.fileName,
          details: `Registered ${created.fileName} (${created.sizeBytes} bytes) on ${backend}.`,
        });

        return created;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );

    const uploadUrl = await storageService.createUploadUrl({
      orgId: tenant.organization.id,
      objectKey: document.objectKey,
      mimeType: document.mimeType,
      sizeBytes: document.sizeBytes,
    });

    return { document, uploadUrl };
  },

  async getDownloadUrl(
    db: SqlDatabase,
    tenant: TenantContext,
    docId: string,
  ): Promise<{ document: DocumentRecord; downloadUrl: string | null }> {
    const document = await db.withTransaction(
      (tx) => documentsRepo.findByIdInOrg(tx, tenant.organization.id, docId),
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
    if (!document) throw notFound('Document could not be found.');

    const downloadUrl = await storageService.createDownloadUrl({
      orgId: tenant.organization.id,
      objectKey: document.objectKey,
      storageBackend: document.storageBackend,
      bucketName: document.bucketName,
      fileName: document.fileName,
    });

    return { document, downloadUrl };
  },

  async remove(db: SqlDatabase, tenant: TenantContext, docId: string): Promise<void> {
    const removed = await db.withTransaction(
      async (tx) => {
        const existing = await documentsRepo.findByIdInOrg(tx, tenant.organization.id, docId);
        if (!existing) throw notFound('Document could not be found.');
        await documentsRepo.deleteByIdInOrg(tx, tenant.organization.id, docId);
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'document.deleted',
          resourceType: 'document',
          resourceId: existing.id,
          resourceName: existing.fileName,
          details: `Deleted ${existing.fileName}.`,
        });
        return existing;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );

    await storageService.deleteObject({
      orgId: tenant.organization.id,
      objectKey: removed.objectKey,
      storageBackend: removed.storageBackend,
      bucketName: removed.bucketName,
    });
  },
};
