// The Awakening: what people notice beyond their needs, and what comes to draw them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { BENT, feed, heldBents, skyOf, bentsText } from '../src/sim/mind/awaken';
import { layDay } from '../src/sim/mind/life';
import { mindOf } from '../src/sim/mind/mind';
import { run, stateHash } from './helpers';

const town = (over = {}): World => createWorld({ name: 'Wake', seed: 5, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 20, lives: true, ...over });

test('there is one sky: every observer, in any town, sees the same moon and the same rare things on the same night', () => {
  const a = town(), b = town({ name: 'Other' });
  for (let d = 0; d < 400; d += 7) assert.deepEqual(skyOf(a, d), skyOf(b, d));
  // and it turns: a full moon and a new moon in every thirty days, a night of falling stars every year
  const moons = Array.from({ length: 30 }, (_, d) => skyOf(a, d).moon);
  assert.ok(moons.includes('full') && moons.includes('new'));
  assert.ok(Array.from({ length: 120 }, (_, d) => skyOf(a, d).falling).some(Boolean));
});

test('people notice things beyond their needs, each from where they stand, and grow apart in what draws them', () => {
  const w = run(town(), 360), M = w.ext.mind!;
  const seen = M.minds.flatMap((m) => m.ep.filter((e) => e.wonder));
  assert.ok(seen.length > 200, `noticed ${seen.length}`);
  assert.ok(new Set(seen.map((e) => e.wonder)).size >= 8, 'many kinds of thing');
  // a sighting names only people of the person's own town
  for (const m of M.minds) {
    const c = w.cById.get(m.id); if (!c) continue;
    const s = w.sById.get(c.home)!;
    const strangers = w.citizens.filter((o) => o.home !== c.home && !(s._res ?? []).some((x) => x.id === o.id)).map((o) => o.name);
    for (const e of m.ep.filter((x) => x.wonder && w.tick - x.t < 30)) for (const n of strangers) if (n.length > 3 && !(s._res ?? []).some((x) => x.name === n)) assert.ok(!new RegExp(`\\b${n}\\b`).test(e.txt), `${c.name} saw ${n} from afar: ${e.txt}`);
  }
  // they differ: the strongest bents of the living are not all one kind
  const top = M.minds.filter((m) => w.cById.has(m.id) && m.bents?.length).map((m) => m.bents!.slice().sort((x, y) => y.v - x.v)[0].k);
  assert.ok(new Set(top).size >= 4, `strongest bents: ${top.join(' ')}`);
});

test('a bent once theirs claims their free hours, and is told to the model in their own words', () => {
  const w = run(town(), 30), M = w.ext.mind!, m = M.minds.find((x) => w.cById.has(x.id) && w.cById.get(x.id)!.prof !== 'child')!, c = w.cById.get(m.id)!;
  for (let i = 0; i < 40 && !heldBents(m).length; i++) { w.tick++; feed(w, M, m, c, 'music', 0.9, undefined, 'A bird sang five notes over and over at dusk'); }
  assert.equal(heldBents(m)[0]?.k, 'music');
  assert.match(bentsText(w, m), /songs and music/);
  let pursued = 0;
  for (let d = 0; d < 30; d++) { w.tick++; if (layDay(w, M, m, c).some((s) => s.k === 'pursue' && s.bent === 'music')) pursued++; }
  assert.ok(pursued >= 5, `pursued music on ${pursued} of 30 days`);
  assert.ok(M.feed.some((f) => f.k === 'interest' && f.who === m.id));
  assert.equal(BENT.music.doing, 'sings and plays on a pipe');
});

test('what people notice and come to care about survives a save, and the world goes on the same', () => {
  const w = run(town(), 200), M = w.ext.mind!;
  assert.ok(M.minds.some((m) => m.bents?.length));
  const back = deserializeWorld(serializeWorld(w));
  assert.equal(stateHash(back), stateHash(w));
  run(w, 20); run(back, 20);
  assert.equal(stateHash(back), stateHash(w));
  assert.ok(mindOf(back, M.minds[0].id));
});

import { circlesDay } from '../src/sim/mind/circles';
import { makeDay, worksDay, type Work } from '../src/sim/mind/works';
import { sortOf } from '../src/sim/mind/ponder';
import { submit } from '../src/sim/mind/record';

