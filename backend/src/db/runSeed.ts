import { config } from '../config.js';
import { db } from './index.js';
import { runMigrations } from './migrate.js';
import { seedDatabase } from './seed.js';
import { logger } from '../lib/logger.js';

try {
  await runMigrations(db);
  const force = process.argv.includes('--force');
  const seeded = await seedDatabase(db, config.demoUserPassword, { force });
  logger.info(seeded ? 'Seed complete' : 'Database already contains data; skipped seed (use --force to insert missing sample rows)', {
    client: db.client,
  });
} finally {
  await db.close();
}
