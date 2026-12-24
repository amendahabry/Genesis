import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { replay, submit } from '../src/sim/mind/record';
import { mindOf, remember } from '../src/sim/mind/mind';
import { inCatalogue, surround } from '../src/sim/mind/own';
import { gauge, sway } from '../src/sim/mind/life';
import { HYP, TOPIC } from '../src/sim/mind/topics';
import { MindService } from '../src/ai/service';
import type { ChatReply, ChatRequest, Provider } from '../src/ai/provider';
import { Cognition, LIVE_BUDGET, afterTask, turnTask, type Note, str } from '../src/ai/cognition';
import type { Mind } from '../src/sim/mind/types';
import { decodeWorldCode, encodeWorldCode } from '../src/sim/worldcode';
import { digest, hourOf, worth } from '../src/ui/lives';
import { defaults, sanitize } from '../src/ui/settings';
import { run, stateHash } from './helpers';

const town = (over = {}): World => createWorld({ name: 'Own', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true, ...over });
const here = (w: World): Mind[] => { const M = w.ext.mind!; return M.minds.filter((m) => { const c = w.cById.get(m.id); return m.awake && c && c.home === M.set && !c.trip && c.army === undefined && c.migration === undefined && c.disease === 0 && w.ageOf(c) > 18; }); };
const ep = (m: Mind) => `e${m.ep[m.ep.length - 1].id}`;
const soon = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const seeded = (s = 1) => () => ((s = (s * 48271) % 2147483647) / 2147483647);

test('a day is laid out in hours, from waking to sleep, and resolving changes it', () => {
  const w = run(town(), 40), M = w.ext.mind!;
  const m = here(w).find((x) => w.cById.get(x.id)!.prof === 'farmer')!, c = w.cById.get(m.id)!;
  const S = m.life!.day.slots;
  assert.equal(m.life!.day.t, w.tick);
  assert.equal(S[0].k, 'wake'); assert.equal(S[S.length - 1].k, 'sleep');
  assert.ok(S.some((x) => x.k === 'work') && S.filter((x) => x.k === 'eat').length === 3);
  for (let i = 1; i < S.length; i++) assert.ok(S[i].h >= S[i - 1].h);
  const count = (v: World) => { let n = 0; for (let d = 0; d < 60; d++) { v.step(); n += mindOf(v, m.id)?.life?.day.slots.filter((x) => x.k === 'wander').length ?? 0; } return n; };
  const b = deserializeWorld(serializeWorld(w));
  assert.ok(submit(b, { k: 'muse', who: c.id, thought: 'I ought to look about me more.', refs: [ep(m)], act: { k: 'habit', a: 'wander', more: true } }).ok);
  assert.equal(mindOf(b, c.id)!.life!.turns.length, 1);
  assert.ok(count(b) > count(w) + 5, 'a habit taken up is kept up');
  void M;
});

test('worlds without daily lives carry nothing of them', () => {
  const w = run(town({ lives: undefined }), 60);
  assert.equal(w.ext.mind!.life, undefined);
  assert.ok(w.ext.mind!.minds.every((m) => !m.life && !m.trace && !m.views));
});

test('a thought must rest on something in that mind, and may not report what the person has no ground for', () => {
  const w = run(town(), 60), [a, b] = here(w), c = w.cById.get(a.id)!;
  const only = b.ep.find((e) => !a.ep.some((x) => x.id === e.id))!;
  const muse = (thought: string, refs = [ep(a)], more = {}) => submit(w, { k: 'muse', who: a.id, thought, refs, ...more });
  const before = serializeWorld(w);
  assert.match(muse('The evenings are long.', [`e${only.id}`]).why!, /rested on nothing/);
  assert.match(muse('The evenings are long.', ['e999999', 'x3', '']).why!, /rested on nothing/);
  assert.match(muse('I keep thinking of what Zorblat told me.').why!, /called Zorblat/);
  assert.match(muse('There are 4381 stones in the wall.').why!, /number/);
  assert.match(muse('A great earthquake broke our houses.').why!, /has not heard of a disaster/);
  assert.match(muse('I saw two foxes carry a lantern over the wall.').why!, /never saw or heard/);
  if (!c.children.length) assert.match(muse('My daughter laughs at me.').why!, /no daughter/);
  assert.match(muse('All is well.', [ep(a)], { view: { txt: 'The army of Krell took our grain.', subj: 'grain' } }).why!, /Krell|war/);
  assert.equal(serializeWorld(w), before, 'nothing that was refused left a trace');
});

