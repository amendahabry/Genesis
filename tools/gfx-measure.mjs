// Project Ultra milestone 7: measures the real app in Edge (the built dist; run `npm run build` first).
//   node tools/gfx-measure.mjs [--worlds 500,2500,10000,25000] [--res 1920x1080,2560x1440,3840x2160]
//                              [--matrix-world 2500] [--out test-output/measure/results.json] [--only matrix,pop,load]
//                              [--no-gpu-hook] [--trace]
// Worlds come from tools/make-load-world.ts (test-output/load-<n>.json).
//
// Three parts:
// - matrix: every preset at four views (world, kingdom, town, street) at each resolution, world paused, in one
//   world; presets as shipped (Low to Ultra with dynamic resolution, whose average scale is recorded), plus High
//   with dynamic resolution off. The views keep the same framing at every resolution (the zoom scales with the
//   window), so a larger resolution shows the same land with more pixels.
// - pop: the High preset at 1920×1080, each world at the four views, paused and running (speed 3), with the
//   simulated days per second and the simulation's share of each frame.
// - load: each world loaded from its save (reading, restoring and building the picture, the first frame, and
//   the time until the landscape's background work is done), then memory: the JavaScript heap, and the GPU
//   buffers and textures the scene holds (an estimate from their sizes).
// Frame rate = 1000 / mean frame time; "1% low" = 1000 / mean of the slowest 1% of frames (at least one frame).
// Where each frame goes: gpuMs is the GPU time of the renderer's draw (timer queries, where the browser offers
// them); drawCpuMs the draw's own JavaScript; mainMs all the page's work per frame (scripts, style, layout, paint:
// the browser's own counters). A frame far longer than all three waits on something else (the browser's GPU
// process: --trace records the street views for chrome://tracing). --no-gpu-hook leaves out the memory counting.
// Autosave is off while measuring (a periodic save would land in some views and not others); event pop-ups stay on.
// Each view: settle, wait for background work, 30 frames discarded, then up to 300 frames or 8 seconds.
// Nothing here can exceed the display's refresh (60 Hz in headless Edge).
import puppeteer from 'puppeteer-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const WORLDS = arg('--worlds', '500,2500,10000,25000').split(',').map(Number);
const RES = arg('--res', '1920x1080,2560x1440,3840x2160').split(',').map((s) => s.split('x').map(Number));
const MATRIX_WORLD = +arg('--matrix-world', '2500');
const OUT = arg('--out', 'test-output/measure/results.json');
const ONLY = arg('--only', 'matrix,pop,load').split(',');
const PRESETS = ['low', 'medium', 'high', 'ultra', 'cinematic'];
const VIEWS = [['world', 0], ['kingdom', 10], ['town', 28], ['street', 96]];
const PORT = 4198;
fs.mkdirSync(path.dirname(OUT), { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new',
  args: ['--ignore-gpu-blocklist', '--enable-precise-memory-info', '--window-size=3840,2160'],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { date: new Date().toISOString(), gpu: '', matrix: [], pop: [], load: [], errors: [] };
const save = () => fs.writeFileSync(OUT, JSON.stringify(results, null, 1));

try {
  const page = await browser.newPage();
  // the main thread's whole work per frame (scripts, style, layout, paint), from the browser's own counters
  const cdp = await page.createCDPSession(); await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
  const measured = async (speed) => {
    const a = await metrics();
    const m = await page.evaluate((s) => window.__m.measure(s), speed);
    const b = await metrics(), n = m.frames + 30;
    return { ...m, mainMs: +((b.TaskDuration - a.TaskDuration) * 1000 / n).toFixed(1), layoutMs: +(((b.LayoutDuration - a.LayoutDuration) + (b.RecalcStyleDuration - a.RecalcStyleDuration)) * 1000 / n).toFixed(1) };
  };
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, autosaveMin: 0 })));
  // GPU memory: every buffer, texture and renderbuffer the page allocates through WebGL, by its size (and freed on delete)
  if (!args.includes('--no-gpu-hook')) await page.evaluateOnNewDocument(() => {
    const G = window.WebGL2RenderingContext?.prototype;
    if (!G) return;
    const size = new WeakMap(); const bound = new WeakMap();
    window.__gpu = { bytes: 0, buffers: 0, textures: 0 };
    const set = (obj, b) => { const old = size.get(obj) ?? 0; size.set(obj, b); window.__gpu.bytes += b - old; };
    const bpp = (gl, internal, format, type) => {
      const map = { [gl.RGBA8]: 4, [gl.SRGB8_ALPHA8]: 4, [gl.RGBA16F]: 8, [gl.RGBA32F]: 16, [gl.RGB8]: 4, [gl.RG8]: 2, [gl.R8]: 1, [gl.R16F]: 2, [gl.R32F]: 4, [gl.RG16F]: 4, [gl.DEPTH24_STENCIL8]: 4, [gl.DEPTH_COMPONENT24]: 4, [gl.DEPTH_COMPONENT32F]: 4, [gl.DEPTH_COMPONENT16]: 2, [gl.DEPTH32F_STENCIL8]: 8, [gl.RGB16F]: 8, [gl.R11F_G11F_B10F]: 4 };
      if (map[internal]) return map[internal];
      const ch = { [gl.RGBA]: 4, [gl.RGB]: 4, [gl.RG]: 2, [gl.RED]: 1, [gl.LUMINANCE]: 1, [gl.ALPHA]: 1, [gl.DEPTH_COMPONENT]: 1, [gl.DEPTH_STENCIL]: 1, [gl.RGBA_INTEGER]: 4, [gl.RED_INTEGER]: 1 }[format] ?? 4;
      const by = { [gl.UNSIGNED_BYTE]: 1, [gl.HALF_FLOAT]: 2, [gl.FLOAT]: 4, [gl.UNSIGNED_SHORT]: 2, [gl.UNSIGNED_INT]: 4, [gl.UNSIGNED_INT_24_8]: 4 }[type] ?? 1;
      return ch * by;
    };
    const wrap = (name, fn) => { const o = G[name]; G[name] = function (...a) { fn.call(this, a); return o.apply(this, a); }; };
    wrap('bindBuffer', function (a) { bound.set(this, { ...(bound.get(this) ?? {}), ['b' + a[0]]: a[1] }); });
    wrap('bufferData', function (a) { const buf = bound.get(this)?.['b' + a[0]]; if (buf) set(buf, typeof a[1] === 'number' ? a[1] : a[1]?.byteLength ?? 0); });
    wrap('deleteBuffer', function (a) { if (a[0]) set(a[0], 0); });
    wrap('bindTexture', function (a) { bound.set(this, { ...(bound.get(this) ?? {}), ['t' + a[0]]: a[1] }); });
    wrap('texStorage2D', function (a) { const t = bound.get(this)?.['t' + a[0]]; if (!t) return; let b = 0, w = a[3], h = a[4]; for (let l = 0; l < a[1]; l++) { b += w * h * bpp(this, a[2]); w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); } set(t, b * (a[0] === this.TEXTURE_CUBE_MAP ? 6 : 1)); });
    wrap('texStorage3D', function (a) { const t = bound.get(this)?.['t' + a[0]]; if (t) set(t, a[3] * a[4] * a[5] * bpp(this, a[2]) * (a[1] > 1 ? 1.33 : 1)); });
    wrap('texImage2D', function (a) {
      const t = bound.get(this)?.['t' + (a[0] >= this.TEXTURE_CUBE_MAP_POSITIVE_X && a[0] <= this.TEXTURE_CUBE_MAP_NEGATIVE_Z ? this.TEXTURE_CUBE_MAP : a[0])]; if (!t || a[1] !== 0) return;
      let w, h, internal = a[2], format, type;
      if (a.length >= 8) { w = a[3]; h = a[4]; format = a[6]; type = a[7]; } else { const src = a[5]; w = src?.width ?? src?.videoWidth ?? 0; h = src?.height ?? src?.videoHeight ?? 0; format = a[3]; type = a[4]; }
      set(t, (size.get(t) ?? 0) * 0 + w * h * bpp(this, internal, format, type) * (a[0] !== this.TEXTURE_2D && a[0] !== this.TEXTURE_CUBE_MAP ? 6 : 1));
    });
    wrap('generateMipmap', function (a) { const t = bound.get(this)?.['t' + a[0]]; if (t) set(t, Math.round((size.get(t) ?? 0) * 1.33)); });
    wrap('deleteTexture', function (a) { if (a[0]) set(a[0], 0); });
    wrap('bindRenderbuffer', function (a) { bound.set(this, { ...(bound.get(this) ?? {}), r: a[1] }); });
    wrap('renderbufferStorage', function (a) { const r = bound.get(this)?.r; if (r) set(r, a[2] * a[3] * bpp(this, a[1])); });
    wrap('renderbufferStorageMultisample', function (a) { const r = bound.get(this)?.r; if (r) set(r, a[3] * a[4] * bpp(this, a[2]) * Math.max(1, a[1])); });
    wrap('deleteRenderbuffer', function (a) { if (a[0]) set(a[0], 0); });
  });
  page.on('pageerror', (e) => results.errors.push(`pageerror: ${e.message}`));
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const m = req.url().match(/__load-(\d+)\.json$/);
    if (m) req.respond({ status: 200, contentType: 'application/json', body: fs.readFileSync(`test-output/load-${m[1]}.json`) });
    else req.continue();
  });
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  await page.goto(`http://localhost:${PORT}/?backdrop=off`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => {
    const raf = () => new Promise((r) => requestAnimationFrame(r));
    window.__m = {
      frames: (n, maxMs) => new Promise((res) => {
        const ts = []; const t0 = performance.now();
        const tick = (t) => { ts.push(t); if (ts.length <= n && t - t0 < maxMs) requestAnimationFrame(tick); else res(ts.slice(1).map((x, i) => x - ts[i])); };
        requestAnimationFrame(tick);
      }),
      async load(n) {
        const g = window.genesis;
        const t = await (await fetch(`/__load-${n}.json`)).text();
        const a = performance.now();
        g.importJson(t);
        g.setSpeed(0);
        const b = performance.now();
        await raf(); await raf();
        const c = performance.now();
        while (g.r.busy?.() && performance.now() - c < 60000) await new Promise((r) => setTimeout(r, 50));
        const d = performance.now();
        return { mb: +(t.length / 1048576).toFixed(1), restoreMs: Math.round(b - a), firstFrameMs: Math.round(c - b), settledMs: Math.round(d - a), pop: g.w.citizens.length, towns: g.w.settlements.length, map: `${g.w.T.W}×${g.w.T.H}` };
      },
      memory() {
        const r = window.genesis.r;
        const info = r.gl?.info?.memory;
        // the drawing buffer itself (colour, depth; doubled for the browser's swap) is outside the WebGL calls
        const canvas = r.gl?.domElement;
        const fb = canvas ? canvas.width * canvas.height * 4 * 3 : 0;
        return { heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(0) : null, geometries: info?.geometries ?? 0, textures: info?.textures ?? 0, gpuMB: window.__gpu ? +((window.__gpu.bytes + fb) / 1048576).toFixed(0) : null };
      },
      async view(z, k) {
        const g = window.genesis, r = g.r;
        const big = g.w.settlements.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
        r.flyTarget = null;
        if (!z || !big) r.fit(); else { r.cam.x = big.x; r.cam.y = big.y; r.cam.zoom = z * k; }
        r.clampCam();
        await new Promise((res) => setTimeout(res, 500));
        const t0 = performance.now();
        while (r.busy?.() && performance.now() - t0 < 15000) await new Promise((res) => setTimeout(res, 100));
        // dynamic resolution moves in steps after a calm spell: wait until its scale has held for 6 s (at most 45 s)
        if (r.gfx?.dynamicRes) {
          let last = r.stats.scale, since = performance.now(); const s0 = performance.now();
          while (performance.now() - since < 6000 && performance.now() - s0 < 45000) { await new Promise((res) => setTimeout(res, 250)); if (r.stats.scale !== last) { last = r.stats.scale; since = performance.now(); } }
        }
      },
      async measure(speed) {
        const g = window.genesis;
        g.setSpeed(speed);
        await window.__m.frames(30, 4000);
        const t0 = g.w.tick, s0 = performance.now(), scales = [], sims = [];
        const iv = setInterval(() => { scales.push(g.r.stats?.scale ?? 1); sims.push(g.simMs); }, 100);
        // GPU time of the renderer's draw, by timer queries where the browser offers them; CPU time of the draw call
        const r = g.r, gl = r.gl?.getContext?.(), ext = gl?.getExtension('EXT_disjoint_timer_query_webgl2');
        let gpuNs = 0, gpuN = 0, cpuMs = 0, cpuN = 0; const pend = []; const od = r.draw;
        r.draw = function (...a) {
          let q = null; if (ext && pend.length < 4) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
          const c0 = performance.now(); const res = od.apply(this, a); cpuMs += performance.now() - c0; cpuN++;
          if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pend.push(q); }
          while (pend.length && gl.getQueryParameter(pend[0], gl.QUERY_RESULT_AVAILABLE)) { const p = pend.shift(); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { gpuNs += gl.getQueryParameter(p, gl.QUERY_RESULT); gpuN++; } gl.deleteQuery(p); }
          return res;
        };
        const d = await window.__m.frames(300, 8000);
        r.draw = od; for (const p of pend) gl.deleteQuery(p);
        clearInterval(iv);
        const secs = (performance.now() - s0) / 1000, days = g.w.tick - t0;
        g.setSpeed(0);
        const mean = d.reduce((a, b) => a + b, 0) / d.length;
        const worst = d.slice().sort((a, b) => b - a).slice(0, Math.max(1, Math.round(d.length / 100)));
        const sorted = d.slice().sort((a, b) => a - b);
        const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
        return {
          frames: d.length, fps: +(1000 / mean).toFixed(1), low1: +(1000 / avg(worst)).toFixed(1), msMean: +mean.toFixed(1),
          msP50: +sorted[sorted.length >> 1].toFixed(1), msP99: +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))].toFixed(1),
          gpuMs: gpuN ? +(gpuNs / gpuN / 1e6).toFixed(1) : null, drawCpuMs: cpuN ? +(cpuMs / cpuN).toFixed(1) : null,
          scale: +avg(scales).toFixed(2), daysPerSec: +(days / secs).toFixed(1), simMs: +avg(sims).toFixed(1),
        };
      },
    };
  });
  results.gpu = await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); const d = c?.getExtension('WEBGL_debug_renderer_info'); return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
  console.log('GPU:', results.gpu);
  const setRes = async (W, H) => { await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 }); await wait(400); };
  const preset = async (p, extra = {}) => {
    await page.evaluate((p, extra) => { const g = window.genesis; g.gfx.apply({ preset: p, ...extra }, true); g.rebuildRenderer(); g.setSpeed(0); }, p, extra);
    await wait(1500);
    await page.evaluate(async () => { const r = window.genesis.r; const t0 = performance.now(); while (r.busy?.() && performance.now() - t0 < 30000) await new Promise((res) => setTimeout(res, 100)); });
  };
  const mapSize = () => page.evaluate(() => `${Math.round(window.genesis.r.viewW)}×${Math.round(window.genesis.r.viewH)}`);

  if (ONLY.includes('load')) {
    await setRes(1920, 1080);
    for (const n of WORLDS) {
      await page.evaluate(() => localStorage.setItem('genesis.gfx.v1', JSON.stringify({ engine: 'auto', preset: 'high' })));
      const l = await page.evaluate((n) => window.__m.load(n), n);
      await wait(1500);
      const mem = await page.evaluate(() => window.__m.memory());
      const row = { world: n, ...l, ...mem };
      results.load.push(row); save();
      console.log(`load ${n}: ${l.mb} MB save, ${l.pop} people, ${l.towns} towns, map ${l.map}: restore ${l.restoreMs} ms, first frame +${l.firstFrameMs} ms, landscape done ${l.settledMs} ms; heap ${mem.heapMB} MB, GPU ~${mem.gpuMB} MB (${mem.geometries} geometries, ${mem.textures} textures)`);
    }
  }

  if (ONLY.includes('pop')) {
    await setRes(1920, 1080);
    for (const n of WORLDS) {
      await page.evaluate((n) => window.__m.load(n), n);
      await preset('high');
      const ms = await mapSize();
      for (const [view, z] of VIEWS) {
        await page.evaluate((z) => window.__m.view(z, 1), z);
        for (const speed of [0, 3]) {
          const trace = args.includes('--trace') && view === 'street';
          if (trace) await page.tracing.start({ path: `test-output/measure/trace-${n}-${speed}.json`, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'gpu', 'viz', 'cc', 'toplevel', 'v8', 'blink', 'disabled-by-default-v8.gc'] });
          const m = await measured(speed);
          if (trace) await page.tracing.stop();
          const row = { world: n, view, speed, map: ms, ...m };
          results.pop.push(row); save();
          console.log(`pop ${String(n).padStart(5)} ${view.padEnd(7)} ${speed ? 'running' : 'paused '}: ${m.fps} fps (1% low ${m.low1}), p50 ${m.msP50} ms p99 ${m.msP99} ms, ${m.daysPerSec} days/s, sim ${m.simMs} ms/frame, scale ${m.scale}, gpu ${m.gpuMs} ms, draw cpu ${m.drawCpuMs} ms, main thread ${m.mainMs} ms (style+layout ${m.layoutMs})`);
        }
      }
    }
  }

  if (ONLY.includes('matrix')) {
    await setRes(1920, 1080);
    await page.evaluate((n) => window.__m.load(n), MATRIX_WORLD);
    for (const [W, H] of RES) {
      await setRes(W, H);
      const k = H / 1080;
      for (const [p, extra, label] of [...PRESETS.map((p) => [p, {}, p]), ['high', { dynamicRes: false }, 'high (fixed res)']]) {
        await preset(p, extra);
        const ms = await mapSize();
        for (const [view, z] of VIEWS) {
          await page.evaluate((z, k) => window.__m.view(z, k), z, k);
          const m = await measured(0);
          const row = { res: `${W}×${H}`, preset: label, view, map: ms, ...m };
          results.matrix.push(row); save();
          console.log(`${W}×${H} ${label.padEnd(16)} ${view.padEnd(7)}: ${m.fps} fps (1% low ${m.low1}), p50 ${m.msP50} ms, p99 ${m.msP99} ms, scale ${m.scale} [${m.frames} frames]`);
        }
      }
    }
  }
} catch (e) {
  results.errors.push(String(e?.stack ?? e));
  console.error(e);
} finally {
  save();
  console.log('errors:', results.errors.length ? results.errors.join('\n') : 'none');
  await browser.close();
  if (process.platform === 'win32' && server.pid) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  server.kill();
}
