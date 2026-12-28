import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomInt, timingSafeEqual } from 'node:crypto';
import type { CivilizationChronicleQuery, SkillDef } from '../core/contracts.js';
import { buildCivilizationChronicle, CHRONICLE_VOLUMES } from '../core/chronicle.js';
import { TICKS_PER_YEAR } from '../core/calendar.js';
import { WorldSimulation } from '../core/simulation.js';
import { normalizeSeed } from '../core/worldgen.js';
import { SaveStore, type SaveMeta } from './archive.js';

export interface AppOptions {
  skills: SkillDef[];
  seed?: number;
  population?: number;
  worldSize?: number;
  store?: SaveStore | null;
  autoSave?: boolean;
  staticDir?: string | null;
  /** tests can force a fresh world even when a save exists */
  loadSaved?: boolean;
  /** classroom launcher: the only caller allowed to shut this instance down */
  controlToken?: string | null;
  /** opaque per-launch identity, echoed by /api/health */
  instanceId?: string | null;
  onShutdown?: (() => void) | null;
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store'
  });
  res.end(body);
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 1024 * 1024) throw new HttpError(413, 'request body too large');
    chunks.push(buf);
  }
  if (total === 0) return {};
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid JSON body');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'JSON object expected');
  return value as Record<string, unknown>;
}

export function loadSkillCatalog(root = process.cwd()): SkillDef[] {
  const file = path.join(root, 'data', 'knowledge', 'skills.json');
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { skills: SkillDef[] };
  if (!Array.isArray(parsed.skills) || parsed.skills.length === 0) throw new Error('skills.json has no skills');
  return parsed.skills;
}

export class WorldApplication {
  public simulation: WorldSimulation;
  public readonly server: http.Server;
  public readonly store: SaveStore | null;
  private readonly ownsStore: boolean;
  private readonly options: AppOptions;
  private readonly staticRoot: string | null;
  private readonly autoSave: boolean;
  public restoredFromSave = false;
  public lastStepElapsedMs = 0;
  private closed = false;

