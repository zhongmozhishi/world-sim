import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ageYearsAt } from '../src/core/calendar.js';
import type { Person, SkillDef } from '../src/core/contracts.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(
  fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')
).skills;

/**
 * Founders are settled on one home cell so the ordinary daily settlement pass groups
 * them into a settlement (needs >= 8). Stepping keeps them fed and warm: this suite is
 * about the lifecycle wiring, not about cold or hunger deaths.
 */
function makeFounders(): { sim: WorldSimulation; founders: Person[] } {
  const sim = new WorldSimulation({ seed: 20261224, population: 200, worldSize: 32, skillDefs: skills });
  const pool = sim.people.filter((p) => {
    if (!p.alive) return false;
    const age = ageYearsAt(p.birthTick, sim.tick);
    return age >= 16 && age <= 40 && !p.relations.some((r) => r.kind === 'partner');
  });
  // Kinship only narrows who may pair; the settlement pass counts everybody on the home cell.
  const women = pool.filter((p) => p.sex === 'f').slice(0, 5);
  const men = pool.filter((p) => p.sex === 'm').slice(0, 5);
  const founders: Person[] = [...women, ...men];
  expect(founders.length).toBeGreaterThanOrEqual(8);
  // A mix of sexes makes a partnership almost certain within a few weekly checks.
  const homeCell = 16 * sim.world.size + 16;
  for (const [index, p] of founders.entries()) {
    p.settledTick = 0;
    p.homeCell = homeCell;
    p.settlementId = null;
    p.householdId = null;
    p.x = 16 + 0.5 + (index % 4) * 0.1;
    p.z = 16 + 0.5 + Math.floor(index / 4) * 0.1;
  }
  return { sim, founders };
}

function stepFed(sim: WorldSimulation, targetTick: number): void {
  while (sim.tick < targetTick) {
    for (const p of sim.people) {
      if (!p.alive) continue;
      p.satiety = 100;
      p.thirst = 100;
      p.health = 100;
      p.carryingFood = 60;
    }
    sim.step();
  }
}