test('a mistaken view is theirs to hold, and changes nothing but their mind', () => {
  const w = run(town(), 60), a = here(w)[0], M = w.ext.mind!;
  const world = () => { const x = JSON.parse(serializeWorld(w)); delete x.ext.mind; return JSON.stringify(x); };
  const was = world(), n0 = M.own?.length ?? 0, v0 = a.views?.length ?? 0, q0 = a.asks?.length ?? 0; // questions they came to on their own, from what they noticed
  const r = submit(w, { k: 'muse', who: a.id, thought: 'Perhaps the crows carry the cold in under their wings.', refs: [ep(a)], view: { txt: 'The crows carry the cold in under their wings.', subj: 'crows and cold' }, ask: { txt: 'Where do the crows sleep when the snow lies deep?', subj: 'crows' } });
  assert.ok(r.ok); assert.equal(r.made!.length, 2);
  assert.equal(world(), was);
  assert.equal(M.own!.length, n0 + 2); assert.equal(a.views!.length, v0 + 1); assert.equal(a.asks!.length, Math.min(12, q0 + 1));
  assert.equal(inCatalogue(M.own![n0].txt, true), undefined);
  // what the catalogue already holds is not called new
  const [, h] = [...HYP][0];
  const n = M.own!.length;
  assert.ok(submit(w, { k: 'muse', who: a.id, thought: 'It comes back to me again.', refs: [ep(a)], view: { txt: h.h.txt, subj: 'that' }, ask: { txt: TOPIC.gods.q[0], subj: 'gods' } }).ok);
  assert.equal(M.own!.length, n);
});

test('a talk is held turn by turn between the two who are in it, and ends', () => {
  const w = run(town(), 60), [a, b, d] = here(w);
  assert.equal(submit(w, { k: 'open', a: a.id, b: b.id, why: 'The smoke went straight up this morning.', subj: 'the smoke', refs: [] }).ok, false);
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'The smoke went straight up this morning.', subj: 'the smoke', refs: ['n:season'] }).conv!;
  assert.ok(v.live);
  assert.equal(submit(w, { k: 'open', a: d.id, b: b.id, why: 'I want a word.', subj: 'a word', refs: ['n:season'] }).ok, false, 'one talk at a time');
  const say = (who: number, txt: string, more = {}) => submit(w, { k: 'turn', conv: v.id, who, txt, refs: ['n:season'], ...more });
  assert.ok(say(a.id, 'Did you see how the smoke stood this morning?').ok);
  assert.equal(say(a.id, 'Well, did you?').ok, false);
  const t = mindOf(w, b.id)!.soc[a.id]?.trust;
  assert.ok(say(b.id, 'I saw it. I do not think it means anything.', { stance: 'disagree' }).ok);
  assert.ok((mindOf(w, b.id)!.soc[a.id].trust) < (t ?? 1));
  assert.equal(submit(w, { k: 'after', conv: v.id, who: a.id, mem: 'We spoke of smoke.', warm: 1 }).ok, false, 'not before it is over');
  assert.ok(say(a.id, 'Then we shall see.', { end: true }).ok);
  assert.equal(v.live, false); assert.equal(say(b.id, 'Wait.').ok, false);
  const rel = w.cById.get(a.id)!.rel.get(b.id) ?? 0;
  assert.ok(submit(w, { k: 'after', conv: v.id, who: a.id, mem: 'We spoke of the smoke, and they made nothing of it.', warm: -2 }).ok);
  assert.ok((w.cById.get(a.id)!.rel.get(b.id) ?? 0) < rel);
  assert.equal(submit(w, { k: 'after', conv: v.id, who: a.id, mem: 'Again.', warm: 2 }).ok, false);
  assert.equal(submit(w, { k: 'after', conv: v.id, who: d.id, mem: 'I was there.', warm: 2 }).ok, false);
  run(w, 6);
  assert.ok(mindOf(w, b.id)!.ep.some((e) => e.conv === v.id), 'the other keeps the bare fact of it');
});

