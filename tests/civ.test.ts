import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BOND_HOURS,
  FIELD_GROW_TICKS,
  HOUSEHOLD_SURPLUS,
  LOAN_AMOUNT,
  LOAN_TERM_TICKS,
  createCivState,
  deriveCivicStage,
  ensureSettlementStats,
  transfer
} from '../src/core/civ.js';
import { WorldSimulation } from '../src/core/simulation.js';
import type { SkillDef } from '../src/core/contracts.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 600, worldSize = 64): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

function addHousehold(state: ReturnType<typeof createCivState>, id: string, granary = 0): void {
  state.households.push({
    id,
    settlementId: 'ST0001',
    headId: `P-${id}`,
    memberIds: [`P-${id}`],
    granary,
    foundedTick: 0,
    fieldIds: []
  });
}

describe('civic ledger and evidence stages', () => {
  it('moves grain with one ledger function and never lets an account go negative', () => {
    const state = createCivState();
    addHousehold(state, 'H0001', 5);
    addHousehold(state, 'H0002', 0);
    transfer(state, 'H0001', 'H0002', 3, 'loan', 24, '借粮测试', 'ST0001');
    expect(state.households.map((h) => h.granary)).toEqual([2, 3]);
    expect(state.ledger).toHaveLength(1);
    expect(state.ledger[0]).toMatchObject({ from: 'H0001', to: 'H0002', amount: 3, reason: 'loan', tick: 24 });
    expect(() => transfer(state, 'H0002', 'H0001', 4, 'repay', 25)).toThrow(/insufficient|余额不足/);
    expect(state.households.map((h) => h.granary)).toEqual([2, 3]);
    expect(state.ledger).toHaveLength(1);
  });

  it('does not claim any later stage before its evidence exists', () => {
    const state = createCivState();
    addHousehold(state, 'H0001', 0);
    const stats = ensureSettlementStats(state, 'ST0001');
    expect(deriveCivicStage(state, 'ST0001', 4).stage).toBe('S0');

    state.fields.push({
      id: 'F0001',
      settlementId: 'ST0001',
      householdId: 'H0001',
      cell: 100,
      status: 'stubble',
      sownTick: 48,
      readyTick: 48 + FIELD_GROW_TICKS,
      yieldEstimate: 7,
      lastHarvestTick: null,
      sowings: 1,
      harvests: 0,
      grainProduced: 0,
      failedHarvests: 0,
      sowedBy: 'P-H0001',
      harvestedBy: null
    });
    expect(deriveCivicStage(state, 'ST0001', 4).stage).toBe('S0');

    stats.harvests = 1;
    stats.harvestedGrain = 5;
    state.households[0].granary = 5;
    expect(deriveCivicStage(state, 'ST0001', 4).stage).toBe('S1');

    stats.maxPostHarvestGranary = HOUSEHOLD_SURPLUS;
    expect(deriveCivicStage(state, 'ST0001', 4).stage).toBe('S2');

    state.bonds.push({
      id: 'B0001',
      debtId: 'D0001',
      settlementId: 'ST0001',
      personId: 'P-H0001',
      creditorHouseholdId: 'H0200',
      remainingHours: 4,
      rewardedHours: BOND_HOURS - 4,
      startedTick: 200,
      endedTick: null,
      reason: '测试',
      lastRewardTick: 900
    });
    expect(deriveCivicStage(state, 'ST0001', 4).stage).toBe('S3');

    state.authorities.push({ settlementId: 'ST0001', mediatorId: 'P-OLD', sinceTick: 200 });
    stats.titheCount = 1;
    stats.titheGrain = 1;
    stats.repeatExchanges = 1;
    expect(deriveCivicStage(state, 'ST0001', 4).stage).toBe('S3');

    stats.repeatExchanges = 2;
    expect(deriveCivicStage(state, 'ST0001', 4).stage).toBe('S4');
  });
});

