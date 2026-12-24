import { describe, expect, it } from 'vitest';
import { ageYearsAt, calendarAt, formatTick, TICKS_PER_DAY, TICKS_PER_YEAR } from '../src/core/calendar.js';

describe('calendar', () => {
  it('uses 24 ticks per day, 30 days per month and 12 months per year', () => {
    expect(calendarAt(0)).toEqual({ year: 1, month: 1, day: 1, hour: 0 });
    expect(calendarAt(25)).toEqual({ year: 1, month: 1, day: 2, hour: 1 });
    expect(calendarAt(719)).toEqual({ year: 1, month: 1, day: 30, hour: 23 });
    expect(calendarAt(720)).toEqual({ year: 1, month: 2, day: 1, hour: 0 });
    expect(calendarAt(TICKS_PER_YEAR)).toEqual({ year: 2, month: 1, day: 1, hour: 0 });
    expect(formatTick(24)).toBe('第1年 1月2日 00:00');
    expect(formatTick(0)).toBe('第1年 1月1日 00:00');
  });

  it('rejects negative or fractional ticks', () => {
    expect(() => calendarAt(-1)).toThrow();
    expect(() => calendarAt(1.5)).toThrow();
  });

  it('ageYearsAt is linear in ticks and not negative', () => {
    expect(ageYearsAt(-TICKS_PER_YEAR, 0)).toBe(1);
    expect(ageYearsAt(TICKS_PER_DAY, TICKS_PER_DAY * 10)).toBeGreaterThan(0);
    expect(ageYearsAt(100, 10)).toBe(0);
  });
});
