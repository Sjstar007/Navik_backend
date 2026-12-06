import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { validateRequest } from '../../middleware/validate.js';
import type { AuthenticatedAdminRequest } from '../../utils/adminAuth.js';
import { createNotFoundError } from '../../utils/errors.js';
import { validatePublicHttpUrl } from '../../utils/urlSecurity.js';
import { updateCorrectionReportSchema, uuidParamSchema } from './admin.schema.js';

export const adminOpsRouter = Router();

adminOpsRouter.get('/authorities', async (_req, res, next) => {
  try {
    const authorities = await prisma.authority.findMany({
      where: { isActive: true },
      orderBy: [{ name: 'asc' }],
      select: {
        id: true,
        slug: true,
        name: true,
        shortName: true,
        region: true,
        officialDomain: true,
      },
    });
    res.status(200).json({ data: authorities });
  } catch (err) {
    next(err);
  }
});

const optionalPaginationQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

adminOpsRouter.get(
  '/correction-reports',
  validateRequest({ query: optionalPaginationQuery }),
  async (req, res, next) => {
    try {
      const { page, pageSize } = req.query as unknown as z.infer<typeof optionalPaginationQuery>;
      const mapped = (
        rows: Array<{
          id: string;
          opportunityId: string | null;
          reportText: string;
          sourceUrl: string | null;
          contactEmail: string | null;
          status: string;
          resolutionNote: string | null;
          createdAt: Date;
          resolvedAt: Date | null;
          opportunity: { id: string; slug: string; title: string } | null;
        }>,
      ) =>
        rows.map((r) => ({
          id: r.id,
          opportunityId: r.opportunityId,
          opportunityTitle: r.opportunity?.title ?? null,
          opportunitySlug: r.opportunity?.slug ?? null,
          reportText: r.reportText,
          sourceUrl: r.sourceUrl,
          contactEmail: r.contactEmail,
          status: r.status,
          resolutionNote: r.resolutionNote,
          createdAt: r.createdAt.toISOString(),
          resolvedAt: r.resolvedAt?.toISOString() ?? null,
        }));

      if (page === undefined) {
        const reports = await prisma.correctionReport.findMany({
          orderBy: [{ status: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
          take: 100,
          include: { opportunity: { select: { id: true, slug: true, title: true } } },
        });
        res.status(200).json({ data: mapped(reports) });
        return;
      }

      const skip = (page - 1) * pageSize;
      const [reports, total] = await Promise.all([
        prisma.correctionReport.findMany({
          orderBy: [{ status: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
          skip,
          take: pageSize,
          include: { opportunity: { select: { id: true, slug: true, title: true } } },
        }),
        prisma.correctionReport.count(),
      ]);
      res.status(200).json({
        data: {
          items: mapped(reports),
          total,
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

adminOpsRouter.patch(
  '/correction-reports/:id',
  validateRequest({ params: uuidParamSchema, body: updateCorrectionReportSchema }),
  async (req: AuthenticatedAdminRequest, res, next) => {
    try {
      const { id } = req.params as z.infer<typeof uuidParamSchema>;
      const body = req.body as z.infer<typeof updateCorrectionReportSchema>;
      const existing = await prisma.correctionReport.findUnique({ where: { id } });
      if (!existing) {
        next(createNotFoundError('Correction report not found'));
        return;
      }

      const resolved = body.status === 'RESOLVED' || body.status === 'DISMISSED';
      const updated = await prisma.correctionReport.update({
        where: { id },
        data: {
          status: body.status,
          resolutionNote: body.resolutionNote,
          resolvedAt: resolved ? new Date() : null,
        },
      });

      await prisma.auditLog.create({
        data: {
          actorId: req.adminUser?.sub ?? null,
          action: 'CORRECTION_REPORT_UPDATED',
          entityType: 'CORRECTION_REPORT',
          entityId: id,
          safeMetadataJson: { status: updated.status },
        },
      });

      res.status(200).json({ data: updated });
    } catch (err) {
      next(err);
    }
  },
);

adminOpsRouter.get(
  '/sources',
  validateRequest({ query: optionalPaginationQuery }),
  async (req, res, next) => {
    try {
      const { page, pageSize } = req.query as unknown as z.infer<typeof optionalPaginationQuery>;
      const mapEndpoints = (
        rows: Array<{
          id: string;
          title: string;
          url: string;
          rightsStatus: string;
          lastCheckedAt: Date | null;
          authority: { name: string; shortName: string | null };
          checkRuns: Array<{
            result: string;
            httpStatus: number | null;
            detailsSafe: string | null;
            startedAt: Date;
          }>;
        }>,
      ) =>
        rows.map((ep) => ({
          id: ep.id,
          title: ep.title,
          url: ep.url,
          authorityName: ep.authority.name,
          rightsStatus: ep.rightsStatus,
          lastCheckedAt: ep.lastCheckedAt?.toISOString() ?? null,
          lastRun: ep.checkRuns[0]
            ? {
                result: ep.checkRuns[0].result,
                httpStatus: ep.checkRuns[0].httpStatus,
                detailsSafe: ep.checkRuns[0].detailsSafe,
                startedAt: ep.checkRuns[0].startedAt.toISOString(),
              }
            : null,
        }));

      if (page === undefined) {
        const endpoints = await prisma.sourceEndpoint.findMany({
          where: { isActive: true },
          orderBy: [{ lastCheckedAt: 'asc' }, { title: 'asc' }, { id: 'asc' }],
          take: 50,
          include: {
            authority: { select: { name: true, shortName: true } },
            checkRuns: { orderBy: { startedAt: 'desc' }, take: 1 },
          },
        });
        res.status(200).json({ data: mapEndpoints(endpoints) });
        return;
      }

      const skip = (page - 1) * pageSize;
      const where = { isActive: true };
      const [endpoints, total] = await Promise.all([
        prisma.sourceEndpoint.findMany({
          where,
          orderBy: [{ lastCheckedAt: 'asc' }, { title: 'asc' }, { id: 'asc' }],
          skip,
          take: pageSize,
          include: {
            authority: { select: { name: true, shortName: true } },
            checkRuns: { orderBy: { startedAt: 'desc' }, take: 1 },
          },
        }),
        prisma.sourceEndpoint.count({ where }),
      ]);
      res.status(200).json({
        data: {
          items: mapEndpoints(endpoints),
          total,
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

const checkSourcesSchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

adminOpsRouter.post(
  '/sources/check',
  validateRequest({ body: checkSourcesSchema }),
  async (req: AuthenticatedAdminRequest, res, next) => {
    try {
      const { limit } = req.body as z.infer<typeof checkSourcesSchema>;
      const endpoints = await prisma.sourceEndpoint.findMany({
        where: { isActive: true },
        orderBy: [{ lastCheckedAt: 'asc' }],
        take: limit,
      });

      const results: Array<{ id: string; url: string; result: string; httpStatus: number | null }> =
        [];

      for (const ep of endpoints) {
        const safeCheck = validatePublicHttpUrl(ep.url);
        const startedAt = new Date();
        let result = 'BLOCKED_URL';
        let httpStatus: number | null = null;
        let detailsSafe = safeCheck.reason ?? null;

        if (safeCheck.valid) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 4500);
          try {
            const resp = await fetch(ep.url, {
              method: 'HEAD',
              redirect: 'follow',
              signal: controller.signal,
            });
            httpStatus = resp.status;
            result = resp.status >= 200 && resp.status < 400 ? 'OK' : 'HTTP_ERROR';
            detailsSafe = `HTTP ${resp.status}`;
          } catch (err) {
            result = 'UNREACHABLE';
            detailsSafe = err instanceof Error ? err.message.slice(0, 120) : 'Network failure';
          } finally {
            clearTimeout(timer);
          }
        }

        await prisma.$transaction([
          prisma.sourceCheckRun.create({
            data: {
              sourceEndpointId: ep.id,
              startedAt,
              finishedAt: new Date(),
              result,
              httpStatus,
              detailsSafe,
            },
          }),
          prisma.sourceEndpoint.update({
            where: { id: ep.id },
            data: { lastCheckedAt: new Date() },
          }),
        ]);

        results.push({ id: ep.id, url: ep.url, result, httpStatus });
      }

      await prisma.auditLog.create({
        data: {
          actorId: req.adminUser?.sub ?? null,
          action: 'SOURCE_HEALTH_CHECK',
          entityType: 'SOURCE_ENDPOINT',
          entityId: 'batch',
          safeMetadataJson: {
            checked: results.length,
            ok: results.filter((r) => r.result === 'OK').length,
          },
        },
      });

      res.status(200).json({ data: results });
    } catch (err) {
      next(err);
    }
  },
);

adminOpsRouter.get(
  '/audit-logs',
  validateRequest({ query: optionalPaginationQuery }),
  async (req, res, next) => {
    try {
      const { page, pageSize } = req.query as unknown as z.infer<typeof optionalPaginationQuery>;
      const mapLogs = (
        rows: Array<{
          id: string;
          action: string;
          entityType: string;
          entityId: string;
          safeMetadataJson: unknown;
          createdAt: Date;
          actor: { email: string } | null;
        }>,
      ) =>
        rows.map((l) => ({
          id: l.id,
          action: l.action,
          entityType: l.entityType,
          entityId: l.entityId,
          actorEmail: l.actor?.email ?? 'System',
          metadata: l.safeMetadataJson,
          createdAt: l.createdAt.toISOString(),
        }));

      if (page === undefined) {
        const logs = await prisma.auditLog.findMany({
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          take: 60,
          include: { actor: { select: { email: true } } },
        });
        res.status(200).json({ data: mapLogs(logs) });
        return;
      }

      const skip = (page - 1) * pageSize;
      const [logs, total] = await Promise.all([
        prisma.auditLog.findMany({
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          skip,
          take: pageSize,
          include: { actor: { select: { email: true } } },
        }),
        prisma.auditLog.count(),
      ]);
      res.status(200).json({
        data: {
          items: mapLogs(logs),
          total,
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
