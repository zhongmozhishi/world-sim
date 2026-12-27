import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from '../src/core/calendar.js';
import type { CivicHousehold } from '../src/core/civ.js';
import type { LifecycleState, Person, Relation } from '../src/core/contracts.js';
import { hasValidGenome } from '../src/core/genetics.js';
import {
  attemptConceptions,
  deliverDueBirths,
  formPartnerships,
  GESTATION_TICKS,
  type LifecycleContext
} from '../src/core/lifecycle.js';
import { infantMortalityRisk, resolveCaregiver } from '../src/core/nurture.js';
import { RandomSource } from '../src/core/rng.js';

const YEAR = TICKS_PER_YEAR;
const MARRIAGE_TICK = 168;
const CONCEPTION_TICK = 720;
const BIRTH_TICK = 7000;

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
  } = {}
): LifecycleContext {
  return {
    people,
    byId: new Map(people.map((p) => [p.id, p])),
    households: options.households ?? [],
    rng: new RandomSource(options.seed ?? 1),
    tick: options.tick ?? MARRIAGE_TICK,
    state: { nextPersonNumber: 1, marriages: 0, births: 0, ...(options.state ?? {}) },
    worldSize: 64
  };
}

function partnerRelation(otherId: string, sinceTick = MARRIAGE_TICK): Relation {
  return { otherId, kind: 'partner', intensity: 70, sinceTick };
}

function linkPartners(a: Person, b: Person, sinceTick = MARRIAGE_TICK): void {
  a.relations.push(partnerRelation(b.id, sinceTick));
  b.relations.push(partnerRelation(a.id, sinceTick));
}

function genomeWith(copies: number[]): number[] {
  return copies.flatMap((c) => (c === 2 ? [1, 1] : c === 1 ? [1, 0] : [0, 0]));
}

interface PairFixture {
  seed: number;
  aId: string;
  bId: string;
}

/** 找一对能自然婚配成功的种子；婚配仍走真实的所有门槛与随机流。 */
function findMarriagePair(): PairFixture {
  for (let seed = 1; seed < 400; seed += 1) {
    const f = makeAdult('F', 'f', 20, MARRIAGE_TICK);
    const m = makeAdult('M', 'm', 20, MARRIAGE_TICK);
    const records = formPartnerships(makeCtx([f, m], { seed }));
    if (records.length === 1) return { seed, aId: records[0]!.aId, bId: records[0]!.bId };
  }
  throw new Error('no marriage seed found');
}

describe('第五阶段：婚礼', () => {
  it('配对成功时双方写入同一场婚礼（见证者 2..6、无粮也成礼），且只办一次', () => {
    const { seed, aId, bId } = findMarriagePair();
    const f = makeAdult('F', 'f', 20, MARRIAGE_TICK);
    const m = makeAdult('M', 'm', 20, MARRIAGE_TICK);
    const ctx = makeCtx([f, m], { seed });
    expect(formPartnerships(ctx)).toHaveLength(1);
    const a = ctx.byId.get(aId)!;
    const b = ctx.byId.get(bId)!;
    expect(a.wedding).toBeDefined();
    expect(a.wedding!.spouseId).toBe(b.id);
    expect(b.wedding!.spouseId).toBe(a.id);
    expect(a.wedding!.witnesses).toBeGreaterThanOrEqual(2);
    expect(a.wedding!.witnesses).toBeLessThanOrEqual(6);
    expect(b.wedding!.witnesses).toBe(a.wedding!.witnesses);
    expect(a.wedding!.feastGrain).toBe(0);
    expect(a.wedding!.tick).toBe(MARRIAGE_TICK);
    // 同一 tick 重调不会重复办婚礼。
    expect(formPartnerships(ctx)).toEqual([]);
    expect(a.wedding!.tick).toBe(MARRIAGE_TICK);
  });

  it('主动方户仓有粮时扣 1 份置办喜粮，不凭空增加粮食', () => {
    const { seed, aId } = findMarriagePair();
    const f = makeAdult('F', 'f', 20, MARRIAGE_TICK);
    const m = makeAdult('M', 'm', 20, MARRIAGE_TICK);
    const household: CivicHousehold = {
      id: 'H1',
      settlementId: 'ST9',
      headId: aId,
      memberIds: [f.id, m.id],
      granary: 5,
      foundedTick: 0,
      fieldIds: []
    };
    const a = aId === f.id ? f : m;
    a.householdId = household.id;
    const ctx = makeCtx([f, m], { seed, households: [household] });
    expect(formPartnerships(ctx)).toHaveLength(1);
    expect(household.granary).toBe(4);
    expect(a.wedding!.feastGrain).toBe(1);
    const b = aId === f.id ? m : f;
    expect(b.wedding!.feastGrain).toBe(1);
  });
});

