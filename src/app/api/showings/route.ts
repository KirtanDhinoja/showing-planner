import type { CityId } from '../../../lib/config';
import { loadForecast } from '../../../lib/forecast-cache';
import { handle, ok, readJson } from '../../../lib/http';
import { indexHours, scoreSlot } from '../../../lib/scoring';
import {
  buildShowingView, buildShowingViews, parseCreateShowing,
} from '../../../lib/showings';
import { insertShowing, listUpcomingRows } from '../../../lib/showings-repo';
import { torontoNow } from '../../../lib/toronto-time';

// GET /api/showings: upcoming saved showings with the current forecast for each
export const GET = handle(async () => {
  const now = torontoNow();
  const rows = await listUpcomingRows(now.date);

  // One (cached) forecast per city, fetched in parallel. A city whose weather
  // cannot be loaded does not break the list; its showings just show no forecast.
  const cities = [...new Set(rows.map((r) => r.city))];
  const results = await Promise.allSettled(cities.map((c) => loadForecast(c)));

  const forecasts = new Map<CityId, Awaited<ReturnType<typeof loadForecast>>>();
  results.forEach((res, i) => {
    if (res.status === 'fulfilled') forecasts.set(cities[i], res.value);
  });

  const showings = buildShowingViews(rows, forecasts, now);

  return ok({
    showings,
    weatherIssue: showings.some((showing) => showing.weatherState !== 'fresh'),
  });
});

// POST /api/showings: save a planned showing
export const POST = handle(async (req) => {
  const now = torontoNow();
  const input = parseCreateShowing(await readJson(req), now);

  // Best effort: remember how the forecast looked when this was booked, so we
  // can flag it later if it gets worse. The showing is saved even if the weather
  // service is down.
  let weather: Awaited<ReturnType<typeof loadForecast>> | null = null;
  try {
    weather = await loadForecast(input.city);
  } catch {
    // weather unavailable: save without a snapshot
  }
  const snapshot = weather
    ? scoreSlot(indexHours(weather.forecast.hours), input.date, input.slotStart)
    : null;

  const row = await insertShowing({
    ...input,
    bookedScore: snapshot?.score ?? null,
    bookedSummary: snapshot?.reason ?? null,
  });
  return ok(buildShowingView(row, weather), 201);
});
