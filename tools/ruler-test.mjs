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


/** Which throne the test takes, of those the choose-a-throne dialog offers (run in the page). */
const chooseThrone = () => {
    const w = window.genesis.w;
    const ids = [...document.querySelectorAll('.modal [data-realm-pick]')].map((b) => +b.dataset.realmPick);
    // and one with a neighbour worth fighting: a town besides its capital, within reach
    const foeOf = (f) => w.factions.some((o) => !o.dead && o !== f && f.relations[o.id]?.state !== 'alliance' && (o._settlements ?? []).some((s) => s.id !== o.capital) && (o._settlements ?? []).some((s) => (f._settlements ?? []).some((m) => Math.hypot(s.x - m.x, s.y - m.y) < 75 * w.fxOf(f.id).travel && w.reachable(f.id, m.x, m.y, s.x, s.y))));
    const score = (id) => { const f = w.fById.get(id), c = w.cById.get(f.ruler); return (f.law === 'election' || f.law === 'elective' || f.nextElection !== undefined || /League|Republic/.test(f.name) ? -100 : 0) + (foeOf(f) ? 60 : 0) - (c ? w.ageOf(c) : 99) + (f._settlements?.length ?? 0) * 3 + (f._settlements ?? []).reduce((a, s) => a + (s._pop ?? 0), 0) * 2
      - (Object.values(f.relations).some((r) => r.state === 'war') ? 80 : 0); };
    const adults = (id) => (w.fById.get(id)._settlements ?? []).flatMap((s) => s._res ?? []).filter((c) => c.prof !== 'child').length;
    // a throne with a town worth marching on, if any is offered, and of those one with a court worth testing
    // an election would end the whole test; a throne without a foe in reach only skips the war sections
    const elective = (f) => f.law === 'election' || f.law === 'elective' || f.nextElection !== undefined || /League|Republic|Commune/.test(f.name);
    const firm = ids.filter((id) => !elective(w.fById.get(id)));
    const base = firm.length ? firm : ids;
    const warlike = base.filter((id) => foeOf(w.fById.get(id)));
    // a war it can win: at war a capital sends most of its soldiers away, and a stronger foe takes it (measured over
    // 53 worlds: 62% of thrones fell within 400 days fighting the first foe in reach, 43% fighting the weakest, 18% at peace)
    const weakFoe = (f) => w.factions.some((o) => !o.dead && o !== f && f.relations[o.id]?.state !== 'alliance' && (o._pop ?? 0) < (f._pop ?? 0) && (o._settlements ?? []).some((s) => s.id !== o.capital) && (o._settlements ?? []).some((s) => (f._settlements ?? []).some((m) => Math.hypot(s.x - m.x, s.y - m.y) < 75 * w.fxOf(f.id).travel && w.reachable(f.id, m.x, m.y, s.x, s.y))));
    const winnable = warlike.filter((id) => weakFoe(w.fById.get(id)));
    const pool0 = winnable.length ? winnable : warlike.length ? warlike : base;
    // and a ruler not near the end of their years: the test runs for about four years of world time
    const youngish = pool0.filter((id) => { const c = w.cById.get(w.fById.get(id).ruler); return c && w.ageOf(c) < 55; });
    const pool = youngish.length ? youngish : pool0;
    const big = pool.filter((id) => adults(id) >= 10);
    return (big.length ? big : pool).sort((a, b) => score(b) - score(a))[0];
  };

/**
 * The ruler died, or the throne was otherwise lost, before the test was done with it: as a player would, go on
 * from the fall dialog, reigning on as the heir if one of the ruler's blood succeeds, else taking another throne.
 */
const recoveries = [];
async function recover(page, where) {
  const how = await page.evaluate(() => window.genesis.w.ext.player?.fell?.how ?? '?');
  // the fall is shown once no other dialog is open: close them, the way a player would
  const fallShown = () => page.evaluate(() => [...document.querySelectorAll('.modal')].some((m) => m.textContent.includes('The reign has ended')));
  let shown = false;
  for (let k = 0; k < 12 && !shown; k++) {
    // close the other dialogs, never the fall itself: the game shows the fall once, and closing it loses it
    if (await fallShown()) { shown = true; break; }
    await page.evaluate(() => document.querySelectorAll('.modal [data-close]').forEach((b) => { if (!b.closest('.modal').textContent.includes('The reign has ended')) b.click(); }));
    // Escape only while some dialog is still open: with none open it opens the pause menu, which would hide the fall
    if (k && !(await fallShown()) && await page.evaluate(() => !!document.querySelector('.modal'))) await page.keyboard.press('Escape');
    await wait(500);
    shown = await fallShown();
  }
  check(shown, `the fall was shown: ${how}`);
  if (!shown) throw new Error(`the throne was lost ${where} and no fall dialog came: ${how} ${await page.evaluate(() => JSON.stringify({ mode: window.genesis.gameMode, cit: window.genesis.w.ext.player.cit, fell: window.genesis.w.ext.player.fell?.t, modals: [...document.querySelectorAll('.modal')].map((m) => `${m.className}: ${m.textContent.trim().slice(0, 60)}`) }))}`);
  const heir = await page.evaluate(() => { const b = document.querySelector('.modal [data-f="heir"]'); if (b) b.click(); return !!b; });
  if (!heir) {
    await page.evaluate(() => document.querySelector('.modal [data-f="rule"]').click());
    await page.waitForSelector('.modal [data-realm-pick]', { timeout: 5000 });
    const id = await page.evaluate(chooseThrone);
    await page.evaluate((id) => document.querySelector(`.modal [data-realm-pick="${id}"]`).click(), id);
  }
  await wait(800);
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); const f = g.w.playerRealm(); if (f) { const cap = g.w.sById.get(f.capital); if (cap) cap.treasury = Math.max(cap.treasury, 500); } document.querySelectorAll('.modal [data-close]').forEach((b) => b.click()); });
  const r = await realm(page);
  check(!!r, `${heir ? 'reigned on as the heir' : 'took another throne'} after the reign ended ${where}`);
  if (!r) throw new Error(`no throne after the fall ${where}`);
  recoveries.push(`${where}: ${how.slice(0, 80)} → ${heir ? 'the heir' : 'another throne'}`);
  return r;
}

