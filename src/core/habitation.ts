import { ageYearsAt } from './calendar.js';
import {
  MATERIAL_IDS,
  MATERIAL_LABELS,
  hasCompletedWork
} from './adaptation.js';
import type {
  HabitationFieldView,
  HabitationFurnitureView,
  HabitationHouseView,
  HabitationResidentView,
  HabitationStats,
  HabitationView,
  Person
} from './contracts.js';
import { fieldClimate } from './climate.js';
import type { CivicField, CivicHousehold } from './civ.js';
import type { WorldSimulation } from './simulation.js';

/** 3×3 的占地：一侧、上侧、对角都会按同一顺序整体圈定，保证确定性。 */
const HOUSE_FOOTPRINT = 3;
const HOUSE_SEARCH_RADIUS = 16;

const FIELD_STATUS_ORDER: Record<CivicField['status'], number> = {
  growing: 0,
  ripe: 1,
  stubble: 2,
  untilled: 3
};

const FIELD_STATUS_LABELS: Record<CivicField['status'], string> = {
  growing: '生长中',
  ripe: '已成熟',
  stubble: '茬地',
  untilled: '待垦'
};

function cellCentered(cell: number, size: number): { x: number; z: number } {
  return { x: (cell % size) + 0.5, z: Math.floor(cell / size) + 0.5 };
}

function furnitureFor(
  sim: WorldSimulation,
  household: CivicHousehold,
  residents: Person[]
): HabitationFurnitureView[] {
  const adaptation = sim.civ.adaptation;
  const stock = adaptation.materials[household.id] ?? { fiber: 0, wood: 0, stone: 0, clay: 0 };
  const outfits = residents
    .map((p) => adaptation.outfits[p.id])
    .filter((o): o is NonNullable<typeof o> => Boolean(o));
  const furniture: HabitationFurnitureView[] = [
    {
      kind: 'bedroll',
      label: '铺位',
      count: residents.length,
      detail: `${residents.length} 人每人一席`
    },
    {
      kind: 'hearth',
      label: '火塘',
      count: 1,
      detail: '共炊共暖，无独立炉灶'
    }
  ];
  if (household.granary > 0) {
    furniture.push({
      kind: 'grainJar',
      label: '粮瓮',
      count: 1,
      detail: `家户存粮 ${household.granary} 份`
    });
  }
  const totalMaterial = MATERIAL_IDS.reduce((sum, id) => sum + stock[id], 0);
  if (totalMaterial > 0) {
    furniture.push({
      kind: 'materialRack',
      label: '物料架',
      count: 1,
      detail: MATERIAL_IDS.map((id) => `${MATERIAL_LABELS[id]} ${stock[id]}`).join(' · ')
    });
  }
  if (outfits.length > 0) {
    const average = Math.round(
      outfits.reduce((sum, outfit) => sum + outfit.condition, 0) / outfits.length
    );
    furniture.push({
      kind: 'raincoat',
      label: '蓑衣',
      count: outfits.length,
      detail: `${outfits.length} 人各有蓑衣，平均完整度 ${average}%`
    });
  }
  return furniture;
}

function relationOf(head: Person, person: Person): string {
  if (head.id === person.id) return '户主';
  const relation = head.relations.find((r) => r.otherId === person.id);
  if (!relation) return '同户';
  switch (relation.kind) {
    case 'partner':
      return '伴侣';
    case 'co-parent':
      return '共育者';
    case 'child':
      return '子女';
    case 'father':
      return '父亲';
    case 'mother':
      return '母亲';
  }
}

/**
 * 房屋是家户的确定性观测投影，不进入 Person/CivicState/快照：
 * 优先找离户主住地最近的 3×3 连续陆地，避开田格与已落位的房屋。
 */
function placeHomesteads(
  sim: WorldSimulation,
  households: CivicHousehold[],
  fieldCells: Set<number>,
  personById: ReadonlyMap<string, Person>
): Map<string, { anchorCell: number; cells: number[]; groundY: number }> {
  const { world } = sim;
  const { size, heights, waterLevel } = world;
  const occupied = new Set<number>(fieldCells);
  const placed = new Map<string, { anchorCell: number; cells: number[]; groundY: number }>();
  const isLand = (cell: number): boolean =>
    cell >= 0 && cell < heights.length && heights[cell] > waterLevel;

  const trySite = (anchorCell: number): number[] | null => {
    const anchorCol = anchorCell % size;
    const anchorRow = Math.floor(anchorCell / size);
    const half = Math.floor(HOUSE_FOOTPRINT / 2);
    const cells: number[] = [];
    for (let dz = -half; dz <= half; dz += 1) {
      for (let dx = -half; dx <= half; dx += 1) {
        const col = anchorCol + dx;
        const row = anchorRow + dz;
        if (col < 0 || col >= size || row < 0 || row >= size) return null;
        const cell = row * size + col;
        if (!isLand(cell) || occupied.has(cell)) return null;
        cells.push(cell);
      }
    }
    return cells;
  };

  for (const household of households) {
    const members = household.memberIds
      .map((id) => personById.get(id))
      .filter((p): p is Person => Boolean(p?.alive));
    if (members.length === 0) continue;
    const head = members.find((p) => p.id === household.headId) ?? members[0];
    const settlement = sim.settlements.find((s) => s.id === household.settlementId);
    const anchorCell =
      head.homeCell ??
      members.find((p) => p.homeCell !== null)?.homeCell ??
      (settlement
        ? Math.floor(settlement.z) * size + Math.floor(settlement.x)
        : null);
    if (anchorCell === null || anchorCell < 0 || anchorCell >= heights.length) continue;

    const anchorCol = anchorCell % size;
    const anchorRow = Math.floor(anchorCell / size);
    let found: { anchorCell: number; cells: number[] } | null = null;
    for (let radius = 0; radius <= HOUSE_SEARCH_RADIUS && found === null; radius += 1) {
      let best: { anchorCell: number; cells: number[]; distance: number } | null = null;
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
          const col = anchorCol + dx;
          const row = anchorRow + dz;
          if (col < 0 || col >= size || row < 0 || row >= size) continue;
          const candidateAnchor = row * size + col;
          if (!isLand(candidateAnchor)) continue;
          const cells = trySite(candidateAnchor);
          if (!cells) continue;
          const distance = dx * dx + dz * dz;
          if (best === null || distance < best.distance) {
            best = { anchorCell: candidateAnchor, cells, distance };
          }
        }
      }
      if (best !== null) {
        found = { anchorCell: best.anchorCell, cells: best.cells };
      }
    }
    if (found === null) continue;
    for (const cell of found.cells) occupied.add(cell);
    placed.set(household.id, {
      anchorCell: found.anchorCell,
      cells: found.cells,
      groundY: Math.max(...found.cells.map((cell) => heights[cell]))
    });
  }
  return placed;
}

