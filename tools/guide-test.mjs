// Plays the first steps of Mortal, Ruler and Director Mode in the real app: the
// card appears, points at the right button, ticks each step only once the world
// shows the result (and quotes it), is kept as done, can be hidden and brought back.
// Usage: node tools/guide-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';

const out = resolve(process.argv[2] ?? '.');
mkdirSync(out, { recursive: true });
const dl = join(out, 'downloads');
mkdirSync(dl, { recursive: true });
for (const f of readdirSync(dl)) rmSync(join(dl, f));
const PORT = 4190;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
const fails = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const until = async (page, fn, ms, arg) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await page.evaluate(fn, arg)) return true; await wait(150); } return false; };
/** The card as shown: on, its count, each step's state and result, and which button glows. */
const card = (page) => page.evaluate(() => {
  const g = document.getElementById('guide');
  const steps = [...g.querySelectorAll('[data-step]')].map((li) => ({ id: li.dataset.step, done: li.classList.contains('done'), next: li.classList.contains('next'), res: li.querySelector('.gd-res')?.textContent ?? '' }));
  const glow = [...document.querySelectorAll('.guide-next')].map((e) => e.dataset.life ?? e.dataset.realm ?? e.dataset.dir ?? e.className);
  const hud = document.getElementById('lifehud').getBoundingClientRect(), r = g.getBoundingClientRect();
  return { on: g.classList.contains('on') && getComputedStyle(g).display !== 'none', head: g.querySelector('.gd-head')?.textContent.replace(/\s+/g, ' ').trim() ?? '', steps, glow, below: r.top >= hud.bottom - 1, done: !!g.querySelector('.gd-done') };
});
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('genesis.settings.v1') ?? '{}').guided ?? []);
const lastDeed = (page) => page.evaluate(() => window.genesis.w.ext.player.deeds.at(-1)?.txt);
const shift = async (page, key) => { await page.keyboard.down('Shift'); await page.keyboard.press(key); await page.keyboard.up('Shift'); };
const closeModal = async (page) => { await page.click('.modal [data-close]').catch(() => {}); await wait(350); };