try {
  const page = await browser.newPage();
  // these tests drive the app directly: no welcome screen or tour
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  // a world where the war sections can run: some realm with a town besides its capital within reach of
  // another realm. Some worlds have none at year 25 (every realm a single town); then a new world is made.
  let tries = 0;
  for (;;) {
    tries++;
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
    await page.evaluate(async () => { localStorage.clear(); await new Promise((r) => { const q = indexedDB.deleteDatabase('genesis-saves'); q.onsuccess = q.onerror = q.onblocked = r; }); });
    await page.click('#t-quick');
    await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 50 }); // loading ends by setting the world going: paused before that, it would run on
    const warlike = await page.evaluate(() => {
      const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120 * 25; i++) g.w.step();
      const w = g.w, live = w.factions.filter((f) => !f.dead && w.cById.has(f.ruler));
      return live.some((f) => live.some((o) => o !== f && (o._settlements ?? []).some((s) => s.id !== o.capital) && (o._settlements ?? []).some((s) => (f._settlements ?? []).some((m) => Math.hypot(s.x - m.x, s.y - m.y) < 75 * w.fxOf(f.id).travel && w.reachable(f.id, m.x, m.y, s.x, s.y)))));
    });
    if (warlike || tries >= 4) break;
  }
  if (tries > 1) console.log(`     (${tries} worlds made before one had a town worth marching on)`);

  // 1. Shift+R: choose a realm
  await page.keyboard.down('Shift'); await page.keyboard.press('KeyR'); await page.keyboard.up('Shift');
  await wait(300);
  check(!!(await page.$('.modal [data-realm-pick]')), 'Shift+R opens the choose-a-throne dialog');
  await page.screenshot({ path: `${out}/r1-choose.png` });
  // the most secure throne on offer, so that a natural fall (old age, an election, a coup, a small realm's collapse)
  // does not cut the test short: a populous realm at peace, not elective, with a young ruler
  const pick = await page.evaluate(chooseThrone);
  // a great moment may be held on screen just now: the council waits for it, as a player would
  await page.waitForFunction(() => !window.genesis.hold, { timeout: 15000 }).catch(() => {});
  await page.evaluate((id) => document.querySelector(`.modal [data-realm-pick="${id}"]`).click(), pick);
  await wait(1000);
  await page.evaluate(() => window.genesis.setSpeed(0));
  let r = await realm(page);
  check(!!r, `a throne was taken (${JSON.stringify(r ? { id: r.id, ruler: r.ruler } : { pick, note: await note(page) })})`);
  if (!r) throw new Error('no throne to test');
  check(await page.evaluate(() => window.genesis.gameMode === 'ruler' && window.genesis.w.ext.mode === 'ruler'), 'Ruler mode is on and recorded');
  check(await page.$eval('#lifehud', (e) => e.classList.contains('on') && e.classList.contains('realm')), 'the throne card is shown');
  check(await page.$eval('.powers-group', (e) => getComputedStyle(e).display === 'none'), 'no divine powers in Ruler mode');
  await page.screenshot({ path: `${out}/r2-hud.png` });

  // 2. Treasury: tax decree, then a season later the towns comply
  await page.evaluate(() => { const g = window.genesis; const f = g.w.playerRealm(); const cap = g.w.sById.get(f.capital); cap.treasury = Math.max(cap.treasury, 500); });
  await page.waitForSelector('#lifehud [data-realm="treasury"]');
  await page.evaluate(() => document.querySelector('#lifehud [data-realm="treasury"]').click()); // in the page: the card redraws often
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
  await setRange(page, '.modal.realm [data-in="levy"]', 250); // the highest levy: the war below wants an army of six or more
  await page.click('.modal.realm [data-from="levy"]');
  await wait(200);
  r = await realm(page);
  check(r.decree.levy === 2.5, `levy decree issued (${r.decree.levy})`);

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
  let newReign = false;
  if (!r) { r = await recover(page, 'while the decrees took effect'); newReign = true; console.log('     (a new reign: the tax and building checks belong to the old one and are not exercised)'); }
  else check(r.tax > tax0 + 0.08, `towns raised taxes after the decree (${tax0.toFixed(3)} → ${r.tax.toFixed(3)})`);
  // a town already building finishes its current work first: wait for it, for at most two more years
  const begun = !newReign && await page.evaluate((capId) => {
    const w = window.genesis.w;
    const done = () => !w.playerRealm()?.decree.orders?.[capId] && w.events.some((e) => e.set === capId && e.txt.includes('began') && e.txt.includes('by order of'));
    for (let d = 0; d < 240 && !done() && w.playerRealm(); d++) w.step();
    return done();
  }, capId);
  if (!newReign && !(await realm(page))) { await recover(page, 'while the building was awaited'); console.log('     (a new reign: the building check belongs to the old one and is not exercised)'); }
  else if (!newReign) check(begun, 'the capital began the ordered building');

  // 4b. Court: a spymaster, a conspiracy found, and an arrest (in peacetime, before the war below)
  await page.keyboard.press('KeyI');
  await wait(300);
  check(!!(await page.$('.modal.realm [data-rtab="court"].on')), 'I opens the court tab');
  await page.evaluate(() => [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => x.dataset.from === 'spym').click());
  await wait(200);
  n = await note(page);
  const smId = await page.evaluate(() => window.genesis.w.playerRealm()?.decree?.spymaster);
  if (smId === undefined) console.log('     court state:', await page.evaluate(() => { const w = window.genesis.w, f = w.playerRealm(); const res = (f?._settlements ?? []).flatMap((s) => s._res ?? []); return JSON.stringify({ fid: f?.id, towns: f?._settlements?.length, pops: f?._settlements?.map((s) => s._pop), res: res.length, adults: res.filter((c) => c.prof !== 'child').length, tick: w.tick }); }));
  if (!(await realm(page))) throw new Error(`the throne was lost before the court: ${await page.evaluate(() => JSON.stringify({ fell: window.genesis.w.ext.player?.fell, tick: window.genesis.w.tick, speed: window.genesis.speed }))}`);
  const noCandidates = smId === undefined && (await page.evaluate(() => document.querySelectorAll('.modal.realm [data-in="spym"] option').length)) === 0;
  if (noCandidates) console.log('     (nobody in the realm can serve as spymaster: the court section is not exercised)');
  else check(n?.ok && smId !== undefined, `a spymaster was named${n && !n.ok ? ` ${await page.evaluate(() => { const w = window.genesis.w, f = w.playerRealm(), id = +document.querySelector('.modal.realm [data-in="spym"]')?.value, c = w.cById.get(id); return JSON.stringify({ id, tick: w.tick, speed: window.genesis.speed, prof: c?.prof, army: c?.army, jail: c ? c.jailUntil > w.tick : null, age: c ? Math.floor(w.ageOf(c)) : null, plotLeader: w.ext.plots.some((p) => p.faction === f.id && p.leader === id), resident: (f._settlements ?? []).some((s) => (s._res ?? []).some((r) => r.id === id)) }); })}` : ''} (${n?.txt ?? await page.evaluate(() => JSON.stringify({ btn: document.querySelector('.modal.realm [data-from="spym"]')?.outerHTML.slice(0, 200), opts: document.querySelectorAll('.modal.realm [data-in="spym"] option').length, modals: [...document.querySelectorAll('.modal')].map((m) => m.className), tab: document.querySelector('.modal.realm [data-rtab].on')?.dataset.rtab }))})`);
  // a sharp spymaster, so the plot is found in a season or two (the odds themselves are unit-tested): the longer
  // the world runs here, the likelier a chance death or a lost throne cuts the test short
  const sharpen = () => page.evaluate(() => { const w = window.genesis.w, c = w.cById.get(w.playerRealm()?.decree?.spymaster); if (c) { c.traits.int = 1; c.skills.lore = 100; c.skills.lead = 100; c.renown = 100; } return c?.id; });
  await sharpen();
  let found = null, renamed = 0;
  const seasons = [];
  for (let s = 0; s < (noCandidates ? 0 : 12) && !found; s++) {
    // a spymaster who died or left is replaced from the court tab, as a player would
    if (await page.evaluate(() => { const w = window.genesis.w, f = w.playerRealm(); return !!f && !w.cById.has(f.decree?.spymaster ?? -1); })) {
      await page.evaluate(() => window.genesis.openRealm('court'));
      await wait(200);
      await page.evaluate(() => [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => x.dataset.from === 'spym')?.click());
      await wait(200);
      if (await sharpen()) renamed++;
      else console.log(`     (a new spymaster could not be named: ${JSON.stringify(await note(page))}; ${await page.evaluate(() => document.querySelectorAll('.modal.realm [data-in="spym"] option').length)} candidates offered)`);
    }
    // the planted plot lives only from just after the season's plot day (t%30 = 7) to just after the
    // spymaster's watch (t%30 = 0), so it can never grow or strike: the test cannot topple the throne itself
    const r = await page.evaluate(() => {
      const w = window.genesis.w;
      while (w.tick % 30 !== 8) w.step();
      const f = w.playerRealm();
      if (!f) return { lost: true };
      const smId = f.decree?.spymaster;
      if (!w.cById.has(smId ?? -1)) return { noSpy: true };
      const adults = f._settlements.flatMap((s) => s._res ?? []).filter((c) => w.cById.has(c.id) && c.faction === f.id && c.prof !== 'child' && c.id !== f.ruler && c.id !== smId && c.jailUntil <= w.tick && c.army === undefined)
        .sort((a, b) => Number(a.prof === 'soldier') - Number(b.prof === 'soldier') || w.ageOf(a) - w.ageOf(b) || a.id - b.id).slice(0, 6).map((c) => c.id);
      if (adults.length < 2) { const res = f._settlements.flatMap((s) => s._res ?? []); return { tooSmall: true, people: res.length, kids: res.filter((c) => c.prof === 'child').length, armed: res.filter((c) => c.army !== undefined).length, jailed: res.filter((c) => c.jailUntil > w.tick).length }; }
      w.ext.plots = w.ext.plots.filter((p) => p.faction !== f.id);
      const id = w.id();
      w.ext.plots.push({ id, faction: f.id, leader: adults[0], members: adults, since: w.tick, aim: 'throne', bloc: 'commoners' });
      while (w.tick % 30 !== 1) w.step();
      if (!w.playerRealm()) return { lost: true };
      const x = f.decree?.intel?.find((q) => q.plot === id);
      if (x) { const p = w.ext.plots.find((q) => q.id === x.plot); return { plot: x.plot, truthful: !!p && x.known.every((m) => p.members.includes(m)), known: x.known.length, members: p?.members.length, t: w.tick, lead: p?.leader }; }
      w.ext.plots = w.ext.plots.filter((p) => p.id !== id);
      return null;
    });
    if (r?.lost) { await recover(page, 'while the spymaster watched'); seasons.push('a new reign'); continue; }
    seasons.push(r?.noSpy ? 'no spymaster' : r === null ? 'not found' : 'found');
    if (r?.noSpy) continue;
    found = r;
    if (r?.tooSmall) break;
  }
  if (renamed) console.log(`     (the spymaster was lost and replaced ${renamed} time${renamed > 1 ? 's' : ''})`);
  if (noCandidates) { /* reported above */ } else if (found?.tooSmall) console.log(`     (too few grown people to conspire, so the plot and arrest are not exercised: ${JSON.stringify(found)})`);
  else check(!!found?.plot && found.truthful, `the spymaster uncovered a plot and named only its members (${JSON.stringify(found)}; seasons: ${seasons.join(', ')})`);
  if (found?.plot) {
    await page.evaluate(() => window.genesis.openRealm('court'));
    await wait(200);
    await page.screenshot({ path: `${out}/r4b-court.png` });
    await page.evaluate((plot) => [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => { const a = JSON.parse(x.dataset.ra); return a.k === 'plot' && a.plot === plot && a.how === 'arrest'; }).click(), found.plot);
    await wait(200);
    n = await note(page);
    const gone = await page.evaluate((plot) => !window.genesis.w.ext.plots.some((p) => p.id === plot), found.plot);
    check(n?.ok && gone, `arresting the plotters ended the plot (${n?.txt}${n?.ok ? '' : ' ' + await page.evaluate((lead) => { const w = window.genesis.w, c = w.cById.get(lead), a = w.archive?.get?.(lead); return JSON.stringify({ tick: w.tick, alive: !!c, fac: c?.faction, realm: w.playerRealm()?.id, died: a?.died, cause: a?.cause, hist: (c ?? a)?.life?.slice(-3) }); }, found.lead)})`);
  }

  await page.click('.modal [data-close]');
  await wait(100);

  // 5. Foreign: a gift, then war and an envoy for peace (coins enough for a gift: the capital may have spent its own)
  await page.evaluate(() => { const g = window.genesis, f = g.w.playerRealm(), cap = f && g.w.sById.get(f.capital); if (cap) cap.treasury = Math.max(cap.treasury, 500); });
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
    const w = window.genesis.w, f = w.playerRealm();
    const btns = [...document.querySelectorAll('.modal.realm [data-ra]')].filter((x) => JSON.parse(x.dataset.ra).k === 'war' && !x.disabled);
    // the weakest realm with a town besides its capital in reach: a war the test can see through
    const inReach = (o) => (o._settlements ?? []).some((s) => s.id !== o.capital) && (o._settlements ?? []).some((s) => (f._settlements ?? []).some((m) => Math.hypot(s.x - m.x, s.y - m.y) < 75 * w.fxOf(f.id).travel && w.reachable(f.id, m.x, m.y, s.x, s.y)));
    const pick = btns.map((b) => ({ b, o: w.fById.get(JSON.parse(b.dataset.ra).fac) })).filter((x) => x.o && inReach(x.o)).sort((a, b) => (a.o._pop ?? 0) - (b.o._pop ?? 0))[0]?.b ?? btns[0];
    if (!pick) return null; pick.click(); return JSON.parse(pick.dataset.ra).fac;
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

  // 5b. War: send the army against a chosen town, and bargain over towns for peace
  // fight a realm with a town besides its capital, within reach, if there is one
  const foe = await page.evaluate((warFac) => {
    const w = window.genesis.w, f = w.playerRealm();
    const ok = (o) => !o.dead && o !== f && f.relations[o.id]?.state !== 'alliance' && (o._settlements ?? []).some((s) => s.id !== o.capital) && (o._settlements ?? []).some((s) => (f._settlements ?? []).some((m) => Math.hypot(s.x - m.x, s.y - m.y) < 75 * w.fxOf(f.id).travel && w.reachable(f.id, m.x, m.y, s.x, s.y)));
    const cur = w.fById.get(warFac);
    if (cur && ok(cur) && f.relations[warFac]?.state === 'war') return { fac: warFac, fresh: false };
    const o = w.factions.filter(ok).sort((a, b) => (a._pop ?? 0) - (b._pop ?? 0))[0];
    return o ? { fac: o.id, fresh: f.relations[o.id]?.state !== 'war' } : null;
  }, warFac);
  if (foe?.fresh) {
    await page.evaluate((fac) => [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => { const a = JSON.parse(x.dataset.ra); return a.k === 'war' && a.fac === fac; })?.click(), foe.fac);
    await wait(200);
  }
  const atWarStill = foe && await page.evaluate((fac) => window.genesis.w.playerRealm()?.relations[fac]?.state === 'war', foe.fac);
  if (!foe) console.log('     (no realm with a town besides its capital within reach: march and terms not exercised)');
  if (atWarStill) {
    await page.click('.modal.realm [data-rtab="war"]');
    await wait(300);
    check(!!(await page.$('.modal.realm [data-rtab="war"].on')), 'the war tab opens');
    const march = await page.evaluate(() => {
      const b = [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => JSON.parse(x.dataset.ra).k === 'target' && JSON.parse(x.dataset.ra).set !== null && !x.disabled);
      if (!b) return null; b.click(); return JSON.parse(b.dataset.ra).set;
    });
    await wait(200);
    n = await note(page);
    const tgt = await page.evaluate(() => window.genesis.w.playerRealm()?.decree?.target);
    check(march !== null && n?.ok && tgt === march, `the army was ordered to march on a chosen town (${n?.txt})`);
    await page.screenshot({ path: `${out}/r5b-war.png` });

    // 5c. Generals and the armies in the field: name a general, split an army, send the part, join it again
    const gpick = await page.$eval('.modal.realm [data-in="gen"]', (s) => (s.options.length ? +s.value : -1)).catch(() => null);
    check(gpick !== null, 'the war tab has the generals section');
    if (gpick === -1) console.log('     (nobody in the realm can be named general: naming not exercised)');
    if (gpick !== null && gpick >= 0) {
      await page.click('.modal.realm [data-from="gen"]');
      await wait(200);
      n = await note(page);
      const g = await page.evaluate((id) => { const w = window.genesis.w, f = w.playerRealm(), c = w.cById.get(id); return { named: f.decree.generals?.includes(id), prof: c?.prof, row: !!document.querySelector(`.modal.realm [data-ra*='"k":"general"'][data-ra*='"cit":${id}'][data-ra*='"on":false']`), roll: f.decree.generals, relieve: [...document.querySelectorAll('.modal.realm [data-ra]')].map((b) => b.dataset.ra).filter((x) => x.includes('"general"')), shown: !!c && document.querySelector('.modal.realm')?.textContent.includes(c.name), tab: document.querySelector('.modal.realm [data-rtab].on')?.dataset.rtab, faction: c?.faction === f.id }; }, gpick);
      check(n?.ok && g.named && g.prof === 'soldier' && g.row, `a general was named and listed (${n?.txt}${n?.ok && !(g.named && g.prof === 'soldier' && g.row) ? ` ${JSON.stringify({ ...g, id: gpick })}` : ''})`);
    }
    // an army of six or more in the field: let the war run until one marches. The war is put back as it was
    // afterwards (from a snapshot kept in the page), so the peace terms below meet the same war.
    await page.evaluate(async () => { const g = window.genesis; window.__beforeArmies = await g.snapshotJson(g.w); });
    // most realms at year 25 cannot field six from one town (a town sends 70% of its free soldiers), so the
    // test musters the capital's grown people to nine soldiers, as it plants a plot above: set-up, undone by the
    // snapshot. Each is taken off their work tile as the game's own levy does.
    const mustered = await page.evaluate(() => {
      const w = window.genesis.w, f = w.playerRealm(), cap = w.sById.get(f.capital);
      const free = (cap._res ?? []).filter((c) => c.prof === 'soldier' && c.army === undefined && c.id !== f.ruler && !f.decree.generals?.includes(c.id));
      const able = (cap._res ?? []).filter((c) => c.prof !== 'soldier' && c.prof !== 'child' && c.prof !== 'priest' && c.army === undefined && !c.trip && c.migration === undefined && c.health > 0.6 && c.jailUntil <= w.tick && c.id !== f.ruler && c.id !== cap.leader && c.id !== f.decree.spymaster)
        .sort((a, b) => w.ageOf(a) - w.ageOf(b) || a.id - b.id).slice(0, Math.max(0, 9 - free.length));
      for (const c of able) { if (c.workTile >= 0 && w.workers[c.workTile] > 0) w.workers[c.workTile]--; c.workTile = -1; c.prof = 'soldier'; c.profSince = w.tick; }
      return { had: free.length, added: able.length };
    });
    console.log(`     (the capital had ${mustered.had} free soldiers; ${mustered.added} mustered for the test)`);
    let field = null, biggest = 0, days = 0, why = 'waited 400 days';
    for (let k = 0; k < 40 && !field; k++) {
      await steps(page, 10); days += 10;
      const look = await page.evaluate(() => { const w = window.genesis.w, f = w.playerRealm(); if (!f) return { lost: true }; const ours = w.armies.filter((x) => x.faction === f.id); const a = ours.find((x) => x.soldiers.length >= 6); return { field: a ? { id: a.id, n: a.soldiers.length, gen: a.general ?? null, target: a.target } : null, max: Math.max(0, ...ours.map((x) => x.soldiers.length)) }; });
      if (look.lost) { why = `the throne was lost (${await page.evaluate(() => (window.genesis.w.ext.player?.fell?.how ?? '?').slice(0, 140))})`; break; }
      field = look.field; biggest = Math.max(biggest, look.max);
      if (!field && !(await page.evaluate((fac) => window.genesis.w.playerRealm()?.relations[fac]?.state === 'war', foe.fac))) { why = 'the war ended'; break; }
    }
    if (!field) console.log(`     (no army of six or more took the field: split and join not exercised; ${why} after ${days} days, largest army ${biggest}, soldiers at home ${await page.evaluate(() => { const w = window.genesis.w, f = w.playerRealm(); return f ? (f._settlements ?? []).map((s) => `${s.name} ${s._soldiers ?? 0}/${s._pop ?? 0}`).join(', ') : '-'; })})`);
    else {
      await page.click('.modal.realm [data-rtab="war"]');
      await wait(200);
      const total0 = await page.evaluate(() => { const w = window.genesis.w, f = w.playerRealm(); return w.armies.filter((a) => a.faction === f.id).reduce((s, a) => s + a.soldiers.length, 0); });
      // the detachment is the army that did not exist before the split (another may have marched out the same day)
      const before = await page.evaluate(() => window.genesis.w.armies.map((a) => a.id));
      await page.$eval(`.modal.realm [data-in="spn${field.id}"]`, (e) => { e.value = '3'; });
      await page.select(`.modal.realm [data-in="spt${field.id}"]`, '');
      if (field.gen !== null) await page.click(`.modal.realm [data-in="spg${field.id}"]`);
      await page.click(`.modal.realm [data-from="spl${field.id}"]`);
      await wait(200);
      n = await note(page);
      const sp = await page.evaluate(({ id, before }) => {
        const w = window.genesis.w, f = w.playerRealm(), a = w.armies.find((x) => x.id === id);
        const part = w.armies.find((x) => x.faction === f.id && !before.includes(x.id));
        const ok = (x) => x.soldiers.every((s) => w.cById.get(s)?.army === x.id);
        return { main: a?.soldiers.length, part: part?.soldiers.length, partId: part?.id, state: part?.state, gen: part?.general ?? null, consistent: !!a && !!part && ok(a) && ok(part), total: w.armies.filter((x) => x.faction === f.id).reduce((s, x) => s + x.soldiers.length, 0) };
      }, { id: field.id, before });
      check(n?.ok && sp.part === 3 && sp.main === field.n - 3 && sp.state === 'return' && sp.consistent && sp.total === total0 && (field.gen === null || sp.gen === field.gen), `the army split: 3 go home${field.gen !== null ? ' with the general' : ''}, ${sp.main} march on (${n?.txt})`);
      // send the detachment against the town after all, then join the two again
      // the first enemy town the detachment can reach, as its own list offers them
      const dest = await page.$eval(`.modal.realm [data-in="ord${sp.partId}"]`, (s) => { const o = [...s.options].find((x) => x.value !== ''); if (!o) return null; s.value = o.value; return +o.value; });
      if (dest === null) console.log('     (no enemy town within the detachment\'s reach: sending it is not exercised)');
      else {
        await page.click(`.modal.realm [data-from="ord${sp.partId}"]`);
        await wait(200);
        n = await note(page);
        const sent = await page.evaluate(({ id, t }) => { const a = window.genesis.w.armies.find((x) => x.id === id); return a?.state === 'march' && a.target === t; }, { id: sp.partId, t: dest });
        check(n?.ok && sent, `the detachment was sent against the town (${n?.txt})`);
      }
      const join = await page.evaluate(({ id, into }) => { const b = [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => { const a = JSON.parse(x.dataset.ra); return a.k === 'merge' && a.army === id && a.into === into; }); if (!b) return false; b.click(); return true; }, { id: sp.partId, into: field.id });
      await wait(200);
      n = await note(page);
      const joined = await page.evaluate(({ id, pid }) => { const w = window.genesis.w; const a = w.armies.find((x) => x.id === id); return { n: a?.soldiers.length, gone: !w.armies.some((x) => x.id === pid), consistent: !!a && a.soldiers.every((s) => w.cById.get(s)?.army === a.id) }; }, { id: field.id, pid: sp.partId });
      check(join && n?.ok && joined.n === field.n && joined.gone && joined.consistent, `the two armies joined again (${joined.n} soldiers; ${n?.txt})`);
      await page.screenshot({ path: `${out}/r5c-armies.png` });
    }
    await page.click('.modal [data-close]');
    await wait(150);
    await page.evaluate(() => { const g = window.genesis; g.importJson(window.__beforeArmies); delete window.__beforeArmies; g.setSpeed(0); });
    await wait(400);
    await page.evaluate(() => window.genesis.openRealm('war'));
    await wait(300);
    // peace terms: after the envoys' wait, with the war going our way, demand a town
    if (!foe.fresh) await steps(page, 31); // the envoys' wait
    const terms = await page.evaluate((fac) => { const w = window.genesis.w, f = w.playerRealm(), o = w.fById.get(fac); return !f ? 'the throne was lost' : !o || o.dead ? 'the enemy realm fell' : f.relations[fac]?.state !== 'war' ? `the war ended (${f.relations[fac]?.state})` : ''; }, foe.fac);
    if (terms === 'the throne was lost') { await recover(page, "during the envoys' wait"); console.log('     (a new reign: the peace terms belong to the old war and are not exercised)'); }
    if (terms) console.log(`     (${terms} during the envoys' wait: peace terms not exercised)`);
    if (!terms) await page.evaluate((fac) => { const w = window.genesis.w, f = w.playerRealm(), o = w.fById.get(fac); f.relations[fac].warScore = 200; o.relations[f.id].warScore = 0; f.relations[fac].since = o.relations[f.id].since = w.tick - 240; }, foe.fac);
    if (!terms) {
    // drawn afresh: the tab open during the envoys' wait shows the towns as they were before it (a player cannot
    // let time pass with the council open; the test can)
    await page.evaluate(() => window.genesis.openRealm('war'));
    await wait(300);
    const cede = await page.evaluate((fac) => { const c = document.querySelector(`.modal.realm [data-cede][data-of="${fac}"]`); if (!c) return null; c.checked = true; return +c.value; }, foe.fac);
    const theirTowns = await page.evaluate((fac) => (window.genesis.w.fById.get(fac)?._settlements ?? []).filter((s) => s.id !== window.genesis.w.fById.get(fac).capital).length, foe.fac);
    if (cede === null && theirTowns === 0) console.log('     (the enemy has only its capital left, so the terms offer no town: peace terms not exercised)');
    else check(cede !== null, 'the terms offer a town to demand');
    if (cede !== null) {
      await page.evaluate((fac) => [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => x.dataset.from === `terms${fac}`).click(), foe.fac);
      await wait(200);
      n = await note(page);
      const got = await page.evaluate(({ fac, cede }) => { const w = window.genesis.w, f = w.playerRealm(); return { town: w.sById.get(cede)?.faction === f.id, st: f.relations[fac]?.state }; }, { fac: foe.fac, cede });
      check(n?.ok && got.town && got.st === 'truce', `peace bought a town: ${n?.txt}`);
    }
    }
  }

  // 6. Law & faith and the record of the reign (the council is opened afresh: a reign taken up again above closed it)
  await page.evaluate(() => window.genesis.openRealm('law'));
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
  await page.waitForFunction(() => !!window.genesis?.w?.ext?.player, { timeout: 10000 }).catch(() => {});
  await page.evaluate(() => window.genesis.setSpeed(0));
  await wait(500);
  const re = await realm(page);
  check(!!re && re.id === before.id && re.decree.tax === before.decree.tax && (await page.evaluate(() => window.genesis.gameMode)) === 'ruler', 'reloaded into Ruler mode on the same throne with the same decrees');

  // 8. the court does not decide for the player: run two years and look for wars the realm declared by itself
  const mark = await page.evaluate(() => window.genesis.w.events.at(-1)?.id ?? 0);
  await steps(page, 240);
  const ownWars = await page.evaluate((mark) => { const w = window.genesis.w; const f = w.playerRealm(); return f ? w.events.filter((e) => e.id > mark && e.fac === f.id && e.cat === 'war' && e.txt.startsWith('⚔️ The ') && e.txt.includes(' declared war on ')).map((e) => `Y${Math.floor(e.t / 120)} ${e.txt}`) : null; }, mark); // by the declaring realm's id, as declareWar records it: a name can be shared or change
  const own = ownWars ? ownWars.length : -1;
  check(own <= 0, `the realm declared no war on its own (${own < 0 ? 'throne lost meanwhile' : own}${own > 0 ? `: ${ownWars.join(' | ')}` : ''})`);

  // 9. give up the throne: the realm chooses a successor and the player lives on
  if (await realm(page)) {
    await page.keyboard.press('KeyJ');
    await wait(200);
    await page.click('.modal.realm [data-rtab="law"]');
    await wait(200);
    // twice: the first click asks, the second gives the throne up
    const abd = () => page.evaluate(() => [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => JSON.parse(x.dataset.ra).k === 'abdicate')?.click());
    await abd();
    await wait(150);
    check(await page.evaluate(() => !!window.genesis.w.playerRealm?.()), 'one click on abdicate only asks');
    await abd();
    await wait(200);
  }
  await page.evaluate(() => window.genesis.setSpeed(1));
  for (let k = 0; k < 20 && !(await page.$('.modal [data-f]')); k++) await wait(200);
  check(!!(await page.$('.modal [data-f]')), 'the reign-ended dialog appears');
  const fell = await page.evaluate(() => window.genesis.w.ext.player.fell);
  check(!!fell && fell.how.length > 0, `the fall is recorded: "${fell?.how}"`);
  await page.screenshot({ path: `${out}/r7-fall.png` });
  const abdicated = await page.evaluate(() => window.genesis.w.ext.player.cit);
  const live = await page.$('.modal [data-f="live"]');
  if (live) {
    await live.click();
    await wait(400);
    const st2 = await page.evaluate(() => ({ mode: window.genesis.gameMode, cit: window.genesis.w.ext.player.cit, realm: window.genesis.w.playerRealm()?.id ?? null }));
    check(st2.mode === 'mortal' && st2.cit >= 0 && st2.realm === null, `lives on as an ordinary person (${JSON.stringify(st2)})`);
  }
  await page.screenshot({ path: `${out}/r8-after.png` });

  // 10. a ruler's death: the reign goes on from the fall dialog, through an heir of the ruler's blood or another
  // throne (as the test does whenever a ruler dies before it is done; here on purpose, so the path always runs)
  // Shift+R is ignored while a dialog is open, and living on as an ordinary person may open one of its own
  let picker = false;
  for (let k = 0; k < 3 && !picker; k++) {
    await page.evaluate(() => document.querySelectorAll('.modal [data-close]').forEach((b) => b.click()));
    await page.keyboard.press('Escape');
    await wait(300);
    // the key first; once in Ruler mode a second press does nothing, so then the throne card's way in
    if (k === 0) { await page.keyboard.down('Shift'); await page.keyboard.press('KeyR'); await page.keyboard.up('Shift'); }
    else await page.evaluate(() => window.genesis.openRealm('treasury')); // with no throne, this offers one
    picker = await page.waitForSelector('.modal [data-realm-pick]', { timeout: 4000 }).then(() => true).catch(() => false);
    if (!picker && await page.evaluate(() => !!window.genesis.w.playerRealm())) break; // the player's person holds a throne again: Ruler mode resumes it
  }
  const resumed = !picker && await page.evaluate(() => !!window.genesis.w.playerRealm());
  if (resumed) console.log(`     (the player's person holds a throne again, so Ruler mode resumed that reign: ${await page.evaluate((st) => { const w = window.genesis.w, f = w.playerRealm(), P = w.ext.player; return JSON.stringify({ realm: f.name, ruler: P.cit, sameAsAbdicated: P.cit === st, how: f.reignHow ?? null }); }, abdicated)})`);
  if (!resumed) {
    if (!picker) throw new Error(`Shift+R did not offer a throne: ${await page.evaluate(() => JSON.stringify({ mode: window.genesis.gameMode, modals: [...document.querySelectorAll('.modal')].map((m) => `${m.className}: ${m.textContent.trim().slice(0, 80)}`) }))}`);
    const anew = await page.evaluate(chooseThrone);
    await page.evaluate((id) => document.querySelector(`.modal [data-realm-pick="${id}"]`).click(), anew);
    await wait(800);
  }
  await page.evaluate(() => document.querySelectorAll('.modal [data-close]').forEach((b) => b.click()));
  const before10 = await page.evaluate(() => { const g = window.genesis, f = g.w.playerRealm(); g.setSpeed(0); return f ? { fac: f.id, ruler: f.ruler } : null; });
  check(!!before10, 'a throne was taken again after the abdication');
  if (before10) {
    await page.evaluate(() => { const w = window.genesis.w; w.kill(w.cById.get(w.playerRealm().ruler), 'a sudden illness'); for (let i = 0; i < 3; i++) w.step(); });
    const r10 = await recover(page, '(on purpose: the ruler died)');
    const after10 = await page.evaluate(() => { const w = window.genesis.w, f = w.playerRealm(); return { fac: f?.id, ruler: f?.ruler, cit: w.ext.player.cit, mode: window.genesis.gameMode }; });
    const heirPath = recoveries.at(-1).endsWith('the heir');
    check(after10.mode === 'ruler' && after10.cit === after10.ruler && after10.ruler !== before10.ruler && (!heirPath || after10.fac === before10.fac), `the reign went on ${heirPath ? 'in the same realm under the heir' : 'on another throne'} (${JSON.stringify({ before: before10, after: after10 })})`);
    void r10;
  }
} catch (e) {
  fails.push(`exception: ${e.message}`);
  console.log(`FAIL exception: ${e.stack ?? e}`);
} finally {
  await browser.close();
  spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  await wait(500);
  if (recoveries.length) console.log(`reigns ended and taken up again: ${recoveries.join(' | ')}`);
  console.log(`errors: ${errors.length ? errors.join('\n') : 'none'}`);
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  process.exit(fails.length || errors.length ? 1 : 0);
}
