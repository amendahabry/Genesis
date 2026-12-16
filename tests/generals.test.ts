import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, checkInvariants, stateHash } from './helpers';
import { takeThrone, rule, throneOf, foreignViews, generalCandidates, campaignTargets } from '../src/sim/ruler';
import { battleOdds, commandOf, commandFactor, generalsOf, soldierPower, GENERALS_MAX } from '../src/sim/politics';
import { serializeWorld, deserializeWorld } from '../src/sim/serialize';
import { DAYS_PER_YEAR, type Army, type Citizen, type Faction, type Settlement } from '../src/sim/types';
import type { World } from '../src/sim/world';

function rulerWorld(seed: number, years = 20) {
  const w = run(smallWorld(seed), DAYS_PER_YEAR * years);
  w.ext.mode = 'ruler';
  const f = w.factions.filter((x) => !x.dead && w.cById.has(x.ruler)).sort((a, b) => (b._settlements?.length ?? 0) - (a._settlements?.length ?? 0) || a.id - b.id)[0];
  assert.ok(takeThrone(w, f).ok);
  return { w, f };
}
const copy = (w: World) => deserializeWorld(serializeWorld(w));
function atWar(w: World, f: Faction) {
  const o = foreignViews(w, f).filter((v) => v.rel !== 'alliance' && (v.o._settlements?.length ?? 0) >= 2).map((v) => v.o)
    .find((o) => (o._settlements ?? []).some((s) => (f._settlements ?? []).some((m) => w.reachable(f.id, m.x, m.y, s.x, s.y))));
  assert.ok(o, 'precondition: a neighbour with two or more towns within reach');
  if (f.relations[o.id]?.state !== 'war') assert.ok(rule(w, { k: 'war', fac: o.id }).ok);
  return o;
}
/** Every soldier in the field is in exactly one army, and knows which. */
function armiesConsistent(w: World) {
  const seen = new Map<number, number>();
  for (const a of w.armies) for (const id of a.soldiers) {
    assert.ok(!seen.has(id), `soldier ${id} is in two armies`);
    seen.set(id, a.id);
    const c = w.cById.get(id);
    if (c) assert.equal(c.army, a.id, `soldier ${id} thinks they are in army ${c.army}, not ${a.id}`);
  }
  for (const c of w.citizens) if (c.army !== undefined) assert.equal(seen.get(c.id), c.army, `${c.id} marks an army that does not hold them`);
  for (const a of w.armies) if (a.general !== undefined) assert.ok(a.soldiers.includes(a.general), 'a general apart from the army they lead');
}
/** An army of n of the realm's grown people, standing at its town and marching on an enemy town. */
function musterArmy(w: World, f: Faction, n: number): { army: Army; home: Settlement; target: Settlement } {
  const t = campaignTargets(w, f).find((x) => x.reach)!;
  assert.ok(t, 'precondition: an enemy town within reach');
  const home = (f._settlements ?? []).filter((s) => w.reachable(f.id, s.x, s.y, t.s.x, t.s.y)).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
  const men = (home._res ?? []).filter((c) => c.prof !== 'child' && c.army === undefined && w.ageOf(c) >= 18 && w.ageOf(c) < 50 && c.id !== f.ruler && c.health > 0.5).slice(0, n);
  assert.equal(men.length, n, 'precondition: enough grown people in the town');
  const army: Army = { id: w.id(), faction: f.id, from: home.id, target: t.s.id, soldiers: men.map((c) => c.id), x: home.x, y: home.y, state: 'march', started: w.tick, enemyFaction: t.s.faction };
  for (const c of men) { c.prof = 'soldier'; c.army = army.id; }
  w.armies.push(army);
  return { army, home, target: t.s };
}

test('command: skill makes the factor, bounded both ways', () => {
  assert.equal(commandFactor(0.25), 1);
  assert.ok(commandFactor(0.95) <= 1.3 && commandFactor(0.95) > 1.2);
  assert.ok(commandFactor(0.05) >= 0.88 && commandFactor(0.05) < 1);
  const { w, f } = rulerWorld(431);
  const best = generalCandidates(w, f, 1)[0];
  const all = generalCandidates(w, f, 999);
  assert.ok(all.every((c) => commandOf(c) <= commandOf(best)));
  assert.ok(!all.some((c) => c.id === f.ruler || w.ageOf(c) < 18 || w.settlements.some((s) => s.leader === c.id)), 'the ruler, a child or a governor offered as general');
});

