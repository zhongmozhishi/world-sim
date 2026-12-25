import { describe, expect, it } from 'vitest';
import { BIOME_LABELS, CLIMATE_LABELS, type WorldData } from '../src/core/contracts.js';
import { generateWorld } from '../src/core/worldgen.js';
import { describeTerrainAt, terrainAltitudeLabel, terrainSnowLineLabel } from '../web/terrainHover.js';

describe('terrain hover readout', () => {
  const world = generateWorld(20261224, 128, 8);

  it('names the cell, biome, altitude, mean temperature, rainfall and climate zone', () => {
    const index = world.biomes.findIndex((b) => b === 2);
    const lines = describeTerrainAt(world, index).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain(`(${(index % world.size) + 1}, ${Math.floor(index / world.size) + 1})`);
    expect(lines[0]).toContain(BIOME_LABELS[2]);
    expect(lines[1]).toContain(`${world.elevationMeters![index]} 米`);
    expect(lines[1]).toContain(`${world.temperatureC![index].toFixed(1)}℃`);
    expect(lines[2]).toContain(`${world.precipitationMm![index]} mm`);
    expect(lines[2]).toContain(CLIMATE_LABELS[world.climateZones![index]]);
    expect(describeTerrainAt(world, -1)).toBe('');
    expect(describeTerrainAt(world, world.heights.length)).toBe('');
  });

  it('shows the snow peak readout and a real snow line', () => {
    const snow = world.biomes.findIndex((b) => b === 5);
    expect(snow).toBeGreaterThanOrEqual(0);
    expect(describeTerrainAt(world, snow).split('\n')[0]).toContain('雪峰');
    expect(terrainAltitudeLabel(world)).toMatch(/^海拔 0–\d+ 米$/);
    expect(terrainAltitudeLabel(world)).toContain(`${Math.max(...world.elevationMeters!)} 米`);
    expect(terrainSnowLineLabel(world)).toBe(`雪线 ${world.snowLineMeters} 米`);
  });

  it('degrades honestly for a world snapshot that predates climate layers', () => {
    const old: WorldData = {
      ...world,
      elevationMeters: undefined,
      temperatureC: undefined,
      precipitationMm: undefined,
      climateZones: undefined,
      snowLineMeters: undefined
    };
    expect(describeTerrainAt(old, 0)).toContain('旧版地形无气候数据');
    expect(terrainAltitudeLabel(old)).toBe('旧版地形无气候数据');
    expect(terrainAltitudeLabel(null)).toBe('—');
    expect(terrainSnowLineLabel(old)).toBeNull();
    expect(terrainSnowLineLabel({ ...world, snowLineMeters: null })).toBe('无雪峰');
  });
});
