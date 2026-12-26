import pg from 'pg';
import type { SqlDatabase, SqlExecutor, SqlResult, SqlValue, TenantRlsContext } from './types.js';

const { Pool } = pg;

function toPgPlaceholders(sql: string): string {
  let index = 0;
  let inSingleQuote = false;
  let out = '';

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i]!;
    if (ch === "'") {
      out += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "'";
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }
    if (!inSingleQuote && ch === '?') {
      index += 1;
      out += `$${index}`;
      continue;
    }
    out += ch;
  }

  return out;
}

function wrapClient(client: pg.Pool | pg.PoolClient): SqlExecutor {
  return {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params: SqlValue[] = [],
    ): Promise<T[]> {
      const result = await client.query(toPgPlaceholders(sql), params);
      return result.rows as T[];
    },
    async queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params: SqlValue[] = [],
    ): Promise<T | null> {
      const result = await client.query(toPgPlaceholders(sql), params);
      return (result.rows[0] as T | undefined) ?? null;
    },
    async execute(sql: string, params: SqlValue[] = []): Promise<SqlResult> {
      const result = await client.query(toPgPlaceholders(sql), params);
      return { changes: result.rowCount ?? 0 };
    },
    async execScript(sql: string): Promise<void> {
      await client.query(sql);
    },
  };
}

export function createPostgresDatabase(connectionString: string, ssl: boolean): SqlDatabase {
  const pool = new Pool({
    connectionString,
    ssl: ssl ? { rejectUnauthorized: true } : false,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  const rootExecutor = wrapClient(pool);

  return {
    client: 'postgres',
    ...rootExecutor,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>, context?: TenantRlsContext): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Set transaction-local RLS context variables for PostgreSQL row-level security policies.
        if (context?.organizationId !== undefined) {
          await client.query("SELECT set_config('app.current_org_id', $1, true)", [
            context.organizationId ?? '',
          ]);
        }
        if (context?.userId !== undefined) {
          await client.query("SELECT set_config('app.current_user_id', $1, true)", [
            context.userId ?? '',
          ]);
        }
        const tx = wrapClient(client);
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Preserve original error.
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async ping(): Promise<boolean> {
      try {
        const res = await pool.query('SELECT 1 AS ok');
        return res.rows[0]?.ok === 1;
      } catch {
        return false;
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
