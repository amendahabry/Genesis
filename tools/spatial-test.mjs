// The Embodied World, Phase 4, in the real app: talks that happen in the 3D town. With a stand-in model (lines
// quickly) and the local voice server, at the live pace, the camera close over the thinking town: someone goes to
// someone and they talk; this checks that the one who opens it walked over, that the two stand at a talking distance
// facing each other and are drawn as themselves, that the one speaking is the one gesturing, that the one about to
// answer shows how they take it, that a voice is placed at its speaker and muffled with distance, that talks out of
// earshot are not heard, and that only one voice is heard at a time though several talks go on. Pictures of a talk.
//   npm run build && node tools/spatial-test.mjs [outdir] [seed]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';

const out = process.argv[2] ?? 'test-output/spatial', seed = process.argv[3] ?? '42';
mkdirSync(out, { recursive: true });
const PORT = 4194, VPORT = 8143, PY = 'D:/ai-tools/genesis-voice/.venv/Scripts/python.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };

// a stand-in model, as in lives-test: answers in the shape asked, a little slowly so talks can be watched
const Wd = ['otter', 'ladder', 'smoke', 'basket', 'echo', 'shadow', 'pebble', 'feather', 'kettle', 'thistle', 'candle', 'hollow'];
let n = 0;
const fake = createServer((q, r) => {
  r.setHeader('access-control-allow-origin', '*'); r.setHeader('access-control-allow-headers', '*');
  if (q.method === 'OPTIONS') { r.end(); return; }
  r.setHeader('content-type', 'application/json');
  if (q.url.endsWith('/models')) { r.end(JSON.stringify({ data: [{ id: 'stand-in' }] })); return; }
  let body = ''; q.on('data', (d) => (body += d)).on('end', () => {
    const P = JSON.parse(body).response_format.json_schema.schema.properties, k = ++n, x = Wd[k % 12], y = Wd[(k * 5 + ((k / 12) | 0)) % 12], a = {};
    for (const f in P) a[f] = f === 'from' ? [1] : f === 'question' ? `Why does the ${x} never stand beside the ${y}?` : f === 'idea' ? `The ${x} belongs with the ${y}.` : f === 'subject' ? `${x} and ${y}` : f === 'warmth' ? 1 : f === 'leave' ? k % 13 === 0 : f === 'go_to' ? P[f].enum.at(-1) : P[f].enum ? P[f].enum[k % P[f].enum.length] : `I keep turning over the ${x} and the ${y}.`;
    setTimeout(() => r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(a) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } })), 1500);
  });
}).listen(0, '127.0.0.1');
await new Promise((r) => fake.once('listening', r));
const llm = `http://127.0.0.1:${fake.address().port}/v1`;

