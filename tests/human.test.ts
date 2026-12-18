// The Human Condition: what people have grounds to say, what they make of what they hear,
// talk that goes in circles, and trials that test what they are meant to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { submit } from '../src/sim/mind/record';
import { mindOf, remember, trustOf } from '../src/sim/mind/mind';
import { claimsOf, contradicts, type Source } from '../src/sim/mind/claims';
import type { Mind } from '../src/sim/mind/types';
import { run } from './helpers';

const town = (over = {}): World => createWorld({ name: 'Own', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true, ...over });
const here = (w: World): Mind[] => { const M = w.ext.mind!; return M.minds.filter((m) => { const c = w.cById.get(m.id); return m.awake && c && c.home === M.set && !c.trip && c.army === undefined && c.migration === undefined && c.disease === 0 && w.ageOf(c) > 18; }); };
const kinds = (txt: string, src: Source[], names = new Map<string, number>([['Nelt', 7], ['Womeii', 8]])) => claimsOf(txt, src, names).map((c) => c.k);

test('each sentence is sorted by what it claims and what it rests on', () => {
  const saw: Source = { ref: 'e1', txt: 'I went to see for myself: the town’s stores are all but empty', k: 'seen', fade: 0 };
  const told: Source = { ref: 'e2', txt: 'Nelt told me the barley was sold to traders from the river', k: 'told', from: 7, fade: 0 };
  const guessed: Source = { ref: 's0', txt: 'Maybe they sold all their grain for the road', k: 'heard-guess', from: 8, fade: 0 };
  assert.deepEqual(kinds('The stores are empty.', [saw]), ['seen']);
  assert.deepEqual(kinds('Maybe the rain spoiled the grain.', []), ['guess']);
  assert.deepEqual(kinds('Silver does not make the seeds grow.', []), ['opinion'], 'a general view is an opinion, whatever its truth');
  assert.deepEqual(kinds('My back is sore from the field.', []), ['lived'], 'their own body is theirs to speak of');
  assert.deepEqual(kinds('I took my share of the grain from the granary.', [saw]), ['unfounded'], 'a deed they never did is not');
  assert.deepEqual(kinds('The old granaries were full when the strangers left.', [saw]), ['unfounded']);
  assert.deepEqual(kinds('I saw the barley sold to the river traders.', [told]), ['unfounded'], 'only told of it, they did not see it');
  assert.deepEqual(kinds('The barley was sold to traders from the river.', [told]), ['told']);
  assert.deepEqual(kinds('Nelt says the barley was sold to the river traders.', [told]), ['told']);
  assert.deepEqual(kinds('Womeii says the barley was sold to the river traders.', [told]), ['unfounded'], 'it was Nelt who said it');
  assert.deepEqual(kinds('They sold all their grain for the road.', [guessed]), ['unfounded'], 'a guess heard is not a fact learned');
  const faded: Source = { ...saw, fade: 0.8 };
  assert.deepEqual(kinds('The stores were all but full when I went to look.', [faded]), ['misremembered'], 'a faded memory may come back wrong');
  assert.deepEqual(kinds('The stores were full of salt and iron.', [{ ...saw, fade: 0 }]), ['unfounded'], 'a fresh one may not');
  assert.deepEqual(claimsOf('My house is empty, I have nothing left.', [], new Map(), undefined, undefined, { food: 25, hungry: false, sick: false, coins: 10 }).map((c) => c.k)[0], 'unfounded', 'not when their larder is full');
});

