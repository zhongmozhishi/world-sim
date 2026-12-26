import type {
  AdaptationOverview, AdaptationOutfit, AdaptationState, AdaptationWork,
  MaterialId, MaterialLedgerLine, MaterialStock, Person, WorkKind
} from './contracts.js';
import { ageYearsAt } from './calendar.js';
import { climateAt } from './climate.js';
import type { WorldSimulation } from './simulation.js';

export const MATERIAL_IDS: MaterialId[] = ['fiber', 'wood', 'stone', 'clay'];
export const MATERIAL_LABELS: Record<MaterialId, string> = { fiber: '草纤维', wood: '木料', stone: '石料', clay: '黏土' };
export const WORK_SPECS: Record<WorkKind, { label: string; need: MaterialStock; requiredLabor: number }> = {
  well: { label: '水井', need: { fiber: 0, wood: 2, stone: 3, clay: 1 }, requiredLabor: 12 },
  canal: { label: '水渠', need: { fiber: 0, wood: 1, stone: 2, clay: 4 }, requiredLabor: 18 },
  reservoir: { label: '蓄水池', need: { fiber: 0, wood: 0, stone: 2, clay: 4 }, requiredLabor: 15 }
};
export const RAINCOAT_FIBER = 4;
export const RAINCOAT_PROTECTION = 0.30;
export const RAINCOAT_WEAR_PER_COLD_HOUR = 1 / 8640;

export function outfitProtection(state: AdaptationState, personId: string): number {
  const o = state.outfits[personId];
  return o && o.item === 'raincoat' && o.condition > 0 ? RAINCOAT_PROTECTION : 0;
}
export function wearOutfitsForColdHour(state: AdaptationState, personId: string): void {
  const o = state.outfits[personId];
  if (!o) return;
  o.condition = Math.max(0, o.condition - RAINCOAT_WEAR_PER_COLD_HOUR);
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

/** 采集一份材料：只在该家户所在聚落半径 8 格内确有对应地类时入账。本阶段不自动调用。 */
export function gatherOneMaterial(sim: WorldSimulation, householdId: string, material: MaterialId): boolean {
  const state = sim.civ.adaptation;
  const household = sim.civ.households.find((h) => h.id === householdId);
  if (!household) return false;
  if (!materialAvailable(sim, household.settlementId, material)) return false;
  stockFor(state, householdId)[material] += 1;
  appendMaterialLedger(state, {
    tick: sim.tick,
    settlementId: household.settlementId,
    householdId,
    kind: 'gather',
    material,
    amount: 1,
    note: `采集${MATERIAL_LABELS[material]}`
  });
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
    outfits: Object.keys(state.outfits).sort().map((pid) => ({
      personId: pid, name: name(pid), condition: state.outfits[pid].condition
    })),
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
    const c = climateAt(sim.world, f.cell);
    return c.hasClimate && c.cropMoisture < 0.90;
  });
  const dryNeed = fields.some((f) => {
    const c = climateAt(sim.world, f.cell);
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
    return Math.max(climateAt(sim.world, home).coldIntensity, climateAt(sim.world, here).coldIntensity);
  };
  const needMember = household.memberIds
    .map((id) => sim.getPersonById(id))
    .filter((m): m is Person => !!m && m.alive && outfitProtection(state, m.id) === 0 && coldAt(m) > 0)
    .sort((a, b) => coldAt(b) - coldAt(a) || a.id.localeCompare(b.id))[0];
  if (needMember) {
    // 无纤维来源就什么也不做：不建库存条目、不采集、也不凭空送衣。
    if (!materialAvailable(sim, household.settlementId, 'fiber')) return false;
    const stock = stockFor(state, household.id);
    if (stock.fiber < RAINCOAT_FIBER) {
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
    if ((person.skills.L02?.grade ?? 0) >= 1 || (person.skills.L06?.grade ?? 0) >= 1) {
      stock.fiber -= RAINCOAT_FIBER;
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
        amount: RAINCOAT_FIBER,
        note: `${person.name} 用 4 份草纤维编成蓑衣给 ${needMember.name}`
      });
      return true;
    }
    // 无制衣手艺的户不制衣，但仍可在同一时隙为聚落公共工程出力。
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
  if (gatherable) return gatherOneMaterial(sim, household.id, gatherable);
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
