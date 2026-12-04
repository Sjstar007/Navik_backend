import { ZodError } from 'zod';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/errors.js';
export function errorHandler(err, req, res, _next) {
    const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
    if (err instanceof AppError) {
        res.status(err.statusCode).json({
            error: {
                code: err.code,
                message: err.message,
                ...(err.details !== undefined ? { details: err.details } : {}),
                requestId,
            },
        });
        return;
    }
    if (err instanceof ZodError) {
        res.status(400).json({
            error: {
                code: 'VALIDATION_ERROR',
                message: 'Request validation failed',
                details: err.flatten(),
                requestId,
            },
        });
        return;
    }
    logger.error({
        err,
        requestId,
        method: req.method,
        path: req.originalUrl,
    }, 'Unhandled server error');
    res.status(500).json({
        error: {
            code: 'INTERNAL_SERVER_ERROR',
            message: 'An unexpected error occurred',
            requestId,
        },
    });
}
//# sourceMappingURL=errorHandler.js.map