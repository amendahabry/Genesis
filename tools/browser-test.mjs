// Drives the built app in headless Edge: quick-starts a world, runs it at speed,
// exercises selection, map modes, dialogs and save/load, and captures screenshots
// plus any console errors. Usage: node tools/browser-test.mjs [outdir] [seconds]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';

const out = process.argv[2] ?? '.';
const secs = +(process.argv[3] ?? 20);
const server = spawn('npx', ['vite', 'preview', '--port', '4179', '--strictPort', '--bypass-lock'], { shell: true });
await new Promise((r) => setTimeout(r, 2500));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
try {
  const page = await browser.newPage();
  // these tests drive the app directly: no welcome screen or tour
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}\n${e.stack}`));
  await page.goto('http://localhost:4179/', { waitUntil: 'networkidle0' });
  await page.screenshot({ path: `${out}/0-title.png` });
  await page.evaluate(() => { localStorage.clear(); });
  await page.click('#t-quick');
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: `${out}/1-start.png` });
  await page.keyboard.press('5');
  await new Promise((r) => setTimeout(r, secs * 1000));
  await page.keyboard.press('Space');
  const info = await page.evaluate(() => { const g = window.genesis; return { year: g.w.year, pop: g.w.citizens.length, sets: g.w.settlements.length, tps: g.tps }; });
  console.log('state', JSON.stringify(info));
  await page.screenshot({ path: `${out}/2-running.png` });
  // select the biggest settlement and zoom in
  await page.evaluate(() => { const g = window.genesis; const s = g.w.settlements.slice().sort((a, b) => b._pop - a._pop)[0]; g.focusOn(s.x, s.y); g.r.cam.zoom = 18; g.select({ kind: 'settlement', id: s.id }, true); });
  await new Promise((r) => setTimeout(r, 800));
  await page.screenshot({ path: `${out}/3-settlement.png` });
  await page.evaluate(() => { const g = window.genesis; const c = g.w.citizens.slice().sort((a, b) => b.renown - a.renown)[0]; g.select({ kind: 'citizen', id: c.id }, true); });
  await new Promise((r) => setTimeout(r, 800));
  await page.screenshot({ path: `${out}/4-citizen.png` });
  // bookmark the citizen and open their family tree
  // (locators retry when the inspector is rebuilt under the click: it refreshes twice a second while the world runs)
  await page.locator('[data-act="mark"]').click();
  await page.locator('[data-act="tree"]').click();
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({ path: `${out}/4b-family.png` });
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const g = window.genesis; g.r.fit(); g.setMode('political'); const f = g.w.factions.find((x) => !x.dead); g.select({ kind: 'faction', id: f.id }, true); });
  await new Promise((r) => setTimeout(r, 800));
  await page.screenshot({ path: `${out}/5-political.png` });
  // the government section and a ruling house
  await page.evaluate(() => { const g = window.genesis; const fs = g.w.factions.filter((x) => !x.dead).sort((a, b) => b._pop - a._pop); const f = fs.find((x) => x.form !== 'republic') ?? fs[0]; g.select({ kind: 'faction', id: f.id }, true); });
  await new Promise((r) => setTimeout(r, 500));
  await page.evaluate(() => document.querySelector('.sec h3')?.closest('#ins-body') && document.querySelector('#ins-body [data-dyn]')?.scrollIntoView());
  await page.screenshot({ path: `${out}/5b-government.png` });
  if (await page.$('#ins-body [data-dyn]')) {
    await page.click('#ins-body [data-dyn]');
    await new Promise((r) => setTimeout(r, 500));
    await page.screenshot({ path: `${out}/5c-house.png` });
    await page.keyboard.press('Escape');
  }
  // the history dialog, tab by tab
  await page.keyboard.press('c');
  await new Promise((r) => setTimeout(r, 500));
  if (await page.$('.why')) { await page.click('.why'); await new Promise((r) => setTimeout(r, 200)); }
  await page.screenshot({ path: `${out}/6-history-chronicle.png` });
  for (const t of ['timeline', 'wars', 'realms', 'legends', 'search']) {
    await page.click(`[data-htab="${t}"]`);
    await new Promise((r) => setTimeout(r, 300));
    if (t === 'wars' && await page.$('.war summary')) await page.click('.war summary');
    if (t === 'search') { await page.type('#hs-q', 'war'); await new Promise((r) => setTimeout(r, 400)); }
    await page.screenshot({ path: `${out}/6-history-${t}.png` });
  }
  await page.keyboard.press('Escape');
  for (const [k, name] of [['g', 'charts'], ['t', 'tech'], ['r', 'diplo'], ['p', 'people']]) {
    await page.keyboard.press(k);
    await new Promise((r) => setTimeout(r, 700));
    await page.screenshot({ path: `${out}/6-${name}.png` });
    await page.keyboard.press('Escape');
  }
  for (const m of ['fertility', 'trade', 'religion', 'mood', 'resources']) { await page.evaluate((m) => window.genesis.setMode(m), m); await new Promise((r) => setTimeout(r, 300)); }
  await page.screenshot({ path: `${out}/7-resources.png` });
  // powers
  await page.evaluate(() => { const g = window.genesis; const s = g.w.settlements[0]; g.setPower('meteor'); const p = g.r.toScreen(s.x + 2, s.y); g.mapClick(p.x, p.y); g.setPower('plague'); g.mapClick(g.r.toScreen(s.x, s.y).x, g.r.toScreen(s.x, s.y).y); g.setPower('tribe'); g.setPower('inspect'); });
  // save & reload roundtrip
  const pre = await page.evaluate(async () => { const g = window.genesis; g.setSpeed(0); const r = { tick: g.w.tick, pop: g.w.citizens.length, sets: g.w.settlements.length }; await g.autosave(false); await g.loadId('autosave'); g.setSpeed(0); return r; });
  const info2 = await page.evaluate(() => { const g = window.genesis; return { tick: g.w.tick, pop: g.w.citizens.length, sets: g.w.settlements.length }; });
  console.log('saved   ', JSON.stringify(pre));
  console.log('reloaded', JSON.stringify(info2));
  if (JSON.stringify(pre) !== JSON.stringify(info2)) errors.push('save/load roundtrip changed the world');
  await page.keyboard.press('2');
  await new Promise((r) => setTimeout(r, 2000));
  await page.screenshot({ path: `${out}/8-after-load.png` });
} catch (e) {
  errors.push('TEST STEP FAILED: ' + (e?.stack ?? e));
} finally {
  console.log('errors:', errors.length ? '\n' + errors.join('\n') : 'none');
  await browser.close();
  // on Windows the shell's child (vite) survives server.kill(): end the whole tree
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']); else server.kill();
  await new Promise((r) => setTimeout(r, 400));
  process.exit(0);
}
