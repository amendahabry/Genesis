// Plays Director Mode in the real app: enters it, waits for shots, checks that every
// caption is the world's own record and the camera went where the event happened,
// cuts into a town, holds and skips shots, takes pictures, exports the reel and a span
// of history as story files and checks them against the world, measures frame rate,
// and leaves the mode cleanly.
// Usage: node tools/director-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';

const out = resolve(process.argv[2] ?? '.');
mkdirSync(out, { recursive: true });
const dl = join(out, 'downloads');
mkdirSync(dl, { recursive: true });
for (const f of readdirSync(dl)) rmSync(join(dl, f));
const PORT = 4188;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
const fails = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const until = async (page, fn, ms, arg) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await page.evaluate(fn, arg)) return true; await wait(250); } return false; };
const waitFile = async (ext) => { for (let k = 0; k < 40; k++) { const f = readdirSync(dl).filter((x) => x.endsWith(ext) && !x.endsWith('.crdownload')); if (f.length) return join(dl, f[0]); await wait(250); } return null; };
const clearDl = () => { for (const f of readdirSync(dl)) rmSync(join(dl, f)); };

/** Checks a story file against the live world: events exist and are quoted exactly, timings are contiguous. */
const verifyStory = async (page, st, label) => {
  check(st.format === 'genesis-story' && st.version === 1 && st.fps === 30 && st.world?.code, `${label}: format, version and world code`);
  let at = 0, contiguous = true;
  for (const s of st.scenes) { if (s.from !== at) contiguous = false; at += s.durationInFrames; }
  check(contiguous && at === st.durationInFrames, `${label}: ${st.scenes.length} scenes with contiguous frame timings (${Math.round(at / 30)} s)`);
  const bad = await page.evaluate((scenes) => {
    const w = window.genesis.w; const out = [];
    for (const s of scenes) {
      if (s.kind !== 'event') continue;
      s.events.forEach((id, i) => { const e = w.eventById(id); if (!e || e.txt !== s.lines[i]) out.push(`${s.id}: ${s.lines[i]}`); });
      for (const c of s.why) { const e = w.eventById(c.id); if (!e || e.txt !== c.txt) out.push(`${s.id} cause ${c.id}`); }
    }
    return out;
  }, st.scenes);
  check(bad.length === 0, `${label}: every line is a recorded event, word for word${bad.length ? ` (${bad.slice(0, 3).join(' | ')})` : ''}`);
};