export function buildHabitationView(sim: WorldSimulation): HabitationView {
  const { world, civ, tick, revision } = sim;
  const { size, heights } = world;
  const personById = new Map(sim.people.map((person) => [person.id, person]));
  const names = new Map(sim.people.map((person) => [person.id, person.name]));
  const settlements = new Map(sim.settlements.map((settlement) => [settlement.id, settlement]));
  const households = [...sim.civ.households]
    .filter((household) => household.memberIds.length > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  const fieldCells = new Set<number>(sim.civ.fields.map((field) => field.cell));
  const sites = placeHomesteads(sim, households, fieldCells, personById);

  const houses: HabitationHouseView[] = [];
  for (const household of households) {
    const site = sites.get(household.id);
    if (!site) continue;
    const settlement = settlements.get(household.settlementId);
    const head = personById.get(household.headId);
    const residentPeople = household.memberIds
      .map((id) => personById.get(id))
      .filter((p): p is Person => Boolean(p?.alive))
      .sort((a, b) => (a.id === household.headId ? -1 : b.id === household.headId ? 1 : a.id.localeCompare(b.id)));
    const residents = residentPeople
      .map((person): HabitationResidentView => ({
        id: person.id,
        name: person.name,
        sex: person.sex,
        sexLabel: person.sex === 'f' ? '女' : '男',
        age: Math.floor(ageYearsAt(person.birthTick, tick)),
        isHead: person.id === household.headId,
        relation: relationOf(head ?? person, person)
      }));
    const { x, z } = cellCentered(site.anchorCell, size);
    houses.push({
      id: `D${household.id.replace(/^[A-Za-z]+/, '')}`,
      householdId: household.id,
      settlementId: household.settlementId,
      settlementName: settlement?.name ?? household.settlementId,
      headId: household.headId,
      headName: names.get(household.headId) ?? household.headId,
      x,
      z,
      anchorCell: site.anchorCell,
      cells: site.cells,
      groundY: site.groundY,
      granary: household.granary,
      fieldCount: household.fieldIds.length,
      residents,
      furniture: furnitureFor(sim, household, residentPeople)
    });
  }

  const householdHeadNames = new Map(households.map((household) => [household.id, names.get(household.headId) ?? household.headId]));
  const fields: HabitationFieldView[] = [...sim.civ.fields]
    .sort((a, b) =>
      a.settlementId.localeCompare(b.settlementId) ||
      FIELD_STATUS_ORDER[a.status] - FIELD_STATUS_ORDER[b.status] ||
      a.id.localeCompare(b.id)
    )
    .map((field) => {
      const settlement = settlements.get(field.settlementId);
      const factors = fieldClimate(sim.climateAtCell(field.cell), {
        irrigated: hasCompletedWork(civ.adaptation, field.settlementId, 'canal'),
        reservoir: hasCompletedWork(civ.adaptation, field.settlementId, 'reservoir')
      });
      const { x, z } = cellCentered(field.cell, size);
      return {
        id: field.id,
        settlementId: field.settlementId,
        householdId: field.householdId,
        householdName: householdHeadNames.get(field.householdId) ?? field.householdId,
        cell: field.cell,
        status: field.status,
        statusLabel: FIELD_STATUS_LABELS[field.status],
        cropSuitability: factors.cropSuitability,
        droughtRisk: factors.droughtRisk,
        cropThermal: factors.cropThermal,
        cropMoisture: factors.cropMoisture,
        x,
        z,
        y: heights[field.cell] ?? 0
      };
    });

  const stats: HabitationStats = {
    households: sim.civ.households.filter((household) => household.memberIds.length > 0).length,
    housedHouseholds: houses.length,
    unhousedHouseholds: Math.max(0, households.length - houses.length),
    residents: houses.reduce((sum, house) => sum + house.residents.length, 0),
    fields: fields.length,
    untilled: fields.filter((field) => field.status === 'untilled').length,
    growing: fields.filter((field) => field.status === 'growing').length,
    ripe: fields.filter((field) => field.status === 'ripe').length,
    stubble: fields.filter((field) => field.status === 'stubble').length
  };
  return { tick, revision, houses, fields, stats };
}
