import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { adaptationHour, stockFor } from '../src/core/adaptation.js';
import { TICKS_PER_YEAR, ageYearsAt } from '../src/core/calendar.js';
import { climateAt } from '../src/core/climate.js';
import type { CivicField, CivicHousehold } from '../src/core/civ.js';
import { ATTR_DEFS, type Person, type Settlement, type SkillDef } from '../src/core/contracts.js';
import {
  BASE_CARRY_CAPACITY,
  carryCapacity,
  craftToolsHour,
  foodRoom,
  getTool,
  grantTool,
  huntHour,
  toolWeight
} from '../src/core/items.js';
import {
  addHouseholdPelts,
  householdPelts,
  type OccupationKind,
  type ToolKind
} from '../src/core/livelihood.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 600, worldSize = 64): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

function settledSim(): WorldSimulation {
  const sim = makeSim();
  sim.advance(72);
  sim.climateAtCell = (cell) => climateAt(sim.world, cell);
  return sim;
}

function cellIndex(sim: WorldSimulation, x: number, z: number): number {
  return z * sim.world.size + x;
}

function floodRadius8(sim: WorldSimulation, settlement: Settlement): void {
  const cx = Math.floor(settlement.x);
  const cz = Math.floor(settlement.z);
  for (let dz = -8; dz <= 8; dz++) {
    for (let dx = -8; dx <= 8; dx++) {
      const i = cellIndex(sim, cx + dx, cz + dz);
      sim.world.heights[i] = sim.world.waterLevel - 1;
      sim.world.biomes[i] = 0;
      sim.world.waterDist[i] = 0;
    }
  }
}

function rewriteCell(
  sim: WorldSimulation,
  x: number,
  z: number,
  patch: { land: boolean; biome: number; waterDist: number }
): void {
  const i = cellIndex(sim, x, z);
  sim.world.heights[i] = patch.land ? sim.world.waterLevel + 1 : sim.world.waterLevel - 1;
  sim.world.biomes[i] = patch.biome;
  sim.world.waterDist[i] = patch.waterDist;
}

interface TestHousehold {
  sim: WorldSimulation;
  settlement: Settlement;
  household: CivicHousehold;
  adults: Person[];
}

/** 与 items.test.ts 相同的夹具：内部聚落第一户，前 adultCount 个自由健康成人，清除既有主业与 L02/L06。 */
function testHousehold(adultCount = 2): TestHousehold {
  const sim = settledSim();
  const T = 72;
  const settlement = sim.settlements.find((s) => {
    const cx = Math.floor(s.x);
    const cz = Math.floor(s.z);
    return (
      s.active && cx >= 8 && cz >= 8 && cx + 8 < sim.world.size && cz + 8 < sim.world.size &&
      sim.civ.households.some((h) => h.settlementId === s.id)
    );
  });
  if (!settlement) throw new Error('no interior settlement with a household');
  const household = sim.civ.households.find((h) => h.settlementId === settlement.id)!;
  const adults = sim.people
    .filter((p) => p.alive && p.bondId === null && ageYearsAt(p.birthTick, T) >= 20 && p.health > 60)
    .slice(0, adultCount);
  if (adults.length < adultCount) throw new Error('too few free adults');
  const cx = Math.floor(settlement.x);
  const cz = Math.floor(settlement.z);
  sim.world.temperatureC = new Array(sim.world.heights.length).fill(-10);
  sim.world.precipitationMm = new Array(sim.world.heights.length).fill(800);
  floodRadius8(sim, settlement);
  rewriteCell(sim, cx, cz, { land: true, biome: 1, waterDist: 3 });
  household.headId = adults[0].id;
  household.memberIds = adults.map((p) => p.id);
  household.fieldIds = [];
  household.granary = 0;
  // 夹具只保留测试显式 giveJob 的人；否则 settledSim 分的主业会抢走第一件工具。
  sim.civ.livelihood.occupations = {};
  for (const p of adults) {
    p.bondId = null;
    p.householdId = household.id;
    p.settlementId = settlement.id;
    p.settledTick = 1;
    p.homeCell = cellIndex(sim, cx, cz);
    p.x = cx + 0.5;
    p.z = cz + 0.5;
    p.targetCell = null;
    p.birthTick = T - 30 * TICKS_PER_YEAR;
    p.satiety = 100;
    p.thirst = 100;
    p.health = 100;
    p.carryingFood = 0;
    delete p.skills.L02;
    delete p.skills.L06;
  }
  return { sim, settlement, household, adults };
}