describe('lifecycle wired into the real simulation', () => {
  it('forms a weekly partnership, conceives, gives birth at the due dawn, and exposes the read model', () => {
    const { sim } = makeFounders();
    expect(sim.lifecycle.nextPersonNumber).toBe(201);
    expect(sim.lifecycle.marriages).toBe(0);
    expect(sim.lifecycle.births).toBe(0);
    expect(sim.people.every((p) => p.pregnancy === null)).toBe(true);

    // Settle the founders at the first dawn so they share a settlement before the weekly check.
    stepFed(sim, 24);
    expect(sim.people.filter((p) => p.settlementId === 'ST0001').length).toBeGreaterThanOrEqual(8);

    // Weekly check at day 7; retry across weeks until a pair forms.
    let marriageTick = -1;
    while (sim.tick < 168 * 30) {
      stepFed(sim, sim.tick + 1);
      if (sim.lifecycle.marriages > 0) {
        marriageTick = sim.tick;
        break;
      }
    }
    expect(marriageTick).toBeGreaterThan(0);
    expect(marriageTick % 168).toBe(0);

    const married = sim.people.filter((p) => p.relations.some((r) => r.kind === 'partner' && r.sinceTick === marriageTick));
    expect(married.length).toBe(2 * sim.lifecycle.marriages);
    for (const p of married) {
      const rel = p.relations.find((r) => r.kind === 'partner' && r.sinceTick === marriageTick)!;
      const other = sim.byId.get(rel.otherId)!;
      expect(other.relations.some((r) => r.kind === 'partner' && r.otherId === p.id && r.sinceTick === marriageTick)).toBe(true);
      expect(p.history.some((h) => h.tick === marriageTick && h.kind === 'partnership')).toBe(true);
      expect(sim.people.indexOf(other)).toBeLessThan(sim.people.length);
    }
    expect(sim.events.some((e) => e.kind === 'partnership' && e.tick === marriageTick)).toBe(true);

    const overviewBeforeBirth = sim.getOverview();
    expect(overviewBeforeBirth.stats.pairs).toBeGreaterThanOrEqual(1);
    expect(overviewBeforeBirth.stats.births).toBe(0);

    // Conception is checked every 30 days; watch the women who married at the weekly check
    // (other women of the starting population keep living and may conceive too).
    const marriedWomen = married.filter((p) => p.sex === 'f');
    let mother: Person | null = null;
    while (sim.tick < 24 * 360 * 3) {
      stepFed(sim, sim.tick + 1);
      mother = marriedWomen.find((p) => p.alive && p.pregnancy != null) ?? null;
      if (mother) break;
    }
    expect(mother).not.toBeNull();
    const pregnancy = mother!.pregnancy!;
    expect(sim.tick % 720).toBe(0);
    expect(pregnancy.conceivedTick).toBe(sim.tick);
    expect(pregnancy.dueTick).toBe(sim.tick + 6480);
    expect(sim.people.some((p) => p.id === pregnancy.otherParentId && p.alive)).toBe(true);
    expect(mother!.history.some((h) => h.tick === pregnancy.conceivedTick && h.kind === 'pregnancy')).toBe(true);

    const pregnantOverview = sim.getOverview();
    expect(pregnantOverview.stats.pregnancies).toBeGreaterThanOrEqual(1);
    expect(pregnantOverview.stats.pairs).toBeGreaterThanOrEqual(1);
    const motherDetailDuringPregnancy = sim.getPersonDetail(mother!.id)!;
    expect(motherDetailDuringPregnancy.lifecycle?.pregnancy?.dueTick).toBe(pregnancy.dueTick);
    expect(motherDetailDuringPregnancy.lifecycle?.pregnancy?.remainingHours).toBe(pregnancy.dueTick - sim.tick);

    // Mother must survive to term; step to the due dawn.
    const peopleBeforeBirth = sim.people.length;
    const birthsBefore = sim.lifecycle.births;
    stepFed(sim, pregnancy.dueTick);
    expect(sim.lifecycle.births).toBeGreaterThanOrEqual(birthsBefore + 1);
    expect(sim.people.length).toBe(peopleBeforeBirth + (sim.lifecycle.births - birthsBefore));
    expect(mother!.pregnancy).toBeNull();

    const child = sim.people.find(
      (p) =>
        p.birthTick === pregnancy.dueTick &&
        p.relations.some((r) => r.kind === 'mother' && r.otherId === mother!.id)
    )!;
    expect(child).toBeDefined();
    expect(child.alive).toBe(true);
    expect(child.id).toMatch(/^P\d{6}$/);
    expect(child.name).toContain('之');
    expect(child.relations.find((r) => r.kind === 'mother')?.otherId).toBe(mother!.id);
    expect(child.relations.find((r) => r.kind === 'father')?.otherId).toBe(pregnancy.otherParentId);
    expect(mother!.relations.some((r) => r.kind === 'child' && r.otherId === child.id)).toBe(true);
    expect(child.history.some((h) => h.kind === 'birth' && h.tick === pregnancy.dueTick)).toBe(true);
    expect(mother!.history.some((h) => h.kind === 'birth' && h.text.includes(child.id))).toBe(true);
    expect(sim.events.some((e) => e.kind === 'birth' && e.actorIds.includes(child.id))).toBe(true);
    expect(sim.lifecycle.nextPersonNumber).toBe(201 + sim.lifecycle.births);
    expect(sim.getOverview().stats.births).toBe(sim.lifecycle.births);

    const childDetail = sim.getPersonDetail(child.id)!;
    expect(childDetail.ageYears).toBe(0);
    expect(childDetail.lifecycle?.parents.map((p) => [p.id, p.kind])).toEqual(
      expect.arrayContaining([
        [mother!.id, 'mother'],
        [pregnancy.otherParentId, 'father']
      ])
    );
    expect(childDetail.lifecycle?.partner).toBeNull();
    expect(childDetail.lifecycle?.children).toEqual([]);
    const motherDetail = sim.getPersonDetail(mother!.id)!;
    expect(motherDetail.lifecycle?.children.some((c) => c.id === child.id)).toBe(true);
    expect(motherDetail.lifecycle?.partner?.id).toBe(pregnancy.otherParentId);
    expect(motherDetail.lifecycle?.partner?.pairedTick).toBe(marriageTick);
    expect(motherDetail.lifecycle?.pregnancy).toBeNull();
    // Children of the initial population were born before tick 0; the label must not throw.
    const preStartChild = sim.people.find((p) => p.relations.some((r) => r.kind === 'child' && sim.byId.get(r.otherId)!.birthTick < 0));
    if (preStartChild) {
      const detail = sim.getPersonDetail(preStartChild.id)!;
      const childView = detail.lifecycle!.children.find((c) => c.birthTick < 0)!;
      expect(childView.birthLabel).toContain('开局前约');
    }

    // Full snapshot round trip preserves lifecycle state and the newborn.
    const restored = WorldSimulation.fromSnapshot(JSON.parse(sim.serialize()), skills);
    expect(restored.lifecycle).toEqual(sim.lifecycle);
    expect(restored.people.length).toBe(sim.people.length);
    expect(restored.byId.get(child.id)?.name).toBe(child.name);
    expect(restored.byId.get(child.id)?.pregnancy).toBeNull();
    expect(restored.getPersonDetail(mother!.id)?.lifecycle?.children.some((c) => c.id === child.id)).toBe(true);

    const milestones = sim.getOverview().progress.milestones;
    expect(milestones.find((m) => m.key === 'partnership')?.tick).toBe(marriageTick);
    const earliestBorn = sim.people.filter((p) => p.birthTick >= 0).sort((a, b) => a.birthTick - b.birthTick)[0];
    expect(milestones.find((m) => m.key === 'birth')?.tick).toBe(earliestBorn.birthTick);
    expect(milestones.find((m) => m.key === 'birth')?.detail).toBe(earliestBorn.name);
  });

  it('normalizes an old snapshot without lifecycle or pregnancy fields and keeps partner reads safe', () => {
    const { sim } = makeFounders();
    stepFed(sim, 24);
    const snap = JSON.parse(sim.serialize());
    delete snap.lifecycle;
    for (const p of snap.people) {
      delete p.pregnancy;
      for (const r of p.relations) delete r.sinceTick;
    }
    const legacy = WorldSimulation.fromSnapshot(snap, skills);
    const maxNumber = Math.max(...legacy.people.map((p) => Number(p.id.slice(1))));
    expect(legacy.lifecycle.nextPersonNumber).toBe(maxNumber + 1);
    expect(legacy.lifecycle.births).toBe(legacy.people.filter((p) => p.birthTick >= 0).length);
    expect(legacy.people.every((p) => p.pregnancy === null)).toBe(true);
    expect(legacy.lifecycle.marriages).toBe(0);

    const someone = legacy.people.find((p) => p.alive)!;
    const detail = legacy.getPersonDetail(someone.id)!;
    expect(detail.lifecycle?.partner?.pairedTick ?? null).toBeNull();
    expect(detail.lifecycle?.pregnancy).toBeNull();

    // A malformed lifecycle field on load is ignored down to the safe fallback.
    const broken = JSON.parse(sim.serialize());
    broken.lifecycle = { nextPersonNumber: 'x', marriages: -3, births: 'many' };
    const repaired = WorldSimulation.fromSnapshot(broken, skills);
    expect(repaired.lifecycle.nextPersonNumber).toBe(maxNumber + 1);
    expect(repaired.lifecycle.marriages).toBe(0);
  });
});
