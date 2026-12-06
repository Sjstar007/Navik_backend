import { describe, expect, it } from 'vitest';
import {
  extractFirstIstDateFromText,
  isValidDateWindow,
  parseIstDateOnlyToUtc,
} from '../src/utils/dates.js';
import { validatePublicHttpUrl } from '../src/utils/urlSecurity.js';
import { parseMasterWorkbook } from '../src/utils/workbookParser.js';
import { parseSixStatesWorkbook } from '../src/utils/sixStatesWorkbookParser.js';

describe('IST Date Rules & SSRF URL Security', () => {
  it('converts YYYY-MM-DD dates as Asia/Kolkata local dates into UTC', () => {
    const startUtc = parseIstDateOnlyToUtc('2026-12-20', false);
    const endUtc = parseIstDateOnlyToUtc('2026-12-20', true);

    expect(startUtc?.toISOString()).toBe('2026-12-19T18:30:00.000Z');
    expect(endUtc?.toISOString()).toBe('2026-12-20T18:29:59.999Z');
    expect(parseIstDateOnlyToUtc('2026-02-30')).toBeNull();
  });

  it('extracts date tokens and checks application date windows', () => {
    const open = extractFirstIstDateFromText('2026-11-30 (application window start shown)');
    const close = extractFirstIstDateFromText('2026-12-20', true);

    expect(open).not.toBeNull();
    expect(close).not.toBeNull();
    expect(isValidDateWindow(open, close)).toBe(true);
    expect(isValidDateWindow(close, open)).toBe(false);

    // Supports DD/MM/YYYY, named months, and Excel serials while rejecting invalid calendar dates
    expect(extractFirstIstDateFromText('30/11/2026', false)?.toISOString()).toBe(
      '2026-11-29T18:30:00.000Z',
    );
    expect(extractFirstIstDateFromText('01 May 2026', false)?.toISOString()).toBe(
      '2026-04-30T18:30:00.000Z',
    );
    expect(extractFirstIstDateFromText('46143', false)?.toISOString()).toBe(
      '2026-04-30T18:30:00.000Z',
    );
    expect(extractFirstIstDateFromText('31/02/2026')).toBeNull();
  });

  it('blocks SSRF targets such as localhost, private IPs, metadata IPs, and non-HTTP schemes', () => {
    expect(validatePublicHttpUrl('https://ssc.gov.in/').valid).toBe(true);
    expect(validatePublicHttpUrl('http://localhost:4000/test').valid).toBe(false);
    expect(validatePublicHttpUrl('http://127.0.0.1/admin').valid).toBe(false);
    expect(validatePublicHttpUrl('http://169.254.169.254/latest/meta-data/').valid).toBe(false);
    expect(validatePublicHttpUrl('http://10.0.0.5/internal').valid).toBe(false);
    expect(validatePublicHttpUrl('http://192.168.1.10/').valid).toBe(false);
    expect(validatePublicHttpUrl('javascript:alert(1)').valid).toBe(false);
  });
});

describe('Master Workbook Parser', () => {
  it('parses the master Excel workbook with UNKNOWN rights and NEEDS_REVIEW publication gates', async () => {
    const parsed = await parseMasterWorkbook();

    expect(parsed.sourceEndpoints.length).toBeGreaterThanOrEqual(40);
    expect(parsed.opportunities.length).toBeGreaterThanOrEqual(8);
    expect(parsed.events.length).toBeGreaterThanOrEqual(8);

    // Every source endpoint must default to UNKNOWN rights status
    for (const ep of parsed.sourceEndpoints) {
      expect(ep.rightsStatus).toBe('UNKNOWN');
    }

    // Every research capture opportunity must remain NEEDS_REVIEW (never auto-published)
    for (const opp of parsed.opportunities) {
      expect(opp.publicationStatus).toBe('NEEDS_REVIEW');
    }
  });

  it('parses Navik_Dataset_6States_v1.xlsx with 32 Verified PUBLISHED rows and 184 NEEDS_REVIEW rows', async () => {
    const parsed = await parseSixStatesWorkbook();

    expect(parsed.sourceEndpoints).toHaveLength(73);
    expect(parsed.opportunities).toHaveLength(216);
    expect(parsed.events).toHaveLength(32);

    const published = parsed.opportunities.filter((o) => o.publicationStatus === 'PUBLISHED');
    const needsReview = parsed.opportunities.filter((o) => o.publicationStatus === 'NEEDS_REVIEW');

    expect(published).toHaveLength(32);
    expect(needsReview).toHaveLength(184);

    for (const ep of parsed.sourceEndpoints) {
      expect(ep.rightsStatus).toBe('UNKNOWN');
    }
  });
});
