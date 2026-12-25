import type { WorldData } from '../src/core/contracts.js';
import { climateAt } from '../src/core/climate.js';
import { describeClimateLine, describeTerrainAt } from './terrainHover.js';

/** 已投影的落点文字；只读，不发事件不改状态。 */
export function describeViewpointCell(world: WorldData, cell: number, protection = 0): string {
  if (!Number.isInteger(cell) || cell < 0 || cell >= world.heights.length) return '未落在陆地';
  if (world.heights[cell] < world.waterLevel) return '水域 · 无陆地生境读数';
  const base = describeTerrainAt(world, cell);
  const cf = climateAt(world, cell);
  return `${base}\n${describeClimateLine(cf, protection)}`;
}
