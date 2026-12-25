// ─── The shape of the land, in three dimensions ─────────────────────────────
// The simulation keeps one height per tile (below 0 is water). The renderer turns that grid into a
// continuous surface:
// - a cubic B-spline over the tile centres makes slopes and coastlines smooth curves that cut the
//   tiles' corners (it never overshoots, so no land dips under the sea between land tiles);
// - a little noise near the shore makes the coastline irregular, as coasts are;
// - a curve lifts the highlands into real mountains;
// - detail noise, its own and seeded apart from the simulation's, adds ridges and folds.
// Only the picture uses this. The simulation's heights are never changed.
// Units: x and z are tiles, y is elevation in tiles.

import type { World } from '../../sim/world';
import { Noise2D } from '../../core/noise';
import { Biome } from '../../sim/types';
import { FORD_REACH, TOWN_EASE, TOWN_REACH, buildRiverLines, RiverGrid, type RiverLine } from './rivers';

/** The highest the land rises above the sea, in tiles (a peak at the top of the height range). */
export const PEAK = 7.5;
/** How deep the deepest sea floor lies, in tiles. */
export const ABYSS = 2.8;

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Elevation {
  readonly W: number;
  readonly H: number;
  /** The simulation's heights, nudged so that every land tile's centre stands above the sea and every water tile's below it. */
  private h: Float32Array;
  private noise: Noise2D;
  /** The rivers as the picture draws them, and the grid the land is carved from (see rivers.ts). */
  rivers: RiverLine[] = [];
  riverGrid: RiverGrid;
  private rs = { s: 9, L: 0 };
  /** Tiles within a town's reach of its fields, where its rivers are fords (shallow beds). */
  private ford = new Uint8Array(0);
  /**
   * Highland lakes: each lake tile's water level (NaN for none; such lakes lie at the sea's level). A lake in
   * the hills holds its water just below the lowest land around it, in a basin carved for it.
   */
  lakeLevel: Float32Array;
  lakes: { level: number; x0: number; y0: number; x1: number; y1: number; tiles: number[] }[] = [];
  version: number;

  constructor(private w: World) {
    const T = w.T;
    this.W = T.W; this.H = T.H;
    this.h = new Float32Array(T.N);
    this.riverGrid = new RiverGrid(T.W, T.H);
    this.lakeLevel = new Float32Array(T.N);
    this.noise = new Noise2D((w.settings.seed ^ 0x5eed) + 1234);
    this.version = -1;
    this.refresh();
  }

  /** Re-reads the heights after the land was changed (a god power raised a mountain or sank a coast). */
  refresh() {
    const T = this.w.T;
    for (let i = 0; i < T.N; i++) {
      const b = T.biome[i];
      const water = b <= Biome.Lake;
      const h = T.height[i];
      // the coast follows the tiles: land stands far enough above the sea, and water below it, that even a
      // one-tile island or inlet survives the smoothing
      this.h[i] = water ? Math.min(h, -0.12) : Math.max(h, 0.2);
    }
    this.findLakes();
    // the towns standing when the land is built: through them a river keeps to the channel their plan leaves it
    const towns = this.w.settlements.filter((s) => s.abandoned === undefined).map((s) => [Math.floor(s.x) + 0.5, Math.floor(s.y) + 0.5]);
    this.ford = new Uint8Array(this.W * this.H);
    for (const [tx, ty] of towns) for (let y = Math.floor(ty - FORD_REACH); y <= ty + FORD_REACH; y++) for (let x = Math.floor(tx - FORD_REACH); x <= tx + FORD_REACH; x++) if (x >= 0 && y >= 0 && x < this.W && y < this.H && Math.hypot(x + 0.5 - tx, y + 0.5 - ty) <= FORD_REACH) this.ford[y * this.W + x] = 1;
    const calm = (x: number, y: number) => { let c = 0; for (const [tx, ty] of towns) { const d = Math.hypot(x - tx, y - ty); if (d < TOWN_REACH + TOWN_EASE) c = Math.max(c, Math.min(1, (TOWN_REACH + TOWN_EASE - d) / TOWN_EASE)); } return c; };
    this.rivers = buildRiverLines(this.w, (x, y) => this.baseAt(x, y), (x, y) => this.noise.fbm(x + 11, y - 5, 2),
      (i) => (Number.isNaN(this.lakeLevel[i]) ? 0 : this.lakeLevel[i]), calm);
    this.riverGrid.fill(this.rivers);
    this.version = this.w.terrainVersion;
  }

  /** Finds the lakes above the sea and gives each its level (see lakeLevel). */
  private findLakes() {
    const T = this.w.T, W = T.W;
    this.lakeLevel.fill(NaN);
    this.lakes = [];
    const seen = new Uint8Array(T.N);
    const comps: { tiles: number[]; shore: number[] }[] = [];
    for (let s = 0; s < T.N; s++) {
      if (seen[s] || T.biome[s] !== Biome.Lake) continue;
      const tiles: number[] = [], shore = new Set<number>();
      let sea = false;
      const q = [s]; seen[s] = 1;
      while (q.length) {
        const i = q.pop()!;
        tiles.push(i);
        const x = i % W, y = (i / W) | 0;
        // lake tiles touching even at a corner are one lake (one level: two basins at different levels
        // side by side would show each other's shore)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (!T.inb(nx, ny)) { sea = true; continue; }
          const j = ny * W + nx;
          const b = T.biome[j];
          if (b === Biome.Lake) { if (!seen[j]) { seen[j] = 1; q.push(j); } continue; }
          if (dx && dy) continue; // the shore and the sea count only side by side
          else if (b < Biome.Lake) sea = true; // it opens onto the sea: it lies at the sea's level
          else shore.add(j);
        }
      }
      const hn = Math.min(...[...shore].map((j) => this.h[j]));
      if (sea || !shore.size || hn < 0.28) continue; // a lake by the shore lies at the sea's level
      // the land runs on over the lake (its basin is carved in at()), so the spline stays a highland
      for (const t of tiles) this.h[t] = hn;
      comps.push({ tiles, shore: [...shore] });
    }
    for (const c of comps) {
      // (as the Float32Array holds it, so a level compares equal to its tiles')
      const level = Math.fround(Math.max(0.05, Math.min(...c.shore.map((j) => this.baseAt((j % W) + 0.5, ((j / W) | 0) + 0.5))) - 0.06));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const t of c.tiles) {
        this.lakeLevel[t] = level;
        const x = t % W, y = (t / W) | 0;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
      }
      this.lakes.push({ level, x0, y0, x1, y1, tiles: c.tiles });
    }
  }

  /**
   * The ground cut down into the highland lakes' basins: each lake deepens with how far into it a point lies
   * (by its own tiles only, so two lakes side by side keep their own levels).
   */
  /** How far into the highland lake of this level a point lies: 0 outside, 1 at its tiles' centres. */
  lakeShare(x: number, y: number, level: number) {
    const u = x - 0.5, v = y - 0.5;
    const x0 = Math.floor(u), y0 = Math.floor(v), tx = u - x0, ty = v - y0;
    let s = 0;
    for (let k = 0; k < 4; k++) {
      const xx = x0 + (k & 1), yy = y0 + (k >> 1);
      if (xx < 0 || yy < 0 || xx >= this.W || yy >= this.H || this.lakeLevel[yy * this.W + xx] !== level) continue;
      s += (k & 1 ? tx : 1 - tx) * (k >> 1 ? ty : 1 - ty);
    }
    return s;
  }

  private lakeCut(x: number, y: number, e: number) {
    const u = x - 0.5, v = y - 0.5;
    const x0 = Math.floor(u), y0 = Math.floor(v), tx = u - x0, ty = v - y0;
    const lv = [NaN, NaN, NaN, NaN], wt = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty];
    let any = false;
    for (let k = 0; k < 4; k++) {
      const xx = x0 + (k & 1), yy = y0 + (k >> 1);
      if (xx < 0 || yy < 0 || xx >= this.W || yy >= this.H) continue;
      lv[k] = this.lakeLevel[yy * this.W + xx];
      if (!Number.isNaN(lv[k])) any = true;
    }
    if (!any) return e;
    for (let k = 0; k < 4; k++) {
      if (Number.isNaN(lv[k])) continue;
      let s = 0;
      for (let j = 0; j < 4; j++) if (lv[j] === lv[k]) s += wt[j];
      e = Math.min(e, lv[k] + 0.3 - 0.95 * s);
    }
    return e;
  }

  private hAt(x: number, y: number) {
    const xi = x < 0 ? 0 : x >= this.W ? this.W - 1 : x;
    const yi = y < 0 ? 0 : y >= this.H ? this.H - 1 : y;
    return this.h[yi * this.W + xi];
  }

  private idxAt(x: number, y: number) { return Math.max(0, Math.min(this.H - 1, Math.floor(y))) * this.W + Math.max(0, Math.min(this.W - 1, Math.floor(x))); }

  /** The simulation's height at a point, smoothed between tile centres (a uniform cubic B-spline). */
  heightAt(x: number, y: number): number {
    const u = x - 0.5, v = y - 0.5;
    const x1 = Math.floor(u), y1 = Math.floor(v);
    const tx = u - x1, ty = v - y1;
    const bs = (p0: number, p1: number, p2: number, p3: number, t: number) => {
      const t2 = t * t, t3 = t2 * t, it = 1 - t;
      return (it * it * it * p0 + (3 * t3 - 6 * t2 + 4) * p1 + (-3 * t3 + 3 * t2 + 3 * t + 1) * p2 + t3 * p3) / 6;
    };
    const row = (yy: number) => bs(this.hAt(x1 - 1, yy), this.hAt(x1, yy), this.hAt(x1 + 1, yy), this.hAt(x1 + 2, yy), tx);
    return bs(row(y1 - 1), row(y1), row(y1 + 1), row(y1 + 2), ty);
  }

  /** Whether the four tiles around a point are all land (inland, the spline must not dip under the sea). */
  private inland(x: number, y: number) {
    const u = Math.floor(x - 0.5), v = Math.floor(y - 0.5);
    return this.hAt(u, v) > 0 && this.hAt(u + 1, v) > 0 && this.hAt(u, v + 1) > 0 && this.hAt(u + 1, v + 1) > 0;
  }

  /** The elevation of the ground at a point, in tiles above the sea (negative under water), rivers carved. */
  at(x: number, y: number): number {
    let e = this.baseAt(x, y);
    // a highland lake's basin: its shore about where its tiles meet the land, deepening to the middle
    e = this.lakeCut(x, y, e);
    const r = this.riverGrid.sample(x, y, this.rs);
    if (r.s > 1.5) return e;
    // the river's bed lies under its water level, and its banks rise from it, ever steeper away from the
    // water; the land is never raised
    // (through a town the stream is a ford, knee-deep at most: people cross it on their way to their fields)
    const dip = this.ford[this.idxAt(x, y)] ? 0.012 : 0.05;
    const bed = r.s < 0 ? r.L - dip - dip * Math.min(1, -r.s / 0.15) : r.L - dip + r.s * 0.5 + r.s * r.s * 1.6;
    // never below the sea: the river's mouth must not open an inlet the sea floods
    const cut = Math.min(e, Math.max(bed, 0.005));
    // the carve fades out before the grid's reach ends, so the land never steps up in a wall
    return cut + (e - cut) * smooth(1.0, 1.5, r.s);
  }

  /** The ground without the rivers' channels. */
  baseAt(x: number, y: number): number {
    let h = this.heightAt(x, y);
    // an irregular coastline: noise where the land meets the sea (small enough never to drown a tile)
    const nearShore = 1 - smooth(0, 0.16, Math.abs(h));
    if (nearShore > 0) h += nearShore * 0.045 * this.noise.fbm(x * 0.55 + 7, y * 0.55 - 3, 3);
    // inland, the land never meets the sea
    if (h < 0.03 && this.inland(x, y)) h = 0.03;
    if (h < 0) {
      // the sea floor shelves down from the shore, with a gentle rolling bed
      return h * ABYSS * (1 + 0.15 * this.noise.fbm(x * 0.08, y * 0.08, 2));
    }
    // lowlands stay low; the highlands rise steeply into ranges
    const hill = smooth(0.32, 0.7, h);
    const mount = smooth(0.5, 1.05, h);
    let e = h * 1.1 + Math.pow(mount, 1.5) * (PEAK - 1.1);
    // ridges and folds: ridged noise in the mountains, a gentle roll in the hills, nearly nothing on the shore
    const coast = smooth(0.0, 0.14, h);
    const ridge = this.noise.ridged(x * 0.1, y * 0.1, 5);
    const roll = this.noise.fbm(x * 0.12 + 31, y * 0.12 - 17, 3);
    e += mount * (ridge - 0.35) * 5.2 + hill * roll * 0.55 + coast * roll * 0.12;
    return Math.max(e, 0.06);
  }
}
