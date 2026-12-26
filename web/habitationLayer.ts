import type { HabitationFieldView, HabitationHouseView, WorldData } from '../src/core/contracts.js';

export type FieldStatus = HabitationFieldView['status'];

/** One colour per agriculture state. Kept here so the mesh and legend cannot drift apart. */
export const HABITATION_FIELD_COLORS: Record<FieldStatus, string> = {
  untilled: '#a77b52',
  growing: '#6fbf6a',
  ripe: '#e6c75a',
  stubble: '#b09c70'
};

export const HABITATION_WALL_COLOR = '#c8a67a';
export const HABITATION_ROOF_COLORS = ['#936b4d', '#a36f57', '#7f7450', '#8f6245', '#98734e'];

export function fieldStatusColor(status: FieldStatus): string {
  return HABITATION_FIELD_COLORS[status];
}

export function houseRoofColor(house: HabitationHouseView): string {
  const numeric = Number.parseInt(house.settlementId.replace(/\D/g, ''), 10) || 0;
  return HABITATION_ROOF_COLORS[numeric % HABITATION_ROOF_COLORS.length];
}

/**
 * The terrain mesh is centred on the origin; overview and habitation x/z are
 * world coordinates in [0, size]. These helpers keep every new layer on the
 * same axis as the existing voxels and people.
 */
export function houseScenePosition(house: HabitationHouseView, world: Pick<WorldData, 'size'>): { x: number; y: number; z: number } {
  return { x: house.x - world.size / 2, y: house.groundY, z: house.z - world.size / 2 };
}

export function fieldScenePosition(field: HabitationFieldView, world: Pick<WorldData, 'size'>): { x: number; y: number; z: number } {
  return { x: field.x - world.size / 2, y: field.y, z: field.z - world.size / 2 };
}

export function describeHouseTooltip(house: HabitationHouseView): string {
  return `${house.headName}户 · ${house.residents.length} 位住户 · 3×3 房舍 · 点击看家具`;
}

export function describeFieldTooltip(field: HabitationFieldView): string {
  return `${field.id} · ${field.statusLabel} · ${field.householdName}户的田 · 宜耕 ${Math.round(field.cropSuitability * 100)}%`;
}
