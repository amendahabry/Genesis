import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { cleanName, knownAs, nameIn, parseSay, type Say } from '../src/sim/mind/player';
import { replay, submit } from '../src/sim/mind/record';
import { mindOf, social } from '../src/sim/mind/mind';
import { slotAt } from '../src/sim/mind/life';
import { TRAVELLER, VOICE, type Conversation, type Mind } from '../src/sim/mind/types';
import type { Citizen } from '../src/sim/types';
import { run, stateHash } from './helpers';
import { sayTask, wordsTask } from '../src/ai/tasks';

// ─── The Embodied World 7: meeting the inhabitants ───────────────────────────
// What one asks the people one meets, and what they can and cannot know in answering.

const town = (): World => createWorld({ name: 'Here', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true });
const say = (w: World, s: Say): Conversation => { const r = submit(w, { k: 'say', say: s }); assert.ok(r.ok, r.why); return r.conv!; };
const words = (v: Conversation) => v.lines.filter((l) => l.who === v.b).map((l) => l.txt).join(' ');
const minds = (w: World) => w.ext.mind!.minds.filter((m) => m.awake && w.cById.has(m.id));
const cit = (w: World, m: Mind) => w.cById.get(m.id)!;
const trust = (w: World, m: Mind, from: number, t: number) => { social(w, m, from).trust = t; };

test('a stranger has no name until they give one, and it is remembered and saved', () => {
  const w = run(town(), 20), m = minds(w)[0], c = cit(w, m);
  trust(w, m, TRAVELLER, 0.5);
  const first = words(say(w, { from: TRAVELLER, to: c.id, act: 'greet' }));
  assert.match(first, /not from here/);
  assert.equal(knownAs(w, c, m, TRAVELLER), undefined);
  const told = words(say(w, { from: TRAVELLER, to: c.id, act: 'introduce', txt: 'My name is wren' }));
  assert.match(told, /Wren\. I will remember it/);
  assert.equal(social(w, m, TRAVELLER).called, 'Wren');
  run(w, 30);
  // what they remember of the last meeting is said to the one it was with
  assert.match(words(say(w, { from: TRAVELLER, to: c.id, act: 'greet' })), /You again, Wren\. You told me your name\. I remember/);
  // the name is kept with the world
  const back = deserializeWorld(serializeWorld(w));
  assert.equal(knownAs(back, back.cById.get(c.id)!, mindOf(back, c.id)!, TRAVELLER), 'Wren');
  // and what they remember of it names the traveller as they now know them
  assert.ok(m.ep.some((e) => e.k === 'talk' && e.who.includes(TRAVELLER) && /The traveller Wren/.test(e.txt)));
});

test('a voice with no body is not taken for anyone, and townspeople know only those they have had to do with', () => {
  const w = run(town(), 20), [a] = minds(w), ca = cit(w, a);
  // someone of the world the first has never had to do with: no feeling, no kin, never spoken, not remembered
  const cb = [...w.cById.values()].find((o) => o.id !== ca.id && !ca.rel.has(o.id) && !a.soc[String(o.id)] && !a.ep.some((e) => e.who.includes(o.id)) && ca.spouse !== o.id && !ca.parents.includes(o.id) && !ca.children.includes(o.id))!;
  assert.ok(cb);
  // the first time, a voice is greeting enough: not "Who is there?" and "Good day" at once
  const hi = say(w, { from: VOICE, to: ca.id, act: 'greet' }).lines.filter((l) => l.who === ca.id);
  assert.ok(hi.length === 1 && hi[0].act === 'awe', hi.map((l) => l.txt).join(' '));
  const v = words(say(w, { from: VOICE, to: ca.id, act: 'name' }));
  assert.match(v, new RegExp(`${ca.name}.*Who is it that asks`));
  // brought to them (a newcomer to the town), they are not known by name
  cb.x = ca.x; cb.y = ca.y; cb.home = ca.home;
  trust(w, a, cb.id, 0.5);
  const g = words(say(w, { from: cb.id, to: ca.id, act: 'greet' }));
  assert.match(g, /I do not think we have met/);
  assert.doesNotMatch(g, new RegExp(`\\b${cb.name}\\b`));
  // talking does not tell a name, nor do dealings after: known by face, until they give it
  ca.rel.set(cb.id, 20);
  assert.doesNotMatch(words(say(w, { from: cb.id, to: ca.id, act: 'greet' })), new RegExp(`\\b${cb.name}\\b`));
  say(w, { from: cb.id, to: ca.id, act: 'introduce', name: cb.name });
  assert.match(words(say(w, { from: cb.id, to: ca.id, act: 'greet' })), new RegExp(`${cb.name}`));
  // someone they already had to do with is known by name from the first
  const old = [...ca.rel.keys()].find((o) => o !== cb.id && w.cById.has(o) && !a.soc[String(o)]?.anon);
  if (old !== undefined) { const co = w.cById.get(old)!; co.x = ca.x; co.y = ca.y; co.home = ca.home; trust(w, a, old, 0.5); assert.match(words(say(w, { from: old, to: ca.id, act: 'greet' })), new RegExp(`${co.name}`)); }
});

