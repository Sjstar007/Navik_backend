import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  $disconnect: vi.fn().mockResolvedValue(undefined),
  $transaction: vi.fn(),
  opportunity: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    count: vi.fn(),
    groupBy: vi.fn(),
  },
  authority: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
  },
  opportunityEvent: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
  correctionReport: {
    create: vi.fn(),
  },
  auditLog: {
    create: vi.fn(),
  },
}));

vi.mock('../src/db/prisma.js', () => ({
  prisma: mockPrisma,
  checkDatabaseConnection: async () => {
    await mockPrisma.$queryRaw`SELECT 1`;
    return true;
  },
  disconnectPrisma: async () => {
    await mockPrisma.$disconnect();
  },
}));

import { createApp } from '../src/app.js';
import { buildPublicOpportunityWhere } from '../src/modules/opportunities/opportunities.service.js';

describe('Phase 1 Public API Endpoints & Security Gates', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('always enforces PUBLISHED and non-archived filters in opportunity queries', () => {
    const where = buildPublicOpportunityWhere({
      q: 'SSC',
      sort: 'updated',
      page: 1,
      pageSize: 12,
    });

    expect(where.AND).toEqual(
      expect.arrayContaining([{ publicationStatus: 'PUBLISHED' }, { archivedAt: null }]),
    );
  });

  it('uses word-boundary matching for short tokens like RAS so Maharashtra is not matched', () => {
    const where = buildPublicOpportunityWhere({
      q: 'RAS',
      sort: 'updated',
      page: 1,
      pageSize: 12,
    });

    const serialized = JSON.stringify(where);
    expect(serialized).toContain('rajasthan administrative service');
    expect(serialized).not.toContain('{"title":{"contains":"ras","mode":"insensitive"}}');
    expect(serialized).toContain('{"title":{"contains":"(ras)","mode":"insensitive"}}');
  });

  it('GET /api/v1/regions returns sorted distinct published regions', async () => {
    mockPrisma.opportunity.groupBy.mockResolvedValueOnce([
      { region: 'Rajasthan', _count: { _all: 21 } },
      { region: 'All India', _count: { _all: 90 } },
    ]);

    const res = await request(app).get('/api/v1/regions');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { name: 'All India', publishedCount: 90 },
      { name: 'Rajasthan', publishedCount: 21 },
    ]);
  });

  it('GET /api/v1/opportunities returns paginated published opportunities', async () => {
    mockPrisma.opportunity.findMany.mockResolvedValueOnce([
      {
        id: '11111111-1111-4111-8111-111111111111',
        slug: 'ssc-cgl-2026',
        title: 'SSC CGL 2026',
        category: 'ssc',
        opportunityType: 'JOB',
        region: 'All India',
        qualification: 'Graduate',
        lifecycleStatus: 'APPLICATION_OPEN',
        publicationStatus: 'PUBLISHED',
        confidenceStatus: 'VERIFIED',
        applicationOpenAt: new Date('2026-12-01T00:00:00.000Z'),
        applicationCloseAt: new Date('2026-12-28T18:29:59.000Z'),
        updatedAt: new Date('2026-12-04T10:00:00.000Z'),
        publishedAt: new Date('2026-12-01T06:00:00.000Z'),
        humanVerifiedAt: new Date('2026-12-04T09:00:00.000Z'),
        isTentative: false,
        authority: { slug: 'ssc', name: 'Staff Selection Commission', shortName: 'SSC' },
      },
    ]);
    mockPrisma.opportunity.count.mockResolvedValueOnce(1);

    const res = await request(app).get('/api/v1/opportunities?q=SSC&page=1&pageSize=12');

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(1);
    expect(res.body.data.items[0]).toMatchObject({
      slug: 'ssc-cgl-2026',
      authorityName: 'Staff Selection Commission',
      publicationStatus: 'PUBLISHED',
    });
  });

  it('filters listings with usable paper links before counting and paginating', async () => {
    mockPrisma.opportunity.findMany.mockResolvedValueOnce([]);
    mockPrisma.opportunity.count.mockResolvedValueOnce(8);

    const res = await request(app).get(
      '/api/v1/opportunities?authority=ssc&withPapers=1&page=2&pageSize=6',
    );

    expect(res.status).toBe(200);
    expect(res.body.data.totalPages).toBe(2);
    const where = {
      AND: expect.arrayContaining([
        { publicationStatus: 'PUBLISHED' },
        { archivedAt: null },
        { authority: { slug: { equals: 'ssc', mode: 'insensitive' } } },
        {
          previousYearPapers: {
            some: {
              OR: [
                { paperUrl: { startsWith: 'https://', mode: 'insensitive' } },
                { paperUrl: { startsWith: 'http://', mode: 'insensitive' } },
              ],
            },
          },
        },
      ]),
    };
    expect(mockPrisma.opportunity.count).toHaveBeenCalledWith({ where });
    expect(mockPrisma.opportunity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where, skip: 6, take: 6 }),
    );
  });

  it('GET /api/v1/opportunities rejects invalid pagination or enum values with 400', async () => {
    const res = await request(app).get('/api/v1/opportunities?page=0&sort=invalid');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/v1/opportunities/:slug returns 404 when opportunity is unpublished or absent', async () => {
    mockPrisma.opportunity.findFirst.mockResolvedValueOnce(null);

    const res = await request(app).get('/api/v1/opportunities/unpublished-draft-notice');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('GET /api/v1/categories returns category counts from published opportunities', async () => {
    mockPrisma.opportunity.groupBy.mockResolvedValueOnce([
      { category: 'ssc', _count: { _all: 3 } },
    ]);

    const res = await request(app).get('/api/v1/categories');

    expect(res.status).toBe(200);
    const ssc = res.body.data.find((c: { slug: string }) => c.slug === 'ssc');
    expect(ssc.publishedCount).toBe(3);
  });

  it('GET /api/v1/authorities returns active authorities without private fields', async () => {
    mockPrisma.authority.findMany.mockResolvedValueOnce([
      {
        slug: 'ssc',
        name: 'Staff Selection Commission',
        shortName: 'SSC',
        authorityType: 'Central Recruitment Commission',
        officialDomain: 'ssc.gov.in',
        region: 'All India',
        description: 'Official SSC portal.',
        _count: { opportunities: 2 },
      },
    ]);

    const res = await request(app).get('/api/v1/authorities');

    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({
      slug: 'ssc',
      officialUrl: 'https://ssc.gov.in/',
      publishedCount: 2,
    });
  });

  it('GET /api/v1/events returns events linked only to published opportunities', async () => {
    mockPrisma.opportunityEvent.findMany.mockResolvedValueOnce([]);
    mockPrisma.opportunityEvent.count.mockResolvedValueOnce(0);

    const res = await request(app).get('/api/v1/events?upcoming=true');

    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([]);
    expect(mockPrisma.opportunityEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          opportunity: expect.objectContaining({
            publicationStatus: 'PUBLISHED',
            archivedAt: null,
          }),
        }),
      }),
    );
  });

  it('POST /api/v1/correction-reports validates SSRF URLs and creates report with audit log', async () => {
    const ssrfRes = await request(app).post('/api/v1/correction-reports').send({
      reportText: 'Testing SSRF validation with internal metadata IP.',
      sourceUrl: 'http://169.254.169.254/latest/meta-data/',
    });
    expect(ssrfRes.status).toBe(400);

    mockPrisma.opportunity.findFirst.mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
    });
    mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => unknown) =>
      cb(mockPrisma),
    );
    mockPrisma.correctionReport.create.mockResolvedValueOnce({
      id: '22222222-2222-4222-8222-222222222222',
      status: 'OPEN',
      createdAt: new Date('2026-12-04T12:00:00.000Z'),
    });
    mockPrisma.auditLog.create.mockResolvedValueOnce({});

    const okRes = await request(app).post('/api/v1/correction-reports').send({
      opportunitySlug: 'ssc-cgl-2026',
      reportText: 'Application closing date extended per official corrigendum PDF.',
      sourceUrl: 'https://ssc.gov.in/',
    });

    expect(okRes.status).toBe(201);
    expect(okRes.body.data.status).toBe('OPEN');
    expect(mockPrisma.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('requires authentication on Phase 2 admin endpoints and rejects unauthenticated requests', async () => {
    const adminRes = await request(app).get('/api/v1/admin/opportunities');
    expect(adminRes.status).toBe(401);

    const savedRes = await request(app).get('/api/v1/saved');
    expect(savedRes.status).toBe(404);
  });
});
