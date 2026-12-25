// ─── Towns in 3D: buildings, streets and walls, from the town plan ──────────
// Every building stands for something the simulation holds (src/sim/townplan.ts):
// a household's home (hut, house or manor by its estate), the communal longhouse
// and houses, each public building in `s.buildings`, the construction site at its
// real progress, the keep where a ruler lives, the tents of those without a roof,
// and the walls the town has built. Streets are the plan's streets.
//
// Style follows the town's people and land:
// - era (the realm's knowledge): wattle and thatch, then timber and plaster, then
//   stone and tile, then taller stone towns;
// - climate: flat roofs and whitewashed or mud walls where it is hot and dry,
//   steep roofs (snow-laden in winter) where it is cold;
// - culture: each realm's colour on doors, shutters, awnings and banners, and a
//   touch of it in the roofs;
// - wealth: a household's estate decides between a hut, a house and a manor.
//
// One merged mesh per town, rebuilt only when what it shows changes, nearest first
// within a time budget. Buildings grow a little when seen from far, so a town
// stays legible at the kingdom view.

import * as THREE from 'three';
import type { World } from '../../sim/world';
import { Biome, type Settlement } from '../../sim/types';
import { townPlan, CELLS, type Lot, type TownPlan } from '../../sim/townplan';
import { eraOf } from '../../sim/tech';
import { countB } from '../../sim/economy';
import { USUAL, householdHours, hoursCode, HOURS_GLSL } from '../../sim/routine';
import type { Elevation } from './elevation';

const C = 1 / CELLS; // a cell, in tiles

type RGB = [number, number, number];
/** A colour in linear light (three converts sRGB hex and HSL to its linear working space). */
const lin = (hex: number): RGB => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const hsl = (h: number, s: number, l: number): RGB => { const c = new THREE.Color().setHSL(((h % 360) + 360) % 360 / 360, s, l); return [c.r, c.g, c.b]; };
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

