// Read what an unattended run recorded and say what happened in it.
//   npx tsx tools/mind-live-report.ts <live.json> [out.md] [--talks 8]
import { readFileSync, writeFileSync } from 'node:fs';
import { alike } from '../src/sim/mind/own';
import { worth } from '../src/ui/lives';
import type { Note } from '../src/ai/cognition';
import type { Conversation, Mind, Own } from '../src/sim/mind/types';

const a = process.argv.slice(2);
const i = a.indexOf('--talks'), N = i >= 0 ? +a.splice(i, 2)[1] : 8;
type Saved = Conversation & { names: Record<string, string> };
const r = JSON.parse(readFileSync(a[0], 'utf8')) as {
  model: string; seconds: number; day: number; start: number; now: number; town: string; notes: Note[]; convs: Saved[]; own?: Own[]; usage: { ramMB: number; gpuMB: number; cpuS: number; load: number }[];
  minds: (Mind & { name: string; prof?: string; rel: [number, number][] })[]; start_: { rel: [number, [number, number][]][]; n: Record<string, number> }; n: Record<string, number>; stats: Record<string, number>; stepMs?: number; replay?: { applied: number; refused: number; same: boolean };
};
const out: string[] = [], p = (s = '') => out.push(s);
const ok = (k: Note['what']) => r.notes.filter((n) => n.what === k && n.ok), bad = r.notes.filter((n) => !n.ok);
const pc = (x: number[], q: number) => { const s = [...x].sort((m, n) => m - n); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0; };
const tally = (x: string[]) => { const t: Record<string, number> = {}; for (const k of x) t[k] = (t[k] ?? 0) + 1; return Object.entries(t).sort((m, n) => n[1] - m[1]); };
const name = new Map(r.minds.map((m) => [m.id, m.name.split(' ')[0]]));
const own = r.own ?? [], talks = r.convs.filter((v) => v.lines.length), lines = talks.flatMap((v) => v.lines.map((l) => ({ ...l, v: v.id })));
const L = lines.map((l) => l.txt);
const again = L.filter((x, k) => L.some((y, j) => j < k && alike(x, y) > 0.6)).length, same = L.length - new Set(L).size;
const acts = r.notes.filter((n) => n.act && n.ok), done = acts.filter((n) => !n.barred), kindOf = (n: Note) => { const x = n.act!; return x.k === 'plan' ? `plan: ${x.plan}` : x.k === 'look' ? `went to see: ${x.at}` : x.k === 'give' ? `gave ${x.what}` : x.k === 'habit' ? `${x.more ? 'more' : 'less'} time for ${x.a}` : 'began a trial'; };
const V = r.minds.flatMap((m) => (m.views ?? []).map((v) => ({ m, v }))), moved = V.filter((x) => x.v.log.length > 1), crossed = V.filter((x) => x.v.log.some((y, k) => k && (y.c >= 0.5) !== (x.v.log[k - 1].c >= 0.5)));
const trials = r.minds.flatMap((m) => (m.trials ?? []).map((t) => ({ m, t }))), common = r.minds.flatMap((m) => { const s: Record<number, number[]> = {}; for (const [l, t, c] of m.trace ?? []) if (t >= r.start) (s[l] ??= []).push(c); return Object.values(s).filter((x) => x.length > 1); }).length;
const was = new Map(r.start_.rel.map(([id, x]) => [id, new Map(x)])); let warmer = 0, colder = 0;
for (const m of r.minds) for (const [o, v] of m.rel) if (name.has(o)) { const d = v - (was.get(m.id)?.get(o) ?? 0); if (d > 5) warmer++; else if (d < -5) colder++; }
const plans = r.minds.flatMap((m) => m.plans.filter((x) => x.t >= r.start));
const reason = (w = '') => (/never (saw|was told)/.test(w) ? 'said they saw or were told something they were not' : /has not heard/.test(w) ? 'reported an event they know nothing of' : /no one and nowhere called/.test(w) ? 'named someone or somewhere unknown to them' : /ground for the number/.test(w) ? 'made up a number' : /has no (wife|husband|son|daughter|child|such kin)/.test(w) ? 'gave themselves family they do not have' : /rested on nothing/.test(w) ? 'rested on nothing in their mind' : /knows the word|not known to them|outside the world|strange letters|markup/.test(w) ? 'used a word that could not be theirs' : /is not sick/.test(w) ? 'called themselves sick when they were not' : /already|said already|thought that/.test(w) ? 'repeated what was already said or thought' : /nothing they could watch/.test(w) ? 'a trial: nothing they could watch would show it' : /moved on|is over/.test(w) ? 'came too late' : w.replace(/^\S+ /, ''));

