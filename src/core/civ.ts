import type {
  AdaptationState,
  CivicAuthorityView,
  CivicBondView,
  CivicDebtView,
  CivicEvidence,
  CivicFieldView,
  CivicHouseholdView,
  CivicLedgerView,
  CivicOverview,
  CivicSettlementDetail,
  CivicSettlementReport,
  CivicStageId,
  CivicStageReport,
  CivicSummary,
  Person
} from './contracts.js';
import { buildAdaptationOverview, createAdaptationState, hasCompletedWork, normalizeAdaptationState } from './adaptation.js';
import { ageYearsAt, formatTick, TICKS_PER_YEAR } from './calendar.js';
import { fieldClimate } from './climate.js';
import { createLivelihoodState, normalizeLivelihoodState, type LivelihoodState } from './livelihood.js';
import { useTool } from './items.js';
import type { WorldSimulation } from './simulation.js';

/**
 * 第 34 轮设计的第一段可玩机制：家户、田、粮账、借粮、逾期债劳、裁断者、公仓征收。
 * 这些阈值为 demo 校准值，不是史实阈值。阶段由可核对的证据推导，不存在“升级”入口。
 */
export const CIV_VERSION = 1;
export const HOUSEHOLD_SURPLUS = 5;
export const FIELD_GROW_TICKS = 720;
export const LOAN_AMOUNT = 3;
export const LOAN_TERM_TICKS = 48;
export const BOND_HOURS = 120;
export const TITHE_RATE = 0.1;
export const SECOND_FIELD_GRANARY = 12;
export const MAX_FIELDS_PER_HOUSEHOLD = 2;
export const DROUGHT_CHANCE = 0.08;
export const ADULT_AGE = 16;
export const SOWING_FOOD_COST = 1;
export const BASE_HARVEST = 7;
export const FIELD_VIEW_LIMIT = 24;

const FIELD_STATUS_ORDER: Record<CivicFieldView['status'], number> = {
  growing: 0,
  ripe: 1,
  stubble: 2,
  untilled: 3
};

const FIELD_STATUS_LABELS: Record<CivicFieldView['status'], string> = {
  growing: '生长中',
  ripe: '已成熟',
  stubble: '茬地',
  untilled: '待垦'
};

export type CivicLedgerReason =
  | 'initial'
  | 'loan'
  | 'repay'
  | 'harvest'
  | 'tithe'
  | 'reward'
  | 'seed'
  | 'consumption';

export interface CivicHousehold {
  id: string;
  settlementId: string;
  headId: string;
  memberIds: string[];
  granary: number;
  foundedTick: number;
  fieldIds: string[];
}

export interface CivicField {
  id: string;
  settlementId: string;
  householdId: string;
  cell: number;
  status: 'untilled' | 'growing' | 'ripe' | 'stubble';
  sownTick: number | null;
  readyTick: number | null;
  yieldEstimate: number;
  lastHarvestTick: number | null;
  sowings: number;
  harvests: number;
  grainProduced: number;
  failedHarvests: number;
  sowedBy: string | null;
  harvestedBy: string | null;
  /** Tick when this household was allocated the plot; optional for old saves. */
  claimedTick?: number;
}

export interface CivicDebt {
  id: string;
  settlementId: string;
  creditorHouseholdId: string;
  debtorHouseholdId: string;
  amount: number;
  issuedTick: number;
  dueTick: number;
  status: 'open' | 'repaid' | 'defaulted';
  settledTick: number | null;
  bondId: string | null;
}

export interface CivicBond {
  id: string;
  debtId: string;
  settlementId: string;
  personId: string;
  creditorHouseholdId: string;
  remainingHours: number;
  rewardedHours: number;
  startedTick: number;
  endedTick: number | null;
  reason: string;
  lastRewardTick: number | null;
}

export interface CivicAuthority {
  settlementId: string;
  mediatorId: string;
  sinceTick: number;
}

export interface CivicLedgerLine {
  id: string;
  tick: number;
  from: string;
  to: string;
  amount: number;
  reason: CivicLedgerReason;
  note: string | null;
  settlementId: string | null;
  /** For household-grain consumption: the person who ate the grain. Optional for old saves. */
  consumerId?: string | null;
}

export interface CivicSettlementStats {
  harvests: number;
  harvestedGrain: number;
  droughtFailures: number;
  maxPostHarvestGranary: number;
  titheCount: number;
  titheGrain: number;
  loanCount: number;
  repeatExchanges: number;
}

export interface CivicState {
  version: number;
  /** 关闭后不自动借粮，用于证明债劳阶段不是写死的常量。 */
  autoLoans: boolean;
  households: CivicHousehold[];
  fields: CivicField[];
  debts: CivicDebt[];
  bonds: CivicBond[];
  authorities: CivicAuthority[];
  ledger: CivicLedgerLine[];
  publicGranary: Record<string, number>;
  stats: Record<string, CivicSettlementStats>;
  seq: { household: number; field: number; debt: number; bond: number; ledger: number };
  adaptation: AdaptationState;
  /** 第 60 轮「生计」：主业、工具、兽皮。旧档缺省时为空状态。 */
  livelihood: LivelihoodState;
}

const STAGE_LABELS: Record<CivicStageId, string> = {
  S0: '游居采集',
  S1: '定居村社',
  S2: '剩余粮仓',
  S3: '依附劳役',
  S4: '早期公权雏形'
};

const STAGE_ORDER: CivicStageId[] = ['S0', 'S1', 'S2', 'S3', 'S4'];
const STAGE_RANK: Record<CivicStageId, number> = { S0: 0, S1: 1, S2: 2, S3: 3, S4: 4 };

const STAGE_SUMMARIES: Record<CivicStageId, string> = {
  S0: '还没有一块田真正留下收成。',
  S1: '有人播过种，也有粮食真正归入家户粮仓。',
  S2: '一次收成之后，户仓里留下了不少于五份的余粮。',
  S3: '有据的逾期债劳已经开始为债权户产出，同时仍有自由生产者。',
  S4: '债劳、裁断者、公仓征收与反复仓账往来都留下了可核对的记录。'
};

const REASON_LABELS: Record<CivicLedgerReason, string> = {
  initial: '开局存粮',
  loan: '借粮',
  repay: '还粮',
  harvest: '收成入仓',
  tithe: '公仓征收',
  reward: '债劳折粮',
  seed: '播种耗粮',
  consumption: '吃粮'
};

const DEBT_STATUS_LABELS: Record<CivicDebt['status'], string> = {
  open: '未到期',
  repaid: '已偿还',
  defaulted: '已逾期'
};

