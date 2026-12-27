import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FURCOAT_PELTS,
  FURCOAT_PROTECTION,
  FURCOAT_WEAR_PER_COLD_HOUR,
  LEARN_RAINCOAT_XP,
  OUTFIT_SPECS,
  RAINCOAT_FIBER,
  RAINCOAT_PROTECTION,
  RAINCOAT_WEAR_PER_COLD_HOUR,
  adaptationHour,
  buildAdaptationOverview,
  createAdaptationState,
  gatherOneMaterial,
  outfitProtection,
  stockFor,
  wearOutfitsForColdHour
} from '../src/core/adaptation.js';
import { TICKS_PER_YEAR, ageYearsAt } from '../src/core/calendar.js';
import { climateAt } from '../src/core/climate.js';
import type { CivicField, CivicHousehold } from '../src/core/civ.js';
import { ATTR_DEFS, type OutfitKind, type Person, type Settlement, type SkillDef } from '../src/core/contracts.js';
import {
  TOOL_SPECS,
  craftToolsHour,
  getTool,
  grantTool,
  hasTool,
  huntHour,
  useTool
} from '../src/core/items.js';
import { addHouseholdPelts, householdPelts, type OccupationKind } from '../src/core/livelihood.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 600, worldSize = 64): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

function settledSim(): WorldSimulation {
  const sim = makeSim();
  sim.advance(72);
  // 同 adaptation.test.ts：这一组行为测试以静态年均气候为基准。
  sim.climateAtCell = (cell) => climateAt(sim.world, cell);
  return sim;
}