test('a general changes the odds of battle: a gifted one for better, a poor one for worse', () => {
  const { w, f } = rulerWorld(429);
  atWar(w, f);
  const { army, target } = musterArmy(w, f, 8);
  assert.equal(battleOdds(w, army, target).attGen, undefined);
  const g = w.cById.get(army.soldiers[0])!;
  const raw = () => army.soldiers.reduce((s, id) => s + soldierPower(w, w.cById.get(id)!), 0);
  /** The odds with and without g in command, g's skills set as given. */
  const odds = (war: number, lead: number, int: number, renown: number) => {
    Object.assign(g.skills, { war, lead }); g.traits.int = int; g.renown = renown;
    army.general = undefined;
    const without = battleOdds(w, army, target);
    army.general = g.id;
    const withG = battleOdds(w, army, target);
    // the general fights in the ranks too; the factor scales the army's whole strength
    assert.ok(Math.abs(without.attP - raw()) < 1e-9);
    assert.ok(Math.abs(withG.attP - raw() * commandFactor(commandOf(g))) < 1e-9);
    assert.equal(withG.defP, without.defP);
    assert.equal(withG.attGen?.id, g.id);
    return { without, withG, cmd: commandOf(g) };
  };
  const good = odds(95, 95, 0.95, 90);
  const poor = odds(0, 0, 0, 0);
  assert.ok(good.cmd > 0.8 && poor.cmd < 0.2, `command ${good.cmd}, ${poor.cmd}`);
  assert.ok(good.withG.pWin > good.without.pWin, `a gifted general: ${good.without.pWin} → ${good.withG.pWin}`);
  assert.ok(poor.withG.pWin < poor.without.pWin, `a poor general: ${poor.without.pWin} → ${poor.withG.pWin}`);
  assert.ok(good.withG.attP / good.without.attP > 1.25 && poor.withG.attP / poor.without.attP >= 0.88 - 1e-9);
});

test('naming generals: they take up arms, at most three, and can be relieved', () => {
  const { w, f } = rulerWorld(431);
  const cands = generalCandidates(w, f, 5);
  assert.ok(cands.length >= GENERALS_MAX + 1, 'precondition: candidates');
  const first = cands[0];
  const renown = first.renown;
  const r = rule(w, { k: 'general', cit: first.id, on: true });
  assert.ok(r.ok, r.msg);
  assert.equal(first.prof, 'soldier');
  assert.ok(first.renown > renown);
  assert.match(r.msg, /command \d+%/);
  assert.ok(first.hist.some((h) => h.txt.startsWith('Named general by')));
  for (const c of cands.slice(1, GENERALS_MAX)) assert.ok(rule(w, { k: 'general', cit: c.id, on: true }).ok);
  assert.equal(generalsOf(w, f).length, GENERALS_MAX);
  assert.equal(rule(w, { k: 'general', cit: cands[GENERALS_MAX].id, on: true }).ok, false, 'a fourth general was accepted');
  assert.equal(rule(w, { k: 'general', cit: f.ruler, on: true }).ok, false, 'the ruler named general');
  assert.equal(rule(w, { k: 'general', cit: first.id, on: true }).ok, false, 'named twice');
  assert.ok(rule(w, { k: 'general', cit: first.id, on: false }).ok);
  assert.ok(!f.decree!.generals!.includes(first.id));
  assert.ok(first.hist.some((h) => h.txt.startsWith('Relieved of command')));
});

