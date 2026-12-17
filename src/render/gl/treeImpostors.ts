// ─── Tree impostors: the detailed trees, photographed, for the distance ───────
// Beyond the few hundred detailed trees near the camera (treesNear.ts), a forest is tens of thousands of trees.
// Each of those is drawn as one quad facing the camera, showing a picture of the same detailed tree taken from
// the direction it is seen from. So a tree changes neither shape nor colour as it passes from near to far.
// - The pictures: each detailed shape (three broadleaves, two conifers, and the broadleaves again bare for
//   winter) is rendered from 64 directions over the upper half of the sky. The directions are spread by a
//   hemi-octahedral map: an 8×8 grid whose cells map evenly onto the hemisphere. Each picture keeps the colour
//   (with the crowns' baked shade) and the normals, with a mark for leaf or bark. All of it goes into one atlas
//   with mipmaps.
// - At run time a tree's view direction, turned into the tree's own frame (each tree has its own yaw), picks its
//   cell. The quad is laid out exactly as that picture's camera was. The normals light it like the near trees,
//   and it casts shadows (facing the sun in the shadow pass).
// - Colour per tree, as for the near trees: the biome's canopy tint on the leaves, autumn tree by tree, the
//   bare pictures in a cold winter, and snow on the upward faces.

import * as THREE from 'three';

/** The grid of views per shape (N × N cells over the hemisphere). */
export const VIEWS = 8;

/** One shape's place in the atlas (uv units) and its bounding sphere (object units: centre height, radius). */
export interface ImpostorShape { region: THREE.Vector4; sphere: THREE.Vector2 }

export interface ImpostorAtlas {
  target: THREE.WebGLRenderTarget;
  shapes: ImpostorShape[];
  frame: number;
  bytes: number;
}

/** The direction (in the tree's frame) a cell of the hemi-octahedral grid was photographed from. */
function cellDir(i: number, j: number, n: number) {
  const tx = ((i + 0.5) / n) * 2 - 1, ty = ((j + 0.5) / n) * 2 - 1;
  const qx = (tx + ty) / 2, qz = (tx - ty) / 2;
  return new THREE.Vector3(qx, 1 - Math.abs(qx) - Math.abs(qz), qz).normalize();
}

const BAKE_VERT = /* glsl */`
precision highp float;
in vec3 position; in vec3 normal; in vec2 uv; in float aPart; in float aCard; in float aAO;
uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix;
uniform vec4 uCells[5]; uniform float uKind; uniform float uSeed; uniform float uBare;
out vec2 vUv; out vec3 vN; out float vLeaf; out float vShade;
void main() {
  vLeaf = aPart;
  // the same choice of leaf cell per card as the near trees make (trees.ts, nearLeaf), for this shape's seed
  float pick = fract(uSeed * 7.31) * 0.85 + aCard * 0.15;
  vec4 cell = pick < 0.42 ? uCells[0] : pick < 0.72 ? uCells[1] : uCells[2];
  if (uKind > 0.5) cell = uCells[4];
  vUv = aPart > 0.5 ? mix(cell.xy, cell.zw, uv) : uv;
  vN = normal;
  vShade = aPart > 0.5 ? (0.8 + 0.25 * fract(uSeed * 3.7 + aCard * 0.3)) * aAO : 1.0;
  vec3 p = position;
  if (uBare > 0.5 && aPart > 0.5) p = vec3(0.0, -100.0, 0.0); // bare: the leaves are gone, the limbs stand
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const BAKE_FRAG = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D uLeafMap; uniform sampler2D uBarkMap;
in vec2 vUv; in vec3 vN; in float vLeaf; in float vShade;
layout(location = 0) out vec4 oColour;
layout(location = 1) out vec4 oNormal;
void main() {
  vec3 c;
  vec3 n = normalize(vN);
  if (vLeaf > 0.5) {
    vec4 t = texture(uLeafMap, vUv);
    if (t.a < 0.42) discard;
    c = t.rgb * vShade;
  } else {
    c = texture(uBarkMap, vUv).rgb;
    if (!gl_FrontFacing) n = -n;
  }
  oColour = vec4(c, 1.0);
  oNormal = vec4(n * 0.5 + 0.5, vLeaf > 0.5 ? 1.0 : 0.0);
}`;

