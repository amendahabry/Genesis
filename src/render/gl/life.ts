// ─── Life in 3D: people, carts, soldiers, boats and smoke ───────────────────
// Everything here stands where the simulation puts it, every frame:
// - each citizen on screen, at their simulated position (smoothed between the
//   simulation's steps by the renderer), dressed in their trade's colour, green
//   when sick, smaller as a child; one standing in the water is fishing, in a boat;
// - each merchant on a trade journey as an ox cart, loaded with the colour of the
//   goods it carries (empty on the way home), facing where it is bound;
// - each army as its soldiers (up to 60 shown) in ranks around its position, in
//   its realm's colour, facing its target;
// - smoke from the chimneys and forges the towns report (towns.ts): only from a
//   workshop or a home someone is in.
// Figures turn to face the way they move, and walk as far as the simulation moves
// them: the stride's phase advances with the distance covered (1.5 m a step), so a
// person standing still stands still, and the legs never slide or run in place.
//
// People are their real size (1.7 m, a child less) up close; from far, figures grow
// (up to 5.5 times) so a crowd, a caravan or an army stays visible at the kingdom view.
//
// Close to the camera (a person drawn taller than NEAR_PX pixels), up to `nearMax` people (graphics: figures), the nearest first,
// are drawn as themselves (figure.ts): their face, build, age, hair and clothes from appearanceOf, walking as far
// as they move; the others stay instanced figures. A figure is built at most two a frame, rebuilt when the
// person's look changes (they age, change trade or season), and freed a few seconds after leaving the view.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from '../../sim/world';
import type { Citizen } from '../../sim/types';
import { PROF_COLOR } from '../renderer';
import type { Elevation } from './elevation';
import type { Emitter } from './towns';
import { appearanceOf } from '../../sim/appearance';
import { animate, buildFigure, disposeFigure, dropFigureMaterial, type Figure } from './figure';
import type { Act } from '../../sim/presence';
import { HOURS_GLSL, FORGE } from '../../sim/routine';

/** Where presence puts a person this frame (in tiles), what they are doing, and which way they face (as `face`). */
export interface Posed { x: number; z: number; face: number; act: Act; inside: boolean; look?: 'up' | 'down'; talking?: boolean; seated?: 'ground'; own?: boolean }
/** How someone in a talk takes part at this moment: speaking, or answering what was said. */
export interface TalkPart { speaking: boolean; react?: 'nod' | 'shake' | 'think'; reactT?: number }

/** A part of a mesh: tinted per instance (0) or keeping its own colour (1). */
function part(g: THREE.BufferGeometry, own: number, hex: number) {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  const n = ng.attributes.position.count;
  const c = new THREE.Color(hex);
  const col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.setAttribute('aOwn', new THREE.BufferAttribute(new Float32Array(n).fill(own), 1));
  return ng;
}
const merged = (parts: THREE.BufferGeometry[]) => { const g = mergeGeometries(parts)!; g.computeVertexNormals(); return g; };

/** Metres, in tiles (a tile is 36 m). */
const M = 1 / 36;
/** People are drawn as themselves when taller than this many pixels on screen (at most `nearMax` at once). */
export const NEAR_PX = 36;
/** A person's height, in tiles. */
const PERSON_H = 1.72 * M;

/** A limb's part: tagged with which limb it is (for the walk), in metres; returned scaled to tiles. */
function limb(g: THREE.BufferGeometry, own: number, hex: number, which: number) {
  const p = part(g.scale(M, M, M), own, hex);
  p.setAttribute('aLimb', new THREE.BufferAttribute(new Float32Array(p.attributes.position.count).fill(which), 1));
  return p;
}

/**
 * A person, in metres (1.72 m tall), facing +x: legs in hose with shoes, a tunic (tinted by their trade) belted
 * at the waist, sleeves to the wrist, hands, a head with hair or a hood. Each leg and arm is its own limb (aLimb:
 * the legs -1 and 1, the arms -2 and 2), swung about the hip or the shoulder by the walk.
 */
