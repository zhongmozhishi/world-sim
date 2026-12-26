import { clamp } from './climate.js';
import type { WorldData } from './contracts.js';
import { HOURS_PER_DAY, TICKS_PER_DAY, TICKS_PER_YEAR } from './calendar.js';

/** 天气状态结构版本；快照验收时按此校验。 */
export const WEATHER_VERSION = 1;

export const SEASON_LABELS = ['春', '夏', '秋', '冬'] as const;

const DAYS_PER_YEAR = TICKS_PER_YEAR / TICKS_PER_DAY; // 360
const DAYS_PER_SEASON = DAYS_PER_YEAR / SEASON_LABELS.length; // 90
/** 暖峰出现在一年中的第 200 日附近（约 7 月中旬）。 */
const WARM_PEAK_DAY = 200;
/** 日最高温出现在 15 时，最低温在 03 时。 */
const WARM_PEAK_HOUR = 15;
const DIURNAL_AMPLITUDE_C = 3.2;
const ANNUAL_AMPLITUDE_NORTH_C = 14;
const ANNUAL_AMPLITUDE_SOUTH_C = 2;
const INITIAL_RELATIVE_HUMIDITY = 0.68;
const MIN_TEMPERATURE_C = -80;
const MAX_TEMPERATURE_C = 80;
/** qSat 的低温下限：低于 −40℃ 时按 −40℃ 的饱和水汽压夹取，避免极端值下溢。 */
const QSAT_FLOOR_TEMPERATURE_C = -40;
/** 初始风扰动的幅值（格/小时），保证 < 0.15。 */
const INITIAL_WIND_AMPLITUDE = 0.12;

export interface WeatherState {
  version: number;
  tick: number;
  cols: number;
  rows: number;
  temperatureC: number[];
  humidity: number[];
  cloud: number[];
  precipMmH: number[];
  windU: number[];
  windV: number[];
  rainMemoryMm: number[];
}

export interface WeatherSample {
  available: boolean;
  temperatureC: number | null;
  precipMmH: number;
  effectivePrecipMm: number;
  humidity: number | null;
  cloud: number | null;
  windU: number | null;
  windV: number | null;
  precipKind: 'none' | 'rain' | 'snow';
}

/**
 * 轻量天气摘要。任务 3 会把它接进 contracts.ts 的 Overview；先在天气内核导出，
 * 避免天气模块反向依赖 contracts 的具体视图类型。
 */
export interface WeatherOverview {
  tick: number;
  cols: number;
  rows: number;
  seasonIndex: number;
  seasonName: string;
  meanTemperatureC: number;
  minTemperatureC: number;
  maxTemperatureC: number;
  /** 正在降水（雨或雪）的粗格占比；按 precipMmH > 0.005 判定。 */
  wetFraction: number;
  meanCloud: number;
  rainCells: number;
  snowCells: number;
  /** 平均风速大小（格/小时），不是矢量平均。 */
  averageWind: number;
}

export interface WeatherGridCell {
  /** 块中心原始地形格的年均温 ℃；旧世界缺气候数组时为 12。 */
  temperatureC: number;
  /** 块中心原始地形格的年降水 mm；旧世界缺气候数组时为 800。 */
  precipitationMm: number;
  /** 块中心原始地形格的海拔（米）；缺 elevationMeters 时由 heights 换算。 */
  elevationMeters: number;
  /** 粗格覆盖块内的水格占比 0..1。 */
  waterFraction: number;
}

/** 粗格连续坐标上的双线性天气取样值。 */
export interface WeatherGridSample {
  temperatureC: number;
  humidity: number;
  cloud: number;
  precipMmH: number;
  windU: number;
  windV: number;
  rainMemoryMm: number;
  effectivePrecipMm: number;
}

export interface SeasonInfo {
  dayOfYear: number;
  seasonIndex: number;
  name: string;
  phase: number;
  diurnalPhase: number;
}

/**
 * 从 tick 推出季节与相位（纯函数，不读状态）。
 * 春=1–3 月、夏=4–6 月、秋=7–9 月、冬=10–12 月：每季 90 日，`seasonIndex = floor(dayOfYear/90)`。
 * 年相位与日相位是**可标定的首片默认曲线，不是实测气候学常数**：
 * 暖峰在第 200 日附近、日最高在 15 时。
 */
