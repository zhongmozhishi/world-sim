import type {
  AfflictionView,
  Person,
  PersonNowHousehold,
  PersonNowView,
  PersonTagView
} from './contracts.js';
import { BIOME_LABELS } from './contracts.js';
import { MATERIAL_IDS, MATERIAL_LABELS, outfitProtection } from './adaptation.js';
import { formatTick } from './calendar.js';
import { coldLossPerHour } from './climate.js';
import type { WorldSimulation } from './simulation.js';

const FIELD_STATUS_LABELS = {
  growing: '生长中',
  ripe: '已成熟',
  stubble: '茬地',
  untilled: '待垦'
} as const;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function buildPersonAfflictionViews(_person: Person): AfflictionView[] {
  return [];
}

export function buildPersonTags(_sim: WorldSimulation, _person: Person): PersonTagView[] {
  return [];
}

/**
 * Project one person's living state from fields already in memory. Read-only:
 * never advance time, write a person, materialise a stock entry or call RNG.
 */
export function buildPersonNowView(sim: WorldSimulation, person: Person): PersonNowView {
  const size = sim.world.size;
  const cx = Math.min(Math.max(Math.floor(person.x), 0), size - 1);
  const cz = Math.min(Math.max(Math.floor(person.z), 0), size - 1);
  const cell = cz * size + cx;
  const protection = outfitProtection(sim.civ.adaptation, person.id);
  const cf = sim.climateAtCell(cell);
  const coldLoss = cf.hasClimate ? coldLossPerHour(cf.coldIntensity, protection) : 0;
  const outfitEntry = sim.civ.adaptation.outfits[person.id];
  const householdRecord = person.householdId
    ? sim.civ.households.find((h) => h.id === person.householdId && h.memberIds.includes(person.id))
    : undefined;
  let household: PersonNowHousehold | null = null;
  if (householdRecord) {
    const headName = sim.people.find((q) => q.id === householdRecord.headId)?.name ?? householdRecord.headId;
    const stock = sim.civ.adaptation.materials[householdRecord.id] ?? { fiber: 0, wood: 0, stone: 0, clay: 0 };
    const fields = householdRecord.fieldIds
      .map((id) => sim.civ.fields.find((f) => f.id === id))
      .filter((f): f is NonNullable<typeof f> => Boolean(f));
    household = {
      id: householdRecord.id,
      settlementName: sim.settlements.find((s) => s.id === householdRecord.settlementId)?.name ?? null,
      headId: householdRecord.headId,
      headName,
      isHead: householdRecord.headId === person.id,
      memberCount: householdRecord.memberIds.length,
      granary: householdRecord.granary,
      materials: MATERIAL_IDS.map((id) => ({ id, label: MATERIAL_LABELS[id], amount: stock[id] ?? 0 })),
      fieldCount: fields.length,
      fields: fields.map((f) => ({
        id: f.id,
        cell: f.cell,
        statusLabel: FIELD_STATUS_LABELS[f.status],
        grainProduced: f.grainProduced
      }))
    };
  }

  let home: PersonNowView['home'] = null;
  if (person.settledTick !== null && person.homeCell !== null) {
    const hx = person.homeCell % size;
    const hz = Math.floor(person.homeCell / size);
    const wd = sim.world.waterDist[person.homeCell] ?? 9999;
    const label = wd <= 1 ? '河畔' : wd <= 5 ? '河边台地' : wd <= 20 ? '丘陵缓坡' : '高地';
    home = { x: hx, z: hz, label };
  }

  const alive = person.alive;
  return {
    tick: sim.tick,
    timeLabel: formatTick(sim.tick),
    alive,
    stateLabel: !alive ? '已故' : person.settledTick !== null ? '定居' : '迁徙采集',
    settled: person.settledTick !== null,
    cell,
    x: round1(person.x),
    z: round1(person.z),
    biome: sim.world.biomes?.[cell] === undefined ? null : BIOME_LABELS[sim.world.biomes[cell]] ?? null,
    elevationMeters: sim.world.elevationMeters?.[cell] ?? null,
    annualTemperatureC: sim.world.temperatureC?.[cell] ?? null,
    annualPrecipitationMm: sim.world.precipitationMm?.[cell] ?? null,
    climate: cf.hasClimate
      ? {
          temperatureC: cf.temperatureC,
          precipitationMm: cf.precipitationMm,
          thirstMultiplier: cf.thirstMultiplier,
          foodMultiplier: cf.foodMultiplier,
          coldIntensity: cf.coldIntensity,
          protection,
          coldLossPerHour: coldLoss
        }
      : null,
    home,
    householdId: household?.id ?? null,
    householdName: household ? `户主 ${household.headName} 的 ${household.id}` : null,
    isHead: household?.isHead ?? false,
    bondId: person.bondId,
    carryingFood: person.carryingFood,
    outfit: outfitEntry
      ? { item: outfitEntry.item, label: '蓑衣', condition: outfitEntry.condition, protection }
      : null,
    personal: {
      carryingFood: person.carryingFood,
      outfit: outfitEntry
        ? { item: outfitEntry.item, label: '蓑衣', condition: outfitEntry.condition, protection }
        : null
    },
    vitals: alive ? { satiety: round1(person.satiety), thirst: round1(person.thirst), health: round1(person.health) } : null,
    hourly: alive
      ? {
          hungerLoss: person.satiety <= 8 ? 0.42 : 0,
          thirstLoss: person.thirst <= 8 ? 0.5 : 0,
          coldLoss: cf.hasClimate ? coldLoss : 0
        }
      : { hungerLoss: 0, thirstLoss: 0, coldLoss: 0 },
    critical: {
      hungry: alive && person.satiety <= 8,
      thirsty: alive && person.thirst <= 8,
      cold: alive && cf.hasClimate && cf.coldIntensity > 0
    },
    household,
    activeAfflictions: alive ? buildPersonAfflictionViews(person).filter((a) => a.status === 'active') : [],
    tags: alive ? buildPersonTags(sim, person) : []
  };
}