/**
 * Photographs each shape from VIEWS × VIEWS directions into one atlas (colour, and normal with the leaf mark).
 * `shapes`: the geometry (groups 0 bark, 1 leaves), its kind (0 broadleaf, 1 conifer), its seed, whether bare,
 * its bark texture. `frame`: pixels per picture.
 */
export function bakeImpostors(gl: THREE.WebGLRenderer, shapes: { geometry: THREE.BufferGeometry; kind: number; seed: number; bare: boolean; bark: THREE.Texture }[],
  leafMap: THREE.Texture, cells: THREE.Vector4[], frame: number): ImpostorAtlas {
  const N = VIEWS, side = N * frame;
  const cols = Math.min(4, shapes.length), rows = Math.ceil(shapes.length / cols);
  const W = cols * side, H = rows * side;
  const target = new THREE.WebGLRenderTarget(W, H, { count: 2, depthBuffer: true, type: THREE.UnsignedByteType });
  target.textures[0].colorSpace = THREE.SRGBColorSpace;
  for (const t of target.textures) {
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
  }
  const prev = { rt: gl.getRenderTarget(), auto: gl.autoClear, clear: gl.getClearColor(new THREE.Color()), alpha: gl.getClearAlpha() };
  // the empty background: a dark leaf green, transparent (so mipmaps fade the edges towards the crowns' colour, not black)
  gl.setClearColor(new THREE.Color(0.05, 0.08, 0.035), 0);
  gl.setRenderTarget(target);
  gl.autoClear = false;
  gl.clear(true, true, true);
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 10);
  const out: ImpostorShape[] = [];
  shapes.forEach((sh, si) => {
    const g = sh.geometry;
    g.computeBoundingSphere();
    // the sphere about the trunk's axis (the quad is centred on it at run time, so it must not drift with the crown)
    const pos = g.attributes.position as THREE.BufferAttribute;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y > -50) { lo = Math.min(lo, y); hi = Math.max(hi, y); } }
    const cy = (lo + hi) / 2;
    let R = 0;
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y > -50) R = Math.max(R, Math.hypot(pos.getX(i), y - cy, pos.getZ(i))); }
    R *= 1.02;
    const mat = (leaf: boolean) => new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: BAKE_VERT, fragmentShader: BAKE_FRAG, side: THREE.DoubleSide,
      uniforms: { uCells: { value: cells }, uKind: { value: sh.kind }, uSeed: { value: sh.seed }, uBare: { value: sh.bare ? 1 : 0 }, uLeafMap: { value: leafMap }, uBarkMap: { value: sh.bark } },
      defines: { LEAF: leaf ? 1 : 0 },
    });
    const mats = [mat(false), mat(true)];
    const mesh = new THREE.Mesh(g, mats);
    mesh.frustumCulled = false;
    scene.add(mesh);
    const ox = (si % cols) * side, oy = Math.floor(si / cols) * side;
    cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R; cam.near = 0.001; cam.far = R * 4;
    cam.updateProjectionMatrix();
    const C = new THREE.Vector3(0, cy, 0);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const d = cellDir(i, j, N);
      cam.position.copy(C).addScaledVector(d, R * 2);
      cam.up.set(0, 1, 0);
      cam.lookAt(C);
      target.viewport.set(ox + i * frame, oy + j * frame, frame, frame);
      target.scissor.copy(target.viewport);
      target.scissorTest = true;
      gl.setRenderTarget(target);
      gl.render(scene, cam);
    }
    scene.remove(mesh);
    for (const m of mats) m.dispose();
    out.push({ region: new THREE.Vector4(ox / W, oy / H, side / W, side / H), sphere: new THREE.Vector2(cy, R) });
  });
  target.scissorTest = false;
  target.viewport.set(0, 0, W, H);
  gl.setRenderTarget(prev.rt); // (switching away builds the atlas's mipmaps)
  gl.autoClear = prev.auto;
  gl.setClearColor(prev.clear, prev.alpha);
  return { target, shapes: out, frame, bytes: Math.round(W * H * 4 * 2 * 4 / 3) };
}

