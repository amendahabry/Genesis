// The Embodied World, Phase 5: gatherings arranged by what they are. Each gathering the simulation records is
// placed as its kind asks: a town meeting before its most respected, a burial round its grave with the kin kneeling,
// a wedding round the two, a circle seated round its fire, a household at its meal out of doors on a fair evening.
// Presence only reads the world: these tests add records to a copy and look at where everyone is put.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { townPlan } from '../src/sim/townplan';
import { CELL_M, posesAt, presenceDay, propsAt, type Pose, type PresenceDay, type TalkAt } from '../src/sim/presence';
import { run, stateHash } from './helpers';

const town = (): World => createWorld({ name: 'Here', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true });
let shared: string | undefined;
/** A fresh copy of a town lived for 60 days, to add records to. */
const copy = (): World => deserializeWorld((shared ??= serializeWorld(run(town(), 60))));
const today = (w: World, talks: TalkAt[] = []): PresenceDay => presenceDay(w, townPlan(w, w.sById.get(w.ext.mind!.set)!), talks);
const metres = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) * CELL_M;
const people = (w: World) => [...today(w).who.values()].filter((x) => !x.partial).map((x) => x.id);
/** How squarely `p` faces the point `q` (1 = straight at it). */
const facing = (p: Pose, q: { x: number; y: number }) => { const d = Math.hypot(q.x - p.x, q.y - p.y) || 1; return (Math.cos(p.face) * (q.x - p.x) + Math.sin(p.face) * (q.y - p.y)) / d; };
const mid = (P: Pose[]) => ({ x: P.reduce((s, p) => s + p.x, 0) / P.length, y: P.reduce((s, p) => s + p.y, 0) / P.length });
/** No two closer than this many metres: nobody stands inside anybody. */
const apart = (P: Pose[], m: number) => { for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) assert.ok(metres(P[i], P[j]) >= m, `${P[i].id} and ${P[j].id} only ${metres(P[i], P[j]).toFixed(2)} m apart`); };
const gather = (w: World, g: Record<string, unknown>) => { const M = w.ext.mind!; const id = M.next++; (M.gatherings ??= []).push({ id, t: w.tick, lines: [], ...g } as never); return id; };

test('a town meeting: the most respected stands before the others, who stand in an arc facing them, those of one mind together', () => {
  const w = copy(), ids = people(w).slice(0, 8);
  // votes: the respect each one's word carries (w) and what they wanted
  const votes = ids.map((by, i) => ({ by, for: (['share', 'pray', 'wait'] as const)[i % 3], w: 1 - i * 0.1 }));
  gather(w, { k: 'assembly', who: ids, about: 'the stores', votes, decided: 'share' });
  const P = posesAt(today(w), 17.7), at = ids.map((id) => P.get(id)!), lead = P.get(ids[0])!, crowd = at.filter((p) => p !== lead);
  assert.equal(lead.role, 'lead');
  for (const p of at) { assert.equal(p.form, 'meeting'); assert.match(p.place, /town meeting/); }
  for (const p of crowd) {
    assert.ok(facing(p, lead) > 0.99, `${p.id} faces the one speaking`);
    assert.ok(Math.abs(metres(p, lead) - metres(crowd[0], lead)) < 0.01, 'on an arc round them');
  }
  assert.ok(facing(lead, mid(crowd)) > 0.9, 'and they face the crowd');
  apart(at, 0.6);
  // those of one mind stand next to each other: walking along the arc, each side is met once
  const c = mid(crowd), m0 = Math.atan2(c.y - lead.y, c.x - lead.x), rel = (p: Pose) => { const d = Math.atan2(p.y - lead.y, p.x - lead.x) - m0; return Math.atan2(Math.sin(d), Math.cos(d)); };
  const along = crowd.slice().sort((a, b) => rel(a) - rel(b));
  const sides = along.map((p) => p.role).filter((r, i, L) => i === 0 || r !== L[i - 1]);
  assert.equal(new Set(sides).size, sides.length, `sides together: ${sides.join(', ')}`);
});

