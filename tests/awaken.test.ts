// The Awakening: what people notice beyond their needs, and what comes to draw them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { BENT, feed, heldBents, skyOf, bentsText } from '../src/sim/mind/awaken';
import { layDay } from '../src/sim/mind/life';
import { mindOf } from '../src/sim/mind/mind';
import { run, stateHash } from './helpers';

const town = (over = {}): World => createWorld({ name: 'Wake', seed: 5, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 20, lives: true, ...over });

test('there is one sky: every observer, in any town, sees the same moon and the same rare things on the same night', () => {
  const a = town(), b = town({ name: 'Other' });
  for (let d = 0; d < 400; d += 7) assert.deepEqual(skyOf(a, d), skyOf(b, d));
  // and it turns: a full moon and a new moon in every thirty days, a night of falling stars every year
  const moons = Array.from({ length: 30 }, (_, d) => skyOf(a, d).moon);
  assert.ok(moons.includes('full') && moons.includes('new'));
  assert.ok(Array.from({ length: 120 }, (_, d) => skyOf(a, d).falling).some(Boolean));
});

test('people notice things beyond their needs, each from where they stand, and grow apart in what draws them', () => {
  const w = run(town(), 360), M = w.ext.mind!;
  const seen = M.minds.flatMap((m) => m.ep.filter((e) => e.wonder));
  assert.ok(seen.length > 200, `noticed ${seen.length}`);
  assert.ok(new Set(seen.map((e) => e.wonder)).size >= 8, 'many kinds of thing');
  // a sighting names only people of the person's own town
  for (const m of M.minds) {
    const c = w.cById.get(m.id); if (!c) continue;
    const s = w.sById.get(c.home)!;
    const strangers = w.citizens.filter((o) => o.home !== c.home && !(s._res ?? []).some((x) => x.id === o.id)).map((o) => o.name);
    for (const e of m.ep.filter((x) => x.wonder && w.tick - x.t < 30)) for (const n of strangers) if (n.length > 3 && !(s._res ?? []).some((x) => x.name === n)) assert.ok(!new RegExp(`\\b${n}\\b`).test(e.txt), `${c.name} saw ${n} from afar: ${e.txt}`);
  }
  // they differ: the strongest bents of the living are not all one kind
  const top = M.minds.filter((m) => w.cById.has(m.id) && m.bents?.length).map((m) => m.bents!.slice().sort((x, y) => y.v - x.v)[0].k);
  assert.ok(new Set(top).size >= 4, `strongest bents: ${top.join(' ')}`);
});

test('a bent once theirs claims their free hours, and is told to the model in their own words', () => {
  const w = run(town(), 30), M = w.ext.mind!, m = M.minds.find((x) => w.cById.has(x.id) && w.cById.get(x.id)!.prof !== 'child')!, c = w.cById.get(m.id)!;
  for (let i = 0; i < 40 && !heldBents(m).length; i++) { w.tick++; feed(w, M, m, c, 'music', 0.9, undefined, 'A bird sang five notes over and over at dusk'); }
  assert.equal(heldBents(m)[0]?.k, 'music');
  assert.match(bentsText(w, m), /songs and music/);
  let pursued = 0;
  for (let d = 0; d < 30; d++) { w.tick++; if (layDay(w, M, m, c).some((s) => s.k === 'pursue' && s.bent === 'music')) pursued++; }
  assert.ok(pursued >= 5, `pursued music on ${pursued} of 30 days`);
  assert.ok(M.feed.some((f) => f.k === 'interest' && f.who === m.id));
  assert.equal(BENT.music.doing, 'sings and plays on a pipe');
});

test('what people notice and come to care about survives a save, and the world goes on the same', () => {
  const w = run(town(), 200), M = w.ext.mind!;
  assert.ok(M.minds.some((m) => m.bents?.length));
  const back = deserializeWorld(serializeWorld(w));
  assert.equal(stateHash(back), stateHash(w));
  run(w, 20); run(back, 20);
  assert.equal(stateHash(back), stateHash(w));
  assert.ok(mindOf(back, M.minds[0].id));
});
