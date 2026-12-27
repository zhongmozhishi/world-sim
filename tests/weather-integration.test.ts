import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from '../src/core/calendar.js';
import { climateFactors } from '../src/core/climate.js';
import type { Person, SkillDef } from '../src/core/contracts.js';
import { SIM_VERSION, WorldSimulation } from '../src/core/simulation.js';
import {
  WEATHER_VERSION,
  createWeatherState,
  weatherClimateAt,
  weatherOverview
} from '../src/core/weather.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 50, worldSize = 32): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

function fillClimate(sim: WorldSimulation, temperatureC: number, precipitationMm: number): void {
  sim.world.temperatureC = new Array(sim.world.heights.length).fill(temperatureC);
  sim.world.precipitationMm = new Array(sim.world.heights.length).fill(precipitationMm);
}

/** 只留一个已定居的 30 岁成人，固定在 0 号格；铺满同一种年均气候。 */
function onlySettledAdult(sim: WorldSimulation, temperatureC: number, precipitationMm: number): Person {
  fillClimate(sim, temperatureC, precipitationMm);
  const p = sim.people.find((q) => q.alive);
  if (!p) throw new Error('test population has no living person');
  sim.people = [p];
  p.x = 0.5;
  p.z = 0.5;
  p.settledTick = 1;
  p.homeCell = 0;
  p.settlementId = null;
  p.householdId = null;
  p.bondId = null;
  p.targetCell = null;
  p.birthTick = -30 * TICKS_PER_YEAR;
  p.satiety = 100;
  p.thirst = 100;
  p.health = 100;
  p.carryingFood = 0;
  return p;
}

