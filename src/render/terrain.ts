import type { World } from '../sim/world';
import { Biome, isWater } from '../sim/types';

// Paints the world into an offscreen canvas at S pixels per tile (8 for the Canvas renderer's map; the WebGL
// renderer draws its own land and keeps this only for the minimap, at 2). Every tile is
// painted deterministically (hash-based detail) so incremental repaints never
// flicker. Dynamic features (forest density, fields, roads, ruins) are part of
// a per-tile signature; tiles whose signature changes get repainted.

export const S = 8;
const TILE_PX = S;

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export const BIOME_RGB: RGB[] = [
  hex('#0d2540'), hex('#1a4670'), hex('#2a6893'), hex('#d9c98f'), hex('#d8bd7c'), hex('#b4ac5c'), hex('#79a84c'), hex('#5f9445'),
  hex('#4f8a3f'), hex('#5f7f5a'), hex('#a3ab92'), hex('#d9dfe6'), hex('#8f9a5e'), hex('#8c8279'), hex('#5c6e4c'),
];
const TREE: Record<number, RGB> = {
  [Biome.Forest]: hex('#2f5f2a'), [Biome.Rainforest]: hex('#1f5426'), [Biome.Taiga]: hex('#2c4a35'), [Biome.Swamp]: hex('#3a4f32'),
  [Biome.Savanna]: hex('#5d6a2f'), [Biome.Grassland]: hex('#3d6b2c'), [Biome.Hills]: hex('#4b6634'),
};
const FIELD_A = hex('#c9b45a'), FIELD_B = hex('#9fae4e'), ROAD = hex('#a8875a'), RIVER = hex('#3f86c0'), RUIN = hex('#6d655d');

