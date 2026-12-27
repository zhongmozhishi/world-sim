import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RAINCOAT_PROTECTION,
  RAINCOAT_WEAR_PER_COLD_HOUR,
  createAdaptationState,
  outfitProtection,
  wearOutfitsForColdHour
} from '../src/core/adaptation.js';
import { TICKS_PER_YEAR } from '../src/core/calendar.js';
import { climateAt, coldLossPerHour } from '../src/core/climate.js';
import type { Person, SkillDef } from '../src/core/contracts.js';
import { geneticModifiers } from '../src/core/genetics.js';
import { WorldSimulation } from '../src/core/simulation.js';

const skills: SkillDef[] = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

function makeSim(seed = 20261224, population = 10, worldSize = 24): WorldSimulation {
  return new WorldSimulation({ seed, population, worldSize, skillDefs: skills });
}

function fillClimate(sim: WorldSimulation, temperatureC: number, precipitationMm: number): void {
  sim.world.temperatureC = new Array(sim.world.heights.length).fill(temperatureC);
  sim.world.precipitationMm = new Array(sim.world.heights.length).fill(precipitationMm);
  // 这里验证的是给定静态气候下的雨衣磨损/保命规则；逐时天气另由 weather-integration 覆盖。
  sim.climateAtCell = (cell) => climateAt(sim.world, cell);
}

function putRaincoat(sim: WorldSimulation, personId: string, condition: number): void {
  sim.civ.adaptation.outfits[personId] = {
    personId,
    item: 'raincoat',
    condition,
    madeTick: 0,
    madeBy: personId
  };
}

/**
 * 只留 count 个定居成人，全图铺同一种气候（走到哪格都一样），住 0 号格。
 * 饱食/水分高，不触发进食，只吃自然恢复 +0.02/时；tick=1 让前两人都不触发 act。
 */
function onlySettledAdults(sim: WorldSimulation, temperatureC: number, count = 2): Person[] {
  fillClimate(sim, temperatureC, 800);
  const people = sim.people.filter((q) => q.alive).slice(0, count);
  if (people.length < count) throw new Error('test population has too few living people');
  sim.people = people;
  for (const p of people) {
    p.x = 0.5;
    p.z = 0.5;
    p.settledTick = 1;
    p.homeCell = 0;
    p.settlementId = null;
    p.householdId = null;
    p.bondId = null;
    p.targetCell = null;
    p.birthTick = -30 * TICKS_PER_YEAR;
    p.satiety = 100;
    p.thirst = 100;
    p.health = 100;
    p.carryingFood = 0;
  }
  sim.tick = 1;
  return people;
}

describe('raincoat protection and cold loss', () => {
  it('grants 30% protection only while a raincoat has condition left', () => {
    const state = createAdaptationState();
    expect(outfitProtection(state, 'P000001')).toBe(0);

    state.outfits.P000001 = { personId: 'P000001', item: 'raincoat', condition: 1, madeTick: 0, madeBy: 'P000001' };
    expect(outfitProtection(state, 'P000001')).toBe(0.30);

    state.outfits.P000001.condition = 0;
    expect(outfitProtection(state, 'P000001')).toBe(0);

    delete state.outfits.P000001;
    expect(outfitProtection(state, 'P000001')).toBe(0);
  });

  it('turns full protection into 0.084 cold loss per hour instead of 0.12', () => {
    expect(RAINCOAT_PROTECTION).toBe(0.30);
    expect(coldLossPerHour(1, 0)).toBeCloseTo(0.12, 10);
    expect(coldLossPerHour(1, 0.3)).toBeCloseTo(0.084, 10);
    const state = createAdaptationState();
    state.outfits.P000001 = { personId: 'P000001', item: 'raincoat', condition: 1, madeTick: 0, madeBy: 'P000001' };
    expect(coldLossPerHour(1, outfitProtection(state, 'P000001'))).toBeCloseTo(0.084, 10);
  });
});

