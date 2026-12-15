// ─── Atmosphere: animated water, seasons, clouds and rain ──────────────────
// Visual layers that carry simulation information: snow falls where tiles are
// cold enough in winter; autumn colours the temperate forests; clouds and rain
// are drawn from the same rain field the farms grow under (World.rainAt).

import type { World } from '../sim/world';
import { isWater, Biome, DAYS_PER_YEAR } from '../sim/types';

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };

export class Atmosphere {
  waterMask: HTMLCanvasElement;
  season: HTMLCanvasElement;
  clouds: HTMLCanvasElement;
  cloudShadow: HTMLCanvasElement;
  scratch: HTMLCanvasElement;
  wavePattern: CanvasPattern | null = null;
  waveTile: HTMLCanvasElement;
  maskVersion = -1;
  seasonKey = '';
  cloudKey = -1;
  rainGrid: Float32Array = new Float32Array(0);
  cloudScale = 2; // tiles per cloud cell (3 on large maps)

  constructor(public w: World) {
    const T = w.T;
    this.waterMask = canvas(T.W, T.H);
    this.season = canvas(T.W, T.H);
    if (T.N > 40000) this.cloudScale = 3;
    this.clouds = canvas(Math.ceil(T.W / this.cloudScale), Math.ceil(T.H / this.cloudScale));
    this.cloudShadow = canvas(this.clouds.width, this.clouds.height);
    this.scratch = canvas(8, 8);
    this.waveTile = this.makeWaveTile();
  }

