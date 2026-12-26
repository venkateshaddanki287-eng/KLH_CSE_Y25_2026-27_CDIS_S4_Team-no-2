import type { Request, Response, NextFunction } from 'express';
import type { SqlDatabase } from '../db/types.js';
import { hashToken } from '../lib/crypto.js';
import { unauthorized } from '../lib/errors.js';
import { sessionsRepo } from '../repositories/sessions.repo.js';
import { usersRepo } from '../repositories/users.repo.js';
import type { AuthContext } from '../types/domain.js';

declare global {
  namespace Express {
    interface Locals {
      requestId?: string;
      auth?: AuthContext;
      authToken?: string;
      tenant?: import('../types/domain.js').TenantContext;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export function createRequireAuth(db: SqlDatabase) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractBearerToken(req);
      if (!token) throw unauthorized('Authentication required.');

      const now = new Date().toISOString();
      const session = await sessionsRepo.findValidByTokenHash(db, hashToken(token), now);
      if (!session) throw unauthorized('Session is invalid or expired.');

      const user = await usersRepo.findById(db, session.userId);
      if (!user) throw unauthorized('Account no longer exists.');

      res.locals.authToken = token;
      res.locals.auth = {
        sessionId: session.id,
        userId: user.id,
        user,
        activeOrganizationId: session.activeOrganizationId,
      };
      // Best-effort touch without blocking request completion.
      void sessionsRepo.touch(db, session.id, now).catch(() => undefined);
      next();
    } catch (err) {
      next(err);
    }
  };
}
