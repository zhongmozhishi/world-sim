import type { WorldData } from './contracts.js';

export interface ClimateFactors {
  hasClimate: boolean;
  temperatureC: number | null;
  precipitationMm: number | null;
  thirstMultiplier: number;
  foodMultiplier: number;
  coldIntensity: number;
  /** gT(T) × gP(P)，直接用于黎明的植被再生增量。 */
  vegetationRegenMultiplier: number;
  cropThermal: number;
  cropMoisture: number;
  /** S = min(1, cropThermal × cropMoisture)，灌溉后可被提升。 */
  cropSuitability: number;
  droughtRisk: number;
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

export function climateFactors(
  temperatureC: number | null | undefined,
  precipitationMm: number | null | undefined
): ClimateFactors {
  const neutral: ClimateFactors = {
    hasClimate: false,
    temperatureC: null,
    precipitationMm: null,
    thirstMultiplier: 1,
    foodMultiplier: 1,
    coldIntensity: 0,
    vegetationRegenMultiplier: 1,
    cropThermal: 1,
    cropMoisture: 1,
    cropSuitability: 1,
    droughtRisk: 0.08
  };
  if (typeof temperatureC !== 'number' || !Number.isFinite(temperatureC) ||
      typeof precipitationMm !== 'number' || !Number.isFinite(precipitationMm)) {
    return neutral;
  }
  const t = temperatureC;
  const p = precipitationMm;
  const thirstMultiplier = clamp(1 + (t - 12) * 0.04, 1, 1.35);
  const foodMultiplier = clamp(1 + (12 - t) * 0.025, 1, 1.35);
  const coldIntensity = clamp((4 - t) / 12, 0, 1);
  // 首片默认：植被从 2℃ 起步，作物从 4℃ 起步。这是可标定规则，不是农业科学常数。
  const gT = clamp((t - 2) / 8, 0, 1);
  const gP = clamp(p / 800, 0.35, 1.1);
  const cropThermal = clamp((t - 4) / 8, 0, 1);
  const cropMoisture = clamp(p / 800, 0.35, 1.1);
  return {
    hasClimate: true,
    temperatureC: t,
    precipitationMm: p,
    thirstMultiplier,
    foodMultiplier,
    coldIntensity,
    vegetationRegenMultiplier: gT * gP,
    cropThermal,
    cropMoisture,
    cropSuitability: Math.min(1, cropThermal * cropMoisture),
    droughtRisk: clamp(0.08 + (800 - p) * 0.0002, 0.02, 0.25)
  };
}

type ClimateWorld = Pick<WorldData, 'temperatureC' | 'precipitationMm'>;

export function climateAt(world: ClimateWorld, index: number): ClimateFactors {
  const t = world.temperatureC;
  const p = world.precipitationMm;
  if (!t || !p || index < 0 || index >= t.length || index >= p.length) {
    return climateFactors(undefined, undefined);
  }
  return climateFactors(t[index], p[index]);
}

/** 已完工水渠提升作物水分下限；蓄水池把该田的旱歉风险减半。 */
export function fieldClimate(
  base: ClimateFactors,
  options: { irrigated?: boolean; reservoir?: boolean } = {}
): ClimateFactors {
  if (!base.hasClimate) return base;
  const cropMoisture = options.irrigated ? Math.max(base.cropMoisture, 0.90) : base.cropMoisture;
  return {
    ...base,
    cropMoisture,
    cropSuitability: Math.min(1, base.cropThermal * cropMoisture),
    droughtRisk: options.reservoir ? base.droughtRisk * 0.5 : base.droughtRisk
  };
}

export function coldLossPerHour(coldIntensity: number, protection: number): number {
  return 0.12 * clamp(coldIntensity, 0, 1) * clamp(1 - protection, 0, 1);
}
