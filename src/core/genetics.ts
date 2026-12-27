/**
 * 第五阶段·遗传：显式二倍体位点、隐性遗传病与数量性状。
 *
 * 7 个位点 × 2 个等位，按位点顺序平铺为长度 14 的 0/1 数组：
 *   0 寒脉症 cold   — 纯合时受寒损血 ×1.8
 *   1 虚血症 blood  — 纯合时自然回血 ×0.25
 *   2 喘促症 breath — 纯合时耗粮 ×1.12、耗水 ×1.08
 *   3 耐寒 hardy    — 每个变异等位：受寒损血 ×0.92
 *   4 省耗 thrift   — 每个变异等位：耗粮、耗水 ×0.97
 *   5 多育 fecund   — 每个变异等位：受孕概率 ×1.10
 *   6 双生 twin     — 每个变异等位：多胎概率加成
 *
 * 前三个是隐性病（携带者不发病），后四个是加性数量性状。这里是纯函数，
 * 不持有状态、不调用 Math.random；随机只在补种、继承与突变时用调用方 rng。
 */
import { ageYearsAt, formatTick, formatYearSpan } from './calendar.js';
import { createHash } from 'node:crypto';
import type {
  GeneticLocusView,
  Person,
  PersonGeneticsView
} from './contracts.js';
import { RandomSource } from './rng.js';

export const GENETIC_LOCI = [
  { key: 'cold', label: '寒脉症', kind: 'condition', description: '隐性遗传病；纯合时受寒损血 ×1.8。' },
  { key: 'blood', label: '虚血症', kind: 'condition', description: '隐性遗传病；纯合时自然回血 ×0.25。' },
  { key: 'breath', label: '喘促症', kind: 'condition', description: '隐性遗传病；纯合时耗粮 ×1.12、耗水 ×1.08。' },
  { key: 'hardy', label: '耐寒', kind: 'trait', description: '加性性状；每个变异等位使受寒损血 ×0.92。' },
  { key: 'thrift', label: '省耗', kind: 'trait', description: '加性性状；每个变异等位使耗粮、耗水 ×0.97。' },
  { key: 'fecund', label: '多育', kind: 'trait', description: '加性性状；每个变异等位使受孕概率 ×1.10。' },
  { key: 'twin', label: '双生', kind: 'trait', description: '加性性状；每个变异等位提高多胎概率。' }
] as const;

export type GeneticLocusKey = (typeof GENETIC_LOCI)[number]['key'];
export const GENOME_LOCI_COUNT = GENETIC_LOCI.length;
export const GENOME_LENGTH = GENOME_LOCI_COUNT * 2;

/** 初始建群时每个位点变异等位的概率。 */
export const FOUNDER_VARIANT_RATES: readonly number[] = [0.04, 0.035, 0.03, 0.32, 0.25, 0.3, 0.14];

export const DE_NOVO_MUTATION_RATE = 0.002;
export const TWIN_BASE_CHANCE = 0.012;
export const TWIN_RATE_PER_COPY = 0.018;
export const TRIPLET_SHARE = 0.06;

export interface GeneticModifiers {
  coldLossMultiplier: number;
  foodLossMultiplier: number;
  thirstLossMultiplier: number;
  recoveryMultiplier: number;
  conceptionMultiplier: number;
  multipleBirthBonus: number;
}

const NEUTRAL_MODIFIERS: GeneticModifiers = {
  coldLossMultiplier: 1,
  foodLossMultiplier: 1,
  thirstLossMultiplier: 1,
  recoveryMultiplier: 1,
  conceptionMultiplier: 1,
  multipleBirthBonus: 0
};

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** 该位点两个等位之和（0、1 或 2）。缺失/坏基因组按 0 处理。 */
export function copiesAt(genome: number[] | undefined, locusIndex: number): number {
  if (!genome || genome.length < GENOME_LENGTH) return 0;
  return (genome[locusIndex * 2] ? 1 : 0) + (genome[locusIndex * 2 + 1] ? 1 : 0);
}

export function hasValidGenome(genome: number[] | undefined): genome is number[] {
  return (
    Array.isArray(genome) &&
    genome.length === GENOME_LENGTH &&
    genome.every((v) => v === 0 || v === 1)
  );
}

/** 把位点表里所有可遗传的效应乘起来。未给基因组时全部为 1。 */
export function geneticModifiers(genome: number[] | undefined): GeneticModifiers {
  if (!hasValidGenome(genome)) return { ...NEUTRAL_MODIFIERS };
  const cold = copiesAt(genome, 0);
  const blood = copiesAt(genome, 1);
  const breath = copiesAt(genome, 2);
  const hardy = copiesAt(genome, 3);
  const thrift = copiesAt(genome, 4);
  const fecund = copiesAt(genome, 5);
  const twin = copiesAt(genome, 6);

  let coldLoss = 1;
  let food = 1;
  let thirst = 1;
  let recovery = 1;
  let conception = 1;
  if (cold === 2) coldLoss *= 1.8;
  if (blood === 2) recovery *= 0.25;
  if (breath === 2) {
    food *= 1.12;
    thirst *= 1.08;
  }
  coldLoss *= 0.92 ** hardy;
  food *= 0.97 ** thrift;
  thirst *= 0.97 ** thrift;
  conception *= 1.1 ** fecund;

  return {
    coldLossMultiplier: round6(coldLoss),
    foodLossMultiplier: round6(food),
    thirstLossMultiplier: round6(thirst),
    recoveryMultiplier: round6(recovery),
    conceptionMultiplier: round6(conception),
    multipleBirthBonus: round6(twin * TWIN_RATE_PER_COPY)
  };
}

