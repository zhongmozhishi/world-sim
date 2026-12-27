import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from '../src/core/calendar.js';
import { resolveCheck } from '../src/core/checks.js';
import { ATTR_DEFS, type Person } from '../src/core/contracts.js';
import type { CivicHousehold } from '../src/core/civ.js';
import { FISH_CAP, FISH_REGEN_PER_DAY, fishDawn, fishHour } from '../src/core/fishing.js';
import { TOOL_SPECS, foodRoom, getTool, grantTool } from '../src/core/items.js';
import {
  createLivelihoodState,
  normalizeLivelihoodState,
  type LivelihoodState,
  type OccupationKind,
  type ToolKind
} from '../src/core/livelihood.js';
import { RandomSource } from '../src/core/rng.js';
import type { WorldSimulation } from '../src/core/simulation.js';

// ---------------------------------------------------------------------------
// Fixtures：只造 fishing.ts 需要的最小 WorldSimulation 替身（真 RandomSource /
// 真 createLivelihoodState / 真 items 工具），不跑 WorldSimulation 的时间演化。
// ---------------------------------------------------------------------------

const YEAR = TICKS_PER_YEAR;
/** 故意不落在整日/整年边界上。 */
const T = 6000;
const DEX_INDEX = ATTR_DEFS.findIndex((d) => d.key === 'DEX');
const SIZE = 16;
const HOME_X = 8;
const HOME_Z = 8;
/** homeCell 的格索引（8,8）。 */
const HOME = HOME_Z * SIZE + HOME_X;
const LAND_HEIGHT = 5;
const DEEP_HEIGHT = 1;
const WATER_LEVEL = 2;

type WaterCell = [x: number, z: number];

function makeWorld(waterCells: WaterCell[] = [], size = SIZE) {
  const heights = new Array<number>(size * size).fill(LAND_HEIGHT);
  for (const [x, z] of waterCells) heights[z * size + x] = DEEP_HEIGHT;
  return { size, heights, waterLevel: WATER_LEVEL };
}

/** 全字段 Person 工厂（口径同 occupation.test.ts）。默认成年人、已定居、自由、在户 H1、homeCell=HOME。 */
function makePerson(overrides: Partial<Person> & Pick<Person, 'id' | 'birthTick'>): Person {
  const { id, birthTick, ...rest } = overrides;
  const attr = Array.from({ length: 24 }, () => 10);
  return {
    id,
    name: `人${id}`,
    givenName: id,
    sex: 'f',
    birthTick,
    x: HOME_X + 0.5,
    z: HOME_Z + 0.5,
    attr,
    emotion: Array.from({ length: 12 }, () => 1000),
    emotionLastTick: 0,
    skills: {},
    relations: [],
    alive: true,
    deathTick: null,
    deathCause: null,
    satiety: 80,
    thirst: 80,
    health: 90,
    carryingFood: 0,
    settledTick: T - 240,
    homeCell: HOME,
    settlementId: 'ST1',
    householdId: 'H1',
    bondId: null,
    targetCell: null,
    lastSettleAttemptTick: -9999,
    history: [],
    ...rest
  };
}

/** 24 周岁、在户 H1、homeCell=HOME 的成年人；默认技能为空。 */
function adultFisher(id: string, overrides: Partial<Person> = {}): Person {
  return makePerson({ id, birthTick: T - 24 * YEAR, ...overrides });
}

function makeHousehold(id: string, memberIds: string[], settlementId = 'ST1'): CivicHousehold {
  return {
    id,
    settlementId,
    headId: memberIds[0] ?? 'P0',
    memberIds,
    granary: 0,
    foundedTick: 0,
    fieldIds: []
  };
}

function makeSim(
  people: Person[],
  households: CivicHousehold[] = [],
  world = makeWorld(),
  seed = 20261227
): WorldSimulation {
  const livelihood = createLivelihoodState();
  const byId = new Map(people.map((p) => [p.id, p]));
  return {
    rng: new RandomSource(seed),
    tick: T,
    revision: 0,
    world,
    people,
    civ: { livelihood, households },
    getPersonById: (id: string) => byId.get(id)
  } as unknown as WorldSimulation;
}

function giveJob(sim: WorldSimulation, person: Person, job: OccupationKind): void {
  sim.civ.livelihood.occupations[person.id] = { job, sinceTick: 0 };
}

function giveTool(sim: WorldSimulation, person: Person, kind: ToolKind): ReturnType<typeof grantTool> {
  return grantTool(sim, person.id, kind, 'maker', T);
}

interface RngCall {
  kind: 'd20' | 'die';
  args: unknown[];
}

/**
 * 确定性替身：d20 恒为 opts.d20，die('yield', …) 恒为 opts.yield。
 * 未提供的项一旦被调用就抛错——用来断言「不取骰」。
 */
function stubRng(sim: WorldSimulation, opts: { d20?: number; yield?: number }): RngCall[] {
  const calls: RngCall[] = [];
  sim.rng = {
    d20: (...args: unknown[]) => {
      calls.push({ kind: 'd20', args });
      if (opts.d20 === undefined) throw new Error('unexpected d20 roll');
      return opts.d20;
    },
    die: (...args: unknown[]) => {
      calls.push({ kind: 'die', args });
      if (args[0] !== 'yield' || opts.yield === undefined) {
        throw new Error(`unexpected die roll: ${String(args[0])}`);
      }
      return opts.yield;
    }
  } as unknown as WorldSimulation['rng'];
  return calls;
}

