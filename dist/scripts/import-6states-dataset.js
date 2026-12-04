import { logger } from '../config/logger.js';
import { disconnectPrisma, prisma } from '../db/prisma.js';
import { parseSixStatesWorkbook, SIX_STATES_WORKBOOK_PATH, } from '../utils/sixStatesWorkbookParser.js';
async function run() {
    const workbookPath = process.argv[2] ?? SIX_STATES_WORKBOOK_PATH;
    logger.info({ workbookPath }, 'Importing Navik 6-States dataset into PostgreSQL');
    const data = await parseSixStatesWorkbook(workbookPath);
    // Archive any local dev sample-preview placeholder so only real dataset records remain public
    await prisma.opportunity.updateMany({
        where: {
            externalId: { startsWith: 'DEMO-' },
            publicationStatus: 'PUBLISHED',
        },
        data: {
            publicationStatus: 'ARCHIVED',
            archivedAt: new Date(),
        },
    });
    const authorityIdBySlug = new Map();
    for (const auth of data.authorities) {
        const saved = await prisma.authority.upsert({
            where: { slug: auth.slug },
            update: {
                name: auth.name,
                shortName: auth.shortName,
                authorityType: auth.authorityType,
                officialDomain: auth.officialDomain,
                region: auth.region,
                description: auth.description,
            },
            create: {
                slug: auth.slug,
                name: auth.name,
                shortName: auth.shortName,
                authorityType: auth.authorityType,
                officialDomain: auth.officialDomain,
                region: auth.region,
                description: auth.description,
            },
        });
        authorityIdBySlug.set(auth.slug, saved.id);
    }
    for (const ep of data.sourceEndpoints) {
        const authorityId = authorityIdBySlug.get(ep.authoritySlug);
        if (!authorityId)
            continue;
        await prisma.sourceEndpoint.upsert({
            where: { externalCode: ep.externalCode },
            update: {
                authorityId,
                url: ep.url,
                title: ep.title,
                sourceType: ep.sourceType,
                accessMethod: ep.accessMethod,
                rightsEvidence: ep.rightsEvidence,
            },
            create: {
                externalCode: ep.externalCode,
                authorityId,
                url: ep.url,
                title: ep.title,
                sourceType: ep.sourceType,
                accessMethod: ep.accessMethod,
                rightsStatus: 'UNKNOWN',
                rightsEvidence: ep.rightsEvidence,
            },
        });
    }
    let publishedCount = 0;
    let needsReviewCount = 0;
    const oppIdByExt = new Map();
    const calendarExamKeys = new Set(data.events
        .filter((e) => e.eventType === 'EXAM_SCHEDULE' && e.eventAt)
        .map((e) => `${e.opportunityExternalId}:${e.eventAt.toISOString().slice(0, 10)}`));
    for (const opp of data.opportunities) {
        const authorityId = authorityIdBySlug.get(opp.authoritySlug);
        if (!authorityId)
            continue;
        if (opp.publicationStatus === 'PUBLISHED')
            publishedCount += 1;
        else
            needsReviewCount += 1;
        const saved = await prisma.opportunity.upsert({
            where: { externalId: opp.externalId },
            update: {
                slug: opp.slug,
                title: opp.title,
                category: opp.category,
                opportunityType: opp.opportunityType,
                authorityId,
                region: opp.region,
                noticeNumber: opp.noticeNumber,
                noticeYear: opp.noticeYear,
                qualification: opp.qualification,
                summary: opp.summary,
                eligibilitySummary: opp.eligibilitySummary,
                feeSummary: opp.feeSummary,
                vacancySummary: opp.vacancySummary,
                ageSummary: opp.ageSummary,
                officialSourceUrl: opp.officialSourceUrl,
                officialActionUrl: opp.officialActionUrl,
                officialActionLabel: opp.officialActionLabel,
                sourceTitle: opp.sourceTitle,
                sourcePublishedAt: opp.sourcePublishedAt,
                applicationOpenAt: opp.applicationOpenAt,
                applicationCloseAt: opp.applicationCloseAt,
                machineCheckedAt: opp.machineCheckedAt,
                humanVerifiedAt: opp.humanVerifiedAt,
                publishedAt: opp.publishedAt,
                publicationStatus: opp.publicationStatus,
                lifecycleStatus: opp.lifecycleStatus,
                confidenceStatus: opp.confidenceStatus,
                isTentative: opp.isTentative,
                archivedAt: null,
            },
            create: {
                externalId: opp.externalId,
                slug: opp.slug,
                title: opp.title,
                category: opp.category,
                opportunityType: opp.opportunityType,
                authorityId,
                region: opp.region,
                noticeNumber: opp.noticeNumber,
                noticeYear: opp.noticeYear,
                qualification: opp.qualification,
                summary: opp.summary,
                eligibilitySummary: opp.eligibilitySummary,
                feeSummary: opp.feeSummary,
                vacancySummary: opp.vacancySummary,
                ageSummary: opp.ageSummary,
                officialSourceUrl: opp.officialSourceUrl,
                officialActionUrl: opp.officialActionUrl,
                officialActionLabel: opp.officialActionLabel,
                sourceTitle: opp.sourceTitle,
                sourcePublishedAt: opp.sourcePublishedAt,
                applicationOpenAt: opp.applicationOpenAt,
                applicationCloseAt: opp.applicationCloseAt,
                machineCheckedAt: opp.machineCheckedAt,
                humanVerifiedAt: opp.humanVerifiedAt,
                publishedAt: opp.publishedAt,
                publicationStatus: opp.publicationStatus,
                lifecycleStatus: opp.lifecycleStatus,
                confidenceStatus: opp.confidenceStatus,
                isTentative: opp.isTentative,
            },
        });
        oppIdByExt.set(opp.externalId, saved.id);
        if (opp.examDateEvent) {
            const examKey = `${opp.externalId}:${opp.examDateEvent.eventAt.toISOString().slice(0, 10)}`;
            if (calendarExamKeys.has(examKey)) {
                await prisma.opportunityEvent.deleteMany({
                    where: { externalId: opp.examDateEvent.externalId },
                });
            }
            else {
                await prisma.opportunityEvent.upsert({
                    where: { externalId: opp.examDateEvent.externalId },
                    update: {
                        title: opp.examDateEvent.title,
                        eventAt: opp.examDateEvent.eventAt,
                        eventStatus: opp.examDateEvent.eventStatus,
                        confidenceStatus: opp.confidenceStatus,
                    },
                    create: {
                        externalId: opp.examDateEvent.externalId,
                        opportunityId: saved.id,
                        eventType: 'EXAM_SCHEDULE',
                        eventStatus: opp.examDateEvent.eventStatus,
                        title: opp.examDateEvent.title,
                        eventAt: opp.examDateEvent.eventAt,
                        confidenceStatus: opp.confidenceStatus,
                    },
                });
            }
        }
    }
    for (const evt of data.events) {
        const opportunityId = oppIdByExt.get(evt.opportunityExternalId);
        if (!opportunityId)
            continue;
        await prisma.opportunityEvent.upsert({
            where: { externalId: evt.externalId },
            update: {
                eventType: evt.eventType,
                eventStatus: evt.eventStatus,
                title: evt.title,
                eventAt: evt.eventAt,
                confidenceStatus: evt.confidenceStatus,
            },
            create: {
                externalId: evt.externalId,
                opportunityId,
                eventType: evt.eventType,
                eventStatus: evt.eventStatus,
                title: evt.title,
                eventAt: evt.eventAt,
                confidenceStatus: evt.confidenceStatus,
            },
        });
    }
    logger.info({
        authorities: data.authorities.length,
        sourceEndpoints: data.sourceEndpoints.length,
        totalOpportunities: data.opportunities.length,
        publishedVerified: publishedCount,
        gatedNeedsReview: needsReviewCount,
        calendarEvents: data.events.length,
    }, 'Navik 6-States dataset import complete');
}
run()
    .catch((error) => {
    logger.error({ error }, '6-States dataset import failed');
    process.exitCode = 1;
})
    .finally(async () => {
    await disconnectPrisma();
});
//# sourceMappingURL=import-6states-dataset.js.map