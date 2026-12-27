import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world';
import { appearanceOf, type Tool } from '../src/sim/appearance';
import { animate, buildFigure, gripCheck, inHand } from '../src/render/gl/figure';

// The figures' hands and tools (found by looking at the Phase 12 pictures).
const w = createWorld({ name: 'Hands', seed: 42, width: 80, height: 60, tribes: 3, seaLevel: 0, disasterRate: 0, plagueRate: 0, fertility: 1, startPop: 1, aggression: 0.3 });
const grown = [...w.cById.values()].filter((c) => w.ageOf(c) > 18).slice(0, 12);

test('at work both hands are on the shaft all through the stroke, and the hoe comes down to the ground', () => {
  for (const [tool, head] of [['hoe', 0.98], ['axe', 0.58], ['pick', 0.66]] as [Tool, number][]) for (const c of grown) {
    const f = buildFigure({ ...appearanceOf(w, c), tool });
    let low = 9, high = -9, off = 0;
    for (let t = 0; t < 2; t += 0.05) { animate(f, { act: 'work', t }); const g = gripCheck(f, head); low = Math.min(low, g.end); high = Math.max(high, g.end); off = Math.max(off, g.off); assert.ok(g.shown); }
    assert.ok(off < 0.06, `${tool}: the left hand ${off.toFixed(3)} m off the shaft`);
    assert.ok(high - low > 0.6, `${tool} swings ${(high - low).toFixed(2)} m`);
    if (tool === 'hoe') assert.ok(low > -0.05 && low < 0.2, `the blade comes to ${low.toFixed(2)} m`);
  }
});

test('the tool is laid by to eat, sit, pray, sleep, talk or do something of their own', () => {
  const f = buildFigure({ ...appearanceOf(w, grown[0]), tool: 'hoe' });
  for (const act of ['eat', 'sit', 'kneel', 'gaze', 'talk'] as const) { animate(f, { act, t: 1 }); assert.equal(gripCheck(f, 1).shown, false, act); }
  animate(f, { act: 'work', t: 1, own: true }); assert.equal(gripCheck(f, 1).shown, false);
  animate(f, { act: 'work', t: 1 }); assert.equal(gripCheck(f, 1).shown, true, 'and taken up again');
  assert.ok(inHand('staff', 'talk') && !inHand('spear', 'sit') && inHand('net', 'eat'));
});