/** A hash in 0..1 of two integers (stable across sessions). */
function hash(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const strHash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

type V3 = [number, number, number];

/** Collects flat-shaded triangles with colours, the anchor each building scales about, and a roof flag (for snow). */
class Geo {
  pos: number[] = []; nor: number[] = []; col: number[] = []; anc: number[] = []; roof: number[] = []; litA: number[] = [];
  /** Each triangle's polygon's size (its longest side across, in tiles): the far version leaves out the small ones. */
  size: number[] = [];
  anchor: V3 = [0, 0, 0];
  /** Whether the walls now drawn have lit windows at night (someone sleeps there). */
  lit = 0;
  /** A convex polygon, wound so that it faces `out`. */
  poly(p: V3[], out: V3, c: RGB, roof = 0) {
    const [a, b, d] = [p[0], p[1], p[2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz) || 1;
    nx /= L; ny /= L; nz /= L;
    if (nx * out[0] + ny * out[1] + nz * out[2] < 0) { p = p.slice().reverse(); nx = -nx; ny = -ny; nz = -nz; }
    let size = 0;
    for (const q of p) for (const r of p) size = Math.max(size, Math.abs(q[0] - r[0]), Math.abs(q[1] - r[1]), Math.abs(q[2] - r[2]));
    for (let k = 1; k + 1 < p.length; k++) this.size.push(size);
    for (let k = 1; k + 1 < p.length; k++) for (const q of [p[0], p[k], p[k + 1]]) {
      this.pos.push(q[0], q[1], q[2]); this.nor.push(nx, ny, nz); this.col.push(c[0], c[1], c[2]);
      this.anc.push(this.anchor[0], this.anchor[1], this.anchor[2]); this.roof.push(roof); this.litA.push(this.lit);
    }
  }
  /** An axis-aligned box (no bottom face). */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: RGB, topRoof = 0, top?: RGB) {
    this.poly([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], top ?? c, topRoof);
    this.poly([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0], shade(c, 0.97));
    this.poly([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [-1, 0, 0], shade(c, 0.97));
    this.poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], c);
    this.poly([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], c);
  }
  /** A box turned by `a` about the vertical (for walls around a town). */
  obox(cx: number, cz: number, len: number, thick: number, y0: number, y1: number, a: number, c: RGB) {
    const ux = Math.cos(a) * len / 2, uz = Math.sin(a) * len / 2, vx = -Math.sin(a) * thick / 2, vz = Math.cos(a) * thick / 2;
    const P = (s: number, t: number, y: number): V3 => [cx + ux * s + vx * t, y, cz + uz * s + vz * t];
    this.poly([P(-1, -1, y1), P(1, -1, y1), P(1, 1, y1), P(-1, 1, y1)], [0, 1, 0], c);
    for (const [s, t, ox, oz] of [[1, 0, ux, uz], [-1, 0, -ux, -uz], [0, 1, vx, vz], [0, -1, -vx, -vz]]) {
      const q = s !== 0 ? [P(s, -1, y0), P(s, 1, y0), P(s, 1, y1), P(s, -1, y1)] : [P(-1, t, y0), P(1, t, y0), P(1, t, y1), P(-1, t, y1)];
      this.poly(q, [ox, 0, oz], shade(c, s !== 0 ? 0.95 : 1));
    }
  }
  /** A gabled roof over x0..x1 × z0..z1 from the eaves at y, rising h; the ridge runs along x (alongX) or z. */
  gable(x0: number, z0: number, x1: number, z1: number, y: number, h: number, alongX: boolean, c: RGB, wall: RGB, o = 0.018) {
    if (alongX) {
      const zm = (z0 + z1) / 2;
      this.poly([[x0 - o, y - o * 0.6, z1 + o], [x1 + o, y - o * 0.6, z1 + o], [x1 + o, y + h, zm], [x0 - o, y + h, zm]], [0, 1, 1], c, 1);
      this.poly([[x0 - o, y - o * 0.6, z0 - o], [x1 + o, y - o * 0.6, z0 - o], [x1 + o, y + h, zm], [x0 - o, y + h, zm]], [0, 1, -1], shade(c, 0.92), 1);
      this.poly([[x0, y, z0], [x0, y, z1], [x0, y + h, zm]], [-1, 0, 0], wall);
      this.poly([[x1, y, z0], [x1, y, z1], [x1, y + h, zm]], [1, 0, 0], wall);
    } else {
      const xm = (x0 + x1) / 2;
      this.poly([[x1 + o, y - o * 0.6, z0 - o], [x1 + o, y - o * 0.6, z1 + o], [xm, y + h, z1 + o], [xm, y + h, z0 - o]], [1, 1, 0], c, 1);
      this.poly([[x0 - o, y - o * 0.6, z0 - o], [x0 - o, y - o * 0.6, z1 + o], [xm, y + h, z1 + o], [xm, y + h, z0 - o]], [-1, 1, 0], shade(c, 0.92), 1);
      this.poly([[x0, y, z0], [x1, y, z0], [xm, y + h, z0]], [0, 0, -1], wall);
      this.poly([[x0, y, z1], [x1, y, z1], [xm, y + h, z1]], [0, 0, 1], wall);
    }
  }
  /** A hipped roof (a pyramid when square). */
  hip(x0: number, z0: number, x1: number, z1: number, y: number, h: number, c: RGB, o = 0.016) {
    const xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, top: V3 = [xm, y + h, zm];
    const a: V3 = [x0 - o, y - o * 0.5, z0 - o], b: V3 = [x1 + o, y - o * 0.5, z0 - o], cc: V3 = [x1 + o, y - o * 0.5, z1 + o], d: V3 = [x0 - o, y - o * 0.5, z1 + o];
    this.poly([a, b, top], [0, 1, -1], shade(c, 0.92), 1);
    this.poly([b, cc, top], [1, 1, 0], c, 1);
    this.poly([cc, d, top], [0, 1, 1], c, 1);
    this.poly([d, a, top], [-1, 1, 0], shade(c, 0.95), 1);
  }
  /** An open cylinder with a top. */
  cyl(x: number, z: number, r: number, y0: number, y1: number, c: RGB, seg = 8, topC?: RGB) {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
      this.poly([[x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r], [x + Math.cos(a1) * r, y1, z + Math.sin(a1) * r], [x + Math.cos(a0) * r, y1, z + Math.sin(a0) * r]], [Math.cos(am), 0, Math.sin(am)], c);
    }
    if (topC) this.poly(Array.from({ length: seg }, (_, k) => [x + Math.cos((k / seg) * Math.PI * 2) * r, y1, z + Math.sin((k / seg) * Math.PI * 2) * r] as V3), [0, 1, 0], topC, 1);
  }
  cone(x: number, z: number, r: number, y: number, h: number, c: RGB, seg = 8) {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
      this.poly([[x + Math.cos(a0) * r, y, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], [x, y + h, z]], [Math.cos(am), 0.6, Math.sin(am)], shade(c, 0.9 + 0.1 * Math.cos(am - 2.4)), 1);
    }
  }
  dome(x: number, z: number, r: number, y: number, c: RGB, seg = 10) {
    const rings = 3;
    for (let j = 0; j < rings; j++) {
      const t0 = (j / rings) * Math.PI / 2, t1 = ((j + 1) / rings) * Math.PI / 2;
      for (let k = 0; k < seg; k++) {
        const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2, tm = (t0 + t1) / 2;
        const P = (a: number, t: number): V3 => [x + Math.cos(a) * Math.cos(t) * r, y + Math.sin(t) * r, z + Math.sin(a) * Math.cos(t) * r];
        const q = j + 1 === rings ? [P(a0, t0), P(a1, t0), [x, y + r, z] as V3] : [P(a0, t0), P(a1, t0), P(a1, t1), P(a0, t1)];
        this.poly(q, [Math.cos(am) * Math.cos(tm), Math.sin(tm), Math.sin(am) * Math.cos(tm)], c, 1);
      }
    }
  }
  /** A flat quad draped on four ground heights (streets, paving, gardens). */
  drape(x0: number, z0: number, x1: number, z1: number, h: (x: number, z: number) => number, lift: number, c: RGB) {
    this.poly([[x0, h(x0, z0) + lift, z0], [x1, h(x1, z0) + lift, z0], [x1, h(x1, z1) + lift, z1], [x0, h(x0, z1) + lift, z1]], [0, 1, 0], c);
  }
  /** The geometry; with `minSize`, only the polygons at least that large (the town seen from afar). */
  geometry(minSize = 0) {
    const g = new THREE.BufferGeometry();
    const keep = (a: number[], n: number) => {
      if (!minSize) return a;
      const out: number[] = [];
      for (let t = 0; t < this.size.length; t++) if (this.size[t] >= minSize) for (let k = t * 3 * n; k < (t + 1) * 3 * n; k++) out.push(a[k]);
      return out;
    };
    g.setAttribute('position', new THREE.Float32BufferAttribute(keep(this.pos, 3), 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(keep(this.nor, 3), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(keep(this.col, 3), 3));
    g.setAttribute('aAnchor', new THREE.Float32BufferAttribute(keep(this.anc, 3), 3));
    g.setAttribute('aRoof', new THREE.Float32BufferAttribute(keep(this.roof, 1), 1));
    g.setAttribute('aLit', new THREE.Float32BufferAttribute(keep(this.litA, 1), 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** How a town builds: from its era, its land's climate and its realm's colour. */
interface Style {
  era: number; hot: boolean; cold: boolean; hue: number;
  wall: RGB; wall2: RGB; timber: RGB; stone: RGB; plinth: RGB;
  roof: RGB; roof2: RGB; thatch: RGB; trim: RGB; door: RGB; street: RGB; paving: RGB;
  /** Roof pitch, as rise over half the span. */
  pitch: number;
}

function styleOf(w: World, s: Settlement): Style {
  const T = w.T, i = T.idx(Math.floor(s.x), Math.floor(s.y));
  const f = w.fById.get(s.faction);
  const era = f ? eraOf(f.techs) : 0;
  const b = T.biome[i] as Biome;
  const temp = T.temp[i] + w.climate.temp * 0.3;
  const hot = (b === Biome.Desert || b === Biome.Savanna || (temp > 0.72 && T.moist[i] < 0.45));
  const cold = !hot && (b === Biome.Tundra || b === Biome.Taiga || b === Biome.Snow || temp < 0.32);
  const hue = f?.hue ?? 30;
  // thatch weathers to a dark straw, clearly apart from the walls under it
  const thatch = hot ? lin(0xb08f55) : lin(0x8a6630);
  let wall: RGB, wall2: RGB, roof: RGB;
  if (hot) {
    wall = era >= 2 ? lin(0xe9e1cf) : lin(0xc9a477);
    wall2 = era >= 2 ? lin(0xdcd0b4) : lin(0xb99368);
    roof = era >= 3 ? lin(0xb4643f) : wall2;
  } else if (era <= 0) {
    wall = lin(0xa58a62); wall2 = lin(0x947853); roof = thatch;
  } else if (era <= 2) {
    wall = era === 1 ? lin(0xddd0b4) : lin(0xe8e0cf); wall2 = era === 1 ? lin(0xc9b48c) : lin(0xd9cbae);
    roof = era === 1 ? thatch : cold ? lin(0x5d5048) : lin(0x9a5a3c);
  } else {
    wall = lin(0xc7bfae); wall2 = era >= 4 ? lin(0xb0745a) : lin(0xd5cdbb);
    roof = cold ? lin(0x4c535e) : lin(0xa95b3b);
  }
  // a touch of the realm's colour in painted or tiled roofs (thatch and mud keep their own)
  if (era >= 2) roof = mix(roof, hsl(hue, 0.45, 0.4), 0.07);
  return {
    era, hot, cold, hue, wall, wall2, roof, roof2: shade(roof, 0.85), thatch,
    timber: lin(0x5e4630), stone: era >= 3 ? lin(0xbdb6a6) : lin(0xa59d8c), plinth: lin(0x8f8778),
    trim: hsl(hue, 0.55, 0.42), door: hsl(hue, 0.35, 0.22),
    street: era >= 3 ? lin(0x857d72) : hot ? lin(0xb89c70) : lin(0x8f7a5c),
    paving: era >= 2 ? lin(0xb2aa9c) : lin(0xa48f70),
    pitch: hot ? 0 : cold ? 1.25 : era >= 3 ? 0.8 : 0.95,
  };
}

/** A building's chimney, workshop forge or hearth: smoke rises where people live and work. */
export interface Emitter { x: number; y: number; z: number; strength: number; /** a hearth's household's hours (routine.ts hoursCode) */ hours?: number }

/** Below this size (in tiles: a tenth, under a pixel from afar) a polygon is left out of the far version of a town. */
const FAR_MIN = 0.1;

interface TownMesh { mesh: THREE.Mesh; farMesh: THREE.Mesh; sig: string; works: string; life: string; stage: number; built: number; cells: number[]; emitters: Emitter[]; x: number; y: number }

/** How often a town is rebuilt when only its people changed (who is home: lit windows, hearth smoke), in ms. */
const LIFE_EVERY = 15000;
/** How often a building under construction is redrawn as it rises, in ms. */
const STAGE_EVERY = 8000;
/** How soon a building begun or finished appears, near the view and elsewhere, in ms (a growing world builds all the time). */
const BUILT_EVERY = 5000, BUILT_FAR = 30000;

export class Towns {
  group = new THREE.Group();
  private towns = new Map<number, TownMesh>();
  private ruinsMesh: THREE.Mesh | null = null;
  private ruinsSig = '';
  private material: THREE.MeshLambertMaterial;
  private depth: THREE.MeshDepthMaterial;
  private lastScan = -1e9;
  private dirty: number[] = [];
  private shadows: boolean;
  /** Cells (a third of a tile) a building, square or street stands on: no tree grows there. */
  built: Uint8Array;
  /** Set when buildings appeared or went, with the area, so the forest can be refreshed there. */
  onChange: ((x0: number, y0: number, x1: number, y1: number) => void) | null = null;
  /** Chimneys and forges with smoke, rebuilt with the towns. */
  emitters: Emitter[] = [];
  emittersVersion = 0;
  /** Towns waiting to be (re)built: screenshots wait for them. */
  get pending() { return this.dirty.length; }
  /**
   * The detailed village (village.ts), when it draws a town up close: this town's own mesh is hidden then, its
   * smoke comes from the village's chimneys, and a rebuild here asks the village to rebuild too.
   */
  detailed: { has(id: number): boolean; request(id: number): void; emittersOf(id: number): Emitter[] | undefined } | null = null;
  private shownDetailed = '';

  constructor(private w: World, private el: Elevation, shared: Record<string, THREE.IUniform>, shadows: boolean) {
    this.shadows = shadows;
    this.built = new Uint8Array(w.T.W * CELLS * w.T.H * CELLS);
    const uniforms = { uClim: shared.uClim, uMapSize: shared.uMapSize, uSeason: shared.uSeason, uWarm: shared.uWarm, uCamPos: shared.uCamPos, uPxK: shared.uPxK, uNight: shared.uNight, uHour: shared.uHour };
    const VERT = /* glsl */`
attribute vec3 aAnchor;
attribute float aRoof;
uniform vec3 uCamPos;
uniform float uPxK;
uniform sampler2D uClim;
uniform vec2 uMapSize;
uniform vec4 uSeason;
uniform float uWarm;
// from far, buildings grow about their own centre (up to 1.7 times), so a town stays legible
vec3 townShape(vec3 p) {
  float ppt = uPxK / max(0.01, length(uCamPos - aAnchor));
  float g = clamp(22.0 / ppt, 1.0, 1.7);
  return aAnchor + (p - aAnchor) * g;
}
`;
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT + 'attribute float aLit;\nvarying float vSnow;\nvarying float vUp;\nvarying float vLit;\nvarying vec3 vLocal;\nvarying vec3 vN;')
        .replace('#include <begin_vertex>', `vec3 transformed = townShape(position);
  float temp = texture(uClim, aAnchor.xz / uMapSize).g - uWarm * 0.35;
  vSnow = aRoof * uSeason.w * smoothstep(0.0, 0.15, 0.5 - temp);
  vUp = normal.y;
  vLit = aRoof > 0.5 ? 0.0 : aLit;
  vLocal = position - aAnchor;
  vN = normal;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform float uHour;\nvarying float vSnow;\nvarying float vUp;\nvarying float vLit;\nvarying vec3 vLocal;\nvarying vec3 vN;' + HOURS_GLSL)
        .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.84, 0.89), vSnow * smoothstep(0.15, 0.5, vUp));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  // lit windows at night, on the walls of homes while someone of the household is up
  float upHere = upNow(vLit, uHour);
  if (uNight > 0.01 && upHere > 0.01 && abs(vUp) < 0.3) {
    vec3 n = normalize(vN);
    float along = dot(vLocal.xz, vec2(-n.z, n.x));
    float u = fract(along / 0.07 + 0.5), v = fract((vLocal.y - 0.02) / 0.085);
    float win = step(0.36, u) * step(u, 0.64) * step(0.3, v) * step(v, 0.7) * step(0.025, vLocal.y);
    // not every window: a hash of the window's place decides which rooms are lit
    float cell = floor(along / 0.07 + 0.5) * 7.1 + floor((vLocal.y - 0.02) / 0.085) * 13.7 + dot(vLocal.xz, vec2(3.1, 5.3));
    float on = step(0.35, fract(sin(cell) * 43758.5453));
    totalEmissiveRadiance += vec3(1.0, 0.48, 0.13) * 2.6 * win * on * uNight * upHere;
  }`);
    };
    this.material.customProgramCacheKey = () => 'genesis-town-2';
    this.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    this.depth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT)
        .replace('#include <begin_vertex>', 'vec3 transformed = townShape(position);');
    };
    this.depth.customProgramCacheKey = () => 'genesis-town-depth-1';
  }

  setShadows(on: boolean) {
    this.shadows = on;
    this.applyShadows();
  }

  /** Whether houses are big enough on screen for their shadows to show (see `setFar`). */
  private far = false;
  private applyShadows() {
    const on = this.shadows && !this.far;
    for (const t of this.towns.values()) t.mesh.castShadow = on;
    if (this.ruinsMesh) this.ruinsMesh.castShadow = on;
  }

  private showFar() { for (const [id, t] of this.towns) { const on = !this.detailed?.has(id); t.mesh.visible = on && !this.far; t.farMesh.visible = on && this.far; } }

  /** From afar a house is a pixel or two: its shadow cannot be seen, and drawing it costs as much as the town. */
  setFar(far: boolean) {
    if (far === this.far) return;
    this.far = far;
    this.applyShadows();
    this.showFar();
  }

  /** Who the town belongs to and how it is built (era, realm, capital, land): when this changes, it is rebuilt as soon as the frame budget allows. */
  private sig(s: Settlement) {
    const f = this.w.fById.get(s.faction);
    return [
      f ? eraOf(f.techs) : 0, s.faction, f?.capital === s.id ? 1 : 0, f?.hue ?? 0, this.w.terrainVersion].join('|');
  }
  /**
   * Who lives there and who is home (the households on the lots, lit windows, hearth smoke). It changes with
   * every birth, death and departure, so a town is redrawn for it at most every LIFE_EVERY, and only near the view.
   */
  private life(s: Settlement) {
    let away = 0;
    for (const c of s._res ?? []) if (c.army !== undefined || c.migration !== undefined || c.trip) away++;
    // the thinking town's households keep the hours of the day each member laid out: a new day may change them
    return `${s._res?.length ?? 0}|${away}|${this.w.ext.mind?.life && this.w.ext.mind.set === s.id ? this.w.tick : ''}`;
  }
  /** Its buildings (and, in a capital, who rules there): a new one begun or finished, redrawn at most every BUILT_EVERY near the view (BUILT_FAR elsewhere). */
  private works(s: Settlement) { const f = this.w.fById.get(s.faction); return `${s.buildings.length}|${s.building?.type ?? '-'}|${f?.capital === s.id ? f.ruler : -1}`; }
  /** How far the building under way has risen (six stages), redrawn at most every STAGE_EVERY. */
  private stage(s: Settlement) { const b = s.building; return b ? Math.floor((b.progress / Math.max(1, b.need)) * 6) : -1; }

  /**
   * Looks for towns whose buildings changed (every second) and rebuilds them, nearest the camera first, within
   * about 6 ms a frame.
   */
  update(time: number, cam: { x: number; y: number }, radius = Infinity) {
    const w = this.w;
    if (time - this.lastScan > 1000) {
      this.lastScan = time;
      const alive = new Set<number>();
      const now = performance.now();
      for (const s of w.settlements) {
        alive.add(s.id);
        const t = this.towns.get(s.id);
        const near = () => Math.hypot(s.x - cam.x, s.y - cam.y) < radius;
        const due = !t || t.sig !== this.sig(s)
          || (t.works !== this.works(s) && now - t.built > (near() ? BUILT_EVERY : BUILT_FAR))
          || (now - t.built > STAGE_EVERY && t.stage !== this.stage(s) && near())
          || (now - t.built > LIFE_EVERY && t.life !== this.life(s) && near());
        if (due && !this.dirty.includes(s.id)) this.dirty.push(s.id);
      }
      for (const [id, t] of this.towns) if (!alive.has(id)) this.remove(id, t);
      this.dirty = this.dirty.filter((id) => alive.has(id));
      this.dirty.sort((a, b) => {
        const A = w.sById.get(a)!, B = w.sById.get(b)!;
        return Math.hypot(A.x - cam.x, A.y - cam.y) - Math.hypot(B.x - cam.x, B.y - cam.y);
      });
      const rs = w.ruins.map((r) => `${r.id}`).join(',') + '|' + w.terrainVersion;
      if (rs !== this.ruinsSig) { this.ruinsSig = rs; this.buildRuins(); }
    }
    const t0 = performance.now();
    while (this.dirty.length && performance.now() - t0 < 6) {
      const s = w.sById.get(this.dirty.shift()!);
      if (s) this.build(s);
    }
  }

  /** Forget every town (the land changed): they are rebuilt over the next frames. */
  rebuild() { this.lastScan = -1e9; for (const t of this.towns.values()) t.sig = ''; this.ruinsSig = ''; }

  private remove(id: number, t: TownMesh) {
    this.group.remove(t.mesh, t.farMesh);
    t.mesh.geometry.dispose(); t.farMesh.geometry.dispose();
    for (const k of t.cells) this.built[k] = 0;
    this.towns.delete(id);
    this.refreshEmitters();
    this.onChange?.(t.x - 9, t.y - 9, t.x + 9, t.y + 9);
  }

  refreshEmitters() {
    this.emitters = [];
    for (const [id, t] of this.towns) this.emitters.push(...((this.detailed?.has(id) && this.detailed.emittersOf(id)) || t.emitters));
    this.emittersVersion++;
  }

  /** Hides the towns the village draws in detail (each frame; cheap unless the set changed). */
  syncDetailed() {
    const d = this.detailed;
    let sig = '';
    if (d) for (const id of this.towns.keys()) if (d.has(id)) sig += id + ',';
    if (sig === this.shownDetailed) return;
    this.shownDetailed = sig;
    for (const [id, t] of this.towns) { const on = !d?.has(id); t.mesh.visible = on && !this.far; t.farMesh.visible = on && this.far; }
    this.refreshEmitters();
  }

  /** Builds (or rebuilds) one town's mesh from its plan. */
  private build(s: Settlement) {
    const w = this.w, T = w.T;
    const old = this.towns.get(s.id);
    if (old) { this.group.remove(old.mesh, old.farMesh); old.mesh.geometry.dispose(); old.farMesh.geometry.dispose(); for (const k of old.cells) this.built[k] = 0; }
    const plan = townPlan(w, s);
    const st = styleOf(w, s);
    const g = new Geo();
    const cells: number[] = [];
    const emitters: Emitter[] = [];
    const ground = (x: number, z: number) => this.el.at(x, z);
    const cx = Math.floor(s.x), cy = Math.floor(s.y);
    const BW = T.W * CELLS;
    const mark = (gx: number, gy: number) => {
      const X = cx * CELLS + gx, Y = cy * CELLS + gy;
      if (X < 0 || Y < 0 || X >= BW || Y >= T.H * CELLS) return;
      const k = Y * BW + X;
      if (!this.built[k]) { this.built[k] = 1; cells.push(k); }
    };
    // streets: lanes along the cells the plan's people walk, among the buildings (the paths out to the fields
    // are the land's own roads and tracks, drawn by the terrain)
    const G = plan.grid;
    // a lane runs where it passes a building: beside a lot (the streets across open land are the tracks out)
    const lotCell = new Set<string>();
    for (const l of plan.lots) for (let y = 0; y < l.size; y++) for (let x = 0; x < l.size; x++) lotCell.add(`${l.gx + x},${l.gy + y}`);
    const byLot = (gx: number, gy: number) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (lotCell.has(`${gx + dx},${gy + dy}`)) return true;
      return false;
    };
    const isStreet = (gx: number, gy: number) => {
      if (gx < -G.off || gy < -G.off || gx >= G.span - G.off || gy >= G.span - G.off) return false;
      return G.street[(gy + G.off) * G.span + (gx + G.off)] === 1 && byLot(gx, gy);
    };
    const lane = 0.045 + (st.era >= 3 ? 0.012 : 0); // half a lane's width
    for (let k = 0; k < G.street.length; k++) {
      const gx = (k % G.span) - G.off, gy = ((k / G.span) | 0) - G.off;
      if (!isStreet(gx, gy)) continue;
      const xc = cx + (gx + 0.5) * C, zc = cy + (gy + 0.5) * C;
      if (ground(xc, zc) < 0.03) continue; // a ford or a bridge: the river is drawn
      g.anchor = [xc, ground(xc, zc), zc];
      const col = shade(st.street, 0.94 + 0.08 * hash(s.id + gx * 7, gy));
      g.drape(xc - lane, zc - lane, xc + lane, zc + lane, ground, 0.012, col);
      // and on to the next street cell east and south (each link drawn once)
      if (isStreet(gx + 1, gy)) g.drape(xc + lane, zc - lane, xc + C - lane, zc + lane, ground, 0.012, col);
      if (isStreet(gx, gy + 1)) g.drape(xc - lane, zc + lane, xc + lane, zc + C - lane, ground, 0.012, col);
      mark(gx, gy);
    }
    for (const l of plan.lots) {
      for (let y = 0; y < l.size; y++) for (let x = 0; x < l.size; x++) mark(l.gx + x, l.gy + y);
      const n = emitters.length;
      this.lot(g, l, plan, st, s, cx, cy, emitters);
      g.lit = 0;
      // a hearth keeps its household's hours (src/sim/routine.ts); a forge (strength over 1) its smith's working day
      const hc = hoursCode(householdHours(this.w, l.residents) ?? USUAL);
      for (let i = n; i < emitters.length; i++) if (emitters[i].strength <= 1) emitters[i].hours = hc;
    }
    if (countB(s, 'walls') > 0) this.walls(g, plan, st, s, countB(s, 'walls'));
    const mesh = new THREE.Mesh(g.geometry(), this.material);
    mesh.customDepthMaterial = this.depth;
    mesh.castShadow = this.shadows && !this.far;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.visible = !this.far;
    // the same town from afar: its walls and roofs, without what is under a pixel (windows, chimneys, fences, props)
    const farMesh = new THREE.Mesh(g.geometry(FAR_MIN), this.material);
    farMesh.castShadow = false; farMesh.receiveShadow = true; farMesh.matrixAutoUpdate = false;
    farMesh.visible = this.far;
    this.group.add(mesh, farMesh);
    this.towns.set(s.id, { mesh, farMesh, sig: this.sig(s), works: this.works(s), life: this.life(s), stage: this.stage(s), built: performance.now(), cells, emitters, x: s.x, y: s.y });
    this.refreshEmitters();
    this.shownDetailed = '?';
    if (this.detailed?.has(s.id)) this.detailed.request(s.id);
    this.onChange?.(cx - plan.R - 1, cy - plan.R - 1, cx + plan.R + 2, cy + plan.R + 2);
  }

  /** One lot of the plan: its building in the town's style. */
  private lot(g: Geo, l: Lot, plan: TownPlan, st: Style, s: Settlement, cx: number, cy: number, emitters: Emitter[]) {
    const X0 = cx + l.gx * C, Z0 = cy + l.gy * C, S = l.size * C;
    const h = (a: number, b: number) => hash(strHash(l.id) + s.id * 131, a * 17 + b);
    // lit after dark while someone of the household is still up, and before dawn once someone is (src/sim/routine.ts);
    // dark all night where no one of it sleeps at home tonight (away with an army, settlers or a caravan)
    g.lit = hoursCode(householdHours(this.w, l.residents));
    // which side the door faces: towards the lot's street cell
    let face: 'n' | 's' | 'e' | 'w' = 's';
    if (l.door !== undefined) {
      const dx = (l.door % plan.grid.span) - plan.grid.off, dy = ((l.door / plan.grid.span) | 0) - plan.grid.off;
      if (dx >= l.gx + l.size) face = 'e'; else if (dx < l.gx) face = 'w'; else if (dy < l.gy) face = 'n'; else face = 's';
    }
    const alongX = face === 'n' || face === 's'; // the ridge runs along the front
    const ground = (x: number, z: number) => this.el.at(x, z);
    /** A footprint inside the lot: its corners' ground decides the plinth and the floor. */
    const foot = (w0: number, d0: number, jit = 0.02) => {
      const ww = alongX ? w0 : d0, dd = alongX ? d0 : w0;
      const x0 = X0 + (S - ww) / 2 + (h(1, 1) - 0.5) * jit, z0 = Z0 + (S - dd) / 2 + (h(2, 2) - 0.5) * jit;
      const x1 = x0 + ww, z1 = z0 + dd;
      const hs = [ground(x0, z0), ground(x1, z0), ground(x0, z1), ground(x1, z1)];
      const lo = Math.min(...hs), hi = Math.max(...hs);
      g.anchor = [(x0 + x1) / 2, lo, (z0 + z1) / 2];
      return { x0, z0, x1, z1, lo, floor: hi + 0.006 };
    };
    const plinth = (f: { x0: number; z0: number; x1: number; z1: number; lo: number; floor: number }, c = st.plinth) => {
      if (f.floor - f.lo > 0.012) g.box(f.x0 - 0.005, f.lo - 0.03, f.z0 - 0.005, f.x1 + 0.005, f.floor, f.z1 + 0.005, c);
    };
    /** A door on the front wall, in the realm's colours. */
    const door = (f: { x0: number; z0: number; x1: number; z1: number; floor: number }, dh = 0.05) => {
      const dw = 0.028, e = 0.003;
      const xm = (f.x0 + f.x1) / 2, zm = (f.z0 + f.z1) / 2;
      if (face === 's') g.box(xm - dw / 2, f.floor, f.z1, xm + dw / 2, f.floor + dh, f.z1 + e, st.door);
      else if (face === 'n') g.box(xm - dw / 2, f.floor, f.z0 - e, xm + dw / 2, f.floor + dh, f.z0, st.door);
      else if (face === 'e') g.box(f.x1, f.floor, zm - dw / 2, f.x1 + e, f.floor + dh, zm + dw / 2, st.door);
      else g.box(f.x0 - e, f.floor, zm - dw / 2, f.x0, f.floor + dh, zm + dw / 2, st.door);
    };
    /** Walls and a roof: gabled, or flat with a parapet where it is hot and dry. */
    const house = (f: ReturnType<typeof foot>, height: number, wall: RGB, roof: RGB, pitch = st.pitch) => {
      plinth(f);
      g.box(f.x0, f.floor - 0.004, f.z0, f.x1, f.floor + height, f.z1, wall, pitch === 0 ? 1 : 0, pitch === 0 ? shade(wall, 0.93) : undefined);
      const span = alongX ? f.z1 - f.z0 : f.x1 - f.x0;
      if (pitch > 0) g.gable(f.x0, f.z0, f.x1, f.z1, f.floor + height, (span / 2) * pitch, alongX, roof, wall);
      else { // parapet
        const p = 0.012, t = 0.008, y = f.floor + height;
        g.box(f.x0, y, f.z0, f.x1, y + p, f.z0 + t, wall); g.box(f.x0, y, f.z1 - t, f.x1, y + p, f.z1, wall);
        g.box(f.x0, y, f.z0, f.x0 + t, y + p, f.z1, wall); g.box(f.x1 - t, y, f.z0, f.x1, y + p, f.z1, wall);
      }
      door(f);
      return f.floor + height;
    };
    const chimney = (x: number, z: number, y0: number, y1: number, strength: number) => {
      g.box(x - 0.012, y0, z - 0.012, x + 0.012, y1, z + 0.012, st.era >= 2 ? st.stone : st.plinth);
      if (strength > 0) emitters.push({ x, y: y1 + 0.01, z, strength });
    };
    const home = l.present.length > 0; // someone is at home: the hearth is lit
    const flag = (x: number, z: number, y: number, hgt: number) => {
      g.box(x - 0.004, y, z - 0.004, x + 0.004, y + hgt, z + 0.004, st.timber);
      g.poly([[x, y + hgt, z], [x + 0.07, y + hgt - 0.015, z], [x, y + hgt - 0.04, z]], [0, 0, 1], st.trim);
      g.poly([[x, y + hgt, z], [x + 0.07, y + hgt - 0.015, z], [x, y + hgt - 0.04, z]], [0, 0, -1], shade(st.trim, 0.8));
    };

    switch (l.kind) {
      case 'plaza': {
        const f = foot(S - 0.06, S - 0.06, 0);
        g.drape(f.x0, f.z0, f.x1, f.z1, ground, 0.016, st.paving);
        const xm = (f.x0 + f.x1) / 2, zm = (f.z0 + f.z1) / 2, y = ground(xm, zm);
        g.anchor = [xm, y, zm];
        if (st.era === 0) { g.cyl(xm, zm, 0.035, y, y + 0.012, st.plinth, 8, lin(0x3a2c22)); break; } // a fire pit
        g.cyl(xm, zm, 0.032, y, y + 0.028, st.stone, 8, lin(0x2e4a5a)); // the well
        if (st.era >= 1 && !st.hot) {
          g.box(xm - 0.03, y + 0.028, zm - 0.004, xm - 0.024, y + 0.075, zm + 0.004, st.timber);
          g.box(xm + 0.024, y + 0.028, zm - 0.004, xm + 0.03, y + 0.075, zm + 0.004, st.timber);
          g.gable(xm - 0.04, zm - 0.025, xm + 0.04, zm + 0.025, y + 0.075, 0.025, true, st.roof, st.timber, 0.004);
        }
        break;
      }
      case 'dwelling': {
        const e = l.estate ?? 1;
        if (e >= 3 && l.size >= 2) { // a manor: a main house and a wing around a yard, with a garden
          const f = foot(S * 0.62, S * 0.3);
          const top = house(f, 0.15, st.era >= 3 ? st.wall2 : st.wall, st.roof);
          // the wing
          const wing = foot(S * 0.26, S * 0.5);
          const off = alongX ? { dx: -S * 0.2, dz: 0 } : { dx: 0, dz: -S * 0.2 };
          const wf = { ...wing, x0: wing.x0 + off.dx, x1: wing.x1 + off.dx, z0: wing.z0 + off.dz, z1: wing.z1 + off.dz };
          house(wf, 0.1, st.wall, st.roof);
          chimney(f.x1 - 0.04, f.z0 + 0.05, top - 0.02, top + 0.07, home ? 1 : 0);
          const gx = X0 + S * 0.62, gz = Z0 + S * 0.62;
          g.drape(gx, gz, gx + S * 0.3, gz + S * 0.3, ground, 0.008, lin(0x5d7f3a));
          break;
        }
        if (st.era === 0 && !st.hot) { // round huts of wattle and thatch
          const n = e >= 2 ? 2 : 1;
          for (let k = 0; k < n; k++) {
            const r = e >= 2 ? 0.075 : 0.085;
            const x = X0 + S / 2 + (n > 1 ? (k ? 0.06 : -0.06) : (h(3, k) - 0.5) * 0.03), z = Z0 + S / 2 + (n > 1 ? (k ? -0.04 : 0.05) : (h(4, k) - 0.5) * 0.03);
            const y = ground(x, z);
            g.anchor = [x, y, z];
            g.cyl(x, z, r, y - 0.02, y + 0.06, st.wall, 9);
            g.cone(x, z, r + 0.02, y + 0.06, 0.1, st.thatch, 9);
            if (home && k === 0) emitters.push({ x, y: y + 0.16, z, strength: 0.6 });
          }
          break;
        }
        const big = e >= 2;
        const f = foot(big ? 0.24 : 0.2, big ? 0.17 : 0.15);
        const storeys = big && st.era >= 2 ? 2 : 1;
        const top = house(f, (storeys === 2 ? 0.15 : 0.085) + (st.era >= 4 ? 0.04 : 0), h(5, 5) < 0.5 ? st.wall : st.wall2, h(6, 6) < 0.7 ? st.roof : st.roof2);
        if (st.era >= 1 && !st.hot) chimney(f.x0 + 0.04, (f.z0 + f.z1) / 2, top - 0.01, top + 0.06 + (st.cold ? 0.02 : 0), home ? 1 : 0);
        else if (home) emitters.push({ x: (f.x0 + f.x1) / 2, y: top + 0.02, z: (f.z0 + f.z1) / 2, strength: 0.4 });
        break;
      }
      case 'keep': {
        if (st.era < 2) { // a chieftain's hall and a timber watchtower
          const f = foot(S * 0.7, S * 0.36);
          const top = house(f, 0.11, st.wall, st.era === 0 ? st.thatch : st.roof, Math.max(st.pitch, 0.9));
          const tx = X0 + S * 0.82, tz = Z0 + S * 0.82, ty = ground(tx, tz);
          g.anchor = [tx, ty, tz];
          g.box(tx - 0.04, ty - 0.02, tz - 0.04, tx + 0.04, ty + 0.26, tz + 0.04, st.timber);
          g.hip(tx - 0.05, tz - 0.05, tx + 0.05, tz + 0.05, ty + 0.26, 0.06, st.roof);
          flag(tx, tz, ty + 0.32, 0.1);
          if (home) emitters.push({ x: (f.x0 + f.x1) / 2, y: top + 0.08, z: (f.z0 + f.z1) / 2, strength: 0.8 });
          break;
        }
        // a stone keep with corner turrets, flying the realm's colours
        const f = foot(S * 0.56, S * 0.56, 0);
        plinth(f, st.stone);
        const H = 0.32 + (st.era >= 4 ? 0.08 : 0);
        g.box(f.x0, f.floor - 0.004, f.z0, f.x1, f.floor + H, f.z1, st.stone, 1, shade(st.stone, 0.85));
        const cr = 0.018;
        for (let k = 0; k < 4; k++) { // crenellations along each side
          for (let t = 0; t < 5; t++) {
            const u = f.x0 + ((t + 0.5) / 5) * (f.x1 - f.x0), v = f.z0 + ((t + 0.5) / 5) * (f.z1 - f.z0);
            const [x, z] = k === 0 ? [u, f.z0 + 0.008] : k === 1 ? [u, f.z1 - 0.008] : k === 2 ? [f.x0 + 0.008, v] : [f.x1 - 0.008, v];
            g.box(x - cr / 2, f.floor + H, z - cr / 2, x + cr / 2, f.floor + H + 0.02, z + cr / 2, st.stone);
          }
        }
        for (const [x, z] of [[f.x0, f.z0], [f.x1, f.z0], [f.x0, f.z1], [f.x1, f.z1]]) {
          g.cyl(x, z, 0.04, f.floor - 0.02, f.floor + H + 0.06, shade(st.stone, 0.95), 8);
          g.cone(x, z, 0.05, f.floor + H + 0.06, 0.08, st.trim, 8);
        }
        door(f, 0.07);
        flag((f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2, f.floor + H, 0.14);
        if (home) emitters.push({ x: f.x0 + 0.06, y: f.floor + H + 0.03, z: f.z1 - 0.06, strength: 0.6 });
        break;
      }
      case 'longhouse': {
        if (st.era >= 2) { // a row of townhouses where the poorer families share
          for (let k = 0; k < 2; k++) {
            const f = foot(S * 0.8, S * 0.3);
            const off = (k - 0.5) * S * 0.42;
            const ff = alongX ? { ...f, z0: f.z0 + off, z1: f.z1 + off } : { ...f, x0: f.x0 + off, x1: f.x1 + off };
            house(ff, 0.17 + (st.era >= 4 ? 0.05 : 0), k ? st.wall2 : st.wall, st.roof);
          }
          if (home) emitters.push({ x: X0 + S * 0.3, y: ground(X0 + S * 0.3, Z0 + S * 0.5) + 0.3, z: Z0 + S * 0.5, strength: 0.7 });
          break;
        }
        const f = foot(S * 0.84, S * 0.38);
        const top = house(f, 0.09, st.wall, st.era === 0 ? st.thatch : st.roof, st.hot ? 0 : Math.max(st.pitch, 1.0));
        if (home) emitters.push({ x: (f.x0 + f.x1) / 2, y: top + 0.1, z: (f.z0 + f.z1) / 2, strength: 0.8 });
        break;
      }
      case 'house': { // a communal house, counted in the town's housing
        const f = foot(0.22, 0.2);
        const top = house(f, st.era >= 2 ? 0.16 + (st.era >= 4 ? 0.05 : 0) : 0.09, st.wall2, st.era === 0 ? st.thatch : st.roof);
        if (home) emitters.push({ x: f.x1 - 0.04, y: top + 0.06, z: (f.z0 + f.z1) / 2, strength: 0.6 });
        break;
      }
      case 'tents': { // those the town has no room for
        const canvas = lin(0xd3c6a8);
        for (let k = 0; k < Math.min(3, Math.max(1, Math.ceil(l.residents.length / 2))); k++) {
          const x = X0 + S * (0.28 + 0.44 * h(7, k)), z = Z0 + S * (0.28 + 0.44 * h(8, k)), y = ground(x, z);
          g.anchor = [x, y, z];
          g.cone(x, z, 0.05, y - 0.01, 0.07, shade(canvas, 0.9 + 0.15 * h(9, k)), 6);
        }
        break;
      }
      case 'site': { // a building going up: its walls as high as the work done, in scaffolding
        const p = Math.max(0.05, Math.min(1, l.progress ?? 0));
        const f = foot(S * 0.7, S * 0.6, 0);
        plinth(f, st.plinth);
        g.drape(f.x0, f.z0, f.x1, f.z1, ground, 0.01, lin(0x8b7656));
        const H = (l.size >= 2 ? 0.2 : 0.1) * p, t = 0.016;
        const wall = st.era >= 2 ? st.stone : st.wall;
        g.box(f.x0, f.floor, f.z0, f.x1, f.floor + H, f.z0 + t, wall); g.box(f.x0, f.floor, f.z1 - t, f.x1, f.floor + H, f.z1, wall);
        g.box(f.x0, f.floor, f.z0, f.x0 + t, f.floor + H * 0.7, f.z1, wall); g.box(f.x1 - t, f.floor, f.z0, f.x1, f.floor + H, f.z1, wall);
        const ph = (l.size >= 2 ? 0.22 : 0.12) * Math.min(1, p + 0.35);
        for (const [x, z] of [[f.x0 - 0.01, f.z0 - 0.01], [f.x1 + 0.01, f.z0 - 0.01], [f.x0 - 0.01, f.z1 + 0.01], [f.x1 + 0.01, f.z1 + 0.01]]) g.box(x - 0.003, f.floor, z - 0.003, x + 0.003, f.floor + ph, z + 0.003, lin(0x7a5a3a));
        g.box(f.x0 - 0.012, f.floor + ph * 0.6, f.z1 + 0.006, f.x1 + 0.012, f.floor + ph * 0.6 + 0.005, f.z1 + 0.016, lin(0x7a5a3a));
        // materials waiting: stone blocks and timber
        g.box(f.x1 + 0.005, f.floor, f.z0 + 0.01, f.x1 + 0.04, f.floor + 0.02, f.z0 + 0.05, st.stone);
        g.box(f.x0 - 0.045, f.floor, f.z0 + 0.02, f.x0 - 0.005, f.floor + 0.012, f.z0 + 0.09, lin(0x8a6440));
        break;
      }
      case 'building': this.publicBuilding(g, l, st, foot, house, chimney, flag, door, X0, Z0, S, home, emitters); break;
    }
  }

  private publicBuilding(
    g: Geo, l: Lot, st: Style,
    foot: (w: number, d: number, j?: number) => { x0: number; z0: number; x1: number; z1: number; lo: number; floor: number },
    house: (f: { x0: number; z0: number; x1: number; z1: number; lo: number; floor: number }, h: number, wall: RGB, roof: RGB, pitch?: number) => number,
    chimney: (x: number, z: number, y0: number, y1: number, s: number) => void,
    flag: (x: number, z: number, y: number, h: number) => void,
    door: (f: { x0: number; z0: number; x1: number; z1: number; floor: number }, h?: number) => void,
    X0: number, Z0: number, S: number, home: boolean, emitters: Emitter[],
  ) {
    const ground = (x: number, z: number) => this.el.at(x, z);
    const columns = (f: { x0: number; z0: number; x1: number; z1: number; floor: number }, H: number, n: number, c: RGB) => {
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        for (const z of [f.z0 + 0.012, f.z1 - 0.012]) g.cyl(f.x0 + t * (f.x1 - f.x0), z, 0.008, f.floor, f.floor + H, c, 6);
      }
    };
    switch (l.type) {
      case 'granary': {
        if (st.era >= 3) { const f = foot(0.24, 0.18); house(f, 0.11, st.wall2, st.roof); break; }
        for (let k = 0; k < 2; k++) { // round silos
          const x = X0 + S * (k ? 0.68 : 0.32), z = Z0 + S * (k ? 0.4 : 0.6), y = ground(x, z);
          g.anchor = [x, y, z];
          g.cyl(x, z, 0.06, y - 0.02, y + 0.1, st.era >= 1 ? st.wall2 : st.wall, 9);
          g.cone(x, z, 0.075, y + 0.1, st.hot ? 0.04 : 0.08, st.era === 0 ? st.thatch : st.roof, 9);
        }
        break;
      }
      case 'workshop': {
        const f = foot(0.24, 0.18);
        const top = house(f, 0.09, st.wall, st.era === 0 ? st.thatch : st.roof2);
        chimney(f.x1 - 0.035, f.z0 + 0.04, top - 0.03, top + 0.1, 1.2); // the forge: smoke whenever the town has a workshop
        break;
      }
      case 'market': {
        const f = foot(S * 0.86, S * 0.86, 0);
        g.drape(f.x0, f.z0, f.x1, f.z1, ground, 0.014, st.paving);
        if (st.era >= 3) { // a covered market hall on columns
          const H = 0.11;
          columns(f, H, 5, st.stone);
          g.hip(f.x0, f.z0, f.x1, f.z1, f.floor + H, 0.08, st.roof);
          break;
        }
        const awn = [st.trim, lin(0xb8452f), lin(0xd8b240), lin(0x3f7fa8), lin(0xe8e0cc), st.trim];
        for (let k = 0; k < 6; k++) { // stalls with coloured awnings
          const x = f.x0 + 0.06 + (k % 3) * ((f.x1 - f.x0 - 0.12) / 2), z = f.z0 + 0.09 + Math.floor(k / 3) * (f.z1 - f.z0 - 0.18);
          const y = ground(x, z);
          g.anchor = [x, y, z];
          g.box(x - 0.035, y, z - 0.02, x + 0.035, y + 0.03, z + 0.02, lin(0x7a5a3a));
          g.poly([[x - 0.045, y + 0.065, z - 0.03], [x + 0.045, y + 0.065, z - 0.03], [x + 0.045, y + 0.05, z + 0.035], [x - 0.045, y + 0.05, z + 0.035]], [0, 1, 0.3], awn[k]);
          for (const px of [x - 0.04, x + 0.04]) g.box(px - 0.003, y, z - 0.03, px + 0.003, y + 0.065, z - 0.024, st.timber);
        }
        break;
      }
      case 'temple': {
        if (st.era === 0) { // a ring of standing stones around an altar
          const xm = X0 + S / 2, zm = Z0 + S / 2, y = ground(xm, zm);
          g.anchor = [xm, y, zm];
          for (let k = 0; k < 9; k++) {
            const a = (k / 9) * Math.PI * 2, x = xm + Math.cos(a) * S * 0.33, z = zm + Math.sin(a) * S * 0.33, yy = ground(x, z);
            g.obox(x, z, 0.03, 0.02, yy - 0.02, yy + 0.07 + 0.02 * Math.sin(k * 3.1), a + Math.PI / 2, lin(0x9a9488));
          }
          g.box(xm - 0.03, y, zm - 0.02, xm + 0.03, y + 0.03, zm + 0.02, lin(0x8d877b));
          break;
        }
        if (st.era === 1) { // a timber shrine raised on a platform under a tall roof
          const f = foot(S * 0.62, S * 0.42);
          g.box(f.x0 - 0.02, f.lo - 0.02, f.z0 - 0.02, f.x1 + 0.02, f.floor + 0.025, f.z1 + 0.02, st.plinth);
          const ff = { ...f, floor: f.floor + 0.025 };
          house(ff, 0.11, st.wall2, mix(st.roof, st.trim, 0.3), Math.max(1.2, st.pitch)); // its roof touched with the realm's colours
          break;
        }
        const f = foot(S * 0.7, S * 0.46);
        g.box(f.x0 - 0.03, f.lo - 0.02, f.z0 - 0.03, f.x1 + 0.03, f.floor + 0.02, f.z1 + 0.03, st.stone); // steps
        const ff = { ...f, floor: f.floor + 0.02 };
        if (st.era === 2) { // columns around a hall under a pediment
          columns(ff, 0.14, 6, lin(0xe6dfcf));
          g.box(ff.x0 + 0.03, ff.floor, ff.z0 + 0.03, ff.x1 - 0.03, ff.floor + 0.14, ff.z1 - 0.03, st.wall);
          g.gable(ff.x0, ff.z0, ff.x1, ff.z1, ff.floor + 0.14, 0.06, true, st.roof, lin(0xe6dfcf));
          break;
        }
        // a great hall with a dome where it is hot, a spire elsewhere
        const H = 0.2 + (st.era >= 4 ? 0.05 : 0);
        house(ff, H, st.wall, st.roof, st.hot ? 0 : 0.9);
        const tx = st.hot ? (ff.x0 + ff.x1) / 2 : ff.x0 + 0.06, tz = (ff.z0 + ff.z1) / 2;
        if (st.hot) g.dome(tx, tz, 0.09, ff.floor + H, lin(0xd9cdb0));
        else {
          g.box(tx - 0.05, ff.floor, tz - 0.05, tx + 0.05, ff.floor + H + 0.16, tz + 0.05, st.stone);
          g.hip(tx - 0.055, tz - 0.055, tx + 0.055, tz + 0.055, ff.floor + H + 0.16, 0.2, st.cold ? lin(0x44505a) : st.roof);
        }
        break;
      }
      case 'library': {
        const f = foot(S * 0.62, S * 0.42);
        if (st.era >= 3) {
          plinth(f);
          g.box(f.x0 + 0.02, f.floor, f.z0 + 0.02, f.x1 - 0.02, f.floor + 0.14, f.z1 - 0.02, st.wall);
          columns(f, 0.14, 6, lin(0xe6dfcf));
          g.box(f.x0, f.floor + 0.14, f.z0, f.x1, f.floor + 0.155, f.z1, lin(0xd8d0c0), 1);
          g.dome((f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2, 0.08, f.floor + 0.155, lin(0x7f97a8));
        } else house(f, 0.12, st.wall2, st.roof);
        break;
      }
      case 'barracks': {
        const f = foot(S * 0.84, S * 0.3);
        const top = house(f, 0.09, st.era >= 3 ? st.stone : st.wall, st.roof2);
        // the drill yard, fenced, with the realm's flag
        const yx = X0 + S * 0.08, yz = alongXFace(f, Z0, S);
        g.drape(yx, yz, yx + S * 0.84, yz + S * 0.32, ground, 0.01, lin(0x9c8a6c));
        flag(yx + S * 0.8, yz + S * 0.3, ground(yx + S * 0.8, yz + S * 0.3), 0.16);
        void top;
        break;
      }
      case 'aqueduct': { // arches carrying a channel across the lot
        const y0 = Math.max(ground(X0, Z0 + S / 2), ground(X0 + S, Z0 + S / 2));
        const top = y0 + 0.16;
        for (let k = 0; k <= 4; k++) {
          const x = X0 + (k / 4) * S, z = Z0 + S / 2, y = ground(x, z);
          g.anchor = [x, y, z];
          g.box(x - 0.018, y - 0.03, z - 0.025, x + 0.018, top, z + 0.025, st.stone);
        }
        g.anchor = [X0 + S / 2, y0, Z0 + S / 2];
        g.box(X0 - 0.02, top, Z0 + S / 2 - 0.03, X0 + S + 0.02, top + 0.03, Z0 + S / 2 + 0.03, shade(st.stone, 1.05));
        break;
      }
      default: { const f = foot(0.22, 0.18); house(f, 0.1, st.wall, st.roof); }
    }
    void chimney; void door; void home; void emitters;
    function alongXFace(f: { z0: number; z1: number }, z0: number, s: number) { return f.z1 + 0.02 > z0 + s * 0.6 ? z0 + s * 0.02 : f.z1 + 0.02; }
    function plinth(f: { x0: number; z0: number; x1: number; z1: number; lo: number; floor: number }) {
      if (f.floor - f.lo > 0.012) g.box(f.x0 - 0.005, f.lo - 0.03, f.z0 - 0.005, f.x1 + 0.005, f.floor, f.z1 + 0.005, st.plinth);
    }
  }

  /** The town's walls: a ring around its buildings, with towers, and gates where its roads leave. */
  private walls(g: Geo, plan: TownPlan, st: Style, s: Settlement, n: number) {
    const T = this.w.T;
    const cx = Math.floor(s.x), cy = Math.floor(s.y);
    const ox = cx + (plan.lots[0] ? (plan.lots[0].gx + 1) * C : 0.5), oz = cy + (plan.lots[0] ? (plan.lots[0].gy + 1) * C : 0.5);
    let R = 0.6;
    for (const l of plan.lots) {
      if (l.kind === 'plaza') continue;
      for (const [x, z] of [[l.gx, l.gy], [l.gx + l.size, l.gy], [l.gx, l.gy + l.size], [l.gx + l.size, l.gy + l.size]]) R = Math.max(R, Math.hypot(cx + x * C - ox, cy + z * C - oz));
    }
    R += 0.12;
    const stone = st.era >= 2;
    const H = (stone ? 0.13 : 0.11) * (n > 1 ? 1.35 : 1), th = stone ? 0.045 : 0.025;
    const col = stone ? st.stone : lin(0x6e5236);
    const seg = Math.max(16, Math.round(R * 14));
    const ground = (x: number, z: number) => this.el.at(x, z);
    const pt = (k: number) => { const a = (k / seg) * Math.PI * 2; return [ox + Math.cos(a) * R, oz + Math.sin(a) * R] as [number, number]; };
    const onRoad = (x: number, z: number) => { const i = T.idx(Math.floor(x), Math.floor(z)); return i >= 0 && i < T.N && T.road[i] > 0.35; };
    for (let k = 0; k < seg; k++) {
      const [x0, z0] = pt(k), [x1, z1] = pt(k + 1);
      const xm = (x0 + x1) / 2, zm = (z0 + z1) / 2;
      const y = ground(xm, zm);
      if (y < 0.03) continue; // no wall in the water
      g.anchor = [xm, y, zm];
      const a = Math.atan2(z1 - z0, x1 - x0), len = Math.hypot(x1 - x0, z1 - z0) + th * 0.6;
      const lo = Math.min(ground(x0, z0), ground(x1, z1)) - 0.03;
      const gate = onRoad(xm, zm) && k % 2 === 0;
      if (gate) { // a gateway: two towers and the road between them
        for (const t of [-0.42, 0.42]) {
          const gx = xm + Math.cos(a) * len * t, gz = zm + Math.sin(a) * len * t;
          g.obox(gx, gz, th * 2, th * 2, lo, y + H * 1.35, a, shade(col, 0.95));
        }
        g.obox(xm, zm, len, th * 1.2, y + H * 0.95, y + H * 1.2, a, col);
        continue;
      }
      g.obox(xm, zm, len, th, lo, y + H, a, col);
      if (!stone) for (let t = -2; t <= 2; t++) { // a palisade's pointed stakes
        const px = xm + Math.cos(a) * len * t * 0.2, pz = zm + Math.sin(a) * len * t * 0.2;
        g.cone(px, pz, th * 0.6, y + H, 0.03, col, 4);
      } else for (let t = -1; t <= 1; t++) { // battlements
        const px = xm + Math.cos(a) * len * t * 0.33, pz = zm + Math.sin(a) * len * t * 0.33;
        g.obox(px, pz, len * 0.16, th * 1.05, y + H, y + H + 0.018, a, col);
      }
      if (k % 4 === 0) { // towers
        if (stone) { g.cyl(x0, z0, th * 1.4, lo, y + H + 0.05, shade(col, 0.95), 8); if (n > 1) g.cone(x0, z0, th * 1.7, y + H + 0.05, 0.07, st.trim, 8); }
        else g.obox(x0, z0, th * 2.4, th * 2.4, lo, y + H + 0.06, a, shade(col, 0.9));
      }
    }
  }

  /** Ruins of fallen towns: broken walls of the houses that stood there. */
  private buildRuins() {
    if (this.ruinsMesh) { this.group.remove(this.ruinsMesh); this.ruinsMesh.geometry.dispose(); this.ruinsMesh = null; }
    if (!this.w.ruins.length) return;
    const g = new Geo();
    const stone = lin(0x9a948a), dark = lin(0x6e6a62);
    for (const r of this.w.ruins) {
      const n = 6 + Math.floor(hash(r.id, 1) * 6);
      for (let k = 0; k < n; k++) {
        const a = hash(r.id, k * 3 + 2) * Math.PI * 2, d = 0.15 + hash(r.id, k * 3 + 3) * 0.55;
        const x = r.x + Math.cos(a) * d, z = r.y + Math.sin(a) * d, y = this.el.at(x, z);
        if (y < 0.03) continue;
        g.anchor = [x, y, z];
        const L = 0.08 + 0.1 * hash(r.id, k * 3 + 4), Hh = 0.02 + 0.06 * hash(r.id, k * 3 + 5);
        g.obox(x, z, L, 0.018, y - 0.02, y + Hh, a, k % 3 ? stone : dark);
        if (k % 2) g.obox(x + Math.cos(a + 1.57) * L * 0.4, z + Math.sin(a + 1.57) * L * 0.4, L * 0.7, 0.018, y - 0.02, y + Hh * 0.6, a + 1.57, stone);
      }
    }
    const mesh = new THREE.Mesh(g.geometry(), this.material);
    mesh.customDepthMaterial = this.depth;
    mesh.castShadow = this.shadows && !this.far; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    this.ruinsMesh = mesh;
    this.group.add(mesh);
  }

  /** Whether a point stands on a building, square or street. */
  isBuilt(x: number, y: number) {
    const X = Math.floor(x * CELLS), Y = Math.floor(y * CELLS), BW = this.w.T.W * CELLS;
    if (X < 0 || Y < 0 || X >= BW || Y >= this.w.T.H * CELLS) return false;
    return this.built[Y * BW + X] === 1;
  }

  /** How many triangles the towns hold (for the stats). */
  get triangles() { let n = 0; for (const t of this.towns.values()) n += (this.far ? t.farMesh : t.mesh).geometry.attributes.position.count / 3; return n; }

  dispose() {
    for (const t of this.towns.values()) { t.mesh.geometry.dispose(); t.farMesh.geometry.dispose(); }
    this.ruinsMesh?.geometry.dispose();
    this.material.dispose();
    this.depth.dispose();
  }
}
