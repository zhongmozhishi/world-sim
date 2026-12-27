/**
 * 第 60 轮「生计」的分工规则：谁能有主业、怎么定主业、什么时候还得靠采集兜底。
 * 第 61 轮加「渔户」（F03）：捕鱼成为与狩猎、农耕并列的专门行当。
 * 纯规则模块，不碰 RNG：由 simulation.ts 在每日 dawn 调 ensureOccupations，
 * 在 act 里用 shouldForage 决定是否照旧 tryForage。
 */
import { ageYearsAt } from './calendar.js';
import type { Person } from './contracts.js';
import {
  OCCUPATION_KINDS,
  OCCUPATION_LABELS,
  appendLivelihoodLedger,
  type OccupationKind,
  type OccupationRecord
} from './livelihood.js';
import type { WorldSimulation } from './simulation.js';

/** 有主业的最低年龄（周岁）。 */
export const OCCUPATION_MIN_AGE = 16;

/** 有主业的人，存粮低于这个数才允许按旧规矩出去采集兜底。 */
export const SUBSISTENCE_FORAGE_AT = 8;

/** 手艺类技能：任一达到 1 级即定为匠人（顺序固定，保证确定性）。 */
const ARTISAN_SKILLS = ['L02', 'L06', 'L04', 'L05'] as const;

function hasSkillGrade(person: Person, skillId: string): boolean {
  const entry = person.skills?.[skillId];
  return !!entry && Number.isFinite(entry.grade) && entry.grade >= 1;
}

/**
 * 能否有主业：活着、已定居、有家户可挂、不在役债劳、年满 16 周岁。
 * 与 civ.ts 的「自由成人」同口径，但额外要求 householdId 非空
 * （分工按户进行；清理时 householdId 为空的旧条目也一并删掉）。
 */
export function isEligibleForOccupation(person: Person | null | undefined, T: number): boolean {
  if (!person || !person.alive) return false;
  if (person.settledTick == null || !person.householdId) return false;
  if (person.bondId != null) return false;
  return ageYearsAt(person.birthTick, T) >= OCCUPATION_MIN_AGE;
}

/**
 * 按已有技能选主业，纯函数、不用 RNG：
 * 手艺（L02/L06/L04/L05 任一 >=1）→ artisan；F02 → hunter；F03 → fisher；F04 → farmer；F01 → forager；否则 laborer。
 * 顺序是「越专门越优先」：F01 野生采集几乎人人都会（新手很快练到 1 级），
 * 若排在狩猎/捕鱼/农耕之前，猎户、渔户和农人永远不会被选出来。
 * 给还没主业的人用；已有主业的人由 ensureOccupations 决定是否改行（见下）。
 */
export function chooseOccupation(person: Person): OccupationKind {
  if (ARTISAN_SKILLS.some((id) => hasSkillGrade(person, id))) return 'artisan';
  if (hasSkillGrade(person, 'F02')) return 'hunter';
  if (hasSkillGrade(person, 'F03')) return 'fisher';
  if (hasSkillGrade(person, 'F04')) return 'farmer';
  if (hasSkillGrade(person, 'F01')) return 'forager';
  return 'laborer';
}

export interface OccupationView {
  job: OccupationKind;
  label: string;
  sinceTick: number;
}

/** 读一个人的主业视图（中文名）；没有主业返回 null。返回的是副本，改了不影响状态。 */
export function occupationOf(sim: WorldSimulation, personId: string): OccupationView | null {
  const rec = sim.civ?.livelihood?.occupations?.[personId];
  if (!rec || !OCCUPATION_KINDS.includes(rec.job)) return null;
  return { job: rec.job, label: OCCUPATION_LABELS[rec.job], sinceTick: rec.sinceTick };
}

function personFinder(sim: WorldSimulation): (id: string) => Person | undefined {
  // sim.people 是权威名单（getPersonById 的 byId 只在构造/读档时建，测试常直接改 people）；
  // 找不到时再退回 getPersonById，兼容只带查询方法的替身。
  const map = new Map<string, Person>();
  const people = Array.isArray(sim.people) ? sim.people : [];
  for (const p of people) {
    if (p && typeof p.id === 'string') map.set(p.id, p);
  }
  return (id: string) => {
    const found = map.get(id);
    if (found) return found;
    return typeof sim.getPersonById === 'function' ? (sim.getPersonById(id) ?? undefined) : undefined;
  };
}

