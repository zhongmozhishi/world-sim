/**
 * 第 60 轮「生计」：个人工具与狩猎；第 61 轮扩为十种工具、加上随手负重。
 *
 * 工具存在 sim.civ.livelihood.tools[personId]；制作材料来自 sim.civ.adaptation.materials[householdId]。
 * 本文件不 import adaptation.ts 的运行期值，避免与 adaptation.ts 形成循环依赖；
 * 用到材料中文名的地方在这里单独列一份。
 */
import { ATTR_DEFS } from './contracts.js';
import type { MaterialId, MaterialStock, Person } from './contracts.js';
import { ageYearsAt } from './calendar.js';
import { resolveCheck } from './checks.js';
import type { WorldSimulation } from './simulation.js';
import {
  addHouseholdPelts,
  appendLivelihoodLedger,
  getOccupation,
  type LivelihoodState,
  type PersonalTool,
  type ToolKind
} from './livelihood.js';

export const TOOL_SPECS: Record<
  ToolKind,
  { label: string; cost: MaterialStock; maxDurability: number; weight: number; capacityBonus?: number }
> = {
  stoneAxe: { label: '石斧', cost: { fiber: 0, wood: 2, stone: 1, clay: 0 }, maxDurability: 24, weight: 2 },
  stoneHoe: { label: '石锄', cost: { fiber: 0, wood: 1, stone: 2, clay: 0 }, maxDurability: 30, weight: 2 },
  spear: { label: '石矛', cost: { fiber: 0, wood: 1, stone: 1, clay: 0 }, maxDurability: 24, weight: 1 },
  bow: { label: '弓', cost: { fiber: 2, wood: 2, stone: 0, clay: 0 }, maxDurability: 30, weight: 1 },
  diggingStick: { label: '挖掘棒', cost: { fiber: 0, wood: 2, stone: 0, clay: 0 }, maxDurability: 30, weight: 1 },
  basket: {
    label: '背篓',
    cost: { fiber: 5, wood: 1, stone: 0, clay: 0 },
    maxDurability: 40,
    weight: 1,
    capacityBonus: 6
  },
  fishHook: { label: '鱼钩', cost: { fiber: 1, wood: 0, stone: 1, clay: 0 }, maxDurability: 30, weight: 0 },
  fishingNet: { label: '渔网', cost: { fiber: 5, wood: 1, stone: 0, clay: 0 }, maxDurability: 20, weight: 2 },
  boneNeedle: { label: '骨针', cost: { fiber: 1, wood: 0, stone: 1, clay: 0 }, maxDurability: 24, weight: 0 },
  adze: { label: '石凿', cost: { fiber: 0, wood: 1, stone: 2, clay: 0 }, maxDurability: 24, weight: 1 }
};

/** 基础随身容量：不带工具时最多带的口粮份数（与原先采集上限 18 同值）。 */
export const BASE_CARRY_CAPACITY = 18;

/** 只在本文件内用于写账的人类可读文案；与 adaptation.ts 的 MATERIAL_LABELS 同值。 */
const MATERIAL_LABELS: Record<MaterialId, string> = { fiber: '草纤维', wood: '木料', stone: '石料', clay: '黏土' };

/** 狩猎检定：体质（CON）对抗 DC 12；持石矛 +1。 */
const HUNT_ATTR_INDEX = ATTR_DEFS.findIndex((d) => d.key === 'CON');
const HUNT_DC = 12;
const HUNT_XP_SUCCESS = 3;
const HUNT_XP_FAILURE = 1;

export type ToolOwner = WorldSimulation | LivelihoodState;

/**
 * 缺料时替匠人去采一份材料（由 adaptation.ts 传入 gatherOneMaterial）。
 * 不传就是纯「看库存」模式：material 不够只返回 false，不采料、不改状态（旧测试口径）。
 */
export type MaterialGatherer = (
  sim: WorldSimulation,
  householdId: string,
  material: MaterialId,
  actor?: Person
) => boolean;

function livelihoodOf(owner: ToolOwner): LivelihoodState {
  return 'civ' in owner ? owner.civ.livelihood : owner;
}

/** 取某人当前可用的某类工具（耐久 > 0 的第一件）；没有则 undefined。 */
export function getTool(owner: ToolOwner, personId: string, kind: ToolKind): PersonalTool | undefined {
  return (livelihoodOf(owner).tools[personId] ?? []).find((tool) => tool.kind === kind && tool.durability > 0);
}

export function hasTool(owner: ToolOwner, personId: string, kind: ToolKind): boolean {
  return getTool(owner, personId, kind) !== undefined;
}

