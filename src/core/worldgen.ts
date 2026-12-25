import { type WorldData } from './contracts.js';

export interface BasinInfo {
  id: number;
  /** The low point where this basin's runoff collects. */
  outletCell: number;
  x: number;
  z: number;
  catchmentCells: number;
  lakeCells: number;
  channelCells: number;
}

export interface WorldMap extends WorldData {
  /** Current forage stock per column; integer-friendly float, depleted by gatherers and regrown at dawn. */
  forageStock: number[];
  /** Seed-derived watersheds that actually hold visible water. Derived from terrain runoff, not hand-drawn paths. */
  basins: BasinInfo[];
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

const WATER_LEVEL = 3;
const ELEVATION_METERS_PER_LEVEL = 100;
const MAX_HEIGHT_LEVEL = 34;
const FORAGE_CAPS = [0, 8.5, 10.5, 5.2, 1.8, 0];
const FLOW_NEIGHBORS: Array<[number, number, number]> = [
  [-1, -1, Math.SQRT2],
  [0, -1, 1],
  [1, -1, Math.SQRT2],
  [-1, 0, 1],
  [1, 0, 1],
  [-1, 1, Math.SQRT2],
  [0, 1, 1],
  [1, 1, Math.SQRT2]
];

interface BasinSeed {
  /** Seed-selected lowland that is deepened into a lake basin. */
  x: number;
  z: number;
  radius: number;
  depth: number;
}

function baseElevation(sn: number, x: number, z: number): { elevation: number; detail: number; moisture: number } {
  const n = fbm(sn ^ 0x1f123bb5, x * 0.018, z * 0.018);
  const detail = fbm(sn ^ 0x3c6ef372, x * 0.056, z * 0.056);
  const moisture = fbm(sn ^ 0x5bd1e995, x * 0.034, z * 0.034);
  return { elevation: 3.2 + n * 7.8 + detail * 1.9, detail, moisture };
}

/** Smooth 0..1 ramp for the low-frequency mountain-range mask. */
function ramp(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/**
 * Uplift that is independent of the gentle lowland noise. Ridged noise makes a connected
 * highland chain instead of uniformly roughening every hill. Basin floors are excluded so
 * the seeded settlement lowlands remain open; runoff is still recomputed later on raw[].
 */
function mountainUplift(sn: number, x: number, z: number, basins: BasinSeed[]): number {
  const rangeSample = fbm(sn ^ 0x7f4a7c15, x * 0.0105, z * 0.0105);
  const rangeMask = ramp(0.43, 0.67, rangeSample);
  if (rangeMask <= 0) return 0;
  const ridgeSample = fbm(sn ^ 0x1f83d9ab, x * 0.0205, z * 0.0205);
  const ridge = 1 - Math.abs(ridgeSample * 2 - 1);
  let basinFactor = 1;
  for (const b of basins) {
    const dx = x - b.x;
    const dz = z - b.z;
    const sigma = b.radius * 2.05;
    const influence = Math.exp(-(dx * dx + dz * dz) / (2 * sigma * sigma));
    if (influence > 1e-5) basinFactor *= 1 - influence;
  }
  return rangeMask * Math.pow(ridge, 1.9) * 24 * basinFactor;
}

/**
 * Pick broad lowlands from a seed-dependent field and deepen them into basins.
 * Nothing here depends on a sine curve or a fixed river position.
 */
function chooseBasinSeeds(sn: number, size: number): BasinSeed[] {
  const target = size >= 384 ? 5 : size >= 96 ? 4 : 3;
  const candidates: Array<{ x: number; z: number; score: number; order: number }> = [];
  for (let i = 0; i < 160; i++) {
    const x = (0.12 + 0.76 * hash2(sn, i, 0x51ed270b)) * size;
    const z = (0.12 + 0.76 * hash2(sn, i, 0x7f4a7c15)) * size;
    const score = fbm(sn ^ 0x6a09e667, x * 0.009, z * 0.009);
    candidates.push({ x, z, score, order: i });
  }
  candidates.sort((a, b) => a.score - b.score || a.order - b.order);
  const chosen: Array<{ x: number; z: number }> = [];
  let separation = size * (target >= 4 ? 0.22 : 0.25);
  for (let pass = 0; pass < 3 && chosen.length < target; pass++) {
    for (const c of candidates) {
      if (chosen.length >= target) break;
      if (chosen.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < separation)) continue;
      if (chosen.some((q) => q.x === c.x && q.z === c.z)) continue;
      chosen.push({ x: c.x, z: c.z });
    }
    separation *= 0.62;
  }
  return chosen.map((q, i) => {
    const x = Math.floor(q.x) + 0.5;
    const z = Math.floor(q.z) + 0.5;
    const base = baseElevation(sn, x, z).elevation;
    const jitter = hash2(sn, i, 0x3d1c4f77);
    return {
      x,
      z,
      radius: size * (0.046 + 0.026 * jitter),
      depth: Math.max(5.5, base - 0.6 + 2.2 * hash2(sn, i, 0x6b8b4567))
    };
  });
}

function carveBasinElevation(sn: number, x: number, z: number, basins: BasinSeed[]): { elevation: number; detail: number; moisture: number } {
  const sample = baseElevation(sn, x, z);
  let elevation = sample.elevation + mountainUplift(sn, x, z, basins);
  for (const b of basins) {
    const dx = x - b.x;
    const dz = z - b.z;
    elevation -= b.depth * Math.exp(-(dx * dx + dz * dz) / (2 * b.radius * b.radius));
  }
  return { elevation, detail: sample.detail, moisture: sample.moisture };
}

function paintDisc(mask: Uint8Array, size: number, cx: number, cz: number, radius: number, kind: number): void {
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(size - 1, Math.floor(cx + radius));
  const z0 = Math.max(0, Math.floor(cz - radius));
  const z1 = Math.min(size - 1, Math.floor(cz + radius));
  const rr = radius * radius;
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dz = z + 0.5 - cz;
      if (dx * dx + dz * dz > rr) continue;
      const i = z * size + x;
      if (mask[i] < kind) mask[i] = kind;
    }
  }
}

