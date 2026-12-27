// Plays the spymaster's reach abroad in the real app: name a spymaster, set agents in a
// foreign court from the Court tab, read their report and check every figure shown
// against the world on the day it is dated, find a conspiracy there, send coins to it,
// and call the agents home. Usage: node tools/abroad-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? '.';
mkdirSync(out, { recursive: true });
const PORT = 4191;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
const fails = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const note = (page) => page.$eval('.modal .lnote', (e) => ({ ok: e.classList.contains('ok'), txt: e.textContent.trim() })).catch(() => null);
const court = async (page) => { await page.evaluate(() => window.genesis.openRealm('court')); await wait(300); };
// while a moment is being kept the game refuses every order ("try again in an instant"): wait for that, then give it
const kept = (page) => page.waitForFunction(() => !window.genesis.hold, { timeout: 15000, polling: 50 });
const order = async (page, sel) => { await kept(page); await page.click(sel); };
const lost = (page) => page.evaluate(() => !window.genesis.w.playerRealm());

try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, guided: ['mortal', 'ruler', 'director'] })));
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  // a world with a realm that has people to appoint: in some, a realm is down to a handful, with no adult but its ruler
  let tries = 0;
  for (;;) {
    tries++;
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
    await page.evaluate(async () => { await new Promise((r) => { const q = indexedDB.deleteDatabase('genesis-saves'); q.onsuccess = q.onerror = q.onblocked = r; }); });
    await page.click('#t-quick');
    await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 50 }); // loading ends by setting the world going: paused before that, it would run on
    await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120 * 25; i++) g.w.step(); });
    const staffed = await page.evaluate(() => {
      const w = window.genesis.w;
      window.__staffed = (id) => { const f = w.fById.get(id); return (f._settlements ?? []).flatMap((s) => s._res ?? []).filter((c) => c.faction === id && c.id !== f.ruler && c.prof !== 'child' && c.army === undefined && !(c.jailUntil > w.tick) && w.ageOf(c) >= 18).length >= 4; };
      const live = w.factions.filter((f) => !f.dead && w.cById.has(f.ruler));
      return live.length > 1 && live.some((f) => window.__staffed(f.id));
    });
    if (staffed || tries >= 4) break;
  }
  if (tries > 1) console.log(`     (${tries} worlds made before one had a realm with people to appoint)`);

  // a throne with a young ruler and a realm of some size abroad to watch
  await page.keyboard.down('Shift'); await page.keyboard.press('KeyR'); await page.keyboard.up('Shift');
  await wait(300);
  await page.waitForFunction(() => !window.genesis.hold, { timeout: 15000 }).catch(() => {});
  const pick = await page.evaluate(() => {
    const w = window.genesis.w;
    const ids = [...document.querySelectorAll('.modal [data-realm-pick]')].map((b) => +b.dataset.realmPick);
    // a throne that is not up for election, in a realm of some size, with a young ruler: the test watches for years
    const score = (id) => { const f = w.fById.get(id), c = w.cById.get(f.ruler); return (f._pop ?? 0) - (c ? w.ageOf(c) * 2 : 200) - (f.nextElection !== undefined || f.law === 'election' || f.law === 'elective' ? 200 : 0); };
    const able = ids.filter(window.__staffed);
    return (able.length ? able : ids).sort((a, b) => score(b) - score(a))[0];
  });
  await page.evaluate((id) => document.querySelector(`.modal [data-realm-pick="${id}"]`).click(), pick);
  // wait for the throne itself (a fixed wait failed about 1 run in 4 under the heavier WebGL frames)
  await page.waitForFunction(() => !!window.genesis.w.playerRealm?.(), { timeout: 10000 }).catch(() => {});
  await wait(300);
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); const f = g.w.playerRealm(); g.w.sById.get(f.capital).treasury = 2000; });
  check(!(await lost(page)), 'a throne was taken');

  // 1. without a spymaster, no agents
  await court(page);
  check(await page.$eval('.modal.realm [data-from="net"]', (b) => b.disabled).catch(() => false), 'agents cannot be set without a spymaster');
  // 2. name the youngest spymaster on offer (an old one may die before the first report); make them sharp so the test needs only a few seasons
  const young = await page.evaluate(() => { const w = window.genesis.w; return [...document.querySelectorAll('.modal.realm [data-in="spym"] option')].map((o) => o.value).sort((a, b) => w.ageOf(w.cById.get(+a)) - w.ageOf(w.cById.get(+b)))[0]; });
  if (young) await page.select('.modal.realm [data-in="spym"]', young);
  await order(page, '.modal.realm [data-from="spym"]');
  await wait(200);
  const sm = await page.evaluate(() => { const w = window.genesis.w, f = w.playerRealm(), c = w.cById.get(f?.decree?.spymaster); if (!c) return -1; c.traits.int = 1; c.skills.lore = 100; c.skills.lead = 100; c.renown = 100; return c.id; });
  const said = await note(page);
  check(sm >= 0, `a spymaster was named (${said?.txt})`);
  if (sm < 0) throw new Error('no spymaster: nothing abroad can be tested');
  await court(page);
  // 3. set agents in the most populous foreign court
  const fac = await page.$eval('.modal.realm [data-in="net"]', (s) => +s.value);
  const t0 = await page.evaluate(() => window.genesis.w.sById.get(window.genesis.w.playerRealm().capital).treasury);
  await order(page, '.modal.realm [data-from="net"]');
  await wait(200);
  let n = await note(page);
  const placed = await page.evaluate(({ fac, t0 }) => { const w = window.genesis.w, f = w.playerRealm(); return { net: !!f.decree.networks?.some((x) => x.fac === fac), paid: Math.round(t0 - w.sById.get(f.capital).treasury) }; }, { fac, t0 });
  check(n?.ok && placed.net && placed.paid === 60, `agents set in a foreign court for 60 coins (${n?.txt})`);
  check(!!(await page.$(`.modal.realm [data-net="${fac}"]`)), 'the court tab shows the network');
  await page.evaluate(() => window.genesis.openRealm('foreign'));
  await wait(200);
  check(await page.evaluate(() => [...document.querySelectorAll('.modal.realm .chip')].some((c) => c.textContent.includes('agents'))), 'the foreign tab marks the court as watched');

  // 4. a season passes: the report, and every figure shown checked against the world on the day of the report
  // a conspiracy in their court for the agents to find: planted the day before each report while none
  // planted lives (their own court may expose and end one at any time, as it would a real plot)
  let plotId = null, planted = 0;
  let truth = null;
  for (let s = 0; s < 12; s++) {
    // step to the season's report and note what was true on that day
    truth = await page.evaluate(({ fac, sm }) => {
      const w = window.genesis.w;
      do w.step(); while (w.tick % 30 !== 29);
      const o0 = w.fById.get(fac);
      if (o0 && !w.ext.plots.some((p) => p.id === window.__plot)) { const o = o0;
        const adults = o._settlements.flatMap((s) => s._res ?? []).filter((c) => c.prof !== 'child' && c.id !== o.ruler && c.army === undefined && c.jailUntil <= w.tick).slice(0, 8).map((c) => c.id);
        if (adults.length >= 2) { const p = { id: w.id(), faction: o.id, leader: adults[0], members: adults, since: w.tick, aim: 'throne', bloc: 'commoners' }; w.ext.plots.push(p); window.__plot = p.id; window.__planted = (window.__planted ?? 0) + 1; }
      }
      w.step();
      const f = w.playerRealm(), o = w.fById.get(fac);
      if (!f) return { lost: true };
      const net = f.decree.networks?.find((x) => x.fac === fac);
      if (!net) {
        // each way it can end: what the reign's record must say, and what must be so in the world
        const ds = w.ext.player.deeds.filter((d) => d.t >= w.tick - 1).map((d) => d.txt), says = (x) => ds.some((d) => d.includes(x)), c = w.cById.get(sm);
        const why = says('were uncovered') && (o?.relations[f.id]?.incidents ?? 0) > 0 ? 'found out'
          : says('Lost the spymaster') && (!c || c.faction !== f.id) ? 'their spymaster was lost'
          : says('fallen court') && (!o || o.dead) ? 'the court they watched fell'
          : says('went unpaid') && (w.sById.get(f.capital)?.treasury ?? 0) < 15 ? 'there was no money to pay them' : null;
        return { gone: true, why, deeds: ds };
      }
      return {
        t: w.tick, net: JSON.parse(JSON.stringify(net)),
        armies: w.armies.filter((a) => a.faction === fac).map((a) => a.id).sort(),
        soldiers: o._settlements.reduce((a, s) => a + (s._soldiers ?? 0), 0),
        capital: Math.round(w.sById.get(o.capital)?.treasury ?? 0),
        opinion: Math.round(o.relations[f.id]?.opinion ?? 0), ruler: o.ruler,
        plot: window.__plot, planted: window.__planted,
      };
    }, { fac, sm });
    if (truth.lost || truth.gone) break;
    plotId = truth.plot; planted = truth.planted;
    if (truth.net.plots.some((x) => x.plot === plotId)) break;
  }
  console.log(`     ${planted} plot${planted === 1 ? '' : 's'} planted abroad before one was found`);
  if (truth.lost) throw new Error(`the throne was lost while the agents watched: ${await page.evaluate(() => window.genesis.w.ext.player?.fell?.how)}`);
  if (truth.gone) { check(!!truth.why, `the agents are gone (${truth.why ?? 'for no reason the world shows'}), and the reign says so (${truth.deeds.join(' | ')})`); }
  else {
    const net = truth.net, t = truth.t;
    const bad = [];
    if (net.armies?.t === t && JSON.stringify(net.armies.list.map((a) => a.id).sort()) !== JSON.stringify(truth.armies)) bad.push('armies');
    if (net.soldiers?.t === t && net.soldiers.n !== truth.soldiers) bad.push('soldiers');
    if (net.treasury?.t === t && net.treasury.capital !== truth.capital) bad.push('treasury');
    if (net.opinion?.t === t && net.opinion.v !== truth.opinion) bad.push('opinion');
    if (net.ruler?.t === t && net.ruler.id !== truth.ruler) bad.push('ruler');
    const learned = ['armies', 'soldiers', 'treasury', 'opinion', 'ruler'].filter((k) => net[k]);
    check(bad.length === 0 && learned.length > 0 && learned.every((k) => net[k].t <= t), `the report is true on its date (${learned.join(', ')} learned; wrong: ${bad.join(', ') || 'none'})`);
    // the card shows the same, with dates
    await court(page);
    const card = await page.$eval(`.modal.realm [data-net="${fac}"]`, (e) => e.textContent.replace(/\s+/g, ' '));
    const num = (v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',?');
    const has = (re) => new RegExp(re).test(card);
    const shown = (!net.treasury || has(`capital\\s*${num(net.treasury.capital)}\\b`)) && (!net.soldiers || has(`Soldiers at home\\s*${net.soldiers.n}\\b`)) && (!net.opinion || has(`thinks of ours\\s*\\${net.opinion.v >= 0 ? '+' : '-'}?${Math.abs(net.opinion.v)}\\b`));
    check(shown && /\(Y\d+ \w+\)/.test(card), `the court tab shows the report, dated (${card.slice(0, 160)}…)`);
    await page.screenshot({ path: `${out}/a1-report.png` });
    // 5. the conspiracy found abroad, and coins sent to it
    const found = net.plots.find((x) => x.plot === plotId);
    check(!!found && found.known.every((id) => truth.net.plots.length > 0) && found.leader !== undefined, `the agents found the conspiracy abroad${found ? ` (${found.known.length} known, ${found.strength} against ${found.loyal})` : ''}`);
    if (found) {
      const truthful = await page.evaluate(({ plotId, known }) => { const p = window.genesis.w.ext.plots.find((q) => q.id === plotId); return !!p && known.every((id) => p.members.includes(id)); }, { plotId, known: found.known });
      check(truthful, 'only true conspirators are named');
      const before = await page.evaluate((plotId) => { const w = window.genesis.w, f = w.playerRealm(), p = w.ext.plots.find((q) => q.id === plotId); return { cap: w.sById.get(f.capital).treasury, lead: w.cById.get(p.leader).wealth, backers: (p.backers ?? []).length }; }, plotId);
      await page.select(`.modal.realm [data-in="abet${plotId}"]`, '200');
      await order(page, `.modal.realm [data-from="abet${plotId}"]`);
      await wait(200);
      n = await note(page);
      const after = await page.evaluate((plotId) => { const w = window.genesis.w, f = w.playerRealm(), p = w.ext.plots.find((q) => q.id === plotId); return { cap: w.sById.get(f.capital).treasury, lead: w.cById.get(p.leader)?.wealth, backers: (p.backers ?? []).length }; }, plotId);
      const paid = Math.round(before.cap - after.cap) === 200;
      const arrived = after.backers === before.backers + 1 && Math.round(after.lead - before.lead) === 200;
      const taken = after.backers === before.backers && /courier was taken/.test(n?.txt ?? '');
      check(n?.ok && paid && (arrived || taken), `200 coins sent: ${arrived ? 'they reached the plotters' : taken ? 'the courier was taken' : 'unaccounted'} (${n?.txt})`);
      await page.screenshot({ path: `${out}/a2-coins.png` });
    }
  }
  // 6. call the agents home
  if (!(await lost(page))) {
    await court(page);
    await kept(page);
    const home = await page.evaluate((fac) => { const b = [...document.querySelectorAll('.modal.realm [data-ra]')].find((x) => { const a = JSON.parse(x.dataset.ra); return a.k === 'network' && a.fac === fac && a.on === false; }); if (!b) return null; b.click(); return true; }, fac);
    await wait(200);
    const left = await page.evaluate((fac) => !!window.genesis.w.playerRealm()?.decree.networks?.some((x) => x.fac === fac), fac);
    check(home === null ? truth?.gone === true : !left, 'the agents can be called home');
  }
} catch (e) {
  fails.push(`exception: ${e.message}`);
  console.log(`FAIL exception: ${e.stack ?? e}`);
} finally {
  await browser.close();
  spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  await wait(500);
  console.log(`errors: ${errors.length ? errors.join('\n') : 'none'}`);
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  process.exit(fails.length || errors.length ? 1 : 0);
}
