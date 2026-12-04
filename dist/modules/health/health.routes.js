import { Router } from 'express';
import { env } from '../../config/env.js';
import { checkDatabaseConnection } from '../../db/prisma.js';
export const healthRouter = Router();
healthRouter.get('/health', (_req, res) => {
    res.status(200).json({
        data: {
            status: 'ok',
            service: env.APP_NAME,
            timezone: env.APP_TIMEZONE,
            timestamp: new Date().toISOString(),
        },
    });
});
healthRouter.get('/ready', async (_req, res) => {
    try {
        await checkDatabaseConnection();
        res.status(200).json({
            data: {
                status: 'ready',
                database: 'connected',
                timestamp: new Date().toISOString(),
            },
        });
    }
    catch {
        res.status(503).json({
            error: {
                code: 'SERVICE_UNAVAILABLE',
                message: 'Database readiness check failed',
            },
        });
    }
});
//# sourceMappingURL=health.routes.js.map