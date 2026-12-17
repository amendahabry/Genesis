// Phase 6 in the real app, as a first-time player meets it: the title screen and its
// settings, sound starting on the first click, the welcome screen and the tour, the
// music following the world, event sounds, every setting taking effect and surviving
// a reload, the menu, and returning to the title screen and back.
// Usage: node tools/polish-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? '.';
mkdirSync(out, { recursive: true });
const PORT = 4189;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const fails = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('genesis.settings.v1') ?? '{}'));
/** Change a control in the open settings dialog the way a player does. */
const setCtl = (page, key, value) => page.$eval(`[data-st="${key}"]`, (el, v) => {
  if (el.type === 'checkbox') el.checked = v; else el.value = String(v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, value);

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(async () => { localStorage.clear(); await new Promise((r) => { const q = indexedDB.deleteDatabase('genesis-saves'); q.onsuccess = q.onerror = q.onblocked = r; }); });
  await page.reload({ waitUntil: 'networkidle0' });

  // 1. the title screen, its settings, and sound on the first click
  const title = await page.$$eval('#title-btns button', (b) => b.map((x) => x.textContent.trim()));
  check(title.some((t) => t.includes('Settings')) && title.some((t) => t.includes('How to play')) && !title.some((t) => t.startsWith('Continue')), `the title screen offers ${title.join(' · ')}`);
  check(!(await page.evaluate(() => !!window.genesis.sound.ctx)), 'no sound before the player does anything');
  await page.click('#t-set');
  await wait(300);
  check(await page.$('.modal.settings') !== null, 'Settings opens from the title screen');
  await setCtl(page, 'musicVol', 30);
  await wait(200);
  check((await stored(page)).musicVol === 0.3, 'a changed setting is stored at once');
  await page.screenshot({ path: `${out}/p1-settings.png` });
  await page.click('.modal [data-close]');
  await wait(600);
  const snd = await page.evaluate(() => ({ ctx: !!window.genesis.sound.ctx, running: window.genesis.sound.running, mood: window.genesis.sound.mood.label, notes: window.genesis.sound.notes }));
  check(snd.ctx && snd.running, 'the first click starts the sound');
  await wait(4500);
  const n1 = await page.evaluate(() => window.genesis.sound.notes);
  check(n1 > snd.notes && (await page.evaluate(() => window.genesis.sound.mood.label)) === 'title', `title music plays (${n1} chords)`);
  await page.screenshot({ path: `${out}/p2-title.png` });

  // 2. a first world: the welcome screen and the tour
  await page.click('#t-quick');
  await page.waitForSelector('.modal.welcome [data-wl]', { timeout: 15000 }).catch(() => {}); // the world is built first, however long that takes
  await wait(200);
  const wl = await page.evaluate(() => ({ cards: [...document.querySelectorAll('.modal.welcome [data-wl]')].map((b) => b.dataset.wl), tour: document.querySelector('[data-wl-tour]')?.checked }));
  check(wl.cards.join() === 'god,observer,mortal,ruler,director' && wl.tour === true, 'a first world asks how to enter it, with the tour offered');
  await page.screenshot({ path: `${out}/p3-welcome.png` });
  await page.click('[data-wl="observer"]');
  await wait(500);
  check(await page.evaluate(() => window.genesis.gameMode === 'observer' && window.genesis.speed === 0 && !!document.getElementById('tour-bubble')), 'choosing Observer starts the tour, with time paused');
  let aligned = 0, inside = 0, total = 0;
  for (let i = 0; i < 20 && await page.$('#tour-bubble'); i++) {
    await wait(450);
    const g = await page.evaluate(() => {
      const t = window.genesis.tour; const el = document.querySelector(t.steps[t.i].sel);
      const r = el.getBoundingClientRect(), ring = document.getElementById('tour-ring').getBoundingClientRect(), b = document.getElementById('tour-bubble').getBoundingClientRect();
      return { i: t.i, d: Math.abs(ring.left + 6 - r.left) + Math.abs(ring.top + 6 - r.top) + Math.abs(ring.width - 12 - r.width), b: [b.left, b.top, b.right, b.bottom], W: innerWidth, H: innerHeight, title: document.querySelector('#tour-bubble h4').textContent };
    });
    total++;
    if (g.d < 3) aligned++;
    if (g.b[0] >= 0 && g.b[1] >= 0 && g.b[2] <= g.W && g.b[3] <= g.H) inside++;
    if (g.i === 1 || g.i === 4) await page.screenshot({ path: `${out}/p4-tour-${g.i}.png` });
    await page.click('#tour-bubble [data-tour="next"]');
  }
  check(total === 7 && aligned === 7 && inside === 7, `the tour visits ${total} places, ringing each one (${aligned}) with its note on screen (${inside})`);
  const after = await page.evaluate(() => ({ gone: !document.getElementById('tour-bubble') && !document.getElementById('tour-ring'), speed: window.genesis.speed }));
  check(after.gone && after.speed > 0 && (await stored(page)).toured === true, 'finishing the tour resumes time and remembers it was taken');

  // 3. the music follows the world; events have sounds
  await wait(4000);
  const mood = await page.evaluate(() => ({ label: window.genesis.sound.mood.label, notes: window.genesis.sound.notes }));
  check(mood.label !== 'title' && mood.notes > n1, `the music follows the world (mood: ${mood.label})`);
  const sfx = await page.evaluate(async () => {
    const g = window.genesis; g.setSpeed(0);
    const before = Object.values(g.sound.played).reduce((a, b) => a + b, 0);
    let great = 0; const kinds = new Set();
    const seen = g.w.events.length ? g.w.events[g.w.events.length - 1].id : -1;
    // a year at a time, in real time, so the sounds are not all at one instant
    for (let y = 0; y < 8; y++) {
      for (let i = 0; i < 120; i++) g.w.step();
      await new Promise((r) => setTimeout(r, 500));
    }
    for (const e of g.w.events) if (e.id > seen && e.imp >= 4) great++;
    for (const k in g.sound.played) kinds.add(k);
    return { great, played: Object.values(g.sound.played).reduce((a, b) => a + b, 0) - before, kinds: [...kinds] };
  });
  check(sfx.great === 0 || sfx.played > 0, `great events were heard: ${sfx.played} sounds for ${sfx.great} great events (${sfx.kinds.join(', ')})`);
  await page.evaluate(() => window.genesis.setSpeed(3));
  const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 8000) requestAnimationFrame(f); else res(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
  const nm = await page.evaluate(() => window.genesis.sound.notes);
  check(fps > 20 && nm > mood.notes, `frame rate at speed 3 with music and sounds on: ${fps.toFixed(1)} fps`);
  const clicks = await page.evaluate(() => window.genesis.sound.played.click ?? 0);
  await page.click('[data-speed="2"]');
  check((await page.evaluate(() => window.genesis.sound.played.click ?? 0)) === clicks + 1, 'the speed buttons click');

  // 4. the menu and every setting taking effect
  await page.evaluate(() => window.genesis.select({ kind: 'world' }));
  await page.keyboard.press('Escape');
  await wait(300);
  const menu = await page.$$eval('.modal.menu [data-mn]', (b) => b.map((x) => x.dataset.mn));
  check(menu.join() === 'resume,save,saves,settings,graphics,photo,help,tour,new,title', 'Esc with nothing to cancel opens the menu');
  await page.screenshot({ path: `${out}/p5-menu.png` });
  await page.click('[data-mn="settings"]');
  await wait(300);
  await setCtl(page, 'volume', 0);
  await setCtl(page, 'reduceMotion', true);
  await setCtl(page, 'eventToasts', false);
  await setCtl(page, 'pauseOnWar', true);
  await setCtl(page, 'autosaveMin', 0);
  await setCtl(page, 'startSpeed', 3);
  await wait(500);
  const fx = await page.evaluate(() => {
    const g = window.genesis;
    return { gain: g.sound.master.gain.value, rm: document.body.classList.contains('reduce-motion'), instant: g.r.instant, lp: document.getElementById('ly-pause').checked, s: g.settings };
  });
  check(fx.gain < 0.01, `volume 0 silences everything (gain ${fx.gain.toFixed(4)})`);
  check(fx.rm && fx.instant, 'reduce motion takes effect on the page and the camera');
  check(fx.lp, 'pause on war shows in the map layers');
  const st = await stored(page);
  check(st.volume === 0 && st.reduceMotion && !st.eventToasts && st.pauseOnWar && st.autosaveMin === 0 && st.startSpeed === 3, 'all six are stored');
  await page.screenshot({ path: `${out}/p6-settings-game.png` });
  await page.click('.modal [data-close]');
  const cam = await page.evaluate(() => { const g = window.genesis; const s = g.w.settlements[0]; g.focusOn(s.x, s.y, 12); return { dx: Math.abs(g.r.cam.x - s.x), dy: Math.abs(g.r.cam.y - s.y), fly: g.r.flyTarget }; });
  check(cam.dx < 0.01 && cam.dy < 0.01 && !cam.fly, 'with reduced motion the camera jumps instead of flying');
  const toasts = await page.evaluate(async () => {
    const g = window.genesis; g.setSpeed(0);
    document.getElementById('toasts').innerHTML = '';
    let five = 0; const seen = g.w.events.length ? g.w.events[g.w.events.length - 1].id : -1;
    for (let y = 0; y < 60 && !five; y++) {
      for (let i = 0; i < 120; i++) g.w.step();
      for (const e of g.w.events) if (e.id > seen && e.imp >= 5) five++;
    }
    return { five, shown: document.querySelectorAll('#toasts .toast.major, #toasts .toast.war').length };
  });
  check(toasts.five > 0 && toasts.shown === 0, `with pop-ups off, ${toasts.five} great event${toasts.five === 1 ? '' : 's'} made no pop-up`);
  await page.evaluate(() => window.genesis.applySettings({ ...window.genesis.settings, volume: 0.6, pauseOnWar: false }));
  await page.click('[data-speed="2"]');

  // 5. back to the title screen and in again
  await page.keyboard.press('Escape');
  await wait(300);
  await page.click('[data-mn="title"]');
  await wait(1200);
  const tt = await page.evaluate(async () => ({
    shown: !document.getElementById('title-screen').classList.contains('gone'),
    cont: document.getElementById('t-cont')?.textContent ?? '', speed: window.genesis.speed,
  }));
  check(tt.shown && tt.cont.includes(`Year`) && tt.speed === 0, `the menu returns to the title screen, paused ("${tt.cont.trim()}")`);
  await page.keyboard.press('Space');
  check((await page.evaluate(() => window.genesis.speed)) === 0, 'keys do not reach the world under the title screen');
  await page.screenshot({ path: `${out}/p7-title-again.png` });
  await page.click('#t-cont');
  await wait(400);
  check(await page.evaluate(() => document.getElementById('title-screen').classList.contains('gone') && window.genesis.speed === 2), 'Continue returns to the world at the speed it was left at');

  // 6. settings survive a reload; the tour is not forced again
  await page.reload({ waitUntil: 'networkidle0' });
  await wait(400);
  const re = await page.evaluate(() => ({ rm: document.body.classList.contains('reduce-motion'), s: window.genesis.settings }));
  check(re.rm && re.s.startSpeed === 3 && re.s.autosaveMin === 0 && re.s.toured, 'settings survive a reload');
  const contAfter = await page.$eval('#t-cont', (b) => b.textContent).catch(() => '');
  check(contAfter.includes('Continue'), 'the world saved on the way to the title screen can be continued after a reload');
  await page.click('#t-quick');
  await page.waitForSelector('.modal.welcome [data-wl]', { timeout: 15000 }).catch(() => {});
  await wait(200);
  const wl2 = await page.evaluate(() => ({ open: !!document.querySelector('.modal.welcome'), tour: document.querySelector('[data-wl-tour]')?.checked }));
  check(wl2.open && wl2.tour === false, 'the next world asks again, but no longer offers the tour by default');
  await page.click('[data-wl="god"]');
  await wait(400);
  check(await page.evaluate(() => window.genesis.gameMode === 'god' && !document.getElementById('tour-bubble') && window.genesis.speed === 3), 'it starts as chosen, at the stored starting speed');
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
