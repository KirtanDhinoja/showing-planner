import { describe, it, expect } from 'vitest';
import { parseForecast, WeatherUnavailableError } from '../../src/lib/open-meteo';

const raw = () => ({
  hourly: {
    time: ['2026-12-03T10:00', '2026-12-03T11:00'],
    temperature_2m: [1.5, 2.0],
    apparent_temperature: [-3, -2.5],
    precipitation_probability: [10, null],
    precipitation: [0, 0.4],
    snowfall: [0, 0.3],
    weather_code: [3, 71],
    wind_speed_10m: [12, 18],
    wind_gusts_10m: [25, 30],
    visibility: [24000, 8000],
    is_day: [1, 0],
  },
});

describe('parseForecast', () => {
  it('maps the response into one object per hour', () => {
    const f = parseForecast(raw(), 'toronto');
    expect(f.city).toBe('toronto');
    expect(f.hours).toHaveLength(2);
    expect(f.hours[0]).toEqual({
      time: '2026-12-03T10:00',
      temp: 1.5,
      feelsLike: -3,
      precipProb: 10,
      precip: 0,
      snowfall: 0,
      weatherCode: 3,
      wind: 12,
      gusts: 25,
      visibility: 24000,
      isDay: true,
    });
  });

  it('keeps null values instead of turning them into 0', () => {
    expect(parseForecast(raw(), 'toronto').hours[1].precipProb).toBeNull();
  });

  it('converts is_day 1/0 into true/false', () => {
    const f = parseForecast(raw(), 'toronto');
    expect(f.hours[0].isDay).toBe(true);
    expect(f.hours[1].isDay).toBe(false);
  });

  it('rejects invalid is_day values', () => {
    const bad = raw();
    bad.hourly.is_day[0] = 2;
    expect(() => parseForecast(bad, 'toronto')).toThrow(WeatherUnavailableError);
  });

  it.each([null, 'oops', 42, {}, { hourly: {} }])('rejects a malformed response (%j)', (bad) => {
    expect(() => parseForecast(bad, 'toronto')).toThrow(WeatherUnavailableError);
  });

  it('rejects arrays of different lengths', () => {
    const bad = raw();
    bad.hourly.wind_speed_10m = [12];
    expect(() => parseForecast(bad, 'toronto')).toThrow(WeatherUnavailableError);
  });

  it('rejects an empty forecast', () => {
    const bad = raw();
       bad.hourly = Object.fromEntries(Object.keys(bad.hourly).map((k) => [k, []])) as unknown as typeof bad.hourly;
    expect(() => parseForecast(bad, 'toronto')).toThrow(WeatherUnavailableError);
  });

  it('rejects text where a number is expected', () => {
    const bad = raw() as unknown as { hourly: { precipitation: unknown[] } };
    bad.hourly.precipitation = ['wet', 0];
    expect(() => parseForecast(bad, 'toronto')).toThrow(WeatherUnavailableError);
  });
});
