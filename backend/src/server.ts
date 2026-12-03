import { env } from './config/env.js';
import { closeDb, ensureDbReady } from './db/pool.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';

const app = createApp();

ensureDbReady()
  .then(() => {
    const server = app.listen(env.port, () => {
      logger.info({ msg: `AgentSphere Express API listening on port ${env.port}` });
    });

    const shutdown = async (signal: string) => {
      logger.info({ msg: `Received ${signal}, shutting down gracefully...` });
      server.close(async () => {
        await closeDb();
        process.exit(0);
      });
    };

    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
  })
  .catch((err) => {
    logger.error({ err }, 'Failed to start AgentSphere API');
    process.exit(1);
  });
