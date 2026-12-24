import { describe, expect, it } from 'vitest';
import { RandomSource } from '../src/core/rng.js';

describe('RandomSource R()', () => {
  it('is a pure function of seed, coordinates and draw tag', () => {
    const a = new RandomSource(42);
    const b = new RandomSource(42);
    const x = a.u64('birth', 0, 'P000001', 'attributes', 1, 0, 'die');
    expect(b.u64('birth', 0, 'P000001', 'attributes', 1, 0, 'die')).toBe(x);
    expect(a.u64('birth', 0, 'P000001', 'attributes', 2, 0, 'die')).not.toBe(x);
    expect(a.u64('birth', 0, 'P000002', 'attributes', 1, 0, 'die')).not.toBe(x);
    expect(a.u64('birth', 1, 'P000001', 'attributes', 1, 0, 'die')).not.toBe(x);
    expect(a.u64('resolve', 0, 'P000001', 'attributes', 1, 0, 'die')).not.toBe(x);
    expect(new RandomSource(43).u64('birth', 0, 'P000001', 'attributes', 1, 0, 'die')).not.toBe(x);
  });

  it('does not depend on how many earlier draws were made', () => {
    const a = new RandomSource(7);
    const first = a.d20('resolve', 100, 'P9', 'ACT-FORAGE-WILD', 0, 0, 'outcome');
    for (let i = 0; i < 1000; i++) a.d20('resolve', i, 'P9', 'x', 0, 0, 'outcome');
    expect(a.d20('resolve', 100, 'P9', 'ACT-FORAGE-WILD', 0, 0, 'outcome')).toBe(first);
  });

  it('die is in range and d20 is roughly uniform', () => {
    const rng = new RandomSource(2026);
    const bins = new Array<number>(20).fill(0);
    for (let i = 0; i < 40000; i++) {
      const sides = (i % 6) + 2;
      const v = rng.die('test', i, 'A', 'B', 0, i, 'dice', sides);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(sides);
      bins[rng.d20('resolve', i, 'A', 'B', 0, 0, 'outcome') - 1]++;
    }
    for (const n of bins) {
      expect(n).toBeGreaterThan(1700);
      expect(n).toBeLessThan(2300);
    }
  });

  it('unit is in [0,1)', () => {
    const rng = new RandomSource(1);
    for (let i = 0; i < 2000; i++) {
      const u = rng.unit('test', i, 'A', 'B', 0, 0, 'u');
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
    }
  });
});
