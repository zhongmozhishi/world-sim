import { describe, expect, it } from 'vitest';
import { attributeModifier, resolveCheck, skillBonus } from '../src/core/checks.js';
import { RandomSource } from '../src/core/rng.js';

function findNatural(rng: RandomSource, want: (n: number) => boolean): { tick: number; natural: number } {
  for (let tick = 0; tick < 5000; tick++) {
    const natural = rng.d20('resolve', tick, 'A', 'ACT', 0, 0, 'outcome');
    if (want(natural)) return { tick, natural };
  }
  throw new Error('no matching natural d20 found');
}

describe('CheckResolver', () => {
  it('computes attribute and skill modifiers with integer flooring', () => {
    expect(attributeModifier(10)).toBe(0);
    expect(attributeModifier(11)).toBe(0);
    expect(attributeModifier(12)).toBe(1);
    expect(attributeModifier(3)).toBe(-4);
    expect(attributeModifier(18)).toBe(4);
    expect(() => attributeModifier(19)).toThrow();
    expect(skillBonus(0)).toBe(0);
    expect(skillBonus(9)).toBe(0);
    expect(skillBonus(10)).toBe(1);
    expect(() => skillBonus(-1)).toThrow();
  });

  it('uses total−DC thresholds for success grades', () => {
    const rng = new RandomSource(17);
    const { tick, natural } = findNatural(rng, (n) => n >= 3 && n <= 16);
    const base = { tick, actorId: 'A', actionId: 'ACT', attribute: 10, skillGrade: 0 };
    const success = resolveCheck(rng, { ...base, dc: natural });
    expect(success.grade).toBe('success');
    expect(success.success).toBe(true);
    expect(success.margin).toBe(0);
    expect(resolveCheck(rng, { ...base, dc: natural - 5 }).grade).toBe('critical_success');
    expect(resolveCheck(rng, { ...base, dc: natural - 4 }).grade).toBe('success');
    expect(resolveCheck(rng, { ...base, dc: natural + 1 }).grade).toBe('failure');
    expect(resolveCheck(rng, { ...base, dc: natural + 5 }).grade).toBe('failure');
    expect(resolveCheck(rng, { ...base, dc: natural + 6 }).grade).toBe('critical_failure');
    expect(resolveCheck(rng, { ...base, dc: natural, attribute: 18, skillGrade: 30 }).total).toBe(natural + 4 + 3);
    expect(resolveCheck(rng, { ...base, dc: natural, statusMod: 1, contextMod: -2 }).total).toBe(natural - 1);
  });

  it('natural 20 and natural 1 always win or lose', () => {
    const rng = new RandomSource(5);
    const twenty = findNatural(rng, (n) => n === 20);
    const one = findNatural(rng, (n) => n === 1);
    const common = { actorId: 'A', actionId: 'ACT', attribute: 3, skillGrade: 0 };
    const win = resolveCheck(rng, { ...common, tick: twenty.tick, dc: 999 });
    expect(win.grade).toBe('critical_success');
    expect(win.success).toBe(true);
    const lose = resolveCheck(rng, { ...common, tick: one.tick, dc: -999, attribute: 18, skillGrade: 100 });
    expect(lose.grade).toBe('critical_failure');
    expect(lose.success).toBe(false);
  });

  it('advantage/disadvantage take high/low of two R attempts and report both', () => {
    const rng = new RandomSource(9);
    const tick = 12;
    const p0 = rng.d20('resolve', tick, 'A', 'ACT', 0, 0, 'outcome');
    const p1 = rng.d20('resolve', tick, 'A', 'ACT', 0, 1, 'outcome');
    const req = { tick, actorId: 'A', actionId: 'ACT', attribute: 10, skillGrade: 0, dc: 10 };
    const adv = resolveCheck(rng, { ...req, mode: 'advantage' });
    expect(adv.d20s).toEqual([p0, p1]);
    expect(adv.natural).toBe(Math.max(p0, p1));
    const dis = resolveCheck(rng, { ...req, mode: 'disadvantage' });
    expect(dis.d20s).toEqual([p0, p1]);
    expect(dis.natural).toBe(Math.min(p0, p1));
  });

  it('validates its inputs', () => {
    const rng = new RandomSource(3);
    const req = { tick: 0, actorId: 'A', actionId: 'ACT', attribute: 10, skillGrade: 0, dc: 10 };
    expect(() => resolveCheck(rng, { ...req, attribute: 2 })).toThrow();
    expect(() => resolveCheck(rng, { ...req, tick: -1 })).toThrow();
    expect(() => resolveCheck(rng, { ...req, dc: 1.5 })).toThrow();
  });
});
