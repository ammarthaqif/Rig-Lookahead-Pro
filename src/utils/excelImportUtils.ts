import * as XLSX from 'xlsx';
import { addDaysISO, formatISODateUTC } from './dateUtils';

export function normalizeExcelDate(raw: unknown, fallbackISO: string): string {
  if (raw === null || raw === undefined || raw === '') return fallbackISO;

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel serial date number (epoch 1899-12-30)
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const y = String(parsed.y).padStart(4, '0');
      const m = String(parsed.m).padStart(2, '0');
      const d = String(parsed.d).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return formatISODateUTC(raw);
  }

  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

  // Handle DD/MM/YYYY or DD-MM-YYYY
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const mon = parseInt(dmy[2], 10);
    let yr = parseInt(dmy[3], 10);
    if (yr < 100) yr += 2000;
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return `${String(yr).padStart(4, '0')}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Fallback JS Date parsing (handles "27-Nov-26", "27 Nov 2026", etc.)
  const attempt = new Date(str);
  if (!Number.isNaN(attempt.getTime())) {
    const y = attempt.getFullYear();
    const m = String(attempt.getMonth() + 1).padStart(2, '0');
    const d = String(attempt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // Handle relative offsets like "+2" or "Day 3"
  const rel = str.match(/^\+?(\d+)$/);
  if (rel) {
    return addDaysISO(fallbackISO, parseInt(rel[1], 10));
  }

  return fallbackISO;
}

export function parseDurationToHours(raw: unknown, fallbackHours = 0): number {
  if (raw === null || raw === undefined || raw === '') return fallbackHours;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, raw);
  }
  const str = String(raw).trim();
  if (!str) return fallbackHours;

  // Handle HH:MM or H:MM (e.g. "12:30" -> 12.5, "0:30" -> 0.5)
  const hhmm = str.match(/^(\d+):(\d{1,2})(?::\d{1,2})?$/);
  if (hhmm) {
    const h = parseInt(hhmm[1], 10);
    const m = parseInt(hhmm[2], 10);
    if (Number.isFinite(h) && Number.isFinite(m)) {
      return Math.max(0, h + m / 60);
    }
  }

  // Strip unit text like "hrs", "hours", "h"
  const cleaned = str.replace(/,/g, '').replace(/(hours?|hrs?|h)\b/gi, '').trim();
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : fallbackHours;
}

export function findMatchingColumn(headers: string[], candidates: string[]): string {
  const lower = headers.map((h) => ({ raw: h, norm: h.toLowerCase().replace(/[^a-z0-9]/g, '') }));
  for (const cand of candidates) {
    const normCand = cand.toLowerCase().replace(/[^a-z0-9]/g, '');
    const exact = lower.find((h) => h.norm === normCand);
    if (exact) return exact.raw;
  }
  for (const cand of candidates) {
    const normCand = cand.toLowerCase().replace(/[^a-z0-9]/g, '');
    const partial = lower.find((h) => h.norm.includes(normCand) || normCand.includes(h.norm));
    if (partial) return partial.raw;
  }
  return '';
}

function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 5).join('\n');
  let tabCount = 0;
  let commaCount = 0;
  let semiCount = 0;
  let inQuotes = false;

  for (let i = 0; i < sample.length; i++) {
    const ch = sample[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === '\t') tabCount++;
      else if (ch === ',') commaCount++;
      else if (ch === ';') semiCount++;
    }
  }

  if (tabCount > 0 && tabCount >= commaCount && tabCount >= semiCount) return '\t';
  if (semiCount > commaCount) return ';';
  if (commaCount > 0) return ',';
  return '\t';
}

function parseDelimitedMatrix(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell !== '' || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }

  return rows;
}

function indexToExcelColLetter(idx: number): string {
  let n = idx;
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode((n % 26) + 65) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

const KNOWN_HEADER_TERMS = [
  'operation',
  'description',
  'activity',
  'afe',
  'actual',
  'time',
  'hrs',
  'hours',
  'duration',
  'act/est',
  'ilt',
  'npt',
  'offline',
  'comment',
  'remarks',
  'equipment',
  'date',
  'type',
  'kind',
  'section',
  'phase',
  'vessel',
  'mode',
  'route',
  'company',
  'contractor',
  'qty',
  'quantity',
  'unit',
  'lead',
  'start',
  'cum',
  'status',
  'weather',
  'role',
  'pax',
  'on',
  'off',
  'notes',
  'direction',
];

function isNumericOrDurationCell(val: string): boolean {
  const s = val.trim();
  if (!s) return false;
  if (/^\d{1,4}(\.\d+)?$/.test(s)) return true;
  if (/^\d{1,3}:\d{2}(:\d{2})?$/.test(s)) return true;
  if (/^\d+(\.\d+)?\s*(h|hr|hrs|hour|hours)$/i.test(s)) return true;
  return false;
}

function isDateLikeCell(val: string): boolean {
  const s = val.trim();
  if (!s) return false;
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) ||
    /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(s) ||
    /^\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{2,4}$/.test(s)
  );
}

export function detectHeaderRowInMatrix(matrix: string[][]): boolean {
  if (matrix.length <= 1) return false;

  const firstRow = matrix[0].map((c) => c.trim()).filter(Boolean);
  if (firstRow.length === 0) return false;

  // If any cell in the first row looks like a number, duration, or date, Row 1 is data!
  if (firstRow.some((cell) => isNumericOrDurationCell(cell) || isDateLikeCell(cell))) {
    return false;
  }

  let headerKeywordHits = 0;
  let longTextHits = 0;

  for (const cell of firstRow) {
    const low = cell.toLowerCase();
    const norm = low.replace(/[^a-z0-9/]/g, ' ').trim();
    const matchesHeader = KNOWN_HEADER_TERMS.some(
      (kw) => norm === kw || (cell.length <= 32 && norm.includes(kw))
    );
    if (matchesHeader) {
      headerKeywordHits++;
    }
    if (cell.length > 36) {
      longTextHits++;
    }
  }

  if (longTextHits > 0 && headerKeywordHits < 2) {
    return false;
  }

  if (firstRow.length === 1) {
    return headerKeywordHits >= 1;
  }

  return headerKeywordHits >= 2 || (headerKeywordHits >= 1 && firstRow.length <= 2);
}

export interface ParsedClipboardResult {
  headers: string[];
  rows: Record<string, unknown>[];
  hasHeaderRow: boolean;
  columnSamples: Record<string, string>;
}

export function parseClipboardTable(
  rawText: string,
  hasHeaderRow: boolean | 'auto' = 'auto'
): ParsedClipboardResult {
  // Preserve leading/trailing tabs on row 1 so empty left-edge Excel cells don't shift columns
  const normalized = rawText.replace(/^[\r\n]+|[\r\n]+$/g, '');
  if (!normalized.trim()) {
    return { headers: [], rows: [], hasHeaderRow: false, columnSamples: {} };
  }

  const delimiter = detectDelimiter(normalized);
  const matrix = parseDelimitedMatrix(normalized, delimiter);
  if (matrix.length === 0) {
    return { headers: [], rows: [], hasHeaderRow: false, columnSamples: {} };
  }

  const maxCols = matrix.reduce((m, r) => Math.max(m, r.length), 0);
  if (maxCols === 0) {
    return { headers: [], rows: [], hasHeaderRow: false, columnSamples: {} };
  }

  const resolvedHasHeader =
    hasHeaderRow === 'auto' ? detectHeaderRowInMatrix(matrix) : hasHeaderRow;

  let headers: string[] = [];
  let dataStartIdx = 0;

  if (resolvedHasHeader && matrix.length >= 1) {
    const seen = new Set<string>();
    headers = Array.from({ length: maxCols }, (_, i) => {
      const raw = (matrix[0][i] || '').trim() || `Column ${indexToExcelColLetter(i)}`;
      let unique = raw;
      let n = 2;
      while (seen.has(unique)) {
        unique = `${raw} (${n++})`;
      }
      seen.add(unique);
      return unique;
    });
    dataStartIdx = 1;
  } else {
    headers = Array.from({ length: maxCols }, (_, i) => `Column ${indexToExcelColLetter(i)}`);
    dataStartIdx = 0;
  }

  const rows: Record<string, unknown>[] = [];
  const columnSamples: Record<string, string> = {};

  for (let r = dataStartIdx; r < matrix.length; r++) {
    const cells = matrix[r];
    const obj: Record<string, unknown> = {};
    headers.forEach((h, cIdx) => {
      const val = cells[cIdx] ?? '';
      obj[h] = val;
      if (!columnSamples[h] && val.trim() !== '') {
        columnSamples[h] = val.trim();
      }
    });
    rows.push(obj);
  }

  return { headers, rows, hasHeaderRow: resolvedHasHeader, columnSamples };
}

export function inferDsvColumnsFromContent(
  headers: string[],
  rows: Record<string, unknown>[]
): { desc: string; afe: string; actual: string } {
  if (headers.length === 0 || rows.length === 0) {
    return { desc: '', afe: '', actual: '' };
  }

  const sampleRows = rows.slice(0, 25);
  const stats = headers.map((h) => {
    let nonEmpty = 0;
    let numericCount = 0;
    let textLenSum = 0;
    let dateCount = 0;
    let shortCodeCount = 0;

    for (const r of sampleRows) {
      const raw = String(r[h] ?? '').trim();
      if (!raw) continue;
      nonEmpty++;
      if (isNumericOrDurationCell(raw)) {
        numericCount++;
      } else if (isDateLikeCell(raw)) {
        dateCount++;
      } else {
        textLenSum += raw.length;
        if (raw.length <= 6 && /^(ACT|EST|OP|SEC|WOW)$/i.test(raw)) {
          shortCodeCount++;
        }
      }
    }

    const avgTextLen = nonEmpty > 0 ? textLenSum / nonEmpty : 0;
    const isDurationCol =
      nonEmpty > 0 && numericCount / nonEmpty >= 0.6 && dateCount === 0;
    const isTextDescCol =
      nonEmpty > 0 &&
      numericCount / nonEmpty < 0.4 &&
      dateCount / nonEmpty < 0.5 &&
      shortCodeCount < nonEmpty;

    return { header: h, nonEmpty, isDurationCol, isTextDescCol, avgTextLen };
  });

  const descCandidate = stats
    .filter((s) => s.isTextDescCol)
    .sort((a, b) => b.avgTextLen - a.avgTextLen)[0];
  const desc = descCandidate?.header || stats.find((s) => s.nonEmpty > 0)?.header || headers[0];

  const durationCols = stats.filter((s) => s.isDurationCol && s.header !== desc);
  const afe = durationCols[0]?.header || '';
  const actual = durationCols[1]?.header || '';

  return { desc, afe, actual };
}

export async function parseExcelWorkbook(file: File): Promise<{
  sheetNames: string[];
  sheets: Record<string, { headers: string[]; rows: Record<string, unknown>[] }>;
}> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheets: Record<string, { headers: string[]; rows: Record<string, unknown>[] }> = {};

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    const headers =
      jsonRows.length > 0
        ? Object.keys(jsonRows[0])
        : (XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 })[0] || []).map(String);
    sheets[name] = { headers, rows: jsonRows };
  }

  return { sheetNames: wb.SheetNames, sheets };
}
