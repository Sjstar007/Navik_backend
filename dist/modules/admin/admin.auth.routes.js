import { Router } from 'express';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { validateRequest } from '../../middleware/validate.js';
import { adminLoginRateLimiter, requireAdminAuth, signAdminToken, verifyAdminPassword, } from '../../utils/adminAuth.js';
import { AppError } from '../../utils/errors.js';
import { adminLoginSchema } from './admin.schema.js';
export const adminAuthRouter = Router();
adminAuthRouter.post('/auth/login', adminLoginRateLimiter, validateRequest({ body: adminLoginSchema }), async (req, res, next) => {
    try {
        const { email, password } = req.body;
        const configuredHash = env.ADMIN_PASSWORD_HASH;
        if (!configuredHash) {
            next(new AppError(503, 'ADMIN_NOT_CONFIGURED', 'Admin credentials are not configured on the server.'));
            return;
        }
        const normalizedInputEmail = email.trim().toLowerCase();
        const configuredEmail = env.ADMIN_EMAIL.trim().toLowerCase();
        if (normalizedInputEmail !== configuredEmail ||
            !verifyAdminPassword(password, configuredHash)) {
            next(new AppError(401, 'INVALID_CREDENTIALS', 'Invalid admin email or password.'));
            return;
        }
        const adminUser = await prisma.user.upsert({
            where: { email: configuredEmail },
            update: {
                role: 'ADMIN',
                emailVerifiedAt: new Date(),
            },
            create: {
                email: configuredEmail,
                role: 'ADMIN',
                emailVerifiedAt: new Date(),
            },
            select: {
                id: true,
                email: true,
                role: true,
            },
        });
        await prisma.auditLog.create({
            data: {
                actorId: adminUser.id,
                action: 'ADMIN_LOGIN',
                entityType: 'USER',
                entityId: adminUser.id,
                safeMetadataJson: { method: 'credentials' },
            },
        });
        const token = signAdminToken({
            sub: adminUser.id,
            email: adminUser.email,
            role: adminUser.role,
        });
        res.status(200).json({
            data: {
                token,
                user: adminUser,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
adminAuthRouter.get('/auth/me', requireAdminAuth, (req, res) => {
    res.status(200).json({
        data: {
            user: req.adminUser,
        },
    });
});
//# sourceMappingURL=admin.auth.routes.js.map