test('a made-up fact is refused in talk; what is said is heard as testimony, and doubted by whoever saw otherwise', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w);
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'Food is dear these days.', subj: 'the price of food', refs: ['n:season'] }).conv!;
  const bad = submit(w, { k: 'turn', conv: v.id, who: a.id, txt: 'The miller hid forty sacks of barley under the old bridge.', refs: [] });
  assert.equal(bad.ok, false); assert.match(bad.why!, /no ground to say/);
  // something a really saw
  const S = w.sById.get(w.cById.get(a.id)!.home)!;
  remember(w, M, a, { k: 'event', txt: 'I went to see for myself: the town’s stores are all but empty', v: -0.3, w: 0.6, who: [], topic: 'store' });
  const ok = submit(w, { k: 'turn', conv: v.id, who: a.id, txt: 'The town stores are all but empty.', refs: [] });
  assert.ok(ok.ok, ok.why);
  const line = v.lines[v.lines.length - 1];
  assert.deepEqual(line.cl?.map((x) => x[1]), ['seen']);
  const h = b.heard?.find((x) => x.from === a.id);
  assert.ok(h && h.k === 'seen' && h.c > 0.1 && h.c < 0.96, 'b now holds it, as far as they trust a');
  // b saw the stores full: they know better, and trust a less for it
  const t0 = trustOf(w, b, a.id);
  remember(w, M, b, { k: 'event', txt: 'I went to see for myself: the town’s stores are well filled', v: 0.2, w: 0.6, who: [], topic: 'store' });
  remember(w, M, a, { k: 'event', txt: 'I saw the stores were empty of grain yesterday', v: -0.3, w: 0.6, who: [], topic: 'store' });
  assert.ok(submit(w, { k: 'turn', conv: v.id, who: b.id, txt: 'What do you mean?', refs: [] }).ok);
  assert.ok(submit(w, { k: 'turn', conv: v.id, who: a.id, txt: 'The stores were empty of grain yesterday.', refs: [] }).ok);
  assert.ok(trustOf(w, b, a.id) < t0, 'trust falls');
  assert.ok(b.ep.some((e) => /but I know otherwise/.test(e.txt)), 'and they remember why');
  assert.ok(b.heard!.some((x) => x.vs !== undefined && x.c <= 0.12), 'what they were told is held as doubted');
  void S;
});

test('talk that goes over the same ground ends; a trial must watch what its idea speaks of', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b, c] = here(w);
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'The rain came early.', subj: 'the rain', refs: ['n:season'] }).conv!;
  const say = (who: Mind, txt: string) => submit(w, { k: 'turn', conv: v.id, who: who.id, txt, refs: [] });
  assert.ok(say(a, 'Maybe the rain will help the barley grow tall this year.').ok);
  assert.ok(say(b, 'Perhaps rain helps the barley, perhaps it drowns the roots.').ok);
  assert.ok(say(a, 'Maybe the roots drown when water stands too long in the furrows.').ok);
  assert.ok(say(b, 'Maybe the rain helps the barley grow.').ok);
  assert.ok(v.live, 'one line with nothing new is not yet a circle');
  assert.ok(say(a, 'Maybe the rain drowns the barley roots.').ok);
  assert.equal(v.live, false); assert.match(v.fin!, /same ground/);
  // an idea of the gods is not tested by watching the stores; one of the stores is
  const try_ = (m: Mind, view: string, gauge: string) => submit(w, { k: 'muse', who: m.id, thought: 'I want to find out.', refs: ['n:season'], view: { txt: view, subj: 'a test' }, act: { k: 'trial', did: 'watch', gauge, expect: 'more', days: 12 } as never });
  assert.match(try_(c, 'The gods only listen to those who sing at dawn.', 'stores').barred!, /would not show/);
  assert.equal(try_(here(w)[3], 'The stores fill faster when the wind blows from the hills.', 'stores').barred, undefined);
  void M; void mindOf;
});

import { bond, bondsDay, tie, tieText } from '../src/sim/mind/bonds';
import { experience, psyche } from '../src/sim/mind/psyche';

test('who someone is changes through what keeps happening to them, and remembers why', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a] = here(w), c = w.cById.get(a.id)!;
  const P = psyche(w, M, a, c), t0 = P.p.trustful;
  assert.ok(P.identity.length > 10 && P.principles.length === 2);
  experience(w, M, a, c, 'betrayed', 'Nelt broke his word about the barley');
  const t1 = P.p.trustful;
  assert.ok(t1 < t0 && t0 - t1 < 0.03 && P.log.length === 0, 'once shades them');
  run(w, 30);
  experience(w, M, a, c, 'betrayed', 'Womeii told everyone what I had told her alone');
  assert.ok(t1 - P.p.trustful > 0.05, 'a second time changes them');
  const s = P.log.find((x) => x.k === 'trustful')!;
  assert.match(s.why, /Nelt.*Womeii/, 'with both causes kept');
  assert.ok(M.feed.some((f) => f.who === a.id && /I trust people less/.test(f.txt)));
});

