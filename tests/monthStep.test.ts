import { describe, expect, it } from 'vitest';
import {
  MONTH_DAYS,
  MONTH_STEP_DAYS,
  MONTH_TICKS,
  monthProgressLabel,
  monthStepPlan
} from '../web/monthStep.js';

describe('one-month step plan', () => {
  it('reuses seven-day steps and adds two days to reach thirty', () => {
    expect(MONTH_DAYS).toBe(30);
    expect(MONTH_TICKS).toBe(720);
    expect(MONTH_STEP_DAYS).toEqual([7, 7, 7, 7, 2]);
  });

  it('serializes only the last chunk and lands exactly 720 ticks later', () => {
    const plan = monthStepPlan();
    expect(plan).toEqual([
      { ticks: 168, autosave: false, doneDays: 7 },
      { ticks: 168, autosave: false, doneDays: 14 },
      { ticks: 168, autosave: false, doneDays: 21 },
      { ticks: 168, autosave: false, doneDays: 28 },
      { ticks: 48, autosave: true, doneDays: 30 }
    ]);
    expect(plan.reduce((sum, chunk) => sum + chunk.ticks, 0)).toBe(MONTH_TICKS);
    expect(plan.slice(0, -1).every((chunk) => chunk.autosave === false)).toBe(true);
    expect(plan[plan.length - 1].autosave).toBe(true);
  });

  it('returns a fresh plan each call and describes partial progress', () => {
    const a = monthStepPlan();
    a[0].doneDays = 999;
    expect(monthStepPlan()[0].doneDays).toBe(7);
    expect(monthProgressLabel(0)).toBe('跨月中 · 已走 0 / 30 日');
    expect(monthProgressLabel(7)).toBe('跨月中 · 已走 7 / 30 日');
    expect(monthProgressLabel(30)).toBe('跨月中 · 已走 30 / 30 日');
  });
});
