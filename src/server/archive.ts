import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SkillDef } from '../core/contracts.js';
import { WorldSimulation, type SimSnapshot } from '../core/simulation.js';

export interface SaveMeta {
  tick: number;
  seed: number;
  savedAt: string;
  bytes: number;
}

export interface LoadedSave {
  simulation: WorldSimulation;
  meta: SaveMeta;
}

/**
 * One-row SQLite store for "save this world and come back later".
 * The payload is the complete simulation state, not a replay log.
 */
export class SaveStore {
  private db: DatabaseSync;
  private readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA busy_timeout = 3000;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        saved_at TEXT NOT NULL,
        tick INTEGER NOT NULL,
        seed INTEGER NOT NULL,
        payload TEXT NOT NULL
      )
    `);
  }

  save(simulation: WorldSimulation, savedAt: Date = new Date()): SaveMeta {
    const payload = simulation.serialize();
    const meta: SaveMeta = {
      tick: simulation.tick,
      seed: simulation.seed,
      savedAt: savedAt.toISOString(),
      bytes: Buffer.byteLength(payload, 'utf8')
    };
    this.db
      .prepare(
        `INSERT INTO snapshots (id, saved_at, tick, seed, payload) VALUES (1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET saved_at = excluded.saved_at, tick = excluded.tick,
           seed = excluded.seed, payload = excluded.payload`
      )
      .run(meta.savedAt, meta.tick, meta.seed, payload);
    return meta;
  }

  load(skillDefs: SkillDef[]): LoadedSave | null {
    const row = this.db.prepare('SELECT saved_at, tick, seed, payload FROM snapshots WHERE id = 1').get() as
      | { saved_at: string; tick: number; seed: number; payload: string }
      | undefined;
    if (!row) return null;
    let parsed: SimSnapshot;
    try {
      parsed = JSON.parse(row.payload) as SimSnapshot;
      if (parsed.seed !== row.seed || parsed.tick !== row.tick) throw new Error('snapshot metadata mismatch');
    } catch (err) {
      throw new Error(`save payload is corrupt: ${(err as Error).message}`);
    }
    const simulation = WorldSimulation.fromSnapshot(parsed, skillDefs);
    return {
      simulation,
      meta: {
        tick: row.tick,
        seed: row.seed,
        savedAt: row.saved_at,
        bytes: Buffer.byteLength(row.payload, 'utf8')
      }
    };
  }

  latestMeta(): SaveMeta | null {
    const row = this.db.prepare('SELECT saved_at, tick, seed, length(CAST(payload AS BLOB)) AS bytes FROM snapshots WHERE id = 1').get() as
      | { saved_at: string; tick: number; seed: number; bytes: number }
      | undefined;
    if (!row) return null;
    return { tick: row.tick, seed: row.seed, savedAt: row.saved_at, bytes: row.bytes };
  }

  close(): void {
    this.db.close();
  }

  get name(): string {
    return this.dbPath;
  }
}
