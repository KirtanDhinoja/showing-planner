import { describe, it, expect } from 'vitest';
import type { HourData } from '../../src/lib/open-meteo';
import { indexHours, labelFor, scoreSlot } from '../../src/lib/scoring';
import { makeHours } from '../helpers/hours';

const DATE = '2026-12-04';
const DATES = ['2026-12-03', DATE, '2026-12-05'];

type Per = (date: string, hour: number) => Partial<HourData>;
const score = (start: number, base: Partial<HourData> = {}, per?: Per) =>
  scoreSlot(indexHours(makeHours(DATES, base, per)), DATE, start);

describe('scoreSlot: the good case', () => {
  it('gives a dry, mild, calm slot a perfect score', () => {
    const r = score(12);
    expect(r?.score).toBe(100);
    expect(r?.label).toBe('Great');
    expect(r?.reason).toBe('Dry and 15°C, light wind');
  });

  it.each([8, 26])('does not penalise a feels-like temperature of %i°C', (t) => {
    expect(score(12, { feelsLike: t, temp: t })?.score).toBe(100);
  });
});

describe('scoreSlot: rain and snow', () => {
  it('rates a rainy slot as Poor and says why', () => {
    const r = score(12, { precipProb: 70, precip: 1.5 });
    expect(r?.label).toBe('Poor');
    expect(r?.reason).toContain('70% chance of rain or snow');
  });

  it('scores a small rain chance only slightly lower', () => {
    const r = score(12, { precipProb: 15 });
    expect(r?.score).toBeLessThan(100);
    expect(r?.score).toBeGreaterThan(80);
    expect(r?.reason).toMatch(/small chance of rain or snow \(15%\)/i);
  });

  it('does not count snow twice as rain', () => {
    const r = score(10, {}, (_d, hour) =>
      hour === 11 || hour === 12 ? { snowfall: 1, precip: 1.43, precipProb: 60 } : {},
    );
    expect(r?.reason).toMatch(/snow expected/i);
    expect(r?.reason).not.toMatch(/rain expected/i);
  });

  it('penalises wet ground after rain earlier in the day, even if the slot itself is dry', () => {
    const r = score(10, {}, (_d, hour) => (hour >= 4 && hour <= 9 ? { precip: 1 } : {}));
    expect(r?.score).toBeLessThan(100);
    expect(r?.reason).toBe('Wet ground from recent rain or snow');
  });
});

describe('scoreSlot: severe weather', () => {
  it('caps a thunderstorm slot at Poor even if everything else is perfect', () => {
    const r = score(10, {}, (_d, hour) => (hour === 11 ? { weatherCode: 95 } : {}));
    expect(r?.score).toBeLessThanOrEqual(25);
    expect(r?.label).toBe('Poor');
    expect(r?.reason).toBe('Thunderstorms');
  });

  it('treats freezing rain as severe', () => {
    const r = score(12, { weatherCode: 66 });
    expect(r?.score).toBeLessThanOrEqual(25);
    expect(r?.reason).toMatch(/freezing rain/i);
  });
});

describe('scoreSlot: wind, temperature, daylight and fog', () => {
  it('penalises strong wind', () => {
    const r = score(12, { wind: 50 });
    expect(r?.score).toBeLessThan(100);
    expect(r?.reason).toMatch(/windy/i);
  });

  it('penalises strong gusts', () => {
    const r = score(12, { gusts: 80 });
    expect(r?.score).toBeLessThan(100);
    expect(r?.reason).toMatch(/gusts/i);
  });

  it('penalises very cold weather', () => {
    const r = score(12, { feelsLike: -15, temp: -12 });
    expect(r?.score).toBeLessThan(100);
    expect(r?.reason).toMatch(/very cold/i);
  });

  it('penalises very hot weather', () => {
    const r = score(12, { feelsLike: 35, temp: 33 });
    expect(r?.reason).toMatch(/very hot/i);
  });

  it('penalises a slot that is mostly after sunset', () => {
    const dark: Per = (_d, hour) => (hour >= 17 ? { isDay: false } : {});
    const evening = score(16, {}, dark);
    const noon = score(12, {}, dark);
    expect(evening?.score).toBeLessThan(noon?.score ?? 0);
    expect(evening?.reason).toMatch(/dark/i);
  });

  it('notes sunset happening during the slot', () => {
    const r = score(16, {}, (_d, hour) => (hour === 18 ? { isDay: false } : {}));
    expect(r?.score).toBeLessThan(100);
    expect(r?.reason).toMatch(/sunset/i);
  });

  it('penalises fog', () => {
    const r = score(12, { weatherCode: 45, visibility: 500 });
    expect(r?.reason).toMatch(/fog/i);
  });
});

describe('scoreSlot: missing and extreme data', () => {
  it('returns null when there are no readings for the slot', () => {
    expect(scoreSlot(indexHours([]), DATE, 10)).toBeNull();
  });

  it('returns null when every reading is null', () => {
    const allNull = {
      temp: null, feelsLike: null, precipProb: null, precip: null, snowfall: null,
      weatherCode: null, wind: null, gusts: null, visibility: null, isDay: null,
    };
    expect(score(12, allNull)).toBeNull();
  });

  it.each([
    ['snowfall', { snowfall: 1 }],
    ['gusts', { gusts: 80 }],
    ['visibility', { visibility: 500 }],
    ['weather code', { weatherCode: 95 }],
  ])('recognizes %s-only readings as usable', (_name, value) => {
    const r = score(12, {
      temp: null, feelsLike: null, precipProb: null, precip: null, snowfall: null,
      weatherCode: null, wind: null, gusts: null, visibility: null, isDay: null,
    }, (_date, hour) => (hour === 13 ? value : {}));
    expect(r).not.toBeNull();
  });

  it('returns null when neither hour in the slot has usable data', () => {
    const allNull = {
      temp: null, feelsLike: null, precipProb: null, precip: null, snowfall: null,
      weatherCode: null, wind: null, gusts: null, visibility: null, isDay: null,
    };
    const r = score(12, allNull, (_date, hour) => (hour === 12 || hour === 13 ? allNull : {}));
    expect(r).toBeNull();
  });

  it('still scores when only the rain readings are missing, and says so', () => {
    const r = score(12, { precipProb: null, precip: null });
    expect(r).not.toBeNull();
    expect(r?.reason).toBe('Limited forecast data');
  });

  it('keeps the score between 0 and 100 in the worst possible weather', () => {
    const r = score(12, {
      precipProb: 100, precip: 10, snowfall: 5, wind: 90, gusts: 120,
      feelsLike: -30, temp: -30, isDay: false, weatherCode: 75, visibility: 100,
    });
    expect(r?.score).toBe(0);
    expect(r?.label).toBe('Poor');
    expect(r?.reason).toMatch(/^Heavy snow/);
  });
});

describe('labelFor', () => {
  it.each([
    [100, 'Great'], [80, 'Great'],
    [79, 'Good'], [60, 'Good'],
    [59, 'Fair'], [40, 'Fair'],
    [39, 'Poor'], [0, 'Poor'],
  ])('%i is %s', (value, expected) => {
    expect(labelFor(value)).toBe(expected);
  });
});
