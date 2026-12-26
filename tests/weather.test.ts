import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/core/worldgen.js';
import { climateAt, climateFactors } from '../src/core/climate.js';
import {
  SEASON_LABELS,
  WEATHER_PARAMS,
  WEATHER_VERSION,
  advanceWeather,
  createWeatherState,
  meanWeatherTemperature,
  qSat,
  sampleWeather,
  seasonAt,
  weatherClimateAt,
  weatherGridCell,
  weatherGridSample,
  weatherGridSize,
  weatherOverview
} from '../src/core/weather.js';
import type { WeatherState } from '../src/core/weather.js';
import type { WorldData } from '../src/core/contracts.js';

const SEED = 20261224;

function arithmeticMean(values: readonly number[]): number {
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

describe('weather primitives', () => {
  it('四季节名与相位确定', () => {
    expect(SEASON_LABELS).toEqual(['春', '夏', '秋', '冬']);
    expect(seasonAt(0).name).toBe('春');
    expect(seasonAt(24 * 90).name).toBe('夏');
    expect(seasonAt(24 * 180).name).toBe('秋');
    expect(seasonAt(24 * 270).name).toBe('冬');
    expect(seasonAt(0).seasonIndex).toBe(0);
    expect(seasonAt(24 * 90).seasonIndex).toBe(1);
    expect(seasonAt(24 * 180).seasonIndex).toBe(2);
    expect(seasonAt(24 * 270).seasonIndex).toBe(3);
    expect(seasonAt(0).dayOfYear).toBe(0);
    expect(seasonAt(24 * 90).dayOfYear).toBe(90);
    expect(seasonAt(24 * 200).dayOfYear).toBe(200);
    // 相位按设计公式 cos(2π(dayOfYear-200)/360)：暖峰在第 200 日，谷底在相隔半年的第 20 日。
    expect(seasonAt(24 * 200).phase).toBeCloseTo(1, 10);
    expect(seasonAt(24 * 20).phase).toBeCloseTo(-1, 10);
    expect(seasonAt(24 * 90).phase).toBeCloseTo(Math.cos((2 * Math.PI * (90 - 200)) / 360), 10);
    // 负相位：第 110 日与第 290 日恰在 0 附近。
    expect(seasonAt(24 * 110).phase).toBeCloseTo(0, 10);
    expect(seasonAt(24 * 290).phase).toBeCloseTo(0, 10);
  });

  it('季节按 360 日循环、日相位午后 15 时最高、凌晨 3 时最低', () => {
    const wrap = 24 * (360 + 90 + 7);
    expect(seasonAt(wrap).dayOfYear).toBe(97);
    expect(seasonAt(wrap).seasonIndex).toBe(1);
    expect(seasonAt(wrap).name).toBe('夏');
    expect(seasonAt(wrap).phase).toBeCloseTo(seasonAt(24 * 97).phase, 12);
    expect(seasonAt(15).diurnalPhase).toBeCloseTo(1, 10);
    expect(seasonAt(3).diurnalPhase).toBeCloseTo(-1, 10);
    expect(seasonAt(9).diurnalPhase).toBeCloseTo(0, 10);
    expect(seasonAt(21).diurnalPhase).toBeCloseTo(0, 10);
    expect(seasonAt(24 * 200 + 15).diurnalPhase).toBeCloseTo(1, 10);
    // 年末最后一小时仍是冬季，跨年后回到春。
    expect(seasonAt(24 * 360 - 1).dayOfYear).toBe(359);
    expect(seasonAt(24 * 360 - 1).seasonIndex).toBe(3);
    expect(seasonAt(24 * 360).dayOfYear).toBe(0);
    expect(seasonAt(24 * 360).seasonIndex).toBe(0);
  });

  it('qSat 温升增湿、零度正、无 NaN', () => {
    expect(qSat(20)).toBeGreaterThan(qSat(5));
    expect(qSat(5)).toBeGreaterThan(qSat(-10));
    expect(qSat(0)).toBeGreaterThan(0);
    for (const t of [-80, -40, -10, 0, 5, 20, 40, 80]) {
      expect(Number.isFinite(qSat(t))).toBe(true);
      expect(qSat(t)).toBeGreaterThanOrEqual(0);
    }
  });

  it('qSat 使用 Tetens 式（g/kg）', () => {
    for (const t of [-40, 0, 5, 15, 20, 35]) {
      const tc = Math.max(t, -40);
      const es = 6.112 * Math.exp((17.67 * tc) / (tc + 243.5));
      const expected = ((0.622 * es) / (1013.25 - 0.378 * es)) * 1000;
      expect(qSat(t)).toBeCloseTo(expected, 10);
    }
    expect(qSat(-80)).toBe(qSat(-40));
  });

  it('粗格大小随世界尺寸变化并夹在 8..32', () => {
    expect(weatherGridSize(16)).toBe(8);
    expect(weatherGridSize(64)).toBe(8);
    expect(weatherGridSize(128)).toBe(8);
    expect(weatherGridSize(256)).toBe(16);
    expect(weatherGridSize(512)).toBe(32);
    expect(weatherGridSize(1024)).toBe(32);
    expect(weatherGridSize(200)).toBe(13);
    expect(weatherGridSize(100)).toBe(8);
  });
});

describe('weather initial state', () => {
  it('网格与初始状态有限且同种子确定', () => {
    const w = generateWorld(SEED, 512, 8);
    expect(weatherGridSize(w.size)).toBe(32);
    const a = createWeatherState(w);
    const b = createWeatherState(w);
    expect(a.version).toBe(WEATHER_VERSION);
    expect(a.version).toBe(1);
    expect(a.tick).toBe(0);
    expect(a.cols).toBe(32);
    expect(a.rows).toBe(32);
    expect(a.cols * a.rows).toBe(32 * 32);
    for (const k of ['temperatureC', 'humidity', 'cloud', 'precipMmH', 'windU', 'windV', 'rainMemoryMm'] as const) {
      expect(a[k]).toHaveLength(32 * 32);
      expect(a[k].every(Number.isFinite)).toBe(true);
      expect(a[k]).toEqual(b[k]);
    }
    expect(a.humidity.every(Number.isFinite)).toBe(true);
    expect(a.cloud.every((v) => v >= 0)).toBe(true);
    expect(a.cloud.every((v) => v === 0)).toBe(true);
    expect(a.precipMmH.every((v) => v === 0)).toBe(true);
    expect(a.rainMemoryMm.every((v) => v > 0)).toBe(true);
    expect(Math.max(...a.windU.map(Math.abs)), Math.max(...a.windV.map(Math.abs))).toBeLessThan(0.15);
    expect(Math.max(...a.windU.map(Math.abs)), Math.max(...a.windV.map(Math.abs))).toBeGreaterThan(0);
    // 换一个 tick 不改变初始风场（种子相位只依赖 seed 与格坐标）。
    const c = createWeatherState(w, 24 * 100);
    expect(c.windU).toEqual(a.windU);
    expect(c.windV).toEqual(a.windV);
  });

  it('初始温度=季候目标，湿度=68% 饱和，云雨为零，雨记忆=年降水/12', () => {
    const w = generateWorld(SEED, 64, 8);
    const tick = 24 * 200 + 15; // 暖峰、午后 15 时
    const state = createWeatherState(w, tick);
    const season = seasonAt(tick);
    expect(state.tick).toBe(tick);
    expect(state.cols).toBe(8);
    expect(state.rows).toBe(8);
    for (let row = 0; row < state.rows; row++) {
      const southward = row / (state.rows - 1);
      const annualAmplitude = 2 + 12 * (1 - southward);
      for (let col = 0; col < state.cols; col++) {
        const i = row * state.cols + col;
        const cell = weatherGridCell(w, state.cols, col, row);
        const tclim = cell.temperatureC + annualAmplitude * season.phase + 3.2 * season.diurnalPhase;
        expect(state.temperatureC[i]).toBeCloseTo(tclim, 10);
        expect(state.humidity[i]).toBeCloseTo(0.68 * qSat(tclim), 10);
        expect(state.cloud[i]).toBe(0);
        expect(state.precipMmH[i]).toBe(0);
        expect(state.rainMemoryMm[i]).toBeCloseTo(cell.precipitationMm / 12, 10);
      }
    }
  });

  it('初始温度场年均北冷南暖、冬峰北侧更冷，夏峰比春初暖、午后比凌晨暖', () => {
    // 年较差高幅在北端（半幅 14℃），所以盛夏北端反而可能偏热；「北冷南暖」看冬季与年均。
    // 用 256 世界取粗格行均值，地形噪声更小。
    const w = generateWorld(SEED, 256, 8);
    const warm = createWeatherState(w, 24 * 200 + 15);
    const winter = createWeatherState(w, 24 * 20 + 15);
    const spring = createWeatherState(w, 24 * 90 + 15);
    const coldNight = createWeatherState(w, 24 * 200 + 3);
    const northRow = warm.temperatureC.slice(0, warm.cols);
    const southRow = warm.temperatureC.slice((warm.rows - 1) * warm.cols);
    const winterNorth = winter.temperatureC.slice(0, warm.cols);
    const winterSouth = winter.temperatureC.slice((warm.rows - 1) * warm.cols);
    // 冬季（phase=-1）北端 −14℃、南端 −2℃：北端明显更冷。
    expect(arithmeticMean(winterNorth)).toBeLessThan(arithmeticMean(winterSouth));
    // 年均温度（同相位、同昼夜的对位平均）北冷南暖。
    const annualNorth = (arithmeticMean(northRow) + arithmeticMean(winterNorth)) / 2;
    const annualSouth = (arithmeticMean(southRow) + arithmeticMean(winterSouth)) / 2;
    expect(annualNorth).toBeLessThan(annualSouth);
    expect(meanWeatherTemperature(warm)).toBeGreaterThan(meanWeatherTemperature(spring));
    expect(meanWeatherTemperature(warm)).toBeGreaterThan(meanWeatherTemperature(coldNight));
    // Tclim 的昼夜差是每格 +3.2 - (-3.2) = 6.4 ℃（初始温度就是 Tclim）。
    expect(meanWeatherTemperature(warm) - meanWeatherTemperature(coldNight)).toBeCloseTo(6.4, 8);
    // 年较差：北端半幅 14 ℃，南端半幅 2 ℃。
    expect((arithmeticMean(northRow) - arithmeticMean(winterNorth)) / 2).toBeCloseTo(14, 8);
    expect((arithmeticMean(southRow) - arithmeticMean(winterSouth)) / 2).toBeCloseTo(2, 8);
  });

  it('自定义 tick 的初始状态记录该 tick 并使用该时刻的季节与昼夜相位', () => {
    const w = generateWorld(SEED, 64, 8);
    const state = createWeatherState(w, 24 * 270 + 6);
    expect(state.tick).toBe(24 * 270 + 6);
    const season = seasonAt(state.tick);
    expect(season.name).toBe('冬');
    const cell = weatherGridCell(w, state.cols, 0, 0);
    expect(state.temperatureC[0]).toBeCloseTo(cell.temperatureC + 14 * season.phase + 3.2 * season.diurnalPhase, 10);
  });
});

describe('weather grid helpers', () => {
  it('weatherGridCell 取块中心原始格采样；waterFraction 为块内水格占比', () => {
    const w = generateWorld(SEED, 64, 8);
    const cols = weatherGridSize(w.size);
    const col = 3;
    const row = 5;
    const rx = Math.floor(((col + 0.5) * w.size) / cols);
    const rz = Math.floor(((row + 0.5) * w.size) / cols);
    const raw = rz * w.size + rx;
    const cell = weatherGridCell(w, cols, col, row);
    expect(cell.temperatureC).toBe(w.temperatureC![raw]);
    expect(cell.precipitationMm).toBe(w.precipitationMm![raw]);
    expect(cell.elevationMeters).toBe(w.elevationMeters![raw]);

    const x0 = Math.floor((col * w.size) / cols);
    const x1 = Math.floor(((col + 1) * w.size) / cols);
    const z0 = Math.floor((row * w.size) / cols);
    const z1 = Math.floor(((row + 1) * w.size) / cols);
    let water = 0;
    let total = 0;
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        total++;
        if (w.heights[z * w.size + x] < w.waterLevel) water++;
      }
    }
    expect(total).toBeGreaterThan(0);
    expect(cell.waterFraction).toBeCloseTo(water / total, 12);
    expect(cell.waterFraction).toBeGreaterThanOrEqual(0);
    expect(cell.waterFraction).toBeLessThanOrEqual(1);
  });

  it('weatherGridCell 对缺气候数组的旧世界取 12℃ / 800mm 兼容值，越界坐标不崩', () => {
    const w = generateWorld(SEED, 64, 8);
    const old = { ...w, temperatureC: undefined, precipitationMm: undefined };
    const compat = weatherGridCell(old, 8, 2, 2);
    expect(compat.temperatureC).toBe(12);
    expect(compat.precipitationMm).toBe(800);
    expect(Number.isFinite(compat.elevationMeters)).toBe(true);
    expect(compat.waterFraction).toBeGreaterThanOrEqual(0);
    expect(compat.waterFraction).toBeLessThanOrEqual(1);

    for (const cell of [
      weatherGridCell(w, 8, -5, 0),
      weatherGridCell(w, 8, 0, -5),
      weatherGridCell(w, 8, 99, 99)
    ]) {
      expect(Number.isFinite(cell.temperatureC)).toBe(true);
      expect(Number.isFinite(cell.precipitationMm)).toBe(true);
      expect(Number.isFinite(cell.elevationMeters)).toBe(true);
      expect(Number.isFinite(cell.waterFraction)).toBe(true);
    }
    expect(weatherGridCell(w, 8, -5, -5)).toEqual(weatherGridCell(w, 8, 0, 0));
    expect(weatherGridCell(w, 8, 99, 99)).toEqual(weatherGridCell(w, 8, 7, 7));
  });

  it('weatherGridSample 在格点取原值、格间双线性、越界夹紧', () => {
    const w = generateWorld(SEED, 64, 8);
    const state = createWeatherState(w, 24 * 200 + 15);
    const { cols, rows } = state;
    const at = (x: number, y: number, arr: number[]) => arr[y * cols + x];

    for (const key of ['temperatureC', 'humidity', 'cloud', 'precipMmH', 'windU', 'windV', 'rainMemoryMm', 'effectivePrecipMm'] as const) {
      const source =
        key === 'effectivePrecipMm'
          ? state.rainMemoryMm.map((v) => 12 * v)
          : (state[key as Exclude<typeof key, 'effectivePrecipMm'>] as number[]);
      const sample = weatherGridSample(w, state, 2, 5);
      expect(sample[key]).toBeCloseTo(at(2, 5, source), 10);
      // 四格中点 = 四个角点的算术平均（双线性在 u=v=0.5 处退化为均值）。
      const mid = weatherGridSample(w, state, 2.5, 5.5);
      const corners = [at(2, 5, source), at(3, 5, source), at(2, 6, source), at(3, 6, source)];
      expect(mid[key]).toBeCloseTo(arithmeticMean(corners), 10);
    }

    expect(weatherGridSample(w, state, -3, 0)).toEqual(weatherGridSample(w, state, 0, 0));
    expect(weatherGridSample(w, state, 0, -3)).toEqual(weatherGridSample(w, state, 0, 0));
    expect(weatherGridSample(w, state, cols + 5, rows + 5)).toEqual(weatherGridSample(w, state, cols - 1, rows - 1));

    // 非中点的分数坐标按 (1-u)(1-v) 权重混合。
    const u = 0.25;
    const v = 0.75;
    const sampled = weatherGridSample(w, state, 1 + u, 4 + v);
    const field = state.temperatureC;
    const expected =
      field[4 * cols + 1] * (1 - u) * (1 - v) +
      field[4 * cols + 2] * u * (1 - v) +
      field[5 * cols + 1] * (1 - u) * v +
      field[5 * cols + 2] * u * v;
    expect(sampled.temperatureC).toBeCloseTo(expected, 10);
  });

  it('meanWeatherTemperature 是温度场的算术平均', () => {
    const w = generateWorld(SEED, 64, 8);
    const state = createWeatherState(w, 24 * 150 + 9);
    expect(meanWeatherTemperature(state)).toBeCloseTo(arithmeticMean(state.temperatureC), 12);
    const fake = { ...state, temperatureC: [1, 2, 3, 4] };
    expect(meanWeatherTemperature(fake)).toBe(2.5);
  });
});

