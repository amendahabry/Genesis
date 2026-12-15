// CPU-profiles the running app on a loaded world: which functions take the
// frame time. Usage: node tools/profile-frames.mjs <size> <speed> <view: world|town> [dir]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const [size = '10000', speed = '0', view = 'world', dir = 'test-output'] = process.argv.slice(2);
const PORT = 4185;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const page = await browser.newPage();
  // these tools drive the app directly: no welcome screen or tour
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  await page.setRequestInterception(true);
  page.on('request', (req) => { const m = req.url().match(/__load-(\d+)\.json$/); if (m) req.respond({ status: 200, contentType: 'application/json', body: fs.readFileSync(`${dir}/load-${m[1]}.json`) }); else req.continue(); });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.click('#t-quick');
  await wait(800);
  await page.evaluate(async (n) => { const t = await (await fetch(`/__load-${n}.json`)).text(); window.genesis.importJson(t); window.genesis.setSpeed(0); }, size);
  await page.evaluate((view) => { const g = window.genesis; if (view === 'world') { g.r.fit(); return; } const s = g.w.settlements.slice().sort((a, b) => b._pop - a._pop)[0]; g.focusOn(s.x, s.y, undefined, true); g.r.cam.zoom = 14; }, view);
  await page.evaluate((sp) => window.genesis.setSpeed(+sp), speed);
  await wait(1500);
  const cdp = await page.createCDPSession();
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  await wait(4000);
  const { profile } = await cdp.send('Profiler.stop');
  // self time per function
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dts = profile.timeDeltas;
  profile.samples.forEach((id, i) => { const n = byId.get(id); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) ?? 0) + (dts[i] ?? 0)); });
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  console.log(`size ${size} speed ${speed} view ${view}: top self time (of ${(total / 1000).toFixed(0)} ms sampled)`);
  for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(`${(100 * v / total).toFixed(1).padStart(5)}%  ${k}`);
} catch (e) {
  console.log('PROFILE FAILED:', e?.stack ?? e);
} finally {
  await browser.close();
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']); else server.kill();
  await new Promise((r) => setTimeout(r, 400));
  process.exit(0);
}
