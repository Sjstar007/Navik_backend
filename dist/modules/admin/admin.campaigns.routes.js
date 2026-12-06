import { Router } from 'express';
import { prisma } from '../../db/prisma.js';
import { validateRequest } from '../../middleware/validate.js';
import { createNotFoundError } from '../../utils/errors.js';
import { updateCampaignSchema, upsertCampaignSchema, uuidParamSchema } from './admin.schema.js';
export const adminCampaignsRouter = Router();
adminCampaignsRouter.get('/campaigns', async (_req, res, next) => {
    try {
        const rows = await prisma.adCampaign.findMany({
            orderBy: [{ status: 'asc' }, { priority: 'desc' }, { updatedAt: 'desc' }],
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
                status: row.status,
                priority: row.priority,
                startsAt: row.startsAt?.toISOString() ?? null,
                endsAt: row.endsAt?.toISOString() ?? null,
                clickCount: row.clickCount,
                createdAt: row.createdAt.toISOString(),
                updatedAt: row.updatedAt.toISOString(),
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
adminCampaignsRouter.post('/campaigns', validateRequest({ body: upsertCampaignSchema }), async (req, res, next) => {
    try {
        const body = req.body;
        const actorId = req.adminUser?.sub;
        const created = await prisma.adCampaign.create({
            data: {
                title: body.title,
                sponsorName: body.sponsorName,
                description: body.description,
                ctaLabel: body.ctaLabel,
                destinationUrl: body.destinationUrl,
                categoryTag: body.categoryTag,
                targetCategory: body.targetCategory ?? null,
                placement: body.placement,
                status: body.status,
                priority: body.priority,
                startsAt: body.startsAt ?? null,
                endsAt: body.endsAt ?? null,
                createdById: actorId ?? null,
            },
        });
        await prisma.auditLog.create({
            data: {
                actorId: actorId ?? null,
                action: 'CAMPAIGN_CREATED',
                entityType: 'AD_CAMPAIGN',
                entityId: created.id,
                safeMetadataJson: {
                    title: created.title,
                    sponsorName: created.sponsorName,
                    status: created.status,
                    placement: created.placement,
                },
            },
        });
        res.status(201).json({ data: created });
    }
    catch (err) {
        next(err);
    }
});
adminCampaignsRouter.patch('/campaigns/:id', validateRequest({ params: uuidParamSchema, body: updateCampaignSchema }), async (req, res, next) => {
    try {
        const { id } = req.params;
        const body = req.body;
        const actorId = req.adminUser?.sub;
        const existing = await prisma.adCampaign.findUnique({ where: { id } });
        if (!existing) {
            next(createNotFoundError('Campaign not found'));
            return;
        }
        const updated = await prisma.adCampaign.update({
            where: { id },
            data: {
                title: body.title,
                sponsorName: body.sponsorName,
                description: body.description,
                ctaLabel: body.ctaLabel,
                destinationUrl: body.destinationUrl,
                categoryTag: body.categoryTag,
                targetCategory: body.targetCategory,
                placement: body.placement,
                status: body.status,
                priority: body.priority,
                startsAt: body.startsAt,
                endsAt: body.endsAt,
            },
        });
        await prisma.auditLog.create({
            data: {
                actorId: actorId ?? null,
                action: 'CAMPAIGN_UPDATED',
                entityType: 'AD_CAMPAIGN',
                entityId: id,
                safeMetadataJson: { status: updated.status, placement: updated.placement },
            },
        });
        res.status(200).json({ data: updated });
    }
    catch (err) {
        next(err);
    }
});
adminCampaignsRouter.delete('/campaigns/:id', validateRequest({ params: uuidParamSchema }), async (req, res, next) => {
    try {
        const { id } = req.params;
        const existing = await prisma.adCampaign.findUnique({ where: { id } });
        if (!existing) {
            next(createNotFoundError('Campaign not found'));
            return;
        }
        await prisma.adCampaign.delete({ where: { id } });
        await prisma.auditLog.create({
            data: {
                actorId: req.adminUser?.sub ?? null,
                action: 'CAMPAIGN_DELETED',
                entityType: 'AD_CAMPAIGN',
                entityId: id,
                safeMetadataJson: { title: existing.title },
            },
        });
        res.status(200).json({ data: { deleted: true, id } });
    }
    catch (err) {
        next(err);
    }
});
//# sourceMappingURL=admin.campaigns.routes.js.map