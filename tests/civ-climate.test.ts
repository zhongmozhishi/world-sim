import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WORK_SPECS, emptyStock, hasCompletedWork } from '../src/core/adaptation.js';
import { TICKS_PER_YEAR } from '../src/core/calendar.js';
import type { AdaptationWork, Person, Settlement, SkillDef, WorkKind } from '../src/core/contracts.js';
import {
  BASE_HARVEST,
  DROUGHT_CHANCE,
  SOWING_FOOD_COST,
  TITHE_RATE,
  buildCivicSettlementDetail,
  civilizationHour,
  createCivState,
  syncHouseholds,
  type CivicAuthority,
  type CivicField,
  type CivicHousehold
} from '../src/core/civ.js';
import { climateAt, climateFactors } from '../src/core/climate.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;
const SIZE = 32;

function makeSim(seed = 20261224, population = 120, worldSize = SIZE): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

function fillClimate(sim: WorldSimulation, temperatureC: number, precipitationMm: number): void {
  sim.world.temperatureC = new Array(sim.world.heights.length).fill(temperatureC);
  sim.world.precipitationMm = new Array(sim.world.heights.length).fill(precipitationMm);
  pinStaticClimate(sim);
}

function removeClimate(sim: WorldSimulation): void {
  delete sim.world.temperatureC;
  delete sim.world.precipitationMm;
  pinStaticClimate(sim);
}

// 这一组测试验证的是气候阈值与选田/选点逻辑在给定静态年均场下的行为；
// 把该模拟实例的取气候入口钉回同一份静态场，动态逐时天气由 weather-integration 覆盖。
function pinStaticClimate(sim: WorldSimulation): void {
  sim.climateAtCell = (cell) => climateAt(sim.world, cell);
}

function prepareAdult(p: Person, settlementId: string, householdId: string | null, homeCell: number | null): void {
  p.alive = true;
  p.deathTick = null;
  p.deathCause = null;
  p.settlementId = settlementId;
  p.householdId = householdId;
  p.bondId = null;
  p.settledTick = 1;
  p.birthTick = -30 * TICKS_PER_YEAR;
  p.homeCell = homeCell;
  p.targetCell = null;
  p.satiety = 100;
  p.thirst = 100;
  p.health = 100;
  p.carryingFood = 0;
  // 不保留原世界的伴侣关系，避免 syncHouseholds 把两个测试成人并成一户。
  p.relations = [];
}

function addSettlement(sim: WorldSimulation, centerX: number, centerZ: number, founderId: string, population: number): void {
  const settlement: Settlement = {
    id: 'ST0001',
    name: '测试聚落',
    x: centerX + 0.5,
    z: centerZ + 0.5,
    population,
    foundedTick: 0,
    founderId,
    stage: 'S1',
    active: true
  };
  sim.settlements = [settlement];
}

interface LandSpec {
  x: number;
  z: number;
  temperatureC?: number;
  precipitationMm?: number;
}

interface ClaimOptions {
  seed?: number;
  adults?: number;
  center?: [number, number];
  homes?: Array<[number, number] | null>;
  climate?: boolean;
  lands: LandSpec[];
  completedWorks?: WorkKind[];
}

/** 直接写入一项已完工（paid/labor 齐）或施工中的公共工程，供气候、选田与可见性测试使用。 */
function pushWork(
  sim: WorldSimulation,
  kind: WorkKind,
  status: AdaptationWork['status'] = 'complete',
  settlementId = 'ST0001'
): AdaptationWork {
  const state = sim.civ.adaptation;
  state.workSeq += 1;
  const spec = WORK_SPECS[kind];
  const work: AdaptationWork = {
    id: `W${state.workSeq}`,
    settlementId,
    kind,
    status,
    need: { ...spec.need },
    paid: status === 'complete' ? { ...spec.need } : emptyStock(),
    laborHours: status === 'complete' ? spec.requiredLabor : 0,
    requiredLabor: spec.requiredLabor,
    startedTick: 1,
    completedTick: status === 'complete' ? 2 : null
  };
  state.works.push(work);
  return work;
}

/**
 * 只留 `adults` 个已定居成人、一个 active 聚落和一整片水格（只把 lands 抬成陆地），
 * 然后跑一次 syncHouseholds 触发 claimField。所有候选田气候由 lands 指定，其余格为 12℃/800mm。
 */
function claimScenario(options: ClaimOptions): { sim: WorldSimulation; adults: Person[] } {
  const adultCount = options.adults ?? 1;
  const sim = makeSim(options.seed ?? 11, Math.max(adultCount, 2), SIZE);
  sim.civ = createCivState();
  const [centerX, centerZ] = options.center ?? [10, 10];
  if (options.climate === false) removeClimate(sim);
  else fillClimate(sim, 12, 800);
  sim.world.heights.fill(sim.world.waterLevel - 1);

  const chosen = sim.people.slice(0, adultCount);
  for (const p of chosen) prepareAdult(p, 'ST0001', null, null);
  sim.people = chosen;
  addSettlement(sim, centerX, centerZ, chosen[0].id, adultCount);
  chosen.forEach((p, index) => {
    const home = options.homes?.[index];
    p.homeCell = home ? home[1] * SIZE + home[0] : null;
  });

  for (const land of options.lands) {
    const cell = land.z * SIZE + land.x;
    sim.world.heights[cell] = sim.world.waterLevel + 1;
    if (options.climate !== false) {
      sim.world.temperatureC![cell] = land.temperatureC ?? 12;
      sim.world.precipitationMm![cell] = land.precipitationMm ?? 800;
    }
  }

  for (const kind of options.completedWorks ?? []) pushWork(sim, kind);
  syncHouseholds(sim);
  return { sim, adults: chosen };
}

interface FieldOptions {
  seed?: number;
  /** 省略即旧世界（没有气候数组）。 */
  temperatureC?: number;
  precipitationMm?: number;
  grade?: number;
  /** 给户里再放一个同户成员（技能更高），验证估产看实际播种/收获者。 */
  extraMemberGrade?: number;
  granary?: number;
  carryingFood?: number;
  status?: CivicField['status'];
  authority?: boolean;
  cell?: number;
  fieldId?: string;
}

