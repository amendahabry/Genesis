import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, checkInvariants, stateHash } from './helpers';
import { possess, act, playerCitizen, jobOptions, acquaintances, destinations, release } from '../src/sim/mortal';
import { serializeWorld, deserializeWorld } from '../src/sim/serialize';
import { DAYS_PER_YEAR } from '../src/sim/types';
import type { World } from '../src/sim/world';
import type { Citizen } from '../src/sim/types';

/** A single adult in a sizeable town: the usual starting point. */
function pickSingle(w: World): Citizen {
  const big = w.settlements.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
  const ok = (c: Citizen) => w.ageOf(c) >= 18 && w.ageOf(c) < 40 && c.army === undefined && !c.trip && c.migration === undefined;
  const pool = big._res!.filter(ok);
  return pool.filter((c) => c.spouse < 0).sort((a, b) => a.id - b.id)[0] ?? pool.sort((a, b) => a.id - b.id)[0];
}

test('possessed: the player chooses the work, and the person keeps it', () => {
  const w = run(smallWorld(301), DAYS_PER_YEAR * 15);
  const c = pickSingle(w);
  possess(w, c);
  const open = jobOptions(w, c).filter((o) => o.open && o.prof !== c.prof);
  assert.ok(open.length > 0, 'no other work open');
  const pick = open[open.length - 1].prof;
  const r = act(w, { k: 'job', prof: pick });
  assert.ok(r.ok, r.msg);
  assert.equal(c.prof, pick);
  // a closed job is refused with a reason from the world
  const closed = jobOptions(w, c).find((o) => !o.open);
  if (closed) { const r2 = act(w, { k: 'job', prof: closed.prof }); assert.equal(r2.ok, false); assert.ok(r2.msg.length > 10); }
  run(w, DAYS_PER_YEAR);
  if (w.cById.has(c.id) && c.home >= 0 && !['soldier', 'scholar', 'priest', 'merchant'].includes(pick)) assert.equal(c.prof, pick, 'the person changed their work on their own');
  assert.deepEqual(checkInvariants(w), []);
});

test('buying food moves food and coins; buying a home is the town\'s sale', () => {
  const w = run(smallWorld(302), DAYS_PER_YEAR * 12);
  const c = pickSingle(w);
  possess(w, c);
  const s = c._s!;
  c.wealth = 500; c.food = 0;
  const stock = s.stock.food, wealth = c.wealth;
  const r = act(w, { k: 'buy', item: 'food' });
  assert.ok(r.ok, r.msg);
  assert.ok(c.food > 0 && s.stock.food < stock && c.wealth < wealth);
  assert.ok(Math.abs((stock - s.stock.food) * s.price.food - (wealth - c.wealth)) < 1e-6, 'paid the market price');
  const est = c.estate, tre = s.treasury;
  const h = act(w, { k: 'buy', item: 'home' });
  if (h.ok) { assert.equal(c.estate, est + 1); assert.ok(s.treasury > tre); }
  else assert.match(h.msg, /costs \d+ coins/);
});

test('friendship is earned day by day, and only a friend says yes', () => {
  const w = run(smallWorld(303), DAYS_PER_YEAR * 15);
  const c = pickSingle(w);
  possess(w, c);
  const s = c._s!;
  const o = s._res!.filter((x) => x.sex !== c.sex && x.spouse < 0 && Math.abs(w.ageOf(x) - w.ageOf(c)) < 10 && w.ageOf(x) >= 16 && !c.parents.some((p) => x.parents.includes(p))).sort((a, b) => (a.rel.get(c.id) ?? 0) - (b.rel.get(c.id) ?? 0))[0];
  assert.ok(o, 'no one to court in this town');
  o.rel.delete(c.id);
  const refused = act(w, { k: 'propose', who: o.id });
  assert.equal(refused.ok, false);
  assert.equal(c.spouse, -1);
  // daily visits (one a day) build an opinion; then the proposal can succeed
  let married = false;
  for (let d = 0; d < 120 && !married; d++) {
    if (!w.cById.has(o.id) || !w.cById.has(c.id) || o.home !== c.home) break;
    act(w, { k: 'talk', who: o.id });
    if (d % 10 === 9 && o.spouse < 0) married = act(w, { k: 'propose', who: o.id }).ok;
    w.step();
  }
  if (w.cById.has(o.id) && w.cById.has(c.id)) {
    assert.ok((o.rel.get(c.id) ?? 0) > 25, `opinion only ${o.rel.get(c.id)}`);
    if (married) assert.equal(c.spouse, o.id);
  }
});

