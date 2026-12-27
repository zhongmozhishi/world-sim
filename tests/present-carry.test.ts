import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PersonNowView, SkillDef } from '../src/core/contracts.js';
import type { PersonalTool, ToolKind } from '../src/core/livelihood.js';
import { buildPersonNowView } from '../src/core/present.js';
import { WorldSimulation } from '../src/core/simulation.js';
import { PersonNowDossier } from '../web/PersonNowDossier.js';

const skills: SkillDef[] = JSON.parse(
  fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')
).skills;

function makeSim(): WorldSimulation {
  return new WorldSimulation({ seed: 20261224, population: 60, worldSize: 32, skillDefs: skills });
}

function tool(
  kind: ToolKind | string,
  durability: number,
  maxDurability = durability,
  id = `TL-${kind}`
): PersonalTool {
  return { id, kind: kind as ToolKind, durability, maxDurability, madeTick: 10, madeBy: 'P-maker' };
}

/** 去掉 React SSR 的注释分隔符与标签，把可见文案压成一行便于断言。 */
function plain(markup: string): string {
  return markup
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('present carry & tools projection', () => {
  it('fills tools and carry for a living person: load = food + toolWeight, basket adds capacity', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    person.carryingFood = 7;
    sim.civ.livelihood.tools[person.id] = [tool('stoneAxe', 24), tool('basket', 40)];
    const before = JSON.stringify(sim.toSnapshot());
    const now = buildPersonNowView(sim, person);
    expect(JSON.stringify(sim.toSnapshot())).toBe(before);
    expect(now.tools).toEqual([
      { kind: 'stoneAxe', label: '石斧', durability: 24, maxDurability: 24, weight: 2 },
      { kind: 'basket', label: '背篓', durability: 40, maxDurability: 40, weight: 1 }
    ]);
    expect(now.carry).toEqual({ food: 7, foodRoom: 21, toolWeight: 3, capacity: 24, load: 10 });
    expect(now.carry!.load).toBe(now.carry!.food + now.carry!.toolWeight);
  });

  it('reports an empty tool list and base capacity 18 for someone who owns no tools', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    delete sim.civ.livelihood.tools[person.id];
    person.carryingFood = 5;
    const now = buildPersonNowView(sim, person);
    expect(now.tools).toEqual([]);
    expect(now.carry).toEqual({ food: 5, foodRoom: 18, toolWeight: 0, capacity: 18, load: 5 });
  });

  it('falls back to empty tools and base capacity 18 when an old sim has no livelihood', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    person.carryingFood = 6;
    delete (sim.civ as { livelihood?: unknown }).livelihood;
    let now: PersonNowView | undefined;
    expect(() => {
      now = buildPersonNowView(sim, person);
    }).not.toThrow();
    expect(now!.tools).toEqual([]);
    expect(now!.carry).toEqual({ food: 6, foodRoom: 18, toolWeight: 0, capacity: 18, load: 6 });
  });

  it('survives an old livelihood record that has no tools table', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    person.carryingFood = 4;
    delete (sim.civ.livelihood as { tools?: unknown }).tools;
    const now = buildPersonNowView(sim, person);
    expect(now.tools).toEqual([]);
    expect(now.carry).toEqual({ food: 4, foodRoom: 18, toolWeight: 0, capacity: 18, load: 4 });
  });

  it('drops worn-out tools, tolerates unknown kinds and follows the helper weight/capacity', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    person.carryingFood = 2;
    sim.civ.livelihood.tools[person.id] = [
      tool('stoneAxe', 0, 24, 'TL-broken'),
      tool('basket', 12, 40, 'TL-basket'),
      tool('mysteryGadget', 5, 9, 'TL-unknown')
    ];
    const now = buildPersonNowView(sim, person);
    expect(now.tools).toEqual([
      { kind: 'basket', label: '背篓', durability: 12, maxDurability: 40, weight: 1 },
      { kind: 'mysteryGadget', label: 'mysteryGadget', durability: 5, maxDurability: 9, weight: 0 }
    ]);
    // 未知 kind 不进 helper 口径：只有背篓 +6 容量、自占 1 重。
    expect(now.carry).toEqual({ food: 2, foodRoom: 23, toolWeight: 1, capacity: 24, load: 3 });
  });

  it('keeps the tool and carry readings for the dead (relics view)', () => {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    person.carryingFood = 3;
    sim.civ.livelihood.tools[person.id] = [tool('stoneHoe', 18, 30)];
    person.alive = false;
    person.deathTick = 50;
    person.deathCause = '衰竭';
    const now = buildPersonNowView(sim, person);
    expect(now.alive).toBe(false);
    expect(now.vitals).toBeNull();
    expect(now.tools).toEqual([
      { kind: 'stoneHoe', label: '石锄', durability: 18, maxDurability: 30, weight: 2 }
    ]);
    expect(now.carry).toEqual({ food: 3, foodRoom: 16, toolWeight: 2, capacity: 18, load: 5 });
  });
});