/** 某人身上可用的工具（耐久 > 0，且 kind 在 TOOL_SPECS 里；未知 kind 容错跳过）。 */
function usableTools(state: LivelihoodState, personId: string): PersonalTool[] {
  return (state.tools[personId] ?? []).filter(
    (tool) => tool.durability > 0 && Object.prototype.hasOwnProperty.call(TOOL_SPECS, tool.kind)
  );
}

/** 随身工具总重量：只算可用的（耐久 > 0）已知工具。 */
export function toolWeight(state: LivelihoodState, personId: string): number {
  let weight = 0;
  for (const tool of usableTools(state, personId)) weight += TOOL_SPECS[tool.kind].weight;
  return weight;
}

/** 随身容量：基础 18 + 可用工具的 capacityBonus（背篓 +6）。 */
export function carryCapacity(state: LivelihoodState, personId: string): number {
  let capacity = BASE_CARRY_CAPACITY;
  for (const tool of usableTools(state, personId)) capacity += TOOL_SPECS[tool.kind].capacityBonus ?? 0;
  return capacity;
}

/** 还能装多少份口粮：容量减工具占位，永不为负。 */
export function foodRoom(state: LivelihoodState, personId: string): number {
  return Math.max(0, carryCapacity(state, personId) - toolWeight(state, personId));
}

/**
 * 发一件新工具：id 用 livelihood.seq 递增（TL1、TL2…），耐久为满，追加到 tools[personId]。
 * 同人同类工具的去重由 craftToolsHour 的「缺工具」判断负责；本函数只负责写入。
 */
export function grantTool(
  sim: WorldSimulation,
  personId: string,
  kind: ToolKind,
  madeBy: string,
  T: number
): PersonalTool {
  const state = sim.civ.livelihood;
  const spec = TOOL_SPECS[kind];
  const tool: PersonalTool = {
    id: 'TL' + String(++state.seq),
    kind,
    durability: spec.maxDurability,
    maxDurability: spec.maxDurability,
    madeTick: T,
    madeBy
  };
  (state.tools[personId] ??= []).push(tool);
  sim.revision++;
  return tool;
}

/**
 * 用一次工具：耐久 -1。到 0 时从 tools[personId] 删除并记一条 broken 生计账。
 * 返回 true 表示确实用掉了一件可用工具；没有可用工具返回 false（不改状态）。
 */
export function useTool(sim: WorldSimulation, personId: string, kind: ToolKind, T: number): boolean {
  const state = sim.civ.livelihood;
  const tool = getTool(state, personId, kind);
  if (!tool) return false;
  tool.durability -= 1;
  if (tool.durability <= 0) {
    const list = state.tools[personId];
    if (list) {
      const index = list.indexOf(tool);
      if (index >= 0) list.splice(index, 1);
      if (list.length === 0) delete state.tools[personId];
    }
    const person = sim.getPersonById(personId);
    // 优先按本人当前户主关系找户（旧户的 memberIds 可能仍残留此人的 id）；找不到再退回扫 memberIds。
    const household =
      (person?.householdId ? sim.civ.households.find((h) => h.id === person.householdId) : undefined) ??
      sim.civ.households.find((h) => h.memberIds.includes(personId));
    appendLivelihoodLedger(state, {
      tick: T,
      settlementId: household?.settlementId ?? person?.settlementId ?? '',
      householdId: household?.id ?? person?.householdId ?? '',
      kind: 'broken',
      note: `${person?.name ?? personId} 的${TOOL_SPECS[kind].label}用坏了`
    });
  }
  sim.revision++;
  return true;
}

/**
 * 猎户的一个行动时隙：只有主业为 hunter 的定居成年自由人才行动。
 * 用 ACT-HUNT 取骰：体质 + F02 技艺 + 弓（+2）或石矛（+1）对抗 DC 12。
 * 持弓就只用弓（不吃矛的加成，也不耗矛）：成功兽皮 +1 再 +1；弓每次出猎无论成败都耗 1 点耐久
 * （当次加成果仍生效）。没有弓但持矛：成功兽皮 +1 再 +1 并耗矛 1 点。都没有就是裸手。
 * 成功 +3 / 失败 +1 F02 经验（满 100 升 1 级）。
 * 无论成败，只要真的出猎就返回 true（时隙已花）；不合格返回 false。
 */
