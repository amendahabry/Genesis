// An unattended society: thinking people, a local language model, and nobody giving them orders.
//   npx tsx tools/mind-live.ts <out.json> [--minutes 60] [--day 45] [--minds 16] [--seed 42] [--warm 120] [--url http://127.0.0.1:8127/v1] [--pid <llama-server pid>]
//     [--save-every <minutes>]  write a full save to <out>.save.json that often (for long soaks), recording its size
//     [--resume <save.json>]    go on from such a save; the final replay still starts from day 0 with the whole record
// Days pass at a steady real-time pace (one every --day seconds) whether or not the model keeps
// up, as they do in the game. Everything accepted or refused is written down, and at the end the
// same world is replayed from its record with no model, to prove that the record is complete.
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createWorld } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { replay } from '../src/sim/mind/record';
import { fullName, nameOf } from '../src/sim/mind/mind';
import { MindService } from '../src/ai/service';
import { OpenAICompatible } from '../src/ai/provider';
import { Cognition, LIVE_BUDGET, type Note } from '../src/ai/cognition';
import type { Conversation } from '../src/sim/mind/types';

const a = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = a.indexOf(k); return i >= 0 ? a.splice(i, 2)[1] : d; };
const minutes = +opt('--minutes', '60'), day = +opt('--day', '45') * 1000, minds = +opt('--minds', '16'), seed = +opt('--seed', '42'), warm = +opt('--warm', '120'), url = opt('--url', 'http://127.0.0.1:8127/v1'), pid = +opt('--pid', '0');
const saveEvery = +opt('--save-every', '0') * 60_000, resume = opt('--resume', '');
const out = a[0] ?? 'test-output/llm/live.json';
const make = () => createWorld({ name: 'Live', seed, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds, lives: true });
const w = resume ? deserializeWorld(readFileSync(resume, 'utf8')) : make(), M = w.ext.mind!;
if (!resume) for (let i = 0; i < warm; i++) w.step();
const saves: { s: number; tick: number; bytes: number; ms: number }[] = [], errors: { s: number; msg: string }[] = [];
let savedAt = Date.now();
const start = w.tick, lore0 = structuredClone({ rel: M.minds.map((m) => [m.id, [...(w.cById.get(m.id)?.rel ?? [])]]), know: M.minds.map((m) => [m.id, m.know.map((b) => [b.i, b.c])]), n: M.n });
const provider = new OpenAICompatible(url);
const model = await provider.probe(AbortSignal.timeout(10_000));
const service = new MindService(provider, LIVE_BUDGET);
const notes: Note[] = [], convs = new Map<number, Conversation>();
const t0 = Date.now(), end = t0 + minutes * 60_000;
let dayAt = t0;
const cog = new Cognition(w, service, (n) => {
  notes.push(n);
  const who = nameOf(w, n.who);
  if (!n.ok) console.log(`   - ${n.what} ${who}: refused, ${n.why}`);
  else if (n.what === 'muse') console.log(`   . ${who} thinks: ${M.minds.find((m) => m.id === n.who)!.now.txt}${n.barred ? ` [could not act: ${n.barred}]` : ''}`);
  else if (n.what === 'turn') { const v = convs.get(n.conv!) ?? M.convs.find((x) => x.id === n.conv)!; const l = v.lines[v.lines.length - 1]; console.log(`     ${nameOf(w, l.who)} (${l.act}): ${l.txt}`); }
  else if (n.what === 'open') { const v = M.convs.find((x) => x.id === n.conv)!; console.log(`   > ${who} goes to ${nameOf(w, v.b)} about ${v.subj}`); }
  else if (n.what === 'try') console.log(`   * ${who}: ${[...M.feed].reverse().find((f) => f.who === n.who && f.k === 'intent')?.txt}`);
  else if (n.what === 'after') { const v = M.convs.find((x) => x.id === n.conv)!; for (const o of v.out.filter((x) => x.who === n.who)) console.log(`       = ${o.txt}`); if (n.barred) console.log(`       = could not act: ${n.barred}`); }
});
cog.hour = () => ((Date.now() - dayAt) / day) * 24;
const usage: { s: number; ramMB: number; gpuMB: number; cpuS: number; load: number }[] = [];
const measure = () => pid && execFile('powershell', ['-NoProfile', '-Command', `$p=Get-Process -Id ${pid}; $g=((Get-Counter '\\GPU Process Memory(pid_${pid}_*)\\Dedicated Usage' -ErrorAction SilentlyContinue).CounterSamples | Measure-Object CookedValue -Sum).Sum; $u=((Get-Counter '\\GPU Engine(pid_${pid}_*)\\Utilization Percentage' -ErrorAction SilentlyContinue).CounterSamples | Measure-Object CookedValue -Maximum).Maximum; "$($p.WorkingSet64) $g $($p.CPU) $u"`], { encoding: 'utf8' }, (_e, s) => { const x = (s ?? '').trim().split(/\s+/).map((y) => +y.replace(',', '.')); if (x.length >= 3) usage.push({ s: Math.round((Date.now() - t0) / 1000), ramMB: Math.round(x[0] / 1048576), gpuMB: Math.round(x[1] / 1048576), cpuS: Math.round(x[2]), load: Math.round(x[3] ?? 0) }); });
const save = (extra: object = {}) => writeFileSync(out, JSON.stringify({ model, saves, errors, resumed: resume || undefined, settings: w.settings, start, now: w.tick, seconds: Math.round((Date.now() - t0) / 1000), day: day / 1000, town: w.sById.get(M.set)?.name, stats: service.stats, n0: lore0.n, n: M.n, notes, usage, convs: [...convs.values()].map((v) => ({ ...v, names: Object.fromEntries([v.a, v.b, v.c].filter((x): x is number => x !== undefined).map((x) => [x, fullName(w, x)])) })), own: M.own, start_: lore0, minds: M.minds.map((m) => ({ ...m, name: fullName(w, m.id), prof: w.cById.get(m.id)?.prof, rel: [...(w.cById.get(m.id)?.rel ?? [])] })), lore: M.lore, log: M.log, pledges: M.pledges, secrets: M.secrets, feed: M.feed.filter((f) => f.t >= start), events: w.events.filter((e) => e.t >= start && e.set === M.set).map((e) => ({ t: e.t, txt: e.txt })), ...extra }));
console.log(`${model}: ${minds} minds in ${w.sById.get(M.set)?.name}, from day ${start}, a day every ${day / 1000} s, for ${minutes} minutes.`);
let sampled = 0, stepMs = 0, steps = 0;
while (Date.now() < end) {
  if (Date.now() - dayAt >= day) {
    dayAt += day;
    const t = performance.now(); try { w.step(); } catch (e) { errors.push({ s: Math.round((Date.now() - t0) / 1000), msg: `step: ${String((e as Error)?.stack ?? e).slice(0, 400)}` }); console.log(`   ! step: ${String(e)}`); } stepMs += performance.now() - t; steps++;
    console.log(`${w.dateStr()} (day ${w.tick}, ${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  try { cog.update(); } catch (e) { errors.push({ s: Math.round((Date.now() - t0) / 1000), msg: String((e as Error)?.stack ?? e).slice(0, 400) }); console.log(`   ! ${String(e)}`); }
  for (const v of M.convs) if (v.kind === 'own') convs.set(v.id, v);
  if (saveEvery && Date.now() - savedAt >= saveEvery) {
    savedAt = Date.now();
    const t = performance.now(), txt = serializeWorld(w);
    writeFileSync(out.replace(/\.json$/, '') + '.save.json', txt);
    saves.push({ s: Math.round((Date.now() - t0) / 1000), tick: w.tick, bytes: txt.length, ms: Math.round(performance.now() - t) });
    console.log(`   [saved day ${w.tick}: ${(txt.length / 1e6).toFixed(1)} MB in ${saves[saves.length - 1].ms} ms]`);
  }
  if (Date.now() - sampled > 60_000) { sampled = Date.now(); measure(); save(); }
  await new Promise((r) => setTimeout(r, 100));
}
cog.close(); cog.update();
const b = make(), r = replay(b, JSON.parse(JSON.stringify(M.log)), w.tick);
const same = serializeWorld(b) === serializeWorld(w);
save({ replay: { ...r, same }, stepMs: stepMs / Math.max(1, steps), world: serializeWorld(w) });
console.log(`\nReplayed ${r.applied} records (${r.refused} refused) with no model: ${same ? 'the same world, to the last byte' : 'DIFFERENT'}.`);
process.exit(0);