export function createCivState(): CivicState {
  return {
    version: CIV_VERSION,
    autoLoans: true,
    households: [],
    fields: [],
    debts: [],
    bonds: [],
    authorities: [],
    ledger: [],
    publicGranary: {},
    stats: {},
    seq: { household: 0, field: 0, debt: 0, bond: 0, ledger: 0 },
    adaptation: createAdaptationState(),
    livelihood: createLivelihoodState()
  };
}

/** 第 2 版快照读取文明状态；旧版没有这个字段时从这里得到一个干净状态。 */
export function normalizeCivicState(raw: unknown): CivicState {
  const base = createCivState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<CivicState>;
  return {
    version: CIV_VERSION,
    autoLoans: r.autoLoans !== false,
    households: Array.isArray(r.households) ? r.households : [],
    fields: Array.isArray(r.fields) ? r.fields : [],
    debts: Array.isArray(r.debts) ? r.debts : [],
    bonds: Array.isArray(r.bonds) ? r.bonds : [],
    authorities: Array.isArray(r.authorities) ? r.authorities : [],
    ledger: Array.isArray(r.ledger) ? r.ledger : [],
    publicGranary: r.publicGranary && typeof r.publicGranary === 'object' ? r.publicGranary : {},
    stats: r.stats && typeof r.stats === 'object' ? r.stats : {},
    seq: { ...base.seq, ...(r.seq ?? {}) },
    adaptation: normalizeAdaptationState(r.adaptation),
    livelihood: normalizeLivelihoodState(r.livelihood)
  };
}

function emptyStats(): CivicSettlementStats {
  return {
    harvests: 0,
    harvestedGrain: 0,
    droughtFailures: 0,
    maxPostHarvestGranary: 0,
    titheCount: 0,
    titheGrain: 0,
    loanCount: 0,
    repeatExchanges: 0
  };
}

export function ensureSettlementStats(state: CivicState, settlementId: string): CivicSettlementStats {
  let stats = state.stats[settlementId];
  if (!stats) {
    stats = emptyStats();
    state.stats[settlementId] = stats;
  }
  return stats;
}

interface CivicIndexes {
  households: Map<string, CivicHousehold>;
  fields: Map<string, CivicField>;
}

const INDEXES = new WeakMap<CivicState, CivicIndexes>();

function civicIndexes(state: CivicState): CivicIndexes {
  let index = INDEXES.get(state);
  if (
    !index ||
    index.households.size !== state.households.length ||
    index.fields.size !== state.fields.length
  ) {
    index = {
      households: new Map(state.households.map((h) => [h.id, h])),
      fields: new Map(state.fields.map((f) => [f.id, f]))
    };
    INDEXES.set(state, index);
  }
  return index;
}

function getHousehold(state: CivicState, id: string): CivicHousehold | null {
  return civicIndexes(state).households.get(id) ?? null;
}

function getField(state: CivicState, id: string): CivicField | null {
  return civicIndexes(state).fields.get(id) ?? null;
}

function publicAccount(settlementId: string): string {
  return `public:${settlementId}`;
}

function nextId(state: CivicState, kind: keyof CivicState['seq'], prefix: string, width: number): string {
  state.seq[kind] += 1;
  return `${prefix}${String(state.seq[kind]).padStart(width, '0')}`;
}

function appendLedger(
  state: CivicState,
  line: Omit<CivicLedgerLine, 'id' | 'note' | 'settlementId'> & { note?: string; settlementId?: string | null }
): CivicLedgerLine {
  const record: CivicLedgerLine = {
    id: nextId(state, 'ledger', 'L', 6),
    tick: line.tick,
    from: line.from,
    to: line.to,
    amount: line.amount,
    reason: line.reason,
    note: line.note ?? null,
    settlementId: line.settlementId ?? null,
    ...(line.consumerId ? { consumerId: line.consumerId } : {})
  };
  state.ledger.push(record);
  return record;
}

function accountBalance(state: CivicState, account: string): number | null {
  if (account.startsWith('public:')) return state.publicGranary[account] ?? 0;
  return getHousehold(state, account)?.granary ?? null;
}

function changeAccount(state: CivicState, account: string, delta: number): void {
  if (account.startsWith('public:')) {
    state.publicGranary[account] = (state.publicGranary[account] ?? 0) + delta;
    return;
  }
  const household = getHousehold(state, account);
  if (!household) throw new Error(`unknown grain account: ${account}`);
  household.granary += delta;
}

/** 家户/公仓之间的粮食转移统一走这里。账本记录和余额只在这里一起改变。 */
export function transfer(
  state: CivicState,
  from: string,
  to: string,
  amount: number,
  reason: CivicLedgerReason,
  tick: number,
  note?: string,
  settlementId?: string
): CivicLedgerLine {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('amount must be a positive integer');
  const fromBalance = accountBalance(state, from);
  const toBalance = accountBalance(state, to);
  if (fromBalance === null) throw new Error(`unknown grain account: ${from}`);
  if (toBalance === null) throw new Error(`unknown grain account: ${to}`);
  if (fromBalance < amount) throw new Error(`insufficient grain in ${from}`);
  changeAccount(state, from, -amount);
  changeAccount(state, to, amount);
  const fromHousehold = getHousehold(state, from);
  const toHousehold = getHousehold(state, to);
  return appendLedger(state, {
    tick,
    from,
    to,
    amount,
    reason,
    note,
    settlementId: settlementId ?? fromHousehold?.settlementId ?? toHousehold?.settlementId ?? null
  });
}

function produceGrain(
  state: CivicState,
  household: CivicHousehold,
  amount: number,
  reason: 'harvest' | 'reward',
  tick: number,
  note: string
): void {
  household.granary += amount;
  appendLedger(state, {
    tick,
    from: reason === 'harvest' ? 'source:field' : 'source:labour',
    to: household.id,
    amount,
    reason,
    note,
    settlementId: household.settlementId
  });
}

/** 户仓供一人吃一份。在模拟的 tryFeed 中调用，与 harvest/loan/tithe 记在同一本账上。 */
export function consumeHouseholdGrain(
  state: CivicState,
  household: CivicHousehold,
  tick: number,
  note = '一人日食',
  consumerId?: string
): boolean {
  if (household.granary < 1) return false;
  household.granary -= 1;
  appendLedger(state, {
    tick,
    from: household.id,
    to: 'sink:consumption',
    amount: 1,
    reason: 'consumption',
    note,
    settlementId: household.settlementId,
    ...(consumerId ? { consumerId } : {})
  });
  return true;
}

