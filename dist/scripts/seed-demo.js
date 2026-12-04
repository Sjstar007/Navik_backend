import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { disconnectPrisma, prisma } from '../db/prisma.js';
/**
 * LOCAL DEVELOPMENT DEMO SEED ONLY.
 * Strictly blocked in production per doc/README.md and doc/technical_requirement.md.
 */
async function run() {
    if (env.NODE_ENV === 'production') {
        throw new Error('Refusing to seed sample demo records in production environment.');
    }
    const demoAuthorities = [
        {
            slug: 'ssc',
            name: 'Staff Selection Commission',
            shortName: 'SSC',
            authorityType: 'Central Recruitment Commission',
            officialDomain: 'ssc.gov.in',
            region: 'All India',
            description: 'Conducts recruitment exams for central ministries and departments.',
        },
        {
            slug: 'ibps',
            name: 'Institute of Banking Personnel Selection',
            shortName: 'IBPS',
            authorityType: 'Banking Recruitment Agency',
            officialDomain: 'ibps.in',
            region: 'All India',
            description: 'Common recruitment agency for public sector banks.',
        },
        {
            slug: 'rrb',
            name: 'Railway Recruitment Boards',
            shortName: 'RRB',
            authorityType: 'Central Ministry Board',
            officialDomain: 'rrbcdg.gov.in',
            region: 'All India',
            description: 'Official recruitment boards for Indian Railways.',
        },
    ];
    const authorityIds = new Map();
    for (const auth of demoAuthorities) {
        const saved = await prisma.authority.upsert({
            where: { slug: auth.slug },
            update: auth,
            create: auth,
        });
        authorityIds.set(auth.slug, saved.id);
    }
    await prisma.opportunity.upsert({
        where: { slug: 'sample-ssc-cgl-examination-preview' },
        update: {},
        create: {
            externalId: 'DEMO-SSC-CGL-2026',
            slug: 'sample-ssc-cgl-examination-preview',
            title: '[Sample Preview] SSC Combined Graduate Level (CGL) Examination Notice',
            opportunityType: 'JOB',
            category: 'ssc',
            authorityId: authorityIds.get('ssc'),
            region: 'All India',
            noticeNumber: 'SAMPLE-SSC-CGL-01',
            noticeYear: 2026,
            qualification: 'Graduate',
            summary: 'Clearly labelled local development demo record. Never treat sample data as a live notice.',
            eligibilitySummary: 'Bachelor degree from a recognized university (demo placeholder).',
            officialSourceUrl: 'https://ssc.gov.in/',
            officialActionUrl: 'https://ssc.gov.in/',
            officialActionLabel: 'Visit SSC Official Portal',
            sourceTitle: 'Staff Selection Commission Official Portal (Demo Reference)',
            publicationStatus: 'PUBLISHED',
            lifecycleStatus: 'APPLICATION_OPEN',
            confidenceStatus: 'VERIFIED',
            isTentative: false,
            publishedAt: new Date('2026-12-01T06:00:00.000Z'),
            applicationOpenAt: new Date('2026-12-01T04:30:00.000Z'),
            applicationCloseAt: new Date('2026-12-28T17:30:00.000Z'),
            machineCheckedAt: new Date('2026-12-04T10:00:00.000Z'),
            humanVerifiedAt: new Date('2026-12-04T09:30:00.000Z'),
        },
    });
    logger.info('Demo preview seed complete (non-production only)');
}
run()
    .catch((error) => {
    logger.error({ error }, 'Demo seed failed');
    process.exitCode = 1;
})
    .finally(async () => {
    await disconnectPrisma();
});
//# sourceMappingURL=seed-demo.js.map