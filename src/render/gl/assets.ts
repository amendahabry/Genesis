// ─── The asset library ──────────────────────────────────────────────────────
// Loads the runtime assets built by tools/assets/ (public/assets/, every source CC0, see ASSET_LICENSES.md) once per
// page, and shares them between worlds:
// - the terrain's texture layers as two texture arrays: albedo (sRGB), and normal x, y with roughness;
// - building and bark materials (albedo, normal, ambient occlusion / roughness), physically based;
// - the vegetation atlas (leaf clusters, conifer branches, grass, wheat and meadow tufts) with alpha;
// - props and rocks as meshopt-compressed GLB at two levels of detail;
// - a sky (HDR) for image-based lighting.
// Everything is loaded asynchronously. Until it is ready, the renderer draws as before (procedural colours), so
// the game never waits on it, and a missing or failed asset only means the plainer look.
// Texture size follows the quality preset: 1024 px textures for High and above, 512 px below.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

/** One metre, in tiles (a person 1.7 m tall stands 0.047 tiles high; see life.ts and towns.ts). */
export const METRE = 1 / 36;

export const TERRAIN_LAYERS = ['grass', 'drygrass', 'dirt', 'soil', 'rock', 'forest', 'sand', 'snow'] as const;
export type TerrainLayer = typeof TERRAIN_LAYERS[number];
export const MATERIALS = ['thatch', 'daub', 'lime', 'timber', 'planks', 'stone', 'bark', 'pinebark'] as const;
export type MaterialId = typeof MATERIALS[number];
/** The vegetation atlas's cells, 4 across and 2 down. */
export const VEG = ['broad', 'broad2', 'beech', 'autumn', 'conifer', 'grass', 'wheat', 'meadow'] as const;
export type VegCell = typeof VEG[number];
export const vegRect = (c: VegCell) => { const i = VEG.indexOf(c); return { u0: (i % 4) / 4, v0: 1 - Math.floor(i / 4) / 2 - 0.5, u1: (i % 4 + 1) / 4, v1: 1 - Math.floor(i / 4) / 2 }; };

export interface ModelInfo { size: number[]; min: number[]; lod0: { file: string; tris: number }; lod1: { file: string; tris: number } }
export interface Model { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; tris: number }

export interface AssetSet {
  /** Texture size loaded (1024 or 512). */
  size: number;
  terrainAlb: THREE.DataArrayTexture;
  terrainNrr: THREE.DataArrayTexture;
  /** The average colour of each terrain layer (linear), to tint layers by the land's own colour. */
  terrainMean: THREE.Vector3[];
  materials: Record<MaterialId, THREE.MeshStandardMaterial>;
  /** Each material's textures, for materials built on them (with their own shader code). */
  maps: Record<MaterialId, { map: THREE.Texture; normal: THREE.Texture; arm: THREE.Texture }>;
  veg: THREE.Texture;
  models: Record<string, [Model, Model]>;
  modelInfo: Record<string, ModelInfo>;
  env: THREE.Texture | null;
  /** Bytes of texture data uploaded (approximate), for the graphics panel. */
  bytes: number;
}

const base = () => new URL('assets/', document.baseURI).href;
let loading: Promise<AssetSet | null> | null = null;
let loaded: AssetSet | null = null;
let loadedSize = 0;
/** Whether the assets are ready (the renderer polls this each frame and upgrades when they are). */
export function assets(): AssetSet | null { return loaded; }
/** The models whose textures carry a cut-out alpha (leaves, fronds, twigs). */
const CUTOUT = new Set(['fern', 'branches', 'shrub_a', 'shrub_b']);

