import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { validateRequest } from '../../middleware/validate.js';
import { createNotFoundError } from '../../utils/errors.js';
const authoritySlugParam = z.object({
    slug: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .regex(/^[a-z0-9-]+$/i),
});
export const authoritiesRouter = Router();
authoritiesRouter.get('/authorities', async (_req, res, next) => {
    try {
        const rows = await prisma.authority.findMany({
            where: { isActive: true },
            orderBy: [{ name: 'asc' }],
            select: {
                slug: true,
                name: true,
                shortName: true,
                authorityType: true,
                officialDomain: true,
                region: true,
                description: true,
                updatedAt: true,
                _count: {
                    select: {
                        opportunities: {
                            where: {
                                publicationStatus: 'PUBLISHED',
                                archivedAt: null,
                            },
                        },
                    },
                },
            },
        });
        const items = rows.map((row) => ({
            slug: row.slug,
            name: row.name,
            shortName: row.shortName ?? row.name,
            authorityType: row.authorityType,
            officialDomain: row.officialDomain,
            officialUrl: `https://${row.officialDomain}/`,
            region: row.region,
            description: row.description ?? `${row.name} official portal.`,
            publishedCount: row._count.opportunities,
            updatedAt: row.updatedAt?.toISOString() ?? null,
        }));
        res.status(200).json({ data: items });
    }
    catch (error) {
        next(error);
    }
});
authoritiesRouter.get('/authorities/:slug', validateRequest({ params: authoritySlugParam }), async (req, res, next) => {
    try {
        const slug = req.params.slug ?? '';
        const row = await prisma.authority.findFirst({
            where: { slug, isActive: true },
            select: {
                slug: true,
                name: true,
                shortName: true,
                authorityType: true,
                officialDomain: true,
                region: true,
                description: true,
                sourceEndpoints: {
                    where: { isActive: true },
                    select: {
                        externalCode: true,
                        title: true,
                        url: true,
                        sourceType: true,
                        lastCheckedAt: true,
                    },
                },
            },
        });
        if (!row) {
            throw createNotFoundError(`Authority not found: ${slug}`);
        }
        res.status(200).json({
            data: {
                slug: row.slug,
                name: row.name,
                shortName: row.shortName ?? row.name,
                authorityType: row.authorityType,
                officialDomain: row.officialDomain,
                officialUrl: `https://${row.officialDomain}/`,
                region: row.region,
                description: row.description ?? `${row.name} official portal.`,
                publicEndpoints: row.sourceEndpoints.map((ep) => ({
                    code: ep.externalCode,
                    title: ep.title,
                    url: ep.url,
                    sourceType: ep.sourceType,
                    lastCheckedAt: ep.lastCheckedAt?.toISOString() ?? null,
                })),
            },
        });
    }
    catch (error) {
        next(error);
    }
});
//# sourceMappingURL=authorities.routes.js.map