import { type WorldData } from './contracts.js';

export interface WorldMap extends WorldData {
  /** Current forage stock per column; integer-friendly float, depleted by gatherers and regrown at dawn. */
  forageStock: number[];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hash2(seed: number, x: number, y: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ Math.imul(x | 0, 0x27d4eb2d), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ Math.imul(y | 0, 0x165667b1), 0xc2b2ae35) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const a = hash2(seed, x0, y0);
  const b = hash2(seed, x0 + 1, y0);
  const c = hash2(seed, x0, y0 + 1);
  const d = hash2(seed, x0 + 1, y0 + 1);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

function fbm(seed: number, x: number, y: number): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let freq = 1;
  for (let o = 0; o < 4; o++) {
    sum += amp * valueNoise((seed + Math.imul(o + 1, 0x9e3779b1)) | 0, x * freq, y * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

export function normalizeSeed(value: number | bigint | string): number {
  const b = typeof value === 'bigint' ? value : typeof value === 'number' ? BigInt(Math.trunc(value)) : BigInt(value);
  return Number(BigInt.asUintN(32, b));
}

export interface GeneratedColumn {
  height: number;
  biome: number;
  forageCap: number;
  forageStock: number;
}

/** The single source of truth for a column. Chunk generation and whole-world generation both call it. */
export function generateColumn(seed: number, x: number, z: number, size: number): GeneratedColumn {
  const waterLevel = 3;
  const sn = normalizeSeed(seed);
  const riverCenter =
    size * 0.52 +
    Math.sin(z * 0.023 + 1.2) * size * 0.072 +
    Math.sin(z * 0.058 + 0.4) * size * 0.025;
  const d = Math.abs(x + 0.5 - riverCenter);
  const n = fbm(sn ^ 0x1f123bb5, x * 0.018, z * 0.018);
  const n2 = fbm(sn ^ 0x3c6ef372, x * 0.056, z * 0.056);
  const moisture = fbm(sn ^ 0x5bd1e995, x * 0.034, z * 0.034);
  let elev = 3.0 + n * 7.5 + n2 * 2.3 + Math.pow(Math.min(1, d / size), 1.5) * 14;
  elev -= (1 - Math.min(1, d / 24)) * 2.6;

  let height = Math.round(Math.max(waterLevel + 1, Math.min(22, elev)));
  const riverHalf = 2.2 + n2 * 1.6;
  if (d < riverHalf) height = waterLevel - 1;
  else if (d < riverHalf + 1.8) height = Math.max(waterLevel + 1, Math.min(height, 6));

  if (height < waterLevel) {
    return { height, biome: 0, forageCap: 0, forageStock: 0 };
  }

  let biome: number;
  if (height >= 18) biome = 4;
  else if (height >= 12 && n2 > 0.53) biome = 4;
  else if (d < 11 && height <= 7) biome = 1;
  else if (moisture > 0.5 && height < 17) biome = 2;
  else if (moisture > 0.42) biome = 1;
  else biome = 3;

  const patch = 0.55 + n2 * 0.65;
  const caps = [0, 8.5, 10.5, 5.2, 1.8];
  const forageCap = biome === 4 ? Math.round(caps[biome] * patch * 10) / 10 : Math.round(caps[biome] * patch * 10) / 10;
  const forageStock = Math.round(forageCap * (0.68 + n2 * 0.18) * 100) / 100;
  return { height, biome, forageCap, forageStock };
}

export function generateWorld(seedInput: number | bigint | string, size = 256, chunkSize = 8): WorldMap {
  if (!Number.isInteger(size) || size < 16 || size > 1024) throw new Error(`world size must be 16..1024: ${size}`);
  if (!Number.isInteger(chunkSize) || chunkSize < 1 || size % chunkSize !== 0) {
    throw new Error(`chunkSize must divide size: ${chunkSize}`);
  }
  const seed = normalizeSeed(seedInput);
  const n = size * size;
  const heights = new Array<number>(n);
  const biomes = new Array<number>(n);
  const forageCap = new Array<number>(n);
  const forageStock = new Array<number>(n);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const idx = z * size + x;
      const c = generateColumn(seed, x, z, size);
      heights[idx] = c.height;
      biomes[idx] = c.biome;
      forageCap[idx] = c.forageCap;
      forageStock[idx] = c.forageStock;
    }
  }

  // Multi-source BFS from all water columns. Distances are deterministic integers, not per-step pathfinding.
  const waterLevel = 3;
  const waterDist = new Array<number>(n).fill(9999);
  const queue = new Int32Array(n);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < n; i++) {
    if (heights[i] < waterLevel) {
      waterDist[i] = 0;
      queue[qt++] = i;
    }
  }
  while (qh < qt) {
    const cur = queue[qh++];
    const cx = cur % size;
    const cz = Math.floor(cur / size);
    const nd = waterDist[cur] + 1;
    for (let k = 0; k < 4; k++) {
      const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
      const nz = cz + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
      const ni = nz * size + nx;
      if (waterDist[ni] > nd) {
        waterDist[ni] = nd;
        queue[qt++] = ni;
      }
    }
  }

  return { size, chunkSize, waterLevel, seed, heights, biomes, waterDist, forageCap, forageStock };
}

/**
 * Seeds every chunk from its world coordinate; no mutable global cursor, no dependency on visit order.
 * The returned slice is identical to the corresponding slice of generateWorld().
 */
export function generateChunk(seedInput: number | bigint | string, cx: number, cz: number, size = 256, chunkSize = 8) {
  const seed = normalizeSeed(seedInput);
  if (!Number.isInteger(cx) || !Number.isInteger(cz) || cx < 0 || cz < 0) throw new Error('bad chunk coordinates');
  if (cx * chunkSize >= size || cz * chunkSize >= size) throw new Error('chunk outside world');
  const heights: number[] = [];
  const biomes: number[] = [];
  const forageCap: number[] = [];
  const forageStock: number[] = [];
  for (let dz = 0; dz < chunkSize; dz++) {
    for (let dx = 0; dx < chunkSize; dx++) {
      const c = generateColumn(seed, cx * chunkSize + dx, cz * chunkSize + dz, size);
      heights.push(c.height);
      biomes.push(c.biome);
      forageCap.push(c.forageCap);
      forageStock.push(c.forageStock);
    }
  }
  return { cx, cz, chunkSize, heights, biomes, forageCap, forageStock };
}