test('a burial: the nearest kin kneel at the grave, heads bowed; the others stand in a ring behind them', () => {
  const w = copy(), ids = people(w).slice(0, 6), dead = [...w.archive.keys()].at(-1)!, d = w.archive.get(dead)!;
  // two of them are the dead person's children (set on this copy only)
  for (const id of ids.slice(0, 2)) w.cById.get(id)!.parents.push(dead);
  d.died = w.tick;
  gather(w, { k: 'funeral', who: ids, about: d.name });
  const day = today(w), P = posesAt(day, 10.5), at = ids.map((id) => P.get(id)!);
  const props = propsAt(day, 10.5), grave = props.find((x) => x.k === 'grave');
  assert.ok(grave, 'the grave is there to be drawn');
  const kin = at.filter((p) => p.role === 'kin'), rest = at.filter((p) => p.role === 'mourner');
  assert.deepEqual(kin.map((p) => p.id).sort(), ids.slice(0, 2).sort(), 'the children are the kin');
  for (const p of kin) assert.equal(p.act, 'kneel');
  for (const p of rest) assert.equal(p.act, 'stand');
  for (const p of at) { assert.equal(p.look, 'down', 'heads bowed'); assert.ok(facing(p, grave!) > 0.99, 'facing the grave'); }
  assert.ok(Math.max(...kin.map((p) => metres(p, grave!))) < Math.min(...rest.map((p) => metres(p, grave!))), 'kin nearest the grave');
  apart(at, 0.6);
  assert.equal(propsAt(day, 12).length, 0, 'nothing is left there after');
});

test('a wedding: the two face each other in the middle; each one’s own people stand on their side', () => {
  const w = copy(), ids = people(w).slice(0, 8), [a, b] = ids;
  // a's kin and b's kin among the guests (on this copy only)
  w.cById.get(ids[2])!.parents.push(a); w.cById.get(ids[3])!.parents.push(a);
  w.cById.get(ids[4])!.parents.push(b); w.cById.get(ids[5])!.parents.push(b);
  gather(w, { k: 'wedding', who: ids, about: 'them' });
  const P = posesAt(today(w), 15.5), A = P.get(a)!, B = P.get(b)!, at = ids.map((id) => P.get(id)!);
  assert.ok(Math.abs(metres(A, B) - 0.9) < 0.01, `the two close (${metres(A, B).toFixed(2)} m)`);
  assert.ok(facing(A, B) > 0.99 && facing(B, A) > 0.99, 'facing each other');
  const centre = mid([A, B]);
  for (const id of ids.slice(2)) assert.ok(facing(P.get(id)!, centre) > 0.99, 'guests face the two');
  for (const id of [ids[2], ids[3]]) assert.ok(metres(P.get(id)!, A) < metres(P.get(id)!, B), `${id}, of ${a}'s family, on their side`);
  for (const id of [ids[4], ids[5]]) assert.ok(metres(P.get(id)!, B) < metres(P.get(id)!, A), `${id}, of ${b}'s family, on their side`);
  apart(at, 0.6);
});

test('a household at its meal: out of doors at its own door on a fair evening, seated close round; indoors in the rain', () => {
  const w = copy(), M = w.ext.mind!;
  // a household of two or more who think
  const plan = townPlan(w, w.sById.get(M.set)!), home = new Map(plan.people.map((f) => [f.id, f.home]));
  const byHome = new Map<string, number[]>();
  for (const id of people(w)) { const h = home.get(id); if (h) byHome.set(h, [...(byHome.get(h) ?? []), id]); }
  const fam = [...byHome.values()].find((L) => L.length >= 2)!;
  assert.ok(fam, 'a household of two or more');
  gather(w, { k: 'meal', who: fam, about: 'the day' });
  const P = posesAt(today(w), 18.8), at = fam.map((id) => P.get(id)!);
  if (at[0].form === 'meal') {
    for (const p of at) { assert.equal(p.act, 'eat'); assert.equal(p.inside, undefined); assert.match(p.place, /doorstep/); }
    const c = mid(at);
    for (const p of at) { assert.ok(facing(p, c) > 0.99, 'facing each other round the meal'); assert.ok(metres(p, c) < 1.2, 'close round'); }
    apart(at, 0.5);
  } else for (const p of at) assert.ok(p.inside, 'indoors, as on any evening');
  console.log(`# the meal was ${at[0].form === 'meal' ? 'out of doors' : 'indoors'}`);
});

