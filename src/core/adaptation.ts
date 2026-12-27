import type {
  AdaptationOverview, AdaptationOutfit, AdaptationState, AdaptationWork,
  MaterialId, MaterialLedgerLine, MaterialStock, OutfitKind, Person, WorkKind
} from './contracts.js';
import { ageYearsAt } from './calendar.js';
import { craftToolsHour, getTool, hasTool, useTool } from './items.js';
import { addHouseholdPelts, appendLivelihoodLedger, householdPelts } from './livelihood.js';
import type { WorldSimulation } from './simulation.js';

export const MATERIAL_IDS: MaterialId[] = ['fiber', 'wood', 'stone', 'clay'];
export const MATERIAL_LABELS: Record<MaterialId, string> = { fiber: '草纤维', wood: '木料', stone: '石料', clay: '黏土' };
export const WORK_SPECS: Record<WorkKind, { label: string; need: MaterialStock; requiredLabor: number }> = {
  well: { label: '水井', need: { fiber: 0, wood: 2, stone: 3, clay: 1 }, requiredLabor: 12 },
  canal: { label: '水渠', need: { fiber: 0, wood: 1, stone: 2, clay: 4 }, requiredLabor: 18 },
  reservoir: { label: '蓄水池', need: { fiber: 0, wood: 0, stone: 2, clay: 4 }, requiredLabor: 15 }
};
export interface OutfitSpec {
  label: string;
  protection: number;
  wearPerColdHour: number;
}
/** 外衣规格表：蓑衣（草纤维 4）与皮裘（兽皮 3）的防护与受寒磨损都从这里查。 */
export const OUTFIT_SPECS: Record<OutfitKind, OutfitSpec> = {
  raincoat: { label: '蓑衣', protection: 0.30, wearPerColdHour: 1 / 8640 },
  furcoat: { label: '皮裘', protection: 0.60, wearPerColdHour: 1 / 12960 }
};
export const RAINCOAT_FIBER = 4;
export const RAINCOAT_PROTECTION = OUTFIT_SPECS.raincoat.protection;
export const RAINCOAT_WEAR_PER_COLD_HOUR = OUTFIT_SPECS.raincoat.wearPerColdHour;
export const FURCOAT_PELTS = 3;
export const FURCOAT_PROTECTION = OUTFIT_SPECS.furcoat.protection;
export const FURCOAT_WEAR_PER_COLD_HOUR = OUTFIT_SPECS.furcoat.wearPerColdHour;
/** 没有制衣手艺的人在纤维已够 4 份、又确有受寒缺衣家人时，边看边学所得的经验。 */
export const LEARN_RAINCOAT_XP = 25;

export function outfitProtection(state: AdaptationState, personId: string): number {
  const o = state.outfits[personId];
  if (!o || o.condition <= 0) return 0;
  return OUTFIT_SPECS[o.item]?.protection ?? 0;
}
export function wearOutfitsForColdHour(state: AdaptationState, personId: string): void {
  const o = state.outfits[personId];
  if (!o) return;
  const spec = OUTFIT_SPECS[o.item];
  if (!spec) return;
  o.condition = Math.max(0, o.condition - spec.wearPerColdHour);
  if (o.condition <= 0) delete state.outfits[personId];
}

export function emptyStock(): MaterialStock { return { fiber: 0, wood: 0, stone: 0, clay: 0 }; }
export function createAdaptationState(): AdaptationState {
  return { version: 1, materials: {}, outfits: {}, works: [], ledger: [], workSeq: 0, ledgerSeq: 0 };
}
export function normalizeAdaptationState(raw: unknown): AdaptationState {
  const r = raw && typeof raw === 'object' ? raw as Partial<AdaptationState> : {};
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v));
  return {
    version: 1,
    materials: obj(r.materials) ? r.materials as Record<string, MaterialStock> : {},
    outfits: obj(r.outfits) ? r.outfits as Record<string, AdaptationOutfit> : {},
    works: Array.isArray(r.works) ? r.works : [],
    ledger: Array.isArray(r.ledger) ? r.ledger : [],
    workSeq: typeof r.workSeq === 'number' ? r.workSeq : 0,
    ledgerSeq: typeof r.ledgerSeq === 'number' ? r.ledgerSeq : 0
  };
}

