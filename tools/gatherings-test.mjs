// The Embodied World, Phase 5, in the real app: gatherings in the 3D town, each arranged as its kind asks. A lived
// town (the rules alone, no model), held at the live pace's clock; one of each gathering is added to today's record
// (as the simulation would record it) and each is looked at in its hour: a burial at 10:30, a wedding at 15:30, a
// town meeting at 17:30, a household's meal at 18:50, a circle at 20:00. For each: where presence puts everyone in
// the 3D town (the form, facing, the props), close-up figures, and a picture; and the town view's picture of the burial.
//   npm run build && node tools/gatherings-test.mjs [outdir] [seed]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output/gatherings', seed = process.argv[3] ?? '42';
mkdirSync(out, { recursive: true });
const PORT = 4196;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 600_000, args: ['--window-size=1600,900', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: false, liveDay: 480 })));
  await page.setViewport({ width: 1600, height: 900 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="lives"]'); await page.click('[data-preset="lives"]');
  await page.$eval('#nw-seed', (e, s) => { e.value = s; }, seed);
  await page.click('#nw-go');
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 100 });
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120; i++) g.w.step(); const s = g.w.sById.get(g.w.ext.mind.set); g.focusOn(s.x, s.y, 700, true); });
  // the live pace, then held: its clock stays where it is put
  await page.click('#sp-live'); await wait(6000);
  await page.evaluate(() => window.genesis.setSpeed(0));
  check(await page.evaluate(() => window.genesis.hour !== undefined), 'the clock of the live pace is held');

  // today's gatherings, as the simulation records them (gather.ts, circles.ts)
  const made = await page.evaluate(() => {
    const g = window.genesis, w = g.w, M = w.ext.mind, P = g.r.presence3d;
    const plan = g.r.presence3d.plan ?? null;
    const town = M.minds.filter((m) => m.awake && w.cById.get(m.id)?.home === M.set && m.life?.day.t === w.tick).map((m) => m.id);
    const add = (x) => { const id = M.next++; (M.gatherings ??= []).push({ id, t: w.tick, lines: [], ...x }); return id; };
    const ids = town.slice(0, 8);
    add({ k: 'assembly', who: ids, about: 'the empty stores', votes: ids.map((by, i) => ({ by, for: ['share', 'pray', 'wait'][i % 3], w: 1 - i * 0.1 })), decided: 'share' });
    // a burial: the last of the town's dead, two of the living made their children
    const dead = [...w.archive.values()].filter((a) => a.died <= w.tick).sort((a, b) => b.died - a.died)[0];
    const mourners = town.slice(2, 8);
    for (const id of mourners.slice(0, 2)) if (!w.cById.get(id).parents.includes(dead.id)) w.cById.get(id).parents.push(dead.id);
    add({ k: 'funeral', who: mourners, about: dead.name });
    add({ k: 'wedding', who: town.slice(0, 9), about: 'the two' });
    // a household of two or more who think
    const homes = new Map();
    for (const f of (plan ?? { people: [] }).people) if (town.includes(f.id) && f.home) homes.set(f.home, [...(homes.get(f.home) ?? []), f.id]);
    const fam = [...homes.values()].find((L) => L.length >= 2);
    if (fam) add({ k: 'meal', who: fam, about: 'the day' });
    (M.circles ??= []).push({ id: M.next++, k: 'stories', name: 'the tellers', t: w.tick - 20, set: M.set, members: town.slice(0, 6), lead: town[1], met: [w.tick], left: [] });
    P.key = ''; // presence is made again with them
    return { town: town.length, fam: fam?.length ?? 0, dead: dead.name };
  });
  console.log(`   ${made.town} thinking people in the town; a household of ${made.fam}; the burial of ${made.dead}`);

  const at = async (h) => { await page.evaluate((x) => { const g = window.genesis; g.acc = ((x - 5) / 17.5) * 0.9; }, h); await wait(400); };
  /** The 3D placements of those in a form, as presence and the 3D town have them now (tiles), and what is drawn. */
  const look = (form) => page.evaluate((F) => {
    const g = window.genesis, L = g.r.life, day = g.r.presence3d.day, h = g.hour, P = [];
    for (const [id, p] of L.posed) {
      const it = day?.who.get(id), leg = it?.legs.find((x) => x.k === 'stay' && h >= x.h0 && h < x.h1);
      if (leg?.form === F) P.push({ id, x: p.x, z: p.z, face: p.face, act: p.act, role: leg.role, look: p.look, near: L.near.has(id) });
    }
    return { h, P, props: g.r.props.counts, near: L.counts.near };
  }, form);
  const M = 36, centre = (P) => ({ x: P.reduce((s, p) => s + p.x, 0) / P.length, z: P.reduce((s, p) => s + p.z, 0) / P.length });
  // in the 3D town a figure faces (cos a, -sin a) in x and z
  const facing = (p, q) => { const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz) || 1; return (Math.cos(p.face) * dx - Math.sin(p.face) * dz) / d; };
  const over = async (P, zoom = 1500) => { const c = centre(P); await page.evaluate((C, z) => { const g = window.genesis; g.follow = false; g.r.cam.x = C.x; g.r.cam.y = C.z + 0.02; g.r.cam.zoom = z; g.r.clampCam(); }, c, zoom); await wait(2500); };
  const minApart = (P) => { let m = Infinity; for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) m = Math.min(m, Math.hypot(P[i].x - P[j].x, P[i].z - P[j].z) * M); return m; };

  // a burial
  await at(10.5);
  let r = await look('funeral');
  check(r.P.length >= 3, `the burial: ${r.P.length} there at ${r.h.toFixed(1)}h`);
  if (r.P.length) {
    await over(r.P); r = await look('funeral');
    const kin = r.P.filter((p) => p.role === 'kin'), rest = r.P.filter((p) => p.role !== 'kin'), c = centre(kin.length ? kin : r.P);
    check(kin.length >= 1 && kin.every((p) => p.act === 'kneel'), `the kin kneel (${kin.length})`);
    check(r.P.every((p) => p.look === 'down'), 'all heads bowed');
    check(r.props.grave === 1, 'the grave is there');
    check(Math.max(...kin.map((p) => Math.hypot(p.x - c.x, p.z - c.z))) <= Math.min(...rest.map((p) => Math.hypot(p.x - c.x, p.z - c.z))), 'the kin nearest the grave');
    check(minApart(r.P) >= 0.6, `no one inside anyone (closest ${minApart(r.P).toFixed(2)} m)`);
    check(r.P.filter((p) => p.near).length >= Math.min(r.P.length, 3), `drawn as themselves close up (${r.P.filter((p) => p.near).length} of ${r.P.length})`);
    await page.screenshot({ path: `${out}/g1-burial.png` });
  }
  // a wedding
  await at(15.5);
  r = await look('wedding');
  check(r.P.length >= 4, `the wedding: ${r.P.length} there`);
  if (r.P.length) {
    await over(r.P); r = await look('wedding');
    const A = r.P.find((p) => p.role === 'couple:a'), B = r.P.find((p) => p.role === 'couple:b');
    check(A && B && facing(A, B) > 0.99 && facing(B, A) > 0.99, 'the two face each other');
    check(A && B && Math.abs(Math.hypot(A.x - B.x, A.z - B.z) * M - 0.9) < 0.05, 'close, 0.9 m apart');
    const c = A && B ? centre([A, B]) : centre(r.P);
    check(r.P.filter((p) => p !== A && p !== B).every((p) => facing(p, c) > 0.99), 'the guests face them');
    check(minApart(r.P) >= 0.6, `no one inside anyone (closest ${minApart(r.P).toFixed(2)} m)`);
    await page.screenshot({ path: `${out}/g2-wedding.png` });
  }
  // a town meeting
  await at(17.5);
  r = await look('meeting');
  check(r.P.length >= 4, `the town meeting: ${r.P.length} there`);
  if (r.P.length) {
    await over(r.P); r = await look('meeting');
    const lead = r.P.find((p) => p.role === 'lead'), crowd = r.P.filter((p) => p !== lead);
    check(!!lead && crowd.every((p) => facing(p, lead) > 0.99), 'everyone faces the one who speaks first');
    check(!!lead && facing(lead, centre(crowd)) > 0.9, 'who faces them');
    check(minApart(r.P) >= 0.6, `no one inside anyone (closest ${minApart(r.P).toFixed(2)} m)`);
    await page.screenshot({ path: `${out}/g3-meeting.png` });
  }
  // a household's meal (out of doors only on a fair evening)
  await at(18.85);
  r = await look('meal');
  console.log(`   the meal: ${r.P.length ? `${r.P.length} out of doors` : 'indoors (the evening is not fair, or no household of two)'}`);
  if (r.P.length) {
    await over(r.P); r = await look('meal');
    const c = centre(r.P);
    check(r.P.every((p) => p.act === 'eat' && facing(p, c) > 0.99), 'eating, facing each other round the meal');
    await page.screenshot({ path: `${out}/g4-meal.png` });
  }
  // a circle
  await at(20);
  r = await look('circle');
  check(r.P.length >= 3, `the circle: ${r.P.length} there`);
  if (r.P.length) {
    await over(r.P); r = await look('circle');
    const c = centre(r.P), d = r.P.map((p) => Math.hypot(p.x - c.x, p.z - c.z) * M);
    check(r.P.every((p) => facing(p, c) > 0.99) && Math.max(...d) - Math.min(...d) < 0.05, `a ring round the fire (${d[0].toFixed(2)} m)`);
    check(r.props.fire === 1, 'the fire is there');
    check(r.P.every((p) => p.act === 'sit' || p.act === 'gaze'), 'seated');
    await page.screenshot({ path: `${out}/g5-circle.png` });
  }
  await at(22.4);
  check(await page.evaluate(() => window.genesis.r.props.counts.grave + window.genesis.r.props.counts.fire === 0), 'when all are over, nothing is left behind');
  const fps = await page.evaluate(() => new Promise((res) => { let k = 0; const t0 = performance.now(); const f = () => { k++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res((k * 1000) / (performance.now() - t0)); }; requestAnimationFrame(f); }));
  console.log(`   frames per second at the last view: ${fps.toFixed(1)}`);
  // the burial in the town view, with its grave
  await page.evaluate(() => { const g = window.genesis; g.openTown(g.w.ext.mind.set); g.town.hoursHeld = true; g.town.view.hour = 10.6; });
  await wait(1500);
  check(await page.evaluate(() => window.genesis.town.view.props.some((p) => p.k === 'grave')), 'the town view has the grave too');
  // look at it there: closer, with the grave in the middle
  await page.evaluate(() => { const v = window.genesis.town.view, g = v.props.find((p) => p.k === 'grave'); v.zoom = 3; const hw = v.cell / 2, hh = v.cell / 4; v.panX = -(g.x - g.y) * hw; v.panY = -(g.x + g.y - 3) * hh + 40; });
  await wait(1000);
  await page.screenshot({ path: `${out}/g6-town-burial.png` });
} finally {
  await browser.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
}
if (errors.length) { console.log(errors.join('\n')); fails.push('page errors'); }
console.log(fails.length ? `${fails.length} FAILED` : 'all passed');
process.exit(fails.length ? 1 : 0);
