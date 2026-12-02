-- Cached forecast: one row per city, refreshed by the server when stale
create table public.weather_cache (
  city text primary key
    check (city in ('brampton','mississauga','toronto','vaughan','oakville','milton')),
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);

-- Saved showings. Date and slot are Toronto local time, so no timezone is stored.
create table public.showings (
  id uuid primary key default gen_random_uuid(),
  city text not null
    check (city in ('brampton','mississauga','toronto','vaughan','oakville','milton')),
  address text not null check (char_length(btrim(address)) between 3 and 200),
  agent_name text not null check (char_length(btrim(agent_name)) between 1 and 100),
  showing_date date not null,
  slot_start smallint not null check (slot_start in (10, 12, 14, 16)),
  booked_score smallint check (booked_score is null or booked_score between 0 and 100),
  booked_summary text check (booked_summary is null or char_length(booked_summary) <= 300),
  created_at timestamptz not null default now()
);

create index showings_date_slot_idx on public.showings (showing_date, slot_start);

-- The same property cannot be booked twice for the same date and slot
create unique index showings_no_double_booking_key
  on public.showings (lower(btrim(address)), showing_date, slot_start);

-- Lock both tables down. No policies on purpose: the public anon key gets nothing.
alter table public.weather_cache enable row level security;
alter table public.showings enable row level security;

-- Only the server-side service-role key may read and write.
grant usage on schema public to service_role;
grant all on public.weather_cache to service_role;
grant all on public.showings to service_role;