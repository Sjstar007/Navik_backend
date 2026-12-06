import { CampaignPlacement } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { validateRequest } from '../../middleware/validate.js';
import { createNotFoundError } from '../../utils/errors.js';
export const campaignsRouter = Router();
const listPublicCampaignsSchema = z.object({
    placement: z.nativeEnum(CampaignPlacement).optional(),
    category: z.string().trim().max(64).optional(),
});
const campaignIdParamSchema = z.object({
    id: z.string().uuid('Invalid campaign id'),
});
campaignsRouter.get('/campaigns', validateRequest({ query: listPublicCampaignsSchema }), async (req, res, next) => {
    try {
        const query = req.query;
        const now = new Date();
        const rows = await prisma.adCampaign.findMany({
            where: {
                status: 'ACTIVE',
                placement: query.placement,
                AND: [
                    {
                        OR: [{ startsAt: null }, { startsAt: { lte: now } }],
                    },
                    {
                        OR: [{ endsAt: null }, { endsAt: { gte: now } }],
                    },
                    ...(query.category
                        ? [
                            {
                                OR: [
                                    { targetCategory: null },
                                    { targetCategory: '' },
                                    { targetCategory: { equals: query.category, mode: 'insensitive' } },
                                ],
                            },
                        ]
                        : []),
                ],
            },
            orderBy: [{ priority: 'desc' }, { updatedAt: 'desc' }],
            take: 6,
        });
        res.status(200).json({
            data: rows.map((row) => ({
                id: row.id,
                title: row.title,
                sponsorName: row.sponsorName,
                description: row.description,
                ctaLabel: row.ctaLabel,
                destinationUrl: row.destinationUrl,
                categoryTag: row.categoryTag,
                targetCategory: row.targetCategory,
                placement: row.placement,
                disclosure: 'Sponsored placement — does not affect AvsarPath verification or exam ranking.',
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
campaignsRouter.post('/campaigns/:id/click', validateRequest({ params: campaignIdParamSchema }), async (req, res, next) => {
    try {
        const { id } = req.params;
        const updated = await prisma.adCampaign
            .update({
            where: { id },
            data: { clickCount: { increment: 1 } },
            select: { id: true, clickCount: true },
        })
            .catch(() => null);
        if (!updated) {
            next(createNotFoundError('Campaign not found'));
            return;
        }
        res.status(200).json({ data: updated });
    }
    catch (err) {
        next(err);
    }
});
//# sourceMappingURL=campaigns.routes.js.map