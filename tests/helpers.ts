import { createWorld, type World } from '../src/sim/world';
import { serializeWorld } from '../src/sim/serialize';
import type { WorldSettings } from '../src/sim/types';

export function smallWorld(seed = 4242, over: Partial<WorldSettings> = {}): World {
  return createWorld({ name: 'Test', seed, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 1, plagueRate: 1, fertility: 1, ...over });
}
export function run(w: World, days: number) { for (let i = 0; i < days; i++) w.step(); return w; }
export function hash(s: string) { let x = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(16); }
export const stateHash = (w: World) => hash(serializeWorld(w));

/** Structural invariants that must hold between ticks. Returns a list of violations. */
export function checkInvariants(w: World): string[] {
  const bad: string[] = [];
  const ids = new Set<number>();
  w.citizens.forEach((c, i) => {
    if (ids.has(c.id)) bad.push(`duplicate citizen ${c.id}`);
    ids.add(c.id);
    if (w.cById.get(c.id) !== c) bad.push(`cById mismatch ${c.id}`);
    if (c._i !== undefined && c._i !== i) bad.push(`index mismatch ${c.id}`);
    if (c._dead) bad.push(`dead citizen in list ${c.id}`);
    for (const k of ['wealth', 'health', 'hunger', 'happy', 'food', 'renown', 'x', 'y'] as const) if (!Number.isFinite(c[k])) bad.push(`citizen ${c.id} ${k}=${c[k]}`);
    if (c.home >= 0 && !w.sById.has(c.home)) bad.push(`citizen ${c.id} has missing home ${c.home}`);
    if (c.home < 0 && c.migration === undefined && !c.trip) bad.push(`citizen ${c.id} homeless without migration`);
    if (!w.fById.has(c.faction)) bad.push(`citizen ${c.id} has missing faction ${c.faction}`);
    if (c.spouse >= 0) { const sp = w.cById.get(c.spouse); if (sp && sp.spouse !== c.id) bad.push(`asymmetric marriage ${c.id}-${c.spouse}`); }
  });
  if (w.cById.size !== w.citizens.length) bad.push(`cById size ${w.cById.size} != ${w.citizens.length}`);
  const counts = new Uint16Array(w.T.N);
  for (const c of w.citizens) if (c.workTile >= 0) counts[c.workTile]++;
  for (let i = 0; i < w.T.N; i++) if (counts[i] !== w.workers[i]) { bad.push(`workers[${i}]=${w.workers[i]} but ${counts[i]} citizens work there`); break; }
  for (const s of w.settlements) {
    if (!w.fById.has(s.faction)) bad.push(`settlement ${s.id} missing faction`);
    for (const g in s.stock) if (!Number.isFinite((s.stock as any)[g]) || (s.stock as any)[g] < -1e-6) bad.push(`settlement ${s.id} stock ${g}=${(s.stock as any)[g]}`);
    for (const g in s.price) if (!Number.isFinite((s.price as any)[g]) || (s.price as any)[g] <= 0) bad.push(`settlement ${s.id} price ${g}=${(s.price as any)[g]}`);
    if (!Number.isFinite(s.treasury)) bad.push(`settlement ${s.id} treasury NaN`);
  }
  return bad;
}
