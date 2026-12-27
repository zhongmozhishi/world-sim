import { afterEach, describe, expect, it } from 'vitest';
import { loadSkillCatalog, WorldApplication } from '../src/server/index.js';

const skills = loadSkillCatalog();
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

async function startApp() {
  const app = new WorldApplication({
    skills, seed: 20261224, population: 120, worldSize: 32, store: null, autoSave: false, staticDir: null
  });
  const port = await app.listen(0, '127.0.0.1');
  closers.push(async () => {
    app.server.closeAllConnections();
    await app.close();
  });
  return { app, url: `http://127.0.0.1:${port}` };
}

describe('GET /api/chronicle', () => {
  it('serves one bounded page of the complete chronicle with summary and progress', async () => {
    const { app, url } = await startApp();
    await fetch(url + '/api/step', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticks: 168 }) });
    const response = await fetch(url + '/api/chronicle');
    expect(response.status).toBe(200);
    const w = (await response.json()) as any;
    expect(w.tick).toBe(168);
    expect(w.currentYear).toBe(1);
    expect(w.query.page).toBe(1);
    expect(w.query.pageSize).toBe(60);
    expect(w.entries.length).toBeLessThanOrEqual(60);
    expect(w.summary.totalEntries).toBe(w.years.reduce((sum: number, y: { total: number }) => sum + y.total, 0));
    expect(w.summary.stats.population).toBe(w.summary.stats.population);
    expect(w.progress.revision).toBe(w.revision);
    expect(w.volumes).toHaveLength(7);
    expect(w.totalPages).toBe(Math.ceil(w.total / 60));
    expect(w.revision).toBe(app.simulation.revision);
    expect(app.simulation.tick).toBe(168);

    const filtered = (await (await fetch(url + `/api/chronicle?volume=${encodeURIComponent(w.entries[0]?.volume ?? 'life')}&q=${encodeURIComponent(' ')}&page=1`)).json()) as any;
    expect(filtered.query.volume).toBe(w.entries[0]?.volume ?? 'life');
    expect(filtered.volumes).toEqual(w.volumes);

    const far = await fetch(url + '/api/chronicle?page=999');
    expect(far.status).toBe(200);
    const farBody = (await far.json()) as any;
    if (farBody.total > 0) expect(farBody.query.page).toBe(farBody.totalPages);
    else expect(farBody.query.page).toBe(1);
  });

  it('rejects invalid query parameters with readable 400 responses', async () => {
    const { url } = await startApp();
    for (const suffix of ['year=0', 'year=99', 'year=1.5', 'volume=nope', 'page=0', 'page=-2', 'page=1.5', 'page=abc', `q=${'长'.repeat(81)}`]) {
      const response = await fetch(url + '/api/chronicle?' + suffix);
      expect(response.status, suffix).toBe(400);
      const body = (await response.json()) as any;
      expect(typeof body.error, suffix).toBe('string');
    }
    const ok = await fetch(url + '/api/chronicle?year=&volume=&q=&page=');
    expect(ok.status).toBe(200);
  });
});
