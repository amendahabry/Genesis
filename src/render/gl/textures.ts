// ─── Procedural textures and the world's data as textures ───────────────────
// Every surface detail is GENESIS's own, made here at start-up: no image files are loaded.
// - The detail texture: four tileable noise fields in one RGBA texture, mipmapped and anisotropically
//   filtered, sampled at several scales by the shaders. A closer camera or a larger screen therefore
//   shows finer real detail, not enlarged pixels.
// - The data textures carry the simulation's per-tile state (biome, forest, fields, roads, moisture,
//   temperature, rivers) to the shaders. They are re-uploaded as the world changes.

import * as THREE from 'three';
import type { World } from '../../sim/world';

/** A small deterministic hash, so the textures are the same on every machine and every run. */
function hash2(x: number, y: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Periodic value noise: tiles seamlessly with period p. */
function vnoise(x: number, y: number, p: number, s: number) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const m = (a: number) => ((a % p) + p) % p;
  const a = hash2(m(x0), m(y0), s), b = hash2(m(x0 + 1), m(y0), s), c = hash2(m(x0), m(y0 + 1), s), d = hash2(m(x0 + 1), m(y0 + 1), s);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

/** Periodic cellular noise: the distance to the nearest of a jittered grid of points (F1). */
function worley(x: number, y: number, p: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let d = 9;
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const cx = xi + ox, cy = yi + oy;
    const m = (a: number) => ((a % p) + p) % p;
    const px = cx + hash2(m(cx), m(cy), s), py = cy + hash2(m(cx), m(cy), s + 1);
    d = Math.min(d, Math.hypot(px - x, py - y));
  }
  return d;
}

/**
 * The detail texture (N×N, tileable):
 * R: fbm value noise (5 octaves), the general mottling of ground;
 * G: cellular noise, for stones, clumps and patches;
 * B: fine grain;
 * A: ridged noise, for rock strata and dune crests.
 */
export function makeDetailTexture(N = 512, maxAniso = 8): THREE.DataTexture {
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x / N) * 8, v = (y / N) * 8; // base period: 8 cells across the texture
    let f = 0, amp = 0.5, per = 8, sc = 1;
    for (let o = 0; o < 5; o++) { f += vnoise(u * sc, v * sc, per, 11 + o) * amp; amp *= 0.5; sc *= 2; per *= 2; }
    const cell = Math.min(1, worley(u * 2, v * 2, 16, 41) / 0.9);
    const grain = vnoise(u * 8, v * 8, 64, 71) * 0.6 + vnoise(u * 16, v * 16, 128, 73) * 0.4;
    let r = 0; amp = 0.5; sc = 1; per = 8;
    for (let o = 0; o < 4; o++) { const n = 1 - Math.abs(vnoise(u * sc, v * sc, per, 91 + o) * 2 - 1); r += n * n * amp; amp *= 0.5; sc *= 2; per *= 2; }
    const o = (y * N + x) * 4;
    data[o] = Math.round(Math.min(1, f * 1.08) * 255);
    data[o + 1] = Math.round(cell * 255);
    data[o + 2] = Math.round(grain * 255);
    data[o + 3] = Math.round(Math.min(1, r * 1.1) * 255);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = maxAniso;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * The world's tiles as textures, refreshed as the simulation runs:
 * - tile: R biome (exact, read with texelFetch), G forest, B fields, A roads;
 * - clim: R moisture, G temperature, B fertility, A river;
 * - realm (exact): R the realm (a compact index into `palette`, 0 for none), G and B the town that owns
 *   the tile (16 bits, 0 for none), A the distance from land to the sea (in eighths of a tile, up to 32);
 * - palette: each realm's colour, by compact index.
 */
