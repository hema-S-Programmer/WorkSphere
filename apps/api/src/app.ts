import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { requestIdMiddleware } from './middleware/requestId';
import { errorHandler } from './middleware/errorHandler';
import { prisma } from './lib/prisma';
import { redisCache } from './lib/redis';
import { metrics } from './lib/metrics';
import { openApiSpec } from './docs/openapi';
import { authRouter } from './modules/auth/auth.routes';
import { organizationsRouter } from './modules/organizations/organizations.routes';
import { projectsRouter } from './modules/projects/projects.routes';
import { tasksRouter } from './modules/tasks/tasks.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { auditRouter } from './modules/audit/audit.routes';
import { exportsRouter } from './modules/exports/exports.routes';
import { webhooksRouter } from './modules/webhooks/webhooks.routes';
import { drillsRouter } from './modules/drills/drills.routes';

export function createApp() {
  const app = express();

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(requestIdMiddleware);

  // Liveness & Readiness Probes
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'worksphere-api', timestamp: new Date().toISOString() });
  });

  app.get('/ready', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        status: 'ready',
        dependencies: {
          postgres: 'up',
          redis: redisCache.isHealthy() ? 'up' : 'degraded-fallback',
        },
      });
    } catch {
      res.status(503).json({
        status: 'not_ready',
        dependencies: { postgres: 'down' },
      });
    }
  });

  app.get('/metrics', (_req, res) => {
    res.json(metrics.snapshot());
  });

  // OpenAPI / Swagger Docs
  app.get('/api/v1/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Versioned REST API Routes
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/webhooks', webhooksRouter);
  app.use('/api/v1', organizationsRouter);
  app.use('/api/v1/orgs/:orgId', projectsRouter);
  app.use('/api/v1/orgs/:orgId', tasksRouter);
  app.use('/api/v1/orgs/:orgId', notificationsRouter);
  app.use('/api/v1/orgs/:orgId', auditRouter);
  app.use('/api/v1/orgs/:orgId', exportsRouter);
  app.use('/api/v1/orgs/:orgId', drillsRouter);

  app.use((req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: `Route ${req.method} ${req.originalUrl} not found`,
        requestId: req.requestId,
      },
    });
  });

  app.use(errorHandler);
  return app;
}
