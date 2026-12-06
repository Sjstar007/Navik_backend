const ISO_DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_MAP = {
    jan: '01',
    january: '01',
    feb: '02',
    february: '02',
    mar: '03',
    march: '03',
    apr: '04',
    april: '04',
    may: '05',
    jun: '06',
    june: '06',
    jul: '07',
    july: '07',
    aug: '08',
    august: '08',
    sep: '09',
    sept: '09',
    september: '09',
    oct: '10',
    october: '10',
    nov: '11',
    november: '11',
    dec: '12',
    december: '12',
};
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
function excelSerialToIsoDate(serial) {
    // Excel 1900 epoch serials between 1982 (30000) and 2105 (75000)
    if (!Number.isFinite(serial) || serial < 30000 || serial > 75000) {
        return null;
    }
    const wholeDays = Math.floor(serial);
    const utcDate = new Date((wholeDays - 25569) * 86_400 * 1000);
    if (Number.isNaN(utcDate.getTime()))
        return null;
    return utcDate.toISOString().slice(0, 10);
}
/**
 * Extracts the first valid date from text supporting:
 * - ISO `YYYY-MM-DD` (e.g. "2026-11-30 (application window start)")
 * - Indian `DD/MM/YYYY` or `DD-MM-YYYY` (e.g. "30/11/2026")
 * - Named month strings ("30 Nov 2026", "30-Nov-2026", "Nov 30, 2026")
 * - Excel numeric date serials (e.g. "46143" -> "2026-05-01")
 */
export function extractFirstIstDateFromText(raw, endOfDay = false) {
    if (!raw)
        return null;
    const trimmed = raw.trim();
    if (!trimmed)
        return null;
    const isoMatch = /(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    if (isoMatch?.[1]) {
        return parseIstDateOnlyToUtc(isoMatch[1], endOfDay);
    }
    const dmyMatch = /\b(\d{1,2})[/-](\d{1,2})[/-]((?:19|20)\d{2})\b/.exec(trimmed);
    if (dmyMatch?.[1] && dmyMatch[2] && dmyMatch[3]) {
        const iso = `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
        return parseIstDateOnlyToUtc(iso, endOfDay);
    }
    const dMonYMatch = /\b(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+((?:19|20)\d{2})\b/.exec(trimmed);
    if (dMonYMatch?.[1] && dMonYMatch[2] && dMonYMatch[3]) {
        const mm = MONTH_MAP[dMonYMatch[2].toLowerCase()];
        if (mm) {
            const iso = `${dMonYMatch[3]}-${mm}-${dMonYMatch[1].padStart(2, '0')}`;
            return parseIstDateOnlyToUtc(iso, endOfDay);
        }
    }
    const monDYMatch = /\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+((?:19|20)\d{2})\b/.exec(trimmed);
    if (monDYMatch?.[1] && monDYMatch[2] && monDYMatch[3]) {
        const mm = MONTH_MAP[monDYMatch[1].toLowerCase()];
        if (mm) {
            const iso = `${monDYMatch[3]}-${mm}-${monDYMatch[2].padStart(2, '0')}`;
            return parseIstDateOnlyToUtc(iso, endOfDay);
        }
    }
    if (/^\d{5}(?:\.\d+)?$/.test(trimmed)) {
        const iso = excelSerialToIsoDate(Number(trimmed));
        if (iso) {
            return parseIstDateOnlyToUtc(iso, endOfDay);
        }
    }
    return null;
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