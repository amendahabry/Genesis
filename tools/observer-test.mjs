// The Embodied World, Phase 6, in the real app: the observer's camera. A lived town (the rules, and a stand-in model
// so talks can be held), at the live pace. Checked: a glide from the whole world down to the town; the street (the
// camera at a person's height, the haze far enough to see the town); turning (Q) and walking (W) along the view; a
// click on a figure as drawn; following someone from behind and through their eyes (F); a talk watched from beside it
// (X), heard from there; a talk watched from afar (X glides down first); the frames' rate in the street.
//   npm run build && node tools/observer-test.mjs [outdir] [seed]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output/observer', seed = process.argv[3] ?? '42';
mkdirSync(out, { recursive: true });
const PORT = 4197, M = 36;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };

// a stand-in model (as in spatial-test): answers in the shape asked, a little slowly, so talks last a while
const Wd = ['otter', 'ladder', 'smoke', 'basket', 'echo', 'shadow', 'pebble', 'feather', 'kettle', 'thistle', 'candle', 'hollow'];
let n = 0;
const fake = createServer((q, r) => {
  r.setHeader('access-control-allow-origin', '*'); r.setHeader('access-control-allow-headers', '*');
  if (q.method === 'OPTIONS') { r.end(); return; }
  r.setHeader('content-type', 'application/json');
  if (q.url.endsWith('/models')) { r.end(JSON.stringify({ data: [{ id: 'stand-in' }] })); return; }
  let body = ''; q.on('data', (d) => (body += d)).on('end', () => {
    const P = JSON.parse(body).response_format.json_schema.schema.properties, k = ++n, x = Wd[k % 12], y = Wd[(k * 5 + ((k / 12) | 0)) % 12], a = {};
    for (const f in P) a[f] = f === 'from' ? [1] : f === 'question' ? `Why does the ${x} never stand beside the ${y}?` : f === 'idea' ? `The ${x} belongs with the ${y}.` : f === 'subject' ? `${x} and ${y}` : f === 'warmth' ? 1 : f === 'leave' ? k % 29 === 0 : f === 'go_to' ? P[f].enum.at(-1) : P[f].enum ? P[f].enum[k % P[f].enum.length] : `I keep turning over the ${x} and the ${y}.`;
    setTimeout(() => r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(a) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } })), 2500);
  });
}).listen(0, '127.0.0.1');
await new Promise((r) => fake.once('listening', r));
const llm = `http://127.0.0.1:${fake.address().port}/v1`;

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 900_000, args: ['--window-size=1600,900', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((u) => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: true, llmUrl: u, liveDay: 480 })), llm);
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
  await page.click('#sp-live'); await wait(3000);
  // mid-morning, when people are out and about (the live day starts at dawn, everyone asleep)
  await page.evaluate(() => { window.genesis.acc = ((10 - 5) / 17.5) * 0.9; });
  await wait(1000);

  /** The camera, in the page: where it is (tiles), its height over the ground under it (m), and the view. */
  const cam = () => page.evaluate(() => { const r = window.genesis.r, p = r.camera.position; return { x: p.x, y: p.y, z: p.z, over: (p.y - r.surfaceAt(p.x, p.z)) * 36, heading: r.heading, zoom: r.cam.zoom, cx: r.cam.x, cy: r.cam.y, shot: !!r.shot, fog: r.scene.fog.far * 36, marks: r.drawOverlay }; });
  /** Where someone is drawn on the screen: feet and head (null: not drawn, or behind the camera). */
  await page.evaluate(() => {
    window.__onScreen = (id) => {
      const r = window.genesis.r, p = r.life.where.get(id); if (!p) return null;
      const v = r.camera.position.clone(), q = (h) => { v.set(p[0], p[1] + h / 36, p[2]).project(r.camera); return { x: (v.x + 1) / 2 * r.viewW, y: (1 - v.y) / 2 * r.viewH, z: v.z }; };
      const f = q(0), h = q(1.6);
      return f.z > 1 || h.z > 1 ? null : { fx: f.x, fy: f.y, hx: h.x, hy: h.y, W: r.viewW, H: r.viewH };
    };
  });
  const inView = (s, m = 0) => !!s && [s.fx, s.hx].every((x) => x >= -m && x <= s.W + m) && [s.fy, s.hy].every((y) => y >= -m && y <= s.H + m);

  // ── 1. from the whole world down to the town: a glide that never jumps ──────────────────────────────────────────
  const town = await page.evaluate(() => { const g = window.genesis, s = g.w.sById.get(g.w.ext.mind.set); return { x: s.x, y: s.y }; });
  const path = await page.evaluate((t) => new Promise((done) => {
    const r = window.genesis.r, S = []; r.flyTo(t.x, t.y, 2400); const t0 = performance.now();
    const step = () => { S.push({ x: r.cam.x, y: r.cam.y, zoom: r.cam.zoom, t: performance.now() - t0 }); if (r.gliding && S.length < 2000) requestAnimationFrame(step); else done(S); };
    requestAnimationFrame(step);
  }), town);
  const last = path.at(-1), W = 1600;
  let worst = 0, wi = 0;
  for (let k = 1; k < path.length; k++) { const a = path[k - 1], b = path[k], w = W / Math.max(a.zoom, b.zoom), st = Math.hypot(b.x - a.x, b.y - a.y) / w + Math.abs(Math.log(b.zoom / a.zoom)); if (st > worst) { worst = st; wi = k; } }
  console.log(`   worst step at frame ${wi} of ${path.length}: ${(path[wi].t - path[wi - 1].t).toFixed(0)} ms, zoom ${path[wi - 1].zoom.toFixed(1)} → ${path[wi].zoom.toFixed(1)}; frame times ${path.slice(1).map((p, i) => (p.t - path[i].t).toFixed(0)).join(' ')}`);
  check(Math.hypot(last.x - town.x, last.y - town.y) < 1e-3 && Math.abs(last.zoom / 2400 - 1) < 1e-3, `the glide arrives over the town (${(last.t / 1000).toFixed(1)} s, ${path.length} frames)`);
  // (its own time: a slow frame holds it rather than letting it leap; the wall's time includes those)
  const own = path.slice(1).reduce((s, p, i) => s + Math.min(p.t - path[i].t, 1000 / 30), 0);
  check(own < 4300, `in at most about four seconds of its own (${(own / 1000).toFixed(1)} s; ${(last.t / 1000).toFixed(1)} s on the wall, with the slow frames as the town is built)`);
  check(worst < 0.25, `no frame moves the picture more than a quarter of the view (worst ${worst.toFixed(3)})`);
  // between two far places close up: it rises over the way rather than sliding across the land
  const other = await page.evaluate((t) => { const g = window.genesis; return g.w.settlements.map((s) => ({ x: s.x, y: s.y, d: Math.hypot(s.x - t.x, s.y - t.y) })).sort((a, b) => b.d - a.d)[0]; }, town);
  const rise = await page.evaluate((t, o) => new Promise((done) => {
    const r = window.genesis.r; r.stopCamera(); r.cam.x = t.x; r.cam.y = t.y; r.cam.zoom = 2400; r.flyTo(o.x, o.y, 2400); let lo = Infinity;
    const step = () => { lo = Math.min(lo, r.cam.zoom); if (r.gliding) requestAnimationFrame(step); else done(lo); };
    requestAnimationFrame(step);
  }), town, other);
  check(rise < 2400 / 50, `between two towns ${(other.d * M / 1000).toFixed(1)} km apart it rises over the way (to ${rise.toFixed(0)} px a tile, from 2400)`);
  await page.evaluate((t) => { const r = window.genesis.r; r.stopCamera(); r.cam.x = t.x; r.cam.y = t.y; r.cam.zoom = 2400; }, town);

  // ── 2. the street ───────────────────────────────────────────────────────────────────────────────────────────────
  // someone out of doors, to stand near
  const someone = async (not = []) => page.evaluate((N) => {
    const g = window.genesis, L = g.r.life;
    const c = [...L.posed.entries()].filter(([id, p]) => !p.inside && p.act !== 'sleep' && !N.includes(id) && L.where.has(id));
    return c.length ? { id: c[0][0], x: c[0][1].x, y: c[0][1].z } : null;
  }, not);
  await wait(1500);
  const P0 = await someone();
  check(!!P0, 'someone is out of doors in the town');
  await page.evaluate((p) => { const r = window.genesis.r; r.stopCamera(); r.cam.x = p.x; r.cam.y = p.y + 0.12; r.cam.zoom = 7000; r.heading = 0; r.headingTo = null; }, P0);
  await wait(2500);
  let C = await cam();
  check(C.over > 1.2 && C.over < 3, `at the closest the camera stands at a person's height (${C.over.toFixed(2)} m over the ground)`);
  check(C.fog > 300, `the haze lets the town be seen to its end (${C.fog.toFixed(0)} m)`);
  check(await page.evaluate(() => { const u = window.genesis.r.uniforms; return u.uBorders.value === 0 && u.uRealmAlpha.value === 0; }), 'no realm\'s colours or borders on the ground in the street');
  const fps = await page.evaluate(() => new Promise((done) => { let k = 0; const t0 = performance.now(); const f = () => { if (++k < 120) requestAnimationFrame(f); else done(k / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
  console.log(`   frames per second in the street: ${fps.toFixed(1)} (headless, not the target machine)`);
  await page.screenshot({ path: `${out}/o1-street.png` });

  // turning and walking along the view
  await page.keyboard.down('q'); await wait(1000); await page.keyboard.up('q'); await wait(300);
  const C1 = await cam();
  check(C1.heading < -0.8 && C1.heading > -1.8, `Q turns the view left (${(C1.heading * 180 / Math.PI).toFixed(0)}°)`);
  await page.screenshot({ path: `${out}/o2-turned.png` });
  const before = await cam();
  await page.keyboard.down('w'); await wait(1500); await page.keyboard.up('w'); await wait(200);
  const after = await cam();
  const fx = Math.sin(before.heading), fy = -Math.cos(before.heading), dx = (after.cx - before.cx) * M, dy = (after.cy - before.cy) * M;
  const ahead = dx * fx + dy * fy, aside = Math.abs(dx * -fy + dy * fx);
  check(ahead > 1.5 && ahead < 8 && aside < 0.5, `W walks the way the view looks, at a walk (${ahead.toFixed(1)} m ahead in 1.5 s, ${aside.toFixed(2)} m aside)`);

  // a click on a figure as drawn picks that one: someone in the middle of the view, a few steps off
  const Q = await someone();
  await page.evaluate((p) => { const r = window.genesis.r; r.stopCamera(); r.cam.x = p.x; r.cam.y = p.y; r.cam.zoom = 5000; }, Q);
  await wait(1500);
  const picked = await page.evaluate(() => {
    const g = window.genesis, L = g.r.life;
    const ids = [...L.where.keys()].map((id) => ({ id, s: window.__onScreen(id) })).filter((x) => x.s).sort((a, b) => Math.hypot(a.s.fx - a.s.W / 2, a.s.fy - a.s.H / 2) - Math.hypot(b.s.fx - b.s.W / 2, b.s.fy - b.s.H / 2)).map((x) => x.id);
    for (const id of ids) {
      const s = window.__onScreen(id);
      if (!s || s.fy - s.hy < 40 || s.fx < 50 || s.fx > s.W - 50 || s.hy < 20 || s.fy > s.H - 20) continue;
      const hit = g.r.pick((s.fx + s.hx) / 2, (s.fy + s.hy) / 2);
      return { id, got: hit.citizen?.id, tall: s.fy - s.hy };
    }
    return { none: ids.length, where: L.where.size, s: ids.slice(0, 3).map((id) => window.__onScreen(id)) };
  });
  if (picked && picked.none !== undefined) console.log('   ', JSON.stringify(picked), JSON.stringify(await page.evaluate((q) => { const r = window.genesis.r, c = r.camera.position; return { Q: q, where: r.life.where.get(q.id), cam: [c.x, c.y, c.z], look: [r.looking.x, r.looking.y, r.looking.z], h: r.heading, z: r.cam.zoom, keys: [...window.genesis.keys], shot: !!r.shot, follow: window.genesis.follow, up: [r.camera.up.x, r.camera.up.y, r.camera.up.z], q: r.camera.quaternion.toArray() }; }, Q)));
  check(!!picked && picked.got === picked.id, `a click on a figure picks the one drawn there (${picked ? `${picked.tall.toFixed(0)} px tall` : 'none in view'})`);

  // ── 3. following someone: from behind, then through their eyes ──────────────────────────────────────────────────
  const F = await someone();
  await page.evaluate((id) => { const g = window.genesis; g.select({ kind: 'citizen', id }); g.follow = false; }, F.id);
  await page.keyboard.press('f'); await wait(800); await page.keyboard.press('f');
  check(await page.evaluate(() => window.genesis.followView === 'behind'), 'F, F: walking behind them');
  // sampled over a while: the camera behind them at the shot's distance, they in the picture, never a jump
  const B = await page.evaluate((id) => new Promise((done) => {
    const r = window.genesis.r, S = [];
    const t0 = performance.now();
    const step = () => {
      const p = r.life.where.get(id), c = r.camera.position;
      if (p && performance.now() - t0 > 1500) S.push({ d: Math.hypot(p[0] - c.x, p[2] - c.z) * 36, over: (c.y - r.surfaceAt(c.x, c.z)) * 36, c: [c.x, c.y, c.z], f: Math.sin(r.heading) * (p[0] - c.x) - Math.cos(r.heading) * (p[2] - c.z), s: window.__onScreen(id) });
      if (performance.now() - t0 < 6500) requestAnimationFrame(step); else done(S);
    };
    requestAnimationFrame(step);
  }), F.id);
  let jump = 0; for (let k = 1; k < B.length; k++) jump = Math.max(jump, Math.hypot(...B[k].c.map((v, i) => (v - B[k - 1].c[i]) * M)));
  check(B.length > 20 && B.every((b) => b.d > 4.5 && b.d < 6.5), `the camera keeps some steps behind them (${Math.min(...B.map((b) => b.d)).toFixed(1)}–${Math.max(...B.map((b) => b.d)).toFixed(1)} m)`);
  check(B.every((b) => b.f > 0), 'they are ahead of the camera, the way it looks');
  check(B.filter((b) => inView(b.s, 2)).length >= B.length * 0.95, `they are in the picture, head to feet (${B.filter((b) => inView(b.s, 2)).length} of ${B.length} frames)`);
  check(jump < 0.6, `the camera never jumps (most in a frame: ${jump.toFixed(2)} m)`);
  C = await cam();
  check(!C.marks, 'in a shot the map\'s marks are put away');
  await page.screenshot({ path: `${out}/o3-behind.png` });
  await page.keyboard.press('f'); await wait(2000);
  const E = await page.evaluate((id) => { const r = window.genesis.r, p = r.life.where.get(id), c = r.camera.position; return { view: window.genesis.followView, d: p ? Math.hypot(p[0] - c.x, p[2] - c.z) * 36 : -1, over: (c.y - r.surfaceAt(c.x, c.z)) * 36, hide: r.life.hide, drawn: [...r.life.nearGroup.children].filter((o) => o.visible).length, near: r.life.counts.near }; }, F.id);
  check(E.view === 'eyes' && E.d >= 0 && E.d < 0.35, `F: through their eyes, at their head (${E.d.toFixed(2)} m)`);
  check(E.over > 0.9 && E.over < 1.8, `at the height of their eyes (${E.over.toFixed(2)} m)`);
  check(E.hide === F.id, 'their own figure is not drawn');
  // what they see: the horizon in the picture (the look no more than 13° down), not the ground at their feet alone
  const look = await page.evaluate(() => { const c = window.genesis.r.camera, e = c.matrixWorld.elements; return (Math.asin(e[9]) * 180) / Math.PI; }); // the look is down -z: its height falls by e[9]
  check(look < 13, `they look out, not down at the ground (${look.toFixed(1)}° down)`);
  await page.screenshot({ path: `${out}/o4-eyes.png` });
  await page.keyboard.press('f'); await wait(1600);
  C = await cam();
  check(await page.evaluate(() => !window.genesis.follow && window.genesis.r.life.hide === -1), 'F: stopped following, and drawn again');
  check(!C.shot && C.marks, 'out of the shot, the map\'s marks are back');

  // ── 4. a talk watched from beside it ────────────────────────────────────────────────────────────────────────────
  const open = await page.evaluate(() => {
    const g = window.genesis, L = g.r.life, M = g.w.ext.mind;
    g.cog.talksAtOnce = 2;
    const busy = new Set(M.convs.filter((v) => v.live).flatMap((v) => [v.a, v.b, ...(v.more ?? [])]));
    const free = M.minds.filter((m) => m.awake && m.ep.length && g.w.cById.has(m.id) && !busy.has(m.id) && !g.cog.pending.has(m.id)).map((m) => ({ id: m.id, m, P: L.posed.get(m.id) })).filter((x) => x.P && !x.P.inside && x.P.act !== 'sleep');
    for (const b of free) {
      const a = free.filter((x) => x.id !== b.id).sort((x, y) => Math.hypot(x.P.x - b.P.x, x.P.z - b.P.z) - Math.hypot(y.P.x - b.P.x, y.P.z - b.P.z))[0];
      if (!a) continue;
      const ep = a.m.ep.at(-1);
      g.cog.put({ k: 'open', a: a.id, b: b.id, why: 'They had something to ask', subj: 'the weather', refs: [`e${ep.id}`], h: g.cog.hour() }, 'open', a.id);
      const v = M.convs.filter((x) => x.live && x.a === a.id && x.b === b.id).at(-1);
      if (v) return { conv: v.id, a: a.id, b: b.id };
    }
    return null;
  });
  check(!!open, 'a talk is opened between two out of doors');
  if (!open) throw new Error('no talk');
  // from where the camera is (the town, but not beside them): X
  await until((t) => window.genesis.r.talksNow().some((x) => x.key === `c${t.conv}`), 20000, open);
  await until((t) => { const L = window.genesis.r.life; return L.posed.get(t.a)?.act === 'talk' && L.posed.get(t.b)?.act === 'talk'; }, 60000, open);
  // X, and again, until it is this talk (others may be under way: the nearest comes first)
  const talks = await page.evaluate(() => window.genesis.r.talksNow().length);
  for (let k = 0; k <= talks && (await page.evaluate((t) => window.genesis.watching?.key !== `c${t.conv}`, open)); k++) { await page.keyboard.press('x'); await wait(300); }
  const began = await until(() => window.genesis.r.shot && window.genesis.watching, 15000);
  check(began, `X: the camera goes to a talk (${talks} under way; X again for the next)`);
  await wait(2500);
  const T = await page.evaluate((t) => {
    const g = window.genesis, r = g.r, c = r.camera.position, A = r.life.where.get(t.a), Bp = r.life.where.get(t.b);
    const mid = A && Bp ? [(A[0] + Bp[0]) / 2, (A[2] + Bp[2]) / 2] : null, ear = g.aloud.space?.listener();
    return { a: window.__onScreen(t.a), b: window.__onScreen(t.b), d: mid ? Math.hypot(mid[0] - c.x, mid[1] - c.z) * 36 : -1, apart: A && Bp ? Math.hypot(A[0] - Bp[0], A[2] - Bp[2]) * 36 : -1, over: (c.y - r.surfaceAt(c.x, c.z)) * 36, ear: ear ? Math.hypot(ear.pos[0] - c.x * 36, ear.pos[1] - c.y * 36, ear.pos[2] - c.z * 36) : -1, key: g.watching?.key, marks: r.drawOverlay };
  }, open);
  check(T.key === `c${open.conv}`, 'watching that talk');
  if (T.d < 0) console.log('   ', JSON.stringify(await page.evaluate((t) => { const g = window.genesis, r = g.r, L = r.life; return { W: g.watching, shot: r.shot, gliding: r.gliding, a: [L.where.get(t.a), L.posed.get(t.a)], b: [L.where.get(t.b), L.posed.get(t.b)], where: L.where.size, posed: L.posed.size, cam: r.cam, show: r.showCitizens, tn: r.talksNow() }; }, open)));
  check(inView(T.a) && inView(T.b), `both of them in the picture, head to feet (${T.apart.toFixed(1)} m apart)`);
  check(T.d >= 4.4 && T.d < 8, `from a few steps away (${T.d.toFixed(1)} m), at a person's height (${T.over.toFixed(2)} m)`);
  check(T.ear >= 0 && T.ear < 0.05, 'heard from where the camera stands');
  check(!T.marks, 'the map\'s marks put away');
  await page.screenshot({ path: `${out}/o5-talk.png` });
  await page.keyboard.press('Escape'); await wait(1500);
  check(await page.evaluate(() => !window.genesis.watching && !window.genesis.r.shot && window.genesis.r.drawOverlay), 'Esc: leaves the talk, the marks back');

  // ── 5. from the whole world, X glides down to a talk and watches it ─────────────────────────────────────────────
  const still = await page.evaluate((t) => window.genesis.r.talksNow().some((x) => x.key === `c${t.conv}`), open);
  if (still) {
    await page.evaluate(() => { const r = window.genesis.r; r.stopCamera(); r.fit(); });
    await wait(1500);
    await page.keyboard.press('x');
    const glided = await until(() => window.genesis.r.gliding, 3000);
    const watched = await until(() => window.genesis.r.shot && window.genesis.watching, 15000);
    check(glided && watched, 'from the whole world X glides down to the talk and watches it');
    await wait(2000);
    await page.screenshot({ path: `${out}/o6-from-afar.png` });
    await page.keyboard.press('Escape');
  } else console.log('   (the talk was over before the watch from afar could be tried)');

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  console.log(`FAIL ${e.stack ?? e}`); fails.push(String(e));
} finally {
  await browser.close();
  fake.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
}
console.log(fails.length ? `${fails.length} FAILED` : 'all passed');
process.exit(fails.length ? 1 : 0);
