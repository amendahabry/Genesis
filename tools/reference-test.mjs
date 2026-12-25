// The Embodied World, Phase 10, in the real app: the reference settlement. "A Town Alive" is made from the new-world
// dialog as anyone would (its first year lived behind the loading screen), then watched at the live pace, by the
// rules alone (no model, no player). Checked: 20 to 30 thinking people; their day begins (up and out in the morning);
// they work; two meet and talk at the hour presence gives the rules' talk, and its lines are said in order, by them,
// as the day reaches them; a household eats out of doors and its words are said there; someone pursues what draws
// them; nobody stands in the river; a life is followed; and the world is the same world throughout. Pictures of each.
//   npm run build && node tools/reference-test.mjs [outdir] [seed]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output/reference', seed = process.argv[3] ?? '42';
mkdirSync(out, { recursive: true });
const PORT = 4201;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const accOf = (h) => (h >= 5 && h < 22.5 ? ((h - 5) / 17.5) * 0.9 : 0.9 + (((h < 5 ? h + 24 : h) - 22.5) / 6.5) * 0.1);

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 900_000, args: ['--window-size=1600,900', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: false, liveDay: 480, music: false, ambience: false })));
  await page.setViewport({ width: 1600, height: 900 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || /the day aloud:|observation:/.test(m.text())) errors.push(`console: ${m.text()}`); });
  const until = async (f, ms, ...args) => { try { await page.waitForFunction(f, { timeout: ms, polling: 100 }, ...args); return true; } catch { return false; } };
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="town"]'); await page.click('[data-preset="town"]');
  await page.$eval('#nw-seed', (e, s) => { e.value = s; }, seed);
  const t0 = Date.now();
  await page.click('#nw-go');
  await page.waitForFunction(() => window.genesis?.w?.tick >= 360 && document.getElementById('title-screen').classList.contains('gone'), { timeout: 180000, polling: 200 });
  await wait(1500);
  const town = await page.evaluate(() => { const g = window.genesis, M = g.w.ext.mind, s = g.w.sById.get(M.set); window.__world = g.w; return { tick: g.w.tick, name: s.name, pop: s._res.length, thinking: M.minds.filter((m) => m.awake && g.w.cById.get(m.id)?.home === M.set).length, lives: !!M.life, player: !!g.w.ext.player, engine: g.r.engine }; });
  console.log(`     ${town.name}: ${town.pop} people, ${town.thinking} thinking, day ${town.tick}, made in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  check(town.engine === 'webgl', 'the 3D renderer is in use');
  check(town.tick >= 360 && town.lives && !town.player, 'A Town Alive: met after its first year, lived day by day, no one played');
  // (about 20 to 30: how many of the town are grown is the world's own doing; tools/reference-audit.ts gives the spread)
  check(town.thinking >= 18 && town.thinking <= 30, `${town.thinking} thinking people in the town`);
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); g.r.stopCamera(); });
  await page.click('#sp-live');
  const setHour = (h) => page.evaluate((a) => { window.genesis.acc = a; }, accOf(h));
  const toTown = () => page.evaluate(() => { const g = window.genesis; g.select({ kind: 'settlement', id: g.w.ext.mind.set }); });
  // before them, a few metres off to the side they face, looking at them (figures face (cos a, -sin a); observer.ts)
  const stand = (id, back = 5) => page.evaluate((id, back) => {
    const g = window.genesis, r = g.r, P = r.life.posed.get(id), p = r.life.where.get(id);
    if (!p) return false;
    r.stopCamera(); g.follow = false; g.watching = null;
    const a = (P?.face ?? 0) + 0.5, fx = Math.cos(a), fy = -Math.sin(a), heading = Math.atan2(-fx, fy);
    // the look point at them, from just above the street (the camera then stands some metres off, before them)
    r.cam.x = p[0]; r.cam.y = p[2]; r.cam.zoom = 2600; r.heading = heading; r.headingTo = null;
    void back; return true;
  }, id, back);
  // into the town (the settlement view)
  await toTown(); await page.click('#views [data-view="settlement"]');
  await until(() => !window.genesis.r.gliding && window.genesis.view === 'settlement', 20000);

  // ── 1. the day begins ──────────────────────────────────────────────────────────────────────────────────────────
  await setHour(6.0); await wait(1200);
  const early = await page.evaluate(() => [...window.genesis.r.life.posed.values()].filter((p) => !p.inside).length);
  await setHour(7.6); await wait(2500);
  const morning = await page.evaluate(() => { const L = window.genesis.r.life; const P = [...L.posed.values()]; return { out: P.filter((p) => !p.inside).length, walking: P.filter((p) => p.act === 'walk').length }; });
  check(morning.out > early, `the day begins: ${early} out of doors at 6:00, ${morning.out} at 7:36 (${morning.walking} on their way)`);
  await page.screenshot({ path: `${out}/r1-morning.png` });

  // ── 2. at work ──────────────────────────────────────────────────────────────────────────────────────────────────
  await setHour(10); await wait(2500);
  const work = await page.evaluate(() => { const g = window.genesis, P = [...g.r.life.posed.entries()].filter(([, p]) => p.act === 'work' && !p.inside); return { n: P.length, id: P[0]?.[0] }; });
  check(work.n > 3, `at work at 10:00: ${work.n}`);
  if (work.id !== undefined) { await stand(work.id, 4); await wait(1500); await page.screenshot({ path: `${out}/r2-work.png` }); }

  // ── 3. two meet and talk: a talk the rules held today, at the hour presence gives it ──────────────────────────────
  let talk = null;
  for (let d = 0; d < 12 && !talk; d++) {
    talk = await page.evaluate(() => window.genesis.talksToday().filter((t) => t.hs[0] > 10.5 && t.hs[0] < 20.5).sort((a, b) => a.hs[0] - b.hs[0])[0] ?? null);
    if (!talk) { await page.evaluate(() => { const g = window.genesis; g.w.step(); }); await setHour(10); await wait(500); }
  }
  check(!!talk, 'a talk held today by the rules, with its hours');
  if (talk) {
    const lines = await page.evaluate((c) => window.genesis.w.ext.mind.convs.find((v) => v.id === c).lines.map((l) => ({ who: l.who, txt: l.txt })), talk.conv);
    console.log(`     talk c${talk.conv} at ${talk.hs.map((h) => h.toFixed(2)).join(', ')}: ${lines.map((l) => `“${l.txt.slice(0, 60)}”`).join(' / ')}`);
    await setHour(talk.hs[0] - 0.35); await wait(1500);
    await stand(talk.ids[1], 5); await wait(1200);
    // let the live day reach and pass it (at most a minute of the clock run on: 0.18 of the day's hours a minute at 8 min a day)
    await page.evaluate((h) => { window.genesis.acc = h; }, accOf(talk.hs[0] - 0.08));
    const together = await until((ids) => { const L = window.genesis.r.life; return ids.every((id) => L.posed.get(id)?.act === 'talk'); }, 30000, talk.ids);
    check(together, 'the two are together, talking, at its hour');
    await stand(talk.ids[1], 3.2); await wait(1500);
    await page.screenshot({ path: `${out}/r3-talk.png` });
    // the rest of it, sped through by moving the clock on a little at a time (as the live day would)
    for (let k = 0; k < 80; k++) {
      const n = await page.evaluate((c) => window.genesis.dayLines.filter((x) => x.key === `c${c}`).length, talk.conv);
      if (n >= lines.length) break;
      await page.evaluate(() => { window.genesis.acc += 0.0025; }); await wait(250);
    }
    const said = await page.evaluate((c) => window.genesis.dayLines.filter((x) => x.key === `c${c}`), talk.conv);
    check(said.length === lines.length && said.every((x, i) => x.i === i && x.who === lines[i].who), `its ${lines.length} lines said in order, each by the one who said it (${said.map((x) => x.h.toFixed(2)).join(', ')})`);
    check(said.every((x, i) => x.h >= talk.hs[i] - 1e-6), 'each at or after its hour');
  }

  // ── 4. a household eats out of doors, and its words are said there ───────────────────────────────────────────────
  let meal = null;
  for (let d = 0; d < 15 && !meal; d++) {
    await setHour(18.2); await wait(1200);
    meal = await page.evaluate(() => { const g = window.genesis, M = g.w.ext.mind; const gs = (M.gatherings ?? []).filter((x) => x.t === g.w.tick && x.k === 'meal' && x.lines.length); return gs.map((x) => ({ id: x.id, who: x.who, n: x.lines.length })); });
    // only a meal drawn out of doors (a fair evening, the household at its own door)
    if (meal?.length) {
      await setHour(18.7); await wait(1500);
      meal = await page.evaluate((ms) => ms.find((m) => window.genesis.r.posesNow.get(m.who[0])?.form === 'meal') ?? null, meal);
    } else meal = null;
    if (!meal) { await page.evaluate(() => window.genesis.w.step()); }
  }
  check(!!meal, 'a household’s evening meal out of doors');
  if (meal) {
    await setHour(18.55); await wait(1000);
    await stand(meal.who[0], 4.5); await wait(800);
    for (let k = 0; k < 60; k++) {
      const n = await page.evaluate((g) => window.genesis.dayLines.filter((x) => x.key === `g${g}`).length, meal.id);
      if (n >= meal.n) break;
      await page.evaluate(() => { window.genesis.acc += 0.002; }); await wait(250);
    }
    const said = await page.evaluate((g) => window.genesis.dayLines.filter((x) => x.key === `g${g}`).length, meal.id);
    check(said === meal.n, `its words said at the table (${said} of ${meal.n})`);
    if (said !== meal.n) console.log('     ', JSON.stringify(await page.evaluate((m) => { const g = window.genesis, G = g.w.ext.mind.gatherings.find((x) => x.id === m.id); return { lines: G.lines, poses: m.who.map((id) => g.r.posesNow.get(id)), said: g.dayLines.filter((x) => x.key === `g${m.id}`), hour: g.hour }; }, meal)));
    await page.screenshot({ path: `${out}/r4-meal.png` });
  }

  // ── 5. someone pursues what draws them ──────────────────────────────────────────────────────────────────────────
  let bent = null;
  for (let d = 0; d < 12 && !bent; d++) {
    const cands = await page.evaluate(() => { const g = window.genesis, M = g.w.ext.mind, out = []; for (const m of M.minds) { const sl = m.life?.day.t === g.w.tick ? m.life.day.slots : []; sl.forEach((s, i) => { if (s.k === 'pursue' && s.bent && s.h >= 8 && s.h < 20) out.push({ id: m.id, h: s.h, end: sl[i + 1]?.h ?? s.h + 1, txt: s.txt, bent: s.bent }); }); } return out; });
    for (const c of cands) {
      await setHour(Math.min(c.end - 0.1, c.h + 0.6)); await wait(1800);
      const p = await page.evaluate((id) => window.genesis.r.posesNow.get(id), c.id);
      // their day's pursuit, as presence draws it (not a visitor come to them, nor a talk)
      if (p && p.act !== 'walk' && p.doing === c.txt && !p.inside) { bent = { ...c, p }; break; }
    }
    if (!bent) await page.evaluate(() => window.genesis.w.step());
  }
  check(!!bent, bent ? `someone pursues what draws them: ${bent.txt} (${bent.bent}), at ${bent.p.place}, ${bent.p.act}` : 'someone pursues what draws them, out of doors');
  if (bent) { await stand(bent.id, 4); await wait(1500); await page.screenshot({ path: `${out}/r5-interest.png` }); }

  // ── 6. nobody stands in the river: through a town it keeps to the channel the plan leaves it, and is waded ──────
  {
    let seen = 0; const wet = [];
    for (let h = 6.5; h <= 21.5; h += 0.75) {
      await setHour(h); await wait(450);
      const r = await page.evaluate(() => { const R = window.genesis.r, E = R.el, out = []; let n = 0;
        for (const [id, p] of R.life.where) { const P = R.life.posed.get(id); if (!P || P.inside) continue; n++; const rs = E.riverGrid.sample(p[0], p[2], { s: 9, L: 0 }); const depth = rs.s < 1.5 ? (rs.L - E.at(p[0], p[2])) * 36 : 0; if (depth > 0.15) out.push({ act: P.act, depth, place: R.posesNow.get(id)?.place }); }
        return { n, out }; });
      seen += r.n; wet.push(...r.out);
    }
    const standing = wet.filter((x) => x.act !== 'walk'), deep = wet.filter((x) => x.depth > 0.7);
    check(seen > 200 && !standing.length && !deep.length, `no one stands in the water, and none wades deeper than the knee (${seen} figures over a day; ${wet.length} wading${wet.length ? `, up to ${Math.max(...wet.map((x) => x.depth)).toFixed(1)} m` : ''})${standing.length ? ' ' + JSON.stringify(standing.slice(0, 3)) : ''}`);
  }

  // ── 6. a life followed ──────────────────────────────────────────────────────────────────────────────────────────
  await setHour(12); await wait(1500);
  const who = await page.evaluate(() => { const g = window.genesis, M = g.w.ext.mind; return M.minds.find((m) => m.awake && g.r.life.where.has(m.id) && g.w.cById.get(m.id)?.prof !== 'child')?.id; });
  await page.evaluate((id) => window.genesis.select({ kind: 'citizen', id }), who);
  await page.click('#views [data-view="life"]');
  check(await until(() => window.genesis.follow && window.genesis.view === 'life', 20000), 'a life followed from behind');
  await wait(3000); await page.screenshot({ path: `${out}/r6-life.png` });

  check(await page.evaluate(() => window.genesis.w === window.__world), 'one world from first to last');
  check(!errors.length, `no errors (${errors.length})`);
  for (const e of errors.slice(0, 10)) console.log('   ', e);
} finally {
  await browser.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed');
process.exit(fails.length ? 1 : 0);
