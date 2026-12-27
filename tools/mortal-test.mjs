// Plays Mortal Mode through the real UI: switch modes, choose a life, act through
// the life card and dialogs, check each action changed the world, die, carry on as
// an heir, save and reload. Usage: node tools/mortal-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? '.';
mkdirSync(out, { recursive: true });
const PORT = 4184;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
const fails = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const me = (page) => page.evaluate(() => {
  const g = window.genesis; const P = g.w.ext.player; const c = P && P.cit >= 0 ? g.w.cById.get(P.cit) : null;
  return c ? { id: c.id, prof: c.prof, wealth: c.wealth, food: c.food, home: c.home, spouse: c.spouse, estate: c.estate, edu: c.edu, deeds: P.deeds.length, alive: true } : { alive: false, ended: P?.ended ?? null };
});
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
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 50 }); // loading ends by setting the world going: paused before that, it would run on
  // let a world grow (20 years), paused while we do it
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120 * 20; i++) g.w.step(); });

  // 1. modes: God has powers, Observer does not
  check(await page.$eval('.powers-group', (e) => getComputedStyle(e).display !== 'none'), 'God mode shows the powers');
  await page.click('[data-gm="observer"]');
  await wait(200);
  check(await page.$eval('.powers-group', (e) => getComputedStyle(e).display === 'none'), 'Observer mode hides the powers');
  const before = await page.evaluate(() => window.genesis.w.tick);
  await page.screenshot({ path: `${out}/m1-observer.png` });

  // 2. Mortal: choose a life from the suggestions
  await page.keyboard.down('Shift'); await page.keyboard.press('KeyM'); await page.keyboard.up('Shift');
  await wait(300);
  check(!!(await page.$('.modal.life [data-pick]')), 'Shift+M opens the choose-a-life dialog');
  await page.screenshot({ path: `${out}/m2-choose.png` });
  // pick someone in a town with work open to them: the first suggestion
  await page.click('.modal.life [data-pick]');
  await wait(1200);
  let m = await me(page);
  check(m.alive, `a life was taken up (citizen ${m.id})`);
  check(await page.$eval('#lifehud', (e) => e.classList.contains('on')), 'the life card is shown');
  check(await page.evaluate(() => window.genesis.r.playerCitizen === window.genesis.w.ext.player.cit), 'the map marks the player');
  check(await page.evaluate(() => window.genesis.w.ext.mode === 'mortal'), 'the world records the mode');
  await page.evaluate(() => window.genesis.setSpeed(0));
  await page.evaluate(() => { const g = window.genesis; const c = g.w.cById.get(g.w.ext.player.cit); c.wealth = Math.max(c.wealth, 400); });
  await page.screenshot({ path: `${out}/m3-life.png` });

  // 3. work: take up a different open job through the dialog
  await page.locator('#lifehud [data-life="work"]').click();
  await wait(300);
  const jobBtn = await page.$$('.modal.life .tbl.life button[data-la]:not([disabled])');
  check(jobBtn.length > 0, `work dialog lists open work (${jobBtn.length})`);
  const target = await page.evaluate((b) => JSON.parse(b.dataset.la).prof, jobBtn[0]);
  await jobBtn[0].click();
  await wait(300);
  m = await me(page);
  check(m.prof === target, `took up work as ${target} (now ${m.prof})`);
  check(!!(await page.$('.lnote.ok')), 'the dialog reports the result');
  await page.screenshot({ path: `${out}/m4-work.png` });

  // 4. market: buy food (coins and granary change)
  await page.click('[data-ltab="market"]');
  await wait(200);
  const m0 = await me(page);
  const buy = await page.$('.modal.life button[data-la*="food"]:not([disabled])');
  if (buy) {
    await buy.click(); await wait(300);
    const m1 = await me(page);
    check(m1.food > m0.food && m1.wealth < m0.wealth, `bought food: ${Math.round(m0.food)} → ${Math.round(m1.food)} days, ${Math.round(m0.wealth)} → ${Math.round(m1.wealth)} coins`);
  } else check(true, 'market: nothing to buy (larder full or granary empty)');

  // 5. people: visit someone; their opinion is recorded
  await page.click('[data-ltab="people"]');
  await wait(200);
  // visit someone whose opinion can still move (one already at 100 cannot rise)
  const talks = await page.$$('.modal.life button[data-la*="talk"]:not([disabled])');
  const offered = await page.evaluate(() => {
    const w = window.genesis.w, me = w.cById.get(w.ext.player.cit);
    const all = [...document.querySelectorAll('.modal.life button[data-la*="talk"]')].map((b) => ({ o: w.cById.get(JSON.parse(b.dataset.la).who), off: b.disabled }));
    return { open: all.filter((x) => !x.off).length, wrong: all.filter((x) => !x.off && (x.o.home !== me.home || x.o.migration !== undefined)).length, awayShown: all.filter((x) => x.off && (x.o.home !== me.home || x.o.migration !== undefined)).length };
  });
  check(offered.wrong === 0, `visits are offered only to people in town (${offered.open} offered, ${offered.awayShown} listed as away)`);
  let talk = talks[0];
  for (const b of talks) {
    const op = await page.evaluate((b) => { const w = window.genesis.w; return w.cById.get(JSON.parse(b.dataset.la).who).rel.get(w.ext.player.cit) ?? 0; }, b);
    if (op < 95) { talk = b; break; }
  }
  check(!!talk, 'people dialog offers visits');
  if (talk) {
    const who = await page.evaluate((b) => JSON.parse(b.dataset.la).who, talk);
    const op0 = await page.evaluate((id) => window.genesis.w.cById.get(id).rel.get(window.genesis.w.ext.player.cit) ?? 0, who);
    await talk.click(); await wait(300);
    const op1 = await page.evaluate((id) => window.genesis.w.cById.get(id).rel.get(window.genesis.w.ext.player.cit) ?? 0, who);
    const seen = await page.evaluate(() => ({ open: !!document.querySelector('.modal.life'), note: document.querySelector('.modal.life .lnote')?.textContent ?? '', tab: document.querySelector('.modal.life .ltabs .on')?.textContent ?? '' }));
    check(op1 !== op0 || op0 >= 99.5, `a visit changed their opinion (${Math.round(op0)} → ${Math.round(op1)}; dialog ${seen.open ? `open on ${seen.tab}` : 'closed'}${seen.note ? `, note "${seen.note}"` : ''})`);
    const again = await page.evaluate((id) => !!document.querySelector(`.modal.life button[data-la*='"who":${id}'][data-la*="talk"][disabled]`), who);
    check(again, 'one visit a day: the button is now disabled');
  }
  await page.screenshot({ path: `${out}/m5-people.png` });

  // 6. journey: move to the nearest reachable town
  await page.click('[data-ltab="journey"]');
  await wait(200);
  const mv = await page.$('.modal.life button[data-la*="move"]:not([disabled])');
  if (mv) {
    const to = await page.evaluate((b) => JSON.parse(b.dataset.la).to, mv);
    await mv.click(); await wait(300);
    m = await me(page);
    check(m.home === to, `moved to town ${to} (home now ${m.home})`);
  } else check(true, 'journey: no reachable town');
  // 7. story lists the choices
  await page.click('[data-ltab="story"]');
  await wait(200);
  const n = await page.$$eval('.modal.life .loglist li', (l) => l.length);
  check(n >= 3, `the story lists ${n} entries`);
  await page.screenshot({ path: `${out}/m6-story.png` });
  await page.keyboard.press('Escape');
  await wait(200);

  // 8. time passes; the person lives on autonomously where the player has not chosen
  await page.evaluate(() => window.genesis.setSpeed(3));
  await wait(3000);
  await page.evaluate(() => window.genesis.setSpeed(0));
  const after = await page.evaluate(() => window.genesis.w.tick);
  check(after > before, `the world kept running (${after - before} days)`);

  // 9. save and reload: mode and life survive
  const pid = (await me(page)).id;
  await page.evaluate(async () => { await window.genesis.quickSave(); });
  await wait(800);
  await page.reload({ waitUntil: 'networkidle0' });
  await wait(600);
  await page.click('#t-cont');
  await wait(1500);
  const re = await page.evaluate(() => ({ mode: window.genesis.gameMode, cit: window.genesis.w.ext.player?.cit, hud: document.querySelector('#lifehud').classList.contains('on') }));
  check(re.mode === 'mortal' && re.cit === pid && re.hud, `reloaded into Mortal mode as the same person (${JSON.stringify(re)})`);

  // 10. death and succession: give the person a child, then let them die
  await page.evaluate(() => window.genesis.setSpeed(0));
  const heir = await page.evaluate(() => {
    const g = window.genesis; const w = g.w; const c = w.cById.get(w.ext.player.cit);
    let kid = c.children.map((id) => w.cById.get(id)).find(Boolean);
    if (!kid) { // adopt the youngest child in town so there is someone to carry on
      kid = w.citizens.filter((o) => o.home === c.home && o.prof === 'child').sort((a, b) => b.born - a.born)[0];
      if (kid) c.children.push(kid.id);
    }
    w.kill(c, 'a fever');
    return kid?.id ?? -1;
  });
  await wait(800);
  // the dialog offers the child we made sure of, or other kin (a spouse, a sibling), or else another life
  if (heir >= 0) check(!!(await page.$(`.modal [data-heir="${heir}"]`)), 'the death dialog offers heirs');
  else check(!!(await page.$('.modal [data-heir]')) || !!(await page.$('.modal [data-d="choose"]')), 'the death dialog offers kin or another life');
  await page.screenshot({ path: `${out}/m7-death.png` });
  const pickId = heir >= 0 ? heir : await page.$eval('.modal [data-heir]', (b) => +b.dataset.heir).catch(() => -1);
  if (pickId >= 0) {
    await page.click(`.modal [data-heir="${pickId}"]`);
    await wait(800);
    const now = await me(page);
    check(now.alive && now.id === pickId, `continued as the heir (${now.id})`);
    const lives = await page.evaluate(() => window.genesis.w.ext.player.lives.length);
    check(lives >= 2, `lives lived: ${lives}`);
  } else await page.click('.modal [data-d="god"]');
  await page.screenshot({ path: `${out}/m8-heir.png` });

  // 11. back to God: powers return, the possessed person still lives
  await page.click('[data-gm="god"]');
  await wait(300);
  check(await page.$eval('.powers-group', (e) => getComputedStyle(e).display !== 'none'), 'God mode restores the powers');
  check(await page.$eval('#lifehud', (e) => !e.classList.contains('on')), 'the life card hides outside Mortal mode');
} catch (e) {
  fails.push(`exception: ${e.message}`);
  console.log(e);
} finally {
  await browser.close();
  spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  await wait(500);
  console.log(`errors: ${errors.length ? errors.join('\n') : 'none'}`);
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  process.exit(fails.length || errors.length ? 1 : 0);
}
