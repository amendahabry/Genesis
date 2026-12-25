// The Embodied World, Phase 8, in the real app: the physical environment and the day's atmosphere. A lived town, run
// by the rules alone (no model), at the live pace. Checked: down in the street the place is heard (birds by day,
// footsteps of those walking near, tools of those at work, a murmur where people stand together, crickets at night)
// and the sound comes out of the speakers; the weather drawn is the town's own day (rain shown and heard on the days
// its people say it rains, none on the days they say it is dry); lit windows and hearth smoke keep the households'
// hours (pictures at dusk, late night and breakfast); a gathering's fire lights the night; from high above, and with
// the setting off, the place falls silent.
//   npm run build && node tools/ambience-test.mjs [outdir] [seed]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output/ambience', seed = process.argv[3] ?? '42';
mkdirSync(out, { recursive: true });
const PORT = 4199;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
/** The live day's share for an hour (lives.ts hourOf, inverted). */
const accOf = (h) => (h >= 5 && h < 22.5 ? ((h - 5) / 17.5) * 0.9 : 0.9 + (((h < 5 ? h + 24 : h) - 22.5) / 6.5) * 0.1);

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 900_000, args: ['--window-size=1600,900', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: false, liveDay: 480, music: false })));
  await page.setViewport({ width: 1600, height: 900 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || /ambience/.test(m.text())) errors.push(`console: ${m.text()}`); });
  const until = async (f, ms, ...args) => { try { await page.waitForFunction(f, { timeout: ms, polling: 100 }, ...args); return true; } catch { return false; } };
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="lives"]'); await page.click('[data-preset="lives"]');
  await page.$eval('#nw-seed', (e, s) => { e.value = s; }, seed);
  await page.click('#nw-go');
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 100 });
  check(await page.evaluate(() => window.genesis.r.engine === 'webgl'), 'the 3D renderer is in use');
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120; i++) g.w.step(); g.r.fit(); g.r.stopCamera(); });
  await page.click('#sp-live'); await wait(1500);
  check(await until(() => window.genesis.sound.ctx?.state === 'running' && !!window.genesis.amb.ctx, 5000), 'the sound is on, and the place’s sound joined to it');

  const setHour = (h) => page.evaluate((a) => { window.genesis.acc = a; }, accOf(h));
  const toTown = (zoom = 2400) => page.evaluate((zoom) => { const g = window.genesis, s = g.w.sById.get(g.w.ext.mind.set); g.r.stopCamera(); g.r.cam.x = s.x; g.r.cam.y = s.y; g.r.cam.zoom = zoom; g.r.heading = 0; g.r.headingTo = null; return { x: s.x, y: s.y }; }, zoom);
  const stand = (p) => page.evaluate((p) => { const r = window.genesis.r; r.stopCamera(); r.cam.x = p.x; r.cam.y = p.y + 4 / 36; r.cam.zoom = 7000; r.heading = 0; r.headingTo = null; }, p);
  const mix = () => page.evaluate(() => { const m = window.genesis.amb.stats.mix; return m && { gate: m.gate, wind: m.wind, rain: m.rain, birds: m.birds, insects: m.insects, owl: m.owl, steps: m.steps.length, tools: m.tools.map((t) => t.tool), murmur: m.murmur?.n ?? 0, fire: m.fire?.level ?? 0, forge: m.forge?.level ?? 0, river: m.river?.level ?? 0, sea: m.sea?.level ?? 0 }; });
  const played = () => page.evaluate(() => ({ ...window.genesis.amb.stats.played }));
  const rms = async () => { let s = 0; for (let i = 0; i < 6; i++) { s = Math.max(s, await page.evaluate(() => window.genesis.amb.rms())); await wait(120); } return s; };
  const posedWith = (f) => page.evaluate((f) => {
    const g = window.genesis, L = g.r.life, ok = new Function('p', 'c', `return ${f}`);
    return [...L.posed.entries()].filter(([id, p]) => !p.inside && L.where.has(id) && ok(p, g.w.cById.get(id))).map(([id, p]) => ({ id, x: p.x, y: p.z, act: p.act, prof: g.w.cById.get(id).prof }));
  }, f);

  // ── 1. a morning in the street ──────────────────────────────────────────────────────────────────────────────────
  await setHour(9.5); await toTown(); await wait(2500);
  const workers = await posedWith(`p.act === 'work' && ['farmer','woodcutter','miner','craftsman'].includes(c.prof)`);
  const walkers = await posedWith(`p.act === 'walk' || (window.genesis.r.life.moving.get(c.id)?.amt ?? 0) > 0.3`);
  console.log(`     at 9:30: ${workers.length} at work with tools (${[...new Set(workers.map((w) => w.prof))].join(', ')}), ${walkers.length} walking`);
  if (workers.length) {
    const p0 = await played(), W = workers[0];
    await stand(W); await wait(5000);
    const p1 = await played(), m = await mix(), tool = { farmer: 'hoe', woodcutter: 'axe', miner: 'pick', craftsman: 'hammer' }[W.prof];
    check(m && m.gate > 0.9, `down in the street the ground’s sound is heard (gate ${m?.gate.toFixed(2)})`);
    check((p1[tool] ?? 0) > (p0[tool] ?? 0), `beside a ${W.prof} at work: the ${tool} is heard (${(p1[tool] ?? 0) - (p0[tool] ?? 0)} blows in 5 s)`);
    const raining = await page.evaluate(() => window.genesis.r.weatherHere.fall > 0);
    if (raining) check(m.birds < 0.005, `a rainy morning: the birds are quiet (${m.birds.toFixed(3)})`);
    else check(m.birds > 0.03, `birds in the morning (${m.birds.toFixed(2)})`);
    const level = await rms();
    check(level > 0.0005, `the place is heard: sound comes out (rms ${level.toFixed(4)})`);
    await page.screenshot({ path: `${out}/a1-morning-work.png` });
  } else check(false, 'someone at work with a tool at 9:30');
  // footsteps: beside someone walking (late in the afternoon people leave work for their evening's pursuits)
  {
    const p0 = await played();
    let heard = 0;
    for (const h of [16.55, 16.7, 18.55, 19.25, 7.4]) {
      await setHour(h); await wait(800);
      const ws = await posedWith(`(window.genesis.r.life.moving.get(c.id)?.amt ?? 0) > 0.3`);
      if (!ws.length) continue;
      await stand(ws[0]); await wait(2500);
      heard = ((await played()).step ?? 0) - (p0.step ?? 0);
      if (heard) { console.log(`     at ${h}: ${ws.length} walking`); break; }
    }
    check(heard > 0, `footsteps of those walking near (${heard})`);
  }
  // a murmur where two or more stand together (a visit, a talk, a gathering); none for one alone
  {
    let n = 0, alone = -1;
    // (in a small town the day's meals are eaten out in the fields, each at their own: a pair is a visit, a talk, a gathering)
    for (let k = 0; k < 6 * 16 && n < 2; k++) {
      const h = 7 + (k % 16);
      if (k && k % 16 === 0) { await page.evaluate(() => window.genesis.w.step()); console.log(`     (none together that day: the next, day ${await page.evaluate(() => window.genesis.w.tick)})`); }
      await setHour(h); await wait(900);
      const near = await page.evaluate(() => {
        const g = window.genesis, L = g.r.life, P = [...L.posed.values()].filter((p) => !p.inside && ['talk', 'stand', 'sit', 'eat'].includes(p.act));
        // each with how many others stand within 25 m
        return P.map((p) => ({ x: p.x, y: p.z, k: P.filter((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) * 36 < 25).length })).sort((a, b) => b.k - a.k);
      });
      const lone = near.find((p) => p.k === 0);
      if (lone && alone < 0) { await stand(lone); await wait(1200); alone = (await mix())?.murmur ?? 0; }
      if (!near.length || near[0].k < 1) continue;
      await stand(near[0]); await wait(1500);
      n = (await mix())?.murmur ?? 0;
      if (n < 2) console.log('     sent to', JSON.stringify(near[0]), 'camera looks at', JSON.stringify(await page.evaluate(() => { const r = window.genesis.r; return { x: r.cam.x, y: r.cam.y, zoom: r.cam.zoom, gliding: r.gliding, follow: !!window.genesis.watching }; })));
      if (n >= 2) { console.log(`     at ${h}: ${near[0].k + 1} together`); await page.screenshot({ path: `${out}/a2-murmur.png` }); break; }
    }
    if (n < 2) console.log('     heard:', JSON.stringify(await page.evaluate(() => { const g = window.genesis, L = g.aloud.space?.listener(); if (!L) return 'no ear'; const h = g.r.heard(L.pos, L.fwd, L.up); return { ear: h.ear.map(Math.round), people: h.people.map((b) => ({ act: b.act, amt: +b.amt.toFixed(2), d: Math.round(Math.hypot(b.at[0] - h.ear[0], b.at[1] - h.ear[1], b.at[2] - h.ear[2])) })) }; })));
    check(n >= 2, `a murmur where people stand together (${n} heard)`);
    if (alone >= 0) check(alone === 0, 'none beside one alone');
  }

  // ── 2. one weather: the town's day ──────────────────────────────────────────────────────────────────────────────
  await setHour(11); await toTown(7000); await wait(1200);
  const days = [];
  for (let d = 0; d < 40 && (days.filter((x) => x.fall).length < 1 || days.filter((x) => !x.fall).length < 1 || days.length < 6); d++) {
    const x = await page.evaluate(() => {
      const g = window.genesis, W = g.r.weatherHere;
      return { tick: g.w.tick, fall: W.fall, town: W.town, words: W.words, shown: g.r.sky3d.rain, snow: W.snow };
    });
    days.push(x);
    await page.evaluate(() => { const g = window.genesis; g.w.step(); }); await wait(700);
  }
  const wet = days.filter((x) => x.fall > 0), dry = days.filter((x) => x.fall === 0);
  check(days.every((x) => x.town !== undefined && x.words), 'in the town the weather is its own day, in its people’s words');
  check(wet.length > 0 && wet.every((x) => /rain|snow/.test(x.words)), `rain shown on the days they say it rains (${wet.length}: “${wet[0]?.words}”)`);
  check(dry.length > 0 && dry.every((x) => !/rain|snow/.test(x.words) && x.shown === 0), `none on the days they say it is dry (${dry.length})`);
  check(wet.filter((x) => !x.snow).every((x) => x.shown > 0), 'what falls is drawn');
  // find a rainy day again and hear it
  for (let d = 0; d < 40; d++) { if (await page.evaluate(() => window.genesis.r.weatherHere.fall > 0 && !window.genesis.r.weatherHere.snow)) break; await page.evaluate(() => window.genesis.w.step()); await wait(300); }
  { const ps = await posedWith(`true`); if (ps.length) await stand(ps[0]); }
  await wait(2500);
  const rainy = await mix(), rw = await page.evaluate(() => ({ ...window.genesis.r.weatherHere, wet: window.genesis.r.uniforms.uWetness.value }));
  if (rw.fall > 0 && !rw.snow) {
    check(rainy.rain > 0.3, `the rain is heard (${rainy.rain.toFixed(2)}, “${rw.words}”)`);
    check(rainy.birds < 0.005, `the birds fall quiet in the rain (${rainy.birds.toFixed(3)})`);
    await page.screenshot({ path: `${out}/a3-rain.png` });
  } else console.log(`     (no rainy day without snow came: ${rw.words})`);

  // ── 3. the day's hours: dusk, late night, breakfast ─────────────────────────────────────────────────────────────
  // a dry day for the pictures
  for (let d = 0; d < 40; d++) { if (await page.evaluate(() => window.genesis.r.weatherHere.fall === 0)) break; await page.evaluate(() => window.genesis.w.step()); await wait(300); }
  const view = () => page.evaluate(() => { const g = window.genesis, s = g.w.sById.get(g.w.ext.mind.set); g.r.stopCamera(); g.r.cam.x = s.x; g.r.cam.y = s.y; g.r.cam.zoom = 520; g.r.heading = 0; g.r.headingTo = null; });
  const upNow = (at) => page.evaluate((at) => {
    // how many households are up at an hour (now, if none given), by the hours the drawn hearths and windows keep
    const g = window.genesis, h = at ?? g.r.hour;
    let up = 0, homes = 0;
    for (const t of g.r.towns.emitters) if (t.strength <= 1 && t.hours) { homes++; const v = Math.round(t.hours) - 1, rise = Math.floor(v / 128) / 4, bed = (v % 128) / 4 + 12; if ((h >= rise && h < bed) || (bed > 24 && h < bed - 24)) up++; }
    return { up, homes, hour: h };
  }, at);
  const shots = [[20.2, 'a4-dusk'], [21.45, 'a5-bedtime'], [23.6, 'a5-late-night'], [2.5, 'a6-small-hours'], [6.9, 'a7-breakfast']];
  const ups = {};
  for (const [h, name] of shots) {
    await setHour(h); await view(); await wait(3500);
    ups[name] = await upNow();
    console.log(`     ${name} (${ups[name].hour.toFixed(2)}): ${ups[name].up} of ${ups[name].homes} hearths with someone up`);
    await page.screenshot({ path: `${out}/${name}.png` });
  }
  // the hours themselves, at fixed times (the live clock runs on while a picture is taken)
  const at = {};
  for (const h of [20.3, 21.3, 21.6, 23.6, 2.5, 6.0, 6.9]) at[h] = (await upNow(h)).up;
  console.log(`     households up: ${JSON.stringify(at)}`);
  check(at[20.3] > at[21.3] && at[21.3] > at[23.6] && at[23.6] >= at[2.5], 'after dark the homes go dark one by one as their households go to bed');
  check(at[6] > at[2.5] && at[6.9] > at[6], 'and light up again one by one as they rise');
  // crickets at night (out of winter), the birds silent
  await setHour(23.6); await toTown(7000); await wait(2500);
  const night = await mix(), season = await page.evaluate(() => window.genesis.w.seasonIdx);
  check(night.birds < 0.01, `no birds at night (${night.birds.toFixed(3)})`);
  check(season === 3 || night.insects > 0.05 || night.rain > 0, `crickets on a night out of winter (${night.insects.toFixed(2)}, season ${season})`);
  // a gathering's fire (a circle meets round one in the evening): looked for over a few evenings; it crackles, and
  // after dark it lights the ground about it
  {
    // a story circle that meets tonight, as tools/gatherings-test.mjs arranges one (they are rare in a small town)
    await page.evaluate(() => {
      const g = window.genesis, w = g.w, M = w.ext.mind;
      const town = M.minds.filter((m) => m.awake && w.cById.get(m.id)?.home === M.set && m.life?.day.t === w.tick).map((m) => m.id);
      (M.circles ??= []).push({ id: M.next++, k: 'stories', name: 'the tellers', t: w.tick - 20, set: M.set, members: town.slice(0, 6), lead: town[1], met: [w.tick], left: [] });
      g.r.presence3d.key = '';
    });
    let found = null;
    for (const h of [20.6, 20.9, 20.3, 21.2]) {
      await setHour(h); await toTown(2400); await wait(1200);
      found = await page.evaluate(() => { const f = window.genesis.r.props.fires()[0]; return f ? { x: f[0], y: f[2] } : null; });
      if (found) break;
    }
    if (found) {
      const c0 = (await played()).crackle ?? 0;
      await stand(found); await wait(2500);
      const m = await mix(), st = await page.evaluate(() => ({ glow: window.genesis.r.props.glowNow, night: window.genesis.r.sky.light.night, hour: window.genesis.r.hour }));
      console.log(`     a fire at ${st.hour.toFixed(2)} (day ${await page.evaluate(() => window.genesis.w.tick)}), night ${st.night.toFixed(2)}`);
      check(m.fire > 0.1 && ((await played()).crackle ?? 0) > c0, `the fire is heard crackling (${m.fire.toFixed(2)})`);
      if (st.night > 0.3) check(st.glow > 0.4, `after dark it lights the ground about it (${st.glow.toFixed(2)})`);
      else check(st.glow < 0.4, `before dark it gives little light (${st.glow.toFixed(2)})`);
      await page.screenshot({ path: `${out}/a8-fire.png` });
    } else console.log('     (no gathering lit a fire in eight evenings)');
  }

  // ── 4. silence: high above the land, and with the setting off ───────────────────────────────────────────────────
  await setHour(10); await toTown(7000); await wait(1500);
  await page.evaluate(() => { window.genesis.r.cam.zoom = 3; }); await wait(1500);
  const above = await mix();
  check(!above || (above.steps === 0 && above.birds < 0.01 && above.murmur === 0), 'from high above the land, its ground is not heard');
  await toTown(7000); await wait(1200);
  await page.evaluate(() => { const g = window.genesis; g.applySettings({ ...g.settings, ambience: false }); }); await wait(2500);
  const off = await rms();
  check(off < 0.0005, `with “Sounds of the place” off, none is heard (rms ${off.toFixed(5)})`);
  await page.evaluate(() => { const g = window.genesis; g.applySettings({ ...g.settings, ambience: true }); });
  // ── 5. windows: the same town a little later in its history (masonry: cottages with glazed windows), at dusk, at
  // bedtime, late at night and at breakfast (the pictures; the hours themselves are checked above) ────────────────
  await page.evaluate(() => { const g = window.genesis, s = g.w.sById.get(g.w.ext.mind.set), f = g.w.fById.get(s.faction); if (!f.techs.includes('masonry')) f.techs.push('masonry'); });
  for (const [h, name] of [[20.6, 'b1-dusk-windows'], [21.6, 'b2-bedtime-windows'], [23.6, 'b3-late-windows'], [6.85, 'b4-breakfast-smoke']]) {
    await setHour(h);
    await page.evaluate(() => { const g = window.genesis, s = g.w.sById.get(g.w.ext.mind.set); g.r.stopCamera(); g.r.cam.x = s.x - 0.6; g.r.cam.y = s.y + 0.4; g.r.cam.zoom = 900; g.r.heading = 0.6; g.r.headingTo = null; });
    await wait(4500);
    console.log(`     ${name}: ${JSON.stringify(await upNow())}`);
    await page.screenshot({ path: `${out}/${name}.png` });
  }
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  console.log(JSON.stringify(await played()));
} finally {
  await browser.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed');
process.exit(fails.length ? 1 : 0);