test('ties run one way, and quarrels, apologies, gifts and deaths change them for a reason', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), ca = w.cById.get(a.id)!, cb = w.cById.get(b.id)!;
  // a quarrel: b speaks against a twice
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'The well is fouled.', subj: 'the well', refs: ['n:season'] }).conv!;
  const say = (m: Mind, txt: string, stance?: 'agree' | 'disagree') => assert.ok(submit(w, { k: 'turn', conv: v.id, who: m.id, txt, refs: [], stance }).ok);
  say(a, 'Maybe the well water makes the children sick.');
  say(b, 'Perhaps not, the water tastes as it always did.', 'disagree');
  say(a, 'Maybe it is the cattle drinking upstream that fouls it.', 'disagree');
  say(b, 'You always blame someone else for whatever goes wrong here.', 'disagree');
  submit(w, { k: 'close', conv: v.id, why: 'a left' });
  const S = a.soc[String(b.id)]!;
  assert.ok(S.rift && /well/.test(S.rift.about), 'a came away with a quarrel');
  assert.ok((S.resent ?? 0) > 0, 'and some resentment');
  const T = b.soc[String(a.id)];
  assert.ok(!T?.rift || (T.resent ?? 0) <= (S.resent ?? 0) + 0.2, 'b may feel quite otherwise');
  // b says sorry; how a takes it depends on who a is
  psyche(w, M, a, ca).p.patience = 0.9; psyche(w, M, a, ca).p.empathy = 0.9;
  const u = submit(w, { k: 'open', a: b.id, b: a.id, why: 'I spoke harshly.', subj: 'the well', refs: ['n:season'] }).conv!;
  assert.ok(submit(w, { k: 'turn', conv: u.id, who: b.id, txt: 'I am sorry, I spoke harshly about the well.', refs: [] }).ok);
  assert.ok(submit(w, { k: 'turn', conv: u.id, who: a.id, txt: 'Maybe we were both tired that day.', refs: [] }).ok);
  submit(w, { k: 'close', conv: u.id, why: 'done' });
  assert.equal(a.soc[String(b.id)].rift, undefined, 'forgiven');
  assert.ok(a.soc[String(b.id)].log!.some((x) => x.k === 'reconciled'));
  // a gift
  const before = tie(w, b, cb, a.id).aff!;
  bond(w, M, b, cb, a.id, 'given', `${ca.name} gave me food when I needed it`);
  assert.ok(tie(w, b, cb, a.id).aff! > before && /gave me food/.test(tieText(w, b, cb, a.id)));
  // a death of someone dear
  tie(w, a, ca, b.id).aff = 0.8;
  w.kill(cb, 'a fever', { quiet: true });
  if (w.midTick) w.finishTick();
  bondsDay(w, M, a, ca);
  assert.ok(a.mourn?.who === b.id && a.ep.some((e) => /grieve/.test(e.txt)), 'they grieve');
});

test('two free adults who are drawn to each other court, and in time marry', () => {
  const w = run(town(), 60), M = w.ext.mind!;
  const free = here(w).filter((m) => { const c = w.cById.get(m.id)!; return c.spouse < 0; });
  const pair = free.flatMap((x) => free.map((y) => [x, y] as const)).find(([x, y]) => x !== y && w.cById.get(x.id)!.sex !== w.cById.get(y.id)!.sex && Math.abs(w.ageOf(w.cById.get(x.id)!) - w.ageOf(w.cById.get(y.id)!)) < 12);
  if (!pair) return; // no such pair in this town
  const [a, b] = pair, ca = w.cById.get(a.id)!, cb = w.cById.get(b.id)!;
  for (const [m, c, o] of [[a, ca, b.id], [b, cb, a.id]] as const) { const S = tie(w, m, c, o); S.aff = 0.7; S.attr = 0.6; S.trust = 0.7; S.n = 10; }
  bond(w, M, a, ca, b.id, 'drawn', 'test'); bond(w, M, b, cb, a.id, 'drawn', 'test');
  assert.equal(a.soc[String(b.id)].st, 'courting');
  for (let i = 0; i < 25 && ca.spouse !== b.id; i++) { run(w, 1); bondsDay(w, M, a, ca); }
  assert.equal(ca.spouse, b.id); assert.equal(cb.spouse, a.id);
  assert.ok(ca.hist.some((h) => /Married/.test(h.txt)) && w.events.some((e) => /were wed/.test(e.txt)));
});

import { canPromise, findSecrets, pledgeDay, pledgesOf, promise, secretSaid } from '../src/sim/mind/pledges';

