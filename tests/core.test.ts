import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, stateHash, checkInvariants } from './helpers';
import { serializeWorld, deserializeWorld, migrateSave } from '../src/sim/serialize';
import { SIM_VERSION } from '../src/sim/world';

test('same seed produces the same world', () => {
  const a = run(smallWorld(), 600), b = run(smallWorld(), 600);
  assert.equal(stateHash(a), stateHash(b));
});

test('different seeds produce different worlds', () => {
  assert.notEqual(stateHash(run(smallWorld(1), 60)), stateHash(run(smallWorld(2), 60)));
});

test('save/load continues the exact same history', () => {
  const a = run(smallWorld(77), 1300);
  const b = deserializeWorld(serializeWorld(a));
  assert.equal(stateHash(a), stateHash(b), 'roundtrip must be lossless');
  run(a, 700); run(b, 700);
  assert.equal(stateHash(a), stateHash(b), 'histories diverged after reload');
});

test('invariants hold over a long run', () => {
  const w = smallWorld(9001);
  for (let y = 0; y < 30; y++) {
    run(w, 120);
    const bad = checkInvariants(w);
    assert.deepEqual(bad.slice(0, 5), [], `year ${w.year}`);
  }
  assert.ok(w.citizens.length > 0, 'population survived');
});

test('save versioning: future saves are refused, old saves are migrated', () => {
  const d = JSON.parse(serializeWorld(run(smallWorld(5), 30)));
  assert.equal(d.v, SIM_VERSION);
  assert.throws(() => migrateSave({ ...d, v: SIM_VERSION + 1 }), /newer/);
  assert.throws(() => migrateSave({ ...d, v: 2 }), /predates/);
  assert.throws(() => deserializeWorld('{"hello":1}'), /Not a GENESIS save/);
  const v3 = { ...d, v: 3 };
  delete v3.counters; delete v3.ext;
  const w = deserializeWorld(JSON.stringify(v3));
  run(w, 30);
  assert.deepEqual(checkInvariants(w).slice(0, 3), []);
  // a v4 save: no individual or statecraft state at all
  const v4 = JSON.parse(JSON.stringify(d));
  v4.v = 4;
  for (const c of v4.citizens) for (const k of ['fear', 'likes', 'ambition', 'edu', 'rank', 'estate', 'crimes', 'notoriety', 'jailUntil', 'dynasty']) delete c[k];
  for (const s of v4.settlements) { delete s.separatism; delete s.origin; }
  for (const k of ['crimeLog', 'dynasties', 'plots', 'claims']) delete v4.ext[k];
  const w4 = deserializeWorld(JSON.stringify(v4));
  run(w4, 60);
  assert.deepEqual(checkInvariants(w4).slice(0, 3), []);
  assert.ok(w4.citizens.filter((c) => c.prof !== 'child').every((c) => c.ambition), 'v4 adults gain dreams after thinking');
});

test('days split across frames give the same result as whole steps', () => {
  const a = smallWorld(31), b = smallWorld(31);
  run(a, 240);
  let days = 0;
  let calls = 0;
  while (days < 240) { days += b.advance(240 - days, 0.01, 7); calls++; } // 7-citizen batches force mid-day splits
  assert.ok(calls > 400, `days were split (${calls} calls)`);
  b.finishTick();
  assert.equal(b.tick, a.tick);
  assert.equal(stateHash(a), stateHash(b));
});