function allWeatherFields(state: WeatherState): number[][] {
  return [
    state.temperatureC,
    state.humidity,
    state.cloud,
    state.precipMmH,
    state.windU,
    state.windV,
    state.rainMemoryMm
  ];
}

/** 测试侧独立实现的粗格双线性（与生产实现无关），用来核对 sampleWeather 的取位。 */
function bilinearExpected(field: readonly number[], cols: number, rows: number, x: number, y: number): number {
  const cx = Math.min(Math.max(x, 0), cols - 1);
  const cy = Math.min(Math.max(y, 0), rows - 1);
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

describe('weather stepping', () => {
  it('WEATHER_PARAMS 集中了首片参数并钉住关键量', () => {
    expect(WEATHER_PARAMS.cloudCrit).toBe(0.25);
    expect(WEATHER_PARAMS.precipMmPerCloud).toBe(12);
    expect(WEATHER_PARAMS.rainMemoryHours).toBe(720);
    expect(WEATHER_PARAMS.windDrag).toBe(0.16);
    expect(WEATHER_PARAMS.pressureTempGrad).toBe(0.55);
    expect(WEATHER_PARAMS.windGain).toBe(0.55);
    expect(WEATHER_PARAMS.maxWind).toBe(0.9);
    expect(WEATHER_PARAMS.relaxationHours).toBe(18);
    expect(WEATHER_PARAMS.latentHeatCPerGkg).toBe(2.5);
    // 因果链所需的速率项都必须是正数，不得把蒸散/凝结/降雨关掉。
    expect(WEATHER_PARAMS.kEvapPerHour).toBeGreaterThan(0);
    expect(WEATHER_PARAMS.condensationHours).toBeGreaterThan(0);
    expect(WEATHER_PARAMS.rainHours).toBeGreaterThan(0);
  });

  it('24 小时步进：tick 跟随目标、各场有限非负、同初值逐字段确定', () => {
    const w = generateWorld(SEED, 64, 8);
    const initial = createWeatherState(w, 0);
    const initialMeanT = meanWeatherTemperature(initial);
    let a = initial;
    let previous = initial;
    let peakCloudIn24h = 0;
    let sawWindIn24h = false;
    for (let i = 0; i < 24; i++) {
      previous = a;
      a = advanceWeather(w, a, i);
      peakCloudIn24h = Math.max(peakCloudIn24h, ...a.cloud);
      if (a.windU.some((v) => Math.abs(v) > 1e-6) || a.windV.some((v) => Math.abs(v) > 1e-6)) sawWindIn24h = true;
    }
    expect(a.tick).toBe(23);
    expect(previous.tick).toBe(22);
    // 简报要求：头 24 小时内 max(cloud)>0.25 至少出现一次、温度均值离开初值、风不为零。
    expect(peakCloudIn24h).toBeGreaterThan(0.25);
    expect(meanWeatherTemperature(a)).not.toBe(initialMeanT);
    expect(sawWindIn24h).toBe(true);
    for (const field of allWeatherFields(a)) {
      expect(field).toHaveLength(a.cols * a.rows);
      for (const v of field) expect(Number.isFinite(v)).toBe(true);
    }
    for (const key of ['cloud', 'precipMmH', 'humidity', 'rainMemoryMm'] as const) {
      for (const v of a[key]) expect(v).toBeGreaterThanOrEqual(0);
    }
    expect(a.version).toBe(WEATHER_VERSION);
    // 与同一初值再跑一次完全一致（没有随机源）。
    let b = initial;
    for (let i = 0; i < 24; i++) b = advanceWeather(w, b, i);
    for (const key of ['temperatureC', 'humidity', 'cloud', 'precipMmH', 'windU', 'windV', 'rainMemoryMm'] as const) {
      expect(b[key]).toEqual(a[key]);
    }
  });

  it('advanceWeather 不修改 prev；目标 tick 不大于当前时返回相等副本', () => {
    const w = generateWorld(SEED, 64, 8);
    const state = createWeatherState(w, 0);
    const snapshot = { ...state, arrays: allWeatherFields(state).map((f) => [...f]) };
    const same = advanceWeather(w, state, 0);
    expect(same).not.toBe(state);
    expect(same.tick).toBe(0);
    expect(same.temperatureC).toEqual(snapshot.temperatureC);
    expect(same.cloud).toEqual(snapshot.cloud);
    for (let i = 0; i < snapshot.arrays.length; i++) {
      expect(snapshot.arrays[i]).toEqual(allWeatherFields(state)[i]);
    }
    const behind = advanceWeather(w, state, -5);
    expect(behind.tick).toBe(0);
    expect(behind.windU).toEqual(state.windU);
    expect(behind.windU).not.toBe(state.windU);

    const next = advanceWeather(w, state, 1);
    expect(next.tick).toBe(1);
    expect(next.temperatureC).not.toBe(state.temperatureC);
    // 原状态数组一个元素都没被就地改写。
    for (let i = 0; i < snapshot.arrays.length; i++) {
      expect(snapshot.arrays[i]).toEqual(allWeatherFields(state)[i]);
    }
  });

  it('30 日短模拟真实出现云、雨、风，温度均值离开初值且全程确定', () => {
    const w = generateWorld(SEED, 64, 8);
    const initial = createWeatherState(w, 0);
    const initialMean = meanWeatherTemperature(initial);
    let state = initial;
    let peakCloud = 0;
    let sawRain = false;
    let sawSnow = false;
    let sawWind = false;
    const ticksAtEnd = 30 * 24;
    for (let t = 1; t <= ticksAtEnd; t++) {
      state = advanceWeather(w, state, t);
      peakCloud = Math.max(peakCloud, ...state.cloud);
      if (state.precipMmH.some((v) => v > 0)) sawRain = true;
      if (state.precipMmH.some((v) => v > 0.005) && state.temperatureC.some((v) => v <= 0)) sawSnow = true;
      if (state.windU.some((v) => Math.abs(v) > 1e-6) || state.windV.some((v) => Math.abs(v) > 1e-6)) sawWind = true;
      for (const field of allWeatherFields(state)) {
        for (const v of field) expect(Number.isFinite(v)).toBe(true);
      }
      for (const key of ['cloud', 'precipMmH', 'humidity', 'rainMemoryMm'] as const) {
        for (const v of state[key]) expect(v).toBeGreaterThanOrEqual(0);
      }
      for (const v of state.temperatureC) {
        expect(v).toBeGreaterThanOrEqual(-80);
        expect(v).toBeLessThanOrEqual(80);
      }
      expect(Math.max(...state.humidity.map((v) => v))).toBeGreaterThanOrEqual(0);
    }
    expect(state.tick).toBe(ticksAtEnd);
    expect(peakCloud).toBeGreaterThan(0.25);
    expect(sawRain).toBe(true);
    expect(sawWind).toBe(true);
    // 30 日后此刻仍至少有格在下雨或下雪（R>0 → precipMmH>0）。
    expect(state.precipMmH.some((v) => v > 0)).toBe(true);
    expect(Math.max(...state.cloud)).toBeGreaterThan(0.25);
    expect(meanWeatherTemperature(state)).not.toBe(initialMean);
    expect(sawSnow || state.temperatureC.some((v) => v > 0)).toBe(true);

    // 同初值重跑 30 日，逐字段一致。
    let second = createWeatherState(w, 0);
    for (let t = 1; t <= ticksAtEnd; t++) second = advanceWeather(w, second, t);
    for (const key of ['temperatureC', 'humidity', 'cloud', 'precipMmH', 'windU', 'windV', 'rainMemoryMm'] as const) {
      expect(second[key]).toEqual(state[key]);
    }
  });

  it('单步更新守住物理范围：风不超 maxWind、水汽不超 0.999 qSat(T)、各场非负有限', () => {
    const w = generateWorld(SEED, 64, 8);
    let state = createWeatherState(w, 24 * 200 + 15);
    for (let t = 1; t <= 48; t++) {
      state = advanceWeather(w, state, state.tick + 1);
      for (let i = 0; i < state.cols * state.rows; i++) {
        const speed = Math.hypot(state.windU[i], state.windV[i]);
        expect(speed).toBeLessThanOrEqual(WEATHER_PARAMS.maxWind + 1e-9);
        expect(state.humidity[i]).toBeGreaterThanOrEqual(0);
        expect(state.humidity[i]).toBeLessThanOrEqual(0.999 * qSat(state.temperatureC[i]) + 1e-9);
        expect(state.cloud[i]).toBeGreaterThanOrEqual(0);
        expect(state.precipMmH[i]).toBeGreaterThanOrEqual(0);
        expect(state.rainMemoryMm[i]).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(state.temperatureC[i])).toBe(true);
        // 单步降水与剩余云水同源：precip = K·R，cloud_after = cloud_before − R，R=(cloud_before−crit)/τrain
        // ⇒ precip ≤ K·cloud_after/(τrain−1)（不会凭空多下雨）。
        const maxPrecipForRemainingCloud =
          (WEATHER_PARAMS.precipMmPerCloud * state.cloud[i]) / (WEATHER_PARAMS.rainHours - 1);
        expect(state.precipMmH[i]).toBeLessThanOrEqual(maxPrecipForRemainingCloud + 1e-9);
      }
    }
  });

  it('凝结→云→雨的因果链与潜热：首片公式逐格对账（过饱和→C→云→R→雨→雨记忆）', () => {
    const w = generateWorld(SEED, 64, 8);
    const tick = 24 * 200 + 15;
    const base = createWeatherState(w, tick);
    // 全场均匀的高湿、无云、零风合成初始场：避开平流/扩散/地形差异，只看局地过程。
    const { cols, rows } = base;
    const n = cols * rows;
    const uniformT = 20;
    const q0 = qSat(uniformT) + 3;
    const seedState: WeatherState = {
      ...base,
      temperatureC: new Array<number>(n).fill(uniformT),
      humidity: new Array<number>(n).fill(q0),
      cloud: new Array<number>(n).fill(0),
      precipMmH: new Array<number>(n).fill(0),
      windU: new Array<number>(n).fill(0),
      windV: new Array<number>(n).fill(0),
      rainMemoryMm: new Array<number>(n).fill(0)
    };
    const targetTick = tick + 1;
    const after = advanceWeather(w, seedState, targetTick);
    const season = seasonAt(targetTick);
    const tauC = WEATHER_PARAMS.condensationHours;
    const tauR = WEATHER_PARAMS.rainHours;
    const crit = WEATHER_PARAMS.cloudCrit;
    const kPrecip = WEATHER_PARAMS.precipMmPerCloud;
    const latent = WEATHER_PARAMS.latentHeatCPerGkg;
    const relax = WEATHER_PARAMS.relaxationHours;

    expect(after.tick).toBe(targetTick);
    expect(Math.max(...after.cloud)).toBeGreaterThan(0.25);
    let wetCells = 0;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const i = row * cols + col;
        const cell = weatherGridCell(w, cols, col, row);
        const amp = 2 + 12 * (1 - row / (rows - 1));
        const tclim = cell.temperatureC + amp * season.phase + 3.2 * season.diurnalPhase;
        // 零风 → 抬升为 0；过饱和 → 蒸散 E=0。第一步只有季候松弛 + 凝结潜热改变 T。
        const t1 = uniformT + (tclim - uniformT) / relax;
        expect(q0).toBeGreaterThan(qSat(t1));
        const c = Math.min(q0, Math.max(0, q0 - qSat(t1)) / tauC);
        const r = Math.max(0, c - crit) / tauR;
        expect(c).toBeGreaterThan(crit);
        expect(r).toBeGreaterThan(0);
        expect(after.temperatureC[i]).toBeCloseTo(t1 + latent * c, 9);
        expect(after.cloud[i]).toBeCloseTo(c - r, 9);
        expect(after.precipMmH[i]).toBeCloseTo(kPrecip * r, 9);
        expect(after.rainMemoryMm[i]).toBeCloseTo(kPrecip * r, 9);
        // 水汽被凝结消耗；凝结后的 0.999 qSat(T) 上界仍成立。
        expect(after.humidity[i]).toBeCloseTo(q0 - c, 9);
        expect(after.humidity[i]).toBeLessThanOrEqual(0.999 * qSat(after.temperatureC[i]) + 1e-9);
        // 有云有雨即真实降水：水记忆被这场雨推高（初值 0）。
        expect(after.rainMemoryMm[i]).toBeGreaterThan(0);
        if (after.precipMmH[i] > 0.005) wetCells++;
      }
    }
    expect(wetCells).toBe(n);
  });
});

