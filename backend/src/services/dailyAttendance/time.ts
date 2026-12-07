/**
 * Clock and time-zone helpers. All "today", opening-hours and late checks run
 * in the organisation's time zone, never the server's.
 */

/** Replaceable clock: tests freeze it with jest.spyOn(clock, 'now'). */
export const clock = {
  now: (): Date => new Date(),
};

export const WEEKDAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_INDEX: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function isValidTimeZone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

export interface ZonedParts { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number }

export function zonedParts(d: Date, tz: string): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return {
    year: +get('year'), month: +get('month'), day: +get('day'),
    hour: +get('hour') % 24, minute: +get('minute'), second: +get('second'),
    weekday: WEEKDAY_INDEX[get('weekday')] ?? 1,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "YYYY-MM-DD" of `d` in `tz`. */
export function localDate(d: Date, tz: string): string {
  const p = zonedParts(d, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** "HH:MM:SS" of `d` in `tz`. */
export function localTime(d: Date, tz: string): string {
  const p = zonedParts(d, tz);
  return `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/** Offset of `tz` from UTC at instant `d`, in ms. */
function tzOffsetMs(d: Date, tz: string): number {
  const p = zonedParts(d, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** UTC instant of local midnight at the start of `date` ("YYYY-MM-DD") in `tz`. */
export function localMidnightUtc(date: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - tzOffsetMs(new Date(guess), tz);
  const second = guess - tzOffsetMs(new Date(t), tz);
  if (second !== t) t = second;
  return new Date(t);
}

/** [start, end) UTC instants covering the local day `date` in `tz`. */
export function localDayRange(date: string, tz: string): { gte: Date; lt: Date } {
  return { gte: localMidnightUtc(date, tz), lt: localMidnightUtc(addDays(date, 1), tz) };
}

/** "YYYY-MM-DD" → Date at UTC midnight (how @db.Date columns are stored). */
export const dateOnly = (date: string): Date => new Date(`${date}T00:00:00.000Z`);
/** @db.Date column → "YYYY-MM-DD". */
export const dateKey = (d: Date): string => d.toISOString().slice(0, 10);

export function addDays(date: string, n: number): string {
  const d = dateOnly(date);
  d.setUTCDate(d.getUTCDate() + n);
  return dateKey(d);
}

/** ISO weekday (1 = Mon … 7 = Sun) of a calendar date. */
export function isoWeekday(date: string): number {
  const w = dateOnly(date).getUTCDay();
  return w === 0 ? 7 : w;
}

export const isDateString = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && dateKey(dateOnly(v)) === v;

export const isHHMM = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** "Mon, Tue, Wed 06:00–18:00" */
export function hoursText(days: number[], opens: string, closes: string): string {
  return `${[...days].sort().map(d => WEEKDAY_SHORT[d]).join(', ')} ${opens}–${closes}`;
}
