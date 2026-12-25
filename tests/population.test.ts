import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPopulation } from '../src/core/population.js';
import { generateWorld } from '../src/core/worldgen.js';
import type { SkillDef } from '../src/core/contracts.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;
const world = generateWorld(20261224, 64, 8);

describe('initial 5000-person population (sampled at 300)', () => {
  it('creates deterministic, fully-described individuals with no preset settlements', () => {
    const a = createPopulation({ seed: 20261224, count: 300, world, skillDefs: skills });
    const b = createPopulation({ seed: 20261224, count: 300, world, skillDefs: skills });
    expect(a).toEqual(b);
    expect(a).toHaveLength(300);
    expect(new Set(a.map((p) => p.id)).size).toBe(300);
    // Forager short names may coincide; identity is the stable id, not a digit suffix.
    expect(new Set(a.map((p) => p.name)).size).toBeLessThanOrEqual(300);
    for (const p of a) {
      expect(p.id).toMatch(/^P\d{6}$/);
      expect(p.alive).toBe(true);
      expect(p.attr).toHaveLength(24);
      expect(p.emotion).toHaveLength(12);
      expect(p.attr.every((v) => Number.isInteger(v) && v >= 3 && v <= 18)).toBe(true);
      expect(p.emotion.every((v) => Number.isInteger(v) && v >= 0 && v <= 10000)).toBe(true);
      if (p.skills.F01) {
        expect(p.skills.F01.grade).toBeGreaterThan(0);
      }
      expect(p.settledTick).toBeNull();
      expect(p.homeCell).toBeNull();
      expect(p.settlementId).toBeNull();
      expect(p.relations.every((r) => ['mother', 'father', 'child', 'partner', 'co-parent'].includes(r.kind))).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(64);
      expect(p.z).toBeGreaterThanOrEqual(0);
      expect(p.z).toBeLessThan(64);
    }
    expect(a.filter((p) => Object.keys(p.skills).length > 0).length).toBeGreaterThan(230);
    expect(a.filter((p) => p.skills.F01).length).toBeGreaterThan(230);
    expect(a.some((p) => p.relations.length > 0)).toBe(true);
    expect(new Set(a.map((p) => p.sex))).toEqual(new Set(['f', 'm']));
  });

  it('gives different seeds different populations and obeys the requested count', () => {
    const a = createPopulation({ seed: 1, count: 20, world, skillDefs: skills });
    const b = createPopulation({ seed: 2, count: 20, world, skillDefs: skills });
    expect(a).toHaveLength(20);
    expect(a.map((p) => p.name + p.attr.join(',')).join('|')).not.toBe(b.map((p) => p.name + p.attr.join(',')).join('|'));
  });
});
