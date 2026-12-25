// ─── The village: early-era towns in full detail ───────────────────────────
// The vertical slice of GENESIS's new look: towns of the first two eras (wattle, daub, timber and thatch) built as
// detailed, textured architecture when the camera is close. Everything still stands for what the simulation holds
// (the town plan, src/sim/townplan.ts): each household's home, each public building, the construction site at its
// progress, the chieftain's hall where the ruler lives, the green with its well or fire, the palisade when built.
//
// What changed from the plain towns (towns.ts, still used from afar and for later eras):
// - Organic layout: each building keeps its lot but is shifted and turned (towards its street door, with a little
//   of its own), sized by its household's estate and a hash, so no two are alike or in rows.
// - Real construction, in metres, with physically based materials (CC0 textures, see ASSET_LICENSES.md): stone
//   footings, daub walls in a timber frame with braces, plank doors in frames, shuttered windows, thick thatch with
//   eaves, verges and a ridge, stone chimneys; round houses with cone roofs in the first era.
// - Yards: wattle fences around kitchen gardens, woodpiles under the eaves, chopping blocks, barrels, buckets,
//   baskets (scanned models, instanced, two levels of detail).
// - Ground: lanes, yards and the green as worn earth in a decal textured with the terrain's own dirt, with
//   ragged edges; the lanes curve through the plan's street cells.
// - The palisade follows the town's own outline (a smoothed hull of its buildings), not a circle.
//
// One merged mesh per material per town, rebuilt when the town's plan changes (towns.ts decides when and passes
// the plan), nearest first within a time budget; props are instanced across the towns shown.

import * as THREE from 'three';
import type { World } from '../../sim/world';
import { Biome, type Settlement } from '../../sim/types';
import { CELLS, townPlan, type Lot, type TownPlan } from '../../sim/townplan';
import { eraOf } from '../../sim/tech';
import { countB } from '../../sim/economy';
import type { Elevation } from './elevation';
import { Mesher, type RGB, type V3 } from './mesher';
import { METRE, type AssetSet, type MaterialId } from './assets';
import type { Emitter } from './towns';
import { USUAL, householdHours, hoursCode, HOURS_GLSL } from '../../sim/routine';

const C = 1 / CELLS; // a cell, in tiles
const CELL_M = C / METRE; // a cell, in metres (12)

