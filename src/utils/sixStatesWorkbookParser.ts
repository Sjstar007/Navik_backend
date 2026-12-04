import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ConfidenceStatus,
  EventType,
  LifecycleStatus,
  OpportunityType,
  PublicationStatus,
  RightsStatus,
} from '@prisma/client';
import { extractFirstIstDateFromText } from './dates.js';
import { getCell, readXlsxSheets } from './workbookParser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const SIX_STATES_WORKBOOK_PATH = path.resolve(
  __dirname,
  '../../data_source_workbook/Navik_Dataset_6States_v1.xlsx',
);

export interface SixStatesAuthority {
  slug: string;
  name: string;
  shortName: string;
  authorityType: string;
  officialDomain: string;
  region: string;
  description: string;
}

export interface SixStatesSourceEndpoint {
  externalCode: string;
  authoritySlug: string;
  url: string;
  title: string;
  sourceType: string;
  accessMethod: string;
  rightsStatus: RightsStatus;
  rightsEvidence: string;
}

export interface SixStatesOpportunity {
  externalId: string;
  slug: string;
  title: string;
  category: string;
  opportunityType: OpportunityType;
  authoritySlug: string;
  region: string;
  noticeNumber: string | null;
  noticeYear: number | null;
  qualification: string | null;
  summary: string;
  eligibilitySummary: string | null;
  feeSummary: string | null;
  vacancySummary: string | null;
  ageSummary: string | null;
  officialSourceUrl: string;
  officialActionUrl: string | null;
  officialActionLabel: string | null;
  sourceTitle: string;
  sourcePublishedAt: Date | null;
  applicationOpenAt: Date | null;
  applicationCloseAt: Date | null;
  machineCheckedAt: Date | null;
  humanVerifiedAt: Date | null;
  publishedAt: Date | null;
  publicationStatus: PublicationStatus;
  lifecycleStatus: LifecycleStatus;
  confidenceStatus: ConfidenceStatus;
  isTentative: boolean;
  examDateEvent: {
    externalId: string;
    title: string;
    eventAt: Date;
    eventStatus: string;
  } | null;
}

export interface SixStatesEvent {
  externalId: string;
  opportunityExternalId: string;
  eventType: EventType;
  eventStatus: string;
  title: string;
  eventAt: Date | null;
  confidenceStatus: ConfidenceStatus;
}

export interface ParsedSixStatesDataset {
  authorities: SixStatesAuthority[];
  sourceEndpoints: SixStatesSourceEndpoint[];
  opportunities: SixStatesOpportunity[];
  events: SixStatesEvent[];
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

function normalizeNullField(raw: string): string | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (
    lower === 'not stated in the source' ||
    lower === 'not stated' ||
    lower === 'not applicable' ||
    lower === 'na' ||
    lower === 'n/a' ||
    lower.startsWith('pending')
  ) {
    return null;
  }
  return raw;
}

function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'official-portal';
  }
}

function extractYearFromText(raw: string): number | null {
  const match = /\b(202[4-7])\b/.exec(raw);
  return match?.[1] ? Number(match[1]) : null;
}

function deriveShortName(authorityName: string): string {
  const parenMatch = /\(([A-Z0-9/-]{2,15})\)/.exec(authorityName);
  if (parenMatch?.[1]) return parenMatch[1];
  const lower = authorityName.toLowerCase();
  if (
    lower.includes('staff selection commission') &&
    !lower.includes('haryana') &&
    !lower.includes('rajasthan') &&
    !lower.includes('bihar')
  ) {
    return 'SSC';
  }
  if (lower.includes('ibps') || lower.includes('banking personnel selection')) return 'IBPS';
  if (lower.includes('state bank of india')) return 'SBI';
  if (lower.includes('railway recruitment')) return 'RRB';
  return authorityName.split(',')[0]?.slice(0, 28).trim() || authorityName.slice(0, 28);
}

function normalizeRegion(state: string, rawRegion: string): string {
  if (state === 'Central / All India' || rawRegion === 'All India') return 'All India';
  return state || rawRegion || 'All India';
}

