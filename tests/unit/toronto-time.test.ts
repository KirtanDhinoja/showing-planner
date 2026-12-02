import { describe, it, expect } from 'vitest';
import { addDays, isSlotBookable, torontoNow } from '../../src/lib/toronto-time';

describe('torontoNow', () => {
  it('converts UTC to Toronto winter time (UTC-5)', () => {
    expect(torontoNow(new Date('2026-12-03T04:59:00Z'))).toEqual({ date: '2026-12-02', hour: 23 });
  });

  it('rolls over to the next Toronto day at local midnight, hour 0 (not 24)', () => {
    expect(torontoNow(new Date('2026-12-03T05:00:00Z'))).toEqual({ date: '2026-12-03', hour: 0 });
  });

  it('uses summer time (UTC-4) in July', () => {
    expect(torontoNow(new Date('2026-07-01T03:59:00Z'))).toEqual({ date: '2026-06-30', hour: 23 });
  });
});

describe('addDays', () => {
  it.each([
    ['2026-12-03', 1, '2026-12-04'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2028-02-28', 1, '2028-02-29'], // leap year
    ['2026-12-03', 0, '2026-12-03'],
  ])('%s + %i days = %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });
});

describe('isSlotBookable', () => {
  const now = { date: '2026-12-03', hour: 11 };

  it('rejects past dates', () => {
    expect(isSlotBookable('2026-12-02', 16, now)).toBe(false);
  });

  it('accepts future dates for any slot', () => {
    expect(isSlotBookable('2026-12-04', 10, now)).toBe(true);
  });

  it('rejects a slot that has already started today', () => {
    expect(isSlotBookable('2026-12-03', 10, now)).toBe(false);
  });

  it('accepts a slot that starts later today', () => {
    expect(isSlotBookable('2026-12-03', 12, now)).toBe(true);
  });

  it('rejects the slot that starts in the current hour', () => {
    expect(isSlotBookable('2026-12-03', 11, { date: '2026-12-03', hour: 11 })).toBe(false);
  });
});