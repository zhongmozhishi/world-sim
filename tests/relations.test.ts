import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Person, SkillDef } from '../src/core/contracts.js';
import { createPopulation } from '../src/core/population.js';
import { generateWorld } from '../src/core/worldgen.js';
import { buildRelationViews } from '../src/core/relations.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;
const world = generateWorld(20261224, 64, 8);
const people = createPopulation({ seed: 20261224, count: 300, world, skillDefs: skills });
const byId = new Map(people.map((p) => [p.id, p]));

function expectedCoParents(person: Person): Map<string, number> {
  const counts = new Map<string, number>();
  for (const relation of person.relations) {
    if (relation.kind !== 'child') continue;
    const child = byId.get(relation.otherId);
    if (!child) continue;
    const otherParents = new Set(
      child.relations
        .filter((r) => (r.kind === 'mother' || r.kind === 'father') && r.otherId !== person.id)
        .map((r) => r.otherId)
    );
    for (const otherId of otherParents) counts.set(otherId, (counts.get(otherId) ?? 0) + 1);
  }
  return counts;
}

describe('relationship views list every reproductive link', () => {
  it('derives one co-parent entry per co-parent with exact shared-child counts, in both directions', () => {
    const peopleWithCoParents = people.filter((p) => expectedCoParents(p).size > 0);
    expect(peopleWithCoParents.length).toBeGreaterThan(0);

    for (const person of people) {
      const expected = expectedCoParents(person);
      const views = buildRelationViews(person, byId);
      const sharedViews = views.filter((v) => v.sharedChildren !== undefined);
      expect(new Map(sharedViews.map((v) => [v.otherId, v.sharedChildren!]))).toEqual(expected);
      for (const v of views) {
        expect(v.label.length).toBeGreaterThan(0);
        if (v.kind === 'co-parent') {
          expect(v.sharedChildren).toBeGreaterThan(0);
          expect(v.intensity).toBe(0);
        }
      }
      for (const [otherId, count] of expected) {
        const reverse = buildRelationViews(byId.get(otherId)!, byId).find((v) => v.otherId === person.id && v.sharedChildren === count);
        expect(reverse).toBeDefined();
      }
    }
  });

  it('annotates a partner who also shares a child instead of listing the same person twice', () => {
    const linked = people.find((p) =>
      buildRelationViews(p, byId).some((v) => v.kind === 'partner' && v.sharedChildren !== undefined)
    );
    expect(linked).toBeDefined();
    const views = buildRelationViews(linked!, byId);
    const partner = views.find((v) => v.kind === 'partner' && v.sharedChildren !== undefined)!;
    expect(views.filter((v) => v.otherId === partner.otherId && v.kind === 'co-parent')).toHaveLength(0);
    expect(views.filter((v) => v.otherId === partner.otherId)).toHaveLength(1);
    expect(partner.sharedChildren).toBeGreaterThan(0);
  });

  it('keeps each stored relation once and adds all separate co-parents for a multi-parent person', () => {
    const person = people.find((p) => expectedCoParents(p).size > 1)!;
    const views = buildRelationViews(person, byId);
    const key = (r: { kind: string; otherId: string }) => `${r.kind}:${r.otherId}`;
    expect(views.filter((v) => v.kind !== 'co-parent').map(key).sort()).toEqual(person.relations.map(key).sort());

    const coParents = views.filter((v) => v.kind === 'co-parent');
    expect(coParents.length).toBeGreaterThan(1);
    expect(new Set(coParents.map((v) => v.otherId)).size).toBe(coParents.length);
    expect(coParents.every((v) => v.sharedChildren! > 0 && v.label === '共育者')).toBe(true);
  });
});
