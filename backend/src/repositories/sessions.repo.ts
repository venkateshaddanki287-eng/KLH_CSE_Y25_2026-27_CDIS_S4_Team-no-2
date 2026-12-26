import type { SqlExecutor } from '../db/types.js';

interface SessionRow extends Record<string, unknown> {
  id: string;
  token_hash: string;
  user_id: string;
  active_organization_id: string | null;
  expires_at: string;
  created_at: string;
  last_seen_at: string;
}

interface ResetTokenRow extends Record<string, unknown> {
  id: string;
  token_hash: string;
  user_id: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  activeOrganizationId: string | null;
  expiresAt: string;
}

export const sessionsRepo = {
  async create(
    tx: SqlExecutor,
    input: {
      id: string;
      tokenHash: string;
      userId: string;
      activeOrganizationId: string | null;
      expiresAt: string;
      now: string;
    },
  ): Promise<SessionRecord> {
    await tx.execute(
      `INSERT INTO sessions (id, token_hash, user_id, active_organization_id, expires_at, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [input.id, input.tokenHash, input.userId, input.activeOrganizationId, input.expiresAt, input.now, input.now],
    );
    return {
      id: input.id,
      userId: input.userId,
      activeOrganizationId: input.activeOrganizationId,
      expiresAt: input.expiresAt,
    };
  },

  async findValidByTokenHash(tx: SqlExecutor, tokenHash: string, now: string): Promise<SessionRecord | null> {
    const row = await tx.queryOne<SessionRow>(
      `SELECT id, token_hash, user_id, active_organization_id, expires_at, created_at, last_seen_at
       FROM sessions
       WHERE token_hash = ? AND expires_at > ?`,
      [tokenHash, now],
    );
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      activeOrganizationId: row.active_organization_id,
      expiresAt: row.expires_at,
    };
  },

  async touch(tx: SqlExecutor, sessionId: string, now: string): Promise<void> {
    await tx.execute('UPDATE sessions SET last_seen_at = ? WHERE id = ?', [now, sessionId]);
  },

  async updateActiveOrganization(
    tx: SqlExecutor,
    sessionId: string,
    organizationId: string | null,
    now: string,
  ): Promise<void> {
    await tx.execute('UPDATE sessions SET active_organization_id = ?, last_seen_at = ? WHERE id = ?', [
      organizationId,
      now,
      sessionId,
    ]);
  },

  async deleteByTokenHash(tx: SqlExecutor, tokenHash: string): Promise<void> {
    await tx.execute('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
  },

  async deleteAllForUser(tx: SqlExecutor, userId: string): Promise<void> {
    await tx.execute('DELETE FROM sessions WHERE user_id = ?', [userId]);
  },

  async deleteExpired(tx: SqlExecutor, now: string): Promise<number> {
    const res = await tx.execute('DELETE FROM sessions WHERE expires_at <= ?', [now]);
    return res.changes;
  },

  async createPasswordResetToken(
    tx: SqlExecutor,
    input: { id: string; tokenHash: string; userId: string; expiresAt: string; now: string },
  ): Promise<void> {
    await tx.execute(
      `INSERT INTO password_reset_tokens (id, token_hash, user_id, expires_at, used_at, created_at)
       VALUES (?, ?, ?, ?, NULL, ?)`,
      [input.id, input.tokenHash, input.userId, input.expiresAt, input.now],
    );
  },

  async findValidPasswordResetToken(
    tx: SqlExecutor,
    tokenHash: string,
    now: string,
  ): Promise<{ id: string; userId: string } | null> {
    const row = await tx.queryOne<ResetTokenRow>(
      `SELECT id, token_hash, user_id, expires_at, used_at, created_at
       FROM password_reset_tokens
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`,
      [tokenHash, now],
    );
    return row ? { id: row.id, userId: row.user_id } : null;
  },

  async markPasswordResetUsed(tx: SqlExecutor, id: string, now: string): Promise<void> {
    await tx.execute('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?', [now, id]);
  },
};
