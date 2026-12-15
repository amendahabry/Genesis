import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeWorldCode, decodeWorldCode, PRESETS } from '../src/sim/worldcode';
import { smallWorld, run, stateHash } from './helpers';
import { createWorld } from '../src/sim/world';

test('world codes round-trip and reproduce the same history', () => {
  const s = { name: 'Test.World', seed: 987654321, width: 120, height: 80, tribes: 5, seaLevel: 0.05, disasterRate: 1, plagueRate: 1, fertility: 1, aggression: 0.25, startEra: 1 };
  const back = decodeWorldCode(encodeWorldCode(s));
  assert.deepEqual(back, s);
  // same world (settings object key order aside: compare with identical settings attached)
  const w1 = run(createWorld(back!), 300), w2 = run(createWorld(s), 300);
  w1.settings = w2.settings;
  assert.equal(stateHash(w1), stateHash(w2));
  assert.equal(decodeWorldCode('nonsense'), null);
  assert.equal(decodeWorldCode('G1.x.zz.9999x9.5.0.100.100.100.100.0.0.100'), null);
});

test('classic settings leave existing seeds unchanged; presets are valid', () => {
  const a = stateHash(run(smallWorld(4242), 200));
  const b = stateHash(run(smallWorld(4242, { aggression: undefined }), 200));
  assert.equal(a, b);
  for (const p of PRESETS) assert.ok(decodeWorldCode(encodeWorldCode({ name: 'P', seed: 1, width: 176, height: 110, tribes: 7, seaLevel: 0, fertility: 1, disasterRate: 1, plagueRate: 1, ...p.s })), p.id);
});

test('a later starting age gives peoples earlier knowledge', () => {
  const w = createWorld({ name: 'E', seed: 3, width: 120, height: 80, tribes: 4, seaLevel: 0, disasterRate: 1, plagueRate: 1, fertility: 1, startEra: 2 });
  assert.ok(w.factions.every((f) => f.techs.length >= 10));
});
