import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, checkInvariants, stateHash } from './helpers';
import { takeThrone, rule, throneOf, foreignViews, campaignTargets, townPrice, spymasterCandidates, spySkill } from '../src/sim/ruler';
import { serializeWorld, deserializeWorld } from '../src/sim/serialize';
import { DAYS_PER_YEAR, type Faction, type Plot, type Settlement } from '../src/sim/types';
import type { World } from '../src/sim/world';

function rulerWorld(seed: number, years = 25) {
  const w = run(smallWorld(seed), DAYS_PER_YEAR * years);
  w.ext.mode = 'ruler';
  const f = w.factions.filter((x) => !x.dead && w.cById.has(x.ruler)).sort((a, b) => (b._settlements?.length ?? 0) - (a._settlements?.length ?? 0) || a.id - b.id)[0];
  assert.ok(takeThrone(w, f).ok);
  return { w, f };
}
const copy = (w: World) => deserializeWorld(serializeWorld(w));
const realmIn = (w: World) => throneOf(w)!;
/** Armies of the realm launched after day t, with their targets. */
const launched = (w: World, f: Faction, since: number, seen: Map<number, number>) => {
  for (const a of w.armies) if (a.faction === f.id && a.started >= since && !seen.has(a.id)) seen.set(a.id, a.target);
};
/** A war with a neighbour that has towns the army can reach. */
function atWar(w: World, f: Faction) {
  const o = foreignViews(w, f).filter((v) => v.rel !== 'alliance' && (v.o._settlements?.length ?? 0) >= 2).map((v) => v.o)
    .find((o) => (o._settlements ?? []).some((s) => (f._settlements ?? []).some((m) => w.reachable(f.id, m.x, m.y, s.x, s.y))));
  assert.ok(o, 'precondition: a neighbour with two or more towns within reach');
  if (f.relations[o.id]?.state !== 'war') assert.ok(rule(w, { k: 'war', fac: o.id }).ok);
  return o;
}

test('army orders: armies march on the ordered town; a defensive stance keeps them home; recall brings them back', () => {
  const { w, f } = rulerWorld(429, 20);
  const o = atWar(w, f);
  assert.ok(rule(w, { k: 'levy', v: 2.5 }).ok);
  run(w, DAYS_PER_YEAR / 2);
  const targets = campaignTargets(w, realmIn(w)).filter((t) => t.reach);
  assert.ok(targets.length >= 2, 'precondition: two reachable enemy towns');
  const pick = targets[targets.length - 1].s; // the farthest reachable: not where the generals would go first
  const A = copy(w), B = copy(w), C = copy(w);
  const fa = realmIn(A), fb = realmIn(B), fc = realmIn(C);
  assert.ok(rule(A, { k: 'target', set: pick.id }).ok);
  assert.equal(fa.decree?.target, pick.id);
  assert.ok(rule(C, { k: 'stance', v: 'defend' }).ok);
  const t0 = A.tick;
  const sa = new Map<number, number>(), sb = new Map<number, number>(), sc = new Map<number, number>();
  for (let d = 0; d < DAYS_PER_YEAR * 2; d++) {
    A.step(); B.step(); C.step();
    launched(A, fa, t0, sa); launched(B, fb, t0, sb); launched(C, fc, t0, sc);
    assert.ok(!A.armies.some((a) => a.faction === fa.id && a.soldiers.includes(fa.ruler)), 'the player was carried off to war');
  }
  assert.ok(sb.size > 0, 'precondition: left alone, the realm takes the field');
  assert.equal(sc.size, 0, 'a defensive stance still sent armies out');
  assert.ok(sa.size > 0, 'under orders no army marched');
  const onTarget = [...sa.values()].filter((t) => t === pick.id).length;
  // the order binds while the town is an enemy's; once taken or at peace it lapses
  if (fa.decree?.target === pick.id) assert.equal(onTarget, sa.size, `armies ignored the order: ${[...sa.values()].join(',')} vs ${pick.id}`);
  else assert.ok(onTarget > 0, 'no army marched on the ordered town before the order lapsed');
  assert.ok([...sb.values()].some((t) => t !== pick.id), 'precondition: the generals alone would choose other towns');
  // recall: armies in the field turn home
  const marching = A.armies.filter((a) => a.faction === fa.id && a.state === 'march');
  if (marching.length) { assert.ok(rule(A, { k: 'recall' }).ok); assert.ok(marching.every((a) => a.state === 'return')); }
  else assert.ok(!rule(A, { k: 'recall' }).ok);
  assert.ok(!rule(A, { k: 'target', set: (fa._settlements ?? [])[0].id }).ok, 'an order against our own town');
  assert.deepEqual(checkInvariants(A), []);
  void o;
});