function chosenSettlement(sim: WorldSimulation): Settlement {
  const s = sim.settlements.find((x) => {
    const cx = Math.floor(x.x);
    const cz = Math.floor(x.z);
    return x.active && cx >= 8 && cz >= 8 && cx + 8 < sim.world.size && cz + 8 < sim.world.size;
  });
  if (!s) throw new Error('no interior active settlement');
  return s;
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

/**
 * 在真实定居存档上造一个受寒、无衣、无田、无手艺（L02/L06 已删）的户；全图 -10℃。
 * 同一夹具在工具测试里只用来提供真实的户/人，不依赖其气温与地类。
 */
function testHousehold(adultCount = 4, options: { fiber?: boolean } = {}): TestHousehold {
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
  if (options.fiber !== false) rewriteCell(sim, cx, cz, { land: true, biome: 1, waterDist: 3 });
  household.headId = adults[0].id;
  household.memberIds = adults.map((p) => p.id);
  household.fieldIds = [];
  household.granary = 0;
  // 工具/制衣现在按整聚落找缺工具的人（真实档里每户都有主业）；夹具里只保留测试显式 giveJob 的人，
  // 别让 settledSim 在 T+72 给原住户分的主业混进来抢走第一件工具。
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

/** 全户都受寒且同样无衣时，needMember 按 id 字典序取第一个。 */
function firstUnclothed(adults: Person[]): Person {
  return [...adults].sort((a, b) => a.id.localeCompare(b.id))[0];
}


/** 只看本片新增的账目：定居时 occupations 写入的 job 账不算。 */
function ledgerOf(sim: WorldSimulation) {
  return sim.civ.livelihood.ledger.filter((l) => l.kind !== 'job');
}

function giveJob(sim: WorldSimulation, person: Person, job: OccupationKind): void {
  sim.civ.livelihood.occupations[person.id] = { job, sinceTick: 0 };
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

describe('outfit specs: furcoat is a second, warmer, slower-wearing outfit', () => {
  it('pins the table and keeps the legacy raincoat constants unchanged', () => {
    expect(OUTFIT_SPECS).toEqual({
      raincoat: { label: '蓑衣', protection: 0.30, wearPerColdHour: 1 / 8640 },
      furcoat: { label: '皮裘', protection: 0.60, wearPerColdHour: 1 / 12960 }
    } satisfies Record<OutfitKind, unknown>);
    expect(RAINCOAT_FIBER).toBe(4);
    expect(RAINCOAT_PROTECTION).toBe(0.30);
    expect(RAINCOAT_WEAR_PER_COLD_HOUR).toBe(1 / 8640);
    expect(FURCOAT_PELTS).toBe(3);
    expect(FURCOAT_PROTECTION).toBe(0.60);
    expect(FURCOAT_WEAR_PER_COLD_HOUR).toBe(1 / 12960);
    expect(OUTFIT_SPECS.furcoat.label).toBe('皮裘');
  });

  it('protects a furcoat wearer at 0.60 and wears it out at 1/12960 per cold hour', () => {
    const state = createAdaptationState();
    state.outfits.P1 = { personId: 'P1', item: 'furcoat', condition: 1, madeTick: 10, madeBy: 'P2' };
    expect(outfitProtection(state, 'P1')).toBe(0.60);
    expect(outfitProtection(state, 'P2')).toBe(0);

    wearOutfitsForColdHour(state, 'P1');
    expect(state.outfits.P1.condition).toBeCloseTo(1 - 1 / 12960, 12);
    expect(outfitProtection(state, 'P1')).toBe(0.60);

    // 蓑衣仍按原表磨损：0.30 防护、1/8640。
    state.outfits.P3 = { personId: 'P3', item: 'raincoat', condition: 1, madeTick: 10, madeBy: 'P2' };
    wearOutfitsForColdHour(state, 'P3');
    expect(state.outfits.P3.condition).toBeCloseTo(1 - 1 / 8640, 12);
    expect(outfitProtection(state, 'P3')).toBe(0.30);

    // 皮裘被磨到 0 后删除，防护归零。
    let guard = 0;
    while (state.outfits.P1 && guard++ < 20000) wearOutfitsForColdHour(state, 'P1');
    expect(state.outfits.P1).toBeUndefined();
    expect(outfitProtection(state, 'P1')).toBe(0);
    expect(guard).toBeLessThan(13000);
  });
});

describe('adaptationHour: furcoats from household pelts', () => {
  it('turns 3 pelts into a furcoat for the coldest bare member when someone can make it (L02)', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const need = firstUnclothed(adults);
    const crafter = adults.find((a) => a.id !== need.id)!;
    crafter.skills.L02 = { grade: 1, xp: 0 };
    addHouseholdPelts(sim.civ.livelihood, household.id, FURCOAT_PELTS);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(3);
    const ledgerSeq = sim.civ.livelihood.ledgerSeq;

    expect(adaptationHour(sim, crafter, 101)).toBe(true);

    expect(sim.civ.adaptation.outfits[need.id]).toEqual({
      personId: need.id,
      item: 'furcoat',
      condition: 1,
      madeTick: 101,
      madeBy: crafter.id
    });
    expect(outfitProtection(sim.civ.adaptation, need.id)).toBe(0.60);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(0);
    // 没有走草纤维路径：不采集、不扣纤维。
    expect(stockFor(sim.civ.adaptation, household.id)).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
    expect(sim.civ.adaptation.ledger).toHaveLength(1);
    expect(sim.civ.adaptation.ledger[0]).toMatchObject({
      id: 'ML1',
      tick: 101,
      settlementId: g.settlement.id,
      householdId: household.id,
      kind: 'craft',
      material: null,
      amount: 3
    });
    expect(sim.civ.adaptation.ledger[0].note).toContain('兽皮');
    expect(sim.civ.adaptation.ledger[0].note).toContain('皮裘');
    expect(ledgerOf(sim)).toHaveLength(1);
    expect(ledgerOf(sim)[0]).toMatchObject({
      id: `LL${ledgerSeq + 1}`, tick: 101, settlementId: g.settlement.id, householdId: household.id, kind: 'craft'
    });
    expect(ledgerOf(sim)[0].note).toContain('皮裘');

    // 概览带上 item 与中文 label。
    const overview = buildAdaptationOverview(sim);
    expect(overview.outfits).toEqual([
      { personId: need.id, name: need.name, item: 'furcoat', label: '皮裘', condition: 1 }
    ]);
  });

  it('lets L04/L05 (leather/sewing) make a furcoat even without the raincoat weaving skill', () => {
    for (const skillKey of ['L04', 'L05'] as const) {
      const g = testHousehold(2);
      const need = firstUnclothed(g.adults);
      const crafter = g.adults.find((a) => a.id !== need.id)!;
      crafter.skills[skillKey] = { grade: 1, xp: 0 };
      addHouseholdPelts(g.sim.civ.livelihood, g.household.id, FURCOAT_PELTS);

      expect(adaptationHour(g.sim, crafter, 102)).toBe(true);
      expect(g.sim.civ.adaptation.outfits[need.id]).toMatchObject({ item: 'furcoat', madeBy: crafter.id });
      expect(householdPelts(g.sim.civ.livelihood, g.household.id)).toBe(0);
      expect(stockFor(g.sim.civ.adaptation, g.household.id).fiber).toBe(0);
    }
  });

  it('falls back to the fiber path when pelts are short (2 < 3) and leaves pelts untouched', () => {
    const g = testHousehold(2);
    const need = firstUnclothed(g.adults);
    const crafter = g.adults.find((a) => a.id !== need.id)!;
    crafter.skills.L02 = { grade: 1, xp: 0 };
    addHouseholdPelts(g.sim.civ.livelihood, g.household.id, FURCOAT_PELTS - 1);

    expect(adaptationHour(g.sim, crafter, 103)).toBe(true);
    expect(g.sim.civ.adaptation.outfits[need.id]).toBeUndefined();
    expect(householdPelts(g.sim.civ.livelihood, g.household.id)).toBe(2);
    const stock = stockFor(g.sim.civ.adaptation, g.household.id);
    expect(stock.fiber).toBe(1);
    expect(g.sim.civ.adaptation.ledger).toHaveLength(1);
    expect(g.sim.civ.adaptation.ledger[0]).toMatchObject({ kind: 'gather', material: 'fiber', amount: 1 });
  });

  it('does not turn pelts into a furcoat without any capable maker and keeps the pelts', () => {
    const g = testHousehold(2);
    addHouseholdPelts(g.sim.civ.livelihood, g.household.id, FURCOAT_PELTS);
    const learner = g.adults[1];
    stockFor(g.sim.civ.adaptation, g.household.id).fiber = RAINCOAT_FIBER;

    // 无手艺：走学手艺分支，不扣兽皮、不做皮裘。
    expect(adaptationHour(g.sim, learner, 104)).toBe(false);
    expect(simHasNoFurcoat(g)).toBe(true);
    expect(householdPelts(g.sim.civ.livelihood, g.household.id)).toBe(3);
    expect(learner.skills.L06).toEqual({ grade: 0, xp: LEARN_RAINCOAT_XP });
    expect(stockFor(g.sim.civ.adaptation, g.household.id).fiber).toBe(RAINCOAT_FIBER);
  });
});

function simHasNoFurcoat(g: TestHousehold): boolean {
  return Object.values(g.sim.civ.adaptation.outfits).every((o) => o.item !== 'furcoat');
}

describe('adaptationHour: learning the craft by doing (L06 +25 xp)', () => {
  it('teaches 25 xp per slot for four slots, then sews a raincoat on the fifth', () => {
    const g = testHousehold(4);
    const { sim, settlement, household, adults } = g;
    const need = firstUnclothed(adults);
    const learner = adults.find((a) => a.id !== need.id)!;
    const stock = stockFor(sim.civ.adaptation, household.id);
    stock.fiber = RAINCOAT_FIBER;
    expect(learner.skills.L06).toBeUndefined();
    const ledgerSeq = sim.civ.livelihood.ledgerSeq;

    for (let k = 0; k < 4; k++) {
      expect(adaptationHour(sim, learner, 200 + k)).toBe(false);
      expect(stock.fiber).toBe(RAINCOAT_FIBER);
      expect(sim.civ.adaptation.outfits).toEqual({});
      expect(sim.civ.adaptation.ledger).toHaveLength(0);
      if (k < 3) {
        expect(learner.skills.L06).toEqual({ grade: 0, xp: (k + 1) * LEARN_RAINCOAT_XP });
      } else {
        // 第 4 次（100 xp）当场升级：xp 归零、grade 1；本次仍只是学，不做衣。
        expect(learner.skills.L06).toEqual({ grade: 1, xp: 0 });
      }
      expect(ledgerOf(sim)).toHaveLength(k + 1);
      expect(ledgerOf(sim)[k]).toMatchObject({
        id: `LL${ledgerSeq + k + 1}`,
        tick: 200 + k,
        settlementId: settlement.id,
        householdId: household.id,
        kind: 'learn'
      });
      expect(ledgerOf(sim)[k].note).toContain(learner.name);
      expect(ledgerOf(sim)[k].note).toContain('编蓑衣');
    }
    // 4 次后刚好满 100 xp → grade 1、xp 归零。
    expect(learner.skills.L06).toEqual({ grade: 1, xp: 0 });

    // 下一隙就能缝蓑衣：走原有路径，只写原来的那条 adaptation craft 账，不加字段。
    expect(adaptationHour(sim, learner, 204)).toBe(true);
    expect(stock.fiber).toBe(0);
    expect(sim.civ.adaptation.outfits[need.id]).toEqual({
      personId: need.id,
      item: 'raincoat',
      condition: 1,
      madeTick: 204,
      madeBy: learner.id
    });
    expect(sim.civ.adaptation.ledger).toEqual([
      {
        id: 'ML1',
        tick: 204,
        settlementId: settlement.id,
        householdId: household.id,
        kind: 'craft',
        material: 'fiber',
        amount: RAINCOAT_FIBER,
        note: `${learner.name} 用 4 份草纤维编成蓑衣给 ${need.name}`
      }
    ]);
    expect(ledgerOf(sim).filter((l) => l.kind === 'learn')).toHaveLength(4);
  });

  it('never teaches without a cold, bare household member or before fiber reaches 4', () => {
    // 全户已有蓑衣：没有受寒缺衣成员 → 不学。
    const coated = testHousehold(2);
    for (const p of coated.adults) {
      coated.sim.civ.adaptation.outfits[p.id] = {
        personId: p.id, item: 'raincoat', condition: 1, madeTick: 70, madeBy: p.id
      };
    }
    stockFor(coated.sim.civ.adaptation, coated.household.id).fiber = RAINCOAT_FIBER;
    adaptationHour(coated.sim, coated.adults[1], 300);
    expect(coated.adults[1].skills.L06).toBeUndefined();
    expect(ledgerOf(coated.sim).some((l) => l.kind === 'learn')).toBe(false);

    // 暖季（无受寒）：不学。
    const warm = testHousehold(2);
    warm.sim.world.temperatureC = new Array(warm.sim.world.heights.length).fill(25);
    stockFor(warm.sim.civ.adaptation, warm.household.id).fiber = RAINCOAT_FIBER;
    adaptationHour(warm.sim, warm.adults[1], 300);
    expect(warm.adults[1].skills.L06).toBeUndefined();
    expect(ledgerOf(warm.sim).some((l) => l.kind === 'learn')).toBe(false);

    // 纤维还不够 4：本隙只是采 1 份，没到「学」的门槛。
    const short = testHousehold(2);
    expect(adaptationHour(short.sim, short.adults[1], 300)).toBe(true);
    expect(stockFor(short.sim.civ.adaptation, short.household.id).fiber).toBe(1);
    expect(short.adults[1].skills.L06).toBeUndefined();
    expect(ledgerOf(short.sim).some((l) => l.kind === 'learn')).toBe(false);
  });

  it('does not learn when fiber lands are unavailable, even with fiber stock at 4', () => {
    // 与既有「无纤维来源就什么也不做」保持一致：不会因库存刚好够而绕过材料可得性。
    const g = testHousehold(2, { fiber: false });
    stockFor(g.sim.civ.adaptation, g.household.id).fiber = RAINCOAT_FIBER;
    expect(adaptationHour(g.sim, g.adults[1], 301)).toBe(false);
    expect(g.adults[1].skills.L06).toBeUndefined();
    expect(stockFor(g.sim.civ.adaptation, g.household.id).fiber).toBe(RAINCOAT_FIBER);
    expect(ledgerOf(g.sim)).toHaveLength(0);
  });
});

describe('tools: specs, grant, use, break', () => {
  it('pins TOOL_SPECS costs, durability, weight and basket capacity', () => {
    expect(TOOL_SPECS).toEqual({
      stoneAxe: { label: '石斧', cost: { fiber: 0, wood: 2, stone: 1, clay: 0 }, maxDurability: 24, weight: 2 },
      stoneHoe: { label: '石锄', cost: { fiber: 0, wood: 1, stone: 2, clay: 0 }, maxDurability: 30, weight: 2 },
      spear: { label: '石矛', cost: { fiber: 0, wood: 1, stone: 1, clay: 0 }, maxDurability: 24, weight: 1 },
      bow: { label: '弓', cost: { fiber: 2, wood: 2, stone: 0, clay: 0 }, maxDurability: 30, weight: 1 },
      diggingStick: { label: '挖掘棒', cost: { fiber: 0, wood: 2, stone: 0, clay: 0 }, maxDurability: 30, weight: 1 },
      basket: {
        label: '背篓',
        cost: { fiber: 5, wood: 1, stone: 0, clay: 0 },
        maxDurability: 40,
        weight: 1,
        capacityBonus: 6
      },
      fishHook: { label: '鱼钩', cost: { fiber: 1, wood: 0, stone: 1, clay: 0 }, maxDurability: 30, weight: 0 },
      fishingNet: { label: '渔网', cost: { fiber: 5, wood: 1, stone: 0, clay: 0 }, maxDurability: 20, weight: 2 },
      boneNeedle: { label: '骨针', cost: { fiber: 1, wood: 0, stone: 1, clay: 0 }, maxDurability: 24, weight: 0 },
      adze: { label: '石凿', cost: { fiber: 0, wood: 1, stone: 2, clay: 0 }, maxDurability: 24, weight: 1 }
    });
  });

  it('grants tools with sequential TL ids, full durability, and reads them back', () => {
    const g = testHousehold(2);
    const { sim, adults } = g;
    const [a, b] = adults;

    const axe = grantTool(sim, a.id, 'stoneAxe', b.id, 120);
    expect(axe).toEqual({
      id: 'TL1', kind: 'stoneAxe', durability: 24, maxDurability: 24, madeTick: 120, madeBy: b.id
    });
    const spear = grantTool(sim, b.id, 'spear', b.id, 121);
    const hoe = grantTool(sim, a.id, 'stoneHoe', b.id, 122);
    expect(spear.id).toBe('TL2');
    expect(hoe.id).toBe('TL3');
    expect(spear.durability).toBe(24);
    expect(hoe.durability).toBe(30);
    expect(sim.civ.livelihood.seq).toBe(3);
    expect(sim.civ.livelihood.tools[a.id].map((t) => t.kind)).toEqual(['stoneAxe', 'stoneHoe']);
    expect(sim.civ.livelihood.tools[b.id].map((t) => t.kind)).toEqual(['spear']);

    // 既接受 sim，也接受 livelihood state 本身。
    expect(getTool(sim, a.id, 'stoneAxe')).toBe(axe);
    expect(getTool(sim.civ.livelihood, a.id, 'stoneHoe')).toBe(hoe);
    expect(hasTool(sim, b.id, 'spear')).toBe(true);
    expect(getTool(sim, a.id, 'spear')).toBeUndefined();
    expect(getTool(sim.civ.livelihood, b.id, 'stoneHoe')).toBeUndefined();
  });

  it('uses one durability per call, removes the tool at 0 and writes one broken ledger line', () => {
    const g = testHousehold(2);
    const { sim, settlement, household, adults } = g;
    const [a, b] = adults;
    const axe = grantTool(sim, a.id, 'stoneAxe', b.id, 120);
    grantTool(sim, a.id, 'stoneHoe', b.id, 120);
    const ledgerSeq = sim.civ.livelihood.ledgerSeq;

    expect(useTool(sim, a.id, 'spear', 130)).toBe(false);
    expect(ledgerOf(sim)).toHaveLength(0);

    expect(useTool(sim, a.id, 'stoneAxe', 130)).toBe(true);
    expect(axe.durability).toBe(23);
    expect(getTool(sim, a.id, 'stoneAxe')?.id).toBe('TL1');
    expect(ledgerOf(sim)).toHaveLength(0);

    let uses = 1;
    while (getTool(sim, a.id, 'stoneAxe')) {
      expect(useTool(sim, a.id, 'stoneAxe', 131)).toBe(true);
      uses++;
    }
    expect(uses).toBe(24);
    expect(sim.civ.livelihood.tools[a.id].map((t) => t.kind)).toEqual(['stoneHoe']);
    expect(getTool(sim, a.id, 'stoneAxe')).toBeUndefined();
    expect(useTool(sim, a.id, 'stoneAxe', 132)).toBe(false);

    expect(ledgerOf(sim)).toHaveLength(1);
    expect(ledgerOf(sim)[0]).toMatchObject({
      id: `LL${ledgerSeq + 1}`, tick: 131, settlementId: settlement.id, householdId: household.id, kind: 'broken'
    });
    expect(ledgerOf(sim)[0].note).toContain(a.name);
    expect(ledgerOf(sim)[0].note).toContain('石斧');
    expect(ledgerOf(sim)[0].note).toContain('坏');
    // 同人的另一件工具不受影响。
    expect(useTool(sim, a.id, 'stoneHoe', 133)).toBe(true);
    expect(getTool(sim, a.id, 'stoneHoe')?.durability).toBe(29);
  });
});

describe('stone axe: gathering wood with an axe yields 2 and wears the axe', () => {
  it('doubles only wood for an axe holder, leaves the old 3-arg call unchanged', () => {
    const g = testHousehold(1, { fiber: false });
    const { sim, household, adults } = g;
    const actor = adults[0];
    rewriteCell(sim, Math.floor(g.settlement.x), Math.floor(g.settlement.z), { land: true, biome: 2, waterDist: 1 });
    const stock = stockFor(sim.civ.adaptation, household.id);
    const axe = grantTool(sim, actor.id, 'stoneAxe', actor.id, 100);

    // 3 参旧调用：照旧 +1、不耗任何工具、note 不变。
    expect(gatherOneMaterial(sim, household.id, 'wood')).toBe(true);
    expect(stock.wood).toBe(1);
    expect(axe.durability).toBe(24);
    expect(sim.civ.adaptation.ledger[0]).toMatchObject({
      id: 'ML1', tick: sim.tick, kind: 'gather', material: 'wood', amount: 1, note: '采集木料'
    });

    // 4 参带持斧本人：木料 +2，斧耐久 -1。
    expect(gatherOneMaterial(sim, household.id, 'wood', actor)).toBe(true);
    expect(stock.wood).toBe(3);
    expect(axe.durability).toBe(23);
    expect(sim.civ.adaptation.ledger[1]).toMatchObject({ id: 'ML2', kind: 'gather', material: 'wood', amount: 2 });
    expect(sim.civ.adaptation.ledger[1].note).toContain(actor.name);
    expect(sim.civ.adaptation.ledger[1].note).toContain('石斧');

    // 石斧只对木料生效：采草纤维仍是 +1、不耗斧。
    expect(gatherOneMaterial(sim, household.id, 'fiber', actor)).toBe(true);
    expect(stock.fiber).toBe(1);
    expect(axe.durability).toBe(23);
  });

  it('breaks the axe when its last durability is spent on a doubled wood haul', () => {
    const g = testHousehold(1, { fiber: false });
    const { sim, household, adults } = g;
    const actor = adults[0];
    rewriteCell(sim, Math.floor(g.settlement.x), Math.floor(g.settlement.z), { land: true, biome: 2, waterDist: 1 });
    const stock = stockFor(sim.civ.adaptation, household.id);
    const axe = grantTool(sim, actor.id, 'stoneAxe', actor.id, 100);
    axe.durability = 1;

    expect(gatherOneMaterial(sim, household.id, 'wood', actor)).toBe(true);
    expect(stock.wood).toBe(2);
    expect(getTool(sim, actor.id, 'stoneAxe')).toBeUndefined();
    expect(ledgerOf(sim)).toHaveLength(1);
    expect(ledgerOf(sim)[0].kind).toBe('broken');

    // 斧已坏：下一次采集回到 +1。
    expect(gatherOneMaterial(sim, household.id, 'wood', actor)).toBe(true);
    expect(stock.wood).toBe(3);
  });
});

describe('huntHour: only free adult hunters hunt, using CON + F02 and an optional spear', () => {
  it('returns false without touching state for non-hunters and ineligible people', () => {
    const g = testHousehold(3);
    const { sim, household, adults } = g;
    const [hunter, other, third] = adults;
    giveJob(sim, hunter, 'hunter');
    giveJob(sim, other, 'farmer');
    giveJob(sim, third, 'laborer');
    sim.rng = {
      d20: () => {
        throw new Error('huntHour must not roll for an ineligible person');
      }
    } as unknown as WorldSimulation['rng'];

    expect(huntHour(sim, other, 200)).toBe(false);
    expect(huntHour(sim, third, 200)).toBe(false);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(0);
    expect(ledgerOf(sim)).toHaveLength(0);

    // 猎户但未成年 / 在役债劳 / 未定居 / 已故：都不出手。
    const savedBirth = hunter.birthTick;
    hunter.birthTick = 200 - 10 * TICKS_PER_YEAR;
    expect(huntHour(sim, hunter, 200)).toBe(false);
    hunter.birthTick = savedBirth;

    hunter.bondId = 'BOND-1';
    expect(huntHour(sim, hunter, 200)).toBe(false);
    hunter.bondId = null;

    hunter.settledTick = null;
    expect(huntHour(sim, hunter, 200)).toBe(false);
    hunter.settledTick = 1;

    hunter.alive = false;
    expect(huntHour(sim, hunter, 200)).toBe(false);
    hunter.alive = true;

    expect(ledgerOf(sim)).toHaveLength(0);
    expect(sim.civ.livelihood.pelts[household.id]).toBeUndefined();
  });

  it('awards 1 pelt, +3 F02 xp on success; failure still spends the slot and gives +1 xp', () => {
    const g = testHousehold(2);
    const { sim, settlement, household, adults } = g;
    const hunter = adults[0];
    giveJob(sim, hunter, 'hunter');
    hunter.attr[CON_INDEX] = 10;
    delete hunter.skills.F02;
    const ledgerSeq = sim.civ.livelihood.ledgerSeq;

    // 成功：d20=15 + CON(10→0) + F02(0) = 15 ≥ DC 12。
    const calls = stubD20(sim, 15);
    expect(CON_INDEX).toBeGreaterThanOrEqual(0);
    expect(huntHour(sim, hunter, 200)).toBe(true);
    expect(calls).toEqual([['resolve', 200, hunter.id, 'ACT-HUNT', 0, 0, 'outcome']]);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(1);
    expect(hunter.skills.F02).toEqual({ grade: 0, xp: 3 });
    expect(ledgerOf(sim)).toHaveLength(1);
    expect(ledgerOf(sim)[0]).toMatchObject({
      id: `LL${ledgerSeq + 1}`, tick: 200, settlementId: settlement.id, householdId: household.id, kind: 'hunt'
    });
    expect(ledgerOf(sim)[0].note).toContain(hunter.name);
    expect(ledgerOf(sim)[0].note).toContain('1 张兽皮');

    // 失败：d20=9 + 0 = 9 < 12。时隙仍花掉（true），不给皮，F02 +1 xp。
    stubD20(sim, 9);
    expect(huntHour(sim, hunter, 201)).toBe(true);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(1);
    expect(hunter.skills.F02).toEqual({ grade: 0, xp: 4 });
    expect(ledgerOf(sim)).toHaveLength(1);

    // 技能升级沿用满 100 升 1 级：98 + 3 → grade 1 / xp 1。
    hunter.skills.F02 = { grade: 0, xp: 98 };
    stubD20(sim, 15);
    expect(huntHour(sim, hunter, 202)).toBe(true);
    expect(hunter.skills.F02).toEqual({ grade: 1, xp: 1 });
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(2);
  });

  it('gives +1 context with a spear (flips a borderline roll), +1 extra pelt and wears the spear', () => {
    const g = testHousehold(2);
    const { sim, settlement, household, adults } = g;
    const hunter = adults[0];
    giveJob(sim, hunter, 'hunter');
    hunter.attr[CON_INDEX] = 10;
    hunter.skills.F02 = { grade: 0, xp: 0 };

    // d20=11 无矛：11 < 12 → 失败，0 皮，xp +1。
    stubD20(sim, 11);
    expect(huntHour(sim, hunter, 210)).toBe(true);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(0);
    expect(hunter.skills.F02).toEqual({ grade: 0, xp: 1 });
    expect(ledgerOf(sim)).toHaveLength(0);

    // 同 d20=11，带矛 context +1 → 12 ≥ 12 成功；兽皮 +2（基础 1 + 矛 1），矛耐久 24→23。
    const spear = grantTool(sim, hunter.id, 'spear', 'P-maker', 210);
    stubD20(sim, 11);
    expect(huntHour(sim, hunter, 211)).toBe(true);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(2);
    expect(spear.durability).toBe(23);
    expect(hunter.skills.F02).toEqual({ grade: 0, xp: 4 });
    const huntLines = ledgerOf(sim).filter((l) => l.kind === 'hunt');
    expect(huntLines).toHaveLength(1);
    expect(huntLines[0]).toMatchObject({ tick: 211, settlementId: settlement.id, householdId: household.id });
    expect(huntLines[0].note).toContain('2 张兽皮');
    expect(huntLines[0].note).toContain('石矛');
  });

  it('breaks a spear on its last durable hunt after still delivering the extra pelt', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const hunter = adults[0];
    giveJob(sim, hunter, 'hunter');
    hunter.attr[CON_INDEX] = 10;
    hunter.skills.F02 = { grade: 0, xp: 0 };
    const spear = grantTool(sim, hunter.id, 'spear', 'P-maker', 220);
    spear.durability = 1;
    stubD20(sim, 15);

    expect(huntHour(sim, hunter, 222)).toBe(true);
    expect(householdPelts(sim.civ.livelihood, household.id)).toBe(2);
    expect(getTool(sim, hunter.id, 'spear')).toBeUndefined();
    expect(sim.civ.livelihood.tools[hunter.id]).toBeUndefined();
    const kinds = ledgerOf(sim).map((l) => l.kind);
    expect(kinds).toContain('hunt');
    expect(kinds).toContain('broken');
    expect(ledgerOf(sim).find((l) => l.kind === 'broken')!.note).toContain('石矛');
  });
});

describe('craftToolsHour: artisans equip their own household from household materials', () => {
  it('follows the priority hunter→bow→spear, farmer(with field)→hoe, artisan→adze→axe and stops when all are equipped', () => {
    const g = testHousehold(3);
    const { sim, household, adults } = g;
    const [artisan, hunter, farmer] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, hunter, 'hunter');
    giveJob(sim, farmer, 'farmer');
    addField(g);
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 2, wood: 10, stone: 10, clay: 1 });
    const ledgerSeq = sim.civ.livelihood.ledgerSeq;

    // 1. 猎户缺弓：先做弓（纤维 2 木 2）。
    expect(craftToolsHour(sim, artisan, 400)).toBe(true);
    const bow = getTool(sim, hunter.id, 'bow')!;
    expect(bow).toMatchObject({
      id: 'TL1', kind: 'bow', durability: 30, maxDurability: 30, madeTick: 400, madeBy: artisan.id
    });
    expect(getTool(sim, hunter.id, 'spear')).toBeUndefined();
    expect(stock.fiber).toBe(0);
    expect(stock.wood).toBe(8);
    expect(stock.stone).toBe(10);
    expect(ledgerOf(sim)[0].note).toContain('弓');
    expect(ledgerOf(sim)[0].note).toContain(hunter.name);

    // 2. 猎户有弓后缺矛（木 1 石 1）。
    expect(craftToolsHour(sim, artisan, 401)).toBe(true);
    const spear = getTool(sim, hunter.id, 'spear')!;
    expect(spear).toMatchObject({
      id: 'TL2', kind: 'spear', durability: 24, maxDurability: 24, madeTick: 401, madeBy: artisan.id
    });
    expect(stock.wood).toBe(7);
    expect(stock.stone).toBe(9);
    expect(ledgerOf(sim)).toHaveLength(2);
    expect(ledgerOf(sim)[0]).toMatchObject({
      id: `LL${ledgerSeq + 1}`, tick: 400, settlementId: g.settlement.id, householdId: household.id, kind: 'craft'
    });
    expect(ledgerOf(sim)[1].note).toContain(artisan.name);
    expect(ledgerOf(sim)[1].note).toContain('石矛');
    expect(ledgerOf(sim)[1].note).toContain(hunter.name);

    // 3. 有田户的农人缺锄（木 1 石 2）。
    expect(craftToolsHour(sim, artisan, 402)).toBe(true);
    const hoe = getTool(sim, farmer.id, 'stoneHoe')!;
    expect(hoe).toMatchObject({ id: 'TL3', kind: 'stoneHoe', durability: 30, maxDurability: 30, madeTick: 402, madeBy: artisan.id });
    expect(stock.wood).toBe(6);
    expect(stock.stone).toBe(7);
    expect(ledgerOf(sim)[2].note).toContain('石锄');
    expect(ledgerOf(sim)[2].note).toContain(farmer.name);

    // 4. 匠人自己缺石凿（木 1 石 2）：此时手里还没有凿，不省料。
    expect(craftToolsHour(sim, artisan, 403)).toBe(true);
    const adze = getTool(sim, artisan.id, 'adze')!;
    expect(adze).toMatchObject({ id: 'TL4', kind: 'adze', durability: 24, maxDurability: 24, madeTick: 403, madeBy: artisan.id });
    expect(stock.wood).toBe(5);
    expect(stock.stone).toBe(5);
    expect(ledgerOf(sim)[3].note).toContain('石凿');

    // 5. 匠人缺斧：已有石凿，木料 2→1（实付木 1 石 1），斧成后石凿 24→23。
    expect(craftToolsHour(sim, artisan, 404)).toBe(true);
    const axe = getTool(sim, artisan.id, 'stoneAxe')!;
    expect(axe).toMatchObject({ id: 'TL5', kind: 'stoneAxe', durability: 24, maxDurability: 24, madeTick: 404, madeBy: artisan.id });
    expect(stock.wood).toBe(4);
    expect(stock.stone).toBe(4);
    expect(ledgerOf(sim)[4].note).toContain('石斧');
    expect(ledgerOf(sim)[4].note).toContain(artisan.name);
    expect(adze.durability).toBe(23);

    // 每户每人同类一件：三人都已齐备 → 下一隙无动作、不扣料、不写账。
    expect(craftToolsHour(sim, artisan, 405)).toBe(false);
    expect(stock).toEqual({ fiber: 0, wood: 4, stone: 4, clay: 1 });
    expect(ledgerOf(sim)).toHaveLength(5);
    expect(sim.civ.livelihood.seq).toBe(5);
    expect(sim.civ.livelihood.tools[artisan.id]).toHaveLength(2);
    expect(sim.civ.livelihood.tools[hunter.id]).toHaveLength(2);
    expect(sim.civ.livelihood.tools[farmer.id]).toHaveLength(1);
  });

  it('does not hoard duplicates: two hunters each get one bow and one spear, then it moves on to the artisan', () => {
    const g = testHousehold(4);
    const { sim, household, adults } = g;
    const [artisan, h1, h2] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, h1, 'hunter');
    giveJob(sim, h2, 'hunter');
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 4, wood: 20, stone: 20 });

    // 弓是第 1 优先级：两名猎户先各得一张弓，再各得一支矛。
    expect(craftToolsHour(sim, artisan, 410)).toBe(true);
    expect(getTool(sim, h1.id, 'bow')?.id).toBe('TL1');
    expect(craftToolsHour(sim, artisan, 411)).toBe(true);
    expect(getTool(sim, h2.id, 'bow')?.id).toBe('TL2');
    expect(craftToolsHour(sim, artisan, 412)).toBe(true);
    expect(getTool(sim, h1.id, 'spear')?.id).toBe('TL3');
    expect(craftToolsHour(sim, artisan, 413)).toBe(true);
    expect(getTool(sim, h2.id, 'spear')?.id).toBe('TL4');
    // 两个猎户都齐了：接下来才是匠人自己的石凿、石斧（石斧省 1 木）。
    expect(craftToolsHour(sim, artisan, 414)).toBe(true);
    expect(getTool(sim, artisan.id, 'adze')?.id).toBe('TL5');
    expect(craftToolsHour(sim, artisan, 415)).toBe(true);
    expect(getTool(sim, artisan.id, 'stoneAxe')?.id).toBe('TL6');
    expect(sim.civ.livelihood.tools[h1.id].map((t) => t.kind)).toEqual(['bow', 'spear']);
    expect(sim.civ.livelihood.tools[h2.id].map((t) => t.kind)).toEqual(['bow', 'spear']);
    expect(getTool(sim, artisan.id, 'adze')?.durability).toBe(23);
    expect(stock).toMatchObject({ fiber: 0, wood: 12, stone: 15 });
    expect(ledgerOf(sim).map((l) => l.kind)).toEqual(['craft', 'craft', 'craft', 'craft', 'craft', 'craft']);
    // 全员齐备：不再做第 7 件。
    expect(craftToolsHour(sim, artisan, 416)).toBe(false);
  });

  it('only builds a hoe for a farmer when the household actually holds a field', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [artisan, farmer] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, farmer, 'farmer');
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { wood: 10, stone: 10 });

    // 户里没田：这户的农人不在锄的候选里；先给匠人自己做凿（木 1 石 2）。
    expect(craftToolsHour(sim, artisan, 420)).toBe(true);
    expect(getTool(sim, artisan.id, 'adze')?.id).toBe('TL1');
    expect(getTool(sim, farmer.id, 'stoneHoe')).toBeUndefined();
    expect(stock.wood).toBe(9);
    expect(stock.stone).toBe(8);

    // 下一隙匠人给自己打斧（有凿省 1 木：木 1 石 1），仍不给没田的农人做锄。
    expect(craftToolsHour(sim, artisan, 421)).toBe(true);
    expect(getTool(sim, artisan.id, 'stoneAxe')?.id).toBe('TL2');
    expect(getTool(sim, farmer.id, 'stoneHoe')).toBeUndefined();
    expect(stock.wood).toBe(8);
    expect(stock.stone).toBe(7);

    // 粮农没有别的缺项：不采料（没传 gatherer）、不改库存。
    expect(craftToolsHour(sim, artisan, 422)).toBe(false);

    // 有了田：下一隙给农人做锄。此时匠人拿着石凿，锄的木 1 也被省成 0（只扣石 2）。
    addField(g, 'F9002');
    expect(craftToolsHour(sim, artisan, 423)).toBe(true);
    expect(getTool(sim, farmer.id, 'stoneHoe')?.id).toBe('TL3');
    expect(stock.wood).toBe(8);
    expect(stock.stone).toBe(5);
  });

  it('does nothing at all when materials are short: no partial charges, no gathering, no ledger', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [artisan, hunter] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, hunter, 'hunter');
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 0, wood: 1, stone: 0, clay: 0 });

    // 首选需求是猎户的弓（纤维 2 木 2）：两样都不够 → 不动库存、不发工具、不写账、不采料。
    expect(craftToolsHour(sim, artisan, 430)).toBe(false);
    expect(stock).toEqual({ fiber: 0, wood: 1, stone: 0, clay: 0 });
    expect(sim.civ.livelihood.tools).toEqual({});
    expect(ledgerOf(sim)).toHaveLength(0);
    expect(sim.civ.adaptation.ledger).toHaveLength(0);

    // 纤维够了、木还差 1：仍然一料不扣、什么都不做。
    stock.fiber = 2;
    expect(craftToolsHour(sim, artisan, 431)).toBe(false);
    expect(stock).toEqual({ fiber: 2, wood: 1, stone: 0, clay: 0 });
    expect(sim.civ.livelihood.tools).toEqual({});
    expect(ledgerOf(sim)).toHaveLength(0);

    // 补齐最后 1 木正好够弓：只发给猎户，库存正好清空。
    stock.wood = 2;
    expect(craftToolsHour(sim, artisan, 432)).toBe(true);
    expect(getTool(sim, hunter.id, 'bow')?.id).toBe('TL1');
    expect(getTool(sim, hunter.id, 'spear')).toBeUndefined();
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
    expect(ledgerOf(sim)).toHaveLength(1);

    // 下一隙猎户缺矛（木 1 石 1），库存仍为空 → false，不跳去做别的。
    expect(craftToolsHour(sim, artisan, 433)).toBe(false);
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
    expect(getTool(sim, hunter.id, 'spear')).toBeUndefined();
    expect(getTool(sim, artisan.id, 'stoneAxe')).toBeUndefined();
    expect(ledgerOf(sim)).toHaveLength(1);
  });

  it('缺料时把缺的那份交给 gatherer：每次只采一份、占掉这一隙，不发工具不写 craft 账', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [artisan, hunter] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, hunter, 'hunter');
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 2, wood: 1, stone: 0, clay: 0 });
    const calls: string[] = [];
    const gather = (_sim: WorldSimulation, householdId: string, material: string, actor?: Person): boolean => {
      calls.push(`${householdId}:${material}:${actor?.id}`);
      return material === 'wood';
    };

    // 弓要纤维 2 木 2：纤维够了，只缺木 → 让匠人去弄木，这隙没做成弓。
    expect(craftToolsHour(sim, artisan, 433, gather)).toBe(true);
    expect(calls).toEqual([`${household.id}:wood:${artisan.id}`]);
    expect(sim.civ.livelihood.tools).toEqual({});
    expect(ledgerOf(sim)).toHaveLength(0);
    expect(stock).toEqual({ fiber: 2, wood: 1, stone: 0, clay: 0 });

    // 纤维、木都缺：按用料表顺序先问纤维（采不到 false），再问木（采到了 true）→ 这一隙花在采木上。
    stock.fiber = 0;
    stock.wood = 0;
    calls.length = 0;
    expect(craftToolsHour(sim, artisan, 434, gather)).toBe(true);
    expect(calls).toEqual([`${household.id}:fiber:${artisan.id}`, `${household.id}:wood:${artisan.id}`]);
    expect(sim.civ.livelihood.tools).toEqual({});

    // 采不到就返回 false，库存/工具/账都不动。
    calls.length = 0;
    const none = () => { calls.push('none'); return false; };
    expect(craftToolsHour(sim, artisan, 435, none)).toBe(false);
    expect(calls).toEqual(['none', 'none']);
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
    expect(ledgerOf(sim)).toHaveLength(0);
  });

  it('真实采集器：匠人先为弓采纤维、木，做出弓再采木、石做矛，最后做自己的石凿和石斧', () => {
    const g = testHousehold(2);
    const { sim, settlement, household, adults } = g;
    const [artisan, hunter] = adults;
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, hunter, 'hunter');
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 0, wood: 0, stone: 0, clay: 0 });
    const cx = Math.floor(settlement.x);
    const cz = Math.floor(settlement.z);
    // testHousehold 把半径 8 全弄成了水；只留一格林地（木）和一格岩地（石）。
    // 中心格在 testHousehold 里已是草地（纤维）。
    rewriteCell(sim, cx + 1, cz, { land: true, biome: 2, waterDist: 3 });
    rewriteCell(sim, cx, cz + 1, { land: true, biome: 4, waterDist: 3 });

    // 弓：纤维 2 木 2。第 1、2 隙采纤维，第 3、4 隙采木，第 5 隙才做出弓。
    expect(craftToolsHour(sim, artisan, 460, gatherOneMaterial)).toBe(true);
    expect(stock).toEqual({ fiber: 1, wood: 0, stone: 0, clay: 0 });
    expect(craftToolsHour(sim, artisan, 461, gatherOneMaterial)).toBe(true);
    expect(stock).toEqual({ fiber: 2, wood: 0, stone: 0, clay: 0 });
    expect(craftToolsHour(sim, artisan, 462, gatherOneMaterial)).toBe(true);
    expect(stock).toEqual({ fiber: 2, wood: 1, stone: 0, clay: 0 });
    expect(craftToolsHour(sim, artisan, 463, gatherOneMaterial)).toBe(true);
    expect(stock).toEqual({ fiber: 2, wood: 2, stone: 0, clay: 0 });
    expect(getTool(sim, hunter.id, 'spear')).toBeUndefined();
    expect(craftToolsHour(sim, artisan, 464, gatherOneMaterial)).toBe(true);
    expect(getTool(sim, hunter.id, 'bow')?.id).toBe('TL1');
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
    expect(getTool(sim, hunter.id, 'spear')).toBeUndefined();
    expect(ledgerOf(sim).filter((l) => l.kind === 'craft')).toHaveLength(1);

    // 矛：木 1 石 1 → 下一隙采木、再采石、再一隙做矛。
    expect(craftToolsHour(sim, artisan, 465, gatherOneMaterial)).toBe(true);
    expect(stock).toEqual({ fiber: 0, wood: 1, stone: 0, clay: 0 });
    expect(craftToolsHour(sim, artisan, 466, gatherOneMaterial)).toBe(true);
    expect(stock).toEqual({ fiber: 0, wood: 1, stone: 1, clay: 0 });
    expect(getTool(sim, hunter.id, 'spear')).toBeUndefined();
    expect(craftToolsHour(sim, artisan, 467, gatherOneMaterial)).toBe(true);
    expect(getTool(sim, hunter.id, 'spear')?.id).toBe('TL2');
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
    expect(ledgerOf(sim).filter((l) => l.kind === 'craft')).toHaveLength(2);

    // 石凿：木 1 石 2 → 采木、采石、采石、做凿。
    for (const T of [468, 469, 470]) {
      expect(craftToolsHour(sim, artisan, T, gatherOneMaterial)).toBe(true);
      expect(getTool(sim, artisan.id, 'adze')).toBeUndefined();
    }
    expect(stock).toEqual({ fiber: 0, wood: 1, stone: 2, clay: 0 });
    expect(craftToolsHour(sim, artisan, 471, gatherOneMaterial)).toBe(true);
    expect(getTool(sim, artisan.id, 'adze')?.id).toBe('TL3');
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });

    // 石斧：木 2 石 1，但匠人手里有石凿 → 实付木 1 石 1（再生效 1 木）→ 采木、采石、做斧。
    expect(craftToolsHour(sim, artisan, 472, gatherOneMaterial)).toBe(true);
    expect(stock).toEqual({ fiber: 0, wood: 1, stone: 0, clay: 0 });
    expect(craftToolsHour(sim, artisan, 473, gatherOneMaterial)).toBe(true);
    expect(stock).toEqual({ fiber: 0, wood: 1, stone: 1, clay: 0 });
    expect(getTool(sim, artisan.id, 'stoneAxe')).toBeUndefined();
    expect(craftToolsHour(sim, artisan, 474, gatherOneMaterial)).toBe(true);
    expect(getTool(sim, artisan.id, 'stoneAxe')?.id).toBe('TL4');
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
    expect(getTool(sim, artisan.id, 'adze')?.durability).toBe(23);

    // 两人都有工具了：下一隙不再采料，返回 false。
    expect(craftToolsHour(sim, artisan, 475, gatherOneMaterial)).toBe(false);
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
    // 共采料 2 纤维 + 2 木 + 1 木 + 1 石 + 1 木 + 2 石 + 1 木 + 1 石 = 11 次。
    expect(sim.civ.adaptation.ledger.filter((l) => l.kind === 'gather')).toHaveLength(11);
  });

  it('crafts for an artisan or any L06≥1 adult; a job without the skill does nothing', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const [first, second] = adults;
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 10, wood: 10, stone: 10 });

    // 没有 L06 手艺、主业又不是 artisan → 不触发制工具。
    giveJob(sim, first, 'farmer');
    first.skills.L06 = { grade: 0, xp: 0 };
    giveJob(sim, second, 'laborer');
    second.skills.L06 = { grade: 0, xp: 0 };
    expect(craftToolsHour(sim, first, 440)).toBe(false);
    expect(craftToolsHour(sim, second, 440)).toBe(false);
    expect(sim.civ.livelihood.tools).toEqual({});
    expect(ledgerOf(sim)).toHaveLength(0);
    expect(stock).toEqual({ fiber: 10, wood: 10, stone: 10, clay: 0 });

    // L06≥1 的杂工（没有 artisan 主业）也能动手：会制衣（L06≥1）→ 先骨针，再石凿，最后石斧。
    second.skills.L06 = { grade: 1, xp: 0 };
    expect(craftToolsHour(sim, second, 441)).toBe(true);
    expect(getTool(sim, second.id, 'boneNeedle')).toMatchObject({ id: 'TL1', madeBy: second.id });
    expect(stock).toMatchObject({ fiber: 9, wood: 10, stone: 9 });

    expect(craftToolsHour(sim, second, 442)).toBe(true);
    expect(getTool(sim, second.id, 'adze')).toMatchObject({ id: 'TL2', madeBy: second.id });
    expect(stock).toMatchObject({ fiber: 9, wood: 9, stone: 7 });

    // 有了石凿后打斧：木 2→1（实付木 1 石 1）。
    expect(craftToolsHour(sim, second, 443)).toBe(true);
    expect(getTool(sim, second.id, 'stoneAxe')).toMatchObject({ id: 'TL3', madeBy: second.id });
    expect(stock).toMatchObject({ fiber: 9, wood: 8, stone: 6 });
    expect(getTool(sim, second.id, 'adze')?.durability).toBe(23);
    expect(craftToolsHour(sim, second, 444)).toBe(false);

    // first 被分工为 artisan 后：他是匠人，先给自己做凿（木 1 石 2），再省木打斧（木 1 石 1）。
    giveJob(sim, first, 'artisan');
    expect(craftToolsHour(sim, first, 445)).toBe(true);
    expect(getTool(sim, first.id, 'adze')).toMatchObject({ id: 'TL4', madeBy: first.id });
    expect(stock).toMatchObject({ fiber: 9, wood: 7, stone: 4 });
    expect(craftToolsHour(sim, first, 446)).toBe(true);
    expect(getTool(sim, first.id, 'stoneAxe')).toMatchObject({ id: 'TL5', madeBy: first.id });
    expect(stock).toMatchObject({ fiber: 9, wood: 6, stone: 3 });
    expect(getTool(sim, first.id, 'adze')?.durability).toBe(23);

    // 两人该有的都有了：不再做。
    expect(craftToolsHour(sim, first, 447)).toBe(false);
  });

  it('respects eligibility: a bonded, minor or dead artisan does not craft', () => {
    const g = testHousehold(2);
    const { sim, household, adults } = g;
    const artisan = adults[0];
    giveJob(sim, artisan, 'artisan');
    giveJob(sim, adults[1], 'hunter');
    const stock = stockFor(sim.civ.adaptation, household.id);
    Object.assign(stock, { fiber: 10, wood: 10, stone: 10 });

    artisan.bondId = 'BOND-9';
    expect(craftToolsHour(sim, artisan, 450)).toBe(false);
    artisan.bondId = null;

    const savedBirth = artisan.birthTick;
    artisan.birthTick = 450 - 12 * TICKS_PER_YEAR;
    expect(craftToolsHour(sim, artisan, 450)).toBe(false);
    artisan.birthTick = savedBirth;

    artisan.alive = false;
    expect(craftToolsHour(sim, artisan, 450)).toBe(false);
    artisan.alive = true;

    expect(sim.civ.livelihood.tools).toEqual({});
    expect(ledgerOf(sim)).toHaveLength(0);
    expect(stock).toEqual({ fiber: 10, wood: 10, stone: 10, clay: 0 });

    // 恢复资格后同一隙就能按最高优先级给猎户做弓（纤维 2 木 2）。
    expect(craftToolsHour(sim, artisan, 451)).toBe(true);
    expect(getTool(sim, adults[1].id, 'bow')).toBeDefined();
    expect(stock).toEqual({ fiber: 8, wood: 8, stone: 10, clay: 0 });
  });
});
