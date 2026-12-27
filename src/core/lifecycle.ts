/**
 * 第四阶段·生息：婚配、受孕与出生。
 *
 * 纯核心模块：不持有状态、不读时钟、不调用 Math.random。所有随机量都由调用方传入的
 * 无状态 RandomSource 按 domain/tick/actor/action/step/attempt/tag 现取；同一 tick 与
 * 同一份状态重复调用，结果一致。顺序约定：婚配候选池按 `ctx.people` 当前数组顺序，
 * 受孕与生产也按 `ctx.people` 顺序遍历，因此调用方只需保证 people 顺序稳定。
 */
import type { CivicHousehold } from './civ.js';
import { ageYearsAt, formatTick } from './calendar.js';
import type { LifecycleState, Person } from './contracts.js';
import { childGenome, geneticModifiers, isInfertile, rollCongenitalInfertility, rollFetalCount } from './genetics.js';
import { areCloseKin } from './kin.js';
import { drawGivenName } from './naming.js';
import type { RandomSource } from './rng.js';

export const MARRIAGE_CHECK_INTERVAL_DAYS = 7;
export const MARRIAGE_MIN_AGE = 16;
export const MARRIAGE_MAX_AGE = 60;
export const MARRIAGE_MAX_AGE_GAP = 13;
export const CONCEPTION_INTERVAL_DAYS = 30;
export const CONCEPTION_CHANCE = 0.16; // 每 30 天一次受孕判定
export const GESTATION_DAYS = 270;
export const GESTATION_TICKS = 6480; // 270 * 24
export const CHILDBEARING_MIN_AGE = 16;
export const CHILDBEARING_MAX_AGE = 45;

/** 一次婚配意向判定的门槛：unit > 0.16（约 84%）表示本轮无意寻找伴侣。 */
const MARRIAGE_WISH_LIMIT = 0.16;
/** 同意门槛：unit > 0.38 视为同意（约 62% 接受），否则本轮跳过。 */
const MARRIAGE_ACCEPT_LIMIT = 0.38;
const PARTNER_INTENSITY_MIN = 55;
const PARTNER_INTENSITY_SPAN = 30;

const TICKS_PER_DAY = 24;
const ATTR_COUNT = 24;
const EMOTION_COUNT = 12;
const ATTR_MIN = 3;
const ATTR_MAX = 18;
const ATTR_DEFAULT = 10;
const EMOTION_MIN = 0;
const EMOTION_MAX = 10000;
const EMOTION_DEFAULT = 5000;
const KIN_INTENSITY_MIN = 70;
const KIN_INTENSITY_SPAN = 25;

const CHILD_PLACE_JITTER = 0.2; // 以母亲位置为中心，±0.2
const CHILD_MIN_COORD = 0.01;

export interface LifecycleContext {
  people: Person[];
  byId: Map<string, Person>;
  households: CivicHousehold[];
  rng: RandomSource;
  tick: number;
  /** { nextPersonNumber, marriages, births } */
  state: LifecycleState;
  worldSize: number;
}
export interface PartnershipRecord {
  aId: string;
  bId: string;
  intensity: number;
}
export interface ConceptionRecord {
  motherId: string;
  otherParentId: string;
  dueTick: number;
}
export interface BirthRecord {
  child: Person;
  motherId: string;
  fatherId: string | null;
}

/** 婚配检查日：每 7 天的午夜（tick > 0 且为 24*7 的整数倍）。 */
export function isMarriageCheckTick(tick: number): boolean {
  return tick > 0 && tick % (TICKS_PER_DAY * MARRIAGE_CHECK_INTERVAL_DAYS) === 0;
}

