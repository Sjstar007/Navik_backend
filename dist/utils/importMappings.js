const CANONICAL_CATEGORIES = new Set([
    'ssc',
    'banking',
    'railways',
    'psc-central',
    'teaching',
    'police-defence',
    'engineering',
    'medical',
    'scholarships',
    'admissions',
    'courses',
    'schemes',
    'results',
    'exams',
    'rajasthan',
    'haryana',
    'bihar',
    'uttar-pradesh',
    'maharashtra',
    'madhya-pradesh',
    'general',
]);
export function slugifyText(input) {
    return input
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 100);
}
export function normalizeNullText(raw) {
    const cleaned = raw.trim();
    if (!cleaned)
        return null;
    const lower = cleaned.toLowerCase();
    if (lower === 'not stated in the source' ||
        lower === 'not stated' ||
        lower === 'not applicable' ||
        lower === 'not available' ||
        lower === 'n/a' ||
        lower === 'na' ||
        lower === 'nil' ||
        lower === 'none' ||
        lower === '-') {
        return null;
    }
    return cleaned;
}
export function deriveAuthorityShortName(authorityName) {
    const parenMatch = /\(([A-Z0-9/-]{2,15})\)/.exec(authorityName);
    if (parenMatch?.[1])
        return parenMatch[1];
    const lower = authorityName.toLowerCase();
    if (lower.includes('staff selection commission') &&
        !lower.includes('haryana') &&
        !lower.includes('rajasthan') &&
        !lower.includes('bihar')) {
        return 'SSC';
    }
    if (lower.includes('ibps') || lower.includes('banking personnel selection'))
        return 'IBPS';
    if (lower.includes('state bank of india'))
        return 'SBI';
    if (lower.includes('railway recruitment'))
        return 'RRB';
    return authorityName.split(',')[0]?.slice(0, 28).trim() || authorityName.slice(0, 28);
}
/**
 * Resolves curated authority slugs matching the seeded 6-States dataset so
 * Admin CSV/XLSX imports reuse canonical authorities instead of creating duplicates.
 */
export function resolveCuratedAuthoritySlug(authorityName, region, fallbackSlug) {
    const trimmed = authorityName.trim();
    const lower = trimmed.toLowerCase();
    if (lower === 'ssc' || lower.includes('(ssc)') || lower === 'staff selection commission') {
        return 'ssc';
    }
    if (lower === 'ibps' ||
        lower.includes('(ibps)') ||
        lower.includes('banking personnel selection')) {
        return 'ibps';
    }
    if (lower === 'sbi' || lower.includes('(sbi)') || lower.includes('state bank of india')) {
        return 'sbi';
    }
    if (lower === 'rrb' || lower.includes('railway recruitment board') || lower.includes('(rrb)')) {
        return 'rrb';
    }
    if (lower === 'rpsc' || lower.includes('(rpsc)') || lower.includes('rajasthan public service')) {
        return 'rpsc';
    }
    if (lower === 'rssb' || lower.includes('(rssb)') || lower.includes('rajasthan staff selection')) {
        return 'rssb';
    }
    if (lower === 'hssc' || lower.includes('(hssc)') || lower.includes('haryana staff selection')) {
        return 'hssc';
    }
    if (lower === 'hpsc' || lower.includes('(hpsc)') || lower.includes('haryana public service')) {
        return 'hpsc';
    }
    if (lower === 'bpsc' || lower.includes('(bpsc)') || lower.includes('bihar public service')) {
        return 'bpsc';
    }
    if (lower === 'bssc' || lower.includes('(bssc)') || lower.includes('bihar staff selection')) {
        return 'bssc';
    }
    if (lower === 'csbc' || lower.includes('(csbc)'))
        return 'csbc';
    if (lower === 'bpssc' || lower.includes('(bpssc)'))
        return 'bpssc';
    if (lower === 'btsc' || lower.includes('(btsc)'))
        return 'btsc';
    if (lower === 'uppsc' || lower.includes('(uppsc)') || lower.includes('uttar pradesh public')) {
        return 'uppsc';
    }
    if (lower === 'upsssc' || lower.includes('(upsssc)'))
        return 'upsssc';
    if (lower === 'mpsc' ||
        lower.includes('(mpsc)') ||
        lower.includes('maharashtra public service')) {
        return 'mpsc';
    }
    if (lower === 'mpesb' || lower.includes('(mpesb)'))
        return 'mpesb';
    if (lower === 'mppsc' || lower.includes('(mppsc)') || lower.includes('madhya pradesh public')) {
        return 'mppsc';
    }
    if (lower === 'upsc' ||
        lower.includes('(upsc)') ||
        lower.includes('union public service commission')) {
        return 'upsc';
    }
    if (lower === 'nta' || lower.includes('(nta)') || lower.includes('national testing agency')) {
        return 'nta';
    }
    if (lower === 'nsp' || lower.includes('(nsp)') || lower.includes('national scholarship portal')) {
        return 'nsp';
    }
    if (lower.includes('swayam'))
        return 'swayam';
    const slug = slugifyText(trimmed);
    if (slug)
        return slug;
    const short = deriveAuthorityShortName(trimmed);
    return (slugifyText(`${short}-${region === 'All India' || region === 'Central / All India' ? '' : region}`) ||
        fallbackSlug ||
        'official-authority');
}
/**
 * Aligns imported category values with canonical category slugs (preserving explicit template slugs).
 */
