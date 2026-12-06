import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import { addCorrigendum, addOpportunityEvent, addPreviousYearPaper, bulkDeleteOpportunities, bulkPublishOpportunities, bulkUpdateOpportunities, cloneOpportunityNextCycle, createAdminOpportunity, deleteAdminOpportunity, deleteCorrigendum, deleteOpportunityEvent, deletePreviousYearPaper, getAdminOpportunityById, getAdminOverviewStats, listAdminOpportunities, updateAdminOpportunity, } from './admin.opportunities.service.js';
import { bulkDeleteSchema, bulkPublishSchema, bulkUpdateOpportunitySchema, corrParamsSchema, createCorrigendumSchema, createEventSchema, createPaperSchema, eventParamsSchema, listAdminOpportunitiesSchema, paperParamsSchema, updateOpportunitySchema, upsertOpportunitySchema, uuidParamSchema, } from './admin.schema.js';
export const adminOpportunitiesRouter = Router();
adminOpportunitiesRouter.get('/overview', async (_req, res, next) => {
    try {
        const stats = await getAdminOverviewStats();
        res.status(200).json({ data: stats });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.get('/opportunities', validateRequest({ query: listAdminOpportunitiesSchema }), async (req, res, next) => {
    try {
        const query = req.query;
        const data = await listAdminOpportunities(query);
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.get('/opportunities/:id', validateRequest({ params: uuidParamSchema }), async (req, res, next) => {
    try {
        const { id } = req.params;
        const data = await getAdminOpportunityById(id);
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.post('/opportunities', validateRequest({ body: upsertOpportunitySchema }), async (req, res, next) => {
    try {
        const body = req.body;
        const data = await createAdminOpportunity(body, req.adminUser?.sub);
        res.status(201).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.patch('/opportunities/:id', validateRequest({ params: uuidParamSchema, body: updateOpportunitySchema }), async (req, res, next) => {
    try {
        const { id } = req.params;
        const body = req.body;
        const data = await updateAdminOpportunity(id, body, req.adminUser?.sub);
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.post('/opportunities/bulk-publish', validateRequest({ body: bulkPublishSchema }), async (req, res, next) => {
    try {
        const { ids } = req.body;
        const data = await bulkPublishOpportunities(ids, req.adminUser?.sub);
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.post('/opportunities/bulk-update', validateRequest({ body: bulkUpdateOpportunitySchema }), async (req, res, next) => {
    try {
        const body = req.body;
        const data = await bulkUpdateOpportunities(body, req.adminUser?.sub);
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.post('/opportunities/bulk-delete', validateRequest({ body: bulkDeleteSchema }), async (req, res, next) => {
    try {
        const { ids } = req.body;
        const data = await bulkDeleteOpportunities(ids, req.adminUser?.sub);
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.delete('/opportunities/:id', validateRequest({ params: uuidParamSchema }), async (req, res, next) => {
    try {
        const { id } = req.params;
        const data = await deleteAdminOpportunity(id, req.adminUser?.sub);
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.post('/opportunities/:id/clone', validateRequest({ params: uuidParamSchema }), async (req, res, next) => {
    try {
        const { id } = req.params;
        const data = await cloneOpportunityNextCycle(id, req.adminUser?.sub);
        res.status(201).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.post('/opportunities/:id/papers', validateRequest({ params: uuidParamSchema, body: createPaperSchema }), async (req, res, next) => {
    try {
        const { id } = req.params;
        const body = req.body;
        const data = await addPreviousYearPaper(id, body, req.adminUser?.sub);
        res.status(201).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.delete('/opportunities/:id/papers/:paperId', validateRequest({ params: paperParamsSchema }), async (req, res, next) => {
    try {
        const { id, paperId } = req.params;
        const data = await deletePreviousYearPaper(id, paperId, req.adminUser?.sub);
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.post('/opportunities/:id/events', validateRequest({ params: uuidParamSchema, body: createEventSchema }), async (req, res, next) => {
    try {
        const { id } = req.params;
        const body = req.body;
        const data = await addOpportunityEvent(id, body, req.adminUser?.sub);
        res.status(201).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.delete('/opportunities/:id/events/:eventId', validateRequest({ params: eventParamsSchema }), async (req, res, next) => {
    try {
        const { id, eventId } = req.params;
        const data = await deleteOpportunityEvent(id, eventId);
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.post('/opportunities/:id/corrigenda', validateRequest({ params: uuidParamSchema, body: createCorrigendumSchema }), async (req, res, next) => {
    try {
        const { id } = req.params;
        const body = req.body;
        const data = await addCorrigendum(id, body, req.adminUser?.sub);
        res.status(201).json({ data });
    }
    catch (err) {
        next(err);
    }
});
adminOpportunitiesRouter.delete('/opportunities/:id/corrigenda/:corrId', validateRequest({ params: corrParamsSchema }), async (req, res, next) => {
    try {
        const { id, corrId } = req.params;
        const data = await deleteCorrigendum(id, corrId);
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
});
//# sourceMappingURL=admin.opportunities.routes.js.map