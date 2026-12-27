import type { WorldData } from '../src/core/contracts.js';

/** Map overlay modes offered by the world view. */
export type MapMode = 'terrain' | 'contour' | 'weather' | 'population' | 'farmland';

export const MAP_MODE_LABELS: Record<MapMode, string> = {
  terrain: '地形',
  contour: '等高线',
  weather: '气象云图',
  population: '人口分布',
  farmland: '耕地'
};

export interface ContourSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  level: number;
  major: boolean;
}

export interface DensityGrid {
  cols: number;
  rows: number;
  counts: number[];
  max: number;
}

/** Structural subset of a weather cell sample; kept React- and simulation-independent. */
export interface WeatherColorSample {
  available?: boolean;
  cloud: number | null;
  precipMmH: number;
  temperatureC: number | null;
}

type Rgb = readonly [number, number, number];

const CONTOUR_MAJOR_INTERVAL = 500;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function mixColor(from: Rgb, to: Rgb, t: number): Rgb {
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
}

/** CSS rgba() with byte channels and a 0..1 alpha rounded to three decimals. */
function rgba(color: Rgb, alpha: number): string {
  const r = Math.round(clamp01(color[0] / 255) * 255);
  const g = Math.round(clamp01(color[1] / 255) * 255);
  const b = Math.round(clamp01(color[2] / 255) * 255);
  const a = Number(clamp01(alpha).toFixed(3));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/**
 * Marching-squares contours over the row-major `elevationMeters` lattice.
 *
 * Each cell is sampled at its four corners (a=top-left, b=top-right, c=bottom-right,
 * d=bottom-left) with a consistent "on the threshold counts as above" rule. Corner
 * coordinates are world-map cell centres (`x - size/2 + 0.5`, `z - size/2 + 0.5`), the
 * same frame the terrain mesh uses. Saddle cells are resolved by the cell-centre mean.
 * Cells with no finite elevation data are skipped, so endpoints are always finite.
 */
export function contourSegments(world: WorldData, stepMeters = 100): ContourSegment[] {
  const elevation = world?.elevationMeters;
  if (!Array.isArray(elevation) || elevation.length === 0) return [];
  const size = Math.floor(world.size);
  if (!Number.isFinite(size) || size < 2) return [];
  if (!Number.isFinite(stepMeters) || stepMeters <= 0) return [];
  const cells = size * size;
  if (elevation.length < cells) return [];

  let maxElevation = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < cells; i += 1) {
    const value = elevation[i];
    if (Number.isFinite(value) && value > maxElevation) maxElevation = value;
  }
  if (!Number.isFinite(maxElevation)) return [];

  const majorTolerance = 1e-6;
  const levels: number[] = [];
  for (let level = stepMeters; level <= maxElevation + stepMeters * majorTolerance; level += stepMeters) {
    levels.push(level);
  }
  if (levels.length === 0) return [];

  const offset = -size / 2 + 0.5;
  const segments: ContourSegment[] = [];

  // Edge indices: 0 = top (a-b), 1 = right (b-c), 2 = bottom (d-c), 3 = left (a-d).
  // Each entry lists the edge pairs that separate above-threshold corners from below ones.
  const edgePairs: Readonly<Record<number, ReadonlyArray<readonly [number, number]>>> = {
    0: [],
    1: [[3, 2]],
    2: [[2, 1]],
    3: [[3, 1]],
    4: [[0, 1]],
    5: [],
    6: [[0, 2]],
    7: [[3, 0]],
    8: [[0, 3]],
    9: [[0, 2]],
    10: [],
    11: [[0, 1]],
    12: [[3, 1]],
    13: [[2, 1]],
    14: [[3, 2]],
    15: []
  };

  for (const level of levels) {
    const major = Math.abs(level - Math.round(level / CONTOUR_MAJOR_INTERVAL) * CONTOUR_MAJOR_INTERVAL) < majorTolerance;
    for (let z = 0; z < size - 1; z += 1) {
      const rowBase = z * size;
      for (let x = 0; x < size - 1; x += 1) {
        const index = rowBase + x;
        const ea = elevation[index];
        const eb = elevation[index + 1];
        const ec = elevation[index + size + 1];
        const ed = elevation[index + size];
        if (!Number.isFinite(ea) || !Number.isFinite(eb) || !Number.isFinite(ec) || !Number.isFinite(ed)) continue;

        const va = ea - level;
        const vb = eb - level;
        const vc = ec - level;
        const vd = ed - level;
        const code = (va >= 0 ? 8 : 0) | (vb >= 0 ? 4 : 0) | (vc >= 0 ? 2 : 0) | (vd >= 0 ? 1 : 0);
        if (code === 0 || code === 15) continue;

        let pairs: ReadonlyArray<readonly [number, number]>;
        if (code === 5) {
          // b and d are above; connect them through the centre when it is above too.
          pairs = va + vb + vc + vd >= 0 ? [[0, 3], [2, 1]] : [[0, 1], [3, 2]];
        } else if (code === 10) {
          // a and c are above.
          pairs = va + vb + vc + vd >= 0 ? [[0, 1], [3, 2]] : [[0, 3], [2, 1]];
        } else {
          pairs = edgePairs[code];
        }

        const edgePoint = (edge: number): readonly [number, number] => {
          switch (edge) {
            case 0: {
              const t = clamp01(va / (va - vb));
              return [offset + x + t, offset + z];
            }
            case 1: {
              const t = clamp01(vb / (vb - vc));
              return [offset + x + 1, offset + z + t];
            }
            case 2: {
              const t = clamp01(vd / (vd - vc));
              return [offset + x + t, offset + z + 1];
            }
            default: {
              const t = clamp01(va / (va - vd));
              return [offset + x, offset + z + t];
            }
          }
        };

        for (const [firstEdge, secondEdge] of pairs) {
          const [ax, az] = edgePoint(firstEdge);
          const [bx, bz] = edgePoint(secondEdge);
          segments.push({ ax, az, bx, bz, level, major });
        }
      }
    }
  }

  return segments;
}

