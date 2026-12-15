import { b64ToBytes, bytesToB64 } from '../core/util';
import { World, SIM_VERSION } from './world';
import { Tiles } from './worldgen';
import type { WorldSettings } from './types';
import { recomputeTerritory } from './economy';

// Save files are JSON; typed arrays travel as base64, transient "_" fields are dropped.

const replacer = (k: string, v: unknown) => (k.startsWith('_') ? undefined : v);

export function serializeWorld(w: World): string {
  const T = w.T;
  const tiles: Record<string, string> = {};
  for (const k of Tiles.SAVED) {
    const arr = T[k] as unknown as ArrayBufferView;
    tiles[k] = bytesToB64(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
  }
  const data = {
    v: SIM_VERSION, settings: w.settings, tick: w.tick, nextId: w.nextId, rng: w.rng.state, W: T.W, H: T.H, tiles,
    citizens: w.citizens, settlements: w.settlements, ruins: w.ruins, factions: w.factions, religions: w.religions,
    plagues: w.plagues, armies: w.armies, migrations: w.migrations, events: w.events.slice(-1500), chronicle: w.chronicle,
    stats: w.stats, archive: Array.from(w.archive.values()), climate: w.climate, totals: w.totals,
  };
  return JSON.stringify(data, replacer);
}

export function deserializeWorld(json: string): World {
  const d = JSON.parse(json);
  if (!d || typeof d !== 'object' || !d.tiles) throw new Error('Not a GENESIS save file');
  if (d.v !== SIM_VERSION) throw new Error(`Save version ${d.v} is not compatible with this build (v${SIM_VERSION}).`);
  const T = new Tiles(d.W, d.H);
  for (const k of Tiles.SAVED) {
    const bytes = b64ToBytes(d.tiles[k]);
    const target = T[k] as unknown as { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
    new Uint8Array(target.buffer, target.byteOffset, target.byteLength).set(bytes.subarray(0, target.byteLength));
  }
  const w = new World(d.settings as WorldSettings, T);
  w.tick = d.tick;
  w.nextId = d.nextId;
  w.rng.state = d.rng >>> 0;
  w.citizens = d.citizens;
  w.settlements = d.settlements;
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
  for (const c of w.citizens) w.cById.set(c.id, c);
  for (const s of w.settlements) w.sById.set(s.id, s);
  for (const f of w.factions) w.fById.set(f.id, f);
  for (const a of d.archive ?? []) w.archive.set(a.id, a);
  // rebuild transient caches
  w.indexTransient();
  recomputeTerritory(w);
  return w;
}