function mapAuthoritySlug(authorityName: string, state: string, url: string): string {
  const lower = authorityName.toLowerCase();
  if (lower.includes('(ssc)') || lower === 'staff selection commission') return 'ssc';
  if (lower.includes('(ibps)') || lower.includes('banking personnel selection')) return 'ibps';
  if (lower.includes('(sbi)') || lower.includes('state bank of india')) return 'sbi';
  if (lower.includes('railway recruitment board') || lower.includes('(rrb)')) return 'rrb';
  if (lower.includes('(rpsc)') || lower.includes('rajasthan public service')) return 'rpsc';
  if (lower.includes('(rssb)') || lower.includes('rajasthan staff selection')) return 'rssb';
  if (lower.includes('(hssc)') || lower.includes('haryana staff selection')) return 'hssc';
  if (lower.includes('(hpsc)') || lower.includes('haryana public service')) return 'hpsc';
  if (lower.includes('(bpsc)') || lower.includes('bihar public service')) return 'bpsc';
  if (lower.includes('(bssc)') || lower.includes('bihar staff selection')) return 'bssc';
  if (lower.includes('(csbc)')) return 'csbc';
  if (lower.includes('(bpssc)')) return 'bpssc';
  if (lower.includes('(btsc)')) return 'btsc';
  if (lower.includes('(uppsc)')) return 'uppsc';
  if (lower.includes('(upsssc)')) return 'upsssc';
  if (lower.includes('(mpsc)')) return 'mpsc';
  if (lower.includes('(mpesb)')) return 'mpesb';
  if (lower.includes('(mppsc)')) return 'mppsc';
  if (lower.includes('(upsc)')) return 'upsc';
  if (lower.includes('(nta)') || lower.includes('national testing agency')) return 'nta';
  if (lower.includes('(nsp)') || lower.includes('national scholarship portal')) return 'nsp';
  if (lower.includes('swayam')) return 'swayam';

  const short = deriveShortName(authorityName);
  return (
    slugify(`${short}-${state === 'Central / All India' ? '' : state}`) ||
    slugify(extractDomain(url))
  );
}

function mapCategory(
  mainCategory: string,
  subcategory: string,
  state: string,
  authorityName: string,
): string {
  const combined = `${mainCategory} ${subcategory} ${authorityName}`.toLowerCase();
  if (
    combined.includes('ssc') &&
    !combined.includes('hssc') &&
    !combined.includes('bssc') &&
    !combined.includes('upsssc') &&
    !combined.includes('bpssc') &&
    !combined.includes('rssb')
  ) {
    return 'ssc';
  }
  if (combined.includes('ibps') || combined.includes('sbi') || combined.includes('banking')) {
    return 'banking';
  }
  if (combined.includes('railway') || combined.includes('rrb')) {
    return 'railways';
  }
  if (mainCategory.toLowerCase().includes('scholarship')) return 'scholarships';
  if (mainCategory.toLowerCase().includes('admission')) return 'admissions';
  if (mainCategory.toLowerCase().includes('course')) return 'courses';
  if (mainCategory.toLowerCase().includes('scheme')) return 'schemes';
  if (mainCategory.toLowerCase().includes('result')) return 'results';
  if (state === 'Rajasthan') return 'rajasthan';
  if (state === 'Haryana') return 'haryana';
  if (state === 'Bihar') return 'bihar';
  if (state === 'Uttar Pradesh') return 'uttar-pradesh';
  if (state === 'Maharashtra') return 'maharashtra';
  if (state === 'Madhya Pradesh') return 'madhya-pradesh';
  if (mainCategory.toLowerCase().includes('exam')) return 'exams';
  return 'general';
}

