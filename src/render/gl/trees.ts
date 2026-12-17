// ─── Trees ──────────────────────────────────────────────────────────────────
// Close up, forests are real trees: instanced meshes of a few species, as many on a tile as its wood (the
// simulation's forest, which people cut and which regrows). Placement is deterministic, from a hash of the
// tile, so a tree stands in the same place every time the view comes back.
// - Species follow the biome: broadleaf woods, conifers in the taiga and the mountains, palms on warm shores,
//   flat-topped acacias on the savanna.
// - Trees grow in with their size on screen (on the GPU, per tree), while the painted canopy of the far view
//   fades out, so nothing pops.
// - They sway in the wind, harder in the simulation's storms; broadleaves turn in autumn, tree by tree, and
//   stand bare in a cold winter; conifers carry snow.
// Trees keep off fields, roads, rivers and towns' cleared ground.
// Near the camera, once the asset library has loaded, broadleaves and conifers are drawn in detail instead
// (treesNear.ts: bark, limbs and crowns of scanned leaf clusters), a few shapes of each. Farther off, those same
// shapes are drawn as impostors (treeImpostors.ts: a camera-facing picture of the detailed tree from the
// direction it is seen), so broadleaves and conifers keep their shape and colour from the street to the horizon.
// Palms and acacias, and every tree when the asset library is off, keep the simple far shapes.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from '../../sim/world';
import { Biome } from '../../sim/types';
import type { Elevation } from './elevation';
import { CANOPY } from './textures';
import type { AssetSet } from './assets';
import { nearBroadleaf, nearConifer, LEAF_CELLS } from './treesNear';
import { bakeImpostors, impostorMaterial, impostorDepth, type ImpostorAtlas } from './treeImpostors';

const CHUNK = 16;

const enum Kind { Broadleaf, Conifer, Palm, Acacia }
const KINDS = 4;

/** Which species grow in a biome, and how likely each is. */
const SPECIES: Partial<Record<Biome, [Kind, number][]>> = {
  [Biome.Forest]: [[Kind.Broadleaf, 0.78], [Kind.Conifer, 0.22]],
  [Biome.Rainforest]: [[Kind.Broadleaf, 0.85], [Kind.Palm, 0.15]],
  [Biome.Taiga]: [[Kind.Conifer, 1]],
  [Biome.Swamp]: [[Kind.Broadleaf, 1]],
  [Biome.Savanna]: [[Kind.Acacia, 1]],
  [Biome.Grassland]: [[Kind.Broadleaf, 0.85], [Kind.Conifer, 0.15]],
  [Biome.Hills]: [[Kind.Broadleaf, 0.5], [Kind.Conifer, 0.5]],
  [Biome.Tundra]: [[Kind.Conifer, 1]],
  [Biome.Mountains]: [[Kind.Conifer, 1]],
  [Biome.Beach]: [[Kind.Palm, 1]],
  [Biome.Desert]: [[Kind.Palm, 1]],
};
/** Size of a tree of each species, in tiles (a stylised scale: a tile is a stretch of country). */
const SIZE = [0.95, 1.0, 1.05, 0.95];