test('asked about others, they tell only what they know: kin as kin, strangers as strangers', () => {
  const w = run(town(), 40);
  const all = minds(w).map((m) => cit(w, m));
  const parent = all.find((c) => c.children.some((k) => w.cById.has(k)));
  assert.ok(parent, 'someone in the town has a living child');
  const kid = parent.children.find((k) => w.cById.has(k))!;
  trust(w, mindOf(w, parent.id)!, TRAVELLER, 0.6);
  assert.match(words(say(w, { from: TRAVELLER, to: parent.id, act: 'opinion', who: kid })), new RegExp(`${w.cById.get(kid)!.name} is my (son|daughter)`));
  // someone of the same town they have never had to do with
  const res = w.sById.get(parent.home)!._res!;
  const stranger = res.find((o) => o.id !== parent.id && !parent.rel.has(o.id) && !parent.children.includes(o.id) && !parent.parents.includes(o.id) && parent.spouse !== o.id);
  if (stranger) assert.match(words(say(w, { from: TRAVELLER, to: parent.id, act: 'opinion', who: stranger.id })), /could not tell you/);
});

test('asked their name, what they are doing, about their family and what troubles them, they answer from their own lives', () => {
  const w = run(town(), 40), M = w.ext.mind!;
  const m = minds(w).find((x) => { const c = cit(w, x); return c.prof !== 'child' && c.prof !== 'idle' && c.prof !== 'elder' && x.life?.day.slots.some((s) => s.k === 'work'); })!;
  assert.ok(m, 'a working adult');
  const c = cit(w, m);
  trust(w, m, TRAVELLER, 0.6);
  // the name, and a question back to a stranger
  const n = words(say(w, { from: TRAVELLER, to: c.id, act: 'name' }));
  assert.match(n, new RegExp(`${c.name}`)); assert.match(n, /what do they call you/);
  // what they are doing comes from their day at that hour
  const work = m.life!.day.slots.find((s) => s.k === 'work')!;
  const d = words(say(w, { from: TRAVELLER, to: c.id, act: 'doing', h: work.h + 0.2 }));
  assert.equal(slotAt(m.life!.day.slots, work.h + 0.2)!.k, 'work');
  assert.match(d, /I am (working|fishing|hunting|cutting|digging|at |seeing|tending)/);
  const sleep = m.life!.day.slots.find((s) => s.k === 'sleep')!;
  assert.match(words(say(w, { from: TRAVELLER, to: c.id, act: 'doing', h: sleep.h + 0.5 })), /asleep|Sleeping/);
  // without the hour (the days not played by the hour): what they do in general
  assert.match(words(say(w, { from: TRAVELLER, to: c.id, act: 'doing' })), /most days/);
  // the family, in detail to someone trusted, and not to a stranger they are wary of
  const fam = all(w).find((x) => x.spouse >= 0 && w.cById.has(x.spouse) && mindOf(w, x.id)?.awake);
  if (fam) {
    const fm = mindOf(w, fam.id)!;
    trust(w, fm, TRAVELLER, 0.6);
    const open = words(say(w, { from: TRAVELLER, to: fam.id, act: 'family' }));
    assert.match(open, new RegExp(`My (wife|husband) is ${w.cById.get(fam.spouse)!.name}`));
    trust(w, fm, TRAVELLER, 0.2);
    const shut = words(say(w, { from: TRAVELLER, to: fam.id, act: 'family' }));
    assert.match(shut, /stranger needs to know/);
    assert.doesNotMatch(shut, new RegExp(`\\b${w.cById.get(fam.spouse)!.name}\\b`));
  }
  // what troubles them: a hungry house is said to anyone; what keeps them awake only to someone trusted
  c.hunger = 0.8;
  trust(w, m, TRAVELLER, 0.2);
  const wary = words(say(w, { from: TRAVELLER, to: c.id, act: 'worries' }));
  assert.match(wary, /not enough to eat/);
  assert.doesNotMatch(wary, /keeps me awake/);
  trust(w, m, TRAVELLER, 0.8);
  const told = words(say(w, { from: TRAVELLER, to: c.id, act: 'worries' }));
  assert.ok(told.split('. ').length >= 2, told);
  void M;
});
const all = (w: World): Citizen[] => [...w.cById.values()];

