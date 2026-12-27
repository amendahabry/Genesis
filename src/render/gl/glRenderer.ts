// ─── The WebGL renderer ─────────────────────────────────────────────────────
// Draws the world on the GPU with three.js, in 2.5D:
// - a lit, shadowed terrain mesh with real elevation;
// - water with depth, waves, foam and ice;
// - a camera that looks straight down on the whole world and tilts as it comes down to a street.
// It is a drop-in for the Canvas renderer: it extends it and keeps its interface (camera, picking,
// selection, layers). The 2D canvas it is given stays on top as the layer for labels, markers and
// effects, drawn by the inherited code through this renderer's projection. The world is only read.

import * as THREE from 'three';
import { Renderer } from '../renderer';
import type { World } from '../../sim/world';
import { Biome, DAYS_PER_YEAR, type Citizen } from '../../sim/types';
import { CELLS } from '../../sim/townplan';
import { TownPresence, propsAt, talksAt } from '../../sim/presence';
import { fieldWeather, weatherHere, type Weather } from '../../sim/weather';
import type { Body, Heard, V3 } from '../../ui/ambience';
import { Props } from './props';
import { Elevation } from './elevation';
import { TerrainMesh } from './terrainMesh';
import { terrainMaterial, waterMaterial, riverMaterial, TERRAIN_FLAGS } from './shaders';
import { riverGeometry } from './rivers';
import { Forest } from './trees';
import { Towns } from './towns';
import { Life } from './life';
import { Sky, patchCloudShadows } from './sky';
import { drawnHeight } from './ground';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { makeDetailTexture, WorldData, BIOME_PALETTE, CANOPY } from './textures';
import { loadGfx, type Gfx } from './quality';
import { loadAssets, assets, type AssetSet } from './assets';
import { Village } from './village';
import { Flora } from './flora';
import { streetness, forward, turnToward, glide, glideSeconds, ease, dragOnGround, wrap, TILE_M, STREET_ZOOM, EYE_ZOOM, type Shot, type View } from './observer';

const FOV = 30;
/** The steepest the camera leans, at street level (degrees from straight down). */
const TILT_MAX = 52;
/** The tilt at the closest zoom, among the houses. */
const TILT_STREET = 68;
/** Standing in the street (observer.ts EYE_ZOOM): looking along it, nearly level. */
const TILT_EYE = 85;

/** One WebGL context and canvas for the page, reused by every world (browsers allow only a few contexts). */
let shared: { gl: THREE.WebGLRenderer; canvas: HTMLCanvasElement; detail: THREE.DataTexture; env: THREE.Texture; antialias: boolean } | null = null;

