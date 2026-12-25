import { describe, expect, it } from 'vitest';
import { generateChunk, generateWorld } from '../src/core/worldgen.js';

describe('world generation', () => {
  it('is deterministic and fills a continuous terrain with water, land and resources', () => {
    const a = generateWorld(20261224, 64, 8);
    const b = generateWorld(20261224, 64, 8);
    expect(a.heights).toEqual(b.heights);
    expect(a.waterDist).toEqual(b.waterDist);
    expect(a.forageStock).toEqual(b.forageStock);
    expect(a.heights).toHaveLength(4096);
    expect(a.biomes).toHaveLength(4096);
    expect(a.waterDist).toHaveLength(4096);
    expect(a.heights.filter((h) => h < a.waterLevel).length).toBeGreaterThan(50);
    expect(a.heights.filter((h) => h >= a.waterLevel).length).toBeGreaterThan(1000);
    expect(a.biomes.some((x) => x === 1)).toBe(true);
    expect(a.waterDist.some((x) => x === 0)).toBe(true);
    expect(a.waterDist.every((x) => Number.isFinite(x))).toBe(true);
    expect(a.biomes.every((x) => x >= 0 && x <= 5)).toBe(true);
    expect(a.forageCap.some((x) => x > 0)).toBe(true);
    const other = generateWorld(20261225, 64, 8);
    expect(other.heights).not.toEqual(a.heights);
  });

  it('generates a chunk equal to the same slice of the world without traversal state', () => {
    const world = generateWorld(1234, 64, 8);
    const chunk = generateChunk(1234, 3, 5, 64, 8);
    expect(chunk.heights).toHaveLength(64);
    for (let dz = 0; dz < 8; dz++) {
      for (let dx = 0; dx < 8; dx++) {
        const flat = dz * 8 + dx;
        const wi = (5 * 8 + dz) * 64 + (3 * 8 + dx);
        expect(chunk.heights[flat]).toBe(world.heights[wi]);
        expect(chunk.biomes[flat]).toBe(world.biomes[wi]);
        expect(chunk.forageStock[flat]).toBe(world.forageStock[wi]);
      }
    }
    expect(generateChunk(1234, 3, 5, 64, 8)).toEqual(chunk);
    expect(() => generateChunk(1234, 8, 0, 64, 8)).toThrow();
  });

  it('validates dimensions', () => {
    expect(() => generateWorld(1, 12, 8)).toThrow();
    expect(() => generateWorld(1, 24, 7)).toThrow();
  });

  it('carves several seed-derived watersheds with connected visible water and D8 drainage', () => {
    const world = generateWorld(20261224, 128, 8);
    const n = 128 * 128;
    const water = world.heights.reduce((sum, h) => sum + (h < world.waterLevel ? 1 : 0), 0);
    expect(world.basins.length).toBeGreaterThanOrEqual(3);
    expect(world.basins.map((b) => b.id)).toEqual(world.basins.map((_, i) => i + 1));
    expect(new Set(world.basins.map((b) => b.outletCell)).size).toBe(world.basins.length);
    expect(water / n).toBeGreaterThan(0.02);
    expect(water / n).toBeLessThan(0.15);

    for (let i = 0; i < world.basins.length; i++) {
      const b = world.basins[i];
      expect(b.outletCell).toBeGreaterThanOrEqual(0);
      expect(b.outletCell).toBeLessThan(n);
      expect(world.heights[b.outletCell]).toBeLessThan(world.waterLevel);
      expect(b.lakeCells).toBeGreaterThan(0);
      expect(b.channelCells).toBeGreaterThan(0);
      expect(b.catchmentCells).toBeGreaterThan(500);
      for (let j = i + 1; j < world.basins.length; j++) {
        const other = world.basins[j];
        expect(Math.hypot(b.x - other.x, b.z - other.z)).toBeGreaterThanOrEqual(128 * 0.11);
      }
    }
    expect(world.basins.reduce((sum, b) => sum + b.catchmentCells, 0)).toBeLessThanOrEqual(n);

    // waterDist is an exact four-neighbour distance to visible water, not distance to one hand-placed river.
    for (let i = 0; i < n; i++) {
      if (world.heights[i] < world.waterLevel) {
        expect(world.waterDist[i]).toBe(0);
      } else {
        expect(world.waterDist[i]).toBeGreaterThan(0);
        const x = i % 128;
        const z = Math.floor(i / 128);
        let best = Number.POSITIVE_INFINITY;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const nz = z + dz;
          if (nx >= 0 && nx < 128 && nz >= 0 && nz < 128) {
            best = Math.min(best, world.waterDist[nz * 128 + nx]);
          }
        }
        expect(world.waterDist[i]).toBe(best + 1);
      }
    }

    const otherSeed = generateWorld(20261225, 128, 8);
    expect(otherSeed.basins.map((b) => b.outletCell)).not.toEqual(world.basins.map((b) => b.outletCell));
  });
});