async function bitmap(url: string, flip = true): Promise<ImageBitmap> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return createImageBitmap(await r.blob(), { imageOrientation: flip ? 'flipY' : 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

/** Layers of one size stacked into a texture array (RGBA bytes); also returns each layer's mean colour. */
async function textureArray(urls: string[], S: number, srgb: boolean): Promise<{ tex: THREE.DataArrayTexture; means: THREE.Vector3[] }> {
  const data = new Uint8Array(S * S * 4 * urls.length);
  const canvas = new OffscreenCanvas(S, S);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const means: THREE.Vector3[] = [];
  // flipped as it is decoded (as three's flipY would): v runs up the image, so the normal maps' green points along +v
  const bms = await Promise.all(urls.map((u) => bitmap(u)));
  bms.forEach((bm, k) => {
    g.clearRect(0, 0, S, S);
    g.drawImage(bm, 0, 0, S, S);
    bm.close();
    const px = g.getImageData(0, 0, S, S).data;
    data.set(px, k * S * S * 4);
    let r = 0, gg = 0, b = 0;
    for (let i = 0; i < px.length; i += 64) { r += px[i]; gg += px[i + 1]; b += px[i + 2]; }
    const n = px.length / 64;
    const c = new THREE.Color(r / n / 255, gg / n / 255, b / n / 255);
    if (srgb) c.convertSRGBToLinear();
    means.push(new THREE.Vector3(c.r, c.g, c.b));
  });
  const tex = new THREE.DataArrayTexture(data, S, S, urls.length);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return { tex, means };
}

function texture(bm: ImageBitmap, srgb: boolean, aniso: number) {
  const t = new THREE.Texture(bm);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}

async function loadAll(size: number, aniso: number): Promise<AssetSet> {
  const B = base();
  const sfx = size >= 1024 ? '' : '_512';
  const index = await (await fetch(B + 'index.json')).json();
  const [alb, nrr] = await Promise.all([
    textureArray(TERRAIN_LAYERS.map((l) => `${B}terrain/${l}_alb${sfx}.jpg`), size, true),
    textureArray(TERRAIN_LAYERS.map((l) => `${B}terrain/${l}_nrr${sfx}.jpg`), size, false),
  ]);
  alb.tex.anisotropy = nrr.tex.anisotropy = aniso;
  const maps = {} as AssetSet['maps'];
  const materials = {} as AssetSet['materials'];
  await Promise.all(MATERIALS.map(async (id) => {
    const [a, n, r] = await Promise.all([bitmap(`${B}mat/${id}_alb${sfx}.jpg`), bitmap(`${B}mat/${id}_nor${sfx}.jpg`), bitmap(`${B}mat/${id}_arm${sfx}.jpg`)]);
    const m = { map: texture(a, true, aniso), normal: texture(n, false, aniso), arm: texture(r, false, aniso) };
    maps[id] = m;
    materials[id] = new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normal, roughnessMap: m.arm, aoMap: m.arm, aoMapIntensity: 0.8, metalness: 0, roughness: 1, envMapIntensity: 0.7, vertexColors: true });
    materials[id].name = `genesis-${id}`;
    materials[id].userData.shared = true; // cached across worlds: renderers patch their own clones, never these
  }));
  const vegBm = await bitmap(`${B}veg/atlas${size >= 1024 ? '' : '_512'}.png`);
  const veg = texture(vegBm, true, Math.min(4, aniso));
  veg.wrapS = veg.wrapT = THREE.ClampToEdgeWrapping;
  veg.flipY = false;
  // the models: both levels of detail of each, flattened into one geometry and its material
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const models: AssetSet['models'] = {};
  const modelInfo = index.models as Record<string, ModelInfo>;
  await Promise.all(Object.entries(modelInfo).map(async ([id, info]) => {
    const one = async (file: string): Promise<Model> => {
      const g = await gltf.loadAsync(B + file);
      let mesh: THREE.Mesh | null = null;
      g.scene.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
      const m = mesh as unknown as THREE.Mesh;
      m.updateWorldMatrix(true, false);
      const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
      // in tiles, standing on its lowest point at the origin
      geo.computeBoundingBox();
      const bb = geo.boundingBox!;
      geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      geo.scale(METRE, METRE, METRE);
      geo.computeBoundingSphere();
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      mat.envMapIntensity = 0.7;
      mat.userData.shared = true;
      // the plants' leaves are cut out of their cards (the alpha mask did not survive compression's material)
      if (CUTOUT.has(id)) { mat.alphaTest = 0.5; mat.transparent = false; mat.side = THREE.DoubleSide; mat.alphaToCoverage = true; }
      for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) t.anisotropy = Math.min(4, aniso);
      const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
      return { geometry: geo, material: mat, tris };
    };
    models[id] = [await one(info.lod0.file), await one(info.lod1.file)];
  }));
  let env: THREE.Texture | null = null;
  try {
    env = await new HDRLoader().loadAsync(B + 'sky/sky_day.hdr');
    env.mapping = THREE.EquirectangularReflectionMapping;
  } catch { env = null; }
  const bytes = (size * size * 4 * TERRAIN_LAYERS.length * 2 + size * size * 4 * 3 * MATERIALS.length) * 1.33 + 2048 * 1024 * 4;
  return { size, terrainAlb: alb.tex, terrainNrr: nrr.tex, terrainMean: alb.means, materials, maps, veg, models, modelInfo, env, bytes };
}

/**
 * Starts loading the assets at a texture size (once; a later call with another size loads that size and replaces
 * the set when it is ready). Resolves to the set, or null if loading failed (the game carries on without it).
 */
export function loadAssets(size: number, aniso: number): Promise<AssetSet | null> {
  if (loading && loadedSize === size) return loading;
  loadedSize = size;
  const p = loadAll(size, aniso).then((s) => { if (loadedSize === size) loaded = s; return s; }).catch((e) => { console.warn('GENESIS assets could not be loaded; drawing without them.', e); return null; });
  loading = p;
  return p;
}
