import { Noise2D } from '../core/noise';
import { RNG } from '../core/rng';
import { clamp } from '../core/util';
import { Biome, isWater, type WorldSettings } from './types';

/** Struct-of-arrays tile grid. Typed arrays keep it compact and fast. */
export class Tiles {
  W: number; H: number; N: number;
  height: Float32Array; moist: Float32Array; temp: Float32Array; biome: Uint8Array;
  fert: Float32Array; fertMax: Float32Array; wood: Float32Array; woodMax: Float32Array;
  game: Float32Array; fish: Float32Array; stone: Float32Array; ore: Float32Array;
  river: Uint8Array; owner: Int32Array; cult: Float32Array; road: Float32Array; landmass: Int32Array;
  fishAcc: Float32Array; ruin: Uint8Array;
  constructor(W: number, H: number) {
    this.W = W; this.H = H; this.N = W * H;
    const N = this.N;
    this.height = new Float32Array(N); this.moist = new Float32Array(N); this.temp = new Float32Array(N);
    this.biome = new Uint8Array(N); this.fert = new Float32Array(N); this.fertMax = new Float32Array(N);
    this.wood = new Float32Array(N); this.woodMax = new Float32Array(N); this.game = new Float32Array(N);
    this.fish = new Float32Array(N); this.stone = new Float32Array(N); this.ore = new Float32Array(N);
    this.river = new Uint8Array(N); this.owner = new Int32Array(N).fill(-1); this.cult = new Float32Array(N);
    this.road = new Float32Array(N); this.landmass = new Int32Array(N).fill(-1); this.fishAcc = new Float32Array(N);
    this.ruin = new Uint8Array(N);
  }
  idx(x: number, y: number) { return y * this.W + x; }
  inb(x: number, y: number) { return x >= 0 && y >= 0 && x < this.W && y < this.H; }
  land(i: number) { return !isWater(this.biome[i]); }
  /** Arrays that are saved. `owner` is rebuilt from settlements. */
  static SAVED = ['height', 'moist', 'temp', 'biome', 'fert', 'fertMax', 'wood', 'woodMax', 'game', 'fish', 'stone', 'ore', 'river', 'cult', 'road', 'landmass', 'fishAcc', 'ruin'] as const;
}

const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function classify(h: number, m: number, t: number, river: boolean, coast: boolean): Biome {
  if (h < -0.25) return Biome.DeepOcean;
  if (h < 0) return Biome.Ocean;
  if (h > 0.66) return t < 0.3 ? Biome.Snow : Biome.Mountains;
  if (t < 0.1) return Biome.Snow;
  if (t < 0.22) return Biome.Tundra;
  if (h < 0.035 && coast && !river) return Biome.Beach;
  if (h > 0.46) return Biome.Hills;
  if (t < 0.38) return m > 0.42 ? Biome.Taiga : Biome.Tundra;
  if (m > 0.74 && h < 0.1) return Biome.Swamp;
  if (m < 0.24 && t > 0.48 && !river) return Biome.Desert;
  if (m < 0.4 && t > 0.6) return Biome.Savanna;
  if (m > 0.66 && t > 0.7) return Biome.Rainforest;
  if (m > 0.5) return Biome.Forest;
  return Biome.Grassland;
}

const FERT: Record<number, number> = {
  [Biome.Grassland]: 0.95, [Biome.Savanna]: 0.6, [Biome.Forest]: 0.75, [Biome.Rainforest]: 0.6, [Biome.Swamp]: 0.4,
  [Biome.Taiga]: 0.35, [Biome.Tundra]: 0.12, [Biome.Desert]: 0.05, [Biome.Hills]: 0.45, [Biome.Mountains]: 0.05,
  [Biome.Beach]: 0.2, [Biome.Snow]: 0,
};
const WOOD: Record<number, number> = {
  [Biome.Forest]: 1, [Biome.Rainforest]: 1, [Biome.Taiga]: 0.85, [Biome.Swamp]: 0.45, [Biome.Savanna]: 0.2,
  [Biome.Grassland]: 0.12, [Biome.Hills]: 0.3,
};
export const GAME_BASE: Record<number, number> = {
  [Biome.Forest]: 0.75, [Biome.Grassland]: 0.55, [Biome.Savanna]: 0.85, [Biome.Taiga]: 0.6, [Biome.Tundra]: 0.4,
  [Biome.Swamp]: 0.5, [Biome.Rainforest]: 0.65, [Biome.Hills]: 0.45, [Biome.Mountains]: 0.15,
};