test('a loan is made at once, the repayment is a promise, and failing it for want of means is not a betrayal', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), ca = w.cById.get(a.id)!, cb = w.cById.get(b.id)!;
  ca.wealth = 100; cb.wealth = 0;
  const o = canPromise(w, M, a, ca, b.id).find((x) => x.p.k === 'lend' && x.p.what === 'coins')!;
  assert.ok(o, 'a loan of coins is something a well-off person can offer');
  const p = promise(w, M, ca, o.p);
  assert.ok(typeof p !== 'string');
  assert.equal(ca.wealth, 90); assert.equal(cb.wealth, 10);
  const back = pledgesOf(M, b.id).find((x) => x.k === 'repay' && x.by === b.id)!;
  assert.ok(back && back.st === 'open');
  assert.ok(M.secrets!.some((s) => s.by === b.id && s.k === 'debt' && s.knows.includes(a.id)), 'the debt is the borrower’s secret, known to the lender');
  // the day comes and b has nothing: plain to see? only if a trusts b
  cb.wealth = 0; back.due = w.tick;
  tie0(w, a, ca, b.id).trust = 0.8;
  pledgeDay(w, M);
  assert.equal(back.st, 'failed');
  assert.ok(a.soc[String(b.id)].log!.some((x) => x.k === 'let-down'), 'a trusting lender takes it as a mishap');
});

test('a promise broken with no reason the other can see is taken as a betrayal', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), ca = w.cById.get(a.id)!, cb = w.cById.get(b.id)!;
  const o = canPromise(w, M, a, ca, b.id).find((x) => x.p.k === 'meet')!;
  const p = promise(w, M, ca, o.p) as Exclude<ReturnType<typeof promise>, string>;
  // a cannot stand b, and does not hold to their word
  const S = tie0(w, a, ca, b.id); S.aff = -0.9; S.resent = 1; a.val.honour = 0; psyche(w, M, a, ca).p.loyalty = 0.03;
  tie0(w, b, cb, a.id).trust = 0.4;
  p.due = w.tick;
  let tries = 0;
  while (p.st === 'open' && tries++ < 1) pledgeDay(w, M);
  if (p.st === 'kept') return; // the dice let them keep it after all
  assert.equal(p.st, 'broken');
  assert.ok(b.soc[String(a.id)].log!.some((x) => x.k === 'broke-word'));
  assert.ok(b.ep.some((e) => /broke their word/.test(e.txt)));
  assert.ok(a.ep.some((e) => /did not keep my word/.test(e.txt)), 'and the one who broke it knows it');
});

test('a secret stays with its owner until said aloud, and telling it on is found out in time', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b, d] = here(w), ca = w.cById.get(a.id)!;
  ca.crimes = 1;
  findSecrets(w, M, a, ca);
  const s = M.secrets!.find((x) => x.by === a.id && x.k === 'crime')!;
  assert.ok(s && s.knows.length === 0);
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'I must tell someone.', subj: 'an old wrong', refs: ['n:season'] }).conv!;
  const r = submit(w, { k: 'turn', conv: v.id, who: a.id, txt: 'I once took what was not mine, and no one knows it was me.', refs: [] });
  assert.ok(r.ok, r.ok ? '' : r.why);
  assert.deepEqual(s.knows, [b.id], 'only the one who heard it');
  assert.ok(b.ep.some((e) => /in confidence/.test(e.txt)));
  submit(w, { k: 'close', conv: v.id, why: 'done' });
  // b tells d
  const u = submit(w, { k: 'open', a: b.id, b: d.id, why: 'Have you heard?', subj: 'what I was told', refs: ['n:season'] }).conv!;
  const r2 = submit(w, { k: 'turn', conv: u.id, who: b.id, txt: `${ca.name} once took what was not theirs, and no one knows it was them.`, refs: [] });
  assert.ok(r2.ok, r2.ok ? '' : r2.why);
  assert.ok(s.knows.includes(d.id) && s.spread?.some(([f, t]) => f === b.id && t === d.id));
  submit(w, { k: 'close', conv: u.id, why: 'done' });
  for (let i = 0; i < 400 && s.found === undefined; i++) { w.tick++; pledgeDay(w, M); }
  assert.ok(s.found !== undefined);
  assert.ok(a.soc[String(b.id)].log!.some((x) => x.k === 'spilled-secret'), 'a knows who told');
  assert.ok(a.soc[String(b.id)].trust < 0.5);
});

