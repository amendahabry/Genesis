import type { World } from '../sim/world';
import type { Citizen, Settlement, Profession } from '../sim/types';
import { isWater } from '../sim/types';
import { TerrainPainter, S } from './terrain';
import { hasB, countB } from '../sim/economy';
import { clamp } from '../core/util';
import { Atmosphere } from './atmosphere';
import { eraOf } from '../sim/tech';
import { emblemImage } from './heraldry';

export type MapMode = 'terrain' | 'political' | 'religion' | 'fertility' | 'resources' | 'trade' | 'mood';

export const PROF_COLOR: Record<Profession, string> = {
  child: '#f4e3c3', elder: '#c9c2b6', farmer: '#e8c34a', fisher: '#55b7e8', hunter: '#b7784a', woodcutter: '#5fa34a', miner: '#a39a92',
  craftsman: '#e88a3c', merchant: '#d36ce0', scholar: '#6f8cff', soldier: '#e5484d', priest: '#ffffff', idle: '#9aa08f',
};

export function factionColor(hue: number, l = 55, a = 1) { return `hsl(${hue} 62% ${l}% / ${a})`; }

export interface Camera { x: number; y: number; zoom: number; }

export class Renderer {
  /** Which renderer this is: the Canvas 2D map, or the WebGL one built on it (gl/glRenderer.ts). */
  engine: 'classic' | 'webgl' = 'classic';
  /** The closest the camera may come, in screen pixels per tile. */
  maxZoom = 48;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  terrain: TerrainPainter;
  overlay: HTMLCanvasElement;
  octx: CanvasRenderingContext2D;
  overlayKey = '';
  cam: Camera;
  mode: MapMode = 'terrain';
  showCitizens = true;
  showLabels = true;
  /** The 2D layer over a 3D view (labels, markers, banners): off for clean photographs. The Canvas renderer draws everything there, so it ignores this. */
  drawOverlay = true;
  showRoutes = true;
  dpr = 1;
  selectedSettlement: number | null = null;
  selectedCitizen: number | null = null;
  /** The person the player lives as (Mortal Mode): marked at every zoom. */
  playerCitizen: number | null = null;
  selectedFaction: number | null = null;
  hover: { x: number; y: number } | null = null;
  brush: { x: number; y: number; r: number; icon: string } | null = null;
  lastOverlay = 0;
  atmo: Atmosphere;
  showWeather = true;
  // smooth camera: wheel zoom and fly-to animate toward these targets
  zoomTarget: { z: number; sx: number; sy: number } | null = null;
  flyTarget: { x: number; y: number; z?: number } | null = null;
  lastDraw = 0;
  /** Towns, people, carts and soldiers are drawn by a 3D renderer: the 2D layer keeps only markers, labels and signs of trouble. */
  protected objects3d = false;
  /** Seconds since the last frame. */
  protected frameDt = 0.016;
  /** Whether the simulation is running (not paused): the picture's clock runs only then. */
  running = false;

