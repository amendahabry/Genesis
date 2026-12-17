import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { decodeWorldCode, encodeWorldCode } from '../src/sim/worldcode';
import { adopt, bar, menu, pursue } from '../src/sim/mind/intent';
import { culture, lineage } from '../src/sim/mind/culture';
import { awaken, conceive, holds, hold, know, loreOf, mindOf, newLore, recall, social } from '../src/sim/mind/mind';
import { converse } from '../src/sim/mind/converse';
import { persuade, root, type Concern, type Side } from '../src/sim/mind/talk';
import { replay, submit } from '../src/sim/mind/record';
import { parseSay } from '../src/sim/mind/player';
import { HYP, TOPIC } from '../src/sim/mind/topics';
import { REASONS } from '../src/sim/mind/reasons';
import { ELDERS, TRAVELLER, VOICE, type MindRecord } from '../src/sim/mind/types';
import { findDemo, without } from '../tools/mind-demo';
import { checkInvariants, run, smallWorld, stateHash } from './helpers';

const town = (seed = 42, minds = 24): World => createWorld({ name: 'Mind', seed, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds });
const sides = (w: World): [Side, Side] => { const m = w.ext.mind!.minds.filter((x) => x.awake && w.cById.has(x.id)); return [m[0], m[1]].map((x) => ({ c: w.cById.get(x.id)!, m: x })) as [Side, Side]; };

test('a world without minds is untouched by them, and minds draw nothing from the world’s own chance', () => {
  const a = smallWorld(9), b = smallWorld(9);
  run(a, 40); run(b, 40);
  assert.equal(a.ext.mind, undefined);
  assert.equal(stateHash(a), stateHash(b));
  const rng = b.rng.state, id = b.nextId;
  awaken(b, b.settlements[0].id);
  assert.equal(b.rng.state, rng); assert.equal(b.nextId, id);
});

test('a thinking world is deterministic, keeps its invariants, and is the same however the days are cut', () => {
  const a = town(), b = town();
  run(a, 300);
  while (b.tick < 300) b.advance(1, 0.2, 7);
  b.finishTick();
  while (b.tick < 300) b.step();
  assert.equal(stateHash(a), stateHash(b));
  assert.deepEqual(checkInvariants(a), []);
  assert.ok(a.ext.mind!.convs.length > 20);
});

test('saving and loading in the middle of a life loses nothing', () => {
  const a = run(town(), 260);
  const b = deserializeWorld(serializeWorld(a));
  assert.equal(stateHash(b), stateHash(a));
  run(a, 200); run(b, 200);
  assert.equal(stateHash(b), stateHash(a));
});

test('information boundaries: everything known came from somewhere the person could have had it', () => {
  const w = town(11);
  const seen = new Set<number>();
  for (let d = 0; d < 700; d++) {
    w.step();
    const M = w.ext.mind!;
    for (const m of M.minds) for (const b of m.know) {
      const l = loreOf(M, b.i)!;
      assert.ok(l, 'a belief about nothing');
      if (b.how === 'told' && b.from! > 0 && b.t === w.tick) {
        // whoever told them held it themselves, in some version, that day
        const f = mindOf(w, b.from!)!;
        assert.ok(f, `told by ${b.from}, who has no mind`);
        assert.ok(f.know.some((x) => { const y = loreOf(M, x.i)!; return y.key === l.key || root(M, y).id === root(M, l).id; }), `${l.txt}: the teller did not know it`);
      }
      if (b.how === 'saw' && l.ev !== undefined && b.t === w.tick) {
        const c = w.cById.get(m.id)!, at = w.sById.get(l.set);
        assert.ok(at && Math.hypot(c.x - at.x, c.y - at.y) <= at.radius + 2.6, `${c.name} saw “${l.txt}” from too far away`);
        seen.add(l.ev);
      }
    }
  }
  assert.ok(seen.size > 10);
  const M = w.ext.mind!;
  for (const l of M.lore) assert.doesNotMatch(l.txt, /🕵|[Ss]aboteur|[Cc]onspir|plotters|output per person|%/, 'a secret or a ledger got into common knowledge');
});