/** The vertex code shared by the impostors' colour and shadow passes: where the quad is, and which picture. */
const IMP_VERT_PARS = /* glsl */`
attribute float aSeed;
attribute vec3 aTint;
attribute float aScale;
uniform vec3 uCamPos;
uniform float uPxK;
uniform vec2 uGrow;
uniform sampler2D uClim;
uniform vec2 uMapSize;
uniform vec4 uSeason;
uniform float uWarm;
uniform float uKind;
uniform float uViews;
uniform vec4 uRegion;
uniform vec4 uRegionBare;
uniform vec2 uSphere;
varying vec3 vTint;
varying float vTurn;
varying float vSnowI;
varying float vYaw;
varying vec3 vAutumn;
`;

const IMP_BEGIN = /* glsl */`
  vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  // growing in with its size on screen, as the far trees always have
  float ppt = uPxK / max(0.01, length(uCamPos - ip));
  float s = aScale * smoothstep(uGrow.x, uGrow.y, ppt);
  vec3 C = ip + vec3(0.0, uSphere.x * s, 0.0);
  float R = uSphere.y * s;
#ifdef IMP_DEPTH
  vec3 V = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])); // towards the light
#else
  vec3 V = normalize(cameraPosition - C);
#endif
  // the view in the tree's own frame (each tree turned by its seed, as the near trees are)
  float yaw = aSeed * 6.283;
  float cy = cos(yaw), sy = sin(yaw);
  vec3 Vt = vec3(cy * V.x - sy * V.z, max(V.y, 0.0), sy * V.x + cy * V.z);
  Vt = normalize(Vt + vec3(0.0, 1e-4, 0.0));
  vec2 hp = Vt.xz / (abs(Vt.x) + abs(Vt.y) + abs(Vt.z));
  vec2 ho = vec2(hp.x + hp.y, hp.x - hp.y) * 0.5 + 0.5;
  vec2 cell = clamp(floor(ho * uViews), 0.0, uViews - 1.0);
  // that picture's own direction, back in the world: the quad lies as its camera did
  vec2 ht = (cell + 0.5) / uViews * 2.0 - 1.0;
  vec2 hq = vec2(ht.x + ht.y, ht.x - ht.y) * 0.5;
  vec3 Df = normalize(vec3(hq.x, 1.0 - abs(hq.x) - abs(hq.y), hq.y));
  vec3 Dw = vec3(cy * Df.x + sy * Df.z, Df.y, -sy * Df.x + cy * Df.z);
  vec3 X = normalize(cross(vec3(0.0, 1.0, 0.0), Dw));
  vec3 Y = cross(Dw, X);
  vec3 wp = C + (X * position.x + Y * position.y) * R;
#ifndef IMP_DEPTH
  wp += V * R * 0.35; // drawn a little in front of its centre, so the ground does not cut its foot
#endif
  vec3 transformed = wp - ip;
  // seasons, as the far and near trees have them
  float temp = texture(uClim, ip.xz / uMapSize).g - uWarm * 0.35;
  bool broad = uKind < 0.5;
  float turn = broad ? uSeason.z * smoothstep(0.25, 0.4, temp) * (1.0 - smoothstep(0.78, 0.9, temp)) * step(0.3, fract(aSeed * 7.13)) : 0.0;
  float bare = broad ? uSeason.w * smoothstep(0.62, 0.45, temp) : 0.0;
  vec4 reg = bare > 0.5 ? uRegionBare : uRegion;
  vMapUv = reg.xy + (cell + uv) / uViews * reg.zw;
  vYaw = yaw;
  vTint = aTint;
  vTurn = turn;
  vAutumn = mix(vec3(0.55, 0.14, 0.02), vec3(0.62, 0.38, 0.03), fract(aSeed * 5.3));
  vSnowI = uSeason.w * smoothstep(0.0, 0.15, 0.5 - temp);
`;

