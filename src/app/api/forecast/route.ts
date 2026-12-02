import { CITIES, CITY_IDS, isCityId } from '../../../lib/config';
import { badRequest, handle, ok } from '../../../lib/http';
import { loadForecast } from '../../../lib/forecast-cache';
import { buildRecommendation } from '../../../lib/recommend';

// GET /api/forecast?city=toronto
export const GET = handle(async (req) => {
  const city = (new URL(req.url).searchParams.get('city') ?? '').trim().toLowerCase();
  if (!isCityId(city)) {
    throw badRequest('Unknown city', [
      { field: 'city', message: `choose one of: ${CITY_IDS.join(', ')}` },
    ]);
  }

  const { forecast, fetchedAt, stale } = await loadForecast(city);
  return ok({
    city,
    cityName: CITIES[city].name,
    fetchedAt: fetchedAt.toISOString(),
    stale, // true = Open-Meteo is unreachable and this is an older saved copy
    ...buildRecommendation(forecast),
  });
});