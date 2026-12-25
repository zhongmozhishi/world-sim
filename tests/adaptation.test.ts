import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MATERIAL_IDS,
  MATERIAL_LABELS,
  RAINCOAT_FIBER,
  RAINCOAT_PROTECTION,
  RAINCOAT_WEAR_PER_COLD_HOUR,
  WORK_SPECS,
  adaptationHour,
  appendMaterialLedger,
  createAdaptationState,
  emptyStock,
  gatherOneMaterial,
  hasAnyWork,
  hasCompletedWork,
  materialAvailable,
  normalizeAdaptationState,
  outfitProtection,
  stockFor
} from '../src/core/adaptation.js';
import { TICKS_PER_YEAR, ageYearsAt } from '../src/core/calendar.js';
import {
  civilizationHour,
  createCivState,
  normalizeCivicState,
  type CivicBond,
  type CivicField,
  type CivicHousehold
} from '../src/core/civ.js';
import { WorldSimulation } from '../src/core/simulation.js';
import type { AdaptationWork, Person, Settlement, SkillDef, WorkKind } from '../src/core/contracts.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 600, worldSize = 64): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

const EMPTY_ADAPTATION = { version: 1, materials: {}, outfits: {}, works: [], ledger: [], workSeq: 0, ledgerSeq: 0 };

describe('adaptation state and snapshot migration', () => {
  it('creates the empty adaptation state and normalizes missing input to the same shape', () => {
    expect(createAdaptationState()).toEqual(EMPTY_ADAPTATION);
    expect(normalizeAdaptationState(undefined)).toEqual(EMPTY_ADAPTATION);
    expect(normalizeAdaptationState(null)).toEqual(EMPTY_ADAPTATION);
    expect(normalizeCivicState({})).toEqual(createCivState());
    expect(normalizeCivicState({}).adaptation).toEqual(EMPTY_ADAPTATION);
    expect(normalizeCivicState(undefined).adaptation).toEqual(EMPTY_ADAPTATION);
  });

  it('coerces malformed adaptation fields on load instead of trusting them', () => {
    const restored = normalizeAdaptationState({
      version: 9,
      materials: [],
      outfits: 'raincoat',
      works: {},
      ledger: 'ML1',
      workSeq: '3',
      ledgerSeq: null
    });
    expect(restored).toEqual(EMPTY_ADAPTATION);
  });

  it('round-trips materials, outfits, works and sequences through normalizeCivicState', () => {
    const state = createCivState();
    state.adaptation.materials.H00003 = { fiber: 4, wood: 2, stone: 0, clay: 1 };
    state.adaptation.outfits.P000003 = {
      personId: 'P000003',
      item: 'raincoat',
      condition: 0.75,
      madeTick: 96,
      madeBy: 'P000004'
    };
    const work: AdaptationWork = {
      id: 'W0001',
      settlementId: 'ST0002',
      kind: 'well',
      status: 'building',
      need: { fiber: 0, wood: 2, stone: 3, clay: 1 },
      paid: { fiber: 0, wood: 2, stone: 1, clay: 0 },
      laborHours: 4,
      requiredLabor: 12,
      startedTick: 96,
      completedTick: null
    };
    state.adaptation.works.push(work);
    state.adaptation.ledger.push({
      id: 'ML1',
      tick: 96,
      settlementId: 'ST0002',
      householdId: 'H00003',
      kind: 'gather',
      material: 'fiber',
      amount: 1,
      note: '采集草纤维'
    });
    state.adaptation.workSeq = 1;
    state.adaptation.ledgerSeq = 1;

    const restored = normalizeCivicState(JSON.parse(JSON.stringify(state)));
    expect(restored.adaptation).toEqual(state.adaptation);
    expect(restored.adaptation.materials.H00003).toEqual({ fiber: 4, wood: 2, stone: 0, clay: 1 });
    expect(restored.adaptation.outfits.P000003).toMatchObject({ item: 'raincoat', condition: 0.75, madeBy: 'P000004' });
    expect(restored.adaptation.works).toEqual([work]);
    expect(restored.adaptation.ledger).toHaveLength(1);
    expect(restored.adaptation.ledger[0]).toMatchObject({ id: 'ML1', kind: 'gather', material: 'fiber', amount: 1 });
    expect(restored.adaptation.workSeq).toBe(1);
    expect(restored.adaptation.ledgerSeq).toBe(1);
  });

  it('gives a legacy version:1 snapshot without adaptation an empty adaptation state and keeps its civic fields', () => {
    const legacy = {
      version: 1,
      autoLoans: false,
      households: [
        {
          id: 'H00001',
          settlementId: 'ST0001',
          headId: 'P000001',
          memberIds: ['P000001'],
          granary: 7,
          foundedTick: 48,
          fieldIds: []
        }
      ],
      fields: [],
      debts: [],
      bonds: [],
      authorities: [],
      ledger: [],
      publicGranary: { 'public:ST0001': 3 },
      stats: {},
      seq: { household: 1, field: 0, debt: 0, bond: 0, ledger: 0 }
    };
    const restored = normalizeCivicState(JSON.parse(JSON.stringify(legacy)));
    expect(restored.version).toBe(1);
    expect(restored.households).toHaveLength(1);
    expect(restored.households[0].granary).toBe(7);
    expect(restored.autoLoans).toBe(false);
    expect(restored.publicGranary['public:ST0001']).toBe(3);
    expect(restored.adaptation).toEqual(EMPTY_ADAPTATION);
  });

  it('surfaces the adaptation view in the civic overview without writing into the grain ledger', () => {
    const sim = makeSim();
    sim.advance(72);
    const settlement = sim.settlements.find((s) => s.id === 'ST0002');
    expect(settlement?.active).toBe(true);
    const household = sim.civ.households.find((h) => h.settlementId === 'ST0002');
    expect(household).toBeDefined();
    const head = sim.getPersonById(household!.headId);
    expect(head).toBeDefined();

    sim.civ.adaptation.materials[household!.id] = { fiber: 2, wood: 0, stone: 1, clay: 0 };
    sim.civ.adaptation.outfits[head!.id] = {
      personId: head!.id,
      item: 'raincoat',
      condition: 0.6,
      madeTick: 80,
      madeBy: household!.headId
    };
    const work: AdaptationWork = {
      id: 'W0001',
      settlementId: 'ST0002',
      kind: 'canal',
      status: 'building',
      need: { fiber: 0, wood: 1, stone: 2, clay: 4 },
      paid: { fiber: 0, wood: 0, stone: 0, clay: 0 },
      laborHours: 0,
      requiredLabor: 18,
      startedTick: 72,
      completedTick: null
    };
    sim.civ.adaptation.works.push(work);
    sim.civ.adaptation.workSeq = 1;

    const civic = sim.getOverview().civic;
    expect(civic.adaptation.materials).toEqual([
      { householdId: household!.id, headName: head!.name, stock: { fiber: 2, wood: 0, stone: 1, clay: 0 } }
    ]);
    expect(civic.adaptation.outfits).toEqual([{ personId: head!.id, name: head!.name, condition: 0.6 }]);
    expect(civic.adaptation.works).toEqual([work]);
    expect(civic.adaptation.recentLedger).toEqual([]);
    expect(sim.civ.ledger.some((line) => line.id.startsWith('ML'))).toBe(false);
    expect(civic.recentLedger.every((line) => line.id.startsWith('L'))).toBe(true);
  });
});

