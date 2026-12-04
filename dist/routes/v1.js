import { Router } from 'express';
import { env } from '../config/env.js';
import { healthRouter } from '../modules/health/health.routes.js';
export const v1Router = Router();
v1Router.use(healthRouter);
v1Router.get('/meta', (_req, res) => {
    res.status(200).json({
        data: {
            name: env.APP_NAME,
            apiVersion: 'v1',
            phase: 'phase-1-foundation',
            timezone: env.APP_TIMEZONE,
            disclaimer: 'Independent Indian public-opportunity information platform. Not a government website.',
        },
    });
});
v1Router.get('/openapi.json', (_req, res) => {
    res.status(200).json({
        openapi: '3.1.0',
        info: {
            title: `${env.APP_NAME} Public API`,
            version: '0.1.0',
            description: 'Baseline OpenAPI contract for Navik Phase 1 public APIs. Resource endpoints will be added incrementally.',
        },
        servers: [{ url: '/api/v1' }],
        paths: {
            '/health': {
                get: {
                    summary: 'Liveness probe',
                    responses: { '200': { description: 'Service is running' } },
                },
            },
            '/ready': {
                get: {
                    summary: 'Readiness probe including PostgreSQL check',
                    responses: {
                        '200': { description: 'Service and database are ready' },
                        '503': { description: 'Database unavailable' },
                    },
                },
            },
            '/meta': {
                get: {
                    summary: 'Platform metadata and independent-platform notice',
                    responses: { '200': { description: 'Metadata envelope' } },
                },
            },
        },
    });
});
// Phase 1 public modules to be mounted here when feature implementation begins:
// - /opportunities
// - /categories
// - /authorities
// - /events
// - /correction-reports
//# sourceMappingURL=v1.js.map