export function seasonAt(tick: number): SeasonInfo {
  const days = Math.floor(tick / TICKS_PER_DAY);
  const dayOfYear = ((days % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR;
  const seasonIndex = Math.floor(dayOfYear / DAYS_PER_SEASON);
  const hour = ((tick % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
  const phase = Math.cos((2 * Math.PI * (dayOfYear - WARM_PEAK_DAY)) / DAYS_PER_YEAR);
  const diurnalPhase = Math.cos((2 * Math.PI * (hour - WARM_PEAK_HOUR)) / HOURS_PER_DAY);
  return {
    dayOfYear,
    seasonIndex,
    name: SEASON_LABELS[seasonIndex] ?? SEASON_LABELS[0],
    phase,
    diurnalPhase
  };
}

/** 独立粗天气格的一边长度：默认 512 世界为 32×32，每格约 16 个地形格。 */
export function weatherGridSize(worldSize: number): number {
  return clamp(Math.round(worldSize / 16), 8, 32);
}

/**
 * Tetens 饱和比湿（g/kg）。低于 −40℃ 时按 −40℃ 夹取（首片防下溢默认）。
 * e_s = 6.112 · exp(17.67 T / (T + 243.5)) hPa
 * q_sat = 0.622 · e_s / (1013.25 − 0.378 e_s) · 1000
 */
export function qSat(T: number): number {
  const t = Math.max(T, QSAT_FLOOR_TEMPERATURE_C);
  const es = 6.112 * Math.exp((17.67 * t) / (t + 243.5));
  return ((0.622 * es) / (1013.25 - 0.378 * es)) * 1000;
}

/** 由 seed 与格坐标确定的 0..1 伪随机数；不消费 RandomSource，不调用 Math.random。 */
function hashCell(seed: number, x: number, y: number, salt: number): number {
  let h = ((seed >>> 0) ^ salt) >>> 0;
  h = Math.imul(h ^ Math.imul(x | 0, 0x27d4eb2d), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ Math.imul(y | 0, 0x165667b1), 0xc2b2ae35) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function coarseIndex(value: number, limit: number): number {
  if (!Number.isFinite(value)) return 0;
  return clamp(Math.floor(value), 0, Math.max(0, limit - 1));
}

function rawBlockBounds(worldSize: number, coarseCount: number, coarseIndex: number): { start: number; end: number } {
  const start = clamp(Math.floor((coarseIndex * worldSize) / coarseCount), 0, Math.max(0, worldSize - 1));
  const end = clamp(Math.floor(((coarseIndex + 1) * worldSize) / coarseCount), start + 1, worldSize);
  return { start, end };
}

/**
 * 帮助函数：取粗格 (x,z) 对应块的**中心原始格**气候采样，并统计块内水格占比。
 * `cols` 是粗格数（行数相同，世界为正方形）。旧世界缺少 temperatureC / precipitationMm 时
 * 以 12℃ / 800mm 兼容值填充；hasClimate=false 的回退规则由 weatherClimateAt 负责。
 */
export function weatherGridCell(world: WorldData, cols: number, x: number, z: number): WeatherGridCell {
  const size = world.size;
  const count = Math.max(1, Math.floor(cols));
  const col = coarseIndex(x, count);
  const row = coarseIndex(z, count);
  const rawX = clamp(Math.floor(((col + 0.5) * size) / count), 0, Math.max(0, size - 1));
  const rawZ = clamp(Math.floor(((row + 0.5) * size) / count), 0, Math.max(0, size - 1));
  const rawIndex = rawZ * size + rawX;

  const temperatureC = finiteOr(world.temperatureC?.[rawIndex], 12);
  const precipitationMm = finiteOr(world.precipitationMm?.[rawIndex], 800);

  let elevationMeters: number;
  if (Array.isArray(world.elevationMeters) && Number.isFinite(world.elevationMeters[rawIndex])) {
    elevationMeters = world.elevationMeters[rawIndex];
  } else if (Array.isArray(world.heights) && Number.isFinite(world.heights[rawIndex])) {
    elevationMeters = Math.max(0, world.heights[rawIndex] - (world.waterLevel - 1)) * 100;
  } else {
    elevationMeters = 0;
  }

  const bx = rawBlockBounds(size, count, col);
  const bz = rawBlockBounds(size, count, row);
  let water = 0;
  let total = 0;
  if (Array.isArray(world.heights)) {
    for (let gz = bz.start; gz < bz.end; gz++) {
      for (let gx = bx.start; gx < bx.end; gx++) {
        total++;
        if (world.heights[gz * size + gx] < world.waterLevel) water++;
      }
    }
  }
  const waterFraction = total > 0 ? water / total : 0;

  return { temperatureC, precipitationMm, elevationMeters, waterFraction };
}

function annualAmplitudeAtRow(row: number, rows: number): number {
  const southward = rows > 1 ? row / (rows - 1) : 0;
  return ANNUAL_AMPLITUDE_SOUTH_C + (ANNUAL_AMPLITUDE_NORTH_C - ANNUAL_AMPLITUDE_SOUTH_C) * (1 - southward);
}

/** 给定粗格与 tick 的季候目标温度 Tclim（不含当前天气异常）。 */
function seasonalTargetAt(
  world: WorldData,
  cols: number,
  rows: number,
  col: number,
  row: number,
  season: SeasonInfo
): number {
  const cell = weatherGridCell(world, cols, col, row);
  return cell.temperatureC + annualAmplitudeAtRow(row, rows) * season.phase + DIURNAL_AMPLITUDE_C * season.diurnalPhase;
}

/**
 * 由世界年均气候、种子相位与给定 tick 的季候目标创建初始天气场。
 * 不读取 RandomSource、不调用 Date/Math.random；同 world + tick 完全确定。
 */
export function createWeatherState(world: WorldData, tick = 0): WeatherState {
  const cols = weatherGridSize(world.size);
  const rows = cols;
  const n = cols * rows;
  const startTick = Number.isFinite(tick) ? Math.max(0, Math.floor(tick)) : 0;
  const season = seasonAt(startTick);
  const temperatureC = new Array<number>(n);
  const humidity = new Array<number>(n);
  const cloud = new Array<number>(n).fill(0);
  const precipMmH = new Array<number>(n).fill(0);
  const windU = new Array<number>(n);
  const windV = new Array<number>(n);
  const rainMemoryMm = new Array<number>(n);
  const seed = (world.seed ?? 0) >>> 0;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const cell = weatherGridCell(world, cols, col, row);
      const tclim = cell.temperatureC + annualAmplitudeAtRow(row, rows) * season.phase + DIURNAL_AMPLITUDE_C * season.diurnalPhase;
      temperatureC[i] = clamp(tclim, MIN_TEMPERATURE_C, MAX_TEMPERATURE_C);
      // 初始水汽未饱和：68% 饱和比湿（g/kg）。
      humidity[i] = INITIAL_RELATIVE_HUMIDITY * qSat(tclim);
      // 30 日水记忆的初始值 = 年降水 / 12（mm），不伪造早年天气史。
      rainMemoryMm[i] = cell.precipitationMm / 12;
      // 种子相位弱风：两个独立哈希通道映射到 ±0.12 格/小时，幅值 < 0.15。
      windU[i] = (hashCell(seed, col, row, 0x9e3779b9) * 2 - 1) * INITIAL_WIND_AMPLITUDE;
      windV[i] = (hashCell(seed, col, row, 0x85ebca6b) * 2 - 1) * INITIAL_WIND_AMPLITUDE;
    }
  }

  return {
    version: WEATHER_VERSION,
    tick: startTick,
    cols,
    rows,
    temperatureC,
    humidity,
    cloud,
    precipMmH,
    windU,
    windV,
    rainMemoryMm
  };
}

function sampleBilinear(field: readonly number[], cols: number, rows: number, x: number, y: number): number {
  const cx = clamp(Number.isFinite(x) ? x : 0, 0, cols - 1);
  const cy = clamp(Number.isFinite(y) ? y : 0, 0, rows - 1);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(x0 + 1, cols - 1);
  const y1 = Math.min(y0 + 1, rows - 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const top = field[y0 * cols + x0] * (1 - fx) + field[y0 * cols + x1] * fx;
  const bottom = field[y1 * cols + x0] * (1 - fx) + field[y1 * cols + x1] * fx;
  return top * (1 - fy) + bottom * fy;
}

/**
 * 粗格连续坐标上的双线性取样（边界夹紧）。x 为列方向、z 为行方向，单位是粗格；
 * 例如 x=2.5, z=5.5 取粗格 (2,5)、(3,5)、(2,6)、(3,6) 的四格平均。
 */
export function weatherGridSample(world: WorldData, state: WeatherState, x: number, z: number): WeatherGridSample {
  const { cols, rows } = state;
  const temperatureC = sampleBilinear(state.temperatureC, cols, rows, x, z);
  const humidity = sampleBilinear(state.humidity, cols, rows, x, z);
  const cloud = sampleBilinear(state.cloud, cols, rows, x, z);
  const precipMmH = sampleBilinear(state.precipMmH, cols, rows, x, z);
  const windU = sampleBilinear(state.windU, cols, rows, x, z);
  const windV = sampleBilinear(state.windV, cols, rows, x, z);
  const rainMemoryMm = sampleBilinear(state.rainMemoryMm, cols, rows, x, z);
  return {
    temperatureC,
    humidity,
    cloud,
    precipMmH,
    windU,
    windV,
    rainMemoryMm,
    effectivePrecipMm: 12 * rainMemoryMm
  };
}

/** 全场温度算术平均（℃）。 */
export function meanWeatherTemperature(state: WeatherState): number {
  const values = state.temperatureC;
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}