function giveJob(sim: WorldSimulation, person: Person, job: OccupationKind): void {
  sim.civ.livelihood.occupations[person.id] = { job, sinceTick: 0 };
}

/** 全户都受寒且同样无衣时，needMember 按 id 字典序取第一个（与 items.test.ts 相同）。 */
function firstUnclothed(adults: Person[]): Person {
  return [...adults].sort((a, b) => a.id.localeCompare(b.id))[0];
}

/** 只看本片新增的账目：定居时 occupations 写入的 job 账不算。 */
function ledgerOf(sim: WorldSimulation) {
  return sim.civ.livelihood.ledger.filter((l) => l.kind !== 'job');
}

function addField(g: TestHousehold, id = 'F9001'): CivicField {
  const field: CivicField = {
    id,
    settlementId: g.settlement.id,
    householdId: g.household.id,
    cell: cellIndex(g.sim, Math.floor(g.settlement.x), Math.floor(g.settlement.z)),
    status: 'untilled',
    sownTick: null,
    readyTick: null,
    yieldEstimate: 7,
    lastHarvestTick: null,
    sowings: 0,
    harvests: 0,
    grainProduced: 0,
    failedHarvests: 0,
    sowedBy: null,
    harvestedBy: null
  };
  g.household.fieldIds.push(id);
  g.sim.civ.fields.push(field);
  return field;
}

/** 把 rng 换成只返回固定 d20 的替身，并记录每次 d20 的调用参数。 */
function stubD20(sim: WorldSimulation, value: number): unknown[][] {
  const calls: unknown[][] = [];
  sim.rng = {
    d20: (...args: unknown[]) => {
      calls.push(args);
      return value;
    }
  } as unknown as WorldSimulation['rng'];
  return calls;
}

const CON_INDEX = ATTR_DEFS.findIndex((d) => d.key === 'CON');