export function resolveCanonicalCategory(params) {
    const directSlug = slugifyText(params.mainCategory);
    if (directSlug && CANONICAL_CATEGORIES.has(directSlug)) {
        return directSlug;
    }
    const combined = `${params.mainCategory} ${params.subcategory} ${params.authorityName}`.toLowerCase();
    if (combined.includes('ssc') &&
        !combined.includes('hssc') &&
        !combined.includes('bssc') &&
        !combined.includes('upsssc') &&
        !combined.includes('bpssc') &&
        !combined.includes('rssb')) {
        return 'ssc';
    }
    if (combined.includes('ibps') || combined.includes('sbi') || combined.includes('banking')) {
        return 'banking';
    }
    if (combined.includes('railway') || combined.includes('rrb')) {
        return 'railways';
    }
    const mainLower = params.mainCategory.toLowerCase();
    if (mainLower.includes('scholarship'))
        return 'scholarships';
    if (mainLower.includes('admission'))
        return 'admissions';
    if (mainLower.includes('course'))
        return 'courses';
    if (mainLower.includes('scheme'))
        return 'schemes';
    if (mainLower.includes('result'))
        return 'results';
    if (mainLower.includes('psc'))
        return 'psc-central';
    if (mainLower.includes('teach'))
        return 'teaching';
    if (mainLower.includes('police') || mainLower.includes('defen'))
        return 'police-defence';
    const regionSlug = slugifyText(params.region);
    if (regionSlug && CANONICAL_CATEGORIES.has(regionSlug)) {
        return regionSlug;
    }
    if (mainLower.includes('exam'))
        return 'exams';
    return directSlug || 'exams';
}
export function resolveOpportunityType(rawType, mainCategory, subcategory, rawLifecycle) {
    const direct = rawType.trim().toUpperCase();
    const validDirect = [
        'EXAM',
        'JOB',
        'ADMIT_CARD',
        'ANSWER_KEY',
        'RESULT',
        'ADMISSION',
        'SCHOLARSHIP',
        'SCHEME',
        'COURSE',
        'FELLOWSHIP',
        'INTERNSHIP',
        'APPRENTICESHIP',
    ];
    if (validDirect.includes(direct)) {
        return direct;
    }
    const val = `${rawType} ${mainCategory} ${subcategory} ${rawLifecycle}`.toUpperCase();
    if (val.includes('ADMIT'))
        return 'ADMIT_CARD';
    if (val.includes('ANSWER'))
        return 'ANSWER_KEY';
    if (val.includes('SCHOLARSHIP'))
        return 'SCHOLARSHIP';
    if (val.includes('COURSE'))
        return 'COURSE';
    if (val.includes('SCHEME'))
        return 'SCHEME';
    if (val.includes('FELLOWSHIP'))
        return 'FELLOWSHIP';
    if (val.includes('INTERNSHIP'))
        return 'INTERNSHIP';
    if (val.includes('APPRENTICE'))
        return 'APPRENTICESHIP';
    if (val.includes('ADMISSION'))
        return 'ADMISSION';
    if (val.includes('RESULT DECLARED') || mainCategory.toUpperCase().includes('RESULT')) {
        return 'RESULT';
    }
    if (val.includes('EXAM') ||
        val.includes('BOARD') ||
        val.includes('ENTRANCE') ||
        val.includes('PSC')) {
        return 'EXAM';
    }
    return 'JOB';
}
export function resolveLifecycleStatus(rawStatus, isTentative) {
    const upper = rawStatus
        .trim()
        .toUpperCase()
        .replace(/[^A-Z]+/g, '_');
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
    if (lower.includes('postpon'))
        return 'POSTPONED';
    if (lower.includes('cancel'))
        return 'CANCELLED';
    if (lower.includes('admit'))
        return 'ADMIT_CARD_OUT';
    if (lower.includes('answer'))
        return 'ANSWER_KEY_OUT';
    if (lower.includes('result'))
        return 'RESULT_DECLARED';
    if (lower.includes('open') || lower.includes('ongoing'))
        return 'APPLICATION_OPEN';
    if (lower.includes('close') ||
        lower.includes('completed') ||
        lower.includes('held') ||
        lower.includes('counselling') ||
        lower.includes('interview') ||
        lower.includes('document verification')) {
        return 'APPLICATION_CLOSED';
    }
    return isTentative ? 'TENTATIVE' : 'NOTIFIED';
}
//# sourceMappingURL=importMappings.js.map