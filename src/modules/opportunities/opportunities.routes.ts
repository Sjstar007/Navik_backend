import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import {
  listOpportunitiesQuerySchema,
  opportunitySlugParamSchema,
  type ListOpportunitiesQuery,
} from './opportunities.schema.js';
import {
  getPublishedHomeSummary,
  getPublishedOpportunityBySlug,
  listPublishedOpportunities,
} from './opportunities.service.js';

export const opportunitiesRouter = Router();

opportunitiesRouter.get('/opportunities/summary', async (_req, res, next) => {
  try {
    const summary = await getPublishedHomeSummary();
    res.status(200).json({ data: summary });
  } catch (error) {
    next(error);
  }
});

opportunitiesRouter.get(
  '/opportunities',
  validateRequest({ query: listOpportunitiesQuerySchema }),
  async (req, res, next) => {
    try {
      const query = req.query as unknown as ListOpportunitiesQuery;
      const result = await listPublishedOpportunities(query);
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  },
);

opportunitiesRouter.get(
  '/opportunities/:slug',
  validateRequest({ params: opportunitySlugParamSchema }),
  async (req, res, next) => {
    try {
      const slug = req.params.slug ?? '';
      const detail = await getPublishedOpportunityBySlug(slug);
      res.status(200).json({ data: detail });
    } catch (error) {
      next(error);
    }
  },
);
