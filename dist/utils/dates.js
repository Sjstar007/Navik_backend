const ISO_DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
/**
 * Parses a YYYY-MM-DD date string as local Asia/Kolkata (+05:30) and converts to UTC Date.
 * Returns null if the input is not a valid YYYY-MM-DD date.
 */
export function parseIstDateOnlyToUtc(raw, endOfDay = false) {
    if (!raw)
        return null;
    const trimmed = raw.trim();
    const match = ISO_DATE_ONLY_REGEX.exec(trimmed);
    if (!match)
        return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
        return null;
    }
    const timePart = endOfDay ? '23:59:59.999' : '00:00:00.000';
    const parsed = new Date(`${trimmed}T${timePart}+05:30`);
    if (Number.isNaN(parsed.getTime())) {
        return null;
    }
    // Verify calendar rollover did not happen (e.g. Feb 30 -> Mar 2)
    const istCheck = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(parsed);
    if (istCheck !==
        `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`) {
        return null;
    }
    return parsed;
}
/**
 * Extracts the first YYYY-MM-DD token from text like "2026-11-30 (application window start shown)".
 */
export function extractFirstIstDateFromText(raw, endOfDay = false) {
    if (!raw)
        return null;
    const match = /(\d{4}-\d{2}-\d{2})/.exec(raw);
    if (!match?.[1])
        return null;
    return parseIstDateOnlyToUtc(match[1], endOfDay);
}
/**
 * Validates that applicationCloseAt is not earlier than applicationOpenAt when both exist.
 */
export function isValidDateWindow(openAt, closeAt) {
    if (!openAt || !closeAt)
        return true;
    return closeAt.getTime() >= openAt.getTime();
}
//# sourceMappingURL=dates.js.map