/** Derive resources for one tile from its terrain. Used by worldgen and terraforming. */
export function deriveTile(T: Tiles, i: number, ns: Noise2D | null, fertility = 1) {
  const b = T.biome[i];
  const x = i % T.W, y = (i / T.W) | 0;
  if (isWater(b)) {
    T.fertMax[i] = T.fert[i] = 0; T.woodMax[i] = T.wood[i] = 0; T.game[i] = 0; T.stone[i] = 0; T.ore[i] = 0;
    T.fish[i] = b === Biome.Lake ? 0.95 : b === Biome.Ocean ? 0.8 : 0.35;
    return;
  }
  let f = (FERT[b] ?? 0.3) * (0.7 + 0.5 * T.moist[i]);
  if (T.river[i]) f += 0.35;
  f = clamp(f * fertility, 0, 1.4);
  T.fertMax[i] = f;
  T.fert[i] = f;
  T.woodMax[i] = T.wood[i] = (WOOD[b] ?? 0) * (0.6 + 0.6 * T.moist[i]);
  T.game[i] = GAME_BASE[b] ?? 0.1;
  T.fish[i] = T.river[i] ? 0.55 : 0;
  T.stone[i] = b === Biome.Mountains ? 1 : b === Biome.Hills ? 0.7 : b === Biome.Desert ? 0.25 : 0.05;
  const oreN = ns ? ns.noise(x * 0.21 + 50, y * 0.21 - 30) : 0.5;
  T.ore[i] = (b === Biome.Mountains || b === Biome.Hills) && oreN > 0.15 ? clamp(0.3 + oreN, 0, 1) : 0;
}

export function computeFishAccess(T: Tiles) {
  for (let y = 0; y < T.H; y++) for (let x = 0; x < T.W; x++) {
    const i = T.idx(x, y);
    if (!T.land(i)) { T.fishAcc[i] = 0; continue; }
    let best = T.river[i] ? T.fish[i] : 0;
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy;
      if (!T.inb(nx, ny)) continue;
      const j = T.idx(nx, ny);
      if (!T.land(j)) best = Math.max(best, T.fish[j]);
    }
    T.fishAcc[i] = best;
  }
}

export function computeLandmasses(T: Tiles) {
  T.landmass.fill(-1);
  let id = 0;
  const stack: number[] = [];
  for (let s = 0; s < T.N; s++) {
    if (!T.land(s) || T.landmass[s] >= 0) continue;
    T.landmass[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % T.W, y = (i / T.W) | 0;
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy;
        if (!T.inb(nx, ny)) continue;
        const j = T.idx(nx, ny);
        if (T.land(j) && T.landmass[j] < 0) { T.landmass[j] = id; stack.push(j); }
      }
    }
    id++;
  }
}

export function isCoast(T: Tiles, x: number, y: number): boolean {
  for (const [dx, dy] of N4) {
    const nx = x + dx, ny = y + dy;
    if (T.inb(nx, ny) && !T.land(T.idx(nx, ny))) return true;
  }
  return false;
}

