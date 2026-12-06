import { Prisma } from '@prisma/client';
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
    catch (error) {
        const message = error instanceof Error ? error.message : '';
        const databaseCode = error instanceof Prisma.PrismaClientInitializationError
            ? error.errorCode
            : error instanceof Prisma.PrismaClientKnownRequestError
                ? error.code
                : undefined;
        const databaseReason = /authentication failed|invalid credentials|wrong password/i.test(message)
            ? 'authentication'
            : /can.t reach|timed out|connect|dns/i.test(message)
                ? 'connection'
                : 'query';
        res.status(503).json({
            error: {
                code: 'SERVICE_UNAVAILABLE',
                message: 'Database readiness check failed',
                ...(env.NODE_ENV === 'development' ? { details: { databaseCode, databaseReason } } : {}),
            },
        });
    }
});
//# sourceMappingURL=health.routes.js.map