// A demonstration: one conversation, what was remembered of it, and what it changed.
//   npx tsx tools/mind-demo.ts [seed]
// It lets a community live until somebody, of their own accord, begins a conversation that
// moves one of the two to act. Then it goes back to the morning of that day, keeps the two
// from talking, and lets the same world run on, to see whether the same thing happens anyway.
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { fullName, mindOf, nameOf } from '../src/sim/mind/mind';
import type { Conversation, Intention } from '../src/sim/mind/types';

export interface Demo { conv: Conversation; actor: number; plan: Intention; before: string; world: World }
const ACTS = new Set(['rest', 'spare', 'petition']);

export function findDemo(seed: number, maxDays = 1400): Demo | undefined {
  let w = createWorld({ name: 'Demo', seed, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 24 });
  for (let d = 0; d < maxDays; d++) {
    const M = w.ext.mind!;
    const before = serializeWorld(w), last = M.convs[M.convs.length - 1]?.id ?? 0;
    w.step();
    for (const conv of M.convs) {
      if (conv.id <= last) continue;
      const o = conv.out.find((x) => x.k === 'intent' && conv.kind !== 'deal');
      const plan = o && mindOf(w, o.who)!.plans.find((p) => p.id === o.ref && ACTS.has(p.k));
      if (o && plan) {
        // follow it: only an intention that is carried through will do
        const on = deserializeWorld(serializeWorld(w));
        for (let k = 0; k < 130; k++) on.step();
        const then = mindOf(on, o.who)?.plans.find((p) => p.id === plan.id);
        if (then?.st === 'done') return { conv, actor: o.who, plan, before, world: w };
      }
    }
  }
  return undefined;
}

/** The same world from the same morning, with the two kept from talking for a number of days. */
export function without(d: Demo, days: number, hush: number): World {
  const w = deserializeWorld(d.before);
  w._hush = new Set([d.conv.a, d.conv.b]);
  for (let k = 0; k < days; k++) { if (k === hush) w._hush = undefined; w.step(); }
  return w;
}

if (process.argv[1]?.endsWith('mind-demo.ts')) {
  const d = findDemo(+(process.argv[2] ?? 42));
  if (!d) { console.log('No such conversation in this world.'); process.exit(1); }
  const { world: w, conv, actor } = d, P = console.log;
  P(`${w.dateStr()}, ${w.sById.get(conv.set)!.name}. ${fullName(w, conv.a)} began to talk with ${fullName(w, conv.b)}, because: ${conv.why}.\n`);
  for (const l of conv.lines) P(`  ${nameOf(w, l.who)}: ${l.txt}`);
  P('\nWhat it changed:'); for (const o of conv.out) P(`  - ${o.txt}`);
  P('\nWhat each remembers of it:');
  for (const id of [conv.a, conv.b]) P(`  ${nameOf(w, id)}: ${mindOf(w, id)!.ep.find((e) => e.conv === conv.id)?.txt}`);
  const c = w.cById.get(actor)!, tile = c.workTile;
  P(`\nWhat ${c.name} did then (meant to: ${d.plan.txt}):`);
  let st = '', at = tile;
  for (let k = 0; k < 130; k++) {
    w.step();
    const p = mindOf(w, actor)?.plans.find((x) => x.id === d.plan.id);
    if (p && p.st !== st) { st = p.st; P(`  ${w.dateStr()} (day ${w.tick - conv.t}): ${st}${p.out ? `. “${p.out}”` : ''}`); }
    if (c.workTile !== at) { P(`  day ${w.tick - conv.t}: works ${c.workTile < 0 ? 'nowhere' : `the land at ${c.workTile % w.T.W},${(c.workTile / w.T.W) | 0}`} instead of ${at % w.T.W},${(at / w.T.W) | 0}`); at = c.workTile; }
  }
  for (const v of w.ext.mind!.convs) if (v.t > conv.t && (v.a === actor || v.b === actor) && v.kind === 'report' && v.topic === conv.topic) { P(`\n${w.dateStr(v.t)}, ${nameOf(w, v.a)} went back to ${nameOf(w, v.b)}:`); for (const l of v.lines) P(`  ${nameOf(w, l.who)}: ${l.txt}`); }
  P('\nThe same morning again, with the two kept from talking:');
  for (const hush of [1, 60]) {
    const x = without(d, 60, hush), p = mindOf(x, actor)?.plans.filter((q) => q.k === d.plan.k && q.t >= conv.t) ?? [];
    P(`  for ${hush === 1 ? 'that day' : `${hush} days`}: after 60 days ${c.name} ${p.length ? `came to it another way, on day ${p[0].t - conv.t} (${p[0].why})` : 'had formed no such intention'}.`);
  }
}
