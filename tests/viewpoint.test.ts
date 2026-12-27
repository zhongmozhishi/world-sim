import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { climateAt, climateFactors } from '../src/core/climate.js';
import { geneticModifiers } from '../src/core/genetics.js';
import {
  BIOME_LABELS,
  CLIMATE_LABELS,
  type Person,
  type SkillDef,
  type WorldData
} from '../src/core/contracts.js';
import { WorldSimulation } from '../src/core/simulation.js';
import { generateWorld } from '../src/core/worldgen.js';
import { describeClimateLine } from '../web/terrainHover.js';
import { describeViewpointCell, firstSurfaceCellUnderRay } from '../web/viewpoint.js';

describe('climate display', () => {
  it('shows old-world fallback and never invents numbers', () => {
    expect(describeClimateLine(climateFactors(undefined, undefined))).toBe('旧版地形无气候数据');
  });
  it('shows T, P, w/f, regen and cold loss with protection', () => {
    const s = describeClimateLine(climateFactors(-8, 300), 0.3);
    expect(s).toContain('年均温 −8.0℃');
    expect(s).toContain('年降水 300 mm');
    expect(s).toContain('口渴 ×1.00');
    expect(s).toContain('耗粮 ×1.35');
    expect(s).toContain('植被再生 ×0.00');
    expect(s).toContain('受寒损血 0.084/时');
    expect(s).toContain('（防护 30%）');
  });
  it('does not mention cold loss at T>=4', () => {
    expect(describeClimateLine(climateFactors(12, 800))).not.toContain('受寒损血');
    expect(describeClimateLine(climateFactors(4, 800))).not.toContain('受寒损血');
  });
});

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 10, worldSize = 24): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

/** 只留一个定居成人：住地 0 号格，但可把他放到任意当前格。 */
function loneSettledAdult(sim: WorldSimulation): Person {
  const p = sim.people.find((q) => q.alive);
  if (!p) throw new Error('test population has no living person');
  sim.people = [p];
  p.settledTick = 1;
  p.homeCell = 0;
  p.settlementId = null;
  p.householdId = null;
  p.bondId = null;
  p.targetCell = null;
  return p;
}

describe('person detail current-cell climate projection', () => {
  it('projects the cell the person is standing in now, not the home cell', () => {
    const sim = makeSim();
    const p = loneSettledAdult(sim);
    const cellNow = 24 * 10 + 10;
    sim.world.temperatureC = new Array(sim.world.heights.length).fill(12);
    sim.world.precipitationMm = new Array(sim.world.heights.length).fill(800);
    sim.world.temperatureC[0] = 12;
    sim.world.temperatureC[cellNow] = -8;
    sim.world.precipitationMm[cellNow] = 300;
    p.x = 10.5;
    p.z = 10.5;
    // 档案投影的旧验收按静态年均气候断言；把当前格的取气候入口钉回同一份年均场。
    sim.climateAtCell = (cell) => climateAt(sim.world, cell);

    const detail = sim.getPersonDetail(p.id);
    expect(detail).not.toBeNull();
    expect(detail!.home).toMatchObject({ x: 0.5, z: 0.5 });
    expect(detail!.home!.label).toBeTruthy();
    const climate = detail!.climate;
    expect(climate).not.toBeNull();
    expect(climate!.cell).toBe(cellNow);
    expect(climate!.hasClimate).toBe(true);
    expect(climate!.temperatureC).toBe(-8);
    expect(climate!.precipitationMm).toBe(300);
    expect(climate!.thirstMultiplier).toBeCloseTo(1, 10);
    expect(climate!.foodMultiplier).toBeCloseTo(1.35, 10);
    expect(climate!.vegetationRegenMultiplier).toBe(0);
    expect(climate!.coldIntensity).toBeCloseTo(1, 10);
    expect(climate!.climateZone).toBe(sim.world.climateZones![cellNow]);
    expect(climate!.protection).toBe(0);
    expect(climate!.coldLossPerHour).toBeCloseTo(0.12 * geneticModifiers(p.genome).coldLossMultiplier, 10);
    // 档案直接消费共享文案，不另算一套数字。
    expect(describeClimateLine(climate!, climate!.protection)).toContain('年均温 −8.0℃');
  });

  it('still returns a neutral climate projection for old worlds without climate layers', () => {
    const sim = makeSim();
    const p = loneSettledAdult(sim);
    const cellNow = 24 * 10 + 10;
    p.x = 10.5;
    p.z = 10.5;
    delete sim.world.temperatureC;
    delete sim.world.precipitationMm;
    delete sim.world.climateZones;
    sim.climateAtCell = (cell) => climateAt(sim.world, cell);

    const detail = sim.getPersonDetail(p.id);
    expect(detail).not.toBeNull();
    expect(detail!.climate).not.toBeNull();
    expect(detail!.climate).toMatchObject({
      hasClimate: false,
      temperatureC: null,
      precipitationMm: null,
      cell: cellNow,
      climateZone: null,
      protection: 0,
      coldLossPerHour: 0
    });
    expect(describeClimateLine(detail!.climate!, detail!.climate!.protection)).toBe('旧版地形无气候数据');
  });

  it('returns no detail for an unknown person', () => {
    expect(makeSim().getPersonDetail('missing-person')).toBeNull();
  });
});