test('a promise is made only when spoken as one the engine offered', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), ca = w.cById.get(a.id)!;
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'The well is fouled.', subj: 'the well', refs: ['n:season'] }).conv!;
  assert.ok(submit(w, { k: 'turn', conv: v.id, who: a.id, txt: 'Maybe we could clear the well together.', refs: [] }).ok);
  const o = canPromise(w, M, b, w.cById.get(b.id)!, a.id).find((x) => x.p.k === 'meet')!;
  assert.ok(submit(w, { k: 'turn', conv: v.id, who: b.id, txt: `I will ${o.txt.replace(ca.name, 'you')}, and we can look at it then.`, refs: [], promise: o.txt }).ok);
  assert.ok(pledgesOf(M, b.id).some((p) => p.k === 'meet' && p.to === a.id && p.st === 'open'));
  assert.ok(submit(w, { k: 'turn', conv: v.id, who: a.id, txt: 'Maybe I will build you a stone house for it.', refs: [], promise: 'build a stone house for Nelt' }).ok);
  assert.equal(pledgesOf(M, a.id).filter((p) => p.by === a.id).length, 0, 'a promise the engine cannot carry out is only words');
  void secretSaid;
});

import { tie as tie0 } from '../src/sim/mind/bonds';

import { aimsDay, aimsText } from '../src/sim/mind/ambitions';

test('people want things from life, feel how it is going, and give up in time', () => {
  const w = run(town(), 30), M = w.ext.mind!;
  for (const m of here(w)) assert.ok((m.aims ?? []).some((a) => a.st === 'held'), 'everyone wants something');
  const m = here(w).find((x) => x.aims!.some((a) => a.k === 'master' && a.st === 'held'));
  if (m) {
    const c = w.cById.get(m.id)!, a = m.aims!.find((x) => x.k === 'master')!;
    assert.match(aimsText(m), /master of my trade.*next step: practise/);
    // a gloomy, impatient person who never gets anywhere gives it up
    m.psy!.p.optimism = 0.05; m.psy!.p.patience = 0.05; m.psy!.p.ambition = 0.05;
    for (let i = 0; i < 600 && a.st === 'held'; i++) { w.tick++; m.life!.day.slots = []; a.prog = 0.3; const sk = c.skills; for (const k of Object.keys(sk) as (keyof typeof sk)[]) sk[k] = 20; aimsDay(w, M, m, c); }
    assert.equal(a.st, 'given up');
    assert.match(a.out!, /no nearer/);
    assert.ok(m.ep.some((e) => /given up hoping to become a master/.test(e.txt)));
    assert.ok(m.aims!.some((x) => x.st === 'held'), 'and wants something else instead');
  }
});

test('a person may deny what they hide: it is a lie, believed by those who cannot know, and caught by one who does', () => {
  const sec = 'I owe Nelt ten coins, and I would rather no one knew';
  assert.deepEqual(claimsOf('I owe no one any coins.', [], new Map([['Nelt', 7]]), sec).map((c) => c.k), ['lie']);
  assert.deepEqual(claimsOf('I owe Nelt ten coins.', [{ ref: 'x1', txt: sec, k: 'lived', fade: 0 }], new Map([['Nelt', 7]]), sec).map((c) => c.k), ['lived'], 'owning up is no lie');
  const w = run(town(), 60), M = w.ext.mind!, [a, b, d] = here(w), ca = w.cById.get(a.id)!, cb = w.cById.get(b.id)!;
  ca.wealth = 100; cb.wealth = 0;
  promise(w, M, ca, canPromise(w, M, a, ca, b.id).find((x) => x.p.k === 'lend' && x.p.what === 'coins')!.p);
  // b owes a, and tells d they owe no one: d cannot know
  const v = submit(w, { k: 'open', a: b.id, b: d.id, why: 'Times are hard.', subj: 'money', refs: ['n:season'] }).conv!;
  const r = submit(w, { k: 'turn', conv: v.id, who: b.id, txt: 'I owe no one any coins, whatever they say.', refs: [] });
  assert.ok(r.ok, r.ok ? '' : r.why);
  assert.equal(v.lines[0].cl![0][1], 'lie');
  const h = d.heard!.find((x) => x.from === b.id)!;
  assert.ok(h && h.k === 'lie' && !h.vs, 'd took it in, unknowing');
  submit(w, { k: 'close', conv: v.id, why: 'done' });
  // the same to a, who lent the coins
  const t0 = trustOf(w, a, b.id);
  const u = submit(w, { k: 'open', a: b.id, b: a.id, why: 'Times are hard.', subj: 'money', refs: ['n:season'] }).conv!;
  assert.ok(submit(w, { k: 'turn', conv: u.id, who: b.id, txt: 'I owe no one any coins, whatever they say.', refs: [] }).ok);
  assert.ok(trustOf(w, a, b.id) < t0, 'a knows better');
  assert.ok(a.heard!.some((x) => x.from === b.id && x.vs));
});

