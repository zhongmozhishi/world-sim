import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorldSimulation, SIM_VERSION } from '../src/core/simulation.js';
import type { SkillDef } from '../src/core/contracts.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 600, size = 64): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize: size, skillDefs: skills });
}

describe('WorldSimulation vertical slice', () => {
  it('exposes the 5000-person initial world budget without presetting settlements', () => {
    const sim = makeSim(20261224, 600, 64);
    const o = sim.getOverview();
    expect(o.version).toBe(SIM_VERSION);
    expect(o.tick).toBe(0);
    expect(o.stats.population).toBe(600);
    expect(o.stats.settled).toBe(0);
    expect(o.stats.settlements).toBe(0);
    expect(o.settlements).toHaveLength(0);
    expect(o.stamp).toBe('第1年 1月1日 00:00');
    expect(o.people).toHaveLength(600);
    expect(o.people.every((p) => p.state === 'wander' && p.settlementId === null)).toBe(true);
    expect(o.events).toHaveLength(0);
    expect(sim.getWorldData().size).toBe(64);
  });

  it('after three simulated days still has alive people, fixed homes and emergent settlements', () => {
    const sim = makeSim(20261224, 600, 64);
    sim.advance(72);
    const o = sim.getOverview();
    expect(o.tick).toBe(72);
    expect(o.stats.population).toBeGreaterThan(540);
    expect(o.stats.settled).toBeGreaterThan(20);
    expect(o.stats.settlements).toBeGreaterThan(0);
    expect(o.settlements.length).toBe(o.stats.settlements);
    expect(o.settlements.every((s) => s.active && s.population >= 8 && s.founderId.startsWith('P'))).toBe(true);
    expect(o.events.some((e) => e.kind === 'claim')).toBe(true);
    expect(o.events.some((e) => e.kind === 'settlement' && e.title.includes('聚落'))).toBe(true);
    const withHome = sim.people.filter((p) => p.settledTick !== null);
    expect(withHome.length).toBe(o.stats.settled);
    expect(withHome.every((p) => p.homeCell !== null && p.settledTick !== null)).toBe(true);
    expect(withHome.filter((p) => p.settlementId !== null).length).toBeGreaterThanOrEqual(8);
    expect(withHome.every((p) => p.settledTick! <= 72 && p.history.some((h) => h.kind === 'settled'))).toBe(true);
    const firstClaim = o.events.find((e) => e.kind === 'claim');
    expect(firstClaim).toBeDefined();
    expect(o.events.some((e) => e.kind === 'settlement' && (e.text.includes('观测') || e.text.includes('聚落')))).toBe(true);
  });

  it('the full 5,000-person, 256-square valley reaches its first emergent settlements by day three', () => {
    const sim = makeSim(20261224, 5000, 256);
    sim.advance(72);
    const o = sim.getOverview();
    expect(o.tick).toBe(72);
    // 第五阶段起，婴儿会因真实风险夭折；初始出生人数仍是 5,000，72 小时后不再保证一个都不少。
    expect(o.stats.population).toBeLessThanOrEqual(5000);
    expect(o.stats.population).toBeGreaterThan(4900);
    expect(o.stats.settled).toBeGreaterThan(150);
    expect(o.stats.settlements).toBeGreaterThan(0);
    expect(o.settlements.every((s) => s.active && s.population >= 8)).toBe(true);
    expect(o.events.some((e) => e.kind === 'settlement')).toBe(true);
  });

  it('full person profile keeps 24 attributes / 12 emotions and a timeline', () => {
    const sim = makeSim(20261224, 600, 64);
    sim.advance(72);
    const settled = sim.people.find((p) => p.settledTick !== null && p.settlementId !== null);
    expect(settled).toBeDefined();
    const profile = sim.getPersonDetail(settled!.id);
    expect(profile).not.toBeNull();
    expect(profile!.attributes).toHaveLength(24);
    expect(profile!.emotions).toHaveLength(12);
    expect(profile!.skills.length).toBeGreaterThan(0);
    expect(profile!.ageYears).toBeGreaterThan(0);
    expect(profile!.stateLabel).toBe('定居');
    expect(profile!.timeline.length).toBeGreaterThan(0);
    expect(profile!.topTraits).toHaveLength(4);
    expect(profile!.settlementName).toMatch(/^河湾聚落/);
    expect(profile!.home).not.toBeNull();
    expect(profile!.appearedText).toBe('第1年 1月1日 00:00');
    expect(profile!.sexLabel === '女' || profile!.sexLabel === '男').toBe(true);
    const wanderer = sim.people.find((p) => p.settledTick === null);
    if (wanderer) expect(sim.getPersonDetail(wanderer.id)!.stateLabel).toBe('迁徙采集');
    expect(sim.getPersonDetail('nonexistent')).toBeNull();
  });

  it('is deterministic across independent runs and changing seed changes the history', () => {
    const a = makeSim(314159, 200, 64);
    const b = makeSim(314159, 200, 64);
    a.advance(60);
    b.advance(60);
    expect(a.getStateHash()).toBe(b.getStateHash());
    expect(a.getOverview()).toEqual(b.getOverview());
    const c = makeSim(271828, 200, 64);
    c.advance(60);
    expect(c.getStateHash()).not.toBe(a.getStateHash());
  });

  it('JSON snapshot round-trips and continues with an identical state hash', () => {
    const a = makeSim(4242, 300, 64);
    a.advance(72);
    const hashAt72 = a.getStateHash();
    const snapshotJson = a.serialize();
    const restored = WorldSimulation.fromSnapshot(JSON.parse(snapshotJson), skills);
    expect(restored.tick).toBe(72);
    expect(restored.getStateHash()).toBe(hashAt72);
    a.advance(30);
    restored.advance(30);
    expect(restored.tick).toBe(a.tick);
    expect(restored.getStateHash()).toBe(a.getStateHash());
    expect(restored.getOverview().stats.population).toBeGreaterThan(0);
  });

  it('rejects bad step inputs and keeps cached overview consistent with revision', () => {
    const sim = makeSim(1, 20, 32);
    expect(() => sim.advance(0)).toThrow();
    expect(() => sim.advance(1.2)).toThrow();
    const before = sim.getOverview();
    sim.advance(1);
    const after = sim.getOverview();
    expect(after.tick).toBe(1);
    expect(after.revision).toBe(1);
    expect(before.revision).toBe(0);
    expect(after.revision).not.toBe(before.revision);
  });

  it('initial congenitally infertile people return detail instead of throwing on negative sinceTick', () => {
    const sim = makeSim(20261224, 600, 64);
    const person = sim.people.find((p) => p.infertility && p.infertility.sinceTick < 0);
    expect(person).toBeTruthy();
    const detail = sim.getPersonDetail(person!.id)!;
    expect(detail.lifecycle?.infertility).toMatchObject({ cause: '先天', sinceTick: person!.infertility!.sinceTick });
    expect(detail.lifecycle?.infertility?.sinceLabel).toContain('开局前约');
    expect(detail.genetics?.infertility?.sinceLabel).toBe(detail.lifecycle?.infertility?.sinceLabel);
  });
});
