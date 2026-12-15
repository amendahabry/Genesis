// Visual tour: runs a world, then visits several zoom levels and seasons,
// taking screenshots and measuring real frame times (rendering only, sim paused
// and at speed). Usage: node tools/visual-tour.mjs [outdir] [seconds]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';

const out = process.argv[2] ?? '.';
const secs = +(process.argv[3] ?? 40);
const server = spawn('npx', ['vite', 'preview', '--port', '4180', '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch('http://localhost:4180/'); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const page = await browser.newPage();
  // these tools drive the app directly: no welcome screen or tour
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:4180/', { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  await page.click('#t-quick');
  await wait(1200);
  await page.keyboard.press('5');
  await wait(secs * 1000);
  await page.keyboard.press('Space'); // pause: the shots below measure rendering alone
  const fps = async (label) => {
    const r = await page.evaluate(() => new Promise((res) => {
      const ts = []; let n = 0;
      const tick = (t) => { ts.push(t); if (++n < 90) requestAnimationFrame(tick); else res(ts); };
      requestAnimationFrame(tick);
    }));
    const d = r.slice(1).map((t, i) => t - r[i]).sort((a, b) => a - b);
    console.log(`${label.padEnd(26)} median frame ${d[Math.floor(d.length / 2)].toFixed(1)} ms, p95 ${d[Math.floor(d.length * 0.95)].toFixed(1)} ms`);
  };
  const shot = async (name, setup, settle = 900) => {
    await page.evaluate(setup);
    await wait(settle);
    await page.screenshot({ path: `${out}/${name}.png` });
    await fps(name);
  };
  const info = await page.evaluate(() => { const g = window.genesis; return { year: g.w.year, season: g.w.season, pop: g.w.citizens.length, sets: g.w.settlements.length }; });
  console.log('world', JSON.stringify(info));
  await shot('v1-world', () => { const g = window.genesis; g.r.stopCamera(); g.r.fit(); g.setMode('terrain'); g.select({ kind: 'world' }); });
  await shot('v2-political-far', () => { const g = window.genesis; g.setMode('political'); });
  await shot('v3-mid', () => { const g = window.genesis; g.setMode('terrain'); const s = g.w.settlements.slice().sort((a, b) => b._pop - a._pop)[0]; g.focusOn(s.x, s.y, undefined, true); g.r.cam.zoom = 7; });
  await shot('v4-town', () => { const g = window.genesis; const s = g.w.settlements.slice().sort((a, b) => b._pop - a._pop)[0]; g.focusOn(s.x, s.y, undefined, true); g.r.cam.zoom = 16; });
  await shot('v5-street', () => { const g = window.genesis; const s = g.w.settlements.slice().sort((a, b) => b._pop - a._pop)[0]; g.focusOn(s.x + 1, s.y + 1, undefined, true); g.r.cam.zoom = 30; });
  // run at speed while zoomed in (sim + render together)
  await page.keyboard.press('3');
  await wait(800);
  await fps('town, running at speed 3');
  // move to winter
  await page.keyboard.press('5');
  for (let k = 0; k < 40; k++) { const s = await page.evaluate(() => window.genesis.w.season); if (s === 'Winter') break; await wait(500); }
  await page.keyboard.press('Space');
  await shot('v6-winter-far', () => { const g = window.genesis; g.r.fit(); g.setMode('terrain'); });
  await shot('v7-winter-town', () => { const g = window.genesis; const s = g.w.settlements.slice().sort((a, b) => b._pop - a._pop)[0]; g.focusOn(s.x, s.y, undefined, true); g.r.cam.zoom = 12; });
  // smooth zoom actually animates
  const z0 = await page.evaluate(() => window.genesis.r.cam.zoom);
  await page.mouse.move(900, 500);
  await page.mouse.wheel({ deltaY: -400 });
  await wait(60);
  const z1 = await page.evaluate(() => window.genesis.r.cam.zoom);
  await wait(900);
  const z2 = await page.evaluate(() => window.genesis.r.cam.zoom);
  console.log(`smooth zoom: ${z0.toFixed(2)} -> ${z1.toFixed(2)} (60 ms) -> ${z2.toFixed(2)} (settled)`);
} catch (e) {
  errors.push('TOUR FAILED: ' + (e?.stack ?? e));
} finally {
  console.log('errors:', errors.length ? '\n' + errors.join('\n') : 'none');
  await browser.close();
  // on Windows the shell's child (vite) survives server.kill(): end the whole tree
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']); else server.kill();
  await new Promise((r) => setTimeout(r, 400));
  process.exit(0);
}
