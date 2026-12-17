// ─── Ground cover: grass, crops, bushes, ferns and stones near the camera ────
// The land close up is not bare paint: tufts of grass and meadow flowers, the crops on the fields, bushes,
// ferns under the trees, fallen branches and stones. All of it is decoration chosen from the simulation's
// land (biome, moisture, forest, cultivation, the season), deterministic for each place (a hash of where it
// is), so the same tuft stands in the same place whenever the view returns.
// - Grass and meadow tufts: crossed cards from the vegetation atlas (assets.ts), tinted by the biome's own
//   colours (the terrain shader's palette) and the season; they sway in the wind and thin out under snow.
// - Crops: wheat cards on cultivated land, coloured, grown and harvested by the same strips and seasons the
//   terrain shader paints under them (fieldColour in shaders.ts, repeated here on the GPU from the same
//   hash and detail texture): green in spring, gold or pale in summer, stubble or bare soil in autumn,
//   nothing in winter, fallow strips grassed over.
// - Bushes (cards of the scanned leaf clusters), ferns and fallen branches in woods, stones and boulders on
//   slopes and in the hills (scanned models, CC0; ASSET_LICENSES.md).
// Nothing grows on water, lanes, yards, gardens or buildings (the village says where those are).
// Everything is within a radius of the view's centre that follows the camera, and fades out at its edge.

import * as THREE from 'three';
import type { World } from '../../sim/world';
import { Biome } from '../../sim/types';
import type { Elevation } from './elevation';
import { METRE, vegRect, type AssetSet } from './assets';
import { BIOME_PALETTE } from './textures';

const M = METRE;
/** The side of a placement cell, in tiles (4.5 m). */
const CELL = 0.125;

function hash(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in 0..1 (a hash at whole coordinates, interpolated). */
function vnoise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix * 7919 + 13, iy), b = hash((ix + 1) * 7919 + 13, iy), c = hash(ix * 7919 + 13, iy + 1), d = hash((ix + 1) * 7919 + 13, iy + 1);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

/** How thick the grass grows in each biome (tufts per cell at full detail), and how dry it is. */
const GRASS: Partial<Record<Biome, [number, number]>> = {
  [Biome.Grassland]: [11, 0.1], [Biome.Savanna]: [9, 0.75], [Biome.Forest]: [5, 0.05], [Biome.Rainforest]: [5, 0],
  [Biome.Hills]: [8, 0.25], [Biome.Taiga]: [4, 0.2], [Biome.Tundra]: [3, 0.5], [Biome.Swamp]: [8, 0], [Biome.Mountains]: [2, 0.4],
  [Biome.Beach]: [1, 0.6], [Biome.Desert]: [0.3, 1],
};

