# Showing Day Planner

A weather-aware planner for real estate showings in the Greater Toronto Area. It uses hourly forecasts from Open-Meteo, ranks two-hour showing slots, and stores forecasts and saved showings in Supabase.

## Run locally

1. Install dependencies with `npm install`.
2. Create `.env.local` with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from your Supabase project. Keep the service-role key server-side and out of browser code.
3. Apply [`supabase/migrations/20261202000000_create_planner.sql`](supabase/migrations/20261202000000_create_planner.sql) in the Supabase SQL Editor.
4. Start the app with `npm run dev`.

Open `http://localhost:3000` to use the planner. Open-Meteo is free and does not require a key. `OPEN_METEO_BASE_URL` is optional and can point to a test endpoint.

## Using the planner

Choose a GTA city to load its forecast, then select a day and showing slot. A recommendation's Plan button selects that date and time, scrolls to the form, and highlights the selection. Add the address and agent name to save it. Upcoming showings display their current slot forecast, booking-time score, warning, and weather freshness. The layout adapts to phone and desktop screens; all six cities use the same Toronto/Eastern time zone.

## API

- `GET /api/forecast?city=toronto` returns the seven-day forecast summaries and ranked days and slots. A successful response includes `fetchedAt` and `stale`.
- `GET /api/showings` returns upcoming saved showings. Each item includes its booking-time score, current slot forecast, warning, `weatherState` (`fresh`, `stale`, or `unavailable`), and `weatherFetchedAt` (ISO timestamp or `null`).
- `POST /api/showings` accepts JSON with `city`, `address`, `agentName`, `date` (`YYYY-MM-DD` in Toronto time), and `slotStart` (`10`, `12`, `14`, or `16`). It returns the saved showing; weather failure does not block saving.

Success responses use a `{ "data": ... }` envelope. Errors use `{ "error": { "code", "message", "details?" } }`; invalid input returns `400`, duplicate bookings return `409`, and unavailable forecasts return `503` where weather is required.

## Forecast cache and recommendations

Forecasts are cached in Supabase, with one cache row per city. When a request finds a cache entry less than **1 hour old**, the app serves it without calling Open-Meteo. If the entry is missing or at least 1 hour old, the app requests a fresh forecast and updates the cache. If Open-Meteo cannot be reached, the app can serve the cached forecast as stale while it is less than **24 hours old**. With no usable cache, the forecast is unavailable. Each saved showing reports the weather state and timestamp used. A booking saved without usable weather has no booking-time score, so a later comparison will not falsely claim that the forecast turned bad.

Each two-hour slot starts at 100 points. The scorer subtracts penalties for rain probability and amount, snowfall, wind and gusts, uncomfortable feels-like temperatures, darkness, fog or low visibility, and recent precipitation that may leave the ground wet. Penalties increase at defined weather thresholds; for example, a higher chance of rain or stronger wind costs more points. Thunderstorms, freezing precipitation, heavy snow, and heavy rain cap the score at 25, even if other conditions are favorable. Scores are clamped to 0-100 and labeled **Great** (80-100), **Good** (60-79), **Fair** (40-59), or **Poor** (0-39). A slot needs at least one usable hourly weather reading in its two-hour period; otherwise it is left unrated. Daily rankings use each day's best available slot, with ties favoring the earlier date; ranked slots break ties by date and then start time. These scores are planning guidance, not a guarantee of conditions at the property.

Dates and showing times use `America/Toronto`, including daylight-saving changes, so agents see local Toronto dates and times regardless of the server timezone. Forecasts use approximate city-center coordinates for Brampton, Mississauga, Toronto, Vaughan, Oakville, and Milton. A property's actual conditions may differ from its city's center. The app does not use property-level coordinates, and it does not require user accounts; its API is intended for this assessment deployment rather than a large public service. With more time, I would add property-level geocoding, browser-based end-to-end tests across screen sizes, and protections such as rate limiting before broader public use.

## Tests

Run `npm test`. The unit suite covers Toronto time handling, Open-Meteo response validation, scoring and ranking, cache freshness and fallback, showing validation and warnings, and API route responses for weather freshness. It does not automate visual browser interactions, so use the manual checklist below too.

### Manual UI checklist

- Try all six cities; confirm the forecast and selected-city local-time label update.
- Open the city, date, and time menus on desktop and a phone-sized screen. Select a day, then try a slot card and a Plan recommendation; confirm the form shows the selected day and time.
- Save a valid showing and confirm it appears in Upcoming showings with current weather and its booking-time score.
- Submit invalid details and a duplicate booking; confirm the form explains the errors.
- With a stale cache or unavailable weather, confirm the status is clear and saving still works when weather is unavailable.


## AI tools used / what AI got wrong

I used Claude to plan the architecture and scoring rules and to draft most of the code and tests[, and (name your other tool) for the interface]. I treated all of it as a draft: I ran `npm test`, `npm run build` and `npx tsc --noEmit` myself and reviewed what came out. Several things were wrong and I caught them. Some AI-written test code passed in Vitest but failed the TypeScript check, because Vitest does not type-check: a type cast in the Open-Meteo test was rejected (TS2352), and the ranked-slot list was typed as possibly having a null score (TS18047). I fixed the cast and added a stricter `ScoredSlot` type so the screens never need null checks. I also noticed that the `.env*` rule in `.gitignore` silently excluded `.env.example`, which would have left the public repo without its setup template, so I added `!.env.example`.
