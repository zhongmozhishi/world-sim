import { describe, expect, it } from 'vitest';
import type { WorldData } from '../src/core/contracts.js';
import {
  contourSegments,
  densityColor,
  MAP_MODE_LABELS,
  populationDensity,
  weatherCellColor,
  type ContourSegment,
  type MapMode,
  type WeatherColorSample
} from '../web/mapLayers.js';

function makeWorld(size: number, elevationMeters?: number[]): WorldData {
  const cells = size * size;
  return {
    size,
    chunkSize: 8,
    waterLevel: 1,
    seed: 7,
    heights: Array.from({ length: cells }, (_, i) => 1 + (i % size)),
    biomes: new Array<number>(cells).fill(1),
    waterDist: new Array<number>(cells).fill(1),
    forageCap: new Array<number>(cells).fill(1),
    ...(elevationMeters ? { elevationMeters } : {})
  };
}

/** Small helper that makes CSS rgba/rgb strings assertable without pinning exact rounding. */
function channels(color: string): { r: number; g: number; b: number; a: number } {
  const match = /^rgba?\(([^)]+)\)$/.exec(color);
  if (!match) throw new Error(`unexpected color format: ${color}`);
  const parts = match[1].split(',').map((part) => Number(part.trim()));
  return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
}

function weatherSample(patch: Partial<WeatherColorSample> = {}): WeatherColorSample {
  return { cloud: 0, precipMmH: 0, temperatureC: 15, ...patch };
}

describe('map mode labels', () => {
  it('exposes all five map modes with their Chinese labels', () => {
    const modes: MapMode[] = ['terrain', 'contour', 'weather', 'population', 'farmland'];
    expect(Object.keys(MAP_MODE_LABELS).sort()).toEqual([...modes].sort());
    expect(MAP_MODE_LABELS).toEqual({
      terrain: '地形',
      contour: '等高线',
      weather: '气象云图',
      population: '人口分布',
      farmland: '耕地'
    });
  });
});

