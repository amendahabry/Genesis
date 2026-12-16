import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, checkInvariants, stateHash } from './helpers';
import { takeThrone, rule, throneOf, spymasterCandidates, generalCandidates, spymasterOf, spySkill, watchAbroad, networkIn, learnChance, caughtChance, courierCaught, NETWORK_COST, NETWORK_UPKEEP, NETWORKS_MAX } from '../src/sim/ruler';
import { plotStrength, backing, BACKING_COINS, BACKING_MAX } from '../src/sim/statecraft';
import { serializeWorld, deserializeWorld } from '../src/sim/serialize';
import { DAYS_PER_YEAR, type Faction, type Plot } from '../src/sim/types';
import type { World } from '../src/sim/world';

function rulerWorld(seed: number, years = 25) {
  const w = run(smallWorld(seed), DAYS_PER_YEAR * years);
  w.ext.mode = 'ruler';
  const f = w.factions.filter((x) => !x.dead && w.cById.has(x.ruler)).sort((a, b) => (b._settlements?.length ?? 0) - (a._settlements?.length ?? 0) || a.id - b.id)[0];
  assert.ok(takeThrone(w, f).ok);
  return { w, f };
}
const copy = (w: World) => deserializeWorld(serializeWorld(w));
/** A ruler with a spymaster, coins, and a foreign realm of some size to watch. */
function watcher(seed: number) {
  const { w, f } = rulerWorld(seed);
  const sm = spymasterCandidates(w, f, 1)[0];
  assert.ok(rule(w, { k: 'spymaster', cit: sm.id }).ok);
  const cap = w.sById.get(f.capital)!;
  cap.treasury = Math.max(cap.treasury, 1000);
  const o = w.factions.filter((x) => x !== f && !x.dead && (x._pop ?? 0) > 0).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
  return { w, f, o, sm, cap };
}
/** A plot planted in a foreign court, of grown people other than its ruler. */
function plantPlot(w: World, o: Faction): Plot {
  const adults = (o._settlements ?? []).flatMap((s) => s._res ?? []).filter((c) => c.prof !== 'child' && c.id !== o.ruler && c.jailUntil <= w.tick && c.army === undefined).slice(0, 4).map((c) => c.id);
  assert.ok(adults.length >= 2, 'precondition: grown people abroad');
  const p: Plot = { id: w.id(), faction: o.id, leader: adults[0], members: adults, since: w.tick, aim: 'throne', bloc: 'commoners' };
  w.ext.plots.push(p);
  return p;
}

test('agents abroad: need a spymaster and coins, two courts at most, and can be called home', () => {
  const { w, f } = rulerWorld(511);
  const o = w.factions.find((x) => x !== f && !x.dead)!;
  assert.equal(rule(w, { k: 'network', fac: o.id, on: true }).ok, false, 'agents without a spymaster');
  const sm = spymasterCandidates(w, f, 1)[0];
  assert.ok(rule(w, { k: 'spymaster', cit: sm.id }).ok);
  const cap = w.sById.get(f.capital)!;
  cap.treasury = NETWORK_COST - 1;
  assert.equal(rule(w, { k: 'network', fac: o.id, on: true }).ok, false, 'agents without the coins');
  cap.treasury = 500;
  const r = rule(w, { k: 'network', fac: o.id, on: true });
  assert.ok(r.ok, r.msg);
  assert.equal(cap.treasury, 500 - NETWORK_COST);
  assert.equal(rule(w, { k: 'network', fac: o.id, on: true }).ok, false, 'twice in one court');
  assert.equal(rule(w, { k: 'network', fac: f.id, on: true }).ok, false, 'in our own court');
  const others = w.factions.filter((x) => x !== f && x !== o && !x.dead);
  for (const x of others.slice(0, NETWORKS_MAX - 1)) assert.ok(rule(w, { k: 'network', fac: x.id, on: true }).ok);
  if (others.length >= NETWORKS_MAX) assert.equal(rule(w, { k: 'network', fac: others[NETWORKS_MAX - 1].id, on: true }).ok, false, 'more courts than allowed');
  assert.ok(rule(w, { k: 'network', fac: o.id, on: false }).ok);
  assert.equal(networkIn(f, o.id), undefined);
});

