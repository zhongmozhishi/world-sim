import { describe, expect, it } from 'vitest';
import { formatTick, TICKS_PER_YEAR } from '../src/core/calendar.js';
import type { CivicHousehold } from '../src/core/civ.js';
import type { LifecycleState, Person, Relation } from '../src/core/contracts.js';
import { areCloseKin } from '../src/core/kin.js';
import {
  CHILDBEARING_MAX_AGE,
  CHILDBEARING_MIN_AGE,
  CONCEPTION_CHANCE,
  CONCEPTION_INTERVAL_DAYS,
  GESTATION_DAYS,
  GESTATION_TICKS,
  MARRIAGE_CHECK_INTERVAL_DAYS,
  MARRIAGE_MAX_AGE,
  MARRIAGE_MAX_AGE_GAP,
  MARRIAGE_MIN_AGE,
  attemptConceptions,
  deliverDueBirths,
  formPartnerships,
  isConceptionCheckTick,
  isMarriageCheckTick,
  type LifecycleContext
} from '../src/core/lifecycle.js';
import { drawGivenName } from '../src/core/naming.js';
import { RandomSource } from '../src/core/rng.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const YEAR = TICKS_PER_YEAR;
const DAY = 24;
const MARRIAGE_TICK = 168; // 7 天
const CONCEPTION_TICK = 720; // 30 天
const BIRTH_TICK = 7000; // 不是 24 的倍数，证明生产不由 tick%24 自行把关

/** 全字段的 Person 工厂；随机测试中 id 决定 rng 的 actorId，名字不影响随机结果。 */
function makePerson(overrides: Partial<Person> & Pick<Person, 'id' | 'sex' | 'birthTick'>): Person {
  const { id, sex, birthTick, ...rest } = overrides;
  return {
    id,
    name: id,
    givenName: id,
    sex,
    birthTick,
    x: 30,
    z: 30,
    attr: Array.from({ length: 24 }, (_, i) => 5 + (i % 10)),
    emotion: Array.from({ length: 12 }, (_, i) => 1000 + i * 200),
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
    settledTick: null,
    homeCell: null,
    settlementId: 'ST1',
    householdId: null,
    bondId: null,
    targetCell: null,
    lastSettleAttemptTick: -9999,
    history: [],
    ...rest
  };
}

/** 在 tick 时刻恰好为 age 周岁的成年人。 */
function makeAdult(
  id: string,
  sex: Person['sex'],
  age: number,
  tick: number,
  overrides: Partial<Person> = {}
): Person {
  return makePerson({ id, sex, birthTick: tick - age * YEAR, ...overrides });
}

function makeCtx(
  people: Person[],
  options: {
    seed?: number;
    tick?: number;
    state?: Partial<LifecycleState>;
    households?: CivicHousehold[];
    worldSize?: number;
  } = {}
): LifecycleContext {
  return {
    people,
    byId: new Map(people.map((p) => [p.id, p])),
    households: options.households ?? [],
    rng: new RandomSource(options.seed ?? 1),
    tick: options.tick ?? MARRIAGE_TICK,
    state: { nextPersonNumber: 1, marriages: 0, births: 0, ...(options.state ?? {}) },
    worldSize: options.worldSize ?? 64
  };
}

function makeHousehold(id: string, memberIds: string[]): CivicHousehold {
  return {
    id,
    settlementId: 'ST9',
    headId: memberIds[0] ?? 'M',
    memberIds,
    granary: 0,
    foundedTick: 0,
    fieldIds: []
  };
}

function partnerRelation(otherId: string, intensity = 70, sinceTick = MARRIAGE_TICK): Relation {
  return { otherId, kind: 'partner', intensity, sinceTick };
}

function linkPartners(a: Person, b: Person, sinceTick = MARRIAGE_TICK): void {
  a.relations.push(partnerRelation(b.id, 70, sinceTick));
  b.relations.push(partnerRelation(a.id, 70, sinceTick));
}

/** 深拷贝，用来做“调用前后除指定字段外完全没变”的断言。 */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function defaultPregnancy(tick: number, otherParentId = 'F') {
  return { conceivedTick: tick - GESTATION_TICKS, dueTick: tick - 1, otherParentId };
}

interface BirthFixtureOptions {
  seed?: number;
  tick?: number;
  motherOverrides?: Partial<Person>;
  fatherOverrides?: Partial<Person>;
  includeFather?: boolean;
  extraPeople?: Person[];
  households?: CivicHousehold[];
  state?: Partial<LifecycleState>;
  otherParentId?: string;
  worldSize?: number;
}

interface BirthFixture {
  ctx: LifecycleContext;
  mother: Person;
  father: Person;
  household: CivicHousehold;
  tick: number;
}

/**
 * 默认生产夹具（tick 7000, seed 1）：
 * 母亲 M（阿禾，20 岁，已定居、有家户 H1）怀父亲 F（阿石，22 岁）的孩子，预产期已到。
 * 属性/情绪配对为 4/16、17/5 与 1000/9000、9000/1000，便于检查遗传均值。
 */
function makeBirthFixture(options: BirthFixtureOptions = {}): BirthFixture {
  const tick = options.tick ?? BIRTH_TICK;
  const household = makeHousehold('H1', ['M']);
  const mother = makeAdult('M', 'f', 20, tick, {
    name: '阿禾',
    givenName: '阿禾',
    x: 30,
    z: 30,
    attr: Array.from({ length: 24 }, (_, i) => (i < 12 ? 4 : 17)),
    emotion: Array.from({ length: 12 }, (_, i) => (i < 6 ? 1000 : 9000)),
    settledTick: 100,
    homeCell: 123,
    settlementId: 'ST9',
    householdId: 'H1',
    pregnancy: defaultPregnancy(tick, options.otherParentId ?? 'F'),
    ...options.motherOverrides
  });
  const father = makeAdult('F', 'm', 22, tick, {
    name: '阿石',
    givenName: '阿石',
    attr: Array.from({ length: 24 }, (_, i) => (i < 12 ? 16 : 5)),
    emotion: Array.from({ length: 12 }, (_, i) => (i < 6 ? 9000 : 1000)),
    ...options.fatherOverrides
  });
  const people: Person[] = [mother];
  if (options.includeFather !== false) people.push(father);
  if (options.extraPeople) people.push(...options.extraPeople);
  const households = options.households ?? [household];
  const ctx = makeCtx(people, {
    seed: options.seed ?? 1,
    tick,
    state: { nextPersonNumber: 3, ...(options.state ?? {}) },
    households,
    worldSize: options.worldSize ?? 64
  });
  return { ctx, mother, father, household, tick };
}

// ---------------------------------------------------------------------------
// 常量与检查日
// ---------------------------------------------------------------------------

