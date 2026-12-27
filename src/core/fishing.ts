/**
 * 第 61 轮「捕鱼」：渔户（fisher）的一个行动时隙与鱼量黎明回补。
 *
 * 规则见 docs/superpowers/specs/2026-12-27-full-tools-and-encumbrance-design.md §4：
 * - 资格：活着、已定居、有户（户册里确实有本人）、自由（bondId === null）、周岁 ≥16、
 *   主业 fisher、homeCell 非 null。任一不满足返回 false，不取骰、不记账、不改状态。
 * - 选水格：在 homeCell 的 5×5（dx,dz ∈ -2..2，越界跳过）里挑 heights[idx] < waterLevel 的格。
 *   当前鱼量 = fishStock[String(idx)] ?? FISH_CAP（没捕过的水格按满额算，但不入表）。
 *   取鱼量最多；并列取距离 dx²+dz² 更小；再并列取 idx 更小。
 *   没有水格或最高鱼量 < 1 → false（不取骰、不记账）。
 * - 鱼篓：foodRoom − carryingFood <= 0 → false。鱼就是口粮，直接进 carryingFood。
 * - 检定：ACT-FISH，敏捷 DEX + F03 技艺 + 网(2)/钩(1) 对抗 DC 11。
 * - 成功：基础 1 + d6（yield 骰，1..2 条）；critical_success 再 +1；有网 +2（只用网，不叠钩），
 *   否则有钩 +1；然后受「剩余鱼量向下取整」与「剩余食物位」双重封顶。
 *   take > 0 才扣鱼量、加 carryingFood、耗工具（网/钩）、写 'fish' 账；take 被截成 0 时什么都不发。
 * - F03 经验：与采集/狩猎同口径，满 100 升 1 级（grade 上限 100）。
 *   本模块定死：成功且 take > 0 → xp += take；失败 → xp += 1（同 hunting 的失败也给 1 点）；
 *   检定成功但 take 被截成 0 → 不涨经验（没捕到就没有练习）。
 * - 账：成功且 take > 0 → kind 'fish'，note 含人名、用网/用钩/徒手与条数。
 * - 时隙：只要走到检定这一步（合法尝试），无论成败都 sim.revision++ 并返回 true。
 *   工具耗耐久（useTool）自己也会 revision++，所以带工具时一次尝试的 revision 增量可能 > 1。
 *
 * fishDawn：只看 fishStock 里已有的键（只回补捕过的水格；未捕过的不入表），
 * 每条 value = min(FISH_CAP, round((value + FISH_REGEN_PER_DAY) * 100) / 100)。
 * 只有真的改动了某个值才 sim.revision++；已封顶（12）或表为空时不动 revision。
 */
import { ATTR_DEFS } from './contracts.js';
import type { Person } from './contracts.js';
import { ageYearsAt } from './calendar.js';
import { resolveCheck } from './checks.js';
import type { WorldSimulation } from './simulation.js';
import { appendLivelihoodLedger, getOccupation } from './livelihood.js';
import { foodRoom, getTool, useTool } from './items.js';

/** 每格鱼量上限；没捕过的水格按这个数当「满额」算。 */
export const FISH_CAP = 12;

/** 每个黎明已入表水格的鱼量回补（条）；不超过 FISH_CAP。 */
export const FISH_REGEN_PER_DAY = 1;

const FISH_DC = 11;
/** 每次合法出渔失败也给 1 点 F03 经验（同狩猎的失败 +1）。 */
const FISH_XP_FAILURE = 1;

/** DEX 在 attr[24] 里的下标（表在 contracts.ts，顺序固定）。 */
const DEX_ATTR_INDEX = ATTR_DEFS.findIndex((d) => d.key === 'DEX');

/** 一次合法出渔的鱼篓剩余空间（份）。foodRoom 已保证 ≥0。 */
function foodSpace(state: WorldSimulation['civ']['livelihood'], person: Person): number {
  return foodRoom(state, person.id) - person.carryingFood;
}

/**
 * 渔户的一小时：合法尝试（无论成败）返回 true 并占用时隙；不合格 / 没水 / 没鱼 / 鱼篓满返回 false。
 * 返回 false 的所有分支都不取骰、不记账、不改状态。
 */
