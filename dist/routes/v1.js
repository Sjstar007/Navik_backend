import { Router } from 'express';
import { env } from '../config/env.js';
import { adminRouter } from '../modules/admin/admin.router.js';
import { authoritiesRouter } from '../modules/authorities/authorities.routes.js';
import { campaignsRouter } from '../modules/campaigns/campaigns.routes.js';
import { categoriesRouter } from '../modules/categories/categories.routes.js';
import { correctionReportsRouter } from '../modules/correction-reports/correctionReports.routes.js';
import { eventsRouter } from '../modules/events/events.routes.js';
import { healthRouter } from '../modules/health/health.routes.js';
import { opportunitiesRouter } from '../modules/opportunities/opportunities.routes.js';
export const v1Router = Router();
v1Router.use(healthRouter);
v1Router.use(opportunitiesRouter);
v1Router.use(categoriesRouter);
v1Router.use(authoritiesRouter);
v1Router.use(eventsRouter);
v1Router.use(correctionReportsRouter);
v1Router.use(campaignsRouter);
v1Router.use('/admin', adminRouter);
v1Router.get('/meta', (_req, res) => {
    res.status(200).json({
        data: {
            name: env.APP_NAME,
            apiVersion: 'v1',
            phase: 'phase-1-public',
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
            version: '1.0.0',
            description: 'Phase 1 public discovery API for AvsarPath. Only PUBLISHED and non-archived opportunities are exposed.',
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
            '/opportunities': {
                get: {
                    summary: 'List and search published opportunities',
                    parameters: [
                        { name: 'q', in: 'query', schema: { type: 'string' } },
                        { name: 'category', in: 'query', schema: { type: 'string' } },
                        { name: 'authority', in: 'query', schema: { type: 'string' } },
                        { name: 'region', in: 'query', schema: { type: 'string' } },
                        { name: 'type', in: 'query', schema: { type: 'string' } },
                        { name: 'status', in: 'query', schema: { type: 'string' } },
                        { name: 'qualification', in: 'query', schema: { type: 'string' } },
                        {
                            name: 'sort',
                            in: 'query',
                            schema: { type: 'string', enum: ['updated', 'deadline', 'published'] },
                        },
                        { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } },
                        { name: 'pageSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } },
                    ],
                    responses: {
                        '200': { description: 'Paginated published opportunities' },
                        '400': { description: 'Invalid query parameters' },
                    },
                },
            },
            '/opportunities/{slug}': {
                get: {
                    summary: 'Get a single published opportunity by slug',
                    parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
                    responses: {
                        '200': { description: 'Published opportunity detail with provenance and timeline' },
                        '404': { description: 'Opportunity not found or not published' },
                    },
                },
            },
            '/categories': {
                get: {
                    summary: 'List public categories with published opportunity counts',
                    responses: { '200': { description: 'Categories list' } },
                },
            },
            '/authorities': {
                get: {
                    summary: 'List active official authorities',
                    responses: { '200': { description: 'Authorities list' } },
                },
            },
            '/authorities/{slug}': {
                get: {
                    summary: 'Get authority profile and verified public endpoints',
                    parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
                    responses: {
                        '200': { description: 'Authority profile' },
                        '404': { description: 'Authority not found' },
                    },
                },
            },
            '/events': {
                get: {
                    summary: 'List lifecycle events belonging to published opportunities',
                    parameters: [
                        { name: 'opportunitySlug', in: 'query', schema: { type: 'string' } },
                        { name: 'type', in: 'query', schema: { type: 'string' } },
                        { name: 'upcoming', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
                        { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } },
                        { name: 'pageSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } },
                    ],
                    responses: { '200': { description: 'Paginated lifecycle events' } },
                },
            },
            '/correction-reports': {
                post: {
                    summary: 'Submit a correction report for editorial triage',
                    responses: {
                        '201': { description: 'Correction report created' },
                        '400': { description: 'Validation error' },
                        '429': { description: 'Rate limit exceeded' },
                    },
                },
            },
        },
    });
});
//# sourceMappingURL=v1.js.map