describe('raincoat wear', () => {
  it('wears 1/8640 per cold-hour call and deletes the outfit when condition reaches zero', () => {
    const state = createAdaptationState();
    state.outfits.P000001 = { personId: 'P000001', item: 'raincoat', condition: 0.5, madeTick: 0, madeBy: 'P000001' };

    wearOutfitsForColdHour(state, 'P000001');
    expect(state.outfits.P000001.condition).toBeCloseTo(0.5 - RAINCOAT_WEAR_PER_COLD_HOUR, 12);
    expect(state.outfits.P000001.condition).toBeCloseTo(0.5 - 1 / 8640, 12);

    state.outfits.P000001.condition = RAINCOAT_WEAR_PER_COLD_HOUR;
    wearOutfitsForColdHour(state, 'P000001');
    expect(state.outfits.P000001).toBeUndefined();
    expect(outfitProtection(state, 'P000001')).toBe(0);

    // 没有衣的人调用是 no-op。
    expect(() => wearOutfitsForColdHour(state, 'P999999')).not.toThrow();
    expect(state.outfits.P999999).toBeUndefined();
  });

  it('wears in a cold hour but leaves the raincoat untouched in a warm cell', () => {
    const cold = makeSim();
    const [coldPerson] = onlySettledAdults(cold, -10, 1);
    putRaincoat(cold, coldPerson.id, 0.5);
    cold.advance(1);
    expect(cold.civ.adaptation.outfits[coldPerson.id].condition).toBeCloseTo(
      0.5 - RAINCOAT_WEAR_PER_COLD_HOUR,
      12
    );
    expect(cold.civ.adaptation.outfits[coldPerson.id].condition).toBeCloseTo(0.5 - 1 / 8640, 12);

    const warm = makeSim();
    const [warmPerson] = onlySettledAdults(warm, 26, 1);
    putRaincoat(warm, warmPerson.id, 0.5);
    warm.advance(1);
    expect(warm.civ.adaptation.outfits[warmPerson.id].condition).toBe(0.5);
    expect(outfitProtection(warm.civ.adaptation, warmPerson.id)).toBe(0.30);
  });
});

describe('raincoat survival effects in simulation', () => {
  it('makes the coated adult lose 0.036 less health per cold tick than the bare adult', () => {
    const sim = makeSim();
    const [coated, bare] = onlySettledAdults(sim, -10, 2);
    putRaincoat(sim, coated.id, 1);

    sim.advance(1);
    expect(coated.alive).toBe(true);
    expect(bare.alive).toBe(true);
    // 寒损基础 0.12 vs 0.084，再乘各自的耐寒/寒脉遗传倍率；两人都饱食>55 且水分>45，自然恢复 +0.02 相同。
    const bareMultiplier = geneticModifiers(bare.genome).coldLossMultiplier;
    const coatedMultiplier = geneticModifiers(coated.genome).coldLossMultiplier;
    expect(100 - bare.health).toBeCloseTo(0.12 * bareMultiplier - 0.02, 8);
    expect(100 - coated.health).toBeCloseTo(0.084 * coatedMultiplier - 0.02, 8);
    expect(coated.health - bare.health).toBeCloseTo(0.12 * bareMultiplier - 0.084 * coatedMultiplier, 8);
    // 受寒这一 tick 仍按穿戴时的防护结算，同时蓑衣磨损掉 1/8640。
    expect(sim.civ.adaptation.outfits[coated.id].condition).toBeCloseTo(1 - RAINCOAT_WEAR_PER_COLD_HOUR, 12);
  });

  it('still protects on the tick the raincoat wears out, then gives no protection on the next tick', () => {
    const sim = makeSim();
    const [p] = onlySettledAdults(sim, -10, 1);
    putRaincoat(sim, p.id, RAINCOAT_WEAR_PER_COLD_HOUR);

    sim.advance(1);
    // 本 tick 仍按穿戴时 30% 防护扣：0.12×0.7=0.084，再自然恢复 0.02。
    const multiplier = geneticModifiers(p.genome).coldLossMultiplier;
    expect(100 - p.health).toBeCloseTo(0.084 * multiplier - 0.02, 8);
    expect(sim.civ.adaptation.outfits[p.id]).toBeUndefined();
    expect(outfitProtection(sim.civ.adaptation, p.id)).toBe(0);

    const before = p.health;
    sim.advance(1);
    // 下一 tick 无防护：0.12，再自然恢复 0.02。
    expect(before - p.health).toBeCloseTo(0.12 * multiplier - 0.02, 8);
    expect(sim.civ.adaptation.outfits[p.id]).toBeUndefined();
    expect(p.alive).toBe(true);
  });

  it('does not wear a raincoat during warm hours over multiple ticks', () => {
    const sim = makeSim();
    const [p] = onlySettledAdults(sim, 26, 1);
    putRaincoat(sim, p.id, RAINCOAT_WEAR_PER_COLD_HOUR * 2);
    sim.advance(3);
    expect(sim.civ.adaptation.outfits[p.id].condition).toBe(RAINCOAT_WEAR_PER_COLD_HOUR * 2);
    expect(outfitProtection(sim.civ.adaptation, p.id)).toBe(0.30);
  });
});

