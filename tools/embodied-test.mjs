// The Embodied World, Phase 11, in the real app: what must hold when things go wrong or slow. With a model that takes
// a question and never answers, the town goes on being drawn and its days go on; two whose talk waits for an answer
// stand together meanwhile; the graphics context lost (a driver reset) and given back leaves the town drawn as before.
// The model is a stand-in and no voice server runs: nothing here needs the GTX 1050.
//   npx vite build && node tools/embodied-test.mjs [outdir] [seed]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const out = process.argv[2] ?? 'test-output/embodied', seed = process.argv[3] ?? '42', PORT = 4203;
mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
let held = 0;
const fake = createServer((q, r) => {
  r.setHeader('access-control-allow-origin', '*'); r.setHeader('access-control-allow-headers', '*');
  if (q.method === 'OPTIONS') { r.end(); return; }
  if (q.url.endsWith('/chat/completions')) { held++; q.resume(); return; } // taken, never answered
  r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ data: [{ id: 'silent' }] }));
}).listen(0, '127.0.0.1');
await new Promise((r) => fake.once('listening', r));
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 120_000, args: ['--window-size=1280,720', '--ignore-gpu-blocklist'] });
/** How varied a picture is (the mean spread of its colours): a blank or black one has none. */
const VIEW = { left: 190, top: 130, width: 380, height: 250 }; // the 3D view alone, clear of the panels
const view = (f) => sharp(f).extract(VIEW).removeAlpha();
const spread = async (f) => { const s = await sharp(await view(f).png().toBuffer()).stats(); return s.channels.slice(0, 3).reduce((a, c) => a + c.stdev, 0) / 3; };
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((u) => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: true, llmUrl: u, liveDay: 120, speak: false })), `http://127.0.0.1:${fake.address().port}/v1`);
  await page.setViewport({ width: 1280, height: 720 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="town"]'); await page.click('[data-preset="town"]');
  await page.$eval('#nw-seed', (e, s) => { e.value = s; }, seed);
  await page.click('#nw-go');
  await page.waitForFunction(() => window.genesis?.w?.tick >= 360 && window.genesis.speed > 0, { timeout: 120000, polling: 200 });
  await page.evaluate(() => { const g = window.genesis; g.select({ kind: 'settlement', id: g.w.ext.mind.set }); });
  await page.click('#views [data-view="settlement"]'); await page.click('#sp-live');
  await page.evaluate(() => { window.genesis.acc = ((9 - 5) / 17.5) * 0.9; });
  await wait(5000);

  // ── a model that never answers ──
  // a talk opened between two who are up, its first line said; the next is asked for and never comes
  const talk = await page.evaluate(() => {
    const g = window.genesis, M = g.w.ext.mind, L = g.r.life, up = [...L.posed].filter(([id, p]) => p.act !== 'sleep' && !p.inside && M.minds.some((m) => m.id === id && m.awake)).map(([id]) => id);
    const [a, b] = up, id = M.next++;
    M.convs.push({ id, t: g.w.tick, set: M.set, a, b, kind: 'own', topic: 'craft', why: 'a test', lines: [{ who: a, act: 'say', txt: 'The river is high.', h: g.hour }], out: [], sig: 0.3, by: 'model', x: 0, y: 0, live: true, last: g.w.tick });
    return { id, a, b, h: g.hour };
  });
  const seen = await page.evaluate(async (t) => {
    const g = window.genesis, L = g.r.life, fr = []; let on = true, met = 0, apart = 0;
    const f = (x) => { fr.push(x); if (on) requestAnimationFrame(f); }; requestAnimationFrame(f);
    const a0 = g.w.tick + g.acc, t0 = performance.now();
    while (performance.now() - t0 < 14000) { await new Promise((r) => setTimeout(r, 200)); const both = L.posed.get(t.a)?.act === 'talk' && L.posed.get(t.b)?.act === 'talk'; if (both) met++; else if (met) apart++; }
    on = false;
    const d = fr.slice(1).map((x, i) => x - fr[i]).sort((x, y) => x - y);
    return { met, apart, frames: d.length, median: d[d.length >> 1], hours: g.hour - t.h, days: g.w.tick + g.acc - a0, busy: g.cog.service.stats.state };
  }, talk);
  check(held > 0 && seen.busy === 'busy', `the model was asked and has not answered (${held} asked)`);
  check(seen.days > 0.08, `the day goes on meanwhile (${seen.hours.toFixed(1)} hours)`);
  check(seen.median < 50, `and the town is drawn (${seen.frames} frames, median ${seen.median.toFixed(1)} ms)`);
  check(seen.met > 0 && seen.hours > 1.6 && seen.apart === 0, `the two stand together while the answer is awaited (${seen.met} looks together, ${seen.apart} apart, over ${seen.hours.toFixed(1)} hours)`);

  // ── the graphics context lost and given back ──
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); });
  await wait(1500);
  await page.screenshot({ path: `${out}/before.png` });
  const lost = await page.evaluate(async () => {
    const g = window.genesis, gl = g.r.gl.getContext(), x = gl.getExtension('WEBGL_lose_context'), was = g.r;
    x.loseContext(); await new Promise((r) => setTimeout(r, 1000));
    const gone = gl.isContextLost(); x.restoreContext(); await new Promise((r) => setTimeout(r, 6000));
    const n = g.r.gl.getContext();
    return { gone, back: !n.isContextLost(), same: g.r === was, err: n.getError() };
  });
  await page.screenshot({ path: `${out}/after.png` });
  const [s0, s1] = [await spread(`${out}/before.png`), await spread(`${out}/after.png`)];
  const d = await view(`${out}/before.png`).raw().toBuffer(), e = await view(`${out}/after.png`).raw().toBuffer();
  let diff = 0, m0 = 0, m1 = 0; for (let i = 0; i < d.length; i++) { diff += Math.abs(d[i] - e[i]); m0 += d[i]; m1 += e[i]; } diff /= d.length;
  const light = m1 / m0; // as bright as it was: the sky's light is back
  check(lost.gone && lost.back, 'the graphics context was lost, and is back');
  check(s1 > s0 * 0.8 && light > 0.93 && light < 1.07 && diff < 12, `the town is drawn as before (brightness ×${light.toFixed(2)}, spread ${s0.toFixed(1)} → ${s1.toFixed(1)}, mean difference ${diff.toFixed(1)} of 255)`);
} finally {
  await browser.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
  fake.closeAllConnections(); fake.close();
}
if (errors.length) { console.log([...new Set(errors)].slice(0, 8).join('\n')); fails.push('page errors'); }
console.log(fails.length ? `${fails.length} FAILED` : 'all passed');
process.exit(fails.length ? 1 : 0);
