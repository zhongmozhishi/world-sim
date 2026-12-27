import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ageYearsAt } from '../src/core/calendar.js';
import { coldLossPerHour } from '../src/core/climate.js';
import type { SkillDef } from '../src/core/contracts.js';
import { geneticModifiers } from '../src/core/genetics.js';
import { WorldSimulation } from '../src/core/simulation.js';
import { createWeatherState } from '../src/core/weather.js';

const skills: SkillDef[] = JSON.parse(
  fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')
).skills;

function isolate(
  temperatureC = 20,
  precipitationMm = 500,
  startTick = 4809
): { sim: WorldSimulation; p: ReturnType<typeof pick> } {
  const sim = new WorldSimulation({ seed: 20261224, population: 600, worldSize: 64, skillDefs: skills });
  const p = pick(sim);
  for (const q of sim.people) if (q !== p) q.alive = false;
  p.householdId = null;
  p.bondId = null;
  p.carryingFood = 0;
  p.settledTick = null;
  p.settlementId = null;
  p.homeCell = null;
  p.health = 90;
  sim.world.forageStock.fill(0);
  sim.world.waterDist.fill(9999);
  sim.world.temperatureC!.fill(temperatureC);
  sim.world.precipitationMm!.fill(precipitationMm);
  // The warm-season start keeps the hunger/thirst cases free of cold loss.
  sim.tick = startTick;
  sim.weather = createWeatherState(sim.world, startTick);
  return { sim, p };
}

function pick(sim: WorldSimulation) {
  return sim.people.find((q) => q.alive && ageYearsAt(q.birthTick, 0) >= 20)!;
}

describe('affliction records from real health losses', () => {
  it('records hunger loss at the existing threshold', () => {
    const { sim, p } = isolate();
    const T0 = sim.tick;
    p.satiety = 8;
    p.thirst = 100;
    const before = p.health;
    sim.step();
    expect(p.afflictions).toHaveLength(1);
    expect(p.afflictions![0]).toMatchObject({
      id: `${p.id}:hunger:${T0}`,
      kind: 'hunger',
      startedTick: T0,
      lastDamagedTick: T0,
      endedTick: null,
      hours: 1
    });
    expect(p.afflictions![0].totalLoss).toBeCloseTo(0.42, 6);
    expect(p.afflictions![0].totalLoss).toBeCloseTo(before - p.health, 6);
    expect(p.afflictions![0].minHealth).toBeCloseTo(p.health, 6);
  });

  it('records thirst loss only when water is not restored', () => {
    const { sim, p } = isolate();
    const T0 = sim.tick;
    p.satiety = 100;
    p.thirst = 8;
    const before = p.health;
    sim.step();
    expect(p.afflictions).toHaveLength(1);
    expect(p.afflictions![0]).toMatchObject({ kind: 'thirst', id: `${p.id}:thirst:${T0}` });
    expect(p.afflictions![0].totalLoss).toBeCloseTo(0.5, 6);
    expect(p.afflictions![0].totalLoss).toBeCloseTo(before - p.health, 6);
  });

  it('records cold loss using the same hourly cold derivation', () => {
    const { sim, p } = isolate(-30, 900, 0);
    p.satiety = 50;
    p.thirst = 50;
    const cell = Math.floor(p.z) * 64 + Math.floor(p.x);
    sim.step();
    const expected =
      coldLossPerHour(sim.climateAtCell(cell).coldIntensity, 0) *
      geneticModifiers(p.genome).coldLossMultiplier;
    expect(expected).toBeGreaterThan(0);
    expect(p.afflictions).toHaveLength(1);
    expect(p.afflictions![0]).toMatchObject({ kind: 'cold', id: `${p.id}:cold:0` });
    expect(p.afflictions![0].totalLoss).toBeCloseTo(expected, 6);
    expect(90 - p.health).toBeCloseTo(expected, 6);
  });

  it('records all three kinds separately in one tick and accumulates continuous hours', () => {
    const { sim, p } = isolate(-30, 900, 0);
    p.satiety = 8;
    p.thirst = 8;
    p.health = 90;
    sim.step();
    expect(p.afflictions!.map((a) => a.kind).sort()).toEqual(['cold', 'hunger', 'thirst']);
    expect(p.afflictions!.every((a) => a.hours === 1)).toBe(true);
    sim.world.forageStock.fill(0);
    p.carryingFood = 0;
    // Keep all three triggers on for two more hours.
    sim.step();
    sim.step();
    expect(p.afflictions).toHaveLength(3);
    for (const a of p.afflictions!) {
      expect(a.hours).toBe(3);
      expect(a.lastDamagedTick).toBe(2);
      expect(a.endedTick).toBeNull();
    }
    const losses = p.afflictions!.reduce((sum, a) => sum + a.totalLoss, 0);
    expect(p.health).toBeCloseTo(90 - losses, 6);
    expect(losses).toBeGreaterThan(0);
  });

  it('closes after 12 hours without damage and opens a new record on re-injury', () => {
    const { sim, p } = isolate();
    const T0 = sim.tick;
    p.satiety = 8;
    p.thirst = 100;
    sim.step();
    const first = p.afflictions![0];
    expect(first.endedTick).toBeNull();
    // Heal and keep the person out of every loss trigger for twelve full ticks.
    p.satiety = 100;
    p.thirst = 100;
    p.health = 90;
    for (let i = 0; i < 11; i++) sim.step();
    expect(first.endedTick).toBeNull();
    expect(first.hours).toBe(1);
    sim.step();
    expect(first.endedTick).toBe(T0 + 12);
    expect(p.afflictions).toHaveLength(1);
    const endedAt = p.afflictions![0].endedTick;
    p.satiety = 8;
    sim.step();
    expect(p.afflictions).toHaveLength(2);
    expect(p.afflictions![1].id).toBe(`${p.id}:hunger:${T0 + 13}`);
    expect(endedAt).toBe(T0 + 12);
  });

  it('closes an open record at the tick of death', () => {
    const { sim, p } = isolate();
    const T0 = sim.tick;
    p.satiety = 8;
    p.thirst = 100;
    p.health = 0.3;
    sim.step();
    expect(p.alive).toBe(false);
    expect(p.afflictions).toHaveLength(1);
    expect(p.afflictions![0]).toMatchObject({
      kind: 'hunger',
      startedTick: T0,
      lastDamagedTick: T0,
      endedTick: T0
    });
  });
});
