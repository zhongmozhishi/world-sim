import { clamp, climateAt, climateFactors } from './climate.js';
import type { ClimateFactors } from './climate.js';
import type { WorldData } from './contracts.js';
import { HOURS_PER_DAY, TICKS_PER_DAY, TICKS_PER_YEAR } from './calendar.js';

/** 天气状态结构版本；快照验收时按此校验。 */
export const WEATHER_VERSION = 1;

export const SEASON_LABELS = ['春', '夏', '秋', '冬'] as const;

/**
 * 天气内核的全部可调常数。
 * 以下数值是**可标定的首片默认，不是实测气象常数**：只为在 30 日尺度上产生
 * 季节/昼夜变化、风、云、雨与旱涝的可见规律，不追求再分析资料精度。
 * 任何一次步进都保持「蒸散 → 凝结成云（放潜热）→ 云超临界转雨 → 水记忆」的因果链。
 */
export const WEATHER_PARAMS = {
  // —— 季候与昼夜目标（可标定首片默认，不是实测气象常数）——
  warmPeakDay: 200,
  warmPeakHour: 15,
  annualAmplitudeNorthC: 14,
  annualAmplitudeSouthC: 2,
  diurnalAmplitudeC: 3.2,
  minTemperatureC: -80,
  maxTemperatureC: 80,
  // qSat 的低温下限：低于 −40℃ 时按 −40℃ 的饱和水汽压夹取，避免极端值下溢。
  qSatFloorTemperatureC: -40,
  initialRelativeHumidity: 0.68,
  initialWindAmplitude: 0.12,
  // —— 粗网格与兼容值 ——
  cellsPerWeatherCell: 16,
  minWeatherGrid: 8,
  maxWeatherGrid: 32,
  fallbackTemperatureC: 12,
  fallbackPrecipitationMm: 800,
  // —— 一步时间积分（Δt = 1 小时）——
  relaxationHours: 18,
  temperatureDiffusion: 0.06,
  humidityDiffusion: 0.06,
  cloudDiffusion: 0.1,
  // E = kEvap * wet * max(0, qSat(T) - q)（g/kg 每小时）。标定目标：30 日短模拟里蒸发与
  // 昼夜/地形冷却此消彼长，云和雨有区域与时段差异。取 1.4 这类偏大值时湿空气几乎处处常年
  // 饱和，云水刚过临界就处处毛毛雨（wetFraction 长期 >0.9）；取 0.1 又太干，测试小世界
  // 头 24 小时连 cloud>0.25 都到不了。0.45 让第 23 小时首次成云、随后反复有晴有雨。
  kEvapPerHour: 0.45,
  // C = min(q, max(0, q - qSat(T)) / condensationHours)，乘上迎风坡增凝系数。
  condensationHours: 2,
  // R = max(0, cloud - cloudCrit) / rainHours；降水 = precipMmPerCloud * R。
  // 取 2 而不是 4：云水过临界后更快转成一阵雨，雨后云量回落到临界附近，出现干湿交替；
  // 取 4 时云水长时间悬在 0.25 上方，几乎处处持续毛毛雨（wetFraction 均值 >0.9）。
  rainHours: 2,
  cloudCrit: 0.25,
  precipMmPerCloud: 12,
  // 潜热：每凝结 1 g/kg 升温 2.5℃（近似）。
  latentHeatCPerGkg: 2.5,
  rainMemoryHours: 720,
  // —— 气压—风 ——
  pressureTempGrad: 0.55,
  windGain: 0.55,
  windDrag: 0.16,
  maxWind: 0.9,
  // —— 地形抬升：lift = max(0, u·∂h/∂x + v·∂h/∂z)，单位米/小时 ——
  orographicCoolingCPerMeter: 0.0015,
  maxOrographicCoolingC: 0.6,
  orographicCondenseGainPerMeter: 0.02,
  maxOrographicCondenseBoost: 2.5,
  // —— 取样诊断 ——
  precipThresholdMmH: 0.005
} as const;