/** A tuft: three cards crossed at 60°, w wide and h tall (tiles), UVs 0..1 (mapped to an atlas cell in the shader). */
function tuft(w: number, h: number, cards = 3) {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < cards; k++) {
    const g = new THREE.PlaneGeometry(w, h, 1, 2).translate(0, h / 2, 0).rotateY((k / cards) * Math.PI);
    parts.push(g);
  }
  const pos: number[] = [], uv: number[] = [], nor: number[] = [];
  for (const g of parts) {
    const ng = g.toNonIndexed();
    pos.push(...(ng.attributes.position.array as Float32Array));
    uv.push(...(ng.attributes.uv.array as Float32Array));
    // the normals point up: a tuft is lit as the ground under it, not as flat cards
    for (let i = 0; i < ng.attributes.position.count; i++) nor.push(0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** A bush: a low dome of leaf-cluster cards (about 1.6 m across), shaded deeper inside. */
function bush() {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], ao: number[] = [];
  let s = 12345;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const R = 0.8 * M, H = 0.95 * M;
  const centre = new THREE.Vector3(0, H * 0.45, 0);
  for (let k = 0; k < 22; k++) {
    const a = r() * Math.PI * 2, el = r() * 1.2;
    const c = new THREE.Vector3(Math.cos(a) * Math.cos(el) * R * (0.4 + 0.6 * r()), H * 0.2 + Math.sin(el) * H * 0.6, Math.sin(a) * Math.cos(el) * R * (0.4 + 0.6 * r()));
    const size = (0.7 + r() * 0.45) * M;
    const g = new THREE.PlaneGeometry(size, size).rotateZ(r() * 6.28);
    g.lookAt(c.clone().sub(centre).add(new THREE.Vector3((r() - 0.5), 0.6, (r() - 0.5))).normalize());
    g.translate(c.x, c.y, c.z);
    const ng = g.toNonIndexed();
    const p = ng.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      const n = new THREE.Vector3(p.getX(i), (p.getY(i) - centre.y) * 0.8, p.getZ(i)).normalize().lerp(new THREE.Vector3(0, 1, 0), 0.3).normalize();
      nor.push(n.x, n.y, n.z);
      const out = Math.min(1, Math.hypot(p.getX(i) / R, (p.getY(i) - centre.y) / H * 1.6, p.getZ(i) / R));
      ao.push(0.4 + 0.6 * out);
    }
    uv.push(...(ng.attributes.uv.array as Float32Array));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aAO', new THREE.Float32BufferAttribute(ao, 1));
  return g;
}

/** The GLSL the crop cards share with the terrain's fields (shaders.ts, fieldColour): the same parcels and strips. */
const CROP_GLSL = /* glsl */`
float fHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 fSrgb(vec3 c) { return pow(c, vec3(2.2)); }
// x, y, z: the strip's colour; w: how tall the crop stands (0 none, 1 full grown)
vec4 cropAt(vec2 P) {
  vec4 dBig = textureLod(uDetail, P * 0.045, 0.0);
  vec2 Pw = P + (dBig.rg - 0.5) * 1.2;
  vec2 cell = floor(Pw * 0.5);
  vec2 inP = fract(Pw * 0.5);
  float h0 = fHash(cell + 17.0);
  float a = floor(h0 * 4.0) * 0.785 + (fHash(cell + 5.0) - 0.5) * 0.5;
  mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 q = R * (inP - 0.5) * 2.0;
  float strips = 2.0 + floor(fHash(cell + 9.0) * 3.0);
  float sid = floor((q.y + 1.5) * strips * 0.5);
  float h = fHash(cell * 3.1 + sid + 1.0);
  vec3 soil = fSrgb(vec3(0.42, 0.31, 0.20)), green = fSrgb(vec3(0.36, 0.52, 0.18)), gold = fSrgb(vec3(0.80, 0.66, 0.30)), stubble = fSrgb(vec3(0.66, 0.56, 0.34)), pale = fSrgb(vec3(0.58, 0.64, 0.28));
  vec3 sown = h < 0.33 ? gold : h < 0.66 ? pale : green;
  float sum = max(0.001, uSeason.x + uSeason.y + uSeason.z + uSeason.w);
  vec3 c = (mix(soil, green, 0.55 + 0.3 * h) * uSeason.x + sown * uSeason.y + stubble * uSeason.z) / max(0.001, uSeason.x + uSeason.y + uSeason.z);
  float tall = (0.4 * uSeason.x + 1.0 * uSeason.y + (h < 0.55 ? 0.18 : 0.0) * uSeason.z) / sum;
  if (h > 0.88) { c = fSrgb(vec3(0.50, 0.58, 0.30)); tall = 0.45 * (1.0 - uSeason.w / sum); } // fallow, grassed over
  // the hedgerows at the parcels' edges stand where the crop stops
  float e = min(min(inP.x, 1.0 - inP.x), min(inP.y, 1.0 - inP.y));
  tall *= smoothstep(0.03, 0.05, e);
  return vec4(c, tall);
}
`;

const COMMON_VERT = /* glsl */`
attribute vec4 aInfo; // r, g, b: the tint; a: a random per instance
uniform float uTime;
uniform vec3 uWind;
uniform vec3 uFloraCentre; // the view's centre (world), and the radius things fade out at
uniform float uFloraR;
uniform vec4 uSeason;
uniform float uSnowCover;
uniform sampler2D uClim;
uniform vec2 uMapSize;
uniform float uWarm;
uniform vec4 uCell;
varying vec3 vTint;
float floraFade(vec3 ip) {
  float d = length(ip.xz - uFloraCentre.xz);
  return 1.0 - smoothstep(uFloraR * 0.7, uFloraR, d);
}
float floraSnow(vec3 ip) {
  float temp = texture(uClim, ip.xz / uMapSize).g - uWarm * 0.35;
  return clamp(uSeason.w * smoothstep(0.0, 0.15, 0.5 - temp) + uSnowCover, 0.0, 1.0);
}
vec3 floraSway(vec3 p, vec3 ip, float h) {
  float gust = 0.6 + 0.4 * sin(uTime * 0.9 + ip.x * 3.1 + ip.z * 2.7);
  float s = (sin(uTime * 2.3 + aInfo.a * 40.0) * 0.5 + 0.5) * uWind.z * gust;
  p.xz += uWind.xy * s * h * h * 0.012;
  return p;
}
`;

export class Flora {
  group = new THREE.Group();
  private grass: THREE.InstancedMesh;
  private meadow: THREE.InstancedMesh;
  private crops: THREE.InstancedMesh;
  private bushes: THREE.InstancedMesh;
  private props: { id: string; mesh: THREE.InstancedMesh; scale: [number, number] }[] = [];
  private infos = new Map<THREE.InstancedMesh, THREE.InstancedBufferAttribute>();
  private last = { x: -1e9, y: -1e9, R: 0, sig: '' };
  uniforms: Record<string, THREE.IUniform>;
  /** Whether a point is on a lane, yard, garden or building (the village's own ground): nothing grows there. */
  blocked: (x: number, z: number) => boolean = () => false;
  /** Whether a point is within a village's ring (no crops there: the town's land is its own). */
  inTown: (x: number, z: number) => boolean = () => false;
  /** How many of each are drawn (for stats). */
  counts = { grass: 0, crops: 0, bushes: 0, props: 0 };
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private palette: [number, number, number][];

  constructor(private w: World, private el: Elevation, A: AssetSet, shared: Record<string, THREE.IUniform>, wind: THREE.IUniform, private shadows: boolean) {
    this.uniforms = {
      uTime: shared.uTime, uSeason: shared.uSeason, uSnowCover: shared.uSnowCover, uClim: shared.uClim, uMapSize: shared.uMapSize, uWarm: shared.uWarm,
      uDetail: shared.uDetail, uWind: wind,
      uFloraCentre: { value: new THREE.Vector3() }, uFloraR: { value: 1 },
    };
    // the biomes' own grass colours (the terrain's palette, its lighter shade), in linear light
    this.palette = BIOME_PALETTE.map(([a, b]) => { const c = new THREE.Color(a).lerp(new THREE.Color(b), 0.35); return [c.r, c.g, c.b]; });
    const cellV = (c: Parameters<typeof vegRect>[0]) => { const r = vegRect(c); return new THREE.Vector4(r.u0, r.v0, r.u1, r.v1); };
    this.grass = this.cards(A, tuft(1.1 * M, 0.6 * M), cellV('grass'), 40000, 'grass', 0.5, false);
    this.meadow = this.cards(A, tuft(1.0 * M, 0.55 * M), cellV('meadow'), 8000, 'meadow', 0.5, false);
    this.crops = this.cards(A, tuft(1.0 * M, 0.95 * M, 2), cellV('wheat'), 30000, 'crop', 0.45, true);
    this.bushes = this.cards(A, bush(), cellV('broad2'), 1500, 'bush', 0.42, false, true);
    this.bushes.castShadow = shadows;
    // the scanned models: ferns and branches in the woods, stones and boulders, stumps where trees were cut
    // (the fern scan's fronds lost their cut-out in conversion: woods get leafy bushes instead, see below)
    for (const [id, cap, lo, hi] of [['branches', 600, 0.8, 1.3], ['rock_a', 900, 3, 9], ['rock_b', 700, 6, 16], ['stone', 900, 2, 6], ['stump', 300, 0.5, 0.8]] as [string, number, number, number][]) {
      // the light level of detail: a stone or a stump in the grass is a few dozen pixels at most
      const md = A.models[id]?.[1] ?? A.models[id]?.[0];
      if (!md) continue;
      const mesh = new THREE.InstancedMesh(md.geometry, md.material, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0; mesh.frustumCulled = false;
      mesh.castShadow = shadows && id !== 'branches'; mesh.receiveShadow = true;
      this.group.add(mesh);
      this.props.push({ id, mesh, scale: [lo, hi] });
    }
  }

  /** An instanced mesh of atlas cards (grass, meadow, crops, bushes) with its shader. */
  private cards(A: AssetSet, g: THREE.BufferGeometry, cell: THREE.Vector4, cap: number, key: string, alpha: number, crop: boolean, leafy = false) {
    const info = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    info.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aInfo', info);
    if (!g.attributes.aAO) g.setAttribute('aAO', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1));
    const mat = new THREE.MeshStandardMaterial({ map: A.veg, alphaTest: alpha, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.85, metalness: 0, envMapIntensity: 0.5 });
    const U = { ...this.uniforms, uCell: { value: cell } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + COMMON_VERT + (crop ? 'uniform sampler2D uDetail;\n' + CROP_GLSL : '') + 'attribute float aAO;\nvarying float vAO;')
        .replace('#include <begin_vertex>', /* glsl */`
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float grow = floraFade(ip);
  vTint = aInfo.rgb;
  ${crop ? `
  vec4 cr = cropAt(ip.xz);
  vTint = cr.rgb * 1.6;
  grow *= cr.a;` : leafy ? '' : `
  // grass yellows in late summer and autumn, browns in winter; it thins out under snow
  vTint = mix(vTint, vTint * vec3(1.25, 1.05, 0.55), uSeason.z * 0.6 + uSeason.y * 0.15);
  vTint = mix(vTint, vTint * vec3(0.95, 0.8, 0.6), uSeason.w * 0.7);`}
  grow *= 1.0 - smoothstep(0.3, 0.8, floraSnow(ip));
  vAO = aAO * (0.75 + 0.25 * uv.y);
  vec3 transformed = floraSway(position * max(grow, 0.0), ip, uv.y);
  vMapUv = mix(uCell.xy, uCell.zw, uv);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint;\nvarying float vAO;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vTint * vAO;')
        // both faces of a card are lit alike (as the tuft or crown it belongs to), not as a card's back
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
    };
    mat.customProgramCacheKey = () => 'genesis-flora-' + key;
    const mesh = new THREE.InstancedMesh(g, mat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.infos.set(mesh, info);
    this.group.add(mesh);
    return mesh;
  }

  setShadows(on: boolean) {
    this.shadows = on;
    this.bushes.castShadow = on;
    for (const p of this.props) p.mesh.castShadow = on && p.id !== 'branches';
  }

  /**
   * Places the ground cover around the view's centre (cx, cy) within radius R (tiles), at `detail` (0 to 1.3).
   * Rebuilt only when the view has moved a share of R or the land changed (`sig`).
   */
  /**
   * Whether the grass tufts are shown: only close up, where each is tall enough to read as a tuft (from higher
   * up crossed cards read as little stars, and the ground's grass texture says grass better).
   */
  showGrass(on: boolean) { this.grass.visible = this.meadow.visible = on; }

  update(cx: number, cy: number, R: number, detail: number, sig: string) {
    const u = this.uniforms;
    (u.uFloraCentre.value as THREE.Vector3).set(cx, 0, cy);
    u.uFloraR.value = Math.max(0.01, this.last.R);
    this.group.visible = R > 0 && detail > 0;
    if (!this.group.visible) return;
    const L = this.last;
    if (Math.hypot(cx - L.x, cy - L.y) < R * 0.18 && Math.abs(R - L.R) < R * 0.2 && sig === L.sig) return;
    // the area is centred a little ahead, so it does not end just past the view's centre
    Object.assign(L, { x: cx, y: cy, R, sig });
    u.uFloraR.value = R;
    this.fill(cx, cy, R, detail);
  }

  private fill(cx: number, cy: number, R: number, detail: number) {
    const T = this.w.T, el = this.el;
    const rs = { s: 9, L: 0 };
    const n = { grass: 0, meadow: 0, crops: 0, bushes: 0 };
    const propN = this.props.map(() => 0);
    const put = (mesh: THREE.InstancedMesh, k: number, x: number, y: number, z: number, yaw: number, sc: number, r: number, g: number, b: number, rnd: number, tilt = 0) => {
      if (k >= mesh.instanceMatrix.count) return false;
      this.q.setFromAxisAngle(this.up, yaw);
      if (tilt) this.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
      this.m4.compose(this.v.set(x, y, z), this.q, this.s.set(sc, sc, sc));
      mesh.setMatrixAt(k, this.m4);
      const info = this.infos.get(mesh);
      if (info) info.setXYZW(k, r, g, b, rnd);
      return true;
    };
    const i0 = Math.floor((cx - R) / CELL), i1 = Math.ceil((cx + R) / CELL), j0 = Math.floor((cy - R) / CELL), j1 = Math.ceil((cy + R) / CELL);
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      const x0 = i * CELL, y0 = j * CELL;
      if (Math.hypot(x0 + CELL / 2 - cx, y0 + CELL / 2 - cy) > R) continue;
      const tx = Math.floor(x0 + CELL / 2), ty = Math.floor(y0 + CELL / 2);
      if (tx < 0 || ty < 0 || tx >= T.W || ty >= T.H) continue;
      const ti = ty * T.W + tx;
      const b = T.biome[ti] as Biome;
      if (b <= Biome.Lake || b === Biome.Snow) continue;
      const hs = (i * 92821) ^ (j * 68917);
      const h = (k: number) => hash(hs, k);
      const elev = el.at(x0 + CELL / 2, y0 + CELL / 2);
      if (elev < 0.03) continue;
      const slope = Math.hypot(el.at(x0 + CELL, y0 + CELL / 2) - el.at(x0, y0 + CELL / 2), el.at(x0 + CELL / 2, y0 + CELL) - el.at(x0 + CELL / 2, y0)) / CELL;
      const cult = T.cult[ti], wood = T.wood[ti], road = T.road[ti];
      const [dens, dry] = GRASS[b] ?? [0, 0];
      const pal = this.palette[b];
      const ok = (x: number, z: number) => el.riverGrid.sample(x, z, rs).s > 0.04 && !this.blocked(x, z);
      const field = cult > 0.3 && elev > 0.15 && slope < 0.6 && !this.inTown(x0 + CELL / 2, y0 + CELL / 2);
      // thicker near the view's centre, thinning towards the edge (where each tuft is a few pixels)
      const near = Math.max(0.25, Math.min(1.4, 1.6 - Math.hypot(x0 + CELL / 2 - cx, y0 + CELL / 2 - cy) / R * 1.4));
      // crops on the fields (the shader decides what grows in each strip, and how tall)
      if (field) {
        const k = Math.round(26 * detail);
        for (let c = 0; c < k; c++) {
          const x = x0 + h(c * 4) * CELL, z = y0 + h(c * 4 + 1) * CELL;
          if (!ok(x, z)) continue;
          if (put(this.crops, n.crops, x, el.at(x, z) - 0.05 * M, z, h(c * 4 + 2) * 6.28, 0.8 + 0.45 * h(c * 4 + 3), 1, 1, 1, h(c * 4 + 3))) n.crops++;
        }
        continue;
      }
      // grass: thick on meadows, thinner on roads' verges and in woods, dry on the savanna
      // in patches: thick clumps and thinner ground between (value noise over blocks of cells)
      const patch = 0.35 + 1.3 * vnoise(i / 5, j / 5);
      const k = Math.round(dens * detail * near * 1.5 * patch * (1 - Math.min(0.7, road * 0.6)) * (slope > 1.2 ? 0.3 : 1));
      for (let c = 0; c < k; c++) {
        const x = x0 + h(c * 5 + 10) * CELL, z = y0 + h(c * 5 + 11) * CELL;
        if (!ok(x, z)) continue;
        const v = 0.8 + 0.4 * h(c * 5 + 12), d = Math.min(1, dry + (h(c * 5 + 13) - 0.5) * 0.3);
        const tr = pal[0] * v * (1 + d * 0.5), tg = pal[1] * v * (1 - d * 0.1), tb = pal[2] * v * (1 - d * 0.5);
        const flower = h(c * 5 + 14) < 0.12 * (1 - dry) && (b === Biome.Grassland || b === Biome.Hills);
        const mesh = flower ? this.meadow : this.grass;
        const key = flower ? 'meadow' : 'grass';
        // normalised so the atlas's own green is kept at about the biome's brightness
        const l = Math.max(0.02, 0.2126 * tr + 0.7152 * tg + 0.0722 * tb);
        // and a third of the way to grey: the atlas's grass is already a saturated green, the biome's tint on top
        // would make it glow against the ground it grows from
        const f = 0.42 / l;
        const gy = l * f * 0.33;
        if (put(mesh, n[key], x, el.at(x, z) - 0.03 * M, z, h(c * 5 + 15) * 6.28, 0.7 + 0.7 * h(c * 5 + 16), tr * f * 0.67 + gy, tg * f * 0.67 + gy, tb * f * 0.67 + gy, h(c * 5 + 16))) n[key]++;
      }
      // bushes at the woods' edges and in hedgerows; ferns and fallen branches under the trees
      if (h(50) < (wood > 0.15 ? 0.45 : b === Biome.Grassland || b === Biome.Hills ? 0.05 : 0.02) * detail) {
        const x = x0 + h(51) * CELL, z = y0 + h(52) * CELL;
        const l = Math.max(0.02, 0.2126 * pal[0] + 0.7152 * pal[1] + 0.0722 * pal[2]);
        if (ok(x, z) && put(this.bushes, n.bushes, x, el.at(x, z) - 0.1 * M, z, h(53) * 6.28, 0.7 + 0.8 * h(54), pal[0] / l * 0.5, pal[1] / l * 0.5, pal[2] / l * 0.5, h(55))) n.bushes++;
      }
      const prop = (id: string, chance: number, salt: number) => {
        const pi = this.props.findIndex((p) => p.id === id);
        if (pi < 0 || h(salt) >= chance) return;
        const P = this.props[pi];
        const x = x0 + h(salt + 1) * CELL, z = y0 + h(salt + 2) * CELL;
        if (!ok(x, z)) return;
        const sc = P.scale[0] + (P.scale[1] - P.scale[0]) * h(salt + 3);
        // stones sink into the ground a little (by their own size), turned any way
        const sink = id.startsWith('rock') || id === 'stone' ? 0.25 * sc * 0.1 * M : 0;
        if (put(P.mesh, propN[pi], x, el.at(x, z) - sink, z, h(salt + 4) * 6.28, sc, 1, 1, 1, h(salt + 5), id.startsWith('rock') ? (h(salt + 6) - 0.5) * 0.6 : 0)) propN[pi]++;
      };
      if (wood > 0.15) prop('branches', 0.1 * detail, 70);
      if (wood > 0.05 && wood < 0.5) prop('stump', 0.03 * detail, 80);
      const rocky = b === Biome.Hills || b === Biome.Mountains || b === Biome.Tundra ? 1 : 0.15;
      prop('rock_a', (0.04 + Math.min(0.4, slope * 0.25)) * rocky * detail, 90);
      prop('rock_b', 0.03 * rocky * detail, 100);
      prop('stone', 0.1 * detail, 110);
    }
    for (const [mesh, c] of [[this.grass, n.grass], [this.meadow, n.meadow], [this.crops, n.crops], [this.bushes, n.bushes]] as const) {
      mesh.count = c;
      mesh.instanceMatrix.needsUpdate = true;
      const info = this.infos.get(mesh)!;
      info.needsUpdate = true;
    }
    this.props.forEach((p, k) => { p.mesh.count = propN[k]; p.mesh.instanceMatrix.needsUpdate = true; });
    this.counts = { grass: n.grass + n.meadow, crops: n.crops, bushes: n.bushes, props: propN.reduce((a, b) => a + b, 0) };
  }

  dispose() {
    for (const m of [this.grass, this.meadow, this.crops, this.bushes]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }
    for (const p of this.props) p.mesh.dispose();
  }
}