describe('viewpoint HUD cell readout', () => {
  function makeViewpointWorld(): WorldData {
    const size = 4;
    return {
      size,
      chunkSize: size,
      waterLevel: 1,
      seed: 7,
      // 0 号格低于水位线；1 号格恰在水位线上（陆地高度是 >= waterLevel）。
      heights: [0, 1, 2, 3, 1, 2, 5, 4, 2, 3, 4, 6, 1, 0, 5, 8],
      biomes: new Array(size * size).fill(2),
      waterDist: new Array(size * size).fill(0),
      forageCap: new Array(size * size).fill(10),
      elevationMeters: new Array(size * size).fill(500),
      temperatureC: new Array(size * size).fill(11.2),
      precipitationMm: new Array(size * size).fill(850),
      climateZones: new Array(size * size).fill(4),
      snowLineMeters: null
    };
  }

  it('returns the water empty state below the water level, and land at the water level itself', () => {
    const world = makeViewpointWorld();
    expect(describeViewpointCell(world, 0)).toBe('水域 · 无陆地生境读数');
    const atWaterLine = describeViewpointCell(world, 1);
    expect(atWaterLine).not.toBe('水域 · 无陆地生境读数');
    expect(atWaterLine).toContain('地块 (2, 1)');
  });

  it('returns the off-land empty state for negative, out-of-range and non-integer cells', () => {
    const world = makeViewpointWorld();
    for (const cell of [-1, world.heights.length, 1.5, Number.NaN]) {
      expect(describeViewpointCell(world, cell)).toBe('未落在陆地');
    }
  });

  it('shows the cell coordinate, altitude, mean temperature, rainfall and climate zone for a land cell', () => {
    const world = makeViewpointWorld();
    const text = describeViewpointCell(world, 5);
    expect(text).toContain('地块 (2, 2)');
    expect(text).toContain(BIOME_LABELS[2]);
    expect(text).toContain('海拔 500 米');
    expect(text).toContain('年均温 11.2℃');
    expect(text).toContain('年降水 850 mm');
    expect(text).toContain(CLIMATE_LABELS[4]);
    expect(text).toContain('口渴 ×1.00');
    expect(text).toContain('耗粮 ×1.02');
  });

  it('shows the old-world fallback without inventing climate numbers', () => {
    const world = makeViewpointWorld();
    delete world.elevationMeters;
    delete world.temperatureC;
    delete world.precipitationMm;
    delete world.climateZones;
    const text = describeViewpointCell(world, 5);
    expect(text).toContain('旧版地形无气候数据');
    expect(text.match(/旧版地形无气候数据/g)).toHaveLength(1);
    expect(text).not.toMatch(/年均温|年降水|海拔|℃|\bmm\b/);
  });

  it('forwards a protection ratio to the shared climate line', () => {
    const world = makeViewpointWorld();
    world.temperatureC = new Array(world.heights.length).fill(-8);
    world.precipitationMm = new Array(world.heights.length).fill(300);
    const text = describeViewpointCell(world, 5, 0.3);
    expect(text).toContain('受寒损血 0.084/时');
    expect(text).toContain('（防护 30%）');
  });
});

