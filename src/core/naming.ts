import type { Person } from './contracts.js';
import { RandomSource } from './rng.js';

/**
 * Names before inherited surnames exist: everyday words used as short personal names.
 * There is deliberately no dynastic surname pool and no random literary two-character name.
 */
export const FORAGER_NAME_ROOTS = [
  '水', '石', '木', '火', '土', '禾', '豆', '鱼',
  '鸟', '犬', '牛', '竹', '谷', '叶', '山', '雨',
  '日', '月', '光', '风', '雷', '雪', '果', '麦'
] as const;

const NAME_TAG = 'NAME-V1';

/** Deterministic short name for an initial forager; no global used-name list is consulted. */
export function drawGivenName(rng: RandomSource, personId: string): string {
  const x = FORAGER_NAME_ROOTS[rng.die('name', 0, personId, NAME_TAG, 0, 0, 'root', FORAGER_NAME_ROOTS.length)];
  const form = rng.die('name', 0, personId, NAME_TAG, 1, 0, 'form', 5);
  if (form === 0) return `阿${x}`;
  if (form === 1) return `小${x}`;
  if (form === 2) return `${x}儿`;
  if (form === 3) return `${x}生`;
  const others = FORAGER_NAME_ROOTS.filter((r) => r !== x);
  const y = others[rng.die('name', 0, personId, NAME_TAG, 2, 0, 'pair', others.length)];
  return `${x}${y}`;
}

/** The personal name, without a byname such as “阿石（禾之子）”. */
export function givenNamePart(person: Pick<Person, 'name' | 'givenName'>): string {
  return person.givenName ?? person.name.split('（', 1)[0];
}
