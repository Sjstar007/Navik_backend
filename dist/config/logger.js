import pino from 'pino';
import { env } from './env.js';
export const logger = pino({
    name: env.APP_NAME.toLowerCase(),
    level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
    redact: {
        paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'res.headers["set-cookie"]',
            '*.password',
            '*.token',
            '*.secret',
            '*.contactEmail',
            '*.email',
        ],
        censor: '[REDACTED]',
    },
    timestamp: pino.stdTimeFunctions.isoTime,
});
//# sourceMappingURL=logger.js.map