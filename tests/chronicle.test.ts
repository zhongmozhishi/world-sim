import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildChronicleIndex, buildCivilizationChronicle } from '../src/core/chronicle.js';
import { WorldSimulation } from '../src/core/simulation.js';
import type { SkillDef } from '../src/core/contracts.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(population = 600, worldSize = 64, seed = 20261224): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

describe('《文明史》只读全量编年', () => {
  it('does not move the clock, mutate state, or invent a different history between calls', () => {
    const sim = makeSim();
    sim.advance(24 * 20);
    const revision = sim.revision;
    const hash = sim.getStateHash();
    const first = buildCivilizationChronicle(sim);
    const second = buildCivilizationChronicle(sim);
    expect(sim.revision).toBe(revision);
    expect(sim.tick).toBe(480);
    expect(sim.getStateHash()).toBe(hash);
    expect(second).toEqual(first);
    expect(first.revision).toBe(revision);
    expect(first.currentYear).toBe(1);
    expect(first.query).toEqual({ year: 1, volume: 'all', q: '', page: 1, pageSize: 60 });
    expect(first.summary.totalEntries).toBe(first.years.reduce((sum, y) => sum + y.total, 0));
    expect(first.summary.totalEntries).toBeGreaterThan(first.entries.length);
    expect(first.summary.currentYearEntries).toBe(first.summary.totalEntries);
    expect(first.progress.revision).toBe(revision);
    expect(new Set(first.entries.map((e) => e.id)).size).toBe(first.entries.length);
  });

  it('keeps every page in ascending tick order with stable ids and no repeats', () => {
    const sim = makeSim();
    sim.advance(24 * 20);
    const first = buildCivilizationChronicle(sim);
    expect(first.totalPages).toBeGreaterThan(1);
    const seen = new Set<string>();
    let previous = '';
    for (let page = 1; page <= first.totalPages; page += 1) {
      const part = buildCivilizationChronicle(sim, { page });
      expect(part.query.page).toBe(page);
      expect(part.total).toBe(first.total);
      for (const entry of part.entries) {
        expect(seen.has(entry.id)).toBe(false);
        seen.add(entry.id);
        const sortKey = `${entry.tick.toString().padStart(12, '0')}:${entry.id}`;
        if (previous) expect(sortKey >= previous).toBe(true);
        previous = sortKey;
        expect(entry.year).toBe(Math.floor(entry.tick / 8640) + 1);
        expect(entry.timeLabel.length).toBeGreaterThan(0);
        expect(entry.sourceLabel.length).toBeGreaterThan(0);
      }
    }
    expect(seen.size).toBe(first.total);
    const clamped = buildCivilizationChronicle(sim, { page: 99999 });
    expect(clamped.query.page).toBe(first.totalPages);
    expect(clamped.entries).toEqual(buildCivilizationChronicle(sim, { page: first.totalPages }).entries);
  });

  it('filters by volume and searches source text, title and refs with honest counts', () => {
    const sim = makeSim();
    sim.advance(24 * 20);
    const all = buildCivilizationChronicle(sim);
    const volume = all.volumes.find((v) => v.volume !== 'other' && v.count > 0);
    expect(volume).toBeDefined();
    if (!volume) return;
    const only = buildCivilizationChronicle(sim, { volume: volume.volume });
    expect(only.total).toBe(volume.count);
    expect(only.volumes).toEqual(all.volumes);
    expect(only.entries.length).toBeGreaterThan(0);
    expect(only.entries.every((e) => e.volume === volume.volume)).toBe(true);

    const exact = all.entries[0];
    expect(exact).toBeDefined();
    if (!exact) return;
    const search = buildCivilizationChronicle(sim, { q: `  ${exact.title.toUpperCase()}  ` });
    expect(search.query.q).toBe(exact.title.toUpperCase());
    expect(search.total).toBeGreaterThan(0);
    expect(search.entries.some((e) => e.id === exact.id)).toBe(true);
    const refLabel = exact.refs[0]?.label;
    if (refLabel) {
      const byRef = buildCivilizationChronicle(sim, { q: refLabel });
      expect(byRef.total).toBeGreaterThan(0);
    }
    const empty = buildCivilizationChronicle(sim, { q: 'this-string-does-not-occur-in-any-record-xyz' });
    expect(empty.total).toBe(0);
    expect(empty.totalPages).toBe(0);
    expect(empty.query.page).toBe(1);
    expect(empty.entries).toEqual([]);
  });

  it('uses the 8640-tick year boundary and lists continuous years including empty ones', () => {
    const sim = makeSim(120, 32);
    sim.tick = 8639;
    sim.revision += 1;
    const lastOfYearOne = buildCivilizationChronicle(sim);
    expect(lastOfYearOne.currentYear).toBe(1);
    expect(lastOfYearOne.query.year).toBe(1);
    expect(lastOfYearOne.years).toEqual([{ year: 1, label: '第 1 年', total: lastOfYearOne.summary.totalEntries }]);
    sim.tick = 8640;
    sim.revision += 1;
    const firstOfYearTwo = buildCivilizationChronicle(sim);
    expect(firstOfYearTwo.currentYear).toBe(2);
    expect(firstOfYearTwo.query.year).toBe(2);
    expect(firstOfYearTwo.years.map((y) => y.year)).toEqual([1, 2]);
    expect(firstOfYearTwo.years[1].label).toBe('第 2 年');
    expect(firstOfYearTwo.total).toBe(0);
    expect(firstOfYearTwo.totalPages).toBe(0);
    expect(firstOfYearTwo.query.page).toBe(1);
    expect(buildCivilizationChronicle(sim, { year: 1 }).years).toEqual(firstOfYearTwo.years);
  });

  it('turns settled histories into readable settlement records and keeps a founded entry concise', () => {
    const sim = makeSim();
    sim.advance(24 * 20);
    const actor = sim.people[0];
    if (!actor) throw new Error('expected at least one person');
    actor.history.push({ tick: sim.tick - 1, kind: 'settled', text: '在远山脚下停下脚步，留下了固定的居所。' });

    const index = buildChronicleIndex(sim);
    const settled = index.entries.find((entry) => entry.text.includes('在远山脚下停下脚步'));
    expect(settled).toBeDefined();
    expect(settled?.title).toBe('安家落户');
    expect(settled?.volume).toBe('settlement');
    expect(settled?.refs[0]).toMatchObject({ kind: 'person', id: actor.id });
    expect(index.entries.some((entry) => entry.title === 'settled')).toBe(false);

    const founded = index.entries.filter((entry) => entry.kind === 'settlement_founded');
    expect(founded.length).toBeGreaterThan(0);
    for (const entry of founded) {
      expect(entry.text.length).toBeLessThan(300);
      expect(entry.refs[0]?.kind).toBe('settlement');
    }
  });

  it('tolerates old saves that lack newer optional ledgers and never uses the rolling events window as its source', () => {
    const sim = makeSim(120, 32);
    sim.advance(48);
    const adaptation = sim.civ.adaptation as unknown as { ledger?: unknown };
    adaptation.ledger = undefined;
    const livelihood = sim.civ.livelihood as unknown as { ledger?: unknown } | undefined;
    if (livelihood) livelihood.ledger = undefined;
    const allowedKinds = new Set(['birth', 'partnership', 'death', 'pregnancy', 'wedding']);
    const index = buildChronicleIndex(sim);
    const unknownPersonKinds = index.entries.filter((e) => e.sourceLabel === '人物史册' && e.volume === 'other');
    // Initial-save histories may add other kinds; if any, they must be preserved with their original kind and text.
    for (const e of unknownPersonKinds) {
      expect(e.kind.length).toBeGreaterThan(0);
      expect(e.text.length).toBeGreaterThan(0);
      expect(allowedKinds.has(e.kind)).toBe(false);
    }
    const fresh = makeSim(120, 32);
    const before = buildCivilizationChronicle(fresh).summary.totalEntries;
    fresh.events.length = 0;
    expect(buildCivilizationChronicle(fresh).summary.totalEntries).toBe(before);
  });
});