const outcomeCall = (tick: number, actorId: string) =>
  ({ kind: 'd20' as const, args: ['resolve', tick, actorId, 'ACT-FISH', 0, 0, 'outcome'] });
const yieldCall = (tick: number, actorId: string) =>
  ({ kind: 'die' as const, args: ['yield', tick, actorId, 'ACT-FISH', 0, 0, 'quantity', 2] });

// ---------------------------------------------------------------------------
// 资格
// ---------------------------------------------------------------------------

describe('fishHour: eligibility', () => {
  it('returns false without rolling or touching state for non-fishers, minors, bonded, unsettled, dead, homeless or unlisted people', () => {
    const p1 = adultFisher('P1');
    const p2 = makePerson({ id: 'P2', birthTick: T - 24 * YEAR });
    const p3 = makePerson({ id: 'P3', birthTick: T - 24 * YEAR });
    const household = makeHousehold('H1', ['P1', 'P2', 'P3']);
    const sim = makeSim([p1, p2, p3], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p1, 'fisher');
    giveJob(sim, p2, 'farmer');
    giveJob(sim, p3, 'laborer');
    p1.skills.F03 = { grade: 0, xp: 0 };
    stubRng(sim, {}); // 任何取骰都会抛错

    // 非渔户：农人、杂工都不行。
    expect(fishHour(sim, p2, T)).toBe(false);
    expect(fishHour(sim, p3, T)).toBe(false);
    // 没有主业记录的渔户也不算。
    delete sim.civ.livelihood.occupations.P1;
    expect(fishHour(sim, p1, T)).toBe(false);
    giveJob(sim, p1, 'fisher');

    // 已故。
    p1.alive = false;
    expect(fishHour(sim, p1, T)).toBe(false);
    p1.alive = true;

    // 未定居。
    p1.settledTick = null;
    expect(fishHour(sim, p1, T)).toBe(false);
    p1.settledTick = T - 240;

    // 没有 householdId。
    p1.householdId = null;
    expect(fishHour(sim, p1, T)).toBe(false);
    p1.householdId = 'H1';

    // householdId 指向不存在的户。
    p1.householdId = 'H404';
    expect(fishHour(sim, p1, T)).toBe(false);
    p1.householdId = 'H1';

    // 户存在，但户册成员里没有本人。
    household.memberIds = ['P2', 'P3'];
    expect(fishHour(sim, p1, T)).toBe(false);
    household.memberIds = ['P1', 'P2', 'P3'];

    // 在役债劳。
    p1.bondId = 'BOND-1';
    expect(fishHour(sim, p1, T)).toBe(false);
    p1.bondId = null;

    // 未成年（15 岁整）。
    p1.birthTick = T - 15 * YEAR;
    expect(fishHour(sim, p1, T)).toBe(false);
    p1.birthTick = T - 24 * YEAR;

    // 没有 homeCell。
    p1.homeCell = null;
    expect(fishHour(sim, p1, T)).toBe(false);
    p1.homeCell = HOME;

    // 全程不取骰、不改状态、不记账、不动 revision。
    expect(sim.revision).toBe(0);
    expect(sim.civ.livelihood.ledger).toHaveLength(0);
    expect(sim.civ.livelihood.fishStock).toEqual({});
    expect(p1.carryingFood).toBe(0);
    expect(p1.skills.F03).toEqual({ grade: 0, xp: 0 });
  });

  it('treats exactly 16 years old as eligible but 15 as too young', () => {
    const p = adultFisher('P1', { birthTick: T - 15 * YEAR });
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    stubRng(sim, {});
    expect(fishHour(sim, p, T)).toBe(false);
    expect(sim.revision).toBe(0);

    p.birthTick = T - 16 * YEAR;
    const calls = stubRng(sim, { d20: 15, yield: 1 });
    expect(fishHour(sim, p, T)).toBe(true);
    expect(calls[0]).toEqual(outcomeCall(T, p.id));
    expect(p.carryingFood).toBe(2);
    expect(sim.revision).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 水格
// ---------------------------------------------------------------------------

describe('fishHour: water cells', () => {
  it('returns false without rolling when the 5×5 around homeCell has no water; water beyond radius 2 does not count', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    // 水都在 5×5 之外：dx=3、dz=-3、dx=2 & dz=3。
    const sim = makeSim(
      [p],
      [household],
      makeWorld([
        [HOME_X + 3, HOME_Z],
        [HOME_X, HOME_Z - 3],
        [HOME_X + 2, HOME_Z + 3]
      ])
    );
    giveJob(sim, p, 'fisher');
    stubRng(sim, {});
    expect(fishHour(sim, p, T)).toBe(false);
    expect(sim.revision).toBe(0);
    expect(sim.civ.livelihood.ledger).toHaveLength(0);
    expect(sim.civ.livelihood.fishStock).toEqual({});
    expect(p.carryingFood).toBe(0);

    // 5×5 最外圈的一格（dx=-2, dz=+2）算在内。
    const cornerIdx = (HOME_Z + 2) * SIZE + (HOME_X - 2);
    sim.world.heights[cornerIdx] = DEEP_HEIGHT;
    stubRng(sim, { d20: 15, yield: 1 });
    expect(fishHour(sim, p, T)).toBe(true);
    expect(sim.civ.livelihood.fishStock[String(cornerIdx)]).toBe(10);
    expect(p.carryingFood).toBe(2);
    // 圈外的水格没被捕，不入表。
    expect(sim.civ.livelihood.fishStock[String(HOME_Z * SIZE + HOME_X + 3)]).toBeUndefined();
  });

  it('skips out-of-bounds offsets when homeCell is on the map edge', () => {
    const p = adultFisher('P1', { homeCell: 0, x: 0.5, z: 0.5 });
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[1, 1]]));
    giveJob(sim, p, 'fisher');
    stubRng(sim, { d20: 15, yield: 1 });
    expect(fishHour(sim, p, T)).toBe(true);
    expect(sim.civ.livelihood.fishStock[String(SIZE + 1)]).toBe(10);
    expect(p.carryingFood).toBe(2);
  });

  it('picks the most fish, then the nearest cell, then the lowest index; ignores water outside the 5×5', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    // 以 (8,8) 为中心：
    //   A (6,8) dx=-2,dz=0  dist 4  idx 134
    //   B (9,8) dx=+1,dz=0  dist 1  idx 137
    //   C (7,8) dx=-1,dz=0  dist 1  idx 135
    //   D (7,7) dx=-1,dz=-1 dist 2  idx 119
    //   E (5,8) dx=-3 在 5×5 外；F (8,11) dz=+3 在 5×5 外。
    const A = 8 * SIZE + 6;
    const B = 8 * SIZE + 9;
    const C = 8 * SIZE + 7;
    const D = 7 * SIZE + 7;
    const E = 8 * SIZE + 5;
    const F = 11 * SIZE + 8;
    const sim = makeSim(
      [p],
      [household],
      makeWorld([
        [6, 8],
        [9, 8],
        [7, 8],
        [7, 7],
        [5, 8],
        [8, 11]
      ])
    );
    giveJob(sim, p, 'fisher');
    const state = sim.civ.livelihood;

    // D 鱼量最多（11 > 10）→ 选 D，哪怕它比 B/C 远、idx 更小。
    state.fishStock = { [A]: 10, [B]: 10, [C]: 10, [D]: 11, [E]: 50, [F]: 50 };
    stubRng(sim, { d20: 15, yield: 1 }); // 2 条
    expect(fishHour(sim, p, T)).toBe(true);
    expect(state.fishStock[D]).toBe(9);
    expect(state.fishStock[A]).toBe(10);
    expect(state.fishStock[B]).toBe(10);
    expect(state.fishStock[C]).toBe(10);
    expect(state.fishStock[E]).toBe(50);
    expect(state.fishStock[F]).toBe(50);
    expect(p.carryingFood).toBe(2);

    // A/B/C/D 都 10：B 与 C 距离同为 1 → 取 idx 更小的 C(135)，不取 B(137)。
    state.fishStock = { [A]: 10, [B]: 10, [C]: 10, [D]: 10, [E]: 50, [F]: 50 };
    stubRng(sim, { d20: 15, yield: 1 });
    expect(fishHour(sim, p, T + 1)).toBe(true);
    expect(state.fishStock[C]).toBe(8);
    expect(state.fishStock[B]).toBe(10);
    expect(state.fishStock[A]).toBe(10);
    expect(state.fishStock[D]).toBe(10);

    // 只有 A（10，距离 4，idx 134）与 B（10，距离 1，idx 137）并列最高 → 取更近的 B。
    state.fishStock = { [A]: 10, [B]: 10, [C]: 9, [D]: 9, [E]: 50, [F]: 50 };
    stubRng(sim, { d20: 15, yield: 1 });
    expect(fishHour(sim, p, T + 2)).toBe(true);
    expect(state.fishStock[B]).toBe(8);
    expect(state.fishStock[A]).toBe(10);
    expect(state.fishStock[C]).toBe(9);
    expect(state.fishStock[D]).toBe(9);
    expect(p.carryingFood).toBe(6);
  });

  it('does not attempt when the best water cell has less than 1 fish; a stock of exactly 1 is clamped to one fish', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z], [HOME_X + 1, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    const state = sim.civ.livelihood;
    state.fishStock[String(HOME)] = 0.4;
    state.fishStock[String(HOME + 1)] = 0.9;

    // 最好的水格也只有 0.9 条：不取骰、不记账、不动 revision。
    stubRng(sim, {});
    expect(fishHour(sim, p, T)).toBe(false);
    expect(sim.revision).toBe(0);
    expect(state.ledger).toHaveLength(0);
    expect(p.carryingFood).toBe(0);
    expect(state.fishStock).toEqual({ [String(HOME)]: 0.4, [String(HOME + 1)]: 0.9 });

    // 最佳水格刚好 1 条：可以试；crit + d6=1 本来是 3 条，受 floor(stock)=1 封顶，鱼量归 0。
    state.fishStock[String(HOME + 1)] = 1;
    stubRng(sim, { d20: 20, yield: 1 });
    expect(fishHour(sim, p, T)).toBe(true);
    expect(state.fishStock[String(HOME + 1)]).toBe(0);
    expect(state.fishStock[String(HOME)]).toBe(0.4);
    expect(p.carryingFood).toBe(1);
    expect(state.ledger).toHaveLength(1);
    expect(state.ledger[0]).toMatchObject({ tick: T, kind: 'fish' });
    expect(state.ledger[0].note).toBe(`${p.name} 徒手捕到 1 条鱼`);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 1 });
  });

  it('clamps the catch to floor(stock) and keeps two decimals on the remaining stock', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    const state = sim.civ.livelihood;
    state.fishStock[String(HOME)] = 5.9;

    // crit + d6=2 → 1+2+1=4 条；floor(5.9)=5 → 取 4，剩 1.9。
    stubRng(sim, { d20: 20, yield: 2 });
    expect(fishHour(sim, p, T)).toBe(true);
    expect(state.fishStock[String(HOME)]).toBe(1.9);
    expect(p.carryingFood).toBe(4);
    expect(state.ledger[0].note).toBe(`${p.name} 徒手捕到 4 条鱼`);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 4 });
  });

  it('treats a missing fishStock on a legacy state as full stock and initialises the table', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    const state = sim.civ.livelihood;
    delete (state as Partial<LivelihoodState>).fishStock;

    stubRng(sim, { d20: 15, yield: 1 }); // 满额 12 起算：取 2 条 → 10
    expect(fishHour(sim, p, T)).toBe(true);
    expect(state.fishStock).toEqual({ [String(HOME)]: 10 });
    expect(p.carryingFood).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// 检定、成功/失败、账与经验
// ---------------------------------------------------------------------------

describe('fishHour: check, catch, ledger and F03 xp', () => {
  it('on success deducts stock, adds to carryingFood, writes a fish ledger line and grants F03 xp; failure still spends the slot and gives +1 xp', () => {
    const p = adultFisher('P1', { name: '阿渔' });
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    p.skills.F03 = { grade: 0, xp: 0 };
    const state = sim.civ.livelihood;
    const ledgerSeq = state.ledgerSeq;

    // (a) d20=15 + DEX 10(+0) + F03 0(+0) = 15 ≥ 11，margin 4 → success（非 crit）；
    //     yield=1 → 1+1=2 条；徒手。
    let calls = stubRng(sim, { d20: 15, yield: 1 });
    expect(fishHour(sim, p, T)).toBe(true);
    expect(calls).toEqual([outcomeCall(T, p.id), yieldCall(T, p.id)]);
    expect(state.fishStock[String(HOME)]).toBe(10);
    expect(p.carryingFood).toBe(2);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 2 });
    expect(state.ledger).toHaveLength(1);
    expect(state.ledger[0]).toEqual({
      id: `LL${ledgerSeq + 1}`,
      tick: T,
      settlementId: 'ST1',
      householdId: 'H1',
      kind: 'fish',
      note: '阿渔 徒手捕到 2 条鱼'
    });
    expect(sim.revision).toBe(1);

    // (b) 自然 20 → critical_success：1 + yield 2 + 1 = 4 条。
    calls = stubRng(sim, { d20: 20, yield: 2 });
    expect(fishHour(sim, p, T + 1)).toBe(true);
    expect(calls).toEqual([outcomeCall(T + 1, p.id), yieldCall(T + 1, p.id)]);
    expect(state.fishStock[String(HOME)]).toBe(6);
    expect(p.carryingFood).toBe(6);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 6 });
    expect(state.ledger).toHaveLength(2);
    expect(state.ledger[1]).toMatchObject({
      id: `LL${ledgerSeq + 2}`,
      tick: T + 1,
      settlementId: 'ST1',
      householdId: 'H1',
      kind: 'fish',
      note: '阿渔 徒手捕到 4 条鱼'
    });
    expect(sim.revision).toBe(2);

    // (c) d20=9 → 9 < 11 失败：时隙仍花掉（true + revision），不取 yield 骰、不扣鱼、不记账，F03 +1。
    calls = stubRng(sim, { d20: 9 });
    expect(fishHour(sim, p, T + 2)).toBe(true);
    expect(calls).toEqual([outcomeCall(T + 2, p.id)]);
    expect(state.fishStock[String(HOME)]).toBe(6);
    expect(p.carryingFood).toBe(6);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 7 });
    expect(state.ledger).toHaveLength(2);
    expect(sim.revision).toBe(3);
  });

  it('uses DEX (not other attributes) and F03 grade as the check modifiers with DC 11', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    // 其它属性全 18、只有 DEX 是 10：若实现误用别的属性，d20=10 会被加成成功。
    p.attr = p.attr.map(() => 18);
    p.attr[DEX_INDEX] = 10;
    p.skills.F03 = { grade: 0, xp: 0 };
    const state = sim.civ.livelihood;

    // DEX 10(+0)、F03 0(+0)、无工具：d20=10 → 10 < 11 失败，F03 +1。
    stubRng(sim, { d20: 10 });
    expect(fishHour(sim, p, T)).toBe(true);
    expect(state.ledger).toHaveLength(0);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 1 });

    // DEX 12(+1)：同样的 d20=10 → 11 ≥ 11 成功；yield=1 → 2 条。
    p.attr[DEX_INDEX] = 12;
    stubRng(sim, { d20: 10, yield: 1 });
    expect(fishHour(sim, p, T + 1)).toBe(true);
    expect(state.fishStock[String(HOME)]).toBe(10);
    expect(p.carryingFood).toBe(2);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 3 });

    // DEX 10(+0) + F03 grade 10（技能 +1）：d20=10 → 11 成功；yield=2 → 3 条。
    p.attr[DEX_INDEX] = 10;
    p.skills.F03 = { grade: 10, xp: 0 };
    stubRng(sim, { d20: 10, yield: 2 });
    expect(fishHour(sim, p, T + 2)).toBe(true);
    expect(state.fishStock[String(HOME)]).toBe(7);
    expect(p.carryingFood).toBe(5);
    expect(p.skills.F03).toEqual({ grade: 10, xp: 3 });
  });

  it('adds take xp on a catch and levels up at 100 (same loop as forage)', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    const state = sim.civ.livelihood;

    // 98 + 2 = 100 整 → grade 0→1，xp 0。
    p.skills.F03 = { grade: 0, xp: 98 };
    stubRng(sim, { d20: 15, yield: 1 }); // 2 条
    expect(fishHour(sim, p, T)).toBe(true);
    expect(p.skills.F03).toEqual({ grade: 1, xp: 0 });
    expect(p.carryingFood).toBe(2);
    expect(state.fishStock[String(HOME)]).toBe(10);

    // 一次 +3 能连升多级：298 + 3 = 301 → grade 3，xp 1。
    p.skills.F03 = { grade: 0, xp: 298 };
    stubRng(sim, { d20: 15, yield: 2 }); // 1+2=3 条
    expect(fishHour(sim, p, T + 1)).toBe(true);
    expect(p.skills.F03).toEqual({ grade: 3, xp: 1 });
    expect(p.carryingFood).toBe(5);
    expect(state.fishStock[String(HOME)]).toBe(7);

    // 失败 +1 同样会触发升级：grade 3 / xp 99 + 1 → grade 4 / xp 0。
    p.skills.F03 = { grade: 3, xp: 99 };
    stubRng(sim, { d20: 2 }); // 2 < 11 失败
    expect(fishHour(sim, p, T + 2)).toBe(true);
    expect(p.skills.F03).toEqual({ grade: 4, xp: 0 });
    expect(state.fishStock[String(HOME)]).toBe(7);
  });
});

