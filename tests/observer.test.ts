// The observer's camera as geometry (src/render/gl/observer.ts): turning, the street, shots and glides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forward, headingOfFace, wrap, turnToward, dragOnGround, streetness, behind, clearHeading, eyes, watchTalk, faceToFace, glide, glideSeconds, TILE_M, STREET_ZOOM, EYE_ZOOM } from '../src/render/gl/observer';

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;
const m = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) * TILE_M;

test('headings: north is the map\'s up, east is π/2, and a figure is looked along the way it faces', () => {
  assert.ok(near(forward(0).x, 0) && near(forward(0).y, -1));
  assert.ok(near(forward(Math.PI / 2).x, 1) && near(forward(Math.PI / 2).y, 0, 1e-12));
  for (const a of [0, 0.7, 2, -1.3, 3.1]) {
    const f = forward(headingOfFace(a));
    assert.ok(near(f.x, Math.cos(a), 1e-12) && near(f.y, -Math.sin(a), 1e-12), `figure angle ${a}`);
  }
  assert.ok(near(wrap(3 * Math.PI), Math.PI) || near(wrap(3 * Math.PI), -Math.PI));
  // the short way round: from just left of south to just right of it, not all the way about
  const h = turnToward(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
  assert.ok(Math.abs(Math.abs(h) - Math.PI) < 1e-9, `turned the short way (${h})`);
});

test('a drag moves the ground under the pointer with it, whichever way the view looks', () => {
  // facing north it is the map's old drag
  const a = dragOnGround(30, -12, 0, 100);
  assert.ok(near(a.x, -0.3) && near(a.y, 0.12));
  // facing east, the screen's up is east and its right south: dragging right brings the camera north
  const b = dragOnGround(10, 0, Math.PI / 2, 1);
  assert.ok(near(b.x, 0, 1e-12) && near(b.y, -10));
  // dragging down (the ground comes towards one) takes the camera the way it looks
  const c = dragOnGround(0, 10, Math.PI / 2, 1);
  assert.ok(near(c.x, 10) && near(c.y, 0, 1e-12));
});

test('the street: the map as it was above the old closest view, a person\'s height at the closest', () => {
  assert.equal(streetness(100), 0);
  assert.equal(streetness(STREET_ZOOM), 0);
  assert.equal(streetness(EYE_ZOOM), 1);
  let last = 0;
  for (let z = STREET_ZOOM; z <= EYE_ZOOM; z *= 1.05) { const s = streetness(z); assert.ok(s >= last); last = s; }
});

/** How far below level a point is seen from a shot's camera, against how far below level its look is (degrees). */
const down = (s: { x: number; y: number; h: number; tx: number; ty: number; th: number }, p: { x: number; y: number }, h: number) =>
  ({ at: (Math.atan2(s.h - h, m(s, p)) * 180) / Math.PI, look: (Math.atan2(s.h - s.th, m(s, { x: s.tx, y: s.ty })) * 180) / Math.PI });

test('third person: a few steps behind and above, looking past them the way they go', () => {
  const p = { x: 50, y: 40 }, h = 0.9, s = behind(p, h), f = forward(h);
  const back = { x: (p.x - s.x) * TILE_M, y: (p.y - s.y) * TILE_M };
  assert.ok(near(back.x * f.x + back.y * f.y, 5.5, 1e-9), 'standing 5.5 m behind them');
  assert.ok(near(back.x * -f.y + back.y * f.x, 0, 1e-9), 'straight behind, not to a side');
  assert.ok(s.h > 1.9 && s.h < 2.6, 'a little above their head');
  const ahead = { x: (s.tx - p.x) * f.x + (s.ty - p.y) * f.y };
  assert.ok(ahead.x > 0, 'looking past them, ahead');
  // they are in the picture whole (a field of view 30° high: 15° each side of the look), with a little to spare
  for (const [hgt, what] of [[0, 'feet'], [1.7, 'head']] as const) {
    const d = down(s, p, hgt);
    assert.ok(Math.abs(d.at - d.look) < 13, `their ${what} in the picture (${d.at.toFixed(1)}° against ${d.look.toFixed(1)}°)`);
  }
});

test('first person: from their eyes, the way they face, a little down', () => {
  const p = { x: 10, y: 12 }, h = -2.2, s = eyes(p, h, 1.62);
  assert.ok(m(s, p) < 0.2, 'at their head');
  assert.equal(s.h, 1.62);
  const f = forward(h), d = { x: s.tx - s.x, y: s.ty - s.y }, l = Math.hypot(d.x, d.y);
  assert.ok(near((d.x * f.x + d.y * f.y) / l, 1, 1e-9), 'looking the way they face');
  assert.ok(s.th < s.h, 'a little down');
  assert.ok(eyes(p, h, 1.62, -0.4).th < s.th, 'looking down when their head is bowed');
});

/** Whether a ground point is inside a shot's picture across (half the horizontal field of view, a margin). */
const inFrame = (s: { x: number; y: number; tx: number; ty: number }, p: { x: number; y: number }, aspect: number, fov = 30) => {
  const half = Math.atan(Math.tan((fov * Math.PI) / 360) * aspect);
  const a = Math.atan2(p.y - s.y, p.x - s.x), b = Math.atan2(s.ty - s.y, s.tx - s.x);
  return Math.abs(wrap(a - b)) < half * 0.92;
};

test('a talk watched from beside it: across their line, on the camera\'s side, all of them in the picture', () => {
  const A = { x: 20, y: 20 }, B = { x: 20 + 1.2 / TILE_M, y: 20 }; // two, 1.2 m apart east and west
  const s = watchTalk([A, B], { x: 20, y: 25 }, 16 / 9)!; // the camera was to the south
  const mid = { x: (A.x + B.x) / 2, y: 20 };
  assert.ok(s.y > mid.y, 'on the side the camera was on');
  assert.ok(Math.abs(s.x - mid.x) * TILE_M < 0.01, 'straight across their line: both seen side on');
  const d = m(s, mid);
  assert.ok(d >= 4.5 && d < 7, `a few steps away (${d.toFixed(1)} m)`);
  assert.ok(inFrame(s, A, 16 / 9) && inFrame(s, B, 16 / 9), 'both in the picture');
  for (const hgt of [0, 1.75]) { const v = down(s, A, hgt); assert.ok(Math.abs(v.at - v.look) < 13.5, `whole, head to feet (${hgt} m: ${v.at.toFixed(1)}° against ${v.look.toFixed(1)}°)`); }
  // from the other side, the other side
  assert.ok(watchTalk([A, B], { x: 20, y: 15 }, 16 / 9)!.y < mid.y);
  // a meeting of eight in a ring 2.6 m across: all in the picture, even on a narrow screen
  const ring = Array.from({ length: 8 }, (_, k) => ({ x: 30 + Math.cos(k) * 2.6 / TILE_M, y: 30 + Math.sin(k) * 2.6 / TILE_M }));
  for (const asp of [4 / 3, 16 / 9]) {
    const r = watchTalk(ring, { x: 30, y: 40 }, asp)!;
    for (const p of ring) assert.ok(inFrame(r, p, asp), `in the picture at ${asp.toFixed(2)}`);
  }
  // the drift turns it about them at the same distance
  const t = watchTalk([A, B], { x: 20, y: 25 }, 16 / 9, 30, 0.4)!;
  assert.ok(near(m(t, mid), d, 1e-6) && Math.abs(t.x - s.x) > 1e-4);
  assert.equal(watchTalk([], { x: 0, y: 0 }, 1), null);
});

test('a glide from the whole world to a street: rises over the way, comes down at the end, never jumps', () => {
  const W = 1200, a = { x: 20, y: 90, zoom: 6 }, b = { x: 150, y: 20, zoom: 2400 };
  const g = glide(a, b, W);
  const s0 = g.at(0), s1 = g.at(1);
  assert.ok(near(s0.x, a.x, 1e-9) && near(s0.y, a.y, 1e-9) && near(s0.zoom, a.zoom, 1e-9), 'starts where it was');
  assert.deepEqual(s1, b, 'arrives exactly');
  // never closer than where it was going, and never farther out than needed to see both ends: it does not overshoot
  let prev = s0, worst = 0, along = 0;
  for (let k = 1; k <= 400; k++) {
    const v = g.at(k / 400);
    assert.ok(v.zoom <= b.zoom * 1.0001, 'no nearer than the end');
    const d = Math.hypot(v.x - a.x, v.y - a.y);
    assert.ok(d >= along - 1e-9, 'never back along the way'); along = d;
    // each step, in views: how far the picture moves (its width) and how much it scales
    const w = W / Math.max(v.zoom, prev.zoom), step = Math.hypot(v.x - prev.x, v.y - prev.y) / w + Math.abs(Math.log(v.zoom / prev.zoom));
    worst = Math.max(worst, step); prev = v;
  }
  assert.ok(worst < 0.1, `no step of more than a tenth of the view (${worst.toFixed(3)})`);
  // over a long way it rises: at some point it sees farther than at either end
  const g2 = glide({ x: 10, y: 10, zoom: 400 }, { x: 150, y: 90, zoom: 400 }, W);
  assert.ok(Math.min(...Array.from({ length: 21 }, (_, k) => g2.at(k / 20).zoom)) < 400 / 4, 'rose over the way');
  // a zoom alone, and a glide's time
  const z = glide({ x: 5, y: 5, zoom: 10 }, { x: 5, y: 5, zoom: 1000 }, W);
  assert.ok(near(z.at(0.5).zoom, 100, 1e-6) && near(z.at(0.5).x, 5));
  assert.ok(glideSeconds(g.S) > 1.5 && glideSeconds(g.S) <= 4 && glideSeconds(0) === 0.5);
});

test('face to face: a couple of steps before them, from where one came, at eye height, left of a panel on the right', () => {
  const P = { x: 40, y: 40 }, from = { x: 40 + 6 / TILE_M, y: 40 + 8 / TILE_M }; // came up from the south-east
  for (const asp of [16 / 9, 4 / 3]) {
    const s = faceToFace(P, from, 1.55, asp);
    assert.ok(near(m(s, P), 2.2, 1e-9), `2.2 m before them (${m(s, P).toFixed(2)})`);
    // on the line they were approached along
    const cross = (s.x - P.x) * (from.y - P.y) - (s.y - P.y) * (from.x - P.x);
    assert.ok(Math.abs(cross) * TILE_M * TILE_M < 1e-6 && (s.x - P.x) * (from.x - P.x) > 0, 'on the side one came from');
    assert.equal(s.h, 1.62); assert.equal(s.th, 1.55);
    // where they stand across the picture: a third of the half-width left of the middle
    const L = { x: s.tx - s.x, y: s.ty - s.y }, n = Math.hypot(L.x, L.y), f = { x: L.x / n, y: L.y / n }, R = { x: -f.y, y: f.x };
    const v = { x: P.x - s.x, y: P.y - s.y }, across = (v.x * R.x + v.y * R.y) / (v.x * f.x + v.y * f.y);
    const half = Math.tan((30 * Math.PI) / 360) * asp;
    assert.ok(near(across / half, -0.34, 0.01), `left of the middle (${(across / half).toFixed(3)} of the half-width)`);
    // and their face is in the picture: the look falls on it
    const dv = (Math.atan2(1.62 - 1.55, Math.hypot(v.x, v.y) * TILE_M) * 180) / Math.PI;
    assert.ok(dv < 3, `looked at level (${dv.toFixed(1)}° down to the face)`);
  }
  // in the middle when nothing is beside it; and standing on top of them, it still picks a side
  const mid = faceToFace(P, from, 1.55, 16 / 9, 30, 2.2, 0);
  assert.ok(near(mid.tx, P.x) && near(mid.ty, P.y));
  assert.ok(near(m(faceToFace(P, P, 1.5, 1), P), 2.2, 1e-9));
});

test('followed from behind, no wall between: the way back is kept if clear, else turned the least that clears it', () => {
  const p = { x: 50, y: 40 }, wall = (x: number, y: number) => y > 40 + 0.5 / 36 && Math.abs(x - 50) < 6 / 36; // a house to the south, at their back
  assert.equal(clearHeading(p, 0.3, () => false), 0.3);
  const h = clearHeading(p, 0, wall), s = behind(p, h);
  assert.ok(h !== 0 && !wall(s.x, s.y), 'not in the house');
  assert.equal(clearHeading(p, Math.PI / 2, wall), Math.PI / 2, 'one passing along it is followed as ever');
  assert.equal(clearHeading(p, 1, () => true), 1, 'walled in all round: as it was');
});
