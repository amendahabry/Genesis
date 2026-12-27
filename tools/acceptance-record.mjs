// The Embodied World, Phase 12: an ordinary day of a town, recorded in the real app. One world (A Town Alive), nobody
// played, nothing staged: the town lives by its rules, no language model, until a day comes that holds a talk, a meal
// out of doors and someone at what draws them; that day is then seen from waking to night, each moment checked against
// what presence says is happening before its picture is taken. Then a traveller speaks with someone in the street; the
// world is saved and loaded; and with a stand-in for the model on, two go to talk of their own accord. The speech made
// on the way is kept with its words, for tools/voice/check.py; the voice server is then stopped and the talk goes on.
//   npx vite build && node tools/acceptance-record.mjs [outdir] [seed] [parts: day,life,meet,save,model; all of them if not said]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const out = process.argv[2] ?? 'test-output/acceptance', seed = process.argv[3] ?? '42';
const parts = (process.argv[4] ?? 'day,life,meet,save,model').split(','), want = (p) => parts.includes(p);
mkdirSync(`${out}/speech`, { recursive: true });
const PORT = 4204, VPORT = 8145, PY = 'D:/ai-tools/genesis-voice/.venv/Scripts/python.exe', W = 1280, H = 720;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [], shots = [], speech = [], report = {};
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); return ok; };
const accOf = (h) => (h >= 5 && h < 22.5 ? ((h - 5) / 17.5) * 0.9 : 0.9 + (((h < 5 ? h + 24 : h) - 22.5) / 6.5) * 0.1);
const hm = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