describe('hourly weather in the world simulation', () => {
  it('starts at weather tick 0 and advances the weather field with every step', () => {
    const sim = makeSim(20261224, 50, 32);
    expect(sim.weather.tick).toBe(0);
    expect(sim.weather.version).toBe(WEATHER_VERSION);
    expect(sim.weather.cols * sim.weather.rows).toBe(sim.weather.temperatureC.length);
    expect(sim.climateAtCell(0)).toEqual(weatherClimateAt(sim.world, sim.weather, 0));
    expect(sim.climateAtCell(17)).toEqual(weatherClimateAt(sim.world, sim.weather, 17));
    expect(SIM_VERSION).toBe('0.7.1');

    sim.advance(1);
    expect(sim.tick).toBe(1);
    expect(sim.weather.tick).toBe(1);
    for (const cell of [0, 17, 63]) {
      expect(sim.climateAtCell(cell)).toEqual(weatherClimateAt(sim.world, sim.weather, cell));
    }
    expect(sim.getOverview().weather).toEqual(weatherOverview(sim.world, sim.weather));
    expect(sim.getOverview().weather.cols).toBe(sim.weather.cols);
    expect(sim.getOverview().weather.rows).toBe(sim.weather.rows);
    expect(sim.getOverview().weather.tick).toBe(1);

    sim.advance(23);
    expect(sim.weather.tick).toBe(24);
    expect(sim.getOverview().weather.tick).toBe(24);
  });

  it('is deterministic across two same-seed simulations for a 48-tick run', () => {
    const a = makeSim(20261224, 50, 32);
    const b = makeSim(20261224, 50, 32);
    a.advance(48);
    b.advance(48);
    expect(a.weather).toEqual(b.weather);
    expect(a.serialize()).toBe(b.serialize());
    expect(a.getStateHash()).toBe(b.getStateHash());
    expect(JSON.parse(a.serialize()).weather).toEqual(b.weather);
  });

  it('round-trips a v3 snapshot with its weather field and keeps evolving identically', () => {
    const sim = makeSim(4242, 40, 32);
    sim.advance(30);
    const snap = JSON.parse(JSON.stringify(sim.toSnapshot()));
    expect(snap.version).toBe(3);
    expect(snap.weather).toBeDefined();
    expect(snap.weather.tick).toBe(30);

    const restored = WorldSimulation.fromSnapshot(snap, skills);
    expect(restored.tick).toBe(30);
    expect(restored.weather).toEqual(sim.weather);
    expect(restored.weather.tick).toBe(restored.tick);
    expect(restored.getOverview().weather).toEqual(sim.getOverview().weather);
    expect(restored.getStateHash()).toBe(sim.getStateHash());

    sim.advance(6);
    restored.advance(6);
    expect(restored.weather).toEqual(sim.weather);
    expect(restored.getOverview().weather.tick).toBe(36);
    expect(restored.getStateHash()).toBe(sim.getStateHash());
  });

  it('restores a legacy v2 snapshot without weather by initializing weather at the saved tick', () => {
    const sim = makeSim(777, 40, 32);
    sim.advance(72);
    const old = JSON.parse(JSON.stringify(sim.toSnapshot()));
    old.version = 2;
    delete old.weather;

    const restored = WorldSimulation.fromSnapshot(old, skills);
    expect(restored.tick).toBe(72);
    expect(restored.weather.tick).toBe(72);
    expect(restored.weather).toEqual(createWeatherState(restored.world, 72));
    expect(restored.getOverview().weather.tick).toBe(72);
    expect(Number.isFinite(restored.getOverview().weather.meanTemperatureC)).toBe(true);
    // 旧存档的静态年均气候字段仍是年均，不被此刻天气覆盖。
    expect(restored.world.temperatureC).toEqual(sim.world.temperatureC);
    expect(restored.world.precipitationMm).toEqual(sim.world.precipitationMm);
    expect(restored.toSnapshot().version).toBe(3);
    expect(restored.toSnapshot().weather).toBeDefined();

    restored.advance(1);
    expect(restored.weather.tick).toBe(73);
  });

  it('rejects untrustworthy v3 weather ticks and malformed fields, rebuilding at the saved tick', () => {
    const sim = makeSim(20261224, 30, 32);
    sim.advance(30);
    for (const dirtyTick of [1.5, Number.NaN, Number.POSITIVE_INFINITY, -4, 10_000]) {
      const snap = JSON.parse(JSON.stringify(sim.toSnapshot()));
      snap.weather.tick = dirtyTick;
      const restored = WorldSimulation.fromSnapshot(snap, skills);
      expect(restored.tick).toBe(30);
      expect(restored.weather.tick).toBe(30);
      expect(restored.weather).toEqual(createWeatherState(restored.world, 30));
      expect(restored.getOverview().weather.tick).toBe(30);
      expect(Number.isFinite(restored.getOverview().weather.meanTemperatureC)).toBe(true);
    }

    for (const corrupt of [
      (s: any) => { s.weather.temperatureC = []; },
      (s: any) => { s.weather.cloud[3] = Number.NaN; },
      (s: any) => { s.weather.rainMemoryMm[0] = Number.POSITIVE_INFINITY; },
      (s: any) => { s.weather.cols = 0; }
    ]) {
      const snap = JSON.parse(JSON.stringify(sim.toSnapshot()));
      corrupt(snap);
      const restored = WorldSimulation.fromSnapshot(snap, skills);
      expect(restored.weather.tick).toBe(30);
      expect(restored.weather).toEqual(createWeatherState(restored.world, 30));
      expect(restored.getOverview().weather.tick).toBe(30);
    }

    const fractionalTick = JSON.parse(JSON.stringify(sim.toSnapshot()));
    fractionalTick.tick = 30.5;
    const restoredFractional = WorldSimulation.fromSnapshot(fractionalTick, skills);
    expect(restoredFractional.tick).toBe(30);
    expect(restoredFractional.weather.tick).toBe(30);
    expect(restoredFractional.weather).toEqual(sim.weather);

    const nanTick = JSON.parse(JSON.stringify(sim.toSnapshot()));
    nanTick.tick = Number.NaN;
    const restoredNan = WorldSimulation.fromSnapshot(nanTick, skills);
    expect(restoredNan.tick).toBe(0);
    expect(restoredNan.weather.tick).toBe(0);
    expect(restoredNan.weather).toEqual(createWeatherState(restoredNan.world, 0));
  });

  it('changes the sampled temperature at one cell across 45 simulated days', () => {
    const sim = makeSim(20261224, 50, 64);
    const cell = 20 * 64 + 20;
    const temperatures: number[] = [];
    for (let day = 0; day < 45; day++) {
      sim.advance(24);
      const climate = sim.climateAtCell(cell);
      expect(climate.hasClimate).toBe(true);
      expect(Number.isFinite(climate.temperatureC)).toBe(true);
      temperatures.push(climate.temperatureC as number);
    }
    expect(sim.tick).toBe(24 * 45);
    expect(sim.weather.tick).toBe(sim.tick);
    expect(sim.getOverview().weather.tick).toBe(sim.tick);
    expect(new Set(temperatures).size).toBeGreaterThanOrEqual(8);
    expect(temperatures[temperatures.length - 1]).not.toBe(temperatures[0]);
  });

  it('drives hourly survival from the dynamic cell climate rather than the static annual climate', () => {
    const sim = makeSim(11, 10, 24);
    const p = onlySettledAdult(sim, 26, 800);
    sim.weather = createWeatherState(sim.world, 0);
    sim.advance(1);
    const dynamic = sim.climateAtCell(0);
    expect(dynamic.temperatureC).not.toBe(26);
    expect(100 - p.satiety).toBeCloseTo(0.22 * dynamic.foodMultiplier, 8);
    expect(100 - p.thirst).toBeCloseTo(0.35 * dynamic.thirstMultiplier, 8);
  });

  it('drives dawn vegetation regrowth from the dynamic cell climate rather than the static annual climate', () => {
    const sim = makeSim(12, 1, 24);
    sim.people = [];
    fillClimate(sim, 12, 300);
    sim.weather = createWeatherState(sim.world, 0);
    sim.advance(23);
    sim.world.forageCap.fill(0);
    sim.world.forageStock.fill(0);
    sim.world.forageCap[0] = 10;
    sim.world.forageStock[0] = 0;
    sim.advance(1);

    const dynamic = sim.climateAtCell(0);
    const staticFactor = climateFactors(12, 300).vegetationRegenMultiplier;
    expect(dynamic.vegetationRegenMultiplier).not.toBeCloseTo(staticFactor, 8);
    const expected = Math.min(10, Math.round((0 + (10 * 0.08 + 0.05) * dynamic.vegetationRegenMultiplier) * 100) / 100);
    expect(sim.world.forageStock[0]).toBeCloseTo(expected, 10);
  });
});