function isEligibleAdult(person: Person | undefined, tick: number): person is Person {
  return !!person && person.alive && person.settledTick !== null && ageYearsAt(person.birthTick, tick) >= ADULT_AGE;
}

/** 在午夜把已定居的成年人收进户册，并给每个尚无田的家户在定居点附近找一块地。 */
export function syncHouseholds(sim: WorldSimulation): void {
  const state = sim.civ;
  const now = sim.tick;
  const byId = new Map(sim.people.map((p) => [p.id, p]));

  const activeMembers = new Map<string, Person[]>();
  for (const p of sim.people) {
    if (!p.alive || !p.householdId) continue;
    const list = activeMembers.get(p.householdId);
    if (list) list.push(p);
    else activeMembers.set(p.householdId, [p]);
  }
  for (const h of state.households) {
    const members = (activeMembers.get(h.id) ?? []).sort((a, b) => a.id.localeCompare(b.id));
    h.memberIds = members.map((p) => p.id);
    if (!members.length) continue;
    if (!h.memberIds.includes(h.headId)) {
      const sorted = [...members].sort(
        (a, b) => (a.settledTick ?? now) - (b.settledTick ?? now) || a.id.localeCompare(b.id)
      );
      h.headId = sorted[0].id;
    }
    const head = byId.get(h.headId);
    if (head?.settlementId) h.settlementId = head.settlementId;
  }

  const freshAdults = sim.people
    .filter((p) => isEligibleAdult(p, now) && p.settlementId !== null && p.householdId === null)
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const p of freshAdults) {
    let joined: CivicHousehold | null = null;
    const partnerLink = p.relations.find((r) => r.kind === 'partner');
    if (partnerLink) {
      const partner = byId.get(partnerLink.otherId);
      if (partner?.householdId && partner.settlementId === p.settlementId) {
        const candidate = getHousehold(state, partner.householdId);
        if (candidate && candidate.settlementId === p.settlementId) joined = candidate;
      }
    }
    if (joined) {
      p.householdId = joined.id;
      if (!joined.memberIds.includes(p.id)) joined.memberIds.push(p.id);
    } else {
      const household: CivicHousehold = {
        id: nextId(state, 'household', 'H', 5),
        settlementId: p.settlementId as string,
        headId: p.id,
        memberIds: [p.id],
        granary: 0,
        foundedTick: now,
        fieldIds: []
      };
      state.households.push(household);
      p.householdId = household.id;
    }
  }

  // 户的聚落归属跟随户主（聚落边界合并时把田的归属标签也一起更新）。
  for (const h of state.households) {
    for (const fieldId of h.fieldIds) {
      const field = getField(state, fieldId);
      if (field) field.settlementId = h.settlementId;
    }
  }
  for (const f of state.fields) {
    if (f.status === 'growing' && f.readyTick !== null && now >= f.readyTick) f.status = 'ripe';
  }

  const occupied = new Set(state.fields.map((f) => f.cell));
  const fieldsByHousehold = new Map<string, CivicField[]>();
  for (const f of state.fields) {
    const list = fieldsByHousehold.get(f.householdId);
    if (list) list.push(f);
    else fieldsByHousehold.set(f.householdId, [f]);
  }
  for (const h of state.households) {
    if (!h.memberIds.length) continue;
    let owned = fieldsByHousehold.get(h.id) ?? [];
    const wantSecond =
      owned.length >= 1 &&
      owned.some((f) => f.harvests > 0) &&
      h.granary >= SECOND_FIELD_GRANARY &&
      owned.length < MAX_FIELDS_PER_HOUSEHOLD;
    const wanted = owned.length === 0 ? 1 : wantSecond ? owned.length + 1 : owned.length;
    while (owned.length < Math.min(wanted, MAX_FIELDS_PER_HOUSEHOLD)) {
      const field = claimField(sim, state, h, occupied);
      if (!field) break;
      state.fields.push(field);
      h.fieldIds.push(field.id);
      owned.push(field);
      occupied.add(field.cell);
    }
  }
}

function claimField(
  sim: WorldSimulation,
  state: CivicState,
  household: CivicHousehold,
  occupied: Set<number>
): CivicField | null {
  const settlement = sim.settlements.find((s) => s.id === household.settlementId && s.active);
  if (!settlement) return null;
  const size = sim.world.size;
  const cx = settlement.x;
  const cz = settlement.z;
  const head = sim.getPersonById(household.headId);
  const homeCell = head?.homeCell ?? null;
  const homeX = homeCell !== null ? (homeCell % size) + 0.5 : cx;
  const homeZ = homeCell !== null ? Math.floor(homeCell / size) + 0.5 : cz;
  let best: { cell: number; score: number; distanceSq: number } | null = null;
  const centerX = Math.floor(cx);
  const centerZ = Math.floor(cz);
  for (let dz = -5; dz <= 5; dz++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (dx * dx + dz * dz > 25) continue;
      const x = centerX + dx;
      const z = centerZ + dz;
      if (x < 0 || z < 0 || x >= size || z >= size) continue;
      const cell = z * size + x;
      if (occupied.has(cell)) continue;
      if (sim.world.heights[cell] <= sim.world.waterLevel) continue;
      const factors = fieldClimate(sim.climateAtCell(cell), {
        irrigated: hasCompletedWork(state.adaptation, household.settlementId, 'canal')
      });
      if (factors.hasClimate && factors.cropSuitability < 0.2) continue;
      const distanceSq = (x + 0.5 - homeX) ** 2 + (z + 0.5 - homeZ) ** 2;
      const score = 6 * factors.cropSuitability - 0.05 * distanceSq;
      if (
        !best ||
        score > best.score ||
        (score === best.score && distanceSq < best.distanceSq) ||
        (score === best.score && distanceSq === best.distanceSq && cell < best.cell)
      ) {
        best = { cell, score, distanceSq };
      }
    }
  }
  if (!best) return null;
  return {
    id: nextId(state, 'field', 'F', 5),
    settlementId: household.settlementId,
    householdId: household.id,
    cell: best.cell,
    status: 'untilled',
    sownTick: null,
    readyTick: null,
    yieldEstimate: BASE_HARVEST,
    lastHarvestTick: null,
    sowings: 0,
    harvests: 0,
    grainProduced: 0,
    failedHarvests: 0,
    sowedBy: null,
    harvestedBy: null,
    claimedTick: sim.tick
  };
}

function chosenFieldWorker(sim: WorldSimulation, household: CivicHousehold, tick: number): Person | null {
  for (const id of household.memberIds) {
    const person = sim.getPersonById(id);
    if (!isEligibleAdult(person, tick) || person.bondId !== null) continue;
    if (person.householdId === household.id) return person;
  }
  return null;
}

