// Check every line of a recorded unattended run with the claim checker, against the
// speaker's mind exactly as it was when they spoke (the world is rebuilt from its record).
//   npx tsx tools/claim-audit.ts <live.json> [labels.json] [--show]
// With hand labels (1 = unfounded), says how often the checker agrees with a reader.
import { readFileSync } from 'node:fs';
import { createWorld } from '../src/sim/world';
import { submit, type Incoming } from '../src/sim/mind/record';
import { mindOf, trustOf } from '../src/sim/mind/mind';
import { claimsOf, selfOf, sources, unfounded, type Claim } from '../src/sim/mind/claims';
import type { MindRecord } from '../src/sim/mind/types';

const a = process.argv.slice(2), show = a.includes('--show');
const r = JSON.parse(readFileSync(a[0], 'utf8')) as { settings: never; log: MindRecord[] };
const labels = a[1] && !a[1].startsWith('--') ? (JSON.parse(readFileSync(a[1], 'utf8')).labels as Record<string, number[]>) : {};
const w = createWorld(r.settings), M = w.ext.mind!;
export function namesFor(id: number): Map<string, number> {
  const c = w.cById.get(id)!, out = new Map<string, number>();
  for (const s of w.settlements) out.set(s.name, 0);
  for (const f of w.factions) for (const x of f.name.split(' ')) out.set(x, 0);
  for (const o of w.citizens) if (o.home === c.home || c.rel.has(o.id)) { out.set(o.surname, 0); out.set(o.name, o.id); }
  return out;
}
const seen: { conv: number; i: number; cl: Claim[] }[] = [];
let refused = 0;
for (const x of r.log) {
  while (w.tick < x.t) w.step();
  if (x.k === 'turn') {
    const v = M.convs.find((y) => y.id === x.conv), m = mindOf(w, x.who), c = w.cById.get(x.who);
    if (v && m && c) {
      const cl = claimsOf(x.txt, sources(w, M, m, c, v, (o) => trustOf(w, m, o)), namesFor(c.id), undefined, (o) => trustOf(w, m, o), selfOf(c));
      seen.push({ conv: v.id, i: v.lines.length, cl });
      const { t: _t, ...rest } = x;
      if (!submit(w, rest as Incoming).ok) refused++;
      else v.lines[v.lines.length - 1].cl = cl.map((y) => [y.s, y.k]);
      continue;
    }
  }
  const { t: _t, ...rest } = x;
  if (!submit(w, rest as Incoming).ok) refused++;
}
const kinds: Record<string, number> = {};
for (const s of seen) for (const c of s.cl) kinds[c.k] = (kinds[c.k] ?? 0) + 1;
const bad = seen.filter((s) => unfounded(s.cl));
console.log(`${seen.length} lines, ${bad.length} with an unfounded claim (${((bad.length / seen.length) * 100).toFixed(1)}%); replay refused ${refused} records`);
console.log('claims by kind:', JSON.stringify(kinds));
let tp = 0, fp = 0, fn = 0, tn = 0;
for (const [k, L] of Object.entries(labels)) L.forEach((y, i) => {
  const s = seen.find((z) => z.conv === +k && z.i === i), p = s && unfounded(s.cl) ? 1 : 0;
  if (p && y) tp++; else if (p) fp++; else if (y) fn++; else tn++;
  if (show && p !== y) console.log(`${y ? 'MISSED' : 'WRONGLY REFUSED'} ${k}/${i}: ${s?.cl.map((c) => `[${c.k} ${c.fit}${c.ref ? ' ' + c.ref : ''}] ${c.s}`).join(' ')}`);
});
if (tp + fp + fn + tn) console.log(`against the hand labels: ${tp} unfounded caught, ${fn} missed, ${fp} wrongly refused, ${tn} rightly let through (recall ${(tp / (tp + fn)).toFixed(2)}, precision ${(tp / Math.max(1, tp + fp)).toFixed(2)})`);
