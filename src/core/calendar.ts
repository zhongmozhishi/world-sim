export const TICKS_PER_HOUR = 1;
export const HOURS_PER_DAY = 24;
export const TICKS_PER_DAY = 24;
export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;
export const TICKS_PER_MONTH = TICKS_PER_DAY * DAYS_PER_MONTH;
export const TICKS_PER_YEAR = TICKS_PER_MONTH * MONTHS_PER_YEAR;

export function calendarAt(tick: number) {
  if (!Number.isInteger(tick) || tick < 0) throw new Error('tick must be a non-negative integer');
  const year = Math.floor(tick / TICKS_PER_YEAR) + 1;
  const rem = tick % TICKS_PER_YEAR;
  const month = Math.floor(rem / TICKS_PER_MONTH) + 1;
  const day = Math.floor((rem % TICKS_PER_MONTH) / TICKS_PER_DAY) + 1;
  const hour = tick % TICKS_PER_DAY;
  return { year, month, day, hour };
}

export function formatTick(tick: number): string {
  const c = calendarAt(tick);
  return `第${c.year}年 ${c.month}月${c.day}日 ${String(c.hour).padStart(2, '0')}:00`;
}

export function formatYearSpan(tick: number): string {
  const years = tick / TICKS_PER_YEAR;
  return years >= 1 ? `${years.toFixed(1)} 年` : `${Math.max(0, Math.round(tick / 24))} 日`;
}

export function ageTicks(p: { birthTick: number }, tick: number): number {
  return tick - p.birthTick;
}

export function ageYearsAt(birthTick: number, tick: number): number {
  return Math.max(0, (tick - birthTick) / TICKS_PER_YEAR);
}
