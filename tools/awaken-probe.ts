// A lives world with no language model: what people notice beyond their needs, what comes to draw them, and what they talk about.
//   npx tsx tools/awaken-probe.ts [days] [seed] [people to show]
import { createWorld } from '../src/sim/world';
import { BENT, heldBents } from '../src/sim/mind/awaken';
import { mainOf } from './diversity';

const days = +(process.argv[2] ?? 360), seed = +(process.argv[3] ?? 11), show = +(process.argv[4] ?? 5);
const w = createWorld({ name: 'Probe', seed, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 20, lives: true });
const t0 = Date.now();
const first = w.tick;
for (let i = 0; i < days; i++) w.step();
const M = w.ext.mind!, live = M.minds.filter((m) => w.cById.has(m.id));
const won: Record<string, number> = {}; let nWon = 0;
for (const m of M.minds) for (const e of m.ep) if (e.wonder) { won[e.wonder] = (won[e.wonder] ?? 0) + 1; nWon++; }
const held: Record<string, number> = {};
for (const m of live) for (const b of heldBents(m)) held[b.k] = (held[b.k] ?? 0) + 1;
console.log(`${days} days in ${((Date.now() - t0) / 1000).toFixed(1)} s; ${live.length} living minds`);
console.log(`things noticed beyond their needs, still remembered: ${nWon}`, won);
console.log('bents held now (people):', held, `; people with none: ${live.filter((m) => !heldBents(m).length).length}`);
const kinds: Record<string, number> = {}, main: Record<string, number> = {};
for (const v of M.convs.filter((x) => x.t >= first + days - 120 && x.lines.length > 1)) { kinds[v.kind] = (kinds[v.kind] ?? 0) + 1; const k = mainOf(`${v.why} ${v.lines.map((l) => l.txt).join(' ')}`) ?? 'nothing'; main[k] = (main[k] ?? 0) + 1; }
console.log('talks in the last 120 days by kind:', kinds);
console.log('…by main subject:', main);
console.log('days spent:', Object.entries(live.reduce((a, m) => { for (const s of m.life?.day.slots ?? []) a[s.k] = (a[s.k] ?? 0) + 1; return a; }, {} as Record<string, number>)).map(([k, n]) => `${k} ${n}`).join(', '));
for (const m of live.slice(0, show)) {
  const c = w.cById.get(m.id)!;
  console.log(`\n${c.name} ${c.surname}, ${c.prof}, ${Math.floor(w.ageOf(c))}: ${heldBents(m).map((b) => `${BENT[b.k].name} ${b.v.toFixed(2)} since day ${b.since}`).join('; ') || 'nothing in particular'}`);
  for (const e of m.ep.filter((x) => x.wonder).slice(-4)) console.log(`   day ${e.t}: ${e.txt}`);
  console.log(`   evening: ${m.life?.day.slots.filter((s) => s.h >= 16).map((s) => s.txt).join(' / ')}`);
}
console.log('\nstrongest bent per person:', live.map((m) => { const b = (m.bents ?? []).slice().sort((x, y) => y.v - x.v)[0]; return b ? `${b.k}:${b.v.toFixed(2)}` : '-'; }).join(' '));
import { sortOf } from '../src/sim/mind/ponder';
const own = (M.own ?? []).filter((o) => o.t > first);
console.log(`\nquestions of their own: ${own.filter((o) => o.k === 'ask').length}; ideas: ${own.filter((o) => o.k === 'view').length}`);
const bySubj = new Map<string, string[]>();
for (const o of own.filter((x) => x.k === 'view')) { const L = bySubj.get(o.subj) ?? []; L.push(`${w.cById.get(o.by)?.name ?? o.by}: ${o.txt} [${sortOf(o.txt)}]`); bySubj.set(o.subj, L); }
for (const [s, L] of [...bySubj].filter(([, L]) => L.length > 1).slice(0, 4)) console.log(`  on ${s}:\n    ${L.slice(0, 4).join('\n    ')}`);
console.log('  open questions:', own.filter((o) => o.k === 'ask').slice(0, 6).map((o) => `${w.cById.get(o.by)?.name}: ${o.txt}`).join(' | '));
import { WORK_TEXT } from '../src/sim/mind/works';
const W = M.works ?? [];
console.log(`\nworks made: ${W.length} (${Object.entries(W.reduce((a, x) => { a[x.k] = (a[x.k] ?? 0) + 1; return a; }, {} as Record<string, number>)).map(([k, n]) => `${k} ${n}`).join(', ')}); carried by more than their maker: ${W.filter((x) => x.knows.length > 1).length}; lost: ${W.filter((x) => x.lost !== undefined).length}; written: ${W.filter((x) => x.written).length}`);
for (const x of W.slice(-3)) console.log(`  ${x.nm}, ${WORK_TEXT[x.k]} “${x.title}” (day ${x.t}, known to ${x.knows.length}):\n    ${x.txt.replace(/\n/g, '\n    ')}${x.takes.length ? `\n    taken: ${x.takes.map(([o, t]) => `${w.cById.get(o)?.name ?? o}: ${t}`).join(' | ')}` : ''}`);
const C = M.circles ?? [];
console.log(`\ncircles: ${C.length}`);
for (const x of C) console.log(`  ${x.name} (day ${x.t}${x.ended !== undefined ? `, ended day ${x.ended}: ${x.endWhy}` : ''}${x.from !== undefined ? `, broke away from #${x.from}` : ''}): ${x.members.map((id) => w.cById.get(id)?.name ?? id).join(', ')}; met ${x.met.length}; left: ${x.left.map(([id, , y]) => `${w.cById.get(id)?.name ?? id} (${y})`).join('; ') || 'none'}${x.held ? `; hold: ${x.held}` : ''}`);