test('what happens elsewhere stays unknown until someone who knows tells of it', () => {
  const w = run(town(), 30), M = w.ext.mind!;
  const far = w.settlements.find((s) => s.id !== M.set)!;
  const e = w.log('disaster', 5, `The sea swallowed the harbour of ${far.name}.`, { set: far.id });
  w.step(); w.step();
  const of = () => M.lore.filter((l) => l.ev === e.id);
  assert.equal(M.minds.filter((m) => of().some((l) => know(m, l.id))).length, 0);
  // at home, the same thing is seen by those who are there
  const h = w.log('disaster', 5, 'The old well fell in.', { set: M.set });
  w.step();
  const l = M.lore.find((x) => x.ev === h.id)!;
  assert.ok(l); assert.ok(M.minds.filter((m) => know(m, l.id)).length > 3);
});

test('a private quarrel is known only to those in it, near it, or close to it', () => {
  const w = run(town(), 30), M = w.ext.mind!;
  const [a] = sides(w);
  const e = w.log('social', 1, `${a.c.name} hid a coin under the step.`, { cit: a.c.id, set: M.set });
  w.step();
  const l = M.lore.find((x) => x.ev === e.id);
  assert.ok(l && know(a.m, l.id), 'the one it happened to knows');
  const knowers = M.minds.filter((m) => know(m, l!.id));
  assert.ok(knowers.length < M.minds.length, 'not everyone knows');
});

test('a conversation is remembered by both, and changes what they do', () => {
  const d = findDemo(11)!;
  assert.ok(d, 'someone, of their own accord, says something that moves another to act');
  for (const id of [d.conv.a, d.conv.b]) assert.ok(mindOf(d.world, id)!.ep.some((e) => e.k === 'talk' && e.conv === d.conv.id));
  assert.equal(d.plan.conv, d.conv.id);
  // carried out in the world, not only in words
  const w = d.world, c = w.cById.get(d.actor)!, tile = c.workTile;
  run(w, 3);
  const p = mindOf(w, d.actor)!.plans.find((x) => x.id === d.plan.id)!;
  assert.equal(p.st, 'doing');
  assert.equal(p.tile, tile); assert.notEqual(c.workTile, tile);
  // the same world from the same morning, the two kept from talking: the same person does no such thing
  const x = without(d, 60, 1);
  assert.equal(mindOf(x, d.actor)!.plans.filter((q) => q.k === d.plan.k && q.t >= d.conv.t).length, 0);
  // and the one who set it going is told what came of it
  run(w, 120);
  assert.ok(w.ext.mind!.convs.some((v) => v.kind === 'report' && v.a === d.actor), 'the result was reported back');
});

test('intentions are checked against the world, when formed and while carried out', () => {
  const w = run(town(), 20), M = w.ext.mind!;
  for (const m of M.minds) { const c = w.cById.get(m.id)!; for (const x of menu(w, M, m, c)) assert.equal(bar(w, M, m, c, x), undefined); }
  const [a, b] = sides(w);
  a.c.prof = 'hunter';
  assert.match(adopt(w, M, a.m, a.c, { k: 'rest', why: '' }) as string, /works no field/);
  assert.match(adopt(w, M, a.m, a.c, { k: 'write', why: '' }) as string, /cannot write/);
  a.c.wealth = 1;
  assert.match(adopt(w, M, a.m, a.c, { k: 'help', who: b.c.id, why: '' }) as string, /too little/);
  assert.match(adopt(w, M, a.m, a.c, { k: 'help', who: 999999, why: '' }) as string, /not here/);
  assert.match(adopt(w, M, a.m, a.c, { k: 'switch', prof: 'king', why: '' }) as string, /not open/);
  // coins are moved, never made
  a.c.wealth = 60; b.c.x = a.c.x; b.c.y = a.c.y;
  const sum = () => a.c.wealth + b.c.wealth;
  const before = sum();
  assert.notEqual(typeof adopt(w, M, a.m, a.c, { k: 'help', who: b.c.id, why: 'they have less' }), 'string');
  pursue(w, M, a.m, a.c);
  assert.ok(Math.abs(sum() - before) < 1e-9); assert.ok(a.c.wealth < 60);
});