// ---------------------------------------------------------------------------
// 工具：渔网 / 鱼钩
// ---------------------------------------------------------------------------

describe('fishHour: fishingNet and fishHook', () => {
  it('a hook gives +1 on the check and +1 fish; a net gives +2 and +2 fish; with both only the net is used and worn', () => {
    const p = adultFisher('P1', { name: '阿渔' });
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    p.skills.F03 = { grade: 0, xp: 0 };
    const state = sim.civ.livelihood;

    // 徒手：d20=10 差 1 点失败（xp +1），作为后面工具翻盘的对照。
    let rev = sim.revision;
    stubRng(sim, { d20: 10 });
    expect(fishHour(sim, p, T)).toBe(true);
    expect(state.ledger).toHaveLength(0);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 1 });
    expect(sim.revision).toBe(rev + 1);

    // 鱼钩：检定 +1，d20=10 → 11 成功；yield=1 → 1+1+1=3 条；耐久 -1。
    const hook = giveTool(sim, p, 'fishHook');
    rev = sim.revision;
    stubRng(sim, { d20: 10, yield: 1 });
    expect(fishHour(sim, p, T + 1)).toBe(true);
    expect(state.fishStock[String(HOME)]).toBe(9);
    expect(p.carryingFood).toBe(3);
    expect(hook.durability).toBe(TOOL_SPECS.fishHook.maxDurability - 1);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 4 });
    expect(state.ledger).toHaveLength(1);
    expect(state.ledger[0].kind).toBe('fish');
    expect(state.ledger[0].note).toBe('阿渔 用鱼钩捕到 3 条鱼');
    expect(sim.revision).toBe(rev + 2); // fishHour +1、useTool +1

    // 再给网：检定 +2，d20=9 → 11 成功；yield=1 → 1+1+2=4 条；只耗网，钩不动。
    const net = giveTool(sim, p, 'fishingNet');
    rev = sim.revision;
    stubRng(sim, { d20: 9, yield: 1 });
    expect(fishHour(sim, p, T + 2)).toBe(true);
    expect(state.fishStock[String(HOME)]).toBe(5);
    expect(p.carryingFood).toBe(7);
    expect(net.durability).toBe(TOOL_SPECS.fishingNet.maxDurability - 1);
    expect(hook.durability).toBe(TOOL_SPECS.fishHook.maxDurability - 1);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 8 });
    expect(state.ledger).toHaveLength(2);
    expect(state.ledger[1].note).toBe('阿渔 用渔网捕到 4 条鱼');
    expect(sim.revision).toBe(rev + 2);

    // 网钩都在：只用网（检定 +2 而非 +3、条数 +2 而非 +3、只耗网）。
    rev = sim.revision;
    stubRng(sim, { d20: 9, yield: 1 });
    expect(fishHour(sim, p, T + 3)).toBe(true);
    expect(state.fishStock[String(HOME)]).toBe(1);
    expect(p.carryingFood).toBe(11);
    expect(net.durability).toBe(TOOL_SPECS.fishingNet.maxDurability - 2);
    expect(hook.durability).toBe(TOOL_SPECS.fishHook.maxDurability - 1);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 12 });
    expect(state.ledger).toHaveLength(3);
    expect(state.ledger[2].note).toBe('阿渔 用渔网捕到 4 条鱼');
    expect(state.ledger[2].note).not.toContain('鱼钩');
    expect(sim.revision).toBe(rev + 2);
  });

  it('breaks the net on its last use but still lands the bonus catch, then falls back to the hook', () => {
    const p = adultFisher('P1', { name: '阿渔' });
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    p.skills.F03 = { grade: 0, xp: 0 };
    const state = sim.civ.livelihood;
    const hook = giveTool(sim, p, 'fishHook');
    const net = giveTool(sim, p, 'fishingNet');
    net.durability = 1;
    state.fishStock[String(HOME)] = 5;
    const rev = sim.revision;

    // 网 +2 → d20=9 成功；1+1+2=4 条。网用坏但这一轮加成照算，钩不耗。
    stubRng(sim, { d20: 9, yield: 1 });
    expect(fishHour(sim, p, T)).toBe(true);
    expect(state.fishStock[String(HOME)]).toBe(1);
    expect(p.carryingFood).toBe(4);
    expect(getTool(state, p.id, 'fishingNet')).toBeUndefined();
    expect(getTool(state, p.id, 'fishHook')).toBe(hook);
    expect(hook.durability).toBe(TOOL_SPECS.fishHook.maxDurability);
    expect(state.ledger.map((l) => l.kind)).toEqual(['broken', 'fish']);
    expect(state.ledger[0].note).toContain(p.name);
    expect(state.ledger[0].note).toContain('渔网');
    expect(state.ledger[1].note).toBe('阿渔 用渔网捕到 4 条鱼');
    expect(p.skills.F03).toEqual({ grade: 0, xp: 4 });
    expect(sim.revision).toBe(rev + 2); // fishHour +1、useTool +1

    // 网没了：下一轮回到鱼钩（检定 +1、条数 +1、耗钩）；只剩 1 条鱼 → 封顶 1 条。
    stubRng(sim, { d20: 10, yield: 1 }); // 10+1=11 成功；1+1+1=3 → 只剩 1
    expect(fishHour(sim, p, T + 1)).toBe(true);
    expect(state.fishStock[String(HOME)]).toBe(0);
    expect(p.carryingFood).toBe(5);
    expect(hook.durability).toBe(TOOL_SPECS.fishHook.maxDurability - 1);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 5 });
    const last = state.ledger[state.ledger.length - 1];
    expect(last.kind).toBe('fish');
    expect(last.note).toBe('阿渔 用鱼钩捕到 1 条鱼');
  });
});

