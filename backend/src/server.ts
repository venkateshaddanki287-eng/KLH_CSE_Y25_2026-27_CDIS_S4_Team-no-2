import { createApp } from './app.js';
import { config } from './config.js';
import { db } from './db/index.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { logger } from './lib/logger.js';
import { sessionsRepo } from './repositories/sessions.repo.js';

async function bootstrap() {
  await runMigrations(db);

  if (config.autoSeed) {
    await seedDatabase(db, config.demoUserPassword);
  }

  await sessionsRepo.deleteExpired(db, new Date().toISOString());

  const app = createApp(db);
  const server = app.listen(config.port, () => {
    logger.info('CloudSpace backend server listening', {
      port: config.port,
      env: config.nodeEnv,
      dbClient: db.client,
      demoAuthEnabled: config.enableDemoAuth,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info('Shutting down backend server', { signal });
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Failed to start backend server', {
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  process.exit(1);
});