  constructor(options: AppOptions) {
    this.options = options;
    this.store = options.store ?? null;
    this.ownsStore = Boolean(options.store);
    this.autoSave = options.autoSave ?? Boolean(this.store);
    this.staticRoot = options.staticDir ? path.resolve(options.staticDir) : null;
    const fresh = new WorldSimulation({
      seed: options.seed ?? 20261224,
      population: options.population ?? 5000,
      worldSize: options.worldSize ?? 512,
      skillDefs: options.skills
    });
    let initial = fresh;
    if (this.store && options.loadSaved !== false) {
      try {
        const loaded = this.store.load(options.skills);
        if (loaded) {
          initial = loaded.simulation;
          this.restoredFromSave = true;
        }
      } catch (err) {
        console.error(`[world-sim] ignore unreadable save: ${(err as Error).message}`);
      }
    }
    this.simulation = initial;
    this.server = http.createServer((req, res) => {
      void this.handle(req, res).catch((err) => {
        if (err instanceof HttpError) {
          sendJson(res, err.status, { ok: false, error: err.message });
        } else {
          console.error('[world-sim] request failed', err);
          if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'internal error' });
          else res.end();
        }
      });
    });
  }

  listen(port = 8788, host = '127.0.0.1'): Promise<number> {
    return new Promise((resolve, reject) => {
      const onError = (err: Error) => reject(err);
      this.server.once('error', onError);
      this.server.listen(port, host, () => {
        this.server.off('error', onError);
        const addr = this.server.address();
        resolve(typeof addr === 'object' && addr ? addr.port : port);
      });
    });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
    if (this.store && this.ownsStore) this.store.close();
  }

  private saveNow(): SaveMeta | null {
    if (!this.store) return null;
    return this.store.save(this.simulation);
  }

  private reset(seed: number): void {
    const normalized = normalizeSeed(seed);
    this.simulation = new WorldSimulation({
      seed: normalized,
      population: this.options.population ?? 5000,
      worldSize: this.options.worldSize ?? 512,
      skillDefs: this.options.skills
    });
    this.restoredFromSave = false;
    this.lastStepElapsedMs = 0;
    if (this.autoSave && this.store) this.saveNow();
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const method = req.method ?? 'GET';
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
    } catch {
      throw new HttpError(400, 'invalid path');
    }

    if (pathname.startsWith('/api/')) {
      await this.handleApi(req, res, method, pathname);
      return;
    }
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method not allowed');
    this.serveStatic(res, pathname, method === 'HEAD');
  }

  private async handleApi(req: http.IncomingMessage, res: http.ServerResponse, method: string, pathname: string): Promise<void> {
    if (pathname === '/api/health' && method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        tick: this.simulation.tick,
        revision: this.simulation.revision,
        population: this.simulation.people.filter((p) => p.alive).length,
        restoredFromSave: this.restoredFromSave,
        persistence: Boolean(this.store),
        instanceId: this.options.instanceId ?? null
      });
      return;
    }
    if (pathname === '/api/shutdown' && method === 'POST') {
      const expected = this.options.controlToken ?? '';
      const given = req.headers['x-world-sim-token'];
      if (
        !expected ||
        typeof given !== 'string' ||
        given.length !== expected.length ||
        !timingSafeEqual(Buffer.from(given), Buffer.from(expected))
      ) {
        throw new HttpError(403, 'forbidden');
      }
      res.once('finish', () => setImmediate(() => this.options.onShutdown?.()));
      sendJson(res, 200, { ok: true });
      return;
    }
    if (pathname === '/api/state' && method === 'GET') {
      sendJson(res, 200, this.simulation.getOverview());
      return;
    }
    if (pathname === '/api/weather' && method === 'GET') {
      sendJson(res, 200, this.simulation.weather);
      return;
    }
    if (pathname === '/api/world' && method === 'GET') {
      sendJson(res, 200, this.simulation.getWorldData());
      return;
    }
    if (pathname.startsWith('/api/person/') && method === 'GET') {
      const id = pathname.slice('/api/person/'.length);
      if (!/^P\d{6}$/.test(id)) throw new HttpError(400, 'bad person id');
      const person = this.simulation.getPersonDetail(id);
      if (!person) throw new HttpError(404, 'person not found');
      sendJson(res, 200, person);
      return;
    }
    if (pathname === '/api/civic' && method === 'GET') {
      sendJson(res, 200, this.simulation.getOverview().civic);
      return;
    }
    if (pathname === '/api/progress' && method === 'GET') {
      sendJson(res, 200, this.simulation.getWorldProgress());
      return;
    }
    if (pathname === '/api/chronicle' && method === 'GET') {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const query: CivilizationChronicleQuery = {};
      const currentYear = Math.floor(this.simulation.tick / TICKS_PER_YEAR) + 1;
      const rawYear = url.searchParams.get('year');
      if (rawYear != null && rawYear !== '') {
        const year = Number(rawYear);
        if (!Number.isInteger(year) || year < 1 || year > currentYear) throw new HttpError(400, 'year 超出当前年范围');
        query.year = year;
      }
      const rawVolume = url.searchParams.get('volume');
      if (rawVolume != null && rawVolume !== '') {
        if (rawVolume !== 'all' && !CHRONICLE_VOLUMES.some((v) => v.id === rawVolume)) throw new HttpError(400, '未知的编年分卷');
        query.volume = rawVolume as CivilizationChronicleQuery['volume'];
      }
      const rawQ = url.searchParams.get('q');
      if (rawQ != null && rawQ.length > 80) throw new HttpError(400, 'q 最长 80 个字符');
      if (rawQ != null && rawQ !== '') query.q = rawQ;
      const rawPage = url.searchParams.get('page');
      if (rawPage != null && rawPage !== '') {
        const page = Number(rawPage);
        if (!Number.isInteger(page) || page < 1) throw new HttpError(400, 'page 必须是正整数');
        query.page = page;
      }
      sendJson(res, 200, buildCivilizationChronicle(this.simulation, query));
      return;
    }
    if (pathname === '/api/habitation' && method === 'GET') {
      sendJson(res, 200, this.simulation.getHabitationView());
      return;
    }
    if (pathname.startsWith('/api/civic/') && method === 'GET') {
      const id = pathname.slice('/api/civic/'.length);
      if (!/^ST\d{4}$/.test(id)) throw new HttpError(400, 'bad settlement id');
      const detail = this.simulation.getCivicSettlementDetail(id);
      if (!detail) throw new HttpError(404, 'settlement not found');
      sendJson(res, 200, detail);
      return;
    }
    if (pathname === '/api/step' && method === 'POST') {
      const body = await readJsonBody(req);
      const ticks = body.ticks === undefined ? 1 : body.ticks;
      if (typeof ticks !== 'number' || !Number.isInteger(ticks) || ticks < 1 || ticks > 168) {
        throw new HttpError(400, 'ticks must be an integer from 1 to 168');
      }
      const autosave = body.autosave === undefined ? true : body.autosave;
      if (typeof autosave !== 'boolean') {
        throw new HttpError(400, 'autosave must be a boolean');
      }
      const beforeDay = Math.floor(this.simulation.tick / 24);
      const started = performance.now();
      this.simulation.advance(ticks);
      this.lastStepElapsedMs = Math.round((performance.now() - started) * 10) / 10;
      let saved: SaveMeta | null = null;
      let saveError: string | null = null;
      if (autosave && this.autoSave && this.store && Math.floor(this.simulation.tick / 24) > beforeDay) {
        try {
          saved = this.saveNow();
        } catch (err) {
          saveError = (err as Error).message;
          console.error('[world-sim] autosave failed', err);
        }
      }
      sendJson(res, 200, {
        ok: true,
        advanced: ticks,
        elapsedMs: this.lastStepElapsedMs,
        saved,
        saveError,
        state: this.simulation.getOverview()
      });
      return;
    }
    if (pathname === '/api/reset' && method === 'POST') {
      const body = await readJsonBody(req);
      let seed: number;
      if (body.seed === undefined || body.seed === null) {
        seed = randomInt(1, 999_999_999);
      } else if (typeof body.seed === 'number' && Number.isFinite(body.seed) && Number.isInteger(body.seed)) {
        seed = body.seed;
      } else {
        throw new HttpError(400, 'seed must be an integer');
      }
      this.reset(seed);
      sendJson(res, 200, { ok: true, state: this.simulation.getOverview() });
      return;
    }
    if (pathname === '/api/save' && method === 'POST') {
      await readJsonBody(req);
      if (!this.store) throw new HttpError(409, 'persistence is disabled');
      const meta = this.saveNow();
      sendJson(res, 200, { ok: true, saved: meta });
      return;
    }
    if (pathname.startsWith('/api/')) throw new HttpError(404, 'not found');
    throw new HttpError(405, 'method not allowed');
  }

  private serveStatic(res: http.ServerResponse, pathname: string, head: boolean): void {
    if (!this.staticRoot) throw new HttpError(404, 'not found');
    let relative = pathname;
    if (relative === '/' || relative === '') relative = '/index.html';
    const candidate = path.resolve(this.staticRoot, `.${relative}`);
    const root = this.staticRoot.endsWith(path.sep) ? this.staticRoot : this.staticRoot + path.sep;
    if (!candidate.startsWith(root) || !fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
      throw new HttpError(404, 'not found');
    }
    const ext = path.extname(candidate).toLowerCase();
    const type = MIME[ext] ?? 'application/octet-stream';
    const stat = fs.statSync(candidate);
    res.writeHead(200, {
      'content-type': type,
      'content-length': stat.size,
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    });
    if (head) res.end();
    else fs.createReadStream(candidate).pipe(res);
  }
}

const isDirectRun = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const root = process.cwd();
  const skills = loadSkillCatalog(root);
  const store = new SaveStore(process.env.WORLD_SIM_DB ?? path.join(root, 'data', 'saves', 'world.sqlite'));
  const port = Number(process.env.WORLD_SIM_PORT ?? 8788);
  const app = new WorldApplication({
    skills,
    store,
    autoSave: true,
    staticDir: path.join(root, 'dist', 'web'),
    seed: Number(process.env.WORLD_SIM_SEED ?? 20261224),
    controlToken: process.env.WORLD_SIM_CONTROL_TOKEN || null,
    instanceId: process.env.WORLD_SIM_INSTANCE_ID || null,
    onShutdown: () => {
      const forceExit = setTimeout(() => process.exit(0), 3000);
      forceExit.unref();
      void app.close().finally(() => process.exit(0));
    }
  });
  const actualPort = await app.listen(port, '127.0.0.1');
  console.log(`[world-sim] http://127.0.0.1:${actualPort} tick=${app.simulation.tick} restored=${app.restoredFromSave}`);
  const stop = async () => {
    await app.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());
}