const DAYS_PER_YEAR = TICKS_PER_YEAR / TICKS_PER_DAY; // 360
const DAYS_PER_SEASON = DAYS_PER_YEAR / SEASON_LABELS.length; // 90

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
  const phase = Math.cos((2 * Math.PI * (dayOfYear - WEATHER_PARAMS.warmPeakDay)) / DAYS_PER_YEAR);
  const diurnalPhase = Math.cos((2 * Math.PI * (hour - WEATHER_PARAMS.warmPeakHour)) / HOURS_PER_DAY);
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
  return clamp(
    Math.round(worldSize / WEATHER_PARAMS.cellsPerWeatherCell),
    WEATHER_PARAMS.minWeatherGrid,
    WEATHER_PARAMS.maxWeatherGrid
  );
}

/**
 * Tetens 饱和比湿（g/kg）。低于 −40℃ 时按 −40℃ 夹取（首片防下溢默认）。
 * e_s = 6.112 · exp(17.67 T / (T + 243.5)) hPa
 * q_sat = 0.622 · e_s / (1013.25 − 0.378 e_s) · 1000
 */
export function qSat(T: number): number {
  const t = Math.max(T, WEATHER_PARAMS.qSatFloorTemperatureC);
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

  const temperatureC = finiteOr(world.temperatureC?.[rawIndex], WEATHER_PARAMS.fallbackTemperatureC);
  const precipitationMm = finiteOr(world.precipitationMm?.[rawIndex], WEATHER_PARAMS.fallbackPrecipitationMm);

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
  const { annualAmplitudeSouthC, annualAmplitudeNorthC } = WEATHER_PARAMS;
  return annualAmplitudeSouthC + (annualAmplitudeNorthC - annualAmplitudeSouthC) * (1 - southward);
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
  return (
    cell.temperatureC +
    annualAmplitudeAtRow(row, rows) * season.phase +
    WEATHER_PARAMS.diurnalAmplitudeC * season.diurnalPhase
  );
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
      const tclim = seasonalTargetAt(world, cols, rows, col, row, season);
      temperatureC[i] = clamp(tclim, WEATHER_PARAMS.minTemperatureC, WEATHER_PARAMS.maxTemperatureC);
      // 初始水汽未饱和：68% 饱和比湿（g/kg）。
      humidity[i] = WEATHER_PARAMS.initialRelativeHumidity * qSat(tclim);
      // 30 日水记忆的初始值 = 年降水 / 12（mm），不伪造早年天气史。
      rainMemoryMm[i] = cell.precipitationMm / 12;
      // 种子相位弱风：两个独立哈希通道映射到 ±0.12 格/小时，幅值 < 0.15。
      windU[i] = (hashCell(seed, col, row, 0x9e3779b9) * 2 - 1) * WEATHER_PARAMS.initialWindAmplitude;
      windV[i] = (hashCell(seed, col, row, 0x85ebca6b) * 2 - 1) * WEATHER_PARAMS.initialWindAmplitude;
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

function cloneWeatherState(state: WeatherState): WeatherState {
  return {
    version: state.version,
    tick: state.tick,
    cols: state.cols,
    rows: state.rows,
    temperatureC: state.temperatureC.slice(),
    humidity: state.humidity.slice(),
    cloud: state.cloud.slice(),
    precipMmH: state.precipMmH.slice(),
    windU: state.windU.slice(),
    windV: state.windV.slice(),
    rainMemoryMm: state.rainMemoryMm.slice()
  };
}

/**
 * 每场的 5 点扩散：`new[i] = (1 - alpha) * field[i] + alpha * mean(四邻)`。
 * 边界以夹紧下标重复自身（零通量），常数场严格保持常数（守恒）。
 */
function diffuseField(field: readonly number[], cols: number, rows: number, alpha: number): number[] {
  const out = new Array<number>(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const up = field[Math.max(0, row - 1) * cols + col];
      const down = field[Math.min(rows - 1, row + 1) * cols + col];
      const left = field[row * cols + Math.max(0, col - 1)];
      const right = field[row * cols + Math.min(cols - 1, col + 1)];
      out[i] = (1 - alpha) * field[i] + alpha * ((up + down + left + right) / 4);
    }
  }
  return out;
}

/** 夹边界的中心差分：内部用 (f[i+1]-f[i-1])/2，边界退化为单侧差（分母 1）。 */
function centralDiff(
  field: ArrayLike<number>,
  cols: number,
  rows: number,
  col: number,
  row: number
): { dx: number; dy: number } {
  const cLo = Math.max(0, col - 1);
  const cHi = Math.min(cols - 1, col + 1);
  const rLo = Math.max(0, row - 1);
  const rHi = Math.min(rows - 1, row + 1);
  const dx = cHi > cLo ? (field[row * cols + cHi] - field[row * cols + cLo]) / (cHi - cLo) : 0;
  const dy = rHi > rLo ? (field[rHi * cols + col] - field[rLo * cols + col]) / (rHi - rLo) : 0;
  return { dx, dy };
}

