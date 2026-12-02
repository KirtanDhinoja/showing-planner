import { z } from 'zod';
import { CITIES, TIMEZONE, type CityId } from './config';

export class WeatherUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WeatherUnavailableError';
  }
}

export interface HourData {
  time: string; // Toronto local time, e.g. "2026-12-03T14:00"
  temp: number | null; // °C
  feelsLike: number | null; // °C
  precipProb: number | null; // % (chance in the preceding hour)
  precip: number | null; // mm in the preceding hour
  snowfall: number | null; // cm in the preceding hour
  weatherCode: number | null; // WMO code
  wind: number | null; // km/h
  gusts: number | null; // km/h
  visibility: number | null; // metres
  isDay: boolean | null;
}

export interface Forecast {
  city: CityId;
  hours: HourData[]; // yesterday 00:00 through 7 days ahead, one entry per hour
}

const HOURLY = [
  'temperature_2m',
  'apparent_temperature',
  'precipitation_probability',
  'precipitation',
  'snowfall',
  'weather_code',
  'wind_speed_10m',
  'wind_gusts_10m',
  'visibility',
  'is_day',
].join(',');

// Open-Meteo can return null for individual hours, so every value is nullable.
const series = z.array(z.number().nullable());
const daySeries = z.array(z.union([z.literal(0), z.literal(1), z.null()]));

const responseSchema = z.object({
  hourly: z.object({
    time: z.array(z.string()),
    temperature_2m: series,
    apparent_temperature: series,
    precipitation_probability: series,
    precipitation: series,
    snowfall: series,
    weather_code: series,
    wind_speed_10m: series,
    wind_gusts_10m: series,
    visibility: series,
    is_day: daySeries,
  }),
});

// Pure function: raw JSON in, clean typed hours out (or a clear error).
export function parseForecast(raw: unknown, city: CityId): Forecast {
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new WeatherUnavailableError('The weather service sent an unexpected response');
  }

  const h = parsed.data.hourly;
  const n = h.time.length;
  const all = [
    h.temperature_2m, h.apparent_temperature, h.precipitation_probability,
    h.precipitation, h.snowfall, h.weather_code, h.wind_speed_10m,
    h.wind_gusts_10m, h.visibility, h.is_day,
  ];
  if (n === 0 || all.some((a) => a.length !== n)) {
    throw new WeatherUnavailableError('The weather data was incomplete');
  }

  const hours: HourData[] = h.time.map((time, i) => ({
    time,
    temp: h.temperature_2m[i],
    feelsLike: h.apparent_temperature[i],
    precipProb: h.precipitation_probability[i],
    precip: h.precipitation[i],
    snowfall: h.snowfall[i],
    weatherCode: h.weather_code[i],
    wind: h.wind_speed_10m[i],
    gusts: h.wind_gusts_10m[i],
    visibility: h.visibility[i],
    isDay: h.is_day[i] === null ? null : h.is_day[i] === 1,
  }));

  return { city, hours };
}

// OPEN_METEO_BASE_URL is optional. Pointing it at a broken address is an easy
// way to show the failure screens in the video.
const BASE_URL = process.env.OPEN_METEO_BASE_URL ?? 'https://api.open-meteo.com/v1/forecast';

export async function fetchForecast(city: CityId): Promise<Forecast> {
  const { lat, lon } = CITIES[city];
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    hourly: HOURLY,
    timezone: TIMEZONE,
    forecast_days: '7',
    past_days: '1', // yesterday's hours feed the "recent rain" rule
    wind_speed_unit: 'kmh',
  });

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}?${params}`, {
      cache: 'no-store', // we do our own caching, in Supabase
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new WeatherUnavailableError('Could not reach the weather service');
  }
  if (!res.ok) {
    throw new WeatherUnavailableError(`The weather service returned an error (${res.status})`);
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new WeatherUnavailableError('The weather service sent unreadable data');
  }
  return parseForecast(json, city);
}