  /** A tileable texture of thin, broken wave crests. */
  private makeWaveTile() {
    const N = 96;
    const c = canvas(N, N);
    const g = c.getContext('2d')!;
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineCap = 'round';
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 26; k++) {
      const x = rnd() * N, y = rnd() * N, len = 4 + rnd() * 9;
      g.lineWidth = 0.6 + rnd() * 0.7;
      g.globalAlpha = 0.35 + rnd() * 0.65;
      for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.quadraticCurveTo(x + ox + len / 2, y + oy - 1.6, x + ox + len, y + oy);
        g.stroke();
      }
    }
    return c;
  }

  private refreshWaterMask() {
    const w = this.w, T = w.T;
    if (this.maskVersion === w.terrainVersion) return;
    this.maskVersion = w.terrainVersion;
    const g = this.waterMask.getContext('2d')!;
    const img = g.createImageData(T.W, T.H);
    for (let i = 0; i < T.N; i++) if (isWater(T.biome[i])) { const o = i * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = 255; }
    g.putImageData(img, 0, 0);
  }

  /** Season tint per tile; repainted every few days. */
  private refreshSeason() {
    const w = this.w, T = w.T;
    const day = w.tick % DAYS_PER_YEAR;
    const key = `${Math.floor(day / 4)}|${w.terrainVersion}|${Math.round(w.climate.temp * 20)}`;
    if (key === this.seasonKey) return;
    this.seasonKey = key;
    // smooth seasonal phases (spring 0-30, summer 30-60, autumn 60-90, winter 90-120)
    const ph = (centre: number, width: number) => { let d = Math.abs(day - centre); d = Math.min(d, DAYS_PER_YEAR - d); return Math.max(0, 1 - d / width); };
    const winter = ph(105, 32), autumn = ph(75, 22), summer = ph(45, 22), spring = ph(15, 20);
    const g = this.season.getContext('2d')!;
    const img = g.createImageData(T.W, T.H);
    const d = img.data;
    const warm = w.climate.temp;
    for (let i = 0; i < T.N; i++) {
      const b = T.biome[i];
      if (isWater(b)) {
        // cold seas freeze at the edges in deep winter
        const ice = Math.max(0, (0.16 - T.temp[i] - warm * 0.3) * 6) * winter;
        if (ice > 0.05) { const o = i * 4; d[o] = 225; d[o + 1] = 236; d[o + 2] = 245; d[o + 3] = Math.min(200, ice * 220); }
        continue;
      }
      const t = T.temp[i] - warm * 0.35;
      const o = i * 4;
      let r = 0, gg = 0, bb = 0, a = 0;
      // winter snow where it is cold enough (permanent snow biomes are already white)
      const snow = b === Biome.Snow ? 0 : Math.max(0, Math.min(1, (0.52 - t) * 3.2)) * winter;
      if (snow > 0.03) { r = 236; gg = 241; bb = 248; a = snow * 0.85; }
      else if (autumn > 0 && (b === Biome.Forest || b === Biome.Grassland || b === Biome.Hills || b === Biome.Taiga) && t > 0.2 && t < 0.78) {
        const k = autumn * (0.35 + T.wood[i] * 0.45);
        r = 196; gg = 110; bb = 38; a = k * 0.55;
      } else if (summer > 0 && (b === Biome.Grassland || b === Biome.Savanna) && t > 0.6) {
        r = 214; gg = 186; bb = 96; a = summer * 0.28;
      } else if (spring > 0 && T.fert[i] > 0.5 && t > 0.3) {
        r = 120; gg = 200; bb = 90; a = spring * 0.16;
      }
      d[o] = r; d[o + 1] = gg; d[o + 2] = bb; d[o + 3] = a * 255;
    }
    g.putImageData(img, 0, 0);
  }

  /** Cloud cover from the simulated rain field. */
  private refreshClouds() {
    const w = this.w, T = w.T;
    const key = Math.floor(w.tick / 3);
    if (key === this.cloudKey) return;
    this.cloudKey = key;
    const cs = this.cloudScale;
    const cw = this.clouds.width, ch = this.clouds.height;
    if (this.rainGrid.length !== cw * ch) this.rainGrid = new Float32Array(cw * ch);
    const g = this.clouds.getContext('2d')!;
    const img = g.createImageData(cw, ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const rain = w.rainAt(x * cs + cs / 2, y * cs + cs / 2);
      this.rainGrid[y * cw + x] = rain;
      // puffy edges: finer noise breaks the cover into separate clouds (read-only use of the world's noise)
      const puff = w.noise.fbm(x * cs * 0.16 + w.tick * 0.004, y * cs * 0.16, 2);
      const a = Math.max(0, Math.min(0.85, (rain - 1.08) * 1.6 + puff * 0.55));
      const o = (y * cw + x) * 4;
      const shade = 255 - Math.max(0, rain - 1.2) * 160; // heavy rain clouds are darker
      img.data[o] = shade; img.data[o + 1] = shade; img.data[o + 2] = Math.min(255, shade + 8); img.data[o + 3] = a * 255;
    }
    g.putImageData(img, 0, 0);
    // the shadow is the same shape in black (precomputed: canvas filters are slow per frame)
    const sh = new ImageData(cw, ch);
    for (let k = 3; k < img.data.length; k += 4) sh.data[k] = img.data[k];
    this.cloudShadow.getContext('2d')!.putImageData(sh, 0, 0);
    void T;
  }

  rainAtTile(x: number, y: number) {
    const cs = this.cloudScale, cw = this.clouds.width;
    const cx = Math.floor(x / cs), cy = Math.floor(y / cs);
    if (cx < 0 || cy < 0 || cx >= cw || cy >= this.clouds.height) return 0;
    return this.rainGrid[cy * cw + cx] ?? 0;
  }

  /** Seasons sit on the land, under settlements and people. */
  drawGround(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number) {
    this.refreshSeason();
    const T = this.w.T;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.season, ox, oy, T.W * z, T.H * z);
    ctx.restore();
  }

  /** Moving wave crests, masked to water. */
  private waterKey = '';
  private waterT = 0;

  drawWater(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, vw: number, vh: number, time: number, dpr: number) {
    if (z < 1.6) return;
    this.refreshWaterMask();
    // the wave layer is soft and slow: build it at half resolution, ~15 times a second
    // (or when the camera moves), and blit it scaled every frame
    const scale = 0.5;
    const key = `${ox.toFixed(1)}|${oy.toFixed(1)}|${z.toFixed(3)}|${vw}|${vh}|${this.maskVersion}`;
    if (key !== this.waterKey || time - this.waterT > 66) {
      this.waterKey = key; this.waterT = time;
      this.paintWater(ox, oy, z, vw, vh, time, scale);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = Math.min(0.32, 0.12 + z * 0.012) * (0.8 + Math.sin(time / 1700) * 0.2);
    ctx.drawImage(this.scratch, 0, 0, vw * dpr, vh * dpr);
    ctx.restore();
  }

  private paintWater(ox: number, oy: number, z: number, vw: number, vh: number, time: number, dpr: number) {
    const T = this.w.T;
    const sw = Math.ceil(vw * dpr), sh = Math.ceil(vh * dpr);
    if (this.scratch.width !== sw || this.scratch.height !== sh) { this.scratch.width = sw; this.scratch.height = sh; this.wavePattern = null; }
    const g = this.scratch.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, vw, vh);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.waterMask, ox, oy, T.W * z, T.H * z);
    g.globalCompositeOperation = 'source-in';
    this.wavePattern ??= g.createPattern(this.waveTile, 'repeat');
    if (this.wavePattern) {
      // the texture is anchored to the world and drifts slowly with the wind
      const scale = Math.max(0.35, z / 9);
      const drift = time / 1000;
      this.wavePattern.setTransform(new DOMMatrix().translate(ox + drift * 6 * z, oy + Math.sin(drift * 0.6) * 2 * z).scale(scale));
      g.fillStyle = this.wavePattern;
      g.globalAlpha = 1;
      g.fillRect(0, 0, vw, vh);
    }
    g.globalCompositeOperation = 'source-over';
  }

  /** Clouds above everything, fading as the camera comes down; rain where it is heavy. */
  drawSky(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, time: number, view: { x0: number; y0: number; x1: number; y1: number }, toScreen: (x: number, y: number) => { x: number; y: number }) {
    this.refreshClouds();
    const T = this.w.T;
    const fade = Math.max(0, Math.min(1, (12 - z) / 9));
    if (fade > 0.02) {
      const sway = Math.sin(time / 9000) * 0.6;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      // shadow on the ground, then the clouds themselves
      ctx.globalAlpha = 0.14 * fade;
      ctx.drawImage(this.cloudShadow, ox + (1.6 + sway) * z, oy + 2.2 * z, T.W * z, T.H * z);
      ctx.globalAlpha = 0.34 * fade;
      ctx.drawImage(this.clouds, ox + sway * z, oy, T.W * z, T.H * z);
      ctx.restore();
    }
    // rain streaks where the rain field is heavy, when close enough to see them
    if (z >= 5) {
      ctx.save();
      ctx.strokeStyle = 'rgba(190,210,235,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const step = Math.max(1, Math.floor(14 / z));
      for (let ty = Math.floor(view.y0); ty <= view.y1; ty += step) for (let tx = Math.floor(view.x0); tx <= view.x1; tx += step) {
        const rain = this.rainAtTile(tx, ty);
        if (rain < 1.3) continue;
        const n = Math.min(4, Math.floor((rain - 1.2) * 10));
        for (let k = 0; k < n; k++) {
          const seed = (tx * 73856093) ^ (ty * 19349663) ^ (k * 83492791);
          const fx = ((seed >>> 3) % 1000) / 1000, fy0 = ((seed >>> 13) % 1000) / 1000;
          const fy = (fy0 + time / 700) % 1;
          const p = toScreen(tx + fx * step, ty + fy * step);
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - 2, p.y + 7);
        }
      }
      ctx.stroke();
      ctx.restore();
    }
  }
}
