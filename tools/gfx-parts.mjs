// Where the GPU's time goes: the median frame time at fixed cameras under several graphics settings, each case on a
// freshly loaded page (nothing carried over). A case may also run code on the renderer before (`js`) or after the
// view has been built (`after`), e.g. to hide one part. Frame times are rounded to the screen's refresh interval.
//   node tools/gfx-parts.mjs <project dir> '[[x,y,zoom],...]' '[{"preset":"high"},{"preset":"high","after":"r.village.group.visible=false"}]'
// (docs/GRAPHICS.md §13.7 was measured with it.) Uses port 4194.
import puppeteer from 'puppeteer-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
const root = process.argv[2];
const PORT = 4194;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true, cwd: root });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--ignore-gpu-blocklist', '--enable-privileged-webgl-extensions'] }); // (privileged: GPU timer queries, for a case's own timing code)
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, reduceMotion: false })));
  await page.setRequestInterception(true);
  page.on('request', (req) => { const m = req.url().match(/__gallery-(\w+)\.json$/); if (m) req.respond({ status: 200, contentType: 'application/json', body: fs.readFileSync(`${root}/test-output/gallery/${m[1]}.json`) }); else req.continue(); });
  await page.setViewport({ width: 1920, height: 1080 });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.click('#t-quick'); await wait(800);
  await page.addStyleTag({ content: '#app > *:not(#mapwrap){display:none!important} #mapwrap{position:fixed!important;inset:0!important;z-index:1} #mapwrap > *:not(#map):not(#map-gl){display:none!important}' });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.evaluate(async () => { const t = await (await fetch('/__gallery-summer.json')).text(); window.genesis.importJson(t); window.genesis.setSpeed(0); });
  await page.evaluate(() => document.querySelectorAll('.modal [data-close], .toast').forEach((b) => b.click?.()));
  const cams = JSON.parse(process.argv[3]);
  const sets = JSON.parse(process.argv[4]);
  for (const cam of cams) for (const s of sets) {
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
    await page.click('#t-quick'); await wait(800);
    await page.addStyleTag({ content: '#app > *:not(#mapwrap){display:none!important} #mapwrap{position:fixed!important;inset:0!important;z-index:1} #mapwrap > *:not(#map):not(#map-gl){display:none!important}' });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.evaluate(async () => { const t = await (await fetch('/__gallery-summer.json')).text(); window.genesis.importJson(t); window.genesis.setSpeed(0); });
    await page.evaluate(() => document.querySelectorAll('.modal [data-close], .toast').forEach((b) => b.click?.()));
    await page.evaluate((cam, s) => { const g = window.genesis, r = g.r; g.follow = false; const { js, after, ...rest } = s; g.gfx.apply({ dynamicRes: false, ...rest }); if (js) (new Function('r', js))(r); r.cam.x = cam[0]; r.cam.y = cam[1]; r.cam.zoom = cam[2]; r.clampCam(); r.setHour?.(12); }, cam, s);
    await wait(1500);
    for (let t = 0; t < 60 && await page.evaluate(() => window.genesis.r.busy?.() ?? false); t++) await wait(250);
    if (s.after) await page.evaluate((js) => (new Function('r', js))(window.genesis.r), s.after);
    await wait(500);
    const fr = await page.evaluate(() => new Promise((res) => { const ts = []; const tick = (t) => { ts.push(t); if (ts.length < 61) requestAnimationFrame(tick); else res(ts); }; requestAnimationFrame(tick); }));
    const d = fr.slice(1).map((t, i) => t - fr[i]).sort((a, b) => a - b);
    const st = await page.evaluate(() => { const x = window.genesis.r.stats; return x ? `${x.calls} calls ${Math.round(x.triangles / 1000)}k tris` : ''; });
    console.log(`${cam.join(',')} ${JSON.stringify(s).padEnd(60)} median ${d[30].toFixed(1)} ms  ${st}`);
    const extra = await page.evaluate(() => window.__t ? JSON.stringify(window.__t) : ''); if (extra) console.log('  ' + extra);
  }
} finally { await browser.close(); if (server.pid) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']); server.kill(); }