/** 一个户、一块田、一个实际劳作者（可加一个同户成员），直接调用 civilizationHour。 */
function fieldScenario(options: FieldOptions = {}) {
  const sim = makeSim(options.seed ?? 7, 2, SIZE);
  sim.civ = createCivState();
  if (options.temperatureC === undefined) removeClimate(sim);
  else fillClimate(sim, options.temperatureC, options.precipitationMm ?? 800);

  const worker = sim.people[0];
  const cell = options.cell ?? 10 * SIZE + 10;
  const fieldId = options.fieldId ?? 'F0001';
  const householdId = 'H0001';
  prepareAdult(worker, 'ST0001', householdId, cell);
  worker.x = (cell % SIZE) + 0.5;
  worker.z = Math.floor(cell / SIZE) + 0.5;
  worker.carryingFood = options.carryingFood ?? 2;
  worker.skills.F04 = { grade: options.grade ?? 0, xp: 0 };
  addSettlement(sim, 10, 10, worker.id, 1);

  const memberIds = [worker.id];
  if (options.extraMemberGrade !== undefined) {
    const other = sim.people[1];
    prepareAdult(other, 'ST0001', householdId, cell);
    other.skills.F04 = { grade: options.extraMemberGrade, xp: 0 };
    memberIds.push(other.id);
    sim.people = [worker, other];
  } else {
    sim.people = [worker];
  }

  const household: CivicHousehold = {
    id: householdId,
    settlementId: 'ST0001',
    headId: worker.id,
    memberIds,
    granary: options.granary ?? 0,
    foundedTick: 0,
    fieldIds: [fieldId]
  };
  const status = options.status ?? 'untilled';
  const field: CivicField = {
    id: fieldId,
    settlementId: 'ST0001',
    householdId,
    cell,
    status,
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
  if (status === 'ripe' || status === 'growing') {
    field.sownTick = 100;
    field.readyTick = 820;
    field.sowedBy = worker.id;
  }
  sim.civ.households.push(household);
  sim.civ.fields.push(field);
  if (options.authority) {
    const authority: CivicAuthority = { settlementId: 'ST0001', mediatorId: worker.id, sinceTick: 0 };
    sim.civ.authorities.push(authority);
  }
  return { sim, worker, field, household };
}

/** 包住 sim.rng.unit：记录每次调用并可按需强灌 u，保留真实 rng 用于对照。 */
function spyUnit(sim: WorldSimulation) {
  const real = sim.rng.unit.bind(sim.rng);
  const calls: Array<[string, number, string, string, number, number, string]> = [];
  let forced: number | null = null;
  sim.rng.unit = (domain, tick, actorId, actionId, stepNo, attemptNo, drawTag) => {
    calls.push([domain, tick, actorId, actionId, stepNo, attemptNo, drawTag]);
    return forced ?? real(domain, tick, actorId, actionId, stepNo, attemptNo, drawTag);
  };
  return {
    calls,
    force(u: number | null): void {
      forced = u;
    },
    real
  };
}

const HARVEST_CALL = (tick: number, fieldId = 'F0001') =>
  ['civic', tick, fieldId, 'harvest', 0, 0, 'drought'] as Array<string | number>;

describe('civic field choice under climate', () => {
  it('rejects a sole S=0 candidate (T=2, P=800) and claims the same cell once it warms to 12℃', () => {
    const { sim, adults } = claimScenario({
      lands: [{ x: 12, z: 10, temperatureC: 2, precipitationMm: 800 }]
    });
    expect(climateFactors(2, 800).cropSuitability).toBe(0);
    expect(sim.civ.fields).toHaveLength(0);
    expect(sim.civ.households[0].fieldIds).toEqual([]);

    // 同一格、同一份降水，只把温度改到 12℃ → S=1 → 可以被选。
    const cell = 10 * SIZE + 12;
    expect(sim.world.temperatureC![cell]).toBe(2);
    sim.world.temperatureC![cell] = 12;
    syncHouseholds(sim);

    expect(sim.civ.fields).toHaveLength(1);
    expect(sim.civ.fields[0].cell).toBe(cell);
    expect(sim.civ.fields[0].householdId).toBe(sim.civ.households[0].id);
    expect(sim.civ.households[0].fieldIds).toEqual([sim.civ.fields[0].id]);
    expect(adults[0].householdId).toBe(sim.civ.households[0].id);
  });

  it('enforces the S>=0.20 threshold on both sides of the boundary', () => {
    const below = claimScenario({ lands: [{ x: 12, z: 10, temperatureC: 8.5, precipitationMm: 80 }] });
    // (8.5-4)/8 * clamp(80/800, .35, 1.1) = .5625 * .35 = .196875 < .20
    expect(climateFactors(8.5, 80).cropSuitability).toBeCloseTo(0.196875, 12);
    expect(below.sim.civ.fields).toHaveLength(0);

    const atOrAbove = claimScenario({ lands: [{ x: 12, z: 10, temperatureC: 6, precipitationMm: 650 }] });
    // .25 * .8125 = .203125 >= .20
    expect(climateFactors(6, 650).cropSuitability).toBeCloseTo(0.203125, 12);
    expect(atOrAbove.sim.civ.fields).toHaveLength(1);
    expect(atOrAbove.sim.civ.fields[0].cell).toBe(10 * SIZE + 12);
  });

  it('does not fall back to low-S land after the good land is taken', () => {
    const goodCell = 10 * SIZE + 11;
    const lowCell = 10 * SIZE + 12;
    const { sim } = claimScenario({
      adults: 2,
      lands: [
        { x: 11, z: 10, temperatureC: 12, precipitationMm: 800 },
        { x: 12, z: 10, temperatureC: 2, precipitationMm: 800 }
      ]
    });
    expect(sim.civ.households).toHaveLength(2);
    expect(sim.civ.fields).toHaveLength(1);
    expect(sim.civ.fields[0].cell).toBe(goodCell);
    expect(sim.civ.fields[0].cell).not.toBe(lowCell);
    const owners = sim.civ.households.filter((h) => h.fieldIds.length > 0);
    expect(owners).toHaveLength(1);
    expect(owners[0].fieldIds).toEqual([sim.civ.fields[0].id]);
    const empty = sim.civ.households.filter((h) => h.fieldIds.length === 0);
    expect(empty).toHaveLength(1);
    expect(empty[0].memberIds).toHaveLength(1);
  });

  it('picks far good land over near poor land by 6*S - 0.05*d2', () => {
    const nearCell = 10 * SIZE + 11; // d2 = 1, S = .25 → 1.45
    const farCell = 10 * SIZE + 15; // d2 = 25, S = .90 → 4.15
    const { sim } = claimScenario({
      lands: [
        { x: 11, z: 10, temperatureC: 8, precipitationMm: 400 },
        { x: 15, z: 10, temperatureC: 12, precipitationMm: 720 }
      ]
    });
    expect(climateFactors(8, 400).cropSuitability).toBe(0.25);
    expect(climateFactors(12, 720).cropSuitability).toBe(0.9);
    const scores = [
      { cell: nearCell, score: 6 * 0.25 - 0.05 * 1 },
      { cell: farCell, score: 6 * 0.9 - 0.05 * 25 }
    ].sort((a, b) => b.score - a.score);
    expect(scores[0].cell).toBe(farCell);
    expect(sim.civ.fields).toHaveLength(1);
    expect(sim.civ.fields[0].cell).toBe(farCell);
  });

  it('breaks an exact score tie in favor of the smaller distance square, not traversal order', () => {
    // 家户落点在家户中心：(10.5, 10.5)。A 在 (10,5)，先遍历到、格子更小：d2=25, S=.28125 → 1.6875-1.25=.4375
    // B 在 (10,6)，后遍历到、格子更大：d2=16, S=.20625 → 1.2375-.8=.4375
    // 正确解是 B（d2 更小），仅按分数取先到者会错选 A。
    const { sim } = claimScenario({
      homes: [null],
      lands: [
        { x: 10, z: 5, temperatureC: 6.5, precipitationMm: 720 },
        { x: 10, z: 6, temperatureC: 5.5, precipitationMm: 880 }
      ]
    });
    const a = climateFactors(6.5, 720).cropSuitability;
    const b = climateFactors(5.5, 880).cropSuitability;
    expect(a).toBe(0.28125);
    expect(b).toBeCloseTo(0.20625, 12);
    expect(6 * a - 0.05 * 25).toBe(6 * b - 0.05 * 16);
    expect(sim.civ.fields).toHaveLength(1);
    expect(sim.civ.fields[0].cell).toBe(6 * SIZE + 10);
  });

  it('breaks a full tie (same score and same distance square) in favor of the smaller cell index', () => {
    const lowCell = 10 * SIZE + 11; // 331
    const highCell = 11 * SIZE + 10; // 362
    expect(lowCell).toBeLessThan(highCell);
    const { sim } = claimScenario({
      homes: [null],
      lands: [
        { x: 11, z: 10, temperatureC: 8, precipitationMm: 800 },
        { x: 10, z: 11, temperatureC: 8, precipitationMm: 800 }
      ]
    });
    // 两格 d2 都是 1，S 都是 .5，分数 2.95 相同。
    expect(sim.civ.fields).toHaveLength(1);
    expect(sim.civ.fields[0].cell).toBe(lowCell);
  });

  it('uses the household head homeCell for distance, not the settlement center', () => {
    // 聚落中心 (10,10)，户主落在 (13,10)（homeX=13.5）。
    // 候选 (11,10)：d2=(11.5-13.5)^2=4；候选 (14,10)：d2=(14.5-13.5)^2=1。同 S 时选 (14,10)。
    // 若错用聚落中心，则 (11,10) d2=1 会赢。
    const { sim } = claimScenario({
      adults: 1,
      homes: [[13, 10]],
      lands: [
        { x: 11, z: 10, temperatureC: 12, precipitationMm: 800 },
        { x: 14, z: 10, temperatureC: 12, precipitationMm: 800 }
      ]
    });
    expect(sim.civ.fields).toHaveLength(1);
    expect(sim.civ.fields[0].cell).toBe(10 * SIZE + 14);
  });

  it('keeps the old world neutral: without climate arrays it still claims the nearest land without an S threshold', () => {
    const nearCell = 10 * SIZE + 11;
    const { sim } = claimScenario({
      climate: false,
      lands: [
        { x: 11, z: 10 },
        { x: 15, z: 10 }
      ]
    });
    expect(sim.world.temperatureC).toBeUndefined();
    expect(sim.world.precipitationMm).toBeUndefined();
    expect(sim.civ.fields).toHaveLength(1);
    // 旧世界 S 中性=1，分数 6-0.05*d2 → 最近格。
    expect(sim.civ.fields[0].cell).toBe(nearCell);
  });
});

describe('civic sowing estimate under climate', () => {
  it('scales yieldEstimate by S and keeps seed cost and sow counters unchanged', () => {
    const { sim, worker, field, household } = fieldScenario({
      temperatureC: 8,
      precipitationMm: 800,
      grade: 0
    });
    civilizationHour(sim, worker, 100);

    // S=.5，grade 0 → max(1, round(7*.5)) = round(3.5) = 4
    expect(field.status).toBe('growing');
    expect(field.yieldEstimate).toBe(4);
    expect(field.sowings).toBe(1);
    expect(field.sownTick).toBe(100);
    expect(field.readyTick).toBe(820);
    expect(field.sowedBy).toBe(worker.id);
    // 种子扣减、账本不因气候改变。
    expect(worker.carryingFood).toBe(2 - SOWING_FOOD_COST);
    expect(household.granary).toBe(0);
    expect(sim.civ.ledger).toHaveLength(1);
    expect(sim.civ.ledger[0]).toMatchObject({
      tick: 100,
      from: `personal:${worker.id}`,
      to: `field:${field.id}`,
      amount: SOWING_FOOD_COST,
      reason: 'seed',
      settlementId: 'ST0001'
    });
  });

  it('uses the actual sowing worker F04 grade: grade 0 → 7, grade 24 → +2 at S=1', () => {
    const zero = fieldScenario({ temperatureC: 12, precipitationMm: 800, grade: 0 });
    civilizationHour(zero.sim, zero.worker, 100);
    expect(zero.field.yieldEstimate).toBe(BASE_HARVEST);
    expect(zero.field.yieldEstimate).toBe(7);

    const skilled = fieldScenario({ temperatureC: 12, precipitationMm: 800, grade: 24 });
    civilizationHour(skilled.sim, skilled.worker, 100);
    expect(skilled.field.yieldEstimate).toBe(BASE_HARVEST + 2);
    expect(skilled.field.yieldEstimate).toBe(9);
    expect(skilled.field.yieldEstimate - zero.field.yieldEstimate).toBe(2);
    expect(skilled.field.sowings).toBe(1);
    expect(skilled.worker.carryingFood).toBe(2 - SOWING_FOOD_COST);
  });

  it('uses the chosen worker, not a more skilled household member, for the estimate', () => {
    const { sim, worker, field, household } = fieldScenario({
      temperatureC: 12,
      precipitationMm: 800,
      grade: 0,
      extraMemberGrade: 24
    });
    expect(household.memberIds[0]).toBe(worker.id);
    expect(household.memberIds).toHaveLength(2);
    civilizationHour(sim, worker, 100);
    // 实际劳作者是 grade 0，同户的 grade 24 不应抬高估产。
    expect(field.yieldEstimate).toBe(7);
  });

  it('keeps the S=0 floor at 1 even with F04 grade 24', () => {
    const { sim, worker, field } = fieldScenario({
      temperatureC: 2,
      precipitationMm: 800,
      grade: 24
    });
    expect(climateFactors(2, 800).cropSuitability).toBe(0);
    civilizationHour(sim, worker, 100);
    expect(field.status).toBe('growing');
    expect(field.yieldEstimate).toBe(1);
    expect(field.sowings).toBe(1);
    expect(field.yieldEstimate).toBe(Math.max(1, Math.round(9 * 0)));
  });

  it('keeps the old neutral formula in worlds without climate arrays', () => {
    const zero = fieldScenario({ grade: 0 });
    civilizationHour(zero.sim, zero.worker, 100);
    expect(zero.field.yieldEstimate).toBe(7);

    const skilled = fieldScenario({ grade: 24 });
    civilizationHour(skilled.sim, skilled.worker, 100);
    expect(skilled.field.yieldEstimate).toBe(9);
  });
});

describe('civic harvest yields and drought under climate', () => {
  const boundaryRows = [
    { precipitationMm: 800, risk: 0.08, gross: 7, tithe: 1 },
    { precipitationMm: 500, risk: 0.14, gross: 4, tithe: 1 },
    { precipitationMm: 300, risk: 0.18, gross: 3, tithe: 0 },
    { precipitationMm: 1000, risk: 0.04, gross: 7, tithe: 1 }
  ] as const;

  it('maps drought risk at P=800/500/300/1000 to .08/.14/.18/.04 and harvests exactly at u=risk', () => {
    for (const row of boundaryRows) {
      // 先确认气候因子本身给的风险值，再把它当作 rng 边界：u=risk → 不旱歉。
      const factors = climateFactors(12, row.precipitationMm);
      expect(factors.droughtRisk).toBe(row.risk);
      expect(factors.cropSuitability).toBe(Math.min(1, (row.precipitationMm / 800)));
      const expectedGross = Math.max(1, Math.round(7 * factors.cropSuitability));
      expect(expectedGross).toBe(row.gross);

      const ok = fieldScenario({
        temperatureC: 12,
        precipitationMm: row.precipitationMm,
        status: 'ripe',
        granary: 5,
        authority: true
      });
      const okSpy = spyUnit(ok.sim);
      okSpy.force(factors.droughtRisk);
      civilizationHour(ok.sim, ok.worker, 820);

      expect(okSpy.calls).toEqual([HARVEST_CALL(820)]);
      expect(ok.field.status).toBe('stubble');
      expect(ok.field.failedHarvests).toBe(0);
      expect(ok.field.harvests).toBe(1);
      expect(ok.field.grainProduced).toBe(row.gross);
      expect(ok.field.yieldEstimate).toBe(row.gross);
      expect(ok.field.harvestedBy).toBe(ok.worker.id);

      const stats = ok.sim.civ.stats.ST0001;
      expect(stats.harvests).toBe(1);
      expect(stats.harvestedGrain).toBe(row.gross);
      expect(stats.droughtFailures).toBe(0);

      const publicGrain = ok.sim.civ.publicGranary['public:ST0001'] ?? 0;
      expect(publicGrain).toBe(row.tithe);
      expect(ok.household.granary).toBe(5 + row.gross - row.tithe);
      // 守恒：户仓 + 公仓 = 原有 5 + 毛粮（公粮只是内部转移）。
      expect(ok.household.granary + publicGrain).toBe(5 + row.gross);
      expect(stats.titheCount).toBe(row.tithe > 0 ? 1 : 0);
      expect(stats.titheGrain).toBe(row.tithe);
      if (row.tithe > 0) {
        expect(row.gross).toBeGreaterThanOrEqual(4);
        expect(row.tithe).toBe(Math.max(1, Math.floor(row.gross * TITHE_RATE)));
      } else {
        // P=300 时 gross=3 < 4：tithe 条件不满足，不抽税。
        expect(row.gross).toBeLessThan(4);
      }

      const harvestLines = ok.sim.civ.ledger.filter((line) => line.reason === 'harvest');
      expect(harvestLines).toHaveLength(1);
      expect(harvestLines[0]).toMatchObject({
        tick: 820,
        from: 'source:field',
        to: ok.household.id,
        amount: row.gross,
        reason: 'harvest',
        settlementId: 'ST0001'
      });
      const titheLines = ok.sim.civ.ledger.filter((line) => line.reason === 'tithe');
      expect(titheLines).toHaveLength(row.tithe > 0 ? 1 : 0);
      if (row.tithe > 0) {
        expect(titheLines[0]).toMatchObject({
          tick: 820,
          from: ok.household.id,
          to: 'public:ST0001',
          amount: row.tithe,
          reason: 'tithe',
          settlementId: 'ST0001'
        });
        expect(titheLines[0].amount).toBe(Math.max(1, Math.floor(row.gross * TITHE_RATE)));
      }
    }
  });

  it('treats u just below droughtRisk as drought failure with no grain, no tax, and unchanged granaries', () => {
    for (const row of boundaryRows) {
      const factors = climateFactors(12, row.precipitationMm);
      expect(factors.droughtRisk).toBe(row.risk);
      const failed = fieldScenario({
        temperatureC: 12,
        precipitationMm: row.precipitationMm,
        status: 'ripe',
        granary: 5,
        authority: true
      });
      const spy = spyUnit(failed.sim);
      spy.force(row.risk - 1e-6);
      civilizationHour(failed.sim, failed.worker, 820);

      // 仍是同一次、同一参数的 rng 调用，只是旱歉阈值换成气候风险。
      expect(spy.calls).toEqual([HARVEST_CALL(820)]);
      expect(failed.field.status).toBe('stubble');
      expect(failed.field.failedHarvests).toBe(1);
      expect(failed.field.harvests).toBe(0);
      expect(failed.field.grainProduced).toBe(0);
      expect(failed.field.sownTick).toBeNull();
      expect(failed.field.readyTick).toBeNull();
      expect(failed.field.harvestedBy).toBeNull();
      expect(failed.worker.history.some((entry) => entry.kind === 'civic_harvest_failed')).toBe(true);

      // 户仓、公仓、账本都不动，守恒自明。
      expect(failed.household.granary).toBe(5);
      expect(failed.sim.civ.publicGranary['public:ST0001'] ?? 0).toBe(0);
      expect(failed.sim.civ.ledger).toEqual([]);
      const stats = failed.sim.civ.stats.ST0001;
      expect(stats.harvests).toBe(0);
      expect(stats.harvestedGrain).toBe(0);
      expect(stats.droughtFailures).toBe(1);
      expect(stats.titheCount).toBe(0);
      expect(stats.titheGrain).toBe(0);
    }
  });

  it('keeps the S=0 harvest floor at 1 and skips tithe because gross < 4', () => {
    const { sim, worker, field, household } = fieldScenario({
      temperatureC: 2,
      precipitationMm: 800,
      status: 'ripe',
      granary: 5,
      grade: 24,
      authority: true
    });
    expect(climateFactors(2, 800).cropSuitability).toBe(0);
    const spy = spyUnit(sim);
    spy.force(0.08); // 不低于 risk → 非旱歉
    civilizationHour(sim, worker, 820);

    expect(spy.calls).toEqual([HARVEST_CALL(820)]);
    expect(field.failedHarvests).toBe(0);
    expect(field.harvests).toBe(1);
    expect(field.grainProduced).toBe(1);
    expect(field.yieldEstimate).toBe(1);
    expect(household.granary).toBe(6);
    expect(sim.civ.publicGranary['public:ST0001'] ?? 0).toBe(0);
    const stats = sim.civ.stats.ST0001;
    expect(stats.harvests).toBe(1);
    expect(stats.harvestedGrain).toBe(1);
    expect(stats.titheCount).toBe(0);
    expect(stats.titheGrain).toBe(0);
    expect(sim.civ.ledger).toHaveLength(1);
    expect(sim.civ.ledger[0]).toMatchObject({
      from: 'source:field',
      to: household.id,
      amount: 1,
      reason: 'harvest'
    });
  });

  it('uses the actual harvesting worker F04 grade for gross and yieldEstimate', () => {
    const { sim, worker, field } = fieldScenario({
      temperatureC: 12,
      precipitationMm: 500, // S=.625
      status: 'ripe',
      grade: 24,
      authority: false
    });
    const spy = spyUnit(sim);
    spy.force(0.5);
    civilizationHour(sim, worker, 820);
    // round((7 + floor(24/12)) * .625) = round(5.625) = 6
    expect(field.yieldEstimate).toBe(6);
    expect(field.grainProduced).toBe(6);
    expect(field.harvestedBy).toBe(worker.id);
    expect(field.yieldEstimate).toBe(Math.max(1, Math.round((7 + 2) * 0.625)));
  });

  it('keeps the old neutral harvest formula and drought chance in worlds without climate arrays', () => {
    // 旧世界 grade 24 → gross 9；风险 .08。
    const success = fieldScenario({ status: 'ripe', granary: 5, grade: 24 });
    const okSpy = spyUnit(success.sim);
    okSpy.force(DROUGHT_CHANCE);
    civilizationHour(success.sim, success.worker, 820);
    expect(success.field.yieldEstimate).toBe(9);
    expect(success.field.grainProduced).toBe(9);
    expect(success.household.granary).toBe(14);

    const drought = fieldScenario({ status: 'ripe', granary: 5, grade: 24 });
    const droughtSpy = spyUnit(drought.sim);
    droughtSpy.force(DROUGHT_CHANCE - 1e-6);
    civilizationHour(drought.sim, drought.worker, 820);
    expect(drought.field.harvests).toBe(0);
    expect(drought.field.failedHarvests).toBe(1);
    expect(drought.sim.civ.stats.ST0001.droughtFailures).toBe(1);
    expect(drought.household.granary).toBe(5);
    expect(drought.sim.civ.ledger).toEqual([]);
  });

  it('still consumes the original single drought byte (u >= risk harvests, same call args, no extra draws)', () => {
    const ok = fieldScenario({
      seed: 4242,
      temperatureC: 12,
      precipitationMm: 800,
      status: 'ripe',
      granary: 5,
      grade: 0
    });
    const spy = spyUnit(ok.sim);
    const risk = climateFactors(12, 800).droughtRisk;
    expect(risk).toBe(0.08);

    // 在 ripe 状态下找一个 T，使“原来的” drought 随机字节让这一季不旱歉。
    let tick = -1;
    for (let t = 820; t < 1200; t += 1) {
      if (spy.real('civic', t, 'F0001', 'harvest', 0, 0, 'drought') >= risk) {
        tick = t;
        break;
      }
    }
    expect(tick).toBeGreaterThanOrEqual(820);
    const byte = spy.real('civic', tick, 'F0001', 'harvest', 0, 0, 'drought');
    expect(byte).toBeGreaterThanOrEqual(risk);

    civilizationHour(ok.sim, ok.worker, tick);
    expect(spy.calls).toEqual([HARVEST_CALL(tick)]);
    expect(ok.field.harvests).toBe(1);
    expect(ok.field.failedHarvests).toBe(0);
    expect(ok.field.grainProduced).toBe(7);
    expect(ok.field.yieldEstimate).toBe(7);
    expect(ok.household.granary).toBe(5 + 7);
    expect(ok.sim.civ.ledger.filter((line) => line.reason === 'harvest')).toHaveLength(1);
  });
});

describe('civic climate determinism', () => {
  /** 从选田到播种到收获跑完一遍：远好地 (.9) 胜过近瘦地 (.25)，F04=24，收获按 .9 算。 */
  function runFlow(seed: number) {
    const sim = makeSim(seed, 2, SIZE);
    sim.civ = createCivState();
    fillClimate(sim, 12, 500);
    sim.world.heights.fill(sim.world.waterLevel - 1);

    const near = { x: 11, z: 10, cell: 10 * SIZE + 11 };
    const far = { x: 15, z: 10, cell: 10 * SIZE + 15 };
    for (const land of [near, far]) sim.world.heights[land.cell] = sim.world.waterLevel + 1;
    sim.world.temperatureC![near.cell] = 8;
    sim.world.precipitationMm![near.cell] = 640; // S=.4 → 6*.4-.05*1 = 2.35
    sim.world.temperatureC![far.cell] = 12;
    sim.world.precipitationMm![far.cell] = 720; // S=.9 → 6*.9-.05*25 = 4.15

    const worker = sim.people[0];
    prepareAdult(worker, 'ST0001', null, null);
    worker.skills.F04 = { grade: 24, xp: 0 };
    worker.carryingFood = 2;
    sim.people = [worker];
    addSettlement(sim, 10, 10, worker.id, 1);

    const spy = spyUnit(sim);
    syncHouseholds(sim);
    const claimCalls = spy.calls.length;
    const field = sim.civ.fields[0];
    const claim = { count: sim.civ.fields.length, cell: field.cell };

    civilizationHour(sim, worker, 100);
    const sowCalls = spy.calls.length;
    const sowEstimate = field.yieldEstimate;
    const household = sim.civ.households[0];

    // 同一条“原 drought 字节”找一个不旱歉的 T（S=.9，risk=.08）。
    let tick = -1;
    for (let t = 820; t < 1400; t += 1) {
      if (spy.real('civic', t, field.id, 'harvest', 0, 0, 'drought') >= 0.08) {
        tick = t;
        break;
      }
    }
    expect(tick).toBeGreaterThanOrEqual(820);
    civilizationHour(sim, worker, tick);

    return {
      sim,
      claim,
      field,
      household,
      tick,
      claimCalls,
      sowCalls,
      harvestCalls: spy.calls.length,
      spyCalls: spy.calls,
      sowEstimate,
      yieldEstimate: field.yieldEstimate,
      grain: household.granary,
      ledger: sim.civ.ledger,
      stats: sim.civ.stats,
      fieldState: {
        status: field.status,
        harvests: field.harvests,
        failedHarvests: field.failedHarvests,
        grainProduced: field.grainProduced
      }
    };
  }

  it('two independent sims with the same seed/world end with identical choice, estimate, grain and ledger without new rng draws', () => {
    const a = runFlow(20261225);
    const b = runFlow(20261225);

    // 选田：远好地，且选田与播种都不消耗 rng；收获恰好 1 次原 drought 调用。
    expect(a.claim).toEqual({ count: 1, cell: 10 * SIZE + 15 });
    expect(a.claimCalls).toBe(0);
    expect(a.sowCalls).toBe(0);
    expect(a.harvestCalls).toBe(1);
    expect(a.spyCalls).toEqual([HARVEST_CALL(a.tick, a.field.id)]);

    // 播种估产：round((7+2)*.9)=round(8.1)=8，与收获毛粮同一 S_eff。
    expect(a.sowEstimate).toBe(8);
    expect(a.yieldEstimate).toBe(8);
    expect(a.grain).toBe(8); // 无裁断者 → 不抽税
    expect(a.fieldState).toEqual({ status: 'stubble', harvests: 1, failedHarvests: 0, grainProduced: 8 });
    expect(a.ledger.map((line) => line.reason)).toEqual(['seed', 'harvest']);
    expect(a.ledger[1].amount).toBe(8);

    // 两次独立运行一致：选田、估产、粮仓、账本、统计、rng 调用逐一相同。
    expect(b.claim).toEqual(a.claim);
    expect(b.tick).toBe(a.tick);
    expect(b.sowEstimate).toBe(a.sowEstimate);
    expect(b.yieldEstimate).toBe(a.yieldEstimate);
    expect(b.grain).toBe(a.grain);
    expect(b.ledger).toEqual(a.ledger);
    expect(b.stats).toEqual(a.stats);
    expect(b.fieldState).toEqual(a.fieldState);
    expect(b.spyCalls).toEqual(a.spyCalls);
    expect(b.claimCalls).toBe(0);
    expect(b.sowCalls).toBe(0);
    expect(b.harvestCalls).toBe(1);
  });
});

describe('settlement siting includes crop suitability (+4S) with no hard floor', () => {
  const CX = 10;
  const CZ = 10;
  const cellOf = (x: number, z: number) => z * SIZE + x;

  interface SitingCell {
    x: number;
    z: number;
    forageCap: number;
    temperatureC?: number;
    precipitationMm?: number;
    waterDist?: number;
    land?: boolean;
  }

  /**
   * 只让 cells 指定的格子满足旧硬条件（其余格是深水、waterDist=99、forageCap=0），
   * 把人物 P000001 放在 (10.5, 10.5)。没有别的已定居者，所以 homeCounts 与 kin 项均为 0。
   */
  function sitingWorld(cells: SitingCell[], options: { old?: boolean } = {}) {
    const sim = makeSim(7, 2, SIZE);
    if (options.old) removeClimate(sim);
    else fillClimate(sim, 12, 800);
    sim.world.heights.fill(sim.world.waterLevel - 1);
    sim.world.waterDist.fill(99);
    sim.world.forageCap.fill(0);
    for (const c of cells) {
      const idx = cellOf(c.x, c.z);
      if (c.land !== false) sim.world.heights[idx] = sim.world.waterLevel + 1;
      sim.world.waterDist[idx] = c.waterDist ?? 0;
      sim.world.forageCap[idx] = c.forageCap;
      if (!options.old) {
        sim.world.temperatureC![idx] = c.temperatureC ?? 12;
        sim.world.precipitationMm![idx] = c.precipitationMm ?? 800;
      }
    }
    const p = sim.people[0];
    p.x = CX + 0.5;
    p.z = CZ + 0.5;
    return { sim, p };
  }

  function pickHome(sim: WorldSimulation, p: Person): number | null {
    return (sim as any).chooseHomeSite(p) as number | null;
  }

  /** 旧评分（不含 S），用于在测试里写明“差多少分才能被 4 分翻转”。 */
  function scoreWithoutSuitability(c: SitingCell): number {
    const d2 = (c.x - CX) ** 2 + (c.z - CZ) ** 2;
    return c.forageCap - Math.sqrt(d2) * 0.08;
  }

  it('lets +4S break an otherwise exact tie toward the more suitable site', () => {
    // 两个候选 forageCap 相同、距人物都为 1、无邻里/亲属；旧评分完全相等。
    // 冷地先被扫描到，所以旧行为按遍历顺序选冷地；加上 +4S 后应改选暖地。
    const cold = { x: 9, z: 10, forageCap: 5, temperatureC: 2, precipitationMm: 800 };
    const warm = { x: 10, z: 11, forageCap: 5, temperatureC: 12, precipitationMm: 800 };
    const { sim, p } = sitingWorld([cold, warm]);

    expect(climateAt(sim.world, cellOf(cold.x, cold.z)).cropSuitability).toBe(0);
    expect(climateAt(sim.world, cellOf(warm.x, warm.z)).cropSuitability).toBe(1);
    expect(scoreWithoutSuitability(cold)).toBe(scoreWithoutSuitability(warm));
    expect(cellOf(cold.x, cold.z)).toBeLessThan(cellOf(warm.x, warm.z));

    expect(pickHome(sim, p)).toBe(cellOf(warm.x, warm.z));
  });

  it('a 4-point suitability bonus flips a 3.92-point gap but not a 4.08-point gap', () => {
    // 两组都只有两个候选：冷地 7 分、暖地 3 分，靠距离差把旧评分差调到 4 分两侧。
    {
      const coldFar = { x: 12, z: 10, forageCap: 7, temperatureC: 2, precipitationMm: 800 }; // 7 - .08*2 = 6.84
      const warmNear = { x: 10, z: 11, forageCap: 3, temperatureC: 12, precipitationMm: 800 }; // 3 - .08*1 + 4 = 6.92
      expect(scoreWithoutSuitability(coldFar) - scoreWithoutSuitability(warmNear)).toBeCloseTo(3.92, 10);
      const { sim, p } = sitingWorld([coldFar, warmNear]);
      expect(pickHome(sim, p)).toBe(cellOf(warmNear.x, warmNear.z));
    }
    {
      const coldNear = { x: 11, z: 10, forageCap: 7, temperatureC: 2, precipitationMm: 800 }; // 7 - .08*1 = 6.92
      const warmFar = { x: 12, z: 10, forageCap: 3, temperatureC: 12, precipitationMm: 800 }; // 3 - .08*2 + 4 = 6.84
      expect(scoreWithoutSuitability(coldNear) - scoreWithoutSuitability(warmFar)).toBeCloseTo(4.08, 10);
      const { sim, p } = sitingWorld([coldNear, warmFar]);
      expect(pickHome(sim, p)).toBe(cellOf(coldNear.x, coldNear.z));
    }
  });

  it('cold site allowed — no S floor: a single S=0 candidate is chosen and can become a home', () => {
    const cold = { x: 11, z: 10, forageCap: 4, temperatureC: 2, precipitationMm: 800, waterDist: 2 };
    // 下面三格都是 S=1 的暖地且 forageCap 更高，但各违反一条旧硬条件，必须被排除。
    const warmTooFarFromWater = { x: 10, z: 10, forageCap: 9, temperatureC: 12, precipitationMm: 800, waterDist: 3 };
    const warmUnderWater = { x: 10, z: 11, forageCap: 9, temperatureC: 12, precipitationMm: 800, land: false };
    const warmNoForage = { x: 12, z: 10, forageCap: 0, temperatureC: 12, precipitationMm: 800 };
    const { sim, p } = sitingWorld([cold, warmTooFarFromWater, warmUnderWater, warmNoForage]);

    expect(climateAt(sim.world, cellOf(cold.x, cold.z)).cropSuitability).toBe(0);
    for (const warm of [warmTooFarFromWater, warmUnderWater, warmNoForage]) {
      expect(climateAt(sim.world, cellOf(warm.x, warm.z)).cropSuitability).toBe(1);
    }
    expect(pickHome(sim, p)).toBe(cellOf(cold.x, cold.z));

    p.carryingFood = 6;
    p.homeCell = null;
    p.settledTick = null;
    let attempts = 0;
    for (let t = 48; t < 48 + 24 * 200 && p.settledTick === null; t += 24) {
      attempts++;
      (sim as any).trySettle(p, 20, t);
    }
    expect(attempts).toBeGreaterThan(0);
    expect(p.settledTick).not.toBeNull();
    expect(p.homeCell).toBe(cellOf(cold.x, cold.z));
    expect(p.settledTick! - 48).toBeGreaterThanOrEqual(0);
    expect(p.carryingFood).toBe(4);
    expect(p.history.at(-1)?.kind).toBe('settled');
    expect((sim as any).homeCounts.get(cellOf(cold.x, cold.z))).toBe(1);
  });

  it('still forms settlements in a uniformly cold world where every site has S=0', () => {
    const sim = makeSim(20261224, 200, 64);
    fillClimate(sim, 2, 800);
    sim.advance(72);

    const settled = sim.people.filter((p) => p.settledTick !== null);
    expect(settled.length).toBeGreaterThan(0);
    expect(sim.settlements.length).toBeGreaterThan(0);
    expect(settled.every((p) => climateAt(sim.world, p.homeCell!).cropSuitability === 0)).toBe(true);
  });

  it('keeps old saves without climate arrays on the pre-change old-world pick (neutral S=1 adds the same +4 everywhere)', () => {
    // 远地 cap 7（7 - .08*√32 = 6.547…）胜过近地 cap 6（6 - .08 = 5.92）；旧世界与全 S=1 世界都选远地。
    const far = { x: 14, z: 14, forageCap: 7 };
    const near = { x: 11, z: 10, forageCap: 6 };

    const oldWorld = sitingWorld([far, near], { old: true });
    expect(oldWorld.sim.world.temperatureC).toBeUndefined();
    expect(oldWorld.sim.world.precipitationMm).toBeUndefined();
    expect(pickHome(oldWorld.sim, oldWorld.p)).toBe(cellOf(far.x, far.z));

    const neutralWorld = sitingWorld([far, near]);
    for (const c of [far, near]) {
      expect(climateAt(neutralWorld.sim.world, cellOf(c.x, c.z)).cropSuitability).toBe(1);
    }
    expect(pickHome(neutralWorld.sim, neutralWorld.p)).toBe(cellOf(far.x, far.z));
  });

  it('keeps old saves (no climate arrays) settling exactly as the pre-change baseline', () => {
    // 基线在 599e29c（任务 6 改动前）用同一 seed/人口/世界尺寸跑出；+4S 对旧存档是每格同样的 +4，不应改变任何定居结果。
    // 任务 8 起 CivicState 多了 adaptation；任务 3 起快照 v3 多了逐时 weather 与 0.7.0 版本号，
    // 整份状态哈希因此变化，但定居人数 195 与 8 个聚落保持不变（旧存档无气候数组仍回退静态中性）。
    // 53f8… 是含 adaptation 与 weather 的 v3 基线；第三阶段在田块上新增 claimedTick，
    // 所以整份状态哈希变为 61aa…。把 153 个 claimedTick 删掉后重新哈希仍是 53f8…。
    // 第四阶段把每人的 pregnancy 归为 null 并在快照里记 lifecycle 计数，哈希变为 d5fb…；
    // 此时还没到首次婚配判定（tick 168），定居人数与聚落数不变。
    // 第五阶段一开始就按真实基因组结算禀赋倍率（耐寒/耐疫等），旧档也补齐基因组后
    // 定居人数变为 198、聚落仍为 8，哈希变为 b2b9…。这里只验证“无气候数组仍回退旧式选址”。
    // 第六十轮起 CivicState 多了 livelihood（分工台账）；同一 run 到 T=72 只写 157 条 job 账，
    // 工具/衣物/材料/技能都还没动；把快照里的 civic.livelihood 整个删掉再哈希，仍是 b2b9…。
    // 第六十一轮 livelihood 多了 fishStock（捕过鱼的水格存量，T=72 还是空对象）；这轮人口里
    // 没人够格当渔户，定居人数、行当、工具、采集存量和带回家的粮都与上轮逐项相同，
    // 哈希只因此变为 df20…；把 fishStock 删掉再哈希仍是 079c…。
    const sim = makeSim(20261224, 600, 64);
    delete sim.world.temperatureC;
    delete sim.world.precipitationMm;
    pinStaticClimate(sim);
    sim.advance(72);

    const settled = sim.people.filter((p) => p.settledTick !== null);
    expect(settled).toHaveLength(198);
    expect(sim.settlements).toHaveLength(8);
    expect(sim.getStateHash()).toBe('df2008ff53ee6597d997c2f10eef2142e009792da3d3ce189824df17f2aeb541');
  });
});

describe('public works: a completed canal changes field choice and the S>=0.20 threshold', () => {
  it('re-ranks land with irrigated S: far canal-fed land beats nearer poor land only after the canal is complete', () => {
    // A (11,10)：T=9,P=400 → 热 .625 × 湿 .5 = S .3125，分数 1.825；水渠后 S=.5625，分数 3.325。
    // B (15,10)：T=12,P=320 → 热 1 × 湿 .4 = S .4，分数 6*.4-.05*25=1.15；水渠后 S=.9，分数 4.15。
    const lands: LandSpec[] = [
      { x: 11, z: 10, temperatureC: 9, precipitationMm: 400 },
      { x: 15, z: 10, temperatureC: 12, precipitationMm: 320 }
    ];
    const future = claimScenario({ lands, completedWorks: ['canal'] });
    expect(future.sim.civ.fields).toHaveLength(1);
    expect(future.sim.civ.fields[0].cell).toBe(10 * SIZE + 15);
    expect(hasCompletedWork(future.sim.civ.adaptation, 'ST0001', 'canal')).toBe(true);

    const near = claimScenario({ lands });
    expect(near.sim.civ.fields).toHaveLength(1);
    expect(near.sim.civ.fields[0].cell).toBe(10 * SIZE + 11);

    // 施工中的水渠不改变选田。
    const building = claimScenario({ lands });
    pushWork(building.sim, 'canal', 'building');
    // 已有田时 syncHouseholds 不会重选；清掉这块田后重跑一次选田。
    building.sim.civ.fields = [];
    building.sim.civ.households[0].fieldIds = [];
    syncHouseholds(building.sim);
    expect(building.sim.civ.fields).toHaveLength(1);
    expect(building.sim.civ.fields[0].cell).toBe(10 * SIZE + 11);

    // 另一聚落的水渠不灌溉本聚落的田。
    const elsewhere = claimScenario({ lands });
    pushWork(elsewhere.sim, 'canal', 'complete', 'ST0002');
    elsewhere.sim.civ.fields = [];
    elsewhere.sim.civ.households[0].fieldIds = [];
    syncHouseholds(elsewhere.sim);
    expect(elsewhere.sim.civ.fields[0].cell).toBe(10 * SIZE + 11);
  });

  it('enforces the S>=0.20 threshold on irrigated S: a field just below .20 is claimable once the canal is complete', () => {
    const lands: LandSpec[] = [{ x: 12, z: 10, temperatureC: 8.5, precipitationMm: 80 }];
    const base = climateFactors(8.5, 80);
    expect(base.cropSuitability).toBeCloseTo(0.196875, 12);

    const dry = claimScenario({ lands });
    expect(dry.sim.civ.fields).toHaveLength(0);
    expect(dry.sim.civ.households[0].fieldIds).toEqual([]);

    const wet = claimScenario({ lands, completedWorks: ['canal'] });
    // 水渠：有效湿度 max(.35, .90)=.90 → S=.5625*.90=.50625。
    expect(wet.sim.civ.fields).toHaveLength(1);
    expect(wet.sim.civ.fields[0].cell).toBe(10 * SIZE + 12);
    expect(wet.sim.civ.households[0].fieldIds).toEqual([wet.sim.civ.fields[0].id]);

    // 蓄水池只降旱歉风险，不抬高 S：这块地仍不可选。
    const reservoirOnly = claimScenario({ lands, completedWorks: ['reservoir'] });
    expect(reservoirOnly.sim.civ.fields).toHaveLength(0);
  });

  it('leaves the old world without climate at neutral S=1 even with a completed canal', () => {
    const nearCell = 10 * SIZE + 11;
    const { sim } = claimScenario({
      climate: false,
      lands: [{ x: 11, z: 10 }, { x: 15, z: 10 }],
      completedWorks: ['canal']
    });
    expect(sim.world.temperatureC).toBeUndefined();
    expect(sim.civ.fields).toHaveLength(1);
    expect(sim.civ.fields[0].cell).toBe(nearCell);
  });
});

describe('public works: a completed canal raises the sown estimate and the harvested crop', () => {
  it('uses irrigated S in yieldEstimate at sowing: P=500, T=12, grade 0 goes from 4 to 6', () => {
    const dry = fieldScenario({ temperatureC: 12, precipitationMm: 500, grade: 0 });
    expect(climateAt(dry.sim.world, dry.field.cell).cropSuitability).toBe(0.625);
    civilizationHour(dry.sim, dry.worker, 100);
    expect(dry.field.status).toBe('growing');
    expect(dry.field.yieldEstimate).toBe(4);
    expect(dry.worker.carryingFood).toBe(2 - SOWING_FOOD_COST);

    const wet = fieldScenario({ temperatureC: 12, precipitationMm: 500, grade: 0 });
    pushWork(wet.sim, 'canal');
    civilizationHour(wet.sim, wet.worker, 100);
    expect(wet.field.status).toBe('growing');
    // 有效湿度 max(.625,.90)=.90 → round(7*.9)=6。
    expect(wet.field.yieldEstimate).toBe(6);
    expect(wet.field.sowings).toBe(1);
    expect(wet.worker.carryingFood).toBe(2 - SOWING_FOOD_COST);
    expect(wet.household.granary).toBe(0);

    // 蓄水池不影响播种估产。
    const reservoirOnly = fieldScenario({ temperatureC: 12, precipitationMm: 500, grade: 0 });
    pushWork(reservoirOnly.sim, 'reservoir');
    civilizationHour(reservoirOnly.sim, reservoirOnly.worker, 100);
    expect(reservoirOnly.field.yieldEstimate).toBe(4);
  });

  it('uses irrigated S in the harvest gross: P=500, T=12, grade 0 goes from 4 (tithe 1) to 6 (tithe 1)', () => {
    const dry = fieldScenario({ temperatureC: 12, precipitationMm: 500, status: 'ripe', granary: 5, authority: true });
    const drySpy = spyUnit(dry.sim);
    drySpy.force(0.14);
    civilizationHour(dry.sim, dry.worker, 820);
    expect(drySpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(dry.field.grainProduced).toBe(4);
    expect(dry.field.yieldEstimate).toBe(4);
    expect(dry.field.failedHarvests).toBe(0);
    expect(dry.household.granary).toBe(5 + 4 - 1);
    expect(dry.sim.civ.publicGranary['public:ST0001']).toBe(1);

    const wet = fieldScenario({ temperatureC: 12, precipitationMm: 500, status: 'ripe', granary: 5, authority: true });
    pushWork(wet.sim, 'canal');
    const wetSpy = spyUnit(wet.sim);
    wetSpy.force(0.14);
    civilizationHour(wet.sim, wet.worker, 820);
    // 仍然只掷一次同一颗“drought”骰子。
    expect(wetSpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(wet.field.grainProduced).toBe(6);
    expect(wet.field.yieldEstimate).toBe(6);
    expect(wet.field.failedHarvests).toBe(0);
    expect(wet.field.harvests).toBe(1);
    expect(wet.household.granary).toBe(5 + 6 - 1);
    expect(wet.sim.civ.publicGranary['public:ST0001']).toBe(1);
    expect(wet.household.granary + wet.sim.civ.publicGranary['public:ST0001']).toBe(5 + 6);

    // 施工中的水渠不提高收成。
    const building = fieldScenario({ temperatureC: 12, precipitationMm: 500, status: 'ripe', granary: 5, authority: true });
    pushWork(building.sim, 'canal', 'building');
    const buildingSpy = spyUnit(building.sim);
    buildingSpy.force(0.14);
    civilizationHour(building.sim, building.worker, 820);
    expect(buildingSpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(building.field.grainProduced).toBe(4);
    expect(building.household.granary).toBe(5 + 4 - 1);
  });
});

describe('public works: a completed reservoir halves the harvest drought risk', () => {
  it('with P=300, T=12 lowers droughtRisk from .18 to .09 using the same single rng draw', () => {
    const dry = fieldScenario({ temperatureC: 12, precipitationMm: 300, status: 'ripe', granary: 5, authority: true });
    expect(climateAt(dry.sim.world, dry.field.cell).droughtRisk).toBe(0.18);
    const drySpy = spyUnit(dry.sim);
    drySpy.force(0.15); // >= .09 但 < .18：有蓄水池会成功，没有则旱歉。
    civilizationHour(dry.sim, dry.worker, 820);
    expect(drySpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(dry.field.failedHarvests).toBe(1);
    expect(dry.field.harvests).toBe(0);
    expect(dry.field.grainProduced).toBe(0);
    expect(dry.field.harvestedBy).toBeNull();
    expect(dry.household.granary).toBe(5);
    expect(dry.sim.civ.publicGranary['public:ST0001'] ?? 0).toBe(0);

    const wet = fieldScenario({ temperatureC: 12, precipitationMm: 300, status: 'ripe', granary: 5, authority: true });
    pushWork(wet.sim, 'reservoir');
    const wetSpy = spyUnit(wet.sim);
    wetSpy.force(0.15);
    civilizationHour(wet.sim, wet.worker, 820);
    expect(wetSpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(wet.field.failedHarvests).toBe(0);
    expect(wet.field.harvests).toBe(1);
    expect(wet.field.grainProduced).toBe(3);
    expect(wet.field.yieldEstimate).toBe(3);
    expect(wet.household.granary).toBe(5 + 3);
    expect(wet.sim.civ.publicGranary['public:ST0001'] ?? 0).toBe(0);

    // 边界：有蓄水池时 u=0.09 恰好不小于 .09 → 不旱歉；u 略小于 .09 → 仍旱歉。
    const atBoundary = fieldScenario({ temperatureC: 12, precipitationMm: 300, status: 'ripe', granary: 5, authority: true });
    pushWork(atBoundary.sim, 'reservoir');
    const boundarySpy = spyUnit(atBoundary.sim);
    boundarySpy.force(0.09);
    civilizationHour(atBoundary.sim, atBoundary.worker, 820);
    expect(boundarySpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(atBoundary.field.failedHarvests).toBe(0);
    expect(atBoundary.field.grainProduced).toBe(3);

    const belowBoundary = fieldScenario({ temperatureC: 12, precipitationMm: 300, status: 'ripe', granary: 5, authority: true });
    pushWork(belowBoundary.sim, 'reservoir');
    const belowSpy = spyUnit(belowBoundary.sim);
    belowSpy.force(0.09 - 1e-6);
    civilizationHour(belowBoundary.sim, belowBoundary.worker, 820);
    expect(belowSpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(belowBoundary.field.failedHarvests).toBe(1);
    expect(belowBoundary.field.grainProduced).toBe(0);
    expect(belowBoundary.household.granary).toBe(5);
  });

  it('does not halve drought risk for a canal alone, a reservoir in another settlement, or an old world without climate', () => {
    const canalOnly = fieldScenario({ temperatureC: 12, precipitationMm: 300, status: 'ripe', granary: 5, authority: true });
    pushWork(canalOnly.sim, 'canal');
    const canalSpy = spyUnit(canalOnly.sim);
    canalSpy.force(0.15);
    civilizationHour(canalOnly.sim, canalOnly.worker, 820);
    expect(canalSpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(canalOnly.field.failedHarvests).toBe(1);
    expect(canalOnly.field.harvestedBy).toBeNull();

    const elsewhere = fieldScenario({ temperatureC: 12, precipitationMm: 300, status: 'ripe', granary: 5, authority: true });
    pushWork(elsewhere.sim, 'reservoir', 'complete', 'ST0002');
    const elsewhereSpy = spyUnit(elsewhere.sim);
    elsewhereSpy.force(0.15);
    civilizationHour(elsewhere.sim, elsewhere.worker, 820);
    expect(elsewhereSpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(elsewhere.field.failedHarvests).toBe(1);

    const building = fieldScenario({ temperatureC: 12, precipitationMm: 300, status: 'ripe', granary: 5, authority: true });
    pushWork(building.sim, 'reservoir', 'building');
    const buildingSpy = spyUnit(building.sim);
    buildingSpy.force(0.15);
    civilizationHour(building.sim, building.worker, 820);
    expect(buildingSpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(building.field.failedHarvests).toBe(1);

    const oldWorld = fieldScenario({ status: 'ripe', granary: 5, authority: true });
    pushWork(oldWorld.sim, 'canal');
    pushWork(oldWorld.sim, 'reservoir');
    const oldSpy = spyUnit(oldWorld.sim);
    oldSpy.force(0.08);
    civilizationHour(oldWorld.sim, oldWorld.worker, 820);
    expect(oldSpy.calls).toEqual([HARVEST_CALL(820)]);
    expect(oldWorld.field.failedHarvests).toBe(0);
    expect(oldWorld.field.grainProduced).toBe(7);
    expect(oldWorld.household.granary).toBe(5 + 7 - 1);
  });
});

describe('public works: settlement field cards read the same effective climate as field work', () => {
  it('shows base numbers for no work or building works, then canal/reservoir effects only for completed works', () => {
    const base = fieldScenario({ temperatureC: 12, precipitationMm: 500, status: 'growing' });
    let detail = buildCivicSettlementDetail(base.sim, 'ST0001')!;
    expect(detail.fields).toHaveLength(1);
    expect(detail.fields[0].cropSuitability).toBe(0.625);
    expect(detail.fields[0].droughtRisk).toBe(0.14);

    // 施工中的工程不生效。
    const buildingCanal = pushWork(base.sim, 'canal', 'building');
    const buildingReservoir = pushWork(base.sim, 'reservoir', 'building');
    detail = buildCivicSettlementDetail(base.sim, 'ST0001')!;
    expect(detail.fields[0].cropSuitability).toBe(0.625);
    expect(detail.fields[0].droughtRisk).toBe(0.14);

    // 两项都完工后，田块卡与播种/收获读同一份有效气候：S=.90，风险=.07。
    for (const work of [buildingCanal, buildingReservoir]) {
      work.status = 'complete';
      work.paid = { ...work.need };
      work.laborHours = work.requiredLabor;
      work.completedTick = 500;
    }
    detail = buildCivicSettlementDetail(base.sim, 'ST0001')!;
    expect(detail.fields[0].cropSuitability).toBe(0.9);
    expect(detail.fields[0].droughtRisk).toBe(0.07);

    const canalOnly = fieldScenario({ temperatureC: 12, precipitationMm: 500, status: 'growing' });
    pushWork(canalOnly.sim, 'canal');
    detail = buildCivicSettlementDetail(canalOnly.sim, 'ST0001')!;
    expect(detail.fields[0].cropSuitability).toBe(0.9);
    expect(detail.fields[0].droughtRisk).toBe(0.14);

    const reservoirOnly = fieldScenario({ temperatureC: 12, precipitationMm: 500, status: 'growing' });
    pushWork(reservoirOnly.sim, 'reservoir');
    detail = buildCivicSettlementDetail(reservoirOnly.sim, 'ST0001')!;
    expect(detail.fields[0].cropSuitability).toBe(0.625);
    expect(detail.fields[0].droughtRisk).toBe(0.07);

    // 旧世界无气候：保持中性 S=1、风险 .08，完工工程不改变。
    const oldWorld = fieldScenario({ status: 'growing' });
    pushWork(oldWorld.sim, 'canal');
    pushWork(oldWorld.sim, 'reservoir');
    detail = buildCivicSettlementDetail(oldWorld.sim, 'ST0001')!;
    expect(detail.fields[0].cropSuitability).toBe(1);
    expect(detail.fields[0].droughtRisk).toBe(0.08);
  });
});