function h32(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class TerrainPainter {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  sig: Int32Array;
  scan = 0;
  coastDist: Float32Array = new Float32Array(0);
  distVersion = -1;
  constructor(public w: World, readonly S = TILE_PX) {
    const T = w.T;
    this.canvas = document.createElement('canvas');
    this.canvas.width = T.W * this.S;
    this.canvas.height = T.H * this.S;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(T.W * this.S, T.H * this.S);
    this.sig = new Int32Array(T.N).fill(-1);
    this.paintAll();
  }

  signature(i: number): number {
    const T = this.w.T;
    return (T.biome[i] | ((Math.min(7, (T.wood[i] * 7) | 0)) << 4) | ((Math.min(3, (T.cult[i] * 4) | 0)) << 7) | ((T.road[i] > 0.75 ? 3 : T.road[i] > 0.5 ? 2 : T.road[i] > 0.3 ? 1 : 0) << 9) | (T.ruin[i] << 11) | (T.river[i] << 12)) + this.w.terrainVersion * 8192;
  }

  /** Distance (in tiles) from each water tile to the nearest land; smooth ocean shading. */
  computeCoastDist() {
    const T = this.w.T;
    const d = new Float32Array(T.N).fill(1e9);
    const q: number[] = [];
    for (let i = 0; i < T.N; i++) if (T.land(i)) { d[i] = 0; q.push(i); }
    for (let k = 0; k < q.length; k++) {
      const i = q[k];
      const x = i % T.W, y = (i / T.W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (!T.inb(nx, ny)) continue;
        const j = ny * T.W + nx;
        const nd = d[i] + (dx && dy ? 1.414 : 1);
        if (nd < d[j]) { d[j] = nd; q.push(j); }
      }
    }
    this.coastDist = d;
    this.distVersion = this.w.terrainVersion;
  }

  private distAt(px: number, py: number): number {
    const S = this.S;
    const T = this.w.T;
    const fx = px / S - 0.5, fy = py / S - 0.5;
    const x0 = Math.max(0, Math.min(T.W - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(T.H - 1, Math.floor(fy)));
    const x1 = Math.min(T.W - 1, x0 + 1), y1 = Math.min(T.H - 1, y0 + 1);
    const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
    const D = this.coastDist;
    const a = D[y0 * T.W + x0], b = D[y0 * T.W + x1], c = D[y1 * T.W + x0], d = D[y1 * T.W + x1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  paintAll() {
    const T = this.w.T;
    for (let i = 0; i < T.N; i++) this.paintTile(i);
    this.ctx.putImageData(this.img, 0, 0);
    this.version = (this.version ?? 0) + 1;
  }

  /** Incrementally repaint changed tiles; call once per frame. */
  // ─── mip levels: sampling a large canvas down every frame is the costliest part of
  // drawing a big world from afar, so smaller copies are kept and refreshed lazily ──
  private version = 0;
  private levels: { c: HTMLCanvasElement; div: number; version: number; at: number }[] = [];

  /** The terrain image best suited to drawing at `pxPerTile` screen pixels per tile. */
  canvasFor(pxPerTile: number, now = performance.now()): HTMLCanvasElement {
    const S = this.S;
    const div = pxPerTile >= S * 0.7 ? 1 : pxPerTile >= S * 0.35 ? 2 : 4;
    if (div === 1) return this.canvas;
    let L = this.levels.find((l) => l.div === div);
    if (!L) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(this.canvas.width / div)); c.height = Math.max(1, Math.round(this.canvas.height / div));
      L = { c, div, version: -1, at: -Infinity };
      this.levels.push(L);
    }
    // refresh from the full image when it changed, at most ~4 times a second
    if (L.version !== this.version && (now - L.at > 250 || L.version < 0)) {
      const g = L.c.getContext('2d')!;
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(this.canvas, 0, 0, L.c.width, L.c.height);
      L.version = this.version; L.at = now;
    }
    return L.c;
  }

  /** Tiles waiting to be repainted (carried over when a frame's paint budget runs out). */
  private pending = new Set<number>();

  update(budget = 2500, maxPaint = 320) {
    const S = this.S;
    const T = this.w.T;
    for (const i of this.w.dirtyTiles) this.pending.add(i);
    this.w.dirtyTiles.clear();
    for (let k = 0; k < budget; k++) {
      const i = this.scan;
      this.scan = (this.scan + 1) % T.N;
      if (this.signature(i) !== this.sig[i]) this.pending.add(i);
    }
    if (!this.pending.size) return false;
    this.version++;
    // repaint a bounded number per frame so a burst of changes never stalls rendering
    const dirty: number[] = [];
    for (const i of this.pending) { dirty.push(i); if (dirty.length >= maxPaint) break; }
    for (const i of dirty) this.pending.delete(i);
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (const i of dirty) {
      this.paintTile(i);
      const x = i % T.W, y = (i / T.W) | 0;
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
    }
    // one upload of the bounding box when the tiles are clustered, else one per tile
    const boxTiles = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (dirty.length > 24 && boxTiles < dirty.length * 6) this.ctx.putImageData(this.img, 0, 0, x0 * S, y0 * S, (x1 - x0 + 1) * S, (y1 - y0 + 1) * S);
    else for (const i of dirty) this.ctx.putImageData(this.img, 0, 0, (i % T.W) * S, ((i / T.W) | 0) * S, S, S);
    return true;
  }

  private hAt(x: number, y: number): number {
    const T = this.w.T;
    const xi = Math.max(0, Math.min(T.W - 1, x)), yi = Math.max(0, Math.min(T.H - 1, y));
    return T.height[yi * T.W + xi];
  }

  /** Bilinear height at pixel resolution for smooth relief shading. */
  private hInterp(px: number, py: number): number {
    const S = this.S;
    const fx = px / S - 0.5, fy = py / S - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const a = this.hAt(x0, y0), b = this.hAt(x0 + 1, y0), c = this.hAt(x0, y0 + 1), d = this.hAt(x0 + 1, y0 + 1);
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  paintTile(i: number) {
    const S = this.S;
    const w = this.w, T = w.T;
    if (this.distVersion !== w.terrainVersion) this.computeCoastDist();
    this.sig[i] = this.signature(i);
    const tx = i % T.W, ty = (i / T.W) | 0;
    const W = T.W * S;
    const data = this.img.data;
    const b = T.biome[i];
    const water = isWater(b);
    const base = BIOME_RGB[b];
    const woodN = T.woodMax[i] > 0 ? T.wood[i] : 0;
    const cult = T.cult[i];
    const road = T.road[i];
    const river = T.river[i] && !water;
    // neighbour info for rivers/roads/coast
    const nb = (dx: number, dy: number) => {
      const x = tx + dx, y = ty + dy;
      return T.inb(x, y) ? y * T.W + x : -1;
    };
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const riverLinks: number[][] = [], roadLinks: number[][] = [];
    for (const [dx, dy] of dirs) {
      const j = nb(dx, dy);
      if (j < 0) continue;
      if (river && (T.river[j] || isWater(T.biome[j]))) riverLinks.push([dx, dy]);
      if (road > 0.3 && !water && T.road[j] > 0.3 && T.land(j)) roadLinks.push([dx, dy]);
    }
    let coast = false;
    if (water) for (const [dx, dy] of dirs) { const j = nb(dx, dy); if (j >= 0 && T.land(j)) coast = true; }

    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        const gx = tx * S + px, gy = ty * S + py;
        const n = h32(gx, gy);
        let r: number, g: number, bl: number;
        if (water) {
          const h = this.hInterp(gx, gy);
          const dist = this.distAt(gx, gy);
          const depth = b === Biome.Lake ? Math.min(0.4, dist / 6) : Math.min(1, Math.pow(Math.max(0, dist - 0.4) / 9, 0.7));
          const shallow: RGB = b === Biome.Lake ? [52, 125, 170] : [44, 110, 160];
          const deep: RGB = [10, 32, 60];
          r = shallow[0] + (deep[0] - shallow[0]) * depth;
          g = shallow[1] + (deep[1] - shallow[1]) * depth;
          bl = shallow[2] + (deep[2] - shallow[2]) * depth;
          const wave = Math.sin(gx * 0.7 + gy * 0.35) * Math.sin(gy * 0.9) * 4;
          r += wave; g += wave; bl += wave * 1.5;
          if (dist < 1.1) { const k = (1.1 - dist) * 30; r += k; g += k * 1.1; bl += k * 0.8; }
          void h; void coast;
        } else {
          // relief: light from the north-west
          const hc = this.hInterp(gx, gy);
          const hx = this.hInterp(gx + 1, gy) - this.hInterp(gx - 1, gy);
          const hy = this.hInterp(gx, gy + 1) - this.hInterp(gx, gy - 1);
          const shade = 1 - (hx + hy) * 9;
          const lift = 1 + Math.max(0, hc) * 0.12;
          r = base[0]; g = base[1]; bl = base[2];
          if (b === Biome.Mountains || b === Biome.Snow) {
            const snow = Math.max(0, Math.min(1, (hc - 0.72) * 6));
            r += (222 - r) * snow; g += (228 - g) * snow; bl += (236 - bl) * snow;
          }
          const j = 1 + (n - 0.5) * 0.09;
          r *= shade * lift * j; g *= shade * lift * j; bl *= shade * lift * j;
          // cultivated fields: striped plots
          if (cult > 0.25) {
            const plot = h32((gx / 4) | 0, (gy / 4) | 0) > 0.5;
            const stripe = ((gy + (plot ? 0 : gx)) % 3) === 0;
            const f = plot ? FIELD_A : FIELD_B;
            const k = Math.min(0.85, (cult - 0.2) * 1.2) * (stripe ? 0.75 : 1);
            r += (f[0] * shade - r) * k; g += (f[1] * shade - g) * k; bl += (f[2] * shade - bl) * k;
          }
        }
        const o = (gy * W + gx) * 4;
        data[o] = r; data[o + 1] = g; data[o + 2] = bl; data[o + 3] = 255;
      }
    }
    if (water) return;
    const put = (px: number, py: number, c: RGB, a = 1) => {
      if (px < 0 || py < 0 || px >= S || py >= S) return;
      const o = ((ty * S + py) * W + tx * S + px) * 4;
      data[o] += (c[0] - data[o]) * a; data[o + 1] += (c[1] - data[o + 1]) * a; data[o + 2] += (c[2] - data[o + 2]) * a;
    };
    // trees
    const tree = TREE[b];
    if (tree && woodN > 0.08 && cult < 0.5) {
      const count = Math.round(woodN * 7);
      for (let k = 0; k < count; k++) {
        const px = 1 + Math.floor(h32(i, k * 7 + 1) * (S - 2)), py = 1 + Math.floor(h32(i, k * 7 + 2) * (S - 2));
        const dark: RGB = [tree[0] * 0.7, tree[1] * 0.7, tree[2] * 0.7];
        put(px, py, tree); put(px - 1, py, tree, 0.8); put(px + 1, py, dark, 0.8); put(px, py - 1, [tree[0] * 1.25, tree[1] * 1.25, tree[2] * 1.15], 0.9); put(px, py + 1, dark, 0.9);
      }
    }
    // mountain peaks
    if (b === Biome.Mountains || (b === Biome.Snow && T.height[i] > 0.6)) {
      const pk = Math.floor(h32(i, 99) * 3) + 2;
      for (let k = 0; k < S - 1; k++) {
        const y = S - 1 - k;
        const half = Math.floor(k / 2);
        if (half > 3) break;
        put(pk + half + 1, y, [60, 55, 52], 0.45);
        put(pk - half + 1, y, [230, 230, 235], 0.3);
      }
    }
    // rivers: segments from centre toward linked neighbours
    const c = S / 2 - 0.5;
    if (river) {
      const links = riverLinks.length ? riverLinks : [[0, 0]];
      for (const [dx, dy] of links) {
        for (let t = 0; t <= S / 2 + 0.5; t += 0.5) {
          const px = Math.round(c + dx * t), py = Math.round(c + dy * t);
          put(px, py, RIVER); put(px + (dy ? 1 : 0), py + (dx ? 1 : 0), RIVER, 0.85);
        }
      }
    }
    // roads emerge where people walk
    if (road > 0.3 && (cult < 0.25 || road > 0.5)) {
      const a = road > 0.75 ? 0.95 : road > 0.5 ? 0.75 : 0.4;
      const links = roadLinks.length ? roadLinks : [];
      for (const [dx, dy] of links) for (let t = 0; t <= S / 2 + 0.5; t += 0.5) put(Math.round(c + dx * t), Math.round(c + dy * t), ROAD, a);
      if (!links.length) put(Math.round(c), Math.round(c), ROAD, a * 0.6);
    }
    if (T.ruin[i]) {
      for (const [px, py] of [[2, 3], [3, 3], [5, 3], [5, 4], [2, 5], [3, 5], [4, 5], [5, 5]]) put(px, py, RUIN, 0.9);
    }
  }
}
