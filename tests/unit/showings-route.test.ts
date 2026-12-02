import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CityId } from '../../src/lib/config';
import type { Forecast } from '../../src/lib/open-meteo';
import type { ShowingRow } from '../../src/lib/showings';
import { makeHours } from '../helpers/hours';

const mocks = vi.hoisted(() => ({
  loadForecast: vi.fn(),
  insertShowing: vi.fn(),
  listUpcomingRows: vi.fn(),
}));

vi.mock('../../src/lib/forecast-cache', () => ({ loadForecast: mocks.loadForecast }));
vi.mock('../../src/lib/showings-repo', () => ({
  insertShowing: mocks.insertShowing,
  listUpcomingRows: mocks.listUpcomingRows,
}));
vi.mock('../../src/lib/toronto-time', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/lib/toronto-time')>(),
  torontoNow: () => ({ date: '2026-12-03', hour: 13 }),
}));

import { GET, POST } from '../../src/app/api/showings/route';

const fetchedAt = new Date('2026-12-03T14:00:00.000Z');
const forecastFor = (city: CityId): Forecast => ({
  city,
  hours: makeHours([
    '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05',
    '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09',
  ]),
});

const row = (overrides: Partial<ShowingRow> = {}): ShowingRow => ({
  id: 'showing-id',
  city: 'toronto',
  address: '12 Queen St W',
  agent_name: 'Priya',
  showing_date: '2026-12-05',
  slot_start: 12,
  booked_score: 90,
  booked_summary: 'Dry and mild',
  ...overrides,
});

const json = (body: unknown) => new Request('http://localhost/api/showings', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('/api/showings weather freshness', () => {
  it('returns per-showing fresh, stale, and unavailable weather states', async () => {
    const rows = [
      row({ id: 'fresh', city: 'toronto' }),
      row({ id: 'stale', city: 'brampton' }),
      row({ id: 'unavailable', city: 'vaughan' }),
    ];
    mocks.listUpcomingRows.mockResolvedValue(rows);
    mocks.loadForecast.mockImplementation((city: CityId) => {
      if (city === 'toronto') {
        return Promise.resolve({ forecast: forecastFor(city), fetchedAt, stale: false });
      }
      if (city === 'brampton') {
        return Promise.resolve({ forecast: forecastFor(city), fetchedAt, stale: true });
      }
      return Promise.reject(new Error('weather unavailable'));
    });

    const response = await GET(new Request('http://localhost/api/showings'));
    const body = await response.json();

    expect(body.data.showings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'fresh', weatherState: 'fresh', weatherFetchedAt: fetchedAt.toISOString() }),
      expect.objectContaining({ id: 'stale', weatherState: 'stale', weatherFetchedAt: fetchedAt.toISOString() }),
      expect.objectContaining({ id: 'unavailable', weatherState: 'unavailable', weatherFetchedAt: null }),
    ]));
    expect(body.data.weatherIssue).toBe(true);
  });

  it('keeps upcoming showings after many ended slots are filtered', async () => {
    const ended = Array.from({ length: 205 }, (_, i) => row({
      id: `ended-${i}`,
      showing_date: '2026-12-03',
      slot_start: 10,
    }));
    mocks.listUpcomingRows.mockResolvedValue([...ended, row({ id: 'upcoming', showing_date: '2026-12-04' })]);
    mocks.loadForecast.mockResolvedValue({ forecast: forecastFor('toronto'), fetchedAt, stale: false });

    const response = await GET(new Request('http://localhost/api/showings'));
    const body = await response.json();

    expect(body.data.showings).toHaveLength(1);
    expect(body.data.showings[0].id).toBe('upcoming');
  });
});

describe('POST /api/showings weather freshness', () => {
  const input = {
    city: 'toronto',
    address: '12 Queen St W',
    agentName: 'Priya',
    date: '2026-12-05',
    slotStart: 12,
  };

  it('saves with stale weather and returns its timestamp', async () => {
    mocks.loadForecast.mockResolvedValue({ forecast: forecastFor('toronto'), fetchedAt, stale: true });
    mocks.insertShowing.mockImplementation(async (data) => row({
      booked_score: data.bookedScore,
      booked_summary: data.bookedSummary,
    }));

    const response = await POST(json(input));
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.data.weatherState).toBe('stale');
    expect(body.data.weatherFetchedAt).toBe(fetchedAt.toISOString());
    expect(mocks.insertShowing.mock.calls[0][0].bookedScore).not.toBeNull();
  });

  it('saves without weather and stores a null booking snapshot', async () => {
    mocks.loadForecast.mockRejectedValue(new Error('weather unavailable'));
    mocks.insertShowing.mockImplementation(async (data) => row({
      booked_score: data.bookedScore,
      booked_summary: data.bookedSummary,
    }));

    const response = await POST(json(input));
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.data.weatherState).toBe('unavailable');
    expect(body.data.weatherFetchedAt).toBeNull();
    expect(body.data.booked.score).toBeNull();
    expect(body.data.warning).toBeNull();
    expect(mocks.insertShowing.mock.calls[0][0]).toMatchObject({
      bookedScore: null,
      bookedSummary: null,
    });
  });
});
