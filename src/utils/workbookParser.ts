import fs from 'node:fs/promises';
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
import { XMLParser } from 'fast-xml-parser';
import JSZip from 'jszip';
import { extractFirstIstDateFromText } from './dates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_WORKBOOK_PATH = path.resolve(
  __dirname,
  '../../data_source_workbook/Government_Platform_Master_Data_Source_SEO_Workbook_UPDATED_v4.xlsx',
);

export interface ParsedAuthority {
  slug: string;
  name: string;
  shortName: string;
  authorityType: string;
  officialDomain: string;
  region: string;
  description: string;
}

export interface ParsedSourceEndpoint {
  externalCode: string;
  authoritySlug: string;
  category: string;
  url: string;
  title: string;
  sourceType: string;
  accessMethod: string;
  rightsStatus: RightsStatus;
  rightsEvidence: string;
}

export interface ParsedEvidenceRow {
  evidenceId: string;
  dateChecked: Date | null;
  authorityName: string;
  title: string;
  url: string;
  confirms: string;
  doesNotConfirm: string;
}

export interface ParsedOpportunityRow {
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
  sourceTitle: string;
  sourcePublishedAt: Date | null;
  applicationOpenAt: Date | null;
  applicationCloseAt: Date | null;
  machineCheckedAt: Date | null;
  publicationStatus: PublicationStatus;
  lifecycleStatus: LifecycleStatus;
  confidenceStatus: ConfidenceStatus;
  isTentative: boolean;
}

export interface ParsedEventRow {
  externalId: string;
  opportunityExternalId: string;
  eventType: EventType;
  eventStatus: string;
  title: string;
  eventAt: Date | null;
  confidenceStatus: ConfidenceStatus;
  sourceUrl: string;
}

export interface ParsedWorkbookData {
  authorities: ParsedAuthority[];
  sourceEndpoints: ParsedSourceEndpoint[];
  evidences: ParsedEvidenceRow[];
  opportunities: ParsedOpportunityRow[];
  events: ParsedEventRow[];
}

function asArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined) return [];
  return Array.isArray(val) ? val : [val];
}

function colRefToIndex(ref: string): number {
  const match = /^([A-Z]+)/.exec(ref);
  const letters = match?.[1] ?? 'A';
  let idx = 0;
  for (const ch of letters) {
    idx = idx * 26 + (ch.charCodeAt(0) - 64);
  }
  return idx - 1;
}

function decodeCommonEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractTextFromXmlNode(node: unknown): string {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
    return decodeCommonEntities(String(node));
  }
  if (Array.isArray(node)) {
    return node.map(extractTextFromXmlNode).join('');
  }
  if (typeof node === 'object') {
    const record = node as Record<string, unknown>;
    if ('#text' in record) return extractTextFromXmlNode(record['#text']);
    if ('t' in record) return extractTextFromXmlNode(record.t);
    if ('r' in record) return extractTextFromXmlNode(record.r);
  }
  return '';
}

