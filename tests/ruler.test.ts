import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, checkInvariants } from './helpers';
import { takeThrone, rule, throneOf, governorCandidates, heirCandidates, foreignViews, realmReport } from '../src/sim/ruler';
import { playerCitizen } from '../src/sim/mortal';
import { measureBlocs } from '../src/sim/statecraft';
import { serializeWorld, deserializeWorld } from '../src/sim/serialize';
import { DAYS_PER_YEAR, type Faction } from '../src/sim/types';
import type { World } from '../src/sim/world';

/** The realm with the most towns, so decrees have towns to act on. */
function bigRealm(w: World): Faction {
  return w.factions.filter((f) => !f.dead && w.cById.has(f.ruler)).sort((a, b) => (b._settlements?.length ?? 0) - (a._settlements?.length ?? 0) || a.id - b.id)[0];
}
function rulerWorld(seed: number, years = 25) {
  const w = run(smallWorld(seed), DAYS_PER_YEAR * years);
  w.ext.mode = 'ruler';
  const f = bigRealm(w);
  assert.ok(takeThrone(w, f).ok);
  return { w, f };
}
const copy = (w: World) => deserializeWorld(serializeWorld(w));
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

test('taking a throne: the player lives the ruler and governs only in Ruler Mode', () => {
  const { w, f } = rulerWorld(401);
  assert.equal(playerCitizen(w)?.id, f.ruler);
  assert.equal(w.playerRealm(), f);
  assert.equal(w.ext.player?.realm, f.id);
  w.ext.mode = 'mortal';
  assert.equal(w.playerRealm(), undefined, 'outside Ruler Mode the council governs');
  assert.equal(throneOf(w), f, 'the person still holds the throne');
  const rep = realmReport(w, f)!;
  assert.ok(rep.pop > 0 && rep.towns.length > 0);
});

test('a high tax decree fills treasuries and costs happiness and loyalty', () => {
  const { w } = rulerWorld(402);
  const a = copy(w), b = copy(w);
  const fa = throneOf(a)!, fb = throneOf(b)!;
  assert.ok(rule(a, { k: 'tax', v: 0.38 }).ok);
  assert.ok(rule(b, { k: 'tax', v: 0.03 }).ok);
  run(a, DAYS_PER_YEAR * 2); run(b, DAYS_PER_YEAR * 2);
  const towns = (x: World, f: Faction) => x.settlements.filter((s) => s.faction === f.id && (s._pop ?? 0) > 0);
  const ta = towns(a, fa), tb = towns(b, fb);
  assert.ok(avg(ta.map((s) => s.taxRate)) > avg(tb.map((s) => s.taxRate)) + 0.15, 'towns did not follow the decree');
  const tax = (x: World, f: Faction) => towns(x, f).reduce((s, t) => s + (t.taxAvg ?? 0), 0);
  assert.ok(tax(a, fa) > tax(b, fb) * 1.5, `tax income ${tax(a, fa)} vs ${tax(b, fb)}`);
  const happy = (x: World, f: Faction) => avg(x.citizens.filter((c) => c.faction === f.id && c.prof !== 'child').map((c) => c.happy));
  assert.ok(happy(a, fa) < happy(b, fb), 'heavy taxes did not hurt');
  assert.ok(avg(ta.map((s) => s.loyalty)) < avg(tb.map((s) => s.loyalty)), 'heavy taxes did not cost loyalty');
  assert.deepEqual(checkInvariants(a), []);
});

test('the levy raises the standing army; a tithe moves coins to the capital', () => {
  const { w, f } = rulerWorld(403);
  const a = copy(w), b = copy(w);
  rule(a, { k: 'levy', v: 2.5 }); rule(a, { k: 'tithe', v: 0.4 });
  run(a, 60); run(b, 60);
  const posts = (x: World) => x.settlements.filter((s) => s.faction === f.id).reduce((n, s) => n + s.desiredSoldiers, 0);
  assert.ok(posts(a) > posts(b), `posts ${posts(a)} vs ${posts(b)}`);
  const capA = a.sById.get(throneOf(a)!.capital)!;
  const tithe = Object.values(a.settlements).reduce((n, s) => n + (s.ledger?.tithe ?? 0) + (s.lastLedger?.tithe ?? 0), 0);
  if (throneOf(a)!._settlements!.length > 1) {
    assert.ok((capA.ledger?.tithe ?? 0) + (capA.lastLedger?.tithe ?? 0) > 0, 'the capital received no tithe');
    assert.ok(Math.abs(tithe) < 1e-6, 'tithes did not balance');
  }
});

