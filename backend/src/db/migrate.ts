import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logger } from '../lib/logger.js';
import type { SqlDatabase } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveMigrationsDir(client: 'mysql' | 'postgres'): string {
  const candidates = [
    path.join(__dirname, 'migrations', client),
    path.resolve(__dirname, '..', '..', 'src', 'db', 'migrations', client),
    path.resolve(__dirname, '..', '..', '..', 'src', 'db', 'migrations', client),
    path.resolve(process.cwd(), 'src', 'db', 'migrations', client),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Migrations directory not found. Checked: ${candidates.join(', ')}`);
}

export async function runMigrations(db: SqlDatabase): Promise<string[]> {
  await db.execScript(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(120) PRIMARY KEY,
      applied_at VARCHAR(40) NOT NULL
    );
  `);

  const dir = resolveMigrationsDir(db.client);
  if (!fs.existsSync(dir)) {
    throw new Error(`Migrations directory not found: ${dir}`);
  }

  const files = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const appliedRows = await db.query<{ version: string }>('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.map((row) => row.version));
  const executed: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    // MySQL implicitly commits DDL statements, so execute script statements directly then record version.
    if (db.client === 'mysql') {
      await db.execScript(sql);
      await db.execute('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [
        file,
        new Date().toISOString(),
      ]);
    } else {
      await db.withTransaction(async (tx) => {
        await tx.execScript(sql);
        await tx.execute('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [
          file,
          new Date().toISOString(),
        ]);
      });
    }
    executed.push(file);
    logger.info('Applied database migration', { client: db.client, version: file });
  }

  return executed;
}
