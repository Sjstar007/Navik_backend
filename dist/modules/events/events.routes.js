import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { validateRequest } from '../../middleware/validate.js';
const EVENT_TYPES = [
    'NOTIFICATION',
    'APPLICATION_OPEN',
    'APPLICATION_CLOSE',
    'CORRECTION_WINDOW',
    'EXAM_SCHEDULE',
    'CITY_SLIP',
    'ADMIT_CARD',
    'ANSWER_KEY',
    'OBJECTION_WINDOW',
    'RESULT',
    'CUT_OFF',
    'REVISED_RESULT',
    'CORRIGENDUM',
    'POSTPONEMENT',
    'CANCELLATION',
];
const listEventsQuerySchema = z.object({
    opportunitySlug: z.string().trim().max(160).optional(),
    type: z.enum(EVENT_TYPES).optional(),
    upcoming: z.enum(['true', 'false']).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export const eventsRouter = Router();
eventsRouter.get('/events', validateRequest({ query: listEventsQuerySchema }), async (req, res, next) => {
    try {
        const query = req.query;
        const skip = (query.page - 1) * query.pageSize;
        const where = {
            opportunity: {
                publicationStatus: 'PUBLISHED',
                archivedAt: null,
                ...(query.opportunitySlug ? { slug: query.opportunitySlug } : {}),
            },
            ...(query.type ? { eventType: query.type } : {}),
            ...(query.upcoming === 'true' ? { eventAt: { gte: new Date() } } : {}),
        };
        const [rows, total] = await Promise.all([
            prisma.opportunityEvent.findMany({
                where,
                orderBy: [
                    { eventAt: { sort: 'asc', nulls: 'last' } },
                    { createdAt: 'desc' },
                    { id: 'asc' },
                ],
                skip,
                take: query.pageSize,
                include: {
                    opportunity: {
                        select: {
                            slug: true,
                            title: true,
                            authority: { select: { name: true, slug: true } },
                        },
                    },
                    sourceEvidence: {
                        select: { url: true },
                    },
                },
            }),
            prisma.opportunityEvent.count({ where }),
        ]);
        res.status(200).json({
            data: {
                items: rows.map((row) => ({
                    id: row.id,
                    eventType: row.eventType,
                    eventStatus: row.eventStatus,
                    title: row.title ?? row.eventType,
                    eventAt: row.eventAt?.toISOString() ?? null,
                    confidenceStatus: row.confidenceStatus,
                    sourceUrl: row.sourceEvidence?.url ?? null,
                    opportunitySlug: row.opportunity.slug,
                    opportunityTitle: row.opportunity.title,
                    authorityName: row.opportunity.authority.name,
                    authoritySlug: row.opportunity.authority.slug,
                })),
                total,
                page: query.page,
                pageSize: query.pageSize,
                totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
            },
        });
    }
    catch (error) {
        next(error);
    }
});
//# sourceMappingURL=events.routes.js.map