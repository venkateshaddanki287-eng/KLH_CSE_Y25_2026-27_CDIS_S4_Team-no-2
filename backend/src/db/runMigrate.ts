import { db } from './index.js';
import { runMigrations } from './migrate.js';
import { logger } from '../lib/logger.js';

try {
  const applied = await runMigrations(db);
  logger.info('Migrations complete', { appliedCount: applied.length, client: db.client });
} finally {
  await db.close();
}
