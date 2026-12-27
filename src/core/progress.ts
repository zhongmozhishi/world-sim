import type {
  CivicEvidence,
  CivicOverview,
  CivicSettlementReport,
  CivicStageId,
  WorldProgress,
  WorldProgressGate,
  WorldProgressMilestone,
  WorldProgressRecent,
  WorldProgressSlice,
  WorldRef
} from './contracts.js';
import { formatTick, TICKS_PER_DAY } from './calendar.js';
import type { CivicLedgerReason } from './civ.js';
import type { WorldSimulation } from './simulation.js';

/** Mirrors the stage ladder in civ.ts. Kept here so an overview needs no second scan. */
const STAGE_ORDER: CivicStageId[] = ['S0', 'S1', 'S2', 'S3', 'S4'];
const STAGE_LABELS: Record<CivicStageId, string> = {
  S0: '游居采集',
  S1: '定居村社',
  S2: '剩余粮仓',
  S3: '依附劳役',
  S4: '早期公权雏形'
};
const STAGE_RANK: Record<CivicStageId, number> = { S0: 0, S1: 1, S2: 2, S3: 3, S4: 4 };
const NEXT_GATES: Partial<Record<CivicStageId, { to: CivicStageId; keys: string[] }>> = {
  S0: { to: 'S1', keys: ['harvest'] },
  S1: { to: 'S2', keys: ['surplus'] },
  S2: { to: 'S3', keys: ['bonded', 'free'] },
  S3: { to: 'S4', keys: ['authority', 'tithe', 'repeat'] }
};
const RECENT_WINDOW_TICKS = TICKS_PER_DAY * 7;

const MILESTONE_TEXT: Partial<Record<CivicLedgerReason, { key: string; label: string }>> = {
  seed: { key: 'seed', label: '第一次播种' },
  harvest: { key: 'harvest', label: '第一次收成入仓' },
  loan: { key: 'loan', label: '第一笔借粮' },
  repay: { key: 'repay', label: '第一笔还粮' },
  tithe: { key: 'tithe', label: '第一次公仓征收' },
  reward: { key: 'reward', label: '第一笔债劳折粮' }
};

function leaderOf(settlements: CivicSettlementReport[]): CivicSettlementReport | null {
  if (settlements.length === 0) return null;
  return [...settlements].sort(
    (a, b) =>
      STAGE_RANK[b.stage.stage] - STAGE_RANK[a.stage.stage] ||
      b.population - a.population ||
      a.id.localeCompare(b.id)
  )[0];
}

function emptyRecent(): WorldProgressRecent {
  return {
    windowTicks: RECENT_WINDOW_TICKS,
    elapsedTicks: 0,
    harvests: 0,
    harvestedGrain: 0,
    sownCount: 0,
    sownGrain: 0,
    loans: 0,
    loanedGrain: 0,
    repayments: 0,
    repaidGrain: 0,
    defaults: 0,
    titheCount: 0,
    tithedGrain: 0,
    rewardHours: 0
  };
}

/**
 * Project only what the engine already recorded. No random draws, no writes,
 * no estimated "completion", no claim that a later stage must have been visited.
 */
