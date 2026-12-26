export type SqlValue = string | number | bigint | Uint8Array | null;

export interface SqlResult {
  changes: number;
}

export interface SqlExecutor {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: SqlValue[],
  ): Promise<T[]>;
  queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: SqlValue[],
  ): Promise<T | null>;
  execute(sql: string, params?: SqlValue[]): Promise<SqlResult>;
  execScript(sql: string): Promise<void>;
}

export interface TenantRlsContext {
  organizationId?: string | null;
  userId?: string | null;
}

export interface SqlDatabase extends SqlExecutor {
  readonly client: 'mysql' | 'postgres';
  withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>, context?: TenantRlsContext): Promise<T>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}