export async function readXlsxSheetsFromBuffer(buffer: Buffer): Promise<Map<string, string[][]>> {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: false,
  });

  const sharedStrings: string[] = [];
  const sharedFile = zip.file('xl/sharedStrings.xml');
  if (sharedFile) {
    const sharedXml = parser.parse(await sharedFile.async('string')) as {
      sst?: { si?: unknown };
    };
    for (const si of asArray(sharedXml.sst?.si)) {
      sharedStrings.push(extractTextFromXmlNode(si).trim());
    }
  }

  const wbFile = zip.file('xl/workbook.xml');
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (!wbFile || !relsFile) {
    throw new Error('Invalid XLSX archive: missing workbook.xml or relationships');
  }

  const wbXml = parser.parse(await wbFile.async('string')) as {
    workbook?: { sheets?: { sheet?: unknown } };
  };
  const relsXml = parser.parse(await relsFile.async('string')) as {
    Relationships?: { Relationship?: unknown };
  };

  const relMap = new Map<string, string>();
  for (const rel of asArray(relsXml.Relationships?.Relationship)) {
    const r = rel as { '@_Id'?: string; '@_Target'?: string };
    if (r['@_Id'] && r['@_Target']) {
      const target = r['@_Target'].replace(/^\/+/, '');
      relMap.set(r['@_Id'], target.startsWith('xl/') ? target : `xl/${target}`);
    }
  }

  const sheets = new Map<string, string[][]>();

  for (const sheetRaw of asArray(wbXml.workbook?.sheets?.sheet)) {
    const sheetMeta = sheetRaw as { '@_name'?: string; '@_r:id'?: string };
    const name = sheetMeta['@_name'];
    const rid = sheetMeta['@_r:id'];
    const target = rid ? relMap.get(rid) : undefined;
    if (!name || !target) continue;

    const sheetFile = zip.file(target);
    if (!sheetFile) continue;

    const sheetXml = parser.parse(await sheetFile.async('string')) as {
      worksheet?: { sheetData?: { row?: unknown } };
    };

    const rows: string[][] = [];
    for (const rowRaw of asArray(sheetXml.worksheet?.sheetData?.row)) {
      const rowObj = rowRaw as { c?: unknown };
      const rowCells: string[] = [];

      for (const cellRaw of asArray(rowObj.c)) {
        const cell = cellRaw as {
          '@_r'?: string;
          '@_t'?: string;
          v?: unknown;
          is?: unknown;
        };
        const colIdx = cell['@_r'] ? colRefToIndex(cell['@_r']) : rowCells.length;
        let value = '';
        const type = cell['@_t'];

        if (type === 's' && cell.v !== undefined) {
          value = sharedStrings[Number(cell.v)] ?? '';
        } else if (type === 'inlineStr' && cell.is !== undefined) {
          value = extractTextFromXmlNode(cell.is).trim();
        } else if (cell.v !== undefined) {
          value = extractTextFromXmlNode(cell.v).trim();
        }

        rowCells[colIdx] = value;
      }

      if (rowCells.some((v) => v && v.length > 0)) {
        rows.push(rowCells);
      }
    }

    sheets.set(name, rows);
  }

  return sheets;
}

export async function readXlsxSheets(workbookPath: string): Promise<Map<string, string[][]>> {
  const buffer = await fs.readFile(workbookPath);
  return readXlsxSheetsFromBuffer(buffer);
}

export function getCell(row: string[], oneBasedCol: number): string {
  return (row[oneBasedCol - 1] ?? '').trim();
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

function normalizeNullPlaceholder(raw: string): string | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (
    lower.startsWith('pending') ||
    lower.startsWith('not stated') ||
    lower.startsWith('not shown') ||
    lower.startsWith('not announced') ||
    lower.startsWith('not applicable') ||
    lower.startsWith('to be verified') ||
    lower.startsWith('check ') ||
    lower.startsWith('see ') ||
    lower.startsWith('verify ')
  ) {
    return null;
  }
  return raw;
}

function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'official-source-pending';
  }
}

