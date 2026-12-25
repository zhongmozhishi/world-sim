import type { WorldData } from '../src/core/contracts.js';
import { climateAt } from '../src/core/climate.js';
import { describeClimateLine, describeTerrainAt } from './terrainHover.js';

/** 世界坐标中的射线起点或方向（与 THREE.Vector3 结构兼容）。 */
export interface ViewRayVector {
  x: number;
  y: number;
  z: number;
}

/** 水面网格相对 waterLevel 的下沉量（WorldView 建水网格时使用同一常数）。 */
export const WATER_SURFACE_OFFSET = 0.82;

const RAY_EPSILON = 1e-6;

/**
 * 中心射线首个可见表面所在格；纯几何，不读相机位置，也不写任何状态。
 *
 * 陆地格是到 heights[i] 的实心柱，低洼格露出的首个表面是水面网格
 * （waterLevel - WATER_SURFACE_OFFSET）。这里按格精确步进并同时比较
 * 柱顶与侧壁，所以掠射时不会跳过窄水格、把岸后的陆地当成命中；
 * 水面前若有陆柱侧壁遮挡，也仍返回那根陆柱。
 */
export function firstSurfaceCellUnderRay(
  world: Pick<WorldData, 'size' | 'heights' | 'waterLevel'>,
  origin: ViewRayVector,
  direction: ViewRayVector
): number {
  const { size, heights, waterLevel } = world;
  const { x: ox, y: oy, z: oz } = origin;
  const { x: dx, y: dy, z: dz } = direction;
  if (size <= 0 || dy >= 0) return -1;

  const half = size / 2;
  // 先把射线夹进地图俯视方形 [-half, half)²，得到进入/离开时间。
  let enter = 0;
  let leave = Infinity;
  for (const [o, d] of [
    [ox, dx],
    [oz, dz]
  ] as const) {
    if (d === 0) {
      if (o < -half || o >= half) return -1;
      continue;
    }
    let near = (-half - o) / d;
    let far = (half - o) / d;
    if (near > far) [near, far] = [far, near];
    enter = Math.max(enter, near);
    leave = Math.min(leave, far);
  }
  if (enter >= leave) return -1;

  let t = Math.max(0, enter) + RAY_EPSILON;
  if (t >= leave) return -1;
  let ix = Math.floor(ox + dx * t + half);
  let iz = Math.floor(oz + dz * t + half);
  if (ix < 0 || iz < 0 || ix >= size || iz >= size) return -1;

  const stepX = dx >= 0 ? 1 : -1;
  const stepZ = dz >= 0 ? 1 : -1;
  for (let step = 0; step < 2 * size + 2; step += 1) {
    const index = iz * size + ix;
    const height = heights[index];
    const surfaceY = height < waterLevel ? waterLevel - WATER_SURFACE_OFFSET : height;
    // 射线降到本格可见表面（陆顶或水面）的时间；若入格时已低于它，就是撞上侧壁。
    const tAtSurface = (surfaceY - oy) / dy;
    // 离开本格俯视区的时间；tAtSurface 在此之前（含边界）才算命中本格。
    const tExitX = dx === 0 ? Infinity : ((ix + (stepX > 0 ? 1 : 0)) - half - ox) / dx;
    const tExitZ = dz === 0 ? Infinity : ((iz + (stepZ > 0 ? 1 : 0)) - half - oz) / dz;
    const tExit = Math.min(tExitX, tExitZ);
    if (tAtSurface <= tExit + RAY_EPSILON) return index;

    // 进入沿射线更近的邻格；正好穿过格角时两个轴一起前进。
    if (tExitX <= tExitZ) ix += stepX;
    if (tExitZ <= tExitX) iz += stepZ;
    if (ix < 0 || iz < 0 || ix >= size || iz >= size) return -1;
    t = tExit + RAY_EPSILON;
  }
  return -1;
}

/** 已投影的落点文字；只读，不发事件不改状态。 */
export function describeViewpointCell(world: WorldData, cell: number, protection = 0): string {
  if (!Number.isInteger(cell) || cell < 0 || cell >= world.heights.length) return '未落在陆地';
  if (world.heights[cell] < world.waterLevel) return '水域 · 无陆地生境读数';
  const base = describeTerrainAt(world, cell);
  const cf = climateAt(world, cell);
  if (!cf.hasClimate) return base;
  return `${base}\n${describeClimateLine(cf, protection)}`;
}
