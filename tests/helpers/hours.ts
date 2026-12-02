import type { HourData } from '../../src/lib/open-meteo';

// A perfect, dry, mild day by default. `base` changes every hour,
// and `per` changes individual dates or hours.
export function makeHours(
  dates: string[],
  base: Partial<HourData> = {},
  per: (date: string, hour: number) => Partial<HourData> = () => ({}),
): HourData[] {
  return dates.flatMap((date) =>
    Array.from({ length: 24 }, (_, hour): HourData => ({
      time: `${date}T${String(hour).padStart(2, '0')}:00`,
      temp: 15,
      feelsLike: 15,
      precipProb: 0,
      precip: 0,
      snowfall: 0,
      weatherCode: 1,
      wind: 8,
      gusts: 15,
      visibility: 20000,
      isDay: hour >= 7 && hour < 19,
      ...base,
      ...per(date, hour),
    })),
  );
}