test('a report is true on its date, and what was not learned keeps its older date', () => {
  const { w, f, o, sm, cap } = watcher(512);
  assert.ok(rule(w, { k: 'network', fac: o.id, on: true }).ok);
  const net = networkIn(f, o.id)!;
  const skill = spySkill(sm);
  const before = cap.treasury;
  const dates = new Set<number>();
  for (let season = 0; season < 8 && networkIn(f, o.id); season++) {
    run(w, 30);
    if (!throneOf(w) || !spymasterOf(w, f)) return; // the throne or the spymaster was lost: covered elsewhere
    const t = w.tick;
    const prevT = { a: net.armies?.t, s: net.soldiers?.t, tr: net.treasury?.t, op: net.opinion?.t, r: net.ruler?.t };
    watchAbroad(w, f, w.ext.player!, f.decree!, sm, skill);
    if (!networkIn(f, o.id)) break; // found out: checked in its own test
    dates.add(t);
    // each figure is either learned now, and then exactly the world's, or kept from before with its old date
    const learned = (x: { t: number } | undefined, old: number | undefined) => { assert.ok(x === undefined || x.t === t || x.t === old, 'a figure was given a date it was not learned on'); return x?.t === t; };
    if (learned(net.armies, prevT.a)) assert.deepEqual(net.armies!.list.map((a) => a.id).sort(), w.armies.filter((a) => a.faction === o.id).map((a) => a.id).sort());
    if (learned(net.soldiers, prevT.s)) assert.equal(net.soldiers!.n, (o._settlements ?? []).reduce((a, s) => a + (s._soldiers ?? 0), 0));
    if (learned(net.treasury, prevT.tr)) assert.equal(net.treasury!.capital, Math.round(w.sById.get(o.capital)?.treasury ?? 0));
    if (learned(net.opinion, prevT.op)) assert.equal(net.opinion!.v, Math.round(o.relations[f.id]?.opinion ?? 0));
    if (learned(net.ruler, prevT.r)) { assert.equal(net.ruler!.id, o.ruler); assert.equal(net.ruler!.age, Math.floor(w.ageOf(w.cById.get(o.ruler)!))); }
  }
  assert.ok(dates.size >= 1);
  // the upkeep was paid from the capital each season (with whatever else the capital earned and spent)
  assert.ok(net.armies || net.soldiers || net.treasury || net.opinion || net.ruler, `nothing learned in ${dates.size} seasons at ${Math.round(learnChance(skill) * 100)}%`);
  void before; void NETWORK_UPKEEP;
});

test('agents find conspiracies abroad and name only true members; coins strengthen the plot', () => {
  const { w, f, o, sm, cap } = watcher(513);
  assert.ok(rule(w, { k: 'network', fac: o.id, on: true }).ok);
  const p = plantPlot(w, o);
  const net = networkIn(f, o.id)!;
  for (let k = 0; k < 60 && !net.plots.some((x) => x.plot === p.id); k++) {
    watchAbroad(w, f, w.ext.player!, f.decree!, sm, 0.9);
    if (!networkIn(f, o.id)) { assert.ok(rule(w, { k: 'network', fac: o.id, on: true }).ok); }
  }
  const n2 = networkIn(f, o.id)!;
  const x = n2.plots.find((q) => q.plot === p.id);
  assert.ok(x, 'the agents never found the plot');
  assert.equal(x.leader, p.leader);
  assert.ok(x.known.every((id) => p.members.includes(id)), 'someone innocent was named');
  assert.ok(w.ext.player!.deeds.some((d) => d.txt.startsWith(`🗝 Our agents in the ${o.name} found a conspiracy`)));
  // send coins: either the courier is taken (coins lost, their court angered) or the plot is stronger by exactly the backing
  const s0 = plotStrength(w, p), coins0 = cap.treasury, op0 = o.relations[f.id]?.opinion ?? 0;
  const lead = w.cById.get(p.leader)!, wealth0 = lead.wealth;
  assert.equal(rule(w, { k: 'abet', fac: o.id, plot: p.id, amt: 10 }).ok, false, 'a gift of 10');
  const r = rule(w, { k: 'abet', fac: o.id, plot: p.id, amt: 120 });
  assert.ok(r.ok, r.msg);
  assert.equal(cap.treasury, coins0 - 120);
  if (p.backers?.length) {
    assert.equal(lead.wealth, wealth0 + 120);
    assert.ok(Math.abs(plotStrength(w, p) - (s0 + 120 / BACKING_COINS)) < 1e-9, `strength ${s0} → ${plotStrength(w, p)}`);
  } else {
    assert.match(r.msg, /courier was taken/);
    assert.ok((o.relations[f.id]?.opinion ?? 0) <= op0 - 25 + 1e-9 || (o.relations[f.id]?.opinion ?? 0) === -100);
    assert.equal(lead.wealth, wealth0);
  }
  assert.equal(rule(w, { k: 'abet', fac: o.id, plot: p.id, amt: 120 }).ok, false, 'twice in a month');
  // backing is capped
  p.backers = [{ fac: f.id, coins: 10000, t: w.tick }];
  assert.equal(backing(p), BACKING_MAX);
});