export function hasAnyWork(state: AdaptationState, settlementId: string, kind: WorkKind): boolean {
  return state.works.some((w) => w.settlementId === settlementId && w.kind === kind);
}
export function hasCompletedWork(state: AdaptationState, settlementId: string, kind: WorkKind): boolean {
  return state.works.some((w) => w.settlementId === settlementId && w.kind === kind && w.status === 'complete');
}
export function stockFor(state: AdaptationState, householdId: string): MaterialStock {
  return (state.materials[householdId] ??= emptyStock());
}
export function materialAvailable(sim: WorldSimulation, settlementId: string, material: MaterialId): boolean {
  const s = sim.settlements.find((x) => x.id === settlementId && x.active);
  if (!s) return false;
  const size = sim.world.size;
  const cx = Math.floor(s.x);
  const cz = Math.floor(s.z);
  for (let dz = -8; dz <= 8; dz++) {
    for (let dx = -8; dx <= 8; dx++) {
      const x = cx + dx;
      const z = cz + dz;
      if (x < 0 || z < 0 || x >= size || z >= size) continue;
      const i = z * size + x;
      if (sim.world.heights[i] < sim.world.waterLevel) continue;
      const biome = sim.world.biomes[i];
      const wd = sim.world.waterDist[i] ?? 9999;
      if (material === 'fiber' && biome >= 1 && biome <= 3) return true;
      if (material === 'wood' && biome === 2) return true;
      if (material === 'stone' && biome === 4) return true;
      if (material === 'clay' && wd >= 1 && wd <= 2) return true;
    }
  }
  return false;
}

/**
 * 河边卵石：给匠人做工具时采石的另一条来路（半径 8 格内有一格临水的陆地，waterDist 1–2）。
 * 默认的 materialAvailable('stone') 只在岩地 biome 4 有石；真实 5000 人档里 98 个活跃聚落中
 * 只有 8 个的半径 8 内有岩地，石斧要靠它才做得出来，矛和锄就永远轮不到。
 * 只有带 allowRiverStone 的采集（tools craft）走这条；公共工程与旧三参/四参调用口径不变。
 */
export function riverStoneAvailable(sim: WorldSimulation, settlementId: string): boolean {
  const s = sim.settlements.find((x) => x.id === settlementId && x.active);
  if (!s) return false;
  const size = sim.world.size;
  const cx = Math.floor(s.x);
  const cz = Math.floor(s.z);
  for (let dz = -8; dz <= 8; dz++) {
    for (let dx = -8; dx <= 8; dx++) {
      const x = cx + dx;
      const z = cz + dz;
      if (x < 0 || z < 0 || x >= size || z >= size) continue;
      const i = z * size + x;
      if (sim.world.heights[i] < sim.world.waterLevel) continue;
      const wd = sim.world.waterDist[i] ?? 9999;
      if (wd >= 1 && wd <= 2) return true;
    }
  }
  return false;
}

interface MaterialLedgerInput {
  tick: number;
  settlementId: string;
  householdId: string;
  kind: MaterialLedgerLine['kind'];
  material: MaterialId | null;
  amount: number;
  note?: string;
}

export function appendMaterialLedger(state: AdaptationState, entry: MaterialLedgerInput): MaterialLedgerLine {
  const line: MaterialLedgerLine = {
    id: 'ML' + String(++state.ledgerSeq),
    tick: entry.tick,
    settlementId: entry.settlementId,
    householdId: entry.householdId,
    kind: entry.kind,
    material: entry.material,
    amount: entry.amount,
    note: entry.note ?? ''
  };
  state.ledger.push(line);
  return line;
}

