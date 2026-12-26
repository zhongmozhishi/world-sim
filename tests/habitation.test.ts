import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASE_HARVEST, type CivicField, type CivicHousehold } from '../src/core/civ.js';
import type { Person, Settlement, SkillDef } from '../src/core/contracts.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;
const SIZE = 32;
const SEED = 20261224;

function makeSim(): WorldSimulation {
  return new WorldSimulation({ seed: SEED, population: 120, worldSize: SIZE, skillDefs: skills });
}

function findSafeLand(sim: WorldSimulation): { cell: number; x: number; z: number } {
  const { size, heights, waterLevel } = sim.world;
  for (let z = 6; z < size - 6; z += 1) {
    for (let x = 6; x < size - 6; x += 1) {
      let safe = true;
      for (let dz = -3; dz <= 3 && safe; dz += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
          if (heights[(z + dz) * size + x + dx] <= waterLevel) {
            safe = false;
            break;
          }
        }
      }
      if (safe) return { cell: z * size + x, x, z };
    }
  }
  throw new Error('no safe land found');
}

function addHousehold(sim: WorldSimulation): {
  household: CivicHousehold;
  field: CivicField;
  head: Person;
  partner: Person;
  child: Person;
  land: { cell: number; x: number; z: number };
} {
  const land = findSafeLand(sim);
  const people = sim.people.filter((person) => person.alive && person.id !== 'P000001').slice(0, 3);
  const [head, partner, child] = people;
  for (const person of people) {
    person.settledTick = 1;
    person.settlementId = 'ST0001';
    person.householdId = 'H00001';
    person.homeCell = land.cell;
    person.bondId = null;
  }
  head.relations = [
    { otherId: partner.id, kind: 'partner', intensity: 70 },
    { otherId: child.id, kind: 'child', intensity: 70 }
  ];
  const settlement: Settlement = {
    id: 'ST0001',
    name: '测试河谷',
    x: land.x + 0.5,
    z: land.z + 0.5,
    population: people.length,
    foundedTick: 1,
    founderId: head.id,
    stage: 'S1',
    active: true
  };
  sim.settlements = [settlement];
  const household: CivicHousehold = {
    id: 'H00001',
    settlementId: 'ST0001',
    headId: head.id,
    memberIds: people.map((person) => person.id),
    granary: 12,
    foundedTick: 1,
    fieldIds: ['F00001']
  };
  const field: CivicField = {
    id: 'F00001',
    settlementId: 'ST0001',
    householdId: 'H00001',
    cell: land.cell,
    status: 'untilled',
    sownTick: null,
    readyTick: null,
    yieldEstimate: BASE_HARVEST,
    lastHarvestTick: null,
    sowings: 0,
    harvests: 0,
    grainProduced: 0,
    failedHarvests: 0,
    sowedBy: null,
    harvestedBy: null
  };
  sim.civ.households.push(household);
  sim.civ.fields.push(field);
  return { household, field, head, partner, child, land };
}

