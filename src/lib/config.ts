// Approximate city-centre coordinates (an assumption noted in the README).
export const CITIES = {
  brampton: { name: 'Brampton', lat: 43.7315, lon: -79.7624 },
  mississauga: { name: 'Mississauga', lat: 43.589, lon: -79.6441 },
  toronto: { name: 'Toronto', lat: 43.6532, lon: -79.3832 },
  vaughan: { name: 'Vaughan', lat: 43.8372, lon: -79.5083 },
  oakville: { name: 'Oakville', lat: 43.4675, lon: -79.6877 },
  milton: { name: 'Milton', lat: 43.5183, lon: -79.8774 },
} as const;

export type CityId = keyof typeof CITIES;
export const CITY_IDS = Object.keys(CITIES) as CityId[];
export const isCityId = (value: string): value is CityId =>
  (CITY_IDS as string[]).includes(value);

export const TIMEZONE = 'America/Toronto';

// Must match the check constraint on showings.slot_start in the database.
export const SLOTS = [
  { start: 10, end: 12, label: '10 AM – 12 PM' },
  { start: 12, end: 14, label: '12 – 2 PM' },
  { start: 14, end: 16, label: '2 – 4 PM' },
  { start: 16, end: 18, label: '4 – 6 PM' },
] as const;