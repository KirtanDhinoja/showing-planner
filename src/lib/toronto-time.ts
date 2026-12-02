import { TIMEZONE } from './config';

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23', // midnight is 00, never 24
});

export interface TorontoNow {
  date: string; // "2026-12-03", the date in Toronto right now
  hour: number; // 0-23, the hour in Toronto right now
}

// The server runs in UTC, so we never read the clock without a timezone.
export function torontoNow(now: Date = new Date()): TorontoNow {
  const p = Object.fromEntries(formatter.formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

// Pure calendar arithmetic on "YYYY-MM-DD" strings, immune to timezones.
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function formatDayLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

// A slot can be booked only if it has not started yet (in Toronto time).
export function isSlotBookable(
  date: string,
  slotStart: number,
  now: TorontoNow = torontoNow(),
): boolean {
  if (date > now.date) return true; // ISO date strings compare correctly
  if (date < now.date) return false;
  return slotStart > now.hour;
}