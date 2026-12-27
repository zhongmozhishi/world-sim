import { describe, expect, it } from 'vitest';
import {
  buildPersonGeneticsView,
  childGenome,
  copiesAt,
  ensureGenetics,
  founderGenome,
  geneticModifiers,
  hasValidGenome,
  maternalDeathRisk,
  postpartumInfertilityChance,
  rollFetalCount,
  GENOME_LENGTH
} from '../src/core/genetics.js';
import { RandomSource } from '../src/core/rng.js';
import { TICKS_PER_YEAR } from '../src/core/calendar.js';
import type { Person } from '../src/core/contracts.js';

/** 7 个位点各给两个等位副本；1 份 = 杂合 [1,0]，2 份 = 纯合 [1,1]。 */
function genomeWith(copies: number[]): number[] {
  return copies.flatMap((c) => (c === 2 ? [1, 1] : c === 1 ? [1, 0] : [0, 0]));
}

const neutral = {
  coldLossMultiplier: 1,
  foodLossMultiplier: 1,
  thirstLossMultiplier: 1,
  recoveryMultiplier: 1,
  conceptionMultiplier: 1,
  multipleBirthBonus: 0
};

function fakeRng(overrides: { unit?: (...args: any[]) => number; die?: (...args: any[]) => number }) {
  return {
    unit: (_d: string, _t: number, _a: string, _act: string, stepNo: number, _at: number, tag: string) =>
      overrides.unit ? overrides.unit(tag, stepNo) : 0.5,
    die: (...args: any[]) => (overrides.die ? overrides.die(args[6]) : 0)
  } as unknown as RandomSource;
}

function viewPerson(genome: number[], tick = 500): Person {
  return {
    id: 'G1',
    genome,
    infertility: { sinceTick: 120, cause: '先天' },
    attr: new Array(24).fill(10)
  } as unknown as Person;
}

describe('遗传：基因组与倍率纯函数', () => {
  it('founderGenome 是长度 14 的 0/1 数组，同 seed/同 id 可复现，不同 id 有差异', () => {
    const a = founderGenome(new RandomSource(1), 'P000001');
    const b = founderGenome(new RandomSource(1), 'P000001');
    const c = founderGenome(new RandomSource(1), 'P000002');
    expect(a).toEqual(b);
    expect(a).toHaveLength(GENOME_LENGTH);
    expect(a.every((v) => v === 0 || v === 1)).toBe(true);
    expect(c).not.toEqual(a);
    expect(hasValidGenome(a)).toBe(true);
  });

  it('hasValidGenome 拒绝缺省、短数组和非 0/1；copiesAt 对坏输入按 0 计', () => {
    expect(hasValidGenome(undefined)).toBe(false);
    expect(hasValidGenome(new Array(14).fill(0))).toBe(true);
    expect(hasValidGenome([1, 0])).toBe(false);
    expect(hasValidGenome(new Array(14).fill(2))).toBe(false);
    expect(copiesAt(undefined, 0)).toBe(0);
    expect(copiesAt(genomeWith([2, 0, 0, 0, 0, 0, 0]), 0)).toBe(2);
    expect(copiesAt(genomeWith([1, 0, 0, 0, 0, 0, 0]), 0)).toBe(1);
  });

  it('三类隐性病只在纯合时生效', () => {
    expect(geneticModifiers(genomeWith([2, 0, 0, 0, 0, 0, 0])).coldLossMultiplier).toBe(1.8);
    expect(geneticModifiers(genomeWith([0, 2, 0, 0, 0, 0, 0])).recoveryMultiplier).toBe(0.25);
    const breath = geneticModifiers(genomeWith([0, 0, 2, 0, 0, 0, 0]));
    expect(breath.foodLossMultiplier).toBe(1.12);
    expect(breath.thirstLossMultiplier).toBe(1.08);
    // 携带者（一份变异等位）不发病，也不产生任何隐性病效应。
    expect(geneticModifiers(genomeWith([1, 1, 1, 0, 0, 0, 0]))).toEqual(neutral);
  });

  it('四类数量性状按变异等位份数相加：耐寒、省耗、多育、双生', () => {
    expect(geneticModifiers(genomeWith([0, 0, 0, 2, 0, 0, 0])).coldLossMultiplier).toBe(0.8464);
    const thrift = geneticModifiers(genomeWith([0, 0, 0, 0, 2, 0, 0]));
    expect(thrift.foodLossMultiplier).toBe(0.9409);
    expect(thrift.thirstLossMultiplier).toBe(0.9409);
    expect(geneticModifiers(genomeWith([0, 0, 0, 0, 0, 2, 0])).conceptionMultiplier).toBe(1.21);
    expect(geneticModifiers(genomeWith([0, 0, 0, 0, 0, 0, 2])).multipleBirthBonus).toBe(0.036);
    expect(geneticModifiers(undefined)).toEqual(neutral);
    expect(geneticModifiers([1, 0])).toEqual(neutral);
  });
});