function hash(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const strHash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const lin = (hex: number): RGB => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mixc = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const W1: RGB = [1, 1, 1];

/** Which towns the village draws: the first two eras (the vertical slice). */
export function villageEra(w: World, s: Settlement) {
  const f = w.fById.get(s.faction);
  return f ? eraOf(f.techs) : 0;
}

/** The materials a village uses, beyond the asset library's: window glass (lit at night), cloth, dark openings. */
const EXTRA = ['window', 'cloth', 'dark'] as const;
type Mat = MaterialId | typeof EXTRA[number];

/** A lot as built: its centre and size (tiles), its front step and its kitchen garden (world, tiles), and what stands there. */
interface Placed { x: number; z: number; r: number; door: [number, number] | null; garden: [number, number][] | null; kind: string }

/**
 * A town's outline: a smoothed ring around its buildings (K radii about a centre, in tiles), and where its roads
 * leave it (the ring's parameter t, 0 to K, of each).
 */
interface Outline { ox: number; oz: number; K: number; Rs: number[]; pt: (t: number) => [number, number]; gates: number[]; radius: number }

/** A prop placed in a town: a model from the library, where, turned and scaled. */
interface Prop { model: string; x: number; y: number; z: number; yaw: number; s: number }

interface VillageMesh {
  group: THREE.Group;
  props: Prop[];
  emitters: Emitter[];
  x: number; y: number;
  tris: number;
  built: number;
  decal: THREE.Mesh | null;
  decalTex: THREE.CanvasTexture | null;
  /** The town's ring (centre and radius, tiles): inside it the land's own road lines give way to the lanes. */
  ring: [number, number, number];
  /** The ground decal's image (lanes, yards, gardens) and where it lies, and the buildings' footprints (x, z, r). */
  mask: { data: Uint8ClampedArray; x0: number; z0: number; span: number; px: number } | null;
  feet: [number, number, number][];
}

/** How a town builds (its era, climate and realm's colour). */
interface Style { era: number; cold: boolean; hot: boolean; hue: number; door: RGB; cloth: RGB; daub: RGB[]; thatch: RGB }

function styleOf(w: World, s: Settlement): Style {
  const T = w.T, i = T.idx(Math.floor(s.x), Math.floor(s.y));
  const f = w.fById.get(s.faction);
  const b = T.biome[i] as Biome;
  const temp = T.temp[i] + w.climate.temp * 0.3;
  const hot = (b === Biome.Desert || b === Biome.Savanna || (temp > 0.72 && T.moist[i] < 0.45));
  const cold = !hot && (b === Biome.Tundra || b === Biome.Taiga || b === Biome.Snow || temp < 0.32);
  const hue = f?.hue ?? 30;
  const realm = new THREE.Color().setHSL(hue / 360, 0.5, 0.32);
  return {
    era: f ? eraOf(f.techs) : 0, cold, hot, hue,
    door: mixc([realm.r, realm.g, realm.b], W1, 0.25),
    cloth: [realm.r * 2.2, realm.g * 2.2, realm.b * 2.2],
    // daub in the colours of the local clay: cream, ochre, grey (multiplying the texture's own)
    // limewash over the daub: cream, buff, a pale ochre, now and then a weathered grey (multiplying the plaster's own)
    daub: hot ? [lin(0xf4dcb8), lin(0xeac39a), lin(0xf8e8d0)] : [lin(0xfff4e0), lin(0xf6e2c0), lin(0xf0d4a8), lin(0xe8e2d6)],
    // straw: golden when fresh, weathering to a warm brown (the texture is grey-brown)
    thatch: hot ? lin(0xffe0a8) : lin(0xf4c98a),
  };
}

export class Village {
  group = new THREE.Group();
  private towns = new Map<number, VillageMesh>();
  private queue: number[] = [];
  private mats: Record<Mat, THREE.MeshStandardMaterial>;
  private propMeshes = new Map<string, THREE.InstancedMesh[]>();
  private propsSig = '';
  shadows: boolean;
  /** Towns waiting to be (re)built. */
  get pending() { return this.queue.length; }
  /** Triangles in the towns shown. */
  triangles = 0;
  /** Bumped whenever a town is built or dropped (its smoke's emitters change). */
  version = 0;

  private rs = { s: 0, L: 0 };
  constructor(private w: World, private el: Elevation, private A: AssetSet, private uniforms: Record<string, THREE.IUniform>, shadows: boolean) {
    this.shadows = shadows;
    const m = A.materials;
    const snowy = (mat: THREE.MeshStandardMaterial, key: string) => { mat.userData = {}; return this.patchWeather(mat, key); };
    this.mats = {
      thatch: snowy(m.thatch.clone(), 'thatch'), daub: snowy(m.daub.clone(), 'daub'), lime: snowy(m.lime.clone(), 'lime'),
      timber: snowy(m.timber.clone(), 'timber'), planks: snowy(m.planks.clone(), 'planks'), stone: snowy(m.stone.clone(), 'stone'),
      bark: snowy(m.bark.clone(), 'bark'), pinebark: snowy(m.pinebark.clone(), 'pinebark'),
      window: this.windowMaterial(),
      cloth: snowy(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }), 'cloth'),
      dark: new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 0.9, metalness: 0 }),
    };
    this.mats.thatch.side = THREE.DoubleSide;
    this.mats.thatch.normalScale.set(1.4, 1.4);
  }

  /**
   * Snow settles on the faces turned up in a cold winter (as on the plain towns' roofs), and rain darkens and wets
   * every surface: the same weather the terrain shows.
   */
  private patchWeather(mat: THREE.MeshStandardMaterial, key: string) {
    const u = this.uniforms;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uClim: u.uClim, uMapSize: u.uMapSize, uSeason: u.uSeason, uWarm: u.uWarm, uWetness: u.uWetness, uSnowCover: u.uSnowCover });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vVWPos;\nvarying vec3 vVWN;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vVWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vVWN = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uClim; uniform vec2 uMapSize; uniform vec4 uSeason; uniform float uWarm; uniform float uWetness; uniform float uSnowCover;\nvarying vec3 vVWPos;\nvarying vec3 vVWN;\nfloat gSnowV; float gWetV;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float temp = texture(uClim, vVWPos.xz / uMapSize).g - uWarm * 0.35;
    float cold = smoothstep(0.0, 0.15, 0.5 - temp);
    float up = smoothstep(0.35, 0.75, vVWN.y);
    gSnowV = clamp(uSeason.w * cold + uSnowCover, 0.0, 1.0) * up;
    gSnowV *= smoothstep(0.25, 0.55, gSnowV + (diffuseColor.r - 0.4) * 0.5);
    gWetV = uWetness * (1.0 - gSnowV) * (0.55 + 0.45 * smoothstep(-0.2, 0.6, vVWN.y));
    diffuseColor.rgb *= 1.0 - 0.3 * gWetV;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.86, 0.9), gSnowV);
  }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.3, gWetV * 0.8);\n  roughnessFactor = mix(roughnessFactor, 0.75, gSnowV);');
    };
    mat.customProgramCacheKey = () => 'genesis-village-' + key;
    return mat;
  }

  /** Window panes: dark by day; at dusk and night, warm light while someone of the household is up (aLit: their hours). */
  private windowMaterial() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x1a1612, roughness: 0.35, metalness: 0 });
    const u = this.uniforms;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uNight: u.uNight, uHour: u.uHour });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLit;\nvarying float vLit;\nvarying vec2 vWinUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLit = aLit; vWinUv = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform float uHour;\nvarying float vLit;\nvarying vec2 vWinUv;' + HOURS_GLSL)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  // a hearth's flicker through small panes (the light inside is warmest at the bottom)
  float flick = 0.85 + 0.15 * sin(vWinUv.x * 37.0 + vWinUv.y * 11.0);
  totalEmissiveRadiance += vec3(1.0, 0.5, 0.16) * 2.4 * upNow(vLit, uHour) * uNight * flick;`);
    };
    mat.customProgramCacheKey = () => 'genesis-village-window';
    return mat;
  }

  /**
   * The ground decal: lanes, yards, the green and the gardens as an image draped over the town (R worn earth,
   * G tilled garden soil, B trampled grass), textured with the terrain's dirt and soil layers; its edges are
   * broken by the textures' own detail, so they are irregular, not drawn.
   */
  private groundDecalMaterial(mask: THREE.Texture) {
    const u = this.uniforms;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTexAlb: u.uTexAlb, uTexNrr: u.uTexNrr, uWetness: u.uWetness, uSeason: u.uSeason, uMask: { value: mask }, uSnowCover: u.uSnowCover, uClim: u.uClim, uMapSize: u.uMapSize, uWarm: u.uWarm });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vDW;\nvarying vec2 vMaskUv;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vDW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vMaskUv = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform highp sampler2DArray uTexAlb; uniform highp sampler2DArray uTexNrr; uniform sampler2D uMask; uniform float uWetness; uniform vec4 uSeason;
uniform float uSnowCover; uniform sampler2D uClim; uniform vec2 uMapSize; uniform float uWarm;
varying vec3 vDW; varying vec2 vMaskUv;
float gDecalRough; vec3 gDecalN;`)
        .replace('#include <map_fragment>', `
  vec4 mk = texture2D(uMask, vMaskUv);
  vec2 P = vDW.xz * 18.0;
  vec3 dirt = texture(uTexAlb, vec3(P, 2.0)).rgb, soil = texture(uTexAlb, vec3(P * 0.9, 3.0)).rgb, gr = texture(uTexAlb, vec3(P, 1.0)).rgb;
  vec3 nd = texture(uTexNrr, vec3(P, 2.0)).rgb, ns = texture(uTexNrr, vec3(P * 0.9, 3.0)).rgb;
  float hD = dot(dirt, vec3(0.33));
  // the edge: the mask's soft value against the earth's own stones and hollows
  float aD = smoothstep(0.35, 0.65, mk.r + (hD - 0.35) * 0.9);
  float aS = smoothstep(0.4, 0.6, mk.g + (dot(soil, vec3(0.33)) - 0.3) * 0.6);
  float aG = smoothstep(0.3, 0.7, mk.b) * 0.55;
  vec3 c = mix(gr * vec3(0.95, 0.9, 0.75), dirt, aD / max(0.001, aD + aG));
  c = mix(c, soil * 0.85, aS);
  float a = max(max(aD, aS), aG);
  float puddle = uWetness * smoothstep(0.66, 0.74, hD * 0.5 + texture(uTexAlb, vec3(vDW.xz * 1.3, 2.0)).g * 0.6) * aD;
  c *= 1.0 - 0.3 * uWetness;
  c = mix(c, c * 0.5, puddle);
  // under snow: the lanes are trodden snow and slush (the earth showing through where it is most walked),
  // the trampled grass is snow like the rest
  float temp = texture(uClim, vDW.xz / uMapSize).g - uWarm * 0.35;
  float snowK = clamp(uSeason.w * smoothstep(0.0, 0.15, 0.5 - temp) + uSnowCover, 0.0, 1.0);
  vec3 sn = texture(uTexAlb, vec3(P * 0.5, 7.0)).rgb;
  vec3 slush = mix(sn * vec3(0.78, 0.76, 0.74), c * 0.7, smoothstep(0.55, 0.95, mk.r) * 0.55);
  c = mix(c, slush, snowK * aD / max(0.001, a));
  c = mix(c, sn, snowK * (1.0 - aD / max(0.001, a)) * 0.9);
  diffuseColor = vec4(c, a);
  gDecalRough = mix(mix(nd.b, ns.b, aS), 0.35, uWetness * 0.6);
  gDecalRough = mix(gDecalRough, 0.04, puddle);
  vec2 nxy = (mix(nd.rg, ns.rg, aS) * 2.0 - 1.0) * (1.0 - puddle);
  gDecalN = normalize(vec3(nxy.x, sqrt(max(0.0, 1.0 - dot(nxy, nxy))), nxy.y));`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gDecalRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * gDecalN);');
    };
    mat.customProgramCacheKey = () => 'genesis-village-ground-2';
    return mat;
  }

  setShadows(on: boolean) {
    this.shadows = on;
    for (const t of this.towns.values()) t.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o !== t.decal) (o as THREE.Mesh).castShadow = on; });
    for (const ms of this.propMeshes.values()) for (const m of ms) m.castShadow = on;
  }

  has(id: number) { return this.towns.has(id); }

  /** Asks for a town to be (re)built from its plan (towns.ts calls this when it rebuilds the town). */
  request(id: number) { if (!this.queue.includes(id)) this.queue.push(id); }

  /** Forgets a town (it is gone, changed era, or is far from the view). */
  drop(id: number) {
    const t = this.towns.get(id);
    if (!t) return;
    this.group.remove(t.group);
    t.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
    t.decalTex?.dispose();
    (t.decal?.material as THREE.Material | undefined)?.dispose();
    this.towns.delete(id);
    this.propsSig = '';
    this.version++;
  }

  /** Builds queued towns, nearest first, within `budget` ms; keeps only towns within `keep` tiles of the view. */
  update(cam: { x: number; y: number }, camPos: THREE.Vector3, keep: number, budget = 8) {
    const w = this.w;
    for (const [id, t] of this.towns) {
      const s = w.sById.get(id);
      if (!s || villageEra(w, s) > 1 || Math.hypot(t.x - cam.x, t.y - cam.y) > keep * 1.5) this.drop(id);
    }
    // the towns of the first eras near the view that are not yet built
    if (keep > 0) for (const s of w.settlements) {
      if (this.towns.has(s.id) || this.queue.includes(s.id)) continue;
      if (Math.hypot(s.x - cam.x, s.y - cam.y) < keep && villageEra(w, s) <= 1) this.queue.push(s.id);
    }
    const dist = (id: number) => { const s = w.sById.get(id); return s ? Math.hypot(s.x - cam.x, s.y - cam.y) : Infinity; };
    this.queue = this.queue.filter((id) => dist(id) < keep && villageEra(w, w.sById.get(id)!) <= 1);
    this.queue.sort((a, b) => dist(a) - dist(b));
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < budget) {
      const s = w.sById.get(this.queue.shift()!);
      if (s) this.build(s, townPlan(w, s));
    }
    this.updateProps(camPos);
    let n = 0;
    for (const t of this.towns.values()) n += t.tris;
    this.triangles = n;
  }

  emittersOf(id: number) { return this.towns.get(id)?.emitters; }

  /**
   * Whether a point is the village's own ground, where nothing grows: a lane, a yard, a garden, a building, or the
   * palisade's line.
   */
  blocked(x: number, z: number) {
    for (const t of this.towns.values()) {
      const [rx, rz, rr] = t.ring;
      const d = Math.hypot(x - rx, z - rz);
      if (d > rr + 0.15) continue;
      for (const [fx, fz, fr] of t.feet) if (Math.hypot(x - fx, z - fz) < fr) return true;
      const m = t.mask;
      if (m) {
        const px = Math.floor((x - m.x0) / m.span * m.px), pz = Math.floor((z - m.z0) / m.span * m.px);
        if (px >= 0 && pz >= 0 && px < m.px && pz < m.px) {
          const o = (pz * m.px + px) * 4;
          if (m.data[o] > 90 || m.data[o + 1] > 90) return true;
        }
      }
    }
    return false;
  }

  /** The rings of the towns shown, nearest the point first (at most n). */
  rings(x: number, z: number, n: number) {
    return [...this.towns.values()].map((t) => t.ring).sort((a, b) => Math.hypot(a[0] - x, a[1] - z) - Math.hypot(b[0] - x, b[1] - z)).slice(0, n);
  }

  // ─── building a town ──────────────────────────────────────────────────────

  private build(s: Settlement, plan: TownPlan) {
    this.drop(s.id);
    const w = this.w;
    const st = styleOf(w, s);
    const M = new Mesher();
    const props: Prop[] = [];
    const emitters: Emitter[] = [];
    const cx = Math.floor(s.x), cy = Math.floor(s.y);
    const ground = (x: number, z: number) => this.el.at(x, z);
    const placed: Placed[] = [];
    for (const l of plan.lots) {
      const n = emitters.length;
      this.lot(M, l, plan, st, s, cx, cy, ground, props, emitters, placed);
      // a hearth keeps its household's hours (src/sim/routine.ts); a forge (strength over 1) its smith's working day
      const hc = hoursCode(householdHours(this.w, l.residents) ?? USUAL);
      for (let i = n; i < emitters.length; i++) if (emitters[i].strength <= 1) emitters[i].hours = hc;
    }
    const O = this.outline(plan, s, cx, cy);
    if (countB(s, 'walls') > 0) this.palisade(M, O, s, ground, countB(s, 'walls'));
    const group = new THREE.Group();
    let tris = 0;
    for (const [mat, b] of M.bufs) {
      if (!b.pos.length) continue;
      const g = M.geometry(mat)!;
      const mesh = new THREE.Mesh(g, this.mats[mat as Mat]);
      mesh.castShadow = this.shadows && mat !== 'window';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      tris += b.pos.length / 9;
    }
    const { mesh: decal, tex, mask } = this.decal(O, s, ground, placed);
    group.add(decal);
    // where nothing grows: the buildings (most of a lot, less for the green and the market ground)
    const feet = placed.filter((p) => p.kind !== 'plaza' && p.kind !== 'market' && p.kind !== 'tents').map((p) => [p.x, p.z, Math.min(p.r * 0.62, 7 * METRE)] as [number, number, number]);
    this.group.add(group);
    this.towns.set(s.id, { group, props, emitters, x: s.x, y: s.y, tris, built: performance.now(), decal, decalTex: tex, ring: [O.ox, O.oz, O.radius + 0.1], mask, feet });
    this.propsSig = '';
    this.version++;
  }

  /** One lot: its building, and its yard. */
  private lot(M: Mesher, l: Lot, plan: TownPlan, st: Style, s: Settlement, cx: number, cy: number, ground: (x: number, z: number) => number, props: Prop[], emitters: Emitter[], placed: Placed[]) {
    const hs = strHash(l.id) + s.id * 131;
    const h = (k: number) => hash(hs, k);
    const S = l.size * C; // the lot, in tiles
    // the lot's centre, nudged (at most 1.6 m) so buildings do not stand in rows
    const jit = Math.min(1.6, (l.size * CELL_M - 9) / 2 + 1) * METRE;
    let ox = cx + (l.gx + l.size / 2) * C + (h(1) - 0.5) * 2 * jit;
    let oz = cy + (l.gy + l.size / 2) * C + (h(2) - 0.5) * 2 * jit;
    // facing its street: towards the door cell, turned a little of its own accord
    let yaw = h(3) * Math.PI * 2;
    if (l.door !== undefined) {
      const G = plan.grid;
      const dx = cx + ((l.door % G.span) - G.off + 0.5) * C - (cx + (l.gx + l.size / 2) * C);
      const dz = cy + (((l.door / G.span) | 0) - G.off + 0.5) * C - (cy + (l.gy + l.size / 2) * C);
      yaw = Math.atan2(dx, dz) + (h(4) - 0.5) * 0.36;
    }
    // lit after dark while someone of the household is still up, and before dawn once someone is (src/sim/routine.ts);
    // dark all night where no one of it sleeps at home tonight
    M.lit = hoursCode(householdHours(this.w, l.residents));
    const home = l.present.length > 0;
    const local = (lx: number, lz: number) => { const c = Math.cos(yaw), sn = Math.sin(yaw); return { x: ox + (lx * c + lz * sn) * METRE, z: oz + (-lx * sn + lz * c) * METRE }; };
    /** The ground under a footprint (metres, local): the floor stands on the highest corner, the footing reaches the lowest. */
    const site = (hx: number, hz: number) => {
      let lo = Infinity, hi = -Infinity;
      for (const [a, b] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz], [0, 0]]) { const p = local(a, b); const y = ground(p.x, p.z); lo = Math.min(lo, y); hi = Math.max(hi, y); }
      return { lo, hi };
    };
    const at = (lx: number, lz: number) => local(lx, lz);
    const prop = (model: string, lx: number, lz: number, ryaw: number, sc = 1) => {
      const p = local(lx, lz);
      props.push({ model, x: p.x, y: ground(p.x, p.z), z: p.z, yaw: yaw + ryaw, s: sc });
    };
    const begin = (hx: number, hz: number) => {
      const g = site(hx, hz);
      const floorY = g.hi + 0.3 * METRE;
      M.frame(ox, floorY, oz, yaw, METRE);
      // the floor is at y = 0 in local metres; the footing goes down to the lowest ground and a little below
      return { drop: (floorY - g.lo) / METRE + 0.25 };
    };
    // the front door's step, where the lot's path begins (the lot's front is +z, its street side)
    const front = local(0, Math.min(S / METRE * 0.42, 7.5));
    const me: Placed = { x: ox, z: oz, r: S * 0.5, door: l.kind === 'plaza' || l.kind === 'tents' ? null : [front.x, front.z], garden: null, kind: l.kind === 'building' ? l.type ?? 'building' : l.kind };
    placed.push(me);
    const garden = (g: [number, number, number, number] | null) => { if (g) me.garden = [local(g[0], g[1]), local(g[2], g[1]), local(g[2], g[3]), local(g[0], g[3])].map((p) => [p.x, p.z] as [number, number]); };

    const era = st.era;
    switch (l.kind) {
      case 'plaza': {
        begin(4, 4);
        if (era === 0) { prop('firepit', 0, 0, h(9) * 6, 1.6); for (let k = 0; k < 4; k++) prop('stump', Math.cos(k * 1.6 + h(10)) * 3.2, Math.sin(k * 1.6 + h(10)) * 3.2, h(11 + k) * 6, 0.35); }
        else this.well(M, st);
        break;
      }
      case 'dwelling': case 'house': {
        const e = l.estate ?? 1;
        if (era === 0 && !st.hot) {
          const r = (e >= 2 ? 4.2 : 3.4) + h(5) * 0.6;
          const g = begin(r, r);
          this.roundHouse(M, st, r, g.drop, h);
          if (home) { const p = at(0, 0); emitters.push({ x: p.x, y: ground(p.x, p.z) + (r * 1.15 + 2) * METRE, z: p.z, strength: 0.6 }); }
          garden(this.yard(M, st, h, r + 1.2, r * 0.9, props, prop, false));
          break;
        }
        // a cottage: longer for a richer household, a chimney for the better off
        const L = (e >= 3 ? 11 : e >= 2 ? 9 : 7) + h(5) * 1.6, D = (e >= 2 ? 5.6 : 4.8) + h(6) * 0.6;
        const g = begin(L / 2 + 0.6, D / 2 + 0.6);
        const top = this.cottage(M, st, L, D, (e >= 2 ? 2.7 : 2.4) + h(7) * 0.2, g.drop, h, e >= 2 || l.kind === 'house');
        if (home) { const p = at(e >= 2 ? -L / 2 + 0.6 : 0, 0); emitters.push({ x: p.x, y: ground(p.x, p.z) + top * METRE, z: p.z, strength: e >= 2 ? 0.9 : 0.5 }); }
        garden(this.yard(M, st, h, L / 2, D / 2, props, prop, true));
        if (e >= 3 && l.size >= 2) { // a manor's second range: a barn across the yard
          M.frame(ox, ground(ox, oz) + 0.3 * METRE, oz, yaw + Math.PI / 2, METRE);
          const bx = -L * 0.15;
          this.barn(M, st, 7, 5, bx, -D / 2 - 6, h);
        }
        break;
      }
      case 'longhouse': {
        const L = 16 + h(5) * 4, D = 6.4;
        const g = begin(L / 2, D / 2);
        this.longhouse(M, st, L, D, g.drop, h);
        if (home) { const p = at(0, 0); emitters.push({ x: p.x, y: ground(p.x, p.z) + 6.5 * METRE, z: p.z, strength: 0.9 }); }
        prop('barrel', L / 2 - 1, D / 2 + 1.2, h(20) * 6); prop('bucket', L / 2 - 1.9, D / 2 + 1.1, h(21) * 6);
        this.woodpile(M, -L / 2 - 1.6, 0, 3.4, Math.PI / 2, h);
        break;
      }
      case 'keep': { // the chieftain's hall (the ruler lives here) and a watchtower
        const L = Math.min(22, S / METRE * 0.75), D = 8;
        const g = begin(L / 2, D / 2);
        this.longhouse(M, st, L, D, g.drop, h, true);
        this.tower(M, st, L / 2 + 3.5, D / 2 + 2.5, h);
        if (home) { const p = at(0, 0); emitters.push({ x: p.x, y: ground(p.x, p.z) + 8 * METRE, z: p.z, strength: 1 }); }
        break;
      }
      case 'tents': {
        for (let k = 0; k < Math.min(3, Math.max(1, Math.ceil(l.residents.length / 2))); k++) {
          const lx = (h(30 + k) - 0.5) * 7, lz = (h(40 + k) - 0.5) * 7;
          const p = at(lx, lz);
          M.frame(p.x, ground(p.x, p.z), p.z, yaw + h(50 + k) * 2, METRE);
          this.tent(M, st, h(60 + k));
        }
        break;
      }
      case 'site': {
        const p = Math.max(0.05, Math.min(1, l.progress ?? 0));
        const L = l.size >= 2 ? 14 : 8, D = l.size >= 2 ? 9 : 5.5;
        const g = begin(L / 2, D / 2);
        this.site(M, st, L, D, g.drop, p, h, props, prop);
        break;
      }
      case 'building': this.publicBuilding(M, l, st, begin, h, props, prop, emitters, at, ground, home); break;
    }
    M.lit = 0;
  }

  // ─── parts ────────────────────────────────────────────────────────────────

  /** Stone footings under a rectangle (local metres), from below the ground to the floor. */
  private footing(M: Mesher, hx: number, hz: number, drop: number, col: RGB = W1) {
    M.box('stone', 0, -drop / 2 + 0.05, 0, hx * 2 + 0.3, drop + 0.1, hz * 2 + 0.3, col);
  }

  /** A timber-framed wall of daub: posts, sill and wall plate, and braces; the panels between are daub. */
  private framedWalls(M: Mesher, st: Style, L: number, D: number, H: number, daub: RGB, h: (k: number) => number, braces: boolean) {
    // the daub body
    M.box('lime', 0, H / 2, 0, L, H, D, daub);
    const t = 0.2, pr = 0.05; // timbers 20 cm, standing 5 cm proud of the daub
    const tim: RGB = mixc(W1, [0.75, 0.68, 0.6], h(70) * 0.6);
    for (const [ax, len, other] of [['x', L, D], ['z', D, L]] as ['x' | 'z', number, number][]) {
      for (const sgn of [-1, 1]) {
        const off = sgn * (other / 2 + pr - t / 2);
        // sill and wall plate
        for (const y of [0.1, H - 0.1]) {
          if (ax === 'x') M.box('timber', 0, y, off, len + 0.1, t, t, tim, 'x'); else M.box('timber', off, y, 0, t, t, len + 0.1, tim, 'z');
        }
        // posts about every 2 m
        const n = Math.max(1, Math.round(len / 2.1));
        for (let k = 0; k <= n; k++) {
          const p = -len / 2 + (k / n) * len;
          if (ax === 'x') M.box('timber', p, H / 2, off, t, H, t, tim, 'y'); else M.box('timber', off, H / 2, p, t, H, t, tim, 'y');
          // a brace in some bays (not where the door is: the middle of the front)
          if (braces && k < n && h(80 + k + (ax === 'x' ? 0 : 20) + (sgn > 0 ? 40 : 0)) < 0.45 && !(ax === 'x' && sgn > 0 && Math.abs(p + len / n / 2) < 1.4)) {
            const a: V3 = ax === 'x' ? [p + 0.1, 0.2, off] : [off, 0.2, p + 0.1];
            const b: V3 = ax === 'x' ? [p + len / n - 0.1, H - 0.2, off] : [off, H - 0.2, p + len / n - 0.1];
            this.beam(M, a, b, 0.16, tim);
          }
        }
      }
    }
  }

  /** A squared timber between two points. */
  private beam(M: Mesher, a: V3, b: V3, t: number, col: RGB) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const L = Math.hypot(dx, dy, dz);
    const yaw = Math.atan2(-dz, dx); // along local x after turning
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    // written as a box along x, tilted by pitch: two triangles per face, by hand
    const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const P = (x: number, y: number, z: number): V3 => {
      const x1 = x * cp - y * sp, y1 = x * sp + y * cp;
      return [a[0] + dx / 2 + x1 * c + z * s, a[1] + dy / 2 + y1, a[2] + dz / 2 - x1 * s + z * c];
    };
    const hx = L / 2, ht = t / 2;
    const faces: V3[][] = [
      [P(-hx, ht, ht), P(hx, ht, ht), P(hx, ht, -ht), P(-hx, ht, -ht)],
      [P(-hx, -ht, ht), P(hx, -ht, ht), P(hx, ht, ht), P(-hx, ht, ht)],
      [P(hx, -ht, -ht), P(-hx, -ht, -ht), P(-hx, ht, -ht), P(hx, ht, -ht)],
      [P(-hx, -ht, -ht), P(hx, -ht, -ht), P(hx, -ht, ht), P(-hx, -ht, ht)],
    ];
    for (const q of faces) {
      M.tri('timber', q[0], q[1], q[2], [0, 0], [0, L], [t, L], col);
      M.tri('timber', q[0], q[2], q[3], [0, 0], [t, L], [t, 0], col);
    }
  }

  /** A plank door in a timber frame on the front (+z) wall at x, with a step stone. */
  private door(M: Mesher, st: Style, x: number, D: number, H = 1.9, W = 1.0) {
    const z = D / 2;
    M.box('dark', x, H / 2, z + 0.02, W + 0.1, H, 0.06, W1);
    M.box('planks', x, H / 2 - 0.02, z + 0.07, W, H - 0.04, 0.06, st.door, 'y');
    M.box('timber', x - W / 2 - 0.1, H / 2 + 0.05, z + 0.08, 0.16, H + 0.1, 0.14, W1, 'y');
    M.box('timber', x + W / 2 + 0.1, H / 2 + 0.05, z + 0.08, 0.16, H + 0.1, 0.14, W1, 'y');
    M.box('timber', x, H + 0.12, z + 0.08, W + 0.4, 0.2, 0.16, W1, 'x');
    M.box('stone', x, -0.12, z + 0.45, W + 0.5, 0.3, 0.7, W1);
  }

  /** A small window with a frame and two open shutters, on the wall facing +z (or -z with flip). */
  private window(M: Mesher, x: number, y: number, D: number, flip = false, W = 0.7, H = 0.6) {
    const s = flip ? -1 : 1, z = s * D / 2;
    M.box('window', x, y, z + s * 0.03, W, H, 0.04, W1);
    M.box('timber', x, y - H / 2 - 0.06, z + s * 0.07, W + 0.25, 0.1, 0.16, W1, 'x');
    M.box('timber', x, y + H / 2 + 0.06, z + s * 0.07, W + 0.25, 0.1, 0.12, W1, 'x');
    for (const side of [-1, 1]) { // shutters folded back against the wall
      M.box('planks', x + side * (W / 2 + W / 4 + 0.08), y, z + s * 0.08, W / 2, H + 0.06, 0.04, [0.9, 0.88, 0.84], 'y');
    }
  }

  /**
   * A thatched gable roof over L × D (eaves at height H), pitched `pitch` (rise per half span); the thatch is
   * thick, hangs over the eaves and the gables, with a ridge on top. Returns the ridge's height.
   */
  private thatchRoof(M: Mesher, st: Style, L: number, D: number, H: number, pitch: number, hip = false) {
    const oe = 0.55, og = 0.4, t = 0.42; // overhangs at the eaves and gables, thickness
    const rise = (D / 2 + oe) * pitch;
    const yE = H - oe * pitch + 0.15, yR = yE + rise;
    const x0 = -L / 2 - og, x1 = L / 2 + og;
    const col = st.thatch, under: RGB = [0.45, 0.4, 0.33];
    if (!hip) {
      M.slab('thatch', [x0, yE, D / 2 + oe], [x1, yE, D / 2 + oe], [x1, yR, 0], [x0, yR, 0], t, col, under, [true, true, false, true]);
      M.slab('thatch', [x1, yE, -D / 2 - oe], [x0, yE, -D / 2 - oe], [x0, yR, 0], [x1, yR, 0], t, col, under, [true, true, false, true]);
      // the gables: daub triangles under the roof's ends, a collar beam across
      for (const sx of [-1, 1]) {
        M.orientTri('lime', [sx * L / 2, H, D / 2], [sx * L / 2, H, -D / 2], [sx * L / 2, yR - 0.35, 0], [sx, 0, 0], st.daub[0]);
        M.box('timber', sx * (L / 2 + 0.05), H + 0.05, 0, 0.18, 0.18, D + 0.1, W1, 'z');
      }
    } else { // half-hipped: the gables' tops are thatched too
      const hx = L / 2 - D * 0.35;
      M.slab('thatch', [x0, yE, D / 2 + oe], [x1, yE, D / 2 + oe], [hx + 0.01, yR, 0], [-hx - 0.01, yR, 0], t, col, under, [true, false, false, false]);
      M.slab('thatch', [x1, yE, -D / 2 - oe], [x0, yE, -D / 2 - oe], [-hx - 0.01, yR, 0], [hx + 0.01, yR, 0], t, col, under, [true, false, false, false]);
      for (const sx of [-1, 1]) {
        const xe = sx * (L / 2 + oe * 0.8);
        M.orientTri('thatch', [xe, yE, D / 2 + oe], [xe, yE, -D / 2 - oe], [sx * hx, yR, 0], [sx, 0.8, 0], col);
        M.orientTri('thatch', [xe, yE - t, D / 2 + oe - 0.1], [xe, yE - t, -D / 2 - oe + 0.1], [sx * hx, yR - t, 0], [-sx, -0.8, 0], under);
      }
    }
    // the ridge: a thick roll of thatch along the top, a little darker (bound with hazel)
    const rx0 = hip ? -(L / 2 - D * 0.35) - 0.2 : x0 + 0.05, rx1 = hip ? L / 2 - D * 0.35 + 0.2 : x1 - 0.05;
    M.log('thatch', [rx0, yR - 0.05, 0], [rx1, yR - 0.05, 0], 0.32, [0.82, 0.78, 0.7], 6, true);
    return yR + 0.3;
  }

  /** A stone chimney at local (x, z), from the ground to above the ridge. */
  private chimney(M: Mesher, x: number, z: number, top: number, drop: number) {
    M.box('stone', x, (top - drop) / 2, z, 0.9, top + drop, 0.9, [0.95, 0.93, 0.9]);
    M.box('stone', x, top + 0.08, z, 1.05, 0.16, 1.05, [0.85, 0.83, 0.8]);
    M.box('dark', x, top + 0.17, z, 0.5, 0.02, 0.5, W1);
  }

  /** A timber-framed cottage under thatch, door to the front (+z). Returns its height (the ridge). */
  private cottage(M: Mesher, st: Style, L: number, D: number, H: number, drop: number, h: (k: number) => number, chimney: boolean) {
    this.footing(M, L / 2, D / 2, drop);
    const daub = st.daub[Math.floor(h(90) * st.daub.length)];
    const era1 = st.era >= 1;
    if (era1) this.framedWalls(M, st, L, D, H, daub, h, h(91) < 0.75);
    else M.box('lime', 0, H / 2, 0, L, H, D, daub);
    const dx = (h(92) - 0.5) * (L - 3);
    this.door(M, st, dx, D);
    // windows: one or two at the front, one at the back
    const wins = L > 8 ? [-L / 3, L / 3] : [dx > 0 ? -L / 4 : L / 4];
    for (const x of wins) if (Math.abs(x - dx) > 1.3) this.window(M, x, H * 0.55, D + (era1 ? 0.1 : 0));
    this.window(M, (h(93) - 0.5) * L * 0.5, H * 0.55, D + (era1 ? 0.1 : 0), true);
    const pitch = st.hot ? 0.45 : st.cold ? 1.35 : 1.12;
    const top = this.thatchRoof(M, st, L, D, H, pitch, h(94) < 0.4);
    if (chimney) this.chimney(M, -L / 2 + 0.6, 0, top + 0.5, drop);
    return top + (chimney ? 0.6 : 0);
  }

  /** A round house: a low daub wall and a tall cone of thatch, the door under a little porch. */
  private roundHouse(M: Mesher, st: Style, r: number, drop: number, h: (k: number) => number) {
    M.ring('stone', 0, 0, r + 0.12, -drop, 0.15, W1, 18);
    M.ring('daub', 0, 0, r, 0, 1.7, st.daub[Math.floor(h(90) * st.daub.length)], 18);
    // the door: a dark opening in the wall, a frame, and a porch
    M.box('dark', 0, 0.85, r - 0.05, 1.0, 1.7, 0.3, W1);
    M.box('timber', -0.6, 0.95, r + 0.15, 0.16, 1.9, 0.16, W1, 'y');
    M.box('timber', 0.6, 0.95, r + 0.15, 0.16, 1.9, 0.16, W1, 'y');
    M.box('timber', 0, 1.9, r + 0.15, 1.4, 0.18, 0.18, W1, 'x');
    const ov = 0.7;
    M.cone('thatch', 0, 0, r + ov, 1.7 - ov * 0.95, (r + ov) * 1.05, 0.45, st.thatch, [0.45, 0.4, 0.33], 20);
    // a smoke hole near the top, and a ring of binding
    M.log('timber', [-0.25, (r + ov) * 1.05 + 1.0 - ov * 0.95 - 0.3, 0], [0.25, (r + ov) * 1.05 + 1.0 - ov * 0.95 - 0.3, 0], 0.12, [0.6, 0.55, 0.5], 5);
  }

  /** A longhouse (or the chieftain's hall): low walls, a great half-hipped roof, a door on each long side. */
  private longhouse(M: Mesher, st: Style, L: number, D: number, drop: number, h: (k: number) => number, hall = false) {
    this.footing(M, L / 2, D / 2, drop);
    const H = hall ? 2.6 : 2.0;
    if (st.era >= 1) this.framedWalls(M, st, L, D, H, st.daub[1 % st.daub.length], h, true);
    else M.box('lime', 0, H / 2, 0, L, H, D, st.daub[0]);
    this.door(M, st, -L * 0.15, D, 2.0, 1.2);
    M.box('dark', L * 0.2, 0.95, -D / 2 - 0.02, 1.2, 1.9, 0.06, W1);
    for (let k = 0; k < Math.floor(L / 5); k++) this.window(M, -L / 2 + 2.5 + k * 5, H * 0.6, D + 0.1, k % 2 === 1);
    this.thatchRoof(M, st, L, D, H, st.hot ? 0.5 : 1.15, true);
    if (hall) { // carved posts and the realm's colours over the door
      for (const sx of [-1, 1]) M.log('timber', [-L * 0.15 + sx * 1.2, 0, D / 2 + 1.4], [-L * 0.15 + sx * 1.2, 3.4, D / 2 + 1.4], 0.16, W1, 6);
      M.box('cloth', -L * 0.15, 2.9, D / 2 + 1.42, 2.6, 0.9, 0.04, st.cloth);
    }
  }

  /** A timber watchtower on four posts with a thatched top and the realm's banner. */
  private tower(M: Mesher, st: Style, x: number, z: number, h: (k: number) => number) {
    const H = 8.5, r = 1.5;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) M.log('timber', [x + a * r, -0.5, z + b * r], [x + a * r * 0.85, H, z + b * r * 0.85], 0.17, W1, 6);
    for (const y of [3, 6]) for (const [a, b, c, d] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) this.beam(M, [x + a * r, y - 2.6, z + b * r], [x + c * r, y, z + d * r], 0.12, W1);
    M.box('planks', x, H, z, r * 2.4, 0.2, r * 2.4, W1, 'x');
    for (const [a, b] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) M.box('planks', x + a * r * 1.15, H + 0.55, z + b * r * 1.15, a ? 0.1 : r * 2.4, 0.9, a ? r * 2.4 : 0.1, W1, 'x');
    M.cone('thatch', x, z, r * 1.7, H + 2.1, 2.2, 0.3, st.thatch, [0.45, 0.4, 0.33], 10);
    M.log('timber', [x, H + 4, z], [x, H + 6, z], 0.06, W1, 5);
    M.box('cloth', x + 0.75, H + 5.6, z, 1.4, 0.8, 0.03, st.cloth);
    void h;
  }

  /** A barn of planks under thatch (a manor's second range). */
  private barn(M: Mesher, st: Style, L: number, D: number, x: number, z: number, h: (k: number) => number) {
    M.box('stone', x, -0.2, z, L + 0.3, 0.6, D + 0.3, W1);
    M.box('planks', x, 1.3, z, L, 2.6, D, [0.85, 0.82, 0.78], 'y');
    M.box('dark', x, 1.1, z + D / 2 + 0.02, 2.4, 2.2, 0.05, W1);
    const save = M.m.clone();
    M.m.multiply(new THREE.Matrix4().makeTranslation(x, 0, z));
    this.thatchRoof(M, st, L, D, 2.6, 1.1);
    M.m.copy(save);
    void h;
  }

  /** A canvas tent (for those the town has no room for). */
  private tent(M: Mesher, st: Style, k: number) {
    const L = 3.2, D = 2.6, H = 2.1;
    const c: RGB = mixc([0.86, 0.8, 0.68], [0.7, 0.62, 0.5], k);
    M.orientQuad('cloth', [-L / 2, 0, D / 2], [L / 2, 0, D / 2], [L / 2, H, 0], [-L / 2, H, 0], [0, 0.5, 1], c);
    M.orientQuad('cloth', [-L / 2, 0, -D / 2], [L / 2, 0, -D / 2], [L / 2, H, 0], [-L / 2, H, 0], [0, 0.5, -1], c);
    M.orientTri('cloth', [L / 2, 0, D / 2], [L / 2, 0, -D / 2], [L / 2, H, 0], [1, 0, 0], c);
    M.orientTri('dark', [-L / 2 - 0.01, 0, D / 2], [-L / 2 - 0.01, 0, -D / 2], [-L / 2 - 0.01, H, 0], [-1, 0, 0], W1);
    M.log('timber', [-L / 2 - 0.2, 0, 0], [-L / 2 - 0.2, H + 0.3, 0], 0.05, W1, 4);
    M.log('timber', [L / 2 + 0.2, 0, 0], [L / 2 + 0.2, H + 0.3, 0], 0.05, W1, 4);
    void st;
  }

  /** The village well: a stone ring, a timber frame with a windlass, and a little thatched roof. */
  private well(M: Mesher, st: Style) {
    M.ring('stone', 0, 0, 0.95, -0.2, 0.75, W1, 14);
    M.ring('stone', 0, 0, 0.7, -0.2, 0.75, [0.7, 0.7, 0.7], 14);
    M.box('dark', 0, 0.7, 0, 1.3, 0.02, 1.3, W1);
    for (const sx of [-1, 1]) M.box('timber', sx * 1.0, 1.25, 0, 0.16, 2.5, 0.16, W1, 'y');
    M.log('timber', [-1.05, 1.6, 0], [1.05, 1.6, 0], 0.1, W1, 6);
    M.slab('thatch', [-1.4, 2.3, 0.9], [1.4, 2.3, 0.9], [1.4, 3.0, 0], [-1.4, 3.0, 0], 0.2, st.thatch, [0.45, 0.4, 0.33]);
    M.slab('thatch', [1.4, 2.3, -0.9], [-1.4, 2.3, -0.9], [-1.4, 3.0, 0], [1.4, 3.0, 0], 0.2, st.thatch, [0.45, 0.4, 0.33]);
  }

  /** A stack of split logs (a woodpile) along local x at (x, z), turned by `a`, `len` long. */
  private woodpile(M: Mesher, x: number, z: number, len: number, a: number, h: (k: number) => number) {
    const c = Math.cos(a), s = Math.sin(a);
    const rows = 4;
    for (let r = 0; r < rows; r++) for (let k = 0; k < 6 - r; k++) {
      const off = (k - (5 - r) / 2) * 0.24;
      const y = 0.12 + r * 0.21;
      const p0: V3 = [x - s * off - c * len / 2 * 0.95, y, z - c * off + s * len / 2 * 0.95];
      void p0;
      const lx = (k - (5 - r) / 2) * 0.24;
      const A: V3 = [x + c * (-len / 2) + s * lx, y, z - s * (-len / 2) + c * lx];
      const B: V3 = [x + c * (len / 2) + s * lx, y, z - s * (len / 2) + c * lx];
      M.log('bark', A, B, 0.11, mixc(W1, [0.8, 0.75, 0.7], h(200 + r * 7 + k)), 5, true);
    }
  }

  /** A wattle fence (woven hazel between stakes) from a to b. */
  private wattle(M: Mesher, a: [number, number], b: [number, number], H = 1.0) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(L / 1.2));
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      M.log('timber', [x, -0.2, z], [x, H + 0.1, z], 0.045, [0.85, 0.8, 0.72], 4, false);
    }
    // the weave: a thin panel of planks textured as woven rods, both faces
    const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
    for (const s of [1, -1]) M.orientQuad('bark', [a[0], 0.05, a[1]], [b[0], 0.05, b[1]], [b[0], H, b[1]], [a[0], H, a[1]], [nx * s, 0, nz * s], [0.95, 0.85, 0.7]);
  }

  /**
   * A home's yard: a kitchen garden fenced with wattle behind the house, a woodpile under the eaves, a chopping
   * block with its axe, and a barrel, bucket or basket by the door (from the household's hash).
   */
  private yard(M: Mesher, st: Style, h: (k: number) => number, hx: number, hz: number, props: Prop[], prop: (m: string, x: number, z: number, y: number, s?: number) => void, eaves: boolean): [number, number, number, number] | null {
    // the garden: behind the house (-z), 5 to 7 m wide, 3.5 to 5 m deep, fenced on three sides
    let out: [number, number, number, number] | null = null;
    if (h(100) < 0.75) {
      const gw = 5 + h(101) * 2, gd = 3.5 + h(102) * 1.5, gx = (h(103) - 0.5) * 2, z0 = -hz - 1.0, z1 = z0 - gd;
      this.wattle(M, [gx - gw / 2, z0], [gx - gw / 2, z1]);
      this.wattle(M, [gx - gw / 2, z1], [gx + gw / 2, z1]);
      this.wattle(M, [gx + gw / 2, z1], [gx + gw / 2, z0]);
      if (h(104) < 0.5) prop('basket', gx + gw / 2 - 0.6, z0 - 0.5, h(105) * 6);
      out = [gx - gw / 2 + 0.2, z0 - 0.2, gx + gw / 2 - 0.2, z1 + 0.2];
    }
    if (eaves) this.woodpile(M, hx + 0.7, -hz * 0.2, Math.min(2.8, hz * 1.4), Math.PI / 2, h);
    if (h(106) < 0.55) { prop('stump', hx + 2.2, hz + 0.8, h(107) * 6, 0.38); prop('axe', hx + 2.2, hz + 0.8, h(108) * 6, 1); }
    const by = h(109);
    if (by < 0.35) prop('barrel', -hx + 0.3, hz + 0.9, h(110) * 6);
    else if (by < 0.6) prop('bucket', -hx + 0.6, hz + 0.7, h(110) * 6);
    else if (by < 0.75) prop('basket', -hx + 0.5, hz + 0.8, h(110) * 6);
    void st; void props;
    return out;
  }

  /** A building going up: footings, the frame as high as the work done, the materials waiting. */
  private site(M: Mesher, st: Style, L: number, D: number, drop: number, p: number, h: (k: number) => number, props: Prop[], prop: (m: string, x: number, z: number, y: number, s?: number) => void) {
    this.footing(M, L / 2, D / 2, drop);
    const H = 2.8 * Math.min(1, p * 1.6);
    const n = Math.max(2, Math.round(L / 2.2));
    for (let k = 0; k <= n; k++) for (const sz of [-1, 1]) {
      const x = -L / 2 + (k / n) * L;
      if (h(300 + k * 2 + (sz > 0 ? 1 : 0)) < p * 1.4) M.box('timber', x, H / 2, sz * D / 2, 0.22, H, 0.22, W1, 'y');
    }
    if (p > 0.5) { for (const sz of [-1, 1]) M.box('timber', 0, H, sz * D / 2, L, 0.22, 0.22, W1, 'x'); }
    if (p > 0.75) { // rafters going up
      for (let k = 0; k <= n; k++) {
        const x = -L / 2 + (k / n) * L;
        if (h(330 + k) < (p - 0.75) * 4) for (const sz of [-1, 1]) this.beam(M, [x, H, sz * D / 2], [x, H + D / 2 * 1.1, 0], 0.14, W1);
      }
    }
    // timber and stone waiting, and a ladder
    for (let k = 0; k < 6; k++) M.log('bark', [L / 2 + 1.5, 0.12 + Math.floor(k / 3) * 0.24, -1 + (k % 3) * 0.26], [L / 2 + 1.5 + 0.01, 0.12 + Math.floor(k / 3) * 0.24, -1 + (k % 3) * 0.26 + 4], 0.12, W1, 5);
    for (let k = 0; k < 5; k++) M.box('stone', -L / 2 - 1.4 + (k % 3) * 0.55, 0.22 + Math.floor(k / 3) * 0.4, D / 2 + 0.8, 0.5, 0.4, 0.5, [0.95, 0.95, 0.95]);
    prop('bucket', -L / 2 - 0.6, D / 2 + 1.6, h(340) * 6);
    void st; void props;
  }

  /** The town's public buildings, in the first two eras. */
  private publicBuilding(M: Mesher, l: Lot, st: Style, begin: (hx: number, hz: number) => { drop: number }, h: (k: number) => number, props: Prop[], prop: (m: string, x: number, z: number, y: number, s?: number) => void, emitters: Emitter[], at: (x: number, z: number) => { x: number; z: number }, ground: (x: number, z: number) => number, home: boolean) {
    switch (l.type) {
      case 'granary': { // a timber granary raised on staddle stones, out of the reach of rats and damp
        const L = 7, D = 5;
        const g = begin(L / 2, D / 2);
        for (let i = 0; i < 3; i++) for (const sz of [-1, 1]) {
          const x = -L / 2 + 0.4 + i * (L - 0.8) / 2, z = sz * (D / 2 - 0.4);
          M.box('stone', x, -g.drop / 2 + 0.2, z, 0.35, g.drop + 0.4, 0.35, W1);
          M.box('stone', x, 0.68, z, 0.8, 0.16, 0.8, W1);
        }
        M.frame(M.m.elements[12], M.m.elements[13] + 0.8 * METRE, M.m.elements[14], Math.atan2(M.m.elements[8], M.m.elements[10]), METRE);
        M.box('planks', 0, 1.2, 0, L, 2.4, D, [0.92, 0.88, 0.82], 'y');
        M.box('dark', 0, 0.9, D / 2 + 0.02, 1.0, 1.6, 0.05, W1);
        this.thatchRoof(M, st, L, D, 2.4, 1.1);
        prop('basket', 1.8, D / 2 + 1.2, h(400) * 6); prop('basket', 2.4, D / 2 + 1.4, h(401) * 6);
        break;
      }
      case 'workshop': { // the smithy: an open shed, its forge and chimney, an anvil, charcoal and iron
        const L = 8, D = 6;
        const g = begin(L / 2, D / 2);
        this.footing(M, L / 2, D / 2, g.drop);
        M.box('planks', 0, 1.3, -D / 2 + 0.1, L, 2.6, 0.2, W1, 'y');
        M.box('planks', -L / 2 + 0.1, 1.3, 0, 0.2, 2.6, D, W1, 'y');
        for (const x of [-L / 2 + 0.15, 0, L / 2 - 0.15]) M.box('timber', x, 1.3, D / 2 - 0.15, 0.24, 2.6, 0.24, W1, 'y');
        M.box('timber', 0, 2.6, D / 2 - 0.15, L, 0.24, 0.24, W1, 'x');
        M.box('stone', L / 2 - 1.4, 0.5, -D / 2 + 1.2, 1.8, 1.0, 1.6, W1); // the forge
        M.box('dark', L / 2 - 1.4, 1.02, -D / 2 + 1.2, 1.0, 0.04, 0.8, W1);
        this.thatchRoof(M, st, L, D, 2.6, 1.0);
        this.chimney(M, L / 2 - 1.4, -D / 2 + 1.2, 6.2, g.drop);
        M.box('stone', L / 2 - 3.0, 0.4, -0.3, 0.6, 0.8, 0.5, [0.45, 0.45, 0.5]); // the anvil
        prop('barrel', -L / 2 + 0.8, D / 2 + 0.8, h(410) * 6); prop('bucket', L / 2 - 3.0, 0.6, h(411) * 6);
        this.woodpile(M, -L / 2 - 1.2, 0, 3, Math.PI / 2, h);
        const p = at(L / 2 - 1.4, -D / 2 + 1.2);
        emitters.push({ x: p.x, y: ground(p.x, p.z) + 6.6 * METRE, z: p.z, strength: 1.2 });
        break;
      }
      case 'market': { // stalls under awnings around the market ground, with their goods
        begin(8, 8);
        const n = 4 + Math.floor(h(420) * 3);
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + h(421) * 0.8, r = 5.2 + h(422 + k) * 1.2;
          const sx = Math.cos(a) * r, sz = Math.sin(a) * r;
          const save = M.m.clone();
          M.m.multiply(new THREE.Matrix4().makeTranslation(sx, 0, sz).multiply(new THREE.Matrix4().makeRotationY(-a + Math.PI / 2)));
          this.stall(M, st, h(430 + k), k);
          M.m.copy(save);
          const goods = ['crate', 'basket', 'barrel', 'cask'];
          for (let j = 0; j < 2; j++) prop(goods[(k + j) % 4], sx + Math.cos(a) * (1.4 + j * 0.7) - Math.sin(a) * (j - 0.5) * 1.2, sz + Math.sin(a) * (1.4 + j * 0.7) + Math.cos(a) * (j - 0.5) * 1.2, h(440 + k * 3 + j) * 6, 1);
        }
        break;
      }
      case 'temple': {
        if (st.era === 0) { // a ring of standing stones about an altar stone
          begin(6, 6);
          for (let k = 0; k < 11; k++) {
            const a = (k / 11) * Math.PI * 2, r = 5.5;
            M.box('stone', Math.cos(a) * r, 1.2 + h(450 + k) * 0.6, Math.sin(a) * r, 1.0, 2.4 + h(450 + k) * 1.2, 0.6, [0.85, 0.85, 0.82], 'y', -a + Math.PI / 2, false);
          }
          M.box('stone', 0, 0.45, 0, 2.0, 0.9, 1.1, [0.8, 0.78, 0.75]);
          break;
        }
        const L = 9, D = 6; // a timber shrine on a stone platform, under a tall thatched roof
        const g = begin(L / 2 + 1, D / 2 + 1);
        M.box('stone', 0, -g.drop / 2 + 0.25, 0, L + 2, g.drop + 0.5, D + 2, W1);
        M.frame(M.m.elements[12], M.m.elements[13] + 0.5 * METRE, M.m.elements[14], Math.atan2(M.m.elements[8], M.m.elements[10]), METRE);
        this.framedWalls(M, st, L, D, 2.8, st.daub[0], h, true);
        this.door(M, st, 0, D, 2.2, 1.4);
        this.thatchRoof(M, st, L, D, 2.8, 1.6);
        for (const sx of [-1, 1]) M.log('timber', [sx * 1.8, -0.5, D / 2 + 2.2], [sx * 1.8, 4.2, D / 2 + 2.2], 0.15, W1, 6);
        M.box('cloth', 0, 3.8, D / 2 + 2.22, 3.4, 0.5, 0.04, st.cloth);
        break;
      }
      case 'barracks': case 'library': default: {
        const L = l.type === 'barracks' ? 14 : 10, D = 6;
        const g = begin(L / 2, D / 2);
        if (l.type === 'barracks') this.longhouse(M, st, L, D, g.drop, h);
        else this.cottage(M, st, L, D, 2.8, g.drop, h, true);
        if (home) { const p = at(0, 0); emitters.push({ x: p.x, y: ground(p.x, p.z) + 7 * METRE, z: p.z, strength: 0.7 }); }
        break;
      }
    }
    void props;
  }

  /** A market stall: a plank counter, four posts and a striped awning. */
  private stall(M: Mesher, st: Style, k: number, i: number) {
    M.box('planks', 0, 0.85, 0, 2.6, 0.1, 1.0, W1, 'x');
    M.box('planks', 0, 0.45, 0.45, 2.6, 0.8, 0.06, [0.85, 0.82, 0.78], 'x');
    for (const [x, z] of [[-1.25, -0.45], [1.25, -0.45], [-1.25, 0.45], [1.25, 0.45]]) M.box('timber', x, z < 0 ? 1.15 : 1.05, z, 0.1, z < 0 ? 2.3 : 2.1, 0.1, W1, 'y');
    const cols: RGB[] = [st.cloth, lin(0xb8452f), lin(0xd8b240), lin(0x3f7fa8), lin(0xe8e0cc), lin(0x6e8a3a)];
    const c = cols[(i + Math.floor(k * 6)) % cols.length];
    M.orientQuad('cloth', [-1.45, 2.3, -0.7], [1.45, 2.3, -0.7], [1.45, 1.95, 1.0], [-1.45, 1.95, 1.0], [0, 1, 0.2], c);
  }

  /**
   * The town's outline: for each direction from its centre the farthest building corner, smoothed around the ring;
   * and its gates, where the land's roads leave (a road tile on the ring with another beyond it), at most five, apart.
   */
  private outline(plan: TownPlan, s: Settlement, cx: number, cy: number): Outline {
    const T = this.w.T;
    const plaza = plan.lots.find((l) => l.kind === 'plaza') ?? plan.lots[0];
    const ox = cx + ((plaza?.gx ?? 0) + (plaza?.size ?? 1) / 2) * C, oz = cy + ((plaza?.gy ?? 0) + (plaza?.size ?? 1) / 2) * C;
    const K = 64;
    const R = new Array(K).fill(0.35);
    for (const l of plan.lots) {
      for (const [x, z] of [[l.gx, l.gy], [l.gx + l.size, l.gy], [l.gx, l.gy + l.size], [l.gx + l.size, l.gy + l.size]]) {
        const px = cx + x * C - ox, pz = cy + z * C - oz;
        const a = Math.atan2(pz, px), d = Math.hypot(px, pz);
        const k = ((Math.round((a / (Math.PI * 2)) * K) % K) + K) % K;
        for (let j = -3; j <= 3; j++) { const kk = (k + j + K) % K; R[kk] = Math.max(R[kk], d * Math.cos(j * Math.PI * 2 / K)); }
      }
    }
    // smoothed twice, then a margin that wanders a little (a palisade is set out by eye)
    let Rs = R;
    for (let it = 0; it < 2; it++) Rs = Rs.map((_, k) => (Rs[(k - 1 + K) % K] + Rs[k] * 2 + Rs[(k + 1) % K]) / 4);
    Rs = Rs.map((r, k) => r + 0.12 + (hash(s.id, k >> 2) - 0.5) * 0.05);
    const pt = (t: number): [number, number] => {
      const tt = ((t % K) + K) % K, k = Math.floor(tt), f = tt - k;
      const r = Rs[k] * (1 - f) + Rs[(k + 1) % K] * f, a = (tt / K) * Math.PI * 2;
      return [ox + Math.cos(a) * r, oz + Math.sin(a) * r];
    };
    const road = (x: number, z: number) => { const i = T.idx(Math.floor(x), Math.floor(z)); return i >= 0 && i < T.N ? T.road[i] : 0; };
    // score each direction: road on the ring and beyond it
    const score = Rs.map((_, k) => {
      const a = (k / K) * Math.PI * 2, r = Rs[k];
      const on = road(ox + Math.cos(a) * r, oz + Math.sin(a) * r), out = road(ox + Math.cos(a) * (r + 0.8), oz + Math.sin(a) * (r + 0.8));
      return on > 0.35 && out > 0.35 ? on + out : 0;
    });
    const gates: number[] = [];
    const order = score.map((v, k) => [v, k]).filter(([v]) => v > 0).sort((a, b) => b[0] - a[0]);
    for (const [, k] of order) {
      if (gates.length >= 5) break;
      if (gates.every((g) => Math.min(Math.abs(g - k), K - Math.abs(g - k)) >= K / 7)) gates.push(k);
    }
    if (!gates.length) gates.push(Math.floor(hash(s.id, 77) * K)); // a town with no road out still has a way in
    return { ox, oz, K, Rs, pt, gates, radius: Math.max(...Rs) };
  }

  /** The palisade: pointed stakes along the town's outline, with a gateway (posts, a lintel) where each road leaves. */
  private palisade(M: Mesher, O: Outline, s: Settlement, ground: (x: number, z: number) => number, n: number) {
    const { ox, oz, K, pt, gates } = O;
    const H = (n > 1 ? 4.2 : 3.4);
    let perim = 0;
    for (let k = 0; k < K; k++) { const a = pt(k), b = pt(k + 1); perim += Math.hypot(b[0] - a[0], b[1] - a[1]); }
    const perimM = perim / METRE;
    const stakes = Math.round(perimM / 0.36);
    const gapT = (2.4 / perimM) * K; // half a gateway (2.4 m), in the ring's parameter
    // written in metres about the town's centre (so the wood keeps its texture's scale)
    M.frame(ox, 0, oz, 0, METRE);
    const L = (x: number, y: number, z: number): V3 => [(x - ox) / METRE, y / METRE, (z - oz) / METRE];
    for (const g of gates) {
      for (const sd of [-1, 1]) {
        const [x, z] = pt(g + sd * gapT);
        const y = ground(x, z);
        if (y < 0.03) continue;
        M.log('timber', L(x, y - 0.6 * METRE, z), L(x, y + (H + 1.6) * METRE, z), 0.24, W1, 7);
      }
      const [ax, az] = pt(g - gapT), [bx, bz] = pt(g + gapT);
      const yl = Math.max(ground(ax, az), ground(bx, bz)) + (H + 1.1) * METRE;
      M.log('timber', L(ax, yl, az), L(bx, yl, bz), 0.2, W1, 6);
    }
    for (let i = 0; i < stakes; i++) {
      const t = (i / stakes) * K;
      if (gates.some((g) => { const d = Math.abs(t - g); return Math.min(d, K - d) < gapT; })) continue;
      const [x, z] = pt(t + (hash(s.id, i + 5000) - 0.5) * 0.02);
      const y = ground(x, z);
      // the river runs through: no stakes in the water (nor on its bank's last metres)
      if (y < 0.03 || this.el.riverGrid.sample(x, z, this.rs).s < 0.05) continue;
      const hh = H + (hash(s.id, i) - 0.5) * 0.6;
      const r = 0.15 + hash(s.id, i + 7000) * 0.05;
      const b = L(x, y, z);
      const lean = (hash(s.id, i + 9000) - 0.5) * 0.12;
      const top: V3 = [b[0] + lean, b[1] + hh, b[2] + lean * 0.5];
      M.log('timber', [b[0], b[1] - 0.6, b[2]], top, r, mixc(W1, [0.78, 0.72, 0.66], hash(s.id, i + 9999)), 5, false);
      // the sharpened point
      const tip: V3 = [top[0], top[1] + 0.45, top[2]];
      for (let k = 0; k < 4; k++) {
        const a0 = (k / 4) * Math.PI * 2, a1 = ((k + 1) / 4) * Math.PI * 2;
        M.orientTri('timber', [top[0] + Math.cos(a0) * r, top[1], top[2] + Math.sin(a0) * r], [top[0] + Math.cos(a1) * r, top[1], top[2] + Math.sin(a1) * r], tip, [Math.cos((a0 + a1) / 2), 0.5, Math.sin((a0 + a1) / 2)], [1.15, 1.1, 1.0]);
      }
    }
    // a rail along the inside, every few metres a brace
    void 0;
  }

  // ─── the ground: lanes, yards, the green, gardens ─────────────────────────

  /**
   * The ground decal: an image over the town (R worn earth, G tilled soil, B trampled grass). Lanes run from the
   * green out through each gate, bending as paths walked over years do; every door has its own path to the nearest
   * lane; yards are trodden before the doors and gardens tilled behind.
   */
  private decal(O: Outline, s: Settlement, ground: (x: number, z: number) => number, placed: Placed[]) {
    const pad = 0.6;
    const x0 = O.ox - O.radius - pad, z0 = O.oz - O.radius - pad, span = (O.radius + pad) * 2;
    const PX = 1024;
    const k = PX / span; // pixels per tile
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PX;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#000'; g.fillRect(0, 0, PX, PX);
    const X = (x: number) => (x - x0) * k, Z = (z: number) => (z - z0) * k;
    const hub: [number, number] = [O.ox, O.oz];
    // the lanes: from the green to each gate and on a little beyond (where the land's roads take over)
    const lanes: [number, number][][] = [];
    for (const [gi, t] of O.gates.entries()) {
      const [gx, gz] = O.pt(t);
      const dx = gx - hub[0], dz = gz - hub[1], len = Math.hypot(dx, dz) || 1;
      const ex = gx + dx / len * 0.45, ez = gz + dz / len * 0.45;
      const bend = (hash(s.id, gi + 40) - 0.5) * 0.35 * len, px = -dz / len, pz = dx / len;
      const line: [number, number][] = [];
      for (let i = 0; i <= 32; i++) {
        const u = i / 32;
        const wob = Math.sin(u * Math.PI) * bend + Math.sin(u * 9 + gi * 2.1) * 0.03 * Math.sin(u * Math.PI);
        line.push([hub[0] + (ex - hub[0]) * u + px * wob, hub[1] + (ez - hub[1]) * u + pz * wob]);
      }
      lanes.push(line);
    }
    // a path from each door to the nearest lane (or the green)
    const paths: [number, number][][] = [];
    for (const p of placed) {
      if (!p.door) continue;
      let best: [number, number] = hub, bd = Math.hypot(p.door[0] - hub[0], p.door[1] - hub[1]);
      for (const l of lanes) for (const q of l) { const d = Math.hypot(p.door[0] - q[0], p.door[1] - q[1]); if (d < bd) { bd = d; best = q; } }
      if (bd < 0.03) continue;
      const mx = (p.door[0] + best[0]) / 2 + (hash(Math.floor(p.x * 97), 3) - 0.5) * bd * 0.35, mz = (p.door[1] + best[1]) / 2 + (hash(Math.floor(p.z * 89), 5) - 0.5) * bd * 0.35;
      const line: [number, number][] = [];
      for (let i = 0; i <= 12; i++) { const u = i / 12, a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u; line.push([a * p.door[0] + b * mx + c * best[0], a * p.door[1] + b * mz + c * best[1]]); }
      paths.push(line);
    }
    const strokeAll = (lines: [number, number][][], wid: number, col: string, blur: number) => {
      g.strokeStyle = col; g.lineWidth = wid * k; g.filter = `blur(${blur}px)`;
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath();
      for (const l of lines) { g.moveTo(X(l[0][0]), Z(l[0][1])); for (const q of l) g.lineTo(X(q[0]), Z(q[1])); }
      g.stroke();
    };
    g.globalCompositeOperation = 'lighter';
    // worn grass beside the ways (blue), then the bare earth (red), each softened
    strokeAll(lanes, 7.5 * METRE, 'rgb(0,0,140)', 8);
    strokeAll(paths, 3.4 * METRE, 'rgb(0,0,110)', 5);
    strokeAll(lanes, 3.6 * METRE, 'rgb(190,0,0)', 3);
    strokeAll(paths, 1.5 * METRE, 'rgb(165,0,0)', 2);
    // the green: trodden about the well or fire; the market ground bare
    for (const p of placed) {
      if (p.kind !== 'plaza' && p.kind !== 'market') continue;
      g.filter = 'blur(12px)'; g.fillStyle = p.kind === 'plaza' ? 'rgb(120,0,130)' : 'rgb(170,0,70)';
      g.beginPath(); g.ellipse(X(p.x), Z(p.z), p.r * k * 0.8, p.r * k * 0.7, hash(s.id, 11) * 3, 0, Math.PI * 2); g.fill();
    }
    // the yards before the doors
    g.filter = 'blur(6px)';
    for (const p of placed) if (p.door) { g.fillStyle = 'rgb(90,0,40)'; g.beginPath(); g.ellipse(X(p.door[0]), Z(p.door[1]), 2.6 * METRE * k, 1.9 * METRE * k, 0, 0, Math.PI * 2); g.fill(); }
    // the gardens, tilled in rows (green)
    g.filter = 'blur(1.5px)';
    for (const p of placed) if (p.garden) {
      g.fillStyle = 'rgb(0,200,0)';
      g.beginPath(); g.moveTo(X(p.garden[0][0]), Z(p.garden[0][1])); for (const q of p.garden) g.lineTo(X(q[0]), Z(q[1])); g.closePath(); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g.filter = 'none';
    // no lane, yard or garden on the water: a lane meets the river at a ford or a bridge, not across it
    {
      const img = g.getImageData(0, 0, PX, PX), d = img.data, B = 4, rs = { s: 0, L: 0 };
      const T = this.w.T;
      for (let by = 0; by < PX; by += B) for (let bx = 0; bx < PX; bx += B) {
        const x = x0 + (bx + B / 2) / k, z = z0 + (by + B / 2) / k;
        const tx = Math.floor(x), tz = Math.floor(z);
        const lake = tx >= 0 && tz >= 0 && tx < T.W && tz < T.H && T.biome[tz * T.W + tx] <= 2;
        const s = this.el.riverGrid.sample(x, z, rs).s;
        if (!lake && s > 0.06) continue;
        const keep = lake ? 0 : Math.max(0, Math.min(1, (s - 0.01) / 0.05));
        for (let yy = by; yy < by + B; yy++) for (let xx = bx; xx < bx + B; xx++) {
          const o = (yy * PX + xx) * 4;
          d[o] *= keep; d[o + 1] *= keep; d[o + 2] *= keep;
        }
      }
      g.putImageData(img, 0, 0);
    }
    const mask = { data: g.getImageData(0, 0, PX, PX).data, x0, z0, span, px: PX };
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.flipY = false;
    tex.anisotropy = 4;
    // the mesh: a grid over the town that follows the ground
    const N = 96;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = x0 + (i / N) * span, z = z0 + (j / N) * span;
      pos.push(x, ground(x, z) + 0.1 * METRE, z);
      uv.push(i / N, j / N);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.groundDecalMaterial(tex));
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    return { mesh, tex, mask };
  }

  // ─── props ────────────────────────────────────────────────────────────────

  /**
   * Instances every shown town's props, each at the detail its size on screen needs: the full scan only where a
   * prop stands within a few metres of the camera (where its 1,000 to 2,500 triangles show), the light level
   * (300 or so) everywhere else.
   */
  private updateProps(camPos: THREE.Vector3) {
    const pxK = (this.uniforms.uPxK?.value as number) || 1300;
    // the camera's place, in steps of a metre or two: the props are re-sorted only as it moves that far
    const q0 = Math.max(0.03, camPos.y * 0.08);
    const sig = [...this.towns.keys()].join(',') + '|' + Math.round(camPos.x / q0) + ',' + Math.round(camPos.y / q0) + ',' + Math.round(camPos.z / q0);
    if (sig === this.propsSig) return;
    this.propsSig = sig;
    const lists = new Map<string, Prop[][]>();
    for (const t of this.towns.values()) for (const p of t.props) {
      let l = lists.get(p.model); if (!l) lists.set(p.model, l = [[], []]);
      const d = Math.hypot(p.x - camPos.x, p.y - camPos.y, p.z - camPos.z);
      // a metre-sized prop drawn more than 70 px tall gets the full scan
      l[pxK * METRE * p.s / Math.max(1e-4, d) > 70 ? 0 : 1].push(p);
    }
    for (const ms of this.propMeshes.values()) for (const m of ms) { this.group.remove(m); m.dispose(); }
    this.propMeshes.clear();
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (const [model, byLod] of lists) {
      const pair = this.A.models[model];
      if (!pair) continue;
      const out: THREE.InstancedMesh[] = [];
      byLod.forEach((list, lod) => {
        if (!list.length) return;
        const md = pair[lod];
        const im = new THREE.InstancedMesh(md.geometry, md.material, list.length);
        list.forEach((p, i) => { m4.compose(v.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), sc.set(p.s, p.s, p.s)); im.setMatrixAt(i, m4); });
        im.castShadow = this.shadows; im.receiveShadow = true;
        im.computeBoundingSphere();
        this.group.add(im);
        out.push(im);
      });
      this.propMeshes.set(model, out);
    }
  }

  dispose() {
    for (const id of [...this.towns.keys()]) this.drop(id);
    for (const ms of this.propMeshes.values()) for (const m of ms) m.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
  }
}