describe('civilization inside the deterministic valley', () => {
  it('forms households only from settled adults and gives them fields', () => {
    const sim = makeSim();
    sim.advance(72);
    const o = sim.getOverview();
    expect(o.civic.stage.stage).toBe('S0');
    expect(o.civic.summary.households).toBeGreaterThan(0);
    expect(o.civic.summary.fields).toBeGreaterThan(0);
    expect(o.civic.settlements).toHaveLength(o.settlements.length);
    expect(sim.people.some((p) => p.householdId !== null)).toBe(true);
    expect(sim.people.filter((p) => p.householdId !== null).every((p) => p.alive && p.settledTick !== null)).toBe(true);
    expect(sim.people.every((p) => p.bondId === null)).toBe(true);
  });

  it('can grow real harvests, and the same seed replays to the same hash', () => {
    const a = makeSim(20261224, 300, 64);
    const b = makeSim(20261224, 300, 64);
    a.advance(24 * 40);
    b.advance(24 * 40);
    const civic = a.getOverview().civic;
    expect(civic.summary.fields).toBeGreaterThan(0);
    expect(civic.summary.harvests).toBeGreaterThan(0);
    expect(civic.stage.stage).not.toBe('S0');
    expect(a.getStateHash()).toBe(b.getStateHash());
    // A saved v2 state continues to the same hash.
    const restored = WorldSimulation.fromSnapshot(JSON.parse(a.serialize()), skills);
    expect(restored.toSnapshot().version).toBe(2);
    expect(restored.getStateHash()).toBe(a.getStateHash());
    a.advance(48);
    restored.advance(48);
    expect(restored.getStateHash()).toBe(a.getStateHash());
  });

  it('reaches the documented S4 evidence ladder with one fixed demo seed', () => {
    const sim = makeSim(20261224, 600, 64);
    sim.advance(24 * 45);
    const civic = sim.getOverview().civic;
    expect(civic.stage.stage).toBe('S4');
    expect(civic.stage.evidence.every((item) => item.met)).toBe(true);
    expect(civic.summary.defaultedDebts).toBeGreaterThan(0);
    expect(civic.summary.activeBonds).toBeGreaterThan(0);
    expect(civic.summary.publicGranary).toBeGreaterThan(0);
    const state = sim.civ;
    const householdIds = new Set(state.households.map((h) => h.id));
    const tracked = (account: string) => account.startsWith('public:') || householdIds.has(account);
    let ledgerNet = 0;
    for (const line of state.ledger) {
      if (tracked(line.to)) ledgerNet += line.amount;
      if (tracked(line.from)) ledgerNet -= line.amount;
    }
    const actualGranary =
      state.households.reduce((sum, h) => sum + h.granary, 0) +
      Object.values(state.publicGranary).reduce((sum, n) => sum + n, 0);
    expect(actualGranary).toBe(ledgerNet);
    expect(state.households.every((h) => h.alive === undefined && h.granary >= 0)).toBe(true);
    expect(Object.values(state.publicGranary).every((n) => n >= 0)).toBe(true);
    expect(state.debts.filter((d) => d.status === 'repaid').length).toBeGreaterThan(0);
    for (const debt of state.debts.filter((d) => d.status === 'repaid')) {
      expect(
        state.ledger.some(
          (line) =>
            line.reason === 'repay' &&
            line.tick === debt.settledTick &&
            line.from === debt.debtorHouseholdId &&
            line.to === debt.creditorHouseholdId &&
            line.amount === debt.amount
        )
      ).toBe(true);
    }
    for (const debt of state.debts.filter((d) => d.status === 'defaulted' && d.bondId !== null)) {
      const bond = state.bonds.find((b) => b.id === debt.bondId);
      expect(bond).toBeDefined();
      expect(bond!.debtId).toBe(debt.id);
      expect(bond!.startedTick).toBe(debt.settledTick);
    }
    const rewardedByLedger = state.ledger
      .filter((line) => line.reason === 'reward')
      .reduce((sum, line) => sum + line.amount, 0);
    expect(rewardedByLedger).toBe(state.bonds.reduce((sum, bond) => sum + bond.rewardedHours, 0));
    const titheByLedger = state.ledger
      .filter((line) => line.reason === 'tithe')
      .reduce((sum, line) => sum + line.amount, 0);
    expect(titheByLedger).toBe(civic.summary.publicGranary);
    for (const bond of state.bonds.filter((b) => b.endedTick === null)) {
      expect(bond.remainingHours + bond.rewardedHours).toBe(BOND_HOURS);
    }
    expect(state.bonds.some((b) => b.rewardedHours > 0)).toBe(true);
    // The ladder is evidence-based, never a flag that turns with the calendar.
    expect(sim.civ.authorities.length).toBeGreaterThan(0);
    const before = civic.stage.stage;
    sim.advance(24 * 5);
    expect(sim.getOverview().civic.stage.stage).toBe(before);
    expect(sim.getOverview().civic.summary.freedBonds).toBeGreaterThan(0);
    const freed = sim.civ.bonds.find((b) => b.endedTick !== null);
    expect(freed).toBeDefined();
    expect(freed!.remainingHours).toBe(0);
    expect(freed!.rewardedHours).toBe(BOND_HOURS);
    expect(sim.getPersonById(freed!.personId)?.bondId).not.toBe(freed!.id);
    const stillActive = sim.civ.bonds.find((b) => b.endedTick === null);
    if (stillActive) expect(sim.civ.ledger.filter((line) => line.reason === 'reward').every((line) => line.tick <= sim.tick)).toBe(true);
  });

  it('does not create debt bondage when lending is turned off', () => {
    const sim = makeSim(20261224, 300, 64);
    sim.civ.autoLoans = false;
    sim.advance(24 * 40);
    expect(sim.civ.debts).toHaveLength(0);
    expect(sim.civ.bonds).toHaveLength(0);
    expect(sim.getOverview().civic.summary.openDebts).toBe(0);
    expect(sim.getOverview().civic.summary.bondedPeople).toBe(0);
  });
});

describe('loan term constants', () => {
  it('keeps the documented demo calibration together', () => {
    expect(LOAN_AMOUNT).toBe(3);
    expect(LOAN_TERM_TICKS).toBe(48);
    expect(BOND_HOURS).toBe(120);
  });
});
