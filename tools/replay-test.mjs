// Drives the replayability features through the real UI: presets and world
// codes in the new-world dialog, then Moments (mark, run on, return) and checks
// that returning replays the identical history. Usage: node tools/replay-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';

const out = process.argv[2] ?? '.';
const PORT = 4183;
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
  await page.evaluate(async () => { localStorage.clear(); await new Promise((r) => { const q = indexedDB.deleteDatabase('genesis-saves'); q.onsuccess = q.onerror = q.onblocked = r; }); });
  await page.click('#t-quick');
  await wait(1000);
  // 1. new-world dialog: preset fills the form; a world code recreates settings
  await page.evaluate(() => window.genesis.open('new'));
  await wait(300);
  await page.click('[data-preset="strife"]');
  const tribes = await page.$eval('#nw-tribes', (e) => e.value);
  const aggr = await page.$eval('#nw-aggr', (e) => e.value);
  check(tribes === '12' && +aggr === 1.8, `Age of Strife preset filled the form (peoples ${tribes}, temper ${aggr})`);
  await page.screenshot({ path: `${out}/r1-newworld.png` });
  const code = 'G1.Codex.abc123.128x80.5.0.120.50.50.25.-40.1.100';
  await page.type('#nw-code', code);
  await page.click('#nw-usecode');
  const seed = await page.$eval('#nw-seed', (e) => e.value);
  check(seed === String(parseInt('abc123', 36)), 'world code filled the seed');
  await page.click('#nw-go');
  await wait(1500);
  const made = await page.evaluate(() => { const g = window.genesis; return { code: document.querySelector('.codebox')?.textContent, s: g.w.settings }; });
  check(made.code === code, `the new world's code matches the one pasted (${made.code})`);
  check(made.s.aggression === 0.25 && made.s.startEra === 1 && made.s.climate === -0.4, 'starting conditions applied');
  check(await page.evaluate(() => window.genesis.w.factions.every((f) => f.techs.length >= 5)), 'Bronze Age start: peoples know the Stone Age');

  // 2. moments: mark one, run on, return, and the same future unfolds
  await page.keyboard.press('Space');
  await page.keyboard.press('5');
  await wait(4000);
  await page.keyboard.press('Space');
  await wait(200);
  await page.keyboard.press('y');
  await wait(500);
  await page.click('#mo-mark');
  await wait(1500);
  const t0 = await page.evaluate(() => window.genesis.w.tick);
  const rows = await page.$$eval('[data-go]', (b) => b.length);
  check(rows >= 1, `marked a moment (${rows} listed)`);
  await page.screenshot({ path: `${out}/r2-moments.png` });
  await page.keyboard.press('Escape');
  const runTo = async (tick) => page.evaluate((tick) => { const g = window.genesis; g.setSpeed(0); while (g.w.tick < tick) g.w.step(); return { tick: g.w.tick, pop: g.w.citizens.length, ev: g.w.events.slice(-5).map((e) => e.txt).join('|') }; }, tick);
  const first = await runTo(t0 + 600);
  await page.keyboard.press('y');
  await wait(600);
  await page.evaluate((t0) => { const b = [...document.querySelectorAll('[data-go]')].find((x) => x.dataset.go.includes(`:${t0}:`)); b.click(); }, t0);
  await wait(1500);
  check(await page.evaluate(() => window.genesis.w.tick) === t0, 'returned to the marked moment');
  const again = await runTo(t0 + 600);
  check(JSON.stringify(first) === JSON.stringify(again), 'returning replays the identical history');
} catch (e) {
  errors.push('REPLAY TEST FAILED: ' + (e?.stack ?? e));
} finally {
  console.log('errors:', errors.length ? '\n' + errors.join('\n') : 'none');
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  await browser.close();
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']); else server.kill();
  await new Promise((r) => setTimeout(r, 400));
  process.exit(fails.length || errors.length ? 1 : 0);
}
