import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { WorldSimulation } from '../src/core/simulation.js';

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  })
);
const seed = Number(args.get('seed') ?? 20261224);
const population = Number(args.get('pop') ?? 5000);
const worldSize = Number(args.get('size') ?? 512);
const chunkSize = Number(args.get('chunk') ?? 8);
const maxTicks = Number(args.get('ticks') ?? 24 * 60);
const skillDefs = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

const t0 = performance.now();
const sim = new WorldSimulation({ seed, population, worldSize, chunkSize, skillDefs });
console.log(`init ${population} people / ${worldSize}² (chunk ${chunkSize}) in ${(performance.now() - t0).toFixed(0)} ms`);

const seen: string[] = [];
let s4Tick: number | null = null;
while (sim.tick < maxTicks) {
  sim.advance(Math.min(24, maxTicks - sim.tick));
  const civic = sim.getOverview().civic;
  const stage = civic.stage.stage;
  if (seen[seen.length - 1] !== stage) {
    seen.push(stage);
    console.log(`T+${String(sim.tick).padStart(5)}  ${stage}  ${civic.stage.label}`);
  }
  if (stage === 'S4' && s4Tick === null) {
    s4Tick = sim.tick;
  }
}

const overview = sim.getOverview();
const civic = overview.civic;
const s = civic.summary;
console.log(`stages reached (daily samples): ${seen.join(' → ')}`);
console.log(`tick=${sim.tick} stage=${civic.stage.stage} label=${civic.stage.label}`);
console.log(
  `households=${s.households} fields=${s.fields} harvestedFields=${s.harvests} harvestedGrain=${s.harvestedGrain} ` +
    `loans(open/repaid/defaulted)=${s.openDebts}/${s.repaidDebts}/${s.defaultedDebts} ` +
    `activeBonds=${s.activeBonds} freedBonds=${s.freedBonds} treasury=${s.publicGranary}`
);
console.log(`evidence all met=${civic.stage.evidence.every((e) => e.met)}`);
for (const item of civic.stage.evidence) {
  console.log(`  [${item.met ? '✓' : '·'}] ${item.label}: ${item.detail}`);
}
console.log(`hash=${sim.getStateHash()}`);
console.log(`elapsedMs=${(performance.now() - t0).toFixed(0)}`);
console.log(
  `REPORT: seed ${seed} reached S4 at ${s4Tick ?? 'not reached'}; alive=${overview.stats.population}; ` +
    `deaths=${overview.stats.deaths}; coldDeaths=${overview.stats.coldDeaths}; ` +
    `droughtFailures=${s.droughtFailures}; foodCarried=${overview.stats.food}`
);
