// The Awakening through the real UI: the archive of minds, opened from the town, every tab
// clicked, searched and read; a person's inner life; speaking to them from there; and
// what draws a person on their life card. A stand-in model answers in the shape asked.
//   node tools/archive-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';

const out = process.argv[2] ?? 'test-output/archive';
mkdirSync(out, { recursive: true });
const PORT = 4189;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
let n = 0;
const fake = createServer((q, r) => {
  r.setHeader('access-control-allow-origin', '*'); r.setHeader('access-control-allow-headers', '*');
  if (q.method === 'OPTIONS') { r.end(); return; }
  r.setHeader('content-type', 'application/json');
  if (q.url.endsWith('/models')) { r.end(JSON.stringify({ data: [{ id: 'stand-in' }] })); return; }
  let body = ''; q.on('data', (d) => (body += d)).on('end', () => {
    const P = JSON.parse(body).response_format.json_schema.schema.properties, k = ++n, a = {};
    for (const f in P) a[f] = f === 'from' ? [1] : f === 'title' ? 'The moon on the hill' : f === 'text' ? 'The moon came up over the hill. / I stood a long time and watched it. / No one else was awake.' : f === 'question' ? 'Why does the moon change its face?' : f === 'idea' ? 'The moon is the same moon, turning.' : f === 'subject' ? 'the moon' : f === 'warmth' ? 1 : f === 'leave' ? k % 7 === 0 : f === 'go_to' ? P[f].enum.at(-1) : P[f].enum ? P[f].enum[k % P[f].enum.length] : 'I keep thinking about the moon over the hill.';
    setTimeout(() => r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(a) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } })), 300);
  });
}).listen(0, '127.0.0.1');
await new Promise((r) => fake.once('listening', r));
const url = `http://127.0.0.1:${fake.address().port}/v1`;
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
  const text = () => page.$eval('.modal.archive .arch-body', (e) => e.textContent);
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="lives"]'); await page.click('[data-preset="lives"]');
  await page.$eval('#nw-seed', (e) => { e.value = '5'; });
  await page.click('#nw-go'); await wait(1200);
  // two years pass by the rules, so there is a life of the mind to look at
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 720; i++) g.w.step(); g.select({ kind: 'settlement', id: g.w.ext.mind.set }, true); });
  await wait(800);
  const facts = await page.evaluate(() => { const M = window.genesis.w.ext.mind; return { works: (M.works ?? []).length, circles: (M.circles ?? []).length, asks: (M.own ?? []).filter((o) => o.k === 'ask').length, bents: M.minds.filter((m) => (m.bents ?? []).some((b) => b.since !== undefined)).length }; });
  console.log('   in the world:', JSON.stringify(facts));
  check(!!(await page.$('#ins-body [data-archive]')), 'the town offers the archive of minds');
  await page.click('#ins-body [data-archive]');
  check(await until(() => !!document.querySelector('.modal.archive .arch-list li'), 5000), 'it opens on live thoughts');
  check(/not evidence that anyone is conscious/.test(await page.$eval('.modal.archive', (e) => e.textContent)), 'it says what these words are and are not');
  await shot('1-thoughts');
  for (const [tab, re, name] of [['talks', /Lately/, '2-talks'], ['questions', /questions people came to themselves|No one has asked/, '3-questions'], ['ideas', /first thought by|No ideas/, '4-ideas'], ['library', /Kind:/, '5-works'], ['circles', /circle|Circles/i, '6-circles']]) {
    await page.click(`.modal.archive [data-atab="${tab}"]`); await wait(300);
    check(re.test(await text()), `the ${tab} tab shows what it should`);
    await shot(name);
  }
  // search the questions
  await page.click('.modal.archive [data-atab="questions"]'); await wait(200);
  const word = await page.evaluate(() => { const q = (window.genesis.w.ext.mind.own ?? []).find((o) => o.k === 'ask'); return q ? q.txt.match(/\p{L}{5,}/gu).at(-1) : ''; });
  if (word) {
    await page.type('.modal.archive .arch-q', word); await wait(400);
    const shown = await page.$$eval('.modal.archive .arch-list li', (l) => l.length), all = facts.asks;
    check(shown >= 1 && shown <= all && (await text()).toLowerCase().includes(word.toLowerCase()), `questions can be searched (“${word}”: ${shown} of ${all})`);
    await page.$eval('.modal.archive .arch-q', (e) => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); });
  }
  // the library: one kind at a time
  await page.click('.modal.archive [data-atab="library"]'); await wait(200);
  if (facts.works) { const k = await page.$eval('.modal.archive [data-akind]:not([data-akind=""])', (e) => e.dataset.akind); await page.click(`.modal.archive [data-akind="${k}"]`); await wait(300); check(await page.$$eval('.modal.archive .arch-work', (l) => l.length > 0), `works can be shown by kind (${k})`); }
  // a person's inner life, and speaking to them from there
  await page.click('.modal.archive [data-atab="people"]'); await wait(300);
  const pid = await page.evaluate(() => { const M = window.genesis.w.ext.mind; return (M.minds.find((m) => window.genesis.w.cById.has(m.id) && (m.bents ?? []).some((b) => b.since !== undefined)) ?? M.minds[0]).id; });
  await page.select('.modal.archive [data-aperson]', String(pid)); await wait(400);
  const life = await text();
  check(/What draws them/.test(life) && /What they hold/.test(life) && /What they ask/.test(life), 'a person’s interests, views and questions are shown');
  await shot('7-person');
  await page.click('.modal.archive [data-aask]');
  check(await until(() => !!document.querySelector('#tk-txt'), 5000), 'speaking to them opens from the archive');
  await page.type('#tk-txt', 'What do you think the stars are?'); await page.keyboard.press('Enter');
  check(await until(() => document.querySelectorAll('#tk-log .turn').length >= 1 && /\S/.test(document.querySelector('#tk-log').textContent), 30000), 'they answer');
  await wait(1500); await shot('8-ask');
  for (let k = 0; k < 4 && (await page.$('.modal [data-close]')); k++) { await page.click('.modal [data-close]'); await wait(300); }
  // the life card says what draws them
  await page.evaluate((id) => { const g = window.genesis; g.citTab = 'mind'; g.select({ kind: 'citizen', id }, true); }, pid); await wait(600);
  check(/What draws them/.test(await page.$eval('#ins-body', (e) => e.textContent)), 'the life card says what draws them');
  await shot('9-card');
  // the town at an hour when someone is out looking at the sky, at what draws them, or teaching a child
  const shut = async () => { for (let k = 0; k < 4 && (await page.$('.modal [data-close]')); k++) { await page.click('.modal [data-close]'); await wait(300); } };
  await shut();
  await page.evaluate(() => { const g = window.genesis; g.openTown(g.w.ext.mind.set); g.setSpeed(6); });
  const seen = await until(() => window.genesis.town.view.sign.size > 0 && [...window.genesis.town.view.sign.values()].some((x) => x !== '💬'), 90000);
  const what = await page.evaluate(() => ({ h: window.genesis.hour, s: [...window.genesis.town.view.sign.values()].join('') }));
  check(seen, `the town shows what some are doing, as the hours pass (${what.s} at ${what.h?.toFixed?.(1)})`);
  await page.evaluate(() => window.genesis.setSpeed(0)); await wait(500);
  await shot('10-town');
} catch (e) { fails.push(String(e)); console.log('FAIL', e); } finally {
  await browser.close(); fake.close();
  try { if (process.platform === 'win32') execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); else server.kill(); } catch { /* already gone */ }
}
if (errors.length) console.log('console errors:', errors.slice(0, 10));
console.log(fails.length || errors.length ? `\n${fails.length} failed, ${errors.length} errors` : '\nall good');
process.exit(fails.length || errors.length ? 1 : 0);