export class WorldData {
  tile: THREE.DataTexture;
  clim: THREE.DataTexture;
  realm: THREE.DataTexture;
  palette: THREE.DataTexture;
  /** A realm's compact index in the realm texture, by its id. */
  realmIndex = new Map<number, number>();
  private tileBytes: Uint8Array;
  private climBytes: Uint8Array;
  private realmBytes: Uint8Array;
  private paletteBytes = new Uint8Array(256 * 4);
  private coast: Uint8Array;
  private coastVersion = -1;
  private realmKey = '';
  constructor(private w: World) {
    const T = w.T;
    this.tileBytes = new Uint8Array(T.N * 4);
    this.climBytes = new Uint8Array(T.N * 4);
    this.realmBytes = new Uint8Array(T.N * 4);
    this.coast = new Uint8Array(T.N);
    const mk = (d: Uint8Array, w2: number, h2: number, exact = false) => {
      const t = new THREE.DataTexture(d, w2, h2, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.magFilter = t.minFilter = exact ? THREE.NearestFilter : THREE.LinearFilter;
      t.generateMipmaps = false;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.colorSpace = THREE.NoColorSpace;
      return t;
    };
    this.tile = mk(this.tileBytes, T.W, T.H);
    this.clim = mk(this.climBytes, T.W, T.H);
    this.realm = mk(this.realmBytes, T.W, T.H, true);
    this.palette = mk(this.paletteBytes, 256, 1, true);
    this.palette.colorSpace = THREE.SRGBColorSpace;
    this.refresh();
  }

  /** Distance from each land tile to the nearest water, in tiles (breadth-first, 8-connected). */
  private refreshCoast() {
    const T = this.w.T;
    const d = new Float32Array(T.N).fill(99);
    const q: number[] = [];
    for (let i = 0; i < T.N; i++) if (!T.land(i)) { d[i] = 0; q.push(i); }
    for (let k = 0; k < q.length; k++) {
      const i = q[k], x = i % T.W, y = (i / T.W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (!T.inb(nx, ny)) continue;
        const j = ny * T.W + nx, nd = d[i] + (dx && dy ? 1.414 : 1);
        if (nd < d[j]) { d[j] = nd; q.push(j); }
      }
    }
    for (let i = 0; i < T.N; i++) this.coast[i] = Math.min(255, Math.round(d[i] * 8));
    this.coastVersion = this.w.terrainVersion;
  }

  /** Who holds each tile, and the realms' colours. */
  private refreshRealms() {
    const w = this.w, T = w.T;
    const key = `${w.territoryVersion}|${w.factions.length}|${w.terrainVersion}`;
    if (key === this.realmKey) return;
    this.realmKey = key;
    this.realmIndex.clear();
    const pal = this.paletteBytes;
    pal.fill(0);
    let n = 0;
    for (const f of w.factions) {
      if (f.dead || n >= 255) continue;
      const idx = ++n;
      this.realmIndex.set(f.id, idx);
      // the same colour the Canvas renderer gives the realm (hsl(hue, 62%, 52%))
      const h = f.hue, s = 0.62, l = 0.52, a = s * Math.min(l, 1 - l);
      const fn = (k0: number) => { const k = (k0 + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
      pal[idx * 4] = Math.round(fn(0) * 255); pal[idx * 4 + 1] = Math.round(fn(8) * 255); pal[idx * 4 + 2] = Math.round(fn(4) * 255); pal[idx * 4 + 3] = 255;
    }
    const sIdx = new Map<number, number>();
    w.settlements.forEach((s, k) => sIdx.set(s.id, k + 1));
    const r = this.realmBytes;
    for (let i = 0; i < T.N; i++) {
      const o = i * 4, own = T.owner[i];
      const s = own >= 0 ? w.sById.get(own) : undefined;
      r[o] = s ? this.realmIndex.get(s.faction) ?? 0 : 0;
      const si = s ? sIdx.get(s.id) ?? 0 : 0;
      r[o + 1] = si & 255; r[o + 2] = si >> 8;
      r[o + 3] = this.coast[i];
    }
    this.realm.needsUpdate = true;
    this.palette.needsUpdate = true;
  }

  /**
   * Which neighbours each road tile's path runs to (a bitmask: E W S N SE SW NE NW). Every tile people travel
   * links to its two busiest road neighbours, so roads branch and wind as paths do, instead of joining every
   * pair of road tiles into a lattice.
   */
  private roadLinks(out: Uint8Array) {
    const T = this.w.T, W = T.W, ON = 0.3;
    out.fill(0);
    const D = [[1, 0, 1, 2], [-1, 0, 2, 1], [0, 1, 4, 8], [0, -1, 8, 4], [1, 1, 16, 128], [-1, 1, 32, 64], [1, -1, 64, 32], [-1, -1, 128, 16]];
    for (let i = 0; i < T.N; i++) {
      if (T.road[i] <= ON || !T.land(i)) continue;
      const x = i % W, y = (i / W) | 0;
      let b1 = -1, s1 = -1, b2 = -1, s2 = -1;
      for (let d = 0; d < 8; d++) {
        const nx = x + D[d][0], ny = y + D[d][1];
        if (!T.inb(nx, ny)) continue;
        const j = ny * W + nx;
        if (T.road[j] <= ON || !T.land(j)) continue;
        // diagonals a little less, and a fixed tie-break per pair so equal roads still choose
        const h = (((Math.min(i, j) * 73856093) ^ (Math.max(i, j) * 19349663)) >>> 0) % 1000 / 1000;
        const s = T.road[j] * (d >= 4 ? 0.9 : 1) + h * 0.03;
        if (s > s1) { b2 = b1; s2 = s1; b1 = d; s1 = s; } else if (s > s2) { b2 = d; s2 = s; }
      }
      for (const d of [b1, b2]) {
        if (d < 0) continue;
        const j = (y + D[d][1]) * W + x + D[d][0];
        out[i] |= D[d][2]; out[j] |= D[d][3];
      }
    }
  }
  private links = new Uint8Array(0);

  refresh() {
    if (this.coastVersion !== this.w.terrainVersion) { this.refreshCoast(); this.realmKey = ''; }
    if (this.links.length !== this.w.T.N) this.links = new Uint8Array(this.w.T.N);
    this.roadLinks(this.links);
    this.refreshRealms();
    const T = this.w.T, a = this.tileBytes, c = this.climBytes;
    const q = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
    for (let i = 0; i < T.N; i++) {
      const o = i * 4;
      a[o] = T.biome[i];
      a[o + 1] = q(T.woodMax[i] > 0 ? T.wood[i] : 0);
      a[o + 2] = q(T.cult[i]);
      a[o + 3] = q(T.road[i]);
      c[o] = q(T.moist[i]);
      c[o + 1] = q(T.temp[i]);
      c[o + 2] = q(T.fert[i] / 1.4);
      c[o + 3] = this.links[i];
    }
    this.tile.needsUpdate = true;
    this.clim.needsUpdate = true;
  }
  dispose() { this.tile.dispose(); this.clim.dispose(); this.realm.dispose(); this.palette.dispose(); }
}

/** A biome's two colours (sRGB): the ground's light and dark variation. Index = Biome. */
export const BIOME_PALETTE: [string, string][] = [
  ['#33443f', '#25302f'], // deep ocean floor
  ['#5a6a58', '#46554a'], // ocean floor
  ['#5c6047', '#474b38'], // lake bed
  ['#ddc893', '#c7ab76'], // beach
  ['#dcb878', '#bf955a'], // desert
  ['#b9a85c', '#8f8a46'], // savanna
  ['#86a64e', '#5d8838'], // grassland
  ['#5d8a3a', '#3d6a2c'], // forest floor
  ['#4a7a34', '#2c5a24'], // rainforest floor
  ['#6a7d55', '#4a5f45'], // taiga
  ['#a2a487', '#81846c'], // tundra
  ['#eef2f6', '#cfdbe6'], // glacier
  ['#93a25a', '#6f8146'], // hills
  ['#958d82', '#6e675f'], // mountains (rock)
  ['#5f6d43', '#445236'], // swamp
];
/** The colour of a biome's forest canopy seen from above (sRGB). */
export const CANOPY: Record<number, string> = {
  5: '#5e6a2e', 6: '#3f6b2b', 7: '#2e5a26', 8: '#1d4a1e', 9: '#2b4934', 12: '#446530', 14: '#34482c', 10: '#4d5a3c',
};