/**
 * 每个行动时隙（每 4 小时）处理：在役债劳折粮，或者户内选出的自由成人照料田。
 * 返回 true 表示这个人这个时隙确实在债劳或下田，空时隙才轮到户内适应动作。
 */
export function civilizationHour(sim: WorldSimulation, person: Person, T: number): boolean {
  if (!person.alive || person.settledTick === null || person.householdId === null || T < 1) return false;
  if (person.bondId !== null) {
    workBond(sim, person, T);
    return true;
  }
  if (ageYearsAt(person.birthTick, T) < ADULT_AGE) return false;
  const state = sim.civ;
  const household = getHousehold(state, person.householdId);
  if (!household) return false;
  const worker = chosenFieldWorker(sim, household, T);
  if (!worker || worker.id !== person.id) return false;
  for (const fieldId of household.fieldIds) {
    const field = getField(state, fieldId);
    if (!field) continue;
    if (field.status === 'growing' && field.readyTick !== null && T >= field.readyTick) field.status = 'ripe';
    if (field.status === 'ripe') {
      harvestField(sim, state, household, field, T);
      return true;
    }
  }
  for (const fieldId of household.fieldIds) {
    const field = getField(state, fieldId);
    if (field && (field.status === 'untilled' || field.status === 'stubble')) {
      if (sowField(sim, state, household, field, person, T)) return true;
    }
  }
  return false;
}

function sowField(
  sim: WorldSimulation,
  state: CivicState,
  household: CivicHousehold,
  field: CivicField,
  worker: Person,
  T: number
): boolean {
  if (field.status !== 'untilled' && field.status !== 'stubble') return false;
  if (worker.carryingFood >= SOWING_FOOD_COST) {
    worker.carryingFood -= SOWING_FOOD_COST;
    appendLedger(state, {
      tick: T,
      from: `personal:${worker.id}`,
      to: `field:${field.id}`,
      amount: SOWING_FOOD_COST,
      reason: 'seed',
      note: `${worker.name} 拿出自有人力食物作种`,
      settlementId: household.settlementId
    });
  } else if (household.granary >= SOWING_FOOD_COST) {
    household.granary -= SOWING_FOOD_COST;
    appendLedger(state, {
      tick: T,
      from: household.id,
      to: `field:${field.id}`,
      amount: SOWING_FOOD_COST,
      reason: 'seed',
      note: `${worker.name} 从户仓取种`,
      settlementId: household.settlementId
    });
  } else {
    return false;
  }
  field.status = 'growing';
  field.sownTick = T;
  field.readyTick = T + FIELD_GROW_TICKS;
  field.sowedBy = worker.id;
  field.harvestedBy = null;
  field.sowings += 1;
  const factors = fieldClimate(sim.climateAtCell(field.cell), {
    irrigated: hasCompletedWork(state.adaptation, field.settlementId, 'canal')
  });
  field.yieldEstimate = Math.max(
    1,
    Math.round((BASE_HARVEST + Math.floor((worker.skills.F04?.grade ?? 0) / 12)) * factors.cropSuitability)
  );
  // 石锄：播种时耗一点耐久，本次预估收成 +1。
  if (useTool(sim, worker.id, 'stoneHoe', T)) field.yieldEstimate += 1;
  return true;
}

function harvestField(
  sim: WorldSimulation,
  state: CivicState,
  household: CivicHousehold,
  field: CivicField,
  T: number
): void {
  const worker = chosenFieldWorker(sim, household, T) ?? sim.getPersonById(field.sowedBy ?? '') ?? null;
  if (!worker) return;
  const stats = ensureSettlementStats(state, household.settlementId);
  const factors = fieldClimate(sim.climateAtCell(field.cell), {
    irrigated: hasCompletedWork(state.adaptation, field.settlementId, 'canal'),
    reservoir: hasCompletedWork(state.adaptation, field.settlementId, 'reservoir')
  });
  const drought = sim.rng.unit('civic', T, field.id, 'harvest', 0, 0, 'drought') < factors.droughtRisk;
  field.lastHarvestTick = T;
  if (drought) {
    field.failedHarvests += 1;
    field.status = 'stubble';
    field.sownTick = null;
    field.readyTick = null;
    field.harvestedBy = null;
    stats.droughtFailures += 1;
    worker.history.push({ tick: T, kind: 'civic_harvest_failed', text: '这一季的田没能挺过干旱。' });
    return;
  }
  const gross = Math.max(
    1,
    Math.round((BASE_HARVEST + Math.floor((worker.skills.F04?.grade ?? 0) / 12)) * factors.cropSuitability)
  );
  field.yieldEstimate = gross;
  field.harvests += 1;
  field.grainProduced += gross;
  field.harvestedBy = worker.id;
  produceGrain(state, household, gross, 'harvest', T, `${worker.name} 收成 ${gross} 份`);
  stats.harvests += 1;
  stats.harvestedGrain += gross;
  const authority = state.authorities.find((a) => a.settlementId === household.settlementId);
  if (authority && gross >= 4) {
    const tithe = Math.max(1, Math.floor(gross * TITHE_RATE));
    const publicId = publicAccount(household.settlementId);
    transfer(state, household.id, publicId, tithe, 'tithe', T, `${household.id} 收成 ${gross} 份，公仓按一成征收`, household.settlementId);
    stats.titheCount += 1;
    stats.titheGrain += tithe;
  }
  if (household.granary > stats.maxPostHarvestGranary) stats.maxPostHarvestGranary = household.granary;
  if (stats.harvests === 1) {
    sim.emit(
      T,
      'civic_harvest',
      '第一次收成归仓',
      `${worker.name} 的田产出了 ${gross} 份粮食，先归入自己的家户粮仓。`,
      [worker.id],
      household.settlementId
    );
  }
  field.status = 'stubble';
  field.sownTick = null;
  field.readyTick = null;
}

function workBond(sim: WorldSimulation, person: Person, T: number): void {
  const state = sim.civ;
  if (!person.bondId) return;
  const bond = state.bonds.find((b) => b.id === person.bondId);
  if (!bond || bond.endedTick !== null) return;
  const creditor = getHousehold(state, bond.creditorHouseholdId);
  if (!creditor) {
    bond.endedTick = T;
    person.bondId = null;
    return;
  }
  const hours = Math.min(4, bond.remainingHours);
  if (hours <= 0) return;
  bond.remainingHours -= hours;
  bond.rewardedHours += hours;
  bond.lastRewardTick = T;
  produceGrain(state, creditor, hours, 'reward', T, `${person.name} 的 ${hours} 小时债劳折粮`);
  if (bond.remainingHours === 0) {
    bond.endedTick = T;
    person.bondId = null;
    person.history.push({
      tick: T,
      kind: 'civic_released',
      text: `在债权户 ${creditor.id} 处抵满 ${BOND_HOURS} 小时债劳，原因记录为：${bond.reason}。`
    });
    sim.emit(
      T,
      'civic_release',
      '债劳工时抵满',
      `${person.name} 已抵满 ${BOND_HOURS} 小时债劳，恢复自由。`,
      [person.id],
      bond.settlementId
    );
  }
}

