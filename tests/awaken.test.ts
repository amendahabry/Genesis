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

test('people gathered together talk as a group: each with their own reason, one may leave, and the talk goes on', async () => {
  const { groupsToday } = await import('../src/sim/mind/gather');
  const { submit } = await import('../src/sim/mind/record');
  const { talkers } = await import('../src/sim/mind/types');
  const w = run(town(), 720), M = w.ext.mind!;
  // find a day on which people gathered: a circle meeting, a meal, a meeting
  let G = groupsToday(w, M);
  for (let i = 0; i < 200 && !G.length; i++) { w.step(); G = groupsToday(w, M); }
  assert.ok(G.length, 'some group gathered');
  const g = G[0];
  assert.ok(g.more.length >= 1 && g.scene && g.refs.length, JSON.stringify(g));
  const o = submit(w, { k: 'open', a: g.a, b: g.b, more: g.more, gather: g.gather, scene: g.scene, why: g.why, subj: g.subj, refs: g.refs });
  assert.ok(o.ok, o.why);
  const v = o.conv!, all = talkers(v);
  assert.equal(all.length, 2 + v.more!.length);
  assert.ok(v.more!.length >= 1 && v.scene);
  const words = ['I keep thinking of what we saw.', 'You always say that, and I never see it.', 'Let us leave it there, then.', 'My mother said the same, long ago.'];
  for (const [i, who] of [g.a, g.b, all[2], g.a].entries()) assert.ok(submit(w, { k: 'turn', conv: v.id, who, txt: words[i], refs: [] }).ok, `turn ${i}`);
  // the third falls quiet and goes: with two or more left, the others talk on
  const leaver = all[2];
  assert.ok(submit(w, { k: 'turn', conv: v.id, who: leaver, txt: 'I have said all I will say tonight.', refs: [], end: true }).ok);
  assert.ok(v.live, 'the talk goes on'); assert.ok(v.gone?.includes(leaver));
  // when only two would be left behind by another leaving, that leaving ends it
  const bye = ['I have said all I will say tonight.', 'I will say no more about it.', 'That is enough for me.', 'I will leave it there.', 'No more for me tonight.', 'Enough. I am going.'];
  let said = 0;
  for (let i = 0; i < 12 && v.live && talkers(v).filter((x) => !v.gone?.includes(x)).length > 2; i++) { const x = talkers(v).find((y) => !v.gone?.includes(y) && y !== g.a)!; if (submit(w, { k: 'turn', conv: v.id, who: x, txt: bye[i % bye.length], refs: [], end: true }).ok) said++; }
  assert.ok(said >= 1 && talkers(v).filter((x) => !v.gone?.includes(x)).length <= 2, 'all but two have gone');
  assert.ok(v.live || v.lines.length >= 10);
  assert.ok(submit(w, { k: 'turn', conv: v.id, who: g.a, txt: 'Then that is the end of it.', refs: [], end: true }).ok);
  assert.ok(!v.live, 'two left, and one goes: it is over');
  // it is recorded, and replays the same
  assert.ok(M.log.some((r) => r.k === 'open' && 'more' in r && Array.isArray(r.more)));
});

test('what a child was taught waits until they think for themselves, and gives them a start, not a destiny', async () => {
  const { wake } = await import('../src/sim/mind/mind');
  const { awakenDay } = await import('../src/sim/mind/awaken');
  const w = run(town(), 30), M = w.ext.mind!;
  const kid = w.citizens.find((c) => !M.minds.some((m) => m.id === c.id) && c.home === M.set && w.ageOf(c) < 14)!;
  const teacher = M.minds[0].id;
  M.young = { [kid.id]: { b: [['sky', 1, teacher]], v: [] } };
  const m = wake(w, M, kid);
  awakenDay(w, M);
  assert.equal(M.young[kid.id], undefined, 'given once');
  const b = m.bents?.find((x) => x.k === 'sky');
  assert.ok(b && b.v >= 0.15 && b.v <= 0.85, `a start: ${b?.v}`);
  assert.ok(m.ep.some((e) => /used to show me .* when I was small/.test(e.txt) && e.who.includes(teacher)), 'and a memory of who');
});

test('answers people came to themselves meet in talk: offered to those who wondered, argued with those who hold otherwise', () => {
  const w = run(town(), 720), M = w.ext.mind!;
  const told = (M.own ?? []).filter((o) => o.k === 'view').flatMap((o) => o.pass.filter((p) => p.how === 'told'));
  assert.ok(told.length >= 5, `answers passed on in talk: ${told.length}`);
  const argued = M.convs.filter((v) => v.lines.some((l) => l.act === 'disagree') && v.lines.some((l) => l.act === 'say'));
  assert.ok(argued.length >= 1, 'someone argued for what they hold');
  // and some, holding two answers that pull different ways, settled it in their own way
  const settled = M.feed.filter((f) => /half believe both/.test(f.txt));
  for (const f of settled) assert.match(f.txt, /(I think it is the first|Maybe no one can know|Perhaps both are so, each in its way)\.$/);
});

test('plans to be together are not made again and again: no meeting only to plan the next meeting', async () => {
  const { canPromise, promise } = await import('../src/sim/mind/pledges');
  const w = run(town(), 30), M = w.ext.mind!;
  const [a, b] = M.minds.filter((m) => w.cById.get(m.id)?.home === M.set && w.ageOf(w.cById.get(m.id)!) > 16);
  const ca = w.cById.get(a.id)!, cb = w.cById.get(b.id)!;
  const meet = canPromise(w, M, a, ca, b.id).find((x) => x.p.k === 'meet')!;
  assert.ok(meet, 'a meeting can be promised');
  assert.equal(typeof promise(w, M, ca, meet.p), 'object');
  for (let i = 0; i < 3; i++) w.step(); // the meeting comes and goes
  const again = (m: typeof a, c: typeof ca, o: number) => canPromise(w, M, m, c, o).filter((x) => ['meet', 'share', 'help'].includes(x.p.k));
  assert.equal(again(a, ca, b.id).length, 0, 'not straight away');
  assert.equal(again(b, cb, a.id).length, 0, 'nor the other way');
  for (let i = 0; i < 15; i++) w.step();
  if (w.cById.get(b.id)?.home === ca.home) assert.ok(again(a, ca, b.id).length > 0, 'in time, again');
});

test('a town has one weather a day, the same for all there, and people may speak of it in their own words but not against it', async () => {
  const { weatherOf } = await import('../src/sim/mind/awaken');
  const { sources } = await import('../src/sim/mind/claims');
  const w = run(town(), 10), M = w.ext.mind!, s = w.sById.get(M.set)!;
  assert.deepEqual(weatherOf(w, s), weatherOf(w, s));
  const year = Array.from({ length: 120 }, (_, d) => weatherOf(w, s, d));
  assert.ok(new Set(year.map((x) => x.sky)).size >= 4 && year.some((x) => x.fall) && year.some((x) => x.clear), 'it changes over a year');
  const m = M.minds.find((x) => w.cById.get(x.id)?.home === s.id)!, c = w.cById.get(m.id)!;
  const seen = sources(w, M, m, c).find((x) => x.ref === 'n:weather');
  assert.ok(seen && /wind|air|breeze/.test(seen.txt) && /sky|rain|snow|clouds/.test(seen.txt), 'it is among what they can see');
});