function settledSim(): WorldSimulation {
  const sim = makeSim();
  sim.advance(72);
  return sim;
}

/** 选一个中心距地图边缘至少 8 格的活动聚落，便于完整控制半径 8 的地类。 */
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

/** 把聚落中心半径 8 格（含）全部改成水格，保证四种材料都无处可采。 */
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

describe('adaptation constants', () => {
  it('matches the planned material labels, work costs and raincoat constants', () => {
    expect(MATERIAL_IDS).toEqual(['fiber', 'wood', 'stone', 'clay']);
    expect(MATERIAL_LABELS).toEqual({ fiber: '草纤维', wood: '木料', stone: '石料', clay: '黏土' });
    expect(WORK_SPECS).toEqual({
      well: { label: '水井', need: { fiber: 0, wood: 2, stone: 3, clay: 1 }, requiredLabor: 12 },
      canal: { label: '水渠', need: { fiber: 0, wood: 1, stone: 2, clay: 4 }, requiredLabor: 18 },
      reservoir: { label: '蓄水池', need: { fiber: 0, wood: 0, stone: 2, clay: 4 }, requiredLabor: 15 }
    });
    expect(RAINCOAT_FIBER).toBe(4);
    expect(RAINCOAT_PROTECTION).toBe(0.30);
    expect(RAINCOAT_WEAR_PER_COLD_HOUR).toBe(1 / 8640);
    expect(emptyStock()).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
  });
});

describe('material availability from real land classes', () => {
  it('finds nothing when no cell within radius 8 carries the material', () => {
    const sim = settledSim();
    const settlement = chosenSettlement(sim);
    floodRadius8(sim, settlement);
    for (const material of MATERIAL_IDS) {
      expect(materialAvailable(sim, settlement.id, material)).toBe(false);
    }
  });

  it('allows fiber on meadow, woodland and shrub, wood only on woodland, stone only on rock', () => {
    const sim = settledSim();
    const settlement = chosenSettlement(sim);
    const cx = Math.floor(settlement.x);
    const cz = Math.floor(settlement.z);
    floodRadius8(sim, settlement);
    const x = cx + 1;
    const z = cz + 1;
    const i = cellIndex(sim, x, z);

    // 草甸（1）：只有纤维；改写 biomes 应翻转结果。
    rewriteCell(sim, x, z, { land: true, biome: 1, waterDist: 3 });
    expect(materialAvailable(sim, settlement.id, 'fiber')).toBe(true);
    expect(materialAvailable(sim, settlement.id, 'wood')).toBe(false);
    expect(materialAvailable(sim, settlement.id, 'stone')).toBe(false);
    expect(materialAvailable(sim, settlement.id, 'clay')).toBe(false);

    // 灌丛（3）：有纤维，没有木料。
    sim.world.biomes[i] = 3;
    expect(materialAvailable(sim, settlement.id, 'fiber')).toBe(true);
    expect(materialAvailable(sim, settlement.id, 'wood')).toBe(false);
    expect(materialAvailable(sim, settlement.id, 'stone')).toBe(false);

    // 林地（2）：纤维与木料。
    sim.world.biomes[i] = 2;
    expect(materialAvailable(sim, settlement.id, 'fiber')).toBe(true);
    expect(materialAvailable(sim, settlement.id, 'wood')).toBe(true);
    expect(materialAvailable(sim, settlement.id, 'stone')).toBe(false);
    expect(materialAvailable(sim, settlement.id, 'clay')).toBe(false);

    // 岩地（4）：只有石料，没有纤维/木料。
    sim.world.biomes[i] = 4;
    expect(materialAvailable(sim, settlement.id, 'fiber')).toBe(false);
    expect(materialAvailable(sim, settlement.id, 'wood')).toBe(false);
    expect(materialAvailable(sim, settlement.id, 'stone')).toBe(true);

    // 水域群系（0）与雪峰（5）不提供纤维、木料或石料。
    for (const biome of [0, 5]) {
      sim.world.biomes[i] = biome;
      expect(materialAvailable(sim, settlement.id, 'fiber')).toBe(false);
      expect(materialAvailable(sim, settlement.id, 'wood')).toBe(false);
      expect(materialAvailable(sim, settlement.id, 'stone')).toBe(false);
    }
  });

  it('allows clay only on non-water banks with waterDist 1 or 2', () => {
    const sim = settledSim();
    const settlement = chosenSettlement(sim);
    const cx = Math.floor(settlement.x);
    const cz = Math.floor(settlement.z);
    floodRadius8(sim, settlement);
    const x = cx;
    const z = cz;
    const i = cellIndex(sim, x, z);

    // 陆上岩地，但离水 3 格：没有黏土。
    rewriteCell(sim, x, z, { land: true, biome: 4, waterDist: 3 });
    expect(materialAvailable(sim, settlement.id, 'clay')).toBe(false);

    // 改写 waterDist 为 2、1：出现黏土；为 0、3：消失。
    sim.world.waterDist[i] = 2;
    expect(materialAvailable(sim, settlement.id, 'clay')).toBe(true);
    sim.world.waterDist[i] = 1;
    expect(materialAvailable(sim, settlement.id, 'clay')).toBe(true);
    sim.world.waterDist[i] = 0;
    expect(materialAvailable(sim, settlement.id, 'clay')).toBe(false);
    sim.world.waterDist[i] = 3;
    expect(materialAvailable(sim, settlement.id, 'clay')).toBe(false);
    sim.world.waterDist[i] = 2;

    // 同一岸格若其实是水格（heights < waterLevel），不算黏土。
    sim.world.heights[i] = sim.world.waterLevel - 1;
    expect(materialAvailable(sim, settlement.id, 'clay')).toBe(false);
    // heights === waterLevel 按非水处理。
    sim.world.heights[i] = sim.world.waterLevel;
    expect(materialAvailable(sim, settlement.id, 'clay')).toBe(true);
  });

  it('only counts cells within the radius-8 square and requires an active settlement', () => {
    const sim = settledSim();
    const settlement = chosenSettlement(sim);
    const cx = Math.floor(settlement.x);
    const cz = Math.floor(settlement.z);
    floodRadius8(sim, settlement);

    // 半径 9 格处的富集格不算。
    rewriteCell(sim, cx + 9, cz, { land: true, biome: 2, waterDist: 1 });
    for (const material of MATERIAL_IDS) {
      expect(materialAvailable(sim, settlement.id, material)).toBe(false);
    }

    // 边界角上的格子（dx=8, dz=-8）算。
    rewriteCell(sim, cx + 8, cz - 8, { land: true, biome: 2, waterDist: 1 });
    expect(materialAvailable(sim, settlement.id, 'fiber')).toBe(true);
    expect(materialAvailable(sim, settlement.id, 'wood')).toBe(true);
    expect(materialAvailable(sim, settlement.id, 'clay')).toBe(true);
    expect(materialAvailable(sim, settlement.id, 'stone')).toBe(false);

    // 未知聚落 id：即使世界里有对应地类也采不到。
    expect(materialAvailable(sim, 'ST9999', 'fiber')).toBe(false);

    // 聚落失活后同样 false。
    settlement.active = false;
    for (const material of MATERIAL_IDS) {
      expect(materialAvailable(sim, settlement.id, material)).toBe(false);
    }
    // 恢复 active 后结果恢复。
    settlement.active = true;
    expect(materialAvailable(sim, settlement.id, 'wood')).toBe(true);
  });
});

