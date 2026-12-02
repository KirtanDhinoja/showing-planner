import { describe, it, expect } from 'vitest';
import type { Forecast } from '../../src/lib/open-meteo';
import { labelFor, type SlotScore } from '../../src/lib/scoring';
import {
  buildShowingView, buildShowingViews, evaluateShowing, parseCreateShowing,
  type ShowingRow,
} from '../../src/lib/showings';
import { makeHours } from '../helpers/hours';
import type { ApiError } from '../../src/lib/http';

const NOW = { date: '2026-12-03', hour: 9 };
const valid = {
  city: 'toronto',
  address: '12 Queen St W',
  agentName: 'Priya Sharma',
  date: '2026-12-05',
  slotStart: 12,
};

function failure(fn: () => unknown): ApiError {
  try {
    fn();
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('expected the call to throw');
}
const fieldsOf = (e: ApiError) => (e.details as { field: string }[]).map((d) => d.field);

describe('parseCreateShowing', () => {
  it('accepts a valid showing', () => {
    expect(parseCreateShowing(valid, NOW)).toEqual(valid);
  });

  it('trims text and lowercases the city', () => {
    const out = parseCreateShowing(
      { ...valid, city: ' Toronto ', address: '  12 Queen St W  ', agentName: ' Priya ' },
      NOW,
    );
    expect(out).toMatchObject({ city: 'toronto', address: '12 Queen St W', agentName: 'Priya' });
  });

  it('accepts a later slot today', () => {
    expect(parseCreateShowing({ ...valid, date: '2026-12-03', slotStart: 10 }, NOW).slotStart).toBe(10);
  });

  it('accepts the last day of the 7-day window and rejects the day after', () => {
    expect(parseCreateShowing({ ...valid, date: '2026-12-09' }, NOW).date).toBe('2026-12-09');
    expect(failure(() => parseCreateShowing({ ...valid, date: '2026-12-10' }, NOW)).status).toBe(400);
  });

  it('rejects a slot that has already started today', () => {
    expect(failure(() => parseCreateShowing({ ...valid, date: '2026-12-03', slotStart: 10 }, { date: '2026-12-03', hour: 11 })).status).toBe(400);
  });

  it('rejects a date in the past', () => {
    expect(failure(() => parseCreateShowing({ ...valid, date: '2026-12-02' }, NOW)).status).toBe(400);
  });

  it.each([
    ['city', { city: 'atlantis' }],
    ['address', { address: 'ab' }],
    ['agentName', { agentName: '   ' }],
    ['date', { date: '12/05/2026' }],
    ['date', { date: '2026-02-30' }],
    ['slotStart', { slotStart: 11 }],
    ['slotStart', { slotStart: '12' }],
  ])('rejects a bad %s', (field, override) => {
    const e = failure(() => parseCreateShowing({ ...valid, ...override }, NOW));
    expect(e.status).toBe(400);
    expect(fieldsOf(e)).toContain(field);
  });

  it('rejects unknown fields', () => {
    expect(fieldsOf(failure(() => parseCreateShowing({ ...valid, bookedScore: 100 }, NOW)))).toContain('bookedScore');
  });

  it('reports every failing field at once', () => {
    const e = failure(() => parseCreateShowing({ city: 'x', slotStart: 1 }, NOW));
    expect(fieldsOf(e)).toEqual(expect.arrayContaining(['city', 'address', 'agentName', 'date', 'slotStart']));
  });
});

describe('evaluateShowing', () => {
  const cur = (score: number): SlotScore => ({ score, label: labelFor(score), reason: 'R' });

  it('does not flag a forecast that is about the same', () => {
    expect(evaluateShowing(80, cur(78))).toBeNull();
  });

  it('does not flag an improvement', () => {
    expect(evaluateShowing(50, cur(90))).toBeNull();
  });

  it('flags a forecast that turned poor since booking', () => {
    const w = evaluateShowing(72, cur(31));
    expect(w?.level).toBe('bad');
    expect(w?.message).toContain('turned poor');
    expect(w?.message).toContain('Good');
    expect(w?.message).toContain('72');
  });

  it('flags a showing that was already poor, without saying it turned', () => {
    const w = evaluateShowing(30, cur(20));
    expect(w?.level).toBe('bad');
    expect(w?.message).toBe('Poor forecast: R');
  });

  it('warns when the score dropped by 25 points or more but is not poor', () => {
    const w = evaluateShowing(95, cur(65));
    expect(w?.level).toBe('worse');
    expect(w?.message).toContain('worsened');
  });

  it('does not warn for a 24-point drop, but does for 25', () => {
    expect(evaluateShowing(90, cur(66))).toBeNull();
    expect(evaluateShowing(90, cur(65))?.level).toBe('worse');
  });

  it('cannot judge without a current forecast', () => {
    expect(evaluateShowing(80, null)).toBeNull();
  });

  it('handles showings saved without a booking-time score', () => {
    expect(evaluateShowing(null, cur(90))).toBeNull();
    expect(evaluateShowing(null, cur(20))?.message).toBe('Poor forecast: R');
  });
});

describe('buildShowingViews', () => {
  const row = (over: Partial<ShowingRow>): ShowingRow => ({
    id: 'id',
    city: 'toronto',
    address: '12 Queen St W',
    agent_name: 'Priya',
    showing_date: '2026-12-05',
    slot_start: 14,
    booked_score: 90,
    booked_summary: 'Dry and 15°C, light wind',
    ...over,
  });

  const stormOnThe5th: Forecast = {
    city: 'toronto',
    hours: makeHours(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'], {}, (d, h) =>
      d === '2026-12-05' && h === 15 ? { weatherCode: 95 } : {},
    ),
  };
  const forecasts = new Map([['toronto' as const, {
    forecast: stormOnThe5th,
    fetchedAt: new Date('2026-12-03T15:00:00Z'),
    stale: false,
  }]]);
  const now = { date: '2026-12-03', hour: 13 };

  it('keeps only upcoming showings, including one in progress', () => {
    const views = buildShowingViews(
      [
        row({ id: 'past', showing_date: '2026-12-02' }),
        row({ id: 'ended', showing_date: '2026-12-03', slot_start: 10 }),
        row({ id: 'in-progress', showing_date: '2026-12-03', slot_start: 12 }),
        row({ id: 'later', showing_date: '2026-12-05', slot_start: 14 }),
      ],
      forecasts,
      now,
    );
    expect(views.map((v) => v.id)).toEqual(['in-progress', 'later']);
  });

  it('flags a showing whose forecast has turned bad', () => {
    const [v] = buildShowingViews([row({})], forecasts, now);
    expect(v.current?.label).toBe('Poor');
    expect(v.warning?.level).toBe('bad');
    expect(v.warning?.message).toContain('Thunderstorms');
  });

  it('does not flag a calm day', () => {
    const [v] = buildShowingViews([row({ showing_date: '2026-12-04' })], forecasts, now);
    expect(v.warning).toBeNull();
  });

  it('still lists a showing when its city has no forecast', () => {
    const [v] = buildShowingViews([row({})], new Map(), now);
    expect(v.current).toBeNull();
    expect(v.warning).toBeNull();
    expect(v.weatherState).toBe('unavailable');
    expect(v.weatherFetchedAt).toBeNull();
    expect(v.cityName).toBe('Toronto');
  });

  it('formats the labels the screen needs', () => {
    const v = buildShowingView(row({ showing_date: '2026-12-05', slot_start: 14 }), null);
    expect(v.slotLabel).toBe('2 – 4 PM');
    expect(v.dayLabel).toBe('Sat, Dec 5');
    expect(v.agentName).toBe('Priya');
  });
});
