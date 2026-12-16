// Renders a camera path (saved from photo mode) over a saved world as numbered PNG frames, for a video tool:
// Remotion (an image sequence through <Img> and staticFile, or ffmpeg) or HyperFrames (an image sequence clip).
//   npm run build
//   node tools/render-path.mjs <world.json> <path.json> <outdir> [--fps 30] [--width 1920] [--view 1920x1080] [--overlay]
// <world.json>: a world saved from the game (Saves and files → Export). <path.json>: "⤓ Save path" in photo mode.
// --width: the frames' width in pixels (the height follows the view's shape); --view: the browser window it is framed in.
// --overlay: with the map's names and markers. The world stays paused: the frames show one moment of its history,
// with the path's hours of the picture's clock. Writes frame-00001.png… and manifest.json.
import puppeteer from 'puppeteer-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const valued = new Set(['--fps', '--width', '--view']);
const [worldFile, pathFile, out] = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
if (!worldFile || !pathFile || !out) { console.log('usage: node tools/render-path.mjs <world.json> <path.json> <outdir> [--fps 30] [--width 1920] [--view 1920x1080] [--overlay]'); process.exit(1); }
const fps = +opt('fps', '30');
const width = +opt('width', '1920');
const [VW, VH] = opt('view', '1920x1080').split('x').map(Number);
const overlay = args.includes('--overlay');
const camPath = JSON.parse(fs.readFileSync(pathFile, 'utf8'));
if (camPath.format !== 'genesis-camera-path' || !(camPath.keys?.length >= 2)) { console.log('not a camera path with two keys or more'); process.exit(1); }
const seconds = (camPath.keys.length - 1) * camPath.secondsPerKey;
const total = Math.max(1, Math.round(seconds * fps) + 1);
fs.mkdirSync(out, { recursive: true });

const PORT = 4197;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--ignore-gpu-blocklist'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setRequestInterception(true);
  page.on('request', (req) => { if (req.url().endsWith('/__render-world.json')) req.respond({ status: 200, contentType: 'application/json', body: fs.readFileSync(worldFile) }); else req.continue(); });
  await page.setViewport({ width: VW, height: VH });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.click('#t-quick'); await wait(800);
  await page.evaluate(async () => { const t = await (await fetch('/__render-world.json')).text(); window.genesis.importJson(t); window.genesis.setSpeed(0); });
  await wait(800);
  await page.evaluate(() => document.querySelectorAll('.modal [data-close], .toast').forEach((b) => b.click?.()));
  const engine = await page.evaluate((p) => { const g = window.genesis; g.photo.show(); g.photo.path = p; return g.r.engine; }, camPath);
  for (let i = 0; i < total; i++) {
    const sec = i / fps;
    await page.evaluate((s) => { const g = window.genesis; g.photo.applyAt(s); for (let k = 0; k < 3; k++) g.r.draw(performance.now()); }, sec);
    const w0 = Date.now();
    while (Date.now() - w0 < 15000 && await page.evaluate(() => window.genesis.r.busy?.() ?? false)) await wait(100);
    const url = await page.evaluate((s, w, ov) => { const g = window.genesis; g.photo.applyAt(s); return g.r.capture(w, ov).toDataURL('image/png'); }, sec, width, overlay);
    fs.writeFileSync(path.join(out, `frame-${String(i + 1).padStart(5, '0')}.png`), Buffer.from(url.split(',')[1], 'base64'));
    if (i % 10 === 0 || i === total - 1) console.log(`frame ${i + 1} of ${total} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  const size = await page.evaluate((w, ov) => { const c = window.genesis.r.capture(w, ov); return [c.width, c.height]; }, width, overlay);
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ made: 'tools/render-path.mjs', engine, fps, frames: total, width: size[0], height: size[1], pattern: 'frame-%05d.png', seconds, overlay, world: camPath.world, path: camPath }, null, 1));
  console.log(`${total} frames, ${size[0]}×${size[1]} at ${fps} fps, in ${out}`);
} finally {
  await browser.close();
  // the whole tree first (killing the shell first would leave vite running, cut off from it), and waited for
  if (process.platform === 'win32' && server.pid) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  server.kill();
}
