// ─── Rivers as the picture draws them ───────────────────────────────────────
// The simulation marks river tiles (a 4-connected path that runs downhill from wet highlands to the sea or
// a lake). The picture turns them into smooth, flowing water:
// - each river is traced downstream, tile by tile, and the paths meet where tributaries join;
// - a river widens with the land it drains (the river tiles upstream of it);
// - the path is smoothed, and meanders a little, without its centre ever leaving its own tiles;
// - its water level only ever falls downstream, so the water never climbs a bump of the picture's own
//   relief: the land is carved down to it. Where the level must fall steeply, the river is a cascade;
//   where it falls more than its length, a waterfall.
// Only the picture uses this; the simulation's rivers are never moved.

import * as THREE from 'three';
import type { World } from '../../sim/world';
import { Biome } from '../../sim/types';

/** A river's half-width through a town, in tiles (1.4 m; its water then reaches about 4.3 m from its middle, the bank rising
 *  from it), so it keeps inside the plan's 12 m channel and the doorsteps beside it stay dry. */
export const TOWN_HW = 0.04;
/** How far a town reaches for its river (tiles from its middle), and how far beyond it the river widens again. */
export const TOWN_REACH = 2.2, TOWN_EASE = 1.2;
/** How far from a town its people wade the rivers (tiles): over its fields, a river is a ford, not a gorge. */
export const FORD_REACH = 4.5;

export interface RiverLine {
  x: Float32Array; y: Float32Array;
  /** Half the water's width, in tiles. */
  hw: Float32Array;
  /** The water level, in tiles above the sea; never rises downstream. */
  level: Float32Array;
  /** How fast the level falls here (tiles of height per tile of length): above about 0.4 a cascade, above 1.5 a fall. */
  steep: Float32Array;
  /** Distance along the river from its source, in tiles. */
  along: Float32Array;
  /** Whether it runs into the sea or a lake (its last point lies in the water). */
  mouth: boolean;
  /** The level of the water it runs into (the sea's 0, or a highland lake's). */
  mouthLevel: number;
}

/** Cells per tile of the river grid (the distance to the nearest river and its level there). */
export const RIVER_RES = 4;

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

interface Path { tiles: number[]; acc: number[]; mouth: number | null }

/** Follows each river downstream from its source. Paths end in the water, at a junction, or where the river stops. */
export function tracePaths(w: World): Path[] {
  const T = w.T, W = T.W;
  const water = (i: number) => T.biome[i] <= Biome.Lake;
  const isR = (i: number) => T.river[i] > 0 && !water(i);
  const down = new Int32Array(T.N).fill(-1);
  const toWater = new Int32Array(T.N).fill(-1);
  const hasUp = new Uint8Array(T.N);
  const rivers: number[] = [];
  for (let i = 0; i < T.N; i++) {
    if (!isR(i)) continue;
    rivers.push(i);
    const x = i % W, y = (i / W) | 0;
    let best = -1, bv = T.height[i] + 1e-6, wat = -1;
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy;
      if (!T.inb(nx, ny)) continue;
      const j = T.idx(nx, ny);
      if (water(j)) { if (wat < 0 || T.height[j] < T.height[wat]) wat = j; continue; }
      if (!isR(j)) continue;
      const v = T.height[j] - 0.02;
      if (v < bv) { bv = v; best = j; }
    }
    // a river that reaches the water ends there, even if a lower river tile is beside it
    if (wat >= 0) toWater[i] = wat; else down[i] = best;
  }
  // break cycles (a flat stretch can point both ways): walk each chain, cutting where it meets itself
  const state = new Uint8Array(T.N);
  for (const s of rivers) {
    const chain: number[] = [];
    let i = s;
    while (i >= 0 && state[i] === 0) { state[i] = 1; chain.push(i); i = down[i]; }
    if (i >= 0 && state[i] === 1) down[chain[chain.length - 1]] = -1; // came back into this chain
    for (const c of chain) state[c] = 2;
  }
  for (const i of rivers) if (down[i] >= 0) hasUp[down[i]] = 1;
  // how much river drains through each tile: one for itself and one for every river tile upstream
  const acc = new Float32Array(T.N);
  const order = rivers.slice().sort((a, b) => T.height[b] - T.height[a]);
  for (const i of order) acc[i] += 1;
  for (const i of order) if (down[i] >= 0) acc[down[i]] += acc[i];
  const sources = rivers.filter((i) => !hasUp[i]);
  // longest first, so a river's main stem is one line and its tributaries end where they join it
  const length = (s: number) => { let n = 0, i = s; while (i >= 0 && n < 4000) { n++; i = down[i]; } return n; };
  sources.sort((a, b) => length(b) - length(a) || a - b);
  const seen = new Uint8Array(T.N);
  const paths: Path[] = [];
  for (const s of sources) {
    const tiles: number[] = [], a: number[] = [];
    let i = s, mouth: number | null = null;
    while (i >= 0) {
      tiles.push(i); a.push(acc[i]);
      if (seen[i]) break; // a junction: the tributary ends on the river it joins
      seen[i] = 1;
      if (toWater[i] >= 0) { mouth = toWater[i]; break; }
      i = down[i];
    }
    if (tiles.length >= 2 || mouth !== null) paths.push({ tiles, acc: a, mouth });
  }
  return paths;
}

