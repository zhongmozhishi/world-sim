import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/core/worldgen.js';
import {
  SEASON_LABELS,
  WEATHER_VERSION,
  createWeatherState,
  meanWeatherTemperature,
  qSat,
  seasonAt,
  weatherGridCell,
  weatherGridSample,
  weatherGridSize
} from '../src/core/weather.js';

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