// ---------------------------------------------------------------------------
// 食物位（foodRoom）封顶
// ---------------------------------------------------------------------------

describe('fishHour: food room cap', () => {
  it('returns false without rolling when the food room is full, and caps carryingFood at foodRoom', () => {
    const p = adultFisher('P1', { name: '阿渔' });
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    p.skills.F03 = { grade: 0, xp: 0 };
    const state = sim.civ.livelihood;
    expect(foodRoom(state, p.id)).toBe(18);

    // 18/18 满：不试、不取骰、不记账、不动 revision。
    p.carryingFood = 18;
    stubRng(sim, {});
    let rev = sim.revision;
    expect(fishHour(sim, p, T)).toBe(false);
    expect(sim.revision).toBe(rev);
    expect(state.ledger).toHaveLength(0);
    expect(state.fishStock).toEqual({});
    expect(p.carryingFood).toBe(18);

    // 17/18：只剩 1 个位置。crit + yield 2 本是 1+2+1=4 条，也要截成 1 条。
    p.carryingFood = 17;
    stubRng(sim, { d20: 20, yield: 2 });
    expect(fishHour(sim, p, T)).toBe(true);
    expect(p.carryingFood).toBe(18);
    expect(state.fishStock[String(HOME)]).toBe(11);
    expect(state.ledger).toHaveLength(1);
    expect(state.ledger[0].note).toBe('阿渔 徒手捕到 1 条鱼');
    expect(p.skills.F03).toEqual({ grade: 0, xp: 1 });

    // 背篓（+6 容量、重 1）与渔网（重 2）：foodRoom = 18 + 6 - (1 + 2) = 21。
    giveTool(sim, p, 'basket');
    const net = giveTool(sim, p, 'fishingNet');
    expect(foodRoom(state, p.id)).toBe(21);
    p.carryingFood = 20; // 只剩 1 个位置
    stubRng(sim, { d20: 20, yield: 2 }); // 1+2+1(crit)+2(网)=6 条 → 截成 1 条
    expect(fishHour(sim, p, T + 1)).toBe(true);
    expect(p.carryingFood).toBe(21);
    expect(p.carryingFood).toBe(foodRoom(state, p.id));
    expect(state.fishStock[String(HOME)]).toBe(10);
    expect(net.durability).toBe(TOOL_SPECS.fishingNet.maxDurability - 1);
    expect(state.ledger).toHaveLength(2);
    expect(state.ledger[1].note).toBe('阿渔 用渔网捕到 1 条鱼');
    expect(p.skills.F03).toEqual({ grade: 0, xp: 2 });

    // 21/21 满：再满就不再出渔，不取骰、不动 revision。
    stubRng(sim, {});
    rev = sim.revision;
    expect(fishHour(sim, p, T + 2)).toBe(false);
    expect(sim.revision).toBe(rev);
    expect(state.ledger).toHaveLength(2);
    expect(p.carryingFood).toBe(21);
  });

  it('clamps a catch to zero when the leftover food room is under one fish: no fish, no xp, no tool wear, but the slot is spent', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    p.skills.F03 = { grade: 0, xp: 5 };
    const state = sim.civ.livelihood;

    // 构造小数余量（旧档/边界）：徒手 foodRoom 18，carryingFood 17.5 → 只剩 0.5 个位置。
    p.carryingFood = 17.5;
    let rev = sim.revision;
    stubRng(sim, { d20: 15, yield: 1 }); // 1+1=2 条 → 截成 0
    expect(fishHour(sim, p, T)).toBe(true);
    expect(sim.revision).toBe(rev + 1);
    expect(p.carryingFood).toBe(17.5);
    expect(state.fishStock).toEqual({});
    expect(state.ledger).toHaveLength(0);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 5 });

    // 带网：foodRoom 16，carryingFood 15.5 → 同样只剩 0.5；d20=9+2=11 检定成功，
    // 但 take 截成 0：不扣鱼、不涨经验、不耗网，只花掉时隙。
    const net = giveTool(sim, p, 'fishingNet');
    p.carryingFood = 15.5;
    rev = sim.revision;
    stubRng(sim, { d20: 9, yield: 1 });
    expect(fishHour(sim, p, T + 1)).toBe(true);
    expect(sim.revision).toBe(rev + 1); // 只加 fishHour 自己的 1；没调 useTool
    expect(net.durability).toBe(TOOL_SPECS.fishingNet.maxDurability);
    expect(p.carryingFood).toBe(15.5);
    expect(state.fishStock).toEqual({});
    expect(state.ledger).toHaveLength(0);
    expect(p.skills.F03).toEqual({ grade: 0, xp: 5 });
  });
});