function cleanupDeadBonds(sim: WorldSimulation, now: number): void {
  for (const bond of sim.civ.bonds) {
    if (bond.endedTick !== null) continue;
    const person = sim.getPersonById(bond.personId);
    if (person?.alive) continue;
    bond.endedTick = now;
    if (person) person.bondId = null;
  }
}

function ensureAuthority(sim: WorldSimulation, state: CivicState, settlementId: string, now: number): void {
  if (state.authorities.some((a) => a.settlementId === settlementId)) return;
  const heads = state.households
    .filter((h) => h.settlementId === settlementId && h.memberIds.length > 0)
    .map((h) => sim.getPersonById(h.headId))
    .filter((p): p is Person => !!p && p.alive && ageYearsAt(p.birthTick, now) >= ADULT_AGE);
  if (!heads.length) return;
  heads.sort(
    (a, b) => ageYearsAt(b.birthTick, now) - ageYearsAt(a.birthTick, now) || a.id.localeCompare(b.id)
  );
  const mediator = heads[0];
  state.authorities.push({ settlementId, mediatorId: mediator.id, sinceTick: now });
  mediator.history.push({
    tick: now,
    kind: 'civic_authority',
    text: '在一笔逾期粮债出现后，被同聚落户主视为裁断者。'
  });
  sim.emit(
    now,
    'civic_authority',
    '裁断者出现',
    `${mediator.name} 成为同聚落的裁断者；此后每次收成会向公仓征收一部分。`,
    [mediator.id],
    settlementId
  );
}

function processDueDebts(sim: WorldSimulation, now: number): void {
  const state = sim.civ;
  const due = state.debts
    .filter((d) => d.status === 'open' && d.dueTick <= now)
    .sort((a, b) => a.dueTick - b.dueTick || a.id.localeCompare(b.id));
  for (const debt of due) {
    const debtor = getHousehold(state, debt.debtorHouseholdId);
    const creditor = getHousehold(state, debt.creditorHouseholdId);
    if (!debtor || !creditor) continue;
    const stats = ensureSettlementStats(state, debt.settlementId);
    if (debtor.granary >= debt.amount) {
      transfer(state, debtor.id, creditor.id, debt.amount, 'repay', now, `债据 ${debt.id} 到期偿还`, debt.settlementId);
      debt.status = 'repaid';
      debt.settledTick = now;
      stats.repeatExchanges += 1;
      sim.emit(
        now,
        'civic_repay',
        '一笔粮债到期偿还',
        `${debtor.id} 用家户粮仓归还 ${debt.amount} 份，债据 ${debt.id} 已了结。`,
        [debtor.headId, creditor.headId],
        debt.settlementId
      );
      continue;
    }
    debt.status = 'defaulted';
    debt.settledTick = now;
    stats.repeatExchanges += 1;
    ensureAuthority(sim, state, debt.settlementId, now);
    const free = debtor.memberIds
      .map((id) => sim.getPersonById(id))
      .filter((p): p is Person => isEligibleAdult(p, now) && p.bondId === null && p.householdId === debtor.id)
      .sort((a, b) => ageYearsAt(b.birthTick, now) - ageYearsAt(a.birthTick, now) || a.id.localeCompare(b.id));
    let bondId: string | null = null;
    if (free.length) {
      const person = free[0];
      const bond: CivicBond = {
        id: nextId(state, 'bond', 'B', 4),
        debtId: debt.id,
        settlementId: debt.settlementId,
        personId: person.id,
        creditorHouseholdId: debt.creditorHouseholdId,
        remainingHours: BOND_HOURS,
        rewardedHours: 0,
        startedTick: now,
        endedTick: null,
        reason: `债据 ${debt.id} 到期未还 ${debt.amount} 份`,
        lastRewardTick: null
      };
      state.bonds.push(bond);
      debt.bondId = bond.id;
      bondId = bond.id;
      person.bondId = bond.id;
      person.history.push({
        tick: now,
        kind: 'civic_bond',
        text: `家户债据 ${debt.id} 逾期，承担 ${BOND_HOURS} 小时债劳，债权户为 ${creditor.id}。`
      });
    }
    sim.emit(
      now,
      'civic_default',
      '粮债逾期',
      bondId
        ? `${debtor.id} 未能偿还 ${debt.amount} 份粮；一名成年人转为债劳，未还部分有债据 ${debt.id}。`
        : `${debtor.id} 未能偿还 ${debt.amount} 份粮，且没有可承担债劳的自由成年人。`,
      [debtor.headId, creditor.headId],
      debt.settlementId
    );
  }
}

function processNewLoans(sim: WorldSimulation, now: number): void {
  const state = sim.civ;
  if (!state.autoLoans) return;
  const settlementIds = [...new Set(state.households.map((h) => h.settlementId))].sort();
  for (const settlementId of settlementIds) {
    const households = state.households
      .filter((h) => h.settlementId === settlementId && h.memberIds.length > 0)
      .sort((a, b) => a.id.localeCompare(b.id));
    if (households.length < 2) continue;
    const openDebtors = new Set(
      state.debts.filter((d) => d.settlementId === settlementId && d.status === 'open').map((d) => d.debtorHouseholdId)
    );
    const bondedHouseholds = new Set(
      state.bonds
        .filter((b) => b.settlementId === settlementId && b.endedTick === null)
        .map((b) => sim.getPersonById(b.personId)?.householdId ?? '')
    );
    const needy = households.filter(
      (h) => h.granary < 1 && h.memberIds.length > 0 && !openDebtors.has(h.id) && !bondedHouseholds.has(h.id)
    );
    for (const poor of needy) {
      let creditor: CivicHousehold | null = null;
      for (const candidate of households) {
        if (candidate.id === poor.id || candidate.granary < 8) continue;
        if (!creditor || candidate.granary > creditor.granary || (candidate.granary === creditor.granary && candidate.id < creditor.id)) {
          creditor = candidate;
        }
      }
      if (!creditor) continue;
      transfer(
        state,
        creditor.id,
        poor.id,
        LOAN_AMOUNT,
        'loan',
        now,
        `同聚落缺粮家户借粮，到期 ${formatTick(now + LOAN_TERM_TICKS)}`,
        settlementId
      );
      const debt: CivicDebt = {
        id: nextId(state, 'debt', 'D', 5),
        settlementId,
        creditorHouseholdId: creditor.id,
        debtorHouseholdId: poor.id,
        amount: LOAN_AMOUNT,
        issuedTick: now,
        dueTick: now + LOAN_TERM_TICKS,
        status: 'open',
        settledTick: null,
        bondId: null
      };
      state.debts.push(debt);
      const stats = ensureSettlementStats(state, settlementId);
      stats.loanCount += 1;
      stats.repeatExchanges += 1;
      if (stats.loanCount === 1) {
        sim.emit(
          now,
          'civic_loan',
          '第一次借粮',
          `${poor.id} 的家户粮仓空了，向同聚落 ${creditor.id} 借出 ${LOAN_AMOUNT} 份，约两日后到期。`,
          [poor.headId, creditor.headId],
          settlementId
        );
      }
    }
  }
}