p(`# ${Math.round(r.seconds / 60)} minutes left alone: ${r.town}`); p();
const alive = r.minds.filter((m) => m.prof !== undefined), gone = r.minds.length - alive.length;
p(`${alive.length} thinking people at the end (${gone} more had died or gone, before or during it), ${Math.round(r.seconds / 60)} real minutes, one day every ${r.day} s (days ${r.start} to ${r.now}), model ${r.model.split(/[\\/]/).pop()}. No one gave them anything to do or say.`); p();
p('| What was recorded | |'); p('|---|---|');
p(`| Thoughts accepted | ${ok('muse').length} |`);
p(`| Conversations they began themselves (model) | ${ok('open').length}, ${talks.length} with words spoken, ${L.length} lines |`);
p(`| Conversations by the rules alone, in the same days | ${r.n.convs - r.start_.n.convs - ok('open').length} |`);
p(`| Someone overheard and joined in | ${talks.filter((v) => v.c !== undefined).length} |`);
p(`| The talk turned to something else | ${talks.reduce((s, v) => s + v.out.filter((o) => /^The talk turned/.test(o.txt)).length, 0)} times |`);
p(`| Replies by how they took it | ${tally(lines.map((l) => (['agree', 'disagree', 'doubt', 'unsure'].includes(l.act) ? l.act : 'neither'))).map(([k, n]) => `${k} ${n}`).join(', ')} |`);
p(`| Original questions (none in the catalogue) | ${own.filter((o) => o.k === 'ask').length} |`);
p(`| New views and hypotheses (none in the catalogue) | ${own.filter((o) => o.k === 'view').length}, ${own.filter((o) => o.pass.length).length} questions and views heard by someone else |`);
p(`| Own views that moved after they were formed | ${moved.length} held by ${new Set(moved.map((x) => x.m.id)).size} people; ${crossed.length} crossed between belief and doubt |`);
p(`| Common beliefs that moved | ${common} |`);
p(`| Actions the engine carried out or began | ${done.length}: ${tally(done.map(kindOf)).map(([k, n]) => `${k} ${n}`).join(', ')} |`);
p(`| Actions refused | ${acts.length - done.length + r.notes.filter((n) => n.what === 'try' && !n.ok).length}: ${tally([...acts.filter((n) => n.barred).map((n) => n.barred!), ...r.notes.filter((n) => n.what === 'try' && !n.ok).map((n) => n.why!)]).map(([k, n]) => `${k} ${n}`).join('; ')} |`);
p(`| Trials | ${trials.length} begun, ${trials.filter((x) => x.t.st === 'done').length} judged: ${trials.filter((x) => x.t.st === 'done' && x.t.got === x.t.expect).length} as expected, ${trials.filter((x) => x.t.st === 'done' && x.t.got !== x.t.expect).length} not |`);
p(`| Intentions (all sources) | ${plans.length}: ${tally(plans.map((x) => x.st)).map(([k, n]) => `${k} ${n}`).join(', ')} |`);
p(`| Relationships among them that moved by more than 5 of 100 | ${warmer} warmer, ${colder} colder |`);
p(`| Repeated dialogue | ${same} lines word for word, ${again} close to an earlier line (${((again / Math.max(1, L.length)) * 100).toFixed(1)}%). The engine refuses near-repeats within a talk by the same likeness test, so this does not count talk that goes round in circles in new words |`);
p(`| Time for one answer | ${(['muse', 'turn', 'after', 'try'] as const).map((k) => { const x = r.notes.filter((n) => n.what === k).map((n) => (n.ms ?? 0) / 1000); return `${k} ${pc(x, 0.5).toFixed(1)} s (95% under ${pc(x, 0.95).toFixed(1)})`; }).join(', ')} |`);
p(`| Model use | ${r.stats.calls} calls, ${r.stats.inTokens} tokens read, ${r.stats.outTokens} written, ${r.stats.failed} failed |`);
const U = r.usage; if (U.length) p(`| Hardware | model server: ${pc(U.map((x) => x.ramMB), 0.5)} MB RAM, ${pc(U.map((x) => x.gpuMB), 0.5)} MB GPU memory, GPU busy ${pc(U.map((x) => Math.min(100, x.load)), 0.5)}% (median), ${U[U.length - 1].cpuS} s of CPU time |`);
if (r.stepMs) p(`| One simulated day | ${r.stepMs.toFixed(1)} ms |`);
if (r.replay) p(`| Replay without a model | ${r.replay.applied} records, ${r.replay.refused} refused, ${r.replay.same ? 'the same world to the last byte' : 'DIFFERENT'} |`);
p(); p('## What the engine would not let them say'); p();
for (const [k, n] of tally(bad.map((n) => reason(n.why)))) p(`- ${k}: ${n}`);
p(); p('Examples:'); for (const n of bad.filter((x) => /never|heard of|called|number|has no/.test(x.why ?? '')).slice(0, 8)) p(`- ${n.why}`);
p(); p('## What they did about it'); p();
const when = r.notes.filter((n) => n.ok && n.act && !n.barred && n.act.k !== 'trial');
for (const n of when) p(`- **${name.get(n.who)}** ${n.act!.k === 'plan' ? `resolved on a ${kindOf(n)}` : kindOf(n)}${n.conv !== undefined ? `, after the talk about ${talks.find((v) => v.id === n.conv)?.subj ?? 'it'}` : ', after thinking alone'}`);
for (const m of r.minds) for (const x of m.life?.turns ?? []) if (x.t >= r.start) p(`- **${m.name}**'s days changed: ${x.more ? 'more' : 'less'} ${x.k}. “${x.why}”`);
p(); p('## Trials'); p();
for (const { m, t } of trials) p(`- **${m.name}** thought: “${own.find((o) => o.id === t.own)?.txt}” ${t.out ?? `Still under way (${t.did}, ${t.gauge}).`}`);
p(); p('## Conversations'); p();
for (const v of talks.slice().sort((x, y) => worth(y) - worth(x)).slice(0, N).sort((x, y) => x.id - y.id)) {
  p(`### Day ${v.t}: ${v.names[v.a]} went to ${v.names[v.b]} about ${v.subj}`); p();
  p(`Because: “${v.why}” It came from: ${(v.basis ?? []).map((b) => b.txt).join('; ')}.`); p();
  for (const l of v.lines) p(`> **${v.names[l.who]?.split(' ')[0] ?? l.who}**${['agree', 'disagree', 'doubt', 'unsure'].includes(l.act) ? ` (${l.act})` : ''}: ${l.txt}  `);
  p(); for (const o of v.out) p(`- ${o.txt}`); p();
}
const md = out.join('\n');
if (a[1]) writeFileSync(a[1], md); else console.log(md);
