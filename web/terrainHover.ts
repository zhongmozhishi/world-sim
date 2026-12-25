import { BIOME_LABELS, CLIMATE_LABELS, type WorldData } from '../src/core/contracts.js';
import { coldLossPerHour, type ClimateFactors } from '../src/core/climate.js';

/** Human-readable readout for one terrain cell; old v0.4 worlds have no climate layers. */
export function describeTerrainAt(world: WorldData, index: number): string {
  if (index < 0 || index >= world.heights.length) return '';
  const x = (index % world.size) + 1;
  const z = Math.floor(index / world.size) + 1;
  const biome = BIOME_LABELS[world.biomes[index]] ?? '未知';
  const header = `地块 (${x}, ${z}) · ${biome}`;
  if (
    !world.elevationMeters ||
    !world.temperatureC ||
    !world.precipitationMm ||
    !world.climateZones
  ) {
    return `${header}\n旧版地形无气候数据`;
  }
  const zone = CLIMATE_LABELS[world.climateZones[index]] ?? '未知热量带';
  return `${header}\n海拔 ${world.elevationMeters[index]} 米 · 年均温 ${world.temperatureC[index].toFixed(1)}℃\n年降水 ${world.precipitationMm[index]} mm · ${zone}`;
}

/** Short badge text for the top-left of the world stage. */
export function terrainAltitudeLabel(world: WorldData | null): string {
  if (!world) return '—';
  if (!world.elevationMeters || world.elevationMeters.length === 0) return '旧版地形无气候数据';
  let max = 0;
  for (const altitude of world.elevationMeters) if (altitude > max) max = altitude;
  return `海拔 0–${max} 米`;
}

export function terrainSnowLineLabel(world: WorldData | null): string | null {
  if (!world) return null;
  if (world.snowLineMeters === null) return '无雪峰';
  if (world.snowLineMeters === undefined) return null;
  return `雪线 ${world.snowLineMeters} 米`;
}

/** Shared habitat readout for the person dossier and the viewpoint HUD. */
export function describeClimateLine(f: ClimateFactors, protection = 0): string {
  if (!f.hasClimate) return '旧版地形无气候数据';
  const t = (f.temperatureC ?? 0).toFixed(1).replace('-', '−');
  let s = `年均温 ${t}℃ · 年降水 ${Math.round(f.precipitationMm ?? 0)} mm · 口渴 ×${f.thirstMultiplier.toFixed(2)} · 耗粮 ×${f.foodMultiplier.toFixed(2)} · 植被再生 ×${f.vegetationRegenMultiplier.toFixed(2)}`;
  if (f.coldIntensity > 0) {
    s += ` · 受寒损血 ${coldLossPerHour(f.coldIntensity, protection).toFixed(3)}/时`;
    if (protection > 0) s += `（防护 ${Math.round(protection * 100)}%）`;
  }
  return s;
}