/**
 * 每日 dawn 调一次：清掉不再合格的主业，再逐户补齐分工。
 *
 * 户内分工（households 顺序、memberIds 顺序，和 civ.chosenFieldWorker 同序）：
 *  - 有田的户（fieldIds 非空，或 civ.fields 里有记到该户名下）若没有任何 farmer 主业成员，
 *    把户内第一个合格自由成人定为 farmer（原先分了别的也改过来，sinceTick=T）；
 *  - 还没有主业的合格成员按 chooseOccupation 分配；
 *  - 已有专门主业（fisher/farmer/hunter/artisan）且仍合格的人不改行；
 *  - 已有 forager/laborer 的人若后来学会了专门手艺（chooseOccupation 给出 artisan/hunter/fisher/farmer），
 *    当日 dawn 改行、记一条 job 账。没有这条例，开局几乎人人 F01 的旧分工永不变：
 *    真实 5000 人跑到 T+1440 仍是 0 猎户、0 匠人（第 60 轮实测）。
 *  - 无田的户不强制 farmer。
 * 每次真正新增或改职追加一条 kind='job' 的生计账；清理条目不记账。
 *
 * 确定性、不调用 RNG；返回本次新增/改职的人数（只清理时为 0）。第二次用同一 T 调用返回 0，
 * 账和主业都不再变。有改动时 sim.revision++（清掉旧条目也算改动）。
 */
export function ensureOccupations(sim: WorldSimulation, T: number): number {
  const state = sim.civ?.livelihood;
  if (!state || !state.occupations) return 0;
  const occupations = state.occupations;
  const find = personFinder(sim);
  let dirty = false;

  // 1) 清理：人没了、死了、不再定居、未成年、离户或在役债劳。
  for (const pid of Object.keys(occupations)) {
    if (!isEligibleForOccupation(find(pid), T)) {
      delete occupations[pid];
      dirty = true;
    }
  }

  const fields = Array.isArray(sim.civ.fields) ? sim.civ.fields : [];
  const households = Array.isArray(sim.civ.households) ? sim.civ.households : [];
  let changed = 0;

  const recordJob = (householdId: string, settlementId: string, person: Person, job: OccupationKind) => {
    occupations[person.id] = { job, sinceTick: T };
    appendLivelihoodLedger(state, {
      tick: T,
      settlementId,
      householdId,
      kind: 'job',
      note: `${person.name} 成了${OCCUPATION_LABELS[job]}`
    });
    changed++;
    dirty = true;
  };

  // 2) 逐户分工。
  for (const h of households) {
    if (!h || !Array.isArray(h.memberIds)) continue;
    // 户内合格自由成人；以 person.householdId 为准（memberIds 过期时不算这户的人）。
    const eligible: Person[] = [];
    for (const pid of h.memberIds) {
      const person = find(pid);
      if (!person || !isEligibleForOccupation(person, T)) continue;
      if (person.householdId !== h.id) continue;
      if (!eligible.includes(person)) eligible.push(person);
    }
    if (eligible.length === 0) continue;

    const hasLand = (h.fieldIds?.length ?? 0) > 0 || fields.some((f) => f && f.householdId === h.id);
    const hasFarmer = eligible.some((p) => occupations[p.id]?.job === 'farmer');

    // 有田却没人主农：第一个合格自由成人顶上（已有别的职业也改）。
    if (hasLand && !hasFarmer) {
      const head = eligible[0];
      if (occupations[head.id]?.job !== 'farmer') recordJob(h.id, h.settlementId, head, 'farmer');
    }

    // 其余没主业的人按技能补；已有专门主业的人不动；采食者/杂工学会专门手艺则改行。
    for (const person of eligible) {
      const rec = occupations[person.id];
      const preferred = chooseOccupation(person);
      if (!rec) {
        recordJob(h.id, h.settlementId, person, preferred);
        continue;
      }
      if (rec.job !== 'forager' && rec.job !== 'laborer') continue;
      if (preferred === 'artisan' || preferred === 'hunter' || preferred === 'fisher' || preferred === 'farmer') {
        recordJob(h.id, h.settlementId, person, preferred);
      }
    }
  }

  if (dirty) sim.revision = (sim.revision ?? 0) + 1;
  return changed;
}

/**
 * act() 里替代原来的 `if (age >= 6) this.tryForage(p, T)`：
 *  - 不到 6 岁：不采；
 *  - 未定居、未成年人、在役债劳、还没有主业：照旧能采（原有散居/孩子行为不变）；
 *  - 主业是采食者：照旧采（上限仍由 tryForage 的 18 份把关）；
 *  - 其他有主业的人：只有存粮不足 SUBSISTENCE_FORAGE_AT 份时才去采，平时把时间让给主业。
 */
export function shouldForage(sim: WorldSimulation, person: Person, age: number): boolean {
  if (!(age >= 6)) return false;
  if (person.settledTick == null) return true;
  if (age < OCCUPATION_MIN_AGE) return true;
  if (person.bondId != null) return true;
  const rec: OccupationRecord | undefined = sim.civ?.livelihood?.occupations?.[person.id];
  if (!rec || !OCCUPATION_KINDS.includes(rec.job)) return true;
  if (rec.job === 'forager') return true;
  return person.carryingFood < SUBSISTENCE_FORAGE_AT;
}