/**
 * 恰推进 1 小时（Δt = 1）的内部步进。顺序固定：
 * 旧风半拉格朗日平流 → 5 点扩散 → 季候松弛 + 地形抬升 → 蒸散 → 凝结成云（潜热）→ 云转雨
 * → 水记忆 → 气压梯度风。不读取外部状态、不掷骰子、不修改 prev 的任何数组。
 */
function stepWeatherOnce(world: WorldData, prev: WeatherState, nextTick: number): WeatherState {
  const P = WEATHER_PARAMS;
  const cols = prev.cols;
  const rows = prev.rows;
  const n = cols * rows;
  const oldT = prev.temperatureC;
  const oldQ = prev.humidity;
  const oldC = prev.cloud;
  const oldU = prev.windU;
  const oldV = prev.windV;
  const oldRain = prev.rainMemoryMm;

  // 1) 半拉格朗日上游平流：沿流线回看 (col - u·Δt, row - v·Δt) 做双线性插值，边界夹紧。
  //    windU 沿列（+x）吹、windV 沿行（+y，向南）吹，单位「粗格/小时」。
  const advT = new Array<number>(n);
  const advQ = new Array<number>(n);
  const advCloud = new Array<number>(n);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const u = oldU[i];
      const v = oldV[i];
      const sx = col - u;
      const sy = row - v;
      advT[i] = sampleBilinear(oldT, cols, rows, sx, sy);
      advQ[i] = sampleBilinear(oldQ, cols, rows, sx, sy);
      advCloud[i] = sampleBilinear(oldC, cols, rows, sx, sy);
    }
  }

  // 2) 三场 5 点扩散（小权重，常数场不变）。
  const T = diffuseField(advT, cols, rows, P.temperatureDiffusion);
  const q = diffuseField(advQ, cols, rows, P.humidityDiffusion);
  const cloud = diffuseField(advCloud, cols, rows, P.cloudDiffusion);

  // 3) 地表字段（粗格均值/块中心气候/块内水格占比/海拔）与季候目标。
  const season = seasonAt(nextTick);
  const cellT = new Array<number>(n);
  const cellPrecip = new Array<number>(n);
  const cellElev = new Array<number>(n);
  const cellWater = new Array<number>(n);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const cell = weatherGridCell(world, cols, col, row);
      cellT[i] = cell.temperatureC;
      cellPrecip[i] = cell.precipitationMm;
      cellElev[i] = cell.elevationMeters;
      cellWater[i] = cell.waterFraction;
    }
  }

  const stateT = new Array<number>(n);
  const stateQ = new Array<number>(n);
  const stateCloud = new Array<number>(n);
  const statePrecip = new Array<number>(n);
  const stateRain = new Array<number>(n);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;

      // 3a) 回到本地季候目标：T += (Tclim - T)/τT。
      const tclim =
        cellT[i] + annualAmplitudeAtRow(row, rows) * season.phase + P.diurnalAmplitudeC * season.diurnalPhase;
      let t = T[i] + (tclim - T[i]) / P.relaxationHours;
      let qv = q[i];
      let cw = cloud[i];

      // 3b) 地形抬升：lift = max(0, u·∂h/∂x + v·∂h/∂z)（米/小时，风沿高度梯度吹向高处为上坡）。
      //     只用旧状态平流风（u/v 是平流风矢量）；非水格才抬升；差分夹边界。
      let lift = 0;
      if (cellWater[i] < 0.5) {
        const slope = centralDiff(cellElev, cols, rows, col, row);
        lift = Math.max(0, oldU[i] * slope.dx + oldV[i] * slope.dy);
      }
      // 上坡空气绝热冷却（上限小）与迎风坡增凝（上限小）。
      t -= Math.min(P.orographicCoolingCPerMeter * lift, P.maxOrographicCoolingC);
      const condenseBoost = 1 + Math.min(P.orographicCondenseGainPerMeter * lift, P.maxOrographicCondenseBoost - 1);

      // 3c) 地表蒸散：水格全湿；rainMemory 多则更湿；低温上限由 qSat 自然体现。
      const wet = clamp(
        0.3 + 0.7 * cellWater[i] + (0.35 * oldRain[i]) / (cellPrecip[i] / 12 + 1e-6),
        0,
        1
      );
      qv += P.kEvapPerHour * wet * Math.max(0, qSat(t) - qv);

      // 3d) 凝结与潜热：先 q += E（可短暂过饱和），再按超出 qSat 的部分成云放热；
      //     凝结后才把 q 夹回 ≤ 0.999 qSat(T)。
      const c = Math.min(qv, (Math.max(0, qv - qSat(t)) / P.condensationHours) * condenseBoost);
      qv -= c;
      cw += c;
      t += P.latentHeatCPerGkg * c;
      qv = Math.min(qv, 0.999 * qSat(t));

      // 3e) 云转雨：只有云水超过临界值才下雨；降水进入一小时诊断量。
      const r = Math.max(0, cw - P.cloudCrit) / P.rainHours;
      cw -= r;
      const precip = P.precipMmPerCloud * r;

      // 3f) 30 日水记忆（mm）：把逐时降水积累成等效年降水。
      const rainMemory = (1 - 1 / P.rainMemoryHours) * oldRain[i] + precip;

      stateT[i] = clamp(t, P.minTemperatureC, P.maxTemperatureC);
      stateQ[i] = Math.max(0, qv);
      stateCloud[i] = Math.max(0, cw);
      statePrecip[i] = Math.max(0, precip);
      stateRain[i] = Math.max(0, rainMemory);
    }
  }

  // 4) 气压—地转—摩擦风：P = 1013 - cP*(T - meanT)；u_g = -K ∂P/∂y，v_g = K ∂P/∂x。
  const meanT = meanWeatherTemperature({ ...prev, temperatureC: stateT });
  const pressure = new Array<number>(n);
  for (let i = 0; i < n; i++) pressure[i] = 1013 - P.pressureTempGrad * (stateT[i] - meanT);

  const stateU = new Array<number>(n);
  const stateV = new Array<number>(n);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const dP = centralDiff(pressure, cols, rows, col, row);
      const uGeostrophic = -P.windGain * dP.dy;
      const vGeostrophic = P.windGain * dP.dx;
      let wu = (1 - P.windDrag) * oldU[i] + P.windDrag * uGeostrophic;
      let wv = (1 - P.windDrag) * oldV[i] + P.windDrag * vGeostrophic;
      const speed = Math.hypot(wu, wv);
      if (speed > P.maxWind) {
        wu *= P.maxWind / speed;
        wv *= P.maxWind / speed;
      }
      stateU[i] = Number.isFinite(wu) ? wu : 0;
      stateV[i] = Number.isFinite(wv) ? wv : 0;
    }
  }

  return {
    version: WEATHER_VERSION,
    tick: nextTick,
    cols,
    rows,
    temperatureC: stateT,
    humidity: stateQ,
    cloud: stateCloud,
    precipMmH: statePrecip,
    windU: stateU,
    windV: stateV,
    rainMemoryMm: stateRain
  };
}