function personGeometry(spear: boolean) {
  const skin = 0xd9a77e, hose = 0x4a3b2e, shoe = 0x2a1e16, hair = 0x3b2a1e;
  const p: THREE.BufferGeometry[] = [];
  for (const sd of [-1, 1]) {
    p.push(limb(new THREE.CylinderGeometry(0.075, 0.06, 0.82, 7).translate(0, 0.43, sd * 0.1), 1, hose, sd));
    p.push(limb(new THREE.BoxGeometry(0.24, 0.08, 0.11).translate(0.04, 0.04, sd * 0.1), 1, shoe, sd));
    p.push(limb(new THREE.CylinderGeometry(0.058, 0.05, 0.56, 6).translate(0, 1.12, sd * 0.24), 0, 0xffffff, sd * 2));
    p.push(limb(new THREE.IcosahedronGeometry(0.055, 0).translate(0, 0.8, sd * 0.24), 1, skin, sd * 2));
  }
  // the tunic: wider at the hem, a little narrower at the shoulders, with a collar
  p.push(limb(new THREE.CylinderGeometry(0.17, 0.23, 0.82, 9).translate(0, 1.03, 0).scale(1, 1, 1.15), 0, 0xffffff, 0));
  p.push(limb(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 9).translate(0, 0.98, 0).scale(1, 1, 1.15), 1, 0x3a2a1c, 0)); // the belt
  p.push(limb(new THREE.CylinderGeometry(0.07, 0.08, 0.1, 7).translate(0, 1.48, 0), 1, skin, 0)); // the neck
  p.push(limb(new THREE.IcosahedronGeometry(0.115, 1).scale(1, 1.12, 0.95).translate(0.01, 1.6, 0), 1, skin, 0));
  p.push(limb(new THREE.SphereGeometry(0.122, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1.05, 1.1, 1).translate(-0.015, 1.62, 0), 1, hair, 0));
  if (spear) {
    p.push(limb(new THREE.CylinderGeometry(0.02, 0.02, 2.3, 5).translate(0.12, 1.15, 0.3), 1, 0x6b5238, 0)); // spear
    p.push(limb(new THREE.ConeGeometry(0.04, 0.22, 4).translate(0.12, 2.4, 0.3), 1, 0xb8bcc2, 0)); // its head
    p.push(limb(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 10).rotateX(Math.PI / 2).translate(0.2, 1.05, -0.32), 0, 0xffffff, 0)); // shield
    p.push(limb(new THREE.SphereGeometry(0.135, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(0, 1.63, 0), 1, 0x8a8e94, 0)); // helmet
  }
  return merged(p);
}

/** An ox cart: the cargo (tinted by its goods), the cart, two wheels and the ox; facing +x. */
function cartGeometry() {
  return merged([
    part(new THREE.BoxGeometry(0.05, 0.018, 0.032).translate(-0.01, 0.038, 0), 0, 0xffffff), // cargo
    part(new THREE.BoxGeometry(0.062, 0.012, 0.04).translate(-0.01, 0.024, 0), 1, 0x6b4a2b), // cart bed
    part(new THREE.CylinderGeometry(0.014, 0.014, 0.006, 8).rotateX(Math.PI / 2).translate(-0.012, 0.014, 0.024), 1, 0x2e231a),
    part(new THREE.CylinderGeometry(0.014, 0.014, 0.006, 8).rotateX(Math.PI / 2).translate(-0.012, 0.014, -0.024), 1, 0x2e231a),
    part(new THREE.BoxGeometry(0.04, 0.004, 0.004).translate(0.035, 0.022, 0), 1, 0x5a3f26), // shaft
    part(new THREE.BoxGeometry(0.034, 0.02, 0.018).translate(0.062, 0.026, 0), 1, 0x8c6a48), // ox
    part(new THREE.BoxGeometry(0.012, 0.012, 0.012).translate(0.083, 0.031, 0), 1, 0x7a5a3c), // its head
    part(new THREE.BoxGeometry(0.006, 0.016, 0.014).translate(0.062, 0.008, 0), 1, 0x6e5238), // its legs
  ]);
}