export function buildWorldProgress(sim: WorldSimulation, civic: CivicOverview): WorldProgress {
  const state = sim.civ;
  const leader = leaderOf(civic.settlements);
  const distribution: WorldProgressSlice[] = STAGE_ORDER.map((stage) => {
    const members = civic.settlements.filter((report) => report.stage.stage === stage);
    return {
      stage,
      label: STAGE_LABELS[stage],
      settlements: members.length,
      population: members.reduce((sum, report) => sum + report.population, 0)
    };
  });

  let next: WorldProgress['next'] = null;
  if (leader) {
    const spec = NEXT_GATES[leader.stage.stage];
    if (spec) {
      const gates: WorldProgressGate[] = spec.keys.map((key) => {
        const evidence = leader.stage.evidence.find((item) => item.key === key);
        return evidence
          ? {
              key,
              label: evidence.label,
              met: evidence.met,
              detail: evidence.detail,
              metTick: evidence.metTick ?? null,
              timeLabel: evidence.timeLabel ?? (evidence.met ? '未记时刻' : '尚未达成')
            }
          : { key, label: key, met: false, detail: '尚无记录', metTick: null, timeLabel: '尚无记录' };
      });
      next = {
        to: spec.to,
        label: STAGE_LABELS[spec.to],
        gates,
        missing: gates.filter((gate) => !gate.met).length
      };
    }
  }

  const recent = emptyRecent();
  recent.elapsedTicks = Math.max(0, Math.min(RECENT_WINDOW_TICKS, sim.tick));
  const windowStart = sim.tick - RECENT_WINDOW_TICKS;
  const inWindow = (tick: number) => tick > windowStart && tick <= sim.tick;
  const firstLedger = new Map<string, { tick: number; amount: number; settlementId: string | null }>();
  for (const line of state.ledger) {
    const previous = firstLedger.get(line.reason);
    if (!previous || line.tick < previous.tick) firstLedger.set(line.reason, { tick: line.tick, amount: line.amount, settlementId: line.settlementId });
    if (!inWindow(line.tick)) continue;
    switch (line.reason) {
      case 'harvest':
        recent.harvests++;
        recent.harvestedGrain += line.amount;
        break;
      case 'seed':
        recent.sownCount++;
        recent.sownGrain += line.amount;
        break;
      case 'loan':
        recent.loans++;
        recent.loanedGrain += line.amount;
        break;
      case 'repay':
        recent.repayments++;
        recent.repaidGrain += line.amount;
        break;
      case 'tithe':
        recent.titheCount++;
        recent.tithedGrain += line.amount;
        break;
      case 'reward':
        recent.rewardHours += line.amount;
        break;
    }
  }

  let firstDefault: { tick: number; amount: number } | null = null;
  for (const debt of state.debts) {
    if (debt.status !== 'defaulted' || debt.settledTick === null) continue;
    if (!firstDefault || debt.settledTick < firstDefault.tick) firstDefault = { tick: debt.settledTick, amount: debt.amount };
    if (inWindow(debt.settledTick)) recent.defaults++;
  }

  let firstAuthority: { tick: number; mediatorId: string } | null = null;
  for (const authority of state.authorities) {
    if (!firstAuthority || authority.sinceTick < firstAuthority.tick) {
      firstAuthority = { tick: authority.sinceTick, mediatorId: authority.mediatorId };
    }
  }

  let firstFulfilled: { tick: number; rewardedHours: number; personId: string } | null = null;
  for (const bond of state.bonds) {
    if (bond.endedTick === null || bond.remainingHours !== 0) continue;
    if (!firstFulfilled || bond.endedTick < firstFulfilled.tick) {
      firstFulfilled = { tick: bond.endedTick, rewardedHours: bond.rewardedHours, personId: bond.personId };
    }
  }

  const milestones: WorldProgressMilestone[] = [];
  const add = (key: string, label: string, tick: number, detail: string, refs?: WorldRef[]) => {
    milestones.push({ key, label, tick, timeLabel: formatTick(tick), detail, ...(refs ? { refs } : {}) });
  };
  const firstSettlement = [...sim.settlements].sort(
    (a, b) => a.foundedTick - b.foundedTick || a.id.localeCompare(b.id)
  )[0];
  if (firstSettlement) {
    add('settlement', '最早聚落留下记录', firstSettlement.foundedTick, `${firstSettlement.name}（${firstSettlement.id}）`, [
      { kind: 'settlement', id: firstSettlement.id, label: firstSettlement.name }
    ]);
  }
  for (const [reason, meta] of Object.entries(MILESTONE_TEXT) as Array<[CivicLedgerReason, { key: string; label: string }]>) {
    const line = firstLedger.get(reason);
    if (!line) continue;
    const unit = reason === 'reward' ? '工时' : '份';
    const refs: WorldRef[] = [];
    const settlement = sim.settlements.find((item) => item.id === line.settlementId);
    if (settlement) refs.push({ kind: 'settlement', id: settlement.id, label: settlement.name });
    add(meta.key, meta.label, line.tick, `${line.amount} ${unit}`, refs);
  }
  if (firstDefault) {
    const debt = state.debts.find((item) => item.status === 'defaulted' && item.settledTick === firstDefault!.tick && item.amount === firstDefault!.amount);
    const refs: WorldRef[] = [];
    if (debt) {
      const settlement = sim.settlements.find((item) => item.id === debt.settlementId);
      if (settlement) refs.push({ kind: 'settlement', id: settlement.id, label: settlement.name });
      refs.push({ kind: 'household', id: debt.debtorHouseholdId, label: debt.debtorHouseholdId });
      refs.push({ kind: 'household', id: debt.creditorHouseholdId, label: debt.creditorHouseholdId });
    }
    add('default', '第一笔借粮逾期', firstDefault.tick, `未还 ${firstDefault.amount} 份`, refs.length ? refs : undefined);
  }
  if (firstAuthority) {
    const person = sim.people.find((item) => item.id === firstAuthority!.mediatorId);
    const name = person?.name ?? firstAuthority.mediatorId;
    const authority = state.authorities.find((item) => item.mediatorId === firstAuthority!.mediatorId && item.sinceTick === firstAuthority!.tick);
    const refs: WorldRef[] = [{ kind: 'person', id: firstAuthority.mediatorId, label: name }];
    const settlement = sim.settlements.find((item) => item.id === authority?.settlementId);
    if (settlement) refs.push({ kind: 'settlement', id: settlement.id, label: settlement.name });
    add('authority', '首位裁断者留下记录', firstAuthority.tick, name, refs);
  }
  if (firstFulfilled) {
    const person = sim.people.find((item) => item.id === firstFulfilled!.personId);
    const name = person?.name ?? firstFulfilled.personId;
    const bond = state.bonds.find((item) => item.personId === firstFulfilled!.personId && item.endedTick === firstFulfilled!.tick && item.remainingHours === 0);
    const refs: WorldRef[] = [{ kind: 'person', id: firstFulfilled.personId, label: name }];
    const settlement = sim.settlements.find((item) => item.id === bond?.settlementId);
    if (settlement) refs.push({ kind: 'settlement', id: settlement.id, label: settlement.name });
    add('bondFulfilled', '首笔债劳抵满', firstFulfilled.tick, `${name} · ${firstFulfilled.rewardedHours} 工时`, refs);
  }
  // 第四阶段：运行时婚配与出生也会在史册上留下第一笔。旧快照没有这类记录时自然不出现。
  const firstPartnership = sim.people
    .flatMap((person) =>
      person.history
        .filter((entry) => entry.kind === 'partnership')
        .map((entry) => ({ tick: entry.tick, personId: person.id }))
    )
    .sort((a, b) => a.tick - b.tick || a.personId.localeCompare(b.personId))[0];
  if (firstPartnership) {
    const partners = sim.people.filter((person) =>
      person.relations.some((r) => r.kind === 'partner' && r.sinceTick === firstPartnership.tick)
    );
    const names = partners.map((person) => person.name);
    const refs: WorldRef[] = partners.map((person) => ({ kind: 'person', id: person.id, label: person.name }));
    add('partnership', '第一对伴侣结成', firstPartnership.tick, names.join('、') || `第 ${firstPartnership.tick} tick`, refs.length ? refs : undefined);
  }
  const firstBorn = sim.people
    .filter((person) => person.birthTick >= 0)
    .sort((a, b) => a.birthTick - b.birthTick || a.id.localeCompare(b.id))[0];
  if (firstBorn) add('birth', '第一个新生孩子出生', firstBorn.birthTick, firstBorn.name, [{ kind: 'person', id: firstBorn.id, label: firstBorn.name }]);
  milestones.sort((a, b) => a.tick - b.tick);

  return { tick: sim.tick, revision: sim.revision, leader, distribution, next, milestones, recent };
}

export type { CivicEvidence };