describe('huntHour with a bow: +2 context, +1 extra pelt, and a worn bow on every hunt', () => {
  it('flips a d20=10 roll with +2 and brings back one extra pelt (2 total)', () => {
    const g = testHousehold(2);
    const { sim, settlement, household, adults } = g;
    const hunter = adults[0];
    giveJob(sim, hunter, 'hunter');
    hunter.attr[CON_INDEX] = 10;
    hunter.skills.F02 = { grade: 0, xp: 0 };
    const bow = grantTool(sim, hunter.id, 'bow', 'P-maker', 200);

    // d20=10 + CON 0 + F02 0 + 弓 2 = 12 ≥ DC 12；若按矛 +1 则只有 11 会失败。
    const calls = stubD20(sim, 10);
    expect(huntHour(sim, hunter, 200)).toBe(true);
    expect(calls).toEqual([['resolve', 200, hunter.id, 'ACT-HUNT', 0, 0, 'outcome']]);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(2);
    expect(bow.durability).toBe(29);
    expect(hunter.skills.F02).toEqual({ grade: 0, xp: 3 });
    expect(ledgerOf(sim)).toHaveLength(1);
    expect(ledgerOf(sim)[0]).toMatchObject({
      tick: 200, settlementId: settlement.id, householdId: household.id, kind: 'hunt'
    });
    expect(ledgerOf(sim)[0].note).toContain(hunter.name);
    expect(ledgerOf(sim)[0].note).toContain('弓');
    expect(ledgerOf(sim)[0].note).toContain('2 张兽皮');
  });

  it('wears the bow on a failed hunt too, and breaking it on a miss yields no pelts', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const hunter = adults[0];
    giveJob(sim, hunter, 'hunter');
    hunter.attr[CON_INDEX] = 10;
    hunter.skills.F02 = { grade: 0, xp: 0 };
    const bow = grantTool(sim, hunter.id, 'bow', 'P-maker', 210);
    bow.durability = 2;

    // d20=9 + 2 = 11 < 12 → 失败，但弓照样 2→1。
    stubD20(sim, 9);
    expect(huntHour(sim, hunter, 210)).toBe(true);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(0);
    expect(bow.durability).toBe(1);
    expect(hunter.skills.F02).toEqual({ grade: 0, xp: 1 });
    expect(ledgerOf(sim)).toHaveLength(0);

    // 再次失败：耐久 1→0，弓用坏；没有兽皮、没有 hunt 账，只有一条 broken。
    stubD20(sim, 9);
    expect(huntHour(sim, hunter, 211)).toBe(true);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(0);
    expect(getTool(sim, hunter.id, 'bow')).toBeUndefined();
    expect(sim.civ.livelihood.tools[hunter.id]).toBeUndefined();
    expect(hunter.skills.F02).toEqual({ grade: 0, xp: 2 });
    expect(ledgerOf(sim)).toHaveLength(1);
    expect(ledgerOf(sim)[0].kind).toBe('broken');
    expect(ledgerOf(sim)[0].note).toContain('弓');
  });

  it('with both bow and spear only the bow is used: +2 not +1, no spear wear, no stacked pelts', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const hunter = adults[0];
    giveJob(sim, hunter, 'hunter');
    hunter.attr[CON_INDEX] = 10;
    hunter.skills.F02 = { grade: 0, xp: 0 };
    const bow = grantTool(sim, hunter.id, 'bow', 'P-maker', 220);
    const spear = grantTool(sim, hunter.id, 'spear', 'P-maker', 220);

    // 同样 d20=10：弓 +2 → 12 成功；成功后兽皮 2（基础 1 + 弓 1），不叠矛的第三张。
    stubD20(sim, 10);
    expect(huntHour(sim, hunter, 220)).toBe(true);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(2);
    expect(bow.durability).toBe(29);
    expect(spear.durability).toBe(24);
    const huntLines = ledgerOf(sim).filter((l) => l.kind === 'hunt');
    expect(huntLines).toHaveLength(1);
    expect(huntLines[0].note).toContain('弓');
    expect(huntLines[0].note).not.toContain('石矛');
    expect(huntLines[0].note).toContain('2 张兽皮');

    // 失败的一次：仍然只耗弓，矛原封不动。
    stubD20(sim, 8);
    expect(huntHour(sim, hunter, 221)).toBe(true);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(2);
    expect(bow.durability).toBe(28);
    expect(spear.durability).toBe(24);
  });

  it('delivers the extra pelt on the hunt that breaks the bow, then writes hunt + broken lines', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const hunter = adults[0];
    giveJob(sim, hunter, 'hunter');
    hunter.attr[CON_INDEX] = 10;
    hunter.skills.F02 = { grade: 0, xp: 0 };
    const bow = grantTool(sim, hunter.id, 'bow', 'P-maker', 230);
    bow.durability = 1;
    stubD20(sim, 15);

    expect(huntHour(sim, hunter, 232)).toBe(true);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(2);
    expect(getTool(sim, hunter.id, 'bow')).toBeUndefined();
    expect(sim.civ.livelihood.tools[hunter.id]).toBeUndefined();
    const kinds = ledgerOf(sim).map((l) => l.kind);
    expect(kinds).toEqual(['hunt', 'broken']);
    expect(ledgerOf(sim)[0].note).toContain('2 张兽皮');
    expect(ledgerOf(sim)[0].note).toContain('弓');
    expect(ledgerOf(sim)[1].note).toContain('弓');
  });

  it('spear regression: without a bow the old +1 context, +1 extra pelt and spear wear still hold', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const hunter = adults[0];
    giveJob(sim, hunter, 'hunter');
    hunter.attr[CON_INDEX] = 10;
    hunter.skills.F02 = { grade: 0, xp: 0 };
    const spear = grantTool(sim, hunter.id, 'spear', 'P-maker', 240);

    // d20=11 + 矛 1 = 12 成功；无弓时不走弓分支。
    stubD20(sim, 11);
    expect(huntHour(sim, hunter, 240)).toBe(true);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(2);
    expect(spear.durability).toBe(23);
    expect(hunter.skills.F02).toEqual({ grade: 0, xp: 3 });
    expect(ledgerOf(sim)[0].note).toContain('石矛');
    expect(ledgerOf(sim)[0].note).toContain('2 张兽皮');
  });
});

