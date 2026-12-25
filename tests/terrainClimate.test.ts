import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/core/worldgen.js';

describe('terrain and climate 2.0', () => {
  const world = generateWorld(20261224, 128, 8);
  const n = world.size * world.size;

  it('records altitude in metres above the lake baseline and still keeps every cell finite', () => {
    expect(world.elevationMeters).toHaveLength(n);
    expect(world.temperatureC).toHaveLength(n);
    expect(world.precipitationMm).toHaveLength(n);
    expect(world.climateZones).toHaveLength(n);
    expect(world.elevationMeters!.every(Number.isFinite)).toBe(true);
    expect(world.temperatureC!.every(Number.isFinite)).toBe(true);
    expect(world.precipitationMm!.every(Number.isFinite)).toBe(true);

    for (let i = 0; i < n; i += 1) {
      if (world.heights[i] < world.waterLevel) {
        expect(world.elevationMeters![i]).toBe(0);
        expect(world.climateZones![i]).toBe(0);
      } else {
        expect(world.elevationMeters![i]).toBe((world.heights[i] - (world.waterLevel - 1)) * 100);
      }
    }
    expect(Math.max(...world.elevationMeters!)).toBeGreaterThanOrEqual(1800);
  });

  it('builds cold high peaks, not merely taller hills', () => {
    expect(Math.max(...world.heights)).toBeGreaterThanOrEqual(20);
    const snowCells: number[] = [];
    for (let i = 0; i < n; i += 1) {
      if (world.biomes[i] === 5) snowCells.push(i);
    }
    expect(snowCells.length).toBeGreaterThan(0);
    expect(snowCells.every((i) => world.heights[i] >= world.waterLevel)).toBe(true);
    expect(snowCells.every((i) => world.temperatureC![i] <= 0)).toBe(true);
    expect(world.snowLineMeters).not.toBeNull();
    expect(world.snowLineMeters!).toBeGreaterThanOrEqual(1400);
    expect(world.snowLineMeters!).toBeLessThanOrEqual(Math.max(...world.elevationMeters!));
    expect(world.biomes.every((b) => b >= 0 && b <= 5)).toBe(true);
    expect(world.climateZones!.every((z) => z >= 0 && z <= 5)).toBe(true);
    expect(new Set(world.climateZones).size).toBeGreaterThan(3);
  });

  it('derives a varied precipitation field from exposure and moisture', () => {
    expect(world.precipitationMm!.every((p) => p >= 80 && p <= 3000)).toBe(true);
    expect(Math.max(...world.precipitationMm!) - Math.min(...world.precipitationMm!)).toBeGreaterThan(350);
    // High ground is colder than the lowlands of the same latitude band.
    const land = Array.from({ length: n }, (_, i) => i).filter((i) => world.heights[i] >= world.waterLevel);
    const sorted = [...land].sort((a, b) => world.elevationMeters![b] - world.elevationMeters![a]);
    const top = sorted.slice(0, Math.max(8, Math.floor(sorted.length * 0.02)));
    const bottom = sorted.slice(-Math.max(8, Math.floor(sorted.length * 0.02)));
    const avg = (arr: number[]) => arr.reduce((sum, i) => sum + world.temperatureC![i], 0) / arr.length;
    expect(avg(top)).toBeLessThan(avg(bottom) - 3);
  });

  it('keeps the seed deterministic and rebuilds the watershed on the uplifted terrain', () => {
    const again = generateWorld(20261224, 128, 8);
    expect(again.temperatureC).toEqual(world.temperatureC);
    expect(again.precipitationMm).toEqual(world.precipitationMm);
    expect(again.elevationMeters).toEqual(world.elevationMeters);
    expect(again.basins.map((b) => b.outletCell)).toEqual(world.basins.map((b) => b.outletCell));
    expect(world.basins.length).toBeGreaterThanOrEqual(3);
    for (const basin of world.basins) {
      expect(world.heights[basin.outletCell]).toBeLessThan(world.waterLevel);
      expect(basin.lakeCells).toBeGreaterThan(0);
      expect(basin.channelCells).toBeGreaterThan(0);
    }
  });
});
