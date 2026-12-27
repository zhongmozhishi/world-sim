import type {
  AfflictionKind,
  AfflictionView,
  Person,
  PersonNowHousehold,
  PersonNowView,
  PersonTagView
} from './contracts.js';
import { ATTR_DEFS, BIOME_LABELS } from './contracts.js';
import { MATERIAL_IDS, MATERIAL_LABELS, OUTFIT_SPECS, outfitProtection } from './adaptation.js';
import { formatTick } from './calendar.js';
import { coldLossPerHour } from './climate.js';
import { geneticModifiers } from './genetics.js';
import { BASE_CARRY_CAPACITY, TOOL_SPECS, carryCapacity, foodRoom, toolWeight } from './items.js';
import type { LivelihoodState, PersonalTool } from './livelihood.js';
import { occupationOf } from './occupation.js';
import type { WorldSimulation } from './simulation.js';

const FIELD_STATUS_LABELS = {
  growing: '生长中',
  ripe: '已成熟',
  stubble: '茬地',
  untilled: '待垦'
} as const;

const AFFLICTION_LABELS: Record<AfflictionKind, string> = {
  cold: '受寒',
  hunger: '饥饿损耗',
  thirst: '缺水',
  neglect: '无人照护'
};

const AFFLICTION_SEVERITY_LABELS = {
  mild: '轻度',
  moderate: '中度',
  severe: '重度'
} as const;

/**
 * The design registry's existing r0=10 main-skill gate for a rough prototype
 * (06-knowledge-skill-innovation). This observer label introduces no new rule.
 */
const PROFICIENT_SKILL_GRADE = 10;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function buildPersonAfflictionViews(person: Person): AfflictionView[] {
  return [...(person.afflictions ?? [])]
    .sort((a, b) => a.startedTick - b.startedTick || a.id.localeCompare(b.id))
    .map((record) => {
      const active = record.endedTick === null;
      const severity = record.minHealth >= 50 ? 'mild' : record.minHealth >= 20 ? 'moderate' : 'severe';
      return {
        ...record,
        label: AFFLICTION_LABELS[record.kind],
        status: active ? 'active' : 'ended',
        statusLabel: active ? '进行中' : '已结束',
        severity,
        severityLabel: AFFLICTION_SEVERITY_LABELS[severity],
        startedLabel: formatTick(record.startedTick),
        lastDamagedLabel: formatTick(record.lastDamagedTick),
        endedLabel: record.endedTick === null ? null : formatTick(record.endedTick)
      };
    });
}

/**
 * Observer annotations mechanically derived from state already in memory.
 * They never affect rules, and the priority is condition -> household -> aptitude.
 */