function mapAuthoritySlugAndMeta(
  rawAuthority: string,
  rawCategory: string,
  rawUrl: string,
): { slug: string; shortName: string; region: string } {
  const lower = rawAuthority.toLowerCase();
  const catLower = rawCategory.toLowerCase();

  if (
    lower.includes('staff selection commission') &&
    !lower.includes('haryana') &&
    !lower.includes('rajasthan')
  ) {
    return { slug: 'ssc', shortName: 'SSC', region: 'All India' };
  }
  if (lower.includes('ibps') || lower.includes('banking personnel selection')) {
    return { slug: 'ibps', shortName: 'IBPS', region: 'All India' };
  }
  if (lower.includes('state bank of india') || lower === 'sbi') {
    return { slug: 'sbi', shortName: 'SBI', region: 'All India' };
  }
  if (lower.includes('railway recruitment')) {
    return { slug: 'rrb', shortName: 'RRB', region: 'All India' };
  }
  if (lower.includes('rajasthan public service')) {
    return { slug: 'rpsc', shortName: 'RPSC', region: 'Rajasthan' };
  }
  if (lower.includes('rajasthan staff selection')) {
    return { slug: 'rssb', shortName: 'RSSB', region: 'Rajasthan' };
  }
  if (lower.includes('rajasthan')) {
    return { slug: 'rajasthan-recruitment', shortName: 'Rajasthan Portal', region: 'Rajasthan' };
  }
  if (lower.includes('haryana staff selection') || lower === 'hssc') {
    return { slug: 'hssc', shortName: 'HSSC', region: 'Haryana' };
  }
  if (lower.includes('haryana public service')) {
    return { slug: 'hpsc', shortName: 'HPSC', region: 'Haryana' };
  }
  if (lower.includes('national scholarship portal') || lower === 'nsp') {
    return { slug: 'nsp', shortName: 'NSP', region: 'All India' };
  }
  if (lower.includes('national testing agency') || lower === 'nta') {
    return { slug: 'nta', shortName: 'NTA', region: 'All India' };
  }
  if (lower.includes('union public service commission') || lower === 'upsc') {
    return { slug: 'upsc', shortName: 'UPSC', region: 'All India' };
  }
  if (lower.includes('swayam')) {
    return { slug: 'swayam', shortName: 'SWAYAM', region: 'All India' };
  }

  const domain = extractDomain(rawUrl);
  const shortName =
    rawAuthority.length <= 16 ? rawAuthority : rawAuthority.split(' ').slice(0, 2).join(' ');
  const region = catLower.includes('rajasthan')
    ? 'Rajasthan'
    : catLower.includes('haryana')
      ? 'Haryana'
      : 'All India';

  return { slug: slugify(rawAuthority) || slugify(domain), shortName, region };
}

function mapCategorySlug(mainCategory: string, subcategory: string): string {
  const combined = `${mainCategory} ${subcategory}`.toLowerCase();
  if (combined.includes('ssc')) return 'ssc';
  if (combined.includes('banking') || combined.includes('ibps') || combined.includes('sbi')) {
    return 'banking';
  }
  if (combined.includes('railway') || combined.includes('rrb')) return 'railways';
  if (combined.includes('rajasthan')) return 'rajasthan';
  if (combined.includes('haryana')) return 'haryana';
  if (combined.includes('scholarship')) return 'scholarships';
  if (combined.includes('admission')) return 'admissions';
  if (combined.includes('course')) return 'courses';
  if (combined.includes('scheme')) return 'schemes';
  if (combined.includes('exam')) return 'exams';
  return slugify(mainCategory) || 'general';
}

function mapOpportunityType(mainCategory: string, empType: string): OpportunityType {
  const combined = `${mainCategory} ${empType}`.toLowerCase();
  if (combined.includes('scholarship')) return 'SCHOLARSHIP';
  if (
    combined.includes('entrance') ||
    combined.includes('competitive exam') ||
    combined.includes('exam')
  ) {
    return 'EXAM';
  }
  if (combined.includes('admission')) return 'ADMISSION';
  if (combined.includes('course')) return 'COURSE';
  if (combined.includes('scheme')) return 'SCHEME';
  return 'JOB';
}

function mapEventType(rawType: string): EventType {
  const lower = rawType.toLowerCase();
  if (lower.includes('deadline') || lower.includes('closing')) return 'APPLICATION_CLOSE';
  if (lower.includes('open')) return 'APPLICATION_OPEN';
  if (lower.includes('call letter') || lower.includes('admit')) return 'ADMIT_CARD';
  if (lower.includes('answer key')) return 'ANSWER_KEY';
  if (lower.includes('result')) return 'RESULT';
  if (lower.includes('notification')) return 'NOTIFICATION';
  if (lower.includes('exam')) return 'EXAM_SCHEDULE';
  if (lower.includes('corrigendum')) return 'CORRIGENDUM';
  return 'NOTIFICATION';
}

