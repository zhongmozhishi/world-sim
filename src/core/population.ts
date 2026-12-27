import { ATTR_DEFS, type Person, type RelationKind, type Sex, type SkillDef } from './contracts.js';
import { RandomSource } from './rng.js';
import { TICKS_PER_YEAR } from './calendar.js';
import { type WorldMap } from './worldgen.js';
import { drawGivenName } from './naming.js';
import { areCloseKin } from './kin.js';
import { founderGenome, rollCongenitalInfertility } from './genetics.js';

const SURVIVAL_SKILLS = ['F01', 'F02', 'F03', 'F04', 'F06', 'G10', 'D03', 'C01', 'G08', 'G01', 'G02', 'G07'];
const TERTIARY_SKILLS = ['F02', 'F03', 'F04', 'F06', 'C01', 'G10', 'D03', 'G08', 'G07', 'A03', 'A04'];

export interface PopulationOptions {
  seed: number;
  count?: number;
  world: WorldMap;
  skillDefs: SkillDef[];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function pickWeightedCell(rng: RandomSource, world: WorldMap, personId: string): number {
  // Build once per call for now; population creation runs once per simulation.
  const cache = (pickWeightedCell as unknown as { cache?: { seed: number; world: WorldMap; total: number; candidates: Int32Array; cumulative: Float64Array } }).cache;
  let data = cache;
  if (!data || data.world !== world || data.seed !== world.seed) {
    const candidates: number[] = [];
    const cumulative: number[] = [];
    let total = 0;
    for (let i = 0; i < world.heights.length; i++) {
      if (world.heights[i] < world.waterLevel) continue;
      const riverPull = Math.max(0.06, 1 - world.waterDist[i] / 110);
      const w = (0.35 + world.forageCap[i]) * riverPull * riverPull;
      if (w <= 0) continue;
      total += w;
      candidates.push(i);
      cumulative.push(total);
    }
    data = { seed: world.seed, world, total, candidates: Int32Array.from(candidates), cumulative: Float64Array.from(cumulative) };
    (pickWeightedCell as unknown as { cache?: typeof data }).cache = data;
  }
  const r = rng.unit('spawn', 0, personId, 'place', 0, 0, 'cell') * data.total;
  let lo = 0;
  let hi = data.candidates.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (data.cumulative[mid] >= r) hi = mid;
    else lo = mid + 1;
  }
  return data.candidates[lo];
}

/**
 * Build the initial population. There is no village, tribe or settlement id:
 * only individuals, their bodies, sparse skills, a few real kinship ties and a location.
 */