test('a prompt holds nothing of the other’s mind', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w);
  remember(w, M, b, { k: 'event', txt: 'I hid the blue stone under the hearth', v: -0.5, w: 1, who: [] });
  sway(w, M, b, (M.own = [{ id: M.next++, k: 'view', by: b.id, t: w.tick, txt: 'Someone will find the blue stone', subj: 'stone', topic: 'riches', basis: [], pass: [] }])[0].id, 0.5, 'x');
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'The smoke went straight up this morning.', subj: 'a blue stone', refs: ['n:season'] }).conv!;
  const before = serializeWorld(w);
  const qa = turnTask(w, v, a.id, seeded())!.build()!, qb = turnTask(w, v, b.id, seeded());
  assert.doesNotMatch(qa.user + qa.system, /hearth|will find the blue/);
  assert.equal(serializeWorld(w), before, 'building a prompt changes nothing');
  submit(w, { k: 'turn', conv: v.id, who: a.id, txt: 'Do you know of a blue stone?', refs: ['n:season'] });
  assert.match(qb!.build()!.user, /hearth/, 'while the one who knows has it before them');
  submit(w, { k: 'turn', conv: v.id, who: b.id, txt: 'I know nothing of it.', refs: [], end: true });
  assert.doesNotMatch(afterTask(w, v, a.id)!.build()!.user, /hearth/);
});

test('a trial of their own is run by the world, judged fairly, and moves the view it came from', () => {
  const w = run(town(), 60);
  let seen = 0;
  for (const m of here(w).slice(0, 8)) {
    const c = w.cById.get(m.id)!;
    m.views = []; // one with no idea of their own yet (talk may already have given them someone else's)
    const bad = submit(w, { k: 'muse', who: c.id, thought: 'I could try it.', refs: [ep(m)], act: { k: 'trial', did: 'wander', gauge: 'spirits', expect: 'more', days: 12 } });
    assert.ok(bad.ok); assert.match(bad.barred!, /no idea of their own/);
    const r = submit(w, { k: 'muse', who: c.id, thought: 'I could find out whether walking lifts me.', refs: [ep(m)], view: { txt: `A walk at dusk lifts whoever takes it, and ${c.name} most of all.`, subj: 'walking at dusk' }, act: { k: 'trial', did: 'wander', gauge: 'spirits', expect: 'more', days: 12 } });
    assert.equal(r.barred, undefined);
    assert.match(submit(w, { k: 'try', who: c.id, own: r.made![0], act: { k: 'trial', did: 'watch', gauge: 'spirits', expect: 'more', days: 12 } }).why!, /already finding that out/);
    assert.equal(gauge(w, c, 'spirits', {}), c.happy);
  }
  assert.match(submit(w, { k: 'muse', who: here(w)[0].id, thought: 'And for years on end.', refs: ['n:season'], act: { k: 'trial', did: 'pray', gauge: 'body', expect: 'more', days: 900 } }).barred!, /5 to 40/);
  run(w, 1);
  for (const m of here(w)) if (m.trials?.length) assert.ok(m.life!.day.slots.some((x) => x.k === 'wander'), 'they do what they said');
  run(w, 13);
  for (const m of w.ext.mind!.minds) for (const t of m.trials ?? []) if (t.st === 'done') {
    seen++;
    const v = m.views!.find((x) => x.i === t.own)!, L = v.log;
    assert.ok(t.out && t.got && t.obs.length >= 12);
    assert.ok(t.got === t.expect ? L[L.length - 1].c > L[L.length - 2].c : L[L.length - 1].c < L[L.length - 2].c);
    assert.ok(m.ep.some((e) => e.k === 'trial' && e.txt === t.out));
  }
  assert.ok(seen >= 3);
});