try {
  const page = await browser.newPage();
  // no welcome screen or tour; the first steps are left as a new player has them
  await page.evaluateOnNewDocument(() => { if (!sessionStorage.getItem('gt')) { sessionStorage.setItem('gt', '1'); localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })); } });
  await page.setViewport({ width: 1720, height: 1000 });
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(async () => { await new Promise((r) => { const q = indexedDB.deleteDatabase('genesis-saves'); q.onsuccess = q.onerror = q.onblocked = r; }); });
  // another world every time, as a new player has; a seed as the third argument brings one back
  const seed = +(process.argv[3] ?? Math.floor(Math.random() * 1e9));
  console.log(`     seed ${seed}`);
  await page.evaluate((x) => { const r = Math.random; Math.random = () => (x + 0.5) / 1e9; document.querySelector('#t-quick').click(); Math.random = r; }, seed);
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 50 }); // loading ends by setting the world going: paused before that, it would run on
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120 * 25; i++) g.w.step(); });
  check(!(await card(page)).on, 'no first steps in God mode');

  // ─── Mortal ───────────────────────────────────────────────────────────────
  await shift(page, 'KeyM');
  await wait(300);
  // a grown person in town, so that every step can be done
  const pick = await page.evaluate(() => {
    const w = window.genesis.w;
    const ids = [...document.querySelectorAll('.modal.life [data-pick]')].map((b) => +b.dataset.pick);
    return ids.find((id) => { const c = w.cById.get(id); return c && w.ageOf(c) >= 18 && c.jailUntil <= w.tick && c.army === undefined && c.migration === undefined && c.home >= 0 && !w.factions.some((f) => !f.dead && f.ruler === id); }) ?? ids[0]; // not someone with a throne already: Ruler would skip the choice of realm
  });
  await page.waitForFunction(() => !window.genesis.hold, { timeout: 15000 }).catch(() => {});
  await page.evaluate((id) => document.querySelector(`.modal.life [data-pick="${id}"]`).click(), pick);
  await wait(900);
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); const c = g.w.cById.get(g.w.ext.player.cit); c.wealth = Math.max(c.wealth, 400); c._s.stock.food = Math.max(c._s.stock.food, (c._s._pop ?? 1) * 2 + 60); }); // now and then a town has nothing to sell
  await wait(400); // the life card redraws with the new purse; click only once it has
  await until(page, () => document.getElementById('guide').classList.contains('on'), 3000);
  let k = await card(page);
  check(k.on && /Your first days/.test(k.head) && /0 of 3/.test(k.head), `Mortal: the first-steps card appears (${k.head})`);
  check(k.below, 'Mortal: the card sits below the life card, covering none of its buttons');
  check(k.steps[0]?.next && k.glow.includes('work'), `Mortal: the Work button is pointed at (${k.glow})`);
  await page.screenshot({ path: `${out}/g1-mortal.png` });

  await page.locator('#lifehud [data-life="work"]').click();
  await wait(300);
  const job = await page.$('.modal.life .tbl.life button[data-la]:not([disabled])');
  check(!!job, 'Mortal: the work dialog offers work');
  if (job) { await job.click(); await wait(300); }
  const d1 = await lastDeed(page);
  await closeModal(page);
  await until(page, () => document.querySelector('#guide [data-step="work"].done') !== null, 2000);
  k = await card(page);
  check(k.steps[0].done && k.steps[0].res === d1, `Mortal: Work ticks and quotes the deed ("${k.steps[0].res}")`);
  check(k.steps[1].next && k.glow.includes('people'), `Mortal: People is next and pointed at (${k.glow})`);

  // a refused action ticks nothing: a visit to someone not in town, made directly
  const refused = await page.evaluate(() => { const g = window.genesis, w = g.w, me = w.cById.get(w.ext.player.cit); const o = w.citizens.find((c) => c.home >= 0 && c.home !== me.home); return o ? g.lifeAct({ k: 'talk', who: o.id }) : { ok: false, msg: 'none' }; });
  await wait(400);
  check(!refused.ok && !(await card(page)).steps[1].done, `Mortal: a refused visit ticks nothing ("${refused.msg}")`);

  await page.locator('#lifehud [data-life="people"]').click();
  await wait(300);
  const talk = await page.$('.modal.life button[data-la*="talk"]:not([disabled])');
  check(!!talk, 'Mortal: the people dialog offers a visit');
  if (talk) { await talk.click(); await wait(300); }
  const d2 = await lastDeed(page);
  await page.click('[data-ltab="market"]');
  await wait(250);
  const food0 = await page.evaluate(() => window.genesis.w.cById.get(window.genesis.w.ext.player.cit).food);
  const buy = await page.$('.modal.life button[data-la*="food"]:not([disabled])') ?? await page.$('.modal.life button[data-la*="sell"]:not([disabled])');
  check(!!buy, 'Mortal: the market offers a purchase or a sale');
  if (buy) { await buy.click(); await wait(300); }
  const d3 = await lastDeed(page);
  const food1 = await page.evaluate(() => window.genesis.w.cById.get(window.genesis.w.ext.player.cit).food);
  await closeModal(page);
  await until(page, () => document.querySelector('#guide .gd-done') !== null, 2000);
  k = await card(page);
  check(k.steps[1].done && k.steps[1].res === d2, `Mortal: People ticks with the visit ("${k.steps[1].res}")`);
  check(k.steps[2].done && k.steps[2].res === d3 && food1 !== food0, `Mortal: Market ticks with the trade, and the larder changed (${Math.round(food0)} → ${Math.round(food1)} days)`);
  check(k.done && /3 of 3/.test(k.head) && k.glow.length === 0, 'Mortal: all three done, nothing pointed at');
  check((await stored(page)).includes('mortal'), 'Mortal: the browser keeps that these steps are done');
  await page.screenshot({ path: `${out}/g2-mortal-done.png` });
  await page.click('#guide [data-guide="close"]');
  await wait(400);
  check(!(await card(page)).on, 'Mortal: "Carry on" puts the card away');
  await shift(page, 'KeyO'); await wait(300); await shift(page, 'KeyM'); await wait(800);
  check(!(await card(page)).on, 'Mortal: the card does not come back once done');

  // ─── Ruler ────────────────────────────────────────────────────────────────
  await shift(page, 'KeyR');
  await wait(300);
  await page.waitForFunction(() => !window.genesis.hold, { timeout: 15000 }).catch(() => {});
  const realm = await page.evaluate(() => {
    const w = window.genesis.w;
    const ids = [...document.querySelectorAll('.modal [data-realm-pick]')].map((b) => +b.dataset.realmPick);
    return ids.sort((a, b) => (w.fById.get(b)._settlements?.length ?? 0) - (w.fById.get(a)._settlements?.length ?? 0))[0];
  });
  await page.evaluate((id) => document.querySelector(`.modal [data-realm-pick="${id}"]`).click(), realm);
  await wait(900);
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); const f = g.w.playerRealm(); const cap = g.w.sById.get(f.capital); cap.treasury = Math.max(cap.treasury, 500); });
  await wait(400); // the throne card redraws with the new treasury; click only once it has
  await until(page, () => /first season/.test(document.querySelector('#guide .gd-head')?.textContent ?? ''), 3000);
  k = await card(page);
  check(k.on && /Your first season/.test(k.head) && k.glow.includes('treasury'), `Ruler: the card appears and points at the Treasury (${k.head}; ${k.glow})`);
  check(k.below, 'Ruler: the card sits below the throne card');
  await page.locator('#lifehud [data-realm="treasury"]').click();
  await wait(300);
  await page.$eval('.modal.realm [data-in="tax"]', (e) => { e.value = '30'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('.modal.realm [data-from="tax"]');
  await wait(250);
  const r1 = await lastDeed(page);
  await page.click('.modal.realm [data-rtab="towns"]');
  await wait(250);
  const capId = await page.evaluate(() => window.genesis.w.playerRealm().capital);
  await page.select(`.modal.realm [data-in="bld${capId}"]`, 'house');
  await page.click(`.modal.realm [data-from="bld${capId}"]`);
  await wait(250);
  const r2 = await lastDeed(page);
  await closeModal(page);
  await until(page, () => document.querySelector('#guide [data-step="build"].done') !== null, 2000);
  k = await card(page);
  check(k.steps[0].done && k.steps[0].res === r1, `Ruler: the tax decree ticks ("${k.steps[0].res}")`);
  check(k.steps[1].done && k.steps[1].res === r2, `Ruler: the building order ticks ("${k.steps[1].res}")`);
  check(k.steps[2].next && k.glow.some((g) => /speed/.test(g)), `Ruler: next, let a season pass; the speed controls are pointed at (${k.glow})`);
  const t0 = await page.evaluate(() => window.genesis.guide.marks[0].t);
  await page.evaluate((t0) => { const w = window.genesis.w; while (w.tick < t0 + 29) w.step(); }, t0);
  await wait(500);
  check(!(await card(page)).steps[2].done, 'Ruler: 29 days on, the season is not yet ticked');
  await page.evaluate(() => window.genesis.w.step());
  await until(page, () => document.querySelector('#guide .gd-done') !== null, 2000);
  k = await card(page);
  const truth = await page.evaluate(() => {
    const g = window.genesis, w = g.w, f = w.playerRealm(), cap = w.sById.get(f.capital), m = g.guide.marks[0];
    return { name: cap.name, then: Math.round(m.treasury), now: Math.round(cap.treasury), building: cap.building?.type, order: f.decree?.orders?.[cap.id], began: w.events.some((e) => e.set === cap.id && e.t >= m.t && e.txt.includes('by order of')) };
  });
  const said = k.steps[2].res;
  const townTrue = truth.building === 'house' ? /is building new houses|began new houses/.test(said) : truth.began ? /by order of/.test(said) : truth.order ? /will start/.test(said) : /could not start/.test(said);
  check(k.steps[2].done && said.includes(`${truth.name}'s treasury ${truth.then} → ${truth.now}`) && townTrue, `Ruler: a season on, the card reports what the world shows ("${said}")`);
  check((await stored(page)).includes('ruler'), 'Ruler: kept as done');
  await page.screenshot({ path: `${out}/g3-ruler-done.png` });
  await page.click('#guide [data-guide="close"]');
  await wait(300);

  // ─── Director ─────────────────────────────────────────────────────────────
  await shift(page, 'KeyD');
  await page.evaluate(() => window.genesis.setSpeed(3));
  await until(page, () => window.genesis.director.on && !!window.genesis.director.shot, 8000);
  await until(page, () => /first cut/.test(document.querySelector('#guide .gd-head')?.textContent ?? ''), 3000);
  k = await card(page);
  check(k.on && /Your first cut/.test(k.head) && k.glow.includes('hold'), `Director: the card appears and points at Hold (${k.glow})`);
  await page.keyboard.press('KeyK');
  const held = await page.evaluate(() => window.genesis.director.held && window.genesis.director.shot.scene.title);
  await page.keyboard.press('KeyK');
  const n0 = await page.evaluate(() => window.genesis.director.shots);
  await page.keyboard.press('KeyN');
  await wait(200);
  const cut = await page.evaluate(() => ({ n: window.genesis.director.shots, title: window.genesis.director.shot.scene.title }));
  await until(page, () => document.querySelector('#guide [data-step="next"].done') !== null, 2000);
  k = await card(page);
  check(k.steps[0].done && k.steps[0].res === `Held on “${held}”`, `Director: Hold ticks with the shot held ("${k.steps[0].res}")`);
  check(cut.n > n0 && k.steps[1].done && k.steps[1].res === `Cut to “${cut.title}” (shot ${cut.n})`, `Director: Next ticks with the shot cut to ("${k.steps[1].res}")`);
  await page.keyboard.press('KeyE');
  await wait(400);
  await page.click('[data-sd="hist-txt"]');
  await wait(600);
  const files = readdirSync(dl).filter((f) => f.endsWith('.txt'));
  await closeModal(page);
  await until(page, () => document.querySelector('#guide .gd-done') !== null, 2000);
  k = await card(page);
  check(files.length === 1 && k.steps[2].done && /^Exported years \d+ to \d+: \d+ scenes?, \d+ s, as a narration script$/.test(k.steps[2].res), `Director: Export ticks once the file is written (${files[0]}; "${k.steps[2].res}")`);
  check((await stored(page)).includes('director'), 'Director: kept as done');
  await page.screenshot({ path: `${out}/g4-director-done.png` });
  await page.click('#guide [data-guide="close"]');
  await shift(page, 'KeyO');
  await wait(300);

  // ─── Kept, hidden, and brought back ───────────────────────────────────────
  await page.reload({ waitUntil: 'networkidle0' });
  check(JSON.stringify((await stored(page)).sort()) === JSON.stringify(['director', 'mortal', 'ruler']), 'all three are still done after a reload');
  await page.click('#t-set');
  await wait(300);
  check(!!(await page.$('.modal [data-sx="guided"]')), 'Settings offers the first steps again');
  await page.click('.modal [data-sx="guided"]');
  await wait(200);
  check((await stored(page)).length === 0, 'and that clears them');
  await closeModal(page);
  await page.click('#t-quick');
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 50 }); // loading ends by setting the world going: paused before that, it would run on
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120 * 20; i++) g.w.step(); });
  await shift(page, 'KeyD');
  await until(page, () => document.getElementById('guide').classList.contains('on'), 4000);
  k = await card(page);
  check(k.on && /0 of 3/.test(k.head), `a new world starts the steps from nothing (${k.head})`);
  await page.click('#guide [data-guide="hide"]');
  await wait(300);
  check(!(await card(page)).on && (await stored(page)).includes('director'), 'hiding them puts them away for good');
  const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
  console.log(`     ${fps.toFixed(1)} fps in Director mode after`);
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
