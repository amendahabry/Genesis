import test from 'node:test';
import assert from 'node:assert/strict';
import { TownPresence, WAIT, PART, LINGER, WALK_CELLS_H, CELL_M } from '../src/sim/presence';
import { createWorld } from '../src/sim/world';
import { Voices } from '../src/ui/voices';
import { sanitize } from '../src/ui/settings';
import { run, stateHash } from './helpers';

// The Embodied World, Phase 11: slow answers and slow speech, handled without holding anything else up.

const lived = () => run(createWorld({ name: 'Here', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true }), 60);

test('two wait for each other through a slow model’s answers, go on when none comes, and walk back for a late one', () => {
  const w = lived(), M = w.ext.mind!, s = w.sById.get(M.set)!, P = new TownPresence();
  for (const v of M.convs) if (v.t === w.tick) v.t--;
  M.gatherings = (M.gatherings ?? []).filter((g) => g.t !== w.tick);
  const plain = P.poses(w, s, 9), [a, b] = [...plain].filter(([, p]) => p.act !== 'sleep').map(([id]) => id);
  const line = (who: number, h: number) => ({ who, act: 'say', txt: 'Yes.', h });
  const v = { id: M.next++, t: w.tick, set: s.id, a, b, kind: 'own', topic: 'trade', lines: [] as unknown[], out: [], sig: 0.3, by: 'model', x: s.x, y: s.y, live: true };
  M.convs.push(v as never);
  const hash = stateHash(w), together = (h: number) => { const p = P.poses(w, s, h); return p.get(a)?.act === 'talk' && p.get(b)?.act === 'talk'; };
  // nobody moves faster than a walk, whatever the model does
  let last: { h: number; p: Map<number, { x: number; y: number }> } | undefined;
  const pass = (from: number, to: number) => {
    for (let h = from; h <= to; h += 1 / 60) {
      const p = P.poses(w, s, h);
      if (last && h > last.h) for (const id of [a, b]) {
        const q = last.p.get(id), r = p.get(id);
        if (q && r) assert.ok(Math.hypot(q.x - r.x, q.y - r.y) <= WALK_CELLS_H * (h - last.h) * 1.05 + 1.3 / CELL_M, `${id} at ${h.toFixed(2)}: no jump`);
      }
      last = { h, p: new Map([...p].map(([id, x]) => [id, { x: x.x, y: x.y }])) };
    }
  };
  pass(9, 10);
  assert.ok(together(10), 'met, before the first line has come');
  v.lines.push(line(a, 10)); pass(10, 12.5);
  assert.ok(together(12.5), 'still together two and a half hours after a line');
  v.lines.push(line(b, 12.5)); pass(12.5, 12.5 + WAIT - 0.1);
  assert.ok(together(12.5 + WAIT - 0.1), 'each line begins the wait again');
  pass(12.5 + WAIT - 0.1, 17.5);
  assert.ok(!together(17.5), 'with no answer they go on with their day');
  v.lines.push(line(a, 17.5)); pass(17.5, 18.5);
  assert.ok(together(18.5), 'a late answer: they walk back to each other');
  v.live = false; pass(18.5, 18.5 + LINGER * 0.8);
  assert.ok(!together(18.5 + LINGER + 0.05), 'over, they part');
  v.lines.length = 0; void hash;
});

test('a talk that waits late does not keep them out all night; the view changes nothing in the world', () => {
  const w = lived(), M = w.ext.mind!, s = w.sById.get(M.set)!, P = new TownPresence();
  const [a, b] = [...P.poses(w, s, 20)].map(([id]) => id);
  M.convs.push({ id: M.next++, t: w.tick, set: s.id, a, b, kind: 'own', topic: 'trade', lines: [{ who: a, act: 'say', txt: 'Yes.', h: 20 }], out: [], sig: 0.3, by: 'model', x: s.x, y: s.y, live: true } as never);
  const hash = stateHash(w);
  P.poses(w, s, 20);
  assert.equal(P.poses(w, s, 22).get(a)!.act, 'talk');
  assert.notEqual(P.poses(w, s, PART + 0.4).get(a)!.act, 'talk');
  assert.equal(stateHash(w), hash);
});