describe('第五阶段：不孕与遗传对受孕的影响', () => {
  function runConception(seed: number, mutate?: (f: Person, m: Person) => void): number {
    const f = makeAdult('F', 'f', 25, CONCEPTION_TICK);
    const m = makeAdult('M', 'm', 25, CONCEPTION_TICK);
    linkPartners(f, m, MARRIAGE_TICK);
    mutate?.(f, m);
    return attemptConceptions(makeCtx([f, m], { seed, tick: CONCEPTION_TICK })).length;
  }

  function findConceptionSeed(): number {
    for (let seed = 1; seed < 500; seed += 1) if (runConception(seed) === 1) return seed;
    throw new Error('no conception seed found');
  }

  it('女方或男方任一方有不孕记录时都不再受孕', () => {
    const seed = findConceptionSeed();
    expect(runConception(seed)).toBe(1);
    expect(runConception(seed, (f) => { f.infertility = { sinceTick: 1, cause: '先天' }; })).toBe(0);
    expect(runConception(seed, (_f, m) => { m.infertility = { sinceTick: 1, cause: '产后' }; })).toBe(0);
  });

  it('多育等位把受孕门槛提高 1.1 倍：同一个刚好落在旧阈值之外的掷骰会被接受', () => {
    let seed = 0;
    for (let s = 1; s < 20000; s += 1) {
      const attempt = new RandomSource(s).unit('birth', CONCEPTION_TICK, 'F', 'conceive', 0, 0, 'try');
      if (attempt >= 0.16 && attempt < 0.16 * 1.1) { seed = s; break; }
    }
    expect(seed).toBeGreaterThan(0);
    expect(runConception(seed)).toBe(0);
    expect(runConception(seed, (f) => { f.genome = genomeWith([0, 0, 0, 0, 0, 2, 0]); })).toBe(1);
  });

  function fakeAttempt(tryRoll: number, countRoll: number, tripletRoll: number): RandomSource {
    return {
      unit: (_d: string, _t: number, _a: string, _act: string, _s: number, _at: number, tag: string) => {
        if (tag === 'try') return tryRoll;
        if (tag === 'count') return countRoll;
        if (tag === 'triplet') return tripletRoll;
        return 0.5;
      }
    } as unknown as RandomSource;
  }

  it('受孕命中后按掷骰写胎数：单胎不写 fetalCount，多胎写 2/3 并写进史册', () => {
    const f = makeAdult('F', 'f', 25, CONCEPTION_TICK);
    const m = makeAdult('M', 'm', 25, CONCEPTION_TICK);
    linkPartners(f, m, MARRIAGE_TICK);
    const singleCtx = makeCtx([f, m], { tick: CONCEPTION_TICK, seed: 7 });
    singleCtx.rng = fakeAttempt(0.5, 0.5, 0.5);
    expect(attemptConceptions(singleCtx)).toHaveLength(0);

    singleCtx.rng = fakeAttempt(0, 0.5, 0.5);
    expect(attemptConceptions(singleCtx)).toHaveLength(1);
    expect(f.pregnancy!.fetalCount).toBeUndefined();
    expect('fetalCount' in f.pregnancy!).toBe(false);

    const f2 = makeAdult('F2', 'f', 25, CONCEPTION_TICK);
    const m2 = makeAdult('M2', 'm', 25, CONCEPTION_TICK);
    linkPartners(f2, m2, MARRIAGE_TICK);
    const twinCtx = makeCtx([f2, m2], { tick: CONCEPTION_TICK, seed: 8 });
    twinCtx.rng = fakeAttempt(0, 0.001, 0.5);
    expect(attemptConceptions(twinCtx)).toHaveLength(1);
    expect(f2.pregnancy!.fetalCount).toBe(2);
    expect(f2.pregnancy!.dueTick).toBe(CONCEPTION_TICK + GESTATION_TICKS);
    expect(f2.history.some((h) => h.text.includes('双胎'))).toBe(true);

    const f3 = makeAdult('F3', 'f', 25, CONCEPTION_TICK);
    const m3 = makeAdult('M3', 'm', 25, CONCEPTION_TICK);
    linkPartners(f3, m3, MARRIAGE_TICK);
    const tripleCtx = makeCtx([f3, m3], { tick: CONCEPTION_TICK, seed: 9 });
    tripleCtx.rng = fakeAttempt(0, 0.001, 0.05);
    expect(attemptConceptions(tripleCtx)).toHaveLength(1);
    expect(f3.pregnancy!.fetalCount).toBe(3);
    expect(f3.history.some((h) => h.text.includes('三胎'))).toBe(true);
  });
});

