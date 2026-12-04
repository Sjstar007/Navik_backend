import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { validateRequest } from '../../middleware/validate.js';
import { validatePublicHttpUrl } from '../../utils/urlSecurity.js';
export const createCorrectionReportSchema = z.object({
    opportunitySlug: z.string().trim().max(200).optional(),
    reportText: z
        .string()
        .trim()
        .min(15, 'Description must be at least 15 characters')
        .max(2000, 'Description must be at most 2000 characters'),
    sourceUrl: z
        .string()
        .trim()
        .max(500)
        .optional()
        .refine((val) => !val || validatePublicHttpUrl(val).valid, {
        message: 'Source URL must be a valid public http/https URL',
    }),
    contactEmail: z
        .string()
        .trim()
        .max(254)
        .optional()
        .refine((val) => !val || z.string().email().safeParse(val).success, {
        message: 'Invalid contact email format',
    }),
});
const correctionRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => env.NODE_ENV === 'test',
    message: {
        error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: 'Too many correction reports submitted. Please try again later.',
        },
    },
});
export const correctionReportsRouter = Router();
correctionReportsRouter.post('/correction-reports', correctionRateLimiter, validateRequest({ body: createCorrectionReportSchema }), async (req, res, next) => {
    try {
        const body = req.body;
        let opportunityId = null;
        if (body.opportunitySlug) {
            const opp = await prisma.opportunity.findFirst({
                where: {
                    slug: body.opportunitySlug,
                    publicationStatus: 'PUBLISHED',
                },
                select: { id: true },
            });
            opportunityId = opp?.id ?? null;
        }
        const created = await prisma.$transaction(async (tx) => {
            const report = await tx.correctionReport.create({
                data: {
                    opportunityId,
                    reportText: body.reportText,
                    sourceUrl: body.sourceUrl || null,
                    contactEmail: body.contactEmail || null,
                    status: 'OPEN',
                },
                select: {
                    id: true,
                    status: true,
                    createdAt: true,
                },
            });
            await tx.auditLog.create({
                data: {
                    action: 'CORRECTION_REPORT_CREATED',
                    entityType: 'CorrectionReport',
                    entityId: report.id,
                    safeMetadataJson: {
                        hasOpportunityLink: Boolean(opportunityId),
                        hasSourceUrl: Boolean(body.sourceUrl),
                    },
                },
            });
            return report;
        });
        res.status(201).json({
            data: {
                id: created.id,
                status: created.status,
                createdAt: created.createdAt.toISOString(),
                message: 'Thank you. Your correction report has been recorded for editorial review.',
            },
        });
    }
    catch (error) {
        next(error);
    }
});
//# sourceMappingURL=correctionReports.routes.js.map