test('a talk among those gathered is held where they are: the gathering keeps its shape, and they talk in it', () => {
  const w = copy(), ids = people(w).slice(0, 6);
  const votes = ids.map((by, i) => ({ by, for: (['share', 'pray'] as const)[i % 2], w: 1 - i * 0.1 }));
  gather(w, { k: 'assembly', who: ids, about: 'the stores', votes, decided: 'share' });
  const before = posesAt(today(w), 17.7);
  const talk: TalkAt = { conv: 77, ids: ids.slice(0, 3), to: ids[1], h0: 17.5, h1: 18 };
  const day = today(w, [talk]), P = posesAt(day, 17.7);
  for (const id of ids) assert.ok(metres(P.get(id)!, before.get(id)!) < 1e-6, `${id} stays where they stood`);
  for (const id of talk.ids) { assert.equal(P.get(id)!.act, 'talk'); assert.ok(P.get(id)!.talking); }
  for (const id of ids.slice(3)) assert.ok(!P.get(id)!.talking, 'the others listen');
  assert.equal(day.inPlace?.length, 1);
});

test('gatherings only read the world, and come out the same each time and after a save', () => {
  const w = copy(), ids = people(w).slice(0, 5);
  gather(w, { k: 'wedding', who: ids, about: 'them' });
  const before = stateHash(w), a = posesAt(today(w), 15.5), b = posesAt(today(w), 15.5);
  assert.equal(stateHash(w), before);
  assert.deepEqual([...a.entries()], [...b.entries()]);
  const c = posesAt(today(deserializeWorld(serializeWorld(w))), 15.5);
  assert.deepEqual([...c.entries()], [...a.entries()]);
});

test('a circle meeting: seated on the ground in a ring round its fire, the one who leads it among them', () => {
  const w = copy(), M = w.ext.mind!, ids = people(w).slice(0, 5);
  (M.circles ??= []).push({ id: M.next++, k: 'stories', name: 'the tellers', t: w.tick - 20, set: M.set, members: ids, lead: ids[2], met: [w.tick], left: [] });
  const day = today(w), P = posesAt(day, 20), at = ids.map((id) => P.get(id)!);
  const fire = propsAt(day, 20).find((x) => x.k === 'fire');
  assert.ok(fire, 'a fire to sit round');
  for (const p of at) { assert.equal(p.form, 'circle'); assert.equal(p.act, 'sit'); assert.ok(facing(p, fire!) > 0.99, 'facing the fire'); }
  const r = at.map((p) => metres(p, fire!));
  assert.ok(Math.max(...r) - Math.min(...r) < 0.01 && r[0] >= 1.19, `a ring (${r.map((x) => x.toFixed(2)).join(', ')} m)`);
  assert.equal(P.get(ids[2])!.role, 'lead');
  apart(at, 0.6);
  assert.equal(propsAt(day, 22).length, 0, 'the fire is out when they have gone');
});

test('in the square, gatherings keep clear of its middle, where the well or the fire pit is', () => {
  const w = copy(), M = w.ext.mind!, ids = people(w).slice(0, 9), plan = townPlan(w, w.sById.get(M.set)!);
  const plaza = plan.lots.find((l) => l.id === 'plaza')!;
  const middle = { x: plaza.gx + plaza.size / 2, y: plaza.gy + plaza.size / 2 };
  gather(w, { k: 'assembly', who: ids, about: 'the stores', votes: ids.map((by, i) => ({ by, for: 'share', w: 1 - i * 0.1 })), decided: 'share' });
  gather(w, { k: 'wedding', who: ids, about: 'them' });
  (M.circles ??= []).push({ id: M.next++, k: 'stories', name: 'the tellers', t: w.tick - 20, set: M.set, members: ids.slice(0, 5), lead: ids[0], met: [w.tick], left: [] });
  const day = today(w);
  for (const [h, what] of [[17.7, 'meeting'], [15.5, 'wedding'], [20, 'circle']] as const) {
    const P = [...posesAt(day, h).values()].filter((p) => p.form === what);
    assert.ok(P.length >= 3, `${what}: gathered (${P.length})`);
    const near = Math.min(...P.map((p) => metres(p, middle)));
    assert.ok(near > 3.5, `${what}: no one within 3.5 m of the middle of the square (nearest ${near.toFixed(1)} m)`);
  }
});
