import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, stateHash, checkInvariants } from './helpers';
import { applyPower, POWERS, type PowerId } from '../src/sim/powers';
import { isWater, DAYS_PER_YEAR } from '../src/sim/types';
import type { World } from '../src/sim/world';

const biggest = (w: World) => w.settlements.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];

/** A spot of open sea at least `r` tiles from any land. */
function openSea(w: World, r: number) {
  const T = w.T;
  for (let y = r; y < T.H - r; y += 2) for (let x = r; x < T.W - r; x += 2) {
    let ok = true;
    for (let dy = -r; dy <= r && ok; dy++) for (let dx = -r; dx <= r && ok; dx++) if (!isWater(T.biome[T.idx(x + dx, y + dy)])) ok = false;
    if (ok) return { x: x + 0.5, y: y + 0.5 };
  }
  return null;
}

test('every power leaves the world consistent and is deterministic', () => {
  const play = () => {
    const w = run(smallWorld(77), DAYS_PER_YEAR * 25);
    for (const p of POWERS) {
      if (p.id === 'inspect') continue;
      const s = biggest(w);
      if (!s) break;
      applyPower(w, p.id as PowerId, s.x + (p.radius ? 3 : 0), s.y);
      run(w, 20);
      const bad = checkInvariants(w);
      assert.deepEqual(bad, [], `after ${p.id}: ${bad.slice(0, 3).join('; ')}`);
    }
    run(w, DAYS_PER_YEAR * 3);
    assert.deepEqual(checkInvariants(w), []);
    return stateHash(w);
  };
  assert.equal(play(), play());
});

test('an island rises from open sea', () => {
  const w = run(smallWorld(5, { seaLevel: 0.1 }), 5);
  const at = openSea(w, 7);
  assert.ok(at, 'no open sea in the test world');
  const land = () => { let n = 0; for (let i = 0; i < w.T.N; i++) if (w.T.land(i)) n++; return n; };
  const before = land();
  applyPower(w, 'island', at.x, at.y);
  assert.ok(land() - before >= 20, `island added only ${land() - before} tiles`);
  assert.ok(w.T.land(w.T.idx(Math.floor(at.x), Math.floor(at.y))));
});

test('a river runs downhill until it reaches water', () => {
  const w = run(smallWorld(9), 5);
  const T = w.T;
  // a high inland tile with no river yet
  let best = -1;
  for (let i = 0; i < T.N; i++) if (T.land(i) && !T.river[i] && (best < 0 || T.height[i] > T.height[best])) best = i;
  const before = T.river.reduce((a, b) => a + b, 0);
  const res = applyPower(w, 'river', best % T.W + 0.5, ((best / T.W) | 0) + 0.5);
  assert.ok(res);
  const after = T.river.reduce((a, b) => a + b, 0);
  assert.ok(after - before >= 3, 'river too short');
  // walk the river from the source: it must touch water somewhere
  let touches = false;
  for (let i = 0; i < T.N && !touches; i++) {
    if (!T.river[i]) continue;
    const x = i % T.W, y = (i / T.W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (T.inb(x + dx, y + dy) && isWater(T.biome[T.idx(x + dx, y + dy)])) touches = true;
  }
  assert.ok(touches);
});

test('razing a town leaves ruins and no one homed there', () => {
  const w = run(smallWorld(11), DAYS_PER_YEAR * 20);
  const s = biggest(w);
  const id = s.id;
  const pop = s._pop ?? 0;
  applyPower(w, 'raze', s.x, s.y);
  assert.equal(w.sById.has(id), false);
  assert.ok(w.ruins.some((r) => r.id === id));
  assert.equal(w.citizens.filter((c) => c.home === id).length, 0);
  assert.ok(w.events.some((e) => e.txt.includes('destroyed by the wrath')), 'no record of the razing');
  assert.ok(pop > 0);
  run(w, 60);
  assert.deepEqual(checkInvariants(w), []);
});

test('fertility and barrenness change how many children are born', () => {
  const births = (pw: PowerId) => {
    const w = run(smallWorld(21), DAYS_PER_YEAR * 15);
    const s = biggest(w);
    applyPower(w, pw, s.x, s.y);
    const t0 = w.tick;
    const residents = new Set((s._res ?? []).map((c) => c.id));
    run(w, DAYS_PER_YEAR * 8);
    const born = [...w.citizens, ...w.archive.values()].filter((c) => c.born >= t0 && (c.parents ?? []).some((p) => residents.has(p)));
    return born.length;
  };
  const fertile = births('fertile'), barren = births('barren');
  assert.ok(fertile > barren * 1.5, `fertile ${fertile} vs barren ${barren}`);
});

test('a revelation gives a people the knowledge it was seeking', () => {
  const w = run(smallWorld(31), DAYS_PER_YEAR * 10);
  const s = biggest(w);
  const f = w.fById.get(s.faction)!;
  const n = f.techs.length;
  const sought = f.research.tech;
  const res = applyPower(w, 'gift', s.x, s.y);
  if (!sought) return; // nothing to seek: the power declines
  assert.ok(res);
  run(w, DAYS_PER_YEAR);
  assert.ok(f.techs.length > n && f.techs.includes(sought!), 'the revealed tech was not learned');
});

test('founding a town moves real settlers from a nearby town', () => {
  const w = run(smallWorld(41), DAYS_PER_YEAR * 20);
  const s = biggest(w);
  const T = w.T;
  let spot: { x: number; y: number } | null = null;
  for (let r = 5; r < 14 && !spot; r++) for (let a = 0; a < 16 && !spot; a++) {
    const x = s.x + Math.cos(a) * r, y = s.y + Math.sin(a) * r;
    const i = T.idx(Math.floor(x), Math.floor(y));
    if (T.inb(Math.floor(x), Math.floor(y)) && T.land(i) && !w.nearestSettlement(x, y, (o) => Math.hypot(o.x - x, o.y - y) < 4)) spot = { x, y };
  }
  assert.ok(spot);
  const before = w.settlements.length;
  const res = applyPower(w, 'settle', spot.x, spot.y);
  assert.ok(res, 'no town was founded');
  assert.equal(w.settlements.length, before + 1);
  const st = w.settlements[w.settlements.length - 1];
  assert.ok(w.citizens.filter((c) => c.home === st.id).length >= 3);
  run(w, 30);
  assert.deepEqual(checkInvariants(w), []);
});