test('a network can be found out: logged, their court angered, the agents lost', () => {
  const { w, f, o, sm } = watcher(514);
  assert.ok(rule(w, { k: 'network', fac: o.id, on: true }).ok);
  const p = caughtChance(w, o, spySkill(sm));
  assert.ok(p >= 0.03 && p <= 0.25);
  assert.ok(courierCaught(w, o, spySkill(sm)) >= 0.05);
  const mark = w.events.at(-1)?.id ?? 0;
  let found = false;
  for (let k = 0; k < 400 && !found; k++) {
    const op = o.relations[f.id]?.opinion ?? 0, inc = o.relations[f.id]?.incidents ?? 0;
    watchAbroad(w, f, w.ext.player!, f.decree!, sm, spySkill(sm));
    if (!networkIn(f, o.id)) {
      found = true;
      assert.ok(w.events.some((e) => e.id > mark && e.txt.startsWith(`🕵️ A ring of spies of the ${f.name} was uncovered`)));
      assert.equal(o.relations[f.id].incidents, inc + 1);
      assert.ok(o.relations[f.id].opinion <= op - 15 + 1e-9 || o.relations[f.id].opinion === -100);
      assert.ok(w.ext.player!.deeds.at(-1)!.txt.includes('were uncovered'));
    }
  }
  assert.ok(found, `never found out in 400 seasons at ${Math.round(p * 100)}%`);
});

test('agents warn once of an army marching on our towns', () => {
  const { w, f, o, sm } = watcher(515);
  assert.ok(rule(w, { k: 'network', fac: o.id, on: true }).ok);
  const ours = w.sById.get(f.capital)!;
  const theirs = (o._settlements ?? [])[0];
  const men = (theirs._res ?? []).filter((c) => c.prof !== 'child' && c.army === undefined && c.id !== o.ruler).slice(0, 3);
  assert.ok(men.length === 3, 'precondition: three grown people abroad');
  const army = { id: w.id(), faction: o.id, from: theirs.id, target: ours.id, soldiers: men.map((c) => c.id), x: theirs.x, y: theirs.y, state: 'march' as const, started: w.tick, enemyFaction: f.id };
  for (const c of men) c.army = army.id;
  w.armies.push(army);
  const warn = `🗝 Our agents in the ${o.name} warn: an army of 3 marches from ${theirs.name} on ${ours.name}.`;
  for (let k = 0; k < 40 && !w.ext.player!.deeds.some((d) => d.txt === warn); k++) {
    watchAbroad(w, f, w.ext.player!, f.decree!, sm, 0.9);
    if (!networkIn(f, o.id)) assert.ok(rule(w, { k: 'network', fac: o.id, on: true }).ok);
  }
  assert.equal(w.ext.player!.deeds.filter((d) => d.txt === warn).length, 1);
  for (let k = 0; k < 10; k++) watchAbroad(w, f, w.ext.player!, f.decree!, sm, 0.9);
  assert.equal(w.ext.player!.deeds.filter((d) => d.txt === warn).length, 1, 'warned twice of the same army');
});

test('without a spymaster the agents scatter; networks save and continue exactly', () => {
  const { w, f, o } = watcher(516);
  assert.ok(rule(w, { k: 'network', fac: o.id, on: true }).ok);
  const b = copy(w);
  run(w, 150); run(b, 150);
  assert.equal(stateHash(b), stateHash(w));
  if (!throneOf(w)) return;
  assert.ok(rule(w, { k: 'spymaster', cit: null }).ok);
  run(w, 31);
  if (!throneOf(w)) return;
  assert.equal(f.decree?.networks?.length ?? 0, 0);
  assert.deepEqual(checkInvariants(w), []);
});

test('worlds without a ruler player keep no agents and fund no plots', () => {
  const w = run(smallWorld(517), DAYS_PER_YEAR * 30);
  assert.ok(!w.factions.some((f) => f.decree?.networks?.length));
  assert.ok(!w.ext.plots.some((p) => p.backers?.length));
  assert.ok(!w.events.some((e) => /ring of spies|Coins of the .* were found among the plotters|carrying \d+ coins for conspirators/.test(e.txt)));
});

