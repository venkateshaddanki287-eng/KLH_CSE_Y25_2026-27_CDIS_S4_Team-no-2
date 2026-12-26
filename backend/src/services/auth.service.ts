import { config } from '../config.js';
import type { SqlDatabase, SqlExecutor } from '../db/types.js';
import {
  generateOpaqueToken,
  generateRandomPassword,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../lib/crypto.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { generateId, resolveId } from '../lib/id.js';
import { logger } from '../lib/logger.js';
import { membershipsRepo } from '../repositories/memberships.repo.js';
import { orgsRepo } from '../repositories/orgs.repo.js';
import { sessionsRepo } from '../repositories/sessions.repo.js';
import { usersRepo } from '../repositories/users.repo.js';
import { workspacesRepo } from '../repositories/workspaces.repo.js';
import type { AuthBootstrapPayload, User } from '../types/domain.js';
import { auditService } from './audit.service.js';
import { datasetService } from './dataset.service.js';

export interface AuthResult extends AuthBootstrapPayload {
  token: string;
}

const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

async function createSessionForUser(
  tx: SqlExecutor,
  userId: string,
  activeOrganizationId: string | null,
): Promise<{ token: string; sessionId: string }> {
  const token = generateOpaqueToken(32);
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.sessionTtlMs).toISOString();
  const session = await sessionsRepo.create(tx, {
    id: generateId('ses'),
    tokenHash,
    userId,
    activeOrganizationId,
    expiresAt,
    now: now.toISOString(),
  });
  return { token, sessionId: session.id };
}

