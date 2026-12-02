import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  FRESH_MS,
  STALE_MAX_MS,
  getForecast,
  type CacheRow,
  type CacheStore,
} from '../../src/lib/forecast-cache';
import { WeatherUnavailableError, type Forecast } from '../../src/lib/open-meteo';

const NOW = new Date('2026-12-03T15:00:00Z');
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const cachedForecast: Forecast = { city: 'toronto', hours: [] };
const freshForecast: Forecast = { city: 'toronto', hours: [] };

const rowAgedBy = (ms: number): CacheRow => ({
  forecast: cachedForecast,
  fetchedAt: new Date(NOW.getTime() - ms),
});

const makeStore = (row: CacheRow | null) =>
  ({
    read: vi.fn(async () => row),
    write: vi.fn(async () => undefined),
  }) satisfies CacheStore;

const okFetcher = () => vi.fn(async () => freshForecast);
const failingFetcher = () =>
  vi.fn(async (): Promise<Forecast> => {
    throw new WeatherUnavailableError('down');
  });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {}); // keep test output quiet
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('getForecast: cache hits', () => {
  it('serves a fresh cached forecast without calling Open-Meteo', async () => {
    const store = makeStore(rowAgedBy(30 * MINUTE));
    const fetcher = okFetcher();
    const r = await getForecast('toronto', { store, fetcher, now: () => NOW });

    expect(fetcher).not.toHaveBeenCalled();
    expect(store.write).not.toHaveBeenCalled();
    expect(r.forecast).toBe(cachedForecast);
    expect(r.stale).toBe(false);
  });

  it('still uses the cache one millisecond before it expires', async () => {
    const store = makeStore(rowAgedBy(FRESH_MS - 1));
    const fetcher = okFetcher();
    await getForecast('toronto', { store, fetcher, now: () => NOW });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('does not treat a future fetched_at timestamp as fresh or stale', async () => {
    const store = makeStore({
      forecast: cachedForecast,
      fetchedAt: new Date(NOW.getTime() + MINUTE),
    });
    const fetcher = okFetcher();
    const r = await getForecast('toronto', { store, fetcher, now: () => NOW });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(r.forecast).toBe(freshForecast);
    expect(r.stale).toBe(false);
  });
});

describe('getForecast: cache misses', () => {
  it('fetches and saves when there is no cached forecast', async () => {
    const store = makeStore(null);
    const fetcher = okFetcher();
    const r = await getForecast('toronto', { store, fetcher, now: () => NOW });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(store.write).toHaveBeenCalledWith('toronto', freshForecast, NOW);
    expect(r.forecast).toBe(freshForecast);
    expect(r.fetchedAt).toEqual(NOW);
    expect(r.stale).toBe(false);
  });

  it('refetches once the cache is exactly one hour old', async () => {
    const store = makeStore(rowAgedBy(FRESH_MS));
    const fetcher = okFetcher();
    const r = await getForecast('toronto', { store, fetcher, now: () => NOW });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(store.write).toHaveBeenCalledTimes(1);
    expect(r.forecast).toBe(freshForecast);
  });
});

describe('getForecast: when Open-Meteo is down', () => {
  it('serves an older copy and flags it as stale', async () => {
    const store = makeStore(rowAgedBy(3 * HOUR));
    const r = await getForecast('toronto', { store, fetcher: failingFetcher(), now: () => NOW });

    expect(r.stale).toBe(true);
    expect(r.forecast).toBe(cachedForecast);
    expect(r.fetchedAt).toEqual(new Date(NOW.getTime() - 3 * HOUR));
    expect(store.write).not.toHaveBeenCalled();
  });

  it('refuses a copy older than 24 hours', async () => {
    const store = makeStore(rowAgedBy(STALE_MAX_MS + MINUTE));
    await expect(
      getForecast('toronto', { store, fetcher: failingFetcher(), now: () => NOW }),
    ).rejects.toThrow(WeatherUnavailableError);
  });

  it('throws a clear error when there is nothing cached at all', async () => {
    const store = makeStore(null);
    await expect(
      getForecast('toronto', { store, fetcher: failingFetcher(), now: () => NOW }),
    ).rejects.toThrow(WeatherUnavailableError);
  });
});

describe('getForecast: when the database misbehaves', () => {
  it('still returns a fresh forecast if reading the cache fails', async () => {
    const store = {
      read: vi.fn(async (): Promise<CacheRow | null> => {
        throw new Error('db down');
      }),
      write: vi.fn(async () => undefined),
    } satisfies CacheStore;
    const r = await getForecast('toronto', { store, fetcher: okFetcher(), now: () => NOW });
    expect(r.forecast).toBe(freshForecast);
  });

  it('still returns the fresh forecast if saving it fails', async () => {
    const store = {
      read: vi.fn(async () => null),
      write: vi.fn(async () => {
        throw new Error('db down');
      }),
    } satisfies CacheStore;
    const r = await getForecast('toronto', { store, fetcher: okFetcher(), now: () => NOW });
    expect(r.forecast).toBe(freshForecast);
    expect(r.stale).toBe(false);
  });

  it('fails clearly when both the cache read and Open-Meteo fail', async () => {
    const store = {
      read: vi.fn(async (): Promise<CacheRow | null> => {
        throw new Error('db down');
      }),
      write: vi.fn(async () => undefined),
    } satisfies CacheStore;
    await expect(
      getForecast('toronto', { store, fetcher: failingFetcher(), now: () => NOW }),
    ).rejects.toThrow(WeatherUnavailableError);
  });
});
