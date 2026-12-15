import { b64ToBytes, bytesToB64 } from '../core/util';
import { World, SIM_VERSION, blankCitizen, blankSettlement } from './world';
import { Tiles } from './worldgen';
import type { WorldSettings } from './types';
import { recomputeTerritory } from './economy';

// Save files are JSON; typed arrays travel as base64. Fields starting with "_"
// are derived caches, rebuilt from the saved state, and are never written.
// Every save carries a format version. Older versions are upgraded step by
// step through MIGRATIONS; newer or unknown versions are refused explicitly.

export const SAVE_FORMAT = 'genesis-world';
// Maps (citizen relationships) are written as [key, value] pairs to keep their order.
const replacer = (k: string, v: unknown) => (k.charCodeAt(0) === 95 /* '_' */ ? undefined : v instanceof Map ? Array.from(v) : v);

// The archive of the dead never changes once written (kinship arrays only grow for the
// living), so each entry's JSON is computed once and reused by every later save.
const archiveJson = new WeakMap<object, string>();
const archivedEntry = (a: object) => { let s = archiveJson.get(a); if (s === undefined) { s = JSON.stringify(a, replacer); archiveJson.set(a, s); } return s; };

/** Put pre-serialized array items into the JSON in place of an empty placeholder array. */
function fill(json: string, key: string, items: string[]): string {
  const mark = `"${key}":[]`;
  const at = json.indexOf(mark);
  if (at < 0) throw new Error(`serialize: no ${key} placeholder`);
  return json.slice(0, at) + `"${key}":[` + items.join(',') + ']' + json.slice(at + mark.length);
}

/** Relationship maps: v4 stores pairs; v3 stored plain objects keyed by id. */
function toRelMap(r: unknown): Map<number, number> {
  if (Array.isArray(r)) return new Map(r as [number, number][]);
  const m = new Map<number, number>();
  if (r && typeof r === 'object') for (const k in r) m.set(+k, (r as Record<string, number>)[k]);
  return m;
}

/**
 * Objects without a fixed-shape template (factions and other small lists) gain optional
 * fields over time, so their key order depends on history. Writing them with sorted keys
 * makes identical worlds give byte-identical saves.
 */
function sortedKeys<T extends object>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(o).sort()) out[k] = (o as Record<string, unknown>)[k];
  return out as T;
}