export function huntHour(sim: WorldSimulation, person: Person, T: number): boolean {
  if (!person.alive || person.settledTick === null || person.householdId === null || person.bondId !== null) {
    return false;
  }
  if (ageYearsAt(person.birthTick, T) < 16) return false;
  const state = sim.civ.livelihood;
  if (getOccupation(state, person.id)?.job !== 'hunter') return false;
  const household = sim.civ.households.find(
    (h) => h.id === person.householdId && h.memberIds.includes(person.id)
  );
  if (!household) return false;

  const bow = getTool(state, person.id, 'bow');
  // 两者都有时只用弓：不吃矛的加成，也不耗矛。
  const spear = bow ? undefined : getTool(state, person.id, 'spear');
  const res = resolveCheck(sim.rng, {
    tick: T,
    actorId: person.id,
    actionId: 'ACT-HUNT',
    attribute: person.attr[HUNT_ATTR_INDEX] ?? 10,
    skillGrade: person.skills.F02?.grade ?? 0,
    contextMod: bow ? 2 : spear ? 1 : 0,
    dc: HUNT_DC
  });

  if (res.success) {
    let gained = 1;
    if (bow || spear) gained += 1;
    if (spear) useTool(sim, person.id, 'spear', T);
    addHouseholdPelts(state, household.id, gained);
    appendLivelihoodLedger(state, {
      tick: T,
      settlementId: household.settlementId,
      householdId: household.id,
      kind: 'hunt',
      note: bow
        ? `${person.name} 用弓猎得野兽，带回 ${gained} 张兽皮`
        : spear
          ? `${person.name} 用石矛猎得野兽，带回 ${gained} 张兽皮`
          : `${person.name} 猎得野兽，带回 ${gained} 张兽皮`
    });
  }
  // 弓是耗材：这次出猎无论成败都磨 1 点耐久；若用坏，当次狩猎成果已在上面的成功分支里结算完。
  if (bow) useTool(sim, person.id, 'bow', T);

  const skill = (person.skills.F02 ??= { grade: 0, xp: 0 });
  skill.xp += res.success ? HUNT_XP_SUCCESS : HUNT_XP_FAILURE;
  while (skill.xp >= 100 && skill.grade < 100) {
    skill.xp -= 100;
    skill.grade += 1;
  }
  sim.revision++;
  return true;
}

function costText(cost: MaterialStock): string {
  return (Object.keys(cost) as MaterialId[])
    .filter((m) => cost[m] > 0)
    .map((m) => `${MATERIAL_LABELS[m]} ${cost[m]} 份`)
    .join('、');
}

/**
 * 匠人的一个空时隙：给同聚落里缺工具的人做一件工具（本户的成员先看）。
 * 资格：自由成年人，且主业为 artisan 或 L06 制艺 grade≥1（设计文档的制作一栏）。
 * L06 是「边看边学」就会涨的手艺，真实档里大部分农人也带着；只认 artisan 主业时
 * 有田的 35 个聚落一个制作者都没有，石锄做不出来（T+1000 实测）。
 * 需求优先级（规格 §5，逐类找、命中即做）：猎户缺弓 → 猎户缺矛 → 渔户缺网 → 渔户缺钩 →
 * 有田户的农人缺锄 → 采食者缺挖掘棒 → 采食者缺背篓 → 会制衣者（L02/L06≥1）缺骨针 →
 * 会制衣者（artisan 或 L06≥1）缺石凿 → 匠人/杂工缺斧；每人每类只做一件。
 * 匠人自己持石凿时，做任何工具木料少扣 1 份（原本木料 > 0 才省），做成磨石凿 1 点耐久。
 * 为什么是整聚落而不是本户：真实 5000 人档里，猎户和匠人几乎从不在同一户（T+216 时 161 户有猎户、
 * 1151 户有匠人，两者兼有的只有 1 户）——只给本户做的话，矛和锄永远做不出来，只有匠人给自己打斧。
 * 工料出自匠人自己的户仓（他缺料时这一隙去采）。
 * 材料不够：无 gatherer（单元测试）→ 返回 false，不采料、不赊账、不改状态。
 * 真实模拟传了 gatherer：缺哪份就本时隙去聚落里采一份（不赊账、不硬造库存）；
 * 可采地类里没有这份料就返回 false。没有这步，真实存档里户材料几乎永远不够，工具永远做不出来。
 */