const data = `${out}/voice-data`;
rmSync(data, { recursive: true, force: true });
const voice = spawn(PY, ['-X', 'utf8', 'tools/voice/server.py', '--port', String(VPORT), '--data', data, '--quiet'], { stdio: ['ignore', 'pipe', 'pipe'] });
let vlog = ''; voice.stdout.on('data', (d) => { vlog += d; }); voice.stderr.on('data', (d) => { vlog += d; });
for (let k = 0; k < 240; k++) { try { const r = await fetch(`http://127.0.0.1:${VPORT}/health`); if (r.ok) break; } catch { /* loading */ } await wait(500); }
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 900_000, args: ['--window-size=1600,900', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((u, v) => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: true, llmUrl: u, liveDay: 480, speak: true, localVoices: true, voiceUrl: v, subtitles: true })), llm, `http://127.0.0.1:${VPORT}`);
  await page.setViewport({ width: 1600, height: 900 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const until = async (f, ms, ...args) => { try { await page.waitForFunction(f, { timeout: ms, polling: 200 }, ...args); return true; } catch { return false; } };
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="lives"]'); await page.click('[data-preset="lives"]');
  await page.$eval('#nw-seed', (e, s) => { e.value = s; }, seed);
  await page.click('#nw-go');
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 100 });
  check(await page.evaluate(() => window.genesis.r.engine === 'webgl'), 'the 3D renderer is in use');
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120; i++) g.w.step(); const s = g.w.sById.get(g.w.ext.mind.set); g.focusOn(s.x, s.y, 700, true); });
  await page.click('#sp-live'); await wait(8000);
  check(await page.evaluate(() => window.genesis.aloud.space?.listener() !== undefined), 'the observer is in the town: the camera is the listener');

  // a talk under way, with both in the town and posed as talking
  const status = () => page.evaluate(() => { const g = window.genesis, A = g.aloud, M = g.w.ext.mind, L = g.r.life; return `h ${g.hour?.toFixed(2)} t ${g.w.tick} live ${M.convs.filter((v) => v.live).map((v) => `#${v.id}:${v.lines.length}${L.posed.get(v.a)?.act ?? '-'}/${L.posed.get(v.b)?.act ?? '-'}`).join(' ')} convs ${M.convs.length} posed ${L.posed.size} log ${A.log.length} ${JSON.stringify({ ...A.stats, waitMs: undefined })} pend ${g.cog?.pending?.size}`; });
  let found = false;
  for (let k = 0; k < 30 && !found; k++) {
    found = await until(() => {
      const g = window.genesis, L = g.r.life, M = g.w.ext.mind;
      return M.convs.some((v) => v.live && v.lines.length >= 1 && L.posed.get(v.a)?.act === 'talk' && L.posed.get(v.b)?.act === 'talk');
    }, 10000);
    if (!found) console.log('   ', await status());
  }
  check(found, 'someone goes to someone, and the two are posed talking in the 3D town');
  if (!found) throw new Error('no talk to look at');
  const talk = await page.evaluate(() => {
    const g = window.genesis, L = g.r.life, M = g.w.ext.mind, v = M.convs.filter((x) => x.live && L.posed.get(x.a)?.act === 'talk' && L.posed.get(x.b)?.act === 'talk').at(-1);
    const talksAtList = () => JSON.stringify(M.convs.filter((x) => x.live).map((x) => ({ id: x.id, a: x.a, b: x.b, h: x.lines[0]?.h, more: x.more })));
    const A = L.posed.get(v.a), B = L.posed.get(v.b), m = 36;
    const dist = Math.hypot(A.x - B.x, A.z - B.z) * m;
    // facing: each one's forward, (cos a, -sin a) in x and z, points at the other
    const toward = (P, Q) => { const fx = Math.cos(P.face), fz = -Math.sin(P.face), dx = Q.x - P.x, dz = Q.z - P.z, d = Math.hypot(dx, dz) || 1; return (fx * dx + fz * dz) / d; };
    // the one who opened it walked over: a walk leg of theirs today ending where the talk is
    const day = g.r.presence3d.day, legs = day?.who.get(v.a)?.legs ?? [], i = legs.findIndex((x) => x.k === 'stay' && x.ref === v.id);
    const walked = i > 0 && legs[i - 1].k === 'walk' && legs[i - 1].cause === 'talk';
    const before = i > 0 ? legs[i - 1] : undefined, here = legs[i]?.at; // or they were together already
    const already = !!before && before.k === 'stay' && !!here && Math.hypot(before.at.x - here.x, before.at.y - here.y) < 0.4;
    const show = legs.map((g) => `${g.h0.toFixed(2)}-${g.h1.toFixed(2)} ${g.k} ${g.cause} ${g.k === 'walk' ? g.to.key : g.at.key + ' ' + (g.ref ?? '')}`).join(' | ');
    return { show, to: talksAtList(), id: v.id, a: v.a, b: v.b, dist, faceA: toward(A, B), faceB: toward(B, A), walked, already, x: (A.x + B.x) / 2, z: (A.z + B.z) / 2, lines: v.lines.length };
  });
  console.log(`   talk #${talk.id}: ${talk.dist.toFixed(2)} m apart, facing ${talk.faceA.toFixed(2)} / ${talk.faceB.toFixed(2)}`);
  if (!talk.walked && !talk.already) console.log(`   opener's legs: ${talk.show}\n   talks: ${talk.to}`);
  check(talk.walked || talk.already, `the one who opened the talk ${talk.walked ? 'walked over to the other' : 'was beside the other already'}`);
  check(talk.dist >= 0.6 && talk.dist <= 2.5, `they stand at a talking distance (${talk.dist.toFixed(2)} m)`);
  check(talk.faceA > 0.9 && talk.faceB > 0.9, 'and face each other');
  // close over the talk: both drawn as themselves
  await page.evaluate((t) => { const g = window.genesis; g.follow = false; g.r.stopCamera?.(); g.r.cam.x = t.x; g.r.cam.y = t.z; g.r.cam.zoom = 1500; g.r.clampCam(); }, talk);
  await wait(2500);
  const near = await page.evaluate((t) => { const L = window.genesis.r.life; return { a: L.near.has(t.a), b: L.near.has(t.b), n: L.counts.near }; }, talk);
  check(near.a && near.b, `both are drawn as themselves close up (${near.n} figures)`);
  await page.screenshot({ path: `${out}/talk-close.png` });

  // voices. Talks are opened here as the app opens one when someone comes to speak with the player (the stand-in
  // model opens few on its own): two thinking people out of doors, the first goes to the second. The observer stands
  // over the one spoken to, as one would to listen.
  const openIn = (F, pick) => {
    const g = window.genesis, L = g.r.life, M = g.w.ext.mind, busy = new Set(M.convs.filter((v) => v.live).flatMap((v) => [v.a, v.b, ...(v.more ?? [])]));
    const free = M.minds.filter((m) => m.awake && g.w.cById.has(m.id) && !busy.has(m.id) && !g.cog.pending.has(m.id)).map((m) => ({ id: m.id, P: L.posed.get(m.id) })).filter((x) => x.P && !x.P.inside && x.P.act !== 'sleep');
    const far = (x) => !F || Math.hypot(x.P.x - F.x, x.P.z - F.z) * 36 > 50; // beyond earshot of the first
    // the one spoken to; the opener from near them (a short walk), so the talk is soon under way where it is
    const b = free.find(far), near = (x) => Math.hypot(x.P.x - b.P.x, x.P.z - b.P.z) * 36;
    const a = b && free.filter((x) => x.id !== b.id && M.minds.find((m) => m.id === x.id).ep.length && (!F || Math.hypot(x.P.x - F.x, x.P.z - F.z) * 36 > 50)).sort((x, y) => near(x) - near(y))[0];
    if (!a || !b) return { why: `${free.length} free out of doors, ${free.filter(far).length} far enough` };
    const ep = M.minds.find((m) => m.id === a.id).ep.at(-1);
    const r = g.cog.put({ k: 'open', a: a.id, b: b.id, why: 'They had something to ask', subj: 'the weather', refs: ep ? [`e${ep.id}`] : [], h: g.cog.hour() }, 'open', a.id);
    const v = M.convs.filter((x) => x.live && x.a === a.id && x.b === b.id).at(-1);
    return v ? { conv: v.id, a: a.id, b: b.id, x: b.P.x, z: b.P.z } : { why: JSON.stringify(r) };
  };
  await page.evaluate(`window.__openIn = ${openIn.toString()}; window.__open2 = () => { const n = window.__openIn(null); if (!n.conv) return [n, null]; return [n, window.__openIn(n)]; };`);
  const openTalk = (F) => page.evaluate((f) => window.__openIn(f), F ?? null);
  const over = (t, dx = 0, dz = 0) => { if (!Number.isFinite(t?.x) || !Number.isFinite(t?.z)) throw new Error(`no place to stand over: ${JSON.stringify(t)}`); return page.evaluate((T, ddx, ddz) => { const g = window.genesis; g.follow = false; g.r.cam.x = T.x + ddx; g.r.cam.y = T.z + ddz; g.r.cam.zoom = 1500; g.r.clampCam(); }, t, dx, dz); };
  const ended = await until(() => !window.genesis.w.ext.mind.convs.some((v) => v.live), 120000);
  if (!ended) console.log('    a talk still under way; opening another beside it');
  await page.evaluate(() => { window.genesis.cog.talksAtOnce = 2; });
  let T1 = null;
  for (let k = 0; k < 20 && !T1?.conv; k++) { T1 = await openTalk(); if (!T1?.conv) { console.log('   ', JSON.stringify(T1), await status()); await wait(5000); } }
  check(!!T1?.conv, 'a talk can be opened between two out of doors');
  if (!T1?.conv) throw new Error('no talk opened');
  await over(T1);
  const n0 = await page.evaluate(() => window.genesis.aloud.log.length);
  const heard = await until((n) => window.genesis.aloud.log.length >= n + 2, 180000, n0);
  if (!heard) console.log('   ', await status(), '\n    skipped:', await page.evaluate((t) => { const g = window.genesis, A = g.aloud, L = A.space.listener(); return JSON.stringify({ skipped: A.skipped, ear: L?.pos.map(Math.round), a: A.space.where(t.a)?.map(Math.round), b: A.space.where(t.b)?.map(Math.round), conv: g.w.ext.mind.convs.find((v) => v.id === t.conv)?.lines.map((l) => [l.who, l.h?.toFixed(2)]), T: t }); }, T1));
  check(heard, 'its lines are heard, standing beside it');
  await until((t) => { const L = window.genesis.r.life; return L.posed.get(t.a)?.act === 'talk' && L.posed.get(t.b)?.act === 'talk'; }, 30000, T1);
  const T1now = await page.evaluate((t) => { const L = window.genesis.r.life, A = L.posed.get(t.a), B = L.posed.get(t.b); return { a: A?.act, b: B?.act, d: A && B ? Math.hypot(A.x - B.x, A.z - B.z) * 36 : -1 }; }, T1);
  check(T1now.a === 'talk' && T1now.b === 'talk' && T1now.d < 2.5, `the one who opened it came over: both talking, ${T1now.d.toFixed(2)} m apart`);
  // while a line plays: the voice sits where its speaker stands, and the speaker is the one gesturing; nearer is clearer
  const during = await until(() => { const A = window.genesis.aloud; return A.speaker !== undefined && !!A.node; }, 120000);
  check(during, 'a line is playing, placed in space');
  if (during) {
    const p = await page.evaluate(async () => {
      const g = window.genesis, A = g.aloud, who = A.speaker, n = A.node, w = A.space.where(who), part = g.r.life.talkPart(who);
      const near = { d: A.distance(who), f: n.low.frequency.value };
      // step back about 25 m and listen again (the filter settles in a few tenths of a second)
      g.r.cam.x += 25 / 36 / Math.SQRT2; g.r.cam.y += 25 / 36 / Math.SQRT2;
      await new Promise((r) => setTimeout(r, 700));
      const back = A.node === n ? { d: A.distance(who), f: n.low.frequency.value } : null;
      g.r.cam.x -= 25 / 36 / Math.SQRT2; g.r.cam.y -= 25 / 36 / Math.SQRT2;
      return { dx: n.pan.positionX.value - w[0], dz: n.pan.positionZ.value - w[2], speaking: part?.speaking, near, back };
    });
    check(Math.abs(p.dx) < 1 && Math.abs(p.dz) < 1, `the voice is where its speaker stands (off by ${p.dx.toFixed(2)}, ${p.dz.toFixed(2)} m)`);
    check(p.speaking === true, 'the one heard is the one drawn speaking');
    console.log(`   from ${p.near.d.toFixed(1)} m: clear to ${Math.round(p.near.f)} Hz` + (p.back ? `; from ${p.back.d.toFixed(1)} m: ${Math.round(p.back.f)} Hz` : ' (the line ended before stepping back)'));
    if (p.back) check(p.back.d > p.near.d + 10 && p.back.f < p.near.f, 'stepping back, the voice is further and less clear');
  }
  const reacted = await until(() => !!window.genesis.aloud.reacting, 120000);
  check(reacted, 'before a reply, the one answering shows how they take it (nod, shake or a hand to the chin)');
  if (reacted) console.log('   ', await page.evaluate(() => JSON.stringify(window.genesis.aloud.reacting)));
  await page.screenshot({ path: `${out}/talk-heard.png` });

  // two talks at once, apart: both drawn where they are, one voice at a time, the near one heard
  // (opened together, one after the other, so that both are under way at once)
  await until(() => !window.genesis.w.ext.mind.convs.some((v) => v.live), 120000);
  await page.evaluate(() => { window.genesis.cog.talksAtOnce = 3; });
  let N = null, T2 = null;
  for (let k = 0; k < 12 && !T2?.conv; k++) {
    // both in one go: a pair for the far talk must be found before the near one is opened
    [N, T2] = await page.evaluate(() => { const r = window.__open2?.(); return r ?? [null, null]; });
    if (!T2?.conv) { console.log('   ', JSON.stringify(N), JSON.stringify(T2)); await wait(5000); }
  }
  console.log(`   two talks: ${T2?.conv ? `#${N.conv} and #${T2.conv}, ${(Math.hypot(T2.x - N.x, T2.z - N.z) * 36).toFixed(0)} m apart` : JSON.stringify(T2)}`);
  if (T2?.conv) {
    await over(N);
    const both = await until((a, b) => { const g = window.genesis, L = g.r.life, M = g.w.ext.mind; return [a, b].every((t) => M.convs.find((v) => v.id === t.conv)?.live && L.posed.get(t.a)?.act === 'talk' && L.posed.get(t.b)?.act === 'talk'); }, 90000, N, T2);
    check(both, 'two talks go on at once, each where it is');
    if (both) await page.screenshot({ path: `${out}/two-talks-near.png` });
    const k0 = await page.evaluate(() => window.genesis.aloud.log.length);
    await wait(40000);
    const r = await page.evaluate((k, a, b) => {
      const A = window.genesis.aloud, L = A.log.slice(k), M = window.genesis.w.ext.mind;
      const of = (t) => { const v = M.convs.find((x) => x.id === t.conv); return L.filter((x) => v && [v.a, v.b, ...(v.more ?? [])].includes(x.who)).length; };
      const overlap = A.log.slice(1).some((x, i) => x.at < A.log[i].at + A.log[i].dur - 30);
      return { near: of(a), far: of(b), overlap, lines: M.convs.find((x) => x.id === b.conv)?.lines.length };
    }, k0, N, T2);
    console.log(`   in 40 s over the near one: ${r.near} lines heard from it, ${r.far} from the far one (which said ${r.lines} in all)`);
    check(r.near > 0, 'the near talk is heard');
    check(r.far === 0, 'the far talk is not heard over the near one');
    check(!r.overlap, 'only one voice at a time, all along');
  }
  check(await page.evaluate((E) => window.genesis.aloud.log.every((x) => x.m === undefined || x.m <= E + 5), 40), 'every line heard in the town was within earshot');

  // away from the town: talks are no longer heard
  const s0 = await page.evaluate(() => window.genesis.aloud.stats.far);
  if (!(await page.evaluate(() => window.genesis.w.ext.mind.convs.some((v) => v.live)))) { const t = await openTalk(); if (t?.conv) T1 = t; }
  await over(T1, 6, 6);
  const farOk = await until((s) => window.genesis.aloud.stats.far > s, 180000, s0);
  check(farOk, 'from far off (six tiles away) the talk is not heard');
  await page.evaluate((t) => { const g = window.genesis; g.r.cam.x = t.x; g.r.cam.y = t.z; g.r.cam.zoom = 1600; g.r.clampCam(); }, T1);
  await wait(2000);
  await page.screenshot({ path: `${out}/talk-closer.png` });
  const fps = await page.evaluate(() => new Promise((r) => { let k = 0; const t0 = performance.now(); const f = () => { k++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else r((k * 1000) / (performance.now() - t0)); }; requestAnimationFrame(f); }));
  console.log(`   frame rate close over the talk: ${fps.toFixed(1)} fps`);
  const bad = await page.evaluate(() => ({ n: window.genesis.aloud.stats.unplaced, bad: window.genesis.aloud.bad }));
  if (bad.n) console.log(`   positions that were not numbers: ${bad.n}, the last: ${JSON.stringify(bad.bad)}`);
  check(bad.n === 0, 'every listener and voice position was a number');
} finally {
  await browser.close(); fake.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
  voice.kill();
}
if (errors.length) { console.log(errors.join('\n')); fails.push('page errors'); }
if (/Traceback/.test(vlog)) { console.log(vlog.slice(-1500)); fails.push('voice server error'); }
console.log(fails.length ? `${fails.length} FAILED` : 'all passed');
process.exit(fails.length ? 1 : 0);
