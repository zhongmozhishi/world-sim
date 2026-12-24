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
const days = Number(args.get('days') ?? 7);
const size = Number(args.get('size') ?? 256);
const population = Number(args.get('pop') ?? 5000);
const skills = JSON.parse(fs.readFileSync(path.resolve('data/knowledge/skills.json'), 'utf8')).skills;

const t0 = performance.now();
const sim = new WorldSimulation({ seed, population, worldSize: size, skillDefs: skills });
console.log(`init ${population} people / ${size}²: ${(performance.now() - t0).toFixed(0)} ms`);
for (let d = 1; d <= days; d++) {
  const a = performance.now();
  sim.advance(24);
  const o = sim.getOverview();
  const alive = sim.people.filter((p) => p.alive);
  const avgThirst = alive.reduce((s, p) => s + p.thirst, 0) / Math.max(1, alive.length);
  const avgSatiety = alive.reduce((s, p) => s + p.satiety, 0) / Math.max(1, alive.length);
  const causes = new Map<string, number>();
  for (const p of sim.people) if (!p.alive) causes.set(p.deathCause ?? '?', (causes.get(p.deathCause ?? '?') ?? 0) + 1);
  console.log(
    `day ${String(d).padStart(3)} | ${(performance.now() - a).toFixed(0).padStart(5)} ms | alive ${o.stats.population} | settled ${o.stats.settled} | settlements ${o.stats.settlements} | deaths ${o.stats.deaths} | thirst ${avgThirst.toFixed(1)} | satiety ${avgSatiety.toFixed(1)} | causes ${[...causes].map(([k, v]) => `${k}:${v}`).join(',')}`
  );
  if (d === 1) console.log('settlement check at T=' + sim.tick);
}
const o = sim.getOverview();
console.log('settlements:', o.settlements.map((s) => `${s.id}:${s.population}`).join(', ') || '(none)');
console.log('hash', sim.getStateHash());
