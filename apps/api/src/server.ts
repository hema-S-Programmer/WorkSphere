import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { redisCache } from './lib/redis';

const app = createApp();

const server = app.listen(env.API_PORT, () => {
  logger.info('api_server_started', {
    port: env.API_PORT,
    env: env.NODE_ENV,
    docsUrl: `http://localhost:${env.API_PORT}/api/v1/docs`,
  });
});

async function shutdown(signal: string) {
  logger.info('graceful_shutdown_initiated', { signal });
  server.close(async () => {
    await prisma.$disconnect().catch(() => undefined);
    await redisCache.disconnect().catch(() => undefined);
    logger.info('graceful_shutdown_complete');
    process.exit(0);
  });

  setTimeout(() => {
    logger.error('graceful_shutdown_forced_timeout');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
