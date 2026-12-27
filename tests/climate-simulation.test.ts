import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from '../src/core/calendar.js';
import { climateAt } from '../src/core/climate.js';
import type { Person, SkillDef } from '../src/core/contracts.js';
import { geneticModifiers } from '../src/core/genetics.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 120, worldSize = 32): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

function fillClimate(sim: WorldSimulation, temperatureC: number, precipitationMm: number): void {
  sim.world.temperatureC = new Array(sim.world.heights.length).fill(temperatureC);
  sim.world.precipitationMm = new Array(sim.world.heights.length).fill(precipitationMm);
  // 这些是静态气候的生存/植被规则单测：把该模拟实例的取气候入口钉到同一份静态场；
  // 真实 step 的逐时天气路径由 weather-integration 的端到端测试验证。
  sim.climateAtCell = (cell) => climateAt(sim.world, cell);
}

/** 只留一个已定居的 30 岁成人；每项测试给它铺同一种气候，避免走动换格。 */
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

describe('climate in hourly survival', () => {
  it('applies warm thirst and cold hunger multipliers on the first tick', () => {
    for (const [T, w, f] of [[26, 1.35, 1], [-10, 1, 1.35]] as const) {
      const sim = makeSim(1, 10, 24);
      const p = onlySettledAdult(sim, T, 800);
      sim.advance(1);
      expect(100 - p.satiety).toBeCloseTo(0.22 * f, 8);
      expect(100 - p.thirst).toBeCloseTo(0.35 * w, 8);
      expect(p.alive).toBe(true);
    }
  });

  it('subtracts cold damage before natural recovery and labels a cold death', () => {
    const sim = makeSim(2, 10, 24);
    const p = onlySettledAdult(sim, -10, 800);
    p.health = 0.05;
    sim.advance(1);
    expect(p.alive).toBe(false);
    expect(p.deathCause).toBe('受寒');
    expect(p.health).toBe(0);
    expect(sim.getOverview().stats.deaths).toBe(1);
    expect(sim.getOverview().stats.coldDeaths).toBe(1);
  });

  it('attributes death to cold only when cold damage makes an alive person cross zero', () => {
    const weak = makeSim(2, 10, 24);
    const p = onlySettledAdult(weak, -10, 800);
    p.health = 0.2;
    p.satiety = 5;
    p.thirst = 100;
    weak.advance(1);
    expect(p.alive).toBe(false);
    expect(p.deathCause).toBe('衰竭');
    expect(weak.getOverview().stats.coldDeaths).toBe(0);

    // 让所在格远离水源：否则口渴为 0 的人会先被饮水救回，测不到「干渴」优先。
    for (const [field, cause] of [['satiety', '饥饿'], ['thirst', '干渴']] as const) {
      const sim = makeSim(2, 10, 24);
      const q = onlySettledAdult(sim, -10, 800);
      sim.world.waterDist[0] = 9999;
      q[field] = 0;
      sim.advance(1);
      expect(q.alive).toBe(false);
      expect(q.deathCause).toBe(cause);
      expect(sim.getOverview().stats.deaths).toBe(1);
      expect(sim.getOverview().stats.coldDeaths).toBe(0);
    }
  });

  it('speeds/slows dawn forage regrowth by gT×gP and never caps above forageCap', () => {
    const values: number[] = [];
    for (const T of [2, 12]) {
      const sim = makeSim(3, 1, 24);
      sim.people = [];
      fillClimate(sim, T, 300);
      sim.world.forageCap.fill(0);
      sim.world.forageStock.fill(0);
      sim.world.forageCap[0] = 10;
      sim.world.forageStock[0] = 0;
      sim.tick = 23;
      sim.advance(1);
      values.push(sim.world.forageStock[0]);
    }
    expect(values[0]).toBe(0); // gT(2)=0
    expect(values[1]).toBeCloseTo(0.32); // (10×.08+.05)×.375=.31875，存储保留两位
    const capped = makeSim(4, 1, 24);
    capped.people = [];
    fillClimate(capped, 12, 300);
    capped.world.forageCap.fill(0);
    capped.world.forageStock.fill(0);
    capped.world.forageCap[0] = 0.001;
    capped.world.forageStock[0] = 0.001;
    capped.tick = 23;
    capped.advance(1);
    expect(capped.world.forageStock[0]).toBeLessThanOrEqual(capped.world.forageCap[0]);
  });

  it('keeps missing climate arrays on the old neutral rules', () => {
    const sim = makeSim(5, 10, 24);
    const p = onlySettledAdult(sim, 12, 800);
    delete sim.world.temperatureC;
    delete sim.world.precipitationMm;
    sim.advance(1);
    const modifiers = geneticModifiers(p.genome);
    expect(100 - p.satiety).toBeCloseTo(0.22 * modifiers.foodLossMultiplier, 8);
    expect(100 - p.thirst).toBeCloseTo(0.35 * modifiers.thirstLossMultiplier, 8);
  });
});
