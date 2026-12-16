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
  /** River channels: how strongly each tile is a river (0 or 1). */
  private river: Uint8Array;
  version: number;

  constructor(private w: World) {
    const T = w.T;
    this.W = T.W; this.H = T.H;
    this.h = new Float32Array(T.N);
    this.river = new Uint8Array(T.N);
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
      this.river[i] = !water && T.river[i] ? 1 : 0;
    }
    this.version = this.w.terrainVersion;
  }

  private hAt(x: number, y: number) {
    const xi = x < 0 ? 0 : x >= this.W ? this.W - 1 : x;
    const yi = y < 0 ? 0 : y >= this.H ? this.H - 1 : y;
    return this.h[yi * this.W + xi];
  }
  private rAt(x: number, y: number) {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return 0;
    return this.river[y * this.W + x];
  }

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

  /** How much river runs at a point (0 to 1), a soft band along the river tiles. */
  riverAt(x: number, y: number): number {
    const u = x - 0.5, v = y - 0.5;
    const x0 = Math.floor(u), y0 = Math.floor(v);
    const tx = u - x0, ty = v - y0;
    const a = this.rAt(x0, y0), b = this.rAt(x0 + 1, y0), c = this.rAt(x0, y0 + 1), d = this.rAt(x0 + 1, y0 + 1);
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  /** Whether the four tiles around a point are all land (inland, the spline must not dip under the sea). */
  private inland(x: number, y: number) {
    const u = Math.floor(x - 0.5), v = Math.floor(y - 0.5);
    return this.hAt(u, v) > 0 && this.hAt(u + 1, v) > 0 && this.hAt(u, v + 1) > 0 && this.hAt(u + 1, v + 1) > 0;
  }

  /** The elevation of the ground at a point, in tiles above the sea (negative under water). */
  at(x: number, y: number): number {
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
    // rivers cut a shallow channel
    // rivers meander a little within their own tiles (a picture of the simulation's river, never moved off it)
    const r = this.riverAt(x + this.noise.fbm(x * 0.35 + 11, y * 0.35, 2) * 0.7, y + this.noise.fbm(x * 0.35, y * 0.35 - 9, 2) * 0.7);
    if (r > 0) e -= r * Math.min(0.32, e * 0.6 + 0.04);
    return Math.max(e, 0.06);
  }
}
