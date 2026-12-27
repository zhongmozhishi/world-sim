/**
 * 第五阶段·照护：照护人、无人照护的损耗、婴儿夭折风险。
 *
 * 全部是只读判断与纯函数；真正扣血、写史由 simulation.stepPerson 完成。
 * 照护人不落盘，每次从现存的亲属关系与家户册现算，因此不会和死亡/分户脱节。
 */
import { ageYearsAt } from './calendar.js';
import type { CivicHousehold } from './civ.js';
import type { Person } from './contracts.js';

/** 需要照护的年龄上限（岁）。 */
export const CARE_AGE_YEARS = 6;
/** 无人照护时每小时的额外健康损耗。 */
export const NEGLECT_LOSS_PER_HOUR = 0.35;
/** 满一周岁之前的每日夭折基础概率。 */
export const INFANT_MORTALITY_BASE_PER_DAY = 0.00045;

export interface CaregiverRef {
  id: string;
  name: string;
  relation: '母亲' | '父亲' | '兄姐' | '户主';
  alive: boolean;
}

/** 活着且已成年的兄姐/户主可充当照护人。 */
function isAdult(p: Person, tick: number): boolean {
  return p.alive && ageYearsAt(p.birthTick, tick) >= 16;
}

/**
 * 找一个未成年孩子的照护人：活着母亲 → 活着父亲 → 最年长的成年活着兄姐 →
 * 同户的活着成年户主；都没有则 null。已成年者本身不需要照护人，返回 null。
 */
export function resolveCaregiver(
  child: Person,
  byId: Map<string, Person>,
  tick: number,
  households: CivicHousehold[] = []
): CaregiverRef | null {
  if (ageYearsAt(child.birthTick, tick) >= CARE_AGE_YEARS) return null;

  for (const kind of ['mother', 'father'] as const) {
    const rel = child.relations.find((r) => r.kind === kind);
    const parent = rel ? byId.get(rel.otherId) : undefined;
    if (parent?.alive) {
      return { id: parent.id, name: parent.name, relation: kind === 'mother' ? '母亲' : '父亲', alive: true };
    }
  }

  // 成年兄姐：从父母两边的 child 关系里找，按年龄从大到小（birthTick 升序），再按 id 稳定排序。
  const siblingIds = new Set<string>();
  for (const rel of child.relations) {
    if (rel.kind !== 'mother' && rel.kind !== 'father') continue;
    const parent = byId.get(rel.otherId);
    if (!parent) continue;
    for (const down of parent.relations) {
      if (down.kind === 'child' && down.otherId !== child.id) siblingIds.add(down.otherId);
    }
  }
  const siblings = [...siblingIds]
    .map((id) => byId.get(id))
    .filter((p): p is Person => !!p && isAdult(p, tick))
    .sort((a, b) => a.birthTick - b.birthTick || a.id.localeCompare(b.id));
  if (siblings[0]) {
    return { id: siblings[0].id, name: siblings[0].name, relation: '兄姐', alive: true };
  }

  if (child.householdId) {
    const household = households.find(
      (h) => h.id === child.householdId && h.memberIds.includes(child.id)
    );
    const head = household ? byId.get(household.headId) : undefined;
    if (head && head.id !== child.id && isAdult(head, tick)) {
      return { id: head.id, name: head.name, relation: '户主', alive: true };
    }
  }
  return null;
}

/** 每日黎明对未满一周岁婴儿掷的夭折风险。多胎、无人照护、低健康会加成。 */
export function infantMortalityRisk(
  child: Person,
  byId: Map<string, Person>,
  tick: number,
  households: CivicHousehold[] = []
): number {
  if (!child.alive) return 0;
  const age = ageYearsAt(child.birthTick, tick);
  if (age < 0 || age >= 1) return 0;
  let risk = INFANT_MORTALITY_BASE_PER_DAY;
  const count = child.multipleBirth?.count ?? 1;
  if (count === 2) risk += 0.0004;
  else if (count >= 3) risk += 0.0009;
  if (resolveCaregiver(child, byId, tick, households) === null) risk += 0.01;
  if (child.health < 60) risk += 0.003;
  return risk;
}
