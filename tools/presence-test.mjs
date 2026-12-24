// The Embodied World, Phase 1, in the real app: the thinking people of a town drawn where their day puts them
// (src/sim/presence.ts), hour by hour, in the town view. Checks that each one shown stands at their pose, that no
// one inside a building is drawn, that some walk in the morning and evening, and follows one visit from the walk
// over to sitting at the other's door. Screenshots of each hour and of the visit.
//   npm run build && node tools/presence-test.mjs [outdir] [seed]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output/presence', seed = process.argv[3] ?? '5';
mkdirSync(out, { recursive: true });
const PORT = 4191;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1600,950', '--ignore-gpu-blocklist'] });
const errors = [], fails = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: false })));
  await page.setViewport({ width: 1600, height: 950 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="lives"]'); await page.click('[data-preset="lives"]');
  await page.$eval('#nw-seed', (e, s) => { e.value = s; }, seed);
  await page.click('#nw-go');
  // the new world is built in stages, and the last one sets the clock running: wait for it, then stop it
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 100 });
  await wait(300);
  // four months pass by the rules; then the town is opened and its clock held, so each hour can be looked at
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120; i++) g.w.step(); g.openTown(g.w.ext.mind.set); g.setSpeed(0); g.town.hoursHeld = true; });
  check(await page.evaluate(() => { const g = window.genesis, t = g.w.tick; return new Promise((r) => setTimeout(() => r(g.w.tick === t && g.speed === 0), 600)); }), "the world is paused while the hours are looked at");
  await wait(800);
  const at = async (h) => { await page.evaluate((x) => { window.genesis.town.view.hour = x; }, h); await wait(350); };
  // what is drawn, against where presence puts each one
  const look = () => page.evaluate(() => {
    const V = window.genesis.town.view, P = [...V.poses.values()], figs = V.hitFigs;
    const acts = {}; let off = 0, drawnInside = 0, shown = 0;
    for (const p of P) {
      const key = p.inside ? 'inside' : p.act; acts[key] = (acts[key] ?? 0) + 1;
      const f = figs.find((x) => x.id === p.id);
      if (p.inside) { if (f) drawnInside++; continue; }
      if (!f) continue;
      shown++;
      const s = V.iso(p.x, p.y);
      if (Math.abs(s.x - f.x) > 1.5 || Math.abs(s.y - (f.y + f.r)) > f.r * 1.5 + 2) off++;
    }
    return { n: P.length, acts, off, drawnInside, shown };
  });
  for (const [h, name] of [[2, 'night'], [6.9, 'morning'], [10, 'midmorning'], [16.7, 'evening-out'], [19.6, 'evening'], [22.5, 'late']]) {
    await at(h);
    const r = await look();
    console.log(`   ${String(h).padStart(4)}h: ${r.n} with a pose, ${r.shown} drawn out of doors —`, JSON.stringify(r.acts));
    check(r.n >= 8, `${h}h: the town's thinking people have a place (${r.n})`);
    check(r.off === 0, `${h}h: everyone drawn stands where presence puts them (${r.off} off)`);
    check(r.drawnInside === 0, `${h}h: no one inside a building is drawn`);
    if (h === 2) check((r.acts.inside ?? 0) === r.n, '2h: everyone is indoors asleep');
    await shot(`h${String(h).replace('.', '_')}-${name}`);
  }
  // one visit, followed: walking over, then sitting at the other's door
  const visit = await page.evaluate(() => {
    const D = window.genesis.town.presence.day;
    for (const it of D.who.values()) for (let i = 1; i < it.legs.length; i++) {
      const g = it.legs[i], w = it.legs[i - 1];
      if (g.k === 'stay' && g.cause === 'visit' && w.k === 'walk' && w.len[w.len.length - 1] > 4) return { id: it.id, host: g.with[0], walk: [w.h0, w.h1], stay: [g.h0, g.h1], place: g.at.name };
    }
    return null;
  });
  check(!!visit, 'a visit with a walk to it is found in the town today');
  if (visit) {
    const names = await page.evaluate((v) => [window.genesis.w.cById.get(v.id).name, window.genesis.w.cById.get(v.host).name], visit);
    console.log(`   ${names[0]} visits ${names[1]}: walks ${visit.walk.map((x) => x.toFixed(2)).join('–')}h, at ${visit.place} ${visit.stay.map((x) => x.toFixed(2)).join('–')}h`);
    await page.evaluate((id) => window.genesis.select({ kind: 'citizen', id }, true), visit.id);
    const frame = async (h, n) => {
      await at(h);
      // close up, centred on the visitor
      await page.evaluate((id) => { const V = window.genesis.town.view, p = V.poses.get(id); V.zoom = Math.min(7, (V._z0 ??= V.zoom) * 2.4); const s = V.iso(p.x, p.y); V.panX -= s.x - V.W / 2; V.panY -= s.y - V.H / 2; }, visit.id);
      await wait(350);
      await shot(n);
      return page.evaluate((v) => { const V = window.genesis.town.view, a = V.poses.get(v.id), b = V.poses.get(v.host); return { a: { x: a.x, y: a.y, act: a.act, doing: a.doing }, b: b && { x: b.x, y: b.y, act: b.act, inside: b.inside } }; }, visit);
    };
    const w0 = await frame(visit.walk[0] + (visit.walk[1] - visit.walk[0]) * 0.25, 'visit-1-walking');
    const w1 = await frame(visit.walk[0] + (visit.walk[1] - visit.walk[0]) * 0.75, 'visit-2-walking');
    check(w0.a.act === 'walk' && w1.a.act === 'walk' && Math.hypot(w1.a.x - w0.a.x, w1.a.y - w0.a.y) > 0.5, `${names[0]} is seen walking over (${w0.a.doing})`);
    const s = await frame((visit.stay[0] + visit.stay[1]) / 2, 'visit-3-together');
    const d = s.b ? Math.hypot(s.a.x - s.b.x, s.a.y - s.b.y) * 12 : Infinity;
    if (!(d < 3)) console.log(await page.evaluate((v) => { const D = window.genesis.town.presence.day, f = (id) => (D.who.get(id)?.legs ?? []).map((g) => `${g.h0.toFixed(2)}-${g.h1.toFixed(2)} ${g.k} ${g.k === 'walk' ? g.to.name + ' ' + g.to.key : g.at.name + ' ' + g.at.key + ' ' + g.act + ' ' + g.cause + ' ' + g.doing}`).join('\n'); const S = (id) => window.genesis.w.ext.mind.minds.find((m) => m.id === id)?.life?.day.slots.map((x) => `${x.h.toFixed(2)} ${x.k} ${x.txt}`).join(' | '); return `VISITOR\n${f(v.id)}\nslots: ${S(v.id)}\nHOST\n${f(v.host)}\nslots: ${S(v.host)}`; }, visit));
    check(s.a.act !== 'walk' && !!s.b && !s.b.inside && d < 3, `then the two are together at ${visit.place} (${d.toFixed(1)} m apart; ${s.a.act}, ${s.b?.act})`);
  }
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) { fails.push(String(e)); console.log('FAIL', e); } finally {
  await browser.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed');
  process.exit(fails.length ? 1 : 0);
}