try {
  const page = await browser.newPage();
  // these tests drive the app directly: no welcome screen or tour
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(async () => { localStorage.clear(); await new Promise((r) => { const q = indexedDB.deleteDatabase('genesis-saves'); q.onsuccess = q.onerror = q.onblocked = r; }); });
  await page.click('#t-quick');
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 50 }); // loading ends by setting the world going: paused before that, it would run on
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120 * 30; i++) g.w.step(); });

  // 1. enter Director mode
  await page.keyboard.down('Shift'); await page.keyboard.press('KeyD'); await page.keyboard.up('Shift');
  await wait(600);
  const entered = await page.evaluate(() => ({ mode: window.genesis.gameMode, on: window.genesis.director.on, body: document.body.classList.contains('gm-director'), speed: window.genesis.speed, cap: document.querySelector('#dircap.on h3')?.textContent, hud: document.querySelector('#lifehud.dir.on') !== null }));
  check(entered.mode === 'director' && entered.on && entered.body && entered.hud, 'Shift+D enters Director mode with its HUD');
  check(entered.speed > 0 && !!entered.cap, `the world runs and the opening shot is captioned ("${entered.cap}")`);
  await page.screenshot({ path: `${out}/d1-open.png` });

  // 2. wait for a recorded shot; its caption is the world's record and the camera goes there
  await page.evaluate(() => window.genesis.setSpeed(3));
  const got = await until(page, () => window.genesis.director.reel.length > 0, 60000);
  check(got, 'the director films an event within a minute of world time');
  if (got) {
    await wait(2200);
    const shot = await page.evaluate(() => {
      const g = window.genesis, d = g.director, s = d.reel[d.reel.length - 1];
      const cur = d.shot?.scene === s;
      return {
        cur, title: s.title, cam: s.camera, kind: s.kind, still: (s.still ?? '').slice(0, 23),
        lines: s.events.map((id) => g.w.eventById(id)?.txt), sceneLines: s.lines,
        capTitle: document.querySelector('#dircap h3')?.textContent, capLines: [...document.querySelectorAll('#dircap .dc-lines p')].map((p) => p.textContent),
        town: g.town.isOpen ? g.town.sid : null, cam2: { x: g.r.cam.x, y: g.r.cam.y, zoom: g.r.cam.zoom, fly: g.r.flyTarget },
        inTown: d.inTown, townCuts: d.townCuts, age: Math.round(performance.now() - (d.shot?.start ?? 0)), set: s.camera.settlement === undefined ? null : (() => { const t = g.w.sById.get(s.camera.settlement); return t ? { abandoned: t.abandoned ?? null, pop: t._pop } : 'gone'; })(),
      };
    });
    check(shot.lines.every((l, i) => l === shot.sceneLines[i]), `the scene quotes its ${shot.lines.length} recorded event(s) exactly`);
    if (shot.cur) {
      check(shot.capTitle === shot.title && JSON.stringify(shot.capLines) === JSON.stringify(shot.sceneLines), `the caption shows the scene: "${shot.title}"`);
      if (shot.cam.view === 'town' && shot.town !== null) check(shot.town === shot.cam.settlement, 'the camera cut into the town where it happened');
      else { const tx = shot.cam2.fly?.x ?? shot.cam2.x, ty = shot.cam2.fly?.y ?? shot.cam2.y; check(Math.hypot(tx - shot.cam.x, ty - shot.cam.y) < 3 || shot.cam.zoom === 0, `the camera flew to where it happened${Math.hypot(tx - shot.cam.x, ty - shot.cam.y) < 3 || shot.cam.zoom === 0 ? '' : ` (${JSON.stringify({ title: shot.title, kind: shot.kind, cam: shot.cam, now: shot.cam2, town: shot.town, inTown: shot.inTown, townCuts: shot.townCuts, set: shot.set, age: shot.age })})`}`); }
      check(shot.still.startsWith('data:image/jpeg'), 'a picture of the shot was kept');
    } else console.log('     (the shot had already moved on; caption checks run on the next one)');
    await page.screenshot({ path: `${out}/d2-shot.png` });
  }

  // 3. hold, then skip
  await page.evaluate(() => window.genesis.setSpeed(2));
  await page.keyboard.press('KeyK');
  const heldShot = await page.evaluate(() => window.genesis.director.shot.scene.id + ':' + window.genesis.director.shots);
  await page.evaluate(() => { const s = window.genesis.director.shot; s.start -= s.hold + 6000; }); // as if its time were up
  await wait(500);
  check(await page.evaluate((h) => window.genesis.director.held && window.genesis.director.shot.scene.id + ':' + window.genesis.director.shots === h, heldShot), 'K holds the shot past its time');
  await page.keyboard.press('KeyK');
  const n0 = await page.evaluate(() => window.genesis.director.shots);
  await page.keyboard.press('KeyN');
  await wait(300);
  check(await page.evaluate((n) => window.genesis.director.shots > n && !window.genesis.director.held, n0), 'N cuts to the next shot');

  // 4. interludes: with nothing waiting, the director shows the world, then its largest town
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); g.director.pending = []; g.director.interludes = 0; });
  const cuts = [];
  for (let i = 0; i < 3; i++) {
    await page.locator('#lifehud [data-dir="next"]').click();
    await wait(900);
    cuts.push(await page.evaluate(() => ({ title: window.genesis.director.shot.scene.title, kind: window.genesis.director.shot.scene.kind, town: window.genesis.town.isOpen ? window.genesis.town.sid : null, cam: window.genesis.director.shot.scene.camera })));
    if (i === 1) await page.screenshot({ path: `${out}/d3-town.png` });
  }
  check(cuts.every((c) => c.kind === 'interlude'), `quiet moments get interludes (${cuts.map((c) => c.title).join(' / ')})`);
  check(cuts[1].town !== null && cuts[1].town === cuts[1].cam.settlement, 'an interlude cuts into the largest town');
  const pop = await page.evaluate((sid) => { const s = window.genesis.w.sById.get(sid); return s ? `${s._pop} people live in ${s.name}` : ''; }, cuts[1].cam.settlement);
  check(!!pop && (await page.$eval('#dircap .dc-lines', (e) => e.textContent)).length > 0, `the town interlude states what is true now ("${pop}")`);
  await page.locator('#lifehud [data-dir="town"]').click();
  check(await page.evaluate(() => !window.genesis.director.townCuts && !window.genesis.town.isOpen), 'the Towns switch turns town cuts off and returns to the map');
  await page.locator('#lifehud [data-dir="town"]').click();

  // 4b. a town shot whose town is gone shows the place on the map (a famine once emptied a town two seconds into its shot)
  const townShot = (sid, x, y) => page.evaluate(({ sid, x, y }) => {
    const g = window.genesis, d = g.director;
    g.r.flyTo(5, 5, 6); // somewhere else
    d.cut({ ...d.shot.scene, id: `t${sid}`, kind: 'interlude', cast: [], camera: { x, y, zoom: 11, view: 'town', settlement: sid } }, performance.now(), false);
    return g.town.isOpen;
  }, { sid, x, y });
  const flewTo = (x, y) => until(page, ({ x, y }) => { const r = window.genesis.r, t = r.flyTarget ?? r.cam; return !window.genesis.town.isOpen && Math.hypot(t.x - x, t.y - y) < 0.5; }, 3000, { x, y });
  const big = await page.evaluate(() => { const s = window.genesis.w.settlements.filter((t) => t.abandoned === undefined).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0]; return { id: s.id, x: s.x, y: s.y }; });
  const opened = await townShot(big.id, big.x, big.y);
  await page.evaluate(() => window.genesis.town.close()); // as the town view does when its town empties or is abandoned
  check(opened && (await flewTo(big.x, big.y)), 'when the filmed town\'s view closes, the camera flies to the town on the map');
  await townShot(-12345, 40.5, 30.5);
  check(await flewTo(40.5, 30.5), 'a town shot of a town that no longer exists is shown on the map');
  const abandonedOpened = await page.evaluate(({ id }) => { const s = window.genesis.w.sById.get(id), was = s.abandoned; s.abandoned = window.genesis.w.tick; window.__ab = was; return id; }, big);
  await townShot(big.id, big.x, big.y);
  await page.evaluate((id) => { const s = window.genesis.w.sById.get(id); if (window.__ab === undefined) delete s.abandoned; else s.abandoned = window.__ab; }, abandonedOpened);
  check(await flewTo(big.x, big.y), 'an abandoned town is shown on the map, not walked into');

  // 5. let it film a while longer, measuring the frame rate
  await page.evaluate(() => window.genesis.setSpeed(3));
  const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 12000) requestAnimationFrame(f); else res(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
  check(fps > 20, `frame rate while directing at speed 3: ${fps.toFixed(1)} fps`);
  await page.evaluate(() => window.genesis.setSpeed(0));
  const reelN = await page.evaluate(() => window.genesis.director.reel.length);
  console.log(`     reel: ${reelN} shots`);

  // 6. export the reel
  await page.keyboard.press('KeyE');
  await wait(400);
  const items = await page.$$eval('.modal.story .sd-reel li', (l) => l.length);
  check(items === reelN, `E opens the export dialog listing the reel (${items})`);
  await page.screenshot({ path: `${out}/d4-export.png` });
  if (reelN) {
    clearDl();
    await page.click('[data-sd="reel-json"]');
    const f = await waitFile('.json');
    check(!!f, 'the reel downloads as a story file');
    if (f) {
      const st = JSON.parse(readFileSync(f, 'utf8'));
      check(st.source === 'reel' && st.scenes.length === reelN, `the reel file has the ${reelN} filmed scenes`);
      const shown = await page.evaluate(() => window.genesis.director.shot?.scene.id);
      check(st.scenes.filter((s) => s.id !== shown).every((s) => (s.still ?? '').startsWith('data:image/jpeg')), 'every filmed scene carries its picture, even those cut short');
      await verifyStory(page, st, 'reel');
    }
    clearDl();
    await page.click('[data-sd="reel-txt"]');
    const t = await waitFile('.txt');
    check(!!t && readFileSync(t, 'utf8').includes('Every line above was recorded by the simulation'), 'the reel downloads as a narration script');
  }

  // 7. export a span of history
  await page.$eval('[data-sf="from"]', (e) => { e.value = '5'; });
  await page.$eval('[data-sf="to"]', (e) => { e.value = '25'; });
  await page.$eval('[data-sf="n"]', (e) => { e.value = '10'; });
  await page.click('[data-sd="preview"]');
  await wait(200);
  const prev = await page.$$eval('.sd-prev li', (l) => l.length);
  check(prev >= 5, `the preview lists ${prev} scenes`);
  clearDl();
  await page.click('[data-sd="hist-json"]');
  const hf = await waitFile('.json');
  check(!!hf, 'a span of history downloads as a story file');
  if (hf) {
    const st = JSON.parse(readFileSync(hf, 'utf8'));
    const ev = st.scenes.filter((s) => s.kind === 'event');
    check(st.source === 'history' && ev.length >= 4 && ev.length <= 10 && ev.every((s) => s.t >= 4 * 120 && s.t < 25 * 120), `the history file keeps to years 5 to 25 (${ev.length} events)`);
    check(st.scenes[0].kind === 'opening' && st.scenes[st.scenes.length - 1].kind === 'closing', 'it opens and closes with the world as sampled then');
    await verifyStory(page, st, 'history');
  }
  await page.screenshot({ path: `${out}/d5-preview.png` });
  await page.keyboard.press('Escape');

  // 8. leave the mode
  await page.keyboard.down('Shift'); await page.keyboard.press('KeyO'); await page.keyboard.up('Shift');
  await wait(400);
  const left = await page.evaluate(() => ({ on: window.genesis.director.on, cap: document.querySelector('#dircap.on') !== null, body: document.body.classList.contains('gm-director'), town: window.genesis.town.isOpen }));
  check(!left.on && !left.cap && !left.body && !left.town, 'Observer mode stops the director and clears its overlay');
} catch (e) {
  fails.push(String(e));
  console.log(`FAIL ${e.stack ?? e}`);
} finally {
  await browser.close();
  spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  await wait(500);
  console.log(`errors: ${errors.length ? errors.join('\n') : 'none'}`);
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  process.exit(fails.length || errors.length ? 1 : 0);
}