// ---------------------------------------------------------------------------
// 黎明回补
// ---------------------------------------------------------------------------

describe('fishDawn', () => {
  it('exports the spec constants', () => {
    expect(FISH_CAP).toBe(12);
    expect(FISH_REGEN_PER_DAY).toBe(1);
  });

  it('regenerates only stocked cells by FISH_REGEN_PER_DAY, caps at FISH_CAP, leaves unstocked cells out and bumps revision only when something changed', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    // 三格水：a、b、c。只有 a、b 和两个随意键入表；c 未捕过。
    const sim = makeSim(
      [p],
      [household],
      makeWorld([
        [HOME_X, HOME_Z],
        [HOME_X + 1, HOME_Z],
        [HOME_X + 2, HOME_Z]
      ])
    );
    const state = sim.civ.livelihood;
    const a = String(HOME);
    const b = String(HOME + 1);
    const c = String(HOME + 2);
    state.fishStock = { [a]: 5, [b]: 11.5, '3': 12, '4': 0.25 };
    sim.revision = 0;

    fishDawn(sim);
    // a: 5→6；b: 11.5+1=12.5→封顶 12；'3' 已封顶不变；'4': 0.25→1.25。
    expect(state.fishStock).toEqual({ [a]: 6, [b]: 12, '3': 12, '4': 1.25 });
    expect(sim.revision).toBe(1);
    // 未入表的水格 c 不被回补、不入表。
    expect(state.fishStock[c]).toBeUndefined();
    expect(Object.keys(state.fishStock).sort()).toEqual(['3', '4', a, b].sort());

    fishDawn(sim);
    expect(state.fishStock).toEqual({ [a]: 7, [b]: 12, '3': 12, '4': 2.25 });
    expect(sim.revision).toBe(2);

    // 全部封顶：无改动 → 不多写 revision。
    state.fishStock = { '3': 12 };
    sim.revision = 0;
    fishDawn(sim);
    expect(state.fishStock).toEqual({ '3': 12 });
    expect(sim.revision).toBe(0);

    // 空表：不新增任何键，不动 revision。
    state.fishStock = {};
    fishDawn(sim);
    expect(state.fishStock).toEqual({});
    expect(sim.revision).toBe(0);
  });

  it('tolerates a legacy livelihood state without fishStock (initialises {}, adds nothing, no revision)', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    const state = sim.civ.livelihood;
    delete (state as Partial<LivelihoodState>).fishStock;
    sim.revision = 0;

    fishDawn(sim);
    expect(state.fishStock).toEqual({});
    expect(sim.revision).toBe(0);
  });

  it('restores a fished cell day by day while never stocking a water cell that was never fished', () => {
    const p = adultFisher('P1');
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z], [HOME_X + 2, HOME_Z]]));
    giveJob(sim, p, 'fisher');
    const state = sim.civ.livelihood;

    stubRng(sim, { d20: 15, yield: 1 }); // 徒手 2 条 → 12-2=10
    expect(fishHour(sim, p, T)).toBe(true);
    expect(state.fishStock[String(HOME)]).toBe(10);
    fishDawn(sim);
    expect(state.fishStock[String(HOME)]).toBe(11);
    fishDawn(sim);
    expect(state.fishStock[String(HOME)]).toBe(12);
    fishDawn(sim);
    expect(state.fishStock[String(HOME)]).toBe(12);
    // 另一格水从没捕过：始终不入表。
    expect(state.fishStock[String(HOME + 2)]).toBeUndefined();
    expect(Object.keys(state.fishStock)).toEqual([String(HOME)]);
  });
});

