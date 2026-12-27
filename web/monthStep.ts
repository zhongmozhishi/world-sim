export const MONTH_DAYS = 30;
export const MONTH_STEP_DAYS = [7, 7, 7, 7, 2] as const;
export const MONTH_TICKS = MONTH_STEP_DAYS.reduce((sum, days) => sum + days * 24, 0);

export interface MonthStepChunk {
  ticks: number;
  autosave: boolean;
  doneDays: number;
}

/** 30 日 = 复用 4 次 7 日步进 + 2 日；前四块只算不存，最后一块才落盘。 */
export function monthStepPlan(): MonthStepChunk[] {
  let doneDays = 0;
  return MONTH_STEP_DAYS.map((days, index) => {
    doneDays += days;
    return {
      ticks: days * 24,
      autosave: index === MONTH_STEP_DAYS.length - 1,
      doneDays
    };
  });
}

export function monthProgressLabel(doneDays: number): string {
  return `跨月中 · 已走 ${doneDays} / ${MONTH_DAYS} 日`;
}
