// The Embodied World, Phase 9, in the real app: seamless observation. A lived town, run by the rules alone (no model),
// at the live pace. Checked: the World, Settlement and Life views switch (by the bar's buttons and by `) on one and the
// same world, which runs on throughout (no reload, no second world, the day's progress unbroken); the settlement view
// is down in the town's streets, with who is about and what they are doing, the talks under way (one listened to from
// the panel) and the hour; the life view follows one person (from behind, through their eyes) with their day, talks,
// people and what has happened to them, and , . go to the next person; Z hides the interface step by step until the
// world alone is left, and Esc brings it back; the flat town view, in the 2D renderer, is a settlement view too.
//   npm run build && node tools/observation-test.mjs [outdir] [seed]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output/observation', seed = process.argv[3] ?? '42';
mkdirSync(out, { recursive: true });
const PORT = 4200;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const accOf = (h) => (h >= 5 && h < 22.5 ? ((h - 5) / 17.5) * 0.9 : 0.9 + (((h < 5 ? h + 24 : h) - 22.5) / 6.5) * 0.1);

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 900_000, args: ['--window-size=1600,900', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: false, liveDay: 480, music: false, sound: false })));
  await page.setViewport({ width: 1600, height: 900 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || /observation:/.test(m.text())) errors.push(`console: ${m.text()}`); });
  const until = async (f, ms, ...args) => { try { await page.waitForFunction(f, { timeout: ms, polling: 100 }, ...args); return true; } catch { return false; } };
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="lives"]'); await page.click('[data-preset="lives"]');
  await page.$eval('#nw-seed', (e, s) => { e.value = s; }, seed);
  await page.click('#nw-go');
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 100 });
  check(await page.evaluate(() => window.genesis.r.engine === 'webgl'), 'the 3D renderer is in use');
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 60; i++) g.w.step(); g.r.fit(); g.r.stopCamera(); window.__world = g.w; });
  await page.click('#sp-live'); await page.evaluate((a) => { window.genesis.acc = a; }, accOf(10));
  const state = () => page.evaluate(() => { const g = window.genesis; return { view: g.view, same: g.w === window.__world, tick: g.w.tick, acc: g.acc, sel: g.sel, follow: g.follow, fv: g.followView, zoom: g.r.cam.zoom, obs: document.getElementById('obs').classList.contains('on'), btn: document.querySelector('#views button.on')?.dataset.view }; });
  const panel = () => page.evaluate(() => document.getElementById('obs').innerText);

  // ── 1. the views on the bar ───────────────────────────────────────────────────────────────────────────────────
  check(await page.evaluate(() => document.querySelectorAll('#views button').length === 3), 'three views on the bar: World, Settlement, Life');
  let s0 = await state();
  check(s0.view === 'world' && s0.btn === 'world' && !s0.obs, 'it begins with the world, over the map');

  // ── 2. a settlement: down into the thinking town ────────────────────────────────────────────────────────────────
  await page.evaluate(() => { const g = window.genesis; g.select({ kind: 'settlement', id: g.w.ext.mind.set }); });
  await page.click('#views [data-view="settlement"]');
  const down = await until(() => { const g = window.genesis; return !g.r.gliding && g.r.cam.zoom > 2000 && g.view === 'settlement'; }, 20000);
  let s1 = await state();
  check(down && s1.view === 'settlement' && s1.btn === 'settlement', `the settlement: down in its streets (zoom ${Math.round(s1.zoom)})`);
  check(s1.same && s1.tick >= s0.tick && s1.acc > s0.acc, `the same world, its day going on (tick ${s0.tick}→${s1.tick}, day ${s0.acc.toFixed(3)}→${s1.acc.toFixed(3)})`);
  await until(() => document.querySelectorAll('#obs li[data-cit]').length > 0, 6000);
  const town = await page.evaluate(() => ({ on: document.getElementById('obs').classList.contains('on'), name: document.querySelector('#obs .obs-h b')?.textContent, real: window.genesis.w.sById.get(window.genesis.w.ext.mind.set).name, people: document.querySelectorAll('#obs li[data-cit]').length, talks: document.querySelectorAll('#obs li[data-listen]').length, hour: /\d\d:\d\d/.test(document.querySelector('#obs .obs-h span')?.textContent ?? '') }));
  check(town.on && town.name?.includes(town.real), `its panel names the town (${town.name})`);
  check(town.people > 0 && town.hour, `who is about, and the hour (${town.people} listed)`);
  console.log('     ' + (await panel()).split('\n').slice(0, 8).join(' | '));
  await page.screenshot({ path: `${out}/o1-settlement.png` });
  // walking about: the panel follows the observer
  const before = await page.evaluate(() => [...document.querySelectorAll('#obs li[data-cit]')].map((l) => l.dataset.cit).join(','));
  await page.keyboard.down('w'); await wait(1800); await page.keyboard.up('w'); await wait(900);
  const after = await page.evaluate(() => ({ list: [...document.querySelectorAll('#obs li[data-cit]')].map((l) => l.dataset.cit).join(','), view: window.genesis.view }));
  check(after.view === 'settlement', 'walking the street: still the settlement');
  console.log(`     the nearest changed as they walked: ${before !== after.list}`);
  // a talk listened to from the panel: without a model none begins of itself here, so one is arranged between two of
  // the town out of doors, as a talk under way (its first words said), as the model would begin it
  const opened = await page.evaluate(() => {
    const g = window.genesis, L = g.r.life, M = g.w.ext.mind, h = g.r.hour;
    const free = [...L.posed.entries()].filter(([id, P]) => !P.inside && P.act !== 'sleep' && M.minds.some((m) => m.id === id && m.awake)).map(([id, P]) => ({ id, P }));
    for (const b of free) {
      const a = free.filter((x) => x.id !== b.id).sort((x, y) => Math.hypot(x.P.x - b.P.x, x.P.z - b.P.z) - Math.hypot(y.P.x - b.P.x, y.P.z - b.P.z))[0];
      if (!a) continue;
      const id = Math.max(0, ...M.convs.map((v) => v.id)) + 1, s = g.w.sById.get(M.set);
      M.convs.push({ id, t: g.w.tick, set: M.set, a: a.id, b: b.id, kind: 'own', topic: 'weather', why: 'They had something to ask', lines: [{ who: a.id, act: 'ask', txt: 'Will it rain, do you think?', h }], out: [], sig: 0.3, by: 'rules', x: s.x, y: s.y, live: true, subj: 'the weather', last: h });
      return `c${id}`;
    }
    return null;
  });
  check(!!opened, 'a talk begins between two of the town');
  const shown = opened && await until((k) => !!document.querySelector(`#obs li[data-listen="${k}"]`), 20000, opened);
  check(shown, `the talk under way is in the panel (${opened})`);
  let listened = false;
  if (shown) {
    console.log('     ' + (await page.evaluate((k) => document.querySelector(`#obs li[data-listen="${k}"]`).textContent, opened)));
    await page.click(`#obs li[data-listen="${opened}"]`);
    listened = await until((k) => window.genesis.watching?.key === k, 3000, opened);
    check(listened, 'listened to from the panel: watched and heard from beside it');
    await wait(3000); await page.screenshot({ path: `${out}/o2-listening.png` });
    await page.evaluate((k) => { const g = window.genesis; g.watching = null; const v = g.w.ext.mind.convs.find((x) => `c${x.id}` === k); if (v) v.live = false; }, opened);
  }

  // ── 3. a life: someone of the town, followed ────────────────────────────────────────────────────────────────────
  const who = await page.evaluate(() => { const g = window.genesis, M = g.w.ext.mind; const m = M.minds.find((x) => x.awake && x.life?.day.t === g.w.tick && g.r.life.where.has(x.id) && g.w.cById.get(x.id)?.prof !== 'child'); return m?.id; });
  check(who !== undefined, 'someone of the town, drawn in the street');
  await page.evaluate((id) => window.genesis.select({ kind: 'citizen', id }), who);
  await page.keyboard.press('Backquote');
  const following = await until(() => { const g = window.genesis; return g.view === 'life' && g.follow && g.followView === 'behind'; }, 15000);
  await wait(1500);
  const s2 = await state();
  check(following && s2.btn === 'life' && s2.sel.id === who, '` goes on to their life, followed from behind');
  check(s2.same && s2.acc > s1.acc, 'the same world, its day going on');
  await until(() => document.querySelectorAll('#obs .obs-day li').length > 0, 5000);
  const life = await page.evaluate(() => ({ name: document.querySelector('#obs .obs-h b')?.textContent, day: document.querySelectorAll('#obs .obs-day li').length, cur: document.querySelectorAll('#obs .obs-day li.cur').length, now: document.querySelector('#obs .obs-now')?.textContent, talks: document.querySelectorAll('#obs li[data-conv]').length, people: document.querySelectorAll('#obs .obs-ppl li').length, heads: [...document.querySelectorAll('#obs h5')].map((h) => h.textContent) }));
  const real = await page.evaluate((id) => window.genesis.w.cById.get(id).name, who);
  check(life.name?.includes(real), `their panel: ${life.name}`);
  check(life.day > 2 && life.cur === 1, `their day, the hour now marked (${life.day} parts)`);
  check(!!life.now, `what they are doing now: “${life.now}”`);
  check(life.people > 0, `the people in their life (${life.people})`);
  console.log(`     sections: ${life.heads.join(', ')}; ${life.talks} talks`);
  await page.screenshot({ path: `${out}/o3-life-behind.png` });
  await page.keyboard.press('f'); await wait(1500);
  check((await state()).fv === 'eyes' && (await page.evaluate(() => window.genesis.view)) === 'life', 'F: through their eyes, still their life');
  await page.screenshot({ path: `${out}/o4-life-eyes.png` });
  await page.keyboard.press('f'); await wait(600);
  check(await page.evaluate(() => { const g = window.genesis; return g.follow && g.followView === 'map' && g.view === 'life'; }), 'F again: from above, still their life');
  await page.keyboard.press('f'); await wait(400);
  // the next person
  await page.keyboard.press('.');
  const next = await until((id) => { const g = window.genesis; return g.sel.kind === 'citizen' && g.sel.id !== id && g.view === 'life'; }, 4000, who);
  check(next, '. goes on to the next person of the town, followed in turn');
  await wait(4000);
  check(await page.evaluate(() => { const g = window.genesis; return g.follow || g.r.gliding; }), 'they are followed (or the camera is on its way to them)');

  // ── 4. back to the world ───────────────────────────────────────────────────────────────────────────────────────
  await page.click('#views [data-view="world"]');
  const up = await until(() => { const g = window.genesis; return g.view === 'world' && !g.follow && !g.r.gliding && g.r.cam.zoom < 200; }, 20000);
  const s3 = await state();
  check(up && !s3.obs, `the world: back over the map, the panel put away (zoom ${Math.round(s3.zoom)})`);
  check(s3.same && s3.acc > s2.acc, 'and still the same world, its day going on');
  // the camera alone decides it too: down into a town, the settlement; back up, the world
  await page.evaluate(() => { const g = window.genesis, s = g.w.sById.get(g.w.ext.mind.set); g.r.stopCamera(); g.r.cam.x = s.x; g.r.cam.y = s.y; g.r.cam.zoom = 2400; });
  check(await until(() => window.genesis.view === 'settlement', 3000), 'zoomed down into a town: the settlement view by itself');
  await page.evaluate(() => { const g = window.genesis; g.r.stopCamera(); g.r.fit(); });
  check(await until(() => window.genesis.view === 'world', 3000), 'back up over the map: the world by itself');

  // ── 5. the interface hidden ─────────────────────────────────────────────────────────────────────────────────────
  await page.evaluate(() => { const g = window.genesis; g.select({ kind: 'settlement', id: g.w.ext.mind.set }); });
  await page.click('#views [data-view="settlement"]');
  await until(() => { const g = window.genesis; return !g.r.gliding && g.view === 'settlement'; }, 20000); await wait(800);
  const vis = () => page.evaluate(() => Object.fromEntries(['#topbar', '#tools', '#inspector', '#feed', '#minimap', '#obs', '#toasts'].map((q) => { const e = document.querySelector(q); return [q, !!e && e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none']; })));
  const v0 = await vis();
  await page.keyboard.press('z'); await wait(400);
  const v1 = await vis();
  check(v0['#tools'] && v0['#inspector'] && !v1['#tools'] && !v1['#inspector'] && v1['#topbar'], 'Z once: the map and its top bar');
  await page.keyboard.press('z'); await wait(600);
  const v2 = await vis(), marks = await page.evaluate(() => window.genesis.r.drawOverlay);
  check(Object.values(v2).every((x) => !x) && !marks, `Z again: nothing but the world (${JSON.stringify(v2)})`);
  const canvasFull = await page.evaluate(() => { const c = document.getElementById('map').getBoundingClientRect(); return c.width >= innerWidth - 2 && c.height >= innerHeight - 2; });
  check(canvasFull, 'the world fills the whole window');
  const acc0 = await page.evaluate(() => window.genesis.acc); await wait(2500);
  check((await page.evaluate(() => window.genesis.acc)) > acc0, 'and lives on while watched');
  await wait(2000);
  await page.screenshot({ path: `${out}/o5-nothing-but-the-world.png` });
  await page.keyboard.press('Escape'); await wait(500);
  const v3 = await vis();
  check(v3['#topbar'] && v3['#tools'] && v3['#inspector'] && v3['#obs'] && (await page.evaluate(() => window.genesis.r.drawOverlay)), 'Esc: the interface comes back, as it was');
  // hidden while following a life: the follow goes on
  await page.evaluate((id) => window.genesis.select({ kind: 'citizen', id }), who);
  await page.click('#views [data-view="life"]');
  await until(() => window.genesis.follow, 15000);
  await page.keyboard.press('z'); await page.keyboard.press('z'); await wait(3000);
  check(await page.evaluate(() => document.body.classList.contains('ui-none') && window.genesis.follow && window.genesis.view === 'life'), 'hidden, a life is still followed');
  await page.screenshot({ path: `${out}/o6-a-life-unadorned.png` });
  await page.keyboard.press('z'); await wait(300);
  check(!(await page.evaluate(() => document.body.classList.contains('ui-none') || document.body.classList.contains('hud-min'))), 'Z a third time: everything back');

  // ── 6. the flat town view is a settlement too ───────────────────────────────────────────────────────────────────
  await page.evaluate(() => { const g = window.genesis; g.follow = false; g.r.stopCamera(); g.r.fit(); g.select({ kind: 'settlement', id: g.w.ext.mind.set }); });
  await page.keyboard.press('v');
  check(await until(() => window.genesis.view === 'settlement' && document.body.classList.contains('town-open'), 4000), 'V, the flat town view: a settlement watched');
  await page.keyboard.press('Escape');
  check(await until(() => window.genesis.view === 'world', 3000), 'closed: the world again');

  check(await page.evaluate(() => window.genesis.w === window.__world), 'one world from first to last');
  check(!errors.length, `no errors (${errors.length})`);
  for (const e of errors.slice(0, 10)) console.log('   ', e);
} finally {
  await browser.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed');
process.exit(fails.length ? 1 : 0);
