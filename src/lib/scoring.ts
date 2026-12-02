import { addDays } from './toronto-time';
import type { HourData } from './open-meteo';

export type Label = 'Great' | 'Good' | 'Fair' | 'Poor';

// Every number that decides what a "good" showing slot is lives here
// (temperature rules are in feelsLikePenalty just below).
// Each slot starts at 100 points and loses the points of every rule it triggers.
export const SCORING = {
  rainChance: [
    { min: 70, points: 50 },
    { min: 50, points: 35 },
    { min: 30, points: 20 },
    { min: 10, points: 8 },
  ],
  rainAmountMm: [
    { min: 3, points: 25 },
    { min: 1, points: 15 },
    { min: 0.2, points: 5 },
  ],
  snowCm: [
    { min: 3, points: 40 },
    { min: 1, points: 25 },
    { min: 0.2, points: 10 },
  ],
  windKmh: [
    { min: 45, points: 30 },
    { min: 35, points: 18 },
    { min: 25, points: 8 },
  ],
  gustMinKmh: 60,
  gustPoints: 10,
  darkMostlyPoints: 30, // half or more of the slot is after sunset
  darkPartlyPoints: 12, // sunset happens during the slot
  fogPoints: 15,
  fogVisibilityMetres: 1000,
  recentRainMm: [
    { min: 5, points: 15 },
    { min: 2, points: 8 },
  ],
  severeCap: 25, // thunderstorm, freezing rain, heavy rain or snow: never better than this
  labelGreatMin: 80,
  labelGoodMin: 60,
  labelFairMin: 40,
} as const;

// ---------------------------------------------------------------------------
// Small helpers for reading the hourly data
// ---------------------------------------------------------------------------
export type HourIndex = Map<string, HourData>;

export function indexHours(hours: HourData[]): HourIndex {
  return new Map(hours.map((h) => [h.time, h] as const));
}

// Looks up one reading by Toronto date and hour. Hours below 0 or above 23
// roll into the neighbouring day.
export function hourAt(index: HourIndex, date: string, hour: number): HourData | undefined {
  const d = addDays(date, Math.floor(hour / 24));
  const h = ((hour % 24) + 24) % 24;
  return index.get(`${d}T${String(h).padStart(2, '0')}:00`);
}

// Collects one value from each reading, skipping missing readings and nulls.
export function nums(
  hours: (HourData | undefined)[],
  pick: (h: HourData) => number | null,
): number[] {
  const out: number[] = [];
  for (const h of hours) {
    if (!h) continue;
    const v = pick(h);
    if (v !== null) out.push(v);
  }
  return out;
}

export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
export const max = (a: number[]): number | null => (a.length ? Math.max(...a) : null);
export const min = (a: number[]): number | null => (a.length ? Math.min(...a) : null);
export const avg = (a: number[]): number | null => (a.length ? sum(a) / a.length : null);

type Tier = { readonly min: number; readonly points: number };
const tier = (value: number, tiers: readonly Tier[]): number =>
  tiers.find((t) => value >= t.min)?.points ?? 0;

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function labelFor(score: number): Label {
  if (score >= SCORING.labelGreatMin) return 'Great';
  if (score >= SCORING.labelGoodMin) return 'Good';
  if (score >= SCORING.labelFairMin) return 'Fair';
  return 'Poor';
}

interface Penalty {
  points: number;
  text: string;
}

// Temperature rules, using the "feels like" temperature.
function feelsLikePenalty(f: number): Penalty | null {
  const t = Math.round(f);
  if (f < -10) return { points: 35, text: `Very cold, feels like ${t}°C` };
  if (f < 0) return { points: 20, text: `Cold, feels like ${t}°C` };
  if (f < 8) return { points: 8, text: `Chilly, feels like ${t}°C` };
  if (f <= 26) return null; // comfortable range, no penalty
  if (f <= 31) return { points: 10, text: `Hot, feels like ${t}°C` };
  return { points: 25, text: `Very hot, feels like ${t}°C` };
}

// WMO weather codes that make a showing unsafe or miserable.
function severeText(codes: number[]): string | null {
  if (codes.some((c) => [95, 96, 97, 99].includes(c))) return 'Thunderstorms';
  if (codes.some((c) => [56, 57, 66, 67].includes(c))) return 'Freezing rain or drizzle';
  if (codes.some((c) => [75, 86].includes(c))) return 'Heavy snow';
  if (codes.some((c) => [65, 82].includes(c))) return 'Heavy rain';
  return null;
}

export interface SlotScore {
  score: number; // 0-100
  label: Label;
  reason: string;
}