/**
 * 采集一份材料：只在该家户所在聚落半径 8 格内确有对应地类时入账。
 * 可选的第 4 参 actor 若是持石斧的本人且采的是木料：本次 +2 木料，并消耗石斧 1 点耐久。
 * 不传 actor 时与原三参调用完全一致（+1、账目 amount 1、note `采集X`）。
 * 第 5 参 allowRiverStone（匠人做工具时传 true）额外允许在河边卵石地类采石；默认 false，旧调用不变。
 */
export function gatherOneMaterial(
  sim: WorldSimulation,
  householdId: string,
  material: MaterialId,
  actor?: Person,
  allowRiverStone = false
): boolean {
  const state = sim.civ.adaptation;
  const household = sim.civ.households.find((h) => h.id === householdId);
  if (!household) return false;
  if (!materialAvailable(sim, household.settlementId, material)) {
    const riverStone = allowRiverStone && material === 'stone' && riverStoneAvailable(sim, household.settlementId);
    if (!riverStone) return false;
  }
  const axeHolder =
    material === 'wood' && actor && getTool(sim.civ.livelihood, actor.id, 'stoneAxe') ? actor : null;
  const amount = axeHolder ? 2 : 1;
  stockFor(state, householdId)[material] += amount;
  appendMaterialLedger(state, {
    tick: sim.tick,
    settlementId: household.settlementId,
    householdId,
    kind: 'gather',
    material,
    amount,
    note: axeHolder ? `${axeHolder.name} 用石斧砍了两份木料` : `采集${MATERIAL_LABELS[material]}`
  });
  if (axeHolder) useTool(sim, axeHolder.id, 'stoneAxe', sim.tick);
  sim.revision++;
  return true;
}

export function buildAdaptationOverview(sim: WorldSimulation): AdaptationOverview {
  const state = sim.civ.adaptation;
  const name = (id: string) => sim.getPersonById(id)?.name ?? id;
  return {
    materials: Object.keys(state.materials).sort().map((householdId) => {
      const h = sim.civ.households.find((x) => x.id === householdId);
      return { householdId, headName: name(h?.headId ?? ''), stock: state.materials[householdId] };
    }),
    outfits: Object.keys(state.outfits).sort().map((pid) => {
      const outfit = state.outfits[pid];
      return {
        personId: pid,
        name: name(pid),
        item: outfit.item,
        label: OUTFIT_SPECS[outfit.item]?.label ?? outfit.item,
        condition: outfit.condition
      };
    }),
    works: state.works,
    recentLedger: state.ledger.slice(-24).reverse()
  };
}

function addWork(state: AdaptationState, settlementId: string, kind: WorkKind, T: number): AdaptationWork {
  const spec = WORK_SPECS[kind];
  const work: AdaptationWork = {
    id: 'W' + String(++state.workSeq),
    settlementId,
    kind,
    status: 'building',
    need: { ...spec.need },
    paid: emptyStock(),
    laborHours: 0,
    requiredLabor: spec.requiredLabor,
    startedTick: T,
    completedTick: null
  };
  state.works.push(work);
  return work;
}

/**
 * 聚落级公共工程按需发起：有田的聚落遇到偏干就修水渠，旱歉风险偏高就修蓄水池，
 * 有田离地表水超过 5 格就打水井。每种工程一旦存在（施工中或已完工）就不再重复发起；
 * 没有气候数组的旧世界不发起水渠、蓄水池，但水井仍按 waterDist 发起。
 */