export function buildPersonTags(sim: WorldSimulation, person: Person): PersonTagView[] {
  if (!person.alive) return [];
  const tags: PersonTagView[] = [];
  const seen = new Set<string>();
  const add = (tag: PersonTagView): void => {
    if (tags.length >= 3 || seen.has(tag.id)) return;
    seen.add(tag.id);
    tags.push(tag);
  };

  // Current situation, in its fixed order.
  // A pregnancy is the most immediate condition; it goes first so the three-tag
  // cap can never drop it behind an ordinary hardship or an outfit.
  if (person.pregnancy) {
    const dueTick = person.pregnancy.dueTick;
    add({
      id: 'condition:pregnancy',
      label: '正在妊娠',
      category: 'condition',
      detail: `预产 ${formatTick(dueTick)}（tick ${dueTick}）；此刻正怀着孩子。`
    });
  }
  if (person.bondId !== null) {
    add({
      id: 'condition:bond',
      label: '在役债劳',
      category: 'condition',
      detail: `债劳编号 ${person.bondId} 尚未解除；这是账上记着的役务，不表示此刻正在干活。`
    });
  }
  const px = Math.min(Math.max(Math.floor(person.x), 0), sim.world.size - 1);
  const pz = Math.min(Math.max(Math.floor(person.z), 0), sim.world.size - 1);
  const cell = pz * sim.world.size + px;
  const cf = sim.climateAtCell(cell);
  const protection = outfitProtection(sim.civ.adaptation, person.id);
  const geneColdMultiplier = geneticModifiers(person.genome).coldLossMultiplier;
  const coldLoss = cf.hasClimate ? coldLossPerHour(cf.coldIntensity, protection) * geneColdMultiplier : 0;
  const coldActive =
    (person.afflictions ?? []).some((a) => a.kind === 'cold' && a.endedTick === null) ||
    coldLoss > 0;
  if (coldActive) {
    add({
      id: 'condition:cold',
      label: '正在受寒',
      category: 'condition',
      detail: cf.hasClimate
        ? `此刻受寒损血约 ${Math.round(coldLoss * 1000) / 1000}／小时，当前防护 ${protection}。`
        : '已有一条尚未结束的受寒伤痛记录。'
    });
  }
  if (person.satiety <= 8) {
    add({
      id: 'condition:hungry',
      label: '腹中饥饿',
      category: 'condition',
      detail: `饱食 ${round1(person.satiety)}，已到每小时损血 0.42 的阈值（≤8）。`
    });
  }
  if (person.thirst <= 8) {
    add({
      id: 'condition:thirsty',
      label: '口渴缺水',
      category: 'condition',
      detail: `水分 ${round1(person.thirst)}，已到每小时损血 0.5 的阈值（≤8）。`
    });
  }
  if ((person.afflictions ?? []).some((a) => a.kind === 'neglect' && a.endedTick === null)) {
    add({
      id: 'condition:neglect',
      label: '无人照护',
      category: 'condition',
      detail: '未满六岁，没有活着的大人可喂水喂饭，每小时损血 0.35。'
    });
  }
  if (person.health < 50) {
    add({
      id: 'condition:frail',
      label: '身体虚弱',
      category: 'condition',
      detail: `此刻健康 ${round1(person.health)}，低于 50。`
    });
  }
  const wornOutfit = sim.civ.adaptation.outfits[person.id];
  if (wornOutfit) {
    const outfitLabel = OUTFIT_SPECS[wornOutfit.item]?.label ?? wornOutfit.item;
    add({
      id: `condition:${wornOutfit.item}`,
      label: `身披${outfitLabel}`,
      category: 'condition',
      detail: `随身带着一件${outfitLabel}，此刻防护 ${protection}。`
    });
  }

  // Household facts, in their fixed order.
  const household = person.householdId
    ? sim.civ.households.find(
        (h) => h.id === person.householdId && h.memberIds.includes(person.id)
      )
    : undefined;
  if (household) {
    if (household.headId === person.id) {
      add({
        id: 'household:head',
        label: '户主',
        category: 'household',
        detail: `${household.id} 的户册把这一户户主记为 ${person.name}。`
      });
    }
    const fieldCount = household.fieldIds.filter((id) =>
      sim.civ.fields.some((f) => f.id === id && f.householdId === household.id)
    ).length;
    if (fieldCount > 0) {
      add({
        id: 'household:fields',
        label: '有田者',
        category: 'household',
        detail: `所属家户 ${household.id} 名下有 ${fieldCount} 块在册的田。`
      });
    }
    const debts = sim.civ.debts.filter(
      (d) => d.debtorHouseholdId === household.id && d.status !== 'repaid'
    );
    if (debts.length > 0) {
      add({
        id: 'household:debt',
        label: '负债户',
        category: 'household',
        detail: `所属家户 ${household.id} 有 ${debts.length} 笔未还清或已逾期的借粮。`
      });
    }
  }

  // Long-term aptitude: the strongest attribute first; skills only when no attribute qualifies.
  const topAttribute = ATTR_DEFS.map((def, i) => ({
    key: def.key,
    label: def.label,
    value: person.attr[i] ?? 0
  })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'zh'))[0];
  if (topAttribute && topAttribute.value >= 15) {
    add({
      id: `aptitude:${topAttribute.key}`,
      label: `${topAttribute.label}突出`,
      category: 'aptitude',
      detail: `24 项属性中最高为${topAttribute.label} ${topAttribute.value}，达到 15 的观察阈值。`
    });
  } else {
    const nameOf = (id: string): string => sim.skillDefs.find((d) => d.id === id)?.name ?? id;
    const topSkill = Object.entries(person.skills)
      .map(([id, entry]) => ({ id, name: nameOf(id), grade: entry.grade }))
      .sort(
        (a, b) =>
          b.grade - a.grade || a.name.localeCompare(b.name, 'zh') || a.id.localeCompare(b.id)
      )[0];
    if (topSkill && topSkill.grade >= PROFICIENT_SKILL_GRADE) {
      add({
        id: `aptitude:skill:${topSkill.id}`,
        label: `${topSkill.name}熟练`,
        category: 'aptitude',
        detail: `已学技能中最高为${topSkill.name} ${round1(topSkill.grade)}，达到既有技能等级门槛 ${PROFICIENT_SKILL_GRADE}。`
      });
    }
  }
  return tags;
}

