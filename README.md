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

Forecasts are cached in Supabase per city. Entries are fresh for **1 hour**. If Open-Meteo is unavailable, the app can use a cached forecast up to **24 hours old**, marked stale; older or missing data is reported as unavailable. Each saved showing reports the forecast state and timestamp used. A booking made without weather data has no booking-time score, so later comparisons do not claim that the forecast turned bad.

Each two-hour slot starts at 100 points. Rain probability and amount, snowfall, wind and gusts, feels-like temperature, darkness, fog or poor visibility, and recent precipitation subtract points. Severe weather caps the score at 25. Scores are clamped to 0-100 and labeled **Great** (80-100), **Good** (60-79), **Fair** (40-59), or **Poor** (0-39). Daily rankings use each day's best available slot; ties favor the earlier date and time. Slots without enough in-slot weather readings are not scored.

Dates and showing times use `America/Toronto`, including daylight-saving changes, so agents see local Toronto dates and times regardless of the server timezone. Forecasts use approximate city-center coordinates: Brampton (43.7315, -79.7624), Mississauga (43.5890, -79.6441), Toronto (43.6532, -79.3832), Vaughan (43.8372, -79.5083), Oakville (43.4675, -79.6877), and Milton (43.5183, -79.8774). An individual property may differ from its city-center forecast.

## Tests

Run `npm test`. The unit suite covers Toronto time handling, Open-Meteo response validation, scoring and ranking, cache freshness and fallback, showing validation and warnings, and API route responses for weather freshness. It does not automate visual browser interactions, so use the manual checklist below too.

### Manual UI checklist

- Try all six cities; confirm the forecast and selected-city local-time label update.
- Open the city, date, and time menus on desktop and a phone-sized screen. Select a day, then try a slot card and a Plan recommendation; confirm the form shows the selected day and time.
- Save a valid showing and confirm it appears in Upcoming showings with current weather and its booking-time score.
- Submit invalid details and a duplicate booking; confirm the form explains the errors.
- With a stale cache or unavailable weather, confirm the status is clear and saving still works when weather is unavailable.

## Submission details

- Full name: [add your full name]
- Email: [add your email]
- GitHub repository: [add repository URL]
- Live Vercel URL: [add URL]
- Walkthrough video: [add video URL]

## AI tools used / what AI got wrong

[Describe the AI tools used and at least one mistake or change you identified.]
