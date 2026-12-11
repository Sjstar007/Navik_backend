import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { validateRequest } from '../../middleware/validate.js';
import type { AuthenticatedAdminRequest } from '../../utils/adminAuth.js';
import { parseCsvText } from '../../utils/csvParser.js';
import { AppError, createValidationError } from '../../utils/errors.js';

const locale = 'hi';
const path = '/opportunity-translations/import';
const payload = z.object({ content: z.string().min(1).max(750_000) });
const commitPayload = payload.extend({
  previewId: z.string().regex(/^[a-f0-9]{64}$/),
  action: z.enum(['save', 'publish']),
});
const textSchema = z.object({
  title: z.string().trim().min(4).max(300),
  summary: z.string().trim().min(10).max(6000),
  eligibility: z.string().trim().max(4000),
  qualification: z.string().trim().max(500),
});

const sourceFields = {
  title: true,
  summary: true,
  eligibilitySummary: true,
  qualification: true,
  noticeNumber: true,
  officialSourceUrl: true,
  applicationOpenAt: true,
  applicationCloseAt: true,
} satisfies Prisma.OpportunitySelect;
type Source = Prisma.OpportunityGetPayload<{ select: typeof sourceFields }>;

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function sourceRevision(source: Source) {
  return hash(Object.keys(sourceFields).map((field) => source[field as keyof Source]));
}

function importRows(content: string) {
  const [headers = [], ...rows] = parseCsvText(content);
  const index = new Map(headers.map((header, position) => [header.trim().toLowerCase(), position]));
  if (
    index.size !== headers.length ||
    !['external_id', 'title', 'summary'].every((field) => index.has(field))
  ) {
    throw createValidationError('Use a CSV with unique external_id, title, and summary headers.');
  }
  if (!rows.length || rows.length > 500) {
    throw createValidationError('Upload between 1 and 500 opportunity rows.');
  }
  return rows.map((row, position) => {
    const read = (field: string) => row[index.get(field) ?? -1]?.trim() ?? '';
    return {
      rowNumber: position + 2,
      externalId: read('external_id'),
      revision: read('source_revision'),
      text: {
        title: read('title'),
        summary: read('summary'),
        eligibility: read('eligibility'),
        qualification: read('qualification'),
      },
      validWidth: row.length === headers.length,
    };
  });
}

async function previewImport(db: Pick<Prisma.TransactionClient, 'opportunity'>, content: string) {
  const rows = importRows(content);
  const counts = new Map<string, number>();
  for (const row of rows)
    if (row.externalId) counts.set(row.externalId, (counts.get(row.externalId) ?? 0) + 1);
  const opportunities = await db.opportunity.findMany({
    where: {
      externalId: { in: [...counts.keys()] },
      archivedAt: null,
      publicationStatus: { not: 'ARCHIVED' },
    },
    select: {
      ...sourceFields,
      id: true,
      externalId: true,
      publicationStatus: true,
      translations: { where: { locale }, take: 1 },
    },
  });
  const byId = new Map(opportunities.map((item) => [item.externalId, item]));
  const previewRows = rows.map((row) => {
    const item = byId.get(row.externalId);
    const revision = item ? sourceRevision(item) : null;
    const previous = item?.translations[0];
    const error = !row.validWidth
      ? 'Column count differs from header.'
      : !row.externalId
        ? 'Missing external_id.'
        : (counts.get(row.externalId) ?? 0) > 1
          ? 'Duplicate external_id.'
          : !item
            ? 'No active English listing matches this external_id.'
            : row.revision && row.revision !== revision
              ? 'The English source has changed.'
              : !textSchema.safeParse(row.text).success
                ? 'Enter a valid Hindi title and summary.'
                : '';
    const sameDraft =
      previous?.draftSourceRevision === revision &&
      previous != null &&
      Object.entries(row.text).every(
        ([key, value]) => (previous.draft as Prisma.JsonObject)[key] === value,
      );
    const samePublished =
      previous?.publishedSourceRevision === revision &&
      previous?.published != null &&
      Object.entries(row.text).every(
        ([key, value]) => (previous.published as Prisma.JsonObject)[key] === value,
      );
    const action = error
      ? 'ERROR'
      : !sameDraft
        ? previous
          ? 'UPDATE'
          : 'CREATE'
        : !samePublished && item?.publicationStatus === 'PUBLISHED'
          ? 'READY'
          : 'UNCHANGED';
    return {
      rowNumber: row.rowNumber,
      slug: row.externalId,
      title: row.text.title,
      description: row.text.summary,
      text: row.text,
      sourceTitle: item?.title ?? '',
      error,
      action,
      id: item?.id,
      revision,
      version: previous?.version ?? null,
    };
  });
  return {
    rows: previewRows,
    previewId: hash([content, previewRows]),
    summary: {
      create: previewRows.filter((r) => r.action === 'CREATE').length,
      update: previewRows.filter((r) => r.action === 'UPDATE').length,
      unchanged: previewRows.filter((r) => r.action === 'UNCHANGED').length,
      ready: previewRows.filter((r) => r.action === 'READY').length,
      errors: previewRows.filter((r) => r.action === 'ERROR').length,
    },
  };
}

