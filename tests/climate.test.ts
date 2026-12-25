import { describe, expect, it } from 'vitest';
import {
  climateAt,
  climateFactors,
  coldLossPerHour,
  fieldClimate
} from '../src/core/climate.js';

describe('climate factors', () => {
  it('clamps thirst and hunger multipliers at their documented bounds', () => {
    expect(climateFactors(12, 800).thirstMultiplier).toBeCloseTo(1);
    expect(climateFactors(12, 800).foodMultiplier).toBeCloseTo(1);
    expect(climateFactors(20.75, 800).thirstMultiplier).toBeCloseTo(1.35);
    expect(climateFactors(40, 800).thirstMultiplier).toBeCloseTo(1.35);
    expect(climateFactors(-20, 800).thirstMultiplier).toBeCloseTo(1);
    expect(climateFactors(-2, 800).foodMultiplier).toBeCloseTo(1.35);
    expect(climateFactors(-20, 800).foodMultiplier).toBeCloseTo(1.35);
  });

  it('starts cold stress below 4 C and regenerates vegetation only from 2 C', () => {
    const t4 = climateFactors(4, 800);
    expect(t4.coldIntensity).toBe(0);
    expect(t4.vegetationRegenMultiplier).toBeGreaterThan(0);
    expect(climateFactors(-8, 800).coldIntensity).toBeCloseTo(1);
    expect(climateFactors(-2, 800).coldIntensity).toBeCloseTo(0.5);
    expect(climateFactors(2, 800).vegetationRegenMultiplier).toBe(0);
    expect(climateFactors(12, 800).vegetationRegenMultiplier).toBeCloseTo(1);
  });

  it('uses the drought ramp and the crop thresholds from the spec', () => {
    expect(climateFactors(12, 800).droughtRisk).toBeCloseTo(0.08);
    expect(climateFactors(12, 500).droughtRisk).toBeCloseTo(0.14);
    expect(climateFactors(12, 300).droughtRisk).toBeCloseTo(0.18);
    expect(climateFactors(12, 1000).droughtRisk).toBeCloseTo(0.04);
    expect(climateFactors(12, 3000).droughtRisk).toBeCloseTo(0.02);
    expect(climateFactors(2, 800).cropSuitability).toBeCloseTo(0);
    expect(climateFactors(12, 300).cropSuitability).toBeCloseTo(0.375);
    const wet = climateFactors(12, 1334);
    expect(wet.cropSuitability).toBeCloseTo(1);
  });

  it('applies irrigation to crop moisture only and reservoir halves drought risk', () => {
    const base = climateFactors(12, 300);
    const irrigated = fieldClimate(base, { irrigated: true });
    expect(irrigated.cropSuitability).toBeCloseTo(0.9);
    expect(irrigated.droughtRisk).toBeCloseTo(0.18);
    expect(irrigated.temperatureC).toBe(12);
    expect(irrigated.precipitationMm).toBe(300);
    const reservoir = fieldClimate(base, { reservoir: true });
    expect(reservoir.droughtRisk).toBeCloseTo(0.09);
    expect(reservoir.cropSuitability).toBeCloseTo(0.375);
    expect(fieldClimate(base, { irrigated: true, reservoir: true }).cropSuitability).toBeCloseTo(0.9);
  });

  it('returns neutral factors, not fake weather, when an old world has no climate arrays', () => {
    const old = climateFactors(undefined, undefined);
    expect(old.hasClimate).toBe(false);
    expect(old.temperatureC).toBeNull();
    expect(old.precipitationMm).toBeNull();
    expect(old.thirstMultiplier).toBe(1);
    expect(old.foodMultiplier).toBe(1);
    expect(old.coldIntensity).toBe(0);
    expect(old.vegetationRegenMultiplier).toBe(1);
    expect(old.cropSuitability).toBe(1);
    expect(old.droughtRisk).toBe(0.08);
    expect(climateAt({}, 0).hasClimate).toBe(false);
    expect(climateAt({ temperatureC: [12] }, 0).hasClimate).toBe(false);
    expect(climateAt({ temperatureC: [12], precipitationMm: [800] }, 0).hasClimate).toBe(true);
  });

  it('uses one cold-loss formula with optional protection', () => {
    expect(coldLossPerHour(1, 0)).toBeCloseTo(0.12);
    expect(coldLossPerHour(0.5, 0)).toBeCloseTo(0.06);
    expect(coldLossPerHour(1, 0.3)).toBeCloseTo(0.084);
    expect(coldLossPerHour(0, 0.3)).toBe(0);
  });
});