describe('contourSegments', () => {
  // 100m per step, row-major. The maximum is 800m and 500m crosses several cells.
  const ramp = [0, 100, 200, 300, 400, 500, 600, 700, 800];

  it('draws 100m contours and marks multiples of 500m as major', () => {
    const segments: ContourSegment[] = contourSegments(makeWorld(3, ramp));
    expect(segments.length).toBeGreaterThan(0);
    expect(segments.filter((s) => s.level === 100).length).toBeGreaterThan(0);
    expect(segments.filter((s) => s.level === 500).length).toBeGreaterThan(0);
    for (const segment of segments) {
      expect(segment.level % 100).toBe(0);
      expect(segment.major).toBe(segment.level % 500 === 0);
    }
    expect(segments.filter((s) => s.level === 500).every((s) => s.major)).toBe(true);
    expect(segments.filter((s) => s.level !== 500).every((s) => !s.major)).toBe(true);
  });

  it('keeps every endpoint finite and inside the world-map coordinate range', () => {
    const segments = contourSegments(makeWorld(3, ramp));
    // size=3 cell centres are x/z = -1, 0, 1, so interpolated endpoints stay in [-1, 1].
    for (const segment of segments) {
      for (const value of [segment.ax, segment.az, segment.bx, segment.bz]) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(-1);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });

  it('returns nothing when every cell is below the first level', () => {
    const low = makeWorld(3, [0, 10, 20, 30, 40, 50, 60, 70, 80]);
    expect(contourSegments(low)).toEqual([]);
  });

  it('returns an empty list when elevation data is missing', () => {
    expect(contourSegments(makeWorld(3))).toEqual([]);
    expect(contourSegments(makeWorld(3, []))).toEqual([]);
  });

  it('does not depend on heights when elevationMeters is present', () => {
    const world = { ...makeWorld(3, ramp) } as Partial<WorldData>;
    delete world.heights;
    expect(contourSegments(world as WorldData).length).toBeGreaterThan(0);
  });

  it('interpolates endpoints in world-map coordinates (x - size/2 + 0.5)', () => {
    // 2x2 cells: a=0, b=200, d=100, c=100. The 100m contour runs from the
    // midpoint of the top edge (world 0,-0.5) to the left bottom corner (world -0.5,0.5).
    const segments = contourSegments(makeWorld(2, [0, 200, 100, 100]));
    const at100 = segments.filter((s) => s.level === 100);
    expect(at100).toHaveLength(1);
    const ends = [
      { x: at100[0].ax, z: at100[0].az },
      { x: at100[0].bx, z: at100[0].bz }
    ].sort((p, q) => p.x - q.x || p.z - q.z);
    expect(ends[0].x).toBeCloseTo(-0.5, 6);
    expect(ends[0].z).toBeCloseTo(0.5, 6);
    expect(ends[1].x).toBeCloseTo(0, 6);
    expect(ends[1].z).toBeCloseTo(-0.5, 6);
  });

  it('honours a custom contour interval while keeping 500m multiples major', () => {
    const fine = contourSegments(makeWorld(3, ramp), 50);
    const fineLevels = [...new Set(fine.map((s) => s.level))].sort((a, b) => a - b);
    expect(fineLevels).toEqual([50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800]);

    const coarse = contourSegments(makeWorld(3, ramp), 250);
    const coarseLevels = [...new Set(coarse.map((s) => s.level))].sort((a, b) => a - b);
    expect(coarseLevels).toEqual([250, 500, 750]);
    expect(coarse.filter((s) => s.level === 500).every((s) => s.major)).toBe(true);
    expect(coarse.filter((s) => s.level !== 500).every((s) => !s.major)).toBe(true);
  });

  it('matches the default step and returns no segments for a non-positive step', () => {
    const world = makeWorld(3, ramp);
    expect(contourSegments(world)).toEqual(contourSegments(world, 100));
    expect(contourSegments(world, 0)).toEqual([]);
    expect(contourSegments(world, -50)).toEqual([]);
  });

  it('skips corrupted cells instead of emitting NaN endpoints', () => {
    const broken = makeWorld(3, [0, 100, 200, 300, Number.NaN, 500, 600, 700, 800]);
    const segments = contourSegments(broken);
    for (const segment of segments) {
      for (const value of [segment.ax, segment.az, segment.bx, segment.bz]) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
  });
});

describe('populationDensity', () => {
  it('places four corner residents into four distinct corner cells by default', () => {
    const people = [
      { x: 0, z: 0 },
      { x: 99, z: 0 },
      { x: 0, z: 99 },
      { x: 99, z: 99 }
    ];
    const grid = populationDensity(people, 100);
    expect(grid.cols).toBe(32);
    expect(grid.rows).toBe(32);
    expect(grid.counts).toHaveLength(32 * 32);
    expect(grid.counts.reduce((sum, count) => sum + count, 0)).toBe(4);
    expect(grid.max).toBe(1);
    expect(grid.counts.filter((count) => count > 0)).toHaveLength(4);
    expect(grid.counts[0]).toBe(1);
    expect(grid.counts[31]).toBe(1);
    expect(grid.counts[31 * 32]).toBe(1);
    expect(grid.counts[31 * 32 + 31]).toBe(1);
  });

  it('maps with the requested grid size and reports crowding in max', () => {
    const grid = populationDensity(
      [
        { x: 0, z: 0 },
        { x: 50, z: 50 },
        { x: 99, z: 99 },
        { x: 99, z: 99 }
      ],
      100,
      2
    );
    expect(grid.cols).toBe(2);
    expect(grid.rows).toBe(2);
    expect(grid.counts).toEqual([1, 0, 0, 3]);
    expect(grid.max).toBe(3);
  });

  it('returns an all-zero grid for an empty population', () => {
    const grid = populationDensity([], 128, 8);
    expect(grid.cols).toBe(8);
    expect(grid.rows).toBe(8);
    expect(grid.counts).toEqual(new Array<number>(64).fill(0));
    expect(grid.max).toBe(0);
    expect(populationDensity([], 128).cols).toBe(32);
  });

  it('ignores out-of-range and non-finite residents and clamps the top edge', () => {
    const grid = populationDensity(
      [
        { x: -0.01, z: 10 },
        { x: 100, z: 10 },
        { x: 10, z: -1 },
        { x: 10, z: 100 },
        { x: Number.NaN, z: 10 },
        { x: 10, z: Number.NaN },
        { x: Number.POSITIVE_INFINITY, z: 10 },
        { x: 10, z: Number.NEGATIVE_INFINITY },
        { x: 99.999, z: 99.999 }
      ],
      100,
      4
    );
    expect(grid.counts.reduce((sum, count) => sum + count, 0)).toBe(1);
    expect(grid.max).toBe(1);
    expect(grid.counts[15]).toBe(1);
  });

  it('treats residents exactly at worldSize as out of range, matching [0,size)', () => {
    const grid = populationDensity([{ x: 100, z: 0 }], 100, 4);
    expect(grid.max).toBe(0);
    expect(grid.counts.reduce((sum, count) => sum + count, 0)).toBe(0);
  });
});

describe('densityColor', () => {
  it('is transparent at zero, negative, non-finite, or without a positive maximum', () => {
    expect(densityColor(0, 10)).toBe('transparent');
    expect(densityColor(-1, 10)).toBe('transparent');
    expect(densityColor(5, 0)).toBe('transparent');
    expect(densityColor(5, -3)).toBe('transparent');
    expect(densityColor(Number.NaN, 10)).toBe('transparent');
  });

  it('ramps from yellow at low density to orange-red at the maximum', () => {
    const low = channels(densityColor(0.5, 10));
    const high = channels(densityColor(10, 10));
    expect(low.a).toBeGreaterThan(0);
    expect(low.r).toBeGreaterThan(low.g);
    expect(low.g).toBeGreaterThan(low.b);
    expect(high.r).toBeGreaterThan(high.g);
    expect(high.g).toBeLessThan(low.g);
    expect(high.a).toBeGreaterThanOrEqual(low.a);
    expect(high.a).toBeLessThanOrEqual(1);
    // Values beyond the maximum clamp to the same hot colour.
    expect(densityColor(50, 10)).toBe(densityColor(10, 10));
  });
});

describe('weatherCellColor', () => {
  describe('cloud', () => {
    it('is transparent at or below 0.1 and when data is unavailable', () => {
      expect(weatherCellColor('cloud', weatherSample({ cloud: 0 }))).toBe('transparent');
      expect(weatherCellColor('cloud', weatherSample({ cloud: 0.1 }))).toBe('transparent');
      expect(weatherCellColor('cloud', weatherSample({ cloud: null }))).toBe('transparent');
      expect(weatherCellColor('cloud', weatherSample({ cloud: 4, available: false }))).toBe('transparent');
    });

    it('becomes an opaque white-grey at 4 and above while ramping alpha in between', () => {
      const thin = channels(weatherCellColor('cloud', weatherSample({ cloud: 0.5 })));
      const mid = channels(weatherCellColor('cloud', weatherSample({ cloud: 2 })));
      const dense = channels(weatherCellColor('cloud', weatherSample({ cloud: 4 })));
      const denser = channels(weatherCellColor('cloud', weatherSample({ cloud: 10 })));
      expect(thin.a).toBeGreaterThan(0);
      expect(mid.a).toBeGreaterThan(thin.a);
      expect(dense.a).toBe(1);
      expect(denser.a).toBe(1);
      expect(dense.r).toBeGreaterThanOrEqual(250);
      expect(dense.g).toBeGreaterThanOrEqual(250);
      expect(dense.b).toBeGreaterThanOrEqual(250);
      expect(dense.r).toBeGreaterThanOrEqual(thin.r);
    });
  });

  describe('precip', () => {
    it('is transparent for no rain or unavailable data', () => {
      expect(weatherCellColor('precip', weatherSample({ precipMmH: 0 }))).toBe('transparent');
      expect(weatherCellColor('precip', weatherSample({ precipMmH: -1 }))).toBe('transparent');
      expect(weatherCellColor('precip', weatherSample({ precipMmH: Number.NaN }))).toBe('transparent');
      expect(weatherCellColor('precip', weatherSample({ precipMmH: 20, available: false }))).toBe('transparent');
    });

    it('is a translucent blue in light rain and opaque purple in heavy rain', () => {
      const weak = channels(weatherCellColor('precip', weatherSample({ precipMmH: 0.5 })));
      const strong = channels(weatherCellColor('precip', weatherSample({ precipMmH: 20 })));
      expect(weak.a).toBeGreaterThan(0);
      expect(weak.a).toBeLessThan(1);
      expect(weak.b).toBeGreaterThan(weak.r);
      expect(weak.b).toBeGreaterThan(weak.g);
      expect(strong.a).toBe(1);
      expect(strong.b).toBeGreaterThan(strong.g);
      expect(strong.r).toBeGreaterThan(strong.g);
      expect(strong.r).toBeGreaterThan(weak.r);
      expect(weatherCellColor('precip', weatherSample({ precipMmH: 20 }))).not.toBe(
        weatherCellColor('precip', weatherSample({ precipMmH: 0.5 }))
      );
    });

    it('never considers a positive rain rate transparent', () => {
      for (const precipMmH of [0.01, 0.2, 1, 5, 50]) {
        const color = weatherCellColor('precip', weatherSample({ precipMmH }));
        expect(color).not.toBe('transparent');
        expect(channels(color).a).toBeGreaterThan(0);
      }
    });
  });

  describe('temperature', () => {
    it('uses neutral grey when the sample is unavailable or has no temperature', () => {
      const unavailable = channels(weatherCellColor('temperature', weatherSample({ temperatureC: 20, available: false })));
      expect(unavailable.r).toBe(unavailable.g);
      expect(unavailable.g).toBe(unavailable.b);
      expect(unavailable.a).toBeGreaterThan(0);
      const missing = channels(weatherCellColor('temperature', weatherSample({ temperatureC: null })));
      expect(missing.r).toBe(missing.g);
      expect(missing.g).toBe(missing.b);
    });

    it('ramps from blue in the cold through white to red in the heat', () => {
      const cold = channels(weatherCellColor('temperature', weatherSample({ temperatureC: -10 })));
      const cool = channels(weatherCellColor('temperature', weatherSample({ temperatureC: 0 })));
      const mild = channels(weatherCellColor('temperature', weatherSample({ temperatureC: 10 })));
      const warm = channels(weatherCellColor('temperature', weatherSample({ temperatureC: 20 })));
      const hot = channels(weatherCellColor('temperature', weatherSample({ temperatureC: 30 })));

      expect(cold.b).toBeGreaterThan(cold.r);
      expect(cold.b).toBeGreaterThan(cold.g);
      expect(cool.b).toBeGreaterThan(cool.r);
      expect(mild.r).toBeGreaterThanOrEqual(250);
      expect(mild.g).toBeGreaterThanOrEqual(250);
      expect(mild.b).toBeGreaterThanOrEqual(250);
      expect(warm.r).toBeGreaterThan(warm.b);
      expect(hot.r).toBeGreaterThan(hot.g);
      expect(hot.r).toBeGreaterThan(hot.b);
      expect(hot.r).toBeGreaterThan(cold.r);
      expect(hot.b).toBeLessThan(cold.b);
      expect(cold.a).toBe(1);
      expect(hot.a).toBe(1);
    });

    it('clamps temperatures outside the -10..30 range and accepts an omitted available flag', () => {
      expect(weatherCellColor('temperature', weatherSample({ temperatureC: -40 }))).toBe(
        weatherCellColor('temperature', weatherSample({ temperatureC: -10 }))
      );
      expect(weatherCellColor('temperature', weatherSample({ temperatureC: 60 }))).toBe(
        weatherCellColor('temperature', weatherSample({ temperatureC: 30 }))
      );
      expect(weatherCellColor('temperature', weatherSample({ temperatureC: 30, available: true }))).toBe(
        weatherCellColor('temperature', weatherSample({ temperatureC: 30 }))
      );
    });
  });
});