/** A stand-in for a model that answers whatever shape it is asked for. */
class Fake implements Provider {
  name = 'fake'; n = 0; asked: ChatRequest[] = [];
  async probe() { return 'fake'; }
  async complete(q: ChatRequest): Promise<ChatReply> {
    this.asked.push(q); const n = ++this.n; await soon();
    const P = (q.schema as { properties: Record<string, { enum?: string[] }> }).properties, w = ['otter', 'ladder', 'smoke', 'basket', 'echo', 'shadow', 'pebble', 'feather', 'kettle', 'thistle', 'candle', 'hollow'], x = w[n % 12], y = w[(n * 5 + (n / 12 | 0)) % 12];
    const r: Record<string, unknown> = {};
    for (const k in P) r[k] = k === 'from' ? [1] : k === 'question' ? `Why does the ${x} never stand beside the ${y}?` : k === 'idea' ? `The ${x} belongs with the ${y}.` : k === 'subject' ? `${x} and ${y}` : k === 'warmth' ? 1 : k === 'leave' ? n % 3 === 0 : P[k].enum ? P[k].enum![n % P[k].enum!.length] : `I keep turning over the ${x} and the ${y} in my head.`;
    return { text: JSON.stringify(r), inTokens: 100, outTokens: 30 };
  }
}

test('left alone with a model they think, meet, talk and act, and the record alone gives the same world', async () => {
  const w = run(town(), 60), M = w.ext.mind!, notes: Note[] = [], f = new Fake();
  const cog = new Cognition(w, new MindService(f, { ...LIVE_BUDGET, perMinute: 1e6 }), (n) => notes.push(n), seeded());
  for (let i = 0; i < 1200; i++) { cog.update(); if (i % 40 === 39) w.step(); await soon(); }
  cog.close();
  const ok = (k: Note['what']) => notes.filter((n) => n.what === k && n.ok).length;
  assert.ok(ok('muse') > 5 && ok('open') > 2 && ok('turn') > 8 && ok('after') > 2, JSON.stringify(notes.slice(-8)));
  assert.ok(notes.some((n) => n.act && n.ok && !n.barred), 'something was resolved');
  assert.ok(M.own!.length > 4);
  for (const v of M.convs) if (v.kind === 'own') { assert.ok(v.lines.length <= 10); for (let i = 1; i < v.lines.length; i++) assert.notEqual(v.lines[i].who, v.lines[i - 1].who); }
  const log = JSON.parse(JSON.stringify(M.log)), b = town(), r = replay(b, log, w.tick);
  assert.equal(r.refused, 0); assert.equal(r.applied, log.length);
  assert.equal(stateHash(b), stateHash(w));
  // a save made in the middle goes on as the original does
  const c = deserializeWorld(serializeWorld(w)); run(c, 20); run(w, 20);
  assert.equal(stateHash(c), stateHash(w));
});

test('an answer that comes too late is not used, and a silent model ends the talk and not the town', async () => {
  const w = run(town(), 60), [a, b] = here(w), M = w.ext.mind!;
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'The smoke went straight up.', subj: 'the smoke', refs: ['n:season'] }).conv!;
  const t = turnTask(w, v, a.id, seeded())!; t.build();
  submit(w, { k: 'close', conv: v.id, why: 'rain' });
  assert.ok('no' in t.read({ from: [1], say: 'Did you see the smoke?', subject: 'smoke' }));
  const notes: Note[] = [], dead: Provider = { name: 'x', probe: async () => 'x', complete: async () => { throw new Error('gone'); } };
  const u = submit(w, { k: 'open', a: a.id, b: b.id, why: 'The smoke went straight up.', subj: 'the smoke', refs: ['n:season'] }).conv!;
  const cog = new Cognition(w, new MindService(dead, LIVE_BUDGET), (n) => notes.push(n), seeded());
  for (let i = 0; i < 20; i++) { cog.update(); await soon(2); }
  run(w, 4); cog.update(); cog.close();
  assert.equal(u.live, false); assert.ok(M.n.convs > 0);
  run(w, 30);
});