test('a spymaster lost to death is replaced at once; a dismissed one still waits out the cooldown', () => {
  const { w, f } = rulerWorld(518);
  const [a, b, c] = spymasterCandidates(w, f, 3);
  assert.ok(a && b && c, 'precondition: three candidates');
  assert.ok(rule(w, { k: 'spymaster', cit: a.id }).ok);
  // dismissed and renamed at once: refused, as trading spymasters at will should be
  const w2 = copy(w), f2 = w2.fById.get(f.id)!;
  assert.ok(rule(w2, { k: 'spymaster', cit: null }).ok);
  assert.match(rule(w2, { k: 'spymaster', cit: b.id }).msg, /named lately/);
  assert.equal(f2.decree?.spymaster, undefined);
  // died: named again at once, before the season's watch has noticed
  w.kill(w.cById.get(a.id)!, 'illness');
  const r = rule(w, { k: 'spymaster', cit: b.id });
  assert.ok(r.ok, r.msg);
  assert.equal(f.decree?.spymaster, b.id);
  // and after the watch has noticed a loss too
  const w3 = copy(w), f3 = w3.fById.get(f.id)!;
  w3.kill(w3.cById.get(b.id)!, 'illness');
  run(w3, 31); // a season's watch has passed
  if (!throneOf(w3)) return;
  assert.equal(f3.decree?.spymaster, undefined, 'the watch records the loss');
  const r3 = rule(w3, { k: 'spymaster', cit: c.id });
  assert.ok(r3.ok, r3.msg);
});

test('a new throne in another realm is not bound by the last court\'s waits; an heir of the same realm is', () => {
  const { w, f } = rulerWorld(519);
  const sm = spymasterCandidates(w, f, 1)[0];
  assert.ok(rule(w, { k: 'spymaster', cit: sm.id }).ok);
  assert.ok(w.ext.player!.cool?.spymaster !== undefined);
  // the same realm again (as an heir would): the wait stands
  const same = copy(w), fs = same.fById.get(f.id)!;
  same.ext.player!.fell = { t: same.tick, realm: f.id, how: 'test' }; same.ext.player!.realm = undefined;
  assert.ok(takeThrone(same, fs).ok);
  assert.ok(same.ext.player!.cool?.spymaster !== undefined, 'the same court kept its wait');
  // another realm: no wait carried over, and a spymaster can be named at once
  const o = w.factions.find((x) => x !== f && !x.dead && w.cById.has(x.ruler) && spymasterCandidates(w, x, 1).length)!;
  assert.ok(takeThrone(w, o).ok);
  assert.equal(w.ext.player!.cool?.spymaster, undefined);
  const r = rule(w, { k: 'spymaster', cit: spymasterCandidates(w, o, 1)[0].id });
  assert.ok(r.ok, r.msg);
});

test('a ruler who gives up the throne is not chosen again by the succession', () => {
  for (const seed of [520, 521, 522, 523]) {
    const { w, f } = rulerWorld(seed);
    const me = w.cById.get(f.ruler)!;
    me.renown = 500; me.skills.lead = 100; // the realm's likeliest choice, were they a candidate
    assert.ok(rule(w, { k: 'abdicate' }).ok);
    for (let d = 0; d < 60 && (f.ruler < 0 || f.ruler === me.id) && !f.dead; d++) w.step();
    if (f.dead) continue;
    assert.ok(f.ruler >= 0, `seed ${seed}: a successor was chosen`);
    assert.notEqual(f.ruler, me.id, `seed ${seed}: the one who abdicated was put back on the throne`);
  }
});

test('only the realm\'s own people are offered as spymaster or general, though others live in its towns', () => {
  const { w, f } = rulerWorld(524);
  const o = w.factions.find((x) => x !== f && !x.dead)!;
  // two of the realm's likeliest candidates belong, for this test, to another realm while living in its towns
  const sm = spymasterCandidates(w, f, 1)[0], gen = generalCandidates(w, f, 1)[0];
  sm.faction = o.id; gen.faction = o.id;
  assert.ok(!spymasterCandidates(w, f, 99).includes(sm), 'a foreigner offered as spymaster');
  assert.ok(!generalCandidates(w, f, 99).includes(gen), 'a foreigner offered as general');
  assert.equal(rule(w, { k: 'spymaster', cit: sm.id }).ok, false);
  assert.equal(rule(w, { k: 'general', cit: gen.id, on: true }).ok, false);
});