function paintStream(mask: Uint8Array, size: number, x1: number, z1: number, x2: number, z2: number, radius: number): void {
  const distance = Math.hypot(x2 - x1, z2 - z1);
  const steps = Math.max(1, Math.ceil(distance / Math.max(0.35, radius * 0.7)));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    paintDisc(mask, size, x1 + (x2 - x1) * t, z1 + (z2 - z1) * t, radius, 1);
  }
}

interface BuiltWorld {
  world: WorldMap;
  /** Detailed per-column samples only used while building; kept out of public WorldData. */
  detail: Float32Array;
  moisture: Float32Array;
}

function buildWorld(seedInput: number | bigint | string, size: number): BuiltWorld {
  if (!Number.isInteger(size) || size < 16 || size > 1024) throw new Error(`world size must be 16..1024: ${size}`);
  const seed = normalizeSeed(seedInput);
  const n = size * size;
  const basins = chooseBasinSeeds(seed, size);
  const raw = new Float64Array(n);
  const detail = new Float32Array(n);
  const moisture = new Float32Array(n);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const i = z * size + x;
      const c = carveBasinElevation(seed, x + 0.5, z + 0.5, basins);
      raw[i] = c.elevation;
      detail[i] = c.detail;
      moisture[i] = c.moisture;
    }
  }

  // Runoff: steepest-descent flow directions (D8), then accumulate upstream area.
  const down = new Int32Array(n).fill(-1);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const i = z * size + x;
      const here = raw[i];
      let best = -1;
      let bestSlope = 0;
      for (const [dx, dz, dist] of FLOW_NEIGHBORS) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        const j = nz * size + nx;
        const drop = here - raw[j];
        if (drop <= 0) continue;
        const slope = drop / dist;
        if (slope > bestSlope) {
          bestSlope = slope;
          best = j;
        }
      }
      down[i] = best;
    }
  }
  const order = new Int32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.sort((a, b) => raw[b] - raw[a] || a - b);
  const accum = new Float32Array(n).fill(1);
  for (let k = 0; k < n; k++) {
    const i = order[k];
    const to = down[i];
    if (to >= 0) accum[to] += accum[i];
  }

  // Attribute every cell to the low point where its runoff ends.
  const root = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (root[i] !== -1) continue;
    const path: number[] = [];
    let cur = i;
    while (root[cur] === -1 && down[cur] !== -1) {
      path.push(cur);
      cur = down[cur];
    }
    let r: number;
    if (root[cur] !== -1) r = root[cur];
    else {
      r = cur;
      root[cur] = cur;
    }
    for (const p of path) root[p] = r;
    if (root[i] === -1) root[i] = r;
  }

  // Keep only the principal basins (one per seeded lowland). The noise field has many tiny pits;
  // they are real local sinks, but must not turn the whole map into a honeycomb of ponds.
  const channelCut = Math.max(24, Math.floor(n * 0.00055));
  const majorSinks: number[] = [];
  for (let i = 0; i < n; i++) {
    if (down[i] === -1 && accum[i] >= channelCut) majorSinks.push(i);
  }
  majorSinks.sort((a, b) => accum[b] - accum[a] || a - b);
  // A single bowl can contain several tiny disconnected pits. They belong to one landscape basin,
  // not to five separate watersheds, so require outlets to be meaningfully apart.
  const mainSinks: number[] = [];
  const minOutletGap = size * 0.11;
  for (const sink of majorSinks) {
    if (mainSinks.length >= basins.length) break;
    const sx = sink % size;
    const sz = Math.floor(sink / size);
    const separate = mainSinks.every((other) => {
      const ox = other % size;
      const oz = Math.floor(other / size);
      return (sx - ox) ** 2 + (sz - oz) ** 2 >= minOutletGap ** 2;
    });
    if (separate) mainSinks.push(sink);
  }
  const mainCount = mainSinks.length;
  const basinIndexBySink = new Map<number, number>();
  for (let k = 0; k < mainCount; k++) basinIndexBySink.set(mainSinks[k], k);

  const waterKind = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (accum[i] < channelCut) continue;
    if (!basinIndexBySink.has(root[i])) continue;
    const x = (i % size) + 0.5;
    const z = Math.floor(i / size) + 0.5;
    const radius = Math.max(0.52, Math.min(3.8, 0.28 + 0.36 * Math.log2(accum[i] / channelCut + 1)));
    paintDisc(waterKind, size, x, z, radius, 1);
    const to = down[i];
    if (to >= 0) {
      paintStream(
        waterKind,
        size,
        x,
        z,
        (to % size) + 0.5,
        Math.floor(to / size) + 0.5,
        radius
      );
    }
  }

  for (const sink of mainSinks) {
    const x = (sink % size) + 0.5;
    const z = Math.floor(sink / size) + 0.5;
    const lakeRadius = Math.min(size * 0.075, Math.max(1.2, 0.09 * Math.sqrt(accum[sink])));
    paintDisc(waterKind, size, x, z, lakeRadius, 2);
  }
  // Low points inside a bowl are water too, even outside the stamped channel/lake discs.
  for (let i = 0; i < n; i++) {
    if (raw[i] < WATER_LEVEL && basinIndexBySink.has(root[i])) waterKind[i] = 2;
  }

  const heights = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    heights[i] =
      waterKind[i] > 0
        ? WATER_LEVEL - 1
        : Math.max(WATER_LEVEL + 1, Math.min(MAX_HEIGHT_LEVEL, Math.round(raw[i])));
  }

  // Altitude is measured from the lake surface (0 m). A 100 m layer is intentionally a
  // vertical exaggeration in the block model, but the climate inputs use this metre value.
  const elevationMeters = new Array<number>(n);
  const temperatureC = new Array<number>(n);
  const precipitationMm = new Array<number>(n);
  const climateZones = new Array<number>(n);
  for (let z = 0; z < size; z++) {
    const southward = size > 1 ? z / (size - 1) : 0;
    for (let x = 0; x < size; x++) {
      const i = z * size + x;
      const altitude = Math.max(0, heights[i] - (WATER_LEVEL - 1)) * ELEVATION_METERS_PER_LEVEL;
      elevationMeters[i] = altitude;
      const anomaly = (fbm(seed ^ 0x6c8e9cf5, x * 0.009, z * 0.009) - 0.5) * 3.4;
      const seaLevelTemp = 12 + 8 * southward + anomaly;
      const temp = Math.round((seaLevelTemp - (altitude / 1000) * 6.5) * 10) / 10;
      temperatureC[i] = temp;
      const upwind = x > 0 ? raw[i - 1] : raw[i];
      const lift = Math.max(0, raw[i] - upwind);
      const sink = Math.max(0, upwind - raw[i]);
      const rain = 180 + moisture[i] * 1250 + (detail[i] - 0.5) * 160 + Math.min(700, lift * 110) - Math.min(280, sink * 40);
      precipitationMm[i] = Math.round(Math.max(80, Math.min(3000, rain)));
      if (heights[i] < WATER_LEVEL) climateZones[i] = 0;
      else if (temp <= 0) climateZones[i] = 1;
      else if (temp < 4) climateZones[i] = 2;
      else if (temp < 10) climateZones[i] = 3;
      else if (temp < 15) climateZones[i] = 4;
      else climateZones[i] = 5;
    }
  }

  // Multi-source BFS from every water cell (lakes, streams and ponds). Every land cell sees its nearest water.
  const waterDist = new Array<number>(n).fill(9999);
  const queue = new Int32Array(n);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < n; i++) {
    if (heights[i] < WATER_LEVEL) {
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

  const biomes = new Array<number>(n);
  const forageCap = new Array<number>(n);
  const forageStock = new Array<number>(n);
  let snowLineMeters: number | null = null;
  for (let i = 0; i < n; i++) {
    const h = heights[i];
    if (h < WATER_LEVEL) {
      biomes[i] = 0;
      continue;
    }
    let biome: number;
    if (temperatureC[i] <= 0) biome = 5;
    else if (h >= 22 || (h >= 15 && detail[i] > 0.55)) biome = 4;
    else if (waterDist[i] <= 12 && h <= 8) biome = 1;
    else if (precipitationMm[i] >= 760 && h < 20) biome = 2;
    else if (precipitationMm[i] >= 520) biome = 1;
    else biome = 3;
    biomes[i] = biome;
    if (biome === 5 && (snowLineMeters === null || elevationMeters[i] < snowLineMeters)) {
      snowLineMeters = elevationMeters[i];
    }
    const patch = 0.55 + detail[i] * 0.65;
    forageCap[i] = Math.round(FORAGE_CAPS[biome] * patch * 10) / 10;
    forageStock[i] = Math.round(forageCap[i] * (0.68 + detail[i] * 0.18) * 100) / 100;
  }

  // Tabulate visible water and upstream area per principal basin.
  const catchment = new Array<number>(mainCount).fill(0);
  const lakeCells = new Array<number>(mainCount).fill(0);
  const channelCells = new Array<number>(mainCount).fill(0);
  for (let i = 0; i < n; i++) {
    const idx = basinIndexBySink.get(root[i]);
    if (idx === undefined) continue;
    catchment[idx]++;
    if (waterKind[i] === 1) channelCells[idx]++;
    else if (waterKind[i] === 2) lakeCells[idx]++;
  }
  const basinInfos: BasinInfo[] = mainSinks.map((sink, i) => ({
    id: i + 1,
    outletCell: sink,
    x: (sink % size) + 0.5,
    z: Math.floor(sink / size) + 0.5,
    catchmentCells: catchment[i],
    lakeCells: lakeCells[i],
    channelCells: channelCells[i]
  }));

  if (!heights.some((h) => h < WATER_LEVEL) || !heights.some((h) => h >= WATER_LEVEL)) {
    throw new Error(`seed ${seed} produced a world without both water and land`);
  }
  return {
    world: {
      size,
      chunkSize: 1,
      waterLevel: WATER_LEVEL,
      seed,
      heights,
      biomes,
      waterDist,
      forageCap,
      forageStock,
      elevationMeters,
      temperatureC,
      precipitationMm,
      climateZones,
      snowLineMeters,
      basins: basinInfos
    },
    detail,
    moisture
  };
}

export function generateWorld(seedInput: number | bigint | string, size = 256, chunkSize = 8): WorldMap {
  if (!Number.isInteger(size) || size < 16 || size > 1024) throw new Error(`world size must be 16..1024: ${size}`);
  if (!Number.isInteger(chunkSize) || chunkSize < 1 || size % chunkSize !== 0) {
    throw new Error(`chunkSize must divide size: ${chunkSize}`);
  }
  const world = buildWorld(seedInput, size).world;
  world.chunkSize = chunkSize;
  return world;
}

/**
 * Compatibility accessor for a single column. The generated surface is a whole-world product now,
 * because river networks and basin IDs come from runoff over the entire terrain.
 */
export function generateColumn(seed: number, x: number, z: number, size: number): GeneratedColumn {
  if (!Number.isInteger(x) || !Number.isInteger(z) || x < 0 || z < 0 || x >= size || z >= size) throw new Error('column outside world');
  const w = generateWorld(seed, size, size % 8 === 0 ? 8 : 1);
  const i = z * size + x;
  return { height: w.heights[i], biome: w.biomes[i], forageCap: w.forageCap[i], forageStock: w.forageStock[i] };
}

/**
 * Chunk contents are still identical to the same slice of the full world, without traversal state.
 * A whole-world drainage pass is needed before any chunk can know its streams.
 */
export function generateChunk(seedInput: number | bigint | string, cx: number, cz: number, size = 256, chunkSize = 8) {
  const seed = normalizeSeed(seedInput);
  if (!Number.isInteger(cx) || !Number.isInteger(cz) || cx < 0 || cz < 0) throw new Error('bad chunk coordinates');
  if (cx * chunkSize >= size || cz * chunkSize >= size) throw new Error('chunk outside world');
  const world = generateWorld(seed, size, chunkSize);
  const heights: number[] = [];
  const biomes: number[] = [];
  const forageCap: number[] = [];
  const forageStock: number[] = [];
  for (let dz = 0; dz < chunkSize; dz++) {
    for (let dx = 0; dx < chunkSize; dx++) {
      const i = (cz * chunkSize + dz) * size + cx * chunkSize + dx;
      heights.push(world.heights[i]);
      biomes.push(world.biomes[i]);
      forageCap.push(world.forageCap[i]);
      forageStock.push(world.forageStock[i]);
    }
  }
  return { cx, cz, chunkSize, heights, biomes, forageCap, forageStock };
}