// ---------------------------------------------------------------------------
// normalize 兼容
// ---------------------------------------------------------------------------

describe('fishStock persistence', () => {
  it('createLivelihoodState gives {} and normalizeLivelihoodState keeps valid fishStock, dropping old/dirty values', () => {
    expect(createLivelihoodState().fishStock).toEqual({});

    const fresh = createLivelihoodState();
    fresh.fishStock[String(HOME)] = 4.5;
    fresh.fishStock['3'] = 0;
    const restored = normalizeLivelihoodState(JSON.parse(JSON.stringify(fresh)));
    expect(restored.fishStock).toEqual({ [String(HOME)]: 4.5, '3': 0 });

    // 旧档完全没有 fishStock → {}。
    const old = normalizeLivelihoodState({
      version: 1,
      seq: 0,
      ledgerSeq: 0,
      occupations: {},
      tools: {},
      pelts: {},
      ledger: []
    });
    expect(old.fishStock).toEqual({});

    // 脏值（负数 / 非数字 / null / NaN）被丢掉，合法值保留。
    const dirty = normalizeLivelihoodState({
      fishStock: { '1': -1, '2': 'x', '3': 4, '4': null, '5': Number.NaN, '6': 7.25 }
    });
    expect(dirty.fishStock).toEqual({ '3': 4, '6': 7.25 });
  });
});