describe('viewpoint first-surface ray walk', () => {
  // 4×4 横向水道：最左一列是 h=4 陆地，其余三列是 h=2 的水（水位 3，水面 2.18）。
  const channel: Pick<WorldData, 'size' | 'heights' | 'waterLevel'> = {
    size: 4,
    waterLevel: 3,
    heights: Array.from({ length: 16 }, (_, index) => (index % 4 === 0 ? 4 : 2))
  };
  const normalize = (x: number, y: number, z: number) => {
    const length = Math.hypot(x, y, z);
    return { x: x / length, y: y / length, z: z / length };
  };

  it('hits the visible water surface before the land wall behind a narrow water cell', () => {
    // 掠射：射线在 x≈-0.30（水格 x=1，索引列 1）穿过 y=2.18 水面；
    // 旧采样要降到 y<=2.04 才发现水格，届时已越界撞上左侧 h=4 陆柱。
    const cell = firstSurfaceCellUnderRay(channel, { x: 1.9, y: 2.4, z: 0.5 }, normalize(-1, -0.1, 0));
    expect(cell).toBe(2 * 4 + 1);
    expect(channel.heights[cell]).toBeLessThan(channel.waterLevel);
  });

  it('still lets a land column side or top occlude the water plane', () => {
    // 几乎水平擦过水面，但先撞上 x=-1 处 h=4 陆柱的侧壁（入壁高度约 2.31）。
    expect(firstSurfaceCellUnderRay(channel, { x: 0.9, y: 2.6, z: 0.5 }, normalize(-1, -0.15, 0))).toBe(2 * 4);
    // 俯视落点：陆地列取陆面，水列取水面。
    expect(firstSurfaceCellUnderRay(channel, { x: -1.5, y: 10, z: 0.5 }, { x: 0, y: -1, z: 0 })).toBe(2 * 4);
    expect(firstSurfaceCellUnderRay(channel, { x: 0, y: 10, z: 0.5 }, { x: 0, y: -1, z: 0 })).toBe(2 * 4 + 2);
  });

  it('returns -1 for sky rays and rays that leave the map without meeting a surface', () => {
    expect(firstSurfaceCellUnderRay(channel, { x: 0, y: 10, z: 0.5 }, { x: 0, y: 1, z: 0 })).toBe(-1);
    expect(firstSurfaceCellUnderRay(channel, { x: 3, y: 10, z: 0.5 }, normalize(1, -0.2, 0))).toBe(-1);
    expect(firstSurfaceCellUnderRay(channel, { x: 0, y: 30, z: 0.5 }, normalize(1, -0.001, 0))).toBe(-1);
  });

  it('reports the water surface at the real-world pose that the coarse walk skipped', () => {
    const world = generateWorld(20261224, 512);
    // 与审查示例同 target、相机仅西移 7 格；审查原整数姿态的最近交点是陆柱侧壁，
    // 而此姿态真实最近交点是水面（Three.js Raycaster 校验为水格 x=93,z=143）。
    const origin = { x: 196, y: 134, z: 110 };
    const target = { x: 96, y: 6, z: 143 };
    const cell = firstSurfaceCellUnderRay(world, origin, normalize(target.x - origin.x, target.y - origin.y, target.z - origin.z));
    expect(cell).toBe(399 * 512 + 349);
    expect(world.heights[cell]).toBeLessThan(world.waterLevel);
  });
});