import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { stateHash } from './helpers';

test('promises, secrets, quarrels, grief and aims survive a save, and the world goes on exactly as before', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b, d] = here(w), ca = w.cById.get(a.id)!;
  ca.wealth = 100; ca.crimes = 1;
  promise(w, M, ca, canPromise(w, M, a, ca, b.id).find((x) => x.p.k === 'lend' && x.p.what === 'coins')!.p);
  promise(w, M, ca, canPromise(w, M, a, ca, d.id).find((x) => x.p.k === 'meet')!.p);
  findSecrets(w, M, a, ca);
  bond(w, M, a, ca, b.id, 'quarrel', 'the well');
  run(w, 25);
  const c = deserializeWorld(serializeWorld(w));
  run(c, 120); run(w, 120);
  assert.equal(stateHash(c), stateHash(w));
  assert.ok((c.ext.mind!.pledges ?? []).length >= 3 && c.ext.mind!.minds.some((m) => m.psy && m.aims?.length));
});

import { network, stories } from '../src/sim/mind/society';

test('the report of people’s lives tells only what was recorded, once for what was felt both ways', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), ca = w.cById.get(a.id)!, cb = w.cById.get(b.id)!;
  const before = stories(w, M, w.tick, w.tick).length;
  bond(w, M, a, ca, b.id, 'quarrel', 'the well'); bond(w, M, b, cb, a.id, 'quarrel', 'the well');
  const S = stories(w, M, w.tick, w.tick);
  assert.equal(S.length - before, 1, 'one quarrel, told once');
  assert.match(S.find((x) => x.k === 'quarrel')!.txt, /quarrelled over the well/);
  assert.ok(S.every((x) => x.ev.length > 0), 'every line names its record');
  const N = network(w, M);
  assert.ok(N.edges.some((e) => e.a === a.id && e.b === b.id && e.rift));
});

import { gatherDay } from '../src/sim/mind/gather';

test('a town meeting decides by the voices of those there, and what was decided is carried out by the engine', () => {
  const w = run(town(), 60), M = w.ext.mind!, s = w.sById.get(M.set)!;
  M.gatherings = []; // no meeting lately
  s.stock.food = 0;
  const people = here(w);
  for (const m of people) { const c = w.cById.get(m.id)!; c.food = 30; }
  // one selfish, disloyal person among them
  const [x] = people, cx = w.cById.get(x.id)!; psyche(w, M, x, cx); x.val.wealth = 1; x.val.fairness = 0; x.psy!.p.empathy = 0; x.psy!.p.loyalty = 0.05;
  for (const m of people.slice(1)) { psyche(w, M, m, w.cById.get(m.id)!); m.val.fairness = 1; m.val.wealth = 0; m.psy!.p.empathy = 0.9; m.val.faith = 0; m.psy!.p.optimism = 0.1; }
  gatherDay(w, M);
  const g = (M.gatherings ?? []).filter((y) => y.k === 'assembly').pop()!;
  assert.ok(g, 'they met');
  const tot: Record<string, number> = {}; for (const v of g.votes!) tot[v.for] = (tot[v.for] ?? 0) + v.w;
  assert.equal(g.decided, Object.entries(tot).sort((a, b) => b[1] - a[1])[0][0], 'the weightier side carried it');
  assert.equal(g.decided, 'share');
  assert.ok(s.stock.food > 0 && g.gave!.length > 0, 'food went into the store');
  if (g.who.includes(x.id)) {
    assert.deepEqual(g.held, [x.id], 'the one against it kept theirs back');
    const other = people.find((m) => m.id !== x.id && g.who.includes(m.id))!;
    assert.ok(other.soc[String(x.id)].log!.some((l) => /kept their food back/.test(l.why)));
  }
  assert.equal(new Set(g.lines.map((l) => l.txt)).size > 1, true, 'not everyone says the same words');
});