/** Chaikin corner cutting: a smooth curve through the points, keeping the ends. */
function chaikin(cols: number[][], rounds: number): number[][] {
  let c = cols;
  for (let r = 0; r < rounds; r++) {
    const n = c[0].length;
    if (n < 3) return c;
    const out = c.map(() => [] as number[]);
    for (let k = 0; k < c.length; k++) out[k].push(c[k][0]);
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < c.length; k++) {
      const a = c[k][i], b = c[k][i + 1];
      out[k].push(a * 0.75 + b * 0.25, a * 0.25 + b * 0.75);
    }
    for (let k = 0; k < c.length; k++) out[k].push(c[k][n - 1]);
    c = out;
  }
  return c;
}

/**
 * Smooth river lines with their widths and falling water levels.
 * `ground(x, y)` is the land's height without rivers; `meander(x, y)` a noise in -1..1.
 */
export function buildRiverLines(w: World, ground: (x: number, y: number) => number, meander: (x: number, y: number) => number, waterLevel: (tile: number) => number = () => 0, calm: (x: number, y: number) => number = () => 0): RiverLine[] {
  const T = w.T, W = T.W;
  const paths = tracePaths(w);
  const tileLevel = new Map<number, number>();
  const lines: RiverLine[] = [];
  for (const p of paths) {
    const px: number[] = [], py: number[] = [], pa: number[] = [];
    for (let k = 0; k < p.tiles.length; k++) { const i = p.tiles[k]; px.push((i % W) + 0.5); py.push(((i / W) | 0) + 0.5); pa.push(p.acc[k]); }
    if (p.mouth !== null) {
      // on into the water, so the river meets the sea or lake instead of stopping at the shore
      const j = p.mouth, last = p.tiles[p.tiles.length - 1];
      const dx = (j % W) - (last % W), dy = ((j / W) | 0) - ((last / W) | 0);
      px.push(px[px.length - 1] + dx * 0.95); py.push(py[py.length - 1] + dy * 0.95); pa.push(pa[pa.length - 1]);
    }
    // meanders: each inner tile centre moves sideways a little (the centre stays in its tile)
    for (let k = 1; k < px.length - 1; k++) {
      const tx = px[k + 1] - px[k - 1], ty = py[k + 1] - py[k - 1];
      const l = Math.hypot(tx, ty) || 1;
      // in a town it keeps to the channel the town is laid out round (townplan.ts: a line of cells through the tile's middle)
      const m = Math.max(-1, Math.min(1, meander(px[k] * 0.28, py[k] * 0.28) * 1.6)) * 0.42 * (1 - calm(px[k], py[k])); // within the tile (its centre is 0.5 from the edge)
      px[k] += (-ty / l) * m; py[k] += (tx / l) * m;
    }
    const [sx, sy, sa] = chaikin([px, py, pa], 3);
    const n = sx.length;
    const x = new Float32Array(sx), y = new Float32Array(sy);
    const hw = new Float32Array(n), level = new Float32Array(n), steep = new Float32Array(n), along = new Float32Array(n);
    const lastLand = p.mouth !== null ? n - 1 - 4 : n; // the points past the shore (Chaikin makes about 4 from the last segment)
    let L = Infinity;
    const wl = p.mouth !== null ? waterLevel(p.mouth) : 0;
    for (let k = 0; k < n; k++) {
      hw[k] = Math.min(0.42, 0.1 + 0.045 * Math.sqrt(sa[k]));
      // through a town, no wider than its channel (one 12 m cell), so its doorsteps and lots stay dry
      const cm = calm(x[k], y[k]);
      if (cm > 0) hw[k] += (Math.min(hw[k], TOWN_HW) - hw[k]) * cm;
      if (k) along[k] = along[k - 1] + Math.hypot(x[k] - x[k - 1], y[k] - y[k - 1]);
      const g = ground(x[k], y[k]) - 0.03;
      L = Math.min(L, g);
      if (k >= lastLand) L = Math.min(L, wl + Math.max(0, L - wl) * 0.5); // easing down to the sea or lake
      // a tributary meets its river at the river's own level
      if (k === n - 1 && p.mouth === null) {
        const ti = Math.floor(y[k]) * W + Math.floor(x[k]);
        const tl = tileLevel.get(ti);
        if (tl !== undefined) L = Math.min(L, tl);
      }
      level[k] = p.mouth !== null ? Math.max(L, wl) : Math.max(L, -0.02);
      if (p.mouth !== null && k === n - 1) level[k] = wl;
    }
    for (let k = 1; k < n; k++) steep[k] = (level[k - 1] - level[k]) / Math.max(1e-3, along[k] - along[k - 1]);
    // easing into the sea is not a fall
    if (p.mouth !== null) for (let k = Math.max(1, lastLand - 1); k < n; k++) steep[k] = Math.min(steep[k], 0.1);
    steep[0] = steep[1] ?? 0;
    for (let k = 0; k < n; k++) {
      const ti = Math.floor(y[k]) * W + Math.floor(x[k]);
      const prev = tileLevel.get(ti);
      if (prev === undefined || level[k] < prev) tileLevel.set(ti, level[k]);
    }
    // a river shows from where its spring's steep start eases: a sheer source would be a chute of white water
    // (the first point from which the next few steps all run gently, within the first third)
    // (it starts past the last fall in its first third: a spring high in the mountains shows from where it
    // has come down into its valley; falls further along are its waterfalls)
    let s0 = 0;
    for (let k = 1; k < Math.floor(n / 3) && k < n - 6; k++) if (steep[k] > 0.7) s0 = k;
    if (s0 > 0) {
      const cut = <T extends Float32Array>(a: T) => a.slice(s0) as T;
      const al = cut(along); const base = al[0];
      for (let k = 0; k < al.length; k++) al[k] -= base;
      lines.push({ x: cut(x), y: cut(y), hw: cut(hw), level: cut(level), steep: cut(steep), along: al, mouth: p.mouth !== null, mouthLevel: wl });
      continue;
    }
    lines.push({ x, y, hw, level, steep, along, mouth: p.mouth !== null, mouthLevel: wl });
  }
  return lines;
}

