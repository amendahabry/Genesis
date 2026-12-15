// Drives divine powers through the real UI: paints an island by dragging,
// raises a mountain, carves a river, founds and razes towns, then undoes with
// Ctrl+Z and checks the world really came back. Usage: node tools/powers-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';

const out = process.argv[2] ?? '.';
const PORT = 4182;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
const fails = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
try {
  const page = await browser.newPage();
  // these tests drive the app directly: no welcome screen or tour
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  await page.click('#t-quick');
  await wait(1200);
  await page.keyboard.press('5');
  await wait(12000);
  await page.keyboard.press('Space');
  const landCount = () => page.evaluate(() => { const T = window.genesis.w.T; let n = 0; for (let i = 0; i < T.N; i++) if (T.land(i)) n++; return n; });
  // screen position of a world point
  const scr = (x, y) => page.evaluate((x, y) => { const g = window.genesis; const p = g.r.toScreen(x, y); const rect = document.getElementById('map').getBoundingClientRect(); return { x: rect.left + p.x, y: rect.top + p.y }; }, x, y);

  // 1. paint an island across open sea by dragging
  const sea = await page.evaluate(() => {
    const g = window.genesis, T = g.w.T;
    for (let y = 8; y < T.H - 8; y += 2) for (let x = 8; x < T.W - 20; x += 2) {
      let ok = true;
      for (let dy = -7; dy <= 7 && ok; dy++) for (let dx = -7; dx <= 19 && ok; dx++) if (T.land(T.idx(x + dx, y + dy))) ok = false;
      if (ok) return { x: x + 0.5, y: y + 0.5 };
    }
    return null;
  });
  check(!!sea, 'found open sea');
  if (sea) {
    await page.evaluate((s) => { const g = window.genesis; g.focusOn(s.x + 6, s.y, undefined, true); g.r.cam.zoom = 9; }, sea);
    await wait(300);
    await page.click('[data-power="island"]');
    const before = await landCount();
    const a = await scr(sea.x, sea.y), b = await scr(sea.x + 12, sea.y);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let k = 1; k <= 12; k++) { await page.mouse.move(a.x + (b.x - a.x) * k / 12, a.y); await wait(60); }
    await page.mouse.up();
    await wait(400);
    const after = await landCount();
    check(after - before > 60, `painted island added ${after - before} land tiles`);
    await page.screenshot({ path: `${out}/p1-island.png` });
    // 2. undo restores the sea
    await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
    await wait(500);
    check(await landCount() === before, 'Ctrl+Z removed the island');
  }

  // 3. mountain and river near the biggest town
  const town = await page.evaluate(() => { const s = window.genesis.w.settlements.slice().sort((a, b) => b._pop - a._pop)[0]; return { x: s.x, y: s.y, id: s.id, name: s.name }; });
  await page.evaluate((t) => { const g = window.genesis; g.focusOn(t.x, t.y, undefined, true); g.r.cam.zoom = 10; }, town);
  await wait(300);
  await page.click('[data-power="mountain"]');
  let p = await scr(town.x + 6, town.y - 4);
  await page.mouse.click(p.x, p.y);
  await wait(200);
  await page.click('[data-power="river"]');
  p = await scr(town.x + 6, town.y - 3);
  const riversBefore = await page.evaluate(() => window.genesis.w.T.river.reduce((a, b) => a + b, 0));
  await page.mouse.click(p.x, p.y);
  await wait(300);
  const riversAfter = await page.evaluate(() => window.genesis.w.T.river.reduce((a, b) => a + b, 0));
  check(riversAfter > riversBefore, `river carved (${riversAfter - riversBefore} tiles)`);
  await page.screenshot({ path: `${out}/p2-mountain-river.png` });

  // 4. found a town, then raze the biggest one
  await page.click('[data-power="settle"]');
  const spot = await page.evaluate((t) => {
    const g = window.genesis, w = g.w, T = w.T;
    for (let r = 6; r < 16; r++) for (let a = 0; a < 24; a++) {
      const x = t.x + Math.cos(a / 24 * 6.283) * r, y = t.y + Math.sin(a / 24 * 6.283) * r;
      if (!T.inb(Math.floor(x), Math.floor(y)) || !T.land(T.idx(Math.floor(x), Math.floor(y))) || T.biome[T.idx(Math.floor(x), Math.floor(y))] === 7) continue;
      if (!w.settlements.some((o) => Math.hypot(o.x - x, o.y - y) < 4)) return { x, y };
    }
    return null;
  }, town);
  const nSets = await page.evaluate(() => window.genesis.w.settlements.length);
  if (spot) { p = await scr(spot.x, spot.y); await page.mouse.click(p.x, p.y); await wait(300); }
  check(spot && (await page.evaluate(() => window.genesis.w.settlements.length)) === nSets + 1, 'a town was founded by divine sign');
  await page.click('[data-power="raze"]');
  p = await scr(town.x, town.y);
  await page.mouse.click(p.x, p.y);
  await wait(400);
  check(!(await page.evaluate((id) => window.genesis.w.sById.has(id), town.id)), `${town.name} was razed`);
  await page.screenshot({ path: `${out}/p3-razed.png` });
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await wait(600);
  check(await page.evaluate((id) => window.genesis.w.sById.has(id), town.id), `undo brought ${town.name} back`);
  // the world keeps running after all that
  await page.keyboard.press('3');
  await wait(4000);
  const st = await page.evaluate(() => ({ year: window.genesis.w.year, pop: window.genesis.w.citizens.length }));
  check(st.pop > 0, `world still running: year ${st.year}, pop ${st.pop}`);
  await page.screenshot({ path: `${out}/p4-after.png` });
} catch (e) {
  errors.push('POWERS TEST FAILED: ' + (e?.stack ?? e));
} finally {
  console.log('errors:', errors.length ? '\n' + errors.join('\n') : 'none');
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  await browser.close();
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']); else server.kill();
  await new Promise((r) => setTimeout(r, 400));
  process.exit(fails.length || errors.length ? 1 : 0);
}
