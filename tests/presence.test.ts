import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { townPlan } from '../src/sim/townplan';
import { CELL_M, WALK_CELLS_H, poseOf, posesAt, presenceDay, type PresenceDay, type Stay } from '../src/sim/presence';
import { slotAt } from '../src/sim/mind/life';
import { mindOf } from '../src/sim/mind/mind';
import { run, stateHash } from './helpers';

const town = (): World => createWorld({ name: 'Here', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true });
let shared: World | undefined;
const lived = () => (shared ??= run(town(), 60));
const today = (w: World, talks: Parameters<typeof presenceDay>[2] = []): PresenceDay => presenceDay(w, townPlan(w, w.sById.get(w.ext.mind!.set)!), talks);
const metres = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) * CELL_M;

test('presence only reads the world: the same day twice, nothing changed, and the same after a save', () => {
  const w = lived(), before = stateHash(w), txt = serializeWorld(w);
  const a = today(w), b = today(w);
  assert.ok(a.who.size >= 8, `the thinking people of the town are covered (${a.who.size})`);
  assert.equal(stateHash(w), before, 'building presence changes nothing');
  assert.equal(serializeWorld(w), txt);
  assert.deepEqual([...a.who.values()], [...b.who.values()], 'the same day comes out the same');
  const c = today(deserializeWorld(txt));
  assert.deepEqual([...c.who.values()], [...a.who.values()], 'a loaded save gives the same presence');
});

test('a day is unbroken: legs follow one another, walks keep a walking pace, and every walk ends where the next stay is', () => {
  const day = today(lived());
  for (const it of day.who.values()) {
    for (let i = 1; i < it.legs.length; i++) assert.ok(Math.abs(it.legs[i].h0 - it.legs[i - 1].h1) < 1e-9, `${it.id}: no gap or overlap at leg ${i}`);
    for (const [i, g] of it.legs.entries()) {
      assert.ok(g.h1 >= g.h0);
      if (g.k !== 'walk') continue;
      const cells = g.len[g.len.length - 1];
      assert.ok(cells / Math.max(1e-9, g.h1 - g.h0) <= WALK_CELLS_H + 1e-6, 'no one walks faster than a walking pace');
      const next = it.legs[i + 1] as Stay | undefined;
      if (next) assert.equal(next.at.key, g.to.key, 'they arrive where they stay next');
    }
    // the body never jumps: sampled every minute, it moves no further than a walk would carry it
    let prev = poseOf(it, 0);
    for (let h = 1 / 60; h < 24; h += 1 / 60) {
      const p = poseOf(it, h);
      if (prev && p && !prev.inside && !p.inside) assert.ok(metres(prev, p) <= (WALK_CELLS_H * CELL_M) / 60 + 0.5, `${it.id} jumped ${metres(prev, p).toFixed(1)} m at ${h.toFixed(2)}`);
      prev = p;
    }
  }
});

test('what is seen is what their day says: at work, at prayer, out under the sky, at a friend’s door, asleep at night', () => {
  const w = lived(), day = today(w);
  const seen = new Set<string>();
  for (const it of day.who.values()) {
    if (it.partial) continue;
    const S = mindOf(w, it.id)!.life!.day.slots;
    for (const g of it.legs) {
      if (g.k !== 'stay' || g.h1 - g.h0 < 0.2) continue;
      const h = (g.h0 + g.h1) / 2, sl = slotAt(S, h)!, p = poseOf(it, h)!;
      if (p.cause === 'joined' || p.cause === 'gathering' || p.cause === 'night') continue;
      assert.equal(p.cause, sl.k, `${it.id} at ${h.toFixed(1)}: shown ${p.cause}, day says ${sl.k}`);
      seen.add(sl.k);
      if (sl.k === 'sleep') assert.ok(p.inside && p.act === 'sleep', 'asleep indoors');
      if (sl.k === 'gaze') { assert.ok(!p.inside && p.act === 'gaze' && p.look === 'up', 'out of doors, looking up'); assert.equal(p.place, day.spots.high?.name ?? day.spots.edge?.name); }
      if (sl.k === 'pray') assert.ok(p.act === 'kneel' && /shrine|temple/.test(p.place));
      if (sl.k === 'work' && sl.h < 15) assert.equal(p.act, 'work');
      if (sl.k === 'visit') assert.match(p.place, new RegExp(w.cById.get(sl.who!)!.name), 'at the door of the one they visit, or by them');
    }
    assert.equal(poseOf(it, 2)!.act, 'sleep', 'at two in the morning everyone is in bed');
  }
  assert.ok(seen.has('work') && seen.has('sleep') && seen.size >= 5, `many kinds of hours seen: ${[...seen].join(', ')}`);
  console.log(`   kinds of hours checked: ${[...seen].join(', ')}`);
});

