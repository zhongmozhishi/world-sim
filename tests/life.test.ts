import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SkillDef } from '../src/core/contracts.js';
import { buildPersonLifeView } from '../src/core/life.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(
  fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')
).skills;

const SETTLE_TICKS = 720;

function makeSim(): WorldSimulation {
  return new WorldSimulation({ seed: 20261224, population: 600, worldSize: 64, skillDefs: skills });
}

describe('read-only life history', () => {
  it('assembles a household member chronicle, lineage and belongings from existing records', () => {
    const sim = makeSim();
    sim.advance(SETTLE_TICKS);
    const person = sim.people.find((p) => p.alive && p.householdId !== null);
    expect(person).toBeDefined();
    const life = buildPersonLifeView(sim, person!);
    expect(life.asOfTick).toBe(SETTLE_TICKS);
    expect(life.lineage.focusId).toBe(person!.id);
    expect(life.lineage.nodes.find((n) => n.focus)?.relation).toBe('本人');

    const household = sim.civ.households.find((h) => h.id === person!.householdId)!;
    expect(life.belongings.household).not.toBeNull();
    expect(life.belongings.household!.id).toBe(household.id);
    expect(life.belongings.household!.members.map((m) => m.id)).toEqual(household.memberIds);
    expect(life.belongings.household!.foundedTick).toBe(household.foundedTick);
    expect(life.belongings.personal.carryingFood).toBe(person!.carryingFood);
    expect(life.chronicle.some((e) => e.kind === 'household_founded')).toBe(true);
    for (let i = 1; i < life.chronicle.length; i++) {
      expect(life.chronicle[i - 1].tick).toBeGreaterThanOrEqual(life.chronicle[i].tick);
    }
    for (const h of person!.history) {
      expect(life.chronicle.some((e) => e.tick === h.tick && e.kind === h.kind && e.text === h.text)).toBe(true);
    }
  });

  it('summarizes only this person’s recorded household meals and leaves the simulation unchanged', () => {
    const sim = makeSim();
    sim.advance(SETTLE_TICKS);
    const person = sim.people.find((p) => p.alive)!;
    sim.civ.ledger.push(
      {
        id: 'L-test-meal-1',
        tick: 300,
        from: 'test-household',
        to: 'sink:consumption',
        amount: 1,
        reason: 'consumption',
        note: 'test meal',
        settlementId: null,
        consumerId: person.id
      },
      {
        id: 'L-test-meal-2',
        tick: 305,
        from: 'test-household',
        to: 'sink:consumption',
        amount: 1,
        reason: 'consumption',
        note: 'test meal',
        settlementId: null,
        consumerId: person.id
      },
      {
        id: 'L-test-meal-other',
        tick: 301,
        from: 'test-household',
        to: 'sink:consumption',
        amount: 9,
        reason: 'consumption',
        note: 'another diner',
        settlementId: null,
        consumerId: 'P999999'
      }
    );
    const hash = sim.getStateHash();
    const detail = sim.getPersonDetail(person.id)!;
    expect(detail.life).toBeDefined();
    const lines = sim.civ.ledger.filter(
      (l) => l.reason === 'consumption' && l.consumerId === person.id
    );
    expect(detail.life!.belongings.meals).toEqual({
      count: lines.length,
      grain: lines.reduce((sum, l) => sum + l.amount, 0),
      firstTick: 300,
      lastTick: 305
    });
    expect(detail.life!.belongings.meals.count).toBe(2);
    expect(detail.life!.belongings.meals.grain).toBe(2);
    expect(sim.getStateHash()).toBe(hash);
    expect(sim.getPersonDetail(person.id)).toEqual(detail);
    expect(buildPersonLifeView(sim, person)).toEqual(detail.life);
  });

  it('handles dead people, missing parents and old snapshots without inventing data', () => {
    const sim = makeSim();
    sim.advance(SETTLE_TICKS);
    const dead = sim.people.find((p) => !p.alive);
    expect(dead).toBeDefined();
    const deadDetail = sim.getPersonDetail(dead!.id)!;
    expect(deadDetail.alive).toBe(false);
    expect(deadDetail.life?.lineage.nodes[0].id).toBe(dead!.id);
    expect(deadDetail.life?.belongings.household).not.toBeUndefined();

    const orphan = sim.people.find(
      (p) => p.alive && !p.relations.some((r) => r.kind === 'mother' || r.kind === 'father')
    );
    expect(orphan).toBeDefined();
    expect(() => buildPersonLifeView(sim, orphan!)).not.toThrow();

    const restored = WorldSimulation.fromSnapshot(
      JSON.parse(JSON.stringify(sim.toSnapshot())),
      skills
    );
    expect(buildPersonLifeView(restored, orphan!)).toEqual(buildPersonLifeView(sim, orphan!));
    expect(sim.toSnapshot().people[0].history.length).toBe(
      JSON.parse(JSON.stringify(sim.toSnapshot())).people[0].history.length
    );
  });

  it('shows field work, debt and bonds only from real records', () => {
    const sim = makeSim();
    sim.advance(SETTLE_TICKS);
    const household = sim.civ.households.find((h) => h.fieldIds.length > 0);
    expect(household).toBeDefined();
    const member = sim.people.find((p) => household!.memberIds.includes(p.id))!;
    const life = buildPersonLifeView(sim, member);
    const hh = life.belongings.household!;
    expect(hh.fields.length).toBe(household!.fieldIds.length);
    for (const f of hh.fields) {
      const raw = sim.civ.fields.find((x) => x.id === f.id)!;
      expect(f.sowings).toBe(raw.sowings);
      expect(f.harvests).toBe(raw.harvests);
      expect(f.grainProduced).toBe(raw.grainProduced);
      expect(f.lastSownTick).toBe(raw.sownTick);
      expect(f.lastHarvestTick).toBe(raw.lastHarvestTick);
    }
    if (sim.civ.bonds.some((b) => b.personId === member.id)) {
      expect(life.belongings.bonds.length).toBeGreaterThan(0);
    }
    for (const d of life.belongings.debts) {
      const raw = sim.civ.debts.find((x) => x.id === d.id)!;
      expect(d.amount).toBe(raw.amount);
      expect(d.status).toBe(raw.status);
      expect(['owe', 'lent']).toContain(d.direction);
    }
  });
});
