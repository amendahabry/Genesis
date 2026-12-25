// The Embodied World, Phase 10: the reference settlement. The preset makes an ordinary world whose first town has
// 20 to 30 thinking people after their first year; the talks the rules hold (no model) are given hours from the
// speakers' own days and placed in the town; a gathering's words are spread over its hours; none of it changes the
// world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { PRESETS, encodeWorldCode, decodeWorldCode } from '../src/sim/worldcode';
import { townPlan } from '../src/sim/townplan';
import { GATHER_HOURS, LINGER, gatherLineHours, lineHours, posesAt, presenceDay, ruleTalks, talksAt } from '../src/sim/presence';
import { slotAt } from '../src/sim/mind/life';
import { serializeWorld, deserializeWorld } from '../src/sim/serialize';
import { stateHash } from './helpers';

const TOWN = PRESETS.find((p) => p.id === 'town')!;
const make = (seed: number) => createWorld({ name: 'Ref', seed, width: 176, height: 110, seaLevel: 0, plagueRate: 1, ...TOWN.s } as never);
let shared: World | undefined;
const lived = () => { if (!shared) { shared = make(42); for (let i = 0; i < TOWN.lived!; i++) shared.step(); } return shared; };
/** A day of the lived town with talks the rules held: stepped on until there are some. */
function dayWithTalks(): World {
  const w = deserializeWorld(serializeWorld(lived()));
  for (let i = 0; i < 30 && ruleTalks(w, w.ext.mind!.set).size < 2; i++) w.step();
  return w;
}

test('the preset: a town of 20 to 30 thinking people, lived day by day, met after a year; its code makes it again', () => {
  assert.ok(TOWN.s.lives && TOWN.s.minds! >= 20 && TOWN.s.minds! <= 30);
  assert.equal(TOWN.lived, 360);
  const w = lived(), M = w.ext.mind!;
  const awake = M.minds.filter((m) => m.awake && w.cById.get(m.id)?.home === M.set);
  assert.ok(awake.length >= 20 && awake.length <= 30, `${awake.length} thinking in the town`);
  assert.ok(!w.ext.player, 'no one is played: they live on their own');
  assert.ok(M.convs.some((v) => v.t > w.tick - 30), 'they have been talking');
  // the world code (no field for the year lived: the days are the same days any world lives) makes the same town
  const code = encodeWorldCode(w.settings), again = make(42);
  assert.deepEqual(decodeWorldCode(code), { ...w.settings });
  for (let i = 0; i < 30; i++) again.step();
  const ref = make(42);
  for (let i = 0; i < 30; i++) ref.step();
  assert.equal(stateHash(again), stateHash(ref), 'the same days, the same town');
});

test('the rules’ talks of the day are given hours from the speakers’ own days', () => {
  const w = dayWithTalks(), M = w.ext.mind!, before = stateHash(w);
  const R = ruleTalks(w, M.set);
  assert.ok(R.size >= 1, 'talks held today');
  const spans = new Map<number, [number, number][]>();
  for (const [id, r] of R) {
    const v = M.convs.find((x) => x.id === id)!;
    assert.ok(v.kind !== 'own' && v.kind !== 'player' && v.t === w.tick);
    assert.equal(r.hs.length, v.lines.length, 'an hour for each line');
    for (let i = 1; i < r.hs.length; i++) assert.ok(Math.abs(r.hs[i] - r.hs[i - 1] - lineHours(v.lines[i - 1].txt)) < 1e-9, 'each line after the one before, as long as its words take');
    assert.ok(r.hs[0] >= 7 && r.h1 <= 22.5, `in waking hours (${r.hs[0].toFixed(2)}–${r.h1.toFixed(2)})`);
    assert.ok(Math.abs(r.h1 - (r.hs.at(-1)! + lineHours(v.lines.at(-1)!.txt) + LINGER)) < 1e-9);
    for (const id2 of r.ids) {
      // each of them is up then, by their own day
      const m = M.minds.find((x) => x.id === id2);
      if (m?.life?.day.t === w.tick) assert.notEqual(slotAt(m.life.day.slots, r.hs[0])?.k, 'sleep', `${id2} is awake at ${r.hs[0].toFixed(2)}`);
      const L = spans.get(id2) ?? [];
      for (const [a, b] of L) assert.ok(r.hs[0] >= b || r.h1 <= a, 'no one is in two talks at once');
      L.push([r.hs[0], r.h1]); spans.set(id2, L);
      for (const g of M.gatherings ?? []) if (g.t === w.tick && g.who.includes(id2) && GATHER_HOURS[g.k]) assert.ok(r.hs[0] >= GATHER_HOURS[g.k][1] || r.h1 <= GATHER_HOURS[g.k][0], 'no one is called away from a gathering');
    }
  }
  // fixed: the same day gives the same hours, and asking changes nothing
  const again = ruleTalks(deserializeWorld(serializeWorld(w)), M.set);
  assert.deepEqual([...again.entries()], [...R.entries()]);
  assert.equal(stateHash(w), before);
});

test('in the town, the two are together, talking, at its hours', () => {
  const w = dayWithTalks(), M = w.ext.mind!, s = w.sById.get(M.set)!;
  const talks = talksAt(w, s.id, 12), day = presenceDay(w, townPlan(w, s), talks);
  let seen = 0;
  for (const [id, r] of ruleTalks(w, s.id)) {
    assert.ok(talks.some((t) => t.conv === id && t.h0 === r.hs[0] && t.h1 === r.h1), 'known to presence as a talk of the day');
    const mid = (r.hs[0] + r.h1) / 2, P = posesAt(day, mid), a = P.get(r.ids[0]), b = P.get(r.ids[1]);
    if (!a || !b) continue;
    seen++;
    assert.equal(a.act, 'talk'); assert.equal(b.act, 'talk');
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) * 12 < 4, 'face to face');
  }
  assert.ok(seen >= 1, 'at least one talk seen');
});

test('a talk whose lines carry their own hours (a model’s) is not given others; nor is one under way', () => {
  const w = dayWithTalks(), M = w.ext.mind!, [first] = ruleTalks(w, M.set).keys();
  const v = M.convs.find((x) => x.id === first)!;
  v.lines.forEach((l, i) => { l.h = 9 + i * 0.3; });
  assert.ok(!ruleTalks(w, M.set).has(first));
  delete v.lines[0].h; v.live = true;
  assert.ok(!ruleTalks(w, M.set).has(first));
});

test('a gathering’s words are spread over its hours', () => {
  for (const k of Object.keys(GATHER_HOURS)) {
    const [a, b] = GATHER_HOURS[k], hs = gatherLineHours({ k, lines: [1, 2, 3, 4] });
    assert.equal(hs.length, 4);
    assert.ok(hs[0] > a && hs[3] < b);
    for (let i = 1; i < 4; i++) assert.ok(hs[i] > hs[i - 1]);
  }
  assert.deepEqual(gatherLineHours({ k: 'meal', lines: [] }), []);
  assert.deepEqual(gatherLineHours({ k: 'unknown', lines: [1] }), []);
});
