// The Embodied World, Phase 3, in the real app: a talk spoken in its people's own voices by the local voice server
// (tools/voice/server.py). Checks that the lines are spoken in order, each after its pause and without long waits
// (the next line is made while one plays), with subtitles naming the speaker; that each speaker has a voice of
// their own (tests/voice.test.ts covers the profiles); that a talk heard again comes from the cache; that following a talk never falls more than a few lines
// behind; and that with no server the browser's voices are used instead and nothing fails.
//   npm run build && node tools/voices-test.mjs [outdir] [seed]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output/voices', seed = process.argv[3] ?? '5';
mkdirSync(out, { recursive: true });
const PORT = 4192, VPORT = 8141, PY = 'D:/ai-tools/genesis-voice/.venv/Scripts/python.exe';
const data = `${out}/voice-data`;
rmSync(data, { recursive: true, force: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };

const voice = spawn(PY, ['-X', 'utf8', 'tools/voice/server.py', '--port', String(VPORT), '--data', data, '--quiet'], { stdio: ['ignore', 'pipe', 'pipe'] });
let vlog = ''; voice.stdout.on('data', (d) => { vlog += d; }); voice.stderr.on('data', (d) => { vlog += d; });
const t0 = Date.now();
for (let k = 0; k < 240; k++) { try { const r = await fetch(`http://127.0.0.1:${VPORT}/health`); if (r.ok) break; } catch { /* loading */ } await wait(500); }
console.log(`   voice server up in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1400,900', '--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: false })));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="lives"]'); await page.click('[data-preset="lives"]');
  await page.$eval('#nw-seed', (e, s) => { e.value = s; }, seed);
  await page.click('#nw-go');
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 100 });
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 90; i++) g.w.step(); g.setSpeed(0); });
  await page.evaluate((u) => { const g = window.genesis; g.applySettings({ ...g.settings, speak: true, localVoices: true, subtitles: true, voiceUrl: u }, false); }, `http://127.0.0.1:${VPORT}`);
  check(await page.evaluate(() => window.genesis.aloud.check(true)), 'the game finds the voice server');

  // a talk of several lines between two or three people
  const talk = await page.evaluate(() => {
    const M = window.genesis.w.ext.mind, v = M.convs.filter((x) => x.lines.length >= 3 && new Set(x.lines.map((l) => l.who)).size >= 2).sort((a, b) => b.lines.length - a.lines.length)[0];
    return v && { id: v.id, lines: v.lines.map((l) => ({ who: l.who, txt: l.txt, act: l.act })) };
  });
  check(!!talk, `a talk to hear (${talk?.lines.length} lines)`);
  if (!talk) throw new Error('no talk of three lines or more in this world');
  const hear = async (label) => {
    const n0 = await page.evaluate(() => window.genesis.aloud.log.length), s0 = await page.evaluate(() => ({ ...window.genesis.aloud.stats }));
    const t = Date.now();
    await page.evaluate((id) => { const g = window.genesis, v = g.w.ext.mind.convs.find((x) => x.id === id); g.aloud.replay(g.w, v); }, talk.id);
    await page.waitForFunction((n, k) => window.genesis.aloud.log.length >= n + k, { timeout: 240000, polling: 100 }, n0, talk.lines.length);
    await wait(200);
    const L = (await page.evaluate(() => window.genesis.aloud.log)).slice(n0), s1 = await page.evaluate(() => ({ ...window.genesis.aloud.stats }));
    const gaps = L.slice(1).map((x, i) => Math.round(x.at - (L[i].at + L[i].dur) - x.pause));
    console.log(`   ${label}: ${L.length} lines in ${((Date.now() - t) / 1000).toFixed(1)} s, ${(L.reduce((a, x) => a + x.dur, 0) / 1000).toFixed(1)} s of speech; wait beyond each pause (ms): ${gaps.join(', ')}; made ${s1.made - s0.made}, from cache ${s1.cached - s0.cached}`);
    return { L, gaps, made: s1.made - s0.made, cached: s1.cached - s0.cached, first: L[0].at };
  };
  const a = await hear('first hearing');
  check(a.L.map((x) => x.txt).join('|') === talk.lines.map((x) => x.txt).join('|'), 'every line spoken, in order');
  check(a.L.every((x, i) => x.sub.includes(talk.lines[i].txt.slice(0, 20))), 'subtitles show each line while it is spoken, with the speaker');
  check(a.gaps.every((g) => g > -60), 'no line starts before the one before has ended and its pause passed');
  const late = a.gaps.filter((g) => g > 1500).length;
  check(late <= 1, `the next line is ready in time: ${late} waits of more than 1.5 s beyond the pause`);
  check(a.L.every((x) => x.dur > 400), 'every line has sound of some length');
  const b = await hear('heard again');
  check(b.made === 0 && b.cached >= talk.lines.length, 'heard again, every line comes from the cache');
  check(Math.max(...b.gaps) < 400, `and without waiting (longest wait ${Math.max(...b.gaps)} ms)`);

  // following a talk as it is said: a burst of lines never leaves it more than a few behind
  const burst = await page.evaluate(async () => {
    const g = window.genesis, A = g.aloud; A.stop(); const s0 = { ...A.stats }, c = g.w.citizens.filter((x) => g.w.ageOf(x) > 16).slice(0, 2);
    for (let i = 0; i < 10; i++) A.say(g.w, c[i % 2].id, `This is line ${i + 1} of many, said quickly.`, 'say');
    await new Promise((r) => setTimeout(r, 300));
    return { dropped: A.stats.dropped - s0.dropped };
  });
  check(burst.dropped >= 6, `a burst of ten lines: ${burst.dropped} dropped rather than fall behind`);
  await page.evaluate(() => window.genesis.aloud.stop());

  // no server: the browser's own voices, and nothing fails
  const fb = await page.evaluate(async () => {
    const g = window.genesis; g.applySettings({ ...g.settings, voiceUrl: 'http://127.0.0.1:8199' }, false);
    const A = g.aloud, up = await A.check(true), s0 = A.stats.browser, c = g.w.citizens[0];
    A.say(g.w, c.id, 'Is anyone there?', 'ask');
    return { up, browser: A.stats.browser - s0 };
  });
  check(!fb.up && fb.browser === 1, 'with no voice server, the line goes to the browser’s voices');
  await page.screenshot({ path: `${out}/subtitles.png` });
} finally {
  await browser.close();
  try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ }
  voice.kill();
}
if (errors.length) { console.log(errors.join('\n')); fails.push('page errors'); }
if (/Traceback/.test(vlog)) { console.log(vlog.slice(-2000)); fails.push('voice server error'); }
console.log(fails.length ? `${fails.length} FAILED` : 'all passed');
process.exit(fails.length ? 1 : 0);
