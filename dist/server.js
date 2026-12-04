import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { disconnectPrisma } from './db/prisma.js';
const app = createApp();
const server = app.listen(env.PORT, () => {
    logger.info({
        port: env.PORT,
        environment: env.NODE_ENV,
        timezone: env.APP_TIMEZONE,
    }, `${env.APP_NAME} backend API listening`);
});
async function shutdown(signal) {
    logger.info({ signal }, 'Shutting down backend server gracefully');
    server.close(async () => {
        await disconnectPrisma();
        logger.info('HTTP server and database connections closed');
        process.exit(0);
    });
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
//# sourceMappingURL=server.js.map