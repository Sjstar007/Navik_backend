import { prisma } from '../../db/prisma.js';
import { parseCsvText, rowsToCsvText } from '../../utils/csvParser.js';
import { extractFirstIstDateFromText } from '../../utils/dates.js';
import { createValidationError } from '../../utils/errors.js';
import { validatePublicHttpUrl } from '../../utils/urlSecurity.js';
import { readXlsxSheetsFromBuffer } from '../../utils/workbookParser.js';
export const CSV_TEMPLATE_HEADERS = [
    'external_id',
    'title',
    'authority',
    'category',
    'opportunity_type',
    'region',
    'notice_number',
    'qualification',
    'fee',
    'eligibility',
    'vacancies',
    'age',
    'application_start',
    'application_end',
    'lifecycle_status',
    'verification_status',
    'official_notice_url',
    'official_apply_url',
    'summary',
    'pyq_year',
    'pyq_title',
    'pyq_url',
];
export function buildCsvTemplate() {
    const sampleRow = [
        'EX-2026-001',
        'Sample State PSC Combined Competitive Examination 2026',
        'Bihar Public Service Commission (BPSC)',
        'psc-central',
        'EXAM',
        'Bihar',
        'Advt. No. 01/2026',
        'Graduation in any stream',
        'Rs 600 (General); Rs 150 (SC/ST/Women of Bihar)',
        'Bachelor degree from a recognized university',
        '350',
        '21-37 years as on 01/08/2026',
        '2026-05-01',
        '2026-05-30',
        'APPLICATION_OPEN',
        'Verified',
        'https://bpsc.bihar.gov.in/',
        'https://bpsconline.bihar.gov.in/',
        'Combined Competitive Examination for state administrative and police services.',
        '2025',
        '70th CCE Prelims Question Paper',
        'https://bpsc.bihar.gov.in/',
    ];
    return rowsToCsvText([CSV_TEMPLATE_HEADERS, sampleRow]);
}
function slugify(input) {
    return input
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 100);
}
function normalizeHeader(raw) {
    return raw
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
}
function normalizeNull(raw) {
    const cleaned = raw.trim();
    if (!cleaned)
        return null;
    const lower = cleaned.toLowerCase();
    if (lower === 'not stated in the source' ||
        lower === 'not stated' ||
        lower === 'n/a' ||
        lower === 'na' ||
        lower === '-') {
        return null;
    }
    return cleaned;
}
function pickCol(row, headerMap, candidates) {
    for (const key of candidates) {
        const idx = headerMap.get(key);
        if (idx !== undefined) {
            return (row[idx] ?? '').trim();
        }
    }
    return '';
}
function mapType(rawType, mainCat) {
    const val = `${rawType} ${mainCat}`.toUpperCase();
    if (val.includes('ADMIT'))
        return 'ADMIT_CARD';
    if (val.includes('ANSWER'))
        return 'ANSWER_KEY';
    if (val.includes('RESULT'))
        return 'RESULT';
    if (val.includes('SCHOLARSHIP'))
        return 'SCHOLARSHIP';
    if (val.includes('COURSE'))
        return 'COURSE';
    if (val.includes('SCHEME'))
        return 'SCHEME';
    if (val.includes('ADMISSION'))
        return 'ADMISSION';
    if (val.includes('EXAM') || val.includes('BOARD') || val.includes('ENTRANCE'))
        return 'EXAM';
    return 'JOB';
}
function mapLifecycle(rawStatus) {
    const upper = rawStatus.toUpperCase().replace(/[^A-Z]+/g, '_');
    const direct = [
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
    ];
    if (direct.includes(upper)) {
        return upper;
    }
    const lower = rawStatus.toLowerCase();
    if (lower.includes('open'))
        return 'APPLICATION_OPEN';
    if (lower.includes('close') || lower.includes('completed'))
        return 'APPLICATION_CLOSED';
    if (lower.includes('admit'))
        return 'ADMIT_CARD_OUT';
    if (lower.includes('answer'))
        return 'ANSWER_KEY_OUT';
    if (lower.includes('result'))
        return 'RESULT_DECLARED';
    if (lower.includes('postpon'))
        return 'POSTPONED';
    return 'NOTIFIED';
}
function mapVerificationAndStatus(rawVer, autoPublishVerified) {
    const lower = rawVer.trim().toLowerCase();
    if (lower === 'verified' || lower === 'published') {
        return {
            publicationStatus: autoPublishVerified ? 'PUBLISHED' : 'NEEDS_REVIEW',
            confidenceStatus: 'VERIFIED',
            isTentative: false,
        };
    }
    if (lower === 'partially verified' || lower === 'partially_verified') {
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
async function extractRowsFromPayload(format, content) {
    if (format === 'csv') {
        return parseCsvText(content);
    }
    const base64Body = content.includes(',') ? (content.split(',')[1] ?? '') : content;
    const buf = Buffer.from(base64Body, 'base64');
    if (buf.length === 0) {
        throw createValidationError('Uploaded XLSX file is empty.');
    }
    const sheets = await readXlsxSheetsFromBuffer(buf);
    const targetRows = sheets.get('MASTER') ?? sheets.values().next().value;
    if (!targetRows || targetRows.length === 0) {
        throw createValidationError('No readable worksheet rows found in XLSX file.');
    }
    return targetRows;
}
function parseTableRows(rows, autoPublishVerified) {
    if (rows.length < 2) {
        throw createValidationError('Uploaded file must contain a header row and at least one data row.');
    }
    const headerRow = rows[0] ?? [];
    const headerMap = new Map();
    headerRow.forEach((cell, idx) => {
        const key = normalizeHeader(cell);
        if (key)
            headerMap.set(key, idx);
    });
    const parsed = [];
    const errors = [];
    for (let i = 1; i < rows.length; i += 1) {
        const row = rows[i] ?? [];
        if (row.every((c) => !c.trim()))
            continue;
        const rowErrors = [];
        const externalId = normalizeNull(pickCol(row, headerMap, ['external_id', 'internal_id', 'id']));
        const title = pickCol(row, headerMap, [
            'title',
            'opportunity_exam_title',
            'exam_title',
            'opportunity_title',
        ]);
        const authorityName = pickCol(row, headerMap, [
            'authority',
            'authority_name',
            'conducting_body',
        ]);
        const mainCategory = pickCol(row, headerMap, ['category', 'main_category', 'subcategory']);
        const rawType = pickCol(row, headerMap, ['opportunity_type', 'type']);
        const region = pickCol(row, headerMap, ['region', 'state']) ||
            pickCol(row, headerMap, ['state']) ||
            'All India';
        const noticeNumber = normalizeNull(pickCol(row, headerMap, ['notice_number', 'notice_number_year', 'advt_no']));
        const qualification = normalizeNull(pickCol(row, headerMap, ['qualification']));
        const feeSummary = normalizeNull(pickCol(row, headerMap, ['fee', 'fee_summary']));
        const eligibilitySummary = normalizeNull(pickCol(row, headerMap, ['eligibility', 'eligibility_summary']));
        const vacancySummary = normalizeNull(pickCol(row, headerMap, ['vacancies', 'vacancy_summary']));
        const ageSummary = normalizeNull(pickCol(row, headerMap, ['age', 'age_summary']));
        const officialNoticeUrl = pickCol(row, headerMap, [
            'official_notice_url',
            'official_source_url',
            'source_url',
        ]);
        const officialApplyUrl = pickCol(row, headerMap, ['official_apply_url', 'official_action_url', 'apply_url']) ||
            officialNoticeUrl;
        const appStartRaw = pickCol(row, headerMap, ['application_start', 'application_open_at']);
        const appEndRaw = pickCol(row, headerMap, ['application_end', 'application_close_at']);
        const rawLifecycle = pickCol(row, headerMap, ['lifecycle_status', 'status']);
        const rawVerification = pickCol(row, headerMap, ['verification_status', 'confidence_status']);
        const postProg = normalizeNull(pickCol(row, headerMap, ['post_programme', 'post']));
        const notes = normalizeNull(pickCol(row, headerMap, ['notes']));
        const explicitSummary = normalizeNull(pickCol(row, headerMap, ['summary']));
        const summary = explicitSummary ??
            ([postProg ? `Post/Programme: ${postProg}.` : null, notes].filter(Boolean).join(' ') ||
                `${title} — official notice from ${authorityName || 'conducting authority'}.`);
        if (!title || title.length < 4)
            rowErrors.push('Missing or too short exam title.');
        if (!authorityName)
            rowErrors.push('Missing authority name.');
        const urlCheck = validatePublicHttpUrl(officialNoticeUrl);
        if (!urlCheck.valid) {
            rowErrors.push(`Invalid official notice URL (${urlCheck.reason ?? 'invalid'}).`);
        }
        const applyCheck = validatePublicHttpUrl(officialApplyUrl);
        if (!applyCheck.valid) {
            rowErrors.push(`Invalid official apply URL (${applyCheck.reason ?? 'invalid'}).`);
        }
        const pyqUrlRaw = pickCol(row, headerMap, ['pyq_url', 'paper_url', 'previous_paper_url']);
        const pyqTitleRaw = pickCol(row, headerMap, ['pyq_title', 'paper_title']);
        const pyqYearRaw = pickCol(row, headerMap, ['pyq_year', 'paper_year']);
        let pyq = null;
        if (pyqUrlRaw) {
            const pyqCheck = validatePublicHttpUrl(pyqUrlRaw);
            const parsedYear = Number(pyqYearRaw || new Date().getFullYear() - 1);
            if (!pyqCheck.valid || Number.isNaN(parsedYear)) {
                rowErrors.push('Invalid PYQ year or URL.');
            }
            else {
                pyq = {
                    year: parsedYear,
                    title: pyqTitleRaw || `${title} (${parsedYear}) Paper`,
                    paperUrl: pyqUrlRaw,
                };
            }
        }
        const ver = mapVerificationAndStatus(rawVerification, autoPublishVerified);
        const slug = slugify(externalId ? `${externalId}-${title}` : title);
        const category = slugify(mainCategory || region || 'exams') || 'exams';
        if (rowErrors.length > 0) {
            errors.push({
                rowNumber: i + 1,
                externalId,
                slug,
                title: title || '(Untitled row)',
                authorityName: authorityName || '(Missing)',
                category,
                region,
                feeSummary,
                targetStatus: 'NEEDS_REVIEW',
                action: 'ERROR',
                errors: rowErrors,
                changedFields: [],
            });
            continue;
        }
        const yearMatch = /\b(202[4-7])\b/.exec(`${noticeNumber ?? ''} ${title}`);
        parsed.push({
            rowNumber: i + 1,
            externalId,
            slug,
            title,
            category,
            opportunityType: mapType(rawType, mainCategory),
            authorityName,
            authoritySlug: slugify(authorityName),
            officialDomain: urlCheck.hostname ?? 'official-portal',
            region,
            noticeNumber,
            noticeYear: yearMatch?.[1] ? Number(yearMatch[1]) : null,
            qualification,
            summary,
            eligibilitySummary,
            feeSummary,
            vacancySummary,
            ageSummary,
            officialSourceUrl: officialNoticeUrl,
            officialActionUrl: officialApplyUrl,
            applicationOpenAt: extractFirstIstDateFromText(appStartRaw, false),
            applicationCloseAt: extractFirstIstDateFromText(appEndRaw, true),
            publicationStatus: ver.publicationStatus,
            lifecycleStatus: mapLifecycle(rawLifecycle),
            confidenceStatus: ver.confidenceStatus,
            isTentative: ver.isTentative,
            pyq,
        });
    }
    return { parsed, errors };
}
export async function previewSpreadsheetImport(params) {
    const rawRows = await extractRowsFromPayload(params.format, params.content);
    const { parsed, errors } = parseTableRows(rawRows, params.autoPublishVerified);
    const externalIds = parsed.map((r) => r.externalId).filter((v) => Boolean(v));
    const slugs = parsed.map((r) => r.slug);
    const existingRows = await prisma.opportunity.findMany({
        where: {
            OR: [
                ...(externalIds.length > 0 ? [{ externalId: { in: externalIds } }] : []),
                { slug: { in: slugs } },
            ],
        },
        select: {
            id: true,
            externalId: true,
            slug: true,
            title: true,
            feeSummary: true,
            qualification: true,
            officialSourceUrl: true,
            lifecycleStatus: true,
        },
    });
    const byExternal = new Map(existingRows.filter((e) => e.externalId).map((e) => [e.externalId, e]));
    const bySlug = new Map(existingRows.map((e) => [e.slug, e]));
    const previewRows = [...errors];
    let createCount = 0;
    let updateCount = 0;
    for (const row of parsed) {
        const match = (row.externalId ? byExternal.get(row.externalId) : undefined) ?? bySlug.get(row.slug);
        if (!match) {
            createCount += 1;
            previewRows.push({
                rowNumber: row.rowNumber,
                externalId: row.externalId,
                slug: row.slug,
                title: row.title,
                authorityName: row.authorityName,
                category: row.category,
                region: row.region,
                feeSummary: row.feeSummary,
                targetStatus: row.publicationStatus,
                action: 'CREATE',
                errors: [],
                changedFields: ['new_record'],
            });
            continue;
        }
        const changedFields = [];
        if (match.title !== row.title)
            changedFields.push('title');
        if ((match.feeSummary ?? null) !== (row.feeSummary ?? null))
            changedFields.push('feeSummary');
        if ((match.qualification ?? null) !== (row.qualification ?? null))
            changedFields.push('qualification');
        if (match.officialSourceUrl !== row.officialSourceUrl)
            changedFields.push('officialSourceUrl');
        if (match.lifecycleStatus !== row.lifecycleStatus)
            changedFields.push('lifecycleStatus');
        updateCount += 1;
        previewRows.push({
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            slug: row.slug,
            title: row.title,
            authorityName: row.authorityName,
            category: row.category,
            region: row.region,
            feeSummary: row.feeSummary,
            targetStatus: row.publicationStatus,
            action: 'UPDATE',
            errors: [],
            changedFields: changedFields.length > 0 ? changedFields : ['no_changes_detected'],
        });
    }
    previewRows.sort((a, b) => a.rowNumber - b.rowNumber);
    return {
        summary: {
            total: previewRows.length,
            create: createCount,
            update: updateCount,
            error: errors.length,
        },
        rows: previewRows.slice(0, 200),
        validParsedRows: parsed,
    };
}
export async function commitSpreadsheetImport(params) {
    const preview = await previewSpreadsheetImport(params);
    if (preview.validParsedRows.length === 0) {
        throw createValidationError('No valid rows found to import.', preview.rows);
    }
    let created = 0;
    let updated = 0;
    let pyqsAdded = 0;
    const now = new Date();
    for (const row of preview.validParsedRows) {
        const authority = await prisma.authority.upsert({
            where: { slug: row.authoritySlug },
            update: {},
            create: {
                slug: row.authoritySlug,
                name: row.authorityName,
                shortName: row.authorityName.slice(0, 24),
                authorityType: 'Official Authority',
                officialDomain: row.officialDomain,
                region: row.region,
                description: `${row.authorityName} official portal.`,
            },
            select: { id: true, name: true },
        });
        const existing = await prisma.opportunity.findFirst({
            where: row.externalId
                ? { OR: [{ externalId: row.externalId }, { slug: row.slug }] }
                : { slug: row.slug },
            select: { id: true, publishedAt: true, humanVerifiedAt: true },
        });
        const isPublished = row.publicationStatus === 'PUBLISHED';
        let opportunityId;
        if (existing) {
            const res = await prisma.opportunity.update({
                where: { id: existing.id },
                data: {
                    title: row.title,
                    category: row.category,
                    opportunityType: row.opportunityType,
                    authorityId: authority.id,
                    region: row.region,
                    noticeNumber: row.noticeNumber,
                    noticeYear: row.noticeYear,
                    qualification: row.qualification,
                    summary: row.summary,
                    eligibilitySummary: row.eligibilitySummary,
                    feeSummary: row.feeSummary,
                    vacancySummary: row.vacancySummary,
                    ageSummary: row.ageSummary,
                    officialSourceUrl: row.officialSourceUrl,
                    officialActionUrl: row.officialActionUrl,
                    applicationOpenAt: row.applicationOpenAt,
                    applicationCloseAt: row.applicationCloseAt,
                    publicationStatus: row.publicationStatus,
                    lifecycleStatus: row.lifecycleStatus,
                    confidenceStatus: row.confidenceStatus,
                    isTentative: row.isTentative,
                    publishedAt: isPublished ? (existing.publishedAt ?? now) : existing.publishedAt,
                    humanVerifiedAt: isPublished
                        ? (existing.humanVerifiedAt ?? now)
                        : existing.humanVerifiedAt,
                    updatedById: params.actorId ?? null,
                },
                select: { id: true },
            });
            opportunityId = res.id;
            updated += 1;
        }
        else {
            const res = await prisma.opportunity.create({
                data: {
                    externalId: row.externalId,
                    slug: row.slug,
                    title: row.title,
                    category: row.category,
                    opportunityType: row.opportunityType,
                    authorityId: authority.id,
                    region: row.region,
                    noticeNumber: row.noticeNumber,
                    noticeYear: row.noticeYear,
                    qualification: row.qualification,
                    summary: row.summary,
                    eligibilitySummary: row.eligibilitySummary,
                    feeSummary: row.feeSummary,
                    vacancySummary: row.vacancySummary,
                    ageSummary: row.ageSummary,
                    officialSourceUrl: row.officialSourceUrl,
                    officialActionUrl: row.officialActionUrl,
                    officialActionLabel: 'Visit Official Portal',
                    sourceTitle: `${authority.name} Official Notice`,
                    applicationOpenAt: row.applicationOpenAt,
                    applicationCloseAt: row.applicationCloseAt,
                    publicationStatus: row.publicationStatus,
                    lifecycleStatus: row.lifecycleStatus,
                    confidenceStatus: row.confidenceStatus,
                    isTentative: row.isTentative,
                    publishedAt: isPublished ? now : null,
                    humanVerifiedAt: isPublished ? now : null,
                    createdById: params.actorId ?? null,
                    updatedById: params.actorId ?? null,
                },
                select: { id: true },
            });
            opportunityId = res.id;
            created += 1;
        }
        if (row.pyq) {
            await prisma.previousYearPaper.upsert({
                where: {
                    opportunityId_year_title: {
                        opportunityId,
                        year: row.pyq.year,
                        title: row.pyq.title,
                    },
                },
                update: {
                    paperUrl: row.pyq.paperUrl,
                    confidenceStatus: 'VERIFIED',
                },
                create: {
                    opportunityId,
                    year: row.pyq.year,
                    title: row.pyq.title,
                    paperUrl: row.pyq.paperUrl,
                    sourceTitle: row.officialSourceUrl,
                    confidenceStatus: 'VERIFIED',
                },
            });
            pyqsAdded += 1;
        }
    }
    await prisma.auditLog.create({
        data: {
            actorId: params.actorId ?? null,
            action: 'SPREADSHEET_IMPORT_COMMITTED',
            entityType: 'IMPORT',
            entityId: params.fileName,
            safeMetadataJson: {
                format: params.format,
                created,
                updated,
                pyqsAdded,
                skippedErrors: preview.summary.error,
            },
        },
    });
    return {
        created,
        updated,
        pyqsAdded,
        skippedErrors: preview.summary.error,
    };
}
//# sourceMappingURL=admin.import.service.js.map