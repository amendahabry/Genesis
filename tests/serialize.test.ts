import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, stateHash } from './helpers';
import { serializeWorld, serializeWorldAsync, deserializeWorld } from '../src/sim/serialize';
import { bytesToB64 } from '../src/core/util';
import { DAYS_PER_YEAR } from '../src/sim/types';

test('fast base64 is identical to btoa for every length', () => {
  for (const len of [0, 1, 2, 3, 4, 5, 6, 7, 255, 256, 1000, 1001, 1002, 70001]) {
    const b = new Uint8Array(len).map((_, i) => (Math.imul(i + 1, 2654435761) >>> 24) & 255);
    let s = '';
    for (const x of b) s += String.fromCharCode(x);
    assert.equal(bytesToB64(b), btoa(s), `length ${len}`);
  }
});

test('sliced (async) saving writes exactly the same save, and it loads to the same future', async () => {
  const w = run(smallWorld(55), DAYS_PER_YEAR * 30);
  const plain = serializeWorld(w);
  let pauses = 0;
  const sliced = await serializeWorldAsync(w, async () => { pauses++; }, 40);
  assert.ok(pauses > 1, 'the save was not sliced');
  assert.equal(sliced, plain);
  const a = run(deserializeWorld(sliced), 400), b = run(w, 400);
  assert.equal(stateHash(a), stateHash(b));
});

test('the cached archive stays correct as the dead accumulate and are pruned', () => {
  const w = run(smallWorld(66), DAYS_PER_YEAR * 20);
  serializeWorld(w); // fills the cache
  run(w, DAYS_PER_YEAR * 15);
  const json = serializeWorld(w);
  const d = JSON.parse(json);
  assert.equal(d.archive.length, w.archive.size);
  // a fresh (uncached) serialization of the loaded world gives the same text
  assert.equal(serializeWorld(deserializeWorld(json)), json);
});
