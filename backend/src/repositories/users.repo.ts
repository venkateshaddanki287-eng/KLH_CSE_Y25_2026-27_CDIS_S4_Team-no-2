import type { SqlExecutor } from '../db/types.js';
import type { User, UserRecord } from '../types/domain.js';

interface UserRow extends Record<string, unknown> {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  avatar_color: string;
  created_at: string;
  updated_at: string;
}

function toPublicUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    avatarColor: row.avatar_color,
  };
}

function toUserRecord(row: UserRow): UserRecord {
  return {
    ...toPublicUser(row),
    passwordHash: row.password_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const usersRepo = {
  async findById(tx: SqlExecutor, id: string): Promise<User | null> {
    const row = await tx.queryOne<UserRow>(
      'SELECT id, name, email, password_hash, avatar_color, created_at, updated_at FROM users WHERE id = ?',
      [id],
    );
    return row ? toPublicUser(row) : null;
  },

  async findByEmail(tx: SqlExecutor, email: string): Promise<User | null> {
    const row = await tx.queryOne<UserRow>(
      'SELECT id, name, email, password_hash, avatar_color, created_at, updated_at FROM users WHERE LOWER(email) = LOWER(?)',
      [email],
    );
    return row ? toPublicUser(row) : null;
  },

  async findByEmailWithPassword(tx: SqlExecutor, email: string): Promise<UserRecord | null> {
    const row = await tx.queryOne<UserRow>(
      'SELECT id, name, email, password_hash, avatar_color, created_at, updated_at FROM users WHERE LOWER(email) = LOWER(?)',
      [email],
    );
    return row ? toUserRecord(row) : null;
  },

  async findByIds(tx: SqlExecutor, ids: string[]): Promise<User[]> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    const placeholders = unique.map(() => '?').join(', ');
    const rows = await tx.query<UserRow>(
      `SELECT id, name, email, password_hash, avatar_color, created_at, updated_at
       FROM users
       WHERE id IN (${placeholders})
       ORDER BY name ASC`,
      unique,
    );
    return rows.map(toPublicUser);
  },

  async create(
    tx: SqlExecutor,
    input: { id: string; name: string; email: string; passwordHash: string; avatarColor?: string; now: string },
  ): Promise<User> {
    const avatarColor = input.avatarColor ?? '#315dc4';
    await tx.execute(
      `INSERT INTO users (id, name, email, password_hash, avatar_color, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [input.id, input.name, input.email.toLowerCase(), input.passwordHash, avatarColor, input.now, input.now],
    );
    return {
      id: input.id,
      name: input.name,
      email: input.email.toLowerCase(),
      avatarColor,
    };
  },

  async updateProfile(
    tx: SqlExecutor,
    input: { id: string; name: string; email: string; now: string },
  ): Promise<User | null> {
    const res = await tx.execute(
      `UPDATE users SET name = ?, email = ?, updated_at = ? WHERE id = ?`,
      [input.name, input.email.toLowerCase(), input.now, input.id],
    );
    if (res.changes === 0) return null;
    return this.findById(tx, input.id);
  },

  async updatePassword(
    tx: SqlExecutor,
    input: { id: string; passwordHash: string; now: string },
  ): Promise<void> {
    await tx.execute('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [
      input.passwordHash,
      input.now,
      input.id,
    ]);
  },
};