export function craftToolsHour(
  sim: WorldSimulation,
  person: Person,
  T: number,
  gather?: MaterialGatherer
): boolean {
  if (!person.alive || person.settledTick === null || person.householdId === null || person.bondId !== null) {
    return false;
  }
  if (ageYearsAt(person.birthTick, T) < 16) return false;
  const state = sim.civ.livelihood;
  // 匠人主业，或确实有制艺手艺（L06≥1）的本聚落成年人：真实档里有田户的唯一成人被分工顶上 farmer，
  // 聚落里可能一个 artisan 都没有（T+1000 实测：35 个缺锄的聚落里 artisan 为 0），只认 artisan 的话
  // 石锄永远做不出来。设计文档（制作）写的就是「job === 'artisan' 或 L06 grade≥1」。
  const isArtisan = getOccupation(state, person.id)?.job === 'artisan';
  const hasCraftSkill = (person.skills?.L06?.grade ?? 0) >= 1;
  if (!isArtisan && !hasCraftSkill) return false;
  const household = sim.civ.households.find(
    (h) => h.id === person.householdId && h.memberIds.includes(person.id)
  );
  if (!household) return false;
  let stock = sim.civ.adaptation.materials[household.id];
  if (!stock) {
    if (!gather) return false;
    stock = sim.civ.adaptation.materials[household.id] = { fiber: 0, wood: 0, stone: 0, clay: 0 };
  }

  const jobOf = (m: Person) => getOccupation(state, m.id)?.job;
  const membersOf = (hh: typeof household): Person[] =>
    hh.memberIds.map((id) => sim.getPersonById(id)).filter((m): m is Person => !!m && m.alive);
  const ownsField = (hh: typeof household): boolean =>
    hh.fieldIds.some((fieldId) =>
      sim.civ.fields.some((field) => field.id === fieldId && field.householdId === hh.id)
    );
  // 同聚落的家户，本户排第一（同优先级时先照顾自家人）。
  const settlementHouseholds: typeof sim.civ.households = [household];
  for (const hh of sim.civ.households) {
    if (hh !== household && hh.settlementId === household.settlementId) settlementHouseholds.push(hh);
  }

  let needPerson: Person | null = null;
  let needKind: ToolKind | null = null;
  const canSewClothes = (m: Person): boolean =>
    (m.skills?.L02?.grade ?? 0) >= 1 || (m.skills?.L06?.grade ?? 0) >= 1;
  const canUseAdze = (m: Person): boolean =>
    jobOf(m) === 'artisan' || (m.skills?.L06?.grade ?? 0) >= 1;
  // 同一段逐类找：每类都按「本户第一、聚落内户顺序、户内 memberIds 顺序」找第一个缺的人，命中即造。
  const needRules: Array<{
    kind: ToolKind;
    fits: (m: Person, hh: NonNullable<typeof household>) => boolean;
  }> = [
    { kind: 'bow', fits: (m) => jobOf(m) === 'hunter' && !getTool(state, m.id, 'bow') },
    { kind: 'spear', fits: (m) => jobOf(m) === 'hunter' && !getTool(state, m.id, 'spear') },
    { kind: 'fishingNet', fits: (m) => jobOf(m) === 'fisher' && !getTool(state, m.id, 'fishingNet') },
    { kind: 'fishHook', fits: (m) => jobOf(m) === 'fisher' && !getTool(state, m.id, 'fishHook') },
    {
      kind: 'stoneHoe',
      fits: (m, hh) => ownsField(hh) && jobOf(m) === 'farmer' && !getTool(state, m.id, 'stoneHoe')
    },
    { kind: 'diggingStick', fits: (m) => jobOf(m) === 'forager' && !getTool(state, m.id, 'diggingStick') },
    { kind: 'basket', fits: (m) => jobOf(m) === 'forager' && !getTool(state, m.id, 'basket') },
    { kind: 'boneNeedle', fits: (m) => canSewClothes(m) && !getTool(state, m.id, 'boneNeedle') },
    { kind: 'adze', fits: (m) => canUseAdze(m) && !getTool(state, m.id, 'adze') },
    {
      kind: 'stoneAxe',
      fits: (m) => (jobOf(m) === 'artisan' || jobOf(m) === 'laborer') && !getTool(state, m.id, 'stoneAxe')
    }
  ];
  for (const rule of needRules) {
    for (const hh of settlementHouseholds) {
      for (const m of membersOf(hh)) {
        if (rule.fits(m, hh)) {
          needPerson = m;
          needKind = rule.kind;
          break;
        }
      }
      if (needPerson) break;
    }
    if (needPerson) break;
  }
  if (!needPerson || !needKind) return false;

  const spec = TOOL_SPECS[needKind];
  // 石凿省料：制作匠人自己持有石凿且原本要耗木料时，木料少扣 1 份；这次制作会磨石凿 1 点耐久。
  const effective: MaterialStock = { ...spec.cost };
  let useAdze = false;
  if (hasTool(state, person.id, 'adze') && effective.wood > 0) {
    effective.wood -= 1;
    useAdze = true;
  }
  const materials = Object.keys(effective) as MaterialId[];
  if (!materials.every((m) => (stock[m] ?? 0) >= effective[m])) {
    if (!gather) return false;
    for (const m of materials) {
      if ((stock[m] ?? 0) < effective[m] && gather(sim, household.id, m, person)) return true;
    }
    return false;
  }
  for (const m of materials) stock[m] -= effective[m];

  grantTool(sim, needPerson.id, needKind, person.id, T);
  appendLivelihoodLedger(state, {
    tick: T,
    settlementId: household.settlementId,
    householdId: household.id,
    kind: 'craft',
    note: `${person.name} 用${costText(effective)}给 ${needPerson.name} 做了${spec.label}`
  });
  if (useAdze) useTool(sim, person.id, 'adze', T);
  return true;
}
