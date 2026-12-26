import { describe, expect, it } from 'vitest';
import type { HabitationFieldView, HabitationHouseView } from '../src/core/contracts.js';
import {
  describeFieldTooltip,
  describeHouseTooltip,
  fieldScenePosition,
  fieldStatusColor,
  HABITATION_FIELD_COLORS,
  houseRoofColor,
  houseScenePosition
} from '../web/habitationLayer.js';

function house(overrides: Partial<HabitationHouseView> = {}): HabitationHouseView {
  return {
    id: 'D00001',
    householdId: 'H00001',
    settlementId: 'ST00001',
    settlementName: '河湾聚落',
    headId: 'P000001',
    headName: '阿禾',
    x: 20.5,
    z: 30.5,
    anchorCell: 100,
    cells: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    groundY: 8,
    granary: 12,
    fieldCount: 1,
    residents: [],
    furniture: [],
    ...overrides
  };
}

function field(overrides: Partial<HabitationFieldView> = {}): HabitationFieldView {
  return {
    id: 'F00001',
    settlementId: 'ST00001',
    householdId: 'H00001',
    householdName: '阿禾',
    cell: 100,
    status: 'untilled',
    statusLabel: '待垦',
    cropSuitability: 0.52,
    droughtRisk: 0.08,
    x: 10.5,
    z: 20.5,
    y: 7,
    cropThermal: 0.5,
    cropMoisture: 1,
    ...overrides
  };
}

describe('habitation map layer', () => {
  it('places a house on the terrain mesh axis and at its ground height', () => {
    expect(houseScenePosition(house(), { size: 64 })).toEqual({ x: -11.5, y: 8, z: -1.5 });
  });

  it('places a field one tile above its ground column without changing its coordinate', () => {
    expect(fieldScenePosition(field(), { size: 64 })).toEqual({ x: -21.5, y: 7, z: -11.5 });
  });

  it('has a distinct colour for every field status', () => {
    const colours = Object.keys(HABITATION_FIELD_COLORS).map((status) =>
      fieldStatusColor(status as HabitationFieldView['status'])
    );
    expect(new Set(colours).size).toBe(4);
  });

  it('gives every house in one settlement the same roof colour', () => {
    expect(houseRoofColor(house({ id: 'D00001' }))).toBe(houseRoofColor(house({ id: 'D00002' })));
    expect(houseRoofColor(house({ settlementId: 'ST00002' }))).not.toBe(
      houseRoofColor(house({ settlementId: 'ST00001' }))
    );
  });

  it('describes house residents and clickable furniture, and explains a field', () => {
    expect(describeHouseTooltip(house({ residents: [{ id: 'P1', name: '甲', sex: 'f', sexLabel: '女', age: 20, isHead: true, relation: '户主' }] }))).toBe(
      '阿禾户 · 1 位住户 · 3×3 房舍 · 点击看家具'
    );
    expect(describeFieldTooltip(field())).toBe('F00001 · 待垦 · 阿禾户的田 · 宜耕 52%');
  });
});