describe('第五阶段：多胎分娩与新生儿基因', () => {
  function birthFixture(fetalCount?: number) {
    const mother = makeAdult('F', 'f', 25, BIRTH_TICK, {
      pregnancy: {
        conceivedTick: BIRTH_TICK - GESTATION_TICKS + 1,
        dueTick: BIRTH_TICK - 1,
        otherParentId: 'M',
        ...(fetalCount !== undefined ? { fetalCount } : {})
      },
      genome: genomeWith([1, 0, 0, 1, 0, 0, 0])
    });
    const father = makeAdult('M', 'm', 25, BIRTH_TICK, {
      genome: genomeWith([0, 2, 1, 0, 0, 0, 0])
    });
    linkPartners(mother, father);
    const ctx = makeCtx([mother, father], {
      seed: 5,
      tick: BIRTH_TICK,
      state: { nextPersonNumber: 7, marriages: 1, births: 0 }
    });
    return { ctx, mother, father };
  }

  it('双胎一次分娩两个连续 id、同一 groupId、各带序号，并更新人口序/出生数与双亲关系', () => {
    const { ctx, mother } = birthFixture(2);
    const records = deliverDueBirths(ctx);
    expect(records).toHaveLength(2);
    expect(mother.pregnancy).toBeNull();
    const children = records.map((r) => r.child);
    expect(children.map((c) => c.id)).toEqual(['P000007', 'P000008']);
    expect(ctx.state.nextPersonNumber).toBe(9);
    expect(ctx.state.births).toBe(2);
    expect(children[0]!.multipleBirth).toEqual({ groupId: 'F:7000:7', count: 2, index: 1 });
    expect(children[1]!.multipleBirth).toEqual({ groupId: 'F:7000:7', count: 2, index: 2 });
    for (const child of children) {
      expect(hasValidGenome(child.genome)).toBe(true);
      expect(hasValidGenome(child.genome)).toBe(true);
      expect(child.genome).toHaveLength(14);
      expect(child.relations.some((r) => r.kind === 'mother')).toBe(true);
      expect(child.relations.some((r) => r.kind === 'father')).toBe(true);
      expect(child.history[0]!.text).toContain('双胎');
    }
    expect(mother.relations.filter((r) => r.kind === 'child')).toHaveLength(2);
    // 重复调用不重复生产。
    expect(deliverDueBirths(ctx)).toEqual([]);
  });

  it('单胎只生一个，不带多胎标记；三胎上限按 3 处理', () => {
    const single = birthFixture();
    const singleRecords = deliverDueBirths(single.ctx);
    expect(singleRecords).toHaveLength(1);
    expect(singleRecords[0]!.child.multipleBirth).toBeUndefined();
    expect(singleRecords[0]!.child.history[0]!.text).not.toContain('双胎');

    const triple = birthFixture(5);
    const tripleRecords = deliverDueBirths(triple.ctx);
    expect(tripleRecords).toHaveLength(3);
    expect(tripleRecords.map((r) => r.child.multipleBirth?.index)).toEqual([1, 2, 3]);
    expect(triple.ctx.state.births).toBe(3);
  });
});