describe('craftToolsHour priority: hunter → bow→spear, fisher → net→hook, forager → stick→basket, needle → adze → axe', () => {
  it('hunters get bows before spears, across memberIds order within the household', () => {
    const g = testHousehold(3);
    const { sim, household, adults } = g;
    const [artisan, h1, h2] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, h1, 'hunter');
    giveJob(sim, h2, 'hunter');
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 10, wood: 10, stone: 10, clay: 0 });

    expect(craftToolsHour(sim, artisan, 300)).toBe(true);
    expect(getTool(sim, h1.id, 'bow')?.id).toBe('TL1');
    expect(getTool(sim, h2.id, 'bow')).toBeUndefined();
    expect(craftToolsHour(sim, artisan, 301)).toBe(true);
    expect(getTool(sim, h2.id, 'bow')?.id).toBe('TL2');
    // 两名猎户都有弓之后才轮到矛，仍是 h1 先。
    expect(craftToolsHour(sim, artisan, 302)).toBe(true);
    expect(getTool(sim, h1.id, 'spear')?.id).toBe('TL3');
    expect(craftToolsHour(sim, artisan, 303)).toBe(true);
    expect(getTool(sim, h2.id, 'spear')?.id).toBe('TL4');
    expect(getTool(sim, h1.id, 'spear')?.madeBy).toBe(artisan.id);
    expect(stock).toMatchObject({ fiber: 6, wood: 4, stone: 8 });
    expect(ledgerOf(sim).map((l) => l.kind)).toEqual(['craft', 'craft', 'craft', 'craft']);
  });

  it('fishers get a fishing net before a fish hook', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [artisan, fisher] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, fisher, 'fisher');
    const stock = stockFor(sim.civ.adaptation, household.id);
    // 渔网：纤维 5 木 1；鱼钩：纤维 1 石 1 —— 初始库存正好各够两件。
    Object.assign(stock, { fiber: 6, wood: 1, stone: 1, clay: 0 });

    expect(craftToolsHour(sim, artisan, 310)).toBe(true);
    expect(getTool(sim, fisher.id, 'fishingNet')).toMatchObject({
      id: 'TL1', kind: 'fishingNet', durability: 20, maxDurability: 20, madeBy: artisan.id
    });
    expect(getTool(sim, fisher.id, 'fishHook')).toBeUndefined();
    expect(stock).toMatchObject({ fiber: 1, wood: 0, stone: 1 });

    expect(craftToolsHour(sim, artisan, 311)).toBe(true);
    expect(getTool(sim, fisher.id, 'fishHook')).toMatchObject({
      id: 'TL2', kind: 'fishHook', durability: 30, maxDurability: 30, madeBy: artisan.id
    });
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
  });

  it('foragers get a digging stick then a basket; a sewing forager still gets the needle only after both', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [artisan, forager] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, forager, 'forager');
    // 会制衣（L02≥1）的采食者：需求 6、7 的棒/篓都排在需求 8 的骨针之前。
    forager.skills.L02 = { grade: 1, xp: 0 };
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 10, wood: 10, stone: 10, clay: 0 });

    expect(craftToolsHour(sim, artisan, 320)).toBe(true);
    expect(getTool(sim, forager.id, 'diggingStick')).toMatchObject({
      id: 'TL1', kind: 'diggingStick', durability: 30, maxDurability: 30, madeBy: artisan.id
    });
    expect(stock).toMatchObject({ fiber: 10, wood: 8, stone: 10 });

    expect(craftToolsHour(sim, artisan, 321)).toBe(true);
    expect(getTool(sim, forager.id, 'basket')).toMatchObject({
      id: 'TL2', kind: 'basket', durability: 40, maxDurability: 40, madeBy: artisan.id
    });
    expect(stock).toMatchObject({ fiber: 5, wood: 7, stone: 10 });

    expect(craftToolsHour(sim, artisan, 322)).toBe(true);
    expect(getTool(sim, forager.id, 'boneNeedle')).toMatchObject({
      id: 'TL3', kind: 'boneNeedle', durability: 24, maxDurability: 24, madeBy: artisan.id
    });
    expect(stock).toMatchObject({ fiber: 4, wood: 7, stone: 9 });
    expect(sim.civ.livelihood.tools[forager.id].map((t) => t.kind)).toEqual([
      'diggingStick', 'basket', 'boneNeedle'
    ]);

    // 采食者自己的三项都齐了之后才轮到匠人的石凿（需求 9）。
    expect(craftToolsHour(sim, artisan, 323)).toBe(true);
    expect(getTool(sim, artisan.id, 'adze')?.id).toBe('TL4');
    expect(getTool(sim, forager.id, 'adze')).toBeUndefined();
  });

  it('a sewing artisan gets needle → adze → axe in that order; axe is made with the adze it just got', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [artisan] = adults;
    giveJob(sim, artisan, 'artisan');
    artisan.skills.L06 = { grade: 1, xp: 0 };
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 10, wood: 10, stone: 10, clay: 0 });

    // 1. 骨针：纤维 1 石 1。
    expect(craftToolsHour(sim, artisan, 330)).toBe(true);
    expect(getTool(sim, artisan.id, 'boneNeedle')).toMatchObject({
      id: 'TL1', kind: 'boneNeedle', durability: 24, maxDurability: 24, madeBy: artisan.id
    });
    expect(stock).toMatchObject({ fiber: 9, wood: 10, stone: 9 });
    expect(getTool(sim, artisan.id, 'adze')).toBeUndefined();

    // 2. 石凿：此时手里还没凿，木 1 石 2 全额扣。
    expect(craftToolsHour(sim, artisan, 331)).toBe(true);
    const adze = getTool(sim, artisan.id, 'adze')!;
    expect(adze).toMatchObject({ id: 'TL2', kind: 'adze', durability: 24, maxDurability: 24, madeBy: artisan.id });
    expect(stock).toMatchObject({ fiber: 9, wood: 9, stone: 7 });
    expect(getTool(sim, artisan.id, 'stoneAxe')).toBeUndefined();

    // 3. 石斧：有凿，木 2→1（实付木 1 石 1）；斧成后凿 24→23。
    expect(craftToolsHour(sim, artisan, 332)).toBe(true);
    expect(getTool(sim, artisan.id, 'stoneAxe')).toMatchObject({
      id: 'TL3', kind: 'stoneAxe', durability: 24, maxDurability: 24, madeBy: artisan.id
    });
    expect(stock).toMatchObject({ fiber: 9, wood: 8, stone: 6 });
    expect(adze.durability).toBe(23);
    expect(sim.civ.livelihood.tools[artisan.id].map((t) => t.kind)).toEqual(['boneNeedle', 'adze', 'stoneAxe']);
    expect(ledgerOf(sim).map((l) => l.kind)).toEqual(['craft', 'craft', 'craft']);

    // 三样齐了：不重复造。
    expect(craftToolsHour(sim, artisan, 333)).toBe(false);
    expect(stock).toMatchObject({ fiber: 9, wood: 8, stone: 6 });
  });

  it('L02≥1 alone qualifies a non-artisan for the bone needle (rule 8) but not for adze/axe', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [sewer, artisan] = adults;
    // sewer 没有主业，只有 L02 制衣手艺；artisan 是工匠但没有制衣手艺。
    sewer.skills.L02 = { grade: 1, xp: 0 };
    giveJob(sim, artisan, 'artisan');
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 10, wood: 10, stone: 10, clay: 0 });

    // 1. 骨针给 sewer（L02≥1），纤维 1 石 1。
    expect(craftToolsHour(sim, artisan, 340)).toBe(true);
    expect(getTool(sim, sewer.id, 'boneNeedle')).toMatchObject({ id: 'TL1', madeBy: artisan.id });
    expect(stock).toMatchObject({ fiber: 9, wood: 10, stone: 9 });

    // 2. 石凿只给 artisan（job === 'artisan'），木 1 石 2；sewer 没份。
    expect(craftToolsHour(sim, artisan, 341)).toBe(true);
    expect(getTool(sim, artisan.id, 'adze')).toMatchObject({ id: 'TL2', madeBy: artisan.id });
    expect(getTool(sim, sewer.id, 'adze')).toBeUndefined();
    expect(stock).toMatchObject({ fiber: 9, wood: 9, stone: 7 });

    // 3. 石斧只给 artisan（job），有凿省 1 木：实付木 1 石 1；sewer 没份。
    expect(craftToolsHour(sim, artisan, 342)).toBe(true);
    expect(getTool(sim, artisan.id, 'stoneAxe')).toMatchObject({ id: 'TL3', madeBy: artisan.id });
    expect(getTool(sim, sewer.id, 'stoneAxe')).toBeUndefined();
    expect(stock).toMatchObject({ fiber: 9, wood: 8, stone: 6 });
    expect(getTool(sim, artisan.id, 'adze')?.durability).toBe(23);

    expect(sim.civ.livelihood.tools[sewer.id].map((t) => t.kind)).toEqual(['boneNeedle']);
    expect(sim.civ.livelihood.tools[artisan.id].map((t) => t.kind)).toEqual(['adze', 'stoneAxe']);
    // sewer 不符合需求 9/10 的资格；artisan 的三样都齐了 → 不再造。
    expect(craftToolsHour(sim, artisan, 343)).toBe(false);
  });

  it('still only builds a hoe for a farmer whose household holds a field', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [artisan, farmer] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, farmer, 'farmer');
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 10, wood: 10, stone: 10, clay: 0 });

    // 没田：农人不符合需求 5；匠人先做自己的凿、斧。
    expect(craftToolsHour(sim, artisan, 350)).toBe(true);
    expect(getTool(sim, farmer.id, 'stoneHoe')).toBeUndefined();
    expect(craftToolsHour(sim, artisan, 351)).toBe(true);
    expect(getTool(sim, farmer.id, 'stoneHoe')).toBeUndefined();
    expect(getTool(sim, artisan.id, 'adze')).toBeDefined();
    expect(craftToolsHour(sim, artisan, 352)).toBe(false);

    // 有田：农人进需求 5；此时匠人持凿，锄的木 1 被省成 0（只扣石 2），凿再磨 1 点（做斧时已磨到 23 → 22）。
    addField(g);
    expect(craftToolsHour(sim, artisan, 353)).toBe(true);
    expect(getTool(sim, farmer.id, 'stoneHoe')?.madeBy).toBe(artisan.id);
    expect(getTool(sim, artisan.id, 'adze')?.durability).toBe(22);
  });
});

