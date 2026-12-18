// What the Awakening shows in a saved world: what draws people, what they noticed, the
// questions they carry and the answers they hold, ideas argued and weighed, the works they
// made and who carries them, circles, group talks, and what children were taught.
//   npx tsx tools/awaken-report.ts <save.json> [--since <day>]
import { readFileSync } from 'node:fs';
import { deserializeWorld } from '../src/sim/serialize';
import { BENT, heldBents } from '../src/sim/mind/awaken';
import { sortOf, SORT_TEXT } from '../src/sim/mind/ponder';
import { WORK_TEXT } from '../src/sim/mind/works';
import { nameOf } from '../src/sim/mind/mind';
import { talkers } from '../src/sim/mind/types';

const file = process.argv[2], since = +(process.argv[process.argv.indexOf('--since') + 1] ?? 0) || 0;
if (!file) { console.log('usage: npx tsx tools/awaken-report.ts <save.json> [--since <day>]'); process.exit(1); }
const w = deserializeWorld(readFileSync(file, 'utf8')), M = w.ext.mind!;
const count = <T,>(L: T[], f: (x: T) => string) => { const r: Record<string, number> = {}; for (const x of L) { const k = f(x); r[k] = (r[k] ?? 0) + 1; } return Object.entries(r).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'; };
const alive = M.minds.filter((m) => m.awake && w.cById.has(m.id));
console.log(`# ${file}: day ${w.tick}, ${alive.length} thinking people${since ? `; counts from day ${since}` : ''}\n`);

const held = alive.flatMap((m) => heldBents(m).map((b) => ({ m, b })));
console.log(`What draws them (held): ${count(held, (x) => BENT[x.b.k].name)}`);
console.log(`People with none: ${alive.filter((m) => !heldBents(m).length).length}; with one: ${alive.filter((m) => heldBents(m).length === 1).length}; more: ${alive.filter((m) => heldBents(m).length > 1).length}`);
const seen = alive.flatMap((m) => m.ep.filter((e) => e.wonder && e.t >= since));
console.log(`Noticed (memories kept): ${seen.length}: ${count(seen, (e) => e.wonder!)}`);

const own = (M.own ?? []).filter((o) => o.t >= since), asks = own.filter((o) => o.k === 'ask'), views = own.filter((o) => o.k === 'view');
console.log(`\nQuestions of their own: ${asks.length}; answers and views: ${views.length}, by sort: ${count(views, (o) => SORT_TEXT[sortOf(o.txt)])}`);
const passed = views.flatMap((o) => o.pass.filter((p) => p.t >= since));
console.log(`Answers passed on: ${passed.length} (${count(passed, (p) => p.how)})`);
const weighed = M.feed.filter((f) => f.t >= since && /half believe both/.test(f.txt));
console.log(`Two answers weighed: ${weighed.length}: ${count(weighed, (f) => /first/.test(f.txt) ? 'kept one' : /no one can know/.test(f.txt) ? 'let both go' : 'room for both')}`);
console.log(`Minds changed (belief crossed to doubt or back), whole run: ${M.n.changed}`);

const W = (M.works ?? []).filter((x) => x.t >= since);
console.log(`\nWorks made: ${W.length}: ${count(W, (x) => WORK_TEXT[x.k])}; words by the model ${W.filter((x) => x.voice === 'model').length}; carried by someone else ${W.filter((x) => x.knows.some(([, , h]) => h === 'learned')).length}; lost ${W.filter((x) => x.lost !== undefined).length}; written ${W.filter((x) => x.written).length}`);
for (const x of W.filter((y) => y.voice === 'model').slice(-4)) console.log(`  “${x.title}” (${WORK_TEXT[x.k]}, ${nameOf(w, x.by)}): ${x.txt.slice(0, 220)}`);

const C = M.circles ?? [];
console.log(`\nCircles: ${C.length} (${C.filter((x) => x.ended === undefined).length} meeting); ${C.map((x) => `${x.name} [${x.members.length}${x.held ? ', holds an answer' : ''}${x.from !== undefined ? ', broke away' : ''}${x.ended !== undefined ? ', ended' : ''}]`).join('; ') || 'none'}`);

const V = M.convs.filter((v) => v.t >= since);
const groups = V.filter((v) => v.more?.length);
console.log(`\nTalks kept: ${V.length}; by kind: ${count(V, (v) => v.kind)}`);
console.log(`Group talks: ${groups.length}, ${groups.reduce((a, v) => a + v.lines.length, 0)} lines, speakers per talk ${groups.map((v) => new Set(v.lines.map((l) => l.who)).size).join(' ')}; left early ${groups.reduce((a, v) => a + (v.gone?.length ?? 0), 0)}`);
for (const v of groups.slice(-2)) { console.log(`\n  -- ${v.scene ?? ''} (${talkers(v).map((x) => nameOf(w, x)).join(', ')})`); for (const l of v.lines) console.log(`  ${nameOf(w, l.who)} (${l.act}): ${l.txt}`); if (v.fin) console.log(`  [${v.fin}]`); }
const kids = Object.keys(M.young ?? {}).length;
console.log(`\nChildren carrying what they were taught: ${kids}; views passed by teaching: ${(M.own ?? []).flatMap((o) => o.pass).filter((p) => p.how === 'taught').length}`);
