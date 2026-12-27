/**
 * 第 60 轮「生计」的共享状态：主业、个人工具、户级兽皮和账。
 * 这里只放类型、默认值、归一化和最小读写辅助；规则分别在 occupation.ts / items.ts。
 */
export type OccupationKind = 'farmer' | 'forager' | 'hunter' | 'artisan' | 'fisher' | 'laborer';

export const OCCUPATION_KINDS: OccupationKind[] = ['farmer', 'forager', 'hunter', 'artisan', 'fisher', 'laborer'];

export const OCCUPATION_LABELS: Record<OccupationKind, string> = {
  farmer: '农人',
  forager: '采食者',
  hunter: '猎户',
  artisan: '匠人',
  fisher: '渔户',
  laborer: '杂工'
};

export interface OccupationRecord {
  job: OccupationKind;
  sinceTick: number;
}

export type ToolKind =
  | 'stoneAxe'
  | 'stoneHoe'
  | 'spear'
  | 'bow'
  | 'diggingStick'
  | 'basket'
  | 'fishHook'
  | 'fishingNet'
  | 'boneNeedle'
  | 'adze';

export interface PersonalTool {
  id: string;
  kind: ToolKind;
  durability: number;
  maxDurability: number;
  madeTick: number;
  madeBy: string;
}

export type LivelihoodLedgerKind = 'craft' | 'hunt' | 'fish' | 'job' | 'broken' | 'trade' | 'learn';

export interface LivelihoodLedgerLine {
  id: string;
  tick: number;
  settlementId: string;
  householdId: string;
  kind: LivelihoodLedgerKind;
  note: string;
}

export interface LivelihoodState {
  version: 1;
  /** 工具编号 TL1、TL2… */
  seq: number;
  /** 生计账编号 LL1、LL2… */
  ledgerSeq: number;
  occupations: Record<string, OccupationRecord>;
  tools: Record<string, PersonalTool[]>;
  /** householdId -> 兽皮张数（整数） */
  pelts: Record<string, number>;
  /** 第 61 轮：水格索引（字符串）-> 鱼量；没捕过的水格不入表（当满额算） */
  fishStock: Record<string, number>;
  ledger: LivelihoodLedgerLine[];
}

export function createLivelihoodState(): LivelihoodState {
  return { version: 1, seq: 0, ledgerSeq: 0, occupations: {}, tools: {}, pelts: {}, fishStock: {}, ledger: [] };
}

export function normalizeLivelihoodState(raw: unknown): LivelihoodState {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<LivelihoodState>) : {};
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const occupations: Record<string, OccupationRecord> = {};
  if (obj(r.occupations)) {
    for (const pid of Object.keys(r.occupations)) {
      const o = r.occupations[pid] as Partial<OccupationRecord> | undefined;
      if (!o || typeof o !== 'object') continue;
      if (!OCCUPATION_KINDS.includes(o.job as OccupationKind)) continue;
      occupations[pid] = { job: o.job as OccupationKind, sinceTick: typeof o.sinceTick === 'number' ? o.sinceTick : 0 };
    }
  }
  const tools: Record<string, PersonalTool[]> = {};
  if (obj(r.tools)) {
    for (const pid of Object.keys(r.tools)) {
      const list = r.tools[pid];
      if (!Array.isArray(list)) continue;
      const kept: PersonalTool[] = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const t = item as Partial<PersonalTool>;
        if (typeof t.id !== 'string' || typeof t.kind !== 'string' || typeof t.durability !== 'number') continue;
        kept.push({
          id: t.id,
          kind: t.kind,
          durability: t.durability,
          maxDurability: typeof t.maxDurability === 'number' ? t.maxDurability : t.durability,
          madeTick: typeof t.madeTick === 'number' ? t.madeTick : 0,
          madeBy: typeof t.madeBy === 'string' ? t.madeBy : ''
        });
      }
      tools[pid] = kept;
    }
  }
  const pelts: Record<string, number> = {};
  if (obj(r.pelts)) {
    for (const hid of Object.keys(r.pelts)) {
      const n = r.pelts[hid];
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) pelts[hid] = Math.floor(n);
    }
  }
  const ledger = Array.isArray(r.ledger) ? (r.ledger as LivelihoodLedgerLine[]) : [];
  const fishStock: Record<string, number> = {};
  if (obj(r.fishStock)) {
    for (const key of Object.keys(r.fishStock)) {
      const n = r.fishStock[key];
      if (typeof n === 'number' && Number.isFinite(n) && n >= 0) fishStock[key] = n;
    }
  }
  return {
    version: 1,
    seq: typeof r.seq === 'number' ? r.seq : 0,
    ledgerSeq: typeof r.ledgerSeq === 'number' ? r.ledgerSeq : 0,
    occupations,
    tools,
    pelts,
    fishStock,
    ledger
  };
}

export interface LivelihoodLedgerInput {
  tick: number;
  settlementId: string;
  householdId: string;
  kind: LivelihoodLedgerKind;
  note: string;
}

export function appendLivelihoodLedger(state: LivelihoodState, entry: LivelihoodLedgerInput): LivelihoodLedgerLine {
  const line: LivelihoodLedgerLine = {
    id: 'LL' + String(++state.ledgerSeq),
    tick: entry.tick,
    settlementId: entry.settlementId,
    householdId: entry.householdId,
    kind: entry.kind,
    note: entry.note
  };
  state.ledger.push(line);
  return line;
}

export function householdPelts(state: LivelihoodState, householdId: string): number {
  return state.pelts[householdId] ?? 0;
}

export function addHouseholdPelts(state: LivelihoodState, householdId: string, amount: number): number {
  const next = Math.max(0, Math.floor((state.pelts[householdId] ?? 0) + amount));
  if (next === 0) delete state.pelts[householdId];
  else state.pelts[householdId] = next;
  return next;
}

export function toolsFor(state: LivelihoodState, personId: string): PersonalTool[] {
  return state.tools[personId] ?? [];
}

export function getOccupation(state: LivelihoodState, personId: string): OccupationRecord | null {
  return state.occupations[personId] ?? null;
}