describe('adze craft saving: −1 wood only when the crafter holds a working adze and wood > 0', () => {
  it('saves the last wood (wood cost 1 → effective 0), reports actual cost, and keeps the wood stock', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [artisan, hunter] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, hunter, 'hunter');
    grantTool(sim, hunter.id, 'bow', artisan.id, 400); // 先有弓，需求轮到矛
    const adze = grantTool(sim, artisan.id, 'adze', artisan.id, 400);
    adze.durability = 3;
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 0, wood: 1, stone: 1, clay: 0 });

    expect(craftToolsHour(sim, artisan, 500)).toBe(true);
    const spear = getTool(sim, hunter.id, 'spear')!;
    expect(spear).toMatchObject({ id: 'TL3', kind: 'spear', durability: 24, maxDurability: 24, madeBy: artisan.id });
    // 矛原价木 1 石 1；有凿后木 1→0：木料一份没动，只扣石 1。
    expect(stock).toEqual({ fiber: 0, wood: 1, stone: 0, clay: 0 });
    expect(adze.durability).toBe(2);
    const craft = ledgerOf(sim).filter((l) => l.kind === 'craft');
    expect(craft).toHaveLength(1);
    expect(craft[0].note).toBe(`${artisan.name} 用石料 1 份给 ${hunter.name} 做了石矛`);
    expect(craft[0].note).not.toContain('木');
  });

  it('breaks the adze on its last saving craft after delivering the spear, and the next adze costs full wood', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [artisan, hunter] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, hunter, 'hunter');
    grantTool(sim, hunter.id, 'bow', artisan.id, 410);
    const adze = grantTool(sim, artisan.id, 'adze', artisan.id, 410);
    adze.durability = 1;
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 0, wood: 1, stone: 1, clay: 0 });

    // 木料只剩 1：有凿省到 0，矛照样做成；当次加成果生效，随后凿损坏。
    expect(craftToolsHour(sim, artisan, 510)).toBe(true);
    expect(getTool(sim, hunter.id, 'spear')?.id).toBe('TL3');
    expect(getTool(sim, artisan.id, 'adze')).toBeUndefined();
    expect(sim.civ.livelihood.tools[artisan.id]).toBeUndefined();
    expect(stock).toEqual({ fiber: 0, wood: 1, stone: 0, clay: 0 });
    expect(ledgerOf(sim).map((l) => l.kind)).toEqual(['craft', 'broken']);
    expect(ledgerOf(sim)[1].note).toContain('石凿');

    // 凿没了：下一件给自己做石凿（匠人缺凿），木 1 石 2 全额扣，不再省木。
    stock.stone = 2;
    expect(craftToolsHour(sim, artisan, 511)).toBe(true);
    expect(getTool(sim, artisan.id, 'adze')?.id).toBe('TL4');
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
  });

  it('does not wear the adze when the tool costs no wood (e.g. fishHook: fiber 1 + stone 1)', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [artisan, fisher] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, fisher, 'fisher');
    const adze = grantTool(sim, artisan.id, 'adze', artisan.id, 420);
    adze.durability = 5;
    grantTool(sim, fisher.id, 'fishingNet', artisan.id, 420); // 已有网，下一样才是鱼钩（wood 0）
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 2, wood: 5, stone: 2, clay: 0 });

    expect(craftToolsHour(sim, artisan, 520)).toBe(true);
    expect(getTool(sim, fisher.id, 'fishHook')?.id).toBe('TL3');
    // 鱼钩本来就不耗木：effective.wood 为 0，不触发用凿。
    expect(adze.durability).toBe(5);
    expect(stock).toEqual({ fiber: 1, wood: 5, stone: 1, clay: 0 });
  });
});

