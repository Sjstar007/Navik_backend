import { prisma } from '../../db/prisma.js';
import { createNotFoundError, createValidationError } from '../../utils/errors.js';
function slugify(input) {
    return input
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 110);
}
async function generateUniqueSlug(baseSlug) {
    const cleanBase = slugify(baseSlug) || `exam-${Date.now()}`;
    const exists = await prisma.opportunity.findUnique({
        where: { slug: cleanBase },
        select: { id: true },
    });
    if (!exists)
        return cleanBase;
    return `${cleanBase.slice(0, 96)}-${Math.random().toString(36).slice(2, 7)}`;
}
function assertPublishGate(data) {
    if (data.publicationStatus === 'PUBLISHED') {
        if (!data.officialSourceUrl || !data.officialSourceUrl.startsWith('http')) {
            throw createValidationError('Cannot publish without a valid Official Source URL.');
        }
        if (!data.summary || data.summary.trim().length < 10) {
            throw createValidationError('Cannot publish without a plain-language summary (>= 10 chars).');
        }
    }
}
export async function getAdminOverviewStats() {
    const [publishedCount, needsReviewCount, draftCount, archivedCount, openReportsCount, activeCampaignsCount, totalPapersCount, authoritiesCount, recentCheckRuns,] = await Promise.all([
        prisma.opportunity.count({ where: { publicationStatus: 'PUBLISHED', archivedAt: null } }),
        prisma.opportunity.count({ where: { publicationStatus: 'NEEDS_REVIEW', archivedAt: null } }),
        prisma.opportunity.count({ where: { publicationStatus: 'DRAFT', archivedAt: null } }),
        prisma.opportunity.count({
            where: {
                OR: [{ publicationStatus: 'ARCHIVED' }, { archivedAt: { not: null } }],
            },
        }),
        prisma.correctionReport.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] } } }),
        prisma.adCampaign.count({ where: { status: 'ACTIVE' } }),
        prisma.previousYearPaper.count(),
        prisma.authority.count({ where: { isActive: true } }),
        prisma.sourceCheckRun.findMany({
            orderBy: { startedAt: 'desc' },
            take: 25,
            select: { result: true },
        }),
    ]);
    const brokenEndpointsRecent = recentCheckRuns.filter((r) => r.result !== 'OK').length;
    return {
        publishedCount,
        needsReviewCount,
        draftCount,
        archivedCount,
        openReportsCount,
        activeCampaignsCount,
        totalPapersCount,
        authoritiesCount,
        brokenEndpointsRecent,
    };
}
export async function listAdminOpportunities(query) {
    const andConditions = [];
    if (query.publicationStatus) {
        andConditions.push({ publicationStatus: query.publicationStatus });
        if (query.publicationStatus !== 'ARCHIVED') {
            andConditions.push({ archivedAt: null });
        }
    }
    else {
        andConditions.push({ archivedAt: null });
    }
    if (query.lifecycleStatus) {
        andConditions.push({ lifecycleStatus: query.lifecycleStatus });
    }
    if (query.category) {
        andConditions.push({ category: { equals: query.category, mode: 'insensitive' } });
    }
    if (query.region) {
        andConditions.push({ region: { contains: query.region, mode: 'insensitive' } });
    }
    if (query.missingFee) {
        andConditions.push({ OR: [{ feeSummary: null }, { feeSummary: '' }] });
    }
    if (query.q) {
        const q = query.q.trim();
        andConditions.push({
            OR: [
                { title: { contains: q, mode: 'insensitive' } },
                { slug: { contains: q, mode: 'insensitive' } },
                { externalId: { contains: q, mode: 'insensitive' } },
                { noticeNumber: { contains: q, mode: 'insensitive' } },
                { authority: { name: { contains: q, mode: 'insensitive' } } },
            ],
        });
    }
    const where = andConditions.length > 0 ? { AND: andConditions } : {};
    const skip = (query.page - 1) * query.pageSize;
    const [rows, total] = await Promise.all([
        prisma.opportunity.findMany({
            where,
            skip,
            take: query.pageSize,
            orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
            include: {
                authority: { select: { id: true, name: true, shortName: true, slug: true } },
                _count: {
                    select: {
                        previousYearPapers: true,
                        events: true,
                        corrigenda: true,
                    },
                },
            },
        }),
        prisma.opportunity.count({ where }),
    ]);
    return {
        items: rows.map((row) => ({
            id: row.id,
            externalId: row.externalId,
            slug: row.slug,
            title: row.title,
            category: row.category,
            opportunityType: row.opportunityType,
            region: row.region,
            authorityId: row.authorityId,
            authorityName: row.authority.name,
            authorityShortName: row.authority.shortName,
            publicationStatus: row.publicationStatus,
            lifecycleStatus: row.lifecycleStatus,
            confidenceStatus: row.confidenceStatus,
            feeSummary: row.feeSummary,
            applicationCloseAt: row.applicationCloseAt?.toISOString() ?? null,
            humanVerifiedAt: row.humanVerifiedAt?.toISOString() ?? null,
            updatedAt: row.updatedAt.toISOString(),
            papersCount: row._count.previousYearPapers,
            eventsCount: row._count.events,
            corrigendaCount: row._count.corrigenda,
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
}
export async function getAdminOpportunityById(id) {
    const row = await prisma.opportunity.findUnique({
        where: { id },
        include: {
            authority: { select: { id: true, name: true, shortName: true, slug: true } },
            events: { orderBy: [{ eventAt: 'asc' }, { createdAt: 'asc' }] },
            corrigenda: { orderBy: [{ issuedAt: 'desc' }, { createdAt: 'desc' }] },
            previousYearPapers: { orderBy: [{ year: 'desc' }, { title: 'asc' }] },
            versions: {
                orderBy: { versionNumber: 'desc' },
                take: 15,
                include: { actor: { select: { email: true } } },
            },
        },
    });
    if (!row) {
        throw createNotFoundError('Exam / opportunity not found');
    }
    return {
        ...row,
        sourcePublishedAt: row.sourcePublishedAt?.toISOString() ?? null,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        applicationOpenAt: row.applicationOpenAt?.toISOString() ?? null,
        applicationCloseAt: row.applicationCloseAt?.toISOString() ?? null,
        machineCheckedAt: row.machineCheckedAt?.toISOString() ?? null,
        humanVerifiedAt: row.humanVerifiedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        events: row.events.map((e) => ({
            ...e,
            eventAt: e.eventAt?.toISOString() ?? null,
            createdAt: e.createdAt.toISOString(),
        })),
        corrigenda: row.corrigenda.map((c) => ({
            ...c,
            issuedAt: c.issuedAt?.toISOString() ?? null,
            createdAt: c.createdAt.toISOString(),
        })),
        previousYearPapers: row.previousYearPapers.map((p) => ({
            ...p,
            createdAt: p.createdAt.toISOString(),
        })),
        versions: row.versions.map((v) => ({
            id: v.id,
            versionNumber: v.versionNumber,
            changedFields: v.changedFieldsJson,
            previousValues: v.previousValuesJson,
            newValues: v.newValuesJson,
            changeReason: v.changeReason,
            actorEmail: v.actor?.email ?? 'System',
            createdAt: v.createdAt.toISOString(),
        })),
    };
}
export async function createAdminOpportunity(body, actorId) {
    assertPublishGate(body);
    const authority = await prisma.authority.findUnique({
        where: { id: body.authorityId },
        select: { id: true, name: true },
    });
    if (!authority) {
        throw createValidationError('Selected authority does not exist');
    }
    const slug = await generateUniqueSlug(body.slug ?? body.title);
    const now = new Date();
    const isPublished = body.publicationStatus === 'PUBLISHED';
    const created = await prisma.$transaction(async (tx) => {
        const opp = await tx.opportunity.create({
            data: {
                externalId: body.externalId ?? null,
                slug,
                title: body.title,
                opportunityType: body.opportunityType,
                category: body.category.toLowerCase(),
                authorityId: body.authorityId,
                region: body.region,
                noticeNumber: body.noticeNumber ?? null,
                noticeYear: body.noticeYear ?? null,
                qualification: body.qualification ?? null,
                summary: body.summary,
                eligibilitySummary: body.eligibilitySummary ?? null,
                feeSummary: body.feeSummary ?? null,
                vacancySummary: body.vacancySummary ?? null,
                ageSummary: body.ageSummary ?? null,
                officialSourceUrl: body.officialSourceUrl,
                officialActionUrl: body.officialActionUrl ?? body.officialSourceUrl,
                officialActionLabel: body.officialActionLabel ?? null,
                sourceTitle: body.sourceTitle ?? `${authority.name} Official Notice`,
                sourcePublishedAt: body.sourcePublishedAt ?? null,
                publicationStatus: body.publicationStatus,
                lifecycleStatus: body.lifecycleStatus,
                confidenceStatus: body.confidenceStatus,
                isTentative: body.isTentative,
                applicationOpenAt: body.applicationOpenAt ?? null,
                applicationCloseAt: body.applicationCloseAt ?? null,
                publishedAt: isPublished ? now : null,
                humanVerifiedAt: isPublished && body.confidenceStatus === 'VERIFIED' ? now : null,
                verifiedById: isPublished ? (actorId ?? null) : null,
                createdById: actorId ?? null,
                updatedById: actorId ?? null,
            },
        });
        await tx.opportunityVersion.create({
            data: {
                opportunityId: opp.id,
                versionNumber: 1,
                changedFieldsJson: ['title', 'publicationStatus', 'feeSummary', 'officialSourceUrl'],
                previousValuesJson: {},
                newValuesJson: {
                    title: opp.title,
                    publicationStatus: opp.publicationStatus,
                    feeSummary: opp.feeSummary,
                },
                changeReason: body.changeReason ?? 'Created via Admin Dashboard',
                actorId: actorId ?? null,
            },
        });
        await tx.auditLog.create({
            data: {
                actorId: actorId ?? null,
                action: 'OPPORTUNITY_CREATED',
                entityType: 'OPPORTUNITY',
                entityId: opp.id,
                safeMetadataJson: { slug: opp.slug, publicationStatus: opp.publicationStatus },
            },
        });
        return opp;
    });
    return getAdminOpportunityById(created.id);
}
const TRACKED_VERSION_KEYS = [
    'title',
    'category',
    'opportunityType',
    'region',
    'noticeNumber',
    'qualification',
    'summary',
    'eligibilitySummary',
    'feeSummary',
    'vacancySummary',
    'ageSummary',
    'officialSourceUrl',
    'officialActionUrl',
    'publicationStatus',
    'lifecycleStatus',
    'confidenceStatus',
    'applicationOpenAt',
    'applicationCloseAt',
];
export async function updateAdminOpportunity(id, body, actorId) {
    const existing = await prisma.opportunity.findUnique({ where: { id } });
    if (!existing) {
        throw createNotFoundError('Exam / opportunity not found');
    }
    const targetPubStatus = body.publicationStatus ?? existing.publicationStatus;
    assertPublishGate({
        publicationStatus: targetPubStatus,
        officialSourceUrl: body.officialSourceUrl ?? existing.officialSourceUrl,
        summary: body.summary ?? existing.summary,
    });
    const now = new Date();
    const nextConfidence = body.confidenceStatus ?? existing.confidenceStatus;
    const shouldStampVerified = targetPubStatus === 'PUBLISHED' && nextConfidence === 'VERIFIED' && !existing.humanVerifiedAt;
    const updated = await prisma.$transaction(async (tx) => {
        const row = await tx.opportunity.update({
            where: { id },
            data: {
                externalId: body.externalId !== undefined ? body.externalId : undefined,
                title: body.title,
                opportunityType: body.opportunityType,
                category: body.category ? body.category.toLowerCase() : undefined,
                authorityId: body.authorityId,
                region: body.region,
                noticeNumber: body.noticeNumber,
                noticeYear: body.noticeYear,
                qualification: body.qualification,
                summary: body.summary,
                eligibilitySummary: body.eligibilitySummary,
                feeSummary: body.feeSummary,
                vacancySummary: body.vacancySummary,
                ageSummary: body.ageSummary,
                officialSourceUrl: body.officialSourceUrl,
                officialActionUrl: body.officialActionUrl,
                officialActionLabel: body.officialActionLabel,
                sourceTitle: body.sourceTitle,
                sourcePublishedAt: body.sourcePublishedAt,
                publicationStatus: body.publicationStatus,
                lifecycleStatus: body.lifecycleStatus,
                confidenceStatus: body.confidenceStatus,
                isTentative: body.isTentative,
                applicationOpenAt: body.applicationOpenAt,
                applicationCloseAt: body.applicationCloseAt,
                publishedAt: targetPubStatus === 'PUBLISHED' && !existing.publishedAt ? now : existing.publishedAt,
                humanVerifiedAt: shouldStampVerified ? now : existing.humanVerifiedAt,
                verifiedById: shouldStampVerified ? (actorId ?? null) : existing.verifiedById,
                updatedById: actorId ?? null,
                archivedAt: targetPubStatus === 'ARCHIVED' ? (existing.archivedAt ?? now) : null,
            },
        });
        const changedFields = [];
        const prevValues = {};
        const nextValues = {};
        for (const key of TRACKED_VERSION_KEYS) {
            const before = existing[key];
            const after = row[key];
            const beforeStr = before instanceof Date ? before.toISOString() : before;
            const afterStr = after instanceof Date ? after.toISOString() : after;
            if (beforeStr !== afterStr) {
                changedFields.push(key);
                prevValues[key] = beforeStr ?? null;
                nextValues[key] = afterStr ?? null;
            }
        }
        if (changedFields.length > 0) {
            const latestVersion = await tx.opportunityVersion.findFirst({
                where: { opportunityId: id },
                orderBy: { versionNumber: 'desc' },
                select: { versionNumber: true },
            });
            await tx.opportunityVersion.create({
                data: {
                    opportunityId: id,
                    versionNumber: (latestVersion?.versionNumber ?? 0) + 1,
                    changedFieldsJson: changedFields,
                    previousValuesJson: prevValues,
                    newValuesJson: nextValues,
                    changeReason: body.changeReason ?? 'Updated via Admin Dashboard',
                    actorId: actorId ?? null,
                },
            });
        }
        await tx.auditLog.create({
            data: {
                actorId: actorId ?? null,
                action: 'OPPORTUNITY_UPDATED',
                entityType: 'OPPORTUNITY',
                entityId: id,
                safeMetadataJson: { changedFields, publicationStatus: row.publicationStatus },
            },
        });
        return row;
    });
    return getAdminOpportunityById(updated.id);
}
export async function cloneOpportunityNextCycle(id, actorId) {
    const source = await prisma.opportunity.findUnique({
        where: { id },
        include: { previousYearPapers: true },
    });
    if (!source) {
        throw createNotFoundError('Source exam not found');
    }
    const currentYear = source.noticeYear ?? new Date().getFullYear();
    const nextYear = currentYear + 1;
    const clonedTitle = source.title.includes(String(currentYear))
        ? source.title.replace(String(currentYear), String(nextYear))
        : `${source.title} (${nextYear} Cycle)`;
    const slug = await generateUniqueSlug(clonedTitle);
    const created = await prisma.$transaction(async (tx) => {
        const copy = await tx.opportunity.create({
            data: {
                slug,
                title: clonedTitle,
                opportunityType: source.opportunityType,
                category: source.category,
                authorityId: source.authorityId,
                region: source.region,
                noticeNumber: null,
                noticeYear: nextYear,
                qualification: source.qualification,
                summary: source.summary,
                eligibilitySummary: source.eligibilitySummary,
                feeSummary: source.feeSummary,
                vacancySummary: null,
                ageSummary: source.ageSummary,
                officialSourceUrl: source.officialSourceUrl,
                officialActionUrl: source.officialActionUrl,
                officialActionLabel: source.officialActionLabel,
                sourceTitle: source.sourceTitle,
                publicationStatus: 'NEEDS_REVIEW',
                lifecycleStatus: 'NOTIFIED',
                confidenceStatus: 'NEEDS_REVIEW',
                isTentative: true,
                createdById: actorId ?? null,
                updatedById: actorId ?? null,
            },
        });
        if (source.previousYearPapers.length > 0) {
            await tx.previousYearPaper.createMany({
                data: source.previousYearPapers.map((p) => ({
                    opportunityId: copy.id,
                    year: p.year,
                    title: p.title,
                    paperUrl: p.paperUrl,
                    sourceTitle: p.sourceTitle,
                    confidenceStatus: p.confidenceStatus,
                })),
                skipDuplicates: true,
            });
        }
        await tx.auditLog.create({
            data: {
                actorId: actorId ?? null,
                action: 'OPPORTUNITY_CLONED',
                entityType: 'OPPORTUNITY',
                entityId: copy.id,
                safeMetadataJson: { sourceOpportunityId: source.id, nextYear },
            },
        });
        return copy;
    });
    return getAdminOpportunityById(created.id);
}
export async function bulkPublishOpportunities(ids, actorId) {
    const candidates = await prisma.opportunity.findMany({
        where: { id: { in: ids }, archivedAt: null },
        select: {
            id: true,
            officialSourceUrl: true,
            summary: true,
            publishedAt: true,
            humanVerifiedAt: true,
        },
    });
    const publishedIds = [];
    const skippedIds = [];
    const now = new Date();
    for (const item of candidates) {
        if (!item.officialSourceUrl || !item.officialSourceUrl.startsWith('http')) {
            skippedIds.push({ id: item.id, reason: 'Missing valid officialSourceUrl' });
            continue;
        }
        if (!item.summary || item.summary.trim().length < 10) {
            skippedIds.push({ id: item.id, reason: 'Missing summary' });
            continue;
        }
        await prisma.opportunity.update({
            where: { id: item.id },
            data: {
                publicationStatus: 'PUBLISHED',
                confidenceStatus: 'VERIFIED',
                isTentative: false,
                publishedAt: item.publishedAt ?? now,
                humanVerifiedAt: item.humanVerifiedAt ?? now,
                verifiedById: actorId ?? null,
                updatedById: actorId ?? null,
            },
        });
        publishedIds.push(item.id);
    }
    if (publishedIds.length > 0) {
        await prisma.auditLog.create({
            data: {
                actorId: actorId ?? null,
                action: 'OPPORTUNITY_BULK_PUBLISHED',
                entityType: 'OPPORTUNITY',
                entityId: publishedIds[0] ?? 'bulk',
                safeMetadataJson: { count: publishedIds.length, ids: publishedIds },
            },
        });
    }
    return { publishedCount: publishedIds.length, publishedIds, skippedIds };
}
export async function bulkUpdateOpportunities(params, actorId) {
    const { ids, fields, changeReason } = params;
    if (fields.authorityId) {
        const authExists = await prisma.authority.findUnique({
            where: { id: fields.authorityId },
            select: { id: true },
        });
        if (!authExists) {
            throw createValidationError('Selected authority does not exist');
        }
    }
    const candidates = await prisma.opportunity.findMany({
        where: { id: { in: ids } },
    });
    const updatedIds = [];
    const skipped = [];
    const now = new Date();
    for (const existing of candidates) {
        const targetPubStatus = fields.publicationStatus ?? existing.publicationStatus;
        const effectiveSourceUrl = fields.officialSourceUrl ?? existing.officialSourceUrl;
        if (targetPubStatus === 'PUBLISHED') {
            if (!effectiveSourceUrl || !effectiveSourceUrl.startsWith('http')) {
                skipped.push({
                    id: existing.id,
                    title: existing.title,
                    reason: 'Missing valid officialSourceUrl',
                });
                continue;
            }
            if (!existing.summary || existing.summary.trim().length < 10) {
                skipped.push({
                    id: existing.id,
                    title: existing.title,
                    reason: 'Missing summary (>= 10 chars)',
                });
                continue;
            }
        }
        const nextConfidence = fields.confidenceStatus ?? existing.confidenceStatus;
        const shouldStampVerified = targetPubStatus === 'PUBLISHED' && nextConfidence === 'VERIFIED' && !existing.humanVerifiedAt;
        const updated = await prisma.$transaction(async (tx) => {
            const row = await tx.opportunity.update({
                where: { id: existing.id },
                data: {
                    publicationStatus: fields.publicationStatus,
                    lifecycleStatus: fields.lifecycleStatus,
                    confidenceStatus: fields.confidenceStatus,
                    isTentative: fields.isTentative,
                    category: fields.category ? fields.category.toLowerCase() : undefined,
                    region: fields.region,
                    opportunityType: fields.opportunityType,
                    authorityId: fields.authorityId,
                    feeSummary: fields.feeSummary,
                    qualification: fields.qualification,
                    eligibilitySummary: fields.eligibilitySummary,
                    vacancySummary: fields.vacancySummary,
                    ageSummary: fields.ageSummary,
                    officialSourceUrl: fields.officialSourceUrl,
                    officialActionUrl: fields.officialActionUrl,
                    applicationOpenAt: fields.applicationOpenAt,
                    applicationCloseAt: fields.applicationCloseAt,
                    noticeYear: fields.noticeYear,
                    publishedAt: targetPubStatus === 'PUBLISHED' && !existing.publishedAt ? now : existing.publishedAt,
                    humanVerifiedAt: shouldStampVerified ? now : existing.humanVerifiedAt,
                    verifiedById: shouldStampVerified ? (actorId ?? null) : existing.verifiedById,
                    updatedById: actorId ?? null,
                    archivedAt: fields.publicationStatus !== undefined
                        ? fields.publicationStatus === 'ARCHIVED'
                            ? (existing.archivedAt ?? now)
                            : null
                        : undefined,
                },
            });
            const changedFields = [];
            const prevValues = {};
            const nextValues = {};
            for (const key of TRACKED_VERSION_KEYS) {
                const before = existing[key];
                const after = row[key];
                const beforeStr = before instanceof Date ? before.toISOString() : before;
                const afterStr = after instanceof Date ? after.toISOString() : after;
                if (beforeStr !== afterStr) {
                    changedFields.push(key);
                    prevValues[key] = beforeStr ?? null;
                    nextValues[key] = afterStr ?? null;
                }
            }
            if (changedFields.length > 0) {
                const latestVersion = await tx.opportunityVersion.findFirst({
                    where: { opportunityId: existing.id },
                    orderBy: { versionNumber: 'desc' },
                    select: { versionNumber: true },
                });
                await tx.opportunityVersion.create({
                    data: {
                        opportunityId: existing.id,
                        versionNumber: (latestVersion?.versionNumber ?? 0) + 1,
                        changedFieldsJson: changedFields,
                        previousValuesJson: prevValues,
                        newValuesJson: nextValues,
                        changeReason: changeReason ?? 'Bulk edit via Admin Review Queue',
                        actorId: actorId ?? null,
                    },
                });
            }
            return row;
        });
        updatedIds.push(updated.id);
    }
    if (updatedIds.length > 0) {
        await prisma.auditLog.create({
            data: {
                actorId: actorId ?? null,
                action: 'OPPORTUNITIES_BULK_UPDATED',
                entityType: 'OPPORTUNITY',
                entityId: updatedIds[0] ?? 'bulk',
                safeMetadataJson: {
                    updatedCount: updatedIds.length,
                    skippedCount: skipped.length,
                    fields: Object.keys(fields),
                },
            },
        });
    }
    return {
        updatedCount: updatedIds.length,
        updatedIds,
        skipped,
    };
}
export async function deleteAdminOpportunity(id, actorId) {
    const existing = await prisma.opportunity.findUnique({
        where: { id },
        select: { id: true, title: true, slug: true, publicationStatus: true },
    });
    if (!existing) {
        throw createNotFoundError('Exam / opportunity not found');
    }
    await prisma.$transaction(async (tx) => {
        await tx.opportunity.delete({ where: { id } });
        await tx.auditLog.create({
            data: {
                actorId: actorId ?? null,
                action: 'OPPORTUNITY_DELETED',
                entityType: 'OPPORTUNITY',
                entityId: id,
                safeMetadataJson: {
                    title: existing.title,
                    slug: existing.slug,
                    publicationStatus: existing.publicationStatus,
                },
            },
        });
    });
    return { deleted: true, id: existing.id, title: existing.title };
}
export async function bulkDeleteOpportunities(ids, actorId) {
    const existing = await prisma.opportunity.findMany({
        where: { id: { in: ids } },
        select: { id: true, title: true, slug: true },
    });
    if (existing.length === 0) {
        return { deletedCount: 0, deletedIds: [] };
    }
    const deletedIds = existing.map((e) => e.id);
    await prisma.$transaction(async (tx) => {
        await tx.opportunity.deleteMany({ where: { id: { in: deletedIds } } });
        await tx.auditLog.create({
            data: {
                actorId: actorId ?? null,
                action: 'OPPORTUNITIES_BULK_DELETED',
                entityType: 'OPPORTUNITY',
                entityId: deletedIds[0] ?? 'bulk',
                safeMetadataJson: {
                    count: deletedIds.length,
                    ids: deletedIds,
                    titles: existing.slice(0, 10).map((e) => e.title),
                },
            },
        });
    });
    return { deletedCount: deletedIds.length, deletedIds };
}
export async function addPreviousYearPaper(opportunityId, body, actorId) {
    const opp = await prisma.opportunity.findUnique({
        where: { id: opportunityId },
        select: { id: true },
    });
    if (!opp)
        throw createNotFoundError('Exam / opportunity not found');
    const paper = await prisma.previousYearPaper.create({
        data: {
            opportunityId,
            year: body.year,
            title: body.title,
            paperUrl: body.paperUrl,
            sourceTitle: body.sourceTitle ?? null,
            confidenceStatus: body.confidenceStatus,
        },
    });
    await prisma.auditLog.create({
        data: {
            actorId: actorId ?? null,
            action: 'PYQ_ADDED',
            entityType: 'PREVIOUS_YEAR_PAPER',
            entityId: paper.id,
            safeMetadataJson: { opportunityId, year: paper.year, title: paper.title },
        },
    });
    return { ...paper, createdAt: paper.createdAt.toISOString() };
}
export async function deletePreviousYearPaper(opportunityId, paperId, actorId) {
    const existing = await prisma.previousYearPaper.findFirst({
        where: { id: paperId, opportunityId },
    });
    if (!existing)
        throw createNotFoundError('Previous year paper not found');
    await prisma.previousYearPaper.delete({ where: { id: paperId } });
    await prisma.auditLog.create({
        data: {
            actorId: actorId ?? null,
            action: 'PYQ_DELETED',
            entityType: 'PREVIOUS_YEAR_PAPER',
            entityId: paperId,
            safeMetadataJson: { opportunityId, title: existing.title },
        },
    });
    return { deleted: true, id: paperId };
}
export async function addOpportunityEvent(opportunityId, body, actorId) {
    const opp = await prisma.opportunity.findUnique({
        where: { id: opportunityId },
        select: { id: true },
    });
    if (!opp)
        throw createNotFoundError('Exam / opportunity not found');
    const evt = await prisma.opportunityEvent.create({
        data: {
            opportunityId,
            eventType: body.eventType,
            eventStatus: body.eventStatus,
            title: body.title,
            eventAt: body.eventAt ?? null,
            confidenceStatus: body.confidenceStatus,
            createdById: actorId ?? null,
        },
    });
    return {
        ...evt,
        eventAt: evt.eventAt?.toISOString() ?? null,
        createdAt: evt.createdAt.toISOString(),
    };
}
export async function deleteOpportunityEvent(opportunityId, eventId) {
    const existing = await prisma.opportunityEvent.findFirst({
        where: { id: eventId, opportunityId },
    });
    if (!existing)
        throw createNotFoundError('Event not found');
    await prisma.opportunityEvent.delete({ where: { id: eventId } });
    return { deleted: true, id: eventId };
}
export async function addCorrigendum(opportunityId, body, actorId) {
    const opp = await prisma.opportunity.findUnique({
        where: { id: opportunityId },
        select: { id: true },
    });
    if (!opp)
        throw createNotFoundError('Exam / opportunity not found');
    const corr = await prisma.corrigendum.create({
        data: {
            opportunityId,
            noticeReference: body.noticeReference,
            issuedAt: body.issuedAt ?? null,
            summaryOfChange: body.summaryOfChange,
        },
    });
    await prisma.auditLog.create({
        data: {
            actorId: actorId ?? null,
            action: 'CORRIGENDUM_ADDED',
            entityType: 'CORRIGENDUM',
            entityId: corr.id,
            safeMetadataJson: { opportunityId, noticeReference: corr.noticeReference },
        },
    });
    return {
        ...corr,
        issuedAt: corr.issuedAt?.toISOString() ?? null,
        createdAt: corr.createdAt.toISOString(),
    };
}
export async function deleteCorrigendum(opportunityId, corrId) {
    const existing = await prisma.corrigendum.findFirst({
        where: { id: corrId, opportunityId },
    });
    if (!existing)
        throw createNotFoundError('Corrigendum not found');
    await prisma.corrigendum.delete({ where: { id: corrId } });
    return { deleted: true, id: corrId };
}
//# sourceMappingURL=admin.opportunities.service.js.map