/** 午夜推进：先结到期债，再看谁家缺粮。所有日期都从实际状态出发，不按年份翻页。 */
export function civilizationDay(sim: WorldSimulation, now: number): void {
  const state = sim.civ;
  syncHouseholds(sim);
  cleanupDeadBonds(sim, now);
  processDueDebts(sim, now);
  processNewLoans(sim, now);
}

/**
 * 只用已经落账的事实，给阶段条件找“第一次有据可查”的时刻。
 * 这里不做模拟推进，也不从当前状态回填不存在的时间。历史缺账时返回 null。
 */
export function evidenceTimesForSettlement(sim: WorldSimulation, settlementId: string): Record<string, number | null> {
  const state = sim.civ;
  const ledger = state.ledger.filter((line) => line.settlementId === settlementId);
  const earliest = (reason: CivicLedgerLine['reason'], positiveOnly = false): number | null => {
    let first: number | null = null;
    for (const line of ledger) {
      if (line.reason !== reason || (positiveOnly && line.amount <= 0)) continue;
      if (first === null || line.tick < first) first = line.tick;
    }
    return first;
  };

  let fieldTick: number | null = null;
  for (const field of state.fields) {
    if (field.settlementId !== settlementId || typeof field.claimedTick !== 'number') continue;
    if (fieldTick === null || field.claimedTick < fieldTick) fieldTick = field.claimedTick;
  }

  // 从粮仓账本按记账顺序重放户仓。看的是“收成刚入仓、征粮之前”的那一刻。
  const balances = new Map<string, number>();
  let surplusTick: number | null = null;
  for (const line of ledger) {
    if (line.from.startsWith('H')) {
      balances.set(line.from, (balances.get(line.from) ?? 0) - line.amount);
    }
    if (line.to.startsWith('H')) {
      const next = (balances.get(line.to) ?? 0) + line.amount;
      balances.set(line.to, next);
      if (line.reason === 'harvest' && next >= HOUSEHOLD_SURPLUS && surplusTick === null) surplusTick = line.tick;
    }
  }

  // “仍有自由生产者”是当前状态而不是单调事件。只对现存者追溯到其成年且定居的较晚时刻；
  // 这是有据可查的起点，不宣称中间从未发生过变动。
  let freeTick: number | null = null;
  for (const person of sim.people) {
    if (!person.alive || person.settledTick === null || person.settlementId !== settlementId || person.bondId !== null) continue;
    if (ageYearsAt(person.birthTick, sim.tick) < ADULT_AGE) continue;
    const since = Math.max(person.settledTick, person.birthTick + ADULT_AGE * TICKS_PER_YEAR);
    if (freeTick === null || since < freeTick) freeTick = since;
  }

  let authorityTick: number | null = null;
  for (const authority of state.authorities) {
    if (authority.settlementId !== settlementId) continue;
    if (authorityTick === null || authority.sinceTick < authorityTick) authorityTick = authority.sinceTick;
  }

  // 借出、偿还、逾期三条路径各记一次“仓账往来”；第二笔落账时才达成 repeat。
  const exchanges: number[] = [];
  for (const line of ledger) {
    if (line.reason === 'loan' || line.reason === 'repay') exchanges.push(line.tick);
  }
  for (const debt of state.debts) {
    if (debt.settlementId === settlementId && debt.status === 'defaulted' && debt.settledTick !== null) {
      exchanges.push(debt.settledTick);
    }
  }
  exchanges.sort((a, b) => a - b);
  const repeatTick = exchanges.length >= 2 ? exchanges[1] : null;

  return {
    field: fieldTick,
    harvest: earliest('harvest'),
    surplus: surplusTick,
    bonded: earliest('reward', true),
    free: freeTick,
    authority: authorityTick,
    tithe: earliest('tithe'),
    repeat: repeatTick
  };
}

function evidenceTime(met: boolean, tick: number | null): { metTick: number | null; timeLabel: string } {
  if (!met) return { metTick: null, timeLabel: '尚未达成' };
  return { metTick: tick, timeLabel: tick === null ? '未记时刻' : formatTick(tick) };
}

