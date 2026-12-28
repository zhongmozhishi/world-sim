import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { climateAt } from '../src/core/climate.js';
import { SaveStore } from '../src/server/archive.js';
import { loadSkillCatalog, WorldApplication } from '../src/server/index.js';

const skills = loadSkillCatalog();
const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

async function startApp(
  extra: {
    autoSave?: boolean;
    store?: SaveStore | null;
    staticDir?: string | null;
    seed?: number;
    population?: number;
    worldSize?: number;
    controlToken?: string | null;
    instanceId?: string | null;
    onShutdown?: (() => void) | null;
  } = {}
) {
  const store = extra.store === undefined ? new SaveStore(':memory:') : extra.store;
  const app = new WorldApplication({
    skills,
    seed: extra.seed ?? 20261224,
    population: extra.population ?? 120,
    worldSize: extra.worldSize ?? 32,
    store,
    autoSave: extra.autoSave ?? true,
    staticDir: extra.staticDir ?? null,
    controlToken: extra.controlToken ?? null,
    instanceId: extra.instanceId ?? null,
    onShutdown: extra.onShutdown ?? null
  });
  const port = await app.listen(0, '127.0.0.1');
  closers.push(async () => {
    app.server.closeAllConnections();
    await app.close();
  });
  return { app, url: `http://127.0.0.1:${port}` };
}

