import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, stateHash } from './helpers';
import { possess, act, acquaintances, playerCitizen, ADULT, type Act } from '../src/sim/mortal';
import { takeThrone, rule, throneOf, type RulerAct } from '../src/sim/ruler';
import { progress, guideReady, guideHtml, SEASON, type Mark, type GuideCtx } from '../src/ui/firststeps';
import { sanitize } from '../src/ui/settings';
import { DAYS_PER_YEAR, type Citizen, type Faction } from '../src/sim/types';
import type { World } from '../src/sim/world';

/** What the app does: run the action, and if the world accepted it and recorded a deed, mark it. */
function doMark(w: World, marks: Mark[], k: string, run: () => { ok: boolean }, extra: Partial<Mark> = {}) {
  const P = w.ext.player!;
  const before = P.deeds.length;
  const res = run();
  if (res.ok && P.deeds.length > before) {
    const d = P.deeds[P.deeds.length - 1];
    marks.push({ k, t: d.t, deed: P.deeds.length - 1, txt: d.txt, ...extra });
  }
  return res;
}
const ctx = (w: World, marks: Mark[]): GuideCtx => ({ w, marks, shots: 0, reel: 0 });
const lifeAct = (w: World, marks: Mark[], a: Act) => doMark(w, marks, a.k, () => act(w, a));

function adultInBigTown(w: World): Citizen {
  const big = w.settlements.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
  return big._res!.filter((c) => w.ageOf(c) >= 20 && w.ageOf(c) < 40 && c.army === undefined && !c.trip && c.migration === undefined && c.jailUntil <= w.tick).sort((a, b) => a.id - b.id)[0];
}

test('mortal first steps tick only on deeds the life recorded, and quote them', () => {
  const w = run(smallWorld(611), DAYS_PER_YEAR * 15);
  const c = adultInBigTown(w);
  possess(w, c);
  c.wealth += 200; // enough for a market purchase whatever the prices
  const marks: Mark[] = [];
  assert.ok(guideReady(w, 'mortal', false));
  let p = progress('mortal', ctx(w, marks));
  assert.equal(p.next?.id, 'work');
  assert.ok(!p.complete);
  // a refused action leaves the step undone
  lifeAct(w, marks, { k: 'talk', who: -999 });
  assert.equal(progress('mortal', ctx(w, marks)).steps[1].result, undefined);
  // a mark with no deed behind it (nothing the world recorded) never ticks
  assert.equal(progress('mortal', ctx(w, [{ k: 'job', t: w.tick, deed: 0, txt: 'Became a king' }])).steps[0].result, undefined);
  const r1 = lifeAct(w, marks, { k: 'job', prof: 'auto' });
  assert.ok(r1.ok);
  p = progress('mortal', ctx(w, marks));
  assert.equal(p.steps[0].result, w.ext.player!.deeds.at(-1)!.txt);
  assert.equal(p.next?.id, 'people');
  const o = acquaintances(w, c).find((a) => a.c.home === c.home && a.c.migration === undefined && a.c.id !== c.id)!;
  assert.ok(o, 'nobody in town to visit');
  const r2 = lifeAct(w, marks, { k: 'talk', who: o.c.id });
  assert.ok(r2.ok, (r2 as { msg?: string }).msg);
  assert.match(progress('mortal', ctx(w, marks)).steps[1].result!, new RegExp(o.c.name));
  const food = c.food;
  const r3 = lifeAct(w, marks, { k: 'buy', item: 'food' });
  assert.ok(r3.ok, (r3 as { msg?: string }).msg);
  assert.ok(c.food > food, 'buying did not add food');
  p = progress('mortal', ctx(w, marks));
  assert.ok(p.complete);
  assert.match(p.steps[2].result!, /^Bought /);
  assert.match(guideHtml('mortal', ctx(w, marks)), /3 of 3/);
});

test('the guide waits for a child to grow up, and says why a grown person cannot act yet', () => {
  const w = run(smallWorld(612), DAYS_PER_YEAR * 15);
  const kid = w.citizens.find((c) => w.ageOf(c) < ADULT - 2 && c.home >= 0)!;
  possess(w, kid);
  assert.equal(guideReady(w, 'mortal', false), false);
  const c = adultInBigTown(w);
  possess(w, c);
  assert.ok(guideReady(w, 'mortal', false));
  c.jailUntil = w.tick + 60;
  assert.match(guideHtml('mortal', ctx(w, [])), /For now: .* is in jail/);
  c.jailUntil = 0;
  assert.doesNotMatch(guideHtml('mortal', ctx(w, [])), /For now:/);
});