type PersonNowCarry = NonNullable<PersonNowView['carry']>;
type PersonNowTool = NonNullable<PersonNowView['tools']>[number];

/**
 * 「随身」的工具与负重读数（只读派生，活人死人都照实投影）。
 * 旧快照或手搓 sim 可能没有 livelihood / tools 表：那时按空手、基础容量 18 兜底，不抛错。
 * 工具只列耐久 > 0 的；未知 kind 用原名、重量按 0 容错。负重口径以 items.ts 的 helper 为准。
 */
function buildPersonNowCarry(
  sim: WorldSimulation,
  person: Person
): { carry: PersonNowCarry; tools: PersonNowTool[] } {
  const liv = (sim.civ as { livelihood?: LivelihoodState } | undefined)?.livelihood;
  const rawTools = (liv as { tools?: Record<string, PersonalTool[]> } | undefined)?.tools?.[person.id];
  const owned = Array.isArray(rawTools) ? rawTools : [];
  const tools: PersonNowTool[] = [];
  for (const tool of owned) {
    if (!tool || typeof tool !== 'object' || !(tool.durability > 0)) continue;
    const spec = TOOL_SPECS[tool.kind];
    tools.push({
      kind: tool.kind,
      label: spec?.label ?? tool.kind,
      durability: tool.durability,
      maxDurability:
        typeof tool.maxDurability === 'number' && Number.isFinite(tool.maxDurability)
          ? tool.maxDurability
          : tool.durability,
      weight: spec?.weight ?? 0
    });
  }
  const food = Number.isFinite(person.carryingFood) ? person.carryingFood : 0;
  let tw = 0;
  let cap = BASE_CARRY_CAPACITY;
  let room = BASE_CARRY_CAPACITY;
  const hasToolTable = !!liv && !!liv.tools && typeof liv.tools === 'object';
  if (liv && hasToolTable) {
    tw = toolWeight(liv, person.id);
    cap = carryCapacity(liv, person.id);
    room = foodRoom(liv, person.id);
  }
  // helper 是派生口径的唯一来源；若旧数据让某个读数不是有限数，再退回按已列工具现算。
  if (!Number.isFinite(tw)) tw = tools.reduce((sum, tool) => sum + tool.weight, 0);
  if (!Number.isFinite(cap)) {
    cap =
      BASE_CARRY_CAPACITY +
      tools.reduce((sum, tool) => sum + (TOOL_SPECS[tool.kind]?.capacityBonus ?? 0), 0);
  }
  if (!Number.isFinite(room)) room = Math.max(0, cap - tw);
  return {
    tools,
    carry: { food, foodRoom: room, toolWeight: tw, capacity: cap, load: food + tw }
  };
}

/**
 * Project one person's living state from fields already in memory. Read-only:
 * never advance time, write a person, materialise a stock entry or call RNG.
 */
