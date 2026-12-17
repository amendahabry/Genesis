// Plays the Living Mind through the real UI: begin a world with minds, read the feed
// and its filters, open a mind, read a conversation, talk with someone as the Voice,
// see that they remember, browse the record of ideas, save and reload, and wake the
// minds of a town in an ordinary world. Usage: node tools/mind-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';

const out = process.argv[2] ?? 'test-output/mind';
mkdirSync(out, { recursive: true });
const PORT = 4187;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [], fails = [];
let fake;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const text = (q) => page.$eval(q, (e) => e.textContent);
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });

  // 1. a new world with minds, from the dialog
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="mind"]');
  await page.click('[data-preset="mind"]');
  await page.$eval('#nw-seed', (e) => { e.value = '11'; });
  await shot('1-new-world');
  await page.click('#nw-go');
  await wait(1200);
  check(await page.evaluate(() => window.genesis.w.ext.mind?.minds.length >= 10), 'the preset begins a world with thinking people');
  check(await page.$eval('[data-feed="minds"]', (e) => e.classList.contains('on')), 'the feed opens on minds');
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120 * 6; i++) g.w.step(); g.feedDirty = true; });
  await wait(600);

  // 2. the feed and its filters
  check(await page.$$eval('#feedlist li.mf', (l) => l.length > 40), 'the feed fills with thoughts and talk');
  await page.click('[data-mk="question"]'); await wait(400);
  check(await page.$$eval('#feedlist li.mf .fi', (l) => l.length > 0 && l.every((x) => x.textContent === '❓')), 'the feed can show questions alone');
  await page.click('[data-mk="all"]');
  for (const k of ['house', 'topic', 'place']) {
    const n = await page.evaluate(async (key) => {
      const s = document.querySelector(`[data-mf="${key}"]`); s.value = s.options[1].value; s.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 450));
      const c = document.querySelectorAll('#feedlist li').length;
      const t = document.querySelector(`[data-mf="${key}"]`); t.value = ''; t.dispatchEvent(new Event('change', { bubbles: true }));
      return c;
    }, k);
    check(n > 0, `the feed can be narrowed by ${k} (${n} lines)`);
  }
  await wait(400);

  // 3. one mind
  const id = await page.evaluate(() => { const g = window.genesis; return g.w.ext.mind.minds.filter((m) => m.awake && g.w.cById.has(m.id) && g.w.ageOf(g.w.cById.get(m.id)) > 18).sort((a, b) => b.know.length + b.ep.length + b.plans.length * 5 - a.know.length - a.ep.length - a.plans.length * 5)[0].id; });
  await page.evaluate((i) => window.genesis.select({ kind: 'citizen', id: i }, true), id);
  await wait(500);
  check(!!(await page.$('#ins-body .thought-line')), 'the Life page shows what they are thinking');
  await page.click('#ins-body .mtabs [data-mtab="mind"]');
  await wait(400);
  const t = await text('#ins-body');
  for (const s of ['Feels', 'Believes', 'Remembers', 'Conversations', 'Trusts', 'Knows of', 'Holds dear']) check(t.includes(s), `the mind shows: ${s}`);
  check(!/undefined|NaN|\[object/.test(t), 'no stray values in the mind');
  await shot('2-mind');
  await page.$eval('#ins-body', (e) => { e.scrollTop = 620; }); await wait(150); await shot('3-mind-more');
  await page.evaluate(() => document.querySelector('#ins-body .conv summary').click());
  await wait(100);
  await page.evaluate(() => window.genesis.renderInspector());
  check(await page.$eval('#ins-body .conv', (e) => e.open), 'an opened conversation stays open as the panel refreshes');

  // 4. a conversation from the feed
  await page.evaluate(() => document.querySelector('#feedlist li.said').click());
  await wait(250);
  check(!!(await page.$('.modal .talk .tl')), 'a line in the feed opens the conversation');
  await shot('4-conversation');
  await page.click('.modal [data-close]');

  // 5. talk with them as the Voice
  await page.evaluate(() => { document.querySelector('#ins-body [data-act="talk"]').click(); });
  await page.waitForSelector('#tk-form');
  const before = await page.evaluate((i) => window.genesis.w.ext.mind.minds.find((m) => m.id === i).ep.filter((e) => e.conv !== undefined).length, id);
  await page.click('[data-say="ask"]'); await wait(150);
  await page.type('#tk-txt', 'Why do the fields grow tired?');
  await page.keyboard.press('Enter'); await wait(250);
  await page.click('[data-say="advise"]'); await wait(250);
  await page.click('[data-say="request"]'); await wait(250);
  const said = await page.$$eval('#tk-log .turn', (l) => l.length);
  check(said === 4, `they answer typed and chosen words (${said} of 4)`);
  await shot('5-talk');
  const mem = await page.evaluate((i) => { const M = window.genesis.w.ext.mind; return { log: M.log.length, mine: M.convs.filter((c) => c.kind === 'player' && c.b === i).length, ep: M.minds.find((m) => m.id === i).ep.filter((e) => e.conv !== undefined).length }; }, id);
  check(mem.mine === 4 && mem.log >= 4, 'every exchange is recorded');
  check(mem.ep > 0 && mem.ep >= before, 'they remember the talk');
  await page.click('.modal [data-close]');

  // 6. the record of ideas
  await page.evaluate(() => window.genesis.open('chronicle'));
  await page.click('[data-htab="ideas"]'); await wait(200);
  check(await page.$$eval('.ideas li', (l) => l.length > 5), 'History has the record of ideas');
  await page.evaluate(() => document.querySelector('.ideas details summary').click());
  check(await page.$$eval('.ideas details[open] .lineage li', (l) => l.length > 0), 'an idea shows where it came from and who carried it');
  await shot('6-ideas');
  await page.click('.modal [data-close]');

  // 7. speech above the map, while time runs
  await page.evaluate(() => { const g = window.genesis, s = g.w.sById.get(g.w.ext.mind.set); g.focusOn(s.x, s.y, 16, true); g.setSpeed(2); });
  let heard = false;
  for (let k = 0; k < 60 && !heard; k++) { await wait(250); heard = !!(await page.$('#speech .bubble')); }
  check(heard, 'people are heard talking above the map');
  await shot('7-speech');
  await page.evaluate(() => window.genesis.setSpeed(0));

  // 8. settings, with the model off and nothing asked of the network
  await page.evaluate(() => window.genesis.openSettings()); await wait(200);
  check(await page.$eval('[data-st="llm"]', (e) => !e.checked), 'the language model is off until asked for');
  check(await page.$eval('#st-far', (e) => e.hidden), 'no warning for a local address');
  await page.$eval('[data-st="llmUrl"]', (e) => { e.value = 'https://example.com/v1'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  check(await page.$eval('#st-far', (e) => !e.hidden), 'a distant address is pointed out');
  await page.$eval('[data-st="llmUrl"]', (e) => { e.value = 'http://127.0.0.1:8127/v1'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await shot('8-settings');
  await page.click('.modal [data-close]');

  // 9. save and reload
  const was = await page.evaluate(async (i) => { const g = window.genesis; const h = { save: null }; void h; const M = g.w.ext.mind; return { t: g.w.tick, c: M.convs.length, n: M.minds.find((m) => m.id === i)?.know.length }; }, id);
  await page.evaluate(() => window.genesis.openSaves());
  await page.waitForSelector('#sv-go'); await page.click('#sv-go');
  await page.waitForSelector('[data-load]');
  await page.evaluate(() => { const g = window.genesis; for (let i = 0; i < 60; i++) g.w.step(); });
  await page.click('[data-load]'); await wait(1500);
  const now = await page.evaluate((i) => { const g = window.genesis, M = g.w.ext.mind; return { t: g.w.tick, c: M.convs.length, n: M.minds.find((m) => m.id === i)?.know.length }; }, id);
  check(now.c >= was.c && now.t - was.t < 30, `a saved mind comes back (${was.c} conversations before, ${now.c} after)`);

  // 10. an ordinary world, and a town woken by hand
  await page.evaluate(() => window.genesis.start({ name: 'Plain', seed: 42, width: 128, height: 80, tribes: 5, seaLevel: 0, fertility: 1, disasterRate: 1, plagueRate: 1 }));
  await wait(800);
  check(await page.evaluate(() => !window.genesis.w.ext.mind), 'ordinary worlds have no minds');
  check(await page.$eval('[data-feed="history"]', (e) => e.classList.contains('on')), 'and open on the living history');
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 240; i++) g.w.step(); const s = [...g.w.settlements].sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0]; g.select({ kind: 'settlement', id: s.id }, true); });
  await wait(300);
  await page.evaluate(() => document.querySelector('[data-sact="awaken"]').click());
  await wait(300);
  check(await page.evaluate(() => window.genesis.w.ext.mind?.minds.length > 1), 'a town’s minds can be woken');
  await page.evaluate(() => { const g = window.genesis; for (let i = 0; i < 240; i++) g.w.step(); g.renderInspector(); });
  await shot('9-town');

  // 11. a language model that answers nonsense: asked, refused, and the world goes on in its own words
  let asked = 0;
  fake = createServer((q, r) => {
    r.setHeader('access-control-allow-origin', '*'); r.setHeader('access-control-allow-headers', '*');
    if (q.method === 'OPTIONS') { r.end(); return; }
    r.setHeader('content-type', 'application/json');
    if (q.url.endsWith('/models')) { r.end(JSON.stringify({ data: [{ id: 'nonsense' }] })); return; }
    asked++; r.end(JSON.stringify({ choices: [{ message: { content: 'alert(1) {"give":"electricity"' } }], usage: {} }));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => fake.once('listening', r));
  const url = `http://127.0.0.1:${fake.address().port}/v1`;
  check(/Connected/.test(await page.evaluate((u) => window.genesis.testModel(u, ''), url)), 'the connection test finds a model');
  await page.evaluate((u) => { const g = window.genesis; g.applySettings({ ...g.settings, llm: true, llmUrl: u }); g.setSpeed(4); }, url);
  for (let k = 0; k < 80 && asked < 3; k++) await wait(250);
  await wait(500);
  const st = await page.evaluate(() => { const g = window.genesis; return { ok: g.muse.service.stats.ok, refused: g.muse.service.stats.refused, by: g.w.ext.mind.convs.filter((c) => c.by === 'model').length, n: g.w.ext.mind.convs.length }; });
  check(asked >= 1 && st.refused >= 1 && st.ok === 0 && st.by === 0, `nonsense from a model is refused (${asked} asked, ${st.refused} refused, ${st.by} let in)`);
  await page.evaluate(() => { const g = window.genesis; g.applySettings({ ...g.settings, llm: false }); g.setSpeed(0); });
  check(await page.evaluate(() => !window.genesis.muse), 'the model can be switched off at any time');
} catch (e) { fails.push(String(e)); console.log('FAIL', e); } finally {
  await browser.close();
  fake?.close();
  // stop only the server started above, with what it started
  try { if (process.platform === 'win32') execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); else server.kill(); } catch { /* already gone */ }
}
if (errors.length) console.log('console errors:', errors.slice(0, 10));
console.log(fails.length || errors.length ? `\n${fails.length} failed, ${errors.length} errors` : '\nall good');
process.exit(fails.length || errors.length ? 1 : 0);