describe('raincoat snapshot and person detail projection', () => {
  it('keeps the raincoat and its condition through a snapshot round-trip', () => {
    const sim = makeSim();
    const [p] = onlySettledAdults(sim, -10, 1);
    putRaincoat(sim, p.id, 0.6);
    sim.advance(1);
    const expected = sim.civ.adaptation.outfits[p.id].condition;
    expect(expected).toBeCloseTo(0.6 - RAINCOAT_WEAR_PER_COLD_HOUR, 12);

    const restored = WorldSimulation.fromSnapshot(JSON.parse(sim.serialize()), skills);
    expect(restored.civ.adaptation.outfits[p.id]).toMatchObject({ item: 'raincoat', condition: expected });
    expect(outfitProtection(restored.civ.adaptation, p.id)).toBe(0.30);
    const detail = restored.getPersonDetail(p.id);
    expect(detail?.outfit).toEqual({ item: 'raincoat', condition: expected, protection: 0.30 });
    expect(detail?.climate?.protection).toBe(0.30);
    expect(detail?.climate?.coldLossPerHour).toBeCloseTo(0.084 * geneticModifiers(p.genome).coldLossMultiplier, 10);
  });

  it('loads an old snapshot with no adaptation or no outfit without crashing', () => {
    for (const strip of [
      (snap: { civic: { adaptation?: { outfits?: Record<string, unknown> } } }) => {
        delete snap.civic.adaptation;
      },
      (snap: { civic: { adaptation?: { outfits?: Record<string, unknown> } } }) => {
        delete snap.civic.adaptation!.outfits;
      }
    ]) {
      const sim = makeSim();
      const [p] = onlySettledAdults(sim, -10, 1);
      putRaincoat(sim, p.id, 0.6);
      const snap = JSON.parse(sim.serialize());
      strip(snap);
      const restored = WorldSimulation.fromSnapshot(snap, skills);
      expect(restored.civ.adaptation.outfits).toEqual({});
      expect(restored.getPersonDetail(p.id)?.outfit).toBeNull();
      expect(restored.getPersonDetail(p.id)?.climate?.protection).toBe(0);
      expect(() => restored.advance(1)).not.toThrow();
      expect(restored.people[0].alive).toBe(true);
    }
  });

  it('projects no outfit as null and an equipped raincoat as {item, condition, protection}', () => {
    const sim = makeSim();
    const [p] = onlySettledAdults(sim, -10, 1);
    expect(sim.getPersonDetail(p.id)?.outfit).toBeNull();

    putRaincoat(sim, p.id, 0.75);
    const worn = sim.getPersonDetail(p.id)!;
    expect(worn.outfit).toEqual({ item: 'raincoat', condition: 0.75, protection: 0.30 });
    expect(worn.outfit!.protection).toBe(RAINCOAT_PROTECTION);
    expect(worn.climate!.protection).toBe(0.30);
    expect(worn.climate!.coldLossPerHour).toBeCloseTo(0.084 * geneticModifiers(p.genome).coldLossMultiplier, 10);

    // 档案反映当前磨损值，而不是一个固定的永久数值。
    wearOutfitsForColdHour(sim.civ.adaptation, p.id);
    expect(sim.getPersonDetail(p.id)?.outfit).toEqual({
      item: 'raincoat',
      condition: 0.75 - 1 / 8640,
      protection: 0.30
    });

    // 磨到 0 后 outfit 已删除：档案回到「无蓑衣」，防护归零。
    sim.civ.adaptation.outfits[p.id].condition = RAINCOAT_WEAR_PER_COLD_HOUR;
    wearOutfitsForColdHour(sim.civ.adaptation, p.id);
    const bare = sim.getPersonDetail(p.id)!;
    expect(bare.outfit).toBeNull();
    expect(bare.climate!.protection).toBe(0);
    expect(bare.climate!.coldLossPerHour).toBeCloseTo(0.12 * geneticModifiers(p.genome).coldLossMultiplier, 10);
  });
});
