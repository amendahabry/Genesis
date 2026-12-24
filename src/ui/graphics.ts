// ─── Graphics: settings, benchmark, the picture's clock and photo mode ───────
// - The graphics panel: the renderer, the presets and each setting, applied as they change and kept in this browser.
// - The benchmark: every preset measured on this computer at four views of the current world (frame times from
//   the browser's own frame callbacks, the simulation paused), and the preset that keeps it smooth.
// - The clock: the picture's hour (one step of the simulation is a whole day, so the hour is the picture's alone).
// - Photo mode: the map alone, the hour and depth of field set by hand, screenshots up to 8K, and camera paths that
//   play here or render to numbered frames (tools/render-path.mjs) for video tools such as Remotion and HyperFrames.

import type { World } from '../sim/world';
import { Renderer } from '../render/renderer';
import { GlRenderer } from '../render/gl/glRenderer';
import { PRESETS, webgl2Available, type Gfx, type Preset } from '../render/gl/quality';
import { openModal, closeModal } from './modals';
import { $, esc, el, toast } from './dom';

export interface GfxHost {
  w: World;
  r: Renderer;
  speed: number;
  gfx: { get(): Gfx; apply(p: Partial<Gfx>, save?: boolean): Gfx };
  setSpeed(s: number): void;
  rebuildRenderer(): void;
}

const PRESET_NAMES: Record<Preset, string> = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra', cinematic: 'Cinematic' };
const PRESET_ORDER: Preset[] = ['low', 'medium', 'high', 'ultra', 'cinematic'];

/** Whether the settings still match their preset's. */
function changedFrom(g: Gfx) {
  const p = PRESETS[g.preset];
  return (Object.keys(p) as (keyof typeof p)[]).filter((k) => p[k] !== g[k]);
}

