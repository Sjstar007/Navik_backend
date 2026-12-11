import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { validateRequest } from '../../middleware/validate.js';
import type { AuthenticatedAdminRequest } from '../../utils/adminAuth.js';
import { parseCsvText, rowsToCsvText } from '../../utils/csvParser.js';
import { AppError, createNotFoundError, createValidationError } from '../../utils/errors.js';

const params = z.object({
  slug: z
    .string()
    .max(100)
    .regex(/^[a-z0-9-]+$/),
  locale: z.literal('hi'),
});
const version = z.number().int().min(1);
const revision = z.string().regex(/^[a-f0-9]{64}$/);
const translationText = z.object({
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().min(10).max(4000),
});
const body = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save'),
    version: version.nullable(),
    sourceRevision: revision,
    ...translationText.shape,
  }),
  z.object({ action: z.literal('submit'), version, sourceRevision: revision }),
  z.object({ action: z.literal('publish'), version, sourceRevision: revision }),
]);

const path = '/authorities/:slug/translations/:locale';
const authoritySelect = {
  id: true,
  name: true,
  description: true,
  translations: { where: { locale: 'hi' }, take: 1 },
} satisfies Prisma.AuthoritySelect;
type Authority = Prisma.AuthorityGetPayload<{ select: typeof authoritySelect }>;

function sourceRevision(authority: Pick<Authority, 'name' | 'description'>) {
  return createHash('sha256')
    .update(JSON.stringify([authority.name, authority.description]))
    .digest('hex');
}

function conflict(message: string) {
  return new AppError(409, 'TRANSLATION_CONFLICT', message);
}

async function getAuthority(db: Pick<Prisma.TransactionClient, 'authority'>, slug: string) {
  const authority = await db.authority.findFirst({
    where: { slug, isActive: true },
    select: authoritySelect,
  });
  if (!authority) throw createNotFoundError('Authority not found');
  return authority;
}

function reviewData(authority: Authority) {
  const revision = sourceRevision(authority);
  const draft = authority.translations[0] ?? null;
  return {
    source: { name: authority.name, description: authority.description, revision },
    draft,
    draftNeedsRefresh: draft !== null && draft.draftSourceRevision !== revision,
    publishedNeedsReview: Boolean(draft?.publishedAt && draft.publishedSourceRevision !== revision),
  };
}

export const publicAuthorityTranslationRouter = Router();
publicAuthorityTranslationRouter.get(path, validateRequest({ params }), async (req, res, next) => {
  try {
    const { slug } = params.parse(req.params);
    const authority = await getAuthority(prisma, slug);
    const translation = authority.translations[0];
    if (
      !translation?.publishedName ||
      !translation.publishedDescription ||
      translation.publishedSourceRevision !== sourceRevision(authority)
    ) {
      throw createNotFoundError('Reviewed translation unavailable');
    }
    res.json({
      data: { name: translation.publishedName, description: translation.publishedDescription },
    });
  } catch (error) {
    next(error);
  }
});

export const adminAuthorityTranslationRouter = Router();
adminAuthorityTranslationRouter.get(path, validateRequest({ params }), async (req, res, next) => {
  try {
    const { slug } = params.parse(req.params);
    res.json({ data: reviewData(await getAuthority(prisma, slug)) });
  } catch (error) {
    next(error);
  }
});