function mapOpportunityType(mainCategory: string, rawStatus: string): OpportunityType {
  const cat = mainCategory.toLowerCase();
  const status = rawStatus.toLowerCase();
  if (cat.includes('scholarship')) return 'SCHOLARSHIP';
  if (cat.includes('admission')) return 'ADMISSION';
  if (cat.includes('course')) return 'COURSE';
  if (cat.includes('scheme')) return 'SCHEME';
  if (cat.includes('result') || status === 'result declared') return 'RESULT';
  if (
    cat.includes('board exam') ||
    cat.includes('entrance') ||
    cat === 'exams' ||
    cat === 'govt exams'
  ) {
    return 'EXAM';
  }
  return 'JOB';
}

function mapLifecycleStatus(rawStatus: string, isTentative: boolean): LifecycleStatus {
  const lower = rawStatus.toLowerCase();
  if (lower.includes('postponed')) return 'POSTPONED';
  if (lower.includes('cancel')) return 'CANCELLED';
  if (lower.includes('admit card')) return 'ADMIT_CARD_OUT';
  if (lower.includes('answer key')) return 'ANSWER_KEY_OUT';
  if (lower.includes('result declared') || lower.includes('results declared')) {
    return 'RESULT_DECLARED';
  }
  if (
    lower.includes('open applications') ||
    lower === 'open' ||
    lower.startsWith('applications open') ||
    lower.includes('ongoing monthly scheme') ||
    lower.includes('ongoing annual scheme') ||
    lower.includes('ongoing scheme') ||
    lower.includes('ongoing registration') ||
    lower === 'ongoing'
  ) {
    return 'APPLICATION_OPEN';
  }
  if (
    lower.startsWith('completed') ||
    lower.startsWith('closed') ||
    lower.startsWith('exam completed') ||
    lower.includes('applications closed') ||
    lower.includes('in progress') ||
    lower.includes('document verification') ||
    lower.includes('counselling') ||
    lower.includes('screening held') ||
    lower.includes('exam held') ||
    lower.includes('exam in progress') ||
    lower.includes('interview') ||
    lower.includes('admission rounds completed')
  ) {
    return 'APPLICATION_CLOSED';
  }
  if (lower.includes('upcoming') || lower === 'announced') {
    return isTentative ? 'TENTATIVE' : 'NOTIFIED';
  }
  return isTentative ? 'TENTATIVE' : 'NOTIFIED';
}

function mapVerification(rawVerification: string): {
  publicationStatus: PublicationStatus;
  confidenceStatus: ConfidenceStatus;
  isTentative: boolean;
} {
  const lower = rawVerification.trim().toLowerCase();
  if (lower === 'verified') {
    return {
      publicationStatus: 'PUBLISHED',
      confidenceStatus: 'VERIFIED',
      isTentative: false,
    };
  }
  if (lower === 'partially verified') {
    return {
      publicationStatus: 'NEEDS_REVIEW',
      confidenceStatus: 'PARTIALLY_VERIFIED',
      isTentative: false,
    };
  }
  if (lower === 'tentative') {
    return {
      publicationStatus: 'NEEDS_REVIEW',
      confidenceStatus: 'TENTATIVE',
      isTentative: true,
    };
  }
  return {
    publicationStatus: 'NEEDS_REVIEW',
    confidenceStatus: 'NEEDS_REVIEW',
    isTentative: false,
  };
}

function mapEventType(rawType: string): EventType {
  const lower = rawType.toLowerCase();
  if (lower.includes('close')) return 'APPLICATION_CLOSE';
  if (lower.includes('open')) return 'APPLICATION_OPEN';
  if (lower.includes('admit')) return 'ADMIT_CARD';
  if (lower.includes('answer')) return 'ANSWER_KEY';
  if (lower.includes('result')) return 'RESULT';
  if (lower.includes('exam')) return 'EXAM_SCHEDULE';
  if (lower.includes('corrigend')) return 'CORRIGENDUM';
  return 'NOTIFICATION';
}