export const adminOpportunityTranslationRouter = Router();
adminOpportunityTranslationRouter.get(`${path}/template.csv`, (_req, res) => {
  res
    .attachment('hindi-opportunity-translations.csv')
    .type('text/csv; charset=utf-8')
    .send('external_id,title,summary,eligibility,qualification\n');
});
adminOpportunityTranslationRouter.post(
  `${path}/preview`,
  validateRequest({ body: payload }),
  async (req, res, next) => {
    try {
      const { rows, ...preview } = await previewImport(prisma, payload.parse(req.body).content);
      res.json({
        data: {
          ...preview,
          rows: rows.map(({ rowNumber, slug, title, description, sourceTitle, error, action }) => ({
            rowNumber,
            slug,
            title,
            description,
            sourceTitle,
            error,
            action,
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

adminOpportunityTranslationRouter.post(
  `${path}/commit`,
  validateRequest({ body: commitPayload }),
  async (req: AuthenticatedAdminRequest, res, next) => {
    try {
      const input = commitPayload.parse(req.body);
      const result = await prisma.$transaction(
        async (tx) => {
          const preview = await previewImport(tx, input.content);
          if (preview.previewId !== input.previewId) {
            throw new AppError(
              409,
              'TRANSLATION_CONFLICT',
              'The file or a listing changed. Run preview again.',
            );
          }
          const selected = preview.rows.filter((row) =>
            input.action === 'publish'
              ? row.action === 'READY'
              : row.action === 'CREATE' || row.action === 'UPDATE',
          );
          if (!selected.length) throw createValidationError('No eligible rows for this action.');
          for (const row of selected) {
            if (!row.id || !row.revision)
              throw createValidationError('Listing identity is missing.');
            const key = { opportunityId: row.id, locale };
            const where = { opportunityId_locale: key };
            if (input.action === 'publish') {
              await tx.opportunityTranslation.update({
                where,
                data: {
                  published: row.text,
                  publishedSourceRevision: row.revision,
                  publishedAt: new Date(),
                  version: { increment: 1 },
                },
              });
            } else {
              const draft = { draft: row.text, draftSourceRevision: row.revision };
              await tx.opportunityTranslation.upsert({
                where,
                create: { ...key, ...draft },
                update: { ...draft, version: { increment: 1 } },
              });
            }
          }
          await tx.auditLog.create({
            data: {
              actorId: req.adminUser?.sub ?? null,
              action:
                input.action === 'publish'
                  ? 'OPPORTUNITY_HINDI_CSV_PUBLISH'
                  : 'OPPORTUNITY_HINDI_CSV_DRAFT',
              entityType: 'OpportunityTranslation',
              entityId: preview.previewId,
              safeMetadataJson: { locale, rows: selected.map((row) => row.slug) },
            },
          });
          return {
            saved: input.action === 'save' ? selected.length : 0,
            published: input.action === 'publish' ? selected.length : 0,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 },
      );
      res.json({ data: result });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(err.code)
      ) {
        next(
          new AppError(
            409,
            'TRANSLATION_CONFLICT',
            'Another editor made a change. Run preview again.',
          ),
        );
        return;
      }
      next(err);
    }
  },
);

export const publicOpportunityTranslationRouter = Router();
const query = z.object({
  slugs: z
    .string()
    .max(4096)
    .regex(/^[a-z0-9,-]+$/i),
});
publicOpportunityTranslationRouter.get(
  '/opportunity-translations/hi',
  validateRequest({ query }),
  async (req, res, next) => {
    try {
      const slugs = [...new Set(query.parse(req.query).slugs.split(','))];
      if (slugs.length > 30) throw createValidationError('Request up to 30 listings at a time.');
      const rows = await prisma.opportunity.findMany({
        where: { slug: { in: slugs }, publicationStatus: 'PUBLISHED', archivedAt: null },
        select: { ...sourceFields, slug: true, translations: { where: { locale }, take: 1 } },
      });
      res.json({
        data: rows.flatMap((item) => {
          const entry = item.translations[0];
          if (!entry?.publishedAt || entry.publishedSourceRevision !== sourceRevision(item))
            return [];
          const text = textSchema.safeParse(entry.published);
          return text.success ? [{ slug: item.slug, ...text.data }] : [];
        }),
      });
    } catch (err) {
      next(err);
    }
  },
);