describe('weather sampling and climate bridge', () => {
  it('sampleWeather：角落和中心可用、各场与独立双线性一致、雨雪分类按阈值', () => {
    const w = generateWorld(SEED, 64, 8);
    let state = createWeatherState(w, 0);
    for (let t = 1; t <= 60; t++) state = advanceWeather(w, state, t);
    const { cols, rows } = state;
    const sampleAt = (tileIndex: number) => {
      const x = tileIndex % w.size;
      const z = Math.floor(tileIndex / w.size);
      const cx = ((x + 0.5) * cols) / w.size - 0.5;
      const cz = ((z + 0.5) * rows) / w.size - 0.5;
      return { cx, cz };
    };
    for (const tileIndex of [0, w.size - 1, (w.size - 1) * w.size, w.size * w.size - 1, 32 * w.size + 32]) {
      const sample = sampleWeather(w, state, tileIndex);
      expect(sample.available).toBe(true);
      const { cx, cz } = sampleAt(tileIndex);
      expect(sample.temperatureC).toBeCloseTo(bilinearExpected(state.temperatureC, cols, rows, cx, cz), 10);
      expect(sample.precipMmH).toBeCloseTo(bilinearExpected(state.precipMmH, cols, rows, cx, cz), 10);
      expect(sample.effectivePrecipMm).toBeCloseTo(12 * bilinearExpected(state.rainMemoryMm, cols, rows, cx, cz), 10);
      expect(sample.humidity).toBeCloseTo(bilinearExpected(state.humidity, cols, rows, cx, cz), 10);
      expect(sample.cloud).toBeCloseTo(bilinearExpected(state.cloud, cols, rows, cx, cz), 10);
      expect(sample.windU).toBeCloseTo(bilinearExpected(state.windU, cols, rows, cx, cz), 10);
      expect(sample.windV).toBeCloseTo(bilinearExpected(state.windV, cols, rows, cx, cz), 10);
      // effectivePrecipMm 就是 12 × 双线性取样后的 rainMemoryMm（30 日水记忆）。
      expect(sample.effectivePrecipMm).toBeCloseTo(12 * weatherGridSample(w, state, cx, cz).rainMemoryMm, 10);
      expect(sample.precipKind).toBe(
        sample.precipMmH <= 0.005 ? 'none' : (sample.temperatureC as number) <= 0 ? 'snow' : 'rain'
      );
    }
    // 角落 tile 0 夹到粗格节点 (0,0)：effectivePrecipMm 恰为 12*rainMemoryMm[0]。
    expect(sampleWeather(w, state, 0).effectivePrecipMm).toBeCloseTo(12 * state.rainMemoryMm[0], 10);
    expect(sampleWeather(w, state, 0).temperatureC).toBeCloseTo(state.temperatureC[0], 10);

    // 分类阈值：用全场均匀的合成样本测 none / rain / snow。
    const n = cols * rows;
    const uniform = (temperatureC: number, precipMmH: number): WeatherState => ({
      ...state,
      temperatureC: new Array<number>(n).fill(temperatureC),
      precipMmH: new Array<number>(n).fill(precipMmH)
    });
    expect(sampleWeather(w, uniform(10, 0), 0).precipKind).toBe('none');
    expect(sampleWeather(w, uniform(10, 0.005), 0).precipKind).toBe('none');
    expect(sampleWeather(w, uniform(10, 0.0051), 0).precipKind).toBe('rain');
    expect(sampleWeather(w, uniform(-5, 0.02), 0).precipKind).toBe('snow');
    expect(sampleWeather(w, uniform(0, 0.02), 0).precipKind).toBe('snow');
    expect(sampleWeather(w, uniform(0.1, 0.02), 0).precipKind).toBe('rain');
  });

  it('sampleWeather：越界 index 回退到边界格且不崩', () => {
    const w = generateWorld(SEED, 64, 8);
    const state = createWeatherState(w, 0);
    const last = w.size * w.size - 1;
    const negative = sampleWeather(w, state, -5);
    expect(negative.available).toBe(true);
    expect(negative.temperatureC).toBeCloseTo(state.temperatureC[0], 10);
    const huge = sampleWeather(w, state, last + 1000);
    expect(huge.available).toBe(true);
    expect(huge.temperatureC).toBeCloseTo(state.temperatureC[state.cols * state.rows - 1], 10);
    // 非整数索引按 floor 落到格；NaN 视作 0，不得产出 NaN。
    for (const bad of [1.7, Number.NaN, -0.1]) {
      const s = sampleWeather(w, state, bad);
      expect(s.available).toBe(true);
      expect(Number.isFinite(s.temperatureC)).toBe(true);
      expect(Number.isFinite(s.effectivePrecipMm)).toBe(true);
      expect(s.precipMmH).toBeGreaterThanOrEqual(0);
    }
  });

  it('weatherClimateAt：无天气回退 climateAt；有天气走 climateFactors(sample) 深相等', () => {
    const w = generateWorld(SEED, 64, 8);
    let state = createWeatherState(w, 0);
    for (let t = 1; t <= 72; t++) state = advanceWeather(w, state, t);
    for (const tileIndex of [0, 32, 32 * 64 + 32, w.size * w.size - 1]) {
      expect(weatherClimateAt(w, undefined, tileIndex)).toEqual(climateAt(w, tileIndex));
      const sample = sampleWeather(w, state, tileIndex);
      expect(sample.available).toBe(true);
      expect(weatherClimateAt(w, state, tileIndex)).toEqual(
        climateFactors(sample.temperatureC as number, sample.effectivePrecipMm)
      );
    }
    // 不是偷偷把温度/降水四舍五入或换乘数：结果与 climateFactors 的数值逐位一致。
    const idx = 32 * 64 + 32;
    const sample = sampleWeather(w, state, idx);
    const expected = climateFactors(sample.temperatureC as number, sample.effectivePrecipMm);
    expect(weatherClimateAt(w, state, idx).hasClimate).toBe(expected.hasClimate);
    expect(weatherClimateAt(w, state, idx).thirstMultiplier).toBe(expected.thirstMultiplier);
    expect(weatherClimateAt(w, state, idx).cropSuitability).toBe(expected.cropSuitability);
  });

  it('weatherClimateAt：旧世界缺 temperatureC/precipitationMm 时 available=false 并回退 neutral climate', () => {
    const full = generateWorld(SEED, 64, 8);
    const oldWorld = { ...full } as WorldData;
    delete oldWorld.temperatureC;
    delete oldWorld.precipitationMm;
    const state = createWeatherState(oldWorld, 0);
    expect(state.cols).toBeGreaterThanOrEqual(8);
    for (const v of state.temperatureC) expect(Number.isFinite(v)).toBe(true);
    expect(sampleWeather(oldWorld, state, 0).available).toBe(false);
    const sample = sampleWeather(oldWorld, state, 0);
    expect(sample.temperatureC).toBeNull();
    expect(sample.humidity).toBeNull();
    expect(sample.cloud).toBeNull();
    expect(sample.windU).toBeNull();
    expect(sample.windV).toBeNull();
    expect(sample.precipKind).toBe('none');
    expect(sample.effectivePrecipMm).toBe(0);
    const neutral = climateAt(oldWorld, 0);
    expect(neutral.hasClimate).toBe(false);
    expect(neutral.thirstMultiplier).toBe(1);
    expect(neutral.foodMultiplier).toBe(1);
    expect(neutral.coldIntensity).toBe(0);
    expect(weatherClimateAt(oldWorld, undefined, 0)).toEqual(neutral);
    expect(weatherClimateAt(oldWorld, state, 0)).toEqual(neutral);
    // 长度不正确的退化为旧回退，不抛错。
    const truncated = { ...full, temperatureC: full.temperatureC!.slice(0, 10) } as WorldData;
    expect(sampleWeather(truncated, state, 0).available).toBe(false);
    expect(weatherClimateAt(truncated, state, 0)).toEqual(climateAt(truncated, 0));
  });

  it('weatherOverview：只给标量摘要，字段与定义一致（无数组进入 Overview）', () => {
    const w = generateWorld(SEED, 64, 8);
    let state = createWeatherState(w, 0);
    for (let t = 1; t <= 30 * 24; t++) state = advanceWeather(w, state, t);
    const n = state.cols * state.rows;
    const overview = weatherOverview(w, state);
    expect(Object.keys(overview).sort()).toEqual(
      [
        'tick',
        'cols',
        'rows',
        'seasonIndex',
        'seasonName',
        'meanTemperatureC',
        'minTemperatureC',
        'maxTemperatureC',
        'wetFraction',
        'meanCloud',
        'rainCells',
        'snowCells',
        'averageWind'
      ].sort()
    );
    for (const [key, value] of Object.entries(overview)) {
      expect(Array.isArray(value)).toBe(false);
      if (key === 'seasonName') {
        expect(typeof value).toBe('string');
      } else {
        expect(typeof value).toBe('number');
        expect(Number.isFinite(value)).toBe(true);
      }
    }
    const season = seasonAt(state.tick);
    expect(overview.tick).toBe(state.tick);
    expect(overview.cols).toBe(state.cols);
    expect(overview.rows).toBe(state.rows);
    expect(overview.seasonIndex).toBe(season.seasonIndex);
    expect(overview.seasonName).toBe(season.name);
    expect(overview.meanTemperatureC).toBeCloseTo(arithmeticMean(state.temperatureC), 12);
    expect(overview.minTemperatureC).toBe(Math.min(...state.temperatureC));
    expect(overview.maxTemperatureC).toBe(Math.max(...state.temperatureC));
    expect(overview.meanCloud).toBeCloseTo(arithmeticMean(state.cloud), 12);
    let wet = 0;
    let rain = 0;
    let snow = 0;
    for (let i = 0; i < n; i++) {
      if (state.precipMmH[i] > 0.005) {
        wet++;
        if (state.temperatureC[i] <= 0) snow++;
        else rain++;
      }
    }
    expect(overview.rainCells).toBe(rain);
    expect(overview.snowCells).toBe(snow);
    expect(overview.rainCells + overview.snowCells).toBe(wet);
    expect(overview.wetFraction).toBeCloseTo(wet / n, 12);
    expect(overview.averageWind).toBeCloseTo(
      arithmeticMean(state.windU.map((u, i) => Math.hypot(u, state.windV[i]))),
      12
    );
    // 30 日模拟后的正常世界：此刻有雨（或雪）格，云量均值非零，平均风非零。
    expect(overview.rainCells + overview.snowCells).toBeGreaterThan(0);
    expect(overview.meanCloud).toBeGreaterThan(0);
    expect(overview.averageWind).toBeGreaterThan(0);
  });

  it('weatherOverview：雨雪分类按温度与降水阈值，季节来自天气 tick 而非静态年均', () => {
    const w = generateWorld(SEED, 64, 8);
    const winterState = createWeatherState(w, 24 * 300 + 3);
    const n = winterState.cols * winterState.rows;
    const make = (temp: number, precip: number): WeatherState => ({
      ...winterState,
      temperatureC: new Array<number>(n).fill(temp),
      precipMmH: new Array<number>(n).fill(precip),
      cloud: new Array<number>(n).fill(0.5),
      windU: new Array<number>(n).fill(0.3),
      windV: new Array<number>(n).fill(0.4)
    });
    const winter = weatherOverview(w, make(-10, 0.1));
    expect(winter.seasonIndex).toBe(3);
    expect(winter.seasonName).toBe('冬');
    expect(winter.rainCells).toBe(0);
    expect(winter.snowCells).toBe(n);
    expect(winter.wetFraction).toBe(1);
    expect(winter.averageWind).toBeCloseTo(0.5, 12);
    expect(winter.meanCloud).toBeCloseTo(0.5, 12);
    const summer = weatherOverview(w, make(20, 0.1));
    expect(summer.rainCells).toBe(n);
    expect(summer.snowCells).toBe(0);
    const dry = weatherOverview(w, make(20, 0.005));
    expect(dry.rainCells).toBe(0);
    expect(dry.snowCells).toBe(0);
    expect(dry.wetFraction).toBe(0);
    // tick 270 日是冬（按 90 日季段），而不是看 world 静态年均：同一 world 的 tick 0 是春。
    const spring = createWeatherState(w, 0);
    expect(weatherOverview(w, spring).seasonName).toBe('春');
    expect(spring.temperatureC).not.toEqual(winterState.temperatureC);
  });
});
