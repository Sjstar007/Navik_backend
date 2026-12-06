/**
 * Parses RFC-4180 CSV content into a 2D array of string cells.
 * Strips UTF-8 BOM, supports quoted values with embedded commas/newlines, and handles "" escapes.
 */
export function parseCsvText(rawText) {
    const text = rawText.replace(/^\uFEFF/, '');
    const rows = [];
    let currentRow = [];
    let currentCell = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                const nextCh = text[i + 1];
                if (nextCh === '"') {
                    currentCell += '"';
                    i += 1;
                }
                else {
                    inQuotes = false;
                }
            }
            else {
                currentCell += ch;
            }
            continue;
        }
        if (ch === '"') {
            inQuotes = true;
            continue;
        }
        if (ch === ',') {
            currentRow.push(currentCell.trim());
            currentCell = '';
            continue;
        }
        if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && text[i + 1] === '\n') {
                i += 1;
            }
            currentRow.push(currentCell.trim());
            currentCell = '';
            if (currentRow.some((cell) => cell !== '')) {
                rows.push(currentRow);
            }
            currentRow = [];
            continue;
        }
        currentCell += ch;
    }
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell !== '')) {
        rows.push(currentRow);
    }
    return rows;
}
export function escapeCsvCell(value) {
    if (/[",\r\n]/.test(value)) {
        return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
}
export function rowsToCsvText(rows) {
    return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
//# sourceMappingURL=csvParser.js.map