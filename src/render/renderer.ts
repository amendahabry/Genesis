import type { World } from '../sim/world';
import type { Citizen, Settlement, Profession } from '../sim/types';
import { isWater } from '../sim/types';
import { TerrainPainter, S } from './terrain';
import { hasB, countB } from '../sim/economy';
import { clamp } from '../core/util';

export type MapMode = 'terrain' | 'political' | 'religion' | 'fertility' | 'resources' | 'trade' | 'mood';

export const PROF_COLOR: Record<Profession, string> = {
  child: '#f4e3c3', elder: '#c9c2b6', farmer: '#e8c34a', fisher: '#55b7e8', hunter: '#b7784a', woodcutter: '#5fa34a', miner: '#a39a92',
  craftsman: '#e88a3c', merchant: '#d36ce0', scholar: '#6f8cff', soldier: '#e5484d', priest: '#ffffff', idle: '#9aa08f',
};

export function factionColor(hue: number, l = 55, a = 1) { return `hsl(${hue} 62% ${l}% / ${a})`; }

export interface Camera { x: number; y: number; zoom: number; }

export class Renderer {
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
  showRoutes = true;
  dpr = 1;
  selectedSettlement: number | null = null;
  selectedCitizen: number | null = null;
  selectedFaction: number | null = null;
  hover: { x: number; y: number } | null = null;
  brush: { x: number; y: number; r: number; icon: string } | null = null;
  lastOverlay = 0;

  constructor(canvas: HTMLCanvasElement, public w: World) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.terrain = new TerrainPainter(w);
    this.overlay = document.createElement('canvas');
    this.overlay.width = w.T.W * S;
    this.overlay.height = w.T.H * S;
    this.octx = this.overlay.getContext('2d')!;
    this.cam = { x: w.T.W / 2, y: w.T.H / 2, zoom: 6 };
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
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
    this.cam.zoom = clamp(this.cam.zoom, this.minZoom(), 48);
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
  private refreshOverlay(force = false) {
    const w = this.w;
    const key = `${this.mode}|${w.territoryVersion}|${this.selectedFaction}`;
    const now = performance.now();
    const periodic = (this.mode === 'fertility' || this.mode === 'resources' || this.mode === 'mood') && now - this.lastOverlay > 1500;
    if (!force && key === this.overlayKey && !periodic) return;
    this.overlayKey = key;
    this.lastOverlay = now;
    const T = w.T;
    const ctx = this.octx;
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    const img = ctx.createImageData(T.W * S, T.H * S);
    const d = img.data;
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
  }

  // ─── frame ────────────────────────────────────────────────────────────────
  draw(time: number) {
    const w = this.w;
    const ctx = this.ctx;
    this.terrain.update();
    this.refreshOverlay();
    const z = this.cam.zoom;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#07101c';
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    const o = this.toScreen(0, 0);
    ctx.imageSmoothingEnabled = z < S;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.terrain.canvas, o.x, o.y, w.T.W * z, w.T.H * z);
    if (this.mode === 'trade') { ctx.fillStyle = 'rgba(5,10,20,0.45)'; ctx.fillRect(o.x, o.y, w.T.W * z, w.T.H * z); }
    ctx.drawImage(this.overlay, o.x, o.y, w.T.W * z, w.T.H * z);
    // view bounds in world coords
    const tl = this.toWorld(0, 0), br = this.toWorld(this.viewW, this.viewH);
    const inView = (x: number, y: number, m = 2) => x > tl.x - m && x < br.x + m && y > tl.y - m && y < br.y + m;

