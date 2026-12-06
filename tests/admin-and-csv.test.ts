import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  $disconnect: vi.fn().mockResolvedValue(undefined),
  $transaction: vi.fn(),
  user: {
    upsert: vi.fn(),
  },
  opportunity: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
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
    expect(res.body.data.rows[1].action).toBe('ERROR');
  });
});