test('the hours of a lived day, its digest, and a world code that says people live by the day', () => {
  let prev = -1;
  for (let x = 0; x < 0.9; x += 0.05) { const h = hourOf(x); assert.ok(h > prev && h >= 5 && h <= 22.5); prev = h; }
  assert.ok(hourOf(1) > 4.9 && hourOf(1) < 5.1);
  assert.equal(sanitize({ liveDay: 7, speak: 'yes' }).liveDay, defaults().liveDay); assert.equal(sanitize({ liveDay: 240 }).liveDay, 240);
  const w = run(town(), 60), [a, b] = here(w);
  assert.equal(decodeWorldCode(encodeWorldCode(w.settings))!.lives, true);
  assert.equal(decodeWorldCode(encodeWorldCode({ ...w.settings, lives: undefined }))!.lives, undefined);
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'The smoke went straight up.', subj: 'the smoke', refs: ['n:season'] }).conv!;
  submit(w, { k: 'turn', conv: v.id, who: a.id, txt: 'Did you see the smoke?', refs: [] });
  submit(w, { k: 'turn', conv: v.id, who: b.id, txt: 'It means nothing.', refs: [], stance: 'disagree', end: true });
  const D = digest(w);
  assert.ok(D[0].t === w.tick && D[0].best.includes(v)); assert.ok(worth(v) > 0.5);
  for (const d of D) for (const x of d.best) assert.notEqual(x.kind, 'smalltalk');
});

test('someone goes to see how things are, and gives what they can spare; nothing appears from nowhere', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), c = w.cById.get(a.id)!, o = w.cById.get(b.id)!, s = w.sById.get(c.home)!;
  const act = (x: object) => submit(w, { k: 'muse', who: a.id, thought: 'I ought to do something about it.', refs: ['n:season'], act: x as never });
  s.stock.food = 0;
  assert.equal(act({ k: 'look', at: 'stores' }).barred, undefined);
  assert.match(a.ep[a.ep.length - 1].txt, /all but empty/);
  assert.match(act({ k: 'look', at: 'stores' }).barred!, /only lately/);
  assert.match(act({ k: 'look', at: 'the moon' }).barred!, /not something/);
  c.food = 20; const all = c.food + o.food, r = o.rel.get(c.id) ?? 0;
  assert.equal(act({ k: 'give', what: 'food', who: o.id }).barred, undefined);
  assert.equal(c.food + o.food, all); assert.ok(c.food < 20 && (o.rel.get(c.id) ?? 0) > r);
  c.food = 2; assert.match(act({ k: 'give', what: 'food', who: o.id }).barred!, /no food to spare/);
  assert.match(act({ k: 'give', what: 'food', who: 999999 }).barred!, /no one of that name/);
  assert.ok(M.log.length >= 6);
});

test('words that ran into their length limit end at a whole sentence or a whole word', () => {
  const one = 'The stores are full of grain and yet the huts stand empty all along the road to the river.';
  assert.equal(str(`${one} I worry because the gods are a`), one);
  assert.equal(str(`${'the grain and '.repeat(9)}the ri`), `${'the grain and '.repeat(9)}the…`);
  assert.equal(str(' A short  one '), 'A short one');
});

test('promises are offered once a talk turns to doing something, and one promise ends the offers in that talk', () => {
  const w = run(town(), 60), [a, b] = here(w);
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'The red star sat low over the hills.', subj: 'the red star', refs: ['n:season'] }).conv!;
  submit(w, { k: 'turn', conv: v.id, who: a.id, txt: 'Did you see the red star last night?', refs: ['n:season'] });
  const idle = turnTask(w, v, b.id, seeded())!.build()!;
  assert.equal((idle.schema as { properties: Record<string, unknown> }).properties.promise, undefined, 'talk of the sky offers no promise');
  assert.doesNotMatch(idle.user, /give your word/);
  submit(w, { k: 'turn', conv: v.id, who: b.id, txt: 'I saw it. My fields need work and I could use a hand.', refs: [] });
  const t = turnTask(w, v, a.id, seeded())!, q = t.build()!;
  const offer = (q.schema as { properties: Record<string, { enum?: string[] }> }).properties.promise?.enum?.find((x) => x !== 'nothing');
  assert.ok(offer, 'once help is wanted, a promise is offered');
  const r = t.read({ from: [1], stance: 'agree', say: `I will ${offer!.replace(/^(\w+) \S+/, '$1 you')}.`, subject: 'the fields', promise: offer });
  assert.ok('ok' in r); submit(w, r.ok);
  submit(w, { k: 'turn', conv: v.id, who: b.id, txt: 'Good, then come tomorrow and help me with the work.', refs: [] });
  const after = turnTask(w, v, a.id, seeded())!.build()!;
  assert.equal((after.schema as { properties: Record<string, unknown> }).properties.promise, undefined, 'no second promise in the same talk');
});