function makeShared(host: HTMLElement, g: Gfx) {
  if (shared && shared.antialias === g.antialias) {
    if (shared.canvas.parentElement !== host) host.prepend(shared.canvas);
    shared.canvas.style.display = '';
    return shared;
  }
  if (shared) { shared.gl.dispose(); shared.canvas.remove(); }
  const canvas = document.createElement('canvas');
  canvas.id = 'map-gl';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', zIndex: '0', pointerEvents: 'none' });
  host.prepend(canvas);
  const gl = new THREE.WebGLRenderer({ canvas, antialias: g.antialias, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  gl.outputColorSpace = THREE.SRGBColorSpace;
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  gl.toneMappingExposure = 0.92;
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFShadowMap;
  const detail = makeDetailTexture(512, Math.min(g.anisotropy, gl.capabilities.getMaxAnisotropy()));
  // image-based lighting from a soft sky: the light that fills shadows and the sky the water reflects
  const sky = new THREE.Scene();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vDir; void main(){
      float h = vDir.y;
      vec3 zenith = vec3(0.24, 0.42, 0.72), horizon = vec3(0.78, 0.84, 0.88), ground = vec3(0.28, 0.27, 0.22);
      vec3 c = h > 0.0 ? mix(horizon, zenith, pow(h, 0.55)) : mix(horizon, ground, pow(-h, 0.4));
      // the sun's glow in the north-west of the sky
      vec3 sd = normalize(vec3(-0.62, 0.62, -0.48));
      c += vec3(1.0, 0.9, 0.7) * pow(max(dot(vDir, sd), 0.0), 64.0) * 2.0;
      gl_FragColor = vec4(c, 1.0); }`,
  });
  sky.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat));
  const bake = () => { const pmrem = new THREE.PMREMGenerator(gl), t = pmrem.fromScene(sky, 0).texture; pmrem.dispose(); return t; };
  const mine = shared = { gl, canvas, detail, env: bake(), antialias: g.antialias };
  // The graphics driver may be reset under us (a GPU hang), and with it goes everything on the GPU. three.js puts back
  // what it holds a copy of; what was drawn there (this light, the far trees' pictures) has to be drawn again.
  canvas.addEventListener('webglcontextrestored', () => { mine.env = bake(); onRestored?.(); });
  return mine;
}
/** The renderer in use, told when the graphics context has been lost and given back. */
let onRestored: (() => void) | undefined;

const smoothstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class GlRenderer extends Renderer {
  override engine = 'webgl' as const;
  override maxZoom = EYE_ZOOM;
  gfx: Gfx;
  gl: THREE.WebGLRenderer;
  glCanvas: HTMLCanvasElement;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1000);
  sun = new THREE.DirectionalLight(0xfff1dc, 2.7);
  hemi: THREE.HemisphereLight;
  el: Elevation;
  data: WorldData;
  terrainMesh: TerrainMesh;
  water: THREE.Mesh;
  rivers: THREE.Mesh;
  /** The highland lakes' water, each at its own level. */
  lakes = new THREE.Group();
  forest: Forest;
  towns: Towns;
  life: Life;
  sky: Sky;
  /**
   * The picture's clock (0 to 24). One step of the simulation is a whole day, so the hour is the picture's own: it
   * runs only while the simulation does, a day in `gfx.dayLength` seconds.
   */
  hour = 13;
  /** The clock held where it is (photo mode, the clock's control). */
  hourHeld = false;
  /** Depth of field for photographs: 0 off, up to 1 (a shallow, miniature-like focus on the view's centre). */
  dof = 0;
  /** The weather and light drawn this frame (for the HUD and the benchmarks). */
  sky3d = { hour: 13, night: 0, rain: 0, snow: false, storm: 0, post: false };
  private skyPatched = new WeakSet<THREE.Material>();
  /** Materials with their own reflections of the sky (water), and their daytime strength: dimmed at night. */
  private envMats = new Map<THREE.MeshStandardMaterial, number>();
  private post: { composer: EffectComposer; bloom: UnrealBloomPass; bokeh: BokehPass; grade: ShaderPass; target: THREE.WebGLRenderTarget } | null = null;
  private camDist = 10;
  private riverTex: THREE.DataTexture;
  uniforms: Record<string, THREE.IUniform>;
  private elevTex: THREE.DataTexture;
  /** The ground's elevation on a grid of 2 samples per tile, for fast lookups (labels, picking, people). */
  private elevGrid: Float32Array;
  private rainTex: THREE.DataTexture;
  private rainBytes: Uint8Array;
  private overlayTex: THREE.CanvasTexture;
  private overlayAt = -Infinity;
  private groundY = 0;
  private dataAt = 0;
  private elevVersion = -1;
  private ray = new THREE.Raycaster();
  private v = new THREE.Vector3();
  /**
   * Frame statistics for the benchmarks: the render call's CPU time, draw calls, triangles, the render scale in use,
   * and the size of the picture actually drawn (the drawing buffer, in pixels: the internal resolution).
   */
  stats = { gpuMs: 0, calls: 0, triangles: 0, scale: 1, width: 0, height: 0 };
  /** The detailed villages (the first eras up close), once the asset library has loaded. */
  village: Village | null = null;
  /**
   * A weather to show in place of the simulation's where the camera is (for photographs: the gallery's rain and
   * snow scenes), or null. It changes only the picture: the world's weather, crops and people are untouched.
   */
  weatherShown: { rain: number; cold?: boolean } | null = null;
  /** The weather where the camera is this frame (src/sim/weather.ts), for the sky, the trees and the sound. */
  weatherHere: Weather = { fall: 0, storm: 0, snow: false, wind: 0.3, cloud: 0 };
  /** The ground cover near the view (grass, crops, bushes, stones), once the asset library has loaded. */
  flora: Flora | null = null;
  /** The asset library in use (null until loaded, or when the preset uses none). */
  private lib: AssetSet | null = null;
  private libWanted = 0;
  private libLoading: Promise<unknown> | null = null;
  private libEnv: THREE.Texture | null = null;
  private villageVersion = -1;
  /** Dynamic resolution: the share of the set render scale in use now, and what it has learned. */
  private dyn = { k: 1, last: 0, frames: [] as number[], calmSince: 0, failedAt: 2, retryAt: 0 };

  constructor(canvas: HTMLCanvasElement, w: World) {
    super(canvas, w);
    this.gfx = loadGfx();
    const host = canvas.parentElement!;
    canvas.style.position = 'relative';
    canvas.style.zIndex = '1';
    const sh = makeShared(host, this.gfx);
    this.gl = sh.gl;
    this.glCanvas = sh.canvas;
    const T = w.T;
    this.el = new Elevation(w);
    this.data = new WorldData(w);
    this.elevGrid = new Float32Array((T.W * 2 + 1) * (T.H * 2 + 1));
    this.elevTex = new THREE.DataTexture(new Uint16Array((T.W * 2 + 1) * (T.H * 2 + 1)), T.W * 2 + 1, T.H * 2 + 1, THREE.RedFormat, THREE.HalfFloatType);
    this.elevTex.magFilter = this.elevTex.minFilter = THREE.LinearFilter;
    this.fillElevation();
    const rg = this.el.riverGrid;
    this.riverTex = new THREE.DataTexture(new Uint8Array(rg.GW * rg.GH), rg.GW, rg.GH, THREE.RedFormat, THREE.UnsignedByteType);
    this.riverTex.magFilter = this.riverTex.minFilter = THREE.LinearFilter;
    this.atmo.refreshClouds();
    const cw = this.atmo.clouds.width, ch = this.atmo.clouds.height;
    this.rainBytes = new Uint8Array(cw * ch);
    this.rainTex = new THREE.DataTexture(this.rainBytes, cw, ch, THREE.RedFormat, THREE.UnsignedByteType);
    this.rainTex.magFilter = this.rainTex.minFilter = THREE.LinearFilter;
    this.fillRain();
    this.refreshOverlay(true);
    this.overlayTex = new THREE.CanvasTexture(this.overlay);
    this.overlayTex.flipY = false;
    this.overlayTex.colorSpace = THREE.SRGBColorSpace;
    this.overlayTex.anisotropy = Math.min(4, this.gfx.anisotropy);
    const col = (h: string) => new THREE.Color(h); // sRGB in, linear out
    this.uniforms = {
      uDetail: { value: sh.detail },
      uTile: { value: this.data.tile },
      uClim: { value: this.data.clim },
      uOverlay: { value: this.overlayTex },
      uElev: { value: this.elevTex },
      uRiverDist: { value: this.riverTex },
      uCamPos: { value: new THREE.Vector3() },
      uPxK: { value: 500 },
      uGrow: { value: new THREE.Vector2(13, 22) },
      uTrees: { value: this.gfx.trees > 0 ? 1 : 0 },
      uRain: { value: this.rainTex },
      uRainSize: { value: new THREE.Vector2(cw * this.atmo.cloudScale, ch * this.atmo.cloudScale) },
      uMapSize: { value: new THREE.Vector2(T.W, T.H) },
      uTime: { value: 0 },
      uNight: { value: 0 },
      uHour: { value: 12 }, // the picture's hour (lit windows and hearth smoke keep their households' hours)
      uSeason: { value: new THREE.Vector4(0, 1, 0, 0) },
      uWarm: { value: 0 },
      uOverlayMix: { value: 0 },
      uRealm: { value: this.data.realm },
      uPalette: { value: this.data.palette },
      uRealmAlpha: { value: 0.12 },
      uBorders: { value: 1 },
      uTownLines: { value: 0 },
      uSelRealm: { value: -1 },
      uLineW: { value: 2 },
      uDarken: { value: 0 },
      uPalA: { value: BIOME_PALETTE.map((p) => col(p[0])) },
      uPalB: { value: BIOME_PALETTE.map((p) => col(p[1])) },
      uCanopy: { value: BIOME_PALETTE.map((_, i) => col(CANOPY[i] ?? '#3d6030')) },
      // the terrain's texture layers (assets.ts), placeholders until the library loads
      uTexAlb: { value: emptyArray() },
      uTexNrr: { value: emptyArray() },
      uTexMean: { value: Array.from({ length: 8 }, () => new THREE.Vector3(0.5, 0.5, 0.5)) },
      uTexTint: { value: 0.75 },
      uAntiTile: { value: 1 },
      uWetness: { value: 0 },
      uSnowCover: { value: 0 },
      uVillages: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },
    };
    const tMat = terrainMaterial(this.uniforms, this.gfx.pbrTerrain);
    if (this.gfx.pbrTerrain) (tMat as THREE.MeshStandardMaterial).envMap = sh.env;
    this.terrainMesh = new TerrainMesh(this.el, tMat);
    this.terrainMesh.maxLod = this.gfx.terrainLod;
    this.scene.add(this.terrainMesh.group);
    const wMat = waterMaterial(this.uniforms);
    wMat.envMap = sh.env;
    // the sea reaches past the map's edges, so the world never ends in a void
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(T.W * 7, T.H * 7, 1, 1), wMat);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set(T.W / 2, 0, T.H / 2);
    this.water.receiveShadow = true;
    this.water.renderOrder = 2;
    this.scene.add(this.water);
    this.scene.add(this.lakes);
    // the rivers' water, over their carved channels (drawn before the sea, which it runs into)
    const rMat = riverMaterial(this.uniforms);
    rMat.envMap = sh.env;
    this.rivers = new THREE.Mesh(new THREE.BufferGeometry(), rMat);
    this.rivers.receiveShadow = true;
    this.rivers.renderOrder = 1;
    this.rivers.frustumCulled = false;
    this.scene.add(this.rivers);
    this.fillRivers();
    this.forest = new Forest(w, this.el, this.uniforms, this.gfx.shadows);
    this.forest.budget = this.gfx.trees;
    this.scene.add(this.forest.group);
    this.towns = new Towns(w, this.el, this.uniforms, this.gfx.shadows);
    this.forest.isBuilt = (x, y) => this.towns.isBuilt(x, y);
    this.towns.onChange = (x0, y0, x1, y1) => this.forest.refreshArea(x0, y0, x1, y1);
    this.scene.add(this.towns.group);
    this.life = new Life(w, this.el, this.uniforms, this.gfx.shadows);
    this.scene.add(this.life.group);
    this.life.ground = (x, z) => this.groundAt(x, z);
    this.props = new Props(this.gfx.shadows);
    this.scene.add(this.props.group);
    this.life.nearMax = this.gfx.figures;
    this.objects3d = true;
    this.people3dFrom = 12;
    this.sky = new Sky(T.W, T.H, this.rainTex, this.uniforms.uRainSize.value as THREE.Vector2, this.uniforms.uTime);
    this.scene.add(this.sky.group, this.sky.moon);
    this.scene.environment = sh.env;
    this.sun.castShadow = this.gfx.shadows;
    this.sun.shadow.mapSize.set(this.gfx.shadowSize, this.gfx.shadowSize);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    // the sky's fill light (the physically based terrain also takes it from the environment)
    this.hemi = new THREE.HemisphereLight(0xd6e0ea, 0x5a5040, this.gfx.pbrTerrain ? 0.35 : 1.1);
    this.scene.add(this.hemi);
    const haze = new THREE.Color('#9fb6c8');
    this.scene.fog = new THREE.Fog(haze, 100, 400);
    this.scene.background = new THREE.Color('#0c2235');
    this.camera.up.set(0, 0, -1); // north is up the screen (set each frame in updateCamera, for the heading)
    this.elevVersion = w.terrainVersion;
    this.sun.shadow.radius = this.gfx.softShadows ? 2.5 : 1;
    this.uniforms.uAntiTile.value = this.gfx.detail >= 0.7 ? 1 : 0;
    this.useAssets();
  }

  private onRestored = onRestored = () => this.restored();

  /**
   * Loads the asset library at the preset's size (none on Low) and, when it arrives, puts it to use: the terrain's
   * texture layers, the sky's light (HDRI) and the detailed villages.
   */
  private useAssets() {
    const want = this.gfx.assets;
    if (want === this.libWanted && (this.lib || this.libLoading)) return;
    this.libWanted = want;
    if (!want) { this.dropAssets(); return; }
    const an = Math.min(this.gfx.anisotropy, this.gl.capabilities.getMaxAnisotropy());
    const p = this.libLoading = loadAssets(want, an).then((A) => {
      if (this.libLoading !== p) return;
      this.libLoading = null;
      if (!A || this.disposed) return;
      this.dropAssets();
      this.lib = A;
      const u = this.uniforms;
      u.uTexAlb.value = A.terrainAlb;
      u.uTexNrr.value = A.terrainNrr;
      (u.uTexMean.value as THREE.Vector3[]).forEach((v, i) => v.copy(A.terrainMean[i]));
      if (A.env) {
        const pm = new THREE.PMREMGenerator(this.gl);
        this.libEnv = pm.fromEquirectangular(A.env).texture;
        pm.dispose();
        this.setEnvironment(this.libEnv);
      }
      this.setTerrainFlags({ texLayers: true });
      // the far broadleaves and conifers: pictures of the near shapes, 96 px a view with 1024 px assets, 64 with 512
      this.forest.setDetail(A, 150 / Math.max(0.35, this.gfx.detail), this.gl, this.gfx.assets >= 1024 ? 96 : 64);
      this.village = new Village(this.w, this.el, A, this.uniforms, this.gfx.shadows);
      this.towns.detailed = this.village;
      this.scene.add(this.village.group);
      this.flora = new Flora(this.w, this.el, A, this.uniforms, this.forest.uniforms.uWind, this.gfx.shadows);
      const v = this.village;
      this.flora.blocked = (x, z) => v.blocked(x, z);
      this.flora.inTown = (x, z) => v.rings(x, z, 1).some(([rx, rz, rr]) => Math.hypot(x - rx, z - rz) < rr + 0.1);
      this.scene.add(this.flora.group);
    });
  }

  private disposed = false;

  /** After a lost graphics context: the sky's light and all that was made from the assets on the GPU, made again. */
  private restored() {
    this.dropAssets();
    this.setEnvironment(shared!.env);
    this.libLoading = null;
    this.useAssets();
  }

  private dropAssets() {
    if (this.village) { this.scene.remove(this.village.group); this.village.dispose(); this.village = null; }
    this.forest.setDetail(null, 0);
    if (this.flora) { this.scene.remove(this.flora.group); this.flora.dispose(); this.flora = null; }
    this.towns.detailed = null;
    this.towns.syncDetailed();
    if (this.lib) this.setTerrainFlags({ texLayers: false });
    if (this.libEnv) { this.setEnvironment(shared!.env); this.libEnv.dispose(); this.libEnv = null; }
    this.lib = null;
  }

  /** The sky's light for every physically based material (terrain, water, rivers). */
  private setEnvironment(env: THREE.Texture) {
    this.scene.environment = env;
    for (const m of [this.water.material, this.rivers.material, ...this.terrainMesh.group.children.map((c) => (c as THREE.Mesh).material)] as THREE.Material[]) {
      if (m instanceof THREE.MeshStandardMaterial) { m.envMap = env; m.needsUpdate = true; }
    }
  }

  /** The ground's elevation over the whole map, two samples per tile: for the water's depth and fast lookups. */
  private fillElevation() {
    const T = this.w.T, GW = T.W * 2 + 1, GH = T.H * 2 + 1;
    const half = this.elevTex.image.data as Uint16Array;
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const e = this.el.at(i / 2, j / 2);
      this.elevGrid[j * GW + i] = e;
      half[j * GW + i] = THREE.DataUtils.toHalfFloat(e);
    }
    this.elevTex.needsUpdate = true;
  }

  /** The rivers' grid for the terrain shader, and their water's mesh, from the elevation's river lines. */
  private fillRivers() {
    const g = this.el.riverGrid, bytes = this.riverTex.image.data as Uint8Array;
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.max(0, Math.min(255, Math.round(128 + g.dist[i] * 64)));
    this.riverTex.needsUpdate = true;
    this.rivers.geometry.dispose();
    this.rivers.geometry = riverGeometry(this.el.rivers);
    // a water surface over each highland lake's basin (the land around hides its edges)
    for (const c of [...this.lakes.children]) { (c as THREE.Mesh).geometry.dispose(); this.lakes.remove(c); }
    // a lake's water covers the cells (quarter tiles) of its own basin, whose shore lies about a third of the
    // way in (so the land around hides the cells' square edges), and no other valley it would flood
    this.el.lakes.forEach((l) => {
      const pos: number[] = [];
      const R = 4;
      for (let y = (l.y0 - 1) * R; y < (l.y1 + 1) * R; y++) for (let x = (l.x0 - 1) * R; x < (l.x1 + 1) * R; x++) {
        if (this.el.lakeShare((x + 0.5) / R, (y + 0.5) / R, l.level) < 0.14) continue;
        const a = x / R, b = y / R, c = (x + 1) / R, d = (y + 1) / R;
        pos.push(a, 0, b, a, 0, d, c, 0, b, c, 0, b, a, 0, d, c, 0, d);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
      const m = new THREE.Mesh(g, this.water.material as THREE.Material);
      m.position.y = l.level;
      m.receiveShadow = true;
      m.renderOrder = 2;
      this.lakes.add(m);
    });
  }

  private fillRain() {
    const g = this.atmo.rainGrid;
    for (let i = 0; i < this.rainBytes.length; i++) this.rainBytes[i] = Math.max(0, Math.min(255, Math.round((g[i] ?? 0) * 127.5)));
    this.rainTex.needsUpdate = true;
  }

  /** The ground's (or the water's) height at a point, from the grid: fast enough for every person on the map. */
  surfaceAt(x: number, y: number): number {
    const T = this.w.T, GW = T.W * 2 + 1, GH = T.H * 2 + 1;
    const fx = Math.max(0, Math.min(GW - 1.001, x * 2)), fy = Math.max(0, Math.min(GH - 1.001, y * 2));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const G = this.elevGrid;
    const a = G[j * GW + i], b = G[j * GW + i + 1], c = G[(j + 1) * GW + i], d = G[(j + 1) * GW + i + 1];
    return Math.max(0, (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty);
  }

  /** The height of the ground as drawn at a point: the terrain mesh's own triangles, at the resolution shown there. */
  groundAt(x: number, z: number): number {
    const r = this.terrainMesh.shownAt(x, z);
    return r >= 1 ? drawnHeight((a, b) => this.el.at(a, b), r, x, z) : this.el.at(x, z);
  }

  /** The land is drawn in 3D: the painted image only feeds the minimap, a pixel or two per tile. */
  protected override terrainPx() { return 2; }

  override resize() {
    super.resize();
    this.applyScale();
    this.gl.setSize(this.viewW, this.viewH, false);
    this.sizePost();
    this.camera.aspect = this.viewW / Math.max(1, this.viewH);
    this.updateCamera();
  }

  private applyScale() {
    // a fixed resolution (1080, 1440 or 2160 rows) is drawn at exactly that many rows, whatever the window's size,
    // its pixel ratio, the render scale or dynamic resolution: a true native picture, not an upscale
    const fixed = this.gfx.resolution !== 'auto' ? this.gfx.resolution / Math.max(1, this.viewH) : 0;
    const dpr = this.dprOverride ?? (fixed || Math.min(window.devicePixelRatio || 1, this.gfx.maxDpr) * this.gfx.renderScale * this.dyn.k);
    this.stats.scale = this.dprOverride || fixed ? 1 : this.gfx.renderScale * this.dyn.k;
    this.gl.setPixelRatio(dpr);
    this.sizePost();
    this.gl.setSize(this.viewW, this.viewH, false);
  }

  /**
   * Dynamic resolution. Frame intervals are what the browser shows (vsync rounds them to whole refreshes),
   * so the scale steps down while most recent frames miss the target, and steps back up after a calm spell;
   * a scale that failed is retried only after a longer wait, so it does not hunt back and forth.
   */
  private adaptScale(time: number) {
    const d = this.dyn, g = this.gfx;
    const dt = time - d.last; d.last = time;
    if (!g.dynamicRes) { if (d.k !== 1) { d.k = 1; this.applyScale(); } return; }
    if (dt <= 0 || dt > 250 || document.hidden) { d.frames.length = 0; return; } // a stall or a hidden tab says nothing about the GPU
    d.frames.push(dt);
    if (d.frames.length < 20) return;
    // the mean, not the median: frames that alternate between one refresh and two still count as missed
    const med = d.frames.reduce((a, b) => a + b, 0) / d.frames.length;
    d.frames.length = 0;
    const budget = 1000 / g.targetFps;
    const minK = Math.min(1, g.minScale / Math.max(0.01, g.renderScale));
    if (med > budget * 1.1 && d.k > minK) {
      d.failedAt = Math.min(d.failedAt, d.k);
      d.k = Math.max(minK, d.k * 0.85);
      d.calmSince = time; d.retryAt = time + 12000;
      this.applyScale();
    } else if (med <= budget * 1.05) {
      if (!d.calmSince) d.calmSince = time;
      const up = Math.min(1, d.k * 1.1);
      const wait = up >= d.failedAt ? d.retryAt - d.calmSince : 3000;
      if (d.k < 1 && time - d.calmSince > Math.max(3000, wait)) {
        d.k = up; d.calmSince = time;
        if (up >= d.failedAt) d.failedAt = 2; // trying again: forget the old failure until it fails anew
        this.applyScale();
      }
    } else d.calmSince = time;
  }

  /** Changes graphics settings while running (those that need a new context, such as antialiasing, wait for the next world). */
  applyGfx(p: Partial<Gfx>) {
    const g = this.gfx;
    Object.assign(g, p);
    if (p.dynamicRes === false) this.dyn.k = 1;
    this.applyScale();
    this.sun.castShadow = g.shadows;
    this.forest.setShadows(g.shadows);
    this.towns.setShadows(g.shadows);
    this.life.setShadows(g.shadows);
    this.life.nearMax = g.figures;
    this.forest.budget = g.trees;
    if (this.sun.shadow.mapSize.x !== g.shadowSize) {
      this.sun.shadow.mapSize.set(g.shadowSize, g.shadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.terrainMesh.maxLod = g.terrainLod;
    this.village?.setShadows(g.shadows);
    this.flora?.setShadows(g.shadows);
    this.useAssets();
    this.sun.shadow.radius = g.softShadows ? 2.5 : 1; // a soft penumbra (PCF over a wider disc)
    this.uniforms.uAntiTile.value = g.detail >= 0.7 ? 1 : 0;
    const det = this.uniforms.uDetail.value as THREE.Texture;
    const an = Math.min(g.anisotropy, this.gl.capabilities.getMaxAnisotropy());
    if (det.anisotropy !== an) { det.anisotropy = an; det.needsUpdate = true; }
    if ((this.terrainMesh.group.children[0] as THREE.Mesh | undefined)?.material instanceof THREE.MeshStandardMaterial !== g.pbrTerrain) this.setTerrainPbr(g.pbrTerrain);
  }

  /** How far the camera leans from straight down, for the current zoom (0 over the whole world). */
  tiltFor(zoom: number) {
    const fit = Math.min(this.viewW / this.w.T.W, this.viewH / this.w.T.H);
    const k = zoom / Math.max(0.01, fit);
    // and down among the houses (a house 200 px and more) the view comes up towards the horizon, as one standing in the street
    const street = smoothstep(Math.log(160), Math.log(1400), Math.log(Math.max(zoom, 1e-3)));
    // and closer still it comes down into the street, to a person's height (observer.ts)
    return ((TILT_MAX + (TILT_STREET - TILT_MAX) * street + (TILT_EYE - TILT_STREET) * streetness(zoom)) * Math.PI / 180) * smoothstep(Math.log(1.4), Math.log(9), Math.log(Math.max(k, 1e-3)));
  }

  /** Places the 3D camera from the logical one: a ground point, a scale, the tilt that goes with it and a heading; or a shot. */
  updateCamera() {
    const z = this.cam.zoom;
    const tilt = this.tiltFor(z), st = streetness(z);
    const dist = this.viewH / (2 * z * Math.tan((FOV * Math.PI) / 360));
    const gy = this.surfaceAt(this.cam.x, this.cam.y) * smoothstep(0.1, 0.6, tilt);
    this.groundY += (gy - this.groundY) * 0.2;
    // in the street the look is at a person's chest, not at the ground at their feet
    const t = new THREE.Vector3(this.cam.x, this.groundY + (st * 1.35) / TILE_M, this.cam.y);
    const f = forward(this.heading), back = dist * Math.sin(tilt);
    const pos = new THREE.Vector3(t.x - f.x * back, t.y + dist * Math.cos(tilt), t.z - f.y * back);
    if (st > 0) pos.y = Math.max(pos.y, this.surfaceAt(pos.x, pos.z) + 1.1 / TILE_M); // never into a slope rising behind
    let close = st;
    const s = this.shot;
    if (s) {
      pos.set(s.x, this.surfaceAt(s.x, s.y) + s.h / TILE_M, s.y);
      t.set(s.tx, this.surfaceAt(s.tx, s.ty) + s.th / TILE_M, s.ty);
      close = 1;
    }
    // a new shot, or leaving one, is eased into, never cut
    const b = this.blend;
    if (b) {
      const k = ease((performance.now() - b.t0) / (b.dur * 1000));
      if (k >= 1) this.blend = null;
      else { pos.lerpVectors(b.pos, pos, k); t.lerpVectors(b.tgt, t, k); close = Math.max(close, b.close * (1 - k)); }
    }
    this.lastPos.copy(pos); this.lastTgt.copy(t); this.lastClose = close;
    this.looking.copy(t);
    this.camera.position.copy(pos);
    // up is in the upright plane through the look, so the picture is never rolled: straight down, the way the view
    // faces is the screen's up (north at heading 0, as the map always was); looking level, the sky is
    let hx = t.x - pos.x, hz = t.z - pos.z;
    const hl = Math.hypot(hx, hz);
    if (hl < 1e-6) { hx = f.x; hz = f.y; } else { hx /= hl; hz /= hl; }
    this.camera.up.set(hx, 1, hz).normalize();
    // close to the ground the near plane comes in to a hand's breadth, and the far one in to well past the haze
    this.camera.near = Math.max(0.05, dist * 0.05) + (0.12 / TILE_M - Math.max(0.05, dist * 0.05)) * close;
    this.camera.far = dist * 8 + 200 + (40 - (dist * 8 + 200)) * close;
    this.camera.lookAt(t);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const fog = this.scene.fog as THREE.Fog;
    // atmospheric perspective: the distance fades only where the tilted view reaches far; in the street, from a
    // hundred metres or so to some four hundred, so the town is seen to its end and the land beyond it fades
    fog.near = dist * 1.25 + (2.6 - dist * 1.25) * close;
    fog.far = dist * 4.2 + (12 - dist * 4.2) * close;
    this.camDist = dist;
    return { tilt, dist };
  }

  // ─── the observer (observer.ts): turning, the street, shots and glides ────────────────────────────────────────
  /** The way the camera looks over the ground: 0 north (the map's up), π/2 east. */
  heading = 0;
  /** A heading the camera turns to smoothly (null: none). */
  headingTo: number | null = null;
  /** A shot in place of the map's camera (third person, someone's eyes, a talk), and what it is of; null: the map's camera. */
  shot: Shot | null = null;
  private shotKey = '';
  private blend: { pos: THREE.Vector3; tgt: THREE.Vector3; close: number; t0: number; dur: number } | null = null;
  private lastPos = new THREE.Vector3();
  private lastTgt = new THREE.Vector3();
  private lastClose = 0;
  private glider: { at: (u: number) => View; u: number; dur: number; set: View } | null = null;

  /** Sets the shot each frame; a shot of something else than the last (or none after one) is eased into over `dur` s. */
  setShot(shot: Shot | null, key = '', dur = 1.1) {
    const k = shot ? key : '';
    if (k !== this.shotKey && !this.instant && this.lastPos.lengthSq() > 0) this.blend = { pos: this.lastPos.clone(), tgt: this.lastTgt.clone(), close: this.lastClose, t0: performance.now(), dur };
    this.shotKey = k;
    this.shot = shot;
  }
  /** Back to the map's camera at once, facing north, no shot and no one hidden (a new world, a load). */
  resetObserver() { this.shot = null; this.shotKey = ''; this.blend = null; this.heading = 0; this.headingTo = null; this.glider = null; this.life.hide = -1; }
  /** Turns the view by `a` radians (right, seen from above, positive), smoothly unless motion is reduced. */
  turn(a: number) {
    if (this.instant) { this.heading = wrap(this.heading + a); this.headingTo = null; return; }
    this.headingTo = wrap((this.headingTo ?? this.heading) + a);
  }
  /** A drag of the map (pixels) as a move of the ground point, for the heading. */
  dragMove(dx: number, dy: number) { return dragOnGround(dx, dy, this.heading, this.cam.zoom); }
  /** Whether the camera is down in the street (or in a shot), where people are met at their own height. */
  get inStreet() { return !!this.shot || streetness(this.cam.zoom) > 0.5; }

  /** Glides to a place: over a long way it rises and comes down again (observer.ts glide), rather than sliding close up. */
  override flyTo(x: number, y: number, z?: number) {
    if (this.instant) { this.glider = null; super.flyTo(x, y, z); return; }
    const to: View = { x, y, zoom: Math.max(this.minZoom(), Math.min(this.maxZoom, z ?? this.cam.zoom)) };
    const g = glide({ x: this.cam.x, y: this.cam.y, zoom: this.cam.zoom }, to, this.viewW);
    this.flyTarget = null; this.zoomTarget = null;
    this.glider = { at: g.at, u: 0, dur: glideSeconds(g.S), set: { x: this.cam.x, y: this.cam.y, zoom: this.cam.zoom } };
  }
  override stopCamera() { super.stopCamera(); this.glider = null; }
  /** Whether a glide is under way. */
  get gliding() { return !!this.glider; }
  protected override animateCamera(dt: number) {
    super.animateCamera(dt);
    const g = this.glider;
    if (g) {
      // the camera moved by other means (keys, the minimap, following someone, a photo path): the glide gives way
      if (Math.abs(this.cam.x - g.set.x) + Math.abs(this.cam.y - g.set.y) > 1e-6 || Math.abs(this.cam.zoom / g.set.zoom - 1) > 1e-6) this.glider = null;
      else {
        // its own clock, a frame at most a thirtieth of a second of it: a slow frame (a town's houses being built as
        // the camera comes near) holds the picture where it was rather than leaping over that part of the way
        const u = (g.u = Math.min(1, g.u + Math.min(dt, 1 / 30) / g.dur)), v = g.at(ease(u));
        this.cam.x = v.x; this.cam.y = v.y; this.cam.zoom = v.zoom;
        this.clampCam();
        g.set = { x: this.cam.x, y: this.cam.y, zoom: this.cam.zoom };
        if (u >= 1) this.glider = null;
      }
    }
    if (this.headingTo !== null) {
      this.heading = turnToward(this.heading, this.headingTo, 1 - Math.exp(-dt * 7));
      if (Math.abs(wrap(this.headingTo - this.heading)) < 0.002) { this.heading = this.headingTo; this.headingTo = null; }
    }
  }
  /** In the street the wheel steps nearer or farther along the look, about the middle of the view (a point under the pointer may be the sky). */
  override zoomAt(sx: number, sy: number, factor: number) {
    if (this.cam.zoom * Math.max(1, factor) >= STREET_ZOOM) { this.cam.zoom *= factor; this.clampCam(); return; }
    super.zoomAt(sx, sy, factor);
  }

  override toScreen(x: number, y: number) {
    this.v.set(x, this.surfaceAt(x, y), y).project(this.camera);
    return { x: (this.v.x + 1) / 2 * this.viewW, y: (1 - this.v.y) / 2 * this.viewH };
  }

  override toWorld(sx: number, sy: number) {
    this.ray.setFromCamera(new THREE.Vector2((sx / this.viewW) * 2 - 1, 1 - (sy / this.viewH) * 2), this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    if (d.y > -1e-4) return { x: o.x + d.x * 1e4, y: o.z + d.z * 1e4 };
    // walk down the ray to the ground: start at the sea, then settle on the land's height
    let t = (0 - o.y) / d.y;
    for (let k = 0; k < 10; k++) {
      const h = this.surfaceAt(o.x + d.x * t, o.z + d.z * t);
      const nt = (h - o.y) / d.y;
      if (Math.abs(nt - t) < 1e-3) { t = nt; break; }
      t = t + (nt - t) * 0.7;
    }
    return { x: o.x + d.x * t, y: o.z + d.z * t };
  }

  /**
   * A click on someone close: the figure as drawn (where presence put them, as tall as they stand on the screen),
   * the nearest of those under the pointer; from afar, the map's way.
   */
  override pick(sx: number, sy: number) {
    const L = this.life;
    if (this.showCitizens && this.cam.zoom >= this.people3dFrom && L.where.size) {
      let best = -1, score = Infinity;
      for (const [id, [x, y, z]] of L.where) {
        if (id === L.hide) continue;
        const foot = this.v.set(x, y, z).project(this.camera);
        if (foot.z > 1 || foot.z < -1) continue; // behind the camera
        const fx = (foot.x + 1) / 2 * this.viewW, fy = (1 - foot.y) / 2 * this.viewH;
        const head = this.v.set(x, y + 1.7 / TILE_M, z).project(this.camera);
        const hx = (head.x + 1) / 2 * this.viewW, hy = (1 - head.y) / 2 * this.viewH, tall = Math.max(1, fy - hy);
        const d = Math.max(0, Math.abs(sx - (fx + hx) / 2) - tall * 0.2) + Math.max(0, Math.abs(sy - (fy + hy) / 2) - tall * 0.5);
        if (d > 8) continue;
        const sc = d * 1000 + this.camera.position.distanceTo(this.v.set(x, y, z)); // on the figure first, then the nearest
        if (sc < score) { score = sc; best = id; }
      }
      const c = best >= 0 ? this.w.cById.get(best) : undefined;
      if (c) return { citizen: c };
    }
    return super.pick(sx, sy);
  }

  override viewBounds() {
    // looking along the street the top of the view is sky: what is seen is bounded by the haze, not the horizon
    const R = 14, cx = this.camera.position.x, cy = this.camera.position.z;
    const c = [this.toWorld(0, 0), this.toWorld(this.viewW, 0), this.toWorld(0, this.viewH), this.toWorld(this.viewW, this.viewH)].map((p) => {
      const d = Math.hypot(p.x - cx, p.y - cy);
      return d > R && this.inStreet ? { x: cx + ((p.x - cx) * R) / d, y: cy + ((p.y - cy) * R) / d } : p;
    });
    return { x0: Math.min(...c.map((p) => p.x)), y0: Math.min(...c.map((p) => p.y)), x1: Math.max(...c.map((p) => p.x)), y1: Math.max(...c.map((p) => p.y)) };
  }

  /** The season, as weights the shaders blend (as the Canvas renderer's season tint does). */
  private season() {
    const day = this.w.tick % DAYS_PER_YEAR;
    const ph = (centre: number, width: number) => { let d = Math.abs(day - centre); d = Math.min(d, DAYS_PER_YEAR - d); return Math.max(0, 1 - d / width); };
    return new THREE.Vector4(ph(15, 20), ph(45, 22), ph(75, 22), ph(105, 32));
  }

  /**
   * The ground the sun's shadows cover: the view's, but no farther from the camera's target than a few times its
   * distance. A view tilted towards the horizon would otherwise stretch the shadow map over miles of land, and the
   * houses near the camera would cast shadows a texel or two across.
   */
  private shadowBounds() {
    const R = this.camDist * 2.4 + 0.5, cx = this.cam.x, cy = this.cam.y;
    const pts = [[0, 0], [this.viewW, 0], [0, this.viewH], [this.viewW, this.viewH], [this.viewW / 2, 0]].map(([sx, sy]) => {
      const p = this.toWorld(sx, sy), d = Math.hypot(p.x - cx, p.y - cy);
      return d > R ? { x: cx + (p.x - cx) * R / d, y: cy + (p.y - cy) * R / d } : p;
    });
    return { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) };
  }

  /** Points the sun and fits its shadow to the ground in view. */
  private placeSun(vb: { x0: number; y0: number; x1: number; y1: number }) {
    const T = this.w.T;
    const x0 = Math.max(-8, vb.x0), x1 = Math.min(T.W + 8, vb.x1), y0 = Math.max(-8, vb.y0), y1 = Math.min(T.H + 8, vb.y1);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    // (at least a little more than the box; close up, the box is a tile or two, and each texel a few centimetres)
    const half = Math.max(0.6, Math.max(x1 - x0, y1 - y0) / 2 * 1.1 + Math.min(2, this.camDist * 0.2));
    const L = this.sky.sunDir;
    const R = half * 2 + 30;
    this.sun.position.set(cx + L.x * R, L.y * R, cy + L.z * R);
    this.sun.target.position.set(cx, 0, cy);
    this.sun.target.updateMatrixWorld();
    const sc = this.sun.shadow.camera;
    sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
    // pushed off the surface by about two texels: enough against acne, little enough that a post's shadow stays at its foot
    this.sun.shadow.normalBias = Math.min(0.04, (2 * half / this.sun.shadow.mapSize.x) * 2);
    sc.near = 1; sc.far = R * 2 + PEAK_MARGIN;
    sc.updateProjectionMatrix();
  }

  /** The land, the sea and the map's colours, drawn on the GPU. */
  protected override drawGround(time: number) {
    const w = this.w;
    this.adaptScale(time);
    this.terrain.update(2500, 160); // the Canvas terrain still draws the minimap
    if (w.terrainVersion !== this.elevVersion) {
      this.elevVersion = w.terrainVersion;
      this.el.refresh();
      this.fillElevation();
      this.fillRivers();
      this.forest.rebuild();
      this.towns.rebuild();
      this.terrainMesh.rebuild();
    }
    // the map mode's colours: in the terrain, political and trade modes the shader draws the realms itself and the
    // overlay only feeds the minimap, so it is repainted at most every 2 s and not sent to the GPU
    const ownMode = this.mode === 'terrain' || this.mode === 'political' || this.mode === 'trade';
    if (!ownMode) { if (this.refreshOverlay()) this.overlayTex.needsUpdate = true; }
    else if (time - this.overlayAt > 2000) { this.overlayAt = time; this.refreshOverlay(); }
    if (time - this.dataAt > 400) {
      this.dataAt = time;
      this.data.refresh();
      this.atmo.refreshClouds();
      this.fillRain();
    }
    const u = this.uniforms;
    u.uTime.value = time / 1000;
    (u.uSeason.value as THREE.Vector4).copy(this.season());
    u.uWarm.value = w.climate.temp;
    u.uDarken.value = this.mode === 'trade' ? 0.45 : 0;
    // realms are drawn by the shader in the terrain, political and trade modes; the other modes keep their own colours
    const own = this.mode === 'terrain' || this.mode === 'political' || this.mode === 'trade';
    u.uOverlayMix.value = own ? 0 : 1;
    u.uRealmAlpha.value = !own ? 0 : this.mode === 'political' ? 0.42 : this.mode === 'trade' ? 0.08 : 0.06;
    u.uBorders.value = own ? 1 : 0;
    const fit = Math.min(this.viewW / w.T.W, this.viewH / w.T.H);
    u.uTownLines.value = own && this.cam.zoom > fit * 2 ? 1 : 0;
    u.uSelRealm.value = this.selectedFaction !== null ? this.data.realmIndex.get(this.selectedFaction) ?? -1 : -1;
    if (!this.drawOverlay) { u.uBorders.value = 0; u.uRealmAlpha.value = 0; u.uTownLines.value = 0; } // a clean photograph
    // down in the street the realms' colours and lines fade away: they mean nothing to one standing in a field
    const street = this.shot ? 1 : streetness(this.cam.zoom);
    if (street > 0) { const k = 1 - street; u.uBorders.value = (u.uBorders.value as number) * k; u.uRealmAlpha.value = (u.uRealmAlpha.value as number) * k; u.uTownLines.value = (u.uTownLines.value as number) * k; }
    u.uLineW.value = Math.max(1.5, Math.min(3, this.cam.zoom / fit * 0.6 + 1.2)) * Math.min(2, this.dpr);
    this.updateCamera();
    // the time of day, and the weather where the camera looks
    const g = this.gfx;
    if (this.running && !this.hourHeld && g.dayLength > 0) this.hour = (this.hour + Math.min(0.25, this.frameDt) * 24 / g.dayLength) % 24;
    const fog = this.scene.fog as THREE.Fog;
    const mist = this.sky.setHour(this.hour, this.sun, this.hemi, fog, this.scene.background as THREE.Color, this.scene, g.pbrTerrain);
    const light = this.sky.light;
    // from the street one sees the sky itself, not the dark the map lies on: the haze at the horizon, bluer by day; and
    // the eye grows used to the dark (from above, the night stays as dark as it was)
    if (street > 0) (this.scene.background as THREE.Color).lerp(new THREE.Color(0.2, 0.42, 0.78).lerp(fog.color, 1 - 0.6 * light.day * (1 - light.dusk)), street);
    this.gl.toneMappingExposure = 0.92 * (1 + 1.1 * light.night * smoothstep(Math.log(300), Math.log(STREET_ZOOM), Math.log(this.cam.zoom)));
    this.sun.castShadow = g.shadows && light.day > 0.05;
    this.sun.visible = light.day > 0.01;
    u.uNight.value = light.night;
    u.uHour.value = this.hour;
    for (const [m, base] of this.envMats) m.envMapIntensity = base * (0.1 + 0.9 * light.day) * (1 - 0.5 * light.dusk);
    const ov = this.weatherShown;
    const ti = Math.max(0, Math.min(w.T.N - 1, Math.floor(this.cam.y) * w.T.W + Math.floor(this.cam.x)));
    const tHere = w.T.temp[ti] - w.climate.temp * 0.35, winter = (u.uSeason.value as THREE.Vector4).w;
    const coldField = ov?.cold ?? (tHere < 0.25 || (winter > 0.4 && tHere < 0.45));
    // one weather (src/sim/weather.ts): in and about a town, the day its people live by; elsewhere the rain field's
    // (a photograph's chosen weather is the rain field's weather it names)
    const here = this.weatherHere = ov ? fieldWeather(ov.rain, coldField) : weatherHere(w, this.cam.x, this.cam.y, coldField);
    const cold = here.snow;
    const windV = this.forest.uniforms.uWind.value as THREE.Vector3;
    const wx = new THREE.Vector2(windV.x || 0.8, windV.y || 0.6).normalize().multiplyScalar(0.6 + here.storm);
    // the information maps (realms, faiths, moods…) stay clear of clouds and rain
    const wea = this.sky.update(time, this.showWeather && this.mode === 'terrain', here, cold, this.cam.zoom, new THREE.Vector3(this.cam.x, this.groundY, this.cam.y), this.camera.position, this.viewW, this.viewH, g.precip, wx);
    // haze: thicker in the morning mist and in the rain; a lightning flash lights the land
    const thick = 1 - 0.45 * mist - 0.4 * wea.amount;
    fog.near *= thick; fog.far *= Math.max(0.5, thick);
    this.hemi.intensity += wea.flash * 2.6;
    this.sky3d = { hour: this.hour, night: light.night, rain: wea.amount, snow: wea.snow, storm: wea.storm, post: false };
    const vb = this.viewBounds();
    if (this.sun.castShadow) this.placeSun(this.shadowBounds());
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    const halfH = Math.tan((FOV * Math.PI) / 360);
    // in the pixels actually drawn: at a lowered resolution the land needs fewer vertices for the same look
    const drawn = this.gl.getPixelRatio();
    this.terrainMesh.update((p) => this.viewH * drawn / (2 * Math.max(0.01, p.distanceTo(this.camera.position)) * halfH), frustum);
    // trees: near enough to show, and swaying in the wind of the weather where the view is
    (u.uCamPos.value as THREE.Vector3).copy(this.camera.position);
    u.uPxK.value = this.viewH / (2 * halfH);
    u.uTrees.value = this.gfx.trees > 0 ? 1 : 0;
    this.forest.group.visible = this.gfx.trees > 0;
    if (this.gfx.trees > 0) {
      const wind = this.forest.uniforms.uWind.value as THREE.Vector3;
      wind.z = 0.15 + 1.25 * here.wind; // still air, a breeze, a gale in a storm (the day's wind)
      this.forest.update(time, this.camera.position, frustum, u.uPxK.value, (u.uGrow.value as THREE.Vector2).x, w.terrainVersion);
    }
    // from afar (a house a pixel or two) towns cast no shadow and chimneys no smoke: neither could be seen
    const far = this.cam.zoom < 6;
    this.towns.setFar(far);
    this.life.smoke.visible = !far;
    // towns whose people changed are redrawn only near the view (the view's half-diagonal, in tiles, and a margin),
    // and only when close enough to see it: from afar lit windows and scaffolding are a pixel or two
    this.towns.update(time, this.cam, this.cam.zoom < 10 ? 0 : Math.hypot(this.viewW, this.viewH) / (2 * this.cam.zoom) + 12);
    // the first eras' towns in full detail, from where a house is a dozen pixels on
    if (this.village) {
      const keep = this.cam.zoom < 14 ? 0 : Math.hypot(this.viewW, this.viewH) / (2 * this.cam.zoom) + 3;
      this.village.update(this.cam, this.camera.position, keep);
      this.towns.syncDetailed();
      if (this.village.version !== this.villageVersion) { this.villageVersion = this.village.version; this.towns.refreshEmitters(); }
      // the ground cover: from where a house is a few dozen pixels, around the view's centre
      if (this.flora) {
        // (out to where a tuft is still a few pixels tall; beyond, the ground's texture carries the grass)
        const R = this.cam.zoom < 110 ? 0 : Math.min(3, this.camDist * 1.0 + 0.25);
        this.flora.showGrass(this.cam.zoom >= 750);
        this.flora.update(this.cam.x, this.cam.y, R, g.detail, `${w.terrainVersion}|${this.village.version}|${Math.floor(w.tick / 30)}`);
      }
      const rings = this.village.rings(this.cam.x, this.cam.y, 8);
      (u.uVillages.value as THREE.Vector4[]).forEach((v, i) => { const r = rings[i]; if (r) v.set(r[0], r[1], r[2], 0); else v.set(0, 0, 0, 0); });
    }
    // the weather on the ground: wet in the rain (drying over a while), fresh snow where it falls
    {
      const k = Math.min(1, this.frameDt / 6);
      const wetT = wea.snow ? 0 : wea.amount, snowT = wea.snow ? wea.amount : 0;
      u.uWetness.value += (wetT - u.uWetness.value) * (wetT > u.uWetness.value ? k * 3 : k * 0.25);
      u.uSnowCover.value += (snowT - u.uSnowCover.value) * k * 0.5;
      if (!this.running) { u.uWetness.value = wetT; u.uSnowCover.value = snowT; } // a paused picture shows the weather as it is
    }
    // everyone where the simulation puts them (positions smoothed once a frame, shared with the 2D layer)
    {
      const m = 2, vb2 = vb;
      const inView = (x: number, y: number, mm = m) => x > vb2.x0 - mm && x < vb2.x1 + mm && y > vb2.y0 - mm && y < vb2.y1 + mm;
      this.preparedTraders = this.prepareCitizens(inView, this.frameDt);
      const show = this.showCitizens && this.cam.zoom >= this.people3dFrom, extra = this.posePeople(show, vb);
      this.life.update(extra.length ? [...this.onScreen, ...extra] : this.onScreen, this.preparedTraders, show, this.towns.emitters, this.towns.emittersVersion, vb);
      this.cartsShown = this.preparedTraders ?? [];
    }
    if (time - this.dataAt < 1) this.patchSky(); // once with each data refresh: materials made since get the clouds' shadows
    const t0 = performance.now();
    const usePost = g.post === 'always' || (g.post === 'night' && light.night > 0.04) || this.dof > 0;
    if (usePost) this.renderPost(light.night, mist);
    else this.gl.render(this.scene, this.camera);
    this.sky3d.post = usePost;
    this.stats.gpuMs = performance.now() - t0;
    this.stats.calls = this.gl.info.render.calls;
    this.stats.triangles = this.gl.info.render.triangles;
    const db = this.gl.getDrawingBufferSize(this.v2);
    this.stats.width = db.x; this.stats.height = db.y;
    // the 2D layer above is cleared, not painted: the GPU's picture shows through
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.viewW, this.viewH);
  }

  /** The WebGL renderer draws its weather in the scene (`Sky`); the Canvas clouds are flat and would float wrongly. */
  protected override drawSkyLayer() { /* drawn in 3D */ }

  override maxCaptureWidth() {
    const c = this.gl.capabilities as unknown as { maxTextureSize: number };
    const rb = this.gl.getContext().getParameter(this.gl.getContext().MAX_RENDERBUFFER_SIZE) as number;
    return Math.min(7680, c.maxTextureSize, rb);
  }

  /** A screenshot: the GPU's picture, and over it the 2D layer's labels and markers if wanted. */
  protected override composeCapture(g: CanvasRenderingContext2D, overlay: boolean) {
    g.drawImage(this.glCanvas, 0, 0, g.canvas.width, g.canvas.height);
    if (overlay) g.drawImage(this.canvas, 0, 0);
  }

  /** Sets the picture's clock (screenshots and the time-of-day control). */
  /** What the town's gatherings bring to their places (src/render/gl/props.ts). */
  props!: Props;
  /** The thinking town of a world lived day by day: its people where presence puts them at the picture's hour. */
  private presence3d = new TownPresence();
  /** The thinking town's poses at the picture's hour, as last drawn (empty when it is not in view). */
  posesNow = new Map<number, import('../../sim/presence').Pose>();
  private posePeople(show: boolean, vb: { x0: number; y0: number; x1: number; y1: number }): Citizen[] {
    const L = this.life, M = this.w.ext.mind;
    L.posed.clear();
    const s = show && M?.life ? this.w.sById.get(M.set) : undefined;
    // in view, or the camera in or near it (looking along a street the view begins a few metres ahead: the town's
    // middle may well be behind the camera, its people all about it)
    const inTown = !!s && Math.hypot(this.camera.position.x - s.x, this.camera.position.z - s.y) < 8;
    if (!s || (!inTown && (s.x < vb.x0 - 4 || s.x > vb.x1 + 4 || s.y < vb.y0 - 4 || s.y > vb.y1 + 4))) { this.props.update([], 0); this.props.glow(this.camera.position, 0, 0); this.posesNow = new Map(); return []; }
    const P = this.presence3d.poses(this.w, s, this.hour), plan = this.presence3d.plan!;
    this.posesNow = P;
    // what the gatherings bring: a grave, a fire
    this.props.update(propsAt(this.presence3d.day!, this.hour).map((p) => { const x = plan.cx + p.x / CELLS, z = plan.cy + p.y / CELLS; return { k: p.k, key: p.key, x, z, y: this.groundAt(x, z) }; }), performance.now() / 1000);
    this.props.glow(this.camera.position, this.sky.light.night, performance.now() / 1000);
    const on = new Set(this.onScreen.map((c) => c.id)), extra: Citizen[] = [];
    for (const p of P.values()) {
      // plan cells to tiles as the village builds them (village.ts); the grid's angle to the figures' (face = -angle)
      // a circle sits on the ground round its fire, a household round its meal: no stools carried out
      L.posed.set(p.id, { x: plan.cx + p.x / CELLS, z: plan.cy + p.y / CELLS, face: -p.face, act: p.act, inside: !!p.inside, look: p.look, talking: p.talking, own: p.cause === 'pursue', seated: p.form === 'circle' || p.form === 'meal' ? 'ground' : undefined });
      if (!on.has(p.id)) { const c = this.w.cById.get(p.id); if (c) extra.push(c); }
    }
    return extra;
  }

  /**
   * The talks being held in the thinking town at the picture's hour: its own talks (from their first line, or from
   * when the one who opened it set off, to a little after the last), and those held where a gathering is.
   */
  talksNow(): { key: string; ids: number[] }[] {
    const M = this.w.ext.mind, h = this.hour, out: { key: string; ids: number[] }[] = [];
    if (!M?.life) return out;
    for (const t of talksAt(this.w, M.set, h)) if (t.h0 <= h && (t.h1 === undefined || h <= t.h1) && t.ids.length >= 2) out.push({ key: `c${t.conv}`, ids: t.ids });
    const day = this.presence3d.day;
    if (day && day.sid === M.set) for (const g of day.inPlace ?? []) if (g.h0 <= h && h <= g.h1) out.push({ key: `g${g.h0.toFixed(2)}:${g.ids.join(',')}`, ids: g.ids });
    return out;
  }

  /** The merchants whose carts were drawn this frame. */
  private cartsShown: Citizen[] = [];
  /** The land about the ear (the river, the sea, woods and game), found again only when the ear has moved 4 m. */
  private landHeard?: { key: string; river?: Heard['river']; sea?: Heard['sea']; wood: number; game: number };

  /**
   * What there is to hear about the ear (metres, y up), for the town's sound (src/ui/ambience.ts): the people drawn
   * near it and what they are doing, the gatherings' fires, forges, carts, the drawn river and the sea, the woods
   * and game of the land, and the weather, light and ground where one stands.
   */
  heard(ear: V3, fwd: V3, up: V3): Heard {
    const MPT = 36, w = this.w, T = w.T, ex = ear[0] / MPT, ez = ear[2] / MPT, u = this.uniforms;
    const R = 60 / MPT, near = (x: number, z: number, r = R) => Math.abs(x - ex) <= r && Math.abs(z - ez) <= r;
    const people: Body[] = [];
    for (const [id, p] of this.life.where) {
      const mv = this.life.moving.get(id), c = w.cById.get(id);
      if (!mv || !c || !near(p[0], p[2])) continue;
      people.push({ id, at: [p[0] * MPT, p[1] * MPT, p[2] * MPT], act: mv.act, amt: mv.amt, ph: mv.ph, prof: c.prof, child: c.prof === 'child' });
    }
    const m3 = (x: number, y: number, z: number): V3 => [x * MPT, y * MPT, z * MPT];
    const fires = this.props.fires().filter((f) => near(f[0], f[2])).map((f) => m3(f[0], f[1], f[2]));
    const forges = this.towns.emitters.filter((e) => e.strength > 1 && near(e.x, e.z)).map((e) => m3(e.x, e.y, e.z));
    const carts = this.cartsShown.filter((c) => c.trip && near(c._rx ?? c.x, c._ry ?? c.y)).map((c) => { const x = c._rx ?? c.x, z = c._ry ?? c.y; return m3(x, this.el.at(x, z), z); });
    // the land: the nearest point of a drawn river (150 m), of the sea (400 m), and the woods and game about
    const key = `${Math.round(ear[0] / 4)},${Math.round(ear[2] / 4)},${w.terrainVersion}`;
    if (this.landHeard?.key !== key) {
      let river: Heard['river'], bd = (150 / MPT) ** 2;
      for (const L of this.el.rivers) for (let i = 0; i < L.x.length; i++) {
        const dx = L.x[i] - ex, dz = L.y[i] - ez, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; river = { at: m3(L.x[i], Math.max(0, L.level[i]), L.y[i]), hw: L.hw[i] * MPT, steep: L.steep[i] }; }
      }
      let sea: Heard['sea'], sd = (400 / MPT) ** 2, wood = 0, game = 0, n = 0;
      const cx = Math.floor(ex), cz = Math.floor(ez), r = Math.ceil(400 / MPT);
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx, z = cz + dz;
        if (!T.inb(x, z)) continue;
        const i = T.idx(x, z), b = T.biome[i];
        if ((b === Biome.Ocean || b === Biome.DeepOcean) && (dx * dx + dz * dz) < sd) { sd = dx * dx + dz * dz; sea = { at: m3(x + 0.5, 0, z + 0.5) }; }
        if (Math.abs(dx) <= 2 && Math.abs(dz) <= 2) { wood += Math.min(1, T.wood[i]); game += Math.min(1, T.game[i]); n++; }
      }
      this.landHeard = { key, river, sea, wood: n ? wood / n : 0, game: n ? game / n : 0 };
    }
    const L = this.landHeard, ti = T.idx(Math.max(0, Math.min(T.W - 1, Math.floor(ex))), Math.max(0, Math.min(T.H - 1, Math.floor(ez))));
    return {
      ear, fwd, up, above: ear[1] - this.el.at(ex, ez) * MPT,
      hour: this.hour, season: w.seasonIdx, night: this.sky.light.night,
      weather: this.weatherHere, flash: this.sky.weather.flash, snowCover: u.uSnowCover.value as number, wet: u.uWetness.value as number,
      temp: T.temp[ti] - w.climate.temp * 0.35,
      people, fires, forges, carts, river: L.river, sea: L.sea, wood: L.wood, game: L.game,
    };
  }

  /** The ground point in the middle of the view, which the camera looks at (tiles). */
  readonly looking = new THREE.Vector3();

  setHour(h: number) { this.hour = ((h % 24) + 24) % 24; }

  /** Gives the clouds' shadows to every lit material not yet patched (terrain, water, trees, towns, people). */
  private patchSky() {
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m || Array.isArray(m) || this.skyPatched.has(m) || m.userData.shared) return;
      if (!(m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshStandardMaterial)) return;
      this.skyPatched.add(m);
      if (m instanceof THREE.MeshStandardMaterial && m.envMap) this.envMats.set(m, m.envMapIntensity);
      const prev = m.onBeforeCompile.bind(m), prevKey = m.customProgramCacheKey.bind(m);
      m.onBeforeCompile = (sh, r) => { prev(sh, r); patchCloudShadows(sh, this.sky.uniforms); };
      m.customProgramCacheKey = () => prevKey() + '|sky1';
      m.needsUpdate = true;
    });
  }

  /** Bloom (lit windows, the low sun) and a colour grade by the time of day, then tone mapping. */
  private renderPost(night: number, mist: number) {
    if (!this.post) {
      const size = this.gl.getDrawingBufferSize(new THREE.Vector2());
      const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: this.gfx.preset === 'cinematic' && this.gfx.antialias ? 4 : 0 }); // multisampling a float target costs a third of the frame on integrated GPUs
      const composer = new EffectComposer(this.gl, target);
      composer.addPass(new RenderPass(this.scene, this.camera));
      const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.5, 0.5, 0.9);
      composer.addPass(bloom);
      const bokeh = new BokehPass(this.scene, this.camera, { focus: 10, aperture: 0, maxblur: 0.01 });
      bokeh.enabled = false;
      composer.addPass(bokeh);
      const grade = new ShaderPass({
        uniforms: { tDiffuse: { value: null }, uNight: { value: 0 }, uMist: { value: 0 }, uDusk: { value: 0 }, uAspect: { value: 1 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform sampler2D tDiffuse; uniform float uNight; uniform float uMist; uniform float uDusk; uniform float uAspect; varying vec2 vUv;
void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  // night: less colour, a moonlit blue in the shadows (lit windows keep their warmth)
  vec3 col = mix(c.rgb, vec3(l) * vec3(0.72, 0.85, 1.25), uNight * 0.45 * (1.0 - smoothstep(0.4, 1.2, l)));
  col = mix(col, vec3(l), uMist * 0.12);
  col *= mix(vec3(1.0), vec3(1.12, 0.94, 0.76), uDusk * 0.7); // the low sun's warmth
  // a soft vignette
  vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
  col *= 1.0 - 0.22 * smoothstep(0.35, 0.95, length(d));
  gl_FragColor = vec4(col, c.a);
}`,
      });
      composer.addPass(grade);
      composer.addPass(new OutputPass());
      this.post = { composer, bloom, bokeh, grade, target };
      this.sizePost();
    }
    const p = this.post;
    p.bloom.strength = 0.18 + 0.55 * night;
    p.bloom.threshold = 1.6; // above the water's glints: the lit windows and a low sun's brightest light only
    p.grade.uniforms.uNight.value = night;
    p.grade.uniforms.uMist.value = mist;
    p.grade.uniforms.uDusk.value = this.sky.light.dusk;
    p.grade.uniforms.uAspect.value = this.viewW / Math.max(1, this.viewH);
    // depth of field: sharp at the view's centre, softer nearer and farther (the bokeh's aperture is per unit of depth)
    p.bokeh.enabled = this.dof > 0;
    if (this.dof > 0) {
      const bu = p.bokeh.uniforms as Record<string, THREE.IUniform>;
      // full blur at a share of the camera's distance nearer or farther (80% at the lightest setting, 25% at the most)
      bu.focus.value = this.camDist;
      bu.maxblur.value = 0.003 + this.dof * 0.011;
      bu.aperture.value = bu.maxblur.value / Math.max(0.05, this.camDist * (0.8 - 0.55 * this.dof));
    }
    p.composer.render();
  }

  private sizePost() {
    if (!this.post) return;
    this.post.composer.setPixelRatio(this.gl.getPixelRatio());
    this.post.composer.setSize(this.viewW, this.viewH);
  }

  /** Swaps the terrain between diffuse and physically based lighting (profiling and presets). */
  setTerrainPbr(pbr: boolean) {
    const m = terrainMaterial(this.uniforms, pbr);
    if (pbr) (m as THREE.MeshStandardMaterial).envMap = this.scene.environment as THREE.Texture;
    for (const c of this.terrainMesh.group.children) (c as THREE.Mesh).material = m;
    this.terrainMesh.setMaterial(m);
    this.hemi.intensity = pbr ? 0.35 : 1.1;
  }

  /** Leaves terrain layers out (lower presets, profiling): the shader is rebuilt with the new set. */
  setTerrainFlags(f: Partial<typeof TERRAIN_FLAGS>) {
    Object.assign(TERRAIN_FLAGS, f);
    for (const c of this.terrainMesh.group.children) ((c as THREE.Mesh).material as THREE.Material).needsUpdate = true;
  }

  /** Whether the view is still being refined (terrain detail being built): screenshots wait for it. */
  busy() { return this.terrainMesh.pending > 0 || this.towns.pending > 0 || !!this.libLoading || (this.village?.pending ?? 0) > 0; }
  private v2 = new THREE.Vector2();

  /** Frees this world's GPU resources (the context and canvas are kept for the next world). */
  dispose() {
    this.disposed = true;
    if (onRestored === this.onRestored) onRestored = undefined;
    this.dropAssets();
    this.terrainMesh.dispose();
    this.water.geometry.dispose();
    (this.water.material as THREE.Material).dispose();
    for (const m of new Set(this.terrainMesh.group.children.map((c) => (c as THREE.Mesh).material as THREE.Material))) m.dispose();
    this.data.dispose();
    this.elevTex.dispose();
    this.riverTex.dispose();
    for (const c of this.lakes.children) (c as THREE.Mesh).geometry.dispose();
    this.forest.dispose();
    this.towns.dispose();
    this.life.dispose();
    this.rivers.geometry.dispose();
    (this.rivers.material as THREE.Material).dispose();
    this.rainTex.dispose();
    this.sky.dispose();
    if (this.post) { this.post.composer.dispose(); this.post.target.dispose(); this.post.bloom.dispose(); this.post = null; }
    this.overlayTex.dispose();
    this.sun.shadow.map?.dispose();
    this.scene.clear();
  }
}


/** Room above and below the land for the shadow camera (tiles). */
const PEAK_MARGIN = 40;

/** A one-texel texture array: the terrain's layers before the library loads (never sampled: the layers are off). */
function emptyArray() {
  const t = new THREE.DataArrayTexture(new Uint8Array(8 * 4).fill(128), 1, 1, 8);
  t.needsUpdate = true;
  return t;
}

/** Hides the WebGL canvas (when the Canvas renderer is chosen). */
export function hideGlCanvas() { if (shared) shared.canvas.style.display = 'none'; }