describe('PersonNowDossier carry & tools rows', () => {
  function viewWith(extra: { carryingFood?: number; tools?: PersonalTool[] }): PersonNowView {
    const sim = makeSim();
    const person = sim.people.find((p) => p.alive)!;
    person.carryingFood = extra.carryingFood ?? 0;
    if (extra.tools) sim.civ.livelihood.tools[person.id] = extra.tools;
    return buildPersonNowView(sim, person);
  }

  it('renders the weight row and one summary line of tools', () => {
    const view = viewWith({ carryingFood: 7, tools: [tool('stoneAxe', 24), tool('basket', 40)] });
    const text = plain(renderToStaticMarkup(createElement(PersonNowDossier, { now: view })));
    expect(text).toContain('负重 10 / 24（工具占 3 份）');
    expect(text).toContain('还能再带 14 份');
    expect(text).toContain('石斧（24/24）· 背篓（40/40）');
    expect(text).not.toContain('undefined');
  });

  it('says 身上没有工具 when tools is an empty array', () => {
    const view = viewWith({ carryingFood: 5, tools: [] });
    const text = plain(renderToStaticMarkup(createElement(PersonNowDossier, { now: view })));
    expect(text).toContain('负重 5 / 18（工具占 0 份）');
    expect(text).toContain('还能再带 13 份');
    expect(text).toContain('身上没有工具');
  });

  it('caps 还能再带 at 0 when an old save is overloaded', () => {
    const view = viewWith({ carryingFood: 17, tools: [tool('stoneHoe', 10, 30)] });
    const text = plain(renderToStaticMarkup(createElement(PersonNowDossier, { now: view })));
    expect(text).toContain('负重 19 / 18（工具占 2 份）');
    expect(text).toContain('还能再带 0 份');
  });

  it('omits both rows for an old snapshot without carry/tools and never prints undefined', () => {
    const view = viewWith({ carryingFood: 5 });
    const { carry: _carry, tools: _tools, ...old } = view;
    const markup = renderToStaticMarkup(createElement(PersonNowDossier, { now: old }));
    const text = plain(markup);
    expect(text).toContain('干粮 5 份');
    expect(text).not.toContain('负重');
    expect(text).not.toContain('身上没有工具');
    expect(text).not.toContain('工具：');
    expect(markup).not.toContain('undefined');
  });

  it('shows each row independently when only one of carry/tools is present', () => {
    const view = viewWith({ carryingFood: 5, tools: [] });
    const carryOnly = renderToStaticMarkup(
      createElement(PersonNowDossier, { now: { ...view, tools: undefined } })
    );
    expect(plain(carryOnly)).toContain('负重 5 / 18（工具占 0 份）');
    expect(plain(carryOnly)).not.toContain('身上没有工具');

    const toolsOnly = renderToStaticMarkup(
      createElement(PersonNowDossier, { now: { ...view, carry: undefined } })
    );
    expect(plain(toolsOnly)).toContain('身上没有工具');
    expect(plain(toolsOnly)).not.toContain('负重');
  });
});
