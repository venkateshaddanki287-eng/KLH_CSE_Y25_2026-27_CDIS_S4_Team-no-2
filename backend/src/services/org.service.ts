import type { SqlDatabase } from '../db/types.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { resolveId } from '../lib/id.js';
import { isAdminRole } from '../lib/permissions.js';
import { membershipsRepo } from '../repositories/memberships.repo.js';
import { orgsRepo } from '../repositories/orgs.repo.js';
import { sessionsRepo } from '../repositories/sessions.repo.js';
import { workspacesRepo } from '../repositories/workspaces.repo.js';
import type {
  AuthBootstrapPayload,
  Organization,
  TenantContext,
  User,
  WorkspaceVisibility,
} from '../types/domain.js';
import { auditService } from './audit.service.js';
import { datasetService } from './dataset.service.js';

export const orgService = {
  async listActiveForUser(db: SqlDatabase, userId: string): Promise<Organization[]> {
    return orgsRepo.findForUser(db, userId, ['active']);
  },

  async listInvitationsForUser(db: SqlDatabase, userId: string): Promise<Organization[]> {
    return orgsRepo.findForUser(db, userId, ['invited']);
  },

  async create(
    db: SqlDatabase,
    sessionId: string,
    user: User,
    input: {
      id?: string;
      workspaceId?: string;
      membershipId?: string;
      name: string;
      description: string;
    },
  ): Promise<AuthBootstrapPayload> {
    const orgId = resolveId('org', input.id);
    await db.withTransaction(
      async (tx) => {
        const existing = await orgsRepo.findById(tx, orgId);
        if (existing) throw conflict('An organization with this id already exists.');

        const now = new Date().toISOString();
        const org = await orgsRepo.create(tx, {
          id: orgId,
          name: input.name.trim(),
          description: input.description.trim(),
          now,
        });
        await membershipsRepo.create(tx, {
          id: resolveId('mem', input.membershipId),
          organizationId: org.id,
          userId: user.id,
          role: 'admin',
          status: 'active',
          joinedAt: now,
        });
        await workspacesRepo.create(tx, {
          id: resolveId('ws', input.workspaceId),
          organizationId: org.id,
          name: 'General',
          description: 'A shared workspace for your team.',
          adminUserId: user.id,
          isPrivate: false,
          createdAt: now,
        });
        await sessionsRepo.updateActiveOrganization(tx, sessionId, org.id, now);
        await auditService.record(tx, {
          organizationId: org.id,
          actorId: user.id,
          actorName: user.name,
          actionType: 'org.created',
          resourceType: 'org',
          resourceId: org.id,
          resourceName: org.name,
          details: 'org.created',
        });
      },
      { organizationId: orgId, userId: user.id },
    );

    return datasetService.buildBootstrap(db, user.id, orgId);
  },

  async join(
    db: SqlDatabase,
    sessionId: string,
    user: User,
    orgId: string,
  ): Promise<AuthBootstrapPayload> {
    await db.withTransaction(
      async (tx) => {
        const org = await orgsRepo.findById(tx, orgId);
        if (!org || org.status !== 'active') {
          throw notFound('Organization could not be found.');
        }
        const invitation = await membershipsRepo.findByOrgAndUser(tx, orgId, user.id);
        if (!invitation || invitation.status !== 'invited') {
          throw forbidden('You need an invitation to join this organization.', 'INVITATION_REQUIRED');
        }
        const now = new Date().toISOString();
        await membershipsRepo.activate(tx, orgId, invitation.id, now);
        await sessionsRepo.updateActiveOrganization(tx, sessionId, orgId, now);
        await auditService.record(tx, {
          organizationId: org.id,
          actorId: user.id,
          actorName: user.name,
          actionType: 'member.joined',
          resourceType: 'member',
          resourceId: org.id,
          resourceName: org.name,
          details: 'member.joined',
        });
      },
      { organizationId: orgId, userId: user.id },
    );

    return datasetService.buildBootstrap(db, user.id, orgId);
  },

  async update(
    db: SqlDatabase,
    tenant: TenantContext,
    input: {
      name: string;
      description: string;
      settings?: {
        allowMemberInvites: boolean;
        defaultWorkspaceVisibility?: WorkspaceVisibility;
      };
    },
  ): Promise<Organization> {
    if (!isAdminRole(tenant.role)) {
      throw forbidden('Organization settings could not be saved.');
    }

    return db.withTransaction(
      async (tx) => {
        const updated = await orgsRepo.update(tx, {
          id: tenant.organization.id,
          name: input.name.trim(),
          description: input.description.trim(),
          allowMemberInvites:
            input.settings?.allowMemberInvites ?? tenant.organization.settings.allowMemberInvites,
          defaultWorkspaceVisibility:
            input.settings?.defaultWorkspaceVisibility ??
            tenant.organization.settings.defaultWorkspaceVisibility,
          now: new Date().toISOString(),
        });
        if (!updated) throw notFound('Organization could not be found.');
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'org.updated',
          resourceType: 'org',
          resourceId: updated.id,
          resourceName: updated.name,
          details: 'Organization settings saved.',
        });
        return updated;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },
};