/** A fishing boat (under the fisher standing in it); facing +x. */
function boatGeometry() {
  const hull = new THREE.CylinderGeometry(0.02, 0.012, 0.075, 6, 1).rotateZ(Math.PI / 2).scale(1, 0.55, 0.75).translate(0, 0.004, 0);
  return merged([part(hull, 1, 0x7a5434), part(new THREE.BoxGeometry(0.06, 0.003, 0.018).translate(0, 0.014, 0), 1, 0x9c7a52)]);
}

const VERT = /* glsl */`
attribute float aOwn;
uniform vec3 uCamPos;
uniform float uPxK;
uniform float uMinPx;
uniform float uFigH;
// from far, figures grow about their feet so they stay a few pixels tall
float lifeGrow() {
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float ppt = uPxK / max(0.01, length(uCamPos - ip));
  return clamp(uMinPx / (ppt * uFigH), 1.0, 5.5);
}
#ifdef WALK
attribute float aLimb;
attribute vec2 aWalk; // the stride's phase (radians) and how much the figure is walking (0 to 1)
// the walk: legs swing about the hip, arms (the other way) about the shoulder; the body bobs at each step
vec3 lifePose(vec3 p) {
  float s = sin(aWalk.x) * aWalk.y;
  float side = sign(aLimb);
  float leg = step(abs(aLimb), 1.5) * step(0.5, abs(aLimb));
  float arm = step(1.5, abs(aLimb));
  float a = s * side * (leg * 0.55 - arm * 0.45);
  float pivot = mix(0.86, 1.4, arm) / 36.0;
  vec2 q = vec2(p.x, p.y - pivot);
  q = vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a));
  vec3 r = mix(p, vec3(q.x, q.y + pivot, p.z), step(0.5, abs(aLimb)));
  r.y += abs(cos(aWalk.x)) * aWalk.y * 0.035 / 36.0;
  return r;
}
#else
vec3 lifePose(vec3 p) { return p; }
#endif
`;

function lifeMaterial(uniforms: Record<string, THREE.IUniform>, key: string, walk: boolean) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (walk) m.defines = { WALK: '' };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT)
      .replace('#include <begin_vertex>', 'vec3 transformed = lifePose(position) * lifeGrow();')
      // parts with their own colour are not tinted by the instance
      .replace('#include <color_vertex>', '#include <color_vertex>\n  vColor.xyz = mix(vColor.xyz, color.xyz, aOwn);');
  };
  m.customProgramCacheKey = () => 'genesis-life-' + key;
  return m;
}
function lifeDepth(uniforms: Record<string, THREE.IUniform>, key: string, walk: boolean) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  if (walk) m.defines = { WALK: '' };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT)
      .replace('#include <begin_vertex>', 'vec3 transformed = lifePose(position) * lifeGrow();');
  };
  m.customProgramCacheKey = () => 'genesis-life-depth-' + key;
  return m;
}

const GOOD_COL: Record<string, number> = { food: 0xe0b840, wood: 0x8a5a32, stone: 0xb9b4aa, ore: 0xb86a3a, tools: 0x8fa2b4, luxury: 0xb85cc8 };

