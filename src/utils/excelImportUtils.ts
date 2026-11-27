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

export function parseClipboardTable(
  rawText: string,
  hasHeaderRow = true
): { headers: string[]; rows: Record<string, unknown>[] } {
  const normalized = rawText.trim();
  if (!normalized) return { headers: [], rows: [] };

  const delimiter = detectDelimiter(normalized);
  const matrix = parseDelimitedMatrix(normalized, delimiter);
  if (matrix.length === 0) return { headers: [], rows: [] };

  const maxCols = matrix.reduce((m, r) => Math.max(m, r.length), 0);
  if (maxCols === 0) return { headers: [], rows: [] };

  let headers: string[] = [];
  let dataStartIdx = 0;

  if (hasHeaderRow && matrix.length >= 1) {
    const seen = new Set<string>();
    headers = Array.from({ length: maxCols }, (_, i) => {
      const raw = (matrix[0][i] || '').trim() || `Column ${i + 1}`;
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
    headers = Array.from({ length: maxCols }, (_, i) => `Column ${i + 1}`);
    dataStartIdx = 0;
  }

  const rows: Record<string, unknown>[] = [];
  for (let r = dataStartIdx; r < matrix.length; r++) {
    const cells = matrix[r];
    const obj: Record<string, unknown> = {};
    headers.forEach((h, cIdx) => {
      obj[h] = cells[cIdx] ?? '';
    });
    rows.push(obj);
  }

  return { headers, rows };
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
