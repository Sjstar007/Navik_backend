import { Router } from 'express';
import { requireAdminAuth } from '../../utils/adminAuth.js';
import { adminAuthRouter } from './admin.auth.routes.js';
import { adminCampaignsRouter } from './admin.campaigns.routes.js';
import { adminImportRouter } from './admin.import.routes.js';
import { adminOpportunitiesRouter } from './admin.opportunities.routes.js';
import { adminOpsRouter } from './admin.ops.routes.js';
export const adminRouter = Router();
// Public login route (rate-limited, scrypt verified); all other /admin/* routes require Bearer JWT
adminRouter.use(adminAuthRouter);
adminRouter.use(requireAdminAuth, adminOpportunitiesRouter);
adminRouter.use(requireAdminAuth, adminImportRouter);
adminRouter.use(requireAdminAuth, adminCampaignsRouter);
adminRouter.use(requireAdminAuth, adminOpsRouter);
//# sourceMappingURL=admin.router.js.map