test('a talk that has settled into short agreements ends, rather than going round', () => {
  const w = run(town(), 60), [a, b] = here(w);
  const v = submit(w, { k: 'open', a: a.id, b: b.id, why: 'We need wood.', subj: 'wood', refs: ['n:season'] }).conv!;
  const say = (m: Mind, txt: string, stance?: 'agree') => submit(w, { k: 'turn', conv: v.id, who: m.id, txt, refs: [], stance });
  say(a, 'Maybe we should gather wood before the cold.');
  say(b, 'Perhaps the cold will come early this year.', 'agree');
  say(a, 'Maybe we go tomorrow, then.', 'agree');
  assert.ok(v.live, 'two agreements: they may still have more to say');
  // a third agreement running, saying back what was said: it is settled
  const last = say(b, 'Maybe we go now, then.', 'agree');
  assert.equal(v.live, false, JSON.stringify(last) + JSON.stringify(v.lines.map((l) => [l.act, l.nov])));
  assert.match(v.fin!, /settled/);
});

test('the same promise is not made twice in one talk, and no second loan while the first is unpaid', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), ca = w.cById.get(a.id)!;
  ca.wealth = 200;
  const lend = () => canPromise(w, M, a, ca, b.id, 99).find((x) => x.p.k === 'lend' && x.p.what === 'coins');
  assert.ok(typeof promise(w, M, ca, lend()!.p, 99) !== 'string');
  assert.equal(lend(), undefined, 'not offered again');
  const cb2 = w.cById.get(b.id)!; cb2.wealth = 200;
  assert.equal(canPromise(w, M, b, cb2, a.id, 99).find((x) => x.p.k === 'lend'), undefined, 'nor to lend back to the one they owe');
  const help = canPromise(w, M, a, ca, b.id, 99).find((x) => x.p.k === 'help')!;
  const p = promise(w, M, ca, help.p, 99) as Exclude<ReturnType<typeof promise>, string>;
  p.st = 'kept';
  assert.equal(typeof promise(w, M, ca, help.p, 99), 'string', 'kept already, in this same talk');
});

import { coin, sayingsDay } from '../src/sim/mind/sayings';

test('a saying comes from what someone lived through, passes between people, and is lost when no one remembers it', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), ca = w.cById.get(a.id)!;
  for (let i = 0; i < 40 && !(M.sayings ?? []).length; i++) coin(w, M, a, ca, 'betrayed', 'Nelt broke his word');
  const s = M.sayings![0];
  assert.ok(s && /promise|friend|sacks/i.test(s.txt) && s.why === 'Nelt broke his word');
  a.life!.day.slots = [{ h: 19, k: 'visit', who: b.id, txt: 'visits' }];
  for (let i = 0; i < 200 && !s.knows.some(([id]) => id === b.id); i++) sayingsDay(w, M);
  assert.ok(s.knows.some(([id, , , from]) => id === b.id && from === a.id), 'b heard it from a');
  // no one left who knows it
  s.knows = [[999999, w.tick, 'made']];
  sayingsDay(w, M);
  assert.equal(s.lost, w.tick);
});

import { invitesDay } from '../src/sim/mind/gather';

test('a quarrel left long enough, in a patient person, becomes a reason to go and make it up, and the talk opens on the record', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), ca = w.cById.get(a.id)!;
  bond(w, M, a, ca, b.id, 'quarrel', 'the well');
  psyche(w, M, a, ca).p.patience = 0.9; a.psy!.p.empathy = 0.9;
  remember(w, M, a, { k: 'event', txt: `${w.cById.get(b.id)!.name} and I said hard things at the well`, v: -0.4, w: 0.6, who: [b.id] });
  let x;
  for (let i = 0; i < 30 && !x; i++) { w.tick++; invitesDay(w, M); x = (M.invites ?? []).find((y) => y.a === a.id && y.k === 'mend'); }
  assert.ok(x, 'a reason to mend it');
  assert.match(x!.why, /quarrelled about the well/);
  const r = submit(w, { k: 'open', a: x!.a, b: x!.b, why: x!.why, subj: x!.subj, refs: x!.refs });
  assert.ok(r.ok && r.conv!.why === x!.why);
  assert.ok(M.log.some((l) => l.k === 'open' && (l as { a: number }).a === a.id), 'recorded, so a replay needs no one to think of it again');
});