export function worldData(w: World) {
  w.finishTick(); // never save half a day
  const T = w.T;
  const tiles: Record<string, string> = {};
  for (const k of Tiles.SAVED) {
    const arr = T[k] as unknown as ArrayBufferView;
    tiles[k] = bytesToB64(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
  }
  return {
    format: SAVE_FORMAT, v: SIM_VERSION, settings: w.settings, tick: w.tick, nextId: w.nextId, rng: w.rng.state, W: T.W, H: T.H, tiles,
    citizens: w.citizens, settlements: w.settlements, ruins: w.ruins, factions: w.factions.map(sortedKeys), religions: w.religions.map(sortedKeys),
    plagues: w.plagues.map(sortedKeys), armies: w.armies.map(sortedKeys), migrations: w.migrations.map(sortedKeys), events: w.events.slice(-1500), chronicle: w.chronicle,
    stats: w.stats, archive: Array.from(w.archive.values()), climate: w.climate, totals: w.totals, counters: w.counters,
    deathCauses: w.deathCauses, territoryDirty: w.territoryDirty, ext: w.ext,
  };
}

export function serializeWorld(w: World): string {
  const d = worldData(w);
  const archive = d.archive;
  d.archive = [];
  return fill(JSON.stringify(d, replacer), 'archive', archive.map(archivedEntry));
}

/**
 * The same save, built in slices: citizens are written in chunks with `pause()` awaited
 * between them, so the page keeps drawing. The caller must keep the world unchanged
 * until the promise resolves (the app holds the simulation while it waits).
 * Produces exactly the same text as serializeWorld.
 */
export async function serializeWorldAsync(w: World, pause: () => Promise<void>, chunk = 250): Promise<string> {
  const d = worldData(w);
  const archive = d.archive, citizens = d.citizens;
  d.archive = []; d.citizens = [];
  const head = JSON.stringify(d, replacer);
  const parts: string[] = [];
  for (let i = 0; i < citizens.length; i += chunk) {
    const s = JSON.stringify(citizens.slice(i, i + chunk), replacer);
    if (s.length > 2) parts.push(s.slice(1, -1));
    await pause();
  }
  const arch: string[] = [];
  for (let i = 0; i < archive.length; i += 2000) { for (const a of archive.slice(i, i + 2000)) arch.push(archivedEntry(a)); await pause(); }
  return fill(fill(head, 'citizens', parts), 'archive', arch);
}

/** Upgrade functions: MIGRATIONS[v] turns a version-v save into version v+1. */
const MIGRATIONS: Record<number, (d: any) => void> = {
  // v3 → v4: hidden working state became real fields; saves from v3 simply lack it.
  3: (d) => {
    d.counters ??= { births: 0, deaths: 0, trade: 0 };
    d.territoryDirty = true; // v3 did not record radii consistently: recompute once
    for (const s of d.settlements ?? []) { s.taxAvg ??= 0; s.avgWealth ??= 10; }
  },
  // v4 → v5: individual lives (fears, dreams, schooling, homes, crime) and statecraft (houses, laws, blocs,
  // plots, claims, separatism). Missing citizen fields are filled by the citizen template, and people from
  // v4 receive their fears and dreams the next time they think. Ruling houses begin with the current rulers.
  4: (d) => {
    for (const s of d.settlements ?? []) { s.separatism ??= 0; s.origin ??= s.faction; }
    for (const c of d.citizens ?? []) { c.rank = 0; }
    if (d.ext) { d.ext.crimeLog ??= []; d.ext.dynasties ??= []; d.ext.plots ??= []; d.ext.claims ??= []; d.ext.wars ??= []; }
  },
};

export function migrateSave(d: any): any {
  if (!d || typeof d !== 'object' || !d.tiles) throw new Error('Not a GENESIS save file');
  if (typeof d.v !== 'number') throw new Error('This save has no version number and cannot be read.');
  if (d.v > SIM_VERSION) throw new Error(`This save comes from a newer GENESIS (format v${d.v}); this build reads up to v${SIM_VERSION}.`);
  if (d.v < 3) throw new Error(`Save format v${d.v} predates the oldest supported format (v3).`);
  while (d.v < SIM_VERSION) {
    const m = MIGRATIONS[d.v];
    if (!m) throw new Error(`No upgrade path from save format v${d.v}.`);
    m(d);
    d.v++;
  }
  return d;
}

export function deserializeWorld(json: string): World {
  let d: any;
  try { d = JSON.parse(json); } catch { throw new Error('Not a GENESIS save file (unreadable JSON)'); }
  const fromVersion = d?.v;
  d = migrateSave(d);
  const T = new Tiles(d.W, d.H);
  for (const k of Tiles.SAVED) {
    if (d.tiles[k] === undefined) continue; // layers added in later versions keep their defaults
    const bytes = b64ToBytes(d.tiles[k]);
    const target = T[k] as unknown as { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
    new Uint8Array(target.buffer, target.byteOffset, target.byteLength).set(bytes.subarray(0, target.byteLength));
  }
  const w = new World(d.settings as WorldSettings, T);
  w.tick = d.tick;
  w.nextId = d.nextId;
  w.rng.state = d.rng >>> 0;
  w.citizens = d.citizens.map((c: any) => { const o = Object.assign(blankCitizen(), c); o.rel = toRelMap(c.rel); return o; });
  w.settlements = d.settlements.map((s: object) => Object.assign(blankSettlement(), s));
  w.ruins = d.ruins ?? [];
  w.factions = d.factions;
  w.religions = d.religions;
  w.plagues = d.plagues;
  w.armies = d.armies;
  w.migrations = d.migrations;
  w.events = d.events;
  w.chronicle = d.chronicle;
  w.stats = d.stats;
  w.climate = d.climate;
  w.totals = d.totals ?? w.totals;
  w.counters = d.counters ?? w.counters;
  w.deathCauses = d.deathCauses ?? {};
  if (d.ext) Object.assign(w.ext, d.ext);
  w.loadedFrom = fromVersion;
  w.citizens.forEach((c, i) => { c._i = i; w.cById.set(c.id, c); });
  for (const s of w.settlements) w.sById.set(s.id, s);
  for (const f of w.factions) w.fById.set(f.id, f);
  for (const a of d.archive ?? []) w.archive.set(a.id, a);
  // rebuild derived caches exactly as they were when saved
  w.indexTransient();
  const dirty = d.territoryDirty ?? true;
  recomputeTerritory(w, dirty);
  w.territoryDirty = false;
  return w;
}
