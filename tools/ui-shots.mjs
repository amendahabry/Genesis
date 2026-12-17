// Screenshots of the interface for review: the title (with its moving backdrop), the loading screen,
// the main view at several widths (and whether the top bar fits), a realm, a town, the relations and
// realms dialogs, the minimal interface, and the title over a game's world (checking the camera is
// restored on Continue). Serves dist (run `npm run build` first).
// Usage: node tools/ui-shots.mjs [outdir] [seed,seed,…]   (with seeds: only the title backdrop for each seed)
import puppeteer from 'puppeteer-core';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? 'test-output/ui'; const seeds = (process.argv[3] ?? '').split(',').filter(Boolean);
mkdirSync(out, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', '4196', '--strictPort', '--bypass-lock'], { shell: true });
await new Promise((r) => setTimeout(r, 2500));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  for (const s of seeds) {
    await page.goto(`http://localhost:4196/?backdrop=${s}`, { waitUntil: 'networkidle0' });
    await wait(9000);
    await page.screenshot({ path: `${out}/seed-${s}.png` });
  }
  if (seeds.length) throw new Error('done');
  await page.goto('http://localhost:4196/', { waitUntil: 'networkidle0' });
  await page.screenshot({ path: `${out}/t0-title-early.png` });
  await wait(8000);
  await page.screenshot({ path: `${out}/t1-title.png` });
  await wait(12000);
  await page.screenshot({ path: `${out}/t2-title-later.png` });
  await page.click('#t-quick');
  await wait(30);
  await page.screenshot({ path: `${out}/t3-loading.png` });
  await wait(2500);
  await page.keyboard.press('Space');
  await page.screenshot({ path: `${out}/u1-main.png` });
  for (const W of [1280, 1440, 1720, 1920, 2560]) {
    await page.setViewport({ width: W, height: 1000 }); await wait(300);
    const o = await page.evaluate(() => { const t = document.getElementById('topbar'); const nav = document.querySelector('.topnav'); const last = nav.lastElementChild.getBoundingClientRect(); return { sw: t.scrollWidth, cw: t.clientWidth, lastRight: Math.round(last.right), tools: document.getElementById('tools').scrollWidth - document.getElementById('tools').clientWidth }; });
    console.log('width', W, JSON.stringify(o));
    if (W === 1280) await page.screenshot({ path: `${out}/u0-1280.png` });
  }
  await page.setViewport({ width: 1720, height: 1000 }); await wait(300);
  await page.evaluate(() => { const g = window.genesis; const f = g.w.factions.filter((x) => !x.dead).sort((a, b) => b._pop - a._pop)[0]; g.r.fit(); g.setMode('political'); g.select({ kind: 'faction', id: f.id }, true); });
  await wait(900);
  await page.screenshot({ path: `${out}/u2-political.png` });
  await page.evaluate(() => { const g = window.genesis; const s = g.w.settlements.slice().sort((a, b) => b._pop - a._pop)[0]; g.setMode('terrain'); g.select({ kind: 'settlement', id: s.id }, true); });
  await wait(900);
  await page.screenshot({ path: `${out}/u3-town.png` });
  await page.keyboard.press('r'); await wait(500);
  await page.screenshot({ path: `${out}/u4-relations.png` });
  await page.keyboard.press('Escape'); await wait(200);
  await page.keyboard.press('c'); await wait(400);
  await page.click('[data-htab="realms"]'); await wait(300);
  await page.screenshot({ path: `${out}/u5-realms.png` });
  await page.keyboard.press('Escape'); await wait(200);
  await page.keyboard.press('z'); await wait(500);
  await page.screenshot({ path: `${out}/u6-hudmin.png` });
  await page.keyboard.press('z'); await wait(300);
  await page.evaluate(() => window.genesis.toTitle()); await wait(6000);
  await page.screenshot({ path: `${out}/u7-title-live.png` });
  const cam0 = await page.evaluate(() => ({ ...window.genesis.titleKeep.cam }));
  await page.click('#t-cont'); await wait(800);
  const cam1 = await page.evaluate(() => ({ ...window.genesis.r.cam }));
  console.log('cam restored', JSON.stringify(cam0) === JSON.stringify(cam1), JSON.stringify(cam0), JSON.stringify(cam1));
  await page.screenshot({ path: `${out}/u8-continued.png` });
} catch (e) { if (e.message !== 'done') throw e; } finally {
  console.log('errors:', errors.length ? errors.join('\n') : 'none');
  await browser.close();
  spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  server.kill();
}
