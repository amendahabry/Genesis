// The visual gallery: fixed worlds and camera positions (tools/make-gallery.ts), photographed at chosen
// resolutions with the world paused, so screenshots before and after a renderer change compare like with like.
// Each shot also times 90 frames of the paused scene.
//   node tools/gfx-gallery.mjs <outdir> [--res 1920x1080,2560x1440] [--dpr 1] [--hud] [--only 03,07] [--set k=v,...] [--gallery dir] [--scenes file] [--renderer classic|webgl]
// --hud keeps the interface; by default the map alone fills the window.
// --set passes graphics settings to a renderer that has them (window.genesis.gfx), e.g. --set preset=ultra.
import puppeteer from 'puppeteer-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'test-output/gallery-shots';
const res = opt('res', '1920x1080').split(',').map((r) => r.split('x').map(Number));
const dpr = +opt('dpr', '1');
const hud = args.includes('--hud');
const only = opt('only', '').split(',').filter(Boolean);
const gdir = opt('gallery', 'test-output/gallery');
// screenshots are taken at the full render scale unless --set says otherwise
const parse = (v) => (v === 'true' ? true : v === 'false' ? false : v !== '' && isFinite(+v) ? +v : v);
const settings = { dynamicRes: false, ...Object.fromEntries(opt('set', '').split(',').filter(Boolean).map((kv) => { const [k, v] = kv.split('='); return [k, parse(v)]; })) };
const engine = opt('renderer', '');
const T0 = Date.now();
// GALLERY_TRACE=1 prints each step with its time (to find where a run is slow)
const trace = (m) => { if (process.env.GALLERY_TRACE) console.log(`  [${((Date.now() - T0) / 1000).toFixed(1)}s] ${m}`); };
// --scenes names another list of cameras over the same worlds (e.g. tools/slice-scenes.json, the reference settlement)
const { scenes } = JSON.parse(fs.readFileSync(opt('scenes', `${gdir}/scenes.json`), 'utf8'));
fs.mkdirSync(out, { recursive: true });

