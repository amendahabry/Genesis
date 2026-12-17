// Watch one thinking community live on its own, and write down what it did.
//   npx tsx tools/mind-report.ts [seed] [years] [minds] [--talks n] [--md file]
import { writeFileSync } from 'node:fs';
import { createWorld } from '../src/sim/world';
import { HYP, TOPIC } from '../src/sim/mind/topics';
import { holders } from '../src/sim/mind/culture';
import { fullName, loreOf, nameOf } from '../src/sim/mind/mind';
import { plain } from '../src/sim/mind/words';
import type { Conversation } from '../src/sim/mind/types';

const a = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = a.indexOf(k); return i >= 0 ? a.splice(i, 2)[1] : d; };
const pop = +opt('--pop', '1.6'), fert = +opt('--fert', '1.25');
const talks = +opt('--talks', '12'), md = opt('--md', '');
const [seed, years, minds] = [+(a[0] ?? 4242), +(a[1] ?? 6), +(a[2] ?? 24)];
const w = createWorld({ name: 'Report', seed, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: fert, startPop: pop, aggression: 0.5, minds });
const M = w.ext.mind!;
const all: Conversation[] = [];
let last = 0;
for (let d = 0; d < years * 120; d++) { w.step(); for (const c of M.convs) if (c.id > last) all.push(c); last = Math.max(last, M.convs[M.convs.length - 1]?.id ?? 0); }
const out: string[] = [];
const p = (s = '') => out.push(s);
const s = w.sById.get(M.set);
p(`# ${s?.name}: ${years} years, seed ${seed}`); p();
p(`${M.minds.filter((m) => m.awake).length} minds awake of ${w.citizens.filter((c) => c.home === M.set).length} people. ${all.length} conversations (${(all.length / years).toFixed(0)} a year).`);
const tally: Record<string, number> = {}; for (const c of all) tally[c.kind] = (tally[c.kind] ?? 0) + 1;
p(`By kind: ${Object.entries(tally).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join(', ')}.`);
const lines = all.flatMap((c) => c.lines.map((l) => l.txt)); const uniq = new Set(lines).size;
p(`${lines.length} lines spoken, ${uniq} of them different (${((uniq / lines.length) * 100).toFixed(0)}%).`);
p(`Counts: ${Object.entries(M.n).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
const plans: Record<string, Record<string, number>> = {}; for (const m of M.minds) for (const q of m.plans) ((plans[q.k] ??= {})[q.st] = (plans[q.k][q.st] ?? 0) + 1);
p(`Intentions still remembered: ${Object.entries(plans).map(([k, v]) => `${k} (${Object.entries(v).map(([x, n]) => `${n} ${x}`).join(', ')})`).join('; ')}.`);
p(); p('## What the town holds'); p();
for (const l of M.lore) if (l.k === 'idea' && l.parent === undefined) { const H = holders(M, l.key); if (H.length > 1) p(`- ${TOPIC[l.topic].icon} ${l.txt}: ${H.length} hold it; told ${l.told}×; begun by ${fullName(w, l.by)}${l.rose !== undefined ? `; “${HYP.get(l.key)!.h.school}” since ${w.dateStr(l.rose)}` : ''}${l.proof ? `; borne out ${l.proof}×` : ''}${l.against ? `; failed ${l.against}×` : ''}`); }
p(); p('## Recorded in the history'); p();
for (const e of w.events) if (e.mind) p(`- ${w.dateStr(e.t)}: ${e.txt}`);
p(); p('## Trials and what came of them'); p();
for (const m of M.minds) for (const q of m.plans) if (['rest', 'spare', 'tally', 'watch', 'petition', 'switch', 'learn'].includes(q.k)) p(`- ${fullName(w, m.id)}, ${w.dateStr(q.t)}: ${q.txt} (${q.why}) → ${q.st}${q.out ? `: ${q.out}` : ''}`);
p(); p('## Writings'); p();
for (const d of M.docs) p(`- “${d.title}”, ${d.nm}, ${w.dateStr(d.t)}; read by ${d.read.map((r) => nameOf(w, r)).join(', ') || 'no one yet'}. ${d.txt}`);
p(); p('## Changed in the telling'); p();
for (const l of M.lore) if (l.parent !== undefined) p(`- “${plain(loreOf(M, l.parent) ?? l)}” became “${plain(l)}” (${nameOf(w, l.by)}, ${l.twist})`);
p(); p('## Conversations'); p();
const step = Math.max(1, Math.floor(all.length / talks));
const show = all.filter((c, i) => i % step === 0 || c.kind === 'report' || c.kind === 'deal').slice(0, talks + 12);
for (const c of show) { p(`**${w.dateStr(c.t)}, ${c.kind}, ${TOPIC[c.topic].noun}** (because ${c.why}; weight ${c.sig.toFixed(2)})`); for (const l of c.lines) p(`> ${nameOf(w, l.who)}: ${l.txt}  `); for (const o of c.out) p(`- ${o.txt}`); p(); }
if (md) writeFileSync(md, out.join('\n')); else console.log(out.join('\n'));