export function ensureNeededWorks(sim: WorldSimulation, settlementId: string, T: number): void {
  if (!sim.settlements.some((s) => s.id === settlementId && s.active)) return;
  const state = sim.civ.adaptation;
  const fields = sim.civ.fields.filter((f) => f.settlementId === settlementId);
  const wetNeed = fields.some((f) => {
    const c = sim.climateAtCell(f.cell);
    return c.hasClimate && c.cropMoisture < 0.90;
  });
  const dryNeed = fields.some((f) => {
    const c = sim.climateAtCell(f.cell);
    return c.hasClimate && c.droughtRisk > 0.08;
  });
  const wellNeed = fields.some((f) => (sim.world.waterDist[f.cell] ?? 9999) > 5);
  if (wetNeed && !hasAnyWork(state, settlementId, 'canal')) addWork(state, settlementId, 'canal', T);
  if (dryNeed && !hasAnyWork(state, settlementId, 'reservoir')) addWork(state, settlementId, 'reservoir', T);
  if (wellNeed && !hasAnyWork(state, settlementId, 'well')) addWork(state, settlementId, 'well', T);
}

/**
 * 每个行动时隙（每 4 小时，由 act 在空时隙调用一次）里只做一件事：
 * 先由受寒缺衣的户采草纤维、编蓑衣；其余情况下，聚落里最早的施工中工程缺哪份料，
 * 就从库存投 1 份，或去采 1 份可采的料；料全部投齐后，每时隙只投 1 工时，
 * 工时达到 requiredLabor 的那一隙完工并写 completedTick。本函数自己不判断时隙。
 */