/** A tree's shape: trunk and crown, merged, with aPart 0 on the trunk and 1 on the crown. */
function speciesGeometry(k: Kind): THREE.BufferGeometry {
  const part = (g: THREE.BufferGeometry, p: number) => {
    const ng = g.index ? g.toNonIndexed() : g;
    ng.deleteAttribute('uv');
    ng.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(ng.attributes.position.count).fill(p), 1));
    return ng;
  };
  const trunk = (r: number, h: number) => new THREE.CylinderGeometry(r * 0.7, r, h, 5, 1, true).translate(0, h / 2 - 0.02, 0);
  const parts: THREE.BufferGeometry[] = [];
  if (k === Kind.Broadleaf) {
    parts.push(part(trunk(0.03, 0.2), 0));
    parts.push(part(new THREE.IcosahedronGeometry(0.15, 0).scale(1, 0.92, 1).translate(0, 0.27, 0), 1));
    parts.push(part(new THREE.IcosahedronGeometry(0.1, 0).translate(0.07, 0.36, 0.03), 1));
  } else if (k === Kind.Conifer) {
    parts.push(part(trunk(0.022, 0.1), 0));
    parts.push(part(new THREE.ConeGeometry(0.12, 0.26, 7, 1, true).translate(0, 0.19, 0), 1));
    parts.push(part(new THREE.ConeGeometry(0.085, 0.22, 7, 1, true).translate(0, 0.34, 0), 1));
  } else if (k === Kind.Palm) {
    parts.push(part(new THREE.CylinderGeometry(0.014, 0.024, 0.4, 5, 1, true).translate(0.02, 0.18, 0), 0));
    parts.push(part(new THREE.ConeGeometry(0.17, 0.08, 7, 1, true).rotateX(Math.PI).translate(0.03, 0.4, 0), 1));
  } else {
    parts.push(part(trunk(0.022, 0.22), 0));
    parts.push(part(new THREE.SphereGeometry(0.17, 8, 4).scale(1, 0.3, 1).translate(0, 0.25, 0), 1));
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

/** GLSL shared by the trees' colour and shadow passes: growing in with screen size, and the wind. */
const TREE_VERT = /* glsl */`
attribute float aPart;
attribute float aSeed;
attribute vec3 aTint;
uniform float uTime;
uniform vec3 uCamPos;
uniform float uPxK;      // pixels per tile at distance 1
uniform vec2 uGrow;      // trees grow in between these many pixels per tile
uniform vec3 uWind;      // direction (x, z) and strength
uniform sampler2D uClim;
uniform vec2 uMapSize;
uniform vec4 uSeason;
uniform float uWarm;
uniform float uKind;
varying vec3 vTreeCol;
varying float vSnow;
varying float vUp;

float treeGrow(vec3 ip) {
  float ppt = uPxK / max(0.01, length(uCamPos - ip));
  return smoothstep(uGrow.x, uGrow.y, ppt);
}
vec3 treeShape(vec3 p, vec3 ip, float bare) {
  float grow = treeGrow(ip);
  // bare winter broadleaves: a smaller, sparser crown of branches
  if (aPart > 0.5) p = mix(p, vec3(p.x * 0.6, p.y * 0.92, p.z * 0.6), bare);
  p *= grow;
  // sway: the higher the point, the more it bends; each tree in its own rhythm, gusts rolling across
  float h = clamp(p.y / 0.4, 0.0, 1.2);
  float gust = 0.6 + 0.4 * sin(uTime * 0.7 + ip.x * 0.21 + ip.z * 0.17);
  float sway = (sin(uTime * 1.9 + aSeed * 6.283) * 0.6 + sin(uTime * 3.1 + aSeed * 11.0) * 0.25) * uWind.z * gust * h * h;
  // (a gentle sway: a tree's top moves a fraction of a metre in a breeze, a metre or so in a gale)
  p.xz += uWind.xy * sway * 0.022 + uWind.xy * uWind.z * h * h * 0.006;
  return p;
}
`;

export class Forest {
  group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private seeds: THREE.InstancedBufferAttribute[] = [];
  private tints: THREE.InstancedBufferAttribute[] = [];
  private chunks = new Map<number, { sig: number; items: Float32Array[] }>();
  private shown = '';
  private lastBuild = 0;
  private lastSig = 0;
  /** Whether a point stands on a building, square or street (set by the towns): no tree grows there. */
  isBuilt: (x: number, y: number) => boolean = () => false;
  /** The most trees drawn (nearest first). */
  budget = 30000;
  /** How many trees are drawn now (far shapes), and how many in detail. */
  count = 0;
  nearCount = 0;
  uniforms: Record<string, THREE.IUniform>;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private CW: number;
  private CH: number;
  /** The detailed trees near the camera: per species (broadleaf, conifer), a few shapes, each an instanced mesh. */
  private near: { kind: Kind; mesh: THREE.InstancedMesh; seed: THREE.InstancedBufferAttribute; tint: THREE.InstancedBufferAttribute }[] = [];
  /** How near (in pixels per tile at the tree) a tree is drawn in detail; 0 when off. */
  nearPx = 0;
  /** The most detailed trees drawn. */
  nearBudget = 1500;
  /** The far broadleaves and conifers as impostors: one instanced quad mesh per detailed shape (parallel to `near`). */
  private imp: { mesh: THREE.InstancedMesh; seed: THREE.InstancedBufferAttribute; tint: THREE.InstancedBufferAttribute; scale: THREE.InstancedBufferAttribute }[] = [];
  private atlas: ImpostorAtlas | null = null;
  /** How many trees are drawn as impostors now, and the atlas's size in bytes (for the stats). */
  impCount = 0;
  get impBytes() { return this.atlas?.bytes ?? 0; }
  private shadows: boolean;

  constructor(private w: World, private el: Elevation, shared: Record<string, THREE.IUniform>, shadows: boolean) {
    this.shadows = shadows;
    this.CW = Math.ceil(w.T.W / CHUNK); this.CH = Math.ceil(w.T.H / CHUNK);
    this.uniforms = {
      uTime: shared.uTime, uClim: shared.uClim, uMapSize: shared.uMapSize, uSeason: shared.uSeason, uWarm: shared.uWarm,
      uCamPos: shared.uCamPos, uPxK: shared.uPxK, uGrow: shared.uGrow,
      uWind: { value: new THREE.Vector3(0.8, 0.6, 0.3) },
    };
    for (let k = 0; k < KINDS; k++) {
      const g = speciesGeometry(k as Kind);
      const cap = 40000;
      const seed = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      seed.setUsage(THREE.DynamicDrawUsage); tint.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aSeed', seed); g.setAttribute('aTint', tint);
      const mat = this.material(k);
      const mesh = new THREE.InstancedMesh(g, mat, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = this.depthMaterial(k);
      this.meshes.push(mesh); this.seeds.push(seed); this.tints.push(tint);
      this.group.add(mesh);
    }
  }

  setShadows(on: boolean) { this.shadows = on; for (const m of this.meshes) m.castShadow = on; for (const n of this.near) n.mesh.castShadow = on; for (const n of this.imp) n.mesh.castShadow = on; }

  /**
   * Gives the forest the asset library (bark and the leaf atlas), or takes it away: the detailed near trees are
   * built from it. `nearPx` is from how many pixels per tile a tree is drawn in detail.
   */
  setDetail(A: AssetSet | null, nearPx: number, gl?: THREE.WebGLRenderer, frame = 96) {
    for (const n of this.near) { this.group.remove(n.mesh); n.mesh.geometry.dispose(); n.mesh.dispose(); }
    this.near = [];
    for (const n of this.imp) { this.group.remove(n.mesh); n.mesh.geometry.dispose(); (n.mesh.material as THREE.Material).dispose(); n.mesh.customDepthMaterial?.dispose(); n.mesh.dispose(); }
    this.imp = [];
    this.atlas?.target.dispose();
    this.atlas = null;
    this.nearPx = A ? nearPx : 0;
    this.shown = '';
    if (!A) return;
    const cap = 1600;
    const bark = this.nearMaterial(A, false, Kind.Broadleaf), leaves = [this.nearMaterial(A, true, Kind.Broadleaf), this.nearMaterial(A, true, Kind.Conifer)];
    const pine = this.nearMaterial(A, false, Kind.Conifer);
    const depth = [this.nearDepth(A, Kind.Broadleaf), this.nearDepth(A, Kind.Conifer)];
    for (const [kind, shapes] of [[Kind.Broadleaf, NEAR_SEEDS.slice(0, 3)], [Kind.Conifer, NEAR_SEEDS.slice(3)]] as [Kind, number[]][]) {
      for (const sd of shapes) {
        const g = kind === Kind.Broadleaf ? nearBroadleaf(sd) : nearConifer(sd);
        const seed = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
        const tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        seed.setUsage(THREE.DynamicDrawUsage); tint.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('aSeed', seed); g.setAttribute('aTint', tint);
        const mesh = new THREE.InstancedMesh(g, [kind === Kind.Conifer ? pine : bark, leaves[kind === Kind.Conifer ? 1 : 0]], cap);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.castShadow = this.shadows;
        mesh.receiveShadow = true;
        mesh.customDepthMaterial = depth[kind === Kind.Conifer ? 1 : 0];
        this.group.add(mesh);
        this.near.push({ kind, mesh, seed, tint });
      }
    }
    if (gl && frame > 0) this.buildImpostors(A, gl, frame);
  }

  /** Photographs the detailed shapes (and the broadleaves bare) and makes one impostor mesh per shape. */
  private buildImpostors(A: AssetSet, gl: THREE.WebGLRenderer, frame: number) {
    const cells = [LEAF_CELLS.broad, LEAF_CELLS.broad2, LEAF_CELLS.beech, LEAF_CELLS.autumn, LEAF_CELLS.conifer].map((c) => new THREE.Vector4(c.u0, c.v0, c.u1, c.v1));
    const list = this.near.map((n, i) => ({ geometry: n.mesh.geometry, kind: n.kind === Kind.Conifer ? 1 : 0, seed: NEAR_SEEDS[i] / 100, bare: false, bark: (n.kind === Kind.Conifer ? A.maps.pinebark : A.maps.bark).map }));
    const bareOf: number[] = [];
    this.near.forEach((n, i) => { if (n.kind === Kind.Broadleaf) { bareOf[i] = list.length; list.push({ ...list[i], bare: true }); } else bareOf[i] = i; });
    const atlas = bakeImpostors(gl, list, A.veg, cells, frame);
    this.atlas = atlas;
    const cap = 40000;
    this.near.forEach((n, i) => {
      const g = new THREE.PlaneGeometry(2, 2);
      const seed = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      const scale = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      for (const a of [seed, tint, scale]) a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aSeed', seed); g.setAttribute('aTint', tint); g.setAttribute('aScale', scale);
      const kind = n.kind === Kind.Conifer ? 1 : 0;
      const mesh = new THREE.InstancedMesh(g, impostorMaterial(atlas, this.uniforms, kind, atlas.shapes[i], atlas.shapes[bareOf[i]]), cap);
      mesh.customDepthMaterial = impostorDepth(atlas, this.uniforms, kind, atlas.shapes[i], atlas.shapes[bareOf[i]]);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.imp.push({ mesh, seed, tint, scale });
    });
  }

  /** The detailed trees' materials: bark (textured), or leaves (cards from the atlas), with the far trees' sway and seasons. */
  private nearMaterial(A: AssetSet, leaf: boolean, k: Kind) {
    const src = k === Kind.Conifer ? A.maps.pinebark : A.maps.bark;
    const m = leaf
      ? new THREE.MeshStandardMaterial({ map: A.veg, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.78, metalness: 0, envMapIntensity: 0.6 })
      : new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normal, roughnessMap: src.arm, aoMap: src.arm, metalness: 0, roughness: 1, envMapIntensity: 0.5 });
    const cells = LEAF_CELLS;
    const v4 = (c: { u0: number; v0: number; u1: number; v1: number }) => new THREE.Vector4(c.u0, c.v0, c.u1, c.v1);
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms, { uKind: { value: k }, uCells: { value: [v4(cells.broad), v4(cells.broad2), v4(cells.beech), v4(cells.autumn), v4(cells.conifer)] } });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + TREE_VERT + NEAR_VERT)
        .replace('#include <begin_vertex>', /* glsl */`
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float temp = texture(uClim, ip.xz / uMapSize).g - uWarm * 0.35;
  bool broad = uKind < 0.5;
  float turn = broad ? uSeason.z * smoothstep(0.25, 0.4, temp) * (1.0 - smoothstep(0.78, 0.9, temp)) * step(0.3, fract(aSeed * 7.13)) : 0.0;
  float bare = broad ? uSeason.w * smoothstep(0.62, 0.45, temp) : 0.0;
  nearLeaf(turn, bare, ip, normalize(objectNormal).y);
  vec3 p = position;
  // bare: the leaves fall (the cards shrink to nothing); the limbs stand
  if (aPart > 0.5) p = mix(p, vec3(0.0, 0.26, 0.0), smoothstep(0.3, 0.8, bare));
  vec3 transformed = treeShape(p, ip, 0.0);
  ${leaf ? 'vMapUv = mix(vCell.xy, vCell.zw, uv);' : ''}`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTreeCol;\nvarying float vSnow;\nvarying float vUp;\nvarying float vLeaf;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  // the leaves take the land's canopy colour over their own (a little), and lighten in the sun
  if (vLeaf > 0.5) diffuseColor.rgb *= vTreeCol;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.75), vSnow * smoothstep(0.2, 0.6, vUp));`)
        // a card's back is lit as its front: both are the crown's surface there
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', leaf ? '' : 'normal *= faceDirection;'));
    };
    m.customProgramCacheKey = () => `genesis-tree-near-${leaf ? 'leaf' : 'bark'}-${k}`;
    return m;
  }

  /** The detailed trees' shadows: the same shape and sway, the leaves cut out by their cards' alpha. */
  private nearDepth(A: AssetSet, k: Kind) {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: A.veg, alphaTest: 0.42 });
    const cells = LEAF_CELLS;
    const v4 = (c: { u0: number; v0: number; u1: number; v1: number }) => new THREE.Vector4(c.u0, c.v0, c.u1, c.v1);
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms, { uKind: { value: k }, uCells: { value: [v4(cells.broad), v4(cells.broad2), v4(cells.beech), v4(cells.autumn), v4(cells.conifer)] } });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + TREE_VERT + NEAR_VERT)
        .replace('#include <begin_vertex>', `
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float temp = texture(uClim, ip.xz / uMapSize).g - uWarm * 0.35;
  bool broad = uKind < 0.5;
  float bare = broad ? uSeason.w * smoothstep(0.62, 0.45, temp) : 0.0;
  nearLeaf(0.0, bare, ip, 1.0);
  vec3 p = position;
  if (aPart > 0.5) p = mix(p, vec3(0.0, 0.26, 0.0), smoothstep(0.3, 0.8, bare));
  vec3 transformed = treeShape(p, ip, 0.0);
  vMapUv = mix(vCell.xy, vCell.zw, uv);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vLeaf;')
        .replace('#include <alphatest_fragment>', 'if (vLeaf > 0.5 && diffuseColor.a < 0.42) discard;');
    };
    m.customProgramCacheKey = () => 'genesis-tree-near-depth-' + k;
    return m;
  }

  private material(k: number) {
    const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms, { uKind: { value: k } });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + TREE_VERT)
        .replace('#include <begin_vertex>', /* glsl */`
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float temp = texture(uClim, ip.xz / uMapSize).g - uWarm * 0.35;
  bool broad = uKind < 0.5 || uKind > 2.5;
  // autumn: some broadleaves turn early, some late, each its own colour; a cold winter leaves them bare
  float turn = broad ? uSeason.z * smoothstep(0.25, 0.4, temp) * (1.0 - smoothstep(0.78, 0.9, temp)) * step(0.3, fract(aSeed * 7.13)) : 0.0;
  float bare = broad ? uSeason.w * smoothstep(0.62, 0.45, temp) : 0.0;
  vec3 crown = aTint * (0.8 + 0.4 * fract(aSeed * 3.7));
  vec3 autumn = mix(vec3(0.55, 0.14, 0.02), vec3(0.62, 0.38, 0.03), fract(aSeed * 5.3));
  crown = mix(crown, autumn, turn);
  // bare twigs: a light grey-brown haze of branches, not a dark mass
  crown = mix(crown, vec3(0.30, 0.26, 0.22), bare * 0.9);
  vec3 trunkC = vec3(0.13, 0.09, 0.06);
  vTreeCol = mix(trunkC, crown, aPart);
  // snow on the needles in winter, on the upper faces
  // (and a dusting on the bare broadleaves' branches)
  float snowy = uSeason.w * smoothstep(0.0, 0.15, 0.5 - temp) * aPart;
  vSnow = (uKind > 0.5 && uKind < 1.5) ? snowy : snowy * bare * 0.6;
  vUp = normalize(objectNormal).y; // trees are never turned, so this is the face's upward share
  vec3 transformed = treeShape(position, ip, bare);`)
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTreeCol;\nvarying float vSnow;\nvarying float vUp;')
        .replace('#include <map_fragment>', `diffuseColor.rgb = vTreeCol;
  // snow lies on the faces turned up
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.75), vSnow * smoothstep(0.2, 0.6, vUp));`);
    };
    m.customProgramCacheKey = () => 'genesis-tree-' + k;
    return m;
  }

  /** The shadow pass's material: the same growth and sway, so shadows match the trees. */
  private depthMaterial(k: number) {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms, { uKind: { value: k } });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + TREE_VERT)
        .replace('#include <begin_vertex>', `
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float temp = texture(uClim, ip.xz / uMapSize).g - uWarm * 0.35;
  bool broad = uKind < 0.5 || uKind > 2.5;
  float bare = broad ? uSeason.w * smoothstep(0.62, 0.45, temp) : 0.0;
  vec3 transformed = treeShape(position, ip, bare);`);
    };
    m.customProgramCacheKey = () => 'genesis-tree-depth-' + k;
    return m;
  }

  /** The trees of one chunk: per species, a list of [x, y, z, scale, seed, r, g, b]. */
  private buildChunk(cx: number, cy: number): Float32Array[] {
    const T = this.w.T, W = T.W;
    const out: number[][] = Array.from({ length: KINDS }, () => []);
    const tint = CANOPY_LINEAR;
    const rs = { s: 9, L: 0 };
    for (let ty = cy * CHUNK; ty < Math.min(T.H, (cy + 1) * CHUNK); ty++) for (let tx = cx * CHUNK; tx < Math.min(W, (cx + 1) * CHUNK); tx++) {
      const i = ty * W + tx;
      const b = T.biome[i] as Biome;
      const sp = SPECIES[b];
      if (!sp || T.woodMax[i] <= 0) continue;
      const wood = T.wood[i];
      // cleared ground: fields and roads take the trees' place
      const clear = Math.max(T.cult[i] * 1.6, T.road[i] * 1.2);
      const n = Math.floor(wood * 7 * Math.max(0, 1 - clear) + hash(i, 0));
      for (let k = 0; k < n; k++) {
        const x = tx + 0.08 + 0.84 * hash(i, k * 3 + 1), y = ty + 0.08 + 0.84 * hash(i, k * 3 + 2);
        if (this.el.riverGrid.sample(x, y, rs).s < 0.18) continue; // not in a river or on its very bank
        if (this.isBuilt(x, y)) continue; // nor on a building, square or street
        const r = hash(i, k * 3 + 3);
        let kind = sp[0][0];
        for (let a = 0, acc = 0; a < sp.length; a++) { acc += sp[a][1]; if (r * 0.999 < acc) { kind = sp[a][0]; break; } }
        if (kind === Kind.Palm && T.temp[i] < 0.55) {
          // no palms in the cold: a cool sand or desert stays bare, a cool rainforest grows broadleaves
          if (b === Biome.Beach || b === Biome.Desert) continue;
          kind = Kind.Broadleaf;
        }
        const z = this.el.at(x, y);
        if (z <= 0.02) continue;
        const s = SIZE[kind] * (0.72 + 0.55 * hash(i, k * 3 + 4)) * (b === Biome.Rainforest ? 1.25 : b === Biome.Tundra || b === Biome.Mountains ? 0.75 : 1);
        const c = tint[b] ?? tint[Biome.Forest];
        out[kind].push(x, z - 0.015, y, s, hash(i, k * 3 + 5), c[0], c[1], c[2]);
      }
    }
    return out.map((a) => new Float32Array(a));
  }

  /** A cheap fingerprint of a chunk's forest, to notice felling and regrowth. */
  private chunkSig(cx: number, cy: number) {
    const T = this.w.T, W = T.W;
    let s = 0;
    for (let ty = cy * CHUNK; ty < Math.min(T.H, (cy + 1) * CHUNK); ty++) for (let tx = cx * CHUNK; tx < Math.min(W, (cx + 1) * CHUNK); tx++) {
      const i = ty * W + tx;
      s = (s * 31 + Math.floor(T.wood[i] * 14) + Math.floor(T.cult[i] * 6) * 17 + Math.floor(T.road[i] * 6) * 131) | 0;
    }
    return s;
  }

  /**
   * Chooses the trees to draw: chunks in view, near enough that trees show (pxPerTile at their nearest point),
   * nearest first, up to the budget. Rebuilds the instance lists only when that set or the forest changed.
   */
  update(time: number, camPos: THREE.Vector3, frustum: THREE.Frustum, pxK: number, growFrom: number, terrainVersion: number) {
    if (time - this.lastBuild < 150) return;
    const T = this.w.T;
    const box = new THREE.Box3();
    const vis: { key: number; d: number }[] = [];
    for (let cy = 0; cy < this.CH; cy++) for (let cx = 0; cx < this.CW; cx++) {
      box.min.set(cx * CHUNK, -0.5, cy * CHUNK);
      box.max.set(Math.min(T.W, (cx + 1) * CHUNK), 8.5, Math.min(T.H, (cy + 1) * CHUNK));
      if (!frustum.intersectsBox(box)) continue;
      const d = box.distanceToPoint(camPos);
      if (pxK / Math.max(0.01, d) < growFrom) continue;
      vis.push({ key: cy * this.CW + cx, d });
    }
    vis.sort((a, b) => a.d - b.d);
    // every 2 s, look for chunks whose forest changed (felling, regrowth, new fields)
    let changed = false;
    if (time - this.lastSig > 2000) {
      this.lastSig = time;
      for (const { key } of vis) {
        const c = this.chunks.get(key);
        if (c && c.sig !== this.chunkSig(key % this.CW, Math.floor(key / this.CW))) { this.chunks.delete(key); changed = true; }
      }
    }
    // the detailed trees follow the camera: the set is rebuilt as it moves a share of the near distance
    const nearD = this.nearPx > 0 ? pxK / this.nearPx : 0;
    const q = Math.max(0.05, nearD * 0.12);
    const want = vis.map((v) => v.key).join(',') + '|' + terrainVersion + (nearD > 0 ? `|${Math.round(camPos.x / q)},${Math.round(camPos.y / q)},${Math.round(camPos.z / q)}` : '');
    if (want === this.shown && !changed) return;
    this.lastBuild = time;
    const counts = new Array(KINDS).fill(0);
    const nearCounts = this.near.map(() => 0);
    const impCounts = this.imp.map(() => 0);
    const nearOf = (kind: Kind, sd: number) => { const opts = this.near.map((n, i) => [n, i] as const).filter(([n]) => n.kind === kind); return opts.length ? opts[Math.floor(fract(sd * 17.3) * opts.length)][1] : -1; };
    let nearTotal = 0;
    let total = 0;
    const t0 = performance.now();
    let complete = true;
    for (const { key } of vis) {
      let c = this.chunks.get(key);
      if (!c) {
        if (performance.now() - t0 > 8) { complete = false; continue; } // the rest next time
        const cx = key % this.CW, cy = Math.floor(key / this.CW);
        c = { sig: this.chunkSig(cx, cy), items: this.buildChunk(cx, cy) };
        this.chunks.set(key, c);
      }
      for (let k = 0; k < KINDS; k++) {
        const a = c.items[k], mesh = this.meshes[k];
        for (let o = 0; o + 8 <= a.length; o += 8) {
          if (total >= this.budget || counts[k] >= mesh.instanceMatrix.count) break;
          const s = a[o + 3];
          this.sc.set(s * (0.9 + 0.2 * fract(a[o + 4] * 13.7)), s, s * (0.9 + 0.2 * fract(a[o + 4] * 29.1)));
          // near enough: drawn in detail (turned its own way), if a detailed shape exists for its species
          if (nearD > 0 && nearTotal < this.nearBudget) {
            const d = Math.hypot(a[o] - camPos.x, a[o + 1] - camPos.y, a[o + 2] - camPos.z);
            const ni = d < nearD ? nearOf(k as Kind, a[o + 4]) : -1;
            if (ni >= 0 && nearCounts[ni] < this.near[ni].mesh.instanceMatrix.count) {
              const N = this.near[ni], j = nearCounts[ni]++;
              nearTotal++;
              this.q.setFromAxisAngle(UP, a[o + 4] * 6.283);
              this.m4.compose(this.v.set(a[o], a[o + 1], a[o + 2]), this.q, this.sc);
              this.q.identity();
              N.mesh.setMatrixAt(j, this.m4);
              N.seed.array[j] = a[o + 4];
              N.tint.array[j * 3] = a[o + 5]; N.tint.array[j * 3 + 1] = a[o + 6]; N.tint.array[j * 3 + 2] = a[o + 7];
              continue;
            }
          }
          // farther: the same shape as an impostor (a picture of it), when there are impostors
          if (this.imp.length) {
            const ni = nearOf(k as Kind, a[o + 4]);
            if (ni >= 0 && impCounts[ni] < this.imp[ni].mesh.instanceMatrix.count) {
              const I = this.imp[ni], j = impCounts[ni]++;
              total++;
              this.m4.makeTranslation(a[o], a[o + 1], a[o + 2]);
              I.mesh.setMatrixAt(j, this.m4);
              I.seed.array[j] = a[o + 4];
              I.scale.array[j] = s;
              I.tint.array[j * 3] = a[o + 5]; I.tint.array[j * 3 + 1] = a[o + 6]; I.tint.array[j * 3 + 2] = a[o + 7];
              continue;
            }
          }
          const n = counts[k]++;
          total++;
          this.m4.compose(this.v.set(a[o], a[o + 1], a[o + 2]), this.q, this.sc);
          mesh.setMatrixAt(n, this.m4);
          this.seeds[k].array[n] = a[o + 4];
          this.tints[k].array[n * 3] = a[o + 5]; this.tints[k].array[n * 3 + 1] = a[o + 6]; this.tints[k].array[n * 3 + 2] = a[o + 7];
        }
      }
    }
    for (let k = 0; k < KINDS; k++) {
      const mesh = this.meshes[k];
      mesh.count = counts[k];
      mesh.instanceMatrix.needsUpdate = true;
      this.seeds[k].needsUpdate = true;
      this.tints[k].needsUpdate = true;
    }
    this.near.forEach((N, i) => {
      N.mesh.count = nearCounts[i];
      N.mesh.instanceMatrix.needsUpdate = true;
      N.seed.needsUpdate = true; N.tint.needsUpdate = true;
    });
    this.imp.forEach((I, i) => {
      I.mesh.count = impCounts[i];
      I.mesh.instanceMatrix.needsUpdate = true;
      I.seed.needsUpdate = true; I.tint.needsUpdate = true; I.scale.needsUpdate = true;
    });
    this.impCount = impCounts.reduce((x, y) => x + y, 0);
    this.nearCount = nearTotal;
    this.count = total;
    this.shown = complete ? want : '';
    // the cache keeps what was built; drop chunks far out of use when it grows large
    if (this.chunks.size > 400) for (const k of this.chunks.keys()) { if (!vis.some((v) => v.key === k)) this.chunks.delete(k); if (this.chunks.size < 250) break; }
  }

  /** Forget the chunks over an area (buildings went up or came down there). */
  refreshArea(x0: number, y0: number, x1: number, y1: number) {
    for (let cy = Math.max(0, Math.floor(y0 / CHUNK)); cy <= Math.min(this.CH - 1, Math.floor(y1 / CHUNK)); cy++)
      for (let cx = Math.max(0, Math.floor(x0 / CHUNK)); cx <= Math.min(this.CW - 1, Math.floor(x1 / CHUNK)); cx++) this.chunks.delete(cy * this.CW + cx);
    this.shown = '';
  }

  /** Forget every chunk (the land changed). */
  rebuild() { this.chunks.clear(); this.shown = ''; }

  dispose() {
    this.setDetail(null, 0);
    for (const m of this.meshes) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.customDepthMaterial?.dispose(); m.dispose(); }
  }
}

