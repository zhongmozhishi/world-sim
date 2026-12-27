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
    // 第五阶段的耐寒/耐疫禀赋显著减少了本来在 720 tick 内就会冻死的个案；
    // 多推进一年，仍用真实死亡记录（到 960 tick 已有受寒/夭折等死亡）。
    sim.advance(SETTLE_TICKS + 240);
    const person = sim.people.find((p) => p.alive && p.householdId !== null);
    expect(person).toBeDefined();
    const life = buildPersonLifeView(sim, person!);
    expect(life.asOfTick).toBe(SETTLE_TICKS + 240);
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
    sim.advance(SETTLE_TICKS + 240);
    const dead = sim.people.find((p) => !p.alive);
    expect(dead).toBeDefined();
    const deadDetail = sim.getPersonDetail(dead!.id)!;
    expect(deadDetail.alive).toBe(false);
    expect(deadDetail.life?.lineage.nodes.find((n) => n.focus)?.id).toBe(dead!.id);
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

  it('adds affliction episodes to the chronicle only when stored records exist', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    person.afflictions = [
      {
        id: `${person.id}:hunger:1`,
        kind: 'hunger',
        startedTick: 1,
        lastDamagedTick: 3,
        endedTick: 15,
        hours: 3,
        totalLoss: 1.26,
        minHealth: 55
      },
      {
        id: `${person.id}:cold:10`,
        kind: 'cold',
        startedTick: 10,
        lastDamagedTick: 25,
        endedTick: null,
        hours: 16,
        totalLoss: 4.2,
        minHealth: 12
      }
    ];
    const before = JSON.stringify(sim.toSnapshot());
    const entries = buildPersonLifeView(sim, person).chronicle.filter((e) => e.source === 'affliction');
    expect(entries.map((e) => [e.kind, e.title, e.tick, e.certainty])).toEqual([
      ['affliction', '受寒所伤', 10, 'recorded'],
      ['affliction', '饥饿所伤', 1, 'recorded']
    ]);
    expect(entries[1].text).toContain('3 小时');
    expect(entries[1].text).toContain('1.26');
    expect(entries[1].text).toContain('55');
    expect(entries[0].text).toContain('16 小时');
    expect(entries[0].text).toContain('4.2');
    expect(entries[0].text).toContain('12');
    expect(JSON.stringify(sim.toSnapshot())).toBe(before);
    const empty = sim.people.find((p) => p.alive && !(p.afflictions?.length));
    expect(empty).toBeDefined();
    expect(
      buildPersonLifeView(sim, empty!).chronicle.filter((e) => e.source === 'affliction')
    ).toEqual([]);
  });

  it('records field reclamation at the allocation tick from the real ledger field', () => {
    const sim = makeSim();
    sim.advance(SETTLE_TICKS);
    const household = sim.civ.households.find((h) => h.fieldIds.length > 0)!;
    expect(household).toBeDefined();
    const member = sim.people.find((p) => household.memberIds.includes(p.id))!;
    const life = buildPersonLifeView(sim, member);
    const entries = life.chronicle.filter((e) => e.kind === 'field_claimed');
    const claimedFields = household.fieldIds
      .map((id) => sim.civ.fields.find((f) => f.id === id)!)
      .filter((f) => f.claimedTick !== undefined);
    expect(claimedFields.length).toBeGreaterThan(0);
    expect(entries.length).toBe(claimedFields.length);
    for (const field of claimedFields) {
      const entry = entries.find((e) => e.tick === field.claimedTick && e.text.includes(field.id));
      expect(entry).toBeDefined();
      expect(entry!.source).toBe('field');
      expect(entry!.certainty).toBe('derived');
      expect(entry!.text).toContain('开垦');
      if (field.sownTick !== null) expect(entry!.tick).toBeLessThanOrEqual(field.sownTick);
    }
  });

  it('derives one opening-partner entry per actual partner relation and never invents one', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.relations.some((r) => r.kind === 'partner'))!;
    expect(person).toBeDefined();
    const partners = person.relations.filter((r) => r.kind === 'partner');
    const entries = buildPersonLifeView(sim, person).chronicle.filter(
      (e) => e.kind === 'partner_from_start'
    );
    expect(entries.length).toBe(partners.length);
    for (const entry of entries) {
      expect(entry.source).toBe('partner');
      expect(entry.tick).toBe(0);
      expect(entry.title).toBe('开局已有伴侣');
      expect(entry.certainty).toBe('derived');
      expect(entry.text).toContain('开局关系账本中已有');
    }
    for (const partner of partners) {
      const other = sim.people.find((p) => p.id === partner.otherId)!;
      expect(entries.some((e) => e.text.includes(other.name))).toBe(true);
    }
    const unpaired = sim.people.find(
      (p) => p.alive && !p.relations.some((r) => r.kind === 'partner')
    );
    expect(unpaired).toBeDefined();
    expect(
      buildPersonLifeView(sim, unpaired!).chronicle.filter((e) => e.source === 'partner')
    ).toEqual([]);
  });

  it('titles partnership, pregnancy and birth history and never back-dates a runtime pairing', () => {
    const sim = makeSim();
    sim.advance(SETTLE_TICKS);
    const pairedAtRuntime = sim.people.find((p) =>
      p.relations.some((r) => r.kind === 'partner' && r.sinceTick !== undefined)
    );
    expect(pairedAtRuntime).toBeDefined();
    const relation = pairedAtRuntime!.relations.find(
      (r) => r.kind === 'partner' && r.sinceTick !== undefined
    )!;
    const recorded = pairedAtRuntime!.history.find((h) => h.kind === 'partnership');
    expect(recorded).toBeDefined();

    const life = buildPersonLifeView(sim, pairedAtRuntime!);
    // A runtime marriage is not an opening-ledger relationship.
    expect(life.chronicle.some((e) => e.kind === 'partner_from_start')).toBe(false);
    expect(life.chronicle.some((e) => e.source === 'partner')).toBe(false);
    const partnership = life.chronicle.find((e) => e.kind === 'partnership');
    expect(partnership).toMatchObject({
      title: '结为伴侣',
      tick: relation.sinceTick,
      source: 'history',
      certainty: 'recorded',
      text: recorded!.text
    });
    // The partner still appears in the read-only lineage, just without a start-of-game claim.
    expect(life.lineage.nodes.some((n) => n.id === relation.otherId && n.relation === '伴侣')).toBe(true);

    // Pregnancy history written by the lifecycle core is titled, not left as a generic '个人经历'.
    const expectant = sim.people.find((p) => p.history.some((h) => h.kind === 'pregnancy'));
    expect(expectant).toBeDefined();
    const pregnancy = buildPersonLifeView(sim, expectant!).chronicle.find(
      (e) => e.kind === 'pregnancy'
    );
    expect(pregnancy).toBeDefined();
    expect(pregnancy!.title).toBe('怀有身孕');
    expect(pregnancy!.certainty).toBe('recorded');

    // Birth history uses the same title table (no birth has fallen due yet at this tick).
    pairedAtRuntime!.history.push({
      tick: 700,
      kind: 'birth',
      text: '孩子测试（P-test）于第1年 1月2日 04:00（tick 700）出生，母亲是测试之母（P-mother）。'
    });
    const birth = buildPersonLifeView(sim, pairedAtRuntime!).chronicle.find((e) => e.kind === 'birth');
    expect(birth).toMatchObject({ title: '孩子出生', tick: 700, source: 'history', certainty: 'recorded' });
  });
});