test('a named general leads the next army out, and the battle records what became of them', () => {
  const { w, f } = rulerWorld(429);
  atWar(w, f);
  assert.ok(rule(w, { k: 'levy', v: 2.5 }).ok);
  for (const c of generalCandidates(w, f, GENERALS_MAX)) assert.ok(rule(w, { k: 'general', cit: c.id, on: true }).ok);
  const named = new Set(f.decree!.generals);
  const mark = w.events.length ? w.events[w.events.length - 1].id : 0;
  let led: Army | undefined;
  for (let d = 0; d < DAYS_PER_YEAR * 2 && !led; d++) {
    w.step();
    if (!w.playerRealm()) return; // the throne was lost: covered elsewhere
    led = w.armies.find((a) => a.faction === f.id && a.general !== undefined);
  }
  assert.ok(led, 'no army marched under a named general in two years');
  const g = w.cById.get(led.general!)!;
  assert.ok(named.has(g.id));
  assert.equal(g.army, led.id);
  const from = w.sById.get(led.from)!;
  assert.equal(g.home, from.id, 'the general did not join the army at its town');
  const launch = w.events.find((e) => e.id > mark && e.txt.startsWith(`An army of ${led!.soldiers.length} marches from ${from.name}`) && e.txt.endsWith(`led by General ${g.name} ${g.surname}.`));
  assert.ok(launch, 'the launch was not recorded with its general');
  // follow the army to its battle
  const name = `${g.name} ${g.surname}`;
  let line: string | undefined;
  for (let d = 0; d < DAYS_PER_YEAR * 2 && !line; d++) {
    w.step();
    if (!w.playerRealm()) return;
    line = w.events.find((e) => e.id > mark && e.txt.includes(`General ${name} led the attack.`))?.txt
      ?? w.events.find((e) => e.id > mark && e.txt.startsWith(`🏴`) && e.fac === f.id)?.txt;
    armiesConsistent(w);
  }
  if (!line) return; // the war ended or the army turned home before a battle: nothing to check
  const fell = w.events.some((e) => e.id > mark && e.txt === `General ${name} of the ${f.adjective} fell at the battle of ${w.events.find((x) => x.txt === line)?.txt.match(/Battle of ([^:]+):/)?.[1] ?? ''}.`);
  if (w.cById.has(g.id)) assert.ok(g.hist.some((h) => / the battle of .* in command$/.test(h.txt)), 'the general survived but the battle is not in their life');
  else assert.ok(fell || !line.includes('led the attack'), 'the general died in battle without a record');
  assert.deepEqual(checkInvariants(w), []);
});

test('splitting an army, sending a part home, and joining it again', () => {
  const { w, f } = rulerWorld(429);
  atWar(w, f);
  const { army, target } = musterArmy(w, f, 9);
  const g = w.cById.get(army.soldiers[0])!;
  f.decree!.generals = [g.id];
  army.general = g.id;
  const strength = (a: Army) => a.soldiers.reduce((s, id) => s + (w.cById.get(id)?.skills.war ?? 0), 0);
  assert.equal(rule(w, { k: 'split', army: army.id, n: 2, set: null }).ok, false, 'a detachment of 2');
  assert.equal(rule(w, { k: 'split', army: army.id, n: 7, set: null }).ok, false, 'leaving 2 behind');
  const r = rule(w, { k: 'split', army: army.id, n: 4, set: null, gen: true });
  assert.ok(r.ok, r.msg);
  const part = w.armies.find((a) => a.faction === f.id && a.id !== army.id && a.soldiers.includes(g.id))!;
  assert.ok(part, 'the detachment with the general');
  assert.equal(part.soldiers.length, 4);
  assert.equal(army.soldiers.length, 5);
  assert.equal(part.state, 'return');
  assert.equal(part.general, g.id);
  assert.equal(army.general, undefined);
  assert.equal(army.state, 'march');
  assert.equal(army.target, target.id);
  armiesConsistent(w);
  // a detachment takes soldiers of every strength, not only the weakest
  assert.ok(strength(part) > 0 && strength(army) > 0);
  assert.ok(w.events.at(-1)!.txt.startsWith(`The ${f.adjective} army split: 4 soldiers went home`));
  // send the detachment against the town after all, then join the two again
  assert.ok(rule(w, { k: 'order', army: part.id, set: target.id }).ok);
  assert.equal(part.state, 'march');
  assert.ok(rule(w, { k: 'merge', army: part.id, into: army.id }).ok);
  assert.equal(army.soldiers.length, 9);
  assert.equal(army.general, g.id, 'the joined army keeps the general');
  assert.ok(!w.armies.includes(part));
  armiesConsistent(w);
  // too far apart to join
  const r2 = rule(w, { k: 'split', army: army.id, n: 3, set: null });
  assert.ok(r2.ok);
  const p2 = w.armies.find((a) => a.faction === f.id && a.id !== army.id)!;
  p2.x += 10;
  assert.equal(rule(w, { k: 'merge', army: p2.id, into: army.id }).ok, false);
  // orders: home, and not against a town at peace or our own
  assert.ok(rule(w, { k: 'order', army: army.id, set: null }).ok);
  assert.equal(army.state, 'return');
  assert.equal(rule(w, { k: 'order', army: army.id, set: (f._settlements ?? [])[0].id }).ok, false);
  assert.equal(rule(w, { k: 'order', army: -5, set: null }).ok, false);
  run(w, 60);
  armiesConsistent(w);
  assert.deepEqual(checkInvariants(w), []);
});

