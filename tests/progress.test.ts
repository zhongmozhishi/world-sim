import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorldSimulation } from '../src/core/simulation.js';
import type { SkillDef } from '../src/core/contracts.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 600, worldSize = 64): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

describe('world progress projection', () => {
  it('does not invent a leading settlement or a next stage before any settlement exists', () => {
    const sim = makeSim(20261224, 60, 32);
    const o = sim.getOverview();
    expect(o.settlements).toHaveLength(0);
    expect(o.progress.leader).toBeNull();
    expect(o.progress.next).toBeNull();
    expect(o.progress.distribution.map((row) => row.stage)).toEqual(['S0', 'S1', 'S2', 'S3', 'S4']);
    expect(o.progress.distribution.every((row) => row.settlements === 0 && row.population === 0)).toBe(true);
    expect(o.progress.milestones).toEqual([]);
    expect(o.progress.recent.elapsedTicks).toBe(0);
    expect(o.progress.recent.harvests).toBe(0);
  });

  it('is a cached, read-only view that does not move the clock or state hash', () => {
    const sim = makeSim(20261224, 300, 64);
    sim.advance(72);
    const revision = sim.revision;
    const hash = sim.getStateHash();
    const a = sim.getOverview();
    const b = sim.getOverview();
    expect(a.progress).toBe(b.progress);
    expect(sim.revision).toBe(revision);
    expect(sim.getStateHash()).toBe(hash);
    expect(a.progress?.tick).toBe(72);
    expect(a.progress?.revision).toBe(revision);
  });

  it('derives the lead, distribution, milestones and recent window from recorded civic state', () => {
    const sim = makeSim();
    // 逐时天气改变了收成/债券/借贷的推进节奏：45 天时还停在 S1→S2 的 surplus 门槛。
    // 观察 180 天（之后 210、240 天仍是 S4 且 next=null），此时完整阶段与里程碑均已落账。
    sim.advance(24 * 180);
    const o = sim.getOverview();
    const p = o.progress;
    expect(p).toBeDefined();
    if (!p) return;
    const rank = { S0: 0, S1: 1, S2: 2, S3: 3, S4: 4 } as const;
    const expectedLeader = [...o.civic.settlements].sort(
      (a, b) =>
        rank[b.stage.stage] - rank[a.stage.stage] ||
        b.population - a.population ||
        a.id.localeCompare(b.id)
    )[0];
    expect(expectedLeader).toBeDefined();
    expect(p.leader?.id).toBe(expectedLeader.id);
    expect(p.leader?.stage.stage).toBe(o.civic.stage.stage);
    expect(p.leader?.name).toBe(expectedLeader.name);
    expect(p.next).toBeNull();

    const population = p.distribution.reduce((sum, row) => sum + row.population, 0);
    const settlements = p.distribution.reduce((sum, row) => sum + row.settlements, 0);
    expect(population).toBe(o.civic.summary.households >= 0 ? o.civic.settlements.reduce((sum, s) => sum + s.population, 0) : 0);
    expect(settlements).toBe(o.civic.settlements.length);
    for (const row of p.distribution) {
      const members = o.civic.settlements.filter((s) => s.stage.stage === row.stage);
      expect(row.settlements).toBe(members.length);
      expect(row.population).toBe(members.reduce((sum, s) => sum + s.population, 0));
    }

    const ledger = sim.civ.ledger;
    const firstHarvest = ledger.filter((line) => line.reason === 'harvest').reduce((min, line) => Math.min(min, line.tick), Infinity);
    const harvestMilestone = p.milestones.find((m) => m.key === 'harvest');
    expect(harvestMilestone?.tick).toBe(firstHarvest);
    expect(harvestMilestone?.timeLabel).toContain('年');
    expect(p.milestones.map((m) => m.tick)).toEqual([...p.milestones.map((m) => m.tick)].sort((a, b) => a - b));
    expect(p.milestones.some((m) => m.key === 'tithe')).toBe(true);
    expect(p.milestones.some((m) => m.key === 'authority')).toBe(true);
    expect(p.milestones.some((m) => m.key === 'default')).toBe(true);

    const windowStart = sim.tick - 168;
    const recentLedger = ledger.filter((line) => line.tick > windowStart && line.tick <= sim.tick);
    expect(p.recent.windowTicks).toBe(168);
    expect(p.recent.elapsedTicks).toBe(168);
    expect(p.recent.harvests).toBe(recentLedger.filter((line) => line.reason === 'harvest').length);
    expect(p.recent.harvestedGrain).toBe(recentLedger.filter((line) => line.reason === 'harvest').reduce((sum, line) => sum + line.amount, 0));
    expect(p.recent.titheCount).toBe(recentLedger.filter((line) => line.reason === 'tithe').length);
    expect(p.recent.rewardHours).toBe(recentLedger.filter((line) => line.reason === 'reward').reduce((sum, line) => sum + line.amount, 0));
  });

  it('names every gate still missing for the next stage without a completeness percentage', () => {
    const sim = makeSim(20261224, 600, 64);
    sim.advance(72);
    const p = sim.getOverview().progress;
    expect(p?.leader).not.toBeNull();
    if (!p) return;
    expect(p.leader?.stage.stage).toBe('S0');
    expect(p.next?.to).toBe('S1');
    expect(p.next?.gates.map((gate) => gate.key)).toEqual(['harvest']);
    expect(p.next?.gates.every((gate) => gate.met === false)).toBe(true);
    expect(p.next?.missing).toBe(1);
    expect(JSON.stringify(p)).not.toMatch(/percent|percentage|completion|完成度|还差几天/);
  });
});
