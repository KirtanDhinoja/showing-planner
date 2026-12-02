import { describe, it, expect } from 'vitest';
import type { Forecast, HourData } from '../../src/lib/open-meteo';
import { buildRecommendation } from '../../src/lib/recommend';
import { addDays } from '../../src/lib/toronto-time';
import { makeHours } from '../helpers/hours';

const NOW = { date: '2026-12-03', hour: 9 };
// Yesterday plus nine days, so there is always enough data.
const DATES = Array.from({ length: 9 }, (_, i) => addDays('2026-12-02', i));

type Per = (date: string, hour: number) => Partial<HourData>;
const forecast = (base: Partial<HourData> = {}, per?: Per): Forecast => ({
  city: 'toronto',
  hours: makeHours(DATES, base, per),
});

describe('buildRecommendation: the week', () => {
  it('covers 7 days starting today in Toronto', () => {
    const r = buildRecommendation(forecast(), NOW);
    expect(r.days.map((d) => d.date)).toEqual([
      '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
      '2026-12-07', '2026-12-08', '2026-12-09',
    ]);
    expect(r.days[0].isToday).toBe(true);
    expect(r.days[1].isToday).toBe(false);
  });

  it('offers all four slots on a morning', () => {
    const r = buildRecommendation(forecast(), NOW);
    expect(r.days[0].slots.map((s) => s.slotStart)).toEqual([10, 12, 14, 16]);
  });

  it('drops slots that have already started today', () => {
    const r = buildRecommendation(forecast(), { date: '2026-12-03', hour: 12 });
    expect(r.days[0].slots.map((s) => s.slotStart)).toEqual([14, 16]);
    expect(r.days[1].slots).toHaveLength(4);
  });

  it('has no slots left late in the evening', () => {
    const r = buildRecommendation(forecast(), { date: '2026-12-03', hour: 17 });
    expect(r.days[0].slots).toEqual([]);
    expect(r.days[0].best).toBeNull();
    expect(r.rankedSlots.every((s) => s.date !== '2026-12-03')).toBe(true);
  });
});

describe('buildRecommendation: ranking', () => {
  const rainyExcept = (goodDate: string) =>
    forecast({ precipProb: 70, precip: 1.5 }, (date) =>
      date === goodDate ? { precipProb: 0, precip: 0 } : {},
    );

  it('puts the dry day first among rainy ones', () => {
    const r = buildRecommendation(rainyExcept('2026-12-05'), NOW);
    expect(r.rankedSlots[0].date).toBe('2026-12-05');
    expect(r.rankedSlots[0].score).toBe(100);
    expect(r.rankedDays[0].date).toBe('2026-12-05');
  });

  it('orders every slot from best to worst', () => {
    const r = buildRecommendation(rainyExcept('2026-12-05'), NOW);
    const scores = r.rankedSlots.map((s) => s.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it('breaks ties by choosing the earliest date and slot', () => {
    const r = buildRecommendation(forecast(), NOW);
    expect(r.rankedSlots[0]).toMatchObject({ date: '2026-12-03', slotStart: 10 });
    expect(r.rankedDays[0].date).toBe('2026-12-03');
  });

  it("picks the day's highest-scoring slot as its best", () => {
    const r = buildRecommendation(
      forecast({}, (date, hour) => (date === '2026-12-04' && hour >= 16 ? { wind: 60 } : {})),
      NOW,
    );
    const day = r.days[1];
    expect(day.best?.slotStart).toBe(10);
    expect(day.slots[3].score ?? 100).toBeLessThan(day.best?.score ?? 0);
  });
});

describe('buildRecommendation: missing data', () => {
  it('marks days without data as unavailable instead of crashing', () => {
    // Only yesterday and today are in the forecast, like an old cached copy.
    const old: Forecast = { city: 'toronto', hours: makeHours(DATES.slice(0, 2)) };
    const r = buildRecommendation(old, NOW);
    expect(r.days[1].slots.every((s) => s.score === null)).toBe(true);
    expect(r.days[1].best).toBeNull();
    expect(r.days[6].best).toBeNull();
    expect(r.rankedSlots.every((s) => s.date === '2026-12-03')).toBe(true);
  });

  it('handles an empty forecast', () => {
    const r = buildRecommendation({ city: 'toronto', hours: [] }, NOW);
    expect(r.days).toHaveLength(7);
    expect(r.rankedSlots).toEqual([]);
    expect(r.rankedDays).toEqual([]);
    expect(r.days[1].slots[0].reason).toBe('Forecast not available for this time');
  });
});

describe('buildRecommendation: day summary', () => {
  it('summarises 10 AM to 6 PM', () => {
    const r = buildRecommendation(
      forecast({}, (date, hour) => (date === '2026-12-04' ? { temp: hour, precipProb: hour } : {})),
      NOW,
    );
    expect(r.days[1].summary).toMatchObject({
      tempHigh: 18,
      tempLow: 10,
      maxRainChance: 18,
      precipMm: 0,
    });
  });
});