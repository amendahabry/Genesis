// The Embodied World, Phase 7, in the real app: meeting the inhabitants. A lived town, run by the rules alone (no model),
// at the live pace. Checked: down in the street, the one in front of the camera is offered (T); T walks up to them:
// the camera stands before them, aside of the panel, and they turn to it (but not to a voice with no body, in God
// mode); the town waits while they talk; their name, what they are doing, their family and what troubles them are
// asked and answered from their own lives; a name given is taken and used; they are seen to speak; Esc walks on and
// the town goes on.
//   npm run build && node tools/meeting-test.mjs [outdir] [seed]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output/meeting', seed = process.argv[3] ?? '42';
mkdirSync(out, { recursive: true });
const PORT = 4198;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 900_000, args: ['--window-size=1600,900', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: false, liveDay: 480 })));
  await page.setViewport({ width: 1600, height: 900 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const until = async (f, ms, ...args) => { try { await page.waitForFunction(f, { timeout: ms, polling: 100 }, ...args); return true; } catch { return false; } };
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="lives"]'); await page.click('[data-preset="lives"]');
  await page.$eval('#nw-seed', (e, s) => { e.value = s; }, seed);
  await page.click('#nw-go');
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 100 });
  check(await page.evaluate(() => window.genesis.r.engine === 'webgl'), 'the 3D renderer is in use');
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120; i++) g.w.step(); g.r.fit(); g.r.stopCamera(); });
  await page.click('#sp-live'); await wait(2500);
  await page.evaluate(() => { window.genesis.acc = ((10 - 5) / 17.5) * 0.9; }); // mid-morning: people are out
  const town = await page.evaluate(() => { const g = window.genesis, s = g.w.sById.get(g.w.ext.mind.set); g.r.cam.x = s.x; g.r.cam.y = s.y; g.r.cam.zoom = 2400; return { x: s.x, y: s.y }; });
  void town;
  await wait(2500);

  // where someone is drawn on screen (feet and head), and the one met
  await page.evaluate(() => {
    window.__onScreen = (id) => {
      const r = window.genesis.r, p = r.life.where.get(id); if (!p) return null;
      const v = r.camera.position.clone(), q = (h) => { v.set(p[0], p[1] + h / 36, p[2]).project(r.camera); return { x: (v.x + 1) / 2 * r.viewW, y: (1 - v.y) / 2 * r.viewH, z: v.z }; };
      const f = q(0), h = q(1.6);
      return f.z > 1 || h.z > 1 ? null : { fx: f.x, fy: f.y, hx: h.x, hy: h.y, W: r.viewW, H: r.viewH };
    };
  });
  // someone out of doors and awake to the world, standing still (not walking off) if there is anyone
  const pick = () => page.evaluate(() => {
    const g = window.genesis, L = g.r.life;
    const c = [...L.posed.entries()].filter(([id, p]) => !p.inside && p.act !== 'sleep' && L.where.has(id) && g.w.ext.mind.minds.some((m) => m.id === id && m.awake) && g.w.cById.get(id).prof !== 'child');
    c.sort((a, b) => (a[1].act === 'walk') - (b[1].act === 'walk'));
    return c.length ? { id: c[0][0], x: c[0][1].x, y: c[0][1].z, act: c[0][1].act } : null;
  });
  // the camera in the street, looking north at a point 2 m short of them (it stands some 6 m further back)
  const standBefore = (p) => page.evaluate((p) => { const r = window.genesis.r; r.stopCamera(); r.cam.x = p.x; r.cam.y = p.y + 2 / 36; r.cam.zoom = 7000; r.heading = 0; r.headingTo = null; }, p);
  const meetState = () => page.evaluate(() => {
    const g = window.genesis, r = g.r, m = g.meeting, p = m && r.life.where.get(m.id), c = r.camera.position, a = m && r.life.facing.get(m.id);
    const toCam = p ? Math.atan2(-(c.z - p[2]), c.x - p[0]) : 0, d = (x) => Math.abs(((x + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
    return { on: !!m, id: m?.id, shot: !!r.shot, gliding: r.gliding, dist: p ? Math.hypot(c.x - p[0], c.z - p[2]) * 36 : null, eye: p ? (c.y - p[1]) * 36 : null, faceTo: r.life.faceTo, turned: p && a !== undefined ? d(a - toCam) : null, tick: g.w.tick, acc: g.acc };
  });
  const log = () => page.evaluate(() => [...document.querySelectorAll('#tk-log .tl')].map((e) => e.textContent.trim()));
  const ask = async (sel) => { const n = (await log()).length; await page.click(sel); await until((k) => document.querySelectorAll('#tk-log .tl').length > k, 4000, n); return (await log()).slice(n).join(' | '); };

  // ── 1. God mode: one is a voice with no body ────────────────────────────────────────────────────────────────────
  await page.evaluate(() => window.genesis.setGameMode('god'));
  let P = await pick();
  check(!!P, `someone is out of doors (${P?.act})`);
  await standBefore(P); await wait(1500);
  const hint = await page.evaluate(() => ({ on: document.getElementById('meet-hint').classList.contains('on'), txt: document.getElementById('meet-hint').textContent, id: window.genesis.nearby }));
  check(hint.on && hint.id !== undefined, `down in the street the one in front is offered: “${hint.txt}”`);
  if (hint.id !== undefined && hint.id !== P.id) P = { ...P, id: hint.id };
  await page.screenshot({ path: `${out}/m1-hint.png` });
  await page.keyboard.press('t');
  check(await until(() => !!document.querySelector('.modal.talkbox.meet'), 3000), 'T opens the talk, beside the picture');
  await until(() => !window.genesis.r.gliding, 4000); await wait(1600); // the camera comes round to them (1.1 s)
  let S = await meetState();
  check(S.on && S.shot && S.dist > 1.9 && S.dist < 2.5 && S.eye > 1.4 && S.eye < 1.9, `the camera stands before them (${S.dist?.toFixed(2)} m away, ${S.eye?.toFixed(2)} m up)`);
  check(S.faceTo === null, 'to a voice with no body, they do not turn to anyone');
  const tk0 = S.tick, acc0 = S.acc; await wait(2000); S = await meetState();
  check(S.tick === tk0 && S.acc === acc0, 'the town waits while they talk');
  const g1 = await ask('[data-say="greet"]');
  check(/Who (speaks|is there)|I hear you/.test(g1), `a voice is not a person: “${g1}”`);
  await page.keyboard.press('Escape'); await wait(600);

  // ── 2. Observer mode: a traveller passing through ───────────────────────────────────────────────────────────────
  await page.evaluate(() => window.genesis.setGameMode('observer'));
  P = await pick(); await standBefore(P); await wait(1200);
  const id = await page.evaluate(() => window.genesis.nearby);
  check(id !== undefined, 'in Observer mode the one in front is offered too');
  await page.keyboard.press('t');
  await until(() => !!document.querySelector('.modal.talkbox.meet'), 3000);
  await until(() => !window.genesis.r.gliding, 4000); await wait(1200);
  S = await meetState();
  check(S.faceTo && S.turned !== null && S.turned < 0.2, `they turn to face the one speaking with them (${S.turned === null ? '?' : (S.turned * 180 / Math.PI).toFixed(0)}° off)`);
  const scr = await page.evaluate((id) => ({ s: window.__onScreen(id), box: document.querySelector('.modal.meet').getBoundingClientRect().left }), S.id);
  check(!!scr.s && scr.s.hx > 40 && scr.s.hx < scr.box - 20 && scr.s.hy > 0 && scr.s.hy < scr.s.H, `their face is in the picture, clear of the panel (head at ${scr.s?.hx.toFixed(0)},${scr.s?.hy.toFixed(0)}; panel from ${scr.box.toFixed(0)})`);
  const who = await page.evaluate((id) => { const c = window.genesis.w.cById.get(id); return { name: c.name, surname: c.surname, prof: c.prof }; }, S.id);
  const nm = await ask('[data-say="name"]');
  check(nm.includes(who.name) && /what do they call you/i.test(nm), `asked their name: “${nm}”`);
  const hour = await page.evaluate(() => window.genesis.hour);
  const dn = await ask('[data-say="doing"]');
  const rec = await page.evaluate(() => { const L = window.genesis.w.ext.mind.log; return L[L.length - 1]; });
  check(rec.k === 'say' && rec.say.act === 'doing' && Math.abs(rec.say.h - hour) < 0.05, `what they are doing is asked at the hour it is (${hour.toFixed(2)}), and recorded with it`);
  check(dn.length > 0 && !/most days/.test(dn), `and answered from their day at that hour: “${dn}”`);
  const fm = await ask('[data-say="family"]');
  check(fm.length > 0, `their family: “${fm}”`);
  const wr = await ask('[data-say="worries"]');
  check(wr.length > 0, `what troubles them: “${wr}”`);
  // a name given in one's own words is taken, and used
  await page.type('#tk-txt', 'My name is Wren');
  const n0 = (await log()).length;
  await page.keyboard.press('Enter');
  await until((k) => document.querySelectorAll('#tk-log .tl').length > k, 4000, n0);
  const intro = (await log()).slice(n0).join(' | ');
  check(/Wren/.test(intro), `a name given is taken: “${intro}”`);
  check(await page.evaluate((id) => window.genesis.w.ext.mind.minds.find((m) => m.id === id).soc['-2']?.called === 'Wren', S.id), 'and kept in their mind');
  const g2 = await ask('[data-say="greet"]');
  check(/Wren/.test(g2), `and used: “${g2}”`);
  // they are seen to speak (no voice server here: the figure speaks for as long as the words take)
  check(await page.evaluate((id) => !!window.genesis.r.life.talkPart?.(id)?.speaking, S.id), 'they are seen to speak their answer');
  await page.screenshot({ path: `${out}/m2-meet.png` });
  // what was said is remembered
  check(await page.evaluate((id) => window.genesis.w.ext.mind.minds.find((m) => m.id === id).ep.filter((e) => e.k === 'talk' && e.who.includes(-2)).length >= 5, S.id), 'each exchange is remembered');

  // ── 3. walking on ───────────────────────────────────────────────────────────────────────────────────────────────
  await page.keyboard.press('Escape'); await wait(1200);
  S = await meetState();
  check(!S.on && !S.shot && S.faceTo === null, 'Esc walks on: the shot ends and they are free to turn away');
  const a1 = S.acc; await wait(1500); S = await meetState();
  check(S.acc > a1, 'and the town goes on');
  await page.screenshot({ path: `${out}/m3-after.png` });
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
} finally {
  await browser.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed');
process.exit(fails.length ? 1 : 0);