function stageReport(
  state: CivicState,
  settlementId: string,
  freeAdults: number
): CivicStageReport {
  const fields = state.fields.filter((f) => f.settlementId === settlementId);
  const stats = state.stats[settlementId] ?? emptyStats();
  const authorities = state.authorities.find((a) => a.settlementId === settlementId) ?? null;
  const bonds = state.bonds.filter((b) => b.settlementId === settlementId);
  const debts = state.debts.filter((d) => d.settlementId === settlementId);
  const rewardHours = bonds.reduce((sum, b) => sum + b.rewardedHours, 0);
  const sownFields = fields.filter((f) => f.sowings > 0).length;
  const publicGrain = state.publicGranary[publicAccount(settlementId)] ?? 0;
  const evidence: CivicEvidence[] = [
    {
      key: 'field',
      label: '留下田块',
      met: fields.length > 0,
      detail: `${fields.length} 块田，其中 ${sownFields} 块播过种`
    },
    {
      key: 'harvest',
      label: '有实际收成',
      met: stats.harvests > 0,
      detail: `累计收成 ${stats.harvests} 次，${stats.harvestedGrain} 份粮食归入家户仓`
    },
    {
      key: 'surplus',
      label: '收成后有余粮',
      met: stats.maxPostHarvestGranary >= HOUSEHOLD_SURPLUS,
      detail: `收成后最高户仓 ${stats.maxPostHarvestGranary} 份（阈值 ${HOUSEHOLD_SURPLUS} 份）`
    },
    {
      key: 'bonded',
      label: '有据债劳进入收益',
      met: rewardHours > 0,
      detail: `累计折抵 ${rewardHours} 工时，已经作为粮食进入债权户仓`
    },
    {
      key: 'free',
      label: '仍有自由生产者',
      met: freeAdults > 0,
      detail: `当前自由成年定居者 ${freeAdults} 人`
    },
    {
      key: 'authority',
      label: '裁断者出现',
      met: authorities !== null,
      detail: authorities
        ? `${authorities.mediatorId} 自 ${formatTick(authorities.sinceTick)} 起裁断`
        : '同聚落还没有裁断者'
    },
    {
      key: 'tithe',
      label: '公仓已有征收入账',
      met: stats.titheCount > 0,
      detail: `已征 ${stats.titheCount} 次、${stats.titheGrain} 份；公仓现存 ${publicGrain} 份`
    },
    {
      key: 'repeat',
      label: '粮仓往来反复发生',
      met: stats.repeatExchanges >= 2,
      detail: `借出、偿还或逾期共 ${stats.repeatExchanges} 条仓账；借据 ${debts.length} 笔`
    }
  ];
  const s1 = stats.harvests > 0;
  const s2 = s1 && stats.maxPostHarvestGranary >= HOUSEHOLD_SURPLUS;
  const s3 = s2 && rewardHours > 0 && freeAdults > 0;
  const s4 = s3 && authorities !== null && stats.titheCount > 0 && stats.repeatExchanges >= 2;
  const stage: CivicStageId = s4 ? 'S4' : s3 ? 'S3' : s2 ? 'S2' : s1 ? 'S1' : 'S0';
  return { stage, label: STAGE_LABELS[stage], summary: STAGE_SUMMARIES[stage], evidence };
}

/** 纯观察的阶段。没有写入接口，也不看年份；阈值全来自可读的状态与账本。 */
export function deriveCivicStage(
  state: CivicState,
  settlementId: string,
  freeAdults: number
): CivicStageReport {
  return stageReport(state, settlementId, freeAdults);
}

function summaryFor(state: CivicState, settlementId: string | null): CivicSummary {
  const households = state.households.filter(
    (h) => h.memberIds.length > 0 && (settlementId === null || h.settlementId === settlementId)
  );
  const fields = state.fields.filter((f) => settlementId === null || f.settlementId === settlementId);
  const debts = state.debts.filter((d) => settlementId === null || d.settlementId === settlementId);
  const bonds = state.bonds.filter((b) => settlementId === null || b.settlementId === settlementId);
  const statsList =
    settlementId === null
      ? Object.values(state.stats)
      : state.stats[settlementId]
        ? [state.stats[settlementId]]
        : [];
  const sumStats = { harvests: 0, harvestedGrain: 0, droughtFailures: 0 };
  for (const stats of statsList) {
    sumStats.harvests += stats.harvests;
    sumStats.harvestedGrain += stats.harvestedGrain;
    sumStats.droughtFailures += stats.droughtFailures;
  }
  const granaries = households.map((h) => h.granary);
  const publicGranary =
    settlementId === null
      ? Object.values(state.publicGranary).reduce((sum, n) => sum + n, 0)
      : (state.publicGranary[publicAccount(settlementId)] ?? 0);
  return {
    households: households.length,
    landholdingHouseholds: households.filter((h) => h.fieldIds.length > 0).length,
    fields: fields.length,
    sownFields: fields.filter((f) => f.sowings > 0).length,
    ripeFields: fields.filter((f) => f.status === 'ripe').length,
    harvests: sumStats.harvests,
    harvestedGrain: sumStats.harvestedGrain,
    droughtFailures: sumStats.droughtFailures,
    surplusHouseholds: households.filter((h) => h.granary >= HOUSEHOLD_SURPLUS).length,
    maxGranary: granaries.length ? Math.max(...granaries) : 0,
    totalGranary: granaries.reduce((sum, n) => sum + n, 0),
    openDebts: debts.filter((d) => d.status === 'open').length,
    repaidDebts: debts.filter((d) => d.status === 'repaid').length,
    defaultedDebts: debts.filter((d) => d.status === 'defaulted').length,
    activeBonds: bonds.filter((b) => b.endedTick === null).length,
    bondedPeople: bonds.filter((b) => b.endedTick === null).length,
    freedBonds: bonds.filter((b) => b.endedTick !== null).length,
    authorities: state.authorities.filter((a) => settlementId === null || a.settlementId === settlementId).length,
    publicGranary,
    ledgerLines:
      settlementId === null ? state.ledger.length : state.ledger.filter((l) => l.settlementId === settlementId).length
  };
}

function accountLabel(state: CivicState, account: string, names: Map<string, string>): string {
  if (account.startsWith('public:')) return `公仓 · ${account.slice(7)}`;
  if (account === 'source:field') return '田地产出';
  if (account === 'source:labour') return '债劳所出';
  if (account === 'sink:consumption') return '消化';
  if (account.startsWith('personal:')) {
    const id = account.slice(9);
    return `个人 · ${names.get(id) ?? id}`;
  }
  if (account.startsWith('field:')) return `田块 · ${account.slice(6)}`;
  const household = getHousehold(state, account);
  if (household) return `户 · ${names.get(household.headId) ?? household.headId}`;
  return account;
}

function ledgerView(state: CivicState, line: CivicLedgerLine, names: Map<string, string>): CivicLedgerView {
  return {
    id: line.id,
    tick: line.tick,
    timeLabel: formatTick(line.tick),
    from: line.from,
    to: line.to,
    fromLabel: accountLabel(state, line.from, names),
    toLabel: accountLabel(state, line.to, names),
    amount: line.amount,
    reason: line.reason,
    reasonLabel: REASON_LABELS[line.reason] ?? line.reason,
    note: line.note
  };
}

function freeAdultsBySettlement(sim: WorldSimulation): Map<string, number> {
  const counts = new Map<string, number>();
  for (const p of sim.people) {
    if (!p.alive || p.settledTick === null || p.settlementId === null || p.bondId !== null) continue;
    if (ageYearsAt(p.birthTick, sim.tick) < ADULT_AGE) continue;
    counts.set(p.settlementId, (counts.get(p.settlementId) ?? 0) + 1);
  }
  return counts;
}

