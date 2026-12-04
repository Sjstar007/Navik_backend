import { logger } from '../config/logger.js';
import { disconnectPrisma, prisma } from '../db/prisma.js';
import { DEFAULT_WORKBOOK_PATH, parseMasterWorkbook } from '../utils/workbookParser.js';
async function run() {
    const workbookPath = process.argv[2] ?? DEFAULT_WORKBOOK_PATH;
    logger.info({ workbookPath }, 'Parsing master data source workbook');
    const data = await parseMasterWorkbook(workbookPath);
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
    for (const endpoint of data.sourceEndpoints) {
        const authorityId = authorityIdBySlug.get(endpoint.authoritySlug);
        if (!authorityId)
            continue;
        await prisma.sourceEndpoint.upsert({
            where: { externalCode: endpoint.externalCode },
            update: {
                authorityId,
                url: endpoint.url,
                title: endpoint.title,
                sourceType: endpoint.sourceType,
                accessMethod: endpoint.accessMethod,
                rightsEvidence: endpoint.rightsEvidence,
            },
            create: {
                externalCode: endpoint.externalCode,
                authorityId,
                url: endpoint.url,
                title: endpoint.title,
                sourceType: endpoint.sourceType,
                accessMethod: endpoint.accessMethod,
                rightsStatus: 'UNKNOWN',
                rightsEvidence: endpoint.rightsEvidence,
            },
        });
    }
    const opportunityIdByExt = new Map();
    for (const opp of data.opportunities) {
        const authorityId = authorityIdBySlug.get(opp.authoritySlug);
        if (!authorityId)
            continue;
        const saved = await prisma.opportunity.upsert({
            where: { externalId: opp.externalId },
            update: {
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
                sourceTitle: opp.sourceTitle,
                sourcePublishedAt: opp.sourcePublishedAt,
                applicationOpenAt: opp.applicationOpenAt,
                applicationCloseAt: opp.applicationCloseAt,
                machineCheckedAt: opp.machineCheckedAt,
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
                sourceTitle: opp.sourceTitle,
                sourcePublishedAt: opp.sourcePublishedAt,
                applicationOpenAt: opp.applicationOpenAt,
                applicationCloseAt: opp.applicationCloseAt,
                machineCheckedAt: opp.machineCheckedAt,
                publicationStatus: 'NEEDS_REVIEW',
                lifecycleStatus: opp.lifecycleStatus,
                confidenceStatus: opp.confidenceStatus,
                isTentative: opp.isTentative,
            },
        });
        opportunityIdByExt.set(opp.externalId, saved.id);
    }
    for (const evt of data.events) {
        const opportunityId = opportunityIdByExt.get(evt.opportunityExternalId);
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
        opportunitiesImportedAsNeedsReview: data.opportunities.length,
        events: data.events.length,
    }, 'Workbook import finished cleanly (zero unverified records auto-published)');
}
run()
    .catch((error) => {
    logger.error({ error }, 'Workbook import failed');
    process.exitCode = 1;
})
    .finally(async () => {
    await disconnectPrisma();
});
//# sourceMappingURL=import-workbook.js.map