const PORT = 4193;
// a server already on the port (left over from an interrupted run) would serve another build: refuse
try { await fetch(`http://localhost:${PORT}/`); console.error(`port ${PORT} is already serving: stop that server first`); process.exit(1); } catch { /* free */ }
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--ignore-gpu-blocklist'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const report = [];
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, reduceMotion: false })));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setRequestInterception(true);
  page.on('request', (req) => { const m = req.url().match(/__gallery-(\w+)\.json$/); if (m) req.respond({ status: 200, contentType: 'application/json', body: fs.readFileSync(`${gdir}/${m[1]}.json`) }); else req.continue(); });
  const gpu = { };
  for (const [W, H] of res) {
    await page.setViewport({ width: W, height: H, deviceScaleFactor: dpr });
    await page.goto(`http://localhost:${PORT}/${engine ? `?renderer=${engine}` : ''}`, { waitUntil: 'networkidle0' });
    Object.assign(gpu, await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g?.getExtension('WEBGL_debug_renderer_info'); return { gpu: g ? (e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)) : 'no webgl2' }; }));
    await page.click('#t-quick');
    await wait(800);
    if (!hud) await page.addStyleTag({ content: '#app > *:not(#mapwrap){display:none!important} #mapwrap{position:fixed!important;inset:0!important;z-index:1} #mapwrap > *:not(#map):not(#map-gl){display:none!important} body.gm-director #mapwrap::before, body.gm-director #mapwrap::after, #mapwrap::after{display:none!important}' });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    let loaded = '';
    for (const sc of scenes) {
      if (only.length && !only.some((o) => sc.name.startsWith(o))) continue;
      if (loaded !== sc.world) {
        trace(`importing ${sc.world}`);
        await page.evaluate(async (wname) => { const t = await (await fetch(`/__gallery-${wname}.json`)).text(); window.genesis.importJson(t); window.genesis.setSpeed(0); }, sc.world);
        await page.evaluate(() => document.querySelectorAll('.modal [data-close], .toast').forEach((b) => b.click?.()));
        loaded = sc.world;
        await wait(600);
      }
      await page.evaluate((sc, settings) => {
        const g = window.genesis, r = g.r;
        r.stopCamera?.();
        g.follow = false;
        if (g.r.engine === 'webgl') g.gfx?.apply?.(settings);
        if (sc.zoom === 'fit') r.fit(); else { r.cam.x = sc.x; r.cam.y = sc.y; r.cam.zoom = sc.zoom; }
        r.clampCam();
        // a renderer with a time of day shows the scene's hour (noon unless the scene says otherwise)
        r.setHour?.(sc.hour ?? 12);
        // and its weather, if it names one (the picture's only: the world is untouched)
        if ('weatherShown' in r) r.weatherShown = sc.weather ?? null;
      }, sc, settings);
      trace(`${sc.name}: camera set`);
      await wait(1000); // terrain repaints and overlays settle
      // and the renderer has built the detail this view needs (at most 20 s)
      const t0 = Date.now();
      while (Date.now() - t0 < 20000 && await page.evaluate(() => window.genesis.r.busy?.() ?? false)) await wait(250);
      const settle = Date.now() - t0;
      trace(`${sc.name}: settled in ${settle} ms`);
      await wait(400);
      const frames = await page.evaluate(() => new Promise((res) => { const ts = []; const tick = (t) => { ts.push(t); if (ts.length < 91) requestAnimationFrame(tick); else res(ts); }; requestAnimationFrame(tick); }));
      const d = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
      const avg = d.reduce((s, x) => s + x, 0) / d.length;
      const low1 = d[Math.min(d.length - 1, Math.floor(d.length * 0.99))];
      const file = `${out}/${sc.name}-${W}x${H}${dpr !== 1 ? `@${dpr}x` : ''}.png`;
      trace(`${sc.name}: frames timed`);
      if (settings.resolution && settings.resolution !== 'auto') {
        // the drawing buffer is larger than the window: take the renderer's own capture at that width, not the page
        const url = await page.evaluate(() => { const r = window.genesis.r; const st = r.stats; return r.capture(st.width, false).toDataURL('image/png'); });
        fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
      } else await page.screenshot({ path: file });
      trace(`${sc.name}: screenshot taken`);
      // the picture actually drawn (the drawing buffer, measured), and the screenshot taken from it at that size
      const drawn = await page.evaluate(() => { const st = window.genesis.r.stats; return st?.width ? `${st.width}x${st.height}` : ''; });
      const row = { scene: sc.name, res: `${W}x${H}`, drawn, dpr, engine: await page.evaluate(() => window.genesis.r.engine), settleMs: settle, avgFps: +(1000 / avg).toFixed(1), low1Fps: +(1000 / low1).toFixed(1), medianMs: +d[Math.floor(d.length / 2)].toFixed(1), p99Ms: +low1.toFixed(1), file };
      report.push(row);
      console.log(`${sc.name.padEnd(20)} drawn ${drawn || '?'} ${row.res}${dpr !== 1 ? `@${dpr}x` : ''} ${row.engine}  detail built in ${settle} ms; avg ${row.avgFps} fps, 1% low ${row.low1Fps} fps (median ${row.medianMs} ms, p99 ${row.p99Ms} ms)`);
    }
  }
  fs.writeFileSync(`${out}/report.json`, JSON.stringify({ when: new Date().toISOString(), ...gpu, dpr, hud, settings, report }, null, 1));
  console.log(`GPU: ${gpu.gpu}`);
} catch (e) {
  errors.push(`exception: ${e.stack ?? e}`);
} finally {
  await browser.close();
  // the server's whole tree first (on Windows killing the shell alone leaves vite running, holding the port)
  if (process.platform === 'win32' && server.pid) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  server.kill();
}
console.log(errors.length ? `errors:\n${errors.join('\n')}` : 'errors: none');