async function createInitialOrganization(
  tx: SqlExecutor,
  user: User,
  input: {
    organizationId?: string;
    workspaceId?: string;
    membershipId?: string;
    name: string;
    description?: string;
  },
) {
  const now = new Date().toISOString();
  const org = await orgsRepo.create(tx, {
    id: resolveId('org', input.organizationId),
    name: input.name.trim(),
    description: (input.description ?? '').trim(),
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
  return org;
}

export const authService = {
  async register(
    db: SqlDatabase,
    input: {
      name: string;
      email: string;
      password: string;
      organizationName: string;
      userId?: string;
      organizationId?: string;
      workspaceId?: string;
      membershipId?: string;
    },
  ): Promise<AuthResult> {
    const email = input.email.trim().toLowerCase();
    const { token, userId, orgId } = await db.withTransaction(async (tx) => {
      const existing = await usersRepo.findByEmail(tx, email);
      if (existing) {
        throw conflict('This email already has an account or invitation. Sign in to continue.', 'EMAIL_EXISTS');
      }
      const now = new Date().toISOString();
      const user = await usersRepo.create(tx, {
        id: resolveId('usr', input.userId),
        name: input.name.trim(),
        email,
        passwordHash: hashPassword(input.password),
        now,
      });
      const org = await createInitialOrganization(tx, user, {
        organizationId: input.organizationId,
        workspaceId: input.workspaceId,
        membershipId: input.membershipId,
        name: input.organizationName,
      });
      const { token: createdToken } = await createSessionForUser(tx, user.id, org.id);
      return { token: createdToken, userId: user.id, orgId: org.id };
    });

    const bootstrap = await datasetService.buildBootstrap(db, userId, orgId);
    return { token, ...bootstrap };
  },

  async demoSignup(
    db: SqlDatabase,
    input: {
      name: string;
      email: string;
      organizationName: string;
      userId?: string;
      organizationId?: string;
      workspaceId?: string;
      membershipId?: string;
    },
  ): Promise<AuthResult> {
    if (!config.enableDemoAuth) {
      throw forbidden('Demo signup is disabled in this environment.', 'DEMO_AUTH_DISABLED');
    }
    return this.register(db, {
      ...input,
      password: generateRandomPassword(),
    });
  },

  async login(db: SqlDatabase, input: { email: string; password: string }): Promise<AuthResult> {
    const email = input.email.trim().toLowerCase();
    const userRecord = await usersRepo.findByEmailWithPassword(db, email);
    if (!userRecord || !verifyPassword(input.password, userRecord.passwordHash)) {
      throw unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    const activeMemberships = await membershipsRepo.findForUser(db, userRecord.id, ['active']);
    const defaultOrgId = activeMemberships[0]?.organizationId ?? null;
    const { token } = await createSessionForUser(db, userRecord.id, defaultOrgId);
    const bootstrap = await datasetService.buildBootstrap(db, userRecord.id, defaultOrgId);
    return { token, ...bootstrap };
  },

  async demoLogin(db: SqlDatabase, emailRaw: string): Promise<AuthResult> {
    if (!config.enableDemoAuth) {
      throw forbidden('Demo email-only sign-in is disabled in this environment.', 'DEMO_AUTH_DISABLED');
    }
    const email = emailRaw.trim().toLowerCase();
    const user = await usersRepo.findByEmail(db, email);
    if (!user) {
      throw notFound('No account found for that email.', 'ACCOUNT_NOT_FOUND');
    }
    const activeMemberships = await membershipsRepo.findForUser(db, user.id, ['active']);
    const defaultOrgId = activeMemberships[0]?.organizationId ?? null;
    const { token } = await createSessionForUser(db, user.id, defaultOrgId);
    const bootstrap = await datasetService.buildBootstrap(db, user.id, defaultOrgId);
    return { token, ...bootstrap };
  },

  async tryDemo(db: SqlDatabase): Promise<AuthResult> {
    if (!config.enableDemoAuth) {
      throw forbidden('Demo mode is disabled in this environment.', 'DEMO_AUTH_DISABLED');
    }
    const demoUser = await usersRepo.findById(db, 'usr_alex');
    if (!demoUser) {
      throw notFound('The sample account is unavailable.', 'DEMO_ACCOUNT_MISSING');
    }
    return this.demoLogin(db, demoUser.email);
  },

  async logout(db: SqlDatabase, token: string): Promise<void> {
    await sessionsRepo.deleteByTokenHash(db, hashToken(token));
  },

  async switchOrganization(
    db: SqlDatabase,
    sessionId: string,
    userId: string,
    organizationId: string,
  ): Promise<AuthBootstrapPayload> {
    const membership = await membershipsRepo.findActiveByOrgAndUser(db, organizationId, userId);
    if (!membership) {
      throw forbidden('You do not have access to this organization.', 'ORG_ACCESS_DENIED');
    }
    await sessionsRepo.updateActiveOrganization(db, sessionId, organizationId, new Date().toISOString());
    return datasetService.buildBootstrap(db, userId, organizationId);
  },

  async updateCurrentUser(
    db: SqlDatabase,
    userId: string,
    input: { name: string; email: string },
  ): Promise<User> {
    const email = input.email.trim().toLowerCase();
    return db.withTransaction(async (tx) => {
      const existing = await usersRepo.findByEmail(tx, email);
      if (existing && existing.id !== userId) {
        throw conflict('This email is already in use.', 'EMAIL_EXISTS');
      }
      const updated = await usersRepo.updateProfile(tx, {
        id: userId,
        name: input.name.trim(),
        email,
        now: new Date().toISOString(),
      });
      if (!updated) throw notFound('Account could not be found.');
      return updated;
    });
  },

  async requestPasswordReset(
    db: SqlDatabase,
    emailRaw: string,
  ): Promise<{ message: string; debugResetToken?: string }> {
    const email = emailRaw.trim().toLowerCase();
    const user = await usersRepo.findByEmail(db, email);
    const message = 'If an account exists for that email, a password reset link has been generated.';
    if (!user) return { message };

    const resetToken = generateOpaqueToken(32);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS).toISOString();
    await sessionsRepo.createPasswordResetToken(db, {
      id: generateId('rst'),
      tokenHash: hashToken(resetToken),
      userId: user.id,
      expiresAt,
      now: now.toISOString(),
    });
    logger.info('Password reset token issued', { userId: user.id });

    if (!config.isProduction && config.enableDemoAuth) {
      return { message, debugResetToken: resetToken };
    }
    return { message };
  },

  async resetPassword(db: SqlDatabase, token: string, newPassword: string): Promise<void> {
    await db.withTransaction(async (tx) => {
      const now = new Date().toISOString();
      const record = await sessionsRepo.findValidPasswordResetToken(tx, hashToken(token), now);
      if (!record) {
        throw badRequest('Reset token is invalid or has expired.', 'INVALID_RESET_TOKEN');
      }
      await usersRepo.updatePassword(tx, {
        id: record.userId,
        passwordHash: hashPassword(newPassword),
        now,
      });
      await sessionsRepo.markPasswordResetUsed(tx, record.id, now);
      await sessionsRepo.deleteAllForUser(tx, record.userId);
    });
  },
};