test('a building order is begun by the town', () => {
  const { w, f } = rulerWorld(404);
  const s = f._settlements!.slice().sort((x, y) => (y._pop ?? 0) - (x._pop ?? 0))[0];
  const r = rule(w, { k: 'build', set: s.id, type: 'house' });
  assert.ok(r.ok, r.msg);
  let begun = false;
  for (let i = 0; i < 200 && !begun; i++) {
    w.step();
    begun = !(w.playerRealm()?.decree?.orders?.[s.id]) && (s.building?.type === 'house' || w.events.some((e) => e.set === s.id && e.txt.includes('by order of')));
  }
  assert.ok(begun, 'the order was never begun');
  assert.ok(!rule(w, { k: 'build', set: s.id, type: 'aqueduct' }).ok || f.techs.includes('engineering'), 'an impossible order was accepted');
});

test('appointing a governor: it holds, the appointee is grateful and the dismissed resent it', () => {
  const { w, f } = rulerWorld(406, 20);
  const s = f._settlements!.find((x) => x.id !== f.capital && governorCandidates(w, x).length > 0);
  assert.ok(s, 'no town to appoint a governor in');
  const old = w.cById.get(s.leader);
  const pick = governorCandidates(w, s)[0];
  const me = playerCitizen(w)!;
  const before = old ? old.rel.get(me.id) ?? 0 : 0;
  assert.ok(rule(w, { k: 'appoint', set: s.id, cit: pick.id }).ok);
  assert.equal(s.leader, pick.id);
  if (old) assert.ok((old.rel.get(me.id) ?? 0) < before, 'the dismissed governor does not mind');
  assert.ok(!rule(w, { k: 'appoint', set: s.id, cit: governorCandidates(w, s)[0]?.id ?? -1 }).ok, 'no cooldown on appointments');
  run(w, 45);
  if (w.cById.has(pick.id) && pick.home === s.id) assert.equal(s.leader, pick.id, 'the appointment did not hold');
});

test('war and peace are the player\'s: the court neither declares war nor makes peace for the realm', () => {
  const { w, f } = rulerWorld(406, 20);
  for (const o of w.factions) { const r = f.relations[o.id]; if (r && r.state === 'war') { /* inherited wars stay the player's to end */ } }
  const ours = (txt: string) => txt.startsWith(`⚔️ The ${f.name} declared war`);
  const mark = w.events.length ? w.events[w.events.length - 1].id : 0;
  const target = foreignViews(w, f).find((v) => v.rel === 'peace');
  if (target) assert.ok(rule(w, { k: 'war', fac: target.o.id }).ok);
  run(w, DAYS_PER_YEAR * 6);
  if (!w.playerRealm()) return; // the throne was lost: covered elsewhere
  const declared = w.events.filter((e) => e.id > mark && ours(e.txt));
  assert.ok(declared.length <= (target ? 1 : 0), `the court declared war on its own: ${declared.map((e) => e.txt).join(' | ')}`);
  if (target && f.relations[target.o.id]?.state === 'war') {
    // any peace the enemy wants waits for an answer
    const offer = f.decree?.offers?.find((o) => o.from === target.o.id && o.kind === 'peace');
    if (offer) { assert.ok(rule(w, { k: 'answer', fac: target.o.id, kind: 'peace', yes: true }).ok); assert.equal(f.relations[target.o.id].state, 'truce'); }
  }
  assert.deepEqual(checkInvariants(w), []);
});

test('suing for peace: refused while the enemy is far ahead, accepted when even', () => {
  const { w, f } = rulerWorld(406);
  const o = foreignViews(w, f).find((v) => v.rel !== 'war' && v.rel !== 'alliance')?.o;
  assert.ok(o, 'no neighbour');
  assert.ok(rule(w, { k: 'war', fac: o.id }).ok);
  f.relations[o.id].warScore = -60; o.relations[f.id].warScore = 60;
  const r1 = rule(w, { k: 'peace', fac: o.id, tribute: false });
  assert.ok(!r1.ok, 'a winning enemy accepted peace');
  assert.ok(!rule(w, { k: 'peace', fac: o.id, tribute: false }).ok, 'envoys can be spammed');
  run(w, 31);
  f.relations[o.id].warScore = 0; o.relations[f.id].warScore = 0;
  if (f.relations[o.id].state === 'war') assert.ok(!rule(w, { k: 'peace', fac: o.id, tribute: false }).ok, 'peace in the first year without paying');
  run(w, DAYS_PER_YEAR);
  f.relations[o.id].warScore = 0; o.relations[f.id].warScore = 0;
  assert.equal(w.playerRealm(), f, 'the throne was lost during the test');
  assert.equal(f.relations[o.id].state, 'war');
  const r2 = rule(w, { k: 'peace', fac: o.id, tribute: false });
  assert.ok(r2.ok, r2.msg);
  assert.equal(f.relations[o.id].state, 'truce');
});