/**
 * 推进天气场：从 `prev` 逐小时步进到目标 `tick`，返回新状态（绝不修改 prev）。
 * - `tick <= prev.tick`（或非有限）：时间不倒退，返回与 prev 逐字段相等的深拷贝（幂等）。
 * - `tick > prev.tick`：每个中间小时都完整走一次 `stepWeatherOnce`（即使调用者一次跳过多个
 *   tick 也按小时补齐，不会把 1 小时的积分贴到未来的 tick 上）；通常调用者是逐 tick 调用。
 */
export function advanceWeather(world: WorldData, prev: WeatherState, tick: number): WeatherState {
  if (!Number.isFinite(tick)) return cloneWeatherState(prev);
  const targetTick = Math.floor(tick);
  if (prev.tick >= targetTick) return cloneWeatherState(prev);
  let state = prev;
  while (state.tick < targetTick) {
    state = stepWeatherOnce(world, state, state.tick + 1);
  }
  return state;
}

/**
 * 取单个地形格的此刻天气（对粗格做双线性取样）。
 * `tileIndex` 越界或非有限时夹到最近边界地形格；`available` 只取决于世界的静态气候数组
 * （`temperatureC` / `precipitationMm` 存在且长度 = size²），与 index 是否越界无关。
 */
export function sampleWeather(world: WorldData, state: WeatherState, tileIndex: number): WeatherSample {
  const size = world.size;
  const rawCount = size * size;
  const hasClimate =
    Array.isArray(world.temperatureC) &&
    world.temperatureC.length === rawCount &&
    Array.isArray(world.precipitationMm) &&
    world.precipitationMm.length === rawCount;
  if (!hasClimate) {
    return {
      available: false,
      temperatureC: null,
      precipMmH: 0,
      effectivePrecipMm: 0,
      humidity: null,
      cloud: null,
      windU: null,
      windV: null,
      precipKind: 'none'
    };
  }

  const safeRaw = Number.isFinite(tileIndex) ? Math.floor(tileIndex) : 0;
  const clamped = clamp(safeRaw, 0, Math.max(0, rawCount - 1));
  const x = clamped % size;
  const z = Math.floor(clamped / size);
  const cols = Math.max(1, state.cols);
  const rows = Math.max(1, state.rows);
  // 地形格中心 → 粗格连续坐标（粗格节点 k 对应第 k 个块的中心）。
  const cx = ((x + 0.5) * cols) / size - 0.5;
  const cz = ((z + 0.5) * rows) / size - 0.5;
  const s = weatherGridSample(world, state, cx, cz);
  const precipMmH = s.precipMmH;
  const precipKind: WeatherSample['precipKind'] =
    precipMmH <= WEATHER_PARAMS.precipThresholdMmH ? 'none' : s.temperatureC <= 0 ? 'snow' : 'rain';
  return {
    available: true,
    temperatureC: s.temperatureC,
    precipMmH,
    effectivePrecipMm: s.effectivePrecipMm,
    humidity: s.humidity,
    cloud: s.cloud,
    windU: s.windU,
    windV: s.windV,
    precipKind
  };
}