export async function parseSixStatesWorkbook(
  workbookPath: string = SIX_STATES_WORKBOOK_PATH,
): Promise<ParsedSixStatesDataset> {
  const sheets = await readXlsxSheets(workbookPath);
  const authorityMap = new Map<string, SixStatesAuthority>();
  const sourceEndpoints: SixStatesSourceEndpoint[] = [];
  const opportunities: SixStatesOpportunity[] = [];
  const events: SixStatesEvent[] = [];

  // 1. Parse SOURCE_DIRECTORY (73 official sources; rights strictly UNKNOWN)
  const sourceRows = sheets.get('SOURCE_DIRECTORY') ?? [];
  for (const row of sourceRows.slice(1)) {
    const code = getCell(row, 1);
    const authorityName = getCell(row, 2);
    const state = getCell(row, 3);
    const domain = getCell(row, 4);
    const url = getCell(row, 5);
    const mainCategory = getCell(row, 6);
    const sourceType = getCell(row, 8);
    const reviewNote = getCell(row, 9);

    if (!code || !authorityName || !url.startsWith('http')) continue;

    const slug = mapAuthoritySlug(authorityName, state, url);
    if (!authorityMap.has(slug)) {
      authorityMap.set(slug, {
        slug,
        name: authorityName,
        shortName: deriveShortName(authorityName),
        authorityType: sourceType || 'Official Portal',
        officialDomain: domain || extractDomain(url),
        region: normalizeRegion(state, state),
        description: `${authorityName} official portal (${mainCategory}, ${state}).`,
      });
    }

    sourceEndpoints.push({
      externalCode: code,
      authoritySlug: slug,
      url,
      title: `${deriveShortName(authorityName)} Official Portal`,
      sourceType: sourceType || 'Official portal',
      accessMethod: 'Direct official portal reference',
      rightsStatus: 'UNKNOWN',
      rightsEvidence: reviewNote || 'NOT REVIEWED — no rights clearance',
    });
  }

  // 2. Parse MASTER (216 rows; only "Verified" becomes PUBLISHED)
  const masterRows = sheets.get('MASTER') ?? [];
  for (const row of masterRows.slice(1)) {
    const externalId = getCell(row, 1);
    const mainCategory = getCell(row, 2);
    const subcategory = getCell(row, 3);
    const state = getCell(row, 4);
    const authorityName = getCell(row, 5);
    const title = getCell(row, 6);
    const postProgramme = normalizeNullField(getCell(row, 7));
    const vacancies = normalizeNullField(getCell(row, 8));
    const pay = normalizeNullField(getCell(row, 9));
    const appStartRaw = getCell(row, 10);
    const appEndRaw = getCell(row, 11);
    const examDateRaw = getCell(row, 12);
    const fee = normalizeNullField(getCell(row, 13));
    const selection = normalizeNullField(getCell(row, 14));
    const eligibility = normalizeNullField(getCell(row, 15));
    const age = normalizeNullField(getCell(row, 16));
    const qualification = normalizeNullField(getCell(row, 17));
    const rawRegion = getCell(row, 18);
    const noticeNumber = normalizeNullField(getCell(row, 19));
    const rawLifecycle = getCell(row, 20);
    const officialNoticeUrl = getCell(row, 21);
    const officialApplyUrl = getCell(row, 22);
    const rawVerification = getCell(row, 23);
    const lastCheckedRaw = getCell(row, 24);
    const nextAction = normalizeNullField(getCell(row, 25));
    const notes = normalizeNullField(getCell(row, 26));

    if (!externalId || !title || !officialNoticeUrl.startsWith('http')) continue;

    const authoritySlug = mapAuthoritySlug(authorityName, state, officialNoticeUrl);
    if (!authorityMap.has(authoritySlug)) {
      authorityMap.set(authoritySlug, {
        slug: authoritySlug,
        name: authorityName,
        shortName: deriveShortName(authorityName),
        authorityType: 'Official Authority',
        officialDomain: extractDomain(officialNoticeUrl),
        region: normalizeRegion(state, rawRegion),
        description: `${authorityName} official portal.`,
      });
    }

    const verification = mapVerification(rawVerification);
    const lifecycleStatus = mapLifecycleStatus(rawLifecycle, verification.isTentative);
    const applicationOpenAt = extractFirstIstDateFromText(appStartRaw, false);
    const applicationCloseAt = extractFirstIstDateFromText(appEndRaw, true);
    const machineCheckedAt = extractFirstIstDateFromText(lastCheckedRaw, false);
    const examDate = extractFirstIstDateFromText(examDateRaw, false);

    // Ensure close >= open if source has inverted/approximate dates
    const validCloseAt =
      applicationOpenAt && applicationCloseAt && applicationCloseAt < applicationOpenAt
        ? null
        : applicationCloseAt;

    const summaryParts = [
      postProgramme ? `Post/Programme: ${postProgramme}.` : null,
      pay ? `Pay/Benefit: ${pay}.` : null,
      selection ? `Selection: ${selection}.` : null,
      notes,
      nextAction ? `Next step: ${nextAction}.` : null,
    ].filter(Boolean);

    const slug = slugify(`${externalId}-${title}`);
    const yearFromNotice =
      extractYearFromText(noticeNumber ?? '') ??
      extractYearFromText(title) ??
      (applicationOpenAt ? applicationOpenAt.getUTCFullYear() : null);

    const oppType = mapOpportunityType(mainCategory, rawLifecycle);

    opportunities.push({
      externalId,
      slug,
      title,
      category: mapCategory(mainCategory, subcategory, state, authorityName),
      opportunityType: oppType,
      authoritySlug,
      region: normalizeRegion(state, rawRegion),
      noticeNumber,
      noticeYear: yearFromNotice,
      qualification,
      summary: summaryParts.join(' ') || `${title} (${authorityName}).`,
      eligibilitySummary: eligibility ?? qualification,
      feeSummary: fee,
      vacancySummary: vacancies,
      ageSummary: age,
      officialSourceUrl: officialNoticeUrl,
      officialActionUrl: officialApplyUrl.startsWith('http') ? officialApplyUrl : null,
      officialActionLabel:
        oppType === 'SCHEME' || oppType === 'SCHOLARSHIP'
          ? 'Open Official Portal'
          : 'Visit Official Portal',
      sourceTitle: `${deriveShortName(authorityName)} Official Notice`,
      sourcePublishedAt: applicationOpenAt,
      applicationOpenAt,
      applicationCloseAt: validCloseAt,
      machineCheckedAt,
      humanVerifiedAt: verification.publicationStatus === 'PUBLISHED' ? machineCheckedAt : null,
      publishedAt:
        verification.publicationStatus === 'PUBLISHED'
          ? (applicationOpenAt ?? machineCheckedAt)
          : null,
      publicationStatus: verification.publicationStatus,
      lifecycleStatus,
      confidenceStatus: verification.confidenceStatus,
      isTentative: verification.isTentative,
      examDateEvent: examDate
        ? {
            externalId: `${externalId}-EXAM`,
            title: `${title} — Examination Date`,
            eventAt: examDate,
            eventStatus: rawLifecycle || 'Scheduled',
          }
        : null,
    });
  }

  // 3. Parse EVENT_CALENDAR (32 rows)
  const eventRows = sheets.get('EVENT_CALENDAR') ?? [];
  const knownOppIds = new Set(opportunities.map((o) => o.externalId));
  for (const row of eventRows.slice(1)) {
    const externalId = getCell(row, 1);
    const opportunityExternalId = getCell(row, 2);
    const rawType = getCell(row, 3);
    const title = getCell(row, 4);
    const eventDateRaw = getCell(row, 5);
    const status = getCell(row, 10);
    const rawVerif = getCell(row, 11);

    if (!externalId || !opportunityExternalId || !knownOppIds.has(opportunityExternalId)) continue;

    const verif = mapVerification(rawVerif);
    events.push({
      externalId,
      opportunityExternalId,
      eventType: mapEventType(rawType),
      eventStatus: status || rawType,
      title: title || rawType,
      eventAt: extractFirstIstDateFromText(eventDateRaw, false),
      confidenceStatus: verif.confidenceStatus,
    });
  }

  return {
    authorities: Array.from(authorityMap.values()),
    sourceEndpoints,
    opportunities,
    events,
  };
}
