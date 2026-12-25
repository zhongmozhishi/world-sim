import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPopulation } from '../src/core/population.js';
import { generateWorld } from '../src/core/worldgen.js';
import { FORAGER_NAME_ROOTS, givenNamePart } from '../src/core/naming.js';
import type { SkillDef } from '../src/core/contracts.js';

const skillDefs: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;
const world = generateWorld(20261224, 64, 8);

function isForagerGivenName(name: string): boolean {
  const roots = FORAGER_NAME_ROOTS.join('');
  if (name.startsWith('阿') || name.startsWith('小')) return name.length === 2 && roots.includes(name[1]);
  if (name.endsWith('儿') || name.endsWith('生')) return name.length === 2 && roots.includes(name[0]);
  return [...name].length === 2 && [...name].every((ch) => roots.includes(ch)) && name[0] !== name[1];
}

describe('era-aware kin naming', () => {
  it('starts foragers with short personal names, never dynastic surnames or digit suffixes', () => {
    const people = createPopulation({ seed: 20261224, count: 300, world, skillDefs });
    const byId = new Map(people.map((p) => [p.id, p]));
    for (const p of people) {
      expect(p.givenName).toBeTruthy();
      expect(isForagerGivenName(p.givenName!)).toBe(true);
      expect(p.name).not.toMatch(/\d/);
      expect(p.name.startsWith(p.givenName!)).toBe(true);
      const father = p.relations.find((r) => r.kind === 'father');
      const mother = p.relations.find((r) => r.kind === 'mother');
      const parent = father ? byId.get(father.otherId) : mother ? byId.get(mother.otherId) : undefined;
      if (parent) {
        expect(p.name).toBe(`${p.givenName}（${parent.givenName}之${p.sex === 'f' ? '女' : '子'}）`);
      } else {
        expect(p.name).toBe(p.givenName);
      }
    }
  });

  it('derives the given-name part without mixing in the parent byname', () => {
    const people = createPopulation({ seed: 7, count: 40, world, skillDefs });
    const byId = new Map(people.map((p) => [p.id, p]));
    for (const p of people) {
      expect(givenNamePart(p, byId)).toBe(p.givenName);
      expect(givenNamePart(p, byId)).not.toContain('（');
    }
  });
});