describe('遗传：继承、突变与旧档补种', () => {
  it('childGenome 每个位点从母/父各取一个等位（可指定索引）', () => {
    const mother = viewPerson(genomeWith([1, 0, 0, 0, 0, 0, 0]));
    const father = viewPerson(genomeWith([0, 0, 0, 0, 0, 0, 0]));
    // 母亲位点 0 取到第 0 个等位（1），父亲取第 1 个等位（0）。
    const picks = fakeRng({ die: (parent: string) => (parent === 'mother' ? 0 : 1) });
    const child = childGenome(picks, 1000, 'C000001', mother, father);
    expect(child[0]).toBe(1);
    expect(child[1]).toBe(0);
    expect(child.slice(2)).toEqual(new Array(12).fill(0));
    // 母亲取到第 1 个等位时是 0。
    const picksOther = fakeRng({ die: (parent: string) => (parent === 'mother' ? 1 : 1) });
    expect(childGenome(picksOther, 1000, 'C000001', mother, father)).toEqual(new Array(14).fill(0));
  });

  it('de novo 突变把母源等位翻转（0→1）', () => {
    const mother = viewPerson(genomeWith([0, 0, 0, 0, 0, 0, 0]));
    const father = viewPerson(genomeWith([0, 0, 0, 0, 0, 0, 0]));
    const mutatesMother = fakeRng({
      unit: (tag: string, locus: number) => (tag === 'mutM' && locus === 0 ? 0 : 0.5)
    });
    const child = childGenome(mutatesMother, 1000, 'C000002', mother, father);
    expect(child[0]).toBe(1);
    expect(child.slice(1)).toEqual(new Array(13).fill(0));
  });

  it('真实随机数下杂合母亲第一位点的变异等位约一半传给子代', () => {
    const mother = viewPerson(genomeWith([1, 0, 0, 0, 0, 0, 0]));
    const father = viewPerson(genomeWith([0, 0, 0, 0, 0, 0, 0]));
    let inherited = 0;
    for (let i = 0; i < 200; i += 1) {
      const child = childGenome(new RandomSource(42 + i), 2000, `C${i}`, mother, father);
      inherited += child[0]!;
    }
    expect(inherited).toBeGreaterThan(70);
    expect(inherited).toBeLessThan(130);
  });

  it('ensureGenetics 为没有基因组的旧人物确定性补种并补空生命周期字段', () => {
    const people = [
      { id: 'P000001' },
      { id: 'P000002', genome: [1, 0] }
    ] as unknown as Person[];
    ensureGenetics(people);
    const first = [...people[0]!.genome!];
    const second = [...people[1]!.genome!];
    expect(first).toHaveLength(GENOME_LENGTH);
    expect(first.every((v) => v === 0 || v === 1)).toBe(true);
    expect(people[0]!.pregnancy).toBeNull();
    expect(people[0]!.infertility).toBeNull();
    expect(people[0]!.wedding).toBeNull();
    delete people[0]!.genome;
    delete people[1]!.genome;
    ensureGenetics(people);
    expect(people[0]!.genome).toEqual(first);
    expect(people[1]!.genome).toEqual(second);
  });
});

