import type { SqlDatabase } from '../db/types.js';
import { generateRandomPassword, hashPassword } from '../lib/crypto.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { resolveId } from '../lib/id.js';
import { isAdminRole } from '../lib/permissions.js';
import { membershipsRepo } from '../repositories/memberships.repo.js';
import { tasksRepo } from '../repositories/tasks.repo.js';
import { usersRepo } from '../repositories/users.repo.js';
import { workspacesRepo } from '../repositories/workspaces.repo.js';
import type { Membership, Role, TenantContext, User } from '../types/domain.js';
import { auditService } from './audit.service.js';

export interface MemberEntry {
  membership: Membership;
  user: User;
}

export const memberService = {
  async list(db: SqlDatabase, tenant: TenantContext): Promise<MemberEntry[]> {
    return db.withTransaction(
      async (tx) => {
        const memberships = await membershipsRepo.listByOrg(
          tx,
          tenant.organization.id,
          isAdminRole(tenant.role),
        );
        const users = await usersRepo.findByIds(
          tx,
          memberships.map((m) => m.userId),
        );
        const userMap = new Map(users.map((u) => [u.id, u]));
        return memberships.flatMap((membership) => {
          const user = userMap.get(membership.userId);
          return user ? [{ membership, user }] : [];
        });
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async invite(
    db: SqlDatabase,
    tenant: TenantContext,
    input: { id?: string; userId?: string; name: string; email: string; role: Role },
  ): Promise<MemberEntry> {
    if (!isAdminRole(tenant.role)) {
      throw forbidden('Invitation could not be created.');
    }
    if (!tenant.organization.settings.allowMemberInvites) {
      throw forbidden('Invitations are turned off for this organization.');
    }

    const email = input.email.trim().toLowerCase();
    return db.withTransaction(
      async (tx) => {
        const now = new Date().toISOString();
        let user = await usersRepo.findByEmail(tx, email);
        if (!user) {
          user = await usersRepo.create(tx, {
            id: resolveId('usr', input.userId),
            name: input.name.trim(),
            email,
            passwordHash: hashPassword(generateRandomPassword()),
            now,
          });
        }

        const previous = await membershipsRepo.findByOrgAndUser(tx, tenant.organization.id, user.id);
        if (previous && previous.status !== 'inactive') {
          throw conflict('This person is already a member or has an invitation.');
        }
        if (previous) {
          await membershipsRepo.deleteByIdInOrg(tx, tenant.organization.id, previous.id);
        }

        const membership = await membershipsRepo.create(tx, {
          id: resolveId('mem', input.id),
          organizationId: tenant.organization.id,
          userId: user.id,
          role: input.role,
          status: 'invited',
          joinedAt: now,
        });

        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'member.invited',
          resourceType: 'member',
          resourceId: user.id,
          resourceName: user.name,
          details: `Invited ${user.email} as ${input.role}.`,
        });

        return { membership, user };
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async updateRole(
    db: SqlDatabase,
    tenant: TenantContext,
    membershipId: string,
    role: Role,
  ): Promise<Membership> {
    if (!isAdminRole(tenant.role)) {
      throw forbidden('Role could not be saved.');
    }

    return db.withTransaction(
      async (tx) => {
        const existing = await membershipsRepo.findByIdInOrg(tx, tenant.organization.id, membershipId);
        if (!existing || existing.status === 'inactive') {
          throw notFound('Membership could not be found.');
        }
        if (existing.userId === tenant.userId) {
          throw forbidden('Another admin can change your role.');
        }

        const updated = await membershipsRepo.updateRole(tx, tenant.organization.id, membershipId, role);
        if (!updated) throw notFound('Membership could not be found.');
        const memberUser = await usersRepo.findById(tx, existing.userId);

        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'member.role_changed',
          resourceType: 'member',
          resourceId: membershipId,
          resourceName: memberUser?.name ?? 'Member',
          details: `Role changed to ${role}.`,
        });
        return updated;
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },

  async remove(
    db: SqlDatabase,
    tenant: TenantContext,
    membershipId: string,
  ): Promise<{ canceledInvitation: boolean }> {
    if (!isAdminRole(tenant.role)) {
      throw forbidden('You cannot remove members.');
    }

    return db.withTransaction(
      async (tx) => {
        const existing = await membershipsRepo.findByIdInOrg(tx, tenant.organization.id, membershipId);
        if (!existing || existing.status === 'inactive') {
          throw notFound('Membership could not be found.');
        }
        if (existing.userId === tenant.userId) {
          throw forbidden('Another admin can remove your membership.');
        }

        const now = new Date().toISOString();
        const memberUser = await usersRepo.findById(tx, existing.userId);
        await membershipsRepo.deleteByIdInOrg(tx, tenant.organization.id, membershipId);
        await tasksRepo.unassignMemberInOrg(tx, tenant.organization.id, existing.userId, now);
        await workspacesRepo.reassignRemovedMember(tx, tenant.organization.id, existing.userId, tenant.userId);

        const canceledInvitation = existing.status === 'invited';
        await auditService.record(tx, {
          organizationId: tenant.organization.id,
          actorId: tenant.userId,
          actorName: tenant.user.name,
          actionType: 'member.removed',
          resourceType: 'member',
          resourceId: membershipId,
          resourceName: memberUser?.name ?? 'Member',
          details: canceledInvitation ? 'Invitation canceled.' : 'Member removed.',
        });

        return { canceledInvitation };
      },
      { organizationId: tenant.organization.id, userId: tenant.userId },
    );
  },
};
