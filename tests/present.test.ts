import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ATTR_DEFS, type SkillDef } from '../src/core/contracts.js';
import { formatTick } from '../src/core/calendar.js';
import {
  buildPersonAfflictionViews,
  buildPersonNowView,
  buildPersonTags
} from '../src/core/present.js';
import { WorldSimulation } from '../src/core/simulation.js';
import { createWeatherState } from '../src/core/weather.js';

const skills: SkillDef[] = JSON.parse(
  fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')
).skills;

function makeSim(): WorldSimulation {
  return new WorldSimulation({ seed: 20261224, population: 600, worldSize: 64, skillDefs: skills });
}

describe('read-only present projection', () => {
  it('mirrors live fields, keeps personal gear separate from household stores and does not mutate', () => {
    const sim = makeSim();
    sim.advance(720);
    const person = sim.people.find((p) => p.alive && p.householdId !== null)!;
    expect(person).toBeDefined();
    const before = JSON.stringify(sim.toSnapshot());
    const now = buildPersonNowView(sim, person);
    expect(JSON.stringify(sim.toSnapshot())).toBe(before);
    expect(now.tick).toBe(720);
    expect(now.timeLabel).toBe('第1年 2月1日 00:00');
    expect(now.alive).toBe(true);
    expect(now.cell).toBe(Math.floor(person.z) * 64 + Math.floor(person.x));
    expect(now.vitals).not.toBeNull();
    expect(now.vitals!.health).toBeCloseTo(Math.round(person.health * 10) / 10, 5);
    expect(now.personal.carryingFood).toBe(person.carryingFood);
    expect(now.householdId).toBe(person.householdId);
    if (person.householdId) {
      const h = sim.civ.households.find((x) => x.id === person.householdId)!;
      const stock = sim.civ.adaptation.materials[h.id] ?? { fiber: 0, wood: 0, stone: 0, clay: 0 };
      expect(now.household).not.toBeNull();
      expect(now.household!.id).toBe(h.id);
      expect(now.household!.headName).toBe(sim.people.find((p) => p.id === h.headId)!.name);
      expect(now.household!.isHead).toBe(h.headId === person.id);
      expect(now.household!.memberCount).toBe(h.memberIds.length);
      expect(now.household!.granary).toBe(h.granary);
      expect(now.household!.materials.map((m) => m.amount)).toEqual([
        stock.fiber,
        stock.wood,
        stock.stone,
        stock.clay
      ]);
    }
    expect(now.activeAfflictions).toEqual(
      buildPersonAfflictionViews(person).filter((a) => a.status === 'active')
    );
    expect(now.tags).toEqual(buildPersonTags(sim, person));
  });

  it('falls back neutrally when an old world has no climate arrays', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    delete sim.world.temperatureC;
    delete sim.world.precipitationMm;
    delete sim.world.climateZones;
    delete sim.world.elevationMeters;
    const now = buildPersonNowView(sim, person);
    expect(now.climate).toBeNull();
    expect(now.annualTemperatureC).toBeNull();
    expect(now.annualPrecipitationMm).toBeNull();
    expect(now.elevationMeters).toBeNull();
    expect(now.vitals?.health).toBeCloseTo(Math.round(person.health * 10) / 10, 5);
  });

  it('shows no living vitals for someone already dead', () => {
    const sim = makeSim();
    const person = sim.people[0];
    person.alive = false;
    person.deathTick = 4;
    person.deathCause = '衰竭';
    const now = buildPersonNowView(sim, person);
    expect(now.alive).toBe(false);
    expect(now.vitals).toBeNull();
    expect(now.hourly).toEqual({ hungerLoss: 0, thirstLoss: 0, coldLoss: 0 });
    expect(now.tags).toEqual([]);
    expect(buildPersonTags(sim, person)).toEqual([]);
  });

  it('projects stored afflictions in occurrence order with labels and severity, without inventing any', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    const base = { lastDamagedTick: 3, hours: 3, totalLoss: 1.26 };
    person.afflictions = [
      {
        id: `${person.id}:cold:10`,
        kind: 'cold',
        startedTick: 10,
        lastDamagedTick: 25,
        endedTick: null,
        hours: 16,
        totalLoss: 4.2,
        minHealth: 12
      },
      {
        id: `${person.id}:hunger:1`,
        kind: 'hunger',
        startedTick: 1,
        endedTick: 15,
        minHealth: 55,
        ...base
      },
      {
        id: `${person.id}:thirst:5`,
        kind: 'thirst',
        startedTick: 5,
        lastDamagedTick: 6,
        endedTick: 18,
        hours: 2,
        totalLoss: 1,
        minHealth: 20
      }
    ];
    const before = JSON.stringify(sim.toSnapshot());
    const views = buildPersonAfflictionViews(person);
    expect(views.map((v) => [v.kind, v.label, v.status, v.statusLabel, v.severity, v.severityLabel])).toEqual([
      ['hunger', '饥饿损耗', 'ended', '已结束', 'mild', '轻度'],
      ['thirst', '缺水', 'ended', '已结束', 'moderate', '中度'],
      ['cold', '受寒', 'active', '进行中', 'severe', '重度']
    ]);
    expect(views[0].endedLabel).not.toBeNull();
    expect(views[0].endedLabel).not.toBe(views[0].startedLabel);
    expect(views[2].endedLabel).toBeNull();
    expect(views[2].hours).toBe(16);
    expect(views[2].totalLoss).toBe(4.2);
    expect(JSON.stringify(sim.toSnapshot())).toBe(before);
    expect(buildPersonAfflictionViews({ ...person, afflictions: undefined })).toEqual([]);
  });

  it('derives observer tags in fixed order and caps them at three', () => {
    const sim = makeSim();
    sim.tick = 4809;
    sim.weather = createWeatherState(sim.world, sim.tick);
    const person = sim.people.find((p) => p.alive)!;
    person.householdId = null;
    person.bondId = 'B-test';
    person.satiety = 5;
    person.thirst = 5;
    person.health = 30;
    person.afflictions = [
      {
        id: `${person.id}:cold:${sim.tick}`,
        kind: 'cold',
        startedTick: sim.tick,
        lastDamagedTick: sim.tick,
        endedTick: null,
        hours: 1,
        totalLoss: 1,
        minHealth: 30
      }
    ];
    sim.civ.adaptation.outfits[person.id] = {
      personId: person.id,
      item: 'raincoat',
      condition: 70,
      madeTick: 1,
      madeBy: person.id
    };
    const before = JSON.stringify(sim.toSnapshot());
    const tags = buildPersonTags(sim, person);
    expect(tags.map((t) => t.label)).toEqual(['在役债劳', '正在受寒', '腹中饥饿']);
    expect(tags.every((t) => t.category === 'condition')).toBe(true);
    expect(tags.every((t) => t.detail.length > 0)).toBe(true);
    expect(new Set(tags.map((t) => t.id)).size).toBe(tags.length);
    expect(JSON.stringify(sim.toSnapshot())).toBe(before);
    // The next condition items are still in fixed order when the first one is gone.
    person.bondId = null;
    expect(buildPersonTags(sim, person).map((t) => t.label)).toEqual(['正在受寒', '腹中饥饿', '口渴缺水']);
    person.afflictions = [];
    expect(buildPersonTags(sim, person).map((t) => t.label)).toEqual([
      '腹中饥饿',
      '口渴缺水',
      '身体虚弱'
    ]);
    person.satiety = 50;
    person.thirst = 50;
    person.health = 100;
    person.attr = ATTR_DEFS.map(() => 10);
    person.skills = {};
    expect(buildPersonTags(sim, person).map((t) => t.label)).toEqual(['身披蓑衣']);
  });

  it('puts an ongoing pregnancy first among condition tags and leaves the no-pregnancy order unchanged', () => {
    const sim = makeSim();
    sim.tick = 4809;
    sim.weather = createWeatherState(sim.world, sim.tick);
    const person = sim.people.find((p) => p.alive)!;
    person.householdId = null;
    person.bondId = 'B-test';
    person.satiety = 5;
    person.thirst = 5;
    person.health = 30;
    person.afflictions = [];
    const baseline = ['condition:bond', 'condition:hungry', 'condition:thirsty'];
    expect(buildPersonTags(sim, person).map((t) => t.id)).toEqual(baseline);

    const dueTick = 6500;
    person.pregnancy = { conceivedTick: dueTick - 6480, dueTick, otherParentId: 'P-other' };
    const before = JSON.stringify(sim.toSnapshot());
    const tags = buildPersonTags(sim, person);
    // The pregnancy is the first condition even though three other tags already exist.
    expect(tags.map((t) => t.id)).toEqual(['condition:pregnancy', 'condition:bond', 'condition:hungry']);
    expect(tags[0]).toMatchObject({ label: '正在妊娠', category: 'condition' });
    expect(tags[0].detail).toContain('预产');
    expect(tags[0].detail).toContain(formatTick(dueTick));
    expect(new Set(tags.map((t) => t.id)).size).toBe(tags.length);
    expect(JSON.stringify(sim.toSnapshot())).toBe(before);

    // Without a pregnancy the previous order is untouched.
    person.pregnancy = null;
    expect(buildPersonTags(sim, person).map((t) => t.id)).toEqual(baseline);

    // The dead are never labelled as pregnant, even if a stale record is left behind.
    person.pregnancy = { conceivedTick: 10, dueTick, otherParentId: 'P-other' };
    person.alive = false;
    expect(buildPersonTags(sim, person)).toEqual([]);
  });

  it('shows household facts before long-term aptitude and uses real attribute/skill grades', () => {
    const sim = makeSim();
    sim.advance(720);
    sim.tick = 4809;
    sim.weather = createWeatherState(sim.world, sim.tick);
    const household = sim.civ.households.find((h) => h.fieldIds.length > 0)!;
    expect(household).toBeDefined();
    const head = sim.people.find((p) => p.id === household.headId)!;
    expect(head.alive).toBe(true);
    head.satiety = 50;
    head.thirst = 50;
    head.health = 100;
    head.bondId = null;
    head.afflictions = [];
    delete sim.civ.adaptation.outfits[head.id];
    sim.civ.debts.push({
      id: 'D-tag-test',
      settlementId: household.settlementId,
      creditorHouseholdId: 'H-other',
      debtorHouseholdId: household.id,
      amount: 1,
      issuedTick: 1,
      dueTick: 2,
      status: 'defaulted',
      settledTick: 2,
      bondId: null
    });
    head.attr = ATTR_DEFS.map((_, i) => (i === 0 ? 16 : 10));
    let tags = buildPersonTags(sim, head);
    expect(tags.map((t) => t.label)).toEqual(['户主', '有田者', '负债户']);
    expect(tags.every((t) => t.category === 'household')).toBe(true);

    // Without household facts, the highest attribute at 15 wins before any skill.
    head.householdId = null;
    head.attr = ATTR_DEFS.map((_, i) => (i === 8 ? 15 : 10));
    head.skills = { 'test-skill': { grade: 99, xp: 0 } };
    tags = buildPersonTags(sim, head);
    expect(tags.map((t) => [t.label, t.category])).toEqual([['智力突出', 'aptitude']]);

    // Otherwise the highest learned skill that reaches the documented grade threshold is shown.
    head.attr = ATTR_DEFS.map(() => 10);
    const def = sim.skillDefs[0];
    head.skills = { [def.id]: { grade: 10, xp: 0 } };
    tags = buildPersonTags(sim, head);
    expect(tags.map((t) => [t.label, t.category])).toEqual([[`${def.name}熟练`, 'aptitude']]);
    head.skills = { [def.id]: { grade: 9.9, xp: 0 } };
    expect(buildPersonTags(sim, head)).toEqual([]);
  });
});
