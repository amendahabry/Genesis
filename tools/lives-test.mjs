// Plays Independent Minds through the real UI, with a stand-in model that answers in the
// shape it is asked for: the live pace and its clock, a person's day, what a thought came
// from, a talk unfolding line by line, searching talks, the day's digest, asking someone
// anything, and the life card keeping a press that a redraw would have lost.
//   node tools/lives-test.mjs [outdir] [url of a real model server]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';

const out = process.argv[2] ?? 'test-output/lives', real = process.argv[3];
mkdirSync(out, { recursive: true });
const PORT = 4188;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const W = ['otter', 'ladder', 'smoke', 'basket', 'echo', 'shadow', 'pebble', 'feather', 'kettle', 'thistle', 'candle', 'hollow'];
let n = 0, mute = false;
const fake = createServer((q, r) => {
  r.setHeader('access-control-allow-origin', '*'); r.setHeader('access-control-allow-headers', '*');
  if (q.method === 'OPTIONS') { r.end(); return; }
  r.setHeader('content-type', 'application/json');
  if (q.url.endsWith('/models')) { r.end(JSON.stringify({ data: [{ id: 'stand-in' }] })); return; }
  let body = ''; q.on('data', (d) => (body += d)).on('end', () => {
    if (mute) { r.statusCode = 500; r.end('{}'); return; }
    const P = JSON.parse(body).response_format.json_schema.schema.properties, k = ++n, x = W[k % 12], y = W[(k * 5 + ((k / 12) | 0)) % 12], a = {};
    for (const f in P) a[f] = f === 'from' ? [1] : f === 'question' ? `Why does the ${x} never stand beside the ${y}?` : f === 'idea' ? `The ${x} belongs with the ${y}.` : f === 'subject' ? `${x} and ${y}` : f === 'warmth' ? 1 : f === 'leave' ? k % 11 === 0 : f === 'go_to' ? P[f].enum.at(-1) : P[f].enum ? P[f].enum[k % P[f].enum.length] : `I keep turning over the ${x} and the ${y}.`;
    setTimeout(() => r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(a) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } })), 800); // slow enough that a talk can be watched
  });
}).listen(0, '127.0.0.1');
await new Promise((r) => fake.once('listening', r));
const url = real ?? `http://127.0.0.1:${fake.address().port}/v1`, slow = real ? 12 : 1;
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 900_000, args: ['--window-size=1720,1000', '--ignore-gpu-blocklist'] });
const errors = [], fails = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((u) => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: true, llmUrl: u, liveDay: 60 })), url);
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/500/.test(m.text())) errors.push(m.text()); });
  const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
  const until = async (f, ms, ...args) => { try { await page.waitForFunction(f, { timeout: ms, polling: 100 }, ...args); return true; } catch { return false; } };
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="lives"]'); await page.click('[data-preset="lives"]');
  check(await page.$eval('#nw-lives', (e) => e.checked), 'the preset asks for lives day by day');
  await page.$eval('#nw-seed', (e) => { e.value = '42'; });
  await page.click('#nw-go'); await wait(1200);
  check(await page.evaluate(() => window.genesis.w.ext.mind?.life === true && !!window.genesis.cog), 'people live day by day, and the model serves their minds');
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120; i++) g.w.step(); const s = g.w.sById.get(g.w.ext.mind.set); g.focusOn(s.x, s.y, 16, true); });
  check(await page.$eval('#sp-live', (e) => !e.hidden), 'the live pace is offered');

  // 1. the live pace: a day by the hour, and talks that unfold
  await page.click('#sp-live'); await wait(12000); // the land is redrawn after such a leap, and the clock waits for it
  const a0 = await page.evaluate(() => ({ t: window.genesis.w.tick, h: window.genesis.hour }));
  await wait(3000);
  const a1 = await page.evaluate(() => ({ t: window.genesis.w.tick, h: window.genesis.hour }));
  check(a1.t === a0.t && a1.h > a0.h + 0.3 && a1.h < a0.h + 3, `hours pass within a day (${a0.h.toFixed(1)} to ${a1.h.toFixed(1)})`);
  check(await until(() => window.genesis.w.ext.mind.convs.some((v) => v.live && v.lines.length >= 1), 40000 * slow), 'someone goes to someone and begins to talk');
  check(!!(await page.$('#feedlist .live-talk')), 'a talk under way is shown above the feed');
  const cid = await page.evaluate(() => { const v = window.genesis.w.ext.mind.convs.find((x) => x.live); document.querySelector(`.live-talk[data-conv="${v.id}"]`)?.click(); return v.id; });
  await page.waitForSelector('.modal [data-turn]');
  const l0 = await page.$$eval('.modal .tl', (l) => l.length);
  check(await until((k) => document.querySelectorAll('.modal .tl').length > k, 20000 * slow, l0), `its lines appear as they are said (from ${l0})`);
  check(!!(await page.$('.modal .from li')), 'and what brought it on is shown');
  await shot('1-live-talk');
  check(await until((c) => { const v = window.genesis.w.ext.mind.convs.find((x) => x.id === c); return !v.live && v.after.length === 2; }, 60000 * slow, cid), 'it ends, and each of them thinks it over');
  await wait(300); await shot('2-after');
  await page.click('.modal [data-close]');

  if (real) {
    // the picture and the model share one graphics card: what does that cost?
    const frames = () => page.evaluate(() => new Promise((done) => { const d = []; let p = performance.now(); const e = p + 12000; requestAnimationFrame(function f(t) { d.push(t - p); p = t; if (t < e) requestAnimationFrame(f); else { d.sort((a, b) => a - b); done({ fps: Math.round((d.length / 12) * 10) / 10, p50: Math.round(d[d.length >> 1]), p95: Math.round(d[Math.floor(d.length * 0.95)]), max: Math.round(d.at(-1)) }); } }); }));
    const calls = () => page.evaluate(() => window.genesis.muse.service.stats.calls), c0 = await calls();
    const busy = await frames(), c1 = await calls();
    await page.evaluate(() => { const g = window.genesis; g.cog.on = false; g.applySettings({ ...g.settings, llm: false }); g.setSpeed(6); }); await wait(12000);
    const idle = await frames();
    await page.evaluate(() => { const g = window.genesis; g.applySettings({ ...g.settings, llm: true }); g.setSpeed(6); });
    console.log('frames with the model busy', JSON.stringify(busy), `(${c1 - c0} calls)`, 'and idle', JSON.stringify(idle), await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e.UNMASKED_RENDERER_WEBGL); }));
  }

  // 2. one person's day and mind
  const id = await page.evaluate((c) => window.genesis.w.ext.mind.convs.find((x) => x.id === c).a, cid);
  await page.evaluate((i) => { const g = window.genesis; g.citTab = 'mind'; g.select({ kind: 'citizen', id: i }, true); }, id);
  await wait(600);
  const t = await page.$eval('#ins-body', (e) => e.textContent);
  for (const s of ['Today', 'What brought this on', 'Thinks for themselves', 'Has asked what no one asked']) check(t.includes(s), `their mind shows: ${s}`);
  check(await page.$$eval('#ins-body .daylist li', (l) => l.length >= 7 && l.filter((x) => x.classList.contains('on')).length === 1), 'the day is laid out, with the present hour marked');
  check(!/undefined|NaN|\[object/.test(t), 'no stray values');
  await shot('3-day');

  // 3. ask them anything
  await page.evaluate(() => document.querySelector('#ins-body [data-act="talk"]').click());
  await page.waitForSelector('#tk-form');
  await page.type('#tk-txt', 'What would you change about this town, if you could?'); await page.keyboard.press('Enter');
  check(await until(() => document.querySelectorAll('#tk-log .turn:last-child .tl').length >= 2, 30000 * slow), 'asked freely, they answer from their own mind');
  await page.type('#tk-txt', 'And who would stand against you?'); await page.keyboard.press('Enter');
  check(await until(() => document.querySelectorAll('#tk-log .turn:last-child .tl').length >= 4, 30000 * slow), 'and the talk goes on');
  await shot('4-ask');
  if (!real) {
    mute = true;
    await page.type('#tk-txt', 'Why do the fields grow tired?'); await page.keyboard.press('Enter');
    check(await until(() => !document.querySelector('.modal.thinking') && document.querySelectorAll('#tk-log .turn').length >= 2, 30000), 'when the model fails, they still answer, by the rules');
    mute = false;
  }
  await page.click('.modal [data-close]'); await wait(300);
  check(await page.evaluate(() => !window.genesis.free && !window.genesis.w.ext.mind.convs.some((v) => v.live && v.a <= 0)), 'walking away ends the talk');

  // 4. search, digest, the record of ideas
  await page.evaluate(() => window.genesis.setSpeed(0));
  const word = await page.evaluate((c) => window.genesis.w.ext.mind.convs.find((x) => x.id === c).lines[0].txt.match(/\p{L}{5,}/gu).at(-1), cid);
  await page.type('#feedfilters input[type=search]', word); await wait(500);
  check(await page.$$eval(`#feedlist [data-conv="${cid}"]`, (l) => l.length === 1), `past talks can be searched (“${word}”)`);
  await shot('5-search');
  await page.$eval('#feedfilters input[type=search]', (e) => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.evaluate(() => { const g = window.genesis; g.select({ kind: 'settlement', id: g.w.ext.mind.set }, true); }); await wait(500);
  check(await page.$$eval('#ins-body .dg', (l) => l.length > 0), 'the town has a digest of each day’s talk');
  await shot('6-digest');
  await page.evaluate(() => window.genesis.open('chronicle')); await page.click('[data-htab="ideas"]'); await wait(200);
  check((await page.$eval('.modal', (e) => e.textContent)).includes('Thought of here first'), 'History keeps what was first thought of here');
  await shot('7-ideas'); await page.click('.modal [data-close]');

  // 5. the town, where people stand with whom they went to see
  await page.evaluate(() => { const g = window.genesis; g.openTown(g.w.ext.mind.set); g.setSpeed(6); }); await wait(1500);
  check(await page.evaluate(() => { const g = window.genesis; return Math.abs(g.town.view.hour - g.hour) < 0.2; }), 'the town’s clock is the day’s own');
  await shot('8-town');
  await page.keyboard.press('Escape'); await wait(300);

  // 6. a press on the life card survives a redraw that falls between press and release
  await page.evaluate(() => { const g = window.genesis; if (g.town.isOpen) g.town.close(); g.setSpeed(0); const c = g.w.citizens.find((x) => g.w.ageOf(x) > 18 && x.home >= 0 && !x.trip && x.army === undefined); g.liveAs(c); g.setSpeed(0); });
  await page.waitForSelector('#lifehud [data-life="work"]'); await wait(800);
  const box = await (await page.$('#lifehud [data-life="work"]')).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.evaluate(() => { const g = window.genesis; g.w.cById.get(g.w.ext.player.cit).wealth += 137; }); await wait(700);
  await page.mouse.up(); await wait(400);
  check(!!(await page.$('.modal.life')), 'a press on the life card is not lost to a redraw');
} catch (e) { fails.push(String(e)); console.log('FAIL', e); } finally {
  await browser.close(); fake.close();
  try { if (process.platform === 'win32') execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); else server.kill(); } catch { /* already gone */ }
}
if (errors.length) console.log('console errors:', errors.slice(0, 10));
console.log(fails.length || errors.length ? `\n${fails.length} failed, ${errors.length} errors` : '\nall good');
process.exit(fails.length || errors.length ? 1 : 0);