test('talk moves relationships, both ways, and gossip moves them for people who are not there', () => {
  const w = run(town(), 20), M = w.ext.mind!;
  const [a, b] = sides(w), third = M.minds.map((m) => w.cById.get(m.id)!).find((c) => c && c.id !== a.c.id && c.id !== b.c.id && c.home === a.c.home)!;
  for (const [x, y] of [[a, b], [b, a]]) { x.c.rel.set(y.c.id, 10); x.m.soc = {}; }
  b.c.rel.set(third.id, 5);
  const l = newLore(w, M, { k: 'event', key: 'test:1', topic: 'justice', txt: '{0} robbed {1}', who: [third.id, a.c.id], nm: [third.name, a.c.name], by: a.c.id, v: -0.6, imp: 3 });
  const bl = hold(w, a.m, l, 0.98, 'lived');
  const x: Concern = { kind: 'gossip', w: 1, topic: 'justice', why: 'test', l, b: bl };
  converse(w, M, a, b, x);
  assert.ok(b.c.rel.get(third.id)! < 5, 'the thief is thought worse of');
  assert.equal(know(b.m, l.id)!.from, a.c.id);
  // a warm talk and a bitter one
  const r0 = b.c.rel.get(a.c.id)!;
  a.c.ambition = { k: 'knowledge', since: 0 }; b.c.ambition = { k: 'knowledge', since: 0 };
  converse(w, M, a, b, { kind: 'dream', w: 1, topic: 'kin', why: 'test' });
  assert.ok(b.c.rel.get(a.c.id)! > r0);
  assert.ok(social(w, b.m, a.c.id).n >= 2);
  assert.ok(recall(w, b.m, { who: a.c.id }).length >= 2, 'they can call to mind what passed between them');
});

test('evidence persuades more than hearsay, and a firm belief resists', () => {
  const w = run(town(), 10), M = w.ext.mind!, [a, b] = sides(w);
  const l = newLore(w, M, { k: 'idea', key: 'soil.tired', topic: 'soil', txt: HYP.get('soil.tired')!.h.txt, who: [], nm: [''], by: a.c.id, v: 0, imp: 2 });
  const reset = () => { b.m.know = []; b.m.soc = {}; Object.assign(b.c.traits, { int: 0.6, cur: 0.5, pie: 0.4, agg: 0.4, kind: 0.5 }); };
  reset(); const t = persuade(w, M, a.c.id, b, l, 'tested', 0.9).moved;
  reset(); const g = persuade(w, M, a.c.id, b, l, 'guessed', 0.9).moved;
  assert.ok(t > g, `${t} > ${g}`);
  reset(); conceive(w, M, b.m, 'soil.thanks', 0.95); const r = persuade(w, M, a.c.id, b, l, 'guessed', 0.9);
  assert.ok(r.moved < g); assert.ok(holds(M, b.m, 'soil.thanks')!.c > 0.9);
});

test('model output: only wording and offered choices get in, and what is refused changes nothing', () => {
  const w = run(town(), 200), M = w.ext.mind!, v = M.convs[M.convs.length - 1], m = M.minds.find((x) => x.awake)!, c = w.cById.get(m.id)!;
  const same = (f: () => void) => { const h = stateHash(w); f(); assert.equal(stateHash(w), h); };
  same(() => assert.equal(submit(w, { k: 'words', conv: v.id, lines: ['only one'] }).ok, v.lines.length === 1));
  same(() => assert.equal(submit(w, { k: 'words', conv: v.id, lines: v.lines.map(() => 'x'.repeat(400)) }).ok, false));
  same(() => assert.equal(submit(w, { k: 'words', conv: 1e9, lines: [] }).ok, false));
  same(() => assert.equal(submit(w, { k: 'reflect', who: m.id, thought: 'I will be king.', plan: 'crown_me' }).ok, false));
  same(() => assert.equal(submit(w, { k: 'reflect', who: m.id, thought: 'Hm.', value: 'gold' as never }).ok, false));
  same(() => assert.equal(submit(w, { k: 'reflect', who: 1e9, thought: 'Hm.' }).ok, false));
  // accepted wording changes words and nothing else in the world
  const snap = JSON.stringify([c.wealth, [...c.rel], m.know, m.val, m.plans]);
  assert.ok(submit(w, { k: 'words', conv: v.id, lines: v.lines.map((_, i) => `<script>w.kill()</script> line ${i}`) }).ok);
  assert.ok(v.lines.every((l) => !/[<>]/.test(l.txt)));
  assert.equal(JSON.stringify([c.wealth, [...c.rel], m.know, m.val, m.plans]), snap);
  const choice = menu(w, M, m, c)[0];
  if (choice) { const n = m.plans.length; assert.ok(submit(w, { k: 'reflect', who: m.id, thought: 'It is time I did something about it.', plan: choice.k }).ok); assert.ok(m.plans.length >= Math.min(14, n)); assert.equal(m.refl[m.refl.length - 1].by, 'model'); }
});