test('peace terms: towns are demanded when the war is won and given when it is lost; the treaty is kept', () => {
  const { w, f } = rulerWorld(429, 20);
  const o = atWar(w, f);
  const r = f.relations[o.id], t = o.relations[f.id];
  r.since = t.since = w.tick - DAYS_PER_YEAR * 2;
  const theirs = (o._settlements ?? []).filter((s) => s.id !== o.capital).sort((a, b) => townPrice(a) - townPrice(b));
  assert.ok(theirs.length, 'precondition: a town besides their capital');
  const want = theirs[0];
  const price = townPrice(want);
  // a narrow lead does not buy a town
  r.warScore = price - 5; t.warScore = 0;
  const A = copy(w);
  const no1 = rule(A, { k: 'peace', fac: o.id, tribute: false, cede: [want.id] });
  assert.ok(!no1.ok && /cost them/.test(no1.msg), no1.msg);
  assert.equal(A.sById.get(want.id)!.faction, o.id);
  assert.ok(!rule(A, { k: 'peace', fac: o.id, tribute: false, cede: [o.capital] }).ok, 'a capital was demanded');
  // a lead larger than its price does
  const B = copy(w);
  const fb = realmIn(B), ob = B.fById.get(o.id)!;
  fb.relations[ob.id].warScore = price + 10; ob.relations[fb.id].warScore = 0;
  const op0 = ob.relations[fb.id].opinion;
  const res = rule(B, { k: 'peace', fac: ob.id, tribute: false, cede: [want.id] });
  assert.ok(res.ok, res.msg);
  const s = B.sById.get(want.id)!;
  assert.equal(s.faction, fb.id);
  assert.ok((s._res ?? []).every((c) => !B.cById.has(c.id) || c.faction === fb.id), 'residents kept their old allegiance');
  assert.equal(fb.relations[ob.id].state, 'truce');
  assert.ok(ob.relations[fb.id].opinion < op0, 'the ceding court did not resent it');
  assert.ok(B.events.some((e) => e.txt.includes(`By treaty, ${want.name} passes`)), 'the cession was not recorded');
  run(B, DAYS_PER_YEAR);
  assert.equal(B.sById.get(want.id)?.faction ?? fb.id, fb.id, 'the town reverted');
  assert.deepEqual(checkInvariants(B), []);
  // losing: a town of ours buys peace the enemy would otherwise refuse
  const C = copy(w);
  const fc = realmIn(C), oc = C.fById.get(o.id)!;
  const ours = (fc._settlements ?? []).filter((x: Settlement) => x.id !== fc.capital).sort((a, b) => townPrice(b) - townPrice(a))[0];
  assert.ok(ours, 'precondition: a town of ours besides the capital');
  fc.relations[oc.id].warScore = 0; oc.relations[fc.id].warScore = Math.min(55, townPrice(ours) - 2);
  assert.ok(!rule(C, { k: 'peace', fac: oc.id, tribute: false }).ok, 'precondition: plain peace is refused');
  run(C, 31);
  assert.ok(fc.relations[oc.id]?.state === 'war' && C.sById.get(ours.id)?.faction === fc.id, 'precondition: still at war and still holding the town');
  fc.relations[oc.id].warScore = 0; oc.relations[fc.id].warScore = Math.min(55, townPrice(C.sById.get(ours.id)!) - 2);
  const g = rule(C, { k: 'peace', fac: oc.id, tribute: false, give: [ours.id] });
  assert.ok(g.ok, g.msg);
  assert.equal(C.sById.get(ours.id)!.faction, oc.id);
  assert.equal(fc.relations[oc.id].state, 'truce');
});

/** A small conspiracy in the realm, as the world would seed one. */
function plant(w: World, f: Faction, skip: number[]): Plot {
  const adults = (f._settlements ?? []).flatMap((s) => s._res ?? []).filter((c) => w.cById.has(c.id) && c.faction === f.id && c.prof !== 'child' && c.prof !== 'soldier' && c.id !== f.ruler && !skip.includes(c.id) && w.ageOf(c) > 20 && c.jailUntil <= w.tick)
    .sort((a, b) => a.id - b.id);
  const members = adults.slice(0, 4).map((c) => c.id);
  const p: Plot = { id: w.id(), faction: f.id, leader: members[0], members, since: w.tick, aim: 'throne', bloc: 'commoners' };
  w.ext.plots = w.ext.plots.filter((x) => x.faction !== f.id);
  w.ext.plots.push(p);
  return p;
}