    if (this.showRoutes || this.mode === 'trade') this.drawRoutes(inView);
    this.drawMigrations();
    if (this.showCitizens && z >= 4) this.drawCitizens(inView, z);
    this.drawArmies(time);
    this.drawSettlements(inView, z);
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
        ctx.setLineDash(strong ? [] : [4, 5]);
        ctx.beginPath();
        // slight arc so parallel routes are visible
        const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.08, my = (a.y + b.y) / 2 - (b.x - a.x) * 0.08;
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx, my, b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }

  private drawMigrations() {
    const ctx = this.ctx, w = this.w;
    for (const m of w.migrations) {
      const a = this.toScreen(m.x, m.y), b = this.toScreen(m.tx, m.ty);
      const f = w.fById.get(m.faction);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = f ? factionColor(f.hue, 60) : '#ccc';
      ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.font = '14px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🐂', a.x, a.y - 8);
    }
  }

  private drawCitizens(inView: (x: number, y: number, m?: number) => boolean, z: number) {
    const ctx = this.ctx;
    const r = z >= 16 ? 2.4 : z >= 9 ? 1.7 : 1.1;
    const detailed = z >= 16;
    for (const c of this.w.citizens) {
      if (!inView(c.x, c.y)) continue;
      const p = this.toScreen(c.x, c.y);
      ctx.fillStyle = c.disease ? '#9be36a' : PROF_COLOR[c.prof];
      if (detailed) {
        ctx.fillRect(p.x - r * 0.6, p.y - r * 0.2, r * 1.2, r * 2.2);
        ctx.beginPath(); ctx.arc(p.x, p.y - r * 0.9, r * 0.75, 0, Math.PI * 2); ctx.fill();
        if (c.trip) { ctx.fillStyle = '#d9a35a'; ctx.fillRect(p.x + r * 0.5, p.y, r * 1.1, r * 1.1); }
      } else {
        ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r);
      }
    }
  }

  private drawArmies(time: number) {
    const ctx = this.ctx, w = this.w;
    for (const a of w.armies) {
      const f = w.fById.get(a.faction);
      const p = this.toScreen(a.x, a.y);
      const tgt = w.sById.get(a.target);
      if (tgt && a.state === 'march') {
        const t = this.toScreen(tgt.x, tgt.y);
        ctx.strokeStyle = 'rgba(229,72,77,0.7)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -time / 60;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(t.x, t.y); ctx.stroke();
        ctx.setLineDash([]); ctx.lineDashOffset = 0;
      }
      // banner
      const col = f ? factionColor(f.hue, 50) : '#999';
      ctx.fillStyle = '#2a2018';
      ctx.fillRect(p.x - 1, p.y - 22, 2, 22);
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(p.x + 1, p.y - 22); ctx.lineTo(p.x + 17, p.y - 18); ctx.lineTo(p.x + 1, p.y - 13); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.font = 'bold 10px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(`⚔ ${a.soldiers.length}`, p.x + 4, p.y - 6);
    }
  }

  settlementRadiusPx(s: Settlement, z: number) {
    return clamp(2.5 + Math.sqrt(s._pop ?? 0) * 0.9, 3, 16) * clamp(z / 8, 0.6, 1.8);
  }

  private drawSettlements(inView: (x: number, y: number, m?: number) => boolean, z: number) {
    const ctx = this.ctx, w = this.w;
    // ruins
    if (z >= 5) for (const r of w.ruins) {
      if (!inView(r.x, r.y)) continue;
      const p = this.toScreen(r.x, r.y);
      if (this.showLabels && z >= 10) {
        ctx.font = 'italic 10px Inter, system-ui, sans-serif';
        ctx.fillStyle = 'rgba(220,210,190,0.7)';
        ctx.textAlign = 'center';
        ctx.fillText(`ruins of ${r.name}`, p.x, p.y + 10);
      }
    }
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
      ctx.globalAlpha = dim ? 0.45 : 1;
      if (z >= 10) {
        // little town: houses around a plaza, walls if any
        const n = Math.min(26, 3 + Math.floor(pop / 5) + s.buildings.length);
        if (hasB(s, 'walls')) {
          ctx.strokeStyle = '#d8d2c4';
          ctx.lineWidth = countB(s, 'walls') > 1 ? 3 : 2;
          ctx.beginPath(); ctx.arc(p.x, p.y, R * 1.55, 0, Math.PI * 2); ctx.stroke();
        }
        for (let k = 0; k < n; k++) {
          const ang = k * 2.39996 + s.id, rr = Math.sqrt(k / n) * R * 1.3;
          const hx = p.x + Math.cos(ang) * rr, hy = p.y + Math.sin(ang) * rr;
          const sz = clamp(z * 0.28, 2.5, 6);
          ctx.fillStyle = k % 3 === 0 ? '#e9dcc0' : '#d6c4a0';
          ctx.fillRect(hx - sz / 2, hy - sz / 3, sz, sz * 0.75);
          ctx.fillStyle = factionColor(f.hue, 38);
          ctx.beginPath(); ctx.moveTo(hx - sz * 0.62, hy - sz / 3); ctx.lineTo(hx, hy - sz * 0.95); ctx.lineTo(hx + sz * 0.62, hy - sz / 3); ctx.fill();
        }
        if (hasB(s, 'temple')) { ctx.fillStyle = '#f3e9c8'; ctx.fillRect(p.x - 3, p.y - 7, 6, 7); ctx.fillStyle = '#c9a24a'; ctx.fillRect(p.x - 1, p.y - 11, 2, 4); }
      } else {
        ctx.fillStyle = factionColor(f.hue, 52);
        ctx.strokeStyle = 'rgba(255,250,240,0.95)';
        ctx.lineWidth = isCap ? 2 : 1.4;
        ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (s.plagues.length) { ctx.strokeStyle = '#9be36a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, R + 3, 0, Math.PI * 2); ctx.stroke(); }
      }
      if (isCap) {
        ctx.font = `${clamp(z * 1.4, 10, 16)}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText('👑', p.x, p.y - R - (z >= 10 ? 6 : 1));
      }
      if (this.showLabels && (z >= 4.5 || pop >= 40 || isCap)) {
        const fs = clamp(9 + Math.sqrt(pop) * 0.35 + (z >= 10 ? 2 : 0), 10, 16);
        ctx.font = `600 ${fs}px Cinzel, Georgia, serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        const ly = p.y + R + (z >= 10 ? R * 0.7 : 3);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(8,12,20,0.85)';
        ctx.strokeText(s.name, p.x, ly);
        ctx.fillStyle = '#fbf3e0';
        ctx.fillText(s.name, p.x, ly);
        if (z >= 6) {
          ctx.font = '500 9.5px Inter, system-ui, sans-serif';
          const sub = `${pop}${s.famine > 0.3 ? ' · famine' : ''}${s.plagues.length ? ' · plague' : ''}`;
          ctx.strokeText(sub, p.x, ly + fs + 1);
          ctx.fillStyle = s.famine > 0.3 || s.plagues.length ? '#ffb0a0' : 'rgba(235,225,205,0.85)';
          ctx.fillText(sub, p.x, ly + fs + 1);
        }
      }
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
    if (this.selectedCitizen !== null) {
      const c = w.cById.get(this.selectedCitizen);
      if (c) {
        const p = this.toScreen(c.x, c.y);
        ctx.strokeStyle = `rgba(255,255,255,${0.7 + pulse * 0.3})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, 7 + pulse * 2, 0, Math.PI * 2); ctx.stroke();
        if (Math.hypot(c.tx - c.x, c.ty - c.y) > 0.5) {
          const t = this.toScreen(c.tx, c.ty);
          ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,255,255,0.5)';
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(t.x, t.y); ctx.stroke(); ctx.setLineDash([]);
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
    ctx.drawImage(this.terrain.canvas, 0, 0, T.W * sc, T.H * sc);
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
