import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import type { SqlDatabase } from './db/types.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { createTelemetryMiddleware } from './lib/telemetry.js';
import { createAuditRouter } from './routes/audit.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createDocumentRouter } from './routes/document.routes.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createMemberRouter } from './routes/member.routes.js';
import { createOrgRouter } from './routes/org.routes.js';
import { createProjectRouter } from './routes/project.routes.js';
import { createTaskRouter } from './routes/task.routes.js';
import { createWorkspaceRouter } from './routes/workspace.routes.js';

export function createApp(db: SqlDatabase) {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || config.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(requestIdMiddleware);
  app.use(
    createTelemetryMiddleware({
      emitEmf: config.cloudWatch.emfEnabled,
      namespace: config.cloudWatch.namespace,
      environment: config.nodeEnv,
    }),
  );

  const api = express.Router();
  api.use(createHealthRouter(db));
  api.use(createAuthRouter(db));
  api.use(createOrgRouter(db));
  api.use(createMemberRouter(db));
  api.use(createWorkspaceRouter(db));
  api.use(createProjectRouter(db));
  api.use(createTaskRouter(db));
  api.use(createDocumentRouter(db));
  api.use(createAuditRouter(db));

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