test('one who goes to visit walks there, and the two then sit together, a talking distance apart and facing', () => {
  const w = lived(), day = today(w);
  let checked = 0;
  for (const it of day.who.values()) for (const [i, g] of it.legs.entries()) {
    if (g.k !== 'stay' || g.cause !== 'visit' || !g.with.length || g.h1 - g.h0 < 0.3) continue;
    const host = day.who.get(g.with[0]);
    const before = it.legs[i - 1];
    assert.equal(before?.k, 'walk', 'they walked to get there');
    const h = (g.h0 + g.h1) / 2, P = posesAt(day, h), a = P.get(it.id)!, b = host ? P.get(host.id) : undefined;
    if (!b || b.place !== a.place) continue; // the host was busy elsewhere: the visitor went to them
    const d = metres(a, b);
    assert.ok(d > 0.6 && d < 2.5, `a talking distance apart (${d.toFixed(2)} m)`);
    assert.ok(Math.cos(a.face) * Math.cos(b.face) + Math.sin(a.face) * Math.sin(b.face) < -0.5, 'facing each other');
    checked++;
  }
  assert.ok(checked >= 1, 'at least one visit in town today was checked');
  console.log(`   visits checked: ${checked}`);
});

test('a town meeting brings its people to the square; a talk brings the one who speaks to the other', () => {
  const w = run(town(), 60), M = w.ext.mind!, day0 = today(w);
  const ids = [...day0.who.values()].filter((x) => !x.partial).map((x) => x.id).slice(0, 5);
  (M.gatherings ??= []).push({ id: M.next++, t: w.tick, k: 'assembly', who: ids, about: 'the stores', lines: [] });
  const day = today(w), P = posesAt(day, 17.7);
  const at = ids.map((id) => P.get(id)!);
  for (const p of at) { assert.match(p.place, /town meeting/); assert.equal(p.cause, 'gathering'); }
  const mid = { x: at.reduce((s, p) => s + p.x, 0) / at.length, y: at.reduce((s, p) => s + p.y, 0) / at.length };
  for (const p of at) assert.ok(metres(p, mid) < 4, 'standing together');
  // a talk: the first to speak walks to where the other is, and they stay facing each other
  const [a, b] = ids.slice(0, 2), h0 = 9.2;
  const withTalk = today(w, [{ conv: 1, ids: [a, b], to: b, h0, h1: 10 }]);
  const legs = withTalk.who.get(a)!.legs, walk = legs.find((g) => g.k === 'walk' && g.h0 >= h0 - 1e-9 && g.cause === 'talk');
  const hostAt = posesAt(day, h0).get(b)!;
  if (metres(posesAt(day, h0).get(a)!, hostAt) > 2) assert.ok(walk, 'the one who speaks first walks over');
  const T = posesAt(withTalk, 9.9), pa = T.get(a)!, pb = T.get(b)!;
  assert.equal(pa.act, 'talk'); assert.equal(pb.act, 'talk');
  assert.ok(metres(pa, pb) > 0.6 && metres(pa, pb) < 2.5, `talking distance (${metres(pa, pb).toFixed(2)} m)`);
});