export function fishHour(sim: WorldSimulation, person: Person, T: number): boolean {
  if (!person.alive || person.settledTick === null || person.householdId === null || person.bondId !== null) {
    return false;
  }
  if (ageYearsAt(person.birthTick, T) < 16) return false;
  const state = sim.civ.livelihood;
  if (getOccupation(state, person.id)?.job !== 'fisher') return false;
  if (person.homeCell === null) return false;
  const household = sim.civ.households.find(
    (h) => h.id === person.householdId && h.memberIds.includes(person.id)
  );
  if (!household) return false;

  // 旧状态保险：fishStock 缺失时按空表处理（等价于所有水格都满额）。
  state.fishStock ??= {};
  const fishStock = state.fishStock;

  const size = sim.world.size;
  const home = person.homeCell;
  const cx = home % size;
  const cz = Math.floor(home / size);

  // 在 homeCell 的 5×5 里挑水格：鱼量最多 → 距离更小 → idx 更小。
  let bestCell = -1;
  let bestStock = -Infinity;
  let bestDist = Infinity;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
      const idx = nz * size + nx;
      if (!(sim.world.heights[idx] < sim.world.waterLevel)) continue;
      const stock = fishStock[String(idx)] ?? FISH_CAP;
      const dist = dx * dx + dz * dz;
      if (
        stock > bestStock ||
        (stock === bestStock && (dist < bestDist || (dist === bestDist && idx < bestCell)))
      ) {
        bestCell = idx;
        bestStock = stock;
        bestDist = dist;
      }
    }
  }
  if (bestCell < 0 || bestStock < 1) return false;

  // 鱼篓（食物位）装不下：不吃骰、不记账。
  const room = foodSpace(state, person);
  if (room <= 0) return false;

  const net = getTool(state, person.id, 'fishingNet');
  const hook = net ? undefined : getTool(state, person.id, 'fishHook');

  const res = resolveCheck(sim.rng, {
    tick: T,
    actorId: person.id,
    actionId: 'ACT-FISH',
    attribute: person.attr[DEX_ATTR_INDEX] ?? 10,
    skillGrade: person.skills.F03?.grade ?? 0,
    contextMod: net ? 2 : hook ? 1 : 0,
    dc: FISH_DC
  });

  if (res.success) {
    let take = 1 + sim.rng.die('yield', T, person.id, 'ACT-FISH', 0, 0, 'quantity', 2);
    if (res.grade === 'critical_success') take += 1;
    if (net) take += 2;
    else if (hook) take += 1;
    // 封顶：鱼量向下取整、食物位向下取整（条数只算整条；剩余食物位 < 1 时截成 0）。
    take = Math.min(take, Math.floor(bestStock), Math.floor(room));
    if (take > 0) {
      fishStock[String(bestCell)] = Math.round((bestStock - take) * 100) / 100;
      person.carryingFood += take;
      // 工具只在真捕到鱼（take > 0）时耗耐久；网优先于钩，两者都有只用网。
      if (net) useTool(sim, person.id, 'fishingNet', T);
      else if (hook) useTool(sim, person.id, 'fishHook', T);
      const gear = net ? '用渔网' : hook ? '用鱼钩' : '徒手';
      appendLivelihoodLedger(state, {
        tick: T,
        settlementId: household.settlementId,
        householdId: household.id,
        kind: 'fish',
        note: `${person.name} ${gear}捕到 ${take} 条鱼`
      });
      const skill = (person.skills.F03 ??= { grade: 0, xp: 0 });
      skill.xp += take;
      while (skill.xp >= 100 && skill.grade < 100) {
        skill.xp -= 100;
        skill.grade += 1;
      }
    }
  } else {
    // 失败也给 1 点 F03 经验（与狩猎同口径）；take 被截成 0 的成功不涨经验。
    const skill = (person.skills.F03 ??= { grade: 0, xp: 0 });
    skill.xp += FISH_XP_FAILURE;
    while (skill.xp >= 100 && skill.grade < 100) {
      skill.xp -= 100;
      skill.grade += 1;
    }
  }

  sim.revision++;
  return true;
}

/**
 * 黎明回补鱼量：只回补 fishStock 里已经入表（捕过）的水格，未捕过的不入表。
 * 每个 value = min(FISH_CAP, round((value + FISH_REGEN_PER_DAY) * 100) / 100)。
 * 只有确实有值发生变化时才 sim.revision++；已封顶 / 空表不动 revision。
 */
export function fishDawn(sim: WorldSimulation): void {
  const state = sim.civ.livelihood;
  state.fishStock ??= {};
  let changed = false;
  for (const key of Object.keys(state.fishStock)) {
    const raw = state.fishStock[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    const value = Math.min(FISH_CAP, Math.round((raw + FISH_REGEN_PER_DAY) * 100) / 100);
    if (value !== raw) {
      state.fishStock[key] = value;
      changed = true;
    }
  }
  if (changed) sim.revision++;
}
