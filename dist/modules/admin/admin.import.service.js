import { prisma } from '../../db/prisma.js';
import { parseCsvText, rowsToCsvText } from '../../utils/csvParser.js';
import { extractFirstIstDateFromText, isValidDateWindow } from '../../utils/dates.js';
import { createValidationError } from '../../utils/errors.js';
import { deriveAuthorityShortName, normalizeNullText, resolveCanonicalCategory, resolveCuratedAuthoritySlug, resolveLifecycleStatus, resolveOpportunityType, slugifyText, } from '../../utils/importMappings.js';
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
function normalizeHeader(raw) {
    return raw
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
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
function mapVerificationAndStatus(rawVer, autoPublishVerified) {
    const lower = rawVer.trim().toLowerCase();
    if (!lower) {
        return {
            publicationStatus: 'NEEDS_REVIEW',
            confidenceStatus: 'NEEDS_REVIEW',
            isTentative: false,
            hasExplicitVerification: false,
        };
    }
    if (lower === 'verified' || lower === 'published') {
        return {
            publicationStatus: autoPublishVerified ? 'PUBLISHED' : 'NEEDS_REVIEW',
            confidenceStatus: 'VERIFIED',
            isTentative: false,
            hasExplicitVerification: true,
        };
    }
    if (lower === 'partially verified' || lower === 'partially_verified') {
        return {
            publicationStatus: 'NEEDS_REVIEW',
            confidenceStatus: 'PARTIALLY_VERIFIED',
            isTentative: false,
            hasExplicitVerification: true,
        };
    }
    if (lower === 'tentative') {
        return {
            publicationStatus: 'NEEDS_REVIEW',
            confidenceStatus: 'TENTATIVE',
            isTentative: true,
            hasExplicitVerification: true,
        };
    }
    return {
        publicationStatus: 'NEEDS_REVIEW',
        confidenceStatus: 'NEEDS_REVIEW',
        isTentative: false,
        hasExplicitVerification: true,
    };
}
function resolveEffectivePublicationState(params) {
    // Never silently demote an already-PUBLISHED record during spreadsheet sync.
    if (params.existing?.publicationStatus === 'PUBLISHED') {
        const preservedConfidence = params.incoming.confidenceStatus === 'VERIFIED' ||
            params.existing.confidenceStatus === 'VERIFIED'
            ? 'VERIFIED'
            : params.incoming.confidenceStatus;
        return {
            publicationStatus: 'PUBLISHED',
            confidenceStatus: preservedConfidence,
            isTentative: false,
            preservedPublished: params.incoming.publicationStatus !== 'PUBLISHED',
        };
    }
    return {
        publicationStatus: params.incoming.publicationStatus,
        confidenceStatus: params.incoming.confidenceStatus,
        isTentative: params.incoming.isTentative,
        preservedPublished: false,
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
const YEARLY_PYQ_COLUMNS = [2020, 2021, 2022, 2023, 2024, 2025, 2026];
function extractHttpUrlFromCell(raw) {
    const match = /(https?:\/\/[^\s,;]+)/i.exec(raw.trim());
    return match?.[1] ?? null;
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
        const externalId = normalizeNullText(pickCol(row, headerMap, ['external_id', 'internal_id', 'id']));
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
        const mainCategory = pickCol(row, headerMap, ['category', 'main_category']);
        const subcategory = pickCol(row, headerMap, ['subcategory', 'sub_category']);
        const rawType = pickCol(row, headerMap, ['opportunity_type', 'type']);
        const rawRegion = normalizeNullText(pickCol(row, headerMap, ['region', 'state'])) ??
            normalizeNullText(pickCol(row, headerMap, ['state']));
        const region = !rawRegion || rawRegion === 'Central / All India' ? 'All India' : rawRegion;
        const noticeNumber = normalizeNullText(pickCol(row, headerMap, ['notice_number', 'notice_number_year', 'advt_no']));
        const qualification = normalizeNullText(pickCol(row, headerMap, ['qualification']));
        const feeSummary = normalizeNullText(pickCol(row, headerMap, ['fee', 'fee_summary']));
        const eligibilitySummary = normalizeNullText(pickCol(row, headerMap, ['eligibility', 'eligibility_summary']));
        const vacancySummary = normalizeNullText(pickCol(row, headerMap, ['vacancies', 'vacancy_summary']));
        const ageSummary = normalizeNullText(pickCol(row, headerMap, ['age', 'age_summary']));
        const officialNoticeUrl = pickCol(row, headerMap, [
            'official_notice_url',
            'official_source_url',
            'source_url',
        ]);
        const officialApplyUrl = pickCol(row, headerMap, ['official_apply_url', 'official_action_url', 'apply_url']) ||
            officialNoticeUrl;
        const appStartRaw = pickCol(row, headerMap, ['application_start', 'application_open_at']);
        const appEndRaw = pickCol(row, headerMap, ['application_end', 'application_close_at']);
        const examDateRaw = pickCol(row, headerMap, ['exam_date', 'exam_schedule', 'tier_1_date']);
        const lastCheckedRaw = pickCol(row, headerMap, ['last_checked_date', 'machine_checked_at']);
        const rawLifecycle = pickCol(row, headerMap, ['lifecycle_status', 'status']);
        const rawVerification = pickCol(row, headerMap, ['verification_status', 'confidence_status']);
        const postProg = normalizeNullText(pickCol(row, headerMap, ['post_programme', 'post']));
        const payBenefit = normalizeNullText(pickCol(row, headerMap, ['pay', 'pay_benefit', 'pay_scale']));
        const selection = normalizeNullText(pickCol(row, headerMap, ['selection', 'selection_process']));
        const nextAction = normalizeNullText(pickCol(row, headerMap, ['next_action']));
        const notes = normalizeNullText(pickCol(row, headerMap, ['notes']));
        const explicitSummary = normalizeNullText(pickCol(row, headerMap, ['summary']));
        const summary = explicitSummary ??
            ([
                postProg ? `Post/Programme: ${postProg}.` : null,
                payBenefit ? `Pay/Benefit: ${payBenefit}.` : null,
                selection ? `Selection: ${selection}.` : null,
                notes,
                nextAction ? `Next step: ${nextAction}.` : null,
            ]
                .filter(Boolean)
                .join(' ') ||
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
        const applicationOpenAt = extractFirstIstDateFromText(appStartRaw, false);
        const applicationCloseAt = extractFirstIstDateFromText(appEndRaw, true);
        const examDate = extractFirstIstDateFromText(examDateRaw, false);
        const machineCheckedAt = extractFirstIstDateFromText(lastCheckedRaw, false);
        if (!isValidDateWindow(applicationOpenAt, applicationCloseAt)) {
            rowErrors.push('Application close date cannot be earlier than application start date.');
        }
        // Collect PYQs from canonical single-row columns + optional multi-year PYQ_2020..PYQ_2026 columns
        const pyqs = [];
        const pyqDedup = new Set();
        const pyqSourcePageRaw = pickCol(row, headerMap, ['pyq_source_page', 'pyq_source']);
        const pyqSourcePageCheck = pyqSourcePageRaw ? validatePublicHttpUrl(pyqSourcePageRaw) : null;
        const defaultPyqSource = pyqSourcePageCheck?.valid ? pyqSourcePageRaw : officialNoticeUrl;
        const pyqUrlRaw = pickCol(row, headerMap, ['pyq_url', 'paper_url', 'previous_paper_url']);
        const pyqTitleRaw = pickCol(row, headerMap, ['pyq_title', 'paper_title']);
        const pyqYearRaw = pickCol(row, headerMap, ['pyq_year', 'paper_year']);
        if (pyqUrlRaw) {
            const pyqCheck = validatePublicHttpUrl(pyqUrlRaw);
            const parsedYear = Number(pyqYearRaw || new Date().getFullYear() - 1);
            if (!pyqCheck.valid) {
                rowErrors.push(`Invalid PYQ URL (${pyqCheck.reason ?? 'invalid'}).`);
            }
            else if (!Number.isInteger(parsedYear) || parsedYear < 1990 || parsedYear > 2035) {
                rowErrors.push(`Invalid PYQ year "${pyqYearRaw}".`);
            }
            else {
                const paperTitle = pyqTitleRaw || `${title} (${parsedYear}) Paper`;
                pyqDedup.add(`${parsedYear}::${paperTitle}`);
                pyqs.push({
                    year: parsedYear,
                    title: paperTitle,
                    paperUrl: pyqUrlRaw,
                    sourceTitle: defaultPyqSource,
                });
            }
        }
        for (const yr of YEARLY_PYQ_COLUMNS) {
            const cell = normalizeNullText(pickCol(row, headerMap, [`pyq_${yr}`]));
            if (!cell)
                continue;
            const extractedUrl = extractHttpUrlFromCell(cell);
            if (!extractedUrl)
                continue;
            const yearlyCheck = validatePublicHttpUrl(extractedUrl);
            if (!yearlyCheck.valid) {
                rowErrors.push(`Invalid PYQ_${yr} URL (${yearlyCheck.reason ?? 'invalid'}).`);
                continue;
            }
            const paperTitle = `${title} (${yr}) Question Paper`;
            const key = `${yr}::${paperTitle}`;
            if (!pyqDedup.has(key)) {
                pyqDedup.add(key);
                pyqs.push({
                    year: yr,
                    title: paperTitle,
                    paperUrl: extractedUrl,
                    sourceTitle: defaultPyqSource,
                });
            }
        }
        const ver = mapVerificationAndStatus(rawVerification, autoPublishVerified);
        const slug = slugifyText(externalId ? `${externalId}-${title}` : title);
        const category = resolveCanonicalCategory({
            mainCategory,
            subcategory,
            region,
            authorityName,
        });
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
                pyqCount: pyqs.length,
                hasExamDate: Boolean(examDate),
            });
            continue;
        }
        const yearMatch = /\b(202[4-7])\b/.exec(`${noticeNumber ?? ''} ${title}`);
        const authoritySlug = resolveCuratedAuthoritySlug(authorityName, region, slugifyText(urlCheck.hostname ?? ''));
        parsed.push({
            rowNumber: i + 1,
            externalId,
            slug,
            title,
            category,
            opportunityType: resolveOpportunityType(rawType, mainCategory, subcategory, rawLifecycle),
            authorityName,
            authoritySlug,
            officialDomain: urlCheck.hostname ?? 'official-portal',
            region,
            noticeNumber,
            noticeYear: (yearMatch?.[1] ? Number(yearMatch[1]) : null) ??
                (applicationOpenAt ? applicationOpenAt.getUTCFullYear() : null),
            qualification,
            summary,
            eligibilitySummary: eligibilitySummary ?? qualification,
            feeSummary,
            vacancySummary,
            ageSummary,
            officialSourceUrl: officialNoticeUrl,
            officialActionUrl: officialApplyUrl,
            applicationOpenAt,
            applicationCloseAt,
            examDate,
            machineCheckedAt,
            publicationStatus: ver.publicationStatus,
            lifecycleStatus: resolveLifecycleStatus(rawLifecycle, ver.isTentative),
            confidenceStatus: ver.confidenceStatus,
            isTentative: ver.isTentative,
            hasExplicitVerification: ver.hasExplicitVerification,
            pyqs,
        });
    }
    return { parsed, errors };
}
function sameDateValue(a, b) {
    if (!a && !b)
        return true;
    if (!a || !b)
        return false;
    return a.getTime() === b.getTime();
}
function computeOpportunityChanges(existing, row, effectivePublicationStatus) {
    const changedFields = [];
    const previousValues = {};
    const newValues = {};
    const track = (field, prevVal, nextVal) => {
        const prevNorm = prevVal === undefined ? null : prevVal;
        const nextNorm = nextVal === undefined ? null : nextVal;
        if (prevNorm instanceof Date || nextNorm instanceof Date) {
            if (sameDateValue(prevNorm, nextNorm))
                return;
            changedFields.push(field);
            previousValues[field] = prevNorm ? prevNorm.toISOString() : null;
            newValues[field] = nextNorm ? nextNorm.toISOString() : null;
            return;
        }
        if (prevNorm !== nextNorm) {
            changedFields.push(field);
            previousValues[field] = prevNorm;
            newValues[field] = nextNorm;
        }
    };
    track('title', existing.title, row.title);
    track('category', existing.category, row.category);
    track('opportunityType', existing.opportunityType, row.opportunityType);
    if (existing.authority && existing.authority.slug !== row.authoritySlug) {
        changedFields.push('authority');
        previousValues.authority = existing.authority.slug;
        newValues.authority = row.authoritySlug;
    }
    track('region', existing.region, row.region);
    track('noticeNumber', existing.noticeNumber ?? null, row.noticeNumber);
    track('noticeYear', existing.noticeYear ?? null, row.noticeYear);
    track('qualification', existing.qualification ?? null, row.qualification);
    track('summary', existing.summary, row.summary);
    track('eligibilitySummary', existing.eligibilitySummary ?? null, row.eligibilitySummary);
    track('feeSummary', existing.feeSummary ?? null, row.feeSummary);
    track('vacancySummary', existing.vacancySummary ?? null, row.vacancySummary);
    track('ageSummary', existing.ageSummary ?? null, row.ageSummary);
    track('officialSourceUrl', existing.officialSourceUrl, row.officialSourceUrl);
    track('officialActionUrl', existing.officialActionUrl ?? null, row.officialActionUrl);
    track('applicationOpenAt', existing.applicationOpenAt ?? null, row.applicationOpenAt);
    track('applicationCloseAt', existing.applicationCloseAt ?? null, row.applicationCloseAt);
    track('lifecycleStatus', existing.lifecycleStatus, row.lifecycleStatus);
    track('publicationStatus', existing.publicationStatus, effectivePublicationStatus);
    if (row.examDate) {
        changedFields.push('examDate');
        newValues.examDate = row.examDate.toISOString();
    }
    if (row.pyqs.length > 0) {
        changedFields.push('previousYearPapers');
        newValues.previousYearPapers = row.pyqs.map((p) => `${p.year}: ${p.title}`);
    }
    return { changedFields, previousValues, newValues };
}
export async function previewSpreadsheetImport(params) {
    const rawRows = await extractRowsFromPayload(params.format, params.content);
    const { parsed, errors } = parseTableRows(rawRows, params.autoPublishVerified);
    const externalIds = parsed.map((r) => r.externalId).filter((v) => Boolean(v));
    const slugs = parsed.map((r) => r.slug);
    const existingRows = (await prisma.opportunity.findMany({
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
            category: true,
            opportunityType: true,
            region: true,
            noticeNumber: true,
            noticeYear: true,
            qualification: true,
            summary: true,
            eligibilitySummary: true,
            feeSummary: true,
            vacancySummary: true,
            ageSummary: true,
            officialSourceUrl: true,
            officialActionUrl: true,
            applicationOpenAt: true,
            applicationCloseAt: true,
            publicationStatus: true,
            lifecycleStatus: true,
            confidenceStatus: true,
            isTentative: true,
            publishedAt: true,
            humanVerifiedAt: true,
            authority: { select: { slug: true, name: true } },
        },
    }));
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
                pyqCount: row.pyqs.length,
                hasExamDate: Boolean(row.examDate),
            });
            // Track first occurrence so duplicate identity rows in the same file preview accurately as UPDATE
            const simulatedCreated = {
                id: `pending-${row.rowNumber}`,
                externalId: row.externalId,
                slug: row.slug,
                title: row.title,
                category: row.category,
                opportunityType: row.opportunityType,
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
                publishedAt: null,
                humanVerifiedAt: null,
                authority: { slug: row.authoritySlug, name: row.authorityName },
            };
            if (row.externalId)
                byExternal.set(row.externalId, simulatedCreated);
            bySlug.set(row.slug, simulatedCreated);
            continue;
        }
        const effective = resolveEffectivePublicationState({
            existing: match,
            incoming: row,
        });
        const { changedFields } = computeOpportunityChanges(match, row, effective.publicationStatus);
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
            targetStatus: effective.publicationStatus,
            action: 'UPDATE',
            errors: [],
            changedFields: changedFields.length > 0 ? changedFields : ['no_changes_detected'],
            pyqCount: row.pyqs.length,
            hasExamDate: Boolean(row.examDate),
            preservedPublished: effective.preservedPublished,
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
        truncated: previewRows.length > 200,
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
    let eventsSynced = 0;
    const now = new Date();
    const seenInCommit = new Set();
    for (const row of preview.validParsedRows) {
        let authority = await prisma.authority.findFirst({
            where: {
                OR: [
                    { slug: row.authoritySlug },
                    { name: { equals: row.authorityName, mode: 'insensitive' } },
                ],
            },
            select: { id: true, name: true, slug: true },
        });
        if (!authority) {
            authority = await prisma.authority.upsert({
                where: { slug: row.authoritySlug },
                update: {},
                create: {
                    slug: row.authoritySlug,
                    name: row.authorityName,
                    shortName: deriveAuthorityShortName(row.authorityName),
                    authorityType: 'Official Authority',
                    officialDomain: row.officialDomain,
                    region: row.region,
                    description: `${row.authorityName} official portal.`,
                },
                select: { id: true, name: true, slug: true },
            });
        }
        const existing = (await prisma.opportunity.findFirst({
            where: row.externalId
                ? { OR: [{ externalId: row.externalId }, { slug: row.slug }] }
                : { slug: row.slug },
            select: {
                id: true,
                externalId: true,
                slug: true,
                title: true,
                category: true,
                opportunityType: true,
                region: true,
                noticeNumber: true,
                noticeYear: true,
                qualification: true,
                summary: true,
                eligibilitySummary: true,
                feeSummary: true,
                vacancySummary: true,
                ageSummary: true,
                officialSourceUrl: true,
                officialActionUrl: true,
                applicationOpenAt: true,
                applicationCloseAt: true,
                publicationStatus: true,
                lifecycleStatus: true,
                confidenceStatus: true,
                isTentative: true,
                publishedAt: true,
                humanVerifiedAt: true,
                authority: { select: { slug: true, name: true } },
            },
        }));
        let opportunityId;
        const identityKey = row.externalId ?? row.slug;
        const isInFileRepeat = seenInCommit.has(identityKey);
        seenInCommit.add(identityKey);
        if (existing) {
            const effective = resolveEffectivePublicationState({
                existing,
                incoming: row,
            });
            const isPublished = effective.publicationStatus === 'PUBLISHED';
            // For repeat rows attaching extra PYQs within the same file, avoid wiping prior non-null fields if left empty
            const mergedNoticeNumber = isInFileRepeat && row.noticeNumber === null ? existing.noticeNumber : row.noticeNumber;
            const mergedQualification = isInFileRepeat && row.qualification === null ? existing.qualification : row.qualification;
            const mergedEligibility = isInFileRepeat && row.eligibilitySummary === null
                ? existing.eligibilitySummary
                : row.eligibilitySummary;
            const mergedFee = isInFileRepeat && row.feeSummary === null ? existing.feeSummary : row.feeSummary;
            const mergedVacancy = isInFileRepeat && row.vacancySummary === null
                ? existing.vacancySummary
                : row.vacancySummary;
            const mergedAge = isInFileRepeat && row.ageSummary === null ? existing.ageSummary : row.ageSummary;
            const mergedOpenAt = isInFileRepeat && row.applicationOpenAt === null
                ? existing.applicationOpenAt
                : row.applicationOpenAt;
            const mergedCloseAt = isInFileRepeat && row.applicationCloseAt === null
                ? existing.applicationCloseAt
                : row.applicationCloseAt;
            const normalizedForDiff = {
                ...row,
                noticeNumber: mergedNoticeNumber,
                qualification: mergedQualification,
                eligibilitySummary: mergedEligibility,
                feeSummary: mergedFee,
                vacancySummary: mergedVacancy,
                ageSummary: mergedAge,
                applicationOpenAt: mergedOpenAt,
                applicationCloseAt: mergedCloseAt,
            };
            const diff = computeOpportunityChanges(existing, normalizedForDiff, effective.publicationStatus);
            const res = await prisma.opportunity.update({
                where: { id: existing.id },
                data: {
                    title: row.title,
                    category: row.category,
                    opportunityType: row.opportunityType,
                    authorityId: authority.id,
                    region: row.region,
                    noticeNumber: mergedNoticeNumber,
                    noticeYear: row.noticeYear ?? existing.noticeYear,
                    qualification: mergedQualification,
                    summary: row.summary,
                    eligibilitySummary: mergedEligibility,
                    feeSummary: mergedFee,
                    vacancySummary: mergedVacancy,
                    ageSummary: mergedAge,
                    officialSourceUrl: row.officialSourceUrl,
                    officialActionUrl: row.officialActionUrl,
                    applicationOpenAt: mergedOpenAt,
                    applicationCloseAt: mergedCloseAt,
                    machineCheckedAt: row.machineCheckedAt ?? now,
                    publicationStatus: effective.publicationStatus,
                    lifecycleStatus: row.lifecycleStatus,
                    confidenceStatus: effective.confidenceStatus,
                    isTentative: effective.isTentative,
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
            if (diff.changedFields.length > 0 && !isInFileRepeat) {
                const latestVer = await prisma.opportunityVersion.findFirst({
                    where: { opportunityId },
                    orderBy: { versionNumber: 'desc' },
                    select: { versionNumber: true },
                });
                await prisma.opportunityVersion.create({
                    data: {
                        opportunityId,
                        versionNumber: (latestVer?.versionNumber ?? 0) + 1,
                        changedFieldsJson: diff.changedFields,
                        previousValuesJson: diff.previousValues,
                        newValuesJson: diff.newValues,
                        changeReason: `Spreadsheet import (${params.fileName})`,
                        actorId: params.actorId ?? null,
                    },
                });
            }
        }
        else {
            const isPublished = row.publicationStatus === 'PUBLISHED';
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
                    officialActionLabel: row.opportunityType === 'SCHEME' || row.opportunityType === 'SCHOLARSHIP'
                        ? 'Open Official Portal'
                        : 'Visit Official Portal',
                    sourceTitle: `${authority.name} Official Notice`,
                    applicationOpenAt: row.applicationOpenAt,
                    applicationCloseAt: row.applicationCloseAt,
                    machineCheckedAt: row.machineCheckedAt ?? now,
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
        if (row.examDate) {
            const examEventExtId = `${row.externalId ?? row.slug}-EXAM`;
            await prisma.opportunityEvent.upsert({
                where: { externalId: examEventExtId },
                update: {
                    title: `${row.title} — Examination Date`,
                    eventAt: row.examDate,
                    eventStatus: row.lifecycleStatus,
                    confidenceStatus: row.confidenceStatus,
                },
                create: {
                    externalId: examEventExtId,
                    opportunityId,
                    eventType: 'EXAM_SCHEDULE',
                    eventStatus: row.lifecycleStatus,
                    title: `${row.title} — Examination Date`,
                    eventAt: row.examDate,
                    confidenceStatus: row.confidenceStatus,
                    createdById: params.actorId ?? null,
                },
            });
            eventsSynced += 1;
        }
        for (const pyq of row.pyqs) {
            await prisma.previousYearPaper.upsert({
                where: {
                    opportunityId_year_title: {
                        opportunityId,
                        year: pyq.year,
                        title: pyq.title,
                    },
                },
                update: {
                    paperUrl: pyq.paperUrl,
                    sourceTitle: pyq.sourceTitle,
                    confidenceStatus: 'VERIFIED',
                },
                create: {
                    opportunityId,
                    year: pyq.year,
                    title: pyq.title,
                    paperUrl: pyq.paperUrl,
                    sourceTitle: pyq.sourceTitle,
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
                eventsSynced,
                skippedErrors: preview.summary.error,
            },
        },
    });
    return {
        created,
        updated,
        pyqsAdded,
        eventsSynced,
        skippedErrors: preview.summary.error,
    };
}
//# sourceMappingURL=admin.import.service.js.map