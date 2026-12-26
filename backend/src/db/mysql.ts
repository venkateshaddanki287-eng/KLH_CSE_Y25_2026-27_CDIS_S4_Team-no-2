import fs from 'node:fs';
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import type { SqlDatabase, SqlExecutor, SqlResult, SqlValue, TenantRlsContext } from './types.js';

export interface MysqlConnectionConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl: boolean;
  sslCaPath?: string;
  allowPublicKeyRetrieval?: boolean;
}

function splitSqlStatements(script: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;

  for (let i = 0; i < script.length; i += 1) {
    const ch = script[i]!;
    const next = script[i + 1];

    // Strip line comments (-- ...) outside quotes.
    if (!inSingle && !inDouble && !inBacktick && ch === '-' && next === '-') {
      while (i < script.length && script[i] !== '\n') i += 1;
      continue;
    }
    // Strip block comments (/* ... */) outside quotes.
    if (!inSingle && !inDouble && !inBacktick && ch === '/' && next === '*') {
      i += 2;
      while (i < script.length && !(script[i] === '*' && script[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }

    if (ch === "'" && !inDouble && !inBacktick && script[i - 1] !== '\\') {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && !inBacktick && script[i - 1] !== '\\') {
      inDouble = !inDouble;
    } else if (ch === '`' && !inSingle && !inDouble) {
      inBacktick = !inBacktick;
    }

    if (ch === ';' && !inSingle && !inDouble && !inBacktick) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
      continue;
    }

    current += ch;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

function wrapExecutor(conn: Pool | PoolConnection): SqlExecutor {
  return {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params: SqlValue[] = [],
    ): Promise<T[]> {
      // Use query() with proper escaping so LIMIT/OFFSET numeric params work across all MySQL 8.x builds.
      const [rows] = await conn.query<RowDataPacket[]>(sql, params);
      return rows as unknown as T[];
    },
    async queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params: SqlValue[] = [],
    ): Promise<T | null> {
      const [rows] = await conn.query<RowDataPacket[]>(sql, params);
      return (rows[0] as unknown as T | undefined) ?? null;
    },
    async execute(sql: string, params: SqlValue[] = []): Promise<SqlResult> {
      const [result] = await conn.execute<ResultSetHeader>(sql, params);
      return { changes: result.affectedRows ?? 0 };
    },
    async execScript(sql: string): Promise<void> {
      const statements = splitSqlStatements(sql);
      for (const statement of statements) {
        await conn.query(statement);
      }
    },
  };
}

export function createMysqlDatabase(cfg: MysqlConnectionConfig): SqlDatabase {
  const isLoopback = cfg.host === '127.0.0.1' || cfg.host === 'localhost' || cfg.host === '::1';
  const sslConfig = cfg.ssl
    ? {
        rejectUnauthorized: true,
        ...(cfg.sslCaPath && fs.existsSync(cfg.sslCaPath)
          ? { ca: fs.readFileSync(cfg.sslCaPath, 'utf8') }
          : {}),
      }
    : undefined;
  const pool = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    ssl: sslConfig,
    allowPublicKeyRetrieval: !cfg.ssl && (isLoopback || Boolean(cfg.allowPublicKeyRetrieval)),
    waitForConnections: true,
    connectionLimit: 15,
    queueLimit: 0,
    charset: 'utf8mb4',
    multipleStatements: false,
  });

  const rootExecutor = wrapExecutor(pool);

  return {
    client: 'mysql',
    ...rootExecutor,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>, context?: TenantRlsContext): Promise<T> {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        if (context?.organizationId !== undefined) {
          await conn.query('SET @app_current_org_id = ?', [context.organizationId ?? '']);
        }
        if (context?.userId !== undefined) {
          await conn.query('SET @app_current_user_id = ?', [context.userId ?? '']);
        }
        const result = await fn(wrapExecutor(conn));
        await conn.commit();
        return result;
      } catch (err) {
        try {
          await conn.rollback();
        } catch {
          // Preserve original error.
        }
        throw err;
      } finally {
        conn.release();
      }
    },
    async ping(): Promise<boolean> {
      try {
        const [rows] = await pool.query<RowDataPacket[]>('SELECT 1 AS ok');
        return Number(rows[0]?.ok) === 1;
      } catch {
        return false;
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