  constructor(canvas: HTMLCanvasElement, public w: World) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.terrain = new TerrainPainter(w, this.terrainPx());
    this.overlay = document.createElement('canvas');
    this.overlay.width = w.T.W * S;
    this.overlay.height = w.T.H * S;
    this.octx = this.overlay.getContext('2d')!;
    this.cam = { x: w.T.W / 2, y: w.T.H / 2, zoom: 6 };
    this.atmo = new Atmosphere(w);
  }

  /** Pixels per tile of the painted land (the WebGL renderer needs it only for the minimap). */
  protected terrainPx() { return S; }

  /** Whether the picture is still being refined; the Canvas renderer never is. */
  busy() { return false; }

  /** Frees what this renderer holds on the GPU (the WebGL renderer); nothing for the Canvas one. */
  dispose() { /* nothing to free */ }

  /** Reduce motion: the camera jumps instead of gliding. */
  instant = false;
  /** Zoom smoothly around a screen point (wheel, keys). */
  smoothZoomAt(sx: number, sy: number, factor: number) {
    if (this.instant) { this.zoomAt(sx, sy, clamp(this.cam.zoom * factor, this.minZoom(), this.maxZoom) / this.cam.zoom); this.clampCam(); return; }
    const base = this.zoomTarget?.z ?? this.cam.zoom;
    this.zoomTarget = { z: clamp(base * factor, this.minZoom(), this.maxZoom), sx, sy };
    this.flyTarget = null;
  }
  /** Glide the camera to a place. */
  flyTo(x: number, y: number, z?: number) {
    if (this.instant) { this.stopCamera(); this.cam.x = x; this.cam.y = y; if (z !== undefined) this.cam.zoom = z; this.clampCam(); return; }
    this.flyTarget = { x, y, z };
    this.zoomTarget = null;
  }
  stopCamera() { this.flyTarget = null; this.zoomTarget = null; }
  protected animateCamera(dt: number) {
    const k = 1 - Math.exp(-dt * 11);
    if (this.zoomTarget) {
      const zt = this.zoomTarget;
      const f = Math.pow(zt.z / this.cam.zoom, k);
      this.zoomAt(zt.sx, zt.sy, f);
      if (Math.abs(Math.log(zt.z / this.cam.zoom)) < 0.002) this.zoomTarget = null;
    }
    if (this.flyTarget) {
      const ft = this.flyTarget;
      const kk = 1 - Math.exp(-dt * 5);
      this.cam.x += (ft.x - this.cam.x) * kk;
      this.cam.y += (ft.y - this.cam.y) * kk;
      if (ft.z !== undefined) this.cam.zoom *= Math.pow(ft.z / this.cam.zoom, kk);
      this.clampCam();
      if (Math.hypot(ft.x - this.cam.x, ft.y - this.cam.y) < 0.02 && (ft.z === undefined || Math.abs(ft.z / this.cam.zoom - 1) < 0.01)) this.flyTarget = null;
    }
  }

  /** Set while a screenshot is rendered larger than the screen (pixels per CSS pixel). */
  protected dprOverride: number | null = null;

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = this.dprOverride ?? Math.min(2, window.devicePixelRatio || 1);
    this.labelCache?.clear();
    this.canvas.width = Math.max(1, Math.floor(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(r.height * this.dpr));
  }

  get viewW() { return this.canvas.width / this.dpr; }
  get viewH() { return this.canvas.height / this.dpr; }

  fit() {
    this.cam.x = this.w.T.W / 2;
    this.cam.y = this.w.T.H / 2;
    this.cam.zoom = Math.max(this.minZoom(), Math.min(this.viewW / this.w.T.W, this.viewH / this.w.T.H) * 1.0);
  }
  minZoom() { return Math.min(this.viewW / this.w.T.W, this.viewH / this.w.T.H) * 0.8; }
  clampCam() {
    const T = this.w.T;
    this.cam.zoom = clamp(this.cam.zoom, this.minZoom(), this.maxZoom);
    this.cam.x = clamp(this.cam.x, 0, T.W);
    this.cam.y = clamp(this.cam.y, 0, T.H);
  }

  toWorld(sx: number, sy: number) {
    return { x: this.cam.x + (sx - this.viewW / 2) / this.cam.zoom, y: this.cam.y + (sy - this.viewH / 2) / this.cam.zoom };
  }
  toScreen(x: number, y: number) {
    return { x: (x - this.cam.x) * this.cam.zoom + this.viewW / 2, y: (y - this.cam.y) * this.cam.zoom + this.viewH / 2 };
  }

  zoomAt(sx: number, sy: number, factor: number) {
    const before = this.toWorld(sx, sy);
    this.cam.zoom *= factor;
    this.clampCam();
    const after = this.toWorld(sx, sy);
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
    this.clampCam();
  }

  // ─── overlays ─────────────────────────────────────────────────────────────
  /** Repaints the map-mode overlay when it changed; true when it did. */
  private overlayImg: ImageData | null = null;
  protected refreshOverlay(force = false): boolean {
    const w = this.w;
    const key = `${this.mode}|${w.territoryVersion}|${this.selectedFaction}`;
    const now = performance.now();
    const periodic = (this.mode === 'fertility' || this.mode === 'resources' || this.mode === 'mood') && now - this.lastOverlay > 1500;
    if (!force && key === this.overlayKey && !periodic) return false;
    this.overlayKey = key;
    this.lastOverlay = now;
    const T = w.T;
    const ctx = this.octx;
    // one image kept and cleared (it is large: a big world's is tens of megabytes)
    const img = this.overlayImg ??= ctx.createImageData(T.W * S, T.H * S);
    const d = img.data;
    d.fill(0);
    const W = T.W * S;
    const fill = (i: number, r: number, g: number, b: number, a: number) => {
      const tx = i % T.W, ty = (i / T.W) | 0;
      for (let py = 0; py < S; py++) {
        let o = ((ty * S + py) * W + tx * S) * 4;
        for (let px = 0; px < S; px++, o += 4) { d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a; }
      }
    };
    const edge = (i: number, side: number, r: number, g: number, b: number, a: number, thick = 1) => {
      const tx = i % T.W, ty = (i / T.W) | 0;
      for (let k = 0; k < S; k++) for (let t = 0; t < thick; t++) {
        const [px, py] = side === 0 ? [S - 1 - t, k] : side === 1 ? [t, k] : side === 2 ? [k, S - 1 - t] : [k, t];
        const o = ((ty * S + py) * W + tx * S + px) * 4;
        d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a;
      }
    };
    const facOf = (i: number) => { const o = T.owner[i]; return o >= 0 ? w.sById.get(o)?.faction ?? -1 : -1; };
    const rgbOfHue = (h: number, l = 0.55, s = 0.62): [number, number, number] => {
      const a = s * Math.min(l, 1 - l);
      const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
      return [f(0) * 255, f(8) * 255, f(4) * 255];
    };
    const relHue = new Map(w.religions.map((r) => [r.id, r.hue]));
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let i = 0; i < T.N; i++) {
      const x = i % T.W, y = (i / T.W) | 0;
      if (this.mode === 'fertility') {
        if (!T.land(i)) continue;
        const v = clamp(T.fert[i] / 1.2, 0, 1);
        // single-hue sequential ramp (light → dark green)
        fill(i, 230 - v * 200, 240 - v * 120, 200 - v * 170, 150);
        continue;
      }
      if (this.mode === 'resources') {
        if (!T.land(i)) { if (T.fish[i] > 0.6) fill(i, 80, 170, 230, 60); continue; }
        if (T.ore[i] > 0.2) fill(i, 235, 140, 50, 70 + T.ore[i] * 120);
        else if (T.stone[i] > 0.5) fill(i, 170, 170, 175, 90);
        else if (T.wood[i] > 0.4) fill(i, 40, 120, 40, 40 + T.wood[i] * 90);
        continue;
      }
      const o = T.owner[i];
      if (o < 0) continue;
      const s = w.sById.get(o);
      if (!s) continue;
      const f = w.fById.get(s.faction);
      if (!f) continue;
      let rgb: [number, number, number];
      let alpha: number;
      if (this.mode === 'religion') {
        if (s.religion < 0) { rgb = [120, 120, 120]; alpha = 60; }
        else { rgb = rgbOfHue(relHue.get(s.religion) ?? 0, 0.6, 0.7); alpha = 130; }
      } else if (this.mode === 'mood') {
        // diverging: unhappy (red) — neutral gray — content (blue)
        const v = clamp((s.happiness - 0.55) * 4, -1, 1);
        rgb = v < 0 ? [140 + -v * 95, 140 - -v * 70, 140 - -v * 80] : [140 - v * 90, 140 + v * 20, 140 + v * 100];
        alpha = 140;
      } else {
        rgb = rgbOfHue(f.hue, 0.52);
        alpha = this.mode === 'political' ? 120 : this.mode === 'trade' ? 30 : 46;
        if (this.selectedFaction !== null && this.selectedFaction !== f.id) alpha *= 0.4;
      }
      if (T.land(i)) fill(i, rgb[0], rgb[1], rgb[2], alpha);
      // borders
      const myF = f.id;
      for (let side = 0; side < 4; side++) {
        const [dx, dy] = dirs[side];
        const nx = x + dx, ny = y + dy;
        if (!T.inb(nx, ny)) continue;
        const j = ny * T.W + nx;
        const of = facOf(j);
        if (of !== myF) {
          const bc = rgbOfHue(f.hue, 0.7, 0.75);
          edge(i, side, bc[0], bc[1], bc[2], 235, 2);
        } else if (T.owner[j] !== o && this.mode !== 'trade') {
          edge(i, side, rgb[0], rgb[1], rgb[2], 90, 1);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return true;
  }

  /** The ground in view, as a box in tile coordinates. */
  viewBounds(): { x0: number; y0: number; x1: number; y1: number } {
    const tl = this.toWorld(0, 0), br = this.toWorld(this.viewW, this.viewH);
    return { x0: tl.x, y0: tl.y, x1: br.x, y1: br.y };
  }

  // ─── frame ────────────────────────────────────────────────────────────────
  /** The largest screenshot width this renderer can make (the GPU's limit, at most 8K). */
  maxCaptureWidth() { return 7680; }

  /**
   * Renders one frame `width` pixels wide (the view as it is framed now, at a higher resolution) and returns it.
   * `overlay`: with the map's labels, markers and banners (the interface around the map is never in it).
   */
  capture(width: number, overlay = true): HTMLCanvasElement {
    const k = Math.max(0.25, Math.min(this.maxCaptureWidth(), width) / this.viewW);
    const was = this.showLabels;
    this.dprOverride = k;
    try {
      this.resize();
      if (!overlay) this.showLabels = false;
      this.draw(performance.now());
      const out = document.createElement('canvas');
      out.width = this.canvas.width; out.height = this.canvas.height;
      this.composeCapture(out.getContext('2d')!, overlay);
      return out;
    } finally {
      this.showLabels = was;
      this.dprOverride = null;
      this.resize();
    }
  }

  /** Puts the frame just drawn into a screenshot. */
  protected composeCapture(g: CanvasRenderingContext2D, _overlay: boolean) { g.drawImage(this.canvas, 0, 0); }

  draw(time: number) {
    const w = this.w;
    const ctx = this.ctx;
    const dt = this.lastDraw ? Math.min(0.1, (time - this.lastDraw) / 1000) : 0.016;
    this.lastDraw = time;
    this.frameDt = dt;
    this.animateCamera(dt);
    this.drawGround(time);
    if (this.drawOverlay || !this.objects3d) this.drawObjects(time, dt);
  }

  /** The land, the sea and the map-mode overlay. */
  protected drawGround(time: number) {
    const w = this.w, ctx = this.ctx;
    this.terrain.update();
    this.refreshOverlay();
    const z = this.cam.zoom;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#07101c';
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    const o = this.toScreen(0, 0);
    ctx.imageSmoothingEnabled = z < S;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.terrain.canvasFor(z * this.dpr), o.x, o.y, w.T.W * z, w.T.H * z);
    this.atmo.drawWater(ctx, o.x, o.y, z, this.viewW, this.viewH, time, this.dpr);
    if (this.mode === 'terrain' || this.mode === 'political') this.atmo.drawGround(ctx, o.x, o.y, z);
    if (this.mode === 'trade') { ctx.fillStyle = 'rgba(5,10,20,0.45)'; ctx.fillRect(o.x, o.y, w.T.W * z, w.T.H * z); }
    ctx.drawImage(this.overlay, o.x, o.y, w.T.W * z, w.T.H * z);
  }

  /** Clouds and rain over the map (the WebGL renderer draws its own sky). */
  protected drawSkyLayer(time: number, vb: { x0: number; y0: number; x1: number; y1: number }) {
    if (!this.showWeather || (this.mode !== 'terrain' && this.mode !== 'political')) return;
    const o = this.toScreen(0, 0);
    this.atmo.drawSky(this.ctx, o.x, o.y, this.cam.zoom, time, vb, (x, y) => this.toScreen(x, y));
  }

  /** Everything on the land: routes, people, towns, armies, the sky, labels, effects and selections. */
  protected drawObjects(time: number, dt: number) {
    const ctx = this.ctx, z = this.cam.zoom;
    const vb = this.viewBounds();
    const inView = (x: number, y: number, m = 2) => x > vb.x0 - m && x < vb.x1 + m && y > vb.y0 - m && y < vb.y1 + m;

    if (this.showRoutes || this.mode === 'trade') this.drawRoutes(inView);
    this.drawMigrations();
    const traders = this.preparedTraders ?? this.prepareCitizens(inView, dt);
    this.preparedTraders = null;
    this.drawCaravans(traders, z, time);
    if (this.showCitizens && z >= 4 && z < this.people3dFrom) this.drawCitizens(inView, z);
    this.drawSettlements(inView, z, time);
    this.drawArmies(time, z);
    this.drawSkyLayer(time, vb);
    if (this.showLabels) { this.drawRealmLabels(z); this.drawSettlementLabels(inView, z); }
    this.drawFx(time);
    this.drawSelection(time);
    if (this.brush) {
      const p = this.toScreen(this.brush.x, this.brush.y);
      ctx.strokeStyle = 'rgba(255,230,160,0.9)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(10, this.brush.r * z), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.brush.icon, p.x, p.y);
    }
  }

  /**
   * Strokes a line through `pts` (screen pixels), only where it crosses the view and a small margin. A dashed
   * line costs every one of its dashes to draw, on screen or not: a trade route seen from the street can run
   * thousands of pixels off screen. The dashes keep their places as the view moves (`offset` moves them on).
   */
  protected strokeClipped(pts: { x: number; y: number }[], dash: number[], offset = 0) {
    const ctx = this.ctx, m = 24, x0 = -m, y0 = -m, x1 = this.viewW + m, y1 = this.viewH + m;
    let along = 0, open = false, drew = false;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      // Liang–Barsky: the part of the segment inside the rectangle, as t0..t1
      let t0 = 0, t1 = 1, inside = Number.isFinite(len);
      for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]]) {
        if (!inside) break;
        if (p === 0) { if (q < 0) inside = false; continue; }
        const r = q / p;
        if (p < 0) { if (r > t1) inside = false; else if (r > t0) t0 = r; } else { if (r < t0) inside = false; else if (r < t1) t1 = r; }
      }
      if (inside) {
        if (!open || t0 > 0) {
          if (open) ctx.stroke();
          if (!drew) { ctx.setLineDash(dash); drew = true; }
          ctx.lineDashOffset = offset + along + t0 * len;
          ctx.beginPath(); ctx.moveTo(a.x + dx * t0, a.y + dy * t0); open = true;
        }
        ctx.lineTo(a.x + dx * t1, a.y + dy * t1);
        if (t1 < 1) { ctx.stroke(); open = false; }
      } else if (open) { ctx.stroke(); open = false; }
      along += Number.isFinite(len) ? len : 0;
    }
    if (open) ctx.stroke();
    if (drew) { ctx.setLineDash([]); ctx.lineDashOffset = 0; }
  }

  private drawRoutes(inView: (x: number, y: number, m?: number) => boolean) {
    const ctx = this.ctx, w = this.w;
    const strong = this.mode === 'trade';
    ctx.lineCap = 'round';
    for (const s of w.settlements) {
      for (const k in s.tradeWith) {
        const o = w.sById.get(+k);
        if (!o || o.id < s.id) continue;
        const v = s.tradeWith[k];
        if (v < (strong ? 15 : 60)) continue;
        if (!inView(s.x, s.y, 60) && !inView(o.x, o.y, 60)) continue;
        const a = this.toScreen(s.x, s.y), b = this.toScreen(o.x, o.y);
        const width = clamp(Math.log10(v) - 0.8, 0.6, 4) * (strong ? 1.6 : 0.8);
        ctx.strokeStyle = strong ? `rgba(255,205,110,${clamp(0.25 + Math.log10(v) * 0.15, 0.3, 0.95)})` : 'rgba(255,215,140,0.35)';
        ctx.lineWidth = width;
        // slight arc so parallel routes are visible (as a polyline, so only what is on screen is drawn)
        const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.08, my = (a.y + b.y) / 2 - (b.x - a.x) * 0.08;
        const n = Math.max(2, Math.min(48, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 30)));
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; pts.push({ x: u * u * a.x + 2 * u * t * mx + t * t * b.x, y: u * u * a.y + 2 * u * t * my + t * t * b.y }); }
        this.strokeClipped(pts, strong ? [] : [4, 5]);
      }
    }
  }

  private drawMigrations() {
    const ctx = this.ctx, w = this.w;
    for (const m of w.migrations) {
      const a = this.toScreen(m.x, m.y), b = this.toScreen(m.tx, m.ty);
      const f = w.fById.get(m.faction);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1.2;
      this.strokeClipped([a, b], [2, 4]);
      ctx.fillStyle = f ? factionColor(f.hue, 60) : '#ccc';
      ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.font = '14px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🐂', a.x, a.y - 8);
    }
  }

  protected onScreen: Citizen[] = [];
  /** Merchants on journeys, when a 3D renderer prepared the citizens before drawing (see GlRenderer.draw). */
  protected preparedTraders: Citizen[] | null = null;
  /** From this zoom (pixels per tile) a 3D renderer draws the people; nearer than that the 2D dots stop. */
  protected people3dFrom = Infinity;

  // ─── cached text: outlined labels are drawn once into a sprite, then blitted ──
  private labelCache = new Map<string, { c: HTMLCanvasElement; w: number; h: number; asc: number }>();
  private label(text: string, font: string, fill: string, stroke: string, lw: number, x: number, y: number, baseline: 'top' | 'middle' | 'bottom' = 'top', align: 'center' | 'left' = 'center') {
    const key = `${font}|${fill}|${stroke}|${lw}|${text}`;
    let L = this.labelCache.get(key);
    if (!L) {
      if (this.labelCache.size > 800) this.labelCache.clear();
      const d = this.dpr;
      const m = this.ctx; m.save(); m.font = font;
      const met = m.measureText(text); m.restore();
      const asc = Math.ceil(met.actualBoundingBoxAscent || parseFloat(font.match(/(\d+(?:\.\d+)?)px/)?.[1] ?? '12') * 0.8);
      const desc = Math.ceil(met.actualBoundingBoxDescent || 3);
      const w = Math.ceil(met.width + lw * 2 + 2), h = asc + desc + lw * 2 + 2;
      const c = document.createElement('canvas');
      c.width = Math.ceil(w * d); c.height = Math.ceil(h * d);
      const g = c.getContext('2d')!;
      g.scale(d, d);
      g.font = font; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
      const bx = lw + 1, by = lw + 1 + asc;
      if (lw > 0) { g.lineWidth = lw; g.strokeStyle = stroke; g.strokeText(text, bx, by); }
      g.fillStyle = fill; g.fillText(text, bx, by);
      L = { c, w, h, asc: asc + lw + 1 };
      this.labelCache.set(key, L);
    }
    const left = align === 'center' ? x - L.w / 2 : x - 1;
    const top = baseline === 'top' ? y - 1 : baseline === 'middle' ? y - L.h / 2 : y - L.h;
    this.ctx.drawImage(L.c, left, top, L.w, L.h);
  }

  // an emblem is an SVG picture: drawing one scaled makes the browser rasterize it again each time, so each is
  // drawn once into a bitmap at the size it is shown (whole device pixels) and that bitmap is reused
  private emblemSprites = new WeakMap<HTMLImageElement, { px: number; c: HTMLCanvasElement }>();
  private emblemSprite(img: HTMLImageElement, ew: number): HTMLCanvasElement | null {
    if (!img.complete || !img.naturalWidth) return null;
    const px = Math.max(1, Math.round(ew * this.dpr));
    let s = this.emblemSprites.get(img);
    if (!s || s.px !== px) {
      const c = s?.c ?? document.createElement('canvas');
      c.width = px; c.height = Math.round(px * 1.2);
      const g = c.getContext('2d')!;
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      this.emblemSprites.set(img, s = { px, c });
    }
    return s.c;
  }

  /** One pass over everyone: smooth positions of those in view, and find the merchants on the road. */
  protected prepareCitizens(inView: (x: number, y: number, m?: number) => boolean, dt: number): Citizen[] {
    const k = 1 - Math.exp(-dt * 7);
    const traders: Citizen[] = [];
    const vis = this.onScreen;
    vis.length = 0;
    for (const c of this.w.citizens) {
      if (!inView(c.x, c.y)) { c._rx = undefined; continue; }
      if (c._rx === undefined || c._ry === undefined || Math.abs(c._rx - c.x) + Math.abs(c._ry - c.y) > 4) { c._rx = c.x; c._ry = c.y; }
      else { c._rx += (c.x - c._rx) * k; c._ry += (c.y - c._ry) * k; }
      if (c.trip) traders.push(c);
      else if (c.army === undefined) vis.push(c);
    }
    return traders;
  }

  /** Citizens glide between the positions the simulation gives them. */
  private drawCitizens(inView: (x: number, y: number, m?: number) => boolean, z: number) {
    const ctx = this.ctx;
    const r = z >= 16 ? 2.4 : z >= 9 ? 1.7 : 1.1;
    if (z >= 16) {
      for (const c of this.onScreen) {
        const p = this.toScreen(c._rx!, c._ry!);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.ellipse(p.x, p.y + r * 2, r * 0.9, r * 0.35, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = c.disease ? '#9be36a' : PROF_COLOR[c.prof];
        ctx.fillRect(p.x - r * 0.6, p.y - r * 0.2, r * 1.2, r * 2.2);
        ctx.beginPath(); ctx.arc(p.x, p.y - r * 0.9, r * 0.75, 0, Math.PI * 2); ctx.fill();
      }
      return;
    }
    // far away: one path per colour instead of a style change per person
    const buckets = new Map<string, Path2D>();
    const h = r / 2;
    // level of detail: from afar a crowd is a texture; draw a stable sample (by id) of at most ~3,000
    const stride = z < 9 ? Math.max(1, Math.ceil(this.onScreen.length / 3000)) : 1;
    for (const c of this.onScreen) {
      if (stride > 1 && c.id % stride !== 0) continue;
      const col = c.disease ? '#9be36a' : PROF_COLOR[c.prof];
      let path = buckets.get(col);
      if (!path) { path = new Path2D(); buckets.set(col, path); }
      const p = this.toScreen(c._rx!, c._ry!);
      path.rect(p.x - h, p.y - h, r, r);
    }
    for (const [col, path] of buckets) { ctx.fillStyle = col; ctx.fill(path); }
    void inView;
  }

  /** Merchants on the road: carts when close, moving lights when far. */
  private drawCaravans(traders: Citizen[], z: number, time: number) {
    const ctx = this.ctx;
    const GOOD_COL: Record<string, string> = { food: '#e8c34a', wood: '#8a5a32', stone: '#b9b4aa', ore: '#c0703a', tools: '#9fb2c4', luxury: '#d36ce0' };
    for (const c of traders) {
      if (!c.trip) continue;
      const x = c._rx ?? c.x, y = c._ry ?? c.y;
      const p = this.toScreen(x, y);
      if (z >= 4 && this.objects3d) continue; // the 3D carts
      if (z < 4) {
        const pulse = 0.6 + Math.sin(time / 300 + c.id) * 0.25;
        ctx.fillStyle = `rgba(255,214,130,${pulse})`;
        ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
        continue;
      }
      const s = clamp(z * 0.22, 1.6, 4.5);
      const dest = this.w.sById.get(c.trip.phase === 'out' ? c.trip.to : c.trip.from);
      const dir = dest && dest.x < x ? -1 : 1;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(p.x - s * 1.3, p.y + s * 0.7, s * 2.8, s * 0.5);
      ctx.fillStyle = '#6b4a2b'; // cart
      ctx.fillRect(p.x - s * 1.2, p.y - s * 0.3, s * 2.4, s);
      ctx.fillStyle = c.trip.qty > 0 ? GOOD_COL[c.trip.good] ?? '#ddd' : '#5a4a3a'; // cargo
      ctx.fillRect(p.x - s, p.y - s * 0.9, s * 2, s * 0.7);
      ctx.fillStyle = '#2b2118'; // wheels
      ctx.beginPath(); ctx.arc(p.x - s * 0.7, p.y + s * 0.75, s * 0.32, 0, Math.PI * 2); ctx.arc(p.x + s * 0.7, p.y + s * 0.75, s * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#a08060'; // ox
      ctx.fillRect(p.x + dir * s * 1.4 - s * 0.45, p.y - s * 0.1, s * 0.9, s * 0.65);
    }
  }

  private drawArmies(time: number, z: number) {
    const ctx = this.ctx, w = this.w;
    for (const a of w.armies) {
      const f = w.fById.get(a.faction);
      const p = this.toScreen(a.x, a.y);
      const tgt = w.sById.get(a.target);
      const col = f ? factionColor(f.hue, 50) : '#999';
      if (tgt && a.state === 'march') {
        const t = this.toScreen(tgt.x, tgt.y);
        ctx.strokeStyle = 'rgba(229,72,77,0.7)';
        ctx.lineWidth = 1.5;
        this.strokeClipped([p, t], [6, 4], -time / 60);
      }
      // the soldiers themselves, in ranks behind the banner
      if (z >= 5 && !this.objects3d) {
        const n = Math.min(40, a.soldiers.length);
        const s = clamp(z * 0.16, 1.2, 3);
        for (let k = 0; k < n; k++) {
          const row = Math.floor(k / 6), col2 = k % 6;
          const bob = Math.sin(time / 140 + k) * 0.4;
          const sx = p.x - 8 - row * s * 2.2, sy = p.y - 6 + (col2 - 2.5) * s * 1.8 + bob;
          ctx.fillStyle = '#3a2e22'; ctx.fillRect(sx - s / 2, sy - s / 2, s, s * 1.4);
          ctx.fillStyle = col; ctx.fillRect(sx - s / 2, sy - s / 2, s, s * 0.6);
        }
      }
      // banner
      const wave = Math.sin(time / 220) * 1.5;
      ctx.fillStyle = '#2a2018';
      ctx.fillRect(p.x - 1, p.y - 22, 2, 22);
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(p.x + 1, p.y - 22); ctx.quadraticCurveTo(p.x + 9, p.y - 22 + wave, p.x + 17, p.y - 18 + wave); ctx.lineTo(p.x + 1, p.y - 13); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1; ctx.stroke();
      this.label(`⚔ ${a.soldiers.length}`, 'bold 10px Inter, system-ui, sans-serif', '#fff', 'rgba(8,12,20,0.8)', 3, p.x + 4, p.y - 6, 'middle', 'left');
    }
  }

  settlementRadiusPx(s: Settlement, z: number) {
    const base = clamp(2.5 + Math.sqrt(s._pop ?? 0) * 0.9, 3, 16) * clamp(z / 8, 0.6, 1.8);
    return z >= 4.5 ? Math.max(base, (0.55 + Math.sqrt(s._pop ?? 0) * 0.2) * z * 0.9) : base;
  }

  /** One house, in the style of its people's age. */
  private drawHouse(x: number, y: number, sz: number, era: number, hue: number, variant: number) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(x - sz * 0.45, y + sz * 0.38, sz * 1.1, sz * 0.22);
    if (era === 0) {
      // round hut with a thatched cone
      ctx.fillStyle = variant % 2 ? '#a88a5a' : '#9a7b4c';
      ctx.beginPath(); ctx.arc(x, y + sz * 0.1, sz * 0.48, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7a6038';
      ctx.beginPath(); ctx.arc(x, y + sz * 0.05, sz * 0.22, 0, Math.PI * 2); ctx.fill();
      return;
    }
    const stone = era >= 3;
    const wall = stone ? (variant % 3 === 0 ? '#cfc8ba' : '#bdb6a8') : variant % 3 === 0 ? '#e9dcc0' : '#d6c4a0';
    const roof = stone ? `hsl(${12 + (variant % 3) * 6} 55% ${36 + (variant % 2) * 6}%)` : `hsl(${hue} 30% ${30 + (variant % 2) * 6}%)`;
    const tall = stone && variant % 5 === 0 ? 1.5 : 1;
    ctx.fillStyle = wall;
    ctx.fillRect(x - sz / 2, y - (sz / 3) * tall, sz, sz * 0.75 * tall);
    ctx.fillStyle = roof;
    ctx.beginPath(); ctx.moveTo(x - sz * 0.62, y - (sz / 3) * tall); ctx.lineTo(x, y - sz * 0.95 * tall); ctx.lineTo(x + sz * 0.62, y - (sz / 3) * tall); ctx.fill();
    if (sz > 5) { ctx.fillStyle = 'rgba(40,30,20,0.55)'; ctx.fillRect(x - sz * 0.1, y + sz * 0.1, sz * 0.2, sz * 0.32); }
  }

  private drawSettlements(inView: (x: number, y: number, m?: number) => boolean, z: number, time: number) {
    const ctx = this.ctx, w = this.w, T = w.T;
    const sorted = w.settlements.slice().sort((a, b) => (a._pop ?? 0) - (b._pop ?? 0));
    for (const s of sorted) {
      if (!inView(s.x, s.y, 4)) continue;
      const f = w.fById.get(s.faction);
      if (!f) continue;
      const p = this.toScreen(s.x, s.y);
      const pop = s._pop ?? 0;
      const R = this.settlementRadiusPx(s, z);
      const isCap = f.capital === s.id;
      const dim = this.selectedFaction !== null && this.selectedFaction !== f.id;
      const era = eraOf(f.techs);
      ctx.globalAlpha = dim ? 0.45 : 1;
      if (z >= 4.5) {
        // a town: houses spiral out from the square, more with every family; none on water
        // sized in world units, so a town keeps its true extent as the camera comes down
        const n = Math.min(z >= 10 ? 90 : 34, 3 + Math.floor(pop / (z >= 10 ? 2 : 5)) + s.buildings.length);
        const sz = clamp(z * 0.3, 2, 14);
        const spread = Math.max(R * 1.1, (0.55 + Math.sqrt(pop) * 0.2) * z);
        if (hasB(s, 'walls') && !this.objects3d) {
          const wr = spread * 1.2 + sz;
          ctx.strokeStyle = era >= 3 ? '#cfc6b4' : '#8a6a44';
          ctx.lineWidth = (countB(s, 'walls') > 1 ? 3 : 2) * clamp(z / 10, 0.6, 1.6);
          ctx.beginPath(); ctx.arc(p.x, p.y, wr, 0, Math.PI * 2); ctx.stroke();
          if (z >= 10) for (let t = 0; t < 6; t++) { // towers
            const a = t * Math.PI / 3 + s.id;
            ctx.fillStyle = era >= 3 ? '#bdb4a2' : '#6e5436';
            ctx.fillRect(p.x + Math.cos(a) * wr - sz * 0.35, p.y + Math.sin(a) * wr - sz * 0.5, sz * 0.7, sz * 0.9);
          }
        }
        for (let k = 0; k < (this.objects3d ? 0 : n); k++) {
          const ang = k * 2.39996 + s.id, rr = Math.sqrt((k + 1) / (n + 1)) * spread;
          const hx = s.x + (Math.cos(ang) * rr) / z, hy = s.y + (Math.sin(ang) * rr) / z;
          const ti = T.idx(Math.floor(hx), Math.floor(hy));
          if (ti >= 0 && ti < T.N && isWater(T.biome[ti])) continue;
          const q = this.toScreen(hx, hy);
          this.drawHouse(q.x, q.y, sz, era, f.hue, k + s.id);
        }
        // landmarks at the heart of town
        if (z >= 8 && !this.objects3d) {
          const L = sz * 1.6;
          if (isCap) { // keep or palace, flying the realm's colours
            ctx.fillStyle = era >= 3 ? '#d8d0c0' : '#9c8460';
            ctx.fillRect(p.x - L * 0.7, p.y - L * 1.1, L * 1.4, L * 1.1);
            ctx.fillRect(p.x - L * 0.85, p.y - L * 1.45, L * 0.35, L * 0.5); ctx.fillRect(p.x + L * 0.5, p.y - L * 1.45, L * 0.35, L * 0.5);
            ctx.fillStyle = '#2a2018'; ctx.fillRect(p.x - 0.5, p.y - L * 2.1, 1, L);
            ctx.fillStyle = factionColor(f.hue, 50);
            ctx.beginPath(); ctx.moveTo(p.x, p.y - L * 2.1); ctx.lineTo(p.x + L * 0.7, p.y - L * 1.95 + Math.sin(time / 260) * 1.2); ctx.lineTo(p.x, p.y - L * 1.75); ctx.fill();
          } else if (hasB(s, 'temple')) {
            ctx.fillStyle = '#f3e9c8'; ctx.fillRect(p.x - L * 0.5, p.y - L * 0.8, L, L * 0.8);
            ctx.fillStyle = '#c9a24a'; ctx.beginPath(); ctx.moveTo(p.x - L * 0.6, p.y - L * 0.8); ctx.lineTo(p.x, p.y - L * 1.3); ctx.lineTo(p.x + L * 0.6, p.y - L * 0.8); ctx.fill();
          }
          if (hasB(s, 'granary')) { const gx = p.x + spread * 0.55, gy = p.y + spread * 0.2; ctx.fillStyle = '#c9a870'; ctx.fillRect(gx - L * 0.3, gy - L * 0.6, L * 0.6, L * 0.6); ctx.fillStyle = '#8a6a3a'; ctx.beginPath(); ctx.arc(gx, gy - L * 0.6, L * 0.3, Math.PI, 0); ctx.fill(); }
          if (hasB(s, 'market')) { const mx = p.x - spread * 0.5, my = p.y + spread * 0.35; for (let t = 0; t < 3; t++) { ctx.fillStyle = ['#d36c5a', '#e8c34a', '#5aa0d3'][t]; ctx.fillRect(mx + (t - 1) * L * 0.45 - L * 0.2, my - L * 0.35, L * 0.4, L * 0.22); } }
          if (hasB(s, 'library')) { const lx = p.x + spread * 0.1, ly = p.y - spread * 0.55; ctx.fillStyle = '#e6e0d0'; ctx.fillRect(lx - L * 0.4, ly - L * 0.4, L * 0.8, L * 0.4); ctx.fillStyle = '#7a8fb0'; ctx.beginPath(); ctx.arc(lx, ly - L * 0.4, L * 0.35, Math.PI, 0); ctx.fill(); }
          // smoke from workshops and hearths: the town is alive
          if (z >= 12 && (hasB(s, 'workshop') || pop > 20)) {
            for (let t = 0; t < 3; t++) {
              const ph = ((time / 2600 + t / 3 + s.id * 0.13) % 1);
              ctx.fillStyle = `rgba(210,210,210,${0.35 * (1 - ph)})`;
              ctx.beginPath(); ctx.arc(p.x + spread * 0.3 + ph * 6, p.y - spread * 0.3 - ph * 18, 1.5 + ph * 4, 0, Math.PI * 2); ctx.fill();
            }
          }
        }
        // trouble shows on the town itself
        if (s.plagues.length) {
          for (let t = 0; t < 8; t++) {
            const a = time / 1800 + t * 0.785, rr = spread * (0.5 + 0.5 * Math.sin(time / 900 + t));
            ctx.fillStyle = 'rgba(150,230,100,0.35)';
            ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr * 0.6, 2 + z * 0.12, 0, Math.PI * 2); ctx.fill();
          }
        }
        if (s.unrest > 0.45) {
          ctx.fillStyle = `rgba(255,120,60,${0.25 + 0.2 * Math.sin(time / 200)})`;
          ctx.beginPath(); ctx.arc(p.x - spread * 0.3, p.y - spread * 0.2, 2 + z * 0.15, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        ctx.fillStyle = factionColor(f.hue, 52);
        ctx.strokeStyle = 'rgba(255,250,240,0.95)';
        ctx.lineWidth = isCap ? 2 : 1.4;
        ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (s.plagues.length) { ctx.strokeStyle = '#9be36a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, R + 3, 0, Math.PI * 2); ctx.stroke(); }
      }
      if (s.famine > 0.3) { // hunger: a pale, broken ring
        ctx.strokeStyle = 'rgba(230,180,90,0.7)'; ctx.setLineDash([2, 3]); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(p.x, p.y, R + 5, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.globalAlpha = 1;
    }
  }

  private drawSettlementLabels(inView: (x: number, y: number, m?: number) => boolean, z: number) {
    const ctx = this.ctx, w = this.w;
    if (z >= 5) for (const r of w.ruins) {
      if (!inView(r.x, r.y) || z < 10) continue;
      const p = this.toScreen(r.x, r.y);
      ctx.font = 'italic 10px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(220,210,190,0.7)';
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(`ruins of ${r.name}`, p.x, p.y + 10);
    }
    for (const s of w.settlements) {
      if (!inView(s.x, s.y, 4)) continue;
      const f = w.fById.get(s.faction);
      if (!f) continue;
      const pop = s._pop ?? 0;
      const isCap = f.capital === s.id;
      if (!(z >= 4.5 || pop >= 40 || isCap)) continue;
      const p = this.toScreen(s.x, s.y);
      const R = this.settlementRadiusPx(s, z);
      const dim = this.selectedFaction !== null && this.selectedFaction !== f.id;
      ctx.globalAlpha = dim ? 0.5 : 1;
      if (isCap && z < 8) {
        // the realm's arms over its capital
        const img = emblemImage(w, f);
        const ew = clamp(z * 2.6, 13, 22);
        const spr = this.emblemSprite(img, ew);
        if (spr) ctx.drawImage(spr, p.x - ew / 2, p.y - R - 2 - ew * 1.2, ew, ew * 1.2);
      }
      const fs = Math.round(clamp(9 + Math.sqrt(pop) * 0.35 + (z >= 10 ? 2 : 0), 10, 16));
      const ly = p.y + R + (z >= 4.5 ? R * 0.9 + 4 : 3);
      this.label(s.name, `600 ${fs}px Cinzel, Georgia, serif`, '#fbf3e0', 'rgba(8,12,20,0.85)', 3, p.x, ly);
      if (z >= 6) {
        const sub = `${pop}${s.famine > 0.3 ? ' · famine' : ''}${s.plagues.length ? ' · plague' : ''}${s.unrest > 0.45 ? ' · unrest' : ''}`;
        this.label(sub, '500 9.5px Inter, system-ui, sans-serif', s.famine > 0.3 || s.plagues.length || s.unrest > 0.45 ? '#ffb0a0' : 'rgba(235,225,205,0.85)', 'rgba(8,12,20,0.85)', 3, p.x, ly + fs + 2);
      }
      ctx.globalAlpha = 1;
    }
  }

  /** Realm names painted across their lands when seen from afar. */
  private drawRealmLabels(z: number) {
    const fade = clamp((7 - z) / 3, 0, 1);
    if (fade <= 0.02) return;
    const ctx = this.ctx, w = this.w;
    for (const f of w.factions) {
      if (f.dead || !f._settlements?.length) continue;
      let sx = 0, sy = 0, sw = 0, minX = Infinity, maxX = -Infinity;
      for (const s of f._settlements) { const k = 1 + (s._pop ?? 0); sx += s.x * k; sy += s.y * k; sw += k; minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x); }
      const p = this.toScreen(sx / sw, sy / sw);
      const span = (maxX - minX + 12) * z;
      // sizes snap to whole pixels so the cached label is reused while zooming
      const size = Math.round(clamp(span / Math.max(6, f.name.length) * 1.1, 11, 30) * (f.id === this.selectedFaction ? 1.15 : 1));
      const text = f.name.toUpperCase().split('').join(String.fromCharCode(8202));
      ctx.globalAlpha = fade * (this.selectedFaction !== null && this.selectedFaction !== f.id ? 0.35 : 0.85);
      this.label(text, `700 ${size}px Cinzel, Georgia, serif`, factionColor(f.hue, 82), 'rgba(8,12,20,0.55)', 4, p.x, p.y - size * 1.2, 'middle');
      ctx.globalAlpha = 1;
    }
  }

  private drawFx(time: number) {
    const ctx = this.ctx, w = this.w;
    const z = this.cam.zoom;
    w.fx = w.fx.filter((f) => time - f.t < 2600);
    for (const f of w.fx) {
      // effects are stamped during the frame, after its rAF timestamp: clamp so ages are never negative
      const k = Math.min(1, Math.max(0, (time - f.t) / 2600));
      const p = this.toScreen(f.x, f.y);
      const R = (f.r ?? 3) * z;
      ctx.globalAlpha = 1 - k;
      switch (f.kind) {
        case 'battle':
          ctx.strokeStyle = '#ff5b4d'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(p.x, p.y, 8 + k * 40, 0, Math.PI * 2); ctx.stroke();
          ctx.font = '20px system-ui'; ctx.textAlign = 'center'; ctx.fillText('⚔️', p.x, p.y - 14 - k * 10);
          break;
        case 'meteor':
          ctx.fillStyle = `rgba(255,${180 - k * 150},60,${0.8 - k * 0.8})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, R * (0.5 + k * 1.5), 0, Math.PI * 2); ctx.fill();
          break;
        case 'fire':
          ctx.fillStyle = 'rgba(255,120,40,0.5)';
          ctx.beginPath(); ctx.arc(p.x, p.y, R * (0.6 + k), 0, Math.PI * 2); ctx.fill();
          break;
        case 'quake':
          ctx.strokeStyle = '#d9b38c'; ctx.lineWidth = 2;
          for (let q = 0; q < 3; q++) { ctx.beginPath(); ctx.arc(p.x + Math.sin(time / 30 + q) * 3, p.y, R * ((k + q * 0.3) % 1), 0, Math.PI * 2); ctx.stroke(); }
          break;
        case 'plague':
          ctx.strokeStyle = '#9be36a'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(p.x, p.y, 6 + k * 30, 0, Math.PI * 2); ctx.stroke();
          break;
        case 'bless': case 'rain':
          ctx.strokeStyle = f.kind === 'rain' ? '#6cc3ff' : '#ffe38a'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(p.x, p.y, R * (0.3 + k), 0, Math.PI * 2); ctx.stroke();
          break;
        case 'drought': case 'flood':
          ctx.fillStyle = f.kind === 'flood' ? 'rgba(80,150,255,0.35)' : 'rgba(255,190,80,0.3)';
          ctx.beginPath(); ctx.arc(p.x, p.y, R * (0.5 + k * 0.5), 0, Math.PI * 2); ctx.fill();
          break;
        case 'found': case 'revolt':
          ctx.strokeStyle = f.kind === 'revolt' ? '#ff8a3d' : '#fff2c2'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(p.x, p.y, 4 + k * 26, 0, Math.PI * 2); ctx.stroke();
          break;
      }
      ctx.globalAlpha = 1;
    }
  }

  private drawSelection(time: number) {
    const ctx = this.ctx, w = this.w;
    const pulse = 0.5 + 0.5 * Math.sin(time / 250);
    if (this.selectedSettlement !== null) {
      const s = w.sById.get(this.selectedSettlement);
      if (s) {
        const p = this.toScreen(s.x, s.y);
        ctx.strokeStyle = `rgba(255,224,140,${0.6 + pulse * 0.4})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, this.settlementRadiusPx(s, this.cam.zoom) + 6 + pulse * 3, 0, Math.PI * 2); ctx.stroke();
        // trade partners
        for (const k in s.tradeWith) {
          const o = w.sById.get(+k);
          if (!o) continue;
          const q = this.toScreen(o.x, o.y);
          ctx.strokeStyle = 'rgba(255,224,140,0.5)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
        }
      }
    }
    if (this.playerCitizen !== null) {
      const c = w.cById.get(this.playerCitizen);
      if (c) {
        const p = this.toScreen(c._rx ?? c.x, c._ry ?? c.y);
        const bob = Math.sin(time / 300) * 2;
        const y = p.y - 13 + bob;
        // a golden marker above the head, and a soft halo at the feet
        ctx.fillStyle = 'rgba(255,214,110,0.22)';
        ctx.beginPath(); ctx.ellipse(p.x, p.y + 1, 9, 4.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffd66e'; ctx.strokeStyle = 'rgba(30,20,0,0.85)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(p.x, y + 6); ctx.lineTo(p.x - 5, y - 1); ctx.lineTo(p.x, y - 7); ctx.lineTo(p.x + 5, y - 1); ctx.closePath();
        ctx.stroke(); ctx.fill();
        if (this.cam.zoom >= 5) this.label(`${c.name}`, '600 11px Inter, system-ui, sans-serif', '#ffe8a8', 'rgba(10,8,0,0.85)', 3, p.x, y - 10, 'bottom', 'center');
      }
    }
    if (this.selectedCitizen !== null) {
      const c = w.cById.get(this.selectedCitizen);
      if (c) {
        const p = this.toScreen(c.x, c.y);
        ctx.strokeStyle = `rgba(255,255,255,${0.7 + pulse * 0.3})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, 7 + pulse * 2, 0, Math.PI * 2); ctx.stroke();
        if (Math.hypot(c.tx - c.x, c.ty - c.y) > 0.5) {
          const t = this.toScreen(c.tx, c.ty);
          ctx.strokeStyle = 'rgba(255,255,255,0.5)';
          this.strokeClipped([p, t], [3, 3]);
        }
        // relationships: friends (blue), rivals (red)
        for (const [k, v] of c.rel) {
          const o = w.cById.get(k);
          if (!o || Math.abs(v) < 40) continue;
          const q = this.toScreen(o.x, o.y);
          ctx.strokeStyle = v > 0 ? 'rgba(120,190,255,0.55)' : 'rgba(255,100,100,0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
        }
      }
    }
  }

  // ─── picking ──────────────────────────────────────────────────────────────
  pick(sx: number, sy: number): { citizen?: Citizen; settlement?: Settlement } {
    const w = this.w;
    const z = this.cam.zoom;
    if (this.showCitizens && z >= 7) {
      let best: Citizen | undefined, bd = 8;
      for (const c of w.citizens) {
        const p = this.toScreen(c.x, c.y);
        const d = Math.hypot(p.x - sx, p.y - sy);
        if (d < bd) { bd = d; best = c; }
      }
      // prefer settlement if clicking its centre
      if (best) {
        for (const s of w.settlements) {
          const p = this.toScreen(s.x, s.y);
          if (Math.hypot(p.x - sx, p.y - sy) < Math.min(6, bd)) return { settlement: s };
        }
        return { citizen: best };
      }
    }
    let bestS: Settlement | undefined, bd = Infinity;
    for (const s of w.settlements) {
      const p = this.toScreen(s.x, s.y);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < Math.max(14, this.settlementRadiusPx(s, z) + 6) && d < bd) { bd = d; bestS = s; }
    }
    if (bestS) return { settlement: bestS };
    // clicking inside a territory selects its settlement
    const wp = this.toWorld(sx, sy);
    const T = w.T;
    const tx = Math.floor(wp.x), ty = Math.floor(wp.y);
    if (T.inb(tx, ty)) {
      const o = T.owner[T.idx(tx, ty)];
      if (o >= 0 && !isWater(T.biome[T.idx(tx, ty)])) return { settlement: w.sById.get(o) };
    }
    return {};
  }

  // ─── minimap ──────────────────────────────────────────────────────────────
  drawMinimap(mc: HTMLCanvasElement) {
    const ctx = mc.getContext('2d')!;
    const T = this.w.T;
    const sc = Math.min(mc.width / T.W, mc.height / T.H);
    ctx.clearRect(0, 0, mc.width, mc.height);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.terrain.canvasFor(sc), 0, 0, T.W * sc, T.H * sc);
    ctx.globalAlpha = 0.9;
    ctx.drawImage(this.overlay, 0, 0, T.W * sc, T.H * sc);
    ctx.globalAlpha = 1;
    for (const s of this.w.settlements) {
      const f = this.w.fById.get(s.faction);
      ctx.fillStyle = f ? factionColor(f.hue, 60) : '#fff';
      ctx.fillRect(s.x * sc - 1.5, s.y * sc - 1.5, 3, 3);
    }
    const tl = this.toWorld(0, 0), br = this.toWorld(this.viewW, this.viewH);
    ctx.strokeStyle = '#ffe9a8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tl.x * sc, tl.y * sc, (br.x - tl.x) * sc, (br.y - tl.y) * sc);
  }
}