test('nobody marries the player\'s person without the player', () => {
  const w = run(smallWorld(304), DAYS_PER_YEAR * 15);
  const c = pickSingle(w);
  possess(w, c);
  run(w, DAYS_PER_YEAR * 8);
  if (w.cById.has(c.id)) assert.equal(c.spouse, -1);
});

test('a life ends; it can be continued by an heir, and the world goes on', () => {
  const w = run(smallWorld(305), DAYS_PER_YEAR * 30);
  const parent = w.citizens.find((c) => c.children.some((k) => w.cById.has(k)) && w.ageOf(c) > 30)!;
  possess(w, parent);
  w.kill(parent, 'a fever');
  const P = w.ext.player!;
  assert.equal(P.cit, -1);
  assert.ok(P.ended && P.ended.heirs.length > 0, 'no heirs recorded');
  const heir = w.cById.get(P.ended!.heirs[0])!;
  possess(w, heir, 'heir');
  assert.equal(playerCitizen(w), heir);
  assert.equal(P.lives.length, 2);
  assert.equal(P.lives[0].cause, 'a fever');
  run(w, 60);
  assert.deepEqual(checkInvariants(w), []);
});

test('standing for election puts the person on the ballot, and the result is recorded', () => {
  const w = run(smallWorld(306), DAYS_PER_YEAR * 20);
  const f = w.factions.filter((x) => !x.dead).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
  // a people whose culture suits a republic (so no reform undoes it), voting at the next yearly count
  f.form = 'republic'; f.law = 'election'; f.nextElection = w.tick + 2;
  f.culture.collectivism = 0.8; f.culture.tradition = 0.2;
  const c = w.citizens.filter((x) => x.faction === f.id && w.ageOf(x) >= 30 && w.ageOf(x) < 50 && x.notoriety < 40 && x.id !== f.ruler && x.army === undefined).sort((a, b) => b.renown - a.renown)[0];
  possess(w, c);
  const r = act(w, { k: 'stand' });
  assert.ok(r.ok, r.msg);
  const P = w.ext.player!;
  for (let d = 0; d < DAYS_PER_YEAR + 5 && !P.deeds.some((x) => /election/.test(x.txt) && x.t > 0 && /Won|Lost|Could not/.test(x.txt)); d++) w.step();
  assert.ok(P.deeds.some((d) => /(Won|Lost) the .* election with \d+% of the vote/.test(d.txt)), `no election result: ${P.deeds.map((d) => d.txt).join(' | ')}`);
  assert.equal(P.candidate, -1);
});

test('moving takes the family to the new town', () => {
  const w = run(smallWorld(307), DAYS_PER_YEAR * 20);
  const c = w.citizens.find((x) => x.spouse >= 0 && w.cById.get(x.spouse)?.home === x.home && w.ageOf(x) > 20 && w.ageOf(x) < 45 && x.army === undefined && !x.trip && x.migration === undefined && destinations(w, x).some((d) => d.ok))!;
  possess(w, c);
  const dest = destinations(w, c).find((d) => d.ok)!;
  const r = act(w, { k: 'move', to: dest.s.id });
  assert.ok(r.ok, r.msg);
  assert.equal(c.home, dest.s.id);
  assert.equal(w.cById.get(c.spouse)!.home, dest.s.id);
  // a far town is refused with the world's reason
  const far = destinations(w, c).find((d) => !d.ok);
  if (far) assert.equal(act(w, { k: 'move', to: far.s.id }).ok, false);
});

test('a possessed world saves, loads and continues identically', () => {
  const w = run(smallWorld(308), DAYS_PER_YEAR * 12);
  const c = pickSingle(w);
  possess(w, c);
  act(w, { k: 'job', prof: 'idle' });
  for (const a of acquaintances(w, c).slice(0, 3)) act(w, { k: 'talk', who: a.c.id });
  run(w, 50);
  const l = deserializeWorld(serializeWorld(w));
  assert.equal(l.ext.player!.cit, c.id);
  run(w, 200); run(l, 200);
  assert.equal(stateHash(l), stateHash(w));
  release(w);
  assert.equal(w.ext.player!.cit, -1);
});