test('generals and split armies save and continue exactly', () => {
  const { w, f } = rulerWorld(429);
  atWar(w, f);
  const { army } = musterArmy(w, f, 8);
  f.decree!.generals = [army.soldiers[0]];
  army.general = army.soldiers[0];
  assert.ok(rule(w, { k: 'split', army: army.id, n: 3, set: null, gen: true }).ok);
  const b = copy(w);
  run(w, 200); run(b, 200);
  assert.equal(stateHash(b), stateHash(w));
  assert.equal(throneOf(b)?.id, throneOf(w)?.id);
});

test('worlds without a ruler player have no generals', () => {
  const w = run(smallWorld(432), DAYS_PER_YEAR * 30);
  assert.ok(!w.armies.some((a) => a.general !== undefined));
  assert.ok(!w.factions.some((f) => f.decree?.generals?.length));
  assert.ok(!w.events.some((e) => / led by General | led the (attack|defence)\./.test(e.txt)));
  void ({} as Citizen);
});

test('a throne lost with its capital says so, though the conquest is logged under the conqueror', () => {
  // seed 2004: the realm marches out, a larger neighbour takes its emptied capital and the ruler with it
  const w = run(smallWorld(2004), DAYS_PER_YEAR * 25);
  w.ext.mode = 'ruler';
  const elective = (f: Faction) => f.law === 'election' || (f.law as string) === 'elective' || f.nextElection !== undefined || /League|Republic|Commune/.test(f.name);
  const reach = (f: Faction, o: Faction) => (o._settlements ?? []).some((s) => s.id !== o.capital && (f._settlements ?? []).some((m) => Math.hypot(s.x - m.x, s.y - m.y) < 75 * w.fxOf(f.id).travel && w.reachable(f.id, m.x, m.y, s.x, s.y)));
  const f = w.factions.filter((x) => !x.dead && w.cById.has(x.ruler) && !elective(x)).find((x) => w.factions.some((o) => !o.dead && o !== x && x.relations[o.id]?.state !== 'alliance' && reach(x, o)))!;
  const o = w.factions.find((x) => !x.dead && x !== f && f.relations[x.id]?.state !== 'alliance' && reach(f, x))!;
  assert.ok(takeThrone(w, f).ok);
  rule(w, { k: 'levy', v: 2.5 }); rule(w, { k: 'war', fac: o.id });
  rule(w, { k: 'target', set: (o._settlements ?? []).find((s) => s.id !== o.capital)!.id });
  while (throneOf(w) && w.tick < DAYS_PER_YEAR * 25 + 400) w.step();
  const P = w.ext.player!;
  assert.ok(P.fell, 'precondition: the throne fell in this world');
  assert.notEqual(P.fell.how, 'lost the throne', 'the fall names what happened');
  const e = w.eventById(P.fell.ev!);
  assert.ok(e && e.txt === P.fell.how, 'the cause is a recorded event, quoted as logged');
  const home = w.cById.get(P.cit)?.home;
  assert.ok(e.fac === f.id || e.cit === P.cit || e.set === home, 'and it is about the realm, the ruler or their town');
});
