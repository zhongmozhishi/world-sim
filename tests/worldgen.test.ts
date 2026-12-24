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
    expect(a.biomes.every((x) => x >= 0 && x <= 4)).toBe(true);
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
});