// the stand-in for a model: answers in the shape asked, words of no meaning
const words = ['otter', 'ladder', 'smoke', 'basket', 'echo', 'shadow', 'pebble', 'feather', 'kettle', 'thistle', 'candle', 'hollow'];
let n = 0;
const fake = createServer((q, r) => {
  r.setHeader('access-control-allow-origin', '*'); r.setHeader('access-control-allow-headers', '*');
  if (q.method === 'OPTIONS') { r.end(); return; }
  r.setHeader('content-type', 'application/json');
  if (!q.url.endsWith('/chat/completions')) { r.end(JSON.stringify({ data: [{ id: 'stand-in' }] })); return; }
  let body = ''; q.on('data', (d) => (body += d)).on('end', () => {
    const P = JSON.parse(body).response_format.json_schema.schema.properties, k = ++n, x = words[k % 12], y = words[(k * 5 + ((k / 12) | 0)) % 12], a = {};
    for (const f in P) a[f] = f === 'from' ? [1] : f === 'question' ? `Why does the ${x} never stand beside the ${y}?` : f === 'idea' ? `The ${x} belongs with the ${y}.` : f === 'subject' ? `${x} and ${y}` : f === 'warmth' ? 1 : f === 'leave' ? k % 13 === 0 : f === 'go_to' ? P[f].enum.at(-1) : P[f].enum ? P[f].enum[k % P[f].enum.length] : `I keep turning over the ${x} and the ${y}.`;
    setTimeout(() => r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(a) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } })), 1500);
  });
}).listen(0, '127.0.0.1');
await new Promise((r) => fake.once('listening', r));
rmSync(`${out}/voice-data`, { recursive: true, force: true });
const voice = spawn(PY, ['-X', 'utf8', 'tools/voice/server.py', '--port', String(VPORT), '--data', `${out}/voice-data`, '--quiet'], { stdio: 'ignore' });
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { if ((await fetch(`http://localhost:${PORT}/`)).ok) break; } catch { /* not up yet */ } await wait(250); }
for (let k = 0; k < 180; k++) { try { if ((await fetch(`http://127.0.0.1:${VPORT}/health`)).ok) break; } catch { /* loading */ } await wait(500); }
await fetch(`http://127.0.0.1:${VPORT}/speak`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Good morning.', blend: [['af_heart', 1]], accent: 'a', speed: 1, pitch: 0, names: [] }) }).then((r) => r.arrayBuffer()).catch(() => {}); // the first line of all is slow to come
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 300_000, args: [`--window-size=${W},${H}`, '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((u, v) => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: false, llmUrl: u, liveDay: 480, music: false, speak: true, localVoices: true, voiceUrl: v, subtitles: true })), `http://127.0.0.1:${fake.address().port}/v1`, `http://127.0.0.1:${VPORT}`);
  await page.setViewport({ width: W, height: H });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (/Shader Error|not compiled|program not valid/i.test(m.text())) errors.push(`shader: ${m.text().slice(0, 300)}`); }); // three only logs it, and what it was to draw is not drawn
  page.on('response', async (r) => {
    if (!r.url().endsWith('/speak') || r.request().method() !== 'POST' || !r.ok()) return;
    try { const q = JSON.parse(r.request().postData()), b = await r.buffer(), f = `speech/${String(speech.length).padStart(2, '0')}.wav`; speech.push({ file: f, text: q.text, names: q.names, voice: q.blend }); writeFileSync(`${out}/${f}`, b); } catch { /* the page went on */ }
  });
  const until = async (f, ms, ...a) => { try { await page.waitForFunction(f, { timeout: ms, polling: 100 }, ...a); return true; } catch { return false; } };
  const hold = (on) => page.evaluate((on) => { clearInterval(window.__t); if (on) { const a = window.genesis.acc; window.__t = setInterval(() => { window.genesis.acc = a; }, 15); } }, on); // the clock held, for a picture or a line heard out
  const press = (s) => page.evaluate((s) => document.querySelector(s).click(), s); // the bar is drawn anew as the mode changes
  const setHour = async (h, ms = 900) => { await page.evaluate((a) => { window.genesis.acc = a; }, accOf(h)); await wait(ms); };
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="town"]'); await page.click('[data-preset="town"]');
  await page.$eval('#nw-seed', (e, s) => { e.value = s; }, seed);
  await page.click('#nw-go');
  await page.waitForFunction(() => window.genesis?.w?.tick >= 360 && document.getElementById('title-screen').classList.contains('gone'), { timeout: 180000, polling: 200 });
  await page.evaluate(() => { const g = window.genesis; g.select({ kind: 'settlement', id: g.w.ext.mind.set }); });
  await press('#sp-live'); await press('#views [data-view="settlement"]');
  await until(() => !window.genesis.r.gliding && window.genesis.view === 'settlement', 20000);
  // a camera for the recording: beside or before those named, from a side with nothing in the way (setShot is the game's own)
  await page.evaluate(() => {
    window.__rig = () => {
      const g = window.genesis, r = g.r, was = r.setShot.bind(r), M = 36;
      r.setShot = (s, k, d) => { const c = window.__cam; if (!c || g.meeting) return was(s, k, d); const p = mid(c.ids) ?? c.last; if (!p) return was(null, ''); c.last = p; r.cam.x = p.x; r.cam.y = p.y; r.cam.zoom = 7000; r.flyTarget = null; r.zoomTarget = null; return was({ x: p.x + Math.cos(c.a) * c.d / M, y: p.y + Math.sin(c.a) * c.d / M, h: c.h, tx: p.x, ty: p.y, th: c.th }, `rec:${c.key}`, 0.01); };
      const mid = (ids) => { const P = ids.map((i) => r.life.where.get(i)).filter(Boolean); return P.length ? { x: P.reduce((a, p) => a + p[0], 0) / P.length, y: P.reduce((a, p) => a + p[2], 0) / P.length } : null; };
      window.__film = (ids, o = {}) => {
        g.follow = false; g.watching = null; r.stopCamera();
        const m = mid(ids); if (!m) return false;
        const P = ids.map((i) => r.life.where.get(i)).filter(Boolean), spread = Math.max(0, ...P.map((p) => Math.hypot(p[0] - m.x, p[2] - m.y))) * M;
        const d = o.d ?? Math.max(4.2, spread * 2.6 + 3), f = r.life.posed.get(ids[0])?.face ?? 0;
        // two who face each other are seen from the side; one alone from before them
        const a0 = P.length === 2 ? Math.atan2(P[1][2] - P[0][2], P[1][0] - P[0][0]) + Math.PI / 2 : Math.atan2(-Math.sin(f), Math.cos(f)) + 0.5;
        const clear = (a) => { let n = 0; for (let q = 1.2; q <= d + 0.6; q += 0.4) if (r.village?.blocked(m.x + Math.cos(a) * q / M, m.y + Math.sin(a) * q / M)) n++; return n; };
        const A = [0, Math.PI * (P.length === 2 ? 1 : 0.12), -0.4, 0.4, 0.8, -0.8, 1.2, -1.3, 1.8, -1.9, 2.6].map((x) => a0 + x), a = A.reduce((b, x) => (clear(x) < clear(b) ? x : b));
        window.__cam = { ids, a, d, h: o.h ?? 1.75, th: o.th ?? 0.85, key: `${ids.join('-')}:${Math.random()}` };
        return true;
      };
    };
    window.__rig();
    // the interface away, but not the subtitles
    window.__bare = (on) => { document.body.classList.toggle('ui-none', on); window.genesis.r.drawOverlay = !on; window.genesis.r.resize(); };
  });
  await page.evaluate(() => { const g = window.genesis; for (let i = 0; i < 3 && !document.body.classList.contains('ui-none'); i++) g.cycleHud(); });
  const pose = (id) => page.evaluate((i) => { const p = window.genesis.r.posesNow.get(i); return p && { act: p.act, doing: p.doing, place: p.place, inside: !!p.inside, form: p.form, cause: p.cause }; }, id);
  const name = (id) => page.evaluate((i) => window.genesis.w.cById.get(i)?.name ?? '?', id);
  const snap = async (file, text) => {
    const h = await page.evaluate(() => window.genesis.hour);
    await page.screenshot({ path: `${out}/${file}.png` });
    shots.push({ file, hour: h, text }); console.log(`     ${hm(h)}  ${text}`);
  };
  const film = (ids, o) => page.evaluate((i, o) => window.__film(i, o), ids, o);

  // ── a day that holds enough to see (days passed over are lived, not skipped) ──
  let day = null;
  for (let d = 0; want('day') && d < 90 && !day; d++) {
    const c = await page.evaluate(() => {
      const g = window.genesis, M = g.w.ext.mind, t = g.talksToday().filter((x) => x.ids.length === 2 && x.hs.length >= 2 && x.hs[0] > 9 && x.hs[0] < 20).sort((a, b) => b.hs.length - a.hs.length)[0];
      const meals = (M.gatherings ?? []).filter((x) => x.t === g.w.tick && x.who.length >= 2).map((x) => ({ id: x.id, k: x.k, who: x.who })), bents = [];
      for (const m of M.minds) { const L = m.life?.day.t === g.w.tick ? m.life.day.slots : []; L.forEach((s, i) => { if (s.k === 'pursue' && s.bent && s.h >= 8 && s.h < 20) bents.push({ id: m.id, h: s.h, end: L[i + 1]?.h ?? s.h + 1, txt: s.txt, bent: s.bent }); }); }
      return t && meals.length && bents.length ? { talk: t, meals, bents } : null;
    });
    if (c) {
      let meal = null, bent = null;
      const HOURS = { assembly: 17.7, funeral: 10.7, wedding: 15.7, meal: 18.95 };
      for (const m of c.meals.sort((a, b) => b.who.length - a.who.length)) { if (!HOURS[m.k]) continue; await setHour(HOURS[m.k], 500); const p = await pose(m.who[0]); if (p?.form && !p.inside) { meal = { ...m, h: HOURS[m.k] }; break; } }
      if (meal) for (const b of c.bents.slice(0, 8)) { const h = Math.min(b.end - 0.1, b.h + 0.6); await setHour(h, 500); const p = await pose(b.id); if (p && !p.inside && p.act !== 'walk' && p.doing === b.txt) { bent = { ...b, at: h, p }; break; } }
      if (meal && bent) { day = { ...c, meal, bent }; break; }
    }
    await page.evaluate(() => window.genesis.w.step());
  }
  if (want('day') && !check(!!day, 'a day with a talk, a gathering out of doors and someone at what draws them')) throw new Error('no such day in 90');
  report.day = await page.evaluate(() => ({ tick: window.genesis.w.tick, date: window.genesis.w.dateStr(), town: window.genesis.w.sById.get(window.genesis.w.ext.mind.set).name }));
  console.log(`     ${report.day.town}, ${report.day.date} (day ${report.day.tick})`);
  const tick0 = report.day.tick;

  if (want('day')) {
  // ── 1. waking ──
  const people = () => page.evaluate(() => [...window.genesis.r.posesNow.values()].map((p) => ({ id: p.id, act: p.act, inside: !!p.inside })));
  await setHour(5.05); const abed = await people();
  // the minute most of them are on their way out of their doors; the one in the middle of those is filmed, wide
  const out1 = await page.evaluate(() => { const L = []; for (const it of window.genesis.r.presence3d.day.who.values()) { const g = !it.partial && it.legs.find((l) => l.k === 'walk' && l.h0 > 5); if (g && g.from.inside) L.push({ id: it.id, h: g.h0, dur: g.h1 - g.h0, to: g.to.name, cause: g.cause }); } return L.sort((a, b) => a.h - b.h); });
  const early = abed.filter((p) => p.act === 'sleep').length, first = out1[0];
  check(first && early > abed.length * 0.7, `asleep before dawn: ${early} of ${abed.length}; the first out of the door at ${hm(first?.h ?? 0)}, ${out1.length} in the day`);
  const at = (h) => out1.filter((x) => h > x.h + 0.01 && h < x.h + x.dur * 0.6), best = out1.map((x) => x.h + 0.02).reduce((b, h) => (at(h).length > at(b).length ? h : b), first.h + 0.02), going = at(best);
  await setHour(best - 0.06, 1200); await film([going[0].id], { d: 12, h: 3 }); await until((h) => window.genesis.hour >= h, 5000, best); await hold(true); await wait(500);
  await snap('1a-waking', `the morning: ${going.length} just out of their doors; ${await name(going[0].id)}, ${(await pose(going[0].id))?.doing}`); await hold(false);

  // ── 2. on the way, and at work ──
  const walker = out1.filter((x) => x.cause === 'work' && x.id !== going[0].id).sort((a, b) => b.dur - a.dur)[0];
  if (check(!!walker, `someone walks to their work (${walker?.to})`)) {
    await setHour(walker.h + walker.dur * 0.4, 500); await film([walker.id], { d: 5 }); await wait(300); await hold(true); await wait(500);
    const p = await pose(walker.id); check(p?.act === 'walk', 'seen walking'); await snap('2a-travelling', `${await name(walker.id)}: ${p?.doing}`); await hold(false);
  }
  await setHour(10.2);
  const work = await page.evaluate(() => [...window.genesis.r.posesNow.values()].filter((p) => p.act === 'work' && !p.inside).map((p) => ({ id: p.id, doing: p.doing })));
  if (check(work.length > 3, `${work.length} at work out of doors at 10:12`)) { await film([work[0].id]); await wait(1800); await snap('2b-working', `${await name(work[0].id)} ${work[0].doing}`); }

  // ── 3. two meet and talk ──
  const T = day.talk, L = await page.evaluate((c) => window.genesis.w.ext.mind.convs.find((v) => v.id === c).lines.map((l) => ({ who: l.who, txt: l.txt })), T.conv);
  await setHour(T.hs[0] - 0.4, 300); await film(T.ids, { d: 5 }); // close by: from afar they would be out of earshot
  const apart = await page.evaluate((ids) => { const w = window.genesis.r.life.where, a = w.get(ids[0]), b = w.get(ids[1]); return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) * 36 : null; }, T.ids);
  const met = await until((ids) => ids.every((i) => { const p = window.genesis.r.posesNow.get(i); return p?.act === 'talk' || p?.talking; }), 40000, T.ids);
  const gap = await page.evaluate((ids) => { const w = window.genesis.r.life.where, a = w.get(ids[0]), b = w.get(ids[1]); return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) * 36 : null; }, T.ids);
  check(met && gap < 3, `the two are together, talking, ${gap?.toFixed(1)} m apart (${apart === null ? 'not both out of doors' : `${apart.toFixed(0)} m`} a little before)`);
  await film(T.ids);
  for (let i = 0; i < L.length; i++) {
    const key = `c${T.conv}`;
    await until((k, i) => window.genesis.dayLines.some((x) => x.key === k && x.i === i), 40000, key, i);
    // the subtitle comes with the voice, some seconds after the line is due; the clock is held so they are heard out
    await hold(true);
    const heard = await until((t) => window.genesis.aloud.log.some((x) => x.txt === t), 20000, L[i].txt);
    if (i < 3) await snap(`3${'abc'[i]}-talk`, `${await name(L[i].who)}: “${L[i].txt}”`);
    if (heard) await until((t) => !window.genesis.aloud.speaker, 12000, L[i].txt);
    await hold(false);
    if (T.hs[i + 1] - T.hs[i] > 0.3 && T.hs[i + 1] - T.hs[i] < 0.7) await setHour(T.hs[i + 1] - 0.1, 0); // the pause between, shortened
  }
  const said = await page.evaluate((c) => window.genesis.dayLines.filter((x) => x.key === `c${c}`).map((x) => x.i), T.conv), aloud = await page.evaluate(() => window.genesis.aloud.log.map((x) => ({ who: x.who, txt: x.txt, m: x.m })));
  check(said.length === L.length && said.every((x, i) => x === i), `its ${L.length} lines said in order`);
  check(L.every((l) => aloud.some((x) => x.txt === l.txt && x.who === l.who)), `each heard in its speaker's own voice (${aloud.filter((x) => L.some((l) => l.txt === x.txt)).map((x) => `${x.m?.toFixed(0)} m`).join(', ')} off)`);
  if (aloud.length < L.length) console.log('    ', JSON.stringify(await page.evaluate(() => ({ stats: window.genesis.aloud.stats, skipped: window.genesis.aloud.skipped, up: window.genesis.aloud.up }))));

  // ── 5. someone at what draws them ──
  await setHour(day.bent.at); await film([day.bent.id]); await wait(1800);
  const bp = await pose(day.bent.id);
  check(bp?.doing === day.bent.txt && !bp.inside, `${await name(day.bent.id)} at what draws them (${day.bent.bent}): ${bp?.doing}, ${bp?.place}`);
  await snap('5-interest', `${await name(day.bent.id)} (${day.bent.bent}): ${bp?.doing}`);

  // ── 4. a gathering ──
  const G = day.meal; await setHour(G.h); await film(G.who, { h: 2.2 }); await wait(1800);
  const there = await page.evaluate((ids) => ids.filter((i) => window.genesis.r.posesNow.get(i)?.form).length, G.who);
  const covered = await page.evaluate((ids) => ids.filter((i) => window.genesis.r.posesNow.has(i)).length, G.who);
  check(there === covered && there >= 2, `a gathering (${G.k}): ${there} of its ${G.who.length} there`);
  await snap('4-gathering', `${G.k}: ${(await Promise.all(G.who.slice(0, 6).map(name))).join(', ')}`);

  // ── 8. evening and night ──
  await setHour(20.6);
  const eve = await page.evaluate(() => [...window.genesis.r.posesNow.values()].filter((p) => !p.inside && p.act !== 'walk').map((p) => ({ id: p.id, act: p.act, doing: p.doing, place: p.place })));
  check(eve.length > 0, `out of doors at 20:36: ${eve.length} (${[...new Set(eve.map((x) => x.act))].join(', ')})`);
  if (eve.length) { const e = eve.find((x) => x.act === 'gaze') ?? eve.find((x) => x.act === 'sit') ?? eve[0]; await film([e.id], { d: 5 }); await wait(1800); await snap('8a-evening', `${await name(e.id)}: ${e.doing}`); }
  await setHour(21.6);
  const square = await page.evaluate(() => { const g = window.genesis, s = g.w.sById.get(g.w.ext.mind.set); window.__cam = null; g.r.stopCamera(); g.r.cam.x = s.x; g.r.cam.y = s.y; g.r.cam.zoom = 1100; return [...g.r.posesNow.values()].filter((p) => p.act === 'sleep').length; });
  await wait(2000); await snap('8b-night', `the town at night: ${square} already asleep`);
  await setHour(23.6, 700); const late = await people();
  check(late.filter((p) => p.act === 'sleep').length > late.length * 0.8, `asleep at 23:36: ${late.filter((p) => p.act === 'sleep').length} of ${late.length}`);
  check(await page.evaluate((t) => window.genesis.w.tick === t, tick0), 'all of it one day');

  }
  if (want('life')) {
  // ── 7. one person's day, followed with the game's own Life view ──
  await setHour(8);
  const life = await page.evaluate(() => { const g = window.genesis, D = g.r.presence3d.day; let b = null; for (const it of D.who.values()) { if (it.partial || g.w.cById.get(it.id)?.prof === 'child') continue; const s = it.legs.filter((l) => l.k === 'stay' && !l.at.inside && l.h1 - l.h0 > 0.2 && l.h0 > 5), k = new Set(s.map((l) => l.act + l.at.name)).size; if (!b || k > b.k) b = { id: it.id, k, stays: s.map((l) => ({ h: (l.h0 + l.h1) / 2, doing: l.doing, at: l.at.name, act: l.act })) }; } return b; });
  await page.evaluate((id) => { window.__cam = null; const g = window.genesis; g.select({ kind: 'citizen', id }); }, life.id);
  await page.evaluate(() => { for (let i = 0; i < 3 && (document.body.classList.contains('ui-none') || document.body.classList.contains('hud-min')); i++) window.genesis.cycleHud(); });
  await press('#views [data-view="life"]');
  check(await until(() => window.genesis.follow && window.genesis.view === 'life', 20000), `${await name(life.id)} followed in the Life view (${life.stays.length} stays out of doors that day)`);
  const step = Math.max(1, life.stays.length / 6), picks = [...new Set([...Array(Math.min(6, life.stays.length)).keys()].map((i) => Math.floor(i * step)))].map((i) => life.stays[i]);
  let as = 0;
  for (const [i, s] of picks.entries()) {
    await setHour(s.h, 2600);
    const p = await pose(life.id), panel = await page.evaluate(() => document.getElementById('obs')?.textContent ?? ''), f = await page.evaluate((id) => window.genesis.follow && window.genesis.sel.id === id, life.id);
    if (f && p?.doing === s.doing && panel.includes(await name(life.id))) as++;
    await snap(`7${'abcdef'[i]}-life`, `${await name(life.id)}: ${p?.doing}`);
  }
  check(as === picks.length, `at ${picks.length} hours of the day, followed, doing what their day says (${as})`);

  }
  if (want('meet')) {
  // ── 6. the player walks up to someone and speaks with them ──
  await page.evaluate(() => { const g = window.genesis; g.follow = false; g.setGameMode('observer'); });
  await press('#views [data-view="settlement"]'); await setHour(9.5, 1500); await until(() => !window.genesis.r.gliding, 15000);
  await page.evaluate(() => { const g = window.genesis, r = g.r, [, p] = [...r.life.where].find(([i]) => { const P = r.posesNow.get(i); return P && !P.inside && P.act !== 'walk' && P.act !== 'sleep' && g.w.ext.mind.minds.some((m) => m.id === i && m.awake); }); r.stopCamera(); r.cam.x = p[0]; r.cam.y = p[2] + 2 / 36; r.cam.zoom = 7000; r.heading = 0; r.headingTo = null; });
  await until(() => window.genesis.nearby !== undefined, 6000); await page.keyboard.press('t');
  if (check(await until(() => !!document.querySelector('.modal.talkbox.meet'), 4000), 'T: speaking with the one in front')) {
    await until(() => !window.genesis.r.gliding, 4000); await wait(1300);
    const id = await page.evaluate(() => window.genesis.meeting.id), log = () => page.evaluate(() => [...document.querySelectorAll('#tk-log .tl')].map((e) => e.textContent.trim()));
    const ask = async (s) => { const k = (await log()).length; await page.click(s); await until((k) => document.querySelectorAll('#tk-log .tl').length > k, 5000, k); return (await log()).slice(k).join(' | '); };
    const a = {}; for (const s of ['name', 'doing', 'family', 'worries']) a[s] = await ask(`[data-say="${s}"]`);
    check(a.name.includes(await name(id)) && Object.values(a).every(Boolean), `they give their name, doing, family and troubles`);
    for (const k in a) console.log(`       ${k}: ${a[k].slice(0, 170)}`);
    report.answers = a;
    await wait(600); await snap('6-meeting', `a traveller speaks with ${await name(id)}`);
    check(await page.evaluate((i) => window.genesis.w.ext.mind.minds.find((m) => m.id === i).ep.filter((e) => e.k === 'talk' && e.who.includes(-2)).length >= 3, id), 'and the meeting is remembered');
    await page.keyboard.press('Escape'); await wait(500);
  }

  }
  if (want('save')) {
  // ── saved and loaded: the same people, the same places ──
  await page.evaluate(() => window.genesis.setSpeed(0)); await setHour(11, 1200);
  const same = await page.evaluate(async () => {
    const g = window.genesis, key = () => JSON.stringify([...g.r.posesNow].sort((a, b) => a[0] - b[0]).map(([i, p]) => [i, p.act, p.doing, p.place, p.x.toFixed(3), p.y.toFixed(3)]));
    const acc = g.acc, h = g.hour, was = new Map([...g.r.posesNow].map(([i, p]) => [i, JSON.stringify([p.act, p.doing, p.place, p.x.toFixed(3), p.y.toFixed(3)])])), a = key(), j = await g.snapshotJson(g.w); g.importJson(j); document.querySelector('#sp-live').click(); g.setSpeed(0); /* the hour is not kept in a save: back to the live pace, at the same hour */ const s = g.w.sById.get(g.w.ext.mind.set); g.r.cam.x = s.x; g.r.cam.y = s.y; g.r.cam.zoom = 2000; g.acc = acc;
    await new Promise((r) => setTimeout(r, 4000)); g.acc = acc; await new Promise((r) => setTimeout(r, 500));
    const k = await g.snapshotJson(g.w), at = [...j].findIndex((c, i) => c !== k[i]);
    const diff = [...g.r.posesNow].map(([i, p]) => [i, was.get(i), JSON.stringify([p.act, p.doing, p.place, p.x.toFixed(3), p.y.toFixed(3)])]).filter((x) => x[1] !== x[2]).slice(0, 3);
    return { save: k === j, poses: key() === a, n: g.r.posesNow.size, h: [h, g.hour], at: k === j ? null : [j.slice(at - 80, at + 60), k.slice(at - 80, at + 60)], diff };
  });
  check(same.save && same.poses && same.n > 10, `saved and loaded: the same save, and all ${same.n} where they were, doing what they did`);
  if (!same.save || !same.poses) console.log('    ', JSON.stringify(same));

  }
  if (want('model')) {
  // ── with the stand-in for a model: they go to one another of their own accord ──
  await page.evaluate(() => { window.__rig(); const g = window.genesis; g.select({ kind: 'settlement', id: g.w.ext.mind.set }); g.applySettings({ ...g.settings, llm: true }); });
  await press('#sp-live'); await press('#views [data-view="settlement"]'); await setHour(8.2);
  let own = null; const t0 = Date.now();
  while (!own && Date.now() - t0 < 150_000) {
    own = await page.evaluate(() => { const g = window.genesis, v = g.w.ext.mind.convs.find((v) => v.live && v.kind === 'own' && v.lines.length >= 2 && [v.a, v.b].every((i) => g.r.posesNow.get(i)?.act === 'talk')); return v ? { id: v.id, ids: [v.a, v.b], why: v.why, n: v.lines.length } : null; });
    if (!own) { await wait(500); if (await page.evaluate(() => window.genesis.hour > 20.5 || window.genesis.hour < 5)) { await page.evaluate(() => window.genesis.w.step()); await setHour(8.2); } }
  }
  if (check(!!own, `with the stand-in, two talk of their own accord (after ${((Date.now() - t0) / 1000).toFixed(0)} s)`)) {
    await until((ids) => !window.genesis.r.gliding && ids.every((i) => window.genesis.r.life.where.has(i)), 15000, own.ids);
    check(await film(own.ids), 'both of them drawn'); await wait(1500); await snap('3z-stand-in', `${(await Promise.all(own.ids.map(name))).join(' and ')} (stand-in words)`);
    // the voices stop answering: the talk goes on
    try { execSync(`taskkill /pid ${voice.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
    const s0 = await page.evaluate(() => ({ ...window.genesis.aloud.stats }));
    const more = await until((o) => { const g = window.genesis, v = g.w.ext.mind.convs.find((x) => x.id === o.id); return v.lines.length >= o.n + 2 || !v.live; }, 40000, own);
    const fell = await until((b) => window.genesis.aloud.stats.browser + window.genesis.aloud.stats.failed > b, 20000, s0.browser + s0.failed);
    check(more && fell, 'the voice server stopped: the talk goes on, its words left to the browser’s voice');
  }
  }
  check(!errors.length, `no page or shader errors (${errors.length})`);
  for (const e of [...new Set(errors)].slice(0, 6)) console.log('   ', e);
} catch (e) { fails.push(String(e)); console.log('FAIL', e); } finally {
  await browser.close();
  for (const p of [server, voice]) try { execSync(`taskkill /pid ${p.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
  fake.closeAllConnections(); fake.close();
}
// one sheet of the day, in the order of the brief, each picture with its hour and what it shows
const cols = 3, cw = 640, ch = 360, cap = 44, S = shots.sort((a, b) => a.file.localeCompare(b.file)), rows = Math.ceil(S.length / cols);
const tiles = await Promise.all(S.map(async (s, i) => {
  const t = `${hm(s.hour)}  ${s.text}`, svg = `<svg width="${cw}" height="${cap}"><rect width="100%" height="100%" fill="#111722"/><text x="10" y="28" font-family="Segoe UI" font-size="17" fill="#e8dcc0">${esc(t.length > 74 ? t.slice(0, 73) + '…' : t)}</text></svg>`;
  const x = (i % cols) * cw, y = Math.floor(i / cols) * (ch + cap);
  return [{ input: await sharp(`${out}/${s.file}.png`).resize(cw, ch).toBuffer(), left: x, top: y }, { input: Buffer.from(svg), left: x, top: y + ch }];
}));
if (S.length) await sharp({ create: { width: cols * cw, height: rows * (ch + cap), channels: 3, background: '#0b0f17' } }).composite(tiles.flat()).jpeg({ quality: 88 }).toFile(`${out}/sheet.jpg`);
writeFileSync(`${out}/record.json`, JSON.stringify({ seed, ...report, shots: S, speech, fails, errors }, null, 1));
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed'); process.exit(fails.length ? 1 : 0);
