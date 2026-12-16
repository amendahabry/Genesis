// Runs the game's own benchmark (Graphics → Run the benchmark) headless, in the gallery's summer world, and prints its table:
//   npm run build; node tools/gfx-bench.mjs [--view 1600x900]   (needs test-output/gallery from tools/make-gallery.ts)
// The map is the window less the interface around it; the figures are the in-game ones, from the browser's frame callbacks.
import puppeteer from 'puppeteer-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const args = process.argv.slice(2);
const vi = args.indexOf('--view');
const [VW, VH] = (vi >= 0 ? args[vi + 1] : '1600x900').split('x').map(Number);
const PORT = 4195;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--ignore-gpu-blocklist'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setRequestInterception(true);
  page.on('request', (req) => { const m = req.url().match(/__gallery-(\w+)\.json$/); if (m) req.respond({ status: 200, contentType: 'application/json', body: fs.readFileSync(`test-output/gallery/${m[1]}.json`) }); else req.continue(); });
  await page.setViewport({ width: VW, height: VH });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.click('#t-quick'); await wait(800);
  await page.evaluate(async () => { const t = await (await fetch('/__gallery-summer.json')).text(); window.genesis.importJson(t); window.genesis.setSpeed(0); });
  await wait(1500);
  await page.evaluate(() => document.querySelectorAll('.modal [data-close], .toast').forEach((b) => b.click?.()));
  await page.evaluate(() => window.genesis.open('graphics'));
  await wait(300);
  const t0 = Date.now();
  await page.click('[data-gxa="bench"]');
  await page.waitForSelector('table.gx-bench', { timeout: 600000 });
  console.log(`benchmark took ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  console.log(await page.evaluate(() => [...document.querySelectorAll('table.gx-bench tr')].map((tr) => [...tr.children].map((c) => c.textContent.trim().padEnd(10)).join(' ')).join('\n')));
  console.log(await page.evaluate(() => [...document.querySelectorAll('#gx-bench p')].map((p) => p.textContent.replace(/\s+/g, ' ').trim()).join('\n')));
} finally {
  await browser.close();
  // the whole tree first (killing the shell first would leave vite running, cut off from it), and waited for
  if (process.platform === 'win32' && server.pid) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  server.kill();
}
