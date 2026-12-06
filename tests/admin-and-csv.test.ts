import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  $disconnect: vi.fn().mockResolvedValue(undefined),
  $transaction: vi.fn(),
  user: {
    upsert: vi.fn(),
  },
  authority: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
  opportunity: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
  opportunityVersion: {
    findFirst: vi.fn(),
    create: vi.fn(),
  },
  opportunityEvent: {
    upsert: vi.fn(),
  },
  previousYearPaper: {
    upsert: vi.fn(),
  },
  sourceEndpoint: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
  adCampaign: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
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
import { env } from '../src/config/env.js';
import {
  hashAdminPassword,
  signAdminToken,
  verifyAdminPassword,
  verifyAdminToken,
} from '../src/utils/adminAuth.js';
import { parseCsvText, rowsToCsvText } from '../src/utils/csvParser.js';

describe('Admin Auth, CSV Parser, Campaigns & Protected Admin APIs', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hashes and verifies scrypt admin passwords safely', () => {
    const hash = hashAdminPassword('StrongPass#2026');
    expect(hash.startsWith('scrypt:')).toBe(true);
    expect(verifyAdminPassword('StrongPass#2026', hash)).toBe(true);
    expect(verifyAdminPassword('WrongPass', hash)).toBe(false);
  });

  it('signs and verifies HMAC admin session tokens', () => {
    const token = signAdminToken({
      sub: '00000000-0000-4000-8000-000000000001',
      email: 'admin@navik.local',
      role: 'ADMIN',
    });
    const decoded = verifyAdminToken(token);
    expect(decoded).toMatchObject({
      sub: '00000000-0000-4000-8000-000000000001',
      email: 'admin@navik.local',
      role: 'ADMIN',
    });
    expect(verifyAdminToken(`${token}tampered`)).toBeNull();
  });

  it('parses RFC-4180 CSV with quoted commas, escaped quotes, and BOM', () => {
    const csv =
      '\uFEFFtitle,fee,notes\r\n"SSC CGL, 2026","Rs 100","""Confirmed"" notice"\nBPSC 72nd,Rs 600,Online\n';
    const rows = parseCsvText(csv);
    expect(rows).toEqual([
      ['title', 'fee', 'notes'],
      ['SSC CGL, 2026', 'Rs 100', '"Confirmed" notice'],
      ['BPSC 72nd', 'Rs 600', 'Online'],
    ]);
    expect(rowsToCsvText(rows)).toContain('"SSC CGL, 2026"');
  });

  it('rejects unauthenticated requests to /api/v1/admin/* with 401', async () => {
    const res = await request(app).get('/api/v1/admin/overview');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('allows admin login with valid password hash and returns bearer token', async () => {
    env.ADMIN_EMAIL = 'admin@navik.local';
    env.ADMIN_PASSWORD_HASH = hashAdminPassword('SecretTest#99');

    mockPrisma.user.upsert.mockResolvedValueOnce({
      id: '00000000-0000-4000-8000-000000000010',
      email: 'admin@navik.local',
      role: 'ADMIN',
    });
    mockPrisma.auditLog.create.mockResolvedValueOnce({ id: 'log-1' });

    const badRes = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'admin@navik.local', password: 'wrong-password' });
    expect(badRes.status).toBe(401);

    const okRes = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'admin@navik.local', password: 'SecretTest#99' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.token).toBeTruthy();
    expect(okRes.body.data.user.role).toBe('ADMIN');
  });

  it('supports public GET /api/v1/campaigns and authenticated POST /api/v1/admin/campaigns', async () => {
    mockPrisma.adCampaign.findMany.mockResolvedValueOnce([
      {
        id: 'cmp-1',
        title: 'SSC CGL Test Series',
        sponsorName: 'Navik Partner',
        description: 'Bilingual mock series for Tier 1 and Tier 2 preparation.',
        ctaLabel: 'Explore',
        destinationUrl: 'https://example.org/tests',
        categoryTag: 'Mock Tests',
        targetCategory: 'ssc',
        placement: 'HOMEPAGE_SPONSORED',
      },
    ]);

    const pubRes = await request(app).get('/api/v1/campaigns');
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data[0].disclosure).toMatch(/Sponsored/i);

    const token = signAdminToken({
      sub: '00000000-0000-4000-8000-000000000010',
      email: 'admin@navik.local',
      role: 'ADMIN',
    });

    mockPrisma.adCampaign.create.mockResolvedValueOnce({
      id: 'cmp-2',
      title: 'BPSC Study Guide',
      sponsorName: 'State Prep',
      description: 'Structured BPSC PYQ companion guide.',
      ctaLabel: 'Open guide',
      destinationUrl: 'https://example.org/bpsc',
      categoryTag: 'Study Pack',
      targetCategory: 'bihar',
      placement: 'HOMEPAGE_SPONSORED',
      status: 'ACTIVE',
      priority: 10,
      startsAt: null,
      endsAt: null,
      clickCount: 0,
    });
    mockPrisma.auditLog.create.mockResolvedValueOnce({ id: 'log-2' });

    const createRes = await request(app)
      .post('/api/v1/admin/campaigns')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'BPSC Study Guide',
        sponsorName: 'State Prep',
        description: 'Structured BPSC PYQ companion guide.',
        destinationUrl: 'https://example.org/bpsc',
        status: 'ACTIVE',
        priority: 10,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.sponsorName).toBe('State Prep');
  });

  it('runs dry-run CSV import preview without mutating DB', async () => {
    const token = signAdminToken({
      sub: '00000000-0000-4000-8000-000000000010',
      email: 'admin@navik.local',
      role: 'ADMIN',
    });

    mockPrisma.opportunity.findMany.mockResolvedValueOnce([]);

    const csvText = [
      'external_id,title,authority,category,region,fee,official_notice_url,verification_status',
      'EX-1,Bihar Test Exam 2026,BPSC,psc-central,Bihar,Rs 600,https://bpsc.bihar.gov.in/,Verified',
      'EX-2,Bad Row,BPSC,psc-central,Bihar,Rs 100,http://127.0.0.1/bad,Verified',
    ].join('\n');

    const res = await request(app)
      .post('/api/v1/admin/import/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fileName: 'exams.csv',
        format: 'csv',
        content: csvText,
        autoPublishVerified: false,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.summary).toEqual({
      total: 2,
      create: 1,
      update: 0,
      error: 1,
    });
    expect(res.body.data.rows[0].targetStatus).toBe('NEEDS_REVIEW');
    expect(res.body.data.rows[0].category).toBe('psc-central');
    expect(res.body.data.rows[1].action).toBe('ERROR');
  });

  it('prevents PUBLISHED demotion, diffs all fields, handles DD/MM/YYYY + PYQ_2021-2025 + exam_date', async () => {
    const token = signAdminToken({
      sub: '00000000-0000-4000-8000-000000000010',
      email: 'admin@navik.local',
      role: 'ADMIN',
    });

    mockPrisma.opportunity.findMany.mockResolvedValueOnce([
      {
        id: 'opp-existing-1',
        externalId: 'BPSC-71',
        slug: 'bpsc-71-bpsc-71st-cce',
        title: 'BPSC 71st CCE',
        category: 'bihar',
        opportunityType: 'EXAM',
        region: 'Bihar',
        noticeNumber: 'Advt. 01/2026',
        noticeYear: 2026,
        qualification: 'Graduation',
        summary: 'Old summary',
        eligibilitySummary: 'Graduation',
        feeSummary: 'Rs 600',
        vacancySummary: '350',
        ageSummary: '21-37',
        officialSourceUrl: 'https://bpsc.bihar.gov.in/',
        officialActionUrl: 'https://bpsconline.bihar.gov.in/',
        applicationOpenAt: new Date('2026-04-30T18:30:00.000Z'),
        applicationCloseAt: new Date('2026-05-30T18:29:59.999Z'),
        publicationStatus: 'PUBLISHED',
        lifecycleStatus: 'APPLICATION_OPEN',
        confidenceStatus: 'VERIFIED',
        isTentative: false,
        publishedAt: new Date('2026-05-01T00:00:00.000Z'),
        humanVerifiedAt: new Date('2026-05-01T00:00:00.000Z'),
        authority: { slug: 'bpsc', name: 'Bihar Public Service Commission (BPSC)' },
      },
    ]);

    const csvText = [
      'external_id,title,authority,category,region,application_start,application_end,exam_date,fee,official_notice_url,verification_status,summary,PYQ_2021,PYQ_2025',
      'BPSC-71,BPSC 71st CCE,Bihar Public Service Commission (BPSC),Govt jobs,Bihar,01/05/2026,15/06/2026,20/08/2026,Rs 600,https://bpsc.bihar.gov.in/,Partially verified,Updated summary details,https://bpsc.bihar.gov.in/pyq2021.pdf,https://bpsc.bihar.gov.in/pyq2025.pdf',
      'NEW-1,New Exam Invalid Window,SSC,Govt jobs,All India,2026-06-10,2026-06-01,,Rs 100,https://ssc.gov.in/,Verified,Invalid window,,',
      'NEW-2,New Exam Multi Row,SSC,Govt jobs,All India,2026-06-01,2026-06-30,,Rs 100,https://ssc.gov.in/,Verified,First row,,https://ssc.gov.in/2025.pdf',
      'NEW-2,New Exam Multi Row,SSC,Govt jobs,All India,,,,,https://ssc.gov.in/,Verified,First row,https://ssc.gov.in/2021.pdf,',
    ].join('\n');

    const res = await request(app)
      .post('/api/v1/admin/import/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fileName: 'multi.csv',
        format: 'csv',
        content: csvText,
        autoPublishVerified: false,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.summary).toEqual({
      total: 4,
      create: 1,
      update: 2,
      error: 1,
    });
    // Row 1 keeps PUBLISHED despite "Partially verified" & detects date/summary/examDate/PYQ changes
    expect(res.body.data.rows[0].action).toBe('UPDATE');
    expect(res.body.data.rows[0].targetStatus).toBe('PUBLISHED');
    expect(res.body.data.rows[0].preservedPublished).toBe(true);
    expect(res.body.data.rows[0].pyqCount).toBe(2);
    expect(res.body.data.rows[0].hasExamDate).toBe(true);
    expect(res.body.data.rows[0].changedFields).toEqual(
      expect.arrayContaining(['summary', 'applicationCloseAt', 'examDate', 'previousYearPapers']),
    );
    // Row 2 fails inverted close < open window
    expect(res.body.data.rows[1].action).toBe('ERROR');
    // Row 3 & Row 4 share NEW-2 -> CREATE then UPDATE
    expect(res.body.data.rows[2].action).toBe('CREATE');
    expect(res.body.data.rows[3].action).toBe('UPDATE');
  });

  it('commits CSV rows reusing curated authority, syncing examDate event, PYQs, and OpportunityVersion', async () => {
    const token = signAdminToken({
      sub: '00000000-0000-4000-8000-000000000010',
      email: 'admin@navik.local',
      role: 'ADMIN',
    });

    mockPrisma.opportunity.findMany.mockResolvedValueOnce([]);
    mockPrisma.authority.findFirst.mockResolvedValueOnce({
      id: 'auth-bpsc',
      slug: 'bpsc',
      name: 'Bihar Public Service Commission (BPSC)',
    });
    mockPrisma.opportunity.findFirst.mockResolvedValueOnce(null);
    mockPrisma.opportunity.create.mockResolvedValueOnce({ id: 'opp-created-1' });
    mockPrisma.opportunityEvent.upsert.mockResolvedValueOnce({ id: 'ev-1' });
    mockPrisma.previousYearPaper.upsert.mockResolvedValue({ id: 'pyq-1' });
    mockPrisma.auditLog.create.mockResolvedValueOnce({ id: 'audit-1' });

    const csvText = [
      'external_id,title,authority,category,region,application_start,application_end,exam_date,fee,official_notice_url,verification_status,PYQ_2024',
      'BPSC-NEW-72,BPSC 72nd CCE 2026,Bihar Public Service Commission (BPSC),Govt jobs,Bihar,01/05/2026,30/05/2026,15/07/2026,Rs 600,https://bpsc.bihar.gov.in/,Verified,https://bpsc.bihar.gov.in/2024.pdf',
    ].join('\n');

    const res = await request(app)
      .post('/api/v1/admin/import/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fileName: 'bpsc-update.csv',
        format: 'csv',
        content: csvText,
        autoPublishVerified: true,
      });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      created: 1,
      updated: 0,
      pyqsAdded: 1,
      eventsSynced: 1,
      skippedErrors: 0,
    });
    expect(mockPrisma.authority.findFirst).toHaveBeenCalled();
    expect(mockPrisma.opportunityEvent.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { externalId: 'BPSC-NEW-72-EXAM' },
      }),
    );
    expect(mockPrisma.previousYearPaper.upsert).toHaveBeenCalledTimes(1);
  });

  it('paginates review queue and admin sources deterministically with totalPages', async () => {
    const token = signAdminToken({
      sub: '00000000-0000-4000-8000-000000000010',
      email: 'admin@navik.local',
      role: 'ADMIN',
    });

    mockPrisma.opportunity.findMany.mockResolvedValueOnce([]);
    mockPrisma.opportunity.count.mockResolvedValueOnce(112);

    const queueRes = await request(app)
      .get('/api/v1/admin/opportunities?publicationStatus=NEEDS_REVIEW&page=2&pageSize=20')
      .set('Authorization', `Bearer ${token}`);

    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data).toMatchObject({
      total: 112,
      page: 2,
      pageSize: 20,
      totalPages: 6,
    });
    expect(mockPrisma.opportunity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 20,
        take: 20,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      }),
    );

    mockPrisma.sourceEndpoint.findMany.mockResolvedValueOnce([]);
    mockPrisma.sourceEndpoint.count.mockResolvedValueOnce(91);

    const srcRes = await request(app)
      .get('/api/v1/admin/sources?page=2&pageSize=15')
      .set('Authorization', `Bearer ${token}`);

    expect(srcRes.status).toBe(200);
    expect(srcRes.body.data).toMatchObject({
      total: 91,
      page: 2,
      pageSize: 15,
      totalPages: 7,
    });
  });

  it('supports single DELETE, bulk-delete, and bulk-update with publish gate and audit trail', async () => {
    const token = signAdminToken({
      sub: '00000000-0000-4000-8000-000000000010',
      email: 'admin@navik.local',
      role: 'ADMIN',
    });

    const id1 = '11111111-1111-4111-8111-111111111111';
    const id2 = '22222222-2222-4222-8222-222222222222';

    mockPrisma.$transaction.mockImplementation(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: typeof mockPrisma) => Promise<unknown>)(mockPrisma);
      }
      return Promise.all(arg as Promise<unknown>[]);
    });

    // 1. Single DELETE
    mockPrisma.opportunity.findUnique.mockResolvedValueOnce({
      id: id1,
      title: 'Junk Draft Exam',
      slug: 'junk-draft-exam',
      publicationStatus: 'NEEDS_REVIEW',
    });
    mockPrisma.opportunity.delete.mockResolvedValueOnce({ id: id1 });
    mockPrisma.auditLog.create.mockResolvedValueOnce({ id: 'log-del-1' });

    const delRes = await request(app)
      .delete(`/api/v1/admin/opportunities/${id1}`)
      .set('Authorization', `Bearer ${token}`);

    expect(delRes.status).toBe(200);
    expect(delRes.body.data).toMatchObject({ deleted: true, id: id1 });

    // 2. Bulk Delete
    mockPrisma.opportunity.findMany.mockResolvedValueOnce([
      { id: id1, title: 'Exam A', slug: 'exam-a' },
      { id: id2, title: 'Exam B', slug: 'exam-b' },
    ]);
    mockPrisma.opportunity.deleteMany.mockResolvedValueOnce({ count: 2 });
    mockPrisma.auditLog.create.mockResolvedValueOnce({ id: 'log-del-bulk' });

    const bulkDelRes = await request(app)
      .post('/api/v1/admin/opportunities/bulk-delete')
      .set('Authorization', `Bearer ${token}`)
      .send({ ids: [id1, id2] });

    expect(bulkDelRes.status).toBe(200);
    expect(bulkDelRes.body.data).toEqual({ deletedCount: 2, deletedIds: [id1, id2] });

    // 3. Bulk Update (one valid item published + one item missing summary skipped by publish gate)
    mockPrisma.opportunity.findMany.mockResolvedValueOnce([
      {
        id: id1,
        title: 'Ready Exam',
        category: 'exams',
        opportunityType: 'EXAM',
        region: 'Bihar',
        noticeNumber: null,
        qualification: null,
        summary: 'Valid plain-language summary text.',
        eligibilitySummary: null,
        feeSummary: null,
        vacancySummary: null,
        ageSummary: null,
        officialSourceUrl: 'https://bpsc.bihar.gov.in/',
        officialActionUrl: null,
        publicationStatus: 'NEEDS_REVIEW',
        lifecycleStatus: 'NOTIFIED',
        confidenceStatus: 'NEEDS_REVIEW',
        applicationOpenAt: null,
        applicationCloseAt: null,
        publishedAt: null,
        humanVerifiedAt: null,
        verifiedById: null,
        archivedAt: null,
      },
      {
        id: id2,
        title: 'Incomplete Exam',
        category: 'exams',
        opportunityType: 'EXAM',
        region: 'Bihar',
        noticeNumber: null,
        qualification: null,
        summary: 'Short',
        eligibilitySummary: null,
        feeSummary: null,
        vacancySummary: null,
        ageSummary: null,
        officialSourceUrl: 'https://bpsc.bihar.gov.in/',
        officialActionUrl: null,
        publicationStatus: 'NEEDS_REVIEW',
        lifecycleStatus: 'NOTIFIED',
        confidenceStatus: 'NEEDS_REVIEW',
        applicationOpenAt: null,
        applicationCloseAt: null,
        publishedAt: null,
        humanVerifiedAt: null,
        verifiedById: null,
        archivedAt: null,
      },
    ]);
    mockPrisma.opportunity.update.mockResolvedValueOnce({
      id: id1,
      title: 'Ready Exam',
      category: 'bihar',
      opportunityType: 'EXAM',
      region: 'Bihar',
      noticeNumber: null,
      qualification: null,
      summary: 'Valid plain-language summary text.',
      eligibilitySummary: null,
      feeSummary: 'Rs 600',
      vacancySummary: null,
      ageSummary: null,
      officialSourceUrl: 'https://bpsc.bihar.gov.in/',
      officialActionUrl: null,
      publicationStatus: 'PUBLISHED',
      lifecycleStatus: 'NOTIFIED',
      confidenceStatus: 'NEEDS_REVIEW',
      applicationOpenAt: null,
      applicationCloseAt: null,
    });
    mockPrisma.opportunityVersion.findFirst.mockResolvedValueOnce({ versionNumber: 1 });
    mockPrisma.opportunityVersion.create.mockResolvedValueOnce({ id: 'ver-2' });
    mockPrisma.auditLog.create.mockResolvedValueOnce({ id: 'log-upd-bulk' });

    const bulkUpdRes = await request(app)
      .post('/api/v1/admin/opportunities/bulk-update')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ids: [id1, id2],
        fields: {
          publicationStatus: 'PUBLISHED',
          category: 'bihar',
          feeSummary: 'Rs 600',
        },
        changeReason: 'Verified Bihar exam batch',
      });

    expect(bulkUpdRes.status).toBe(200);
    expect(bulkUpdRes.body.data.updatedCount).toBe(1);
    expect(bulkUpdRes.body.data.updatedIds).toEqual([id1]);
    expect(bulkUpdRes.body.data.skipped).toEqual([
      expect.objectContaining({ id: id2, reason: 'Missing summary (>= 10 chars)' }),
    ]);
  });

  it('surfaces 503 DATABASE_UNAVAILABLE clearly on login when DB credentials fail', async () => {
    env.ADMIN_EMAIL = 'admin@navik.local';
    env.ADMIN_PASSWORD_HASH = hashAdminPassword('SecretTest#99');

    mockPrisma.user.upsert.mockRejectedValueOnce({
      name: 'PrismaClientInitializationError',
      code: 'P1000',
      message: 'Authentication failed against database server',
    });

    const res = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'admin@navik.local', password: 'SecretTest#99' });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
    expect(res.body.error.message).toMatch(/Verify DATABASE_URL/i);
  });

  it('tokenizes multi-word admin search ("SBI PO") and supports expiredOnly filter', async () => {
    const token = signAdminToken({
      sub: '00000000-0000-4000-8000-000000000010',
      email: 'admin@navik.local',
      role: 'ADMIN',
    });
    mockPrisma.opportunity.findMany.mockResolvedValueOnce([]);
    mockPrisma.opportunity.count.mockResolvedValueOnce(0);

    const res = await request(app)
      .get('/api/v1/admin/opportunities?q=SBI%20PO&expiredOnly=true')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    const findArgs = mockPrisma.opportunity.findMany.mock.calls[0]?.[0];
    const serializedWhere = JSON.stringify(findArgs?.where);
    expect(serializedWhere).toContain('state bank of india');
    expect(serializedWhere).toContain('probationary officer');
    expect(serializedWhere).toContain('applicationCloseAt');
    expect(serializedWhere).toContain('APPLICATION_CLOSED');
  });
});
