import { z } from 'zod';

export const OPPORTUNITY_TYPES = [
  'JOB',
  'EXAM',
  'ADMIT_CARD',
  'ANSWER_KEY',
  'RESULT',
  'SCHOLARSHIP',
  'ADMISSION',
  'COURSE',
  'SCHEME',
  'FELLOWSHIP',
  'INTERNSHIP',
  'APPRENTICESHIP',
] as const;

export const LIFECYCLE_STATUSES = [
  'EXPECTED',
  'TENTATIVE',
  'NOTIFIED',
  'APPLICATION_OPEN',
  'APPLICATION_CLOSED',
  'POSTPONED',
  'CANCELLED',
  'ADMIT_CARD_OUT',
  'ANSWER_KEY_OUT',
  'RESULT_DECLARED',
  'REVISED_RESULT',
  'EXPIRED',
  'NEEDS_REVIEW',
] as const;

export const HOME_CATEGORIES = [
  'psc-central',
  'entrance-board',
  'police',
  'teaching-health',
] as const;

export const listOpportunitiesQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  withPapers: z.enum(['1']).optional(),
  category: z.string().trim().max(64).optional(),
  homeCategory: z.enum(HOME_CATEGORIES).optional(),
  authority: z.string().trim().max(64).optional(),
  region: z.string().trim().max(64).optional(),
  type: z.enum(OPPORTUNITY_TYPES).optional(),
  excludeTypes: z.string().trim().max(160).optional(),
  status: z.enum(LIFECYCLE_STATUSES).optional(),
  qualification: z.string().trim().max(64).optional(),
  sort: z.enum(['updated', 'deadline', 'published']).default('updated'),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(12),
});

export const opportunitySlugParamSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[a-z0-9-]+$/i, 'Invalid opportunity slug format'),
});

export type ListOpportunitiesQuery = z.infer<typeof listOpportunitiesQuerySchema>;