describe('遗传：多胎、母婴风险与读模型', () => {
  const mother = {
    id: 'F1',
    birthTick: 0,
    attr: new Array(24).fill(10),
    genome: genomeWith([0, 0, 0, 0, 0, 0, 0])
  } as unknown as Person;

  it('rollFetalCount 阈值：低于概率才多胎，triplet 子掷决定 2 或 3', () => {
    expect(rollFetalCount(fakeRng({ unit: (tag: string) => (tag === 'count' ? 0.5 : 0.5) }), 6000, mother)).toBe(1);
    expect(rollFetalCount(fakeRng({ unit: (tag: string) => (tag === 'count' ? 0.001 : 0.5) }), 6000, mother)).toBe(2);
    expect(rollFetalCount(fakeRng({ unit: (tag: string) => (tag === 'count' ? 0.001 : 0.05) }), 6000, mother)).toBe(3);
    const twinRich = { ...mother, genome: genomeWith([0, 0, 0, 0, 0, 0, 2]) } as Person;
    // 多胎概率加成确实提高阈值；同一 count 掷在 .04 时只有带两份双生等位者命中。
    expect(rollFetalCount(fakeRng({ unit: (tag: string) => (tag === 'count' ? 0.04 : 0.5) }), 6000, mother)).toBe(1);
    expect(rollFetalCount(fakeRng({ unit: (tag: string) => (tag === 'count' ? 0.04 : 0.5) }), 6000, twinRich)).toBe(2);
  });

  it('难产风险随胎数、低体质/生育力、年龄递增并夹在 [0.001, 0.25]', () => {
    const at25 = 25 * TICKS_PER_YEAR;
    const base = maternalDeathRisk(mother, 1, at25);
    expect(base).toBeGreaterThan(0.003);
    expect(maternalDeathRisk(mother, 2, at25)).toBeGreaterThan(base);
    expect(maternalDeathRisk(mother, 3, at25)).toBeGreaterThan(maternalDeathRisk(mother, 2, at25));
    const old = { ...mother, birthTick: -40 * TICKS_PER_YEAR } as Person;
    expect(maternalDeathRisk(old, 1, at25)).toBeGreaterThan(base);
    const frail = { ...mother, attr: mother.attr.map((v, i) => (i === 1 ? 1 : i === 5 ? 1 : v)) } as Person;
    expect(maternalDeathRisk(frail, 1, at25)).toBeGreaterThan(base);
    expect(maternalDeathRisk(frail, 30, 10_000_000)).toBeLessThanOrEqual(0.25);
  });

  it('产后不孕概率与体质、多胎相关；有记录时读模型给出先天/产后标签', () => {
    const mild = postpartumInfertilityChance(mother, 1);
    expect(postpartumInfertilityChance(mother, 2)).toBeGreaterThan(mild);
    const frail = { ...mother, attr: mother.attr.map((v, i) => (i === 1 ? 1 : v)) } as Person;
    expect(postpartumInfertilityChance(frail, 1)).toBeGreaterThan(mild);
    expect(postpartumInfertilityChance(frail, 30)).toBeLessThanOrEqual(0.1);

    const view = buildPersonGeneticsView(viewPerson(genomeWith([2, 1, 2, 0, 2, 1, 2])), 500);
    expect(view.tick).toBe(500);
    expect(view.loci).toHaveLength(7);
    expect(view.loci[0]!.status).toBe('affected');
    expect(view.loci[1]!.status).toBe('carrier');
    expect(view.loci[2]!.status).toBe('affected');
    expect(view.conditions.map((c) => `${c.key}:${c.kind}`)).toEqual(['cold:affected', 'blood:carrier', 'breath:affected']);
    expect(view.traits.map((t) => `${t.key}:${t.copies}`)).toEqual(['thrift:2', 'fecund:1', 'twin:2']);
    expect(view.modifiers).toEqual(geneticModifiers(genomeWith([2, 1, 2, 0, 2, 1, 2])));
    expect(view.infertility).toMatchObject({ cause: '先天', sinceTick: 120 });
    expect(view.infertility!.sinceLabel.length).toBeGreaterThan(0);
    const healthy = { ...viewPerson(genomeWith([0, 0, 0, 0, 0, 0, 0])), infertility: null } as Person;
    expect(buildPersonGeneticsView(healthy, 500).infertility).toBeNull();
  });

  it('开局前出生的先天不孕者带负 sinceTick：给开局前标签，不抛错', () => {
    const bornBefore = viewPerson(genomeWith([0, 0, 0, 0, 0, 0, 0]));
    bornBefore.infertility = { sinceTick: -2 * TICKS_PER_YEAR, cause: '先天' };
    const view = buildPersonGeneticsView(bornBefore, 500);
    expect(view.infertility).toMatchObject({ cause: '先天', sinceTick: -2 * TICKS_PER_YEAR });
    expect(view.infertility?.sinceLabel).toBe('开局前约 2.0 年');
  });
});
