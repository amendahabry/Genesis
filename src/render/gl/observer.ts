// ─── The observer's camera: where it stands and where it looks, as plain geometry ────────────────────────────────
// The 3D map's camera is a point on the ground, a scale and a heading (glRenderer.ts updateCamera). Down among the
// houses it comes to the street: past the old closest view (STREET_ZOOM) it lowers itself to a person's height and
// looks along the street rather than down on it. A shot (third person behind someone, through someone's eyes, a talk
// watched from beside it) puts the camera in place of that. Nothing here reads or writes the world.
//
// Units: tiles on the ground (x east, y south, as the world's), heights in metres above the ground. A tile is 36 m.

export const TILE_M = 36;
/** The old closest view (a house some 200 px wide): from here in, the camera comes down to the street. */
export const STREET_ZOOM = 1600;
/** The closest view: standing in the street, a few steps from what one looks at. */
export const EYE_ZOOM = 7000;

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** How far the view has come down into the street: 0 above it (the map as it was), 1 at a person's height. */
export const streetness = (zoom: number) => smooth(Math.log(STREET_ZOOM), Math.log(EYE_ZOOM), Math.log(Math.max(zoom, 1e-3)));

/** The way one looks on the ground for a heading: 0 north (−y, the map's up), π/2 east (+x). */
export const forward = (heading: number) => ({ x: Math.sin(heading), y: -Math.cos(heading) });
/** The heading of one facing a figure's angle `a` (figures face (cos a, −sin a); see life.ts). */
export const headingOfFace = (a: number) => wrap(Math.PI / 2 - a);
/** An angle brought into (−π, π]. */
export const wrap = (a: number) => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
/** Turns `h` a part `k` of the way to `to`, the short way round. */
export const turnToward = (h: number, to: number, k: number) => wrap(h + wrap(to - h) * k);

/** A screen drag (pixels right, down) as a move on the ground for a heading: what was under the pointer follows it. */
export function dragOnGround(dx: number, dy: number, heading: number, zoom: number) {
  const f = forward(heading), r = { x: -f.y, y: f.x }; // right of the way one looks
  return { x: -(dx * r.x - dy * f.x) / zoom, y: -(dx * r.y - dy * f.y) / zoom };
}

/** Where the camera stands and what it looks at: ground positions in tiles, heights in metres above the ground there. */
export interface Shot { x: number; y: number; h: number; tx: number; ty: number; th: number }

/**
 * Third person: some steps behind someone and a little above their head, looking past them the way they go. With a
 * field of view 30° high, from 5.5 m back and 2 m up the look falls about 10° (to knee height 3 m ahead of them):
 * they stand in the lower middle of the picture, head (3° down) to feet (20° down) in it, and the way ahead above.
 */
export function behind(p: { x: number; y: number }, heading: number, back = 5.5, up = 2.0): Shot {
  const f = forward(heading), b = back / TILE_M, a = 3 / TILE_M;
  return { x: p.x - f.x * b, y: p.y - f.y * b, h: up, tx: p.x + f.x * a, ty: p.y + f.y * a, th: 0.5 };
}

/**
 * The heading to follow someone at so that no wall stands between: `heading` itself if the way back from them is clear,
 * else the nearest turned from it that is (someone on their doorstep has the house at their back). `blocked` says
 * whether a point on the ground is built on; the first 0.6 m, where they stand, is not asked about.
 */
export function clearHeading(p: { x: number; y: number }, heading: number, blocked: (x: number, y: number) => boolean, back = 5.5): number {
  for (const off of [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 1.9, -1.9, 2.5, -2.5, Math.PI]) {
    const f = forward(heading + off);
    let clear = true;
    for (let d = 0.6; d <= back + 0.5 && clear; d += 0.35) clear = !blocked(p.x - (f.x * d) / TILE_M, p.y - (f.y * d) / TILE_M);
    if (clear) return off ? wrap(heading + off) : heading;
  }
  return heading;
}

/** First person: from someone's eyes, the way they face; `pitch` (radians, down negative) tips the look. */
export function eyes(p: { x: number; y: number }, heading: number, eyeH: number, pitch = -0.08): Shot {
  const f = forward(heading), fwd = 0.14 / TILE_M, ahead = 10 / TILE_M; // from just before the face, so the head is not in the way
  return { x: p.x + f.x * fwd, y: p.y + f.y * fwd, h: eyeH, tx: p.x + f.x * ahead, ty: p.y + f.y * ahead, th: eyeH + Math.tan(pitch) * 10 };
}

/**
 * Watching a talk from beside it: the camera stands off the line between those talking, on the side `from` is on
 * (where the camera was), far enough for all of them to be in the picture (a vertical field of view `fov` degrees on a
 * screen `aspect` wide), whole, from a person's height, looking at their middle. `drift` turns it slowly about them (radians).
 */