test('gifts cost the treasury and warm the other court', () => {
  const { w, f } = rulerWorld(408);
  const o = foreignViews(w, f).find((v) => v.rel !== 'war')?.o;
  assert.ok(o, 'no neighbour');
  const cap = w.sById.get(f.capital)!;
  cap.treasury = Math.max(cap.treasury, 200);
  const t0 = cap.treasury, op0 = o.relations[f.id]?.opinion ?? 0;
  assert.ok(rule(w, { k: 'gift', fac: o.id, amt: 100 }).ok);
  assert.ok(Math.abs(cap.treasury - (t0 - 100)) < 1e-9);
  assert.ok(o.relations[f.id].opinion > op0);
  assert.ok(!rule(w, { k: 'gift', fac: o.id, amt: 1e9 }).ok, 'gave coins it did not have');
});

test('changing the law of succession angers the nobility and clergy', () => {
  const { w, f } = rulerWorld(409);
  f.form = 'monarchy';
  const law = f.law === 'elective' ? 'primogeniture' : 'elective';
  assert.ok(rule(w, { k: 'law', law }).ok);
  assert.equal(f.law, law);
  assert.ok(!rule(w, { k: 'law', law: 'strongest' }).ok, 'laws can be changed every day');
  measureBlocs(w);
  const g = (f.blocs ?? []).filter((b) => b.k === 'nobility' || b.k === 'clergy');
  for (const b of g) assert.equal(b.grievance, 'the ruler set aside custom');
});

test('a named heir succeeds when the ruler dies, and the fall is recorded', () => {
  const { w, f } = rulerWorld(410);
  f.form = 'monarchy'; f.law = 'primogeniture';
  const cand = heirCandidates(w, f).find((h) => h.kin === 'notable') ?? heirCandidates(w, f)[0];
  assert.ok(cand, 'no heir candidates');
  assert.ok(rule(w, { k: 'heir', cit: cand.c.id }).ok);
  const me = playerCitizen(w)!;
  w.kill(me, 'test');
  w.step();
  const now = w.cById.get(f.ruler);
  // a rival may still contest the named heir; either way the throne passed and the loss is recorded
  assert.ok(now && now.id !== me.id);
  if (now!.id !== cand.c.id) assert.ok(w.events.some((e) => e.txt.includes('Succession crisis')), 'the named heir was passed over without a contest');
  assert.equal(w.ext.player?.realm, undefined);
  assert.match(w.ext.player?.fell?.how ?? '', /died/);
  // carrying on as the new ruler restores the throne
  assert.ok(takeThrone(w, f).ok);
  assert.equal(w.playerRealm(), f);
});

test('abdication: the realm chooses a successor and the player lives on', () => {
  const { w, f } = rulerWorld(411);
  const me = playerCitizen(w)!;
  assert.ok(rule(w, { k: 'abdicate' }).ok);
  w.step();
  assert.ok(w.cById.has(me.id));
  assert.notEqual(f.ruler, me.id);
  assert.ok(w.cById.has(f.ruler), 'no successor');
  assert.equal(w.playerRealm(), undefined);
  assert.match(w.ext.player?.fell?.how ?? '', /gave up the throne/);
  assert.ok(!rule(w, { k: 'tax', v: 0.2 }).ok, 'a former ruler can still decree');
});

test('decrees and the throne survive save and load, and the run stays deterministic', () => {
  const { w } = rulerWorld(412);
  rule(w, { k: 'tax', v: 0.25 }); rule(w, { k: 'levy', v: 1.5 });
  const a = copy(w), b = copy(w);
  assert.equal(throneOf(a)?.decree?.tax, 0.25);
  run(a, 200); run(b, 200);
  assert.equal(serializeWorld(a), serializeWorld(b));
});

test('an unpopular ruler of a republic is voted out, and the loss is recorded from the vote', () => {
  const { w, f } = rulerWorld(413);
  f.form = 'republic'; f.law = 'election';
  const me = playerCitizen(w)!;
  me.traits.cha = 0; me.renown = 0;
  for (const c of w.citizens) if (c.faction === f.id) c.rel.set(me.id, -100);
  // the next yearly reckoning at day 45 holds the vote
  f.nextElection = w.tick;
  for (let i = 0; i < DAYS_PER_YEAR + 5 && w.playerRealm(); i++) w.step();
  assert.equal(w.playerRealm(), undefined, 'still in power');
  assert.ok(w.cById.has(me.id), 'the ruler should have survived the vote');
  assert.match(w.ext.player?.fell?.how ?? '', /election|vote/);
});