describe('work status queries', () => {
  const work = (
    id: string,
    kind: WorkKind,
    status: 'building' | 'complete',
    settlementId = 'ST0001'
  ): AdaptationWork => ({
    id,
    settlementId,
    kind,
    status,
    need: emptyStock(),
    paid: emptyStock(),
    laborHours: 0,
    requiredLabor: 12,
    startedTick: 10,
    completedTick: status === 'complete' ? 22 : null
  });

  it('hasAnyWork is true for building and complete, hasCompletedWork only for complete', () => {
    const state = createAdaptationState();
    state.works.push(work('W0001', 'well', 'building'));
    expect(hasAnyWork(state, 'ST0001', 'well')).toBe(true);
    expect(hasCompletedWork(state, 'ST0001', 'well')).toBe(false);
    expect(hasAnyWork(state, 'ST0001', 'canal')).toBe(false);
    expect(hasCompletedWork(state, 'ST0001', 'canal')).toBe(false);
    expect(hasAnyWork(state, 'ST0002', 'well')).toBe(false);
    expect(hasCompletedWork(state, 'ST0002', 'well')).toBe(false);

    // 别处完工的水井不能把 ST0001 的水井算作已完工。
    state.works.push(work('W0002', 'well', 'complete', 'ST0002'));
    expect(hasAnyWork(state, 'ST0002', 'well')).toBe(true);
    expect(hasCompletedWork(state, 'ST0002', 'well')).toBe(true);
    expect(hasCompletedWork(state, 'ST0001', 'well')).toBe(false);

    state.works.push(work('W0003', 'canal', 'complete'));
    expect(hasAnyWork(state, 'ST0001', 'canal')).toBe(true);
    expect(hasCompletedWork(state, 'ST0001', 'canal')).toBe(true);
    expect(hasAnyWork(state, 'ST0001', 'reservoir')).toBe(false);
    expect(hasCompletedWork(state, 'ST0001', 'reservoir')).toBe(false);
  });
});

describe('household material stock', () => {
  it('creates an all-zero stock on first use and attaches it to the state', () => {
    const state = createAdaptationState();
    const stock = stockFor(state, 'H00007');
    expect(stock).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
    expect(state.materials.H00007).toBe(stock);
    stock.wood += 2;
    expect(stockFor(state, 'H00007')).toBe(stock);
    expect(state.materials.H00007).toEqual({ fiber: 0, wood: 2, stone: 0, clay: 0 });
    expect(Object.keys(state.materials)).toEqual(['H00007']);
  });
});

/** 把每个活动聚落中心半径 8 的水陆全部改成水格；之后再单独放置受控的富集格。 */
function floodAllActive(sim: WorldSimulation): void {
  for (const s of sim.settlements.filter((x) => x.active)) floodRadius8(sim, s);
}

