export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

export function formatISODateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(iso: string, deltaDays: number): string {
  const dt = parseISODate(iso);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatISODateUTC(dt);
}

export function diffDaysISO(fromISO: string, toISO: string): number {
  const a = parseISODate(fromISO).getTime();
  const b = parseISODate(toISO).getTime();
  return Math.round((b - a) / 86400000);
}

export function getDateRangeISO(startISO: string, count: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(addDaysISO(startISO, i));
  }
  return out;
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatShortDate(iso: string): string {
  const dt = parseISODate(iso);
  return `${String(dt.getUTCDate()).padStart(2, '0')} ${SHORT_MONTHS[dt.getUTCMonth()]}`;
}

export function formatDashDate(iso: string): string {
  const dt = parseISODate(iso);
  const yy = String(dt.getUTCFullYear()).slice(-2);
  return `${String(dt.getUTCDate()).padStart(2, '0')}-${SHORT_MONTHS[dt.getUTCMonth()]}-${yy}`;
}

export function formatLongDayColumnHeader(iso: string): string {
  const dt = parseISODate(iso);
  return `${LONG_DAYS[dt.getUTCDay()]} ${String(dt.getUTCDate()).padStart(2, '0')} ${SHORT_MONTHS[dt.getUTCMonth()]}`;
}

export function formatDayWithWeekday(iso: string): string {
  const dt = parseISODate(iso);
  return `${SHORT_DAYS[dt.getUTCDay()]} ${String(dt.getUTCDate()).padStart(2, '0')} ${SHORT_MONTHS[dt.getUTCMonth()]}`;
}

export function formatFullDate(iso: string): string {
  const dt = parseISODate(iso);
  return `${SHORT_DAYS[dt.getUTCDay()]}, ${String(dt.getUTCDate()).padStart(2, '0')} ${SHORT_MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
}

export function minutesToHHMM(minutes: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(minutes)));
  const hrs = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function hhmmToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Math.max(0, Math.min(24, parseInt(hStr || '0', 10) || 0));
  const m = Math.max(0, Math.min(59, parseInt(mStr || '0', 10) || 0));
  if (h === 24) return 1440;
  return h * 60 + m;
}

export function formatDurationHours(minutes: number): string {
  const hrs = minutes / 60;
  return `${hrs.toFixed(2)}h`;
}

export function formatTimestampTime(isoTimestamp: string | null): string {
  if (!isoTimestamp) return 'Never';
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return 'Unknown';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
