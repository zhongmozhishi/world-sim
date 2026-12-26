import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
import { hasCompletedWork } from '../src/core/adaptation.js';
import { fieldClimate } from '../src/core/climate.js';
import { SIM_VERSION, WorldSimulation } from '../src/core/simulation.js';
import type { SkillDef } from '../src/core/contracts.js';
import { FIELD_CARD_LIMIT, FieldSection } from '../web/CivicDossier.js';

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
    // A saved v3 state continues to the same hash.
    const restored = WorldSimulation.fromSnapshot(JSON.parse(a.serialize()), skills);
    expect(restored.toSnapshot().version).toBe(3);
    expect(restored.toSnapshot().civic?.version).toBe(1);
    expect(SIM_VERSION).toBe('0.7.0');
    expect(restored.getOverview().version).toBe('0.7.0');
    expect(restored.getStateHash()).toBe(a.getStateHash());
    a.advance(48);
    restored.advance(48);
    expect(restored.getStateHash()).toBe(a.getStateHash());
  });

  it('does not promise S4 or a fixed population for any seed — reports honestly', () => {
    // HISTORICAL_BASELINE: this demo seed once reached S4 at tick 888. That is only a
    // reference point from before the B1 climate rules; no stage or population is promised.
    const a = makeSim(20261224, 600, 64);
    const b = makeSim(20261224, 600, 64);
    a.advance(24 * 45);
    b.advance(24 * 45);
    const oa = a.getOverview();
    const ob = b.getOverview();
    const report = oa.civic.stage;

    // Same seed twice: stage, population, ledger and whole civic state agree.
    expect(report.stage).toBe(ob.civic.stage.stage);
    expect(oa.stats.population).toBe(ob.stats.population);
    expect(oa.stats.deaths).toBe(ob.stats.deaths);
    expect(oa.civic.summary).toEqual(ob.civic.summary);
    expect(a.civ.ledger).toEqual(b.civ.ledger);
    expect(a.civ).toEqual(b.civ);
    expect(a.getStateHash()).toBe(b.getStateHash());

    // The report says whatever actually happened; it never promises S4 in advance.
    expect(['S0', 'S1', 'S2', 'S3', 'S4']).toContain(report.stage);
    expect(report.evidence).toHaveLength(8);
    expect(report.evidence.every((item) => item.met)).toBe(report.stage === 'S4');

    // coldDeaths is really counted from the dead, not copied from total deaths.
    const coldDeaths = a.people.filter((p) => !p.alive && p.deathCause === '受寒').length;
    const deaths = a.people.filter((p) => !p.alive).length;
    expect(oa.stats.deaths).toBe(deaths);
    expect(oa.stats.coldDeaths).toBe(coldDeaths);
    expect(oa.stats.coldDeaths).toBeLessThanOrEqual(oa.stats.deaths);

    const state = a.civ;
    const householdIds = new Set(state.households.map((h) => h.id));
    const tracked = (account: string) => account.startsWith('public:') || householdIds.has(account);
    const ledgerNet = (lines: typeof state.ledger) => {
      let net = 0;
      for (const line of lines) {
        if (tracked(line.to)) net += line.amount;
        if (tracked(line.from)) net -= line.amount;
      }
      return net;
    };
    const actualGranary = (s: typeof state) =>
      s.households.reduce((sum, h) => sum + h.granary, 0) +
      Object.values(s.publicGranary).reduce((sum, n) => sum + n, 0);
    expect(actualGranary(state)).toBe(ledgerNet(state.ledger));
    expect(state.households.every((h) => h.granary >= 0)).toBe(true);
    expect(Object.values(state.publicGranary).every((n) => n >= 0)).toBe(true);

    // No debt appears out of thin air: every debt has exactly one matching loan line,
    // and every loan line has exactly one debt.
    const loanLines = state.ledger.filter((line) => line.reason === 'loan');
    expect(loanLines).toHaveLength(state.debts.length);
    for (const debt of state.debts) {
      const matches = loanLines.filter(
        (line) =>
          line.tick === debt.issuedTick &&
          line.from === debt.creditorHouseholdId &&
          line.to === debt.debtorHouseholdId &&
          line.amount === debt.amount &&
          line.settlementId === debt.settlementId
      );
      expect(matches).toHaveLength(1);
    }
    for (const debt of state.debts.filter((d) => d.status === 'repaid')) {
      const matches = state.ledger.filter(
        (line) =>
          line.reason === 'repay' &&
          line.tick === debt.settledTick &&
          line.from === debt.debtorHouseholdId &&
          line.to === debt.creditorHouseholdId &&
          line.amount === debt.amount
      );
      expect(matches).toHaveLength(1);
    }
    for (const debt of state.debts) {
      if (debt.status === 'defaulted' && debt.bondId !== null) {
        const bond = state.bonds.find((item) => item.id === debt.bondId);
        expect(bond).toBeDefined();
        expect(bond!.debtId).toBe(debt.id);
        expect(bond!.startedTick).toBe(debt.settledTick);
      }
    }
    for (const bond of state.bonds) {
      const debt = state.debts.find((item) => item.id === bond.debtId);
      expect(debt).toBeDefined();
      expect(debt!.status).toBe('defaulted');
      expect(debt!.bondId).toBe(bond.id);
    }
    const rewardedByLedger = state.ledger
      .filter((line) => line.reason === 'reward')
      .reduce((sum, line) => sum + line.amount, 0);
    expect(rewardedByLedger).toBe(state.bonds.reduce((sum, bond) => sum + bond.rewardedHours, 0));
    const titheByLedger = state.ledger
      .filter((line) => line.reason === 'tithe')
      .reduce((sum, line) => sum + line.amount, 0);
    expect(titheByLedger).toBe(oa.civic.summary.publicGranary);
    for (const bond of state.bonds.filter((item) => item.endedTick === null)) {
      expect(bond.remainingHours + bond.rewardedHours).toBe(BOND_HOURS);
    }
    for (const bond of state.bonds.filter((item) => item.endedTick !== null)) {
      expect(bond.remainingHours).toBeGreaterThanOrEqual(0);
      expect(bond.rewardedHours).toBeLessThanOrEqual(BOND_HOURS);
      if (bond.remainingHours === 0) expect(bond.rewardedHours).toBe(BOND_HOURS);
    }
    // Summary counts are read from the state, not from a promised stage.
    expect(oa.civic.summary.activeBonds).toBe(state.bonds.filter((item) => item.endedTick === null).length);
    expect(oa.civic.summary.freedBonds).toBe(state.bonds.filter((item) => item.endedTick !== null).length);
    expect(oa.civic.summary.openDebts).toBe(state.debts.filter((d) => d.status === 'open').length);
    expect(oa.civic.summary.repaidDebts).toBe(state.debts.filter((d) => d.status === 'repaid').length);
    expect(oa.civic.summary.defaultedDebts).toBe(state.debts.filter((d) => d.status === 'defaulted').length);

    // Five more days must keep both replicas identical and the books closed, whatever
    // stage the report lands on. No calendar flag may force the ladder forward.
    a.advance(24 * 5);
    b.advance(24 * 5);
    const afterA = a.getOverview();
    const afterB = b.getOverview();
    expect(afterA.civic.stage.stage).toBe(afterB.civic.stage.stage);
    expect(afterA.stats.population).toBe(afterB.stats.population);
    expect(a.civ.ledger).toEqual(b.civ.ledger);
    expect(a.getStateHash()).toBe(b.getStateHash());
    expect(afterA.civic.stage.evidence.every((item) => item.met)).toBe(afterA.civic.stage.stage === 'S4');
    expect(actualGranary(a.civ)).toBe(ledgerNet(a.civ.ledger));
    expect(a.civ.households.every((h) => h.granary >= 0)).toBe(true);
    for (const bond of a.civ.bonds.filter((item) => item.endedTick !== null)) {
      expect(bond.remainingHours).toBeGreaterThanOrEqual(0);
      expect(bond.rewardedHours).toBeLessThanOrEqual(BOND_HOURS);
      const person = a.getPersonById(bond.personId);
      if (person) expect(person.bondId).not.toBe(bond.id);
    }
    for (const bond of a.civ.bonds.filter((item) => item.endedTick === null)) {
      expect(bond.remainingHours + bond.rewardedHours).toBe(BOND_HOURS);
    }
  });

  it('shows field suitability and drought baseline from the same fieldClimate inputs', () => {
    const sim = makeSim(20261224, 600, 64);
    // 逐时天气下开田集中在适宜季节；第 60 天同一聚落已有多块田，能真实检验不同格的气候展示差异。
    sim.advance(24 * 60);
    const civic = sim.getOverview().civic;
    const settlement = civic.settlements.find((s) => (sim.getCivicSettlementDetail(s.id)?.fields.length ?? 0) > 0);
    expect(settlement).toBeDefined();
    const first = sim.getCivicSettlementDetail(settlement!.id)!;
    expect(first.fields.length).toBeGreaterThan(0);
    const fieldsById = new Map(sim.civ.fields.map((f) => [f.id, f]));

    // 逐时天气接入后，田卡展示的应是同一 tick、同一格气候的真实结果，而不是静态年均或写死的示例值；
    // 日平均更适合检验展示取数：期望直接取 sim.climateAtCell(sampleCell)，并确认样本不是中性回退。
    const sample = first.fields[0];
    const sampleCell = fieldsById.get(sample.id)!.cell;
    expect(sim.world.temperatureC).toBeDefined();
    expect(sim.world.precipitationMm).toBeDefined();
    // 与田卡同一份输入：该 tick 的逐时天气 + 本聚落已完工的水渠/蓄水池。
    const canal = hasCompletedWork(sim.civ.adaptation, settlement!.id, 'canal');
    const reservoir = hasCompletedWork(sim.civ.adaptation, settlement!.id, 'reservoir');
    const climateOptions = { irrigated: canal, reservoir };
    const sampleExpected = fieldClimate(sim.climateAtCell(sampleCell), climateOptions);
    expect(sampleExpected.hasClimate).toBe(true);
    expect(sampleExpected.cropSuitability).not.toBe(1);
    expect(sampleExpected.droughtRisk).not.toBe(0.08);

    const detail = sim.getCivicSettlementDetail(settlement!.id)!;
    expect(detail.fields.length).toBeGreaterThan(0);
    expect(detail.fields.length).toBeLessThanOrEqual(detail.summary.fields);
    const expectedLabels = new Map<string, string>();
    let sawDifferentLabels = false;
    for (const view of detail.fields) {
      const raw = fieldsById.get(view.id);
      expect(raw).toBeDefined();
      expect(view.settlementId).toBe(settlement!.id);
      expect(view.householdId).toBe(raw!.householdId);
      expect(view.cell).toBe(raw!.cell);
      expect(view.statusLabel.length).toBeGreaterThan(0);
      const expected = fieldClimate(sim.climateAtCell(raw!.cell), climateOptions);
      expect(expected.hasClimate).toBe(true);
      expect(view.cropSuitability).toBe(expected.cropSuitability);
      expect(view.droughtRisk).toBe(expected.droughtRisk);
      expectedLabels.set(
        view.id,
        `地力 ${expected.cropSuitability.toFixed(2)} · 旱歉基线 ${Math.round(expected.droughtRisk * 100)}%`
      );
    }
    expect(new Set(expectedLabels.values()).size).toBeGreaterThan(1);
    for (const value of expectedLabels.values()) {
      if (value !== '地力 1.00 · 旱歉基线 8%') sawDifferentLabels = true;
    }
    expect(sawDifferentLabels).toBe(true);

    const markup = renderToStaticMarkup(
      createElement(FieldSection, { fields: detail.fields, total: detail.summary.fields })
    );
    for (const view of detail.fields.slice(0, FIELD_CARD_LIMIT)) {
      expect(markup).toContain(view.id);
      expect(markup).toContain(view.statusLabel);
      expect(markup).toContain(expectedLabels.get(view.id)!);
    }
    // The forced cell goes through fieldClimate -> view -> card text unchanged.
    expect(markup).toContain(expectedLabels.get(sample.id)!);
    expect(markup).toContain('地力');
    expect(markup).toContain('旱歉基线');
    expect(markup).not.toContain('预报');
  });

  it('falls back to neutral suitability and drought baseline for worlds without climate', () => {
    const sim = makeSim(20261224, 300, 64);
    sim.advance(24 * 10);
    const settlementId = sim.civ.fields[0]?.settlementId;
    expect(settlementId).toBeDefined();
    delete sim.world.temperatureC;
    delete sim.world.precipitationMm;
    const detail = sim.getCivicSettlementDetail(settlementId!)!;
    expect(detail.fields.length).toBeGreaterThan(0);
    for (const view of detail.fields) {
      expect(view.cropSuitability).toBe(1);
      expect(view.droughtRisk).toBe(0.08);
    }
    const markup = renderToStaticMarkup(
      createElement(FieldSection, { fields: detail.fields, total: detail.fields.length })
    );
    expect(markup).toContain('地力 1.00 · 旱歉基线 8%');
  });

  it('does not create debt bondage when lending is turned off', () => {
    const sim = makeSim(20261224, 300, 64);
    sim.civ.autoLoans = false;
    sim.advance(24 * 40);
    expect(sim.civ.debts).toHaveLength(0);
    expect(sim.civ.bonds).toHaveLength(0);
    expect(sim.getOverview().civic.summary.openDebts).toBe(0);
    expect(sim.getOverview().civic.summary.bondedPeople).toBe(0);
    expect(sim.civ.ledger.filter((line) => line.reason === 'loan')).toHaveLength(0);
    const householdIds = new Set(sim.civ.households.map((h) => h.id));
    let led = 0;
    for (const line of sim.civ.ledger) {
      if (line.to.startsWith('public:') || householdIds.has(line.to)) led += line.amount;
      if (line.from.startsWith('public:') || householdIds.has(line.from)) led -= line.amount;
    }
    const actual =
      sim.civ.households.reduce((sum, h) => sum + h.granary, 0) +
      Object.values(sim.civ.publicGranary).reduce((sum, n) => sum + n, 0);
    expect(actual).toBe(led);
  });
});

describe('loan term constants', () => {
  it('keeps the documented demo calibration together', () => {
    expect(LOAN_AMOUNT).toBe(3);
    expect(LOAN_TERM_TICKS).toBe(48);
    expect(BOND_HOURS).toBe(120);
  });
});
