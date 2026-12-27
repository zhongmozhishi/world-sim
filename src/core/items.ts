/**
 * 第 60 轮「生计」：个人工具（石斧/石锄/石矛）与狩猎。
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

export const TOOL_SPECS: Record<ToolKind, { label: string; cost: MaterialStock; maxDurability: number }> = {
  stoneAxe: { label: '石斧', cost: { fiber: 0, wood: 2, stone: 1, clay: 0 }, maxDurability: 24 },
  stoneHoe: { label: '石锄', cost: { fiber: 0, wood: 1, stone: 2, clay: 0 }, maxDurability: 30 },
  spear: { label: '石矛', cost: { fiber: 0, wood: 1, stone: 1, clay: 0 }, maxDurability: 24 }
};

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
 * 用 ACT-HUNT 取骰：体质 + F02 技艺 + 石矛（+1）对抗 DC 12。
 * 成功：兽皮 +1；持矛则再用一次矛并再 +1。成功 +3 / 失败 +1 F02 经验（满 100 升 1 级）。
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

  const spear = getTool(state, person.id, 'spear');
  const res = resolveCheck(sim.rng, {
    tick: T,
    actorId: person.id,
    actionId: 'ACT-HUNT',
    attribute: person.attr[HUNT_ATTR_INDEX] ?? 10,
    skillGrade: person.skills.F02?.grade ?? 0,
    contextMod: spear ? 1 : 0,
    dc: HUNT_DC
  });

  if (res.success) {
    let gained = 1;
    if (spear) {
      gained += 1;
      useTool(sim, person.id, 'spear', T);
    }
    addHouseholdPelts(state, household.id, gained);
    appendLivelihoodLedger(state, {
      tick: T,
      settlementId: household.settlementId,
      householdId: household.id,
      kind: 'hunt',
      note: gained > 1
        ? `${person.name} 用石矛猎得野兽，带回 ${gained} 张兽皮`
        : `${person.name} 猎得野兽，带回 ${gained} 张兽皮`
    });
  }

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
 * 需求优先级：猎户缺矛 → 有田户的农人缺锄 → 匠人/杂工缺斧；每人每类只做一件。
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
  // 1. 同聚落猎户缺矛 → 做矛
  for (const hh of settlementHouseholds) {
    for (const m of membersOf(hh)) {
      if (jobOf(m) === 'hunter' && !getTool(state, m.id, 'spear')) {
        needPerson = m;
        needKind = 'spear';
        break;
      }
    }
    if (needPerson) break;
  }
  // 2. 有田户的农人缺锄 → 做锄
  if (!needPerson) {
    for (const hh of settlementHouseholds) {
      if (!ownsField(hh)) continue;
      for (const m of membersOf(hh)) {
        if (jobOf(m) === 'farmer' && !getTool(state, m.id, 'stoneHoe')) {
          needPerson = m;
          needKind = 'stoneHoe';
          break;
        }
      }
      if (needPerson) break;
    }
  }
  // 3. 匠人/杂工缺斧 → 做斧
  if (!needPerson) {
    for (const hh of settlementHouseholds) {
      for (const m of membersOf(hh)) {
        if ((jobOf(m) === 'artisan' || jobOf(m) === 'laborer') && !getTool(state, m.id, 'stoneAxe')) {
          needPerson = m;
          needKind = 'stoneAxe';
          break;
        }
      }
      if (needPerson) break;
    }
  }
  if (!needPerson || !needKind) return false;

  const spec = TOOL_SPECS[needKind];
  const materials = Object.keys(spec.cost) as MaterialId[];
  if (!materials.every((m) => (stock[m] ?? 0) >= spec.cost[m])) {
    if (!gather) return false;
    for (const m of materials) {
      if ((stock[m] ?? 0) < spec.cost[m] && gather(sim, household.id, m, person)) return true;
    }
    return false;
  }
  for (const m of materials) stock[m] -= spec.cost[m];

  grantTool(sim, needPerson.id, needKind, person.id, T);
  appendLivelihoodLedger(state, {
    tick: T,
    settlementId: household.settlementId,
    householdId: household.id,
    kind: 'craft',
    note: `${person.name} 用${costText(spec.cost)}给 ${needPerson.name} 做了${spec.label}`
  });
  return true;
}
