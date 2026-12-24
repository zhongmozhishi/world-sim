import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SaveStore } from '../src/server/archive.js';
import { WorldSimulation } from '../src/core/simulation.js';
import type { SkillDef } from '../src/core/contracts.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('SaveStore (sqlite, one snapshot)', () => {
  it('returns null when there is no save yet', () => {
    const store = new SaveStore(':memory:');
    expect(store.latestMeta()).toBeNull();
    expect(store.load(skills)).toBeNull();
    store.close();
  });

  it('saves, reopens from disk, loads and resumes identically', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-sim-save-'));
    tempDirs.push(dir);
    const dbFile = path.join(dir, 'saves', 'world.sqlite');
    const sim = new WorldSimulation({ seed: 777, population: 120, worldSize: 32, skillDefs: skills });
    sim.advance(50);
    const store = new SaveStore(dbFile);
    expect(store.latestMeta()).toBeNull();
    const meta = store.save(sim, new Date('2026-12-24T00:00:00.000Z'));
    expect(meta.tick).toBe(50);
    expect(meta.seed).toBe(777);
    expect(meta.bytes).toBeGreaterThan(1000);
    expect(store.latestMeta()).toEqual(meta);
    store.close();

    const reopened = new SaveStore(dbFile);
    const loaded = reopened.load(skills);
    expect(loaded).not.toBeNull();
    expect(loaded!.meta).toEqual(meta);
    expect(loaded!.simulation.tick).toBe(50);
    expect(loaded!.simulation.getStateHash()).toBe(sim.getStateHash());
    sim.advance(26);
    loaded!.simulation.advance(26);
    expect(loaded!.simulation.tick).toBe(76);
    expect(loaded!.simulation.getStateHash()).toBe(sim.getStateHash());
    reopened.close();
  });

  it('keeps only the latest snapshot', () => {
    const store = new SaveStore(':memory:');
    const sim = new WorldSimulation({ seed: 99, population: 30, worldSize: 32, skillDefs: skills });
    sim.advance(3);
    store.save(sim);
    sim.advance(4);
    const meta2 = store.save(sim);
    expect(meta2.tick).toBe(7);
    expect(store.latestMeta()?.tick).toBe(7);
    const loaded = store.load(skills);
    expect(loaded?.simulation.tick).toBe(7);
    expect(loaded?.simulation.getStateHash()).toBe(sim.getStateHash());
    store.close();
  });
});
