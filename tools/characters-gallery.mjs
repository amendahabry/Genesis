// Pictures of the people of a town (characters.html, served by the dev server): the line-up of its thinking
// people at what their days hold, close views of each half, one family, one person at seven ages, and faces.
//   node tools/characters-gallery.mjs [outdir] [seed] [days]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output/characters', seed = process.argv[3] ?? '42', days = process.argv[4] ?? '900';
mkdirSync(out, { recursive: true });
const PORT = 4195;
try { const r = await fetch(`http://localhost:${PORT}/`); if (r) { console.log(`port ${PORT} is in use: stop the server there first`); process.exit(1); } } catch { /* free */ }
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { shell: true });
for (let k = 0; k < 80; k++) { try { const r = await fetch(`http://localhost:${PORT}/characters.html`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 300_000, args: ['--window-size=1600,900', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] });
const errors = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 900 });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/characters.html?seed=${seed}&days=${days}`, { waitUntil: 'load', timeout: 240_000 });
  await page.waitForFunction(() => window.__gallery?.ready, { timeout: 240_000, polling: 200 });
  const info = await page.evaluate(() => window.__gallery);
  writeFileSync(`${out}/people.json`, JSON.stringify(info, null, 1));
  console.log(`${info.n} people shown; triangles each: ${info.people.map((p) => p.tris).join(', ')}`);
  const shot = async (view, name, focus = -1, wait = 900) => { await page.evaluate((v, f) => window.__gallery.view(v, f), view, focus); await new Promise((r) => setTimeout(r, wait)); await page.screenshot({ path: `${out}/${name}.png` }); };
  for (const v of ['lineup', 'left', 'right', 'family', 'aging', 'faces']) await shot(v, v);
  for (const i of [0, 1, 2, 3, 5, 7, 10, 22]) if (i < info.n) await shot('face', `face-${i}`, i);
  // the same moment a second later, to see the motion
  await shot('left', 'left-later', -1, 1300);
  // frame rate with everyone moving
  const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else r((n * 1000) / (performance.now() - t0)); }; requestAnimationFrame(f); }));
  console.log(`frame rate with ${info.n} people: ${fps.toFixed(1)} fps`);
} finally {
  await browser.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
  console.log(errors.length ? `errors: ${errors.join(' | ')}` : 'no page errors');
}
