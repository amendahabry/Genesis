// Plays Ruler Mode through the real UI: take a throne, issue decrees from the
// council dialog, check each changed the world, wage war and sue for peace, save
// and reload, then give up the throne and live on. Usage: node tools/ruler-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? '.';
mkdirSync(out, { recursive: true });
const PORT = 4185;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
const fails = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const realm = (page) => page.evaluate(() => {
  const g = window.genesis, w = g.w, f = w.playerRealm();
  if (!f) return null;
  const towns = w.settlements.filter((s) => s.faction === f.id && (s._pop ?? 0) > 0);
  return { id: f.id, ruler: f.ruler, decree: JSON.parse(JSON.stringify(f.decree ?? {})), tax: towns.reduce((a, s) => a + s.taxRate, 0) / towns.length, cap: w.sById.get(f.capital)?.treasury ?? 0, deeds: w.ext.player.deeds.length };
});
const note = (page) => page.$eval('.modal .lnote', (e) => ({ ok: e.classList.contains('ok'), txt: e.textContent.trim() })).catch(() => null);
const setRange = (page, sel, v) => page.$eval(sel, (e, v) => { e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const steps = (page, n) => page.evaluate((n) => { const w = window.genesis.w; for (let i = 0; i < n; i++) w.step(); }, n);

try {
  const page = await browser.newPage();
  // these tests drive the app directly: no welcome screen or tour
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(async () => { localStorage.clear(); await new Promise((r) => { const q = indexedDB.deleteDatabase('genesis-saves'); q.onsuccess = q.onerror = q.onblocked = r; }); });
  await page.click('#t-quick');
  await wait(800);
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120 * 25; i++) g.w.step(); });

  // 1. Shift+R: choose a realm
  await page.keyboard.down('Shift'); await page.keyboard.press('KeyR'); await page.keyboard.up('Shift');
  await wait(300);
  check(!!(await page.$('.modal [data-realm-pick]')), 'Shift+R opens the choose-a-throne dialog');
  await page.screenshot({ path: `${out}/r1-choose.png` });
  await page.click('.modal [data-realm-pick]');
  await wait(1000);
  await page.evaluate(() => window.genesis.setSpeed(0));
  let r = await realm(page);
  check(!!r, `a throne was taken (${JSON.stringify(r && { id: r.id, ruler: r.ruler })})`);
  check(await page.evaluate(() => window.genesis.gameMode === 'ruler' && window.genesis.w.ext.mode === 'ruler'), 'Ruler mode is on and recorded');
  check(await page.$eval('#lifehud', (e) => e.classList.contains('on') && e.classList.contains('realm')), 'the throne card is shown');
  check(await page.$eval('.powers-group', (e) => getComputedStyle(e).display === 'none'), 'no divine powers in Ruler mode');
  await page.screenshot({ path: `${out}/r2-hud.png` });

  // 2. Treasury: tax decree, then a season later the towns comply
  await page.evaluate(() => { const g = window.genesis; const f = g.w.playerRealm(); const cap = g.w.sById.get(f.capital); cap.treasury = Math.max(cap.treasury, 500); });
  await page.click('#lifehud [data-realm="treasury"]');
  await wait(300);
  check(!!(await page.$('.modal.realm [data-in="tax"]')), 'the council opens on the treasury');
  await setRange(page, '.modal.realm [data-in="tax"]', 36);
  await page.click('.modal.realm [data-from="tax"]');
  await wait(200);
  let n = await note(page);
  r = await realm(page);
  check(n?.ok && Math.abs(r.decree.tax - 0.36) < 1e-9, `tax decree issued (${n?.txt})`);
  await setRange(page, '.modal.realm [data-bud="schools"]', 90);
  await page.click('.modal.realm [data-from="budget"]');
  await wait(200);
  r = await realm(page);
  check(r.decree.budget && r.decree.budget.schools === 90, `budget decree issued (${JSON.stringify(r.decree.budget)})`);
  await page.screenshot({ path: `${out}/r3-treasury.png` });
  const tax0 = r.tax;

  // 3. Army & posts: levy
  await page.click('.modal.realm [data-rtab="posts"]');
  await wait(200);
  await setRange(page, '.modal.realm [data-in="levy"]', 200);
  await page.click('.modal.realm [data-from="levy"]');
  await wait(200);
  r = await realm(page);
  check(r.decree.levy === 2, `levy decree issued (${r.decree.levy})`);

  // 4. Towns: order a house in the capital
  await page.click('.modal.realm [data-rtab="towns"]');
  await wait(200);
  const capId = await page.evaluate(() => window.genesis.w.playerRealm().capital);
  await page.select(`.modal.realm [data-in="bld${capId}"]`, 'house');
  await page.click(`.modal.realm [data-from="bld${capId}"]`);
  await wait(200);
  n = await note(page);
  r = await realm(page);
  check(n?.ok && r.decree.orders?.[capId] === 'house', `building order issued (${n?.txt})`);
  await page.screenshot({ path: `${out}/r4-towns.png` });
  await page.click('.modal [data-close]');
  await wait(100);

  // a season and a half passes: taxes follow, the order is begun
  await steps(page, 50);
  r = await realm(page);
  check(r.tax > tax0 + 0.08, `towns raised taxes after the decree (${tax0.toFixed(3)} → ${r.tax.toFixed(3)})`);
  const begun = await page.evaluate((capId) => { const w = window.genesis.w; return !w.playerRealm().decree.orders?.[capId] && w.events.some((e) => e.set === capId && e.txt.includes('by order of')); }, capId);
  check(begun, 'the capital began the ordered building');

  // 5. Foreign: a gift, then war and an envoy for peace
  await page.keyboard.press('KeyN');
  await wait(300);
  check(!!(await page.$('.modal.realm [data-rtab="foreign"].on')), 'N opens the foreign tab');
  const giftInfo = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => JSON.parse(x.dataset.ra).k === 'gift' && !x.disabled);
    if (!b) return null;
    const a = JSON.parse(b.dataset.ra); const w = window.genesis.w; const o = w.fById.get(a.fac);
    return { fac: a.fac, amt: a.amt, op: o.relations[w.playerRealm().id]?.opinion ?? 0 };
  });
  if (giftInfo) {
    const cap0 = (await realm(page)).cap;
    await page.evaluate((fac) => [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => { const a = JSON.parse(x.dataset.ra); return a.k === 'gift' && a.fac === fac; }).click(), giftInfo.fac);
    await wait(200);
    const after = await page.evaluate((fac) => { const w = window.genesis.w; return w.fById.get(fac).relations[w.playerRealm().id].opinion; }, giftInfo.fac);
    const cap1 = (await realm(page)).cap;
    check(Math.abs(cap0 - cap1 - giftInfo.amt) < 1e-6 && after > giftInfo.op, `a gift of ${giftInfo.amt} cost the capital and warmed the other court (${giftInfo.op.toFixed(1)} → ${after.toFixed(1)})`);
  } else check(false, 'no realm to send a gift to');
  const warFac = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => JSON.parse(x.dataset.ra).k === 'war' && !x.disabled);
    if (!b) return null; b.click(); return JSON.parse(b.dataset.ra).fac;
  });
  await wait(200);
  n = await note(page);
  const st = await page.evaluate((fac) => { const w = window.genesis.w; return w.playerRealm().relations[fac]?.state; }, warFac);
  check(warFac !== null && n?.ok && st === 'war', `war declared through the council (${n?.txt})`);
  await page.screenshot({ path: `${out}/r5-foreign.png` });
  await page.evaluate((fac) => [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => { const a = JSON.parse(x.dataset.ra); return a.k === 'peace' && a.fac === fac && !a.tribute; }).click(), warFac);
  await wait(200);
  n = await note(page);
  check(!!n, `the envoys returned with an answer (${n?.ok ? 'accepted' : 'refused'}: ${n?.txt})`);
  // a second envoy at once is refused by the cooldown
  const again = await page.evaluate((fac) => { const w = window.genesis.w; return w.playerRealm()?.relations[fac]?.state; }, warFac);
  if (again === 'war') {
    await page.evaluate((fac) => [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => { const a = JSON.parse(x.dataset.ra); return a.k === 'peace' && a.fac === fac && !a.tribute; }).click(), warFac);
    await wait(200);
    n = await note(page);
    check(n && !n.ok, `envoys cannot be sent again at once (${n?.txt})`);
  }

  // 6. Law & faith and the record of the reign
  await page.click('.modal.realm [data-rtab="law"]');
  await wait(200);
  check(!!(await page.$('.modal.realm [data-in="law"]')), 'the law tab shows the succession law');
  await page.screenshot({ path: `${out}/r6-law.png` });
  await page.click('.modal.realm [data-rtab="chronicle"]');
  await wait(200);
  const decrees = await page.$$eval('.modal.realm .loglist li', (l) => l.length);
  r = await realm(page);
  check(decrees >= 5 && r.deeds >= 5, `the reign records its decrees (${decrees} shown)`);
  await page.click('.modal [data-close]');
  await wait(100);

  // 7. save and reload: the throne and the decrees survive
  const before = await realm(page);
  await page.evaluate(async () => { await window.genesis.quickSave(); });
  await wait(800);
  await page.reload({ waitUntil: 'networkidle0' });
  await wait(600);
  await page.click('#t-cont');
  await wait(1500);
  await page.evaluate(() => window.genesis.setSpeed(0));
  const re = await realm(page);
  check(!!re && re.id === before.id && re.decree.tax === before.decree.tax && (await page.evaluate(() => window.genesis.gameMode)) === 'ruler', 'reloaded into Ruler mode on the same throne with the same decrees');

  // 8. the court does not decide for the player: run two years and look for wars the realm declared by itself
  const mark = await page.evaluate(() => window.genesis.w.events.at(-1)?.id ?? 0);
  await steps(page, 240);
  const own = await page.evaluate((mark) => { const w = window.genesis.w; const f = w.playerRealm(); return f ? w.events.filter((e) => e.id > mark && e.txt.startsWith(`⚔️ The ${f.name} declared war`)).length : -1; }, mark);
  check(own <= 0, `the realm declared no war on its own (${own < 0 ? 'throne lost meanwhile' : own})`);

  // 9. give up the throne: the realm chooses a successor and the player lives on
  if (await realm(page)) {
    await page.keyboard.press('KeyJ');
    await wait(200);
    await page.click('.modal.realm [data-rtab="law"]');
    await wait(200);
    await page.evaluate(() => [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => JSON.parse(x.dataset.ra).k === 'abdicate').click());
    await wait(200);
  }
  await page.evaluate(() => window.genesis.setSpeed(1));
  for (let k = 0; k < 20 && !(await page.$('.modal [data-f]')); k++) await wait(200);
  check(!!(await page.$('.modal [data-f]')), 'the reign-ended dialog appears');
  const fell = await page.evaluate(() => window.genesis.w.ext.player.fell);
  check(!!fell && fell.how.length > 0, `the fall is recorded: "${fell?.how}"`);
  await page.screenshot({ path: `${out}/r7-fall.png` });
  const live = await page.$('.modal [data-f="live"]');
  if (live) {
    await live.click();
    await wait(400);
    const st2 = await page.evaluate(() => ({ mode: window.genesis.gameMode, cit: window.genesis.w.ext.player.cit, realm: window.genesis.w.playerRealm()?.id ?? null }));
    check(st2.mode === 'mortal' && st2.cit >= 0 && st2.realm === null, `lives on as an ordinary person (${JSON.stringify(st2)})`);
  }
  await page.screenshot({ path: `${out}/r8-after.png` });
} finally {
  await browser.close();
  spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  await wait(500);
  console.log(`errors: ${errors.length ? errors.join('\n') : 'none'}`);
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  process.exit(fails.length || errors.length ? 1 : 0);
}