/** A voice server that takes `ms` a line, one at a time or not, and a page's audio, enough for the queue to run. */
function stand(ms: number, seconds = 0.01) {
  const net = { now: 0, most: 0, asked: 0, left: 0 }, g = globalThis as Record<string, unknown>, was = { fetch: g.fetch, AudioContext: g.AudioContext };
  g.fetch = (_u: string, o: { signal: AbortSignal }) => new Promise((yes, no) => {
    net.asked++; net.most = Math.max(net.most, ++net.now);
    const t = setTimeout(() => { net.now--; yes({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) }); }, ms);
    o.signal.addEventListener('abort', () => { clearTimeout(t); net.now--; net.left++; no(o.signal.reason); });
  });
  g.AudioContext = class {
    state = 'running'; currentTime = 0; destination = {};
    async decodeAudioData() { return { duration: seconds }; }
    createGain() { return { gain: { value: 1 }, connect: (x: unknown) => x }; }
    createBufferSource() { const n = { buffer: null, onended: () => {}, connect: (x: unknown) => x, start: () => setTimeout(() => n.onended(), 5), stop: () => n.onended() }; return n; }
  };
  return { net, end: () => Object.assign(g, was) };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a flood of talk never asks the voice server for more than it can use, and lines dropped are taken back', async () => {
  const w = lived(), who = w.citizens.filter((c) => w.ageOf(c) > 16).slice(0, 2), S = stand(60);
  try {
    const V = new Voices(); V.enabled = true; V.subtitles = false; V.up = true;
    const before = stateHash(w);
    for (let i = 0; i < 40; i++) { V.say(w, who[i % 2].id, `Line ${i} of many.`); if (i % 4 === 0) await wait(5); }
    assert.ok(S.net.most <= 3, `at most ${S.net.most} asked at once`);
    assert.ok(S.net.asked < 25, `${S.net.asked} asked for 40 lines`);
    assert.ok(S.net.left > 0 && V.stats.given === S.net.left, `${S.net.left} no longer wanted, and the server told`);
    assert.equal(V.stats.failed, 0, 'an unwanted line is not a failure');
    assert.equal(V.up, true, 'nor does it silence the voices');
    V.stop(); await wait(30);
    assert.equal(S.net.now, 0, 'stopped, nothing is still being made');
    assert.equal(stateHash(w), before, 'speaking changes nothing in the world');
  } finally { S.end(); }
});

test('the same days with people speaking aloud and in silence end in the same world', async () => {
  const S = stand(1), A = lived(), B = lived();
  try {
    const V = new Voices(); V.enabled = true; V.subtitles = false; V.up = true;
    for (let d = 0; d < 30; d++) {
      for (const v of A.ext.mind!.convs.slice(-3)) V.follow(A, v);
      A.step(); B.step(); await wait(2);
    }
    assert.ok(V.stats.asked > 0, 'something was said');
    V.stop();
    assert.equal(stateHash(A), stateHash(B));
  } finally { S.end(); }
});

test('a voice server too busy to say it is well is not taken for gone; one that refuses is', async () => {
  const g = globalThis as Record<string, unknown>, was = g.fetch;
  try {
    const V = new Voices();
    g.fetch = async () => { throw new DOMException('slow', 'TimeoutError'); };
    V.up = true; assert.equal(await V.check(true), true);
    V.up = undefined; assert.equal(await V.check(true), false, 'never yet heard from: not counted on');
    g.fetch = async () => { throw new TypeError('refused'); };
    V.up = true; assert.equal(await V.check(true), false);
  } finally { g.fetch = was; }
});

test('speech kept in the page stays within its bound, however much is heard', async () => {
  const w = lived(), c = w.citizens.find((x) => w.ageOf(x) > 16)!, S = stand(0, 50);
  try {
    const V = new Voices(); V.enabled = true; V.subtitles = false; V.up = true;
    const fetchOne = (i: number) => { const x = V as unknown as { fetch(it: unknown): Promise<unknown>; store: Map<string, { s: number }> }; return x.fetch({ ask: `line ${i}` }).then(() => [...x.store.values()].reduce((a, y) => a + y.s, 0)); };
    let most = 0;
    for (let i = 0; i < 20; i++) most = Math.max(most, await fetchOne(i));
    assert.ok(most <= 240, `${most} s kept`);
    assert.ok(most >= 150, 'and it does keep some');
    void c;
  } finally { S.end(); }
});

test('the choice of how voices are placed is kept, and anything else stored falls back', () => {
  assert.equal(sanitize({}).surround, true);
  assert.equal(sanitize({ surround: false }).surround, false);
  assert.equal(sanitize({ surround: 'no' }).surround, true);
});