export class Life {
  group = new THREE.Group();
  people: THREE.InstancedMesh;
  soldiers: THREE.InstancedMesh;
  carts: THREE.InstancedMesh;
  boats: THREE.InstancedMesh;
  smoke: THREE.InstancedMesh;
  private phase: THREE.InstancedBufferAttribute;
  private strength: THREE.InstancedBufferAttribute;
  private hours: THREE.InstancedBufferAttribute;
  private smokeVersion = -1;
  /** The ground the smoke was last filled for: puffs are placed only near the view. */
  private smokeBox = { x0: 0, y0: 0, x1: -1, y1: -1 };
  private heading = new Map<number, number>();
  /** Each walker's stride: its phase, how much it walks now, and where it was last frame. */
  private gait = new Map<number, { ph: number; amt: number; x: number; y: number; t: number }>();
  private now = 0;
  /** The people drawn as themselves, close to the camera (see the head of this file). */
  private near = new Map<number, { fig: Figure; key: string; seen: number; checked: number }>();
  nearGroup = new THREE.Group();
  /** The most people drawn as themselves (the graphics setting `figures`). */
  nearMax = 32;
  /** The thinking town's people where presence puts them (src/sim/presence.ts), set by the renderer each frame. */
  posed = new Map<number, Posed>();
  /** Who is speaking in a talk, and how the others take it (from the voices, or the talk's last line). */
  talkPart?: (id: number) => TalkPart | undefined;
  /** Where each person was drawn this frame (tiles: x, height, z), for sound placed in space. */
  where = new Map<number, [number, number, number]>();
  /** What each person drawn was doing this frame: their act, how much they walk (0..1) and their stride's phase (a
   * foot comes down at each half turn), for the sound of the town (src/ui/ambience.ts). */
  moving = new Map<number, { act: Act; amt: number; ph: number }>();
  /** The way each person drawn faced this frame (the figure's angle: facing (cos a, −sin a)), for the observer. */
  facing = new Map<number, number>();
  /** Someone not drawn: the one whose eyes the camera looks through (−1: no one). */
  hide = -1;
  /** Someone met face to face (app.ts): they turn to the one speaking with them (tiles), and talk. */
  faceTo: { id: number; x: number; y: number } | null = null;
  private shadows: boolean;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private col = new THREE.Color();
  private up = new THREE.Vector3(0, 1, 0);
  uniforms: Record<string, THREE.IUniform>;
  /** How many figures of each kind are drawn (for tests and stats). */
  counts = { people: 0, soldiers: 0, carts: 0, boats: 0, smoke: 0, near: 0 };