describe('material ledger and gathering', () => {
  it('appends ledger lines with sequential ML ids and increments ledgerSeq', () => {
    const state = createAdaptationState();
    const first = appendMaterialLedger(state, {
      tick: 96,
      settlementId: 'ST0002',
      householdId: 'H00003',
      kind: 'gather',
      material: 'fiber',
      amount: 1,
      note: '采集草纤维'
    });
    expect(first).toEqual({
      id: 'ML1',
      tick: 96,
      settlementId: 'ST0002',
      householdId: 'H00003',
      kind: 'gather',
      material: 'fiber',
      amount: 1,
      note: '采集草纤维'
    });
    const second = appendMaterialLedger(state, {
      tick: 97,
      settlementId: 'ST0002',
      householdId: 'H00003',
      kind: 'deposit',
      material: 'wood',
      amount: 2,
      note: '投料'
    });
    expect(second.id).toBe('ML2');
    expect(state.ledger).toEqual([first, second]);
    expect(state.ledgerSeq).toBe(2);
    expect(state.ledger[1]).toMatchObject({ kind: 'deposit', material: 'wood', amount: 2, tick: 97 });
  });

  it('gathers one fiber only when the household settlement has a fiber cell', () => {
    const sim = settledSim();
    const settlement = chosenSettlement(sim);
    const household = sim.civ.households.find((h) => h.settlementId === settlement.id);
    expect(household).toBeDefined();
    const cx = Math.floor(settlement.x);
    const cz = Math.floor(settlement.z);
    floodRadius8(sim, settlement);
    const grainLinesBefore = sim.civ.ledger.length;

    // 半径内没有任何可采地类：失败且不写库存、不写账。
    expect(gatherOneMaterial(sim, household!.id, 'fiber')).toBe(false);
    expect(sim.civ.adaptation.ledger).toEqual([]);
    expect(sim.civ.adaptation.materials[household!.id]).toBeUndefined();
    expect(sim.civ.adaptation.ledgerSeq).toBe(0);
    expect(sim.civ.ledger.length).toBe(grainLinesBefore);

    // 受控改写出一格草甸：可以采纤维、不能采木料。
    rewriteCell(sim, cx, cz, { land: true, biome: 1, waterDist: 3 });
    expect(gatherOneMaterial(sim, household!.id, 'wood')).toBe(false);
    expect(gatherOneMaterial(sim, household!.id, 'fiber')).toBe(true);

    const stock = stockFor(sim.civ.adaptation, household!.id);
    expect(stock).toEqual({ fiber: 1, wood: 0, stone: 0, clay: 0 });
    expect(sim.civ.adaptation.ledger).toHaveLength(1);
    expect(sim.civ.adaptation.ledger[0]).toMatchObject({
      id: 'ML1',
      tick: sim.tick,
      settlementId: settlement.id,
      householdId: household!.id,
      kind: 'gather',
      material: 'fiber',
      amount: 1
    });
    expect(sim.civ.adaptation.ledger[0].note).toContain('草纤维');
    expect(sim.civ.adaptation.ledgerSeq).toBe(1);
    // 材料账独立于旧的粮账，不往里写。
    expect(sim.civ.ledger.length).toBe(grainLinesBefore);
    expect(sim.civ.ledger.some((line) => line.id.startsWith('ML'))).toBe(false);

    // 再采一次：数量与账本都按份累加。
    expect(gatherOneMaterial(sim, household!.id, 'fiber')).toBe(true);
    expect(stock.fiber).toBe(2);
    expect(sim.civ.adaptation.ledger).toHaveLength(2);
    expect(sim.civ.adaptation.ledger[1]).toMatchObject({ id: 'ML2', material: 'fiber', amount: 1 });

    // 同一格改写成林地后可以采木料，纤维仍然可采。
    sim.world.biomes[cellIndex(sim, cx, cz)] = 2;
    expect(gatherOneMaterial(sim, household!.id, 'wood')).toBe(true);
    expect(stock).toEqual({ fiber: 2, wood: 1, stone: 0, clay: 0 });
    expect(sim.civ.adaptation.ledger[2]).toMatchObject({ id: 'ML3', material: 'wood', amount: 1 });
  });

  it('gathers stone only when a rock cell is actually in range', () => {
    const sim = settledSim();
    const settlement = chosenSettlement(sim);
    const household = sim.civ.households.find((h) => h.settlementId === settlement.id);
    expect(household).toBeDefined();
    const cx = Math.floor(settlement.x);
    const cz = Math.floor(settlement.z);
    floodRadius8(sim, settlement);

    expect(gatherOneMaterial(sim, household!.id, 'stone')).toBe(false);
    expect(sim.civ.adaptation.ledger).toEqual([]);

    rewriteCell(sim, cx - 1, cz + 1, { land: true, biome: 4, waterDist: 4 });
    expect(gatherOneMaterial(sim, household!.id, 'stone')).toBe(true);
    expect(stockFor(sim.civ.adaptation, household!.id)).toEqual({ fiber: 0, wood: 0, stone: 1, clay: 0 });
    expect(sim.civ.adaptation.ledger).toHaveLength(1);
    expect(sim.civ.adaptation.ledger[0]).toMatchObject({
      id: 'ML1',
      tick: sim.tick,
      settlementId: settlement.id,
      householdId: household!.id,
      kind: 'gather',
      material: 'stone',
      amount: 1
    });
    expect(sim.civ.adaptation.ledger[0].note).toContain('石料');
  });

  it('refuses an unknown household and a household whose own settlement lacks the material', () => {
    const sim = settledSim();
    const settlement = chosenSettlement(sim);
    const ownHousehold = sim.civ.households.find((h) => h.settlementId === settlement.id);
    const elsewhere = sim.civ.households.find((h) => h.settlementId !== settlement.id);
    expect(ownHousehold).toBeDefined();
    expect(elsewhere).toBeDefined();
    floodAllActive(sim);
    rewriteCell(sim, Math.floor(settlement.x), Math.floor(settlement.z), { land: true, biome: 2, waterDist: 1 });
    const before = JSON.stringify(sim.civ.adaptation);

    // 未知家户：false，不改库存/账本。
    expect(gatherOneMaterial(sim, 'H99999', 'fiber')).toBe(false);
    expect(JSON.stringify(sim.civ.adaptation)).toBe(before);
    // 富集格在 ST0002 周围，别的聚落的家户不能跨聚落采到。
    expect(gatherOneMaterial(sim, elsewhere!.id, 'fiber')).toBe(false);
    expect(JSON.stringify(sim.civ.adaptation)).toBe(before);
    // 只有本聚落的家户能采到。
    expect(gatherOneMaterial(sim, ownHousehold!.id, 'fiber')).toBe(true);
    expect(stockFor(sim.civ.adaptation, ownHousehold!.id).fiber).toBe(1);
    expect(stockFor(sim.civ.adaptation, elsewhere!.id)).toEqual({ fiber: 0, wood: 0, stone: 0, clay: 0 });
  });

  it('does not gather on its own while the simulation advances', () => {
    const sim = settledSim();
    const before = JSON.stringify(sim.civ.adaptation);
    sim.advance(48);
    expect(JSON.stringify(sim.civ.adaptation)).toBe(before);
    expect(sim.civ.adaptation.materials).toEqual({});
    expect(sim.civ.adaptation.ledger).toEqual([]);
  });

  it('invalidates a cached overview immediately after gathering material', () => {
    const sim = settledSim();
    const settlement = chosenSettlement(sim);
    const household = sim.civ.households.find((h) => h.settlementId === settlement.id);
    expect(household).toBeDefined();
    const cached = sim.getOverview();
    expect(cached.civic.adaptation.materials).toEqual([]);

    floodRadius8(sim, settlement);
    rewriteCell(sim, Math.floor(settlement.x), Math.floor(settlement.z), { land: true, biome: 2, waterDist: 1 });
    expect(gatherOneMaterial(sim, household!.id, 'fiber')).toBe(true);

    const fresh = sim.getOverview();
    expect(fresh).not.toBe(cached);
    expect(fresh.civic.adaptation.materials).toEqual([
      { householdId: household!.id, headName: sim.getPersonById(household!.headId)!.name, stock: { fiber: 1, wood: 0, stone: 0, clay: 0 } }
    ]);
    expect(fresh.civic.adaptation.recentLedger).toHaveLength(1);
  });

  it('shows household stocks and the latest 24 material ledger lines newest-first in the overview', () => {
    const sim = settledSim();
    const settlement = chosenSettlement(sim);
    const household = sim.civ.households.find((h) => h.settlementId === settlement.id);
    expect(household).toBeDefined();
    const head = sim.getPersonById(household!.headId);
    expect(head).toBeDefined();
    const state = sim.civ.adaptation;
    for (let n = 1; n <= 26; n++) {
      appendMaterialLedger(state, {
        tick: n,
        settlementId: settlement.id,
        householdId: household!.id,
        kind: 'gather',
        material: 'fiber',
        amount: 1,
        note: `第${n}次采集`
      });
    }
    state.materials[household!.id] = { fiber: 26, wood: 0, stone: 0, clay: 0 };

    const overview = sim.getOverview().civic.adaptation;
    expect(overview.materials).toEqual([
      { householdId: household!.id, headName: head!.name, stock: { fiber: 26, wood: 0, stone: 0, clay: 0 } }
    ]);
    expect(overview.recentLedger).toHaveLength(24);
    expect(overview.recentLedger[0]).toMatchObject({ id: 'ML26', tick: 26, note: '第26次采集' });
    expect(overview.recentLedger[23]).toMatchObject({ id: 'ML3', tick: 3, note: '第3次采集' });
    expect(overview.recentLedger.map((line) => line.tick)).toEqual(
      Array.from({ length: 24 }, (_, k) => 26 - k)
    );
    // 状态里保留完整账本，只在视图里取最近 24 条。
    expect(state.ledger).toHaveLength(26);
  });

  it('keeps adaptation state through a simulation snapshot round-trip', () => {
    const sim = settledSim();
    const settlement = chosenSettlement(sim);
    const household = sim.civ.households.find((h) => h.settlementId === settlement.id);
    expect(household).toBeDefined();
    const head = sim.getPersonById(household!.headId);
    floodRadius8(sim, settlement);
    rewriteCell(sim, Math.floor(settlement.x), Math.floor(settlement.z), { land: true, biome: 2, waterDist: 1 });
    expect(gatherOneMaterial(sim, household!.id, 'wood')).toBe(true);

    const restored = WorldSimulation.fromSnapshot(JSON.parse(sim.serialize()), skills);
    expect(restored.civ.adaptation).toEqual(sim.civ.adaptation);
    expect(stockFor(restored.civ.adaptation, household!.id)).toEqual({ fiber: 0, wood: 1, stone: 0, clay: 0 });
    expect(restored.getOverview().civic.adaptation.materials).toEqual([
      { householdId: household!.id, headName: head!.name, stock: { fiber: 0, wood: 1, stone: 0, clay: 0 } }
    ]);
    expect(restored.getOverview().civic.adaptation.recentLedger).toHaveLength(1);
  });
});