export function createPopulation(options: PopulationOptions): Person[] {
  const { seed, world, skillDefs } = options;
  const count = options.count ?? 5000;
  const rng = new RandomSource(seed);
  const ids = new Set(skillDefs.map((s) => s.id));
  for (const id of SURVIVAL_SKILLS) if (!ids.has(id)) throw new Error(`skill catalog missing ${id}`);
  const people: Person[] = [];

  for (let i = 0; i < count; i++) {
    const id = `P${String(i + 1).padStart(6, '0')}`;
    const cell = pickWeightedCell(rng, world, id);
    const cx = cell % world.size;
    const cz = Math.floor(cell / world.size);
    const jx = rng.unit('spawn', 0, id, 'place', 1, 0, 'jx');
    const jz = rng.unit('spawn', 0, id, 'place', 2, 0, 'jz');
    const x = cx + 0.2 + jx * 0.6;
    const z = cz + 0.2 + jz * 0.6;

    const sex: Sex = rng.die('birth', 0, id, 'sex', 0, 0, 'sex', 2) === 0 ? 'f' : 'm';
    const ageU = rng.unit('birth', 0, id, 'age', 0, 0, 'years');
    const ageYears = 0.4 + Math.pow(ageU, 1.55) * 69.6;
    const birthTick = -Math.round(ageYears * TICKS_PER_YEAR);

    const attr: number[] = [];
    for (let a = 0; a < ATTR_DEFS.length; a++) {
      let score = 0;
      for (let d = 0; d < 3; d++) score += 1 + rng.die('birth', 0, id, 'attributes', a, d, 'die', 6);
      attr.push(score);
    }
    const A = (key: string) => attr[ATTR_DEFS.findIndex((d) => d.key === key)] ?? 10;
    const baseEmotions = [3300, 240, 420, 520, 2100, 210, 520, 550, 380, 820, 240, 620];
    const shake = [A('CRE'), 0, 0, A('NER'), A('EMP'), 0, 0, 0, 0, A('AGG'), 0, A('NER')];
    const emotion = baseEmotions.map((base, j) => {
      const q = Math.round(clamp(base + (shake[j] - 10) * 90 + (rng.unit('birth', 0, id, 'emotion', j, 0, 'q') - 0.5) * 460, 0, 10000));
      return q;
    });

    const skills: Person['skills'] = {};
    if (ageYears >= 6) {
      const gatherGrade = Math.round(clamp(ageYears * 0.55 + (A('DEX') - 10) * 1.1 + rng.unit('skill', 0, id, 'gather', 0, 0, 'g') * 8, 1, 62));
      skills.F01 = { grade: gatherGrade, xp: Math.round(rng.unit('skill', 0, id, 'gather', 0, 1, 'xp') * 120) };
      const extra = Math.floor(rng.unit('skill', 0, id, 'more', 0, 0, 'count') * (ageYears >= 16 ? 3 : 2));
      for (let e = 0; e < extra; e++) {
        const pick = TERTIARY_SKILLS[rng.die('skill', 0, id, 'pick', e, 0, 'name', TERTIARY_SKILLS.length)];
        if (pick === 'F01' || skills[pick]) continue;
        const grade = Math.round(clamp(ageYears * 0.32 + (A('DEX') - 10) * 0.7 + rng.unit('skill', 0, id, 'grade', e, 0, 'v') * 10, 1, 55));
        skills[pick] = { grade, xp: Math.round(rng.unit('skill', 0, id, 'grade', e, 1, 'xp') * 80) };
      }
    }

    const givenName = drawGivenName(rng, id);

    const satiety = 60 + rng.unit('birth', 0, id, 'vitals', 0, 0, 'satiety') * 24;
    const thirst = 63 + rng.unit('birth', 0, id, 'vitals', 0, 0, 'thirst') * 24;
    const health = 88 + rng.unit('birth', 0, id, 'vitals', 0, 0, 'health') * 11;
    const carryingFood = Math.floor(rng.unit('birth', 0, id, 'vitals', 0, 0, 'food') * 3);
    const person: Person = {
      id,
      name: givenName,
      givenName,
      sex,
      birthTick,
      x,
      z,
      attr,
      emotion,
      emotionLastTick: birthTick,
      skills,
      relations: [],
      alive: true,
      deathTick: null,
      deathCause: null,
      satiety,
      thirst,
      health,
      carryingFood,
      settledTick: null,
      homeCell: null,
      settlementId: null,
      householdId: null,
      bondId: null,
      targetCell: null,
      lastSettleAttemptTick: -9999,
      history: [{ tick: 0, kind: 'observed', text: '第一次出现在河谷的观测记录里。' }],
      genome: founderGenome(rng, id),
      infertility: null,
      wedding: null,
      pregnancy: null
    };
    people.push(person);
  }

  // Kinship only: immediate parents and partners. No group labels are invented here.
  const bySex: Record<Sex, Person[]> = {
    f: people.filter((p) => p.sex === 'f'),
    m: people.filter((p) => p.sex === 'm')
  };
  const ageOf = (p: Person, tick: number) => (tick - p.birthTick) / TICKS_PER_YEAR;
  const addRelation = (p: Person, otherId: string, kind: RelationKind, intensity: number) => {
    if (p.id === otherId) return;
    if (p.relations.some((r) => r.otherId === otherId && r.kind === kind)) return;
    p.relations.push({ otherId, kind, intensity });
  };
  const chooseParent = (child: Person, pool: Person[], kind: 'mother' | 'father'): { parent: Person; intensity: number } | null => {
    const childAge = ageOf(child, 0);
    if (childAge > 28) return null;
    const minAge = kind === 'mother' ? childAge + 16 : childAge + 17;
    const maxAge = kind === 'mother' ? childAge + 44 : childAge + 54;
    const candidates = pool.filter((p) => {
      const a = ageOf(p, 0);
      return a >= minAge && a <= maxAge && a <= 76;
    });
    if (candidates.length === 0) return null;
    const u = rng.unit('kin', 0, child.id, kind, 0, 0, 'pick');
    const idx = Math.min(candidates.length - 1, Math.floor(u * candidates.length));
    const parent = candidates[idx];
    const intensity = 55 + Math.round(rng.unit('kin', 0, child.id, kind, 1, 0, 'i') * 35);
    return { parent, intensity };
  };
  for (const child of people) {
    if (ageOf(child, 0) > 28) continue;
    const mom = chooseParent(child, bySex.f, 'mother');
    if (mom) {
      addRelation(child, mom.parent.id, 'mother', mom.intensity);
      addRelation(mom.parent, child.id, 'child', mom.intensity);
    }
    const dad = chooseParent(child, bySex.m, 'father');
    if (dad) {
      addRelation(child, dad.parent.id, 'father', dad.intensity);
      addRelation(dad.parent, child.id, 'child', dad.intensity);
    }
  }
  const byId = new Map(people.map((p) => [p.id, p]));
  for (const p of people) {
    const age = ageOf(p, 0);
    if (age < 16 || p.relations.some((r) => r.kind === 'partner')) continue;
    if (rng.unit('kin', 0, p.id, 'partner', 0, 0, 'wish') > 0.62) continue;
    const pool = bySex[p.sex === 'f' ? 'm' : 'f'].filter((q) => {
      const a = ageOf(q, 0);
      return (
        q.id !== p.id &&
        a >= 16 &&
        a <= 60 &&
        Math.abs(a - age) <= 13 &&
        !q.relations.some((r) => r.kind === 'partner') &&
        !areCloseKin(p, q, byId)
      );
    });
    if (pool.length === 0) continue;
    const q = pool[rng.die('kin', 0, p.id, 'partner', 0, 0, 'pick', pool.length)];
    const intensity = 55 + Math.round(rng.unit('kin', 0, p.id, 'partner', 1, 0, 'i') * 30);
    addRelation(p, q.id, 'partner', intensity);
    addRelation(q, p.id, 'partner', intensity);
  }

  // A parent-derived byname is contextual and is not inherited. Children keep the short
  // personal name that was drawn above; this display layer only disambiguates names.
  for (const p of people) {
    const father = p.relations.find((r) => r.kind === 'father');
    const mother = p.relations.find((r) => r.kind === 'mother');
    const parent = byId.get(father?.otherId ?? mother?.otherId ?? '');
    if (parent?.givenName) p.name = `${p.givenName}（${parent.givenName}之${p.sex === 'f' ? '女' : '子'}）`;
  }

  // 先天不孕：由生育力属性与遗传背景决定，初始人口按同一个新随机域名补记。
  for (const p of people) {
    if (rollCongenitalInfertility(rng, 0, p)) {
      p.infertility = { sinceTick: p.birthTick, cause: '先天' };
    }
  }

  return people;
}