/**
 * Count residents per cell on a `grid × grid` lattice (row-major, z rows).
 * Only residents with finite x/z in [0, worldSize) count; empty worlds have max 0.
 */
export function populationDensity(people: { x: number; z: number }[], worldSize: number, grid = 32): DensityGrid {
  const columns = Math.max(1, Math.floor(Number.isFinite(grid) ? grid : 32));
  const rows = columns;
  const counts = new Array<number>(columns * rows).fill(0);
  if (!Array.isArray(people) || !Number.isFinite(worldSize) || worldSize <= 0) {
    return { cols: columns, rows, counts, max: 0 };
  }

  for (const person of people) {
    if (!person) continue;
    const { x, z } = person;
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (x < 0 || x >= worldSize || z < 0 || z >= worldSize) continue;
    const col = Math.min(columns - 1, Math.max(0, Math.floor((x / worldSize) * columns)));
    const row = Math.min(rows - 1, Math.max(0, Math.floor((z / worldSize) * rows)));
    counts[row * columns + col] += 1;
  }

  let max = 0;
  for (const count of counts) if (count > max) max = count;
  return { cols: columns, rows, counts, max };
}

const DENSITY_YELLOW: Rgb = [250, 204, 21];
const DENSITY_ORANGE: Rgb = [249, 115, 22];
const DENSITY_RED: Rgb = [220, 38, 38];

/** Population density tint: transparent at zero, yellow when sparse, orange-red when crowded. */
export function densityColor(value: number, max: number): string {
  if (!Number.isFinite(value) || !Number.isFinite(max) || value <= 0 || max <= 0) return 'transparent';
  const t = clamp01(value / max);
  const color = t <= 0.55
    ? mixColor(DENSITY_YELLOW, DENSITY_ORANGE, t / 0.55)
    : mixColor(DENSITY_ORANGE, DENSITY_RED, (t - 0.55) / 0.45);
  return rgba(color, 0.4 + 0.6 * t);
}

const CLOUD_GREY: Rgb = [204, 211, 220];
const CLOUD_WHITE: Rgb = [255, 255, 255];
const PRECIP_BLUE: Rgb = [59, 130, 246];
const PRECIP_PURPLE: Rgb = [147, 51, 234];
const COLD_BLUE: Rgb = [37, 99, 235];
const WARM_WHITE: Rgb = [255, 255, 255];
const WARM_RED: Rgb = [220, 38, 38];
const NEUTRAL_GREY: Rgb = [128, 128, 128];

/**
 * Per-cell tint for the weather overlay.
 * - cloud: transparent at ≤0.1, ramping to opaque white at ≥4.
 * - precip: transparent at 0 mm/h, light rain is translucent blue, heavy rain opaque purple.
 * - temperature: opaque blue (−10℃) → white (10℃) → red (30℃); unavailable reads as neutral grey.
 */
export function weatherCellColor(kind: 'cloud' | 'precip' | 'temperature', sample: WeatherColorSample): string {
  switch (kind) {
    case 'cloud': {
      if (sample.available === false) return 'transparent';
      const cloud = sample.cloud;
      if (cloud === null || !Number.isFinite(cloud) || cloud <= 0.1) return 'transparent';
      const t = clamp01((cloud - 0.1) / (4 - 0.1));
      return rgba(mixColor(CLOUD_GREY, CLOUD_WHITE, t), t);
    }
    case 'precip': {
      if (sample.available === false) return 'transparent';
      const precip = sample.precipMmH;
      if (!Number.isFinite(precip) || precip <= 0) return 'transparent';
      const t = clamp01(precip / 10);
      return rgba(mixColor(PRECIP_BLUE, PRECIP_PURPLE, t), clamp01(Math.sqrt(precip / 6)));
    }
    case 'temperature': {
      const temperature = sample.temperatureC;
      if (sample.available === false || temperature === null || !Number.isFinite(temperature)) {
        return rgba(NEUTRAL_GREY, 1);
      }
      const u = clamp01((temperature + 10) / 40);
      const color = u <= 0.5
        ? mixColor(COLD_BLUE, WARM_WHITE, u / 0.5)
        : mixColor(WARM_WHITE, WARM_RED, (u - 0.5) / 0.5);
      return rgba(color, 1);
    }
    default:
      return 'transparent';
  }
}
