import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SkillDef } from '../src/core/contracts.js';
import { buildPersonNowView } from '../src/core/present.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(
  fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')
).skills;

function makeSim(): WorldSimulation {
  return new WorldSimulation({ seed: 20261224, population: 600, worldSize: 64, skillDefs: skills });
}

describe('read-only present projection', () => {
  it('mirrors live fields, keeps personal gear separate from household stores and does not mutate', () => {
    const sim = makeSim();
    sim.advance(720);
    const person = sim.people.find((p) => p.alive && p.householdId !== null)!;
    expect(person).toBeDefined();
    const before = JSON.stringify(sim.toSnapshot());
    const now = buildPersonNowView(sim, person);
    expect(JSON.stringify(sim.toSnapshot())).toBe(before);
    expect(now.tick).toBe(720);
    expect(now.timeLabel).toBe('第1年 2月1日 00:00');
    expect(now.alive).toBe(true);
    expect(now.cell).toBe(Math.floor(person.z) * 64 + Math.floor(person.x));
    expect(now.vitals).not.toBeNull();
    expect(now.vitals!.health).toBeCloseTo(Math.round(person.health * 10) / 10, 5);
    expect(now.personal.carryingFood).toBe(person.carryingFood);
    expect(now.householdId).toBe(person.householdId);
    if (person.householdId) {
      const h = sim.civ.households.find((x) => x.id === person.householdId)!;
      const stock = sim.civ.adaptation.materials[h.id] ?? { fiber: 0, wood: 0, stone: 0, clay: 0 };
      expect(now.household).not.toBeNull();
      expect(now.household!.id).toBe(h.id);
      expect(now.household!.headName).toBe(sim.people.find((p) => p.id === h.headId)!.name);
      expect(now.household!.isHead).toBe(h.headId === person.id);
      expect(now.household!.memberCount).toBe(h.memberIds.length);
      expect(now.household!.granary).toBe(h.granary);
      expect(now.household!.materials.map((m) => m.amount)).toEqual([
        stock.fiber,
        stock.wood,
        stock.stone,
        stock.clay
      ]);
    }
    expect(now.activeAfflictions).toEqual([]);
    expect(now.tags).toEqual([]);
  });

  it('falls back neutrally when an old world has no climate arrays', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    delete sim.world.temperatureC;
    delete sim.world.precipitationMm;
    delete sim.world.climateZones;
    delete sim.world.elevationMeters;
    const now = buildPersonNowView(sim, person);
    expect(now.climate).toBeNull();
    expect(now.annualTemperatureC).toBeNull();
    expect(now.annualPrecipitationMm).toBeNull();
    expect(now.elevationMeters).toBeNull();
    expect(now.vitals?.health).toBeCloseTo(Math.round(person.health * 10) / 10, 5);
  });

  it('shows no living vitals for someone already dead', () => {
    const sim = makeSim();
    const person = sim.people[0];
    person.alive = false;
    person.deathTick = 4;
    person.deathCause = '衰竭';
    const now = buildPersonNowView(sim, person);
    expect(now.alive).toBe(false);
    expect(now.vitals).toBeNull();
    expect(now.hourly).toEqual({ hungerLoss: 0, thirstLoss: 0, coldLoss: 0 });
    expect(now.tags).toEqual([]);
  });
});