/** 是否已明确记录不孕（先天或产后）。 */
export function isInfertile(person: Person): boolean {
  return person.infertility != null;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * 一次分娩的胎儿数：1 常规、2 双生、3 三生。只在孕期开始时掷一次：
 * 基础 1.2%，每份双生等位 +1.8%，高生育力与 20–38 岁略加成；命中多胎后
 * 再以小概率取三生。概率随时代变化会自然改变人口规模，故上限 0.25。
 */
export function rollFetalCount(
  rng: RandomSource,
  tick: number,
  mother: Person
): number {
  const mods = geneticModifiers(mother.genome);
  const age = ageYearsAt(mother.birthTick, tick);
  const fer = mother.attr[5] ?? 10;
  const chance = clamp(
    TWIN_BASE_CHANCE +
      mods.multipleBirthBonus +
      (age >= 20 && age <= 38 ? 0.004 : 0) +
      Math.max(0, fer - 10) * 0.0015,
    0,
    0.25
  );
  const roll = rng.unit('genome', tick, mother.id, 'fetal', 0, 0, 'count');
  if (!(roll < chance)) return 1;
  const triplet = rng.unit('genome', tick, mother.id, 'fetal', 1, 0, 'triplet') < TRIPLET_SHARE;
  return triplet ? 3 : 2;
}

/** 给初始人口一个显式、可按 seed 复现的 founder 基因组（0=参考、1=变异）。 */
export function founderGenome(rng: RandomSource, id: string): number[] {
  const genome: number[] = [];
  for (let locus = 0; locus < GENOME_LOCI_COUNT; locus += 1) {
    for (let copy = 0; copy < 2; copy += 1) {
      const draw = rng.unit('genome', 0, id, 'founder', locus, copy, 'allele');
      genome.push(draw < FOUNDER_VARIANT_RATES[locus]! ? 1 : 0);
    }
  }
  return genome;
}

function pickAllele(
  rng: RandomSource,
  tick: number,
  childId: string,
  locus: number,
  parent: 'mother' | 'father'
): number {
  const pick = rng.die('genome', tick, childId, 'inherit', locus, 0, parent, 2);
  return pick;
}

/**
 * 孟德尔遗传：每个位点从母亲与父亲各取一个等位（各 1/2），再过一遍小概率突变。
 * 缺父亲或父母基因组缺失时，缺失一侧按该位点的建群基线取随机等位。
 */
export function childGenome(
  rng: RandomSource,
  tick: number,
  childId: string,
  mother: Person,
  father: Person | null
): number[] {
  const genome: number[] = [];
  for (let locus = 0; locus < GENOME_LOCI_COUNT; locus += 1) {
    const motherPick = pickAllele(rng, tick, childId, locus, 'mother');
    let fromMother = mother.genome && hasValidGenome(mother.genome)
      ? mother.genome[locus * 2 + motherPick]!
      : rng.unit('genome', tick, childId, 'founder', locus, 0, 'allele') < FOUNDER_VARIANT_RATES[locus]! ? 1 : 0;
    const fatherPick = pickAllele(rng, tick, childId, locus, 'father');
    let fromFather = father?.genome && hasValidGenome(father.genome)
      ? father.genome[locus * 2 + fatherPick]!
      : rng.unit('genome', tick, childId, 'founder', locus, 1, 'allele') < FOUNDER_VARIANT_RATES[locus]! ? 1 : 0;
    if (rng.unit('genome', tick, childId, 'inherit', locus, 0, 'mutM') < DE_NOVO_MUTATION_RATE) {
      fromMother = fromMother === 1 ? 0 : 1;
    }
    if (rng.unit('genome', tick, childId, 'inherit', locus, 1, 'mutF') < DE_NOVO_MUTATION_RATE) {
      fromFather = fromFather === 1 ? 0 : 1;
    }
    genome.push(fromMother, fromFather);
  }
  return genome;
}

/**
 * 旧存档/旧人物没有 genome 时，按 id 确定性地补一份 founder 基因组。
 * 不引用 rng，所以同一个 id 得到同一份基因组；补种不改其他随机流。
 */
export function ensureGenetics(people: Person[]): void {
  for (const person of people) {
    if (!hasValidGenome(person.genome)) {
      const digest = createHash('sha256').update(`world-sim:genome:${person.id}`).digest();
      let value = 0n;
      for (let i = 0; i < 8; i += 1) value = (value << 8n) | BigInt(digest[i]!);
      person.genome = founderGenome(new RandomSource(value), person.id);
    }
    if (person.pregnancy === undefined) person.pregnancy = null;
    if (person.infertility === undefined) person.infertility = null;
    if (person.wedding === undefined) person.wedding = null;
  }
}

/** 默认先天性不孕概率：生育力低、携带双生/多育等位者略低，基础约 4.5%。 */
export function congenitalInfertilityChance(person: Person): number {
  const fer = person.attr[5] ?? 10;
  const fecund = copiesAt(person.genome, 5);
  const twin = copiesAt(person.genome, 6);
  return clamp(0.045 + (10 - fer) * 0.006 - fecund * 0.004 - twin * 0.003, 0.012, 0.16);
}

export function rollCongenitalInfertility(
  rng: RandomSource,
  tick: number,
  person: Person
): boolean {
  const chance = congenitalInfertilityChance(person);
  return rng.unit('genome', tick, person.id, 'infertility', 0, 0, 'congenital') < chance;
}

/** 难产概率（每次分娩一名母亲只掷一次）：多胎与低体质/低生育力会提高。 */
export function maternalDeathRisk(mother: Person, childCount: number, tick: number): number {
  const con = mother.attr[1] ?? 10;
  const fer = mother.attr[5] ?? 10;
  let risk = 0.0035 + (10 - con) * 0.0005 + (10 - fer) * 0.00025;
  if (childCount === 2) risk += 0.008;
  if (childCount >= 3) risk += 0.02;
  const age = ageYearsAt(mother.birthTick, tick);
  if (age >= 35) risk += 0.003;
  return clamp(risk, 0.001, 0.25);
}

/** 不依赖 tick 的产褥并发症概率；身体越弱越高。 */
export function postpartumInfertilityChance(mother: Person, childCount: number): number {
  const con = mother.attr[1] ?? 10;
  const base = 0.018 + Math.max(0, 10 - con) * 0.002;
  return clamp(base + (childCount >= 2 ? 0.012 : 0), 0, 0.1);
}

function genotypeLabel(copies: number, kind: 'condition' | 'trait'): string {
  const allele = copies === 0 ? '常用等位 / 常用等位' : copies === 1 ? '常用等位 / 变异等位' : '变异等位 / 变异等位';
  return `${allele}${kind === 'condition' && copies === 2 ? '（纯合）' : ''}`;
}

function statusFor(copies: number, kind: 'condition' | 'trait'): GeneticLocusView['status'] {
  if (kind === 'condition') return copies === 2 ? 'affected' : copies === 1 ? 'carrier' : 'reference';
  return copies === 0 ? 'reference' : copies === 1 ? 'minor' : 'max';
}

function statusLabelFor(copies: number, kind: 'condition' | 'trait'): string {
  if (kind === 'condition') return copies === 2 ? '患病' : copies === 1 ? '携带' : '未携带';
  return copies === 0 ? '未携带' : copies === 1 ? '一份变异等位' : '两份变异等位';
}

/** 只读遗传读模型：七个位点、疾病/性状摘要、五个效应倍率与不孕记录。 */
export function buildPersonGeneticsView(person: Person, tick: number): PersonGeneticsView {
  const mods = geneticModifiers(person.genome);
  const loci: GeneticLocusView[] = GENETIC_LOCI.map((def, index) => {
    const copies = copiesAt(person.genome, index);
    return {
      key: def.key,
      label: def.label,
      kind: def.kind,
      genotypeLabel: genotypeLabel(copies, def.kind),
      status: statusFor(copies, def.kind),
      statusLabel: statusLabelFor(copies, def.kind),
      description: def.description
    };
  });
  const conditions: PersonGeneticsView['conditions'] = [];
  const traits: PersonGeneticsView['traits'] = [];
  for (let i = 0; i < GENETIC_LOCI.length; i += 1) {
    const def = GENETIC_LOCI[i]!;
    const copies = copiesAt(person.genome, i);
    if (def.kind === 'condition') {
      if (copies === 2) conditions.push({ key: def.key, label: def.label, kind: 'affected' });
      else if (copies === 1) conditions.push({ key: def.key, label: def.label, kind: 'carrier' });
    } else if (copies > 0) {
      traits.push({ key: def.key, label: def.label, copies, description: def.description });
    }
  }
  const infertility = person.infertility
    ? {
        cause: person.infertility.cause,
        sinceTick: person.infertility.sinceTick,
        sinceLabel: formatInfertilitySince(person.infertility.sinceTick)
      }
    : null;
  return { tick, loci, conditions, traits, modifiers: mods, infertility };
}

/** 先天不孕可能追溯到开局之前（初始人口的 birthTick 为负），不能直接交给只接受非负 tick 的 formatTick。 */
export function formatInfertilitySince(sinceTick: number): string {
  return sinceTick < 0 ? `开局前约 ${formatYearSpan(Math.abs(sinceTick))}` : formatTick(sinceTick);
}