test('recorded outside input replays to the same history with nothing outside present', () => {
  const a = town(7);
  const live = (w: World) => {
    const M = w.ext.mind!, m = M.minds.filter((x) => x.awake && w.cById.has(x.id))[w.tick % 5];
    if (w.tick % 23 === 0 && M.convs.length) { const v = M.convs[M.convs.length - 1]; submit(w, { k: 'words', conv: v.id, lines: v.lines.map((l) => `${l.txt} So.`) }); }
    if (w.tick % 31 === 0 && m) submit(w, { k: 'reflect', who: m.id, thought: 'The evenings are longer than they were.', plan: menu(w, M, m, w.cById.get(m.id)!)[0]?.k, wonder: 'gods' });
    if (w.tick % 47 === 0 && m) submit(w, { k: 'say', say: { from: VOICE, to: m.id, act: 'advise', idea: 'justice.mend' } });
  };
  for (let d = 0; d < 320; d++) { a.step(); live(a); }
  const log = a.ext.mind!.log.slice();
  assert.ok(new Set(log.map((r: MindRecord) => r.k)).size === 3);
  const b = town(7), r = replay(b, JSON.parse(JSON.stringify(log)), a.tick);
  assert.equal(r.refused, 0); assert.equal(r.applied, log.length);
  assert.equal(stateHash(b), stateHash(a));
  assert.notEqual(stateHash(run(town(7), 320)), stateHash(a), 'the input mattered');
});

test('who the player is decides how they are heard, and no one is obliged to agree', () => {
  const w = run(town(), 60), M = w.ext.mind!;
  const m = M.minds.filter((x) => x.awake && w.cById.has(x.id));
  let yes = 0, no = 0;
  for (const x of m.slice(0, 16)) {
    const r = submit(w, { k: 'say', say: { from: TRAVELLER, to: x.id, act: 'request', plan: 'pray' } });
    assert.ok(r.ok);
    if (x.plans.some((p) => p.k === 'pray' && p.t === w.tick)) yes++; else no++;
  }
  assert.ok(yes > 0 && no > 0, `${yes} agreed, ${no} did not`);
  const devout = m[0], c = w.cById.get(devout.id)!; c.traits.pie = 0.95; devout.soc = {};
  const doubter = m[1], d = w.cById.get(doubter.id)!; d.traits.pie = 0.05; d.faith = 0; doubter.soc = {};
  assert.ok(social(w, devout, VOICE).trust > social(w, doubter, VOICE).trust + 0.2);
  const v = submit(w, { k: 'say', say: { from: VOICE, to: devout.id, act: 'teach', idea: 'sickness.touch', txt: 'Sickness passes by touch <b>now</b>' } }).conv!;
  assert.ok(devout.ep.some((e) => e.conv === v.id && e.who.includes(VOICE)), 'it is remembered');
  assert.ok(!/[<>]/.test(v.lines[0].txt));
  // said over and over, it wears thin
  const t0 = social(w, doubter, TRAVELLER).trust;
  for (let i = 0; i < 6; i++) submit(w, { k: 'say', say: { from: TRAVELLER, to: doubter.id, act: 'debate', idea: 'gods.hear' } });
  assert.ok(social(w, doubter, TRAVELLER).trust < t0);
  // the dead and the unreachable cannot be spoken with
  assert.equal(submit(w, { k: 'say', say: { from: VOICE, to: 1e9, act: 'greet' } }).ok, false);
});

test('typed words become only what these people could understand', () => {
  const w = run(town(), 10), to = w.ext.mind!.minds[0].id, p = (s: string) => parseSay(w, TRAVELLER, to, s);
  assert.deepEqual([p('Why do the fields give less?').act, p('Why do the fields give less?').topic], ['ask', 'soil']);
  assert.equal(p('The soil needs rest').idea, 'soil.tired');
  assert.deepEqual([p('Please leave your field to rest').act, p('Please leave your field to rest').plan], ['request', 'rest']);
  assert.equal(p('What do you want most in life?').act, 'dream');
  const odd = p('You should build a nuclear reactor from uranium');
  assert.equal(odd.idea, undefined); assert.equal(odd.plan, undefined);
  const r = submit(w, { k: 'say', say: odd });
  assert.ok(r.ok); assert.match(r.conv!.lines.map((l) => l.txt).join(' '), /do not follow|rather not|nothing to say/);
});