adminAuthorityTranslationRouter.patch(
  path,
  validateRequest({ params, body }),
  async (req: AuthenticatedAdminRequest, res, next) => {
    try {
      const { slug, locale } = params.parse(req.params);
      const input = body.parse(req.body);
      const data = await prisma.$transaction(
        async (tx) => {
          const authority = await getAuthority(tx, slug);
          const source = sourceRevision(authority);
          const previous = authority.translations[0];
          if (input.sourceRevision !== source || input.version !== (previous?.version ?? null)) {
            throw conflict('The source or translation changed. Reload before continuing.');
          }

          const key = { authorityId: authority.id, locale };
          if (input.action === 'save') {
            const draft = {
              draftName: input.name,
              draftDescription: input.description,
              draftSourceRevision: source,
              reviewStatus: 'DRAFT' as const,
            };
            await tx.authorityTranslation.upsert({
              where: { authorityId_locale: key },
              create: { ...key, ...draft },
              update: { ...draft, version: { increment: 1 } },
            });
          } else {
            if (!previous || previous.draftSourceRevision !== source) {
              throw conflict(
                'Save a draft against the current source before sending it for review.',
              );
            }
            if (
              (input.action === 'submit' && previous.reviewStatus !== 'DRAFT') ||
              (input.action === 'publish' && previous.reviewStatus !== 'NEEDS_REVIEW')
            ) {
              throw conflict('The translation is not in the required review state.');
            }
            await tx.authorityTranslation.update({
              where: { authorityId_locale: key },
              data: {
                version: { increment: 1 },
                ...(input.action === 'submit'
                  ? { reviewStatus: 'NEEDS_REVIEW' }
                  : {
                      reviewStatus: 'PUBLISHED',
                      publishedName: previous.draftName,
                      publishedDescription: previous.draftDescription,
                      publishedSourceRevision: source,
                      publishedAt: new Date(),
                    }),
              },
            });
          }

          await tx.auditLog.create({
            data: {
              actorId: req.adminUser?.sub ?? null,
              action: `AUTHORITY_TRANSLATION_${input.action.toUpperCase()}`,
              entityType: 'AuthorityTranslation',
              entityId: authority.id,
              safeMetadataJson: { locale },
            },
          });
          return reviewData(await getAuthority(tx, slug));
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      res.json({ data });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      ) {
        next(conflict('Another editor saved a change. Reload before continuing.'));
        return;
      }
      next(error);
    }
  },
);

const csvHeaders = [
  'entity_type',
  'record_key',
  'locale',
  'source_revision',
  'translated_title',
  'translated_summary',
  'translated_eligibility',
  'translated_qualification',
  'translated_fee',
  'translated_vacancies',
  'translated_age',
];
const csvPayload = z.object({ content: z.string().min(1).max(100_000) });
const csvCommit = csvPayload.extend({ previewId: revision });
const importPath = '/authority-translations/import';

adminAuthorityTranslationRouter.get(`${importPath}/template.csv`, async (_req, res, next) => {
  try {
    const authorities = await prisma.authority.findMany({
      where: { isActive: true },
      orderBy: { slug: 'asc' },
      select: { slug: true, name: true, description: true },
    });
    res
      .attachment('avsarpath-hindi-authority-translations.csv')
      .type('text/csv; charset=utf-8')
      .send(
        rowsToCsvText([
          csvHeaders,
          ...authorities.map((authority) => [
            'AUTHORITY',
            authority.slug,
            'hi',
            sourceRevision(authority),
            '',
            '',
            '',
            '',
            '',
            '',
            '',
          ]),
        ]),
      );
  } catch (error) {
    next(error);
  }
});

function readImport(content: string) {
  const [header, ...rows] = parseCsvText(content);
  if (header?.includes('external_id') && header.includes('opportunity_type')) {
    throw createValidationError(
      'This CSV contains opportunity listings. Hindi CSV import currently supports authority translations only.',
    );
  }
  if (JSON.stringify(header) !== JSON.stringify(csvHeaders)) {
    throw createValidationError('Use the Hindi authority template downloaded from Admin.');
  }
  const entries = rows.flatMap((row, index) => {
    const [entity, slug, locale, sourceRevision, name, description, ...extras] = row.map((cell) =>
      cell.trim(),
    );
    if (row.every((cell) => !cell.trim())) return [];
    if (
      row.length === csvHeaders.length &&
      entity === 'AUTHORITY' &&
      locale === 'hi' &&
      !name &&
      !description &&
      !extras.some(Boolean)
    )
      return [];
    return [
      {
        rowNumber: index + 2,
        entity,
        slug,
        locale,
        sourceRevision,
        name,
        description,
        extras,
        length: row.length,
      },
    ];
  });
  if (entries.length === 0 || entries.length > 250) {
    throw createValidationError('Fill between 1 and 250 authority rows per import.');
  }
  return entries;
}

async function previewImport(tx: Pick<Prisma.TransactionClient, 'authority'>, content: string) {
  const entries = readImport(content);
  const counts = new Map<string, number>();
  for (const { slug } of entries) {
    if (slug) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }
  const authorities = await tx.authority.findMany({
    where: { slug: { in: [...counts.keys()] }, isActive: true },
    select: { ...authoritySelect, slug: true },
  });
  const bySlug = new Map(authorities.map((authority) => [authority.slug, authority]));
  const rows = entries.map((entry) => {
    const authority = entry.slug ? bySlug.get(entry.slug) : undefined;
    const text = translationText.safeParse({ name: entry.name, description: entry.description });
    const previous = authority?.translations[0];
    let error = '';
    if (
      entry.length !== csvHeaders.length ||
      entry.entity !== 'AUTHORITY' ||
      entry.locale !== 'hi' ||
      entry.extras.some(Boolean)
    ) {
      error = 'Use AUTHORITY, hi, and the Hindi name and description columns only.';
    } else if (!entry.slug || !authority) {
      error = 'Unknown or inactive authority slug.';
    } else if ((counts.get(entry.slug) ?? 0) > 1) {
      error = 'Duplicate authority slug in this CSV.';
    } else if (entry.sourceRevision !== sourceRevision(authority)) {
      error = 'The source revision is missing or stale. Download a fresh template.';
    } else if (!text.success) {
      error = 'Enter a name of 2–200 characters and a description of 10–4,000 characters.';
    }
    const unchanged =
      previous?.draftName === entry.name &&
      previous?.draftDescription === entry.description &&
      previous?.draftSourceRevision === entry.sourceRevision;
    const action = error ? 'ERROR' : unchanged ? 'UNCHANGED' : previous ? 'UPDATE' : 'CREATE';
    return {
      rowNumber: entry.rowNumber,
      slug: entry.slug ?? '',
      title: entry.name ?? '',
      description: entry.description ?? '',
      action,
      error,
      authorityId: authority?.id,
      version: previous?.version ?? null,
      sourceRevision: authority ? sourceRevision(authority) : null,
    };
  });
  const previewId = createHash('sha256')
    .update(JSON.stringify([content, rows]))
    .digest('hex');
  const summary = {
    create: rows.filter((row) => row.action === 'CREATE').length,
    update: rows.filter((row) => row.action === 'UPDATE').length,
    unchanged: rows.filter((row) => row.action === 'UNCHANGED').length,
    errors: rows.filter((row) => row.action === 'ERROR').length,
  };
  return { rows, previewId, summary };
}

adminAuthorityTranslationRouter.post(
  `${importPath}/preview`,
  validateRequest({ body: csvPayload }),
  async (req, res, next) => {
    try {
      const { content } = csvPayload.parse(req.body);
      const { rows, ...preview } = await previewImport(prisma, content);
      res.json({
        data: {
          ...preview,
          rows: rows.map(({ rowNumber, slug, title, description, action, error }) => ({
            rowNumber,
            slug,
            title,
            description,
            action,
            error,
          })),
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

adminAuthorityTranslationRouter.post(
  `${importPath}/commit`,
  validateRequest({ body: csvCommit }),
  async (req: AuthenticatedAdminRequest, res, next) => {
    try {
      const { content, previewId } = csvCommit.parse(req.body);
      const summary = await prisma.$transaction(
        async (tx) => {
          const preview = await previewImport(tx, content);
          if (preview.previewId !== previewId) {
            throw conflict('The CSV, source, or an existing draft changed. Run preview again.');
          }
          if (preview.summary.errors)
            throw createValidationError('Fix all CSV errors before importing.');
          for (const row of preview.rows) {
            if (
              (row.action !== 'CREATE' && row.action !== 'UPDATE') ||
              !row.authorityId ||
              !row.sourceRevision
            )
              continue;
            const key = { authorityId: row.authorityId, locale: 'hi' };
            const draft = {
              draftName: row.title,
              draftDescription: row.description,
              draftSourceRevision: row.sourceRevision,
              reviewStatus: 'DRAFT' as const,
            };
            await tx.authorityTranslation.upsert({
              where: { authorityId_locale: key },
              create: { ...key, ...draft },
              update: { ...draft, version: { increment: 1 } },
            });
            await tx.auditLog.create({
              data: {
                actorId: req.adminUser?.sub ?? null,
                action: 'AUTHORITY_TRANSLATION_CSV_SAVE',
                entityType: 'AuthorityTranslation',
                entityId: key.authorityId,
                safeMetadataJson: { locale: key.locale },
              },
            });
          }
          return preview.summary;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 },
      );
      res.json({ data: summary });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      ) {
        next(conflict('Another editor saved a change. Run preview again.'));
        return;
      }
      next(error);
    }
  },
);
