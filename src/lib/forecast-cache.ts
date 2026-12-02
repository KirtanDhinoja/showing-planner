import { getSupabase } from './supabase';
import { fetchForecast, WeatherUnavailableError, type Forecast } from './open-meteo';
import type { CityId } from './config';

export const FRESH_MS = 60 * 60 * 1000; // reuse a cached forecast for up to 1 hour
export const STALE_MAX_MS = 24 * 60 * 60 * 1000; // if Open-Meteo is down, serve a copy up to 24 hours old

export interface CacheRow {
  forecast: Forecast;
  fetchedAt: Date;
}

export interface CacheStore {
  read(city: CityId): Promise<CacheRow | null>;
  write(city: CityId, forecast: Forecast, fetchedAt: Date): Promise<void>;
}

export interface ForecastDeps {
  store: CacheStore;
  fetcher: (city: CityId) => Promise<Forecast>;
  now: () => Date;
}

export interface ForecastResult {
  forecast: Forecast;
  fetchedAt: Date;
  stale: boolean; // true = Open-Meteo could not be reached, so this is an older copy
}

// The whole caching decision in one place. The database, the weather API and the
// clock are passed in, so the tests can run it without any network.
export async function getForecast(city: CityId, deps: ForecastDeps): Promise<ForecastResult> {
  const { store, fetcher, now } = deps;

  let cached: CacheRow | null = null;
  try {
    cached = await store.read(city);
  } catch (err) {
    console.error('Cache read failed, continuing without the cache:', err);
  }

  const cacheAge = cached ? now().getTime() - cached.fetchedAt.getTime() : null;
  const validCacheAge =
    cacheAge !== null && Number.isFinite(cacheAge) && cacheAge >= 0 ? cacheAge : null;

  // 1. Fresh enough: no call to Open-Meteo at all.
  if (cached && validCacheAge !== null && validCacheAge < FRESH_MS) {
    return { forecast: cached.forecast, fetchedAt: cached.fetchedAt, stale: false };
  }

  // 2. Missing or old: ask Open-Meteo, then save the answer for the next visitor.
  try {
    const forecast = await fetcher(city);
    const fetchedAt = now();
    try {
      await store.write(city, forecast, fetchedAt);
    } catch (err) {
      console.error('Cache write failed (serving the fresh data anyway):', err);
    }
    return { forecast, fetchedAt, stale: false };
  } catch (err) {
    console.error('Open-Meteo request failed:', err);

    // 3. Open-Meteo is down: an older copy beats an error page.
    if (cached && validCacheAge !== null && validCacheAge < STALE_MAX_MS) {
      return { forecast: cached.forecast, fetchedAt: cached.fetchedAt, stale: true };
    }
    // 4. Nothing usable: a clear error the screen can show.
    throw new WeatherUnavailableError('The weather forecast is unavailable right now');
  }
}

// The real store, backed by the weather_cache table in Supabase.
export const supabaseStore: CacheStore = {
  async read(city) {
    const { data, error } = await getSupabase()
      .from('weather_cache')
      .select('payload, fetched_at')
      .eq('city', city)
      .maybeSingle();
    if (error) throw new Error(`Cache read failed: ${error.message}`);
    if (!data) return null;

    const payload = data.payload as Forecast | null;
    if (!payload || !Array.isArray(payload.hours)) return null; // unreadable row: treat as a miss
    return { forecast: payload, fetchedAt: new Date(data.fetched_at) };
  },

  async write(city, forecast, fetchedAt) {
    const { error } = await getSupabase()
      .from('weather_cache')
      .upsert(
        { city, payload: forecast, fetched_at: fetchedAt.toISOString() },
        { onConflict: 'city' },
      );
    if (error) throw new Error(`Cache write failed: ${error.message}`);
  },
};

// What the API routes will call.
export const loadForecast = (city: CityId) =>
  getForecast(city, { store: supabaseStore, fetcher: fetchForecast, now: () => new Date() });