/**
 * The river grid, RIVER_RES cells per tile: the signed distance from the nearest river's bank (negative in the
 * water), and that river's water level. The land is carved from it, and the terrain shader draws wet banks.
 */
export class RiverGrid {
  readonly GW: number;
  readonly GH: number;
  dist: Float32Array;
  level: Float32Array;
  constructor(W: number, H: number) {
    this.GW = W * RIVER_RES; this.GH = H * RIVER_RES;
    this.dist = new Float32Array(this.GW * this.GH);
    this.level = new Float32Array(this.GW * this.GH);
  }

  fill(lines: RiverLine[]) {
    const R = RIVER_RES, GW = this.GW, GH = this.GH;
    this.dist.fill(9); this.level.fill(0);
    for (const l of lines) {
      for (let k = 0; k < l.x.length - 1; k++) {
        const ax = l.x[k], ay = l.y[k], bx = l.x[k + 1], by = l.y[k + 1];
        const reach = Math.max(l.hw[k], l.hw[k + 1]) + 1.6;
        const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach) * R)), x1 = Math.min(GW - 1, Math.ceil((Math.max(ax, bx) + reach) * R));
        const y0 = Math.max(0, Math.floor((Math.min(ay, by) - reach) * R)), y1 = Math.min(GH - 1, Math.ceil((Math.max(ay, by) + reach) * R));
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1e-6;
        for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
          const px = (gx + 0.5) / R, py = (gy + 0.5) / R;
          const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
          const d = Math.hypot(px - ax - dx * t, py - ay - dy * t);
          const s = d - (l.hw[k] + (l.hw[k + 1] - l.hw[k]) * t);
          const o = gy * GW + gx;
          if (s < this.dist[o]) { this.dist[o] = s; this.level[o] = l.level[k] + (l.level[k + 1] - l.level[k]) * t; }
        }
      }
    }
  }

  /** The signed bank distance and the water level at a point, interpolated. */
  sample(x: number, y: number, out: { s: number; L: number }) {
    const GW = this.GW, GH = this.GH;
    const fx = Math.max(0, Math.min(GW - 1.001, x * RIVER_RES - 0.5)), fy = Math.max(0, Math.min(GH - 1.001, y * RIVER_RES - 0.5));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const o = j * GW + i;
    const D = this.dist, Lv = this.level;
    out.s = (D[o] * (1 - tx) + D[o + 1] * tx) * (1 - ty) + (D[o + GW] * (1 - tx) + D[o + GW + 1] * tx) * ty;
    // the level of the nearest of the four cells (levels of two rivers must not blend at a junction's edge)
    let best = o, bd = D[o];
    for (const c of [o + 1, o + GW, o + GW + 1]) if (D[c] < bd) { bd = D[c]; best = c; }
    out.L = Lv[best];
    return out;
  }
}