test('discoveries are never given for talk: proof only helps a people already on the way', () => {
  const w = run(town(), 100), M = w.ext.mind!, s = w.sById.get(M.set)!, f = w.fById.get(s.faction)!;
  const techs = f.techs.slice();
  // everyone believes it, no one has tested it
  for (const m of M.minds) conceive(w, M, m, 'sickness.touch', 0.95);
  f.research.tech = 'medicine'; const p0 = f.research.progress;
  w.tick += 10 - (w.tick % 10);
  culture(w, M);
  assert.equal(f.research.progress, p0);
  // proved, but the steps before it are missing
  const b = holds(M, M.minds[0], 'sickness.touch')!; b.how = 'tested'; b.c = 0.95;
  culture(w, M);
  assert.equal(f.research.progress, p0);
  // and with them in place, the work is shortened once, and the discovery still has to be made
  f.techs = [...new Set([...techs, 'pottery', 'writing', 'husbandry'])];
  culture(w, M);
  const p1 = f.research.progress; assert.ok(p1 > p0); assert.ok(!f.techs.includes('medicine'));
  culture(w, M);
  assert.equal(f.research.progress, p1);
});

test('ideas carry their history: origin, tellings, and the versions they became', () => {
  const w = run(town(), 900), M = w.ext.mind!;
  const ideas = M.lore.filter((l) => l.k === 'idea');
  assert.ok(ideas.length > 8);
  for (const l of ideas) {
    assert.ok(HYP.has(l.key)); assert.ok(l.by > 0 || l.by === ELDERS);
    if (l.parent !== undefined) assert.ok(loreOf(M, l.parent));
    if (l.parent === undefined) { const line = lineage(w, M, l); assert.ok(line.length >= 1); for (let i = 1; i < line.length; i++) assert.ok(line[i].t >= line[i - 1].t); }
  }
  assert.ok(ideas.some((l) => l.rose !== undefined), 'something became a common teaching');
  assert.ok(w.chronicle.some((e) => e.mind), 'and it is in the chronicle');
});

test('every conviction has its arguments, and no one speaks of what has not been discovered', () => {
  for (const k of HYP.keys()) assert.ok(REASONS[k]?.length >= 2, k);
  const modern = /\b(atom|electric|machine|engine|computer|germ|germs|bacteria|virus|cell|evolution|gravity|oxygen|planet|percent|okay|minute|data|system|photo|robot)\b/i;
  const words = [...HYP.values()].map((x) => x.h.txt).concat(...Object.values(REASONS), ...Object.values(TOPIC).map((t) => t.q));
  for (const x of words) assert.doesNotMatch(x, modern);
  const w = run(town(23), 500);
  for (const v of w.ext.mind!.convs) for (const l of v.lines) { assert.doesNotMatch(l.txt, modern); assert.doesNotMatch(l.txt, /undefined|NaN|\{\d|\[object/); }
});

test('a world code carries its minds, and older codes still read', () => {
  const s = { name: 'M', seed: 5, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 1, plagueRate: 1, fertility: 1 };
  assert.equal(encodeWorldCode(s).split('.').length, 13);
  assert.equal(decodeWorldCode(encodeWorldCode({ ...s, minds: 24 }))!.minds, 24);
  assert.equal(decodeWorldCode(encodeWorldCode(s))!.minds, undefined);
  assert.equal(decodeWorldCode(encodeWorldCode(s) + '.99'), null);
});

test('people who can write leave writings, and others choose to read them and learn from them', () => {
  const w = createWorld({ name: 'Letters', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, startEra: 2, minds: 24 });
  run(w, 120 * 20); // letters have to be learned first: hardly anyone can write in the first ten years
  const M = w.ext.mind!;
  assert.ok(M.docs.length >= 5, `${M.docs.length} writings`);
  const old = M.docs.filter((d) => w.tick - d.t > 240);
  assert.ok(old.filter((d) => d.read.length).length >= old.length * 0.5, 'most writings find a reader');
  for (const d of M.docs) assert.ok(!d.read.includes(d.by), 'no one is their own reader');
  assert.ok(M.lore.some((l) => l.pass.some((p) => p.how === 'read')), 'ideas travel by the page');
  assert.ok(M.docs.some((d) => d.k === 'treatise') && M.docs.some((d) => d.k === 'journal'));
});
