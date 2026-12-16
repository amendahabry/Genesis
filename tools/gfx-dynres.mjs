// Measures frame rates with dynamic resolution off and on, at four zoom levels, in the gallery's summer world:
//   npm run build; node tools/gfx-dynres.mjs [--hour 22]   (needs test-output/gallery from tools/make-gallery.ts)
// --hour sets the picture's clock (default 13; at night the High preset adds bloom and the colour grade).
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const PORT = 4194;
const hi = process.argv.indexOf('--hour');
const HOUR = hi >= 0 ? +process.argv[hi + 1] : 13;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--ignore-gpu-blocklist'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setRequestInterception(true);
  page.on('request', (req) => { const m = req.url().match(/__gallery-(\w+)\.json$/); if (m) req.respond({ status: 200, contentType: 'application/json', body: fs.readFileSync(`test-output/gallery/${m[1]}.json`) }); else req.continue(); });
  await page.setViewport({ width: 1920, height: 1080 });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.click('#t-quick'); await wait(800);
  await page.addStyleTag({ content: '#app > *:not(#mapwrap){display:none!important} #mapwrap{position:fixed!important;inset:0!important;z-index:1} #mapwrap > *:not(#map):not(#map-gl){display:none!important}' });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.evaluate(async () => { const t = await (await fetch('/__gallery-summer.json')).text(); window.genesis.importJson(t); window.genesis.setSpeed(0); });
  await wait(800);
  const measure = async (label, setup) => {
    await page.evaluate(setup);
    await wait(1200);
    const r = await page.evaluate(() => new Promise((res) => { const ts = []; const g = []; const tick = (t) => { ts.push(t); g.push(window.genesis.r.stats?.gpuMs ?? 0); if (ts.length < 61) requestAnimationFrame(tick); else res({ ts, g }); }; requestAnimationFrame(tick); }));
    const d = r.ts.slice(1).map((t, i) => t - r.ts[i]).sort((a, b) => a - b);
    const gm = r.g.slice().sort((a, b) => a - b);
    console.log(`${label.padEnd(34)} median frame ${d[30].toFixed(1)} ms, render call ${gm[30].toFixed(1)} ms`);
  };
  const town = await page.evaluate(() => { const s = window.genesis.w.settlements.slice().sort((a, b) => b._pop - a._pop)[0]; return { x: s.x, y: s.y }; });
  const gpu = () => page.evaluate(() => { const r = window.genesis.r, g = r.gl.getContext(); const px = new Uint8Array(4);
      r.gl.render(r.scene, r.camera); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
      const t0 = performance.now(); for (let i = 0; i < 10; i++) r.gl.render(r.scene, r.camera); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
      return (performance.now() - t0) / 10; });
  for (const [vn, z] of [['world', 0], ['kingdom', 10], ['town', 28], ['street', 96]]) {
    for (const dyn of [false, true]) {
      await page.evaluate((v) => { const r = window.genesis.r; window.genesis.gfx.apply({ dynamicRes: v.dyn }); r.setHour?.(v.hour); if (!v.zoom) r.fit(); else { r.cam.x = v.x; r.cam.y = v.y; r.cam.zoom = v.zoom; } }, { ...town, zoom: z, dyn, hour: HOUR });
      await wait(dyn ? 10000 : 2500);
      const r = await page.evaluate(() => new Promise((res) => { const ts = []; const tick = (t) => { ts.push(t); if (ts.length < 301) requestAnimationFrame(tick); else res({ ts, scale: window.genesis.r.stats.scale }); }; requestAnimationFrame(tick); }));
      const d = r.ts.slice(1).map((t, i) => t - r.ts[i]);
      const avg = 1000 / (d.reduce((a, b) => a + b, 0) / d.length);
      const sorted = d.slice().sort((a, b) => b - a);
      const low = 1000 / (sorted.slice(0, 3).reduce((a, b) => a + b, 0) / 3);
      console.log(`${vn.padEnd(8)} dynamic ${dyn ? 'on ' : 'off'}  avg ${avg.toFixed(1)} fps, 1% low ${low.toFixed(1)} fps, render scale ${r.scale.toFixed(2)}`);
    }
  }
} finally { await browser.close(); server.kill(); if (server.pid) spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']); }