// Scores one slot (for example 10-12). Returns null when there is no usable data.
export function scoreSlot(index: HourIndex, date: string, start: number): SlotScore | null {
  const at = (offset: number) => hourAt(index, date, start + offset);

  // Open-Meteo rain, snow and gust values describe the hour BEFORE their
  // timestamp, so a 10-12 slot uses the 11:00 and 12:00 readings for those.
  // Everything else is an instant reading: start, middle and end of the slot.
  const readings = [0, 1, 2].map((o) => at(o));
  const precipHours = [1, 2].map((o) => at(o));
  const before = Array.from({ length: 12 }, (_, i) => at(i - 11)); // 12 hours up to the start

  // Require at least one usable reading in either hour of the slot. Include
  // every weather field used below so risk-only readings still count as data.
  const hasUsableData = (h: HourData | undefined) =>
    h !== undefined && [
      h.temp, h.feelsLike, h.precipProb, h.precip, h.snowfall, h.weatherCode,
      h.wind, h.gusts, h.visibility, h.isDay,
    ].some((value) => value !== null && value !== undefined);
  if (!precipHours.some(hasUsableData)) return null;

  const chance = max(nums(precipHours, (h) => h.precipProb));
  const precipList = nums(precipHours, (h) => h.precip);
  const snowCm = sum(nums(precipHours, (h) => h.snowfall));
  // Total precipitation already includes melted snow (about 10 mm per 7 cm), so
  // remove it to avoid counting snow twice.
  const rainMm = Math.max(0, sum(precipList) - (snowCm * 10) / 7);
  const wind = max(nums(readings, (h) => h.wind));
  const gust = max(nums(precipHours, (h) => h.gusts));
  const feels = avg(nums(readings, (h) => h.feelsLike ?? h.temp));
  const temp = avg(nums(readings, (h) => h.temp ?? h.feelsLike));
  const codes = nums(readings, (h) => h.weatherCode);
  const visibility = min(nums(readings, (h) => h.visibility));
  const priorMm = sum(nums(before, (h) => h.precip));
  const dayFlags = readings.flatMap((h) => (h && h.isDay !== null ? [h.isDay] : []));

  const penalties: Penalty[] = [];
  const add = (points: number, text: string) => {
    if (points > 0) penalties.push({ points, text });
  };

  if (chance !== null) {
    const p = Math.round(chance);
    add(
      tier(chance, SCORING.rainChance),
      chance >= 30 ? `${p}% chance of rain or snow` : `Small chance of rain or snow (${p}%)`,
    );
  }
  add(tier(rainMm, SCORING.rainAmountMm), `Rain expected (${rainMm.toFixed(1)} mm)`);
  add(tier(snowCm, SCORING.snowCm), `Snow expected (${snowCm.toFixed(1)} cm)`);
  if (wind !== null) {
    add(tier(wind, SCORING.windKmh), `${wind >= 35 ? 'Windy' : 'Breezy'} (${Math.round(wind)} km/h)`);
  }
  if (gust !== null && gust >= SCORING.gustMinKmh) {
    add(SCORING.gustPoints, `Strong gusts (${Math.round(gust)} km/h)`);
  }
  if (feels !== null) {
    const t = feelsLikePenalty(feels);
    if (t) add(t.points, t.text);
  }
  if (dayFlags.length > 0) {
    const darkShare = dayFlags.filter((isDay) => !isDay).length / dayFlags.length;
    if (darkShare >= 0.5) add(SCORING.darkMostlyPoints, 'Dark by this time');
    else if (darkShare > 0) add(SCORING.darkPartlyPoints, 'Sunset during this slot');
  }
  if (
    codes.some((c) => c === 45 || c === 48) ||
    (visibility !== null && visibility < SCORING.fogVisibilityMetres)
  ) {
    add(SCORING.fogPoints, 'Fog or poor visibility');
  }
  add(tier(priorMm, SCORING.recentRainMm), 'Wet ground from recent rain or snow');

  const severe = severeText(codes);
  let score = 100 - penalties.reduce((s, p) => s + p.points, 0);
  if (severe) score = Math.min(score, SCORING.severeCap);
  score = Math.max(0, Math.min(100, Math.round(score)));

  // Plain-English reason: the two biggest problems, or a short "all clear".
  const ordered = [...penalties].sort((a, b) => b.points - a.points).map((p) => p.text);
  if (severe) ordered.unshift(severe);

  let reason: string;
  if (ordered.length > 0) {
    const [first, second] = ordered;
    reason = second ? `${first}, ${lowerFirst(second)}` : first;
  } else if (chance === null && precipList.length === 0) {
    reason = 'Limited forecast data';
  } else {
    const t = temp === null ? '' : ` and ${Math.round(temp)}°C`;
    reason = `Dry${t}, ${wind !== null && wind >= 20 ? 'a light breeze' : 'light wind'}`;
  }

  return { score, label: labelFor(score), reason };
}