// ─── the graphics panel ─────────────────────────────────────────────────────
export function graphicsDialog(host: GfxHost, results?: BenchResult) {
  const g = host.gfx.get();
  const gl = host.r instanceof GlRenderer;
  const changed = changedFrom(g);
  const sel = <K extends keyof Gfx>(k: K, label: string, opts: [Gfx[K], string][], sub = '') =>
    `<label class="st-row"><span><b>${label}</b>${sub ? `<em class="small muted">${sub}</em>` : ''}</span><select data-gx="${k}">${opts.map(([v, t]) => `<option value="${String(v)}" ${g[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const chk = (k: keyof Gfx, label: string, sub = '') => `<label class="st-row"><span><b>${label}</b>${sub ? `<em class="small muted">${sub}</em>` : ''}</span><input type="checkbox" data-gx="${k}" ${g[k] ? 'checked' : ''}></label>`;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const engineNow = gl ? 'WebGL (3D)' : 'Canvas (2D)';
  const m = openModal('🖥 Graphics', `
    <div class="gx-top">
      <label class="st-row"><span><b>Renderer</b><em class="small muted">in use: ${engineNow}${webgl2Available() ? '' : '; this browser has no WebGL 2'}</em></span>
        <select data-gx="engine">${([['auto', 'Automatic'], ['webgl', 'WebGL (3D)'], ['classic', 'Canvas (2D, the original)']] as const).map(([v, t]) => `<option value="${v}" ${g.engine === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <div class="gx-presets" role="group" aria-label="Preset">${PRESET_ORDER.map((p) => `<button data-preset="${p}" class="${g.preset === p ? 'on' : ''}">${PRESET_NAMES[p]}</button>`).join('')}</div>
      <p class="small muted">${changed.length ? `${PRESET_NAMES[g.preset]}, changed: ${changed.length} setting${changed.length > 1 ? 's' : ''}. <a href="#" data-gxa="reset">Back to ${PRESET_NAMES[g.preset]}</a>` : `${PRESET_NAMES[g.preset]}, as the preset sets it.`}</p>
    </div>
    <div class="st-grid${gl ? '' : ' gx-off'}">
      <section><h4>Resolution</h4>
        ${sel('resolution', 'Output resolution', [['auto', 'The window’s (with the render scale)'], [1080, '1080p native'], [1440, '1440p native'], [2160, '2160p (4K) native']], 'a fixed resolution draws exactly that many rows, whatever the window, render scale or dynamic resolution: never an upscale')}
        <p class="small muted gx-measured">Drawn now: <b data-gx-res>…</b></p>
        <label class="st-row"><span><b>Render scale</b><em class="small muted">of the screen's resolution</em></span><input type="range" min="50" max="200" step="5" data-gx="renderScale" value="${Math.round(g.renderScale * 100)}"><output>${pct(g.renderScale)}</output></label>
        ${sel('maxDpr', 'High-DPI screens', [[1, 'Standard'], [1.5, '1.5×'], [2, 'Full (2×)']])}
        ${chk('dynamicRes', 'Dynamic resolution', 'lowers the resolution while frames are slow, raises it again when they are not')}
        ${sel('targetFps', 'Frame rate aimed for', [[30, '30 fps'], [60, '60 fps']])}
        ${chk('antialias', 'Antialiasing', 'smooth edges (the view is rebuilt)')}
        ${sel('anisotropy', 'Texture filtering', [[1, 'Off'], [4, '4×'], [8, '8×'], [16, '16×']])}
      </section>
      <section><h4>World</h4>
        ${sel('terrainLod', 'Terrain detail', [[2, 'Low'], [4, 'Medium'], [8, 'High']])}
        ${chk('shadows', 'Shadows')}
        ${sel('shadowSize', 'Shadow detail', [[1024, 'Low'], [2048, 'High'], [4096, 'Very high']])}
        ${chk('pbrTerrain', 'Wet, reflective ground', 'physically based light on the land; costlier')}
        ${sel('assets', 'Textures and models', [[0, 'Procedural only (lightest)'], [512, 'Scanned, 512 px'], [1024, 'Scanned, 1024 px']], 'the scanned ground, materials and props, and the detailed early villages')}
        ${sel('detail', 'Ground cover', [[0, 'None'], [0.35, 'Sparse'], [0.7, 'Normal'], [1, 'Dense'], [1.3, 'Very dense']], 'grass, crops, bushes and stones near the view')}
        ${chk('softShadows', 'Soft shadows', 'wider filtering at the shadows’ edges')}
        ${sel('trees', 'Trees close up', [[0, 'None (painted canopy)'], [6000, '6,000'], [15000, '15,000'], [30000, '30,000'], [50000, '50,000'], [80000, '80,000']])}
      </section>
      <section><h4>Atmosphere</h4>
        ${sel('dayLength', 'A day of the picture', [[0, 'Held (early afternoon)'], [240, '4 minutes'], [720, '12 minutes'], [1800, '30 minutes']], 'the hour is the picture’s own: a step of the simulation is a whole day')}
        ${sel('post', 'Bloom and colour grade', [['off', 'Off'], ['night', 'At dusk and night'], ['always', 'Always']])}
        ${sel('figures', 'Close-up characters', [[0, 'None'], [8, '8'], [16, '16'], [32, '32'], [48, '48'], [64, '64']], 'people near the camera drawn with their own face, build and clothes')}
        ${sel('precip', 'Rain and snow', [[0, 'None'], [800, 'Light'], [2500, 'Full'], [6000, 'Dense']], 'where the simulation’s weather is wet')}
      </section>
      <section><h4>This computer</h4>
        <p class="small muted">Measures every preset at four views of this world (world, kingdom, town, street) with the simulation paused, about a minute in all, and suggests the one that keeps it smooth.</p>
        <div class="actions"><button data-gxa="bench" ${gl ? '' : 'disabled'}>⏱ Run the benchmark</button></div>
        <div id="gx-bench">${results ? benchTable(results) : ''}</div>
      </section>
    </div>
    ${gl ? '' : '<p class="small muted">These settings are for the WebGL renderer; the Canvas renderer draws the original 2D map.</p>'}
    <p class="muted small">Kept in this browser only. Photo mode (O) has the screenshot and camera tools.</p>`, 'settings graphics');
  const set = (p: Partial<Gfx>) => host.gfx.apply(p, true);
  // the resolution actually drawn, measured from the drawing buffer each frame (not computed from the settings)
  const resOut = m.querySelector('[data-gx-res]') as HTMLElement | null;
  if (resOut) {
    const tick = () => {
      if (!resOut.isConnected) return;
      const st = (host.r as unknown as { stats?: { width?: number; height?: number; scale?: number } }).stats;
      resOut.textContent = st?.width ? `${st.width} × ${st.height} px${st.scale && st.scale !== 1 ? ` (${Math.round(st.scale * 100)}% scale)` : ''}` : 'not measured (Canvas renderer)';
      setTimeout(tick, 500);
    };
    tick();
  }
  m.addEventListener('input', (e) => {
    const t = (e.target as HTMLElement).closest('[data-gx]') as HTMLInputElement | HTMLSelectElement | null;
    if (!t) return;
    const k = t.dataset.gx as keyof Gfx;
    if (k === 'engine') { set({ engine: t.value as Gfx['engine'] }); host.rebuildRenderer(); graphicsDialog(host, results); return; }
    if (k === 'renderScale') { (t.nextElementSibling as HTMLOutputElement).value = pct(+t.value / 100); set({ renderScale: +t.value / 100 }); return; }
    if (t instanceof HTMLInputElement && t.type === 'checkbox') {
      set({ [k]: t.checked } as Partial<Gfx>);
      if (k === 'antialias') host.rebuildRenderer();
    } else set({ [k]: k === 'post' || t.value === 'auto' ? t.value : +t.value } as Partial<Gfx>);
    if (t.type !== 'range') graphicsDialog(host, results); // the "changed" note
  });
  m.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest('[data-preset],[data-gxa],[data-use]') as HTMLElement | null;
    if (!b) return;
    e.preventDefault();
    const before = host.gfx.get();
    if (b.dataset.preset) set({ preset: b.dataset.preset as Preset });
    else if (b.dataset.use) set({ preset: b.dataset.use as Preset, dynamicRes: b.dataset.dyn === '1' ? true : PRESETS[b.dataset.use as Preset].dynamicRes });
    else if (b.dataset.gxa === 'reset') set({ preset: before.preset });
    else if (b.dataset.gxa === 'bench') {
      closeModal();
      const res = await runBenchmark(host);
      graphicsDialog(host, res ?? undefined);
      return;
    }
    if (host.gfx.get().antialias !== before.antialias) host.rebuildRenderer();
    graphicsDialog(host, results);
  });
}

// ─── the benchmark ──────────────────────────────────────────────────────────
export interface BenchRow { preset: Preset; views: { view: string; avg: number; low: number }[] }
export interface BenchResult { rows: BenchRow[]; gpu: string; size: string; pick: Preset; smooth: boolean; antialias: boolean }

const frames = (n: number) => new Promise<number[]>((res) => {
  const ts: number[] = [];
  const tick = (t: number) => { ts.push(t); if (ts.length <= n) requestAnimationFrame(tick); else res(ts.slice(1).map((x, i) => x - ts[i])); };
  requestAnimationFrame(tick);
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Measures every preset at four views; puts everything back as it was. Null if cancelled (Esc). */
export async function runBenchmark(host: GfxHost): Promise<BenchResult | null> {
  const r = host.r;
  if (!(r instanceof GlRenderer)) return null;
  const saved = host.gfx.get(), speed = host.speed, cam = { ...r.cam }, hour = r.hour, held = r.hourHeld;
  const bar = el('div', 'gx-benchbar', '');
  document.body.appendChild(bar);
  let cancel = false;
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel = true; };
  window.addEventListener('keydown', onKey, true);
  host.setSpeed(0);
  r.hourHeld = true;
  r.setHour(13);
  const w = host.w;
  const big = w.settlements.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
  const views: [string, number][] = [['world', 0], ['kingdom', 10], ['town', 28], ['street', 96]];
  const rows: BenchRow[] = [];
  try {
    for (const p of PRESET_ORDER) {
      host.gfx.apply({ preset: p, dynamicRes: false, antialias: saved.antialias });
      const row: BenchRow = { preset: p, views: [] };
      // the preset's start-up work (trees, terrain detail) is not part of its frame rate
      if (!big) r.fit(); else { r.cam.x = big.x; r.cam.y = big.y; r.cam.zoom = 28; }
      await sleep(1200);
      await frames(60);
      for (const [name, z] of views) {
        if (cancel) return null;
        bar.innerHTML = `⏱ Measuring <b>${PRESET_NAMES[p]}</b> at the ${name} view… <span class="muted">(${rows.length * 4 + row.views.length + 1} of ${PRESET_ORDER.length * 4}; Esc to stop)</span>`;
        r.flyTarget = null;
        if (!z || !big) r.fit(); else { r.cam.x = big.x; r.cam.y = big.y; r.cam.zoom = z; }
        r.clampCam();
        await sleep(500);
        const t0 = performance.now();
        while (r.busy() && performance.now() - t0 < 8000) await sleep(150);
        await frames(20); // settle
        const d = await frames(180);
        const avg = 1000 / (d.reduce((a, b) => a + b, 0) / d.length);
        const worst = d.slice().sort((a, b) => b - a).slice(0, 2); // the slowest 1%
        const low = 1000 / (worst.reduce((a, b) => a + b, 0) / worst.length);
        row.views.push({ view: name, avg: +avg.toFixed(1), low: +low.toFixed(1) });
      }
      rows.push(row);
    }
  } finally {
    window.removeEventListener('keydown', onKey, true);
    bar.remove();
    host.gfx.apply(saved);
    Object.assign(r.cam, cam);
    r.clampCam();
    r.hour = hour; r.hourHeld = held;
    host.setSpeed(speed);
  }
  // the highest preset that stays smooth everywhere (50 fps on average, the slowest 1% of frames at 25 fps or better:
  // with 180 frames a view, that 1% is two frames);
  // failing that, the highest that holds 28 fps everywhere, played with dynamic resolution; else Low
  const minAvg = (rw: BenchRow) => Math.min(...rw.views.map((v) => v.avg));
  const minLow = (rw: BenchRow) => Math.min(...rw.views.map((v) => v.low));
  const smoothRows = rows.filter((rw) => minAvg(rw) >= 50 && minLow(rw) >= 25);
  const okRows = rows.filter((rw) => minAvg(rw) >= 28);
  const pick = (smoothRows.at(-1) ?? okRows.at(-1) ?? rows[0]).preset;
  const ctx = r.gl.getContext();
  const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
  const gpu = dbg ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown GPU';
  return { rows, gpu, size: `${Math.round(r.viewW * Math.min(window.devicePixelRatio || 1, 2))}×${Math.round(r.viewH * Math.min(window.devicePixelRatio || 1, 2))}`, pick, smooth: smoothRows.length > 0, antialias: saved.antialias };
}

function benchTable(b: BenchResult) {
  const cell = (v: { avg: number; low: number }) => `<td class="${v.avg >= 50 ? 'gx-good' : v.avg >= 28 ? 'gx-ok' : 'gx-bad'}">${v.avg.toFixed(0)}<span class="muted"> / ${v.low.toFixed(0)}</span></td>`;
  return `<table class="gx-bench"><thead><tr><th></th>${b.rows[0].views.map((v) => `<th>${v.view}</th>`).join('')}</tr></thead><tbody>
    ${b.rows.map((rw) => `<tr><th>${PRESET_NAMES[rw.preset]}</th>${rw.views.map(cell).join('')}</tr>`).join('')}</tbody></table>
    <p class="small muted">Frames per second, average / slowest 1%, for a map of ${esc(b.size)} pixels on ${esc(b.gpu)}; without dynamic resolution, antialiasing ${b.antialias ? 'on' : 'off'} throughout. No result can pass the screen's refresh rate.</p>
    <p>${b.smooth ? `<b>${PRESET_NAMES[b.pick]}</b> stays smooth at every view here.` : `No preset stays smooth at every view here; <b>${PRESET_NAMES[b.pick]}</b> with dynamic resolution comes closest.`}
    <button data-use="${b.pick}" data-dyn="${b.smooth ? '0' : '1'}">Use ${PRESET_NAMES[b.pick]}</button></p>`;
}

// ─── the clock ──────────────────────────────────────────────────────────────
export const hourText = (h: number) => { const hh = Math.floor(h), mm = Math.floor((h - hh) * 60); return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
const hourIcon = (h: number) => (h >= 5 && h < 7.5 ? '🌅' : h >= 7.5 && h < 18 ? '☀️' : h >= 18 && h < 20.5 ? '🌇' : '🌙');

/** The picture's hour on the map (WebGL only); a click opens photo mode. */
export class SkyClock {
  el: HTMLElement;
  private last = '';
  constructor(host: HTMLElement, onClick: () => void) {
    this.el = el('button', '', '');
    this.el.id = 'skyclock';
    this.el.title = 'The picture\'s hour. One step of the simulation is a whole day, so the hour is the picture\'s alone: it runs while the simulation runs. Click for photo mode (O).';
    this.el.addEventListener('click', onClick);
    host.appendChild(this.el);
  }
  update(r: Renderer) {
    const gl = r instanceof GlRenderer;
    const txt = gl ? `${hourIcon(r.hour)} ${hourText(r.hour)}${r.hourHeld ? ' ⏸' : ''}` : '';
    if (txt === this.last) return;
    this.last = txt;
    this.el.style.display = gl ? '' : 'none';
    this.el.textContent = txt;
  }
}

// ─── photo mode ─────────────────────────────────────────────────────────────
export interface PathKey { x: number; y: number; zoom: number; hour?: number; /** the 3D view's heading (radians; absent: north) */ heading?: number }
export interface CameraPath { format: 'genesis-camera-path'; version: 1; world: { name: string; seed: number; year: number; tick: number }; secondsPerKey: number; keys: PathKey[] }

const catmull = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

/** Where a path's camera is `sec` seconds in: a smooth curve through the keys, the zoom eased in its logarithm. */
export function pathAt(path: CameraPath, sec: number): PathKey {
  const K = path.keys;
  if (K.length === 1) return { ...K[0] };
  const u = Math.max(0, Math.min(K.length - 1, sec / path.secondsPerKey));
  const i = Math.min(K.length - 2, Math.floor(u));
  const t = u - i;
  const e = t * t * (3 - 2 * t) * 0.35 + t * 0.65; // a gentle ease at each key, never a stop
  const k = (j: number) => K[Math.max(0, Math.min(K.length - 1, j))];
  const f = (g: (q: PathKey) => number) => catmull(g(k(i - 1)), g(k(i)), g(k(i + 1)), g(k(i + 2)), e);
  const out: PathKey = { x: f((q) => q.x), y: f((q) => q.y), zoom: Math.exp(f((q) => Math.log(q.zoom))) };
  // the heading the short way round from each key to the next (paths made before headings have none: north)
  if (K.some((q) => q.heading !== undefined)) {
    const a0 = K[i].heading ?? 0, a1 = K[i + 1].heading ?? 0;
    let d = (a1 - a0) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
    out.heading = a0 + d * e;
  }
  const h0 = K[i].hour, h1 = K[i + 1].hour;
  if (h0 !== undefined && h1 !== undefined) {
    let d = h1 - h0;
    if (d > 12) d -= 24; else if (d < -12) d += 24;
    out.hour = (((h0 + d * t) % 24) + 24) % 24;
  }
  return out;
}

export const pathSeconds = (p: CameraPath) => Math.max(0, p.keys.length - 1) * p.secondsPerKey;

export class PhotoMode {
  open = false;
  path: CameraPath;
  private panel: HTMLElement;
  private playFrom = -1;
  private size = 'screen';
  private overlay = false;

  constructor(private host: GfxHost, mapwrap: HTMLElement) {
    this.path = this.emptyPath();
    this.panel = el('div', '', '');
    this.panel.id = 'photo';
    mapwrap.appendChild(this.panel);
    this.panel.addEventListener('input', (e) => this.onInput(e));
    this.panel.addEventListener('click', (e) => this.onClick(e));
  }

  private emptyPath(): CameraPath {
    const w = this.host.w;
    return { format: 'genesis-camera-path', version: 1, world: { name: w?.settings.name ?? '', seed: w?.settings.seed ?? 0, year: w?.year ?? 0, tick: w?.tick ?? 0 }, secondsPerKey: 4, keys: [] };
  }

  toggle() { if (this.open) this.close(); else this.show(); }

  show() {
    this.open = true;
    document.body.classList.add('photo-mode');
    this.host.r.drawOverlay = this.overlay;
    window.dispatchEvent(new Event('resize'));
    this.render();
  }

  close() {
    this.open = false;
    this.playFrom = -1;
    document.body.classList.remove('photo-mode');
    const r = this.host.r;
    r.drawOverlay = true;
    if (r instanceof GlRenderer) { r.dof = 0; r.hourHeld = false; }
    window.dispatchEvent(new Event('resize'));
  }

  /** Called each frame before the map is drawn: plays the camera path. */
  frame(t: number) {
    if (this.playFrom < 0) return;
    const sec = (t - this.playFrom) / 1000;
    if (sec > pathSeconds(this.path)) { this.playFrom = -1; this.render(); return; }
    this.applyAt(sec);
  }

  /** Puts the camera (and the hour, if the path has hours) where the path is at `sec`. */
  applyAt(sec: number) {
    const r = this.host.r;
    const k = pathAt(this.path, sec);
    r.flyTarget = null;
    r.cam.x = k.x; r.cam.y = k.y; r.cam.zoom = k.zoom;
    if (k.heading !== undefined && r instanceof GlRenderer) { r.heading = k.heading; r.headingTo = null; }
    if (k.hour !== undefined && r instanceof GlRenderer) { r.hourHeld = true; r.setHour(k.hour); }
  }

  private sizes(): [string, string, number][] {
    const r = this.host.r, dpr = Math.min(2, window.devicePixelRatio || 1), max = r.maxCaptureWidth();
    const w0 = Math.round(r.viewW * dpr), h = (w: number) => Math.round((w * r.viewH) / r.viewW);
    const out: [string, string, number][] = [['screen', `Screen (${w0}×${h(w0)})`, w0], ['2x', `Twice the screen (${w0 * 2}×${h(w0 * 2)})`, w0 * 2], ['4k', `4K wide (3840×${h(3840)})`, 3840], ['8k', `8K wide (7680×${h(7680)})`, 7680]];
    return out.filter(([, , w]) => w <= max);
  }

  render() {
    if (!this.open) { this.panel.innerHTML = ''; return; }
    const r = this.host.r, gl = r instanceof GlRenderer;
    const n = this.path.keys.length, playing = this.playFrom >= 0;
    const hour = gl ? r.hour : 12;
    this.panel.innerHTML = `
      <header><b>📷 Photo mode</b><span class="muted small">the map alone</span><button data-ph="close" title="Leave photo mode (O or Esc)">✕</button></header>
      ${gl ? `<label class="ph-row"><span>Hour <output data-out="hour">${hourText(hour)}</output></span><input type="range" min="0" max="23.9" step="0.1" data-ph="hour" value="${hour.toFixed(1)}"></label>
      <label class="ph-row ph-chk"><input type="checkbox" data-ph="held" ${r.hourHeld ? 'checked' : ''}> Hold the hour <em class="muted small">(the picture's clock; the simulation is not changed)</em></label>
      <label class="ph-row"><span>Depth of field <output data-out="dof">${Math.round(r.dof * 100)}%</output></span><input type="range" min="0" max="100" step="5" data-ph="dof" value="${Math.round(r.dof * 100)}"></label>` : '<p class="small muted">The WebGL renderer adds the hour and depth of field here.</p>'}
      <label class="ph-row ph-chk"><input type="checkbox" data-ph="overlay" ${this.overlay ? 'checked' : ''}> Names, markers and borders</label>
      <div class="ph-row"><select data-ph="size">${this.sizes().map(([k, t]) => `<option value="${k}" ${this.size === k ? 'selected' : ''}>${t}</option>`).join('')}</select><button class="primary" data-ph="shot">📷 Save picture</button></div>
      <h5>Camera path <span class="muted small">${n} key${n === 1 ? '' : 's'}${n > 1 ? `, ${pathSeconds(this.path)} s` : ''}</span></h5>
      <div class="ph-row ph-btns"><button data-ph="key" title="Add the view as it is now (and its hour)">＋ Key here</button><button data-ph="play" ${n < 2 ? 'disabled' : ''}>${playing ? '■ Stop' : '▶ Play'}</button><button data-ph="clear" ${n ? '' : 'disabled'}>✕ Clear</button></div>
      <label class="ph-row"><span>Seconds between keys <output data-out="spk">${this.path.secondsPerKey}</output></span><input type="range" min="1" max="12" step="1" data-ph="spk" value="${this.path.secondsPerKey}"></label>
      <div class="ph-row ph-btns"><button data-ph="export" ${n < 2 ? 'disabled' : ''} title="The path as a file, for tools/render-path.mjs (frames for Remotion or HyperFrames)">⤓ Save path</button><button data-ph="import">⤒ Open path</button></div>`;
  }

  private onInput(e: Event) {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    const k = t.dataset.ph, r = this.host.r;
    const out = (name: string, v: string) => { const o = this.panel.querySelector<HTMLOutputElement>(`[data-out="${name}"]`); if (o) o.value = v; };
    if (r instanceof GlRenderer) {
      if (k === 'hour') { r.setHour(+t.value); r.hourHeld = true; out('hour', hourText(+t.value)); (this.panel.querySelector('[data-ph="held"]') as HTMLInputElement).checked = true; }
      if (k === 'held') r.hourHeld = (t as HTMLInputElement).checked;
      if (k === 'dof') { r.dof = +t.value / 100; out('dof', `${t.value}%`); }
    }
    if (k === 'overlay') { this.overlay = (t as HTMLInputElement).checked; r.drawOverlay = this.overlay; }
    if (k === 'size') this.size = t.value;
    if (k === 'spk') { this.path.secondsPerKey = +t.value; out('spk', t.value); }
  }

  private onClick(e: Event) {
    const b = (e.target as HTMLElement).closest('button[data-ph]') as HTMLButtonElement | null;
    if (!b) return;
    const r = this.host.r, k = b.dataset.ph;
    if (k === 'close') this.close();
    else if (k === 'shot') this.shoot();
    else if (k === 'key') {
      if (!this.path.keys.length) this.path = { ...this.emptyPath(), secondsPerKey: this.path.secondsPerKey };
      this.path.keys.push({ x: +r.cam.x.toFixed(3), y: +r.cam.y.toFixed(3), zoom: +r.cam.zoom.toFixed(4), ...(r instanceof GlRenderer ? { hour: +r.hour.toFixed(2), ...(Math.abs(r.heading) > 1e-4 ? { heading: +r.heading.toFixed(4) } : {}) } : {}) });
      toast(`Key ${this.path.keys.length} added.`, 'dim');
    } else if (k === 'play') { this.playFrom = this.playFrom >= 0 ? -1 : performance.now(); }
    else if (k === 'clear') this.path.keys = [];
    else if (k === 'export') {
      const w = this.host.w;
      download(new Blob([JSON.stringify(this.path, null, 1)], { type: 'application/json' }), `genesis-path-${slug(w.settings.name)}-y${w.year}.json`);
    } else if (k === 'import') {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = async () => {
        try {
          const p = JSON.parse(await inp.files![0].text()) as CameraPath;
          if (p.format !== 'genesis-camera-path' || !Array.isArray(p.keys) || p.keys.some((q) => !isFinite(q.x) || !isFinite(q.y) || !(q.zoom > 0))) throw new Error('not a camera path');
          this.path = { ...p, secondsPerKey: Math.max(1, Math.min(60, +p.secondsPerKey || 4)) };
          if (p.world?.name && p.world.name !== this.host.w.settings.name) toast(`This path was made in ${esc(p.world.name)}; it is played over this world.`, 'dim');
          this.render();
        } catch { toast('That file is not a camera path.', 'dim'); }
      };
      inp.click();
      return;
    }
    this.render();
  }

  /** Saves the view as a PNG at the chosen size. */
  shoot() {
    const r = this.host.r;
    savePicture(r, this.host.w, this.sizes().find(([k]) => k === this.size)?.[2] ?? Math.round(r.viewW), this.overlay);
  }
}

/** Saves the map as a PNG `width` pixels wide, without the interface around it (with or without its names and markers). */
export function savePicture(r: Renderer, w: World, width: number, overlay: boolean) {
  try {
    const c = r.capture(width, overlay);
    const hh = r instanceof GlRenderer ? `-${hourText(r.hour).replace(':', 'h')}` : '';
    c.toBlob((b) => {
      if (!b) { toast('The picture could not be made at that size.', 'dim'); return; }
      download(b, `genesis-${slug(w.settings.name)}-y${w.year}${hh}-${c.width}x${c.height}.png`);
      toast(`📷 Saved ${c.width}×${c.height}.`, 'dim');
    }, 'image/png');
  } catch (err) {
    console.warn(err);
    toast('The picture could not be made at that size.', 'dim');
  }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'world';

function download(b: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** The photo panel's element, for tests. */
export const photoPanel = () => $('#photo');