/**
 * 把天气换算成生存/收成使用的气候因子：
 * - 没有天气状态（旧快照/旧测试），或世界缺少静态气候数组（旧世界，sample.available=false）：
 *   回退到静态年均 `climateAt(world, tileIndex)`；
 * - 有天气且可用：把双线性取样的此刻气温与 30 日有效降水交给 `climateFactors`，绝不绕开它。
 */
export function weatherClimateAt(world: WorldData, state: WeatherState | undefined, tileIndex: number): ClimateFactors {
  if (!state) return climateAt(world, tileIndex);
  const sample = sampleWeather(world, state, tileIndex);
  if (!sample.available || sample.temperatureC === null) return climateAt(world, tileIndex);
  return climateFactors(sample.temperatureC, sample.effectivePrecipMm);
}

/**
 * 轻量全局天气摘要（只含标量，不含 G×G 数组）：供 Overview 每帧展示，不推进 tick、不写状态。
 */
export function weatherOverview(world: WorldData, state: WeatherState): WeatherOverview {
  void world;
  const { cols, rows, temperatureC, cloud, precipMmH, windU, windV } = state;
  const n = cols * rows;
  const season = seasonAt(state.tick);
  const threshold = WEATHER_PARAMS.precipThresholdMmH;
  let sumT = 0;
  let minT = Infinity;
  let maxT = -Infinity;
  let sumCloud = 0;
  let sumWind = 0;
  let wet = 0;
  let rainCells = 0;
  let snowCells = 0;
  for (let i = 0; i < n; i++) {
    const t = temperatureC[i];
    sumT += t;
    if (t < minT) minT = t;
    if (t > maxT) maxT = t;
    sumCloud += cloud[i];
    sumWind += Math.hypot(windU[i], windV[i]);
    if (precipMmH[i] > threshold) {
      wet++;
      if (t <= 0) snowCells++;
      else rainCells++;
    }
  }
  return {
    tick: state.tick,
    cols,
    rows,
    seasonIndex: season.seasonIndex,
    seasonName: season.name,
    meanTemperatureC: n > 0 ? sumT / n : 0,
    minTemperatureC: n > 0 ? minT : 0,
    maxTemperatureC: n > 0 ? maxT : 0,
    wetFraction: n > 0 ? wet / n : 0,
    meanCloud: n > 0 ? sumCloud / n : 0,
    rainCells,
    snowCells,
    averageWind: n > 0 ? sumWind / n : 0
  };
}