/** The impostors' material: physically based like the near trees' leaves, lit through the pictures' normals. */
export function impostorMaterial(atlas: ImpostorAtlas, uniforms: Record<string, THREE.IUniform>, kind: number, shape: ImpostorShape, bare: ImpostorShape) {
  // a plain alpha test, not alpha to coverage: on the integrated GPUs that costs a whole frame interval over a wide
  // forest (measured, docs/GRAPHICS.md §13.9); the cut-out is kept from thinning in the distance instead (below)
  const m = new THREE.MeshStandardMaterial({ map: atlas.target.textures[0], alphaTest: 0.5, roughness: 0.8, metalness: 0, envMapIntensity: 0.6 });
  const img = atlas.target.textures[0].image as { width: number; height: number };
  const U = { ...uniforms, uKind: { value: kind }, uViews: { value: VIEWS }, uRegion: { value: shape.region }, uRegionBare: { value: bare.region }, uSphere: { value: shape.sphere }, uImpN: { value: atlas.target.textures[1] }, uAtlasPx: { value: new THREE.Vector2(img.width, img.height) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + IMP_VERT_PARS)
      .replace('#include <begin_vertex>', IMP_BEGIN);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uImpN;
uniform vec2 uAtlasPx;
varying vec3 vTint; varying float vTurn; varying float vSnowI; varying float vYaw; varying vec3 vAutumn;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  // the mipmaps average the crowns' edges into the empty background, so a fixed cut-off would thin a far crown
  // away: the alpha is raised with the mip level, keeping its outline about the size it was photographed
  vec2 tdx = dFdx(vMapUv * uAtlasPx), tdy = dFdy(vMapUv * uAtlasPx);
  float lodI = max(0.0, 0.5 * log2(max(dot(tdx, tdx), dot(tdy, tdy))));
  diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + lodI * 0.3));
  vec4 imN = texture2D(uImpN, vMapUv);
  float leafI = step(0.5, imN.a);
  vec3 nObj = normalize(imN.rgb * 2.0 - 1.0);
  float cyI = cos(vYaw), syI = sin(vYaw);
  vec3 nWorld = normalize(vec3(cyI * nObj.x + syI * nObj.z, nObj.y, -syI * nObj.x + cyI * nObj.z));
  // the leaves take the land's canopy colour (a little), as the near trees' do; autumn turns them
  float lT = max(0.02, dot(vTint, vec3(0.2126, 0.7152, 0.0722)));
  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(1.0), vTint / lT * 0.5 + 0.5, 0.45), leafI);
  float lumI = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = mix(diffuseColor.rgb, vAutumn * lumI * 3.2, vTurn * leafI);
  // snow on the faces turned up (needles and bare limbs alike)
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.75), vSnowI * smoothstep(0.2, 0.6, nWorld.y));`)
      .replace('#include <normal_fragment_begin>', `
  float faceDirection = 1.0;
  vec3 normal = normalize(mat3(viewMatrix) * nWorld);
  vec3 nonPerturbedNormal = normal;`);
  };
  m.customProgramCacheKey = () => 'genesis-tree-impostor';
  return m;
}

/** The impostors' shadow: the picture's cut-out, turned to the sun. */
export function impostorDepth(atlas: ImpostorAtlas, uniforms: Record<string, THREE.IUniform>, kind: number, shape: ImpostorShape, bare: ImpostorShape) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: atlas.target.textures[0], alphaTest: 0.5 });
  const U = { ...uniforms, uKind: { value: kind }, uViews: { value: VIEWS }, uRegion: { value: shape.region }, uRegionBare: { value: bare.region }, uSphere: { value: shape.sphere } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n#define IMP_DEPTH\n' + IMP_VERT_PARS)
      .replace('#include <begin_vertex>', IMP_BEGIN);
  };
  m.customProgramCacheKey = () => 'genesis-tree-impostor-depth';
  return m;
}