function bigRealm(w: World): Faction {
  return w.factions.filter((f) => !f.dead && w.cById.has(f.ruler)).sort((a, b) => (b._settlements?.length ?? 0) - (a._settlements?.length ?? 0) || a.id - b.id)[0];
}

test('ruler first steps: a decree, a building order, and a season whose result is read from the world', () => {
  const w = run(smallWorld(613), DAYS_PER_YEAR * 25);
  w.ext.mode = 'ruler';
  const f = bigRealm(w);
  assert.ok(takeThrone(w, f).ok);
  assert.ok(guideReady(w, 'ruler', false));
  const marks: Mark[] = [];
  const cap = w.sById.get(f.capital)!;
  const ruleAct = (a: RulerAct, extra: Partial<Mark> = {}) => doMark(w, marks, a.k, () => rule(w, a), { treasury: cap.treasury, ...extra });
  assert.equal(progress('ruler', ctx(w, marks)).next?.id, 'treasury');
  assert.ok(ruleAct({ k: 'tax', v: 0.2 }).ok);
  assert.match(progress('ruler', ctx(w, marks)).steps[0].result!, /tax/i);
  const s = f._settlements!.slice().sort((x, y) => (y._pop ?? 0) - (x._pop ?? 0))[0];
  assert.ok(ruleAct({ k: 'build', set: s.id, type: 'house' }, { set: s.id, type: 'house' }).ok);
  let p = progress('ruler', ctx(w, marks));
  assert.ok(p.steps[1].result!.includes(s.name));
  assert.equal(p.next?.id, 'season');
  const t0 = marks[0].t;
  while (w.tick < t0 + SEASON - 1) w.step();
  assert.equal(progress('ruler', ctx(w, marks)).steps[2].result, undefined, 'the season ticked early');
  w.step();
  p = progress('ruler', ctx(w, marks));
  assert.ok(p.complete);
  const res = p.steps[2].result!;
  // the treasury figures are the capital's, then and now
  assert.ok(res.includes(`${cap.name}'s treasury ${Math.round(marks[0].treasury!)} → ${Math.round(cap.treasury)}`), res);
  // what it says of the ordered town is true of the world
  if (s.building?.type === 'house') assert.match(res, new RegExp(`${s.name} is building new houses: \\d+% done|${s.name} began new houses`));
  else if (w.events.some((e) => e.set === s.id && e.t >= marks[1].t && e.txt.includes('by order of'))) assert.match(res, /by order of/);
  else if (f.decree?.orders?.[s.id]) assert.match(res, /will start/);
  else assert.match(res, /could not start/);
  // withdrawing an order is not ordering one
  const m2: Mark[] = [];
  doMark(w, m2, 'unbuild', () => rule(w, { k: 'build', set: s.id, type: null }));
  assert.equal(progress('ruler', ctx(w, m2)).steps[1].result, undefined);
  assert.equal(throneOf(w), f);
});

test('director first steps follow the controls, each only by its own kind', () => {
  const w = smallWorld(614);
  assert.equal(guideReady(w, 'director', false), false);
  assert.ok(guideReady(w, 'director', true));
  const marks: Mark[] = [{ k: 'next', t: 0, txt: 'Cut to “A storm” (shot 2)' }];
  let p = progress('director', ctx(w, marks));
  assert.equal(p.steps[0].result, undefined);
  assert.equal(p.steps[1].result, 'Cut to “A storm” (shot 2)');
  assert.equal(p.next?.id, 'hold');
  marks.push({ k: 'hold', t: 0, txt: 'Held on “A storm”' }, { k: 'export', t: 0, txt: 'Exported the reel: 2 scenes, 14 s, as a story file' });
  p = progress('director', ctx(w, marks));
  assert.ok(p.complete);
});

test('the guide only reads the world: it changes no state', () => {
  const w = run(smallWorld(615), DAYS_PER_YEAR * 10);
  const c = adultInBigTown(w);
  possess(w, c);
  const h = stateHash(w);
  for (const m of ['mortal', 'ruler', 'director'] as const) { progress(m, ctx(w, [])); guideHtml(m, ctx(w, [])); guideReady(w, m, true); }
  assert.equal(stateHash(w), h);
  assert.equal(playerCitizen(w), c);
});

test('the modes whose first steps are done are kept, anything else is dropped', () => {
  assert.deepEqual(sanitize({ guided: ['ruler', 'ruler', 'god', 7, 'mortal'] }).guided, ['ruler', 'mortal']);
  assert.deepEqual(sanitize({ guided: 'mortal' }).guided, []);
  assert.deepEqual(sanitize({}).guided, []);
});
