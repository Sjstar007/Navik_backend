import { CampaignPlacement, CampaignStatus, ConfidenceStatus, CorrectionReportStatus, EventType, LifecycleStatus, OpportunityType, PublicationStatus, } from '@prisma/client';
import { z } from 'zod';
import { validatePublicHttpUrl } from '../../utils/urlSecurity.js';
const safeHttpUrlSchema = z
    .string()
    .trim()
    .url('Must be a valid http/https URL')
    .refine((val) => validatePublicHttpUrl(val).valid, {
    message: 'URL must be a public http/https website',
});
const optionalSafeUrlSchema = z
    .union([safeHttpUrlSchema, z.literal(''), z.null()])
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null));
const optionalTrimmedString = z
    .union([z.string().trim(), z.null()])
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null));
const optionalIsoDateSchema = z
    .union([
    z.string().datetime({ offset: true }),
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    z.literal(''),
    z.null(),
])
    .optional()
    .transform((val) => {
    if (!val)
        return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        return new Date(`${val}T00:00:00+05:30`);
    }
    return new Date(val);
});
export const adminLoginSchema = z.object({
    email: z.string().trim().email('Valid admin email is required'),
    password: z.string().min(4, 'Password is required').max(128),
});
export const listAdminOpportunitiesSchema = z.object({
    q: z.string().trim().max(120).optional(),
    publicationStatus: z.nativeEnum(PublicationStatus).optional(),
    lifecycleStatus: z.nativeEnum(LifecycleStatus).optional(),
    category: z.string().trim().max(64).optional(),
    region: z.string().trim().max(64).optional(),
    missingFee: z
        .enum(['true', 'false'])
        .optional()
        .transform((v) => v === 'true'),
    expiredOnly: z
        .enum(['true', 'false'])
        .optional()
        .transform((v) => v === 'true'),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export const uuidParamSchema = z.object({
    id: z.string().uuid('Invalid record ID'),
});
export const upsertOpportunitySchema = z.object({
    externalId: optionalTrimmedString,
    slug: z
        .string()
        .trim()
        .min(2)
        .max(140)
        .regex(/^[a-z0-9-]+$/i, 'Slug may only contain letters, numbers, and hyphens')
        .optional(),
    title: z.string().trim().min(4).max(240),
    opportunityType: z.nativeEnum(OpportunityType).default('EXAM'),
    category: z.string().trim().min(1).max(64),
    authorityId: z.string().uuid('Valid authority ID is required'),
    region: z.string().trim().min(1).max(64),
    noticeNumber: optionalTrimmedString,
    noticeYear: z.coerce.number().int().min(2000).max(2040).nullable().optional(),
    qualification: optionalTrimmedString,
    summary: z.string().trim().min(10, 'Summary must be at least 10 characters').max(4000),
    eligibilitySummary: optionalTrimmedString,
    feeSummary: optionalTrimmedString,
    vacancySummary: optionalTrimmedString,
    ageSummary: optionalTrimmedString,
    officialSourceUrl: safeHttpUrlSchema,
    officialActionUrl: optionalSafeUrlSchema,
    officialActionLabel: optionalTrimmedString,
    sourceTitle: optionalTrimmedString,
    sourcePublishedAt: optionalIsoDateSchema,
    publicationStatus: z.nativeEnum(PublicationStatus).default('NEEDS_REVIEW'),
    lifecycleStatus: z.nativeEnum(LifecycleStatus).default('NOTIFIED'),
    confidenceStatus: z.nativeEnum(ConfidenceStatus).default('NEEDS_REVIEW'),
    isTentative: z.boolean().default(false),
    applicationOpenAt: optionalIsoDateSchema,
    applicationCloseAt: optionalIsoDateSchema,
    changeReason: z.string().trim().max(300).optional(),
});
export const updateOpportunitySchema = upsertOpportunitySchema.partial();
export const bulkPublishSchema = z.object({
    ids: z.array(z.string().uuid()).min(1).max(100),
});
export const bulkDeleteSchema = z.object({
    ids: z.array(z.string().uuid()).min(1).max(100),
});
export const bulkUpdateOpportunitySchema = z.object({
    ids: z.array(z.string().uuid()).min(1).max(100),
    fields: z
        .object({
        publicationStatus: z.nativeEnum(PublicationStatus).optional(),
        lifecycleStatus: z.nativeEnum(LifecycleStatus).optional(),
        confidenceStatus: z.nativeEnum(ConfidenceStatus).optional(),
        isTentative: z.boolean().optional(),
        category: z.string().trim().min(1).max(64).optional(),
        region: z.string().trim().min(1).max(64).optional(),
        opportunityType: z.nativeEnum(OpportunityType).optional(),
        authorityId: z.string().uuid().optional(),
        feeSummary: optionalTrimmedString,
        qualification: optionalTrimmedString,
        eligibilitySummary: optionalTrimmedString,
        vacancySummary: optionalTrimmedString,
        ageSummary: optionalTrimmedString,
        officialSourceUrl: safeHttpUrlSchema.optional(),
        officialActionUrl: optionalSafeUrlSchema,
        applicationOpenAt: optionalIsoDateSchema,
        applicationCloseAt: optionalIsoDateSchema,
        noticeYear: z.coerce.number().int().min(2000).max(2040).nullable().optional(),
    })
        .refine((f) => Object.keys(f).length > 0, {
        message: 'Select at least one field to update.',
    }),
    changeReason: z.string().trim().max(300).optional(),
});
export const createPaperSchema = z.object({
    year: z.coerce.number().int().min(1990).max(2040),
    title: z.string().trim().min(2).max(240),
    paperUrl: safeHttpUrlSchema,
    sourceTitle: optionalTrimmedString,
    confidenceStatus: z.nativeEnum(ConfidenceStatus).default('VERIFIED'),
});
export const paperParamsSchema = z.object({
    id: z.string().uuid(),
    paperId: z.string().uuid(),
});
export const createEventSchema = z.object({
    eventType: z.nativeEnum(EventType),
    eventStatus: z.string().trim().min(2).max(120),
    title: z.string().trim().min(2).max(240),
    eventAt: optionalIsoDateSchema,
    confidenceStatus: z.nativeEnum(ConfidenceStatus).default('VERIFIED'),
});
export const eventParamsSchema = z.object({
    id: z.string().uuid(),
    eventId: z.string().uuid(),
});
export const createCorrigendumSchema = z.object({
    noticeReference: z.string().trim().min(2).max(120),
    issuedAt: optionalIsoDateSchema,
    summaryOfChange: z.string().trim().min(5).max(1000),
});
export const corrParamsSchema = z.object({
    id: z.string().uuid(),
    corrId: z.string().uuid(),
});
export const upsertCampaignSchema = z.object({
    title: z.string().trim().min(3).max(160),
    sponsorName: z.string().trim().min(2).max(120),
    description: z.string().trim().min(10).max(600),
    ctaLabel: z.string().trim().min(2).max(50).default('Explore resource'),
    destinationUrl: safeHttpUrlSchema,
    categoryTag: z.string().trim().min(2).max(50).default('Partner Resource'),
    targetCategory: optionalTrimmedString,
    placement: z.nativeEnum(CampaignPlacement).default('HOMEPAGE_SPONSORED'),
    status: z.nativeEnum(CampaignStatus).default('DRAFT'),
    priority: z.coerce.number().int().min(-100).max(1000).default(0),
    startsAt: optionalIsoDateSchema,
    endsAt: optionalIsoDateSchema,
});
export const updateCampaignSchema = upsertCampaignSchema.partial();
export const updateCorrectionReportSchema = z.object({
    status: z.nativeEnum(CorrectionReportStatus),
    resolutionNote: optionalTrimmedString,
});
export const importPayloadSchema = z.object({
    fileName: z.string().trim().min(1).max(200),
    format: z.enum(['csv', 'xlsx']),
    content: z.string().min(1),
    autoPublishVerified: z.boolean().default(false),
});
//# sourceMappingURL=admin.schema.js.map