function buildSettlementReport(
  sim: WorldSimulation,
  settlement: { id: string; name: string; population: number },
  freeAdults: number
): CivicSettlementReport {
  const state = sim.civ;
  const report = stageReport(state, settlement.id, freeAdults);
  const times = evidenceTimesForSettlement(sim, settlement.id);
  report.evidence = report.evidence.map((item) => ({ ...item, ...evidenceTime(item.met, times[item.key] ?? null) }));
  const authority = state.authorities.find((a) => a.settlementId === settlement.id) ?? null;
  const authView: CivicAuthorityView | null = authority
    ? {
        mediatorId: authority.mediatorId,
        mediatorName: sim.getPersonById(authority.mediatorId)?.name ?? authority.mediatorId,
        sinceTick: authority.sinceTick,
        sinceLabel: formatTick(authority.sinceTick)
      }
    : null;
  return {
    id: settlement.id,
    name: settlement.name,
    population: settlement.population,
    stage: report,
    summary: summaryFor(state, settlement.id),
    authority: authView,
    publicGranary: state.publicGranary[publicAccount(settlement.id)] ?? 0
  };
}

export function buildCivicOverview(sim: WorldSimulation): CivicOverview {
  const state = sim.civ;
  const active = sim.settlements.filter((s) => s.active).sort((a, b) => a.id.localeCompare(b.id));
  const freeCounts = freeAdultsBySettlement(sim);
  const settlements = active.map((s) => buildSettlementReport(sim, s, freeCounts.get(s.id) ?? 0));
  let best: CivicSettlementReport | null = null;
  for (const report of settlements) {
    if (
      !best ||
      STAGE_RANK[report.stage.stage] > STAGE_RANK[best.stage.stage] ||
      (report.stage.stage === best.stage.stage && report.population > best.population) ||
      (report.stage.stage === best.stage.stage && report.population === best.population && report.id < best.id)
    ) {
      best = report;
    }
  }
  const names = new Map(sim.people.map((p) => [p.id, p.name]));
  return {
    stage: best ? best.stage : stageReport(state, '', 0),
    summary: summaryFor(state, null),
    settlements,
    recentLedger: state.ledger.slice(-30).reverse().map((line) => ledgerView(state, line, names)),
    adaptation: buildAdaptationOverview(sim)
  };
}

export function buildCivicSettlementDetail(sim: WorldSimulation, settlementId: string): CivicSettlementDetail | null {
  const settlement = sim.settlements.find((s) => s.id === settlementId);
  if (!settlement) return null;
  const state = sim.civ;
  const freeCounts = freeAdultsBySettlement(sim);
  const report = buildSettlementReport(sim, settlement, freeCounts.get(settlementId) ?? 0);
  const names = new Map(sim.people.map((p) => [p.id, p.name]));
  // Same source as field choice, sowing and harvest: a completed canal/reservoir of this
  // settlement feeds fieldClimate; worlds without climate stay neutral inside fieldClimate.
  const canal = hasCompletedWork(state.adaptation, settlementId, 'canal');
  const reservoir = hasCompletedWork(state.adaptation, settlementId, 'reservoir');
  const fields = state.fields
    .filter((f) => f.settlementId === settlementId)
    .sort((a, b) => FIELD_STATUS_ORDER[a.status] - FIELD_STATUS_ORDER[b.status] || a.id.localeCompare(b.id))
    .slice(0, FIELD_VIEW_LIMIT)
    .map((f): CivicFieldView => {
      const factors = fieldClimate(sim.climateAtCell(f.cell), { irrigated: canal, reservoir });
      return {
        id: f.id,
        settlementId: f.settlementId,
        householdId: f.householdId,
        householdName: names.get(getHousehold(state, f.householdId)?.headId ?? '') ?? f.householdId,
        cell: f.cell,
        status: f.status,
        statusLabel: FIELD_STATUS_LABELS[f.status],
        cropSuitability: factors.cropSuitability,
        droughtRisk: factors.droughtRisk
      };
    });
  const householdsList = state.households
    .filter((h) => h.settlementId === settlementId && h.memberIds.length > 0)
    .sort((a, b) => b.granary - a.granary || a.id.localeCompare(b.id))
    .slice(0, 12)
    .map((h): CivicHouseholdView => ({
      id: h.id,
      settlementId: h.settlementId,
      headId: h.headId,
      headName: names.get(h.headId) ?? h.headId,
      members: h.memberIds.length,
      granary: h.granary,
      fields: h.fieldIds.length,
      foundedTick: h.foundedTick,
      foundedLabel: formatTick(h.foundedTick)
    }));
  const debts = state.debts
    .filter((d) => d.settlementId === settlementId)
    .sort((a, b) => b.issuedTick - a.issuedTick || b.id.localeCompare(a.id))
    .slice(0, 12)
    .map((d): CivicDebtView => ({
      id: d.id,
      creditorHouseholdId: d.creditorHouseholdId,
      creditorName: names.get(getHousehold(state, d.creditorHouseholdId)?.headId ?? '') ?? d.creditorHouseholdId,
      debtorHouseholdId: d.debtorHouseholdId,
      debtorName: names.get(getHousehold(state, d.debtorHouseholdId)?.headId ?? '') ?? d.debtorHouseholdId,
      amount: d.amount,
      issuedTick: d.issuedTick,
      dueTick: d.dueTick,
      dueLabel: formatTick(d.dueTick),
      status: d.status,
      statusLabel: DEBT_STATUS_LABELS[d.status]
    }));
  const bonds = state.bonds
    .filter((b) => b.settlementId === settlementId)
    .sort((a, b) => b.startedTick - a.startedTick || b.id.localeCompare(a.id))
    .slice(0, 12)
    .map((b): CivicBondView => ({
      id: b.id,
      personId: b.personId,
      personName: names.get(b.personId) ?? b.personId,
      debtId: b.debtId,
      creditorHouseholdId: b.creditorHouseholdId,
      creditorName: names.get(getHousehold(state, b.creditorHouseholdId)?.headId ?? '') ?? b.creditorHouseholdId,
      remainingHours: b.remainingHours,
      rewardedHours: b.rewardedHours,
      startedTick: b.startedTick,
      startedLabel: formatTick(b.startedTick),
      endedTick: b.endedTick,
      reason: b.reason,
      active: b.endedTick === null
    }));
  return {
    ...report,
    households: householdsList,
    fields,
    debts,
    bonds,
    recentLedger: state.ledger
      .filter((line) => line.settlementId === settlementId)
      .slice(-40)
      .reverse()
      .map((line) => ledgerView(state, line, names))
  };
}

export function civicStageRank(stage: CivicStageId): number {
  return STAGE_RANK[stage];
}

export function civicStageOrder(): CivicStageId[] {
  return [...STAGE_ORDER];
}
