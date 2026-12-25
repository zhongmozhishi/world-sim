import type {
  AdaptationOverview, AdaptationOutfit, AdaptationState,
  MaterialId, MaterialLedgerLine, MaterialStock, WorkKind
} from './contracts.js';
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
