import { config } from '../config.js';
import { createMysqlDatabase } from './mysql.js';
import { createPostgresDatabase } from './postgres.js';
import type { SqlDatabase } from './types.js';

export function createDatabase(): SqlDatabase {
  if (config.dbClient === 'postgres') {
    return createPostgresDatabase(config.databaseUrl!, config.databaseSsl);
  }
  return createMysqlDatabase(config.mysql);
}

export const db: SqlDatabase = createDatabase();
