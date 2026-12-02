import { SLOTS } from './config';
import type { Forecast } from './open-meteo';
import {
  hourAt, indexHours, max, min, nums, scoreSlot, sum,
  type HourIndex, type Label,
} from './scoring';
import { addDays, formatDayLabel, isSlotBookable, torontoNow, type TorontoNow } from './toronto-time';

export interface SlotResult {
  date: string; // Toronto date, "2026-12-05"
  slotStart: number; // 10, 12, 14 or 16
  slotLabel: string; // "12 – 2 PM"
  score: number | null; // null = no forecast data for this slot
  label: Label | null;
  reason: string;
}

export interface DaySummary {
  tempHigh: number | null;
  tempLow: number | null;
  maxRainChance: number | null;
  precipMm: number | null;
  snowCm: number | null;
}

export interface DayResult {
  date: string;
  dayLabel: string; // "Fri, Dec 4"
  isToday: boolean;
  slots: SlotResult[]; // only slots that have not started yet
  best: SlotResult | null; // the day's best slot
  summary: DaySummary; // covers 10 AM to 6 PM
}

export interface Recommendation {
  days: DayResult[]; // the next 7 days, in calendar order
  rankedDays: DayResult[]; // best day first
  rankedSlots: ScoredSlot[]; // best slot first, across the whole week
}

 export type ScoredSlot = SlotResult & { score: number; label: Label };
const hasScore = (s: SlotResult): s is ScoredSlot => s.score !== null;

function summarizeDay(index: HourIndex, date: string): DaySummary {
  const daytime = Array.from({ length: 9 }, (_, i) => hourAt(index, date, 10 + i)); // 10:00 to 18:00
  const rainHours = daytime.slice(1); // the readings that describe 10 AM to 6 PM
  const temps = nums(daytime, (h) => h.temp);
  const precip = nums(rainHours, (h) => h.precip);
  const snow = nums(rainHours, (h) => h.snowfall);
  return {
    tempHigh: max(temps),
    tempLow: min(temps),
    maxRainChance: max(nums(rainHours, (h) => h.precipProb)),
    precipMm: precip.length ? sum(precip) : null,
    snowCm: snow.length ? sum(snow) : null,
  };
}

export function buildRecommendation(
  forecast: Forecast,
  now: TorontoNow = torontoNow(),
): Recommendation {
  const index = indexHours(forecast.hours);

  const days: DayResult[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(now.date, i);

    // Slots that already started today can no longer be booked, so skip them.
    const slots: SlotResult[] = SLOTS.filter((s) => isSlotBookable(date, s.start, now)).map((s) => {
      const result = scoreSlot(index, date, s.start);
      return {
        date,
        slotStart: s.start,
        slotLabel: s.label,
        score: result?.score ?? null,
        label: result?.label ?? null,
        reason: result?.reason ?? 'Forecast not available for this time',
      };
    });

    const scored = slots.filter(hasScore);
    // Strictly greater, so on a tie the earlier slot stays the best.
    const best = scored.length ? scored.reduce((a, b) => (b.score > a.score ? b : a)) : null;

    return {
      date,
      dayLabel: formatDayLabel(date),
      isToday: i === 0,
      slots,
      best,
      summary: summarizeDay(index, date),
    };
  });

  const rankedSlots = days
    .flatMap((d) => d.slots)
    .filter(hasScore)
    .sort((a, b) => b.score - a.score || a.date.localeCompare(b.date) || a.slotStart - b.slotStart);

  const rankedDays = days
    .filter((d) => d.best !== null)
    .sort((a, b) => (b.best?.score ?? 0) - (a.best?.score ?? 0) || a.date.localeCompare(b.date));

  return { days, rankedDays, rankedSlots };
}