test('two who promised to meet each other and neither came are not betrayed by each other', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), ca = w.cById.get(a.id)!, cb = w.cById.get(b.id)!;
  // they promise each other in one talk, as they would
  const talk = submit(w, { k: 'open', a: a.id, b: b.id, why: 'We should meet.', subj: 'meeting', refs: ['n:season'] }).conv!.id;
  const p = promise(w, M, ca, canPromise(w, M, a, ca, b.id, talk).find((x) => x.p.k === 'meet')!.p, talk) as Exclude<ReturnType<typeof promise>, string>;
  const q = promise(w, M, cb, { ...p, by: b.id, to: a.id, txt: `meet ${ca.name} at ${p.at}` }, talk) as Exclude<ReturnType<typeof promise>, string>;
  assert.equal(typeof q, 'object', String(q));
  // neither will: both cannot stand the other and care nothing for their word
  for (const [m, c, o] of [[a, ca, b.id], [b, cb, a.id]] as const) { const S = tie0(w, m, c, o); S.aff = -1; S.resent = 1; m.val.honour = 0; psyche(w, M, m, c).p.loyalty = 0; }
  p.due = q.due = w.tick;
  pledgeDay(w, M);
  if (p.st === 'released') {
    assert.equal(q.st, 'released');
    assert.ok(!(a.soc[String(b.id)].log ?? []).some((x) => x.k === 'broke-word') && !(b.soc[String(a.id)].log ?? []).some((x) => x.k === 'broke-word'));
  } else assert.ok(p.st === 'kept' || q.st === 'kept', 'one of them came after all, by the dice');
});

import { sources } from '../src/sim/mind/claims';

test('at a meeting they arranged, where they stand is ground to speak of; so is paying back what one owed', () => {
  const w = run(town(), 60), M = w.ext.mind!, [a, b] = here(w), ca = w.cById.get(a.id)!, cb = w.cById.get(b.id)!;
  const p = promise(w, M, ca, canPromise(w, M, a, ca, b.id).find((x) => x.p.k === 'meet')!.p) as Exclude<ReturnType<typeof promise>, string>;
  const place = p.at!.replace(/^(to pray at |down to |to )/, '');
  p.due = w.tick;
  const e = remember(w, M, a, { k: 'deed', txt: `I kept my word to ${cb.name}`, v: 0.2, w: 0.4, who: [b.id] });
  const r = submit(w, { k: 'open', a: a.id, b: b.id, why: `We said we would meet at ${place}.`, subj: place, refs: [`e${e.id}`] });
  assert.ok(r.ok, r.why);
  const names = new Map([[ca.name.split(' ')[0], ca.id], [cb.name.split(' ')[0], cb.id]]);
  const S = sources(w, M, b, cb, r.conv);
  assert.notEqual(claimsOf(`We made a promise to meet at ${place}, so here we are.`, S, names)[0].k, 'unfounded');
  // someone else, not at the meeting, has no such ground
  const [, , o] = here(w), oc = w.cById.get(o.id)!;
  assert.ok(!sources(w, M, o, oc, r.conv).some((x) => /we are here at/.test(x.txt)));
  cb.wealth = 200;
  const lend = canPromise(w, M, b, cb, a.id, 98).find((x) => x.p.k === 'lend');
  if (lend) { promise(w, M, cb, lend.p); assert.notEqual(claimsOf('I gave you the coins back.', sources(w, M, a, ca), names)[0].k, 'unfounded'); }
});

test('kind words, talk of the listener and of promises kept are not "known otherwise"; real news of the stores still can be', () => {
  const S: Source[] = [{ ref: 'q1', txt: 'Teso promised to meet Nigea at the well; broken', k: 'lived', fade: 0 }, { ref: 'e1', txt: 'the stores are not full', k: 'seen', fade: 0, age: 3 }, { ref: 'e2', txt: 'I did not lend Teso any coins', k: 'lived', fade: 0, age: 3 }];
  for (const t of ['you did as promised', 'Good for you, Teso', 'I lent you those ten coins', 'I did not keep my word', 'I am not done with you, Teso']) assert.equal(contradicts(S, t), undefined, t);
  assert.ok(contradicts(S, 'the stores are full'));
  // seen weeks ago, the stores say nothing against today's news
  assert.equal(contradicts([{ ...S[1], age: 30 }], 'the stores are full'), undefined);
});