interface ColdHousehold {
  sim: WorldSimulation;
  settlement: Settlement;
  household: CivicHousehold;
  adults: Person[];
}

/**
 * 在真实定居存档上造一个受寒、无衣、有（或没有）草甸纤维来源的户。
 * 全图铺 -10℃ 避免走动改变受寒；户只保留指定数量的自由成人并清空田亩，专走 adaptation 分支。
 */
function coldHousehold(adultCount = 4, options: { fiber?: boolean } = {}): ColdHousehold {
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

function makeField(g: ColdHousehold, overrides: Partial<CivicField> = {}): CivicField {
  return {
    id: 'F9001',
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
    harvestedBy: null,
    ...overrides
  };
}

describe('adaptationHour: households gather fiber and sew raincoats in free slots', () => {
  it('gathers one fiber per valid slot and a skilled adult sews a raincoat after four', () => {
    const { sim, settlement, household, adults } = coldHousehold(4);
    const state = sim.civ.adaptation;
    const stock = stockFor(state, household.id);
    const need = firstUnclothed(adults);
    const crafter = adults.find((a) => a.id !== need.id)!;
    expect(stock.fiber).toBe(0);

    adults.forEach((adult, k) => {
      expect(adaptationHour(sim, adult, 101 + k)).toBe(true);
      expect(stock.fiber).toBe(k + 1);
    });
    expect(state.ledger).toHaveLength(4);
    expect(state.ledger.map((line) => [line.id, line.kind, line.material, line.amount, line.tick])).toEqual([
      ['ML1', 'gather', 'fiber', 1, 101],
      ['ML2', 'gather', 'fiber', 1, 102],
      ['ML3', 'gather', 'fiber', 1, 103],
      ['ML4', 'gather', 'fiber', 1, 104]
    ]);
    expect(
      state.ledger.every((line) => line.settlementId === settlement.id && line.householdId === household.id)
    ).toBe(true);
    expect(state.outfits).toEqual({});

    crafter.skills.L02 = { grade: 1, xp: 0 };
    expect(adaptationHour(sim, crafter, 105)).toBe(true);
    expect(stock.fiber).toBe(0);
    expect(state.outfits[need.id]).toEqual({
      personId: need.id,
      item: 'raincoat',
      condition: 1,
      madeTick: 105,
      madeBy: crafter.id
    });
    expect(Object.keys(state.outfits)).toEqual([need.id]);
    expect(outfitProtection(state, need.id)).toBe(0.30);
    expect(state.ledger).toHaveLength(5);
    expect(state.ledger[4]).toMatchObject({
      id: 'ML5',
      tick: 105,
      settlementId: settlement.id,
      householdId: household.id,
      kind: 'craft',
      material: 'fiber',
      amount: 4
    });
    expect(state.ledger[4].note).toContain(crafter.name);
    expect(state.ledger[4].note).toContain(need.name);
  });

  it('refuses to craft for unskilled adults, then lets a skilled householder sew with L02 or L06', () => {
    for (const skill of ['L02', 'L06'] as const) {
      const { sim, household, adults } = coldHousehold(4);
      const state = sim.civ.adaptation;
      const stock = stockFor(state, household.id);
      stock.fiber = 4;
      const need = firstUnclothed(adults);
      const unskilled = adults.find((a) => a.id !== need.id)!;
      unskilled.skills.L02 = { grade: 0, xp: 0 };
      unskilled.skills.L06 = { grade: 0, xp: 0 };

      expect(adaptationHour(sim, unskilled, 101)).toBe(false);
      expect(stock.fiber).toBe(4);
      expect(state.ledger).toEqual([]);
      expect(state.outfits).toEqual({});

      const crafter = adults.find((a) => a.id !== unskilled.id && a.id !== need.id)!;
      expect(crafter.id).not.toBe(need.id);
      crafter.skills[skill] = { grade: 1, xp: 0 };
      expect(adaptationHour(sim, crafter, 102)).toBe(true);
      expect(stock.fiber).toBe(0);
      expect(state.outfits[need.id]).toEqual({
        personId: need.id,
        item: 'raincoat',
        condition: 1,
        madeTick: 102,
        madeBy: crafter.id
      });
      expect(state.ledger).toHaveLength(1);
      expect(state.ledger[0]).toMatchObject({ kind: 'craft', material: 'fiber', amount: 4, tick: 102 });
    }
  });

  it('never gathers or sews when no fiber land is in the settlement radius', () => {
    const { sim, settlement, household, adults } = coldHousehold(4, { fiber: false });
    const state = sim.civ.adaptation;
    adults[0].skills.L02 = { grade: 1, xp: 0 };
    expect(materialAvailable(sim, settlement.id, 'fiber')).toBe(false);
    const before = JSON.stringify(state);

    // 第一次调用就不得为这户创建库存条目；后续反复行动也不得留下记录或成衣。
    expect(adaptationHour(sim, adults[0], 100)).toBe(false);
    expect(state.materials).toEqual({});
    for (let round = 0; round < 3; round++) {
      for (const [k, adult] of adults.entries()) {
        expect(adaptationHour(sim, adult, 101 + round * 4 + k)).toBe(false);
      }
    }
    expect(JSON.stringify(state)).toBe(before);
    expect(state.materials).toEqual({});
    expect(state.outfits).toEqual({});
    expect(state.ledger).toEqual([]);
    expect(household.id in state.materials).toBe(false);
  });

  it('sews for the member with the larger coldAt (max of home and current cell), not the lower id', () => {
    const setup = () => {
      const g = coldHousehold(2);
      const [low, high] = [...g.adults].sort((a, b) => a.id.localeCompare(b.id));
      expect(low.id < high.id).toBe(true);
      return { ...g, low, high };
    };
    // homeCell 与当前格各自设温，coldIntensity 仅由温度决定：2℃→1/6、-8℃→1、-10℃→1、20℃→0。
    const place = (g: ColdHousehold, p: Person, homeDx: number, hereDx: number, homeC: number, hereC: number) => {
      const cx = Math.floor(g.settlement.x);
      const cz = Math.floor(g.settlement.z);
      p.homeCell = cellIndex(g.sim, cx + homeDx, cz);
      g.sim.world.temperatureC[cellIndex(g.sim, cx + homeDx, cz)] = homeC;
      p.x = cx + hereDx + 0.5;
      p.z = cz + 0.5;
      g.sim.world.temperatureC[cellIndex(g.sim, cx + hereDx, cz)] = hereC;
    };

    // 低 id：家微寒(2℃→1/6)、此刻暖(20℃→0) → coldAt=1/6；
    // 高 id：家暖(20℃→0)、此刻更冷(-8℃→1) → coldAt=1。按温度应给高 id，按 id 会给低 id。
    const a = setup();
    place(a, a.low, 1, 2, 2, 20);
    place(a, a.high, 3, 4, 20, -8);
    stockFor(a.sim.civ.adaptation, a.household.id).fiber = 4;
    a.low.skills.L02 = { grade: 1, xp: 0 };
    expect(adaptationHour(a.sim, a.low, 101)).toBe(true);
    expect(a.sim.civ.adaptation.outfits[a.high.id]).toEqual({
      personId: a.high.id,
      item: 'raincoat',
      condition: 1,
      madeTick: 101,
      madeBy: a.low.id
    });
    expect(a.sim.civ.adaptation.outfits[a.low.id]).toBeUndefined();

    // 反向交叉：低 id 家严寒(-10℃→1)、此刻暖(20℃→0) → coldAt=1；
    // 高 id 家暖(20℃→0)、此刻微寒(2℃→1/6) → coldAt=1/6。应给低 id；只看当前格会错给高 id。
    const b = setup();
    place(b, b.low, 1, 2, -10, 20);
    place(b, b.high, 3, 4, 20, 2);
    stockFor(b.sim.civ.adaptation, b.household.id).fiber = 4;
    b.high.skills.L06 = { grade: 1, xp: 0 };
    expect(adaptationHour(b.sim, b.high, 101)).toBe(true);
    expect(b.sim.civ.adaptation.outfits[b.low.id]).toEqual({
      personId: b.low.id,
      item: 'raincoat',
      condition: 1,
      madeTick: 101,
      madeBy: b.high.id
    });
    expect(b.sim.civ.adaptation.outfits[b.high.id]).toBeUndefined();
  });

  it('only gives a raincoat to a bare member and stops a fully coated household from hoarding', () => {
    // 户里已有一人穿衣：只给缺衣者补，已有衣的人不被覆盖或重复给。
    const partial = coldHousehold(2);
    const pState = partial.sim.civ.adaptation;
    const bare = firstUnclothed(partial.adults);
    const coated = partial.adults.find((a) => a.id !== bare.id)!;
    const originalCoat = {
      personId: coated.id,
      item: 'raincoat' as const,
      condition: 0.5,
      madeTick: 7,
      madeBy: 'P-OLD'
    };
    pState.outfits[coated.id] = { ...originalCoat };
    stockFor(pState, partial.household.id).fiber = 4;
    coated.skills.L02 = { grade: 1, xp: 0 };

    expect(adaptationHour(partial.sim, coated, 101)).toBe(true);
    expect(pState.outfits[coated.id]).toEqual(originalCoat);
    expect(pState.outfits[bare.id]).toEqual({
      personId: bare.id,
      item: 'raincoat',
      condition: 1,
      madeTick: 101,
      madeBy: coated.id
    });
    expect(Object.keys(pState.outfits).sort()).toEqual([bare.id, coated.id].sort());
    expect(pState.ledger.map((line) => line.kind)).toEqual(['craft']);
    expect(stockFor(pState, partial.household.id).fiber).toBe(0);

    // 全户都有衣：四个空时隙都不再采集、不重复缝衣，库存保持原样。
    const done = coldHousehold(2);
    const dState = done.sim.civ.adaptation;
    for (const adult of done.adults) {
      dState.outfits[adult.id] = {
        personId: adult.id,
        item: 'raincoat',
        condition: adult.id === firstUnclothed(done.adults).id ? 1 : 0.5,
        madeTick: 3,
        madeBy: 'P-OLD'
      };
    }
    const outfitsBefore = JSON.parse(JSON.stringify(dState.outfits));
    for (const adult of done.adults) adult.skills.L02 = { grade: 1, xp: 0 };
    for (let k = 0; k < 4; k++) {
      expect(adaptationHour(done.sim, done.adults[k % done.adults.length], 101 + k)).toBe(false);
    }
    expect(dState.materials[done.household.id]?.fiber ?? 0).toBe(0);
    expect(dState.ledger).toEqual([]);
    expect(dState.outfits).toEqual(outfitsBefore);

    stockFor(dState, done.household.id).fiber = 4;
    for (let k = 0; k < 4; k++) {
      expect(adaptationHour(done.sim, done.adults[k % done.adults.length], 111 + k)).toBe(false);
    }
    expect(stockFor(dState, done.household.id).fiber).toBe(4);
    expect(dState.ledger).toEqual([]);
    expect(dState.outfits).toEqual(outfitsBefore);
  });

  it('returns false without touching state for ineligible people', () => {
    const { sim, household, adults } = coldHousehold(4);
    const state = sim.civ.adaptation;
    const p = adults[1];
    p.birthTick = 101 - 30 * TICKS_PER_YEAR;
    const otherHousehold = sim.civ.households.find((h) => h.id !== household.id && !h.memberIds.includes(p.id));
    if (!otherHousehold) throw new Error('no unrelated household');
    const before = JSON.stringify(state);

    // 未定居
    p.settledTick = null;
    expect(adaptationHour(sim, p, 101)).toBe(false);
    p.settledTick = 1;
    // 未成年（15 岁）
    p.birthTick = 101 - 15 * TICKS_PER_YEAR;
    expect(adaptationHour(sim, p, 101)).toBe(false);
    p.birthTick = 101 - 30 * TICKS_PER_YEAR;
    // 在役债劳
    p.bondId = 'B0001';
    expect(adaptationHour(sim, p, 101)).toBe(false);
    p.bondId = null;
    // 没有家户
    p.householdId = null;
    expect(adaptationHour(sim, p, 101)).toBe(false);
    // 户不存在，或户册里没有这个人
    p.householdId = 'H999999';
    expect(adaptationHour(sim, p, 101)).toBe(false);
    p.householdId = otherHousehold.id;
    expect(adaptationHour(sim, p, 101)).toBe(false);
    p.householdId = household.id;
    // 已故
    p.alive = false;
    expect(adaptationHour(sim, p, 101)).toBe(false);
    p.alive = true;

    expect(JSON.stringify(state)).toBe(before);
    expect(adaptationHour(sim, p, 101)).toBe(true);
    expect(stockFor(state, household.id).fiber).toBe(1);
  });
});

describe('civilizationHour work signal and adaptation gating in act', () => {
  it('returns true for bond labour and skips adaptation in that slot', () => {
    const { sim, household, adults } = coldHousehold(2);
    sim.people = adults;
    const [bonded, idle] = adults;
    const bond: CivicBond = {
      id: 'B0001',
      debtId: 'D0001',
      settlementId: household.settlementId,
      personId: bonded.id,
      creditorHouseholdId: household.id,
      remainingHours: 8,
      rewardedHours: 0,
      startedTick: 100,
      endedTick: null,
      reason: '测试债劳',
      lastRewardTick: null
    };
    sim.civ.bonds.push(bond);
    bonded.bondId = bond.id;

    expect(civilizationHour(sim, bonded, 101)).toBe(true);
    expect(household.granary).toBe(4);
    expect(bond.remainingHours).toBe(4);

    (sim as any).act(bonded, 20, 102);
    expect(household.granary).toBe(8);
    expect(bond.remainingHours).toBe(0);
    expect(sim.civ.adaptation.materials[household.id]?.fiber ?? 0).toBe(0);
    expect(sim.civ.adaptation.ledger).toEqual([]);
    expect(sim.civ.adaptation.outfits).toEqual({});

    // 同户自由成人不受牵连，仍在自己的空时隙里采纤维。
    expect(civilizationHour(sim, idle, 102)).toBe(false);
    expect(adaptationHour(sim, idle, 102)).toBe(true);
    expect(stockFor(sim.civ.adaptation, household.id).fiber).toBe(1);
  });

  it('returns true only when field work runs and keeps the tiller out of adaptation that slot', () => {
    const g = coldHousehold(2);
    g.sim.people = g.adults;
    const [tiller, idle] = g.adults;
    g.household.granary = 5;
    const field = makeField(g);
    g.sim.civ.fields.push(field);
    g.household.fieldIds = [field.id];

    // 非被选中的同户成人：田间无活可做 → false；随后 act 落入 adaptation 采一份纤维。
    expect(civilizationHour(g.sim, idle, 101)).toBe(false);
    expect(field.status).toBe('untilled');
    (g.sim as any).act(idle, 20, 101);
    expect(stockFor(g.sim.civ.adaptation, g.household.id).fiber).toBe(1);
    expect(field.status).toBe('untilled');

    // 被选中的劳作者：实际播种 → true；同一时隙 act 不再做 adaptation。
    (g.sim as any).act(tiller, 20, 102);
    expect(field.status).toBe('growing');
    expect(field.sowedBy).toBe(tiller.id);
    expect(field.sownTick).toBe(102);
    expect(g.household.granary).toBe(4);
    const state = g.sim.civ.adaptation;
    expect(stockFor(state, g.household.id).fiber).toBe(1);
    expect(state.ledger.map((line) => line.tick)).toEqual([101]);
  });

  it('returns true when a ripe field is harvested and false for an idle free adult', () => {
    const g = coldHousehold(1);
    g.sim.people = g.adults;
    const [worker] = g.adults;
    expect(civilizationHour(g.sim, worker, 100)).toBe(false);

    const field = makeField(g, { status: 'ripe', sownTick: 10, readyTick: 100, sowedBy: worker.id });
    g.sim.civ.fields.push(field);
    g.household.fieldIds = [field.id];
    expect(civilizationHour(g.sim, worker, 101)).toBe(true);
    expect(field.status).toBe('stubble');
    expect(field.lastHarvestTick).toBe(101);
    expect(field.harvests + field.failedHarvests).toBe(1);
    expect(g.sim.civ.adaptation.ledger).toEqual([]);
  });

  it('falls back to adaptation for the chosen tiller when a growing field is not ready yet', () => {
    const g = coldHousehold(1);
    g.sim.people = g.adults;
    const [worker] = g.adults;
    const field = makeField(g, { status: 'growing', sownTick: 10, readyTick: 1000, sowedBy: worker.id });
    g.sim.civ.fields.push(field);
    g.household.fieldIds = [field.id];

    expect(civilizationHour(g.sim, worker, 101)).toBe(false);
    expect(field.status).toBe('growing');
    (g.sim as any).act(worker, 20, 101);
    expect(field.status).toBe('growing');
    expect(field.readyTick).toBe(1000);
    expect(field.harvests + field.failedHarvests).toBe(0);
    expect(stockFor(g.sim.civ.adaptation, g.household.id).fiber).toBe(1);
    expect(g.sim.civ.adaptation.ledger.map((line) => [line.kind, line.amount, line.tick])).toEqual([
      ['gather', 1, 101]
    ]);
  });

  it('falls back to adaptation when the chosen tiller has an untilled field but no seed', () => {
    const g = coldHousehold(1);
    g.sim.people = g.adults;
    const [worker] = g.adults;
    g.household.granary = 0;
    g.sim.world.forageStock.fill(0); // 采集不到野食，确保 act 开头的 tryForage 不会塞给劳作者一粒种子。
    const field = makeField(g);
    g.sim.civ.fields.push(field);
    g.household.fieldIds = [field.id];

    expect(civilizationHour(g.sim, worker, 101)).toBe(false);
    expect(field.status).toBe('untilled');
    (g.sim as any).act(worker, 20, 101);
    expect(worker.carryingFood).toBe(0);
    expect(field.status).toBe('untilled');
    expect(field.sowedBy).toBeNull();
    expect(field.sowings).toBe(0);
    expect(g.household.granary).toBe(0);
    expect(stockFor(g.sim.civ.adaptation, g.household.id).fiber).toBe(1);
    expect(g.sim.civ.adaptation.ledger.map((line) => [line.kind, line.amount, line.tick])).toEqual([
      ['gather', 1, 101]
    ]);
  });

  it('does not gather fiber in the same act slot after a ripe field is harvested', () => {
    const g = coldHousehold(1);
    g.sim.people = g.adults;
    const [worker] = g.adults;
    g.household.granary = 0;
    const field = makeField(g, { status: 'ripe', sownTick: 10, readyTick: 100, sowedBy: worker.id });
    g.sim.civ.fields.push(field);
    g.household.fieldIds = [field.id];
    g.sim.world.precipitationMm[field.cell] = 2000; // 湿润田块，使这次收割不是旱歉失败。

    (g.sim as any).act(worker, 20, 101);
    expect(field.status).toBe('stubble');
    expect(field.harvests).toBe(1);
    expect(field.failedHarvests).toBe(0);
    expect(field.harvestedBy).toBe(worker.id);
    expect(g.household.granary).toBeGreaterThan(0);
    const state = g.sim.civ.adaptation;
    expect(state.materials).toEqual({});
    expect(state.ledger).toEqual([]);
    expect(state.outfits).toEqual({});
  });

  it('runs adaptation only in the existing every-4-hours action slot and adds no extra slots', () => {
    const g = coldHousehold(1);
    g.sim.people = g.adults;
    const [p] = g.adults;
    p.skills.L02 = { grade: 1, xp: 0 };
    g.sim.tick = 100;

    g.sim.advance(1);
    expect(stockFor(g.sim.civ.adaptation, g.household.id).fiber).toBe(1);

    g.sim.advance(3);
    expect(stockFor(g.sim.civ.adaptation, g.household.id).fiber).toBe(1);
    expect(g.sim.civ.adaptation.ledger.map((line) => line.tick)).toEqual([100]);

    g.sim.advance(4);
    expect(stockFor(g.sim.civ.adaptation, g.household.id).fiber).toBe(2);
    expect(g.sim.civ.adaptation.ledger.map((line) => line.tick)).toEqual([100, 104]);

    g.sim.advance(1);
    expect(stockFor(g.sim.civ.adaptation, g.household.id).fiber).toBe(3);
    expect(g.sim.civ.adaptation.ledger.map((line) => [line.kind, line.amount, line.tick])).toEqual([
      ['gather', 1, 100],
      ['gather', 1, 104],
      ['gather', 1, 108]
    ]);
    expect(g.sim.tick).toBe(109);
    expect(g.sim.people).toHaveLength(1);
  });
});