function fract(x: number) { return x - Math.floor(x); }
const UP = new THREE.Vector3(0, 1, 0);
/** The detailed shapes' seeds: three broadleaves, then two conifers (their order is the near and impostor meshes'). */
const NEAR_SEEDS = [11, 23, 37, 5, 17];

/** GLSL for the detailed trees: which atlas cell a card shows, and the leaves' colour. */
const NEAR_VERT = /* glsl */`
attribute float aCard;
attribute float aAO;
uniform vec4 uCells[5];
varying vec4 vCell;
varying float vLeaf;
void nearLeaf(float turn, float bare, vec3 ip, float up) {
  vLeaf = aPart;
  // a tree keeps to one kind of leaf mostly, a card or two of another; autumn turns it card by card
  float pick = fract(aSeed * 7.31) * 0.85 + aCard * 0.15;
  vec4 cell = pick < 0.42 ? uCells[0] : pick < 0.72 ? uCells[1] : uCells[2];
  if (turn > 0.01 && fract(aCard * 3.7 + aSeed) < turn * 1.2) cell = uCells[3];
  vCell = uKind > 0.5 ? uCells[4] : cell;
  // the land's canopy tint, about its own brightness (the leaves keep their scanned colour, nudged)
  float l = max(0.02, dot(aTint, vec3(0.2126, 0.7152, 0.0722)));
  vTreeCol = mix(vec3(1.0), aTint / l * 0.5 + 0.5, 0.45) * (0.8 + 0.25 * fract(aSeed * 3.7 + aCard * 0.3)) * aAO;
  float snowy = uSeason.w * smoothstep(0.0, 0.15, 0.5 - texture(uClim, ip.xz / uMapSize).g + uWarm * 0.35) * aPart;
  vSnow = uKind > 0.5 ? snowy : 0.0;
  vUp = up;
}
`;
/** A hash in 0..1 of a tile and a counter (stable across sessions). */
function hash(i: number, k: number) {
  let h = (i * 374761393 + k * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The canopy colours, in linear light, by biome. */
const CANOPY_LINEAR: number[][] = Array.from({ length: 15 }, (_, b) => { const c = new THREE.Color(CANOPY[b] ?? '#3d6030'); return [c.r, c.g, c.b]; });