test('people come to questions from what they noticed, and to different answers to the same question', () => {
  const w = run(town(), 720), M = w.ext.mind!;
  const asks = (M.own ?? []).filter((o) => o.k === 'ask'), views = (M.own ?? []).filter((o) => o.k === 'view');
  assert.ok(asks.length >= 5, `${asks.length} questions`);
  for (const q of asks) assert.ok(q.basis.length && /^e\d+$/.test(q.basis[0].ref), 'each rests on something they noticed');
  const bySubj = new Map<string, Set<string>>();
  for (const v of views) { const S = bySubj.get(v.subj) ?? new Set(); S.add(v.txt); bySubj.set(v.subj, S); }
  assert.ok([...bySubj.values()].some((S) => S.size >= 2), 'two people hold different answers to one question');
  assert.equal(sortOf('The wandering star is a god walking among the others, watching us.'), 'faith');
  assert.equal(sortOf('The red star goes round on a path of its own, and comes back to the same place if one counts long enough.'), 'fact');
  assert.equal(sortOf('Happiness is being with the people you love, and nothing more.'), 'philosophy');
});

test('what someone makes is made of their own life; it passes to those who hear it, and dies with the last who knew it unless written', () => {
  const w = run(town(), 900), M = w.ext.mind!;
  const W = M.works ?? [];
  assert.ok(W.length >= 5, `${W.length} works`);
  for (const x of W) { const m = M.minds.find((y) => y.id === x.by); if (!m) continue; for (const id of x.from) { const e: { txt: string } | undefined = m.ep.find((y) => y.id === id); if (e) assert.ok(x.voice === 'model' || x.txt.toLowerCase().includes(e.txt.replace(/[.;,]+$/, '').toLowerCase()) || x.k === 'carving' || x.k === 'letter', `${x.title} keeps its maker's memory`); } }
  assert.ok(W.some((x) => x.knows.some(([, , how]) => how === 'learned')), 'someone learned a work they did not make');
  // the last who know an unwritten work die: it is lost
  const x = W.find((y) => !y.written && y.lost === undefined)!;
  for (const [id] of x.knows) { const c = w.cById.get(id); if (c) w.kill(c, 'a fever', { quiet: true }); }
  worksDay(w, M);
  assert.ok(x.lost !== undefined);
  // the model's words for a rough work are recorded, so a replay has them
  const y = W.find((z) => z.voice === 'rules' && z.lost === undefined && w.cById.has(z.by)) as Work;
  if (y) { assert.ok(submit(w, { k: 'work', id: y.id, txt: 'The moon came up over the hill / and I stood and watched it go.', title: 'The moon on the hill' }).ok); assert.equal(y.voice, 'model'); assert.ok(M.log.some((l) => l.k === 'work')); }
  void makeDay;
});

test('a circle forms from people who keep pursuing a bent together, and loses those whose bent fades', () => {
  const w = run(town(), 30), M = w.ext.mind!;
  const ppl = M.minds.filter((m) => w.cById.get(m.id)?.home === M.set && w.cById.get(m.id)!.prof !== 'child').slice(0, 3);
  for (const m of ppl) { const c = w.cById.get(m.id)!; for (let i = 0; i < 30; i++) feed(w, M, m, c, 'sky', 1, undefined, 'The stars'); for (const o of ppl) if (o !== m) { const S = m.soc[String(o.id)] ?? (m.soc[String(o.id)] = { trust: 0.5, n: 1, last: w.tick, said: [] }); S.n = Math.max(1, S.n); S.with = { sky: 4 }; } }
  while (w.tick % 5 !== 0) w.tick++;
  circlesDay(w, M);
  const x = (M.circles ?? []).find((y) => y.k === 'sky')!;
  assert.ok(x, 'a circle formed');
  assert.equal(x.name, 'those who watch the stars');
  assert.ok(ppl.every((m) => x.members.includes(m.id)));
  const gone = ppl[2]; gone.bents!.find((b) => b.k === 'sky')!.v = 0.05;
  w.tick++; circlesDay(w, M);
  assert.ok(!x.members.includes(gone.id) && x.left.some(([id, , why]) => id === gone.id && /no longer cares/.test(why)));
});