export async function parseMasterWorkbook(
  workbookPath: string = DEFAULT_WORKBOOK_PATH,
): Promise<ParsedWorkbookData> {
  const sheets = await readXlsxSheets(workbookPath);

  const authorityMap = new Map<string, ParsedAuthority>();
  const sourceEndpoints: ParsedSourceEndpoint[] = [];
  const evidences: ParsedEvidenceRow[] = [];
  const opportunities: ParsedOpportunityRow[] = [];
  const events: ParsedEventRow[] = [];

  // 1. Parse SOURCE_ENDPOINTS
  const endpointRows = sheets.get('SOURCE_ENDPOINTS') ?? [];
  for (const row of endpointRows.slice(1)) {
    const code = getCell(row, 1);
    const category = getCell(row, 2);
    const publisher = getCell(row, 3);
    const purpose = getCell(row, 4);
    const url = getCell(row, 5);
    const endpointType = getCell(row, 6);
    const accessNote = getCell(row, 10);
    const evidenceNote = getCell(row, 12);

    if (!code || !publisher || !url.startsWith('http')) continue;

    const meta = mapAuthoritySlugAndMeta(publisher, category, url);
    if (!authorityMap.has(meta.slug)) {
      authorityMap.set(meta.slug, {
        slug: meta.slug,
        name: publisher,
        shortName: meta.shortName,
        authorityType: endpointType || 'Official Portal',
        officialDomain: extractDomain(url),
        region: meta.region,
        description: `${publisher} official source endpoint (${category}).`,
      });
    }

    sourceEndpoints.push({
      externalCode: code,
      authoritySlug: meta.slug,
      category,
      url,
      title: purpose || publisher,
      sourceType: endpointType || 'Official portal',
      accessMethod: accessNote || 'Manual review / permitted link',
      rightsStatus: 'UNKNOWN',
      rightsEvidence: evidenceNote || 'Workbook seed: rights review pending',
    });
  }

  // 2. Parse RESEARCH_EVIDENCE_LOG
  const evidenceRows = sheets.get('RESEARCH_EVIDENCE_LOG') ?? [];
  for (const row of evidenceRows.slice(1)) {
    const evidenceId = getCell(row, 1);
    const dateStr = getCell(row, 2);
    const authorityName = getCell(row, 3);
    const title = getCell(row, 4);
    const url = getCell(row, 5);
    const confirms = getCell(row, 6);
    const doesNotConfirm = getCell(row, 7);

    if (!evidenceId || !url.startsWith('http')) continue;

    evidences.push({
      evidenceId,
      dateChecked: extractFirstIstDateFromText(dateStr),
      authorityName,
      title,
      url,
      confirms,
      doesNotConfirm,
    });
  }

  // 3. Parse OPPORTUNITY_MASTER (ALWAYS marked NEEDS_REVIEW — never auto-published)
  const oppRows = sheets.get('OPPORTUNITY_MASTER') ?? [];
  for (const row of oppRows.slice(3)) {
    const externalId = getCell(row, 1);
    const mainCategory = getCell(row, 2);
    const subcategory = getCell(row, 3);
    const region = getCell(row, 4) || 'All India';
    const authorityName = getCell(row, 5);
    const title = getCell(row, 6);
    const empType = getCell(row, 8);
    const qualification = normalizeNullPlaceholder(getCell(row, 9));
    const ageMin = normalizeNullPlaceholder(getCell(row, 11));
    const ageMax = normalizeNullPlaceholder(getCell(row, 12));
    const vacancies = normalizeNullPlaceholder(getCell(row, 14));
    const appStartRaw = getCell(row, 17);
    const appEndRaw = getCell(row, 18);
    const feeSummary = normalizeNullPlaceholder(getCell(row, 20));
    const officialSourceUrl = getCell(row, 22);
    const officialActionRaw = getCell(row, 23);
    const sourceIssueRaw = getCell(row, 24);
    const lastCheckedRaw = getCell(row, 25);
    const verificationStatus = getCell(row, 27);
    const notes = getCell(row, 28);

    if (!externalId || !title || !officialSourceUrl.startsWith('http')) continue;

    const meta = mapAuthoritySlugAndMeta(
      authorityName,
      subcategory || mainCategory,
      officialSourceUrl,
    );
    if (!authorityMap.has(meta.slug)) {
      authorityMap.set(meta.slug, {
        slug: meta.slug,
        name: authorityName,
        shortName: meta.shortName,
        authorityType: 'Official Authority',
        officialDomain: extractDomain(officialSourceUrl),
        region: meta.region,
        description: `${authorityName} official portal.`,
      });
    }

    const ageSummary = ageMin || ageMax ? [ageMin, ageMax].filter(Boolean).join(' to ') : null;
    const isCalendarLead = verificationStatus.toLowerCase().includes('calendar lead');

    opportunities.push({
      externalId,
      slug: slugify(externalId),
      title,
      category: mapCategorySlug(mainCategory, subcategory),
      opportunityType: mapOpportunityType(mainCategory, empType),
      authoritySlug: meta.slug,
      region,
      noticeNumber: externalId,
      noticeYear: 2026,
      qualification,
      summary: notes || `${title} (${authorityName}).`,
      eligibilitySummary: qualification,
      feeSummary,
      vacancySummary: vacancies,
      ageSummary,
      officialSourceUrl,
      officialActionUrl: officialActionRaw.startsWith('http') ? officialActionRaw : null,
      sourceTitle: `${authorityName} Official Source`,
      sourcePublishedAt: extractFirstIstDateFromText(sourceIssueRaw),
      applicationOpenAt: extractFirstIstDateFromText(appStartRaw, false),
      applicationCloseAt: extractFirstIstDateFromText(appEndRaw, true),
      machineCheckedAt: extractFirstIstDateFromText(lastCheckedRaw),
      publicationStatus: 'NEEDS_REVIEW',
      lifecycleStatus: isCalendarLead ? 'TENTATIVE' : 'NEEDS_REVIEW',
      confidenceStatus: isCalendarLead ? 'TENTATIVE' : 'NEEDS_REVIEW',
      isTentative: isCalendarLead,
    });
  }

  // 4. Parse EVENT_CALENDAR
  const eventRows = sheets.get('EVENT_CALENDAR') ?? [];
  const knownOppIds = new Set(opportunities.map((o) => o.externalId));
  for (const row of eventRows.slice(3)) {
    const externalId = getCell(row, 1);
    const relatedOppId = getCell(row, 2);
    const rawType = getCell(row, 3);
    const title = getCell(row, 4);
    const eventDateRaw = getCell(row, 5);
    const officialOrEst = getCell(row, 6);
    const sourceUrl = getCell(row, 8);
    const status = getCell(row, 13);

    if (!externalId || !relatedOppId || !knownOppIds.has(relatedOppId)) continue;

    const isCalendarOrEst =
      officialOrEst.toLowerCase().includes('calendar') ||
      officialOrEst.toLowerCase().includes('estimated');

    events.push({
      externalId,
      opportunityExternalId: relatedOppId,
      eventType: mapEventType(rawType),
      eventStatus: status || 'Pending verification',
      title: title || rawType,
      eventAt: extractFirstIstDateFromText(eventDateRaw),
      confidenceStatus: isCalendarOrEst ? 'TENTATIVE' : 'NEEDS_REVIEW',
      sourceUrl,
    });
  }

  return {
    authorities: Array.from(authorityMap.values()),
    sourceEndpoints,
    evidences,
    opportunities,
    events,
  };
}
