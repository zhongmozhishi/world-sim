import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ageYearsAt } from '../src/core/calendar.js';
import type { SkillDef } from '../src/core/contracts.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(
  fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')
).skills;

function makeSim(): WorldSimulation {
  return new WorldSimulation({ seed: 20261224, population: 600, worldSize: 64, skillDefs: skills });
}

function homeDistance(p: { x: number; z: number; homeCell: number | null }, size: number): number {
  if (p.homeCell === null) return Infinity;
  const hx = (p.homeCell % size) + 0.5;
  const hz = Math.floor(p.homeCell / size) + 0.5;
  return Math.hypot(p.x - hx, p.z - hz);
}

describe('settled people keep a daily round', () => {
  it('walks from home to the nearest field at dawn and comes home by night', () => {
    const sim = makeSim();
    // 逐时天气把开田推迟到适宜季节；120 天（tick 2880）时田亩与住户已稳定，
    // 这是午夜，便于沿用下面 06:00 出发、白天在田、夜间回家的同一组断言。
    const T = 24 * 120;
    sim.advance(T);
    const households = new Map(sim.civ.households.map((h) => [h.id, h]));
    const fields = new Map(sim.civ.fields.map((f) => [f.id, f]));

    const candidates = sim.people
      .filter(
        (p) =>
          p.alive &&
          p.settledTick !== null &&
          p.homeCell !== null &&
          p.householdId !== null &&
          ageYearsAt(p.birthTick, T) >= 14
      )
      .map((p) => {
        const h = households.get(p.householdId!);
        const hx = (p.homeCell! % 64) + 0.5;
        const hz = Math.floor(p.homeCell! / 64) + 0.5;
        let best: { cell: number; distance: number } | null = null;
        for (const id of h?.fieldIds ?? []) {
          const field = fields.get(id);
          if (!field) continue;
          const distance = Math.hypot((field.cell % 64) + 0.5 - hx, Math.floor(field.cell / 64) + 0.5 - hz);
          if (!best || distance < best.distance || (distance === best.distance && field.cell < best.cell)) {
            best = { cell: field.cell, distance };
          }
        }
        return { p, field: best };
      })
      .filter(
        (c): c is { p: (typeof sim.people)[number]; field: { cell: number; distance: number } } =>
          c.field !== null && c.field.distance > 1 && c.field.distance <= 4.8
      );

    expect(candidates.length).toBeGreaterThan(0);
    // 第 120 天午夜，部分住在离田较远（>5 步返程）的住户还在最后一两步回家路上；
    // 从已经回到家的候选里取第一个，才能从「午夜仍在家」这一刻开始验证完整日间往返。
    const homeAtMidnight = candidates.find((c) => homeDistance(c.p, 64) < 0.06);
    expect(homeAtMidnight).toBeDefined();
    const { p, field } = homeAtMidnight!;
    expect(homeDistance(p, 64)).toBeLessThan(0.06);

    // Midnight to 06:00: still home. 06:00–07:00: one walking step, not a teleport.
    sim.advance(6);
    expect(homeDistance(p, 64)).toBeLessThan(0.06);
    sim.advance(1);
    expect(homeDistance(p, 64)).toBeGreaterThan(0.5);
    expect(homeDistance(p, 64)).toBeLessThanOrEqual(0.72 + 0.02);

    // Daytime: both legs of the commute pass through the working field.
    sim.advance(6);
    expect(p.x).toBeCloseTo((field.cell % 64) + 0.5, 6);
    expect(p.z).toBeCloseTo(Math.floor(field.cell / 64) + 0.5, 6);

    // Dusk and the way home: arriving by 06:00 must leave nobody stranded at the field.
    sim.advance(16);
    expect(p.alive).toBe(true);
    expect(homeDistance(p, 64)).toBeLessThan(0.06);
  });

  it('gives settled people without a field a nearby daytime outing', () => {
    const sim = makeSim();
    const T = 24 * 120;
    sim.advance(T);
    const households = new Map(sim.civ.households.map((h) => [h.id, h]));
    const withoutField = sim.people.filter(
      (p) =>
        p.alive &&
        p.settledTick !== null &&
        p.homeCell !== null &&
        ageYearsAt(p.birthTick, T) >= 14 &&
        !(p.householdId !== null && households.get(p.householdId)?.fieldIds.length)
    );
    expect(withoutField.length).toBeGreaterThan(0);

    sim.advance(13);
    const out = withoutField.filter((p) => p.alive && homeDistance(p, 64) > 0.3);
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((p) => homeDistance(p, 64) <= 4.3)).toBe(true);
  });
});