// ---------------------------------------------------------------------------
// 真 RandomSource 集成：不 stub，逐 tick 对照 resolveCheck / rng.die 的确定性结果
// ---------------------------------------------------------------------------

describe('fishHour: real RandomSource integration', () => {
  it('matches resolveCheck and rng.die tick by tick over a day with a real RandomSource', () => {
    const rng = new RandomSource(20261227);
    const p = adultFisher('P1', { name: '阿渔' });
    p.attr[DEX_INDEX] = 18; // 敏捷 +4
    p.skills.F03 = { grade: 100, xp: 0 }; // 技艺 +10；grade 已封顶，不再升级
    const household = makeHousehold('H1', ['P1']);
    const sim = makeSim([p], [household], makeWorld([[HOME_X, HOME_Z]]));
    sim.rng = rng; // 真随机源
    giveJob(sim, p, 'fisher');
    const state = sim.civ.livelihood;

    let stock = FISH_CAP;
    let food = 0;
    let catches = 0;
    let failures = 0;
    let rev = 0;
    let xp = 0;
    for (let i = 0; i < 30; i++) {
      const tick = 7000 + i;
      if (stock < 1 || food >= 18) {
        // 没鱼或鱼篓满：不试、不取骰、不动 revision。
        expect(fishHour(sim, p, tick)).toBe(false);
        expect(sim.revision).toBe(rev);
        continue;
      }
      const res = resolveCheck(rng, {
        tick,
        actorId: p.id,
        actionId: 'ACT-FISH',
        attribute: 18,
        skillGrade: 100,
        contextMod: 0,
        dc: 11
      });
      expect(fishHour(sim, p, tick)).toBe(true);
      rev += 1;
      expect(sim.revision).toBe(rev);
      if (res.success) {
        let take = 1 + rng.die('yield', tick, p.id, 'ACT-FISH', 0, 0, 'quantity', 2);
        if (res.grade === 'critical_success') take += 1;
        take = Math.min(take, Math.floor(stock), 18 - food);
        expect(take).toBeGreaterThan(0);
        food += take;
        xp += take;
        stock = Math.round((stock - take) * 100) / 100;
        catches += 1;
        expect(state.ledger).toHaveLength(catches);
        expect(state.ledger[catches - 1]).toMatchObject({ tick, kind: 'fish' });
        expect(state.ledger[catches - 1].note).toBe(`阿渔 徒手捕到 ${take} 条鱼`);
      } else {
        failures += 1;
        xp += 1;
        expect(state.ledger).toHaveLength(catches);
      }
      expect(p.carryingFood).toBe(food);
      expect(state.fishStock[String(HOME)] ?? FISH_CAP).toBe(stock);
      expect(p.skills.F03).toEqual({ grade: 100, xp });
    }

    // 30 个时隙里确实有捕到鱼，鱼量一路对得上，鱼量耗尽后不再尝试。
    expect(catches).toBeGreaterThan(0);
    expect(catches + failures).toBeGreaterThan(0);
    expect(stock).toBeLessThan(FISH_CAP);
    expect(Object.keys(state.fishStock)).toEqual(catches > 0 ? [String(HOME)] : []);
    expect(p.carryingFood).toBe(food);
  });
});
