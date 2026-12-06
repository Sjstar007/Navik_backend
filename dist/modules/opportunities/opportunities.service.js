import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { createNotFoundError } from '../../utils/errors.js';
const ABBREVIATION_EXPANSIONS = {
    cgl: ['combined graduate level', 'ssc'],
    ibps: ['institute of banking personnel selection', 'banking'],
    sbi: ['state bank of india', 'banking'],
    rrb: ['railway recruitment', 'railways', 'ntpc'],
    rpsc: ['rajasthan public service commission', 'rajasthan'],
    hssc: ['haryana staff selection commission', 'haryana'],
    nsp: ['national scholarship portal', 'scholarship'],
};
function expandSearchTokens(rawQuery) {
    const tokens = rawQuery.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
    return tokens.map((token) => {
        const expansions = ABBREVIATION_EXPANSIONS[token] ?? [];
        return [token, ...expansions];
    });
}
function deriveImportantDate(opp) {
    if (opp.applicationCloseAt) {
        return {
            importantDate: opp.applicationCloseAt.toISOString(),
            importantDateLabel: opp.lifecycleStatus === 'APPLICATION_CLOSED' ? 'Closed on' : 'Application closing date',
        };
    }
    if (opp.applicationOpenAt) {
        return {
            importantDate: opp.applicationOpenAt.toISOString(),
            importantDateLabel: 'Application opening date',
        };
    }
    if (opp.publishedAt) {
        return {
            importantDate: opp.publishedAt.toISOString(),
            importantDateLabel: 'Published date',
        };
    }
    return { importantDate: null, importantDateLabel: null };
}
export function buildPublicOpportunityWhere(query) {
    const andConditions = [
        // Hard publication gate: never expose DRAFT, NEEDS_REVIEW, APPROVED, REJECTED, or archived items
        { publicationStatus: 'PUBLISHED' },
        { archivedAt: null },
    ];
    if (query.category) {
        andConditions.push({
            category: { equals: query.category, mode: 'insensitive' },
        });
    }
    if (query.authority) {
        andConditions.push({
            authority: {
                slug: { equals: query.authority, mode: 'insensitive' },
            },
        });
    }
    if (query.region) {
        andConditions.push({
            region: { startsWith: query.region, mode: 'insensitive' },
        });
    }
    if (query.type) {
        andConditions.push({ opportunityType: query.type });
    }
    if (query.status) {
        andConditions.push({ lifecycleStatus: query.status });
    }
    if (query.qualification) {
        const qualLower = query.qualification.toLowerCase();
        const qualTermsMap = {
            graduate: ['graduat', 'bachelor', 'degree'],
            '12th pass': ['12', '10+2', 'intermediate', 'senior secondary'],
            '10th pass': ['10th', 'class 10', 'matric'],
            'post graduate': ['post graduate', 'master', 'm.sc', 'm.a'],
            'iti / diploma': ['iti', 'diploma', 'd.el.ed'],
        };
        const terms = qualTermsMap[qualLower] ?? [query.qualification];
        andConditions.push({
            OR: terms.map((term) => ({
                qualification: { contains: term, mode: 'insensitive' },
            })),
        });
    }
    if (query.q) {
        const tokenGroups = expandSearchTokens(query.q);
        for (const group of tokenGroups) {
            if (group[0] === 'ssc') {
                andConditions.push({ authority: { slug: { equals: 'ssc', mode: 'insensitive' } } });
                continue;
            }
            andConditions.push({
                OR: group.flatMap((term) => [
                    { title: { contains: term, mode: 'insensitive' } },
                    { summary: { contains: term, mode: 'insensitive' } },
                    { noticeNumber: { contains: term, mode: 'insensitive' } },
                    { qualification: { contains: term, mode: 'insensitive' } },
                    { category: { contains: term, mode: 'insensitive' } },
                    { authority: { name: { contains: term, mode: 'insensitive' } } },
                    { authority: { slug: { contains: term, mode: 'insensitive' } } },
                ]),
            });
        }
    }
    return { AND: andConditions };
}
function buildOrderBy(sort) {
    if (sort === 'deadline') {
        return [
            { applicationCloseAt: { sort: 'asc', nulls: 'last' } },
            { updatedAt: 'desc' },
            { id: 'asc' },
        ];
    }
    if (sort === 'published') {
        return [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }, { id: 'asc' }];
    }
    return [{ updatedAt: 'desc' }, { id: 'asc' }];
}
export async function listPublishedOpportunities(query) {
    const where = buildPublicOpportunityWhere(query);
    const skip = (query.page - 1) * query.pageSize;
    const [rows, total] = await Promise.all([
        prisma.opportunity.findMany({
            where,
            orderBy: buildOrderBy(query.sort),
            skip,
            take: query.pageSize,
            include: {
                authority: {
                    select: {
                        slug: true,
                        name: true,
                        shortName: true,
                    },
                },
            },
        }),
        prisma.opportunity.count({ where }),
    ]);
    const items = rows.map((row) => {
        const { importantDate, importantDateLabel } = deriveImportantDate(row);
        return {
            id: row.id,
            slug: row.slug,
            title: row.title,
            authorityName: row.authority.name,
            authoritySlug: row.authority.slug,
            category: row.category,
            opportunityType: row.opportunityType,
            region: row.region,
            qualification: row.qualification,
            lifecycleStatus: row.lifecycleStatus,
            publicationStatus: row.publicationStatus,
            confidenceStatus: row.confidenceStatus,
            importantDate,
            importantDateLabel,
            applicationOpenAt: row.applicationOpenAt?.toISOString() ?? null,
            applicationCloseAt: row.applicationCloseAt?.toISOString() ?? null,
            updatedAt: row.updatedAt.toISOString(),
            publishedAt: row.publishedAt?.toISOString() ?? null,
            humanVerifiedAt: row.humanVerifiedAt?.toISOString() ?? null,
            feeSummary: row.feeSummary,
            isTentative: row.isTentative,
            isSamplePreview: row.title.startsWith('[Sample Preview]'),
        };
    });
    return {
        items,
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
}
export async function getPublishedOpportunityBySlug(slug) {
    const row = await prisma.opportunity.findFirst({
        where: {
            slug,
            publicationStatus: 'PUBLISHED',
            archivedAt: null,
        },
        include: {
            authority: {
                select: {
                    slug: true,
                    name: true,
                    shortName: true,
                },
            },
            events: {
                orderBy: [{ eventAt: 'asc' }, { createdAt: 'asc' }],
                include: {
                    sourceEvidence: {
                        select: { url: true },
                    },
                },
            },
            corrigenda: {
                orderBy: [{ issuedAt: 'desc' }, { createdAt: 'desc' }],
                include: {
                    sourceEvidence: {
                        select: { url: true },
                    },
                },
            },
            previousYearPapers: {
                where: {
                    confidenceStatus: { not: 'WITHDRAWN' },
                },
                orderBy: [{ year: 'desc' }, { title: 'asc' }],
            },
        },
    });
    if (!row) {
        throw createNotFoundError(`Published opportunity not found for slug: ${slug}`);
    }
    const { importantDate, importantDateLabel } = deriveImportantDate(row);
    return {
        id: row.id,
        slug: row.slug,
        title: row.title,
        authorityName: row.authority.name,
        authoritySlug: row.authority.slug,
        category: row.category,
        opportunityType: row.opportunityType,
        region: row.region,
        qualification: row.qualification,
        lifecycleStatus: row.lifecycleStatus,
        publicationStatus: row.publicationStatus,
        confidenceStatus: row.confidenceStatus,
        importantDate,
        importantDateLabel,
        applicationOpenAt: row.applicationOpenAt?.toISOString() ?? null,
        applicationCloseAt: row.applicationCloseAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
        publishedAt: row.publishedAt?.toISOString() ?? null,
        humanVerifiedAt: row.humanVerifiedAt?.toISOString() ?? null,
        machineCheckedAt: row.machineCheckedAt?.toISOString() ?? null,
        isTentative: row.isTentative,
        isSamplePreview: row.title.startsWith('[Sample Preview]'),
        summary: row.summary,
        noticeNumber: row.noticeNumber,
        noticeYear: row.noticeYear,
        eligibilitySummary: row.eligibilitySummary,
        feeSummary: row.feeSummary,
        vacancySummary: row.vacancySummary,
        ageSummary: row.ageSummary,
        officialSourceUrl: row.officialSourceUrl,
        officialActionUrl: row.officialActionUrl,
        officialActionLabel: row.officialActionLabel,
        sourceTitle: row.sourceTitle ?? `${row.authority.name} Official Source`,
        sourcePublishedAt: row.sourcePublishedAt?.toISOString() ?? null,
        events: row.events.map((evt) => ({
            id: evt.id,
            eventType: evt.eventType,
            eventStatus: evt.eventStatus,
            title: evt.title ?? evt.eventType,
            eventAt: evt.eventAt?.toISOString() ?? null,
            confidenceStatus: evt.confidenceStatus,
            sourceUrl: evt.sourceEvidence?.url ?? null,
        })),
        corrigenda: row.corrigenda.map((corr) => ({
            id: corr.id,
            noticeReference: corr.noticeReference,
            issuedAt: corr.issuedAt?.toISOString() ?? null,
            summaryOfChange: corr.summaryOfChange,
            sourceUrl: corr.sourceEvidence?.url ?? null,
        })),
        previousYearPapers: (row.previousYearPapers ?? []).map((paper) => ({
            id: paper.id,
            year: paper.year,
            title: paper.title,
            paperUrl: paper.paperUrl,
            sourceTitle: paper.sourceTitle,
            confidenceStatus: paper.confidenceStatus,
        })),
        disclaimer: `${env.APP_NAME} is an independent information platform — not a government website. Always verify details on the official authority notice.`,
    };
}
//# sourceMappingURL=opportunities.service.js.map