/** 受孕检查日：每 30 天的午夜（tick > 0 且为 24*30 的整数倍）。 */
export function isConceptionCheckTick(tick: number): boolean {
  return tick > 0 && tick % (TICKS_PER_DAY * CONCEPTION_INTERVAL_DAYS) === 0;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** 从 relations 的 partner 记录里找出仍活着的伴侣；已故者的旧记录不算。 */
function livingPartner(person: Person, byId: Map<string, Person>): Person | null {
  for (const relation of person.relations) {
    if (relation.kind !== 'partner') continue;
    const other = byId.get(relation.otherId);
    if (other && other.alive) return other;
  }
  return null;
}

/** 婚配基础资格：活着、年龄在 [16, 60]、有非 null 的同聚落、没有活着伴侣、本轮未被配走。 */
function isMarriageEligible(
  person: Person,
  byId: Map<string, Person>,
  tick: number,
  engaged: Set<string>
): boolean {
  if (!person.alive) return false;
  if (engaged.has(person.id)) return false;
  if (person.settlementId === null) return false;
  const age = ageYearsAt(person.birthTick, tick);
  if (age < MARRIAGE_MIN_AGE || age > MARRIAGE_MAX_AGE) return false;
  if (livingPartner(person, byId) !== null) return false;
  return true;
}

/** p 与 q 是否能配成一对；p 自身资格由调用方先判定。 */
function canPair(
  p: Person,
  q: Person,
  byId: Map<string, Person>,
  tick: number,
  engaged: Set<string>
): boolean {
  if (q.id === p.id) return false;
  if (!isMarriageEligible(q, byId, tick, engaged)) return false;
  if (q.sex === p.sex) return false;
  if (p.settlementId === null || q.settlementId !== p.settlementId) return false;
  const ageP = ageYearsAt(p.birthTick, tick);
  const ageQ = ageYearsAt(q.birthTick, tick);
  if (Math.abs(ageP - ageQ) > MARRIAGE_MAX_AGE_GAP) return false;
  if (areCloseKin(p, q, byId)) return false;
  return true;
}

/** 添加伴侣关系；同一 otherId 的 partner 记录已存在时就地更新而不是重复追加。 */
function addPartnerRelation(person: Person, otherId: string, intensity: number, tick: number): void {
  const existing = person.relations.find((r) => r.kind === 'partner' && r.otherId === otherId);
  if (existing) {
    existing.intensity = intensity;
    existing.sinceTick = tick;
    return;
  }
  person.relations.push({ otherId, kind: 'partner', intensity, sinceTick: tick });
}

/**
 * 婚配：仅在检查日运行。按 people 顺序让每个合格者独立抽取意愿、候选与接受度；
 * 新配成的一对在本轮后续遍历中都不再参与（engaged），一对只返回一次，aId 是主动方。
 */
export function formPartnerships(ctx: LifecycleContext): PartnershipRecord[] {
  const { tick, rng, byId, people, state } = ctx;
  if (!isMarriageCheckTick(tick)) return [];

  const engaged = new Set<string>();
  const records: PartnershipRecord[] = [];
  const count = people.length;

  for (let i = 0; i < count; i += 1) {
    const p = people[i];
    if (!p || !isMarriageEligible(p, byId, tick, engaged)) continue;

    // 意向：越不愿意越早退出（> 0.16 放弃）。
    const wish = rng.unit('mate', tick, p.id, 'seek', 0, 0, 'wish');
    if (wish > MARRIAGE_WISH_LIMIT) continue;

    // 候选池保持 people 当前顺序，受 engaged / 资格 / 异性 / 聚落 / 年龄差 / 近亲约束。
    const pool: Person[] = [];
    for (let j = 0; j < count; j += 1) {
      const q = people[j];
      if (!q) continue;
      if (canPair(p, q, byId, tick, engaged)) pool.push(q);
    }
    if (pool.length === 0) continue;

    const pick = rng.die('mate', tick, p.id, 'seek', 1, 0, 'pick', pool.length);
    const q = pool[pick];
    if (!q) continue;

    // 接受：> 0.38 同意（约 62%），否则本轮失败跳过（两人都不消耗）。
    const accept = rng.unit('mate', tick, p.id, 'seek', 2, 0, 'accept');
    if (accept <= MARRIAGE_ACCEPT_LIMIT) continue;

    const intensity =
      PARTNER_INTENSITY_MIN + Math.round(rng.unit('mate', tick, p.id, 'seek', 3, 0, 'i') * PARTNER_INTENSITY_SPAN);

    addPartnerRelation(p, q.id, intensity, tick);
    addPartnerRelation(q, p.id, intensity, tick);

    // 婚礼：一对新人一场仪式。见证者由无状态随机取 2..6 人；能拿出户仓粮就
    // 置办一份喜粮（只从主动方户仓扣 1 份，不凭空增加粮食）。没有粮也照样成礼。
    const witnesses = 2 + Math.floor(rng.unit('mate', tick, p.id, 'wedding', 0, 0, 'witnesses') * 5);
    let feastGrain = 0;
    const feastingHousehold = ctx.households.find(
      (h) => h.id === p.householdId && h.granary >= 1
    );
    if (feastingHousehold) {
      feastingHousehold.granary -= 1;
      feastGrain = 1;
    }
    p.wedding = { tick, witnesses, feastGrain, spouseId: q.id };
    q.wedding = { tick, witnesses, feastGrain, spouseId: p.id };

    const text = `${p.name}（${p.id}）与${q.name}（${q.id}）结为伴侣，开始共同生活。`;
    p.history.push({ tick, kind: 'partnership', text });
    q.history.push({ tick, kind: 'partnership', text });

    engaged.add(p.id);
    engaged.add(q.id);
    state.marriages += 1;
    records.push({ aId: p.id, bId: q.id, intensity });
  }

  return records;
}

/**
 * 受孕：仅在检查日运行。只对活着、16..45 岁、当前无妊娠且仍有活着伴侣的女性判定；
 * 命中后只写 pregnancy 与一条 history，不改其他数值。同一 tick 同一女性最多命中一次。
 */
export function attemptConceptions(ctx: LifecycleContext): ConceptionRecord[] {
  const { tick, rng, byId, people } = ctx;
  if (!isConceptionCheckTick(tick)) return [];

  const records: ConceptionRecord[] = [];
  const count = people.length;

  for (let i = 0; i < count; i += 1) {
    const p = people[i];
    if (!p || !p.alive || p.sex !== 'f') continue;
    if (p.pregnancy != null) continue;
    const age = ageYearsAt(p.birthTick, tick);
    if (age < CHILDBEARING_MIN_AGE || age > CHILDBEARING_MAX_AGE) continue;

    const partner = livingPartner(p, byId);
    if (!partner) continue;
    if (isInfertile(p) || isInfertile(partner)) continue;

    const attempt = rng.unit('birth', tick, p.id, 'conceive', 0, 0, 'try');
    const fertility = geneticModifiers(p.genome).conceptionMultiplier;
    if (!(attempt < CONCEPTION_CHANCE * fertility)) continue;

    const dueTick = tick + GESTATION_TICKS;
    const fetalCount = rollFetalCount(rng, tick, p);
    p.pregnancy = {
      conceivedTick: tick,
      dueTick,
      otherParentId: partner.id,
      ...(fetalCount > 1 ? { fetalCount } : {})
    };
    p.history.push({
      tick,
      kind: 'pregnancy',
      text:
        `${p.name}（${p.id}）怀有身孕，预产期为${formatTick(dueTick)}（tick ${dueTick}），另一位亲本是${partner.name}（${partner.id}）。` +
        (fetalCount > 1 ? `这一次怀的是${fetalCount === 2 ? '双胎' : '三胎'}。` : '')
    });
    records.push({ motherId: p.id, otherParentId: partner.id, dueTick });
  }

  return records;
}

/** 父母对应项平均；缺失或非有限值的一方忽略，双方都缺时用兜底值。 */
function parentAverage(a: number | undefined, b: number | undefined, fallback: number): number {
  let sum = 0;
  let count = 0;
  if (typeof a === 'number' && Number.isFinite(a)) {
    sum += a;
    count += 1;
  }
  if (typeof b === 'number' && Number.isFinite(b)) {
    sum += b;
    count += 1;
  }
  return count > 0 ? sum / count : fallback;
}

/** 24 项属性：父母平均 + (unit - 0.5) * 4，四舍五入并夹在 3..18。 */
function inheritAttributes(
  mother: Person,
  father: Person | null,
  rng: RandomSource,
  tick: number,
  childId: string
): number[] {
  const attr: number[] = [];
  for (let index = 0; index < ATTR_COUNT; index += 1) {
    const base = parentAverage(mother.attr[index], father?.attr[index], ATTR_DEFAULT);
    const noise = rng.unit('birth', tick, childId, 'inherit', index, 0, 'attr');
    attr.push(clamp(Math.round(base + (noise - 0.5) * 4), ATTR_MIN, ATTR_MAX));
  }
  return attr;
}

/** 12 项情绪：父母平均 + (unit - 0.5) * 400，四舍五入并夹在 0..10000。 */
function inheritEmotions(
  mother: Person,
  father: Person | null,
  rng: RandomSource,
  tick: number,
  childId: string
): number[] {
  const emotion: number[] = [];
  for (let index = 0; index < EMOTION_COUNT; index += 1) {
    const base = parentAverage(mother.emotion[index], father?.emotion[index], EMOTION_DEFAULT);
    const noise = rng.unit('birth', tick, childId, 'inherit', index, 0, 'emotion');
    emotion.push(clamp(Math.round(base + (noise - 0.5) * 400), EMOTION_MIN, EMOTION_MAX));
  }
  return emotion;
}

/**
 * 生产：每个黎明由调用方调用，本函数不判断 tick%24。遍历当前 people 中活着、存在
 * pregnancy 且已到预产 tick 的母亲（按数组顺序）。孩子追加到 people 末尾并在 byId
 * 注册；对 people 使用进入时的长度快照，避免本场新生儿被当成候选。母亲妊娠被清除，
 * 连续调用幂等。已故母亲不生产，其 pregnancy 记录保持原样（不删除、不补生）。
 */
export function deliverDueBirths(ctx: LifecycleContext): BirthRecord[] {
  const { tick, rng, people, byId, households, state } = ctx;
  const records: BirthRecord[] = [];
  const count = people.length;
  const maxCoord = Math.max(CHILD_MIN_COORD, ctx.worldSize - CHILD_MIN_COORD);

  for (let i = 0; i < count; i += 1) {
    const mother = people[i];
    if (!mother || !mother.alive || mother.pregnancy == null) continue;
    const pregnancy = mother.pregnancy;
    if (tick < pregnancy.dueTick) continue;

    // 父亲可能已故：仍建立亲子关系；id 不存在（或竟与母亲同 id）时 fatherId 记 null。
    const fatherRecord = byId.get(pregnancy.otherParentId);
    const father = fatherRecord && fatherRecord.id !== mother.id ? fatherRecord : null;
    const fatherId = father ? father.id : null;

    const fetalCount =
      pregnancy.fetalCount && Number.isFinite(pregnancy.fetalCount) && pregnancy.fetalCount > 1
        ? Math.min(3, Math.floor(pregnancy.fetalCount))
        : 1;
    // 先清除妊娠，确保重复/重入调用不会为同一胎重复生产。
    mother.pregnancy = null;
    const deliveryChildren: Person[] = [];
    const multipleGroupId = fetalCount > 1 ? `${mother.id}:${tick}:${state.nextPersonNumber}` : undefined;

    for (let index = 0; index < fetalCount; index += 1) {
      const childId = `P${String(state.nextPersonNumber).padStart(6, '0')}`;
      state.nextPersonNumber += 1;
      state.births += 1;

      // 先定性别，再取短名；显示名沿用 population.ts 的 generations 规则（带“之”）。
      const sex: Person['sex'] = rng.die('birth', tick, childId, 'sex', 0, 0, 'sex', 2) === 0 ? 'f' : 'm';
      const givenName = drawGivenName(rng, childId);
      const bynameParent = father ?? mother;
      const parentGivenName = bynameParent.givenName;
      const name = parentGivenName
        ? `${givenName}（${parentGivenName}之${sex === 'f' ? '女' : '子'}）`
        : givenName;

      const attr = inheritAttributes(mother, father, rng, tick, childId);
      const emotion = inheritEmotions(mother, father, rng, tick, childId);
      const genome = childGenome(rng, tick, childId, mother, father);
      const multipleBirth =
        multipleGroupId && fetalCount > 1
          ? { groupId: multipleGroupId, count: fetalCount, index: index + 1 }
          : undefined;

      // 位置：母亲位置附近 ±0.2，夹进世界可站立的坐标范围。
      const x = clamp(
        mother.x + (rng.unit('birth', tick, childId, 'place', 0, 0, 'x') - 0.5) * CHILD_PLACE_JITTER * 2,
        CHILD_MIN_COORD,
        maxCoord
      );
      const z = clamp(
        mother.z + (rng.unit('birth', tick, childId, 'place', 1, 0, 'z') - 0.5) * CHILD_PLACE_JITTER * 2,
        CHILD_MIN_COORD,
        maxCoord
      );

      // 出生时三项基础值分别落在 82..90、84..92、92..98（取 unit 后区间为左闭右开）。
      const satiety = 82 + rng.unit('birth', tick, childId, 'vitals', 0, 0, 'satiety') * 8;
      const thirst = 84 + rng.unit('birth', tick, childId, 'vitals', 0, 0, 'thirst') * 8;
      const health = 92 + rng.unit('birth', tick, childId, 'vitals', 0, 0, 'health') * 6;

      // 定居属性：母亲已定居且知道家在哪个格子，孩子随母亲落籍；否则三者皆 null。
      let settledTick2: number | null = null;
      let homeCell2: number | null = null;
      let settlementId2: string | null = null;
      if (mother.settledTick !== null && mother.homeCell !== null) {
        settledTick2 = tick;
        homeCell2 = mother.homeCell;
        settlementId2 = mother.settlementId;
      }

      // 家户：母亲有 householdId 且户册里确实有这一户，才随母入同一户并登记成员。
      let householdId2: string | null = null;
      if (mother.householdId != null) {
        const household = households.find((h) => h.id === mother.householdId);
        if (household) {
          householdId2 = household.id;
          if (!household.memberIds.includes(childId)) household.memberIds.push(childId);
        }
      }

      const motherIntensity =
        KIN_INTENSITY_MIN + Math.round(rng.unit('birth', tick, childId, 'bond', 0, 0, 'mother') * KIN_INTENSITY_SPAN);

      const childHistoryText =
        `于${formatTick(tick)}（tick ${tick}）出生。母亲：${mother.name}（${mother.id}）；` +
        `父亲：${father ? `${father.name}（${father.id}）` : '不详'}。` +
        (multipleBirth ? `本次为${multipleBirth.count === 2 ? '双胎' : '三胎'}，是第 ${multipleBirth.index} 个出生的孩子。` : '');

      const child: Person = {
        id: childId,
        name,
        givenName,
        sex,
        birthTick: tick,
        x,
        z,
        attr,
        emotion,
        emotionLastTick: tick,
        skills: {},
        relations: [],
        alive: true,
        deathTick: null,
        deathCause: null,
        satiety,
        thirst,
        health,
        carryingFood: 0,
        settledTick: settledTick2,
        homeCell: homeCell2,
        settlementId: settlementId2,
        householdId: householdId2,
        bondId: null,
        targetCell: null,
        lastSettleAttemptTick: -9999,
        history: [{ tick, kind: 'birth', text: childHistoryText }],
        pregnancy: null,
        genome,
        ...(multipleBirth ? { multipleBirth } : {})
      };

      if (rollCongenitalInfertility(rng, tick, child)) {
        child.infertility = { sinceTick: tick, cause: '先天' };
      }

      // 亲子关系：双向、同一强度 70..95；父亲即使已故也写入关系（孩子出生事实属于父亲）。
      child.relations.push({ otherId: mother.id, kind: 'mother', intensity: motherIntensity });
      mother.relations.push({ otherId: childId, kind: 'child', intensity: motherIntensity });
      if (father) {
        const fatherIntensity =
          KIN_INTENSITY_MIN + Math.round(rng.unit('birth', tick, childId, 'bond', 1, 0, 'father') * KIN_INTENSITY_SPAN);
        child.relations.push({ otherId: father.id, kind: 'father', intensity: fatherIntensity });
        father.relations.push({ otherId: childId, kind: 'child', intensity: fatherIntensity });
      }

      // 双向史册：孩子记出生与父母；活着的父母各记孩子出生。已故父亲不再获得新的个人史条目。
      const parentHistoryText = `孩子${child.name}（${child.id}）于${formatTick(tick)}（tick ${tick}）出生，母亲是${mother.name}（${mother.id}）。`;
      mother.history.push({ tick, kind: 'birth', text: parentHistoryText });
      if (father && father.alive) {
        father.history.push({ tick, kind: 'birth', text: parentHistoryText });
      }

      people.push(child);
      byId.set(child.id, child);
      deliveryChildren.push(child);
      records.push({ child, motherId: mother.id, fatherId });
    }
  }

  return records;
}