describe('bone needle craft saving in adaptationHour', () => {
  it('raincoat: 3 fiber instead of 4, wears the needle once, and the ledger records the real amount', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const need = firstUnclothed(adults);
    const crafter = adults.find((a) => a.id !== need.id)!;
    crafter.skills.L02 = { grade: 1, xp: 0 };
    const needle = grantTool(sim, crafter.id, 'boneNeedle', 'P-maker', 600);
    const stock = stockFor(sim.civ.adaptation, household.id);
    stock.fiber = 3; // 无针要 4；有针只差 3 份，不必再采

    expect(adaptationHour(sim, crafter, 600)).toBe(true);
    expect(sim.civ.adaptation.outfits[need.id]).toMatchObject({ item: 'raincoat', madeBy: crafter.id });
    expect(stock.fiber).toBe(0);
    expect(needle.durability).toBe(23);
    expect(sim.civ.adaptation.ledger).toHaveLength(1);
    expect(sim.civ.adaptation.ledger[0]).toMatchObject({ kind: 'craft', material: 'fiber', amount: 3 });
    expect(sim.civ.adaptation.ledger[0].note).toBe(
      `${crafter.name} 用 3 份草纤维编成蓑衣给 ${need.name}`
    );
  });

  it('furcoat: 2 pelts instead of 3, wears the needle once, and both ledgers record the real amount', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const need = firstUnclothed(adults);
    const crafter = adults.find((a) => a.id !== need.id)!;
    crafter.skills.L02 = { grade: 1, xp: 0 };
    const needle = grantTool(sim, crafter.id, 'boneNeedle', 'P-maker', 610);
    addHouseholdPelts(sim.civ.livelihood, household.id, 2); // 无针要 3 张；有针 2 张就够

    expect(adaptationHour(sim, crafter, 610)).toBe(true);
    expect(sim.civ.adaptation.outfits[need.id]).toMatchObject({ item: 'furcoat', madeBy: crafter.id });
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(0);
    expect(needle.durability).toBe(23);

    const materialCraft = sim.civ.adaptation.ledger.filter((l) => l.kind === 'craft');
    expect(materialCraft).toHaveLength(1);
    expect(materialCraft[0]).toMatchObject({ material: null, amount: 2 });
    expect(materialCraft[0].note).toBe(`${crafter.name} 用 2 张兽皮做成皮裘给 ${need.name}`);

    const livelihoodCraft = ledgerOf(sim).filter((l) => l.kind === 'craft');
    expect(livelihoodCraft).toHaveLength(1);
    expect(livelihoodCraft[0].note).toBe(materialCraft[0].note);
  });

  it('wears the needle out on its last coat: the coat is still delivered, followed by a broken line', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const need = firstUnclothed(adults);
    const crafter = adults.find((a) => a.id !== need.id)!;
    crafter.skills.L02 = { grade: 1, xp: 0 };
    const needle = grantTool(sim, crafter.id, 'boneNeedle', 'P-maker', 620);
    needle.durability = 1;
    const stock = stockFor(sim.civ.adaptation, household.id);
    stock.fiber = 3;

    expect(adaptationHour(sim, crafter, 620)).toBe(true);
    expect(sim.civ.adaptation.outfits[need.id]).toMatchObject({ item: 'raincoat', madeBy: crafter.id });
    expect(stock.fiber).toBe(0);
    expect(getTool(sim, crafter.id, 'boneNeedle')).toBeUndefined();
    // 蓑衣路径的记录一直在 adaptation ledger；生计账里只多出骨针用坏的 broken 一条。
    expect(sim.civ.adaptation.ledger).toHaveLength(1);
    expect(sim.civ.adaptation.ledger[0]).toMatchObject({ kind: 'craft', material: 'fiber', amount: 3 });
    expect(ledgerOf(sim).map((l) => l.kind)).toEqual(['broken']);
    expect(ledgerOf(sim)[0].note).toContain('骨针');
  });
});

