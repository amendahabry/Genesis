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
// Figures turn to face the way they move. Nothing walks, sways or bobs on its own:
// motion is only the simulation's.
//
// From far, figures grow (up to 4 times) so a crowd, a caravan or an army stays
// visible at the kingdom view.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from '../../sim/world';
import type { Citizen } from '../../sim/types';
import { PROF_COLOR } from '../renderer';
import type { Elevation } from './elevation';
import type { Emitter } from './towns';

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

/** A person: a tunic (tinted), legs, and a head; facing +x. About 0.06 tall. */
function personGeometry(spear: boolean) {
  const p = [
    part(new THREE.CylinderGeometry(0.009, 0.013, 0.026, 6).translate(0, 0.031, 0), 0, 0xffffff), // tunic
    part(new THREE.CylinderGeometry(0.008, 0.007, 0.018, 5).translate(0, 0.009, 0), 1, 0x4a3b2e), // legs
    part(new THREE.IcosahedronGeometry(0.0085, 0).translate(0, 0.052, 0), 1, 0xd9a77e), // head
  ];
  if (spear) {
    p.push(part(new THREE.BoxGeometry(0.003, 0.085, 0.003).translate(0.006, 0.042, 0.012), 1, 0x6b5238)); // spear
    p.push(part(new THREE.ConeGeometry(0.004, 0.012, 4).translate(0.006, 0.09, 0.012), 1, 0xb8bcc2)); // its head
    p.push(part(new THREE.BoxGeometry(0.004, 0.022, 0.016).translate(0.012, 0.03, -0.01), 0, 0xffffff)); // shield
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
// from far, figures grow about their feet so they stay a few pixels tall
float lifeGrow() {
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float ppt = uPxK / max(0.01, length(uCamPos - ip));
  return clamp(uMinPx / (ppt * 0.06), 1.0, 4.0);
}
`;

function lifeMaterial(uniforms: Record<string, THREE.IUniform>, key: string) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT)
      .replace('#include <begin_vertex>', 'vec3 transformed = position * lifeGrow();')
      // parts with their own colour are not tinted by the instance
      .replace('#include <color_vertex>', '#include <color_vertex>\n  vColor.xyz = mix(vColor.xyz, color.xyz, aOwn);');
  };
  m.customProgramCacheKey = () => 'genesis-life-' + key;
  return m;
}
function lifeDepth(uniforms: Record<string, THREE.IUniform>, key: string) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT)
      .replace('#include <begin_vertex>', 'vec3 transformed = position * lifeGrow();');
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
  private smokeVersion = -1;
  /** The ground the smoke was last filled for: puffs are placed only near the view. */
  private smokeBox = { x0: 0, y0: 0, x1: -1, y1: -1 };
  private heading = new Map<number, number>();
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private col = new THREE.Color();
  private up = new THREE.Vector3(0, 1, 0);
  uniforms: Record<string, THREE.IUniform>;
  /** How many figures of each kind are drawn (for tests and stats). */
  counts = { people: 0, soldiers: 0, carts: 0, boats: 0, smoke: 0 };

  constructor(private w: World, private el: Elevation, shared: Record<string, THREE.IUniform>, shadows: boolean) {
    this.uniforms = { uCamPos: shared.uCamPos, uPxK: shared.uPxK, uMinPx: { value: 5 } };
    const make = (g: THREE.BufferGeometry, cap: number, key: string) => {
      const m = new THREE.InstancedMesh(g, lifeMaterial(this.uniforms, key), cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = shadows;
      m.receiveShadow = true;
      m.customDepthMaterial = lifeDepth(this.uniforms, key);
      this.group.add(m);
      return m;
    };
    this.people = make(personGeometry(false), 8000, 'person');
    this.soldiers = make(personGeometry(true), 4000, 'soldier');
    this.carts = make(cartGeometry(), 1500, 'cart');
    this.boats = make(boatGeometry(), 1500, 'boat');
    this.boats.castShadow = false;
    // smoke: puffs rising from each chimney, each puff on its own cycle
    // twenty faces: a puff is a few pixels across even in the street view
    const puff = new THREE.IcosahedronGeometry(0.018, 0);
    const cap = 4000;
    this.phase = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    this.strength = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    puff.setAttribute('aPhase', this.phase);
    puff.setAttribute('aStr', this.strength);
    const sm = new THREE.MeshLambertMaterial({ color: 0xd8d6d2, transparent: true, depthWrite: false });
    const smokeU = { uTime: shared.uTime, uSeason: shared.uSeason, uCamPos: shared.uCamPos, uPxK: shared.uPxK, uWindDir: { value: new THREE.Vector2(0.8, 0.6) } };
    sm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, smokeU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
attribute float aPhase;
attribute float aStr;
uniform float uTime;
uniform vec4 uSeason;
uniform vec3 uCamPos;
uniform float uPxK;
uniform vec2 uWindDir;
varying float vAlpha;`)
        .replace('#include <begin_vertex>', `
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float t = fract(uTime * 0.09 + aPhase);
  float ppt = uPxK / max(0.01, length(uCamPos - ip));
  float big = clamp(22.0 / ppt, 1.0, 1.7);
  // a hearth smokes more in the cold months; a forge (strength over 1) the same all year
  float season = aStr > 1.0 ? 1.0 : 0.55 + 0.45 * uSeason.w + 0.2 * uSeason.z;
  vAlpha = (1.0 - t) * smoothstep(0.0, 0.12, t) * 0.5 * min(aStr, 1.2) * season;
  vec3 transformed = position * (0.6 + t * 2.2) * big;
  transformed += vec3(uWindDir.x * t * 0.12, t * 0.28, uWindDir.y * t * 0.12) * big;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAlpha;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.a *= vAlpha;');
    };
    sm.customProgramCacheKey = () => 'genesis-smoke-1';
    this.smoke = new THREE.InstancedMesh(puff, sm, cap);
    this.smoke.count = 0;
    this.smoke.frustumCulled = false;
    this.smoke.renderOrder = 3;
    this.group.add(this.smoke);
  }

  setShadows(on: boolean) { for (const m of [this.people, this.soldiers, this.carts]) m.castShadow = on; }

  /** The height a figure stands at: the ground, or the water's surface (a fisher in a boat). */
  private stand(x: number, y: number) {
    const g = this.el.at(x, y);
    const T = this.w.T, i = Math.floor(y) * T.W + Math.floor(x);
    const lake = i >= 0 && i < T.N ? this.el.lakeLevel[i] : NaN;
    const water = Number.isNaN(lake) ? 0 : lake;
    return g < water ? { y: water, wet: true } : { y: g, wet: false };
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
    if (showPeople) {
      for (const c of people) {
        if (np >= this.people.instanceMatrix.count) break;
        const x = c._rx ?? c.x, y = c._ry ?? c.y;
        const st = this.stand(x, y);
        const a = this.face(c.id, c.x - x, c.y - y);
        const child = c.prof === 'child';
        const hex = c.disease ? 0x8fcf5a : parseInt(PROF_COLOR[c.prof].slice(1), 16);
        if (st.wet && nb < this.boats.instanceMatrix.count) { this.put(this.boats, nb++, x, st.y, y, a, 1, 0xffffff); }
        this.put(this.people, np++, x, st.y + (st.wet ? 0.008 : 0), y, a, (child ? 0.68 : 1) * 1.3, hex);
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
        this.put(this.soldiers, ns++, x, st.y, z, a, 1.3, col);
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
    // smoke: refilled when the towns' chimneys change, or when the view leaves the ground it was filled for
    // (the view and a margin of half its size; again when zoomed far in, so a full buffer is not kept for a corner)
    const b = this.smokeBox, vw = view.x1 - view.x0, vh = view.y1 - view.y0;
    const outside = view.x0 < b.x0 || view.y0 < b.y0 || view.x1 > b.x1 || view.y1 > b.y1;
    const tooBig = (b.x1 - b.x0) * (b.y1 - b.y0) > 16 * Math.max(1, vw * vh);
    if (smokeVersion !== this.smokeVersion || outside || tooBig) {
      this.smokeVersion = smokeVersion;
      this.smokeBox = { x0: view.x0 - vw / 2 - 1, y0: view.y0 - vh / 2 - 1, x1: view.x1 + vw / 2 + 1, y1: view.y1 + vh / 2 + 1 };
      const sb = this.smokeBox;
      const per = 5;
      let k = 0;
      for (const e of smoke) {
        if (e.x < sb.x0 || e.x > sb.x1 || e.z < sb.y0 || e.z > sb.y1) continue;
        for (let p = 0; p < per && k < this.smoke.instanceMatrix.count; p++, k++) {
          this.m4.makeTranslation(e.x, e.y, e.z);
          this.smoke.setMatrixAt(k, this.m4);
          this.phase.array[k] = p / per + ((e.x * 7.31 + e.z * 3.17) % 1);
          this.strength.array[k] = e.strength;
        }
      }
      this.smoke.count = k;
      for (const [a, size] of [[this.smoke.instanceMatrix, 16], [this.phase, 1], [this.strength, 1]] as const) {
        a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, k) * size); a.needsUpdate = true;
      }
    }
    this.counts = { people: np, soldiers: ns, carts: nc, boats: nb, smoke: this.smoke.count };
    // forget the headings of those no longer about (bounded memory)
    if (this.heading.size > 20000) this.heading.clear();
  }

  dispose() {
    for (const m of [this.people, this.soldiers, this.carts, this.boats, this.smoke]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.customDepthMaterial?.dispose();
      m.dispose();
    }
  }
}
