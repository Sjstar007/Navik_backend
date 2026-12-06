import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { createNotFoundError } from '../../utils/errors.js';
import { buildTokenSearchWhere } from '../../utils/searchTokens.js';
import { OPPORTUNITY_TYPES } from './opportunities.schema.js';
const POLICE_KEYWORDS = [
    'police',
    'constable',
    'sub-inspector',
    'sub inspector',
    'platoon',
    'csbc',
    'bpssc',
];
const TEACHING_KEYWORDS = ['lecturer', 'teacher', 'professor', 'nurse', 'btsc', 'htet', 'tet'];
const ENTRANCE_KEYWORDS = ['cet', 'bcece', 'board', 'hsc', 'd.el.ed', 'entrance', 'nta'];
function buildKeywordsWhere(keywords) {
    return {
        OR: keywords.flatMap((kw) => [
            { title: { contains: kw, mode: 'insensitive' } },
            { category: { contains: kw, mode: 'insensitive' } },
            { authority: { name: { contains: kw, mode: 'insensitive' } } },
            { authority: { slug: { contains: kw, mode: 'insensitive' } } },
        ]),
    };
}
function buildHomeCategoryWhere(homeCategory) {
    const policeWhere = buildKeywordsWhere(POLICE_KEYWORDS);
    const teachingWhere = buildKeywordsWhere(TEACHING_KEYWORDS);
    const entranceWhere = {
        OR: [buildKeywordsWhere(ENTRANCE_KEYWORDS), { opportunityType: 'EXAM' }],
    };
    if (homeCategory === 'police')
        return policeWhere;
    if (homeCategory === 'teaching-health') {
        return { AND: [{ NOT: policeWhere }, teachingWhere] };
    }
    if (homeCategory === 'entrance-board') {
        return { AND: [{ NOT: policeWhere }, { NOT: teachingWhere }, entranceWhere] };
    }
    return { AND: [{ NOT: policeWhere }, { NOT: teachingWhere }, { NOT: entranceWhere }] };
}
function classifyHomeCategory(item) {
    const haystack = `${item.title} ${item.authorityName} ${item.authoritySlug} ${item.category}`.toLowerCase();
    if (POLICE_KEYWORDS.some((kw) => haystack.includes(kw)))
        return 'police';
    if (TEACHING_KEYWORDS.some((kw) => haystack.includes(kw)))
        return 'teaching-health';
    if (ENTRANCE_KEYWORDS.some((kw) => haystack.includes(kw)) || item.opportunityType === 'EXAM') {
        return 'entrance-board';
    }
    return 'psc-central';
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
    if (query.excludeTypes) {
        const validTypeSet = new Set(OPPORTUNITY_TYPES);
        const excluded = query.excludeTypes
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter((s) => validTypeSet.has(s));
        if (excluded.length > 0) {
            andConditions.push({ opportunityType: { notIn: excluded } });
        }
    }
    if (query.homeCategory) {
        andConditions.push(buildHomeCategoryWhere(query.homeCategory));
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
        andConditions.push(...buildTokenSearchWhere(query.q));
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
            sourcePublishedAt: row.sourcePublishedAt?.toISOString() ?? null,
            noticeYear: row.noticeYear ?? null,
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
export async function getPublishedHomeSummary() {
    const rows = await prisma.opportunity.findMany({
        where: {
            publicationStatus: 'PUBLISHED',
            archivedAt: null,
        },
        select: {
            title: true,
            category: true,
            opportunityType: true,
            region: true,
            updatedAt: true,
            authority: {
                select: { name: true, slug: true },
            },
        },
    });
    const examRows = rows.filter((r) => r.opportunityType !== 'SCHEME' && r.opportunityType !== 'SCHOLARSHIP');
    const categoryCounts = {
        all: examRows.length,
        'psc-central': 0,
        'entrance-board': 0,
        police: 0,
        'teaching-health': 0,
    };
    const regionMap = new Map();
    let latestUpdatedMs = 0;
    for (const row of rows) {
        const updatedMs = row.updatedAt.getTime();
        if (updatedMs > latestUpdatedMs)
            latestUpdatedMs = updatedMs;
    }
    for (const row of examRows) {
        const cat = classifyHomeCategory({
            title: row.title,
            authorityName: row.authority.name,
            authoritySlug: row.authority.slug,
            category: row.category,
            opportunityType: row.opportunityType,
        });
        categoryCounts[cat] += 1;
        const reg = row.region.trim();
        if (reg) {
            regionMap.set(reg, (regionMap.get(reg) ?? 0) + 1);
        }
    }
    const regionCounts = Array.from(regionMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return {
        totalPublished: rows.length,
        examsOnlyTotal: examRows.length,
        latestUpdatedAt: latestUpdatedMs > 0 ? new Date(latestUpdatedMs).toISOString() : null,
        categoryCounts,
        regionCounts,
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