describe('第五阶段：照护人与婴儿夭折风险', () => {
  const tick = 1000;
  function baby(id = 'C', extra: Partial<Person> = {}): Person {
    return makePerson({ id, sex: 'f', birthTick: tick - 100, ...extra });
  }

  it('照护优先级：活着母亲 → 父亲 → 最年长成年活着的兄姐 → 同户成年户主；都没有则 null', () => {
    const mother = makeAdult('F', 'f', 25, tick);
    const father = makeAdult('M', 'm', 25, tick);
    const child = baby('C');
    child.relations = [
      { otherId: 'F', kind: 'mother', intensity: 80 },
      { otherId: 'M', kind: 'father', intensity: 80 }
    ];
    const byId = new Map([mother, father, child].map((p) => [p.id, p] as const));
    expect(resolveCaregiver(child, byId, tick)?.relation).toBe('母亲');

    mother.alive = false;
    expect(resolveCaregiver(child, byId, tick)?.relation).toBe('父亲');

    father.alive = false;
    const older = makeAdult('S1', 'f', 20, tick);
    const younger = makeAdult('S2', 'm', 17, tick);
    mother.relations = [
      { otherId: 'S1', kind: 'child', intensity: 80 },
      { otherId: 'S2', kind: 'child', intensity: 80 },
      { otherId: 'C', kind: 'child', intensity: 80 }
    ];
    byId.set('S1', older);
    byId.set('S2', younger);
    expect(resolveCaregiver(child, byId, tick)).toMatchObject({ id: 'S1', relation: '兄姐' });

    older.alive = false;
    expect(resolveCaregiver(child, byId, tick)).toMatchObject({ id: 'S2', relation: '兄姐' });
    younger.alive = false;
    expect(resolveCaregiver(child, byId, tick)).toBeNull();

    const head = makeAdult('H', 'm', 30, tick);
    byId.set('H', head);
    child.householdId = 'HH';
    const household: CivicHousehold = {
      id: 'HH',
      settlementId: 'ST1',
      headId: 'H',
      memberIds: ['C', 'H'],
      granary: 0,
      foundedTick: 0,
      fieldIds: []
    };
    expect(resolveCaregiver(child, byId, tick, [household])).toMatchObject({ id: 'H', relation: '户主' });

    // 满六岁不再需要照护人。
    const olderChild = makePerson({ id: 'C6', sex: 'f', birthTick: tick - 6 * YEAR, householdId: 'HH' });
    expect(resolveCaregiver(olderChild, byId, tick, [household])).toBeNull();
  });

  it('婴儿夭折风险：一岁以内才有，按双胎/三胎、无人照护、低健康加成', () => {
    const mother = makeAdult('F', 'f', 25, tick);
    const child = baby('C', { health: 90 });
    child.relations = [{ otherId: 'F', kind: 'mother', intensity: 80 }];
    mother.relations = [{ otherId: 'C', kind: 'child', intensity: 80 }];
    const byId = new Map<string, Person>([['F', mother], ['C', child]]);
    const base = infantMortalityRisk(child, byId, tick);
    expect(base).toBeCloseTo(0.00045, 6);
    expect(infantMortalityRisk(child, byId, tick + YEAR)).toBe(0);
    child.alive = false;
    expect(infantMortalityRisk(child, byId, tick)).toBe(0);
    child.alive = true;
    child.multipleBirth = { groupId: 'g', count: 2, index: 1 };
    expect(infantMortalityRisk(child, byId, tick)).toBeCloseTo(base + 0.0004, 6);
    child.multipleBirth = { groupId: 'g', count: 3, index: 1 };
    expect(infantMortalityRisk(child, byId, tick)).toBeCloseTo(base + 0.0009, 6);
    child.multipleBirth = undefined;
    child.health = 50;
    expect(infantMortalityRisk(child, byId, tick)).toBeCloseTo(base + 0.003, 6);
    child.health = 90;
    delete byId.get('F');
    const orphan = baby('C2', { health: 90 });
    const orphanRisk = infantMortalityRisk(orphan, new Map([['C2', orphan]]), tick);
    expect(orphanRisk).toBeCloseTo(base + 0.01, 6);
    expect(resolveCaregiver(orphan, new Map([['C2', orphan]]), tick)).toBeNull();
  });
});