describe('HTTP API', () => {
  it('serves health, state, world and full person profiles', async () => {
    const { url, app } = await startApp();
    const health = (await (await fetch(url + '/api/health')).json()) as any;
    expect(health.ok).toBe(true);
    expect(health.tick).toBe(0);
    expect(health.population).toBe(120);
    const state = (await (await fetch(url + '/api/state')).json()) as any;
    expect(state.tick).toBe(0);
    expect(state.stats.population).toBe(120);
    expect(state.people).toHaveLength(120);
    expect(state.people[0].state).toBe('wander');
    const world = (await (await fetch(url + '/api/world')).json()) as any;
    expect(world.size).toBe(32);
    expect(world.heights).toHaveLength(1024);
    expect(world.forageCap).toHaveLength(1024);
    expect(world.forageStock).toBeUndefined();
    expect(world.basins.length).toBeGreaterThanOrEqual(3);
    expect(world.basins.every((b: any) => Number.isInteger(b.outletCell))).toBe(true);
    expect(world.elevationMeters).toHaveLength(1024);
    expect(world.temperatureC).toHaveLength(1024);
    expect(world.precipitationMm).toHaveLength(1024);
    expect(world.climateZones).toHaveLength(1024);
    expect(world.snowLineMeters === null || Number.isInteger(world.snowLineMeters)).toBe(true);
    const person = (await (await fetch(url + '/api/person/P000001')).json()) as any;
    expect(person.id).toBe('P000001');
    expect(person.attributes).toHaveLength(24);
    expect(person.emotions).toHaveLength(12);
    expect(person.timeline.length).toBeGreaterThanOrEqual(1);
    const badId = await fetch(url + '/api/person/not-a-person');
    expect(badId.status).toBe(400);
    const nobody = await fetch(url + '/api/person/P999999');
    expect(nobody.status).toBe(404);
    const unknown = await fetch(url + '/api/nope');
    expect(unknown.status).toBe(404);
    expect(app.simulation.tick).toBe(0);
  });

  it('accepts a shutdown request only with the launcher token and reports the instance id', async () => {
    let shutdownCalls = 0;
    const { url } = await startApp({
      controlToken: 'classroom-test-token',
      instanceId: 'launcher-test-1',
      onShutdown: () => {
        shutdownCalls += 1;
      }
    });
    const health = (await (await fetch(url + '/api/health')).json()) as any;
    expect(health.instanceId).toBe('launcher-test-1');

    const anonymous = await fetch(url + '/api/shutdown', { method: 'POST' });
    expect(anonymous.status).toBe(403);
    const wrong = await fetch(url + '/api/shutdown', {
      method: 'POST',
      headers: { 'x-world-sim-token': 'classroom-wrong-token' }
    });
    expect(wrong.status).toBe(403);
    expect(shutdownCalls).toBe(0);

    const accepted = await fetch(url + '/api/shutdown', {
      method: 'POST',
      headers: { 'x-world-sim-token': 'classroom-test-token' }
    });
    expect(accepted.status).toBe(200);
    expect(((await accepted.json()) as any).ok).toBe(true);
    for (let i = 0; i < 20 && shutdownCalls === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(shutdownCalls).toBe(1);
  });

  it('steps one hour, one day and one week; validates ticks; autosaves at midnight', async () => {
    const { url, app } = await startApp();
    const one = (await (await fetch(url + '/api/step', { method: 'POST', body: '{}' })).json()) as any;
    expect(one.ok).toBe(true);
    expect(one.advanced).toBe(1);
    expect(one.state.tick).toBe(1);
    expect(typeof one.elapsedMs).toBe('number');
    expect(one.saved).toBeNull();
    const oneDay = (await (
      await fetch(url + '/api/step', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticks: 23 })
      })
    ).json()) as any;
    expect(oneDay.state.tick).toBe(24);
    expect(oneDay.saved.tick).toBe(24);
    expect(app.store?.latestMeta()?.tick).toBe(24);
    const oneWeek = (await (
      await fetch(url + '/api/step', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticks: 168 })
      })
    ).json()) as any;
    expect(oneWeek.state.tick).toBe(192);
    expect(oneWeek.state.stats.population).toBeGreaterThan(0);
    for (const bad of [0, -3, 1.5, 169, '24']) {
      const res = await fetch(url + '/api/step', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticks: bad })
      });
      expect(res.status).toBe(400);
    }
    const invalidJson = await fetch(url + '/api/step', { method: 'POST', body: '{oops' });
    expect(invalidJson.status).toBe(400);
    expect(app.simulation.tick).toBe(192);
  });

  it('can compute a 30-day span in chunks and write the save only after the last chunk', async () => {
    const { url, app } = await startApp({ population: 60, worldSize: 32 });
    const post = (body: unknown) =>
      fetch(url + '/api/step', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
    expect(app.store?.latestMeta() ?? null).toBeNull();

    const invalid = await post({ ticks: 1, autosave: 'no' });
    expect(invalid.status).toBe(400);
    expect(app.simulation.tick).toBe(0);
    expect(app.store?.latestMeta() ?? null).toBeNull();

    const plan = [168, 168, 168, 168, 48];
    for (const [index, ticks] of plan.entries()) {
      const last = index === plan.length - 1;
      const res = await post(last ? { ticks } : { ticks, autosave: false });
      expect(res.status).toBe(200);
      const body = (await res.json()) as any;
      expect(body.ok).toBe(true);
      expect(body.advanced).toBe(ticks);
      expect(body.state.tick).toBe(plan.slice(0, index + 1).reduce((a, b) => a + b, 0));
      if (last) {
        expect(body.saved.tick).toBe(720);
        expect(app.store?.latestMeta()?.tick).toBe(720);
      } else {
        expect(body.saved).toBeNull();
        expect(app.store?.latestMeta() ?? null).toBeNull();
      }
    }
    expect(app.simulation.tick).toBe(720);
    expect(app.store?.latestMeta()?.tick).toBe(720);
  });

  it('saves manually, resets with a seed, and rejects unsupported methods', async () => {
    const { url, app } = await startApp();
    await fetch(url + '/api/step', { method: 'POST', body: '{"ticks":3}' });
    const saved = (await (await fetch(url + '/api/save', { method: 'POST' })).json()) as any;
    expect(saved.ok).toBe(true);
    expect(saved.saved.tick).toBe(3);
    expect(saved.saved.bytes).toBeGreaterThan(1000);
    const reset = (await (
      await fetch(url + '/api/reset', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ seed: 42 })
      })
    ).json()) as any;
    expect(reset.ok).toBe(true);
    expect(reset.state.seed).toBe(42);
    expect(reset.state.tick).toBe(0);
    expect(reset.state.stats.population).toBe(120);
    expect(app.store?.latestMeta()?.tick).toBe(0);
    const parsed = app.store?.load(skills);
    expect(parsed?.simulation.seed).toBe(42);
    const badReset = await fetch(url + '/api/reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ seed: 'abc' })
    });
    expect(badReset.status).toBe(400);
    const wrongMethod = await fetch(url + '/api/state', { method: 'POST', body: '{}' });
    expect(wrongMethod.status).toBe(404);
  });

  it('serves built frontend files in production mode and blocks path traversal', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-sim-web-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>world</title>');
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log(1)');
    closers.push(async () => fs.rmSync(dir, { recursive: true, force: true }));
    const { url } = await startApp({ staticDir: dir, store: null });
    const root = await fetch(url + '/');
    expect(root.status).toBe(200);
    expect(root.headers.get('content-type')).toContain('text/html');
    expect(await root.text()).toContain('<title>world</title>');
    const js = await fetch(url + '/assets/app.js');
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toContain('text/javascript');
    const missing = await fetch(url + '/assets/nope.js');
    expect(missing.status).toBe(404);
    const traversal = await fetch(url + '/..%2f..%2fpackage.json');
    expect([400, 404]).toContain(traversal.status);
    const noPersistence = await fetch(url + '/api/save', { method: 'POST', body: '{}' });
    expect(noPersistence.status).toBe(409);
  });

  it('serves read-only civilization overviews and settlement ledgers with validation', async () => {
    const { url, app } = await startApp({ store: null, population: 600, worldSize: 64 });
    // 这条旧用例固定的是静态年均气候下 tick 72 的早期 S0 账本形状；
    // 逐时天气改变开田与收成时点，其行为由 weather-integration.test 与 /api/weather 用例覆盖。
    app.simulation.climateAtCell = (cell) => climateAt(app.simulation.world, cell);
    const stepped = (await (
      await fetch(url + '/api/step', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticks: 72 })
      })
    ).json()) as any;
    expect(stepped.state.civic.summary.households).toBeGreaterThan(0);
    expect(stepped.state.civic.summary.fields).toBeGreaterThan(0);
    expect(stepped.state.civic.stage.stage).toBe('S0');
    const civicResponse = await fetch(url + '/api/civic');
    expect(civicResponse.status).toBe(200);
    const civic = (await civicResponse.json()) as any;
    expect(civic.settlements.length).toBeGreaterThan(0);
    expect(civic.stage.label).toBe('游居采集');
    expect(civic.stage.evidence).toHaveLength(8);
    expect(civic.stage.evidence.find((row: any) => row.key === 'field').met).toBe(true);
    expect(civic.stage.evidence.find((row: any) => row.key === 'harvest').met).toBe(false);
    const sid = civic.settlements[0].id as string;
    const detailResponse = await fetch(url + '/api/civic/' + sid);
    expect(detailResponse.status).toBe(200);
    const detail = (await detailResponse.json()) as any;
    expect(detail.id).toBe(sid);
    expect(detail.households.length).toBeGreaterThan(0);
    expect(detail.households[0].members).toBeGreaterThan(0);
    expect(detail.debts).toEqual([]);
    expect(detail.bonds).toEqual([]);
    expect(detail.recentLedger).toEqual([]);
    expect(detail.stage.evidence).toHaveLength(8);
    const progressBefore = app.simulation.revision;
    const progressResponse = await fetch(url + '/api/progress');
    expect(progressResponse.status).toBe(200);
    const progress = (await progressResponse.json()) as any;
    expect(progress.tick).toBe(72);
    const rank: Record<string, number> = { S0: 0, S1: 1, S2: 2, S3: 3, S4: 4 };
    const expectedLeader = [...civic.settlements].sort(
      (a: any, b: any) =>
        rank[b.stage.stage] - rank[a.stage.stage] ||
        b.population - a.population ||
        a.id.localeCompare(b.id)
    )[0];
    expect(progress.leader.id).toBe(expectedLeader.id);
    expect(progress.next.to).toBe('S1');
    expect(progress.next.gates).toHaveLength(1);
    expect(progress.distribution.reduce((sum: number, row: any) => sum + row.settlements, 0)).toBe(civic.settlements.length);
    expect(app.simulation.revision).toBe(progressBefore);
    expect(app.simulation.tick).toBe(72);
    expect((await fetch(url + '/api/progress', { method: 'POST', body: '{}' })).status).toBe(404);
    const habitationResponse = await fetch(url + '/api/habitation');
    expect(habitationResponse.status).toBe(200);
    const habitation = (await habitationResponse.json()) as any;
    expect(habitation.tick).toBe(72);
    expect(habitation.houses.length).toBeGreaterThan(0);
    expect(habitation.fields.length).toBeGreaterThan(0);
    expect(habitation.stats.households).toBeGreaterThanOrEqual(habitation.houses.length);
    expect(habitation.stats.housedHouseholds).toBe(habitation.houses.length);
    expect(habitation.stats.unhousedHouseholds).toBe(
      habitation.stats.households - habitation.stats.housedHouseholds
    );
    expect(habitation.stats.residents).toBe(
      habitation.houses.reduce((sum: number, house: any) => sum + house.residents.length, 0)
    );
    expect(habitation.stats.fields).toBe(habitation.fields.length);
    expect(
      habitation.stats.untilled + habitation.stats.growing + habitation.stats.ripe + habitation.stats.stubble
    ).toBe(habitation.fields.length);
    expect(
      habitation.houses.every((house: any) =>
        house.cells.length > 0 && house.cells.length <= 9 && house.residents.length > 0
      )
    ).toBe(true);
    expect(app.simulation.revision).toBe(progressBefore);
    expect(app.simulation.tick).toBe(72);
    expect((await fetch(url + '/api/habitation', { method: 'POST', body: '{}' })).status).toBe(404);
    const bad = await fetch(url + '/api/civic/not-a-settlement');
    expect(bad.status).toBe(400);
    const nobody = await fetch(url + '/api/civic/ST9999');
    expect(nobody.status).toBe(404);
    const unsupported = await fetch(url + '/api/civic', { method: 'POST', body: '{}' });
    expect(unsupported.status).toBe(404);
    expect(app.simulation.tick).toBe(72);
    expect(app.simulation.getOverview().civic.summary.households).toBe(civic.summary.households);
  });

  it('serves the full hourly weather field read-only without stepping or writing saves', async () => {
    const { url, app } = await startApp({ population: 60, worldSize: 32 });
    const stepResponse = await fetch(url + '/api/step', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticks: 6 })
    });
    expect(stepResponse.status).toBe(200);
    const tickBefore = app.simulation.tick;
    const revisionBefore = app.simulation.revision;
    const metaBefore = app.store?.latestMeta() ?? null;
    expect(tickBefore).toBe(6);
    expect(metaBefore).toBeNull();

    const weatherResponse = await fetch(url + '/api/weather');
    expect(weatherResponse.status).toBe(200);
    expect(weatherResponse.headers.get('content-type')).toContain('application/json');
    const weather = (await weatherResponse.json()) as any;
    expect(weather.tick).toBe(tickBefore);
    expect(Number.isInteger(weather.cols)).toBe(true);
    expect(Number.isInteger(weather.rows)).toBe(true);
    expect(weather.cols).toBe(8);
    expect(weather.rows).toBe(8);
    const cells = weather.cols * weather.rows;
    expect(cells).toBeGreaterThan(0);
    for (const field of ['temperatureC', 'humidity', 'cloud', 'precipMmH', 'windU', 'windV', 'rainMemoryMm']) {
      expect(Array.isArray(weather[field])).toBe(true);
      expect(weather[field]).toHaveLength(cells);
      expect(weather[field].every((value: unknown) => typeof value === 'number' && Number.isFinite(value))).toBe(true);
    }

    const state1 = (await (await fetch(url + '/api/state')).json()) as any;
    const state2 = (await (await fetch(url + '/api/state')).json()) as any;
    expect(state1.tick).toBe(tickBefore);
    expect(state1.revision).toBe(revisionBefore);
    expect(state2.tick).toBe(tickBefore);
    expect(state2.revision).toBe(revisionBefore);
    expect(typeof state1.weather.meanTemperatureC).toBe('number');
    expect(Number.isFinite(state1.weather.meanTemperatureC)).toBe(true);
    expect(state1.weather.tick).toBe(tickBefore);
    expect(state1.weather.cols).toBe(weather.cols);
    expect(state1.weather.rows).toBe(weather.rows);

    expect(app.simulation.tick).toBe(tickBefore);
    expect(app.simulation.revision).toBe(revisionBefore);
    expect(app.store?.latestMeta() ?? null).toEqual(metaBefore);

    const post = await fetch(url + '/api/weather', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    });
    expect(post.status).not.toBe(200);
    expect(post.status).toBe(404);
    expect(app.simulation.tick).toBe(tickBefore);
    expect(app.simulation.revision).toBe(revisionBefore);
    expect(app.store?.latestMeta() ?? null).toEqual(metaBefore);
  });
});