export function generateTerrain(s: WorldSettings): Tiles {
  const { width: W, height: H } = s;
  const T = new Tiles(W, H);
  const rng = new RNG(s.seed ^ 0x9e3779b9);
  const nh = new Noise2D(s.seed + 1), nm = new Noise2D(s.seed + 2), nt = new Noise2D(s.seed + 3), nr = new Noise2D(s.seed + 4);
  const sc = 1 / Math.max(W, H);

  // Continents: random blobs with noisy edges.
  // a few large continents plus scattered islands
  const big = rng.int(2, 5);
  const blobs = Array.from({ length: big + rng.int(3, 8) }, (_, k) => k < big
    ? { x: rng.range(0.15, 0.85) * W, y: rng.range(0.2, 0.8) * H, r: rng.range(0.14, 0.26) * Math.max(W, H), s: rng.range(0.75, 1.1) }
    : { x: rng.range(0.08, 0.92) * W, y: rng.range(0.1, 0.9) * H, r: rng.range(0.05, 0.11) * Math.max(W, H), s: rng.range(0.6, 0.95) });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let mask = 0;
    for (const b of blobs) {
      const d = Math.hypot(x - b.x, (y - b.y) * 1.15) / b.r;
      mask = Math.max(mask, b.s * (1 - d * d));
    }
    const edge = Math.min(x, y, W - 1 - x, H - 1 - y) / (Math.min(W, H) * 0.12);
    const n = nh.fbm(x * sc * 4, y * sc * 4, 6);
    const ridge = nr.ridged(x * sc * 5, y * sc * 5, 4);
    let h = n * 0.55 + mask * 0.8 - 0.26 - s.seaLevel + ridge * 0.35 * Math.max(0, mask);
    h -= Math.max(0, 1 - edge) * 0.6;
    T.height[T.idx(x, y)] = h;
  }
  // Normalise sea level so a predictable share of the map is land.
  {
    const target = clamp(0.4 - s.seaLevel * 1.6, 0.18, 0.65);
    const sorted = Array.from(T.height).sort((a, b) => a - b);
    const thr = sorted[Math.floor(sorted.length * (1 - target))];
    for (let i = 0; i < T.N; i++) T.height[i] -= thr;
  }
  // Temperature and base moisture.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = T.idx(x, y);
    const lat = Math.abs(y / (H - 1) - 0.5) * 2;
    const h = T.height[i];
    T.temp[i] = clamp(1.05 - lat * 1.05 - Math.max(0, h) * 0.55 + nt.fbm(x * sc * 3, y * sc * 3, 3) * 0.18 + (s.climate ?? 0) * 0.2, 0, 1);
    T.moist[i] = clamp(0.5 + nm.fbm(x * sc * 5, y * sc * 5, 5) * 0.75, 0, 1);
  }
  // Moisture rises near the sea (BFS distance to water).
  const dist = new Float32Array(T.N).fill(1e9);
  const q: number[] = [];
  for (let i = 0; i < T.N; i++) if (T.height[i] < 0) { dist[i] = 0; q.push(i); }
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi];
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy;
      if (!T.inb(nx, ny)) continue;
      const j = T.idx(nx, ny);
      if (dist[j] > dist[i] + 1) { dist[j] = dist[i] + 1; q.push(j); }
    }
  }
  for (let i = 0; i < T.N; i++) if (T.height[i] >= 0) T.moist[i] = clamp(T.moist[i] + 0.22 * Math.exp(-dist[i] / 6) - 0.05, 0, 1);

  // Rivers flow downhill from wet highlands.
  const sources: number[] = [];
  for (let i = 0; i < T.N; i++) if (T.height[i] > 0.4 && T.height[i] < 0.75 && T.moist[i] > 0.42) sources.push(i);
  rng.shuffle(sources);
  const nRivers = Math.round((W * H) / 900);
  for (let r = 0; r < Math.min(nRivers, sources.length); r++) {
    let i = sources[r];
    for (let step = 0; step < 400; step++) {
      if (T.height[i] < 0) break;
      T.river[i] = 1;
      const x = i % W, y = (i / W) | 0;
      let best = -1, bh = T.height[i];
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy;
        if (!T.inb(nx, ny)) continue;
        const j = T.idx(nx, ny);
        const hj = T.height[j] + (T.river[j] ? -0.02 : 0);
        if (hj < bh) { bh = hj; best = j; }
      }
      if (best < 0) {
        // Local minimum: pool into a lake.
        T.height[i] = -0.01;
        T.river[i] = 0;
        for (const [dx, dy] of N4) {
          const nx = x + dx, ny = y + dy;
          if (T.inb(nx, ny) && rng.chance(0.5)) T.height[T.idx(nx, ny)] = Math.min(T.height[T.idx(nx, ny)], -0.005);
        }
        break;
      }
      i = best;
    }
  }
  for (let i = 0; i < T.N; i++) if (T.river[i]) T.moist[i] = clamp(T.moist[i] + 0.15, 0, 1);

  // Biomes and resources.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = T.idx(x, y);
    let b = classify(T.height[i], T.moist[i], T.temp[i], T.river[i] > 0, false);
    T.biome[i] = b;
  }
  // Inland water bodies become lakes; mark beaches now that coasts are known.
  computeLandmasses(T);
  markLakes(T);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = T.idx(x, y);
    if (!T.land(i)) continue;
    T.biome[i] = classify(T.height[i], T.moist[i], T.temp[i], T.river[i] > 0, isCoast(T, x, y));
  }
  for (let i = 0; i < T.N; i++) deriveTile(T, i, nh, s.fertility);
  computeFishAccess(T);
  computeLandmasses(T);
  return T;
}

/** Water regions not touching the map border and smaller than a threshold become lakes. */
export function markLakes(T: Tiles) {
  const seen = new Uint8Array(T.N);
  for (let s = 0; s < T.N; s++) {
    if (T.land(s) || seen[s]) continue;
    const comp: number[] = [s];
    seen[s] = 1;
    let border = false;
    for (let k = 0; k < comp.length; k++) {
      const i = comp[k];
      const x = i % T.W, y = (i / T.W) | 0;
      if (x === 0 || y === 0 || x === T.W - 1 || y === T.H - 1) border = true;
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy;
        if (!T.inb(nx, ny)) continue;
        const j = T.idx(nx, ny);
        if (!T.land(j) && !seen[j]) { seen[j] = 1; comp.push(j); }
      }
    }
    if (!border && comp.length < 160) for (const i of comp) T.biome[i] = Biome.Lake;
  }
}

export const NEIGHBORS4 = N4;
export const NEIGHBORS8 = N8;
