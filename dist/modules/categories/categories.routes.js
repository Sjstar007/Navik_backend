import { Router } from 'express';
import { prisma } from '../../db/prisma.js';
const PILOT_CATEGORIES = [
    { slug: 'ssc', name: 'SSC Recruitment & Exams', group: 'pilot-jobs' },
    { slug: 'banking', name: 'Banking (IBPS & SBI)', group: 'pilot-jobs' },
    { slug: 'railways', name: 'Railways (RRB)', group: 'pilot-jobs' },
    { slug: 'rajasthan', name: 'Rajasthan State Recruitment', group: 'pilot-jobs' },
    { slug: 'haryana', name: 'Haryana State Recruitment', group: 'pilot-jobs' },
    { slug: 'exams', name: 'Exams & Calendars', group: 'lifecycle' },
    { slug: 'admit-cards', name: 'Admit Cards', group: 'lifecycle' },
    { slug: 'answer-keys', name: 'Answer Keys', group: 'lifecycle' },
    { slug: 'results', name: 'Results', group: 'lifecycle' },
    { slug: 'scholarships', name: 'Scholarships', group: 'student' },
    { slug: 'admissions', name: 'Admissions', group: 'student' },
    { slug: 'courses', name: 'Courses & Learning', group: 'student' },
    { slug: 'schemes', name: 'Public Schemes', group: 'citizen' },
];
export const categoriesRouter = Router();
categoriesRouter.get('/categories', async (_req, res, next) => {
    try {
        const counts = await prisma.opportunity.groupBy({
            by: ['category'],
            where: {
                publicationStatus: 'PUBLISHED',
                archivedAt: null,
            },
            _count: { _all: true },
        });
        const countMap = new Map();
        for (const row of counts) {
            countMap.set(row.category.toLowerCase(), row._count._all);
        }
        const categories = PILOT_CATEGORIES.map((cat) => ({
            slug: cat.slug,
            name: cat.name,
            group: cat.group,
            publishedCount: countMap.get(cat.slug) ?? 0,
        }));
        res.status(200).json({ data: categories });
    }
    catch (error) {
        next(error);
    }
});
//# sourceMappingURL=categories.routes.js.map