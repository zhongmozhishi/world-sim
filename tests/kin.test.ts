import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPopulation } from '../src/core/population.js';
import { generateWorld } from '../src/core/worldgen.js';
import {
  areCloseKin,
  buildKinshipOverview,
  buildPersonKinView,
  maternalGeneration,
  maternalRoot
} from '../src/core/kin.js';
import type { CivicState, Person, Settlement, SkillDef } from '../src/core/contracts.js';

const skillDefs: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;
const tick = 20000;

function person(id: string, givenName: string, overrides: Partial<Person> = {}): Person {
  return {
    id,
    name: givenName,
    givenName,
    sex: 'f',
    birthTick: -160000,
    x: 10,
    z: 10,
    attr: Array.from({ length: 24 }, () => 50),
    emotion: Array.from({ length: 12 }, () => 5000),
    emotionLastTick: tick,
    skills: {},
    relations: [],
    alive: true,
    deathTick: null,
    deathCause: null,
    satiety: 80,
    thirst: 80,
    health: 100,
    carryingFood: 3,
    settledTick: 100,
    homeCell: 20,
    settlementId: 'ST0001',
    householdId: 'H0001',
    bondId: null,
    targetCell: null,
    lastSettleAttemptTick: 0,
    history: [],
    ...overrides
  };
}

function fixture() {
  const root = person('P000001', '阿石', { homeCell: 100, householdId: 'H0001' });
  const daughterA = person('P000002', '小木（阿石之女）', {
    homeCell: 20,
    householdId: 'H0001',
    relations: [{ otherId: root.id, kind: 'mother', intensity: 80 }]
  });
  const daughterB = person('P000003', '阿禾（阿石之女）', {
    homeCell: 21,
    householdId: 'H0002',
    relations: [{ otherId: root.id, kind: 'mother', intensity: 80 }]
  });
  const minor = person('P000004', '小豆', {
    birthTick: 15000,
    homeCell: 20,
    relations: [{ otherId: root.id, kind: 'mother', intensity: 80 }]
  });
  const people = [root, daughterA, daughterB, minor];
  const byId = new Map(people.map((p) => [p.id, p]));
  const civic: CivicState = {
    version: 1,
    autoLoans: false,
    households: [],
    fields: [],
    debts: [],
    bonds: [],
    authorities: [],
    ledger: [
      {
        id: 'L000001',
        tick: tick - 10,
        from: 'H0001',
        to: minor.id,
        amount: 1,
        reason: 'consumption',
        note: '亲长户仓供幼日食',
        settlementId: 'ST0001',
        consumerId: minor.id
      }
    ],
    publicGranary: {},
    stats: {},
    seq: { household: 2, field: 0, debt: 0, bond: 0, ledger: 1 }
  };
  const settlement: Settlement = {
    id: 'ST0001',
    name: '试作聚落',
    x: 10,
    z: 10,
    population: 4,
    foundedTick: 50,
    founderId: root.id,
    stage: 'S1',
    active: true
  };
  return { root, daughterA, daughterB, minor, people, byId, civic, settlements: [settlement] };
}

describe('kin observation layer', () => {
  it('follows mother links and spots siblings as close kin', () => {
    const { root, daughterA, daughterB, byId } = fixture();
    expect(maternalRoot(daughterB, byId).id).toBe(root.id);
    expect(maternalGeneration(daughterB, byId)).toBe(1);
    expect(areCloseKin(daughterA, daughterB, byId)).toBe(true);
    expect(areCloseKin(root, daughterA, byId)).toBe(true);
    const stranger = person('P000099', '阿风');
    byId.set(stranger.id, stranger);
    expect(areCloseKin(daughterA, stranger, byId)).toBe(false);
  });

  it('lists a co-resident, two-household mother-line without inventing common property', () => {
    const { people, byId, civic, settlements } = fixture();
    const overview = buildKinshipOverview({ people, byId, civic, settlements, worldSize: 16, tick });
    expect(overview.maternalRoots).toBe(1);
    expect(overview.coResidentParentChildLinks).toBe(3);
    expect(overview.communities).toHaveLength(1);
    const group = overview.communities[0];
    expect(group.displayName).toBe('阿石之后');
    expect(group.generations).toBe(2);
    expect(group.adults).toBe(2);
    expect(group.households).toBe(2);
    expect(group.minors).toBe(1);
    expect(group.recentFeedings).toBe(1);
    expect(group.fedMinors).toBe(1);
    expect(group.firstFedTick).toBe(tick - 10);
    expect(group.evidence.join(' ')).toContain('这里只认亲缘共居');
  });

  it('dissolves the observation when the two adults fall into one household or drift apart', () => {
    const { people, byId, civic, settlements } = fixture();
    const sameHousehold = people.map((p) => (p.id === 'P000003' ? { ...p, householdId: 'H0001' } : p));
    expect(
      buildKinshipOverview({ people: sameHousehold, byId: new Map(sameHousehold.map((p) => [p.id, p])), civic, settlements, worldSize: 16, tick })
        .communities
    ).toHaveLength(0);

    const drifted = people.map((p) => (p.id === 'P000003' ? { ...p, homeCell: 40 } : p));
    expect(
      buildKinshipOverview({ people: drifted, byId: new Map(drifted.map((p) => [p.id, p])), civic, settlements, worldSize: 16, tick })
        .communities
    ).toHaveLength(0);
  });

  it('reports the matrilineal root and generation on a person dossier', () => {
    const { people, daughterB, byId, civic, settlements } = fixture();
    const overview = buildKinshipOverview({ people, byId, civic, settlements, worldSize: 16, tick });
    const kin = buildPersonKinView(daughterB, byId, overview);
    expect(kin).toMatchObject({ rootId: 'P000001', rootGivenName: '阿石', generation: 1 });
    expect(kin.communityId).toBe(overview.communities[0].id);
  });

  it('does not pair initial close kin as partners', () => {
    const world = generateWorld(20261224, 64, 8);
    const people = createPopulation({ seed: 20261224, count: 500, world, skillDefs });
    const byId = new Map(people.map((p) => [p.id, p]));
    const partnered = people.filter((p) => p.relations.some((r) => r.kind === 'partner'));
    expect(partnered.length).toBeGreaterThan(0);
    for (const p of people) {
      for (const rel of p.relations) {
        if (rel.kind !== 'partner') continue;
        const other = byId.get(rel.otherId)!;
        expect(areCloseKin(p, other, byId)).toBe(false);
      }
    }
  });
});