export function buildPersonNowView(sim: WorldSimulation, person: Person): PersonNowView {
  const size = sim.world.size;
  const cx = Math.min(Math.max(Math.floor(person.x), 0), size - 1);
  const cz = Math.min(Math.max(Math.floor(person.z), 0), size - 1);
  const cell = cz * size + cx;
  const protection = outfitProtection(sim.civ.adaptation, person.id);
  const cf = sim.climateAtCell(cell);
  const coldLoss = cf.hasClimate
    ? coldLossPerHour(cf.coldIntensity, protection) * geneticModifiers(person.genome).coldLossMultiplier
    : 0;
  const outfitEntry = sim.civ.adaptation.outfits[person.id];
  const householdRecord = person.householdId
    ? sim.civ.households.find((h) => h.id === person.householdId && h.memberIds.includes(person.id))
    : undefined;
  let household: PersonNowHousehold | null = null;
  if (householdRecord) {
    const headName = sim.people.find((q) => q.id === householdRecord.headId)?.name ?? householdRecord.headId;
    const stock = sim.civ.adaptation.materials[householdRecord.id] ?? { fiber: 0, wood: 0, stone: 0, clay: 0 };
    const fields = householdRecord.fieldIds
      .map((id) => sim.civ.fields.find((f) => f.id === id))
      .filter((f): f is NonNullable<typeof f> => Boolean(f));
    household = {
      id: householdRecord.id,
      settlementName: sim.settlements.find((s) => s.id === householdRecord.settlementId)?.name ?? null,
      headId: householdRecord.headId,
      headName,
      isHead: householdRecord.headId === person.id,
      memberCount: householdRecord.memberIds.length,
      granary: householdRecord.granary,
      materials: MATERIAL_IDS.map((id) => ({ id, label: MATERIAL_LABELS[id], amount: stock[id] ?? 0 })),
      fieldCount: fields.length,
      fields: fields.map((f) => ({
        id: f.id,
        cell: f.cell,
        statusLabel: FIELD_STATUS_LABELS[f.status],
        grainProduced: f.grainProduced
      }))
    };
  }

  let home: PersonNowView['home'] = null;
  if (person.settledTick !== null && person.homeCell !== null) {
    const hx = person.homeCell % size;
    const hz = Math.floor(person.homeCell / size);
    const wd = sim.world.waterDist[person.homeCell] ?? 9999;
    const label = wd <= 1 ? '河畔' : wd <= 5 ? '河边台地' : wd <= 20 ? '丘陵缓坡' : '高地';
    home = { x: hx, z: hz, label };
  }

  const alive = person.alive;
  const job = occupationOf(sim, person.id);
  const { carry, tools } = buildPersonNowCarry(sim, person);
  return {
    tick: sim.tick,
    timeLabel: formatTick(sim.tick),
    alive,
    stateLabel: !alive ? '已故' : person.settledTick !== null ? '定居' : '迁徙采集',
    settled: person.settledTick !== null,
    cell,
    x: round1(person.x),
    z: round1(person.z),
    biome: sim.world.biomes?.[cell] === undefined ? null : BIOME_LABELS[sim.world.biomes[cell]] ?? null,
    elevationMeters: sim.world.elevationMeters?.[cell] ?? null,
    annualTemperatureC: sim.world.temperatureC?.[cell] ?? null,
    annualPrecipitationMm: sim.world.precipitationMm?.[cell] ?? null,
    climate: cf.hasClimate
      ? {
          temperatureC: cf.temperatureC,
          precipitationMm: cf.precipitationMm,
          thirstMultiplier: cf.thirstMultiplier,
          foodMultiplier: cf.foodMultiplier,
          coldIntensity: cf.coldIntensity,
          protection,
          coldLossPerHour: coldLoss
        }
      : null,
    home,
    householdId: household?.id ?? null,
    householdName: household ? `户主 ${household.headName} 的 ${household.id}` : null,
    isHead: household?.isHead ?? false,
    bondId: person.bondId,
    carryingFood: person.carryingFood,
    occupation: job,
    outfit: outfitEntry
      ? { item: outfitEntry.item, label: OUTFIT_SPECS[outfitEntry.item]?.label ?? outfitEntry.item, condition: outfitEntry.condition, protection }
      : null,
    personal: {
      carryingFood: person.carryingFood,
      outfit: outfitEntry
        ? { item: outfitEntry.item, label: OUTFIT_SPECS[outfitEntry.item]?.label ?? outfitEntry.item, condition: outfitEntry.condition, protection }
        : null
    },
    carry,
    tools,
    vitals: alive ? { satiety: round1(person.satiety), thirst: round1(person.thirst), health: round1(person.health) } : null,
    hourly: alive
      ? {
          hungerLoss: person.satiety <= 8 ? 0.42 : 0,
          thirstLoss: person.thirst <= 8 ? 0.5 : 0,
          coldLoss: cf.hasClimate ? coldLoss : 0
        }
      : { hungerLoss: 0, thirstLoss: 0, coldLoss: 0 },
    critical: {
      hungry: alive && person.satiety <= 8,
      thirsty: alive && person.thirst <= 8,
      cold: alive && cf.hasClimate && cf.coldIntensity > 0
    },
    household,
    activeAfflictions: alive ? buildPersonAfflictionViews(person).filter((a) => a.status === 'active') : [],
    tags: alive ? buildPersonTags(sim, person) : []
  };
}