export function watchTalk(people: { x: number; y: number }[], from: { x: number; y: number }, aspect: number, fov = 30, drift = 0): Shot | null {
  if (!people.length) return null;
  const mx = people.reduce((s, p) => s + p.x, 0) / people.length, my = people.reduce((s, p) => s + p.y, 0) / people.length;
  const spread = Math.max(...people.map((p) => Math.hypot(p.x - mx, p.y - my))) * TILE_M; // metres from the middle
  // across the line between the first two (for a ring, any side will do): of the two sides, the one nearer the camera
  let nx = from.x - mx, ny = from.y - my;
  if (people.length >= 2) {
    const lx = people[1].x - people[0].x, ly = people[1].y - people[0].y, l = Math.hypot(lx, ly);
    if (l > 1e-6) { const px = -ly / l, py = lx / l, s = px * nx + py * ny >= 0 ? 1 : -1; nx = px * s; ny = py * s; }
  }
  let n = Math.hypot(nx, ny);
  if (n < 1e-9) { nx = 0; ny = 1; n = 1; }
  const a = Math.atan2(ny / n, nx / n) + drift;
  const halfW = Math.atan(Math.tan((fov * Math.PI) / 360) * aspect); // half the horizontal field of view
  // at least 4.5 m: from a person's height, there someone standing is in the picture from head (level) to feet (21° down)
  const d = Math.max(4.5, (spread + 0.8) / Math.tan(halfW) * 1.15) / TILE_M;
  return { x: mx + Math.cos(a) * d, y: my + Math.sin(a) * d, h: 1.7, tx: mx, ty: my, th: 0.85 };
}

/**
 * Face to face with someone met in the street: the camera stands `d` metres before them, on the side it came from,
 * at a person's eye height, looking at their face (`faceH` metres up). From 2.2 m with a field of view 30° high, they
 * fill the picture from the hips up. `off` moves them that part of the half-width to the left of the middle, so a
 * panel on the right of the screen leaves them in view (0: in the middle).
 */
export function faceToFace(p: { x: number; y: number }, from: { x: number; y: number }, faceH: number, aspect: number, fov = 30, d = 2.2, off = 0.34, eyeH = 1.62): Shot {
  let nx = from.x - p.x, ny = from.y - p.y, n = Math.hypot(nx, ny);
  if (n < 1e-9) { nx = 0; ny = 1; n = 1; }
  nx /= n; ny /= n;
  // the look runs from the camera to them, (−nx, −ny); to its right on the ground is (ny, −nx) (see dragOnGround)
  const shift = d * Math.tan((fov * Math.PI) / 360) * aspect * off / TILE_M, D = d / TILE_M;
  return { x: p.x + nx * D, y: p.y + ny * D, h: eyeH, tx: p.x + ny * shift, ty: p.y - nx * shift, th: faceH };
}

/** A view of the map: the ground point at the screen's middle and the scale (pixels a tile). */
export interface View { x: number; y: number; zoom: number }

/**
 * A glide from one view to another that rises over a long way and comes down at the end, rather than sliding across
 * the land close up (van Wijk and Nuij, "Smooth and efficient zooming and panning", 2003; ρ = 1.4). The view's width
 * on the ground is `screenW / zoom`. Returns its length `S` (to set its time) and the view a part `u` (0 to 1) of
 * the way along.
 */
export function glide(a: View, b: View, screenW: number) {
  const rho = 1.4, r2 = rho * rho, r4 = r2 * r2;
  const w0 = screenW / a.zoom, w1 = screenW / b.zoom;
  const dx = b.x - a.x, dy = b.y - a.y, u1 = Math.hypot(dx, dy);
  if (u1 < 1e-6 * Math.max(w0, w1)) {
    // no way to go: the zoom alone
    const S = Math.abs(Math.log(w1 / w0)) / rho;
    return { S, at: (u: number): View => ({ x: a.x + dx * u, y: a.y + dy * u, zoom: a.zoom * Math.pow(b.zoom / a.zoom, u) }) };
  }
  const b0 = (w1 * w1 - w0 * w0 + r4 * u1 * u1) / (2 * w0 * r2 * u1), b1 = (w1 * w1 - w0 * w0 - r4 * u1 * u1) / (2 * w1 * r2 * u1);
  const r0 = Math.log(-b0 + Math.sqrt(b0 * b0 + 1)), rr1 = Math.log(-b1 + Math.sqrt(b1 * b1 + 1));
  const S = (rr1 - r0) / rho;
  const at = (u: number): View => {
    if (u >= 1) return { ...b };
    const s = u * S, c0 = Math.cosh(r0);
    const along = (w0 / r2) * c0 * Math.tanh(rho * s + r0) - (w0 / r2) * Math.sinh(r0);
    const w = (w0 * c0) / Math.cosh(rho * s + r0);
    return { x: a.x + (dx / u1) * along, y: a.y + (dy / u1) * along, zoom: screenW / w };
  };
  return { S, at };
}

/** The time a glide takes: its length, eased, within a half second and four. */
export const glideSeconds = (S: number) => Math.max(0.5, Math.min(4, 0.35 + S * 0.5));
/** An ease for a glide: slow to start, slow to arrive. */
export const ease = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