export function adaptationHour(sim: WorldSimulation, person: Person, T: number): boolean {
  if (!person.alive || person.settledTick === null || person.householdId === null) return false;
  if (person.bondId !== null || ageYearsAt(person.birthTick, T) < 16) return false;
  const state = sim.civ.adaptation;
  const household = sim.civ.households.find((h) => h.id === person.householdId && h.memberIds.includes(person.id));
  if (!household) return false;
  const coldAt = (m: Person): number => {
    const home = m.homeCell ?? person.homeCell ?? 0;
    const here = Math.floor(m.z) * sim.world.size + Math.floor(m.x);
    return Math.max(sim.climateAtCell(home).coldIntensity, sim.climateAtCell(here).coldIntensity);
  };
  const needMember = household.memberIds
    .map((id) => sim.getPersonById(id))
    .filter((m): m is Person => !!m && m.alive && outfitProtection(state, m.id) === 0 && coldAt(m) > 0)
    .sort((a, b) => coldAt(b) - coldAt(a) || a.id.localeCompare(b.id))[0];
  if (needMember) {
    // 骨针省料：持骨针者做一件外衣时雨蓑纤维 4→3、皮裘兽皮 3→2，做成磨骨针 1 点耐久。
    const needle = hasTool(sim.civ.livelihood, person.id, 'boneNeedle');
    const needFiber = needle ? RAINCOAT_FIBER - 1 : RAINCOAT_FIBER;
    const needPelts = needle ? FURCOAT_PELTS - 1 : FURCOAT_PELTS;
    const canSewRaincoat = (p: Person): boolean =>
      (p.skills.L02?.grade ?? 0) >= 1 || (p.skills.L06?.grade ?? 0) >= 1;
    const canMakeFurcoat = (p: Person): boolean =>
      canSewRaincoat(p) || (p.skills.L04?.grade ?? 0) >= 1 || (p.skills.L05?.grade ?? 0) >= 1;
    // 有会做皮裘的人（L02/L04/L05/L06 任一 ≥1）且户兽皮够 needPelts 张：先做皮裘给最冷的无衣成员。
    if (householdPelts(sim.civ.livelihood, household.id) >= needPelts && canMakeFurcoat(person)) {
      addHouseholdPelts(sim.civ.livelihood, household.id, -needPelts);
      state.outfits[needMember.id] = {
        personId: needMember.id,
        item: 'furcoat',
        condition: 1,
        madeTick: T,
        madeBy: person.id
      };
      const furNote = `${person.name} 用 ${needPelts} 张兽皮做成皮裘给 ${needMember.name}`;
      appendMaterialLedger(state, {
        tick: T,
        settlementId: household.settlementId,
        householdId: household.id,
        kind: 'craft',
        material: null,
        amount: needPelts,
        note: furNote
      });
      appendLivelihoodLedger(sim.civ.livelihood, {
        tick: T,
        settlementId: household.settlementId,
        householdId: household.id,
        kind: 'craft',
        note: furNote
      });
      if (needle) useTool(sim, person.id, 'boneNeedle', T);
      sim.revision++;
      return true;
    }
    // 无纤维来源就什么也不做：不建库存条目、不采集、也不凭空送衣。
    if (!materialAvailable(sim, household.settlementId, 'fiber')) return false;
    const stock = stockFor(state, household.id);
    if (stock.fiber < needFiber) {
      stock.fiber += 1;
      appendMaterialLedger(state, {
        tick: T,
        settlementId: household.settlementId,
        householdId: household.id,
        kind: 'gather',
        material: 'fiber',
        amount: 1,
        note: `${person.name} 采了一份草纤维`
      });
      return true;
    }
    if (canSewRaincoat(person)) {
      stock.fiber -= needFiber;
      state.outfits[needMember.id] = {
        personId: needMember.id,
        item: 'raincoat',
        condition: 1,
        madeTick: T,
        madeBy: person.id
      };
      appendMaterialLedger(state, {
        tick: T,
        settlementId: household.settlementId,
        householdId: household.id,
        kind: 'craft',
        material: 'fiber',
        amount: needFiber,
        note: `${person.name} 用 ${needFiber} 份草纤维编成蓑衣给 ${needMember.name}`
      });
      if (needle) useTool(sim, person.id, 'boneNeedle', T);
      return true;
    }
    // 学手艺：草纤维已够 needFiber 份、又确有受寒缺衣的家人，但此人还没有制衣手艺（L02/L06 都 <1）：
    // 本次只是边看边学，不扣料、不做衣；L06 满 100 经验升到 1 级后，下一隙就能缝蓑衣。
    const learner = (person.skills.L06 ??= { grade: 0, xp: 0 });
    learner.xp += LEARN_RAINCOAT_XP;
    while (learner.xp >= 100 && learner.grade < 100) {
      learner.xp -= 100;
      learner.grade += 1;
    }
    appendLivelihoodLedger(sim.civ.livelihood, {
      tick: T,
      settlementId: household.settlementId,
      householdId: household.id,
      kind: 'learn',
      note: `${person.name} 边看边学编蓑衣`
    });
    sim.revision++;
    return false;
  }
  // 受寒制衣之后、公共工程之前：主业为匠人的本户成员给缺工具的家人做一件工具；
  // 材料不够或匠人不缺工具就什么也不做，继续走公共工程。
  if (craftToolsHour(sim, person, T, (s, hid, material, actor) => gatherOneMaterial(s, hid, material, actor, true))) {
    return true;
  }

  if (!sim.settlements.some((s) => s.id === household.settlementId && s.active)) return false;
  ensureNeededWorks(sim, household.settlementId, T);
  const work = state.works.find((w) => w.settlementId === household.settlementId && w.status === 'building');
  if (!work) return false;
  const matStock = state.materials[household.id] ?? emptyStock();
  const short = MATERIAL_IDS.filter((m) => work.paid[m] < work.need[m]);
  const stocked = short.find((m) => matStock[m] > 0);
  if (stocked) {
    stockFor(state, household.id)[stocked] -= 1;
    work.paid[stocked] += 1;
    appendMaterialLedger(state, {
      tick: T,
      settlementId: household.settlementId,
      householdId: household.id,
      kind: 'deposit',
      material: stocked,
      amount: 1,
      note: `${person.name} 为${WORK_SPECS[work.kind].label}投料`
    });
    return true;
  }
  const gatherable = short.find((m) => materialAvailable(sim, household.settlementId, m));
  if (gatherable) return gatherOneMaterial(sim, household.id, gatherable, person);
  if (short.length > 0) return false;
  if (work.laborHours < work.requiredLabor) {
    work.laborHours += 1;
    if (work.laborHours === work.requiredLabor) {
      work.status = 'complete';
      work.completedTick = T;
    }
    return true;
  }
  return false;
}
