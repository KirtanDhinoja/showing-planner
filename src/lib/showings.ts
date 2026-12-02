import { z } from 'zod';
import { CITIES, CITY_IDS, SLOTS, type CityId } from './config';
import { badRequest, validationError } from './http';
import type { Forecast } from './open-meteo';
import { indexHours, labelFor, scoreSlot, type SlotScore } from './scoring';
import {
  addDays, formatDayLabel, isSlotBookable, torontoNow, type TorontoNow,
} from './toronto-time';

// A saved showing is flagged when the forecast is now Poor, or has dropped
// by at least this many points since it was booked.
export const SHOWING_ALERT = { dropPoints: 25 } as const;

export interface ShowingRow {
  id: string;
  city: CityId;
  address: string;
  agent_name: string;
  showing_date: string; // "2026-12-05", Toronto date
  slot_start: number;
  booked_score: number | null;
  booked_summary: string | null;
}

export interface ShowingWarning {
  level: 'bad' | 'worse';
  message: string;
}

export type WeatherState = 'fresh' | 'stale' | 'unavailable';

export interface ShowingWeather {
  forecast: Forecast;
  fetchedAt: Date;
  stale: boolean;
}

export interface ShowingView {
  id: string;
  city: CityId;
  cityName: string;
  address: string;
  agentName: string;
  date: string;
  dayLabel: string;
  slotStart: number;
  slotLabel: string;
  booked: { score: number | null; summary: string | null };
  current: SlotScore | null; // null = forecast unavailable right now
  warning: ShowingWarning | null;
  weatherState: WeatherState;
  weatherFetchedAt: string | null;
}

// ---------------------------------------------------------------------------
// Validation for POST /api/showings
// ---------------------------------------------------------------------------
const SLOT_STARTS: number[] = SLOTS.map((s) => s.start);

function isRealDate(s: string): boolean {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const createSchema = z
  .object({
    city: z.enum(CITY_IDS as [CityId, ...CityId[]]),
    address: z
      .string()
      .trim()
      .min(3, 'address must be at least 3 characters')
      .max(200, 'address must be at most 200 characters'),
    agentName: z
      .string()
      .trim()
      .min(1, 'agentName is required')
      .max(100, 'agentName must be at most 100 characters'),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must look like 2026-12-05')
      .refine(isRealDate, 'date is not a real calendar date'),
    slotStart: z
      .number()
      .refine((n) => SLOT_STARTS.includes(n), `slotStart must be one of ${SLOT_STARTS.join(', ')}`),
  })
  .strict(); // unknown fields are rejected

export interface CreateShowingInput {
  city: CityId;
  address: string;
  agentName: string;
  date: string;
  slotStart: number;
}

export function parseCreateShowing(
  raw: Record<string, unknown>,
  now: TorontoNow = torontoNow(),
): CreateShowingInput {
  const input = {
    ...raw,
    city: typeof raw.city === 'string' ? raw.city.trim().toLowerCase() : raw.city,
  };
  const result = createSchema.safeParse(input);
  if (!result.success) throw validationError(result.error);

  const { city, address, agentName, date, slotStart } = result.data;

  if (!isSlotBookable(date, slotStart, now)) {
    throw badRequest('That time slot has already started or passed', [
      { field: 'date', message: 'choose a slot that has not started yet (Toronto time)' },
    ]);
  }
  if (date > addDays(now.date, 6)) {
    throw badRequest('Showings can be planned up to 7 days ahead', [
      { field: 'date', message: 'choose a date within the next 7 days' },
    ]);
  }
  return { city, address, agentName, date, slotStart };
}

// ---------------------------------------------------------------------------
// "Has the forecast turned bad since booking?"
// ---------------------------------------------------------------------------
export function evaluateShowing(
  bookedScore: number | null,
  current: SlotScore | null,
): ShowingWarning | null {
  if (!current) return null; // no forecast right now, so we cannot tell

  const wasLabel = bookedScore === null ? null : labelFor(bookedScore);

  if (current.label === 'Poor') {
    const turned = wasLabel !== null && wasLabel !== 'Poor';
    return {
      level: 'bad',
      message: turned
        ? `Forecast has turned poor (was ${wasLabel}, ${bookedScore}): ${current.reason}`
        : `Poor forecast: ${current.reason}`,
    };
  }

  if (bookedScore !== null && bookedScore - current.score >= SHOWING_ALERT.dropPoints) {
    return {
      level: 'worse',
      message: `Forecast has worsened since booking (was ${wasLabel} ${bookedScore}, now ${current.label} ${current.score}): ${current.reason}`,
    };
  }
  return null;
}

export function buildShowingView(row: ShowingRow, weather: ShowingWeather | null): ShowingView {
  const current = weather
    ? scoreSlot(indexHours(weather.forecast.hours), row.showing_date, row.slot_start)
    : null;
  return {
    id: row.id,
    city: row.city,
    cityName: CITIES[row.city].name,
    address: row.address,
    agentName: row.agent_name,
    date: row.showing_date,
    dayLabel: formatDayLabel(row.showing_date),
    slotStart: row.slot_start,
    slotLabel: SLOTS.find((s) => s.start === row.slot_start)?.label ?? `${row.slot_start}:00`,
    booked: { score: row.booked_score, summary: row.booked_summary },
    current,
    warning: evaluateShowing(row.booked_score, current),
    weatherState: !weather || !current
      ? 'unavailable'
      : weather.stale ? 'stale' : 'fresh',
    weatherFetchedAt: weather && current ? weather.fetchedAt.toISOString() : null,
  };
}

// A showing stays "upcoming" until its slot has ended (Toronto time).
export const isUpcoming = (date: string, slotStart: number, now: TorontoNow) =>
  date > now.date || (date === now.date && slotStart + 2 > now.hour);

export function buildShowingViews(
  rows: ShowingRow[],
  forecasts: Map<CityId, ShowingWeather>,
  now: TorontoNow,
): ShowingView[] {
  return rows
    .filter((r) => isUpcoming(r.showing_date, r.slot_start, now))
    .map((r) => buildShowingView(r, forecasts.get(r.city) ?? null));
}