  constructor(private w: World, private el: Elevation, shared: Record<string, THREE.IUniform>, shadows: boolean) {
    this.shadows = shadows;
    this.group.add(this.nearGroup);
    this.uniforms = { uCamPos: shared.uCamPos, uPxK: shared.uPxK, uMinPx: { value: 5 } };
    // people and soldiers are sized by their height; the carts and boats keep their old measure (0.06)
    const figU = { ...this.uniforms, uFigH: { value: PERSON_H } }, oldU = { ...this.uniforms, uFigH: { value: 0.06 } };
    const make = (g: THREE.BufferGeometry, cap: number, key: string) => {
      const walk = !!g.attributes.aLimb;
      if (walk) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aWalk', a); }
      const U = walk ? figU : oldU;
      const m = new THREE.InstancedMesh(g, lifeMaterial(U, key, walk), cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = shadows;
      m.receiveShadow = true;
      m.customDepthMaterial = lifeDepth(U, key, walk);
      this.group.add(m);
      return m;
    };
    this.people = make(personGeometry(false), 8000, 'person');
    this.soldiers = make(personGeometry(true), 4000, 'soldier');
    this.carts = make(cartGeometry(), 1500, 'cart');
    this.boats = make(boatGeometry(), 1500, 'boat');
    this.boats.castShadow = false;
    // smoke: puffs rising from each chimney, each puff on its own cycle
    // a soft round sprite turned to face the camera, billowing as it rises and fades (eight puffs a chimney)
    const puff = new THREE.PlaneGeometry(1, 1);
    const cap = 6400;
    this.phase = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    this.strength = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    this.hours = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    puff.setAttribute('aPhase', this.phase);
    puff.setAttribute('aStr', this.strength);
    puff.setAttribute('aHours', this.hours);
    const sm = new THREE.MeshLambertMaterial({ color: 0xcfcdca, transparent: true, depthWrite: false });
    const smokeU = { uTime: shared.uTime, uHour: shared.uHour, uSeason: shared.uSeason, uCamPos: shared.uCamPos, uPxK: shared.uPxK, uWindDir: { value: new THREE.Vector2(0.8, 0.6) } };
    sm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, smokeU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
attribute float aPhase;
attribute float aStr;
attribute float aHours;
uniform float uTime;
uniform float uHour;
${HOURS_GLSL}
uniform vec4 uSeason;
uniform vec3 uCamPos;
uniform float uPxK;
uniform vec2 uWindDir;
varying float vAlpha;
varying vec2 vPuff;
varying float vSeed;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) + vec3(0.0, 0.6, 0.0));')
        .replace('#include <begin_vertex>', `
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float t = fract(uTime * 0.09 + aPhase);
  float ppt = uPxK / max(0.01, length(uCamPos - ip));
  float big = clamp(22.0 / ppt, 1.0, 1.7);
  // a hearth smokes more in the cold months; a forge (strength over 1) the same all year
  float season = aStr > 1.0 ? 1.0 : 0.55 + 0.45 * uSeason.w + 0.2 * uSeason.z;
  // and by the hour (src/sim/routine.ts): a hearth fed for the morning and evening meals, kept up while the household
  // is up, banked low while it sleeps; a forge worked through the smith's working day, embers otherwise
  float now = aStr > 1.0 ? 0.06 + 0.94 * smoothstep(${(FORGE[0] - 0.5).toFixed(2)}, ${FORGE[0].toFixed(2)}, uHour) * (1.0 - smoothstep(${FORGE[1].toFixed(2)}, ${(FORGE[1] + 0.5).toFixed(2)}, uHour))
    : 0.2 + 0.45 * upNow(aHours, uHour) + 0.55 * mealNow(aHours, uHour) * upNow(aHours, uHour);
  vAlpha = (1.0 - t) * smoothstep(0.0, 0.1, t) * 0.42 * min(aStr, 1.2) * season * now;
  vPuff = uv; vSeed = aPhase * 17.0;
  // a puff leaves the chimney about 0.6 m across and spreads to 3 m as it rises some 9 m and drifts downwind
  float M = 1.0 / 36.0;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 upv = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float size = (0.6 + t * 2.6) * M * big * 1.6;
  float spin = aPhase * 6.28 + t * 1.2;
  vec2 c = mat2(cos(spin), -sin(spin), sin(spin), cos(spin)) * position.xy;
  vec3 transformed = (right * c.x + upv * c.y) * size;
  transformed += vec3(uWindDir.x * t * 6.0 * M + sin(aPhase * 40.0) * 0.6 * M * t, t * 9.0 * M, uWindDir.y * t * 6.0 * M) * big;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAlpha;\nvarying vec2 vPuff;\nvarying float vSeed;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  // a soft, lumpy disc: three overlapping blobs, so no two puffs have the same outline
  vec2 q = vPuff * 2.0 - 1.0;
  float d = length(q);
  float lump = 0.0;
  for (int i = 0; i < 3; i++) {
    float a = vSeed + float(i) * 2.1;
    lump = max(lump, 1.0 - length(q - 0.32 * vec2(cos(a), sin(a))) / 0.68);
  }
  float m = smoothstep(0.0, 0.55, lump) * smoothstep(1.0, 0.6, d);
  diffuseColor.rgb *= 0.85 + 0.15 * (1.0 - d);
  diffuseColor.a *= vAlpha * m;
  if (diffuseColor.a < 0.003) discard;`);
    };
    sm.customProgramCacheKey = () => 'genesis-smoke-2';
    this.smoke = new THREE.InstancedMesh(puff, sm, cap);
    this.smoke.count = 0;
    this.smoke.frustumCulled = false;
    this.smoke.renderOrder = 3;
    this.group.add(this.smoke);
  }

  setShadows(on: boolean) { this.shadows = on; for (const m of [this.people, this.soldiers, this.carts]) m.castShadow = on; for (const n of this.near.values()) n.fig.mesh.castShadow = on; }

  /** Who is drawn as themselves this frame: the nearest people the camera sees taller than NEAR_PX, at most `nearMax`. */
  private closest(people: Citizen[]) {
    const cam = this.uniforms.uCamPos.value as THREE.Vector3, k = this.uniforms.uPxK.value as number;
    const out: { id: number; d: number }[] = [];
    for (const c of people) {
      const P = this.posed.get(c.id);
      if (P?.inside) continue;
      const x = P ? P.x : c._rx ?? c.x, z = P ? P.z : c._ry ?? c.y, d = Math.hypot(cam.x - x, cam.y - this.el.at(x, z), cam.z - z);
      if ((k / Math.max(0.01, d)) * PERSON_H >= NEAR_PX) out.push({ id: c.id, d });
    }
    out.sort((a, b) => a.d - b.d);
    return new Set(out.slice(0, this.nearMax).map((o) => o.id));
  }

  /** The ground as drawn, for those seen close (set by the renderer; the land's own height until then). */
  ground: (x: number, z: number) => number = (x, z) => this.el.at(x, z);

  /** The height a figure stands at: the ground (`close`: as drawn, under their feet), or the water's surface (a fisher in a boat). */
  private stand(x: number, y: number, close = false) {
    const g = this.el.at(x, y);
    const T = this.w.T, i = Math.floor(y) * T.W + Math.floor(x);
    const lake = i >= 0 && i < T.N ? this.el.lakeLevel[i] : NaN;
    const water = Number.isNaN(lake) ? 0 : lake;
    return g < water ? { y: water, wet: true } : { y: close ? this.ground(x, y) : g, wet: false };
  }

  /** The way a figure faces: the way it last moved, else a fixed direction of its own. */
  private face(id: number, dx: number, dy: number) {
    if (dx * dx + dy * dy > 1e-6) { const a = Math.atan2(-dy, dx); this.heading.set(id, a); return a; }
    return this.heading.get(id) ?? (id * 2.399) % (Math.PI * 2);
  }

  private put(mesh: THREE.InstancedMesh, n: number, x: number, y: number, z: number, angle: number, scale: number, hex: number | THREE.Color) {
    this.q.setFromAxisAngle(this.up, angle);
    this.m4.compose(this.v.set(x, y, z), this.q, this.s.set(scale, scale, scale));
    mesh.setMatrixAt(n, this.m4);
    if (typeof hex === 'number') this.col.setHex(hex); else this.col.copy(hex);
    mesh.setColorAt(n, this.col);
  }

  /**
   * Places everyone for this frame: `people` are the citizens on screen (not in an army or on a journey) and
   * `traders` the merchants on journeys, with positions smoothed by the renderer (_rx, _ry); `showPeople` is
   * false when the camera is too far for figures (the 2D layer draws the crowd as dots then).
   */
  update(people: Citizen[], traders: Citizen[], showPeople: boolean, smoke: Emitter[], smokeVersion: number, view: { x0: number; y0: number; x1: number; y1: number }) {
    let np = 0, nb = 0, nc = 0, ns = 0;
    const t = performance.now() / 1000, dt = Math.min(0.25, Math.max(0, t - this.now));
    this.now = t;
    const walk = this.people.geometry.attributes.aWalk as THREE.InstancedBufferAttribute;
    const close = showPeople && this.nearMax > 0 ? this.closest(people) : new Set<number>();
    let built = 0;
    this.where.clear(); this.facing.clear(); this.moving.clear(); // no one is where they were last drawn once they are no longer drawn
    if (showPeople) {
      for (const c of people) {
        if (np >= this.people.instanceMatrix.count) break;
        const P = this.posed.get(c.id);
        if (P?.inside) continue; // indoors: unseen, as in the town view
        const x = P ? P.x : c._rx ?? c.x, y = P ? P.z : c._ry ?? c.y;
        const st = this.stand(x, y, close.has(c.id));
        const met = this.faceTo?.id === c.id ? this.faceTo : null;
        const a = met ? Math.atan2(-(met.y - y), met.x - x) : P ? P.face : this.face(c.id, c.x - x, c.y - y);
        this.where.set(c.id, [x, st.y, y]); this.facing.set(c.id, a);
        const child = c.prof === 'child';
        const hex = c.disease ? 0x8fcf5a : parseInt(PROF_COLOR[c.prof].slice(1), 16);
        if (st.wet && c.id !== this.hide && nb < this.boats.instanceMatrix.count) { this.put(this.boats, nb++, x, st.y, y, a, 1, 0xffffff); }
        // the stride: the phase moves with the ground covered (a step is 0.75 m, a stride two), at most a brisk pace
        let gt = this.gait.get(c.id);
        if (!gt || t - gt.t > 1) gt = { ph: (c.id * 1.7) % 6.28, amt: 0, x, y, t };
        const moved = Math.hypot(x - gt.x, y - gt.y) / M; // metres since last frame
        const sz = child ? 0.68 : 1;
        const speed = dt > 0 ? moved / dt : 0;
        gt.ph += Math.min(moved, 3.2 * dt) / (1.5 * sz) * Math.PI * 2;
        gt.amt += ((speed > 0.15 && !st.wet ? Math.min(1, 0.4 + speed / 2.5) : 0) - gt.amt) * Math.min(1, dt * 8);
        gt.x = x; gt.y = y; gt.t = t;
        this.gait.set(c.id, gt);
        this.moving.set(c.id, { act: P && P.act !== 'walk' && P.act !== 'sleep' ? P.act : gt.amt > 0.3 ? 'walk' : 'stand', amt: st.wet ? 0 : gt.amt, ph: gt.ph });
        if (c.id === this.hide) continue; // looked through, not at (but their steps are heard: they are the one walking)
        if (close.has(c.id) && !st.wet) {
          // drawn as themselves
          let n = this.near.get(c.id);
          if (n && t - n.checked > 2) { n.checked = t; if (appearanceOf(this.w, c).key !== n.key) { disposeFigure(n.fig); this.near.delete(c.id); n = undefined; } }
          if (!n && built < 2) {
            const ap = appearanceOf(this.w, c), fig = buildFigure(ap);
            fig.root.scale.setScalar(M); fig.mesh.castShadow = this.shadows;
            this.nearGroup.add(fig.root);
            n = { fig, key: ap.key, seen: t, checked: t }; this.near.set(c.id, n); built++;
          }
          if (n) {
            n.seen = t;
            n.fig.root.visible = true;
            n.fig.root.position.set(x, st.y, y);
            n.fig.root.rotation.y = a + Math.PI / 2; // the figure faces +z; instanced figures face +x
            let act: Act = P && P.act !== 'walk' && P.act !== 'sleep' ? P.act : gt.amt > 0.3 ? 'walk' : 'stand';
            // met face to face, they leave off what they were doing and talk (sitting on, if they sat)
            const sits = P?.seated || act === 'sit' || act === 'eat' || act === 'gaze';
            if (met && !sits) act = 'talk';
            const part = act === 'talk' || P?.talking || met ? this.talkPart?.(c.id) : undefined;
            animate(n.fig, { act, t, own: P?.own, moved: Math.min(moved, 3.2 * dt), look: met ? undefined : P?.look, speaking: part?.speaking, react: part?.react, reactT: part?.reactT, seated: P?.act === 'gaze' ? 'ground' : P?.seated });
            continue;
          }
        }
        walk.setXY(np, gt.ph % (Math.PI * 2), gt.amt);
        this.put(this.people, np++, x, st.y + (st.wet ? 0.008 : 0), y, a, sz, hex);
      }
    }
    // merchants on the road: ox carts with the goods they carry
    for (const c of traders) {
      if (!c.trip || nc >= this.carts.instanceMatrix.count) continue;
      const x = c._rx ?? c.x, y = c._ry ?? c.y;
      if (x < view.x0 - 2 || x > view.x1 + 2 || y < view.y0 - 2 || y > view.y1 + 2) continue;
      const dest = this.w.sById.get(c.trip.phase === 'out' ? c.trip.to : c.trip.from);
      const a = dest ? Math.atan2(-(dest.y - y), dest.x - x) : this.face(c.id, c.x - x, c.y - y);
      const st = this.stand(x, y);
      if (st.wet) continue; // a cart is never drawn afloat
      this.put(this.carts, nc++, x, st.y, y, a, 1, c.trip.qty > 0 ? GOOD_COL[c.trip.good] ?? 0xdddddd : 0x5a4a3a);
    }
    // armies: their soldiers in ranks, facing their target
    for (const army of this.w.armies) {
      if (army.x < view.x0 - 3 || army.x > view.x1 + 3 || army.y < view.y0 - 3 || army.y > view.y1 + 3) continue;
      const f = this.w.fById.get(army.faction);
      // (factionColor's CSS form is not one THREE.Color reads: the same hue and saturation, set directly)
      const col = f ? new THREE.Color().setHSL(f.hue / 360, 0.62, 0.45) : new THREE.Color(0x888888);
      const tgt = this.w.sById.get(army.target);
      const a = tgt ? Math.atan2(-(tgt.y - army.y), tgt.x - army.x) : 0;
      const n = Math.min(60, army.soldiers.length), per = 6;
      const fx = Math.cos(a), fz = -Math.sin(a); // forward, in world x and z
      for (let k = 0; k < n && ns < this.soldiers.instanceMatrix.count; k++) {
        const row = Math.floor(k / per), file = (k % per) - (per - 1) / 2;
        const back = row * 0.05 + 0.03, side = file * 0.042;
        const x = army.x - fx * back - fz * side, z = army.y - fz * back + fx * side;
        const st = this.stand(x, z);
        if (st.wet) continue;
        this.put(this.soldiers, ns++, x, st.y, z, a, 1, col);
      }
    }
    // only the slots in use go to the GPU (the buffers are sized for the busiest view)
    for (const [m, n] of [[this.people, np], [this.boats, nb], [this.carts, nc], [this.soldiers, ns]] as const) {
      if (n === 0 && m.count === 0) continue;
      m.count = n;
      m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n * 16);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) { m.instanceColor.clearUpdateRanges(); m.instanceColor.addUpdateRange(0, n * 3); m.instanceColor.needsUpdate = true; }
    }
    if (np > 0) { walk.clearUpdateRanges(); walk.addUpdateRange(0, np * 2); walk.needsUpdate = true; }
    // smoke: refilled when the towns' chimneys change, or when the view leaves the ground it was filled for
    // (the view and a margin of half its size; again when zoomed far in, so a full buffer is not kept for a corner)
    const b = this.smokeBox, vw = view.x1 - view.x0, vh = view.y1 - view.y0;
    const outside = view.x0 < b.x0 || view.y0 < b.y0 || view.x1 > b.x1 || view.y1 > b.y1;
    const tooBig = (b.x1 - b.x0) * (b.y1 - b.y0) > 16 * Math.max(1, vw * vh);
    if (smokeVersion !== this.smokeVersion || outside || tooBig) {
      this.smokeVersion = smokeVersion;
      this.smokeBox = { x0: view.x0 - vw / 2 - 1, y0: view.y0 - vh / 2 - 1, x1: view.x1 + vw / 2 + 1, y1: view.y1 + vh / 2 + 1 };
      const sb = this.smokeBox;
      const per = 8;
      let k = 0;
      for (const e of smoke) {
        if (e.x < sb.x0 || e.x > sb.x1 || e.z < sb.y0 || e.z > sb.y1) continue;
        for (let p = 0; p < per && k < this.smoke.instanceMatrix.count; p++, k++) {
          this.m4.makeTranslation(e.x, e.y, e.z);
          this.smoke.setMatrixAt(k, this.m4);
          this.phase.array[k] = p / per + ((e.x * 7.31 + e.z * 3.17) % 1);
          this.strength.array[k] = e.strength;
          this.hours.array[k] = e.hours ?? 0;
        }
      }
      this.smoke.count = k;
      for (const [a, size] of [[this.smoke.instanceMatrix, 16], [this.phase, 1], [this.strength, 1], [this.hours, 1]] as const) {
        a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, k) * size); a.needsUpdate = true;
      }
    }
    // figures not drawn this frame are hidden, and freed after a while out of view
    let nn = 0;
    for (const [id, n] of this.near) {
      if (n.seen === t) { nn++; continue; }
      n.fig.root.visible = false;
      if (t - n.seen > 4) { disposeFigure(n.fig); this.near.delete(id); }
    }
    this.counts = { people: np, soldiers: ns, carts: nc, boats: nb, smoke: this.smoke.count, near: nn };
    // forget the headings of those no longer about (bounded memory)
    if (this.heading.size > 20000) this.heading.clear();
    if (this.gait.size > 20000) this.gait.clear();
  }

  dispose() {
    for (const n of this.near.values()) disposeFigure(n.fig);
    this.near.clear();
    dropFigureMaterial();
    for (const m of [this.people, this.soldiers, this.carts, this.boats, this.smoke]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.customDepthMaterial?.dispose();
      m.dispose();
    }
  }
}
