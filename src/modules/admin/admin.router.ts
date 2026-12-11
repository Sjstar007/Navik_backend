import { Router } from 'express';
import { requireAdminAuth } from '../../utils/adminAuth.js';
import { adminAuthRouter } from './admin.auth.routes.js';
import { adminCampaignsRouter } from './admin.campaigns.routes.js';
import { adminImportRouter } from './admin.import.routes.js';
import { adminOpportunitiesRouter } from './admin.opportunities.routes.js';
import { adminOpsRouter } from './admin.ops.routes.js';

import { adminAuthorityTranslationRouter } from '../translations/authority-translations.routes.js';

import { adminOpportunityTranslationRouter } from '../translations/opportunity-translations.routes.js';

export const adminRouter = Router();

// Public login route (rate-limited, scrypt verified); all other /admin/* routes require Bearer JWT
adminRouter.use(adminAuthRouter);
adminRouter.use(requireAdminAuth, adminOpportunitiesRouter);
adminRouter.use(requireAdminAuth, adminImportRouter);
adminRouter.use(requireAdminAuth, adminCampaignsRouter);
adminRouter.use(requireAdminAuth, adminOpsRouter);
adminRouter.use(requireAdminAuth, adminAuthorityTranslationRouter);
adminRouter.use(requireAdminAuth, adminOpportunityTranslationRouter);