describe('habitation observation view', () => {
  it('is empty before any household exists', () => {
    const sim = makeSim();
    const view = sim.getHabitationView();
    expect(view.tick).toBe(0);
    expect(view.revision).toBe(sim.revision);
    expect(view.houses).toEqual([]);
    expect(view.fields).toEqual([]);
    expect(view.stats).toEqual({
      households: 0,
      housedHouseholds: 0,
      unhousedHouseholds: 0,
      residents: 0,
      fields: 0,
      untilled: 0,
      growing: 0,
      ripe: 0,
      stubble: 0
    });
  });

  it('projects a household into a 3×3 house, its residents, furniture and its field', () => {
    const sim = makeSim();
    const { household, field, head, partner, child, land } = addHousehold(sim);
    sim.civ.adaptation.materials[household.id] = { fiber: 4, wood: 1, stone: 0, clay: 2 };
    sim.civ.adaptation.outfits[head.id] = {
      personId: head.id,
      item: 'raincoat',
      condition: 80,
      madeTick: 1,
      madeBy: head.id
    };
    const before = JSON.stringify(sim.civ);
    const view = sim.getHabitationView();
    const house = view.houses[0];

    expect(view.houses).toHaveLength(1);
    expect(house.id).toBe('D00001');
    expect(house.householdId).toBe('H00001');
    expect(house.headId).toBe(head.id);
    expect(house.headName).toBe(head.name);
    expect(house.settlementId).toBe('ST0001');
    expect(house.settlementName).toBe('测试河谷');
    expect(house.cells).toHaveLength(9);
    expect(new Set(house.cells).size).toBe(9);
    expect(house.cells).not.toContain(field.cell);
    expect(house.cells.every((cell) => sim.world.heights[cell] > sim.world.waterLevel)).toBe(true);
    expect(house.anchorCell).not.toBe(land.cell);
    expect(house.x).toBe((house.anchorCell % SIZE) + 0.5);
    expect(house.z).toBe(Math.floor(house.anchorCell / SIZE) + 0.5);
    expect(house.groundY).toBe(Math.max(...house.cells.map((cell) => sim.world.heights[cell])));
    expect(house.granary).toBe(12);
    expect(house.fieldCount).toBe(1);
    expect(house.residents.map((resident) => resident.id)).toEqual([head.id, partner.id, child.id]);
    expect(house.residents.map((resident) => resident.relation)).toEqual(['户主', '伴侣', '子女']);
    expect(house.residents[0].isHead).toBe(true);
    expect(house.residents[1].isHead).toBe(false);
    expect(house.residents[0].sexLabel).toBe(head.sex === 'f' ? '女' : '男');
    expect(house.residents[0].age).toBeGreaterThanOrEqual(0);
    expect(house.furniture.map((item) => item.kind)).toEqual([
      'bedroll',
      'hearth',
      'grainJar',
      'materialRack',
      'raincoat'
    ]);
    const coat = house.furniture.find((item) => item.kind === 'raincoat')!;
    expect(coat.count).toBe(1);
    expect(coat.detail).toContain('80%');
    expect(house.furniture.find((item) => item.kind === 'grainJar')!.detail).toContain('12');
    expect(house.furniture.find((item) => item.kind === 'materialRack')!.detail).toContain('草纤维 4');

    expect(view.fields).toHaveLength(1);
    const fieldView = view.fields[0];
    expect(fieldView.id).toBe('F00001');
    expect(fieldView.cell).toBe(field.cell);
    expect(fieldView.householdName).toBe(head.name);
    expect(fieldView.status).toBe('untilled');
    expect(fieldView.statusLabel).toBe('待垦');
    expect(fieldView.x).toBe(land.x + 0.5);
    expect(fieldView.z).toBe(land.z + 0.5);
    expect(fieldView.y).toBe(sim.world.heights[field.cell]);
    expect(fieldView.cropThermal).toBeGreaterThanOrEqual(0);
    expect(fieldView.cropThermal).toBeLessThanOrEqual(1);
    expect(fieldView.cropMoisture).toBeGreaterThan(0.3);
    expect(fieldView.droughtRisk).toBeGreaterThan(0);
    expect(view.stats).toEqual({
      households: 1,
      housedHouseholds: 1,
      unhousedHouseholds: 0,
      residents: 3,
      fields: 1,
      untilled: 1,
      growing: 0,
      ripe: 0,
      stubble: 0
    });
    expect(JSON.stringify(sim.civ)).toBe(before);
  });

  it('is deterministic for the same state and mutates nothing on repeated reads', () => {
    const sim = makeSim();
    addHousehold(sim);
    const before = JSON.stringify({ tick: sim.tick, revision: sim.revision, civ: sim.civ, world: sim.world });
    const first = JSON.stringify(sim.getHabitationView());
    const second = JSON.stringify(sim.getHabitationView());
    expect(second).toBe(first);
    expect(JSON.stringify({ tick: sim.tick, revision: sim.revision, civ: sim.civ, world: sim.world })).toBe(before);
  });

  it('leaves households without enough dry ground unhoused instead of overlapping water', () => {
    const sim = makeSim();
    const { household, head } = addHousehold(sim);
    sim.civ.households = [household];
    sim.civ.fields = [];
    sim.world.heights.fill(sim.world.waterLevel);
    const view = sim.getHabitationView();
    expect(view.houses).toEqual([]);
    expect(view.stats.households).toBe(1);
    expect(view.stats.housedHouseholds).toBe(0);
    expect(view.stats.unhousedHouseholds).toBe(1);
    expect(head.homeCell).not.toBeNull();
  });
});