test('a spymaster uncovers plots, never names the innocent, and the ruler can act on what is found', () => {
  const { w, f } = rulerWorld(406, 20);
  const cands = spymasterCandidates(w, f);
  assert.ok(cands.length >= 3);
  for (let i = 1; i < cands.length; i++) assert.ok(spySkill(cands[i - 1]) >= spySkill(cands[i]));
  const sm = cands[0];
  // without a spymaster nothing is reported
  const N = copy(w);
  plant(N, realmIn(N), []);
  run(N, DAYS_PER_YEAR);
  assert.ok(!(realmIn(N)?.decree?.intel?.length), 'intel without a spymaster');
  assert.ok(rule(w, { k: 'spymaster', cit: sm.id }).ok);
  assert.ok(!rule(w, { k: 'spymaster', cit: cands[1].id }).ok, 'spymasters can be swapped every day');
  let found = false;
  for (let season = 0; season < 16 && !found; season++) {
    if (!w.ext.plots.some((p) => p.faction === f.id)) plant(w, f, [sm.id]);
    run(w, 30);
    assert.equal(w.playerRealm(), f, 'the throne was lost during the test');
    for (const x of f.decree?.intel ?? []) {
      const p = w.ext.plots.find((q) => q.id === x.plot)!;
      assert.ok(p, 'intel on a plot that is gone');
      assert.ok(x.known.every((id) => p.members.includes(id)), 'the spymaster named someone not in the plot');
      assert.ok(x.known.includes(p.leader));
      found = true;
    }
  }
  assert.ok(found, 'a skilled spymaster found nothing in four years');
  assert.ok(w.ext.player!.deeds.some((d) => d.txt.includes('uncovered a conspiracy')));
  const intel = f.decree!.intel![0];
  const plot = w.ext.plots.find((p) => p.id === intel.plot)!;
  const lead = w.cById.get(plot.leader)!;
  // arrest: the leader is banished, the plot ends
  const A = copy(w);
  const ra = rule(A, { k: 'plot', plot: plot.id, how: 'arrest' });
  assert.ok(ra.ok, ra.msg);
  assert.ok(!A.ext.plots.some((p) => p.id === plot.id), 'the plot survived the arrest of its leader');
  const la = A.cById.get(lead.id);
  assert.ok(!la || la.faction !== realmIn(A).id || la.jailUntil > A.tick, 'the leader is still free at court');
  for (const id of intel.known) { const c = A.cById.get(id); if (c && id !== lead.id) assert.ok(c.jailUntil > A.tick); }
  assert.ok(!(realmIn(A).decree?.intel ?? []).some((x) => x.plot === plot.id));
  // execution: the known plotters die and their kin remember
  const E = copy(w);
  const kin = [lead.spouse, ...lead.children, ...lead.parents].map((id) => E.cById.get(id)).filter((c) => c && c.id !== realmIn(E).ruler);
  const before = kin.map((c) => c!.rel.get(realmIn(E).ruler) ?? 0);
  assert.ok(rule(E, { k: 'plot', plot: plot.id, how: 'execute' }).ok);
  for (const id of intel.known) assert.ok(!E.cById.has(id), 'a condemned plotter lives');
  kin.forEach((c, i) => { if (E.cById.has(c!.id)) assert.ok((c!.rel.get(realmIn(E).ruler) ?? 0) < before[i], 'kin did not resent the execution'); });
  // pardon: the leader thinks better of the ruler
  const P = copy(w);
  const op = P.cById.get(lead.id)!.rel.get(realmIn(P).ruler) ?? 0;
  assert.ok(rule(P, { k: 'plot', plot: plot.id, how: 'pardon' }).ok);
  assert.ok((P.cById.get(lead.id)!.rel.get(realmIn(P).ruler) ?? 0) > op);
  // a leader who died since the report: nothing to strike at, and the stale report is dropped
  const G = copy(w);
  G.kill(G.cById.get(lead.id)!, 'a fever');
  const rg = rule(G, { k: 'plot', plot: plot.id, how: 'arrest' });
  assert.ok(!rg.ok && /dead or gone/.test(rg.msg), rg.msg);
  assert.ok(!(realmIn(G).decree?.intel ?? []).some((x) => x.plot === plot.id));
  // acting on a plot the spymaster has not found is refused
  assert.ok(!rule(w, { k: 'plot', plot: 999999, how: 'arrest' }).ok);
  assert.deepEqual(checkInvariants(A), []);
  assert.deepEqual(checkInvariants(E), []);
});

test('a dead spymaster leaves the court unwatched; orders and intel survive save and load deterministically', () => {
  const { w, f } = rulerWorld(429, 20);
  const sm = spymasterCandidates(w, f)[0];
  assert.ok(rule(w, { k: 'spymaster', cit: sm.id }).ok);
  atWar(w, f);
  const tg = campaignTargets(w, f).find((x) => x.reach);
  if (tg) assert.ok(rule(w, { k: 'target', set: tg.s.id }).ok);
  const a = copy(w), b = copy(w);
  run(a, DAYS_PER_YEAR); run(b, DAYS_PER_YEAR);
  assert.equal(stateHash(a), stateHash(b));
  w.kill(sm, 'a fever');
  run(w, 31);
  assert.equal(f.decree?.spymaster, undefined);
  assert.ok(w.ext.player!.deeds.some((d) => d.txt.startsWith('Lost the spymaster')));
});