describe('lifecycle constants and check-day gates', () => {
  it('导出约定常量，妊娠期与 24 tick/天 的换算一致', () => {
    expect(MARRIAGE_CHECK_INTERVAL_DAYS).toBe(7);
    expect(MARRIAGE_MIN_AGE).toBe(16);
    expect(MARRIAGE_MAX_AGE).toBe(60);
    expect(MARRIAGE_MAX_AGE_GAP).toBe(13);
    expect(CONCEPTION_INTERVAL_DAYS).toBe(30);
    expect(CONCEPTION_CHANCE).toBe(0.16);
    expect(GESTATION_DAYS).toBe(270);
    expect(GESTATION_TICKS).toBe(6480);
    expect(GESTATION_TICKS).toBe(GESTATION_DAYS * 24);
    expect(CHILDBEARING_MIN_AGE).toBe(16);
    expect(CHILDBEARING_MAX_AGE).toBe(45);
  });

  it('isMarriageCheckTick：仅 tick>0 且为 168（24*7）的整数倍', () => {
    for (const tick of [168, 336, 24 * 7 * 10, 24 * 7 * 53]) {
      expect(isMarriageCheckTick(tick), `tick=${tick}`).toBe(true);
    }
    for (const tick of [0, 1, 24, 167, 169, 719, 720, -168]) {
      expect(isMarriageCheckTick(tick), `tick=${tick}`).toBe(false);
    }
  });

  it('isConceptionCheckTick：仅 tick>0 且为 720（24*30）的整数倍', () => {
    for (const tick of [720, 1440, 24 * 30 * 10, 6480, 24 * 30 * 30]) {
      expect(isConceptionCheckTick(tick), `tick=${tick}`).toBe(true);
    }
    for (const tick of [0, 1, 24, 168, 360, 719, 721, 1439, -720]) {
      expect(isConceptionCheckTick(tick), `tick=${tick}`).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// 婚配
// ---------------------------------------------------------------------------

describe('formPartnerships', () => {
  it('非检查日直接返回 []，不写关系、史册或婚配计数', () => {
    const a = makeAdult('A', 'f', 20, 167, { name: '阿禾' });
    const b = makeAdult('B', 'm', 22, 167, { name: '阿石' });
    const ctx = makeCtx([a, b], { seed: 1, tick: 167, state: { marriages: 2 } });
    const before = copy({ a, b, state: ctx.state });
    expect(isMarriageCheckTick(167)).toBe(false);
    expect(formPartnerships(ctx)).toEqual([]);
    expect(a.relations).toEqual([]);
    expect(b.relations).toEqual([]);
    expect(a.history).toEqual([]);
    expect(b.history).toEqual([]);
    expect(ctx.state).toEqual({ nextPersonNumber: 1, marriages: 2, births: 0 });
    expect(copy({ a, b, state: ctx.state })).toEqual(before);
  });

  it('合格异性同聚落配成：双向 partner 关系（含 sinceTick）、双方史册、marriages+1；同 tick 重调不重复', () => {
    const a = makeAdult('A', 'f', 20, MARRIAGE_TICK, { name: '阿禾' });
    const b = makeAdult('B', 'm', 22, MARRIAGE_TICK, { name: '阿石' });
    const ctx = makeCtx([a, b], { seed: 1, tick: MARRIAGE_TICK, state: { nextPersonNumber: 5, marriages: 2 } });
    const rng = new RandomSource(1);
    expect(rng.unit('mate', MARRIAGE_TICK, 'A', 'seek', 0, 0, 'wish')).toBeLessThanOrEqual(0.16);
    expect(rng.unit('mate', MARRIAGE_TICK, 'A', 'seek', 2, 0, 'accept')).toBeGreaterThan(0.38);

    expect(formPartnerships(ctx)).toEqual([{ aId: 'A', bId: 'B', intensity: 66 }]);
    expect(a.relations).toEqual([{ otherId: 'B', kind: 'partner', intensity: 66, sinceTick: MARRIAGE_TICK }]);
    expect(b.relations).toEqual([{ otherId: 'A', kind: 'partner', intensity: 66, sinceTick: MARRIAGE_TICK }]);
    const text = '阿禾（A）与阿石（B）结为伴侣，开始共同生活。';
    expect(a.history).toEqual([{ tick: MARRIAGE_TICK, kind: 'partnership', text }]);
    expect(b.history).toEqual([{ tick: MARRIAGE_TICK, kind: 'partnership', text }]);
    expect(ctx.state).toEqual({ nextPersonNumber: 5, marriages: 3, births: 0 });

    // 同一 tick 再调：双方已有活伴侣，不会重复配对/重复 push。
    expect(formPartnerships(ctx)).toEqual([]);
    expect(a.relations).toHaveLength(1);
    expect(b.relations).toHaveLength(1);
    expect(a.history).toHaveLength(1);
    expect(b.history).toHaveLength(1);
    expect(ctx.state.marriages).toBe(3);
  });

  it('意愿门槛：wish > 0.16 放弃（seed 2）', () => {
    const a = makeAdult('A', 'f', 20, MARRIAGE_TICK);
    const b = makeAdult('B', 'm', 22, MARRIAGE_TICK);
    const ctx = makeCtx([a, b], { seed: 2, tick: MARRIAGE_TICK });
    expect(new RandomSource(2).unit('mate', MARRIAGE_TICK, 'A', 'seek', 0, 0, 'wish')).toBeGreaterThan(0.16);
    expect(formPartnerships(ctx)).toEqual([]);
    expect(a.relations).toEqual([]);
    expect(b.relations).toEqual([]);
    expect(a.history).toEqual([]);
    expect(b.history).toEqual([]);
    expect(ctx.state.marriages).toBe(0);
  });

  it('同意门槛：accept <= 0.38 跳过，双方都不被配走、不留记录（seed 12）', () => {
    const a = makeAdult('A', 'f', 20, MARRIAGE_TICK);
    const b = makeAdult('B', 'm', 22, MARRIAGE_TICK);
    const ctx = makeCtx([a, b], { seed: 12, tick: MARRIAGE_TICK });
    const rng = new RandomSource(12);
    expect(rng.unit('mate', MARRIAGE_TICK, 'A', 'seek', 0, 0, 'wish')).toBeLessThanOrEqual(0.16);
    expect(rng.unit('mate', MARRIAGE_TICK, 'A', 'seek', 2, 0, 'accept')).toBeLessThanOrEqual(0.38);
    expect(formPartnerships(ctx)).toEqual([]);
    expect(a.relations).toEqual([]);
    expect(b.relations).toEqual([]);
    expect(a.history).toEqual([]);
    expect(b.history).toEqual([]);
    expect(ctx.state.marriages).toBe(0);
  });

  it('候选池按 people 数组顺序：同一 seed 下顺序不同会选到不同的人', () => {
    // seed 1、A 的 pick 为池内下标 1。
    expect(new RandomSource(1).die('mate', MARRIAGE_TICK, 'A', 'seek', 1, 0, 'pick', 2)).toBe(1);

    const first = makeCtx(
      [
        makeAdult('A', 'f', 20, MARRIAGE_TICK),
        makeAdult('B', 'm', 22, MARRIAGE_TICK),
        makeAdult('C', 'm', 24, MARRIAGE_TICK)
      ],
      { seed: 1, tick: MARRIAGE_TICK }
    );
    // 池 [B, C] → 下标 1 = C。
    expect(formPartnerships(first)).toEqual([{ aId: 'A', bId: 'C', intensity: 66 }]);

    const second = makeCtx(
      [
        makeAdult('A', 'f', 20, MARRIAGE_TICK),
        makeAdult('C', 'm', 24, MARRIAGE_TICK),
        makeAdult('B', 'm', 22, MARRIAGE_TICK)
      ],
      { seed: 1, tick: MARRIAGE_TICK }
    );
    // 池 [C, B] → 下标 1 = B。
    expect(formPartnerships(second)).toEqual([{ aId: 'A', bId: 'B', intensity: 66 }]);
  });

  it('engaged：同一轮新配成者既不再主动、也不会被后来者选中（seed 13）', () => {
    const a = makeAdult('A', 'f', 20, MARRIAGE_TICK, { name: '阿禾' });
    const b = makeAdult('B', 'm', 22, MARRIAGE_TICK, { name: '阿石' });
    const c = makeAdult('C', 'f', 24, MARRIAGE_TICK, { name: '阿水' });
    const ctx = makeCtx([a, b, c], { seed: 13, tick: MARRIAGE_TICK });
    // C 若仍有机会，意愿与接受都过线；只有 B 是 C 的合格候选。
    const rng = new RandomSource(13);
    expect(rng.unit('mate', MARRIAGE_TICK, 'C', 'seek', 0, 0, 'wish')).toBeLessThanOrEqual(0.16);
    expect(rng.unit('mate', MARRIAGE_TICK, 'C', 'seek', 2, 0, 'accept')).toBeGreaterThan(0.38);

    expect(formPartnerships(ctx)).toEqual([{ aId: 'A', bId: 'B', intensity: 60 }]);
    expect(a.relations).toEqual([{ otherId: 'B', kind: 'partner', intensity: 60, sinceTick: MARRIAGE_TICK }]);
    expect(b.relations).toEqual([{ otherId: 'A', kind: 'partner', intensity: 60, sinceTick: MARRIAGE_TICK }]);
    expect(c.relations).toEqual([]);
    expect(c.history).toEqual([]);
    expect(a.history).toHaveLength(1);
    expect(b.history).toHaveLength(1);
    expect(ctx.state.marriages).toBe(1);
  });

  it('主动方可以是男性：B 先发起时返回 aId=B，且同轮 A 不再反向重复配对（seed 14）', () => {
    const a = makeAdult('A', 'f', 20, MARRIAGE_TICK, { name: '阿禾' });
    const b = makeAdult('B', 'm', 22, MARRIAGE_TICK, { name: '阿石' });
    const ctx = makeCtx([a, b], { seed: 14, tick: MARRIAGE_TICK });
    expect(new RandomSource(14).unit('mate', MARRIAGE_TICK, 'A', 'seek', 0, 0, 'wish')).toBeGreaterThan(0.16);
    expect(formPartnerships(ctx)).toEqual([{ aId: 'B', bId: 'A', intensity: 76 }]);
    expect(a.relations).toEqual([{ otherId: 'B', kind: 'partner', intensity: 76, sinceTick: MARRIAGE_TICK }]);
    expect(b.relations).toEqual([{ otherId: 'A', kind: 'partner', intensity: 76, sinceTick: MARRIAGE_TICK }]);
    const text = '阿石（B）与阿禾（A）结为伴侣，开始共同生活。';
    expect(a.history).toEqual([{ tick: MARRIAGE_TICK, kind: 'partnership', text }]);
    expect(b.history).toEqual([{ tick: MARRIAGE_TICK, kind: 'partnership', text }]);
    expect(ctx.state.marriages).toBe(1);
  });

  it('同一轮可以配成多对，各人只属于一对、状态只加一次（seed 24）', () => {
    const people = [
      makeAdult('A', 'f', 20, MARRIAGE_TICK),
      makeAdult('B', 'm', 22, MARRIAGE_TICK),
      makeAdult('C', 'f', 24, MARRIAGE_TICK),
      makeAdult('D', 'm', 21, MARRIAGE_TICK)
    ];
    const ctx = makeCtx(people, { seed: 24, tick: MARRIAGE_TICK });
    expect(formPartnerships(ctx)).toEqual([
      { aId: 'A', bId: 'B', intensity: 68 },
      { aId: 'C', bId: 'D', intensity: 67 }
    ]);
    expect(ctx.state.marriages).toBe(2);
    const expected = [
      ['A', 'B', 68],
      ['B', 'A', 68],
      ['C', 'D', 67],
      ['D', 'C', 67]
    ] as const;
    for (const [id, otherId, intensity] of expected) {
      const person = ctx.byId.get(id);
      expect(person, id).toBeDefined();
      expect(person!.relations).toEqual([{ otherId, kind: 'partner', intensity, sinceTick: MARRIAGE_TICK }]);
      expect(person!.history).toHaveLength(1);
      expect(person!.history[0]!.kind).toBe('partnership');
    }
  });

  it('婚配年龄边界：16/60 可配，15/61 不可；年龄差 13 可、14 不可；对方资格同样生效', () => {
    const cases: Array<{ label: string; aAge: number; bAge: number; seed: number; record: { aId: string; bId: string; intensity: number } | null }> = [
      { label: 'A=16, B=29（差 13，B 主动）', aAge: 16, bAge: 29, seed: 14, record: { aId: 'B', bId: 'A', intensity: 76 } },
      { label: 'A=60, B=47（差 13，B 主动）', aAge: 60, bAge: 47, seed: 14, record: { aId: 'B', bId: 'A', intensity: 76 } },
      { label: 'A=20, B=33（差 13，B 主动）', aAge: 20, bAge: 33, seed: 14, record: { aId: 'B', bId: 'A', intensity: 76 } },
      { label: 'A=20, B=34（差 14，B 主动）', aAge: 20, bAge: 34, seed: 14, record: null },
      { label: 'A=15（未成年，B 主动）', aAge: 15, bAge: 22, seed: 14, record: null },
      { label: 'A=61（超龄，B 主动）', aAge: 61, bAge: 50, seed: 14, record: null },
      { label: 'B=15（对方未成年，A 主动）', aAge: 20, bAge: 15, seed: 1, record: null },
      { label: 'B=61（对方超龄但差距仅 6，A 主动）', aAge: 55, bAge: 61, seed: 1, record: null },
      { label: 'A=20, B=33（A 主动）', aAge: 20, bAge: 33, seed: 1, record: { aId: 'A', bId: 'B', intensity: 66 } }
    ];
    for (const c of cases) {
      const ctx = makeCtx(
        [makeAdult('A', 'f', c.aAge, MARRIAGE_TICK), makeAdult('B', 'm', c.bAge, MARRIAGE_TICK)],
        { seed: c.seed, tick: MARRIAGE_TICK }
      );
      expect(formPartnerships(ctx), c.label).toEqual(c.record ? [c.record] : []);
    }
  });

  it('同性不配：女女、男男都不产生关系与史册', () => {
    for (const [s1, s2] of [
      ['f', 'f'],
      ['m', 'm']
    ] as const) {
      const a = makeAdult('A', s1, 20, MARRIAGE_TICK);
      const b = makeAdult('B', s2, 22, MARRIAGE_TICK);
      const ctx = makeCtx([a, b], { seed: 1, tick: MARRIAGE_TICK });
      expect(formPartnerships(ctx), `${s1}/${s2}`).toEqual([]);
      expect(a.relations).toEqual([]);
      expect(b.relations).toEqual([]);
      expect(ctx.state.marriages).toBe(0);
    }
  });

  it('不同聚落或 settlementId 为 null 不配', () => {
    const cases: Array<{ label: string; a: Partial<Person>; b: Partial<Person> }> = [
      { label: 'B 在另一聚落', a: {}, b: { settlementId: 'ST2' } },
      { label: 'A 在另一聚落', a: { settlementId: 'ST2' }, b: {} },
      { label: 'A 无聚落', a: { settlementId: null }, b: {} },
      { label: 'B 无聚落', a: {}, b: { settlementId: null } }
    ];
    for (const c of cases) {
      const a = makeAdult('A', 'f', 20, MARRIAGE_TICK, c.a);
      const b = makeAdult('B', 'm', 22, MARRIAGE_TICK, c.b);
      const ctx = makeCtx([a, b], { seed: 1, tick: MARRIAGE_TICK });
      expect(formPartnerships(ctx), c.label).toEqual([]);
      expect(a.relations, c.label).toEqual([]);
      expect(b.relations, c.label).toEqual([]);
    }
  });

  it('近亲不配：同母兄弟姐妹不配', () => {
    const mother = makeAdult('X', 'f', 45, MARRIAGE_TICK, {
      name: '阿母',
      relations: [
        { otherId: 'A', kind: 'child', intensity: 80 },
        { otherId: 'B', kind: 'child', intensity: 80 }
      ]
    });
    const a = makeAdult('A', 'f', 20, MARRIAGE_TICK, {
      relations: [{ otherId: 'X', kind: 'mother', intensity: 80 }]
    });
    const b = makeAdult('B', 'm', 22, MARRIAGE_TICK, {
      relations: [{ otherId: 'X', kind: 'mother', intensity: 80 }]
    });
    const ctx = makeCtx([a, b, mother], { seed: 1, tick: MARRIAGE_TICK });
    expect(areCloseKin(a, b, ctx.byId)).toBe(true);
    expect(formPartnerships(ctx)).toEqual([]);
    expect(a.relations.filter((r) => r.kind === 'partner')).toEqual([]);
    expect(b.relations.filter((r) => r.kind === 'partner')).toEqual([]);
    expect(ctx.state.marriages).toBe(0);
  });

  it('近亲不配：父母子女不配（年龄差本身合格也不配）', () => {
    const parent = makeAdult('A', 'f', 30, MARRIAGE_TICK, {
      relations: [{ otherId: 'B', kind: 'child', intensity: 85 }]
    });
    const child = makeAdult('B', 'm', 20, MARRIAGE_TICK, {
      relations: [{ otherId: 'A', kind: 'mother', intensity: 85 }]
    });
    const ctx = makeCtx([parent, child], { seed: 1, tick: MARRIAGE_TICK });
    expect(areCloseKin(parent, child, ctx.byId)).toBe(true);
    expect(formPartnerships(ctx)).toEqual([]);
    expect(parent.relations.filter((r) => r.kind === 'partner')).toEqual([]);
    expect(child.relations.filter((r) => r.kind === 'partner')).toEqual([]);
  });

  it('已有活着伴侣者不参与：既不能主动，也不能被选走', () => {
    // 子场景 1：B 有活着伴侣 W（W 在另一聚落，不在 A 的候选池里），A 主动。
    {
      const a = makeAdult('A', 'f', 20, MARRIAGE_TICK);
      const b = makeAdult('B', 'm', 22, MARRIAGE_TICK, {
        relations: [partnerRelation('W', 55)]
      });
      const w = makeAdult('W', 'f', 32, MARRIAGE_TICK, {
        settlementId: 'ST_OTHER',
        relations: [partnerRelation('B', 55)]
      });
      const ctx = makeCtx([a, b, w], { seed: 1, tick: MARRIAGE_TICK });
      expect(formPartnerships(ctx)).toEqual([]);
      expect(a.relations).toEqual([]);
      expect(b.relations).toEqual([partnerRelation('W', 55)]);
      expect(w.relations).toEqual([partnerRelation('B', 55)]);
    }
    // 子场景 2：A 有活着伴侣 Z（Z 在 people 里），B 主动（seed 14）。
    {
      const a = makeAdult('A', 'f', 20, MARRIAGE_TICK, { relations: [partnerRelation('Z', 60)] });
      const b = makeAdult('B', 'm', 22, MARRIAGE_TICK);
      const z = makeAdult('Z', 'm', 25, MARRIAGE_TICK, { relations: [partnerRelation('A', 60)] });
      const ctx = makeCtx([a, b, z], { seed: 14, tick: MARRIAGE_TICK });
      expect(new RandomSource(14).unit('mate', MARRIAGE_TICK, 'B', 'seek', 0, 0, 'wish')).toBeLessThanOrEqual(0.16);
      expect(formPartnerships(ctx)).toEqual([]);
      expect(a.relations).toEqual([partnerRelation('Z', 60)]);
      expect(b.relations).toEqual([]);
      expect(z.relations).toEqual([partnerRelation('A', 60)]);
    }
  });

  it('丧偶可再配：已故 partner 不算活着伴侣，旧关系保留、新关系追加', () => {
    const a = makeAdult('A', 'f', 20, MARRIAGE_TICK, {
      relations: [{ otherId: 'D1', kind: 'partner', intensity: 50 }]
    });
    const b = makeAdult('B', 'm', 22, MARRIAGE_TICK, {
      relations: [{ otherId: 'D2', kind: 'partner', intensity: 45 }]
    });
    const d1 = makeAdult('D1', 'm', 48, MARRIAGE_TICK, { alive: false, deathTick: 100 });
    const d2 = makeAdult('D2', 'f', 47, MARRIAGE_TICK, { alive: false, deathTick: 90 });
    const ctx = makeCtx([a, b, d1, d2], { seed: 1, tick: MARRIAGE_TICK });
    expect(formPartnerships(ctx)).toEqual([{ aId: 'A', bId: 'B', intensity: 66 }]);
    expect(a.relations).toEqual([
      { otherId: 'D1', kind: 'partner', intensity: 50 },
      { otherId: 'B', kind: 'partner', intensity: 66, sinceTick: MARRIAGE_TICK }
    ]);
    expect(b.relations).toEqual([
      { otherId: 'D2', kind: 'partner', intensity: 45 },
      { otherId: 'A', kind: 'partner', intensity: 66, sinceTick: MARRIAGE_TICK }
    ]);
    expect(ctx.state.marriages).toBe(1);
  });

  it('旧 partner 的 id 已不在 byId 时也不算活着伴侣，可以再配', () => {
    const a = makeAdult('A', 'f', 20, MARRIAGE_TICK, {
      relations: [{ otherId: 'GHOST_A', kind: 'partner', intensity: 50 }]
    });
    const b = makeAdult('B', 'm', 22, MARRIAGE_TICK, {
      relations: [{ otherId: 'GHOST_B', kind: 'partner', intensity: 50 }]
    });
    const ctx = makeCtx([a, b], { seed: 1, tick: MARRIAGE_TICK });
    expect(formPartnerships(ctx)).toEqual([{ aId: 'A', bId: 'B', intensity: 66 }]);
    expect(a.relations).toHaveLength(2);
    expect(b.relations).toHaveLength(2);
    expect(a.relations[0]).toEqual({ otherId: 'GHOST_A', kind: 'partner', intensity: 50 });
    expect(b.relations[0]).toEqual({ otherId: 'GHOST_B', kind: 'partner', intensity: 50 });
  });
});

// ---------------------------------------------------------------------------
// 受孕
// ---------------------------------------------------------------------------

describe('attemptConceptions', () => {
  it('非检查日直接返回 []，不写 pregnancy、史册或计数', () => {
    const tick = CONCEPTION_TICK - 1; // 719
    const f = makeAdult('F', 'f', 20, tick, { name: '阿禾', givenName: '阿禾' });
    const m = makeAdult('M', 'm', 22, tick, { name: '阿石', givenName: '阿石' });
    linkPartners(f, m);
    const ctx = makeCtx([f, m], { seed: 7, tick, state: { nextPersonNumber: 3 } });
    const before = copy({ f, m, state: ctx.state });
    expect(isConceptionCheckTick(tick)).toBe(false);
    expect(attemptConceptions(ctx)).toEqual([]);
    expect(f.pregnancy).toBeUndefined();
    expect(f.history).toEqual([]);
    expect(m.history).toEqual([]);
    expect(ctx.state).toEqual({ nextPersonNumber: 3, marriages: 0, births: 0 });
    expect(copy({ f, m, state: ctx.state })).toEqual(before);
  });

  it('合格女性命中（seed 7）：写 pregnancy 与带预产期的史册，其余字段与状态不变', () => {
    const tick = CONCEPTION_TICK;
    const f = makeAdult('F', 'f', 20, tick, { name: '阿禾', givenName: '阿禾' });
    const m = makeAdult('M', 'm', 22, tick, { name: '阿石', givenName: '阿石' });
    linkPartners(f, m);
    const ctx = makeCtx([f, m], { seed: 7, tick, state: { nextPersonNumber: 5, marriages: 2, births: 1 } });
    const rngProbe = new RandomSource(7);
    expect(rngProbe.unit('birth', tick, 'F', 'conceive', 0, 0, 'try')).toBeLessThan(CONCEPTION_CHANCE);

    const fBefore = copy(f) as Partial<Person>;
    delete fBefore.history;
    const mBefore = copy(m);
    const stateBefore = copy(ctx.state);
    expect(f.pregnancy ?? null).toBeNull();
    const records = attemptConceptions(ctx);

    expect(records).toEqual([{ motherId: 'F', otherParentId: 'M', dueTick: 7200 }]);
    expect(records[0]!.dueTick).toBe(tick + GESTATION_DAYS * DAY);
    expect(records[0]!.dueTick).toBe(tick + GESTATION_TICKS);
    expect(f.pregnancy).toEqual({ conceivedTick: tick, dueTick: 7200, otherParentId: 'M' });
    expect(ctx.state).toEqual(stateBefore);
    expect(ctx.state).toEqual({ nextPersonNumber: 5, marriages: 2, births: 1 });
    expect(m).toEqual(mBefore);

    // 除 pregnancy/history 外，母亲的所有数值原样保留。
    const fAfterRest = copy(f) as Partial<Person>;
    delete fAfterRest.pregnancy;
    delete fAfterRest.history;
    expect(fAfterRest).toEqual(fBefore);
    expect(f.history).toHaveLength(1);
    const when = formatTick(7200);
    const expectedText = `阿禾（F）怀有身孕，预产期为${when}（tick 7200），另一位亲本是阿石（M）。`;
    expect(f.history).toEqual([{ tick, kind: 'pregnancy', text: expectedText }]);
    expect(f.history[0]!.text).toContain(formatTick(7200));
    expect(f.history[0]!.text).toContain('tick 7200');
    expect(f.history[0]!.text).toContain('阿石（M）');
  });

  it('同一 tick 重复调用不重复：命中后第二次返回 []（每女每 tick 最多一次）', () => {
    const tick = CONCEPTION_TICK;
    const f = makeAdult('F', 'f', 20, tick, { name: '阿禾' });
    const m = makeAdult('M', 'm', 22, tick, { name: '阿石' });
    linkPartners(f, m);
    const ctx = makeCtx([f, m], { seed: 7, tick });
    expect(attemptConceptions(ctx)).toHaveLength(1);
    const pregnancy = copy(f.pregnancy);
    const history = copy(f.history);
    const state = copy(ctx.state);
    expect(attemptConceptions(ctx)).toEqual([]);
    expect(f.pregnancy).toEqual(pregnancy);
    expect(f.history).toEqual(history);
    expect(ctx.state).toEqual(state);
    expect(f.history).toHaveLength(1);
  });

  it('已有 pregnancy（无论 undefined/null 之外的记录）不重复判定，即使 RNG 会命中', () => {
    const tick = CONCEPTION_TICK;
    const f = makeAdult('F', 'f', 20, tick);
    const m = makeAdult('M', 'm', 22, tick);
    linkPartners(f, m);
    expect(new RandomSource(7).unit('birth', tick, 'F', 'conceive', 0, 0, 'try')).toBeLessThan(CONCEPTION_CHANCE);
    const existing = { conceivedTick: 0, dueTick: 9999, otherParentId: 'M' };
    f.pregnancy = { ...existing };
    const ctx = makeCtx([f, m], { seed: 7, tick });
    expect(attemptConceptions(ctx)).toEqual([]);
    expect(f.pregnancy).toEqual(existing);
    expect(f.history).toEqual([]);
    expect(ctx.state).toEqual({ nextPersonNumber: 1, marriages: 0, births: 0 });
  });

  it('pregnancy 为 null 也视为无妊娠，可正常命中', () => {
    const tick = CONCEPTION_TICK;
    const f = makeAdult('F', 'f', 20, tick, { pregnancy: null });
    const m = makeAdult('M', 'm', 22, tick);
    linkPartners(f, m);
    const ctx = makeCtx([f, m], { seed: 7, tick });
    expect(attemptConceptions(ctx)).toEqual([{ motherId: 'F', otherParentId: 'M', dueTick: 7200 }]);
    expect(f.pregnancy).toEqual({ conceivedTick: 720, dueTick: 7200, otherParentId: 'M' });
  });

  it('没有活着伴侣不判定：无关系、伴侣已故、伴侣 id 不在 byId', () => {
    const tick = CONCEPTION_TICK;
    const cases: Array<{ label: string; setup: (f: Person, m: Person) => void }> = [
      { label: '没有 partner 关系', setup: () => {} },
      {
        label: '伴侣已故',
        setup: (f, m) => {
          linkPartners(f, m);
          m.alive = false;
          m.deathTick = 700;
        }
      },
      {
        label: '伴侣 id 不在 byId',
        setup: (f) => {
          f.relations.push({ otherId: 'GHOST', kind: 'partner', intensity: 70, sinceTick: 168 });
        }
      }
    ];
    for (const c of cases) {
      const f = makeAdult('F', 'f', 20, tick);
      const m = makeAdult('M', 'm', 22, tick);
      c.setup(f, m);
      const ctx = makeCtx([f, m], { seed: 7, tick });
      expect(attemptConceptions(ctx), c.label).toEqual([]);
      expect(f.pregnancy ?? null, c.label).toBeNull();
      expect(f.history, c.label).toEqual([]);
    }
  });

  it('受孕年龄与性别/存活边界：16、45 岁可；15、46 岁、男性、已故不可', () => {
    const tick = CONCEPTION_TICK;
    const cases: Array<{ label: string; age?: number; sex?: Person['sex']; alive?: boolean; hit: boolean }> = [
      { label: '16 岁', age: 16, hit: true },
      { label: '45 岁', age: 45, hit: true },
      { label: '15 岁', age: 15, hit: false },
      { label: '46 岁', age: 46, hit: false },
      { label: '男性（有活伴侣）', sex: 'm', hit: false },
      { label: '已故女性', alive: false, hit: false }
    ];
    for (const c of cases) {
      const f = makeAdult('F', c.sex ?? 'f', c.age ?? 20, tick, { alive: c.alive ?? true });
      const m = makeAdult('M', 'm', 22, tick);
      linkPartners(f, m);
      const ctx = makeCtx([f, m], { seed: 7, tick });
      const records = attemptConceptions(ctx);
      expect(records, c.label).toHaveLength(c.hit ? 1 : 0);
      if (c.hit) {
        expect(records[0], c.label).toEqual({ motherId: 'F', otherParentId: 'M', dueTick: tick + GESTATION_TICKS });
        expect(f.pregnancy, c.label).toEqual({ conceivedTick: tick, dueTick: tick + GESTATION_TICKS, otherParentId: 'M' });
        expect(f.history, c.label).toHaveLength(1);
        expect(f.history[0]!.kind, c.label).toBe('pregnancy');
      } else {
        expect(f.pregnancy ?? null, c.label).toBeNull();
        expect(f.history, c.label).toEqual([]);
      }
    }
  });

  it('按 people 顺序判定多名女性：命中者各写各的，未命中者不受影响（seed 7, F 中 G 不中）', () => {
    const tick = CONCEPTION_TICK;
    const f = makeAdult('F', 'f', 20, tick, { name: '阿禾' });
    const g = makeAdult('G', 'f', 21, tick, { name: '阿水' });
    const m = makeAdult('M', 'm', 22, tick, { name: '阿石' });
    linkPartners(f, m);
    linkPartners(g, m);
    const ctx = makeCtx([f, g, m], { seed: 7, tick });
    expect(new RandomSource(7).unit('birth', tick, 'G', 'conceive', 0, 0, 'try')).toBeGreaterThanOrEqual(CONCEPTION_CHANCE);
    expect(attemptConceptions(ctx)).toEqual([{ motherId: 'F', otherParentId: 'M', dueTick: 7200 }]);
    expect(f.pregnancy).toBeDefined();
    expect(g.pregnancy ?? null).toBeNull();
    expect(g.history).toEqual([]);
    expect(m.history).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 生产
// ---------------------------------------------------------------------------

describe('deliverDueBirths', () => {
  it('到期生产：孩子 id/state 递增、清妊娠、追加 people 末尾并注册 byId（tick 7000 非 24 倍数仍生产）', () => {
    const { ctx, mother, father } = makeBirthFixture();
    expect(ctx.tick % DAY).not.toBe(0); // 调用方负责黎明；本函数不做 tick%24 判断
    const beforeCount = ctx.people.length;
    const records = deliverDueBirths(ctx);
    expect(records).toHaveLength(1);
    const record = records[0]!;
    const child = record.child;

    expect(record.motherId).toBe('M');
    expect(record.fatherId).toBe('F');
    expect(child.id).toBe('P000003');
    expect(ctx.state).toEqual({ nextPersonNumber: 4, marriages: 0, births: 1 });
    expect(mother.pregnancy).toBeNull();
    expect(ctx.people).toHaveLength(beforeCount + 1);
    expect(ctx.people[ctx.people.length - 1]).toBe(child);
    expect(ctx.byId.get('P000003')).toBe(child);
    expect(record.child).toBe(ctx.byId.get('P000003'));

    expect(child.birthTick).toBe(7000);
    expect(child.alive).toBe(true);
    expect(child.deathTick).toBeNull();
    expect(child.deathCause).toBeNull();
    expect(child.carryingFood).toBe(0);
    expect(child.bondId).toBeNull();
    expect(child.targetCell).toBeNull();
    expect(child.lastSettleAttemptTick).toBe(-9999);
    expect(child.skills).toEqual({});
    expect(child.emotionLastTick).toBe(7000);
    expect(child.pregnancy).toBeNull();
    expect('afflictions' in child).toBe(false);
    expect(child.history).toHaveLength(1);
  });

  it('孩子基础数值：位置围绕母亲 ±0.2、三项体征在约定区间；24 项属性与 12 项情绪继承父母并在范围内', () => {
    const { ctx, mother, father } = makeBirthFixture();
    const child = deliverDueBirths(ctx)[0]!.child;

    // 位置：母亲 (30,30)，seed 1 的确定性结果；且确实只在 ±0.2 抖动内。
    expect(Math.abs(child.x - mother.x)).toBeLessThanOrEqual(0.2);
    expect(Math.abs(child.z - mother.z)).toBeLessThanOrEqual(0.2);
    expect(child.x).toBeCloseTo(29.867179325809953, 12);
    expect(child.z).toBeCloseTo(29.90060027861398, 12);
    expect(child.x).toBeGreaterThanOrEqual(0.01);
    expect(child.x).toBeLessThanOrEqual(64 - 0.01);
    expect(child.z).toBeGreaterThanOrEqual(0.01);
    expect(child.z).toBeLessThanOrEqual(64 - 0.01);

    // 体征：satiety 82..90，thirst 84..92，health 92..98（确定性浮点值）。
    expect(child.satiety).toBeGreaterThanOrEqual(82);
    expect(child.satiety).toBeLessThanOrEqual(90);
    expect(child.thirst).toBeGreaterThanOrEqual(84);
    expect(child.thirst).toBeLessThanOrEqual(92);
    expect(child.health).toBeGreaterThanOrEqual(92);
    expect(child.health).toBeLessThanOrEqual(98);
    expect(child.satiety).toBeCloseTo(82.78168448388706, 12);
    expect(child.thirst).toBeCloseTo(88.58011893139486, 12);
    expect(child.health).toBeCloseTo(93.9220417532809, 12);

    // 24 项属性：父母平均 10（前 12 项）或 11（后 12 项），噪声 ±2 后四舍五入，clamp 3..18。
    expect(child.attr).toHaveLength(24);
    for (let i = 0; i < 24; i += 1) {
      const avg = (mother.attr[i]! + father.attr[i]!) / 2;
      expect(child.attr[i]!).toBeGreaterThanOrEqual(3);
      expect(child.attr[i]!).toBeLessThanOrEqual(18);
      expect(Math.abs(child.attr[i]! - avg), `attr[${i}]`).toBeLessThanOrEqual(2);
    }
    expect(child.attr[0]).toBe(11);
    expect(child.attr[12]).toBe(11);

    // 12 项情绪：父母平均 5000，噪声 ±200 后四舍五入，clamp 0..10000。
    expect(child.emotion).toHaveLength(12);
    for (let i = 0; i < 12; i += 1) {
      const avg = (mother.emotion[i]! + father.emotion[i]!) / 2;
      expect(child.emotion[i]!).toBeGreaterThanOrEqual(0);
      expect(child.emotion[i]!).toBeLessThanOrEqual(10000);
      expect(Math.abs(child.emotion[i]! - avg), `emotion[${i}]`).toBeLessThanOrEqual(200);
    }
    expect(child.emotion[0]).toBe(4994);
    expect(child.emotion[6]).toBe(4928);
    expect(child.emotionLastTick).toBe(7000);
    expect(child.skills).toEqual({});
  });

  it('属性夹取 3..18、情绪夹取 0..10000：父母都贴下界/上界时孩子不越界', () => {
    for (const boundary of [
      { label: '下界', attr: 3, emotion: 0, minAttr: 3, minEmo: 0, maxAttr: 5, maxEmo: 178 },
      { label: '上界', attr: 18, emotion: 10000, minAttr: 16, minEmo: 9898, maxAttr: 18, maxEmo: 10000 }
    ]) {
      const { ctx } = makeBirthFixture({
        motherOverrides: {
          attr: Array(24).fill(boundary.attr),
          emotion: Array(12).fill(boundary.emotion)
        },
        fatherOverrides: {
          attr: Array(24).fill(boundary.attr),
          emotion: Array(12).fill(boundary.emotion)
        }
      });
      const child = deliverDueBirths(ctx)[0]!.child;
      expect(child.attr, boundary.label).toHaveLength(24);
      expect(child.emotion, boundary.label).toHaveLength(12);
      for (const v of child.attr) {
        expect(v).toBeGreaterThanOrEqual(3);
        expect(v).toBeLessThanOrEqual(18);
      }
      for (const v of child.emotion) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(10000);
      }
      expect(Math.min(...child.attr), boundary.label).toBe(boundary.minAttr);
      expect(Math.max(...child.attr), boundary.label).toBe(boundary.maxAttr);
      expect(Math.min(...child.emotion), boundary.label).toBe(boundary.minEmo);
      expect(Math.max(...child.emotion), boundary.label).toBe(boundary.maxEmo);
    }
  });

  it('命名：有父亲时优先父亲 givenName，格式为“短名（父名之女/之子）”，givenName 同步写入', () => {
    // seed 1：GivenName=石儿，sex=f，父名阿石。
    const first = makeBirthFixture();
    const child1 = deliverDueBirths(first.ctx)[0]!.child;
    expect(child1.sex).toBe('f');
    expect(child1.givenName).toBe('石儿');
    expect(child1.name).toBe('石儿（阿石之女）');
    expect(child1.givenName).toBe(drawGivenName(new RandomSource(1), 'P000003'));

    // 另一 seed：按同一公式检查性别与“之子/之女”分支，避免只测到女孩。
    for (const seed of [3, 5, 7]) {
      const { ctx } = makeBirthFixture({ seed });
      const child = deliverDueBirths(ctx)[0]!.child;
      const rng = new RandomSource(seed);
      const sex = rng.die('birth', 7000, 'P000003', 'sex', 0, 0, 'sex', 2) === 0 ? 'f' : 'm';
      const givenName = drawGivenName(rng, 'P000003');
      expect(child.sex, `seed ${seed}`).toBe(sex);
      expect(child.givenName, `seed ${seed}`).toBe(givenName);
      expect(child.name, `seed ${seed}`).toBe(`${givenName}（阿石之${sex === 'f' ? '女' : '子'}）`);
    }
  });

  it('有父亲但父亲缺 givenName：name 退化为短名（沿用现有 father 优先、无父名不成括号的规则）', () => {
    const { ctx, mother, father } = makeBirthFixture();
    expect(mother.givenName).toBe('阿禾');
    delete father.givenName;
    const child = deliverDueBirths(ctx)[0]!.child;
    expect(child.givenName).toBe('石儿');
    expect(child.name).toBe('石儿');
    expect(child.name).toBe(child.givenName);
  });

  it('无父亲（otherParentId 不在 byId）：fatherId=null、随母名成括号、仅母系关系、史册写父亲不详', () => {
    const { ctx, mother } = makeBirthFixture({ includeFather: false });
    expect(ctx.byId.has('F')).toBe(false);
    const record = deliverDueBirths(ctx)[0]!;
    const child = record.child;
    expect(record.fatherId).toBeNull();
    expect(record.motherId).toBe('M');
    expect(child.givenName).toBe('石儿');
    expect(child.sex).toBe('f');
    expect(child.name).toBe('石儿（阿禾之女）');
    expect(child.relations).toEqual([{ otherId: 'M', kind: 'mother', intensity: 77 }]);
    expect(mother.relations).toEqual([{ otherId: 'P000003', kind: 'child', intensity: 77 }]);
    expect(child.history).toHaveLength(1);
    const text = child.history[0]!.text;
    expect(text).toContain('出生');
    expect(text).toContain('母亲：阿禾（M）');
    expect(text).toContain('父亲：不详');
    expect(text).not.toContain('阿石');
    expect(mother.history).toHaveLength(1);
  });

  it('亲子关系双向且强度 70..95；孩子与活着父母的双向史册文本含名字、id、formatTick 与 tick', () => {
    const { ctx, mother, father, tick } = makeBirthFixture();
    const child = deliverDueBirths(ctx)[0]!.child;

    expect(child.relations).toEqual([
      { otherId: 'M', kind: 'mother', intensity: 77 },
      { otherId: 'F', kind: 'father', intensity: 81 }
    ]);
    expect(mother.relations).toEqual([{ otherId: 'P000003', kind: 'child', intensity: 77 }]);
    expect(father.relations).toEqual([{ otherId: 'P000003', kind: 'child', intensity: 81 }]);
    for (const r of [...child.relations, ...mother.relations, ...father.relations]) {
      expect(r.intensity).toBeGreaterThanOrEqual(70);
      expect(r.intensity).toBeLessThanOrEqual(95);
    }

    const when = formatTick(tick);
    const childText = `于${when}（tick ${tick}）出生。母亲：阿禾（M）；父亲：阿石（F）。`;
    expect(child.history).toEqual([{ tick, kind: 'birth', text: childText }]);
    expect(child.history[0]!.text).toContain(formatTick(tick));
    expect(child.history[0]!.text).toContain('阿禾（M）');
    expect(child.history[0]!.text).toContain('阿石（F）');

    const parentText = `孩子石儿（阿石之女）（P000003）于${when}（tick ${tick}）出生，母亲是阿禾（M）。`;
    expect(mother.history).toEqual([{ tick, kind: 'birth', text: parentText }]);
    expect(father.history).toEqual([{ tick, kind: 'birth', text: parentText }]);
    expect(mother.history[0]!.text).toContain('石儿（阿石之女）');
    expect(mother.history[0]!.text).toContain('P000003');
    expect(father.history[0]!.text).toBe(mother.history[0]!.text);
  });

  it('已故父亲：仍建父子关系并返回 fatherId，但不给已故父亲新增个人史册；孩子史册仍记父名', () => {
    const { ctx, mother, father } = makeBirthFixture({
      fatherOverrides: { alive: false, deathTick: 6990 }
    });
    const record = deliverDueBirths(ctx)[0]!;
    const child = record.child;
    expect(record.fatherId).toBe('F');
    expect(child.name).toBe('石儿（阿石之女）');
    expect(child.relations).toEqual([
      { otherId: 'M', kind: 'mother', intensity: 77 },
      { otherId: 'F', kind: 'father', intensity: 81 }
    ]);
    expect(father.relations).toEqual([{ otherId: 'P000003', kind: 'child', intensity: 81 }]);
    expect(father.history).toEqual([]);
    expect(mother.history).toHaveLength(1);
    expect(child.history).toHaveLength(1);
    expect(child.history[0]!.text).toContain('父亲：阿石（F）');
    expect(child.history[0]!.text).not.toContain('不详');
  });

  it('settled 继承：母亲 settledTick 与 homeCell 均非 null 才随母落籍，否则三项皆 null', () => {
    const cases: Array<{
      label: string;
      overrides: Partial<Person>;
      expected: { settledTick: number | null; homeCell: number | null; settlementId: string | null };
    }> = [
      {
        label: '已定居且有家格',
        overrides: { settledTick: 100, homeCell: 123, settlementId: 'ST9' },
        expected: { settledTick: 7000, homeCell: 123, settlementId: 'ST9' }
      },
      {
        label: 'settledTick 为 null',
        overrides: { settledTick: null, homeCell: 123, settlementId: 'ST9' },
        expected: { settledTick: null, homeCell: null, settlementId: null }
      },
      {
        label: 'homeCell 为 null',
        overrides: { settledTick: 100, homeCell: null, settlementId: 'ST9' },
        expected: { settledTick: null, homeCell: null, settlementId: null }
      }
    ];
    for (const c of cases) {
      const { ctx } = makeBirthFixture({ motherOverrides: c.overrides });
      const child = deliverDueBirths(ctx)[0]!.child;
      expect(
        { settledTick: child.settledTick, homeCell: child.homeCell, settlementId: child.settlementId },
        c.label
      ).toEqual(c.expected);
    }
  });

  it('家户：母亲 householdId 在 ctx.households 中找到则同户并把孩子登记进 memberIds；不重复登记', () => {
    const { ctx, household } = makeBirthFixture();
    expect(household.memberIds).toEqual(['M']);
    const child = deliverDueBirths(ctx)[0]!.child;
    expect(child.householdId).toBe('H1');
    expect(household.memberIds).toEqual(['M', 'P000003']);
    expect(ctx.households[0]!.memberIds).toEqual(['M', 'P000003']);

    // 预先把下一个孩子 id 放进 memberIds：生产时不应重复。
    const second = makeBirthFixture();
    second.household.memberIds.push('P000003');
    const child2 = deliverDueBirths(second.ctx)[0]!.child;
    expect(child2.id).toBe('P000003');
    expect(second.household.memberIds).toEqual(['M', 'P000003']);
    expect(second.household.memberIds.filter((id) => id === 'P000003')).toHaveLength(1);
  });

  it('家户：母亲 householdId 找不到对应户时 child.householdId=null，不新建户、不改户册', () => {
    const { ctx } = makeBirthFixture({ households: [], motherOverrides: { householdId: 'H_MISSING' } });
    const before = copy(ctx.households);
    const child = deliverDueBirths(ctx)[0]!.child;
    expect(child.householdId).toBeNull();
    expect(ctx.households).toEqual(before);
    expect(ctx.households).toEqual([]);
    expect(ctx.state.births).toBe(1);
  });

  it('预产期：tick < dueTick 不生产并保留 pregnancy；tick 恰好等于 dueTick 也生产', () => {
    const waiting = makeBirthFixture({
      motherOverrides: { pregnancy: defaultPregnancy(7000) }
    });
    // 默认 dueTick=6999；改成 7001 验证“还差 1 tick 不生产”。
    waiting.mother.pregnancy = { ...defaultPregnancy(7000), dueTick: 7001 };
    const waitingBefore = copy(waiting.mother.pregnancy);
    const waitingState = copy(waiting.ctx.state);
    expect(deliverDueBirths(waiting.ctx)).toEqual([]);
    expect(waiting.mother.pregnancy).toEqual(waitingBefore);
    expect(waiting.ctx.state).toEqual(waitingState);
    expect(waiting.ctx.people).toHaveLength(2);
    expect(waiting.household.memberIds).toEqual(['M']);
    expect(waiting.mother.history).toEqual([]);

    const onTime = makeBirthFixture();
    onTime.mother.pregnancy = { ...defaultPregnancy(7000), dueTick: 7000 };
    const records = deliverDueBirths(onTime.ctx);
    expect(records).toHaveLength(1);
    expect(records[0]!.child.birthTick).toBe(7000);
    expect(onTime.mother.pregnancy).toBeNull();
  });

  it('已故母亲不生产：不新增孩子/不改 state/不写史册，pregnancy 原样保留（不清理）', () => {
    const { ctx, mother, household } = makeBirthFixture({
      motherOverrides: { alive: false, deathTick: 6995 }
    });
    const pregnancyBefore = copy(mother.pregnancy);
    const stateBefore = copy(ctx.state);
    const peopleBefore = copy(ctx.people);
    expect(deliverDueBirths(ctx)).toEqual([]);
    expect(mother.pregnancy).toEqual(pregnancyBefore);
    expect(ctx.state).toEqual(stateBefore);
    expect(ctx.people).toEqual(peopleBefore);
    expect(ctx.people).toHaveLength(2);
    expect(ctx.byId.has('P000003')).toBe(false);
    expect(mother.history).toEqual([]);
    expect(household.memberIds).toEqual(['M']);
  });

  it('连续调用幂等：第二次 deliverDueBirths 返回 []，不再占号、不再写关系/史册/家户', () => {
    const { ctx, mother, father, household } = makeBirthFixture();
    const first = deliverDueBirths(ctx);
    expect(first).toHaveLength(1);
    const stateAfterFirst = copy(ctx.state);
    const peopleAfterFirst = copy(ctx.people);
    const householdsAfterFirst = copy(ctx.households);
    const motherAfterFirst = copy(mother);
    const fatherAfterFirst = copy(father);

    expect(deliverDueBirths(ctx)).toEqual([]);
    expect(ctx.state).toEqual(stateAfterFirst);
    expect(ctx.state).toEqual({ nextPersonNumber: 4, marriages: 0, births: 1 });
    expect(ctx.people).toEqual(peopleAfterFirst);
    expect(ctx.people).toHaveLength(3);
    expect(ctx.households).toEqual(householdsAfterFirst);
    expect(mother.pregnancy).toBeNull();
    expect(mother).toEqual(motherAfterFirst);
    expect(mother.history).toHaveLength(1);
    expect(father).toEqual(fatherAfterFirst);
    expect(father.history).toHaveLength(1);
    expect(first[0]!.child.history).toHaveLength(1);
    expect(household.memberIds).toEqual(['M', 'P000003']);
    expect(ctx.byId.size).toBe(3);
  });

  it('同一母亲连生两胎：新孩子各自追加，不自动生成兄弟姐妹关系；父母双方各多一条 child 关系', () => {
    const { ctx, mother, father } = makeBirthFixture();
    const first = deliverDueBirths(ctx)[0]!.child;
    const firstRelationsBefore = copy(first.relations);

    ctx.tick += DAY;
    mother.pregnancy = {
      conceivedTick: ctx.tick - GESTATION_TICKS,
      dueTick: ctx.tick - 1,
      otherParentId: 'F'
    };
    const secondRecords = deliverDueBirths(ctx);
    expect(secondRecords).toHaveLength(1);
    const second = secondRecords[0]!.child;
    expect(second.id).toBe('P000004');
    expect(ctx.state).toEqual({ nextPersonNumber: 5, marriages: 0, births: 2 });

    // 第一胎的关系不因第二胎改变，也没有 sibling 记录。
    expect(first.relations).toEqual(firstRelationsBefore);
    for (const child of [first, second]) {
      expect(child.relations.map((r) => r.kind)).toEqual(['mother', 'father']);
      expect(child.relations.some((r) => r.otherId === (child === first ? second.id : first.id))).toBe(false);
    }
    expect(first.relations.find((r) => r.kind === 'mother')!.intensity).toBe(77);
    expect(second.relations.find((r) => r.kind === 'mother')!.intensity).toBeGreaterThanOrEqual(70);
    expect(second.relations.find((r) => r.kind === 'mother')!.intensity).toBeLessThanOrEqual(95);

    expect(mother.relations).toHaveLength(2);
    expect(mother.relations.map((r) => r.otherId)).toEqual(['P000003', 'P000004']);
    expect(father.relations).toHaveLength(2);
    expect(father.relations.map((r) => r.otherId)).toEqual(['P000003', 'P000004']);
    expect(mother.history).toHaveLength(2);
    expect(mother.history.every((h) => h.kind === 'birth')).toBe(true);
    expect(father.history).toHaveLength(2);
    expect(ctx.people.map((p) => p.id)).toEqual(['M', 'F', 'P000003', 'P000004']);
  });

  it('多名母亲按 people 顺序生产；孩子都追加在数组末尾（用进入时长度快照）', () => {
    const tick = BIRTH_TICK;
    const m1 = makeAdult('M1', 'f', 20, tick, {
      name: '阿禾',
      givenName: '阿禾',
      pregnancy: defaultPregnancy(tick, 'F1')
    });
    const m2 = makeAdult('M2', 'f', 24, tick, {
      name: '阿水',
      givenName: '阿水',
      pregnancy: defaultPregnancy(tick, 'F2')
    });
    const f1 = makeAdult('F1', 'm', 23, tick, { name: '阿石', givenName: '阿石' });
    const f2 = makeAdult('F2', 'm', 26, tick, { name: '阿山', givenName: '阿山' });
    const ctx = makeCtx([m1, m2, f1, f2], {
      seed: 1,
      tick,
      state: { nextPersonNumber: 10, marriages: 0, births: 0 }
    });
    const records = deliverDueBirths(ctx);
    expect(records.map((r) => r.motherId)).toEqual(['M1', 'M2']);
    expect(records.map((r) => r.fatherId)).toEqual(['F1', 'F2']);
    expect(records.map((r) => r.child.id)).toEqual(['P000010', 'P000011']);
    expect(ctx.people.map((p) => p.id)).toEqual(['M1', 'M2', 'F1', 'F2', 'P000010', 'P000011']);
    expect(ctx.byId.get('P000010')).toBe(records[0]!.child);
    expect(ctx.byId.get('P000011')).toBe(records[1]!.child);
    expect(ctx.state).toEqual({ nextPersonNumber: 12, marriages: 0, births: 2 });
    expect(m1.pregnancy).toBeNull();
    expect(m2.pregnancy).toBeNull();
    expect(records[0]!.child.birthTick).toBe(tick);
    expect(records[1]!.child.birthTick).toBe(tick);
  });

  it('位置夹取：母亲贴近世界边界时孩子坐标仍落在 [0.01, worldSize-0.01]', () => {
    // seed 1 的 x/z 抖动分别约 -0.133 / -0.099：母亲在 0.05 时会被夹到下界 0.01。
    const lower = makeBirthFixture({ motherOverrides: { x: 0.05, z: 0.05 } });
    const low = deliverDueBirths(lower.ctx)[0]!.child;
    expect(low.x).toBe(0.01);
    expect(low.z).toBe(0.01);

    // seed 4 的 x 抖动约 +0.199：母亲在 63.95 时会被夹到上界 63.99。
    const upper = makeBirthFixture({ seed: 4, motherOverrides: { x: 63.95, z: 30 } });
    const high = deliverDueBirths(upper.ctx)[0]!.child;
    expect(high.x).toBe(63.99);
    expect(high.z).toBeGreaterThanOrEqual(0.01);
    expect(high.z).toBeLessThanOrEqual(63.99);
  });
});

// ---------------------------------------------------------------------------
// 确定性与全流程
// ---------------------------------------------------------------------------

describe('determinism and full lifecycle flow', () => {
  it('婚配确定性：同 seed/tick/state 的两套输入，记录、关系、史册与状态 JSON 相等（seed 24）', () => {
    const run = () => {
      const people = [
        makeAdult('A', 'f', 20, MARRIAGE_TICK, { name: '阿禾' }),
        makeAdult('B', 'm', 22, MARRIAGE_TICK, { name: '阿石' }),
        makeAdult('C', 'f', 24, MARRIAGE_TICK, { name: '阿水' }),
        makeAdult('D', 'm', 21, MARRIAGE_TICK, { name: '阿山' })
      ];
      const ctx = makeCtx(people, { seed: 24, tick: MARRIAGE_TICK, state: { nextPersonNumber: 7 } });
      const records = formPartnerships(ctx);
      return JSON.stringify({ records, people: ctx.people, state: ctx.state });
    };
    const first = run();
    const second = run();
    expect(first).toBe(second);
    expect(JSON.parse(first).records).toHaveLength(2);
  });

  it('受孕确定性：同 seed/tick/state 的两套输入，pregnancy、史册、状态 JSON 相等（seed 7）', () => {
    const run = () => {
      const tick = CONCEPTION_TICK;
      const f = makeAdult('F', 'f', 20, tick, { name: '阿禾', givenName: '阿禾' });
      const m = makeAdult('M', 'm', 22, tick, { name: '阿石', givenName: '阿石' });
      linkPartners(f, m);
      const ctx = makeCtx([f, m], { seed: 7, tick, state: { nextPersonNumber: 5, marriages: 2 } });
      const records = attemptConceptions(ctx);
      return JSON.stringify({ records, people: ctx.people, state: ctx.state });
    };
    const first = run();
    const second = run();
    expect(first).toBe(second);
    expect(JSON.parse(first).records).toHaveLength(1);
  });

  it('生产确定性：同 seed/tick/state 的两套输入，孩子字段、关系、史册、家户与状态 JSON 完全相等', () => {
    const run = () => {
      const { ctx } = makeBirthFixture();
      const records = deliverDueBirths(ctx);
      return JSON.stringify({
        records,
        people: ctx.people,
        households: ctx.households,
        byId: [...ctx.byId.entries()],
        state: ctx.state
      });
    };
    const first = run();
    const second = run();
    expect(first).toBe(second);
    const parsed = JSON.parse(first) as { records: Array<{ child: { attr: number[]; emotion: number[]; relations: unknown[]; history: unknown[] } }> };
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0]!.child.attr).toHaveLength(24);
    expect(parsed.records[0]!.child.emotion).toHaveLength(12);
    expect(parsed.records[0]!.child.relations).toHaveLength(2);
    expect(parsed.records[0]!.child.history).toHaveLength(1);
  });

  it('全流程（seed 1）：tick 168 婚配 → tick 1440 受孕 → tick 7920 出生；预产前不生产', () => {
    const a = makePerson({ id: 'A', sex: 'f', birthTick: MARRIAGE_TICK - 20 * YEAR, name: '阿禾', givenName: '阿禾' });
    const b = makePerson({ id: 'B', sex: 'm', birthTick: MARRIAGE_TICK - 22 * YEAR, name: '阿石', givenName: '阿石' });
    const ctx = makeCtx([a, b], {
      seed: 1,
      tick: MARRIAGE_TICK,
      state: { nextPersonNumber: 3, marriages: 0, births: 0 }
    });

    expect(formPartnerships(ctx)).toEqual([{ aId: 'A', bId: 'B', intensity: 66 }]);
    expect(ctx.state).toEqual({ nextPersonNumber: 3, marriages: 1, births: 0 });

    // tick 720（第一个受孕检查日）seed 1 对 A 未命中；tick 1440 命中。
    ctx.tick = 720;
    expect(attemptConceptions(ctx)).toEqual([]);
    expect(a.pregnancy ?? null).toBeNull();
    expect(ctx.state).toEqual({ nextPersonNumber: 3, marriages: 1, births: 0 });

    ctx.tick = 1440;
    expect(attemptConceptions(ctx)).toEqual([{ motherId: 'A', otherParentId: 'B', dueTick: 7920 }]);
    expect(a.pregnancy).toEqual({ conceivedTick: 1440, dueTick: 7920, otherParentId: 'B' });
    expect(ctx.state).toEqual({ nextPersonNumber: 3, marriages: 1, births: 0 });
    const when = formatTick(7920);
    expect(a.history.map((h) => h.kind)).toEqual(['partnership', 'pregnancy']);
    expect(a.history[1]!.text).toBe(
      `阿禾（A）怀有身孕，预产期为${when}（tick 7920），另一位亲本是阿石（B）。`
    );

    // 预产前一天不生产。
    ctx.tick = 7919;
    expect(deliverDueBirths(ctx)).toEqual([]);
    expect(a.pregnancy).not.toBeNull();
    expect(ctx.state).toEqual({ nextPersonNumber: 3, marriages: 1, births: 0 });

    ctx.tick = 7920;
    const births = deliverDueBirths(ctx);
    expect(births).toHaveLength(1);
    const child = births[0]!.child;
    expect(child.id).toBe('P000003');
    expect(child.givenName).toBe('石儿');
    expect(child.sex).toBe('f');
    expect(child.name).toBe('石儿（阿石之女）');
    expect(child.birthTick).toBe(7920);
    expect(child.alive).toBe(true);
    expect(child.settledTick).toBeNull();
    expect(child.homeCell).toBeNull();
    expect(child.settlementId).toBeNull();
    expect(child.householdId).toBeNull();
    expect(ctx.state).toEqual({ nextPersonNumber: 4, marriages: 1, births: 1 });
    expect(a.pregnancy).toBeNull();
    expect(ctx.people.map((p) => p.id)).toEqual(['A', 'B', 'P000003']);
    expect(ctx.byId.get('P000003')).toBe(child);

    expect(child.relations.map((r) => [r.otherId, r.kind])).toEqual([
      ['A', 'mother'],
      ['B', 'father']
    ]);
    for (const r of child.relations) {
      expect(r.intensity).toBeGreaterThanOrEqual(70);
      expect(r.intensity).toBeLessThanOrEqual(95);
    }
    expect(a.relations).toEqual([
      { otherId: 'B', kind: 'partner', intensity: 66, sinceTick: 168 },
      { otherId: 'P000003', kind: 'child', intensity: child.relations[0]!.intensity }
    ]);
    expect(b.relations).toEqual([
      { otherId: 'A', kind: 'partner', intensity: 66, sinceTick: 168 },
      { otherId: 'P000003', kind: 'child', intensity: child.relations[1]!.intensity }
    ]);

    expect(child.history).toEqual([
      { tick: 7920, kind: 'birth', text: `于${when}（tick 7920）出生。母亲：阿禾（A）；父亲：阿石（B）。` }
    ]);
    expect(a.history.map((h) => h.kind)).toEqual(['partnership', 'pregnancy', 'birth']);
    expect(a.history[2]!.text).toBe(
      `孩子石儿（阿石之女）（P000003）于${when}（tick 7920）出生，母亲是阿禾（A）。`
    );
    expect(b.history.map((h) => h.kind)).toEqual(['partnership', 'birth']);
    expect(b.history[1]!.text).toBe(a.history[2]!.text);
  });
});