/** The rivers' water as one mesh: a ribbon per river, a little wider than its channel so the banks hide its edges. */
export function riverGeometry(lines: RiverLine[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const l of lines) { nv += l.x.length * 2; ni += (l.x.length - 1) * 6; }
  const pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), steep = new Float32Array(nv), fade = new Float32Array(nv);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, f = 0;
  for (const l of lines) {
    const n = l.x.length, base = v;
    const total = l.along[n - 1];
    for (let k = 0; k < n; k++) {
      const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
      let tx = l.x[b] - l.x[a], ty = l.y[b] - l.y[a];
      const len = Math.hypot(tx, ty) || 1; tx /= len; ty /= len;
      const half = l.hw[k] + 0.14;
      const yv = Math.max(l.level[k], l.mouthLevel + 0.025); // just above the sea or lake at the mouth, where it fades out
      // fade in at the source, and out into the sea
      const fd = Math.min(1, l.along[k] / 0.8) * (l.mouth ? Math.min(1, (total - l.along[k]) / 0.9) : 1);
      for (const side of [-1, 1]) {
        pos[v * 3] = l.x[k] + -ty * half * side;
        pos[v * 3 + 1] = yv;
        pos[v * 3 + 2] = l.y[k] + tx * half * side;
        uv[v * 2] = l.along[k];
        uv[v * 2 + 1] = side < 0 ? 0 : 1;
        steep[v] = l.steep[k];
        fade[v] = fd;
        v++;
      }
    }
    for (let k = 0; k < n - 1; k++) {
      const a = base + k * 2;
      idx[f++] = a; idx[f++] = a + 2; idx[f++] = a + 1;
      idx[f++] = a + 1; idx[f++] = a + 2; idx[f++] = a + 3;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aRUV', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aSteep', new THREE.BufferAttribute(steep, 1));
  g.setAttribute('aFade', new THREE.BufferAttribute(fade, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}
