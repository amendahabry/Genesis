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
import { DAYS_PER_YEAR } from '../../sim/types';
import { Elevation } from './elevation';
import { TerrainMesh } from './terrainMesh';
import { terrainMaterial, waterMaterial, riverMaterial, TERRAIN_FLAGS } from './shaders';
import { riverGeometry } from './rivers';
import { Forest } from './trees';
import { Towns } from './towns';
import { Life } from './life';
import { makeDetailTexture, WorldData, BIOME_PALETTE, CANOPY } from './textures';
import { loadGfx, type Gfx } from './quality';

const FOV = 30;
/** The steepest the camera leans, at street level (degrees from straight down). */
const TILT_MAX = 52;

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
  const pmrem = new THREE.PMREMGenerator(gl);
  const env = pmrem.fromScene(sky, 0).texture;
  pmrem.dispose();
  shared = { gl, canvas, detail, env, antialias: g.antialias };
  return shared;
}

const smoothstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class GlRenderer extends Renderer {
  override engine = 'webgl' as const;
  override maxZoom = 220;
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
  private riverTex: THREE.DataTexture;
  uniforms: Record<string, THREE.IUniform>;
  private elevTex: THREE.DataTexture;
  /** The ground's elevation on a grid of 2 samples per tile, for fast lookups (labels, picking, people). */
  private elevGrid: Float32Array;
  private rainTex: THREE.DataTexture;
  private rainBytes: Uint8Array;
  private overlayTex: THREE.CanvasTexture;
  private groundY = 0;
  private dataAt = 0;
  private elevVersion = -1;
  private ray = new THREE.Raycaster();
  private v = new THREE.Vector3();
  /** Frame statistics for the benchmarks: the render call's CPU time, draw calls, triangles, and the render scale in use. */
  stats = { gpuMs: 0, calls: 0, triangles: 0, scale: 1 };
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
    this.objects3d = true;
    this.people3dFrom = 12;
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
    this.camera.up.set(0, 0, -1); // north is up the screen
    this.elevVersion = w.terrainVersion;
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

  /** The simulation's rain at a point (about 1 is ordinary weather, above 1.3 a storm). */
  private rainAt(x: number, y: number) {
    const cs = this.atmo.cloudScale, cw = this.atmo.clouds.width, ch = this.atmo.clouds.height;
    const i = Math.max(0, Math.min(cw - 1, Math.floor(x / cs))), j = Math.max(0, Math.min(ch - 1, Math.floor(y / cs)));
    return this.atmo.rainGrid[j * cw + i] ?? 0;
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

  override resize() {
    super.resize();
    this.applyScale();
    this.gl.setSize(this.viewW, this.viewH, false);
    this.camera.aspect = this.viewW / Math.max(1, this.viewH);
    this.updateCamera();
  }

  private applyScale() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.gfx.maxDpr) * this.gfx.renderScale * this.dyn.k;
    this.stats.scale = this.gfx.renderScale * this.dyn.k;
    this.gl.setPixelRatio(dpr);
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
    this.forest.budget = g.trees;
    if (this.sun.shadow.mapSize.x !== g.shadowSize) {
      this.sun.shadow.mapSize.set(g.shadowSize, g.shadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.terrainMesh.maxLod = g.terrainLod;
    const det = this.uniforms.uDetail.value as THREE.Texture;
    const an = Math.min(g.anisotropy, this.gl.capabilities.getMaxAnisotropy());
    if (det.anisotropy !== an) { det.anisotropy = an; det.needsUpdate = true; }
    if ((this.terrainMesh.group.children[0] as THREE.Mesh | undefined)?.material instanceof THREE.MeshStandardMaterial !== g.pbrTerrain) this.setTerrainPbr(g.pbrTerrain);
  }

  /** How far the camera leans from straight down, for the current zoom (0 over the whole world). */
  tiltFor(zoom: number) {
    const fit = Math.min(this.viewW / this.w.T.W, this.viewH / this.w.T.H);
    const k = zoom / Math.max(0.01, fit);
    return (TILT_MAX * Math.PI / 180) * smoothstep(Math.log(1.4), Math.log(9), Math.log(Math.max(k, 1e-3)));
  }

  /** Places the 3D camera from the logical one: a ground point, a scale, and the tilt that goes with it. */
  updateCamera() {
    const z = this.cam.zoom;
    const tilt = this.tiltFor(z);
    const dist = this.viewH / (2 * z * Math.tan((FOV * Math.PI) / 360));
    const gy = this.surfaceAt(this.cam.x, this.cam.y) * smoothstep(0.1, 0.6, tilt);
    this.groundY += (gy - this.groundY) * 0.2;
    const t = new THREE.Vector3(this.cam.x, this.groundY, this.cam.y);
    this.camera.position.set(t.x, t.y + dist * Math.cos(tilt), t.z + dist * Math.sin(tilt));
    this.camera.near = Math.max(0.05, dist * 0.05);
    this.camera.far = dist * 8 + 200;
    this.camera.lookAt(t);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const fog = this.scene.fog as THREE.Fog;
    // atmospheric perspective: the distance fades only where the tilted view reaches far
    fog.near = dist * 1.25;
    fog.far = dist * 4.2;
    return { tilt, dist };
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

  override viewBounds() {
    const c = [this.toWorld(0, 0), this.toWorld(this.viewW, 0), this.toWorld(0, this.viewH), this.toWorld(this.viewW, this.viewH)];
    return { x0: Math.min(...c.map((p) => p.x)), y0: Math.min(...c.map((p) => p.y)), x1: Math.max(...c.map((p) => p.x)), y1: Math.max(...c.map((p) => p.y)) };
  }

  /** The season, as weights the shaders blend (as the Canvas renderer's season tint does). */
  private season() {
    const day = this.w.tick % DAYS_PER_YEAR;
    const ph = (centre: number, width: number) => { let d = Math.abs(day - centre); d = Math.min(d, DAYS_PER_YEAR - d); return Math.max(0, 1 - d / width); };
    return new THREE.Vector4(ph(15, 20), ph(45, 22), ph(75, 22), ph(105, 32));
  }

  /** Points the sun and fits its shadow to the ground in view. */
  private placeSun(vb: { x0: number; y0: number; x1: number; y1: number }) {
    const T = this.w.T;
    const x0 = Math.max(-8, vb.x0), x1 = Math.min(T.W + 8, vb.x1), y0 = Math.max(-8, vb.y0), y1 = Math.min(T.H + 8, vb.y1);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const half = Math.max(8, Math.max(x1 - x0, y1 - y0) / 2 * 1.1 + 2);
    const L = SUN_DIR;
    const R = half * 2 + 30;
    this.sun.position.set(cx + L.x * R, L.y * R, cy + L.z * R);
    this.sun.target.position.set(cx, 0, cy);
    this.sun.target.updateMatrixWorld();
    const sc = this.sun.shadow.camera;
    sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
    sc.near = 1; sc.far = R * 2 + PEAK_MARGIN;
    sc.updateProjectionMatrix();
  }

  /** The land, the sea and the map's colours, drawn on the GPU. */
  protected override drawGround(time: number) {
    const w = this.w;
    this.adaptScale(time);
    this.terrain.update(); // the Canvas terrain still draws the minimap
    if (w.terrainVersion !== this.elevVersion) {
      this.elevVersion = w.terrainVersion;
      this.el.refresh();
      this.fillElevation();
      this.fillRivers();
      this.forest.rebuild();
      this.towns.rebuild();
      this.terrainMesh.rebuild();
    }
    if (this.refreshOverlay()) this.overlayTex.needsUpdate = true;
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
    u.uLineW.value = Math.max(1.5, Math.min(3, this.cam.zoom / fit * 0.6 + 1.2)) * Math.min(2, this.dpr);
    this.updateCamera();
    const vb = this.viewBounds();
    if (this.sun.castShadow) this.placeSun(vb);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    const halfH = Math.tan((FOV * Math.PI) / 360);
    this.terrainMesh.update((p) => this.viewH / (2 * Math.max(0.01, p.distanceTo(this.camera.position)) * halfH), frustum);
    // trees: near enough to show, and swaying in the wind of the weather where the view is
    (u.uCamPos.value as THREE.Vector3).copy(this.camera.position);
    u.uPxK.value = this.viewH / (2 * halfH);
    u.uTrees.value = this.gfx.trees > 0 ? 1 : 0;
    this.forest.group.visible = this.gfx.trees > 0;
    if (this.gfx.trees > 0) {
      const rain = this.rainAt(this.cam.x, this.cam.y);
      const wind = this.forest.uniforms.uWind.value as THREE.Vector3;
      wind.z = 0.3 + 1.1 * smoothstep(0.9, 1.6, rain); // a breeze, a gale in a storm
      this.forest.update(time, this.camera.position, frustum, u.uPxK.value, (u.uGrow.value as THREE.Vector2).x, w.terrainVersion);
    }
    this.towns.update(time, this.cam);
    // everyone where the simulation puts them (positions smoothed once a frame, shared with the 2D layer)
    {
      const m = 2, vb2 = vb;
      const inView = (x: number, y: number, mm = m) => x > vb2.x0 - mm && x < vb2.x1 + mm && y > vb2.y0 - mm && y < vb2.y1 + mm;
      this.preparedTraders = this.prepareCitizens(inView, this.frameDt);
      this.life.update(this.onScreen, this.preparedTraders, this.showCitizens && this.cam.zoom >= this.people3dFrom, this.towns.emitters, this.towns.emittersVersion, vb);
    }
    const t0 = performance.now();
    this.gl.render(this.scene, this.camera);
    this.stats.gpuMs = performance.now() - t0;
    this.stats.calls = this.gl.info.render.calls;
    this.stats.triangles = this.gl.info.render.triangles;
    // the 2D layer above is cleared, not painted: the GPU's picture shows through
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.viewW, this.viewH);
  }

  /** The WebGL renderer draws weather itself (a later milestone); the Canvas clouds are flat and would float wrongly. */
  protected override drawSkyLayer() { /* none yet */ }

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
  busy() { return this.terrainMesh.pending > 0 || this.towns.pending > 0; }

  /** Frees this world's GPU resources (the context and canvas are kept for the next world). */
  dispose() {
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
    this.overlayTex.dispose();
    this.sun.shadow.map?.dispose();
    this.scene.clear();
  }
}

/** Where the sun stands: in the north-west, about 32° above the horizon, so the relief casts long shadows. */
const SUN_DIR = new THREE.Vector3(-0.62, 0.62, -0.48).normalize();

/** Room above and below the land for the shadow camera (tiles). */
const PEAK_MARGIN = 40;

/** Hides the WebGL canvas (when the Canvas renderer is chosen). */
export function hideGlCanvas() { if (shared) shared.canvas.style.display = 'none'; }