test('meetings are remembered, and the same meetings replayed give the same history', () => {
  const a = run(town(), 30), m = minds(a)[1], id = m.id;
  const at = (w: World, s: Say) => submit(w, { k: 'say', say: s });
  at(a, { from: TRAVELLER, to: id, act: 'introduce', txt: 'Call me Ash' });
  run(a, 3);
  at(a, { from: TRAVELLER, to: id, act: 'family', h: 18 });
  at(a, { from: TRAVELLER, to: id, act: 'doing', h: 9.5 });
  run(a, 2);
  at(a, { from: TRAVELLER, to: id, act: 'worries' });
  at(a, { from: TRAVELLER, to: id, act: 'name' });
  run(a, 5);
  const ep = mindOf(a, id)!.ep.filter((e) => e.k === 'talk' && e.who.includes(TRAVELLER));
  assert.ok(ep.length >= 4, 'each meeting is remembered');
  const w2 = town(), r = replay(w2, JSON.parse(JSON.stringify(a.ext.mind!.log)), a.tick);
  assert.equal(r.refused, 0);
  assert.equal(stateHash(w2), stateHash(a));
});

test('typed words: names, doings, family and troubles are understood; nothing else is taken for a name', () => {
  const w = run(town(), 20), m = minds(w)[0], c = cit(w, m), p = (s: string) => parseSay(w, TRAVELLER, c.id, s);
  assert.equal(p('What is your name?').act, 'name');
  assert.equal(p('who are you?').act, 'name');
  assert.equal(p('What are you doing?').act, 'doing');
  assert.equal(p('Where are you off to?').act, 'doing');
  assert.equal(p('Tell me about your family').act, 'family');
  assert.equal(p('Have you any children?').act, 'family');
  assert.equal(p('What troubles you?').act, 'worries');
  assert.equal(p('Is something worrying you?').act, 'worries');
  assert.deepEqual([p('My name is Wren').act, p('My name is Wren').name], ['introduce', 'Wren']);
  assert.equal(p('I am Tamsin Vey.').name, 'Tamsin Vey');
  assert.notEqual(p('I am tired').act, 'introduce');
  assert.notEqual(p('I am afraid of the winter').act, 'introduce');
  assert.equal(nameIn('I am the traveller'), undefined);
  assert.equal(cleanName('  wReN 99 '), 'Wren');
  assert.equal(cleanName('a'.repeat(40)), undefined);
  // anyone of the town may be asked about, by name
  const o = w.sById.get(c.home)!._res!.find((x) => x.id !== c.id && x.name.length > 2 && !/[^\p{L}]/u.test(x.name))!;
  const q = p(`What do you think of ${o.name}?`);
  assert.equal(q.act, 'opinion'); assert.ok(q.who !== undefined && w.cById.get(q.who)!.name === o.name);
});

test('a model asked for their words is not told a name they do not know', () => {
  const w = run(town(), 20), [a] = minds(w), ca = cit(w, a);
  // one of the world they have never had to do with, come to their town, speaks to them
  const p = [...w.cById.values()].find((o) => o.id !== ca.id && o.name.length > 2 && !ca.rel.has(o.id) && !a.soc[String(o.id)] && !a.ep.some((e) => e.who.includes(o.id)) && ca.spouse !== o.id && !ca.parents.includes(o.id) && !ca.children.includes(o.id))!;
  p.x = ca.x; p.y = ca.y; p.home = ca.home;
  trust(w, a, p.id, 0.5);
  const v = say(w, { from: p.id, to: ca.id, act: 'doing' });
  const q = wordsTask(w, v)!.build()!;
  assert.doesNotMatch(q.user, new RegExp(`\\b${p.name}\\b`), 'their name is kept from the model');
  assert.match(q.user, /A stranger/);
  // once given, it may be used
  say(w, { from: p.id, to: ca.id, act: 'introduce', name: p.name });
  const q2 = wordsTask(w, say(w, { from: p.id, to: ca.id, act: 'greet' }))!.build()!;
  assert.match(q2.user, new RegExp(`\\b${p.name}\\b`));
  // and the model sorting typed words knows the new kinds of thing said
  const t = sayTask(w, TRAVELLER, ca.id, 'What troubles you?').build();
  for (const k of ['name', 'doing', 'family', 'worries', 'introduce']) assert.ok((t.schema as { properties: { act: { enum: string[] } } }).properties.act.enum.includes(k), k);
  assert.deepEqual(sayTask(w, TRAVELLER, ca.id, 'My name is Wren').read({ act: 'introduce', topic: 'none', idea: 'none', plan: 'none', person: 'none' }), { ok: { from: TRAVELLER, to: ca.id, act: 'introduce', txt: 'My name is Wren', name: 'Wren' } });
});