describe('carry weight and capacity helpers', () => {
  it('base 18; two-handed stone hoe / one-handed tools take slots; a basket gives +6 capacity for net +5 food room', () => {
    const g = testHousehold(2);
    const state = g.sim.civ.livelihood;
    const hiker = g.adults[0];
    const fresh = g.adults[1];

    expect(BASE_CARRY_CAPACITY).toBe(18);
    expect(toolWeight(state, hiker.id)).toBe(0);
    expect(carryCapacity(state, hiker.id)).toBe(18);
    expect(foodRoom(state, hiker.id)).toBe(18);

    // 石锄重 2：容量仍 18，口粮位 18→16。
    grantTool(g.sim, hiker.id, 'stoneHoe', hiker.id, 600);
    expect(toolWeight(state, hiker.id)).toBe(2);
    expect(carryCapacity(state, hiker.id)).toBe(18);
    expect(foodRoom(state, hiker.id)).toBe(16);

    // 单手工具石矛、弓各重 1：继续扣位；鱼钩重 0 不扣位也不加容量。
    grantTool(g.sim, hiker.id, 'spear', hiker.id, 601);
    grantTool(g.sim, hiker.id, 'bow', hiker.id, 602);
    grantTool(g.sim, hiker.id, 'fishHook', hiker.id, 603);
    expect(toolWeight(state, hiker.id)).toBe(4);
    expect(carryCapacity(state, hiker.id)).toBe(18);
    expect(foodRoom(state, hiker.id)).toBe(14);

    // 再背背篓：重量 1、容量 +6 → 总重 5、容量 24、口粮位 24-5=19。
    grantTool(g.sim, hiker.id, 'basket', hiker.id, 604);
    expect(toolWeight(state, hiker.id)).toBe(5);
    expect(carryCapacity(state, hiker.id)).toBe(24);
    expect(foodRoom(state, hiker.id)).toBe(19);

    // 单独一只背篓（无其他工具）：重 1、容量 24，口粮位 23，比裸手净 +5。
    grantTool(g.sim, fresh.id, 'basket', fresh.id, 605);
    expect(toolWeight(state, fresh.id)).toBe(1);
    expect(carryCapacity(state, fresh.id)).toBe(24);
    expect(foodRoom(state, fresh.id)).toBe(23);
  });

  it('ignores durability<=0 leftovers and unknown tool kinds; does not throw on dirty tool arrays', () => {
    const g = testHousehold(1);
    const state = g.sim.civ.livelihood;
    const p = g.adults[0];
    const basket = grantTool(g.sim, p.id, 'basket', p.id, 610);
    expect(toolWeight(state, p.id)).toBe(1);
    expect(carryCapacity(state, p.id)).toBe(24);
    expect(foodRoom(state, p.id)).toBe(23);

    // 耐久 0 的残留（正常 useTool 会删掉，这里直接改字段模拟旧档/异常数据）：不计重也不给容量。
    basket.durability = 0;
    expect(toolWeight(state, p.id)).toBe(0);
    expect(carryCapacity(state, p.id)).toBe(18);
    expect(foodRoom(state, p.id)).toBe(18);

    // 未知 kind：容错跳过。
    state.tools[p.id].push({
      id: 'TX1', kind: 'mysteryTool' as unknown as ToolKind, durability: 10, maxDurability: 10, madeTick: 0, madeBy: p.id
    });
    expect(toolWeight(state, p.id)).toBe(0);
    expect(carryCapacity(state, p.id)).toBe(18);
    expect(foodRoom(state, p.id)).toBe(18);

    // 同一数组里再加一件正常工具：只算这件（石凿重 1）。
    grantTool(g.sim, p.id, 'adze', p.id, 611);
    expect(toolWeight(state, p.id)).toBe(1);
    expect(carryCapacity(state, p.id)).toBe(18);
    expect(foodRoom(state, p.id)).toBe(17);
  });

  it('foodRoom never goes negative even when tools outweigh the bare capacity', () => {
    const g = testHousehold(1);
    const state = g.sim.civ.livelihood;
    const p = g.adults[0];
    for (let i = 0; i < 10; i++) grantTool(g.sim, p.id, 'stoneAxe', p.id, 620 + i);
    expect(toolWeight(state, p.id)).toBe(20);
    expect(carryCapacity(state, p.id)).toBe(18);
    expect(foodRoom(state, p.id)).toBe(0); // 18 - 20 被夹到 0，不是 -2

    // 加背篓后：总重 21、容量 24 → 口粮位 3。
    grantTool(g.sim, p.id, 'basket', p.id, 630);
    expect(toolWeight(state, p.id)).toBe(21);
    expect(carryCapacity(state, p.id)).toBe(24);
    expect(foodRoom(state, p.id)).toBe(3);
  });
});
