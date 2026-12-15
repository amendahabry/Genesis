// Rendering under active simulation load: loads populated worlds (made by
// tools/make-load-world.ts) into the real app in Edge, runs them at each speed
// and measures frame times and simulated days per second.
// Usage: node tools/load-test.mjs [sizes] [dir] [--json out.json]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const sizes = (process.argv[2] ?? '5000,10000').split(',');
const dir = process.argv[3] ?? 'test-output';
const jsonArg = process.argv.indexOf('--json');
const PORT = 4184;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
const rows = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const page = await browser.newPage();
  // these tests drive the app directly: no welcome screen or tour
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const m = req.url().match(/__load-(\d+)\.json$/);
    if (m) req.respond({ status: 200, contentType: 'application/json', body: fs.readFileSync(`${dir}/load-${m[1]}.json`) });
    else req.continue();
  });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  await page.click('#t-quick');
  await wait(800);
  for (const n of sizes) {
    await page.evaluate(async (n) => { const t = await (await fetch(`/__load-${n}.json`)).text(); window.genesis.importJson(t); window.genesis.setSpeed(0); }, n);
    await wait(800);
    for (const [view, zoom] of [['world', 0], ['town', 14]]) {
      await page.evaluate((zoom) => { const g = window.genesis; if (!zoom) { g.r.fit(); return; } const s = g.w.settlements.slice().sort((a, b) => b._pop - a._pop)[0]; g.focusOn(s.x, s.y, undefined, true); g.r.cam.zoom = zoom; }, zoom);
      for (const speed of [0, 3, 5]) {
        await page.evaluate((sp) => window.genesis.setSpeed(sp), speed);
        await wait(1200);
        const r = await page.evaluate(() => new Promise((res) => {
          const g = window.genesis; const t0 = g.w.tick; const ts = []; let n = 0;
          const tick = (t) => { ts.push(t); if (++n < 150) requestAnimationFrame(tick); else res({ ts, days: g.w.tick - t0, pop: g.w.citizens.length, simMs: g.simMs, renderMs: g.renderMs }); };
          requestAnimationFrame(tick);
        }));
        const d = r.ts.slice(1).map((t, i) => t - r.ts[i]).sort((a, b) => a - b);
        const secs = (r.ts[r.ts.length - 1] - r.ts[0]) / 1000;
        const row = { size: +n, pop: r.pop, view, speed, medianMs: +d[d.length >> 1].toFixed(1), p95Ms: +d[Math.floor(d.length * 0.95)].toFixed(1), fps: +(d.length / secs).toFixed(1), daysPerSec: +(r.days / secs).toFixed(1), simMs: +r.simMs.toFixed(1), renderMs: +r.renderMs.toFixed(1) };
        rows.push(row);
        console.log(`${String(n).padStart(6)} pop ${String(row.pop).padStart(5)} ${view.padEnd(5)} speed ${speed}: frame median ${row.medianMs} ms, p95 ${row.p95Ms} ms, ${row.fps} fps, ${row.daysPerSec} days/s (sim ${row.simMs} ms + draw/UI ${row.renderMs} ms per frame)`);
      }
      await page.evaluate(() => window.genesis.setSpeed(0));
    }
  }
} catch (e) {
  errors.push('LOAD TEST FAILED: ' + (e?.stack ?? e));
} finally {
  if (jsonArg > 0) fs.writeFileSync(process.argv[jsonArg + 1], JSON.stringify({ date: new Date().toISOString(), rows }, null, 2));
  console.log('errors:', errors.length ? '\n' + errors.join('\n') : 'none');
  await browser.close();
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']); else server.kill();
  await new Promise((r) => setTimeout(r, 400));
  process.exit(errors.length ? 1 : 0);
}
