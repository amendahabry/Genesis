// Walks the streets of a town in the real app: opens the town view from the panel,
// clicks a home, a person, a building and a field, checks each answer against the
// world, measures frame rate with the town open, and leaves with Esc and V.
// Usage: node tools/town-test.mjs [outdir]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? '.';
mkdirSync(out, { recursive: true });
const PORT = 4186;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const errors = [];
const fails = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
/** Screen point (page coordinates) of a cell-grid point in the town view. */
const at = (page, gx, gy, lift = 0) => page.evaluate((gx, gy, lift) => {
  const v = window.genesis.town.view; const r = v.canvas.getBoundingClientRect(); const p = v.iso(gx, gy);
  return { x: r.left + p.x, y: r.top + p.y - lift * v.cell };
}, gx, gy, lift);
/** A page point where the view's own hit test finds this lot or tile (people standing in front are skipped). */
const pointFor = (page, want) => page.evaluate((want) => {
  const v = window.genesis.town.view; const r = v.canvas.getBoundingClientRect();
  const src = want.kind === 'lot' ? v.hitLots.find((x) => x.id === want.id) : v.hitTiles.find((x) => x.tile === want.tile);
  if (!src) return null;
  const xs = src.poly.filter((_, i) => i % 2 === 0), ys = src.poly.filter((_, i) => i % 2 === 1);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (let k = 0; k < 400; k++) {
    // whole pixels: mouse events report integer coordinates
    const x = Math.round(r.left + x0 + ((k * 0.618) % 1) * (x1 - x0)) - r.left, y = Math.round(r.top + y0 + ((k * 0.382 + 0.5) % 1) * (y1 - y0)) - r.top;
    const h = v.hit(x, y);
    if (document.elementFromPoint(r.left + x, r.top + y) !== v.canvas) continue; // under a panel
    if (h.kind === want.kind && (want.kind === 'lot' ? h.id === want.id : h.tile === want.tile)) return { x: r.left + x, y: r.top + y };
  }
  return null;
}, want);
const info = (page) => page.$eval('#townview .tv-info', (e) => e.textContent);

try {
  const page = await browser.newPage();
  // these tests drive the app directly: no welcome screen or tour
  await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
  await page.setViewport({ width: 1720, height: 1000 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.evaluate(async () => { localStorage.clear(); await new Promise((r) => { const q = indexedDB.deleteDatabase('genesis-saves'); q.onsuccess = q.onerror = q.onblocked = r; }); });
  await page.click('#t-quick');
  // loading ends by setting the world going: paused before that, it would run on under the test (its workers changing fields)
  await page.waitForFunction(() => window.genesis?.w && window.genesis.speed > 0, { timeout: 60000, polling: 50 });
  await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120 * 40; i++) g.w.step(); });
  const sid = await page.evaluate(() => { const g = window.genesis; const s = g.w.settlements.filter((x) => (x._pop ?? 0) > 0).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0]; g.select({ kind: 'settlement', id: s.id }); return s.id; });
  await wait(700);

  // 1. open from the settlement panel
  await page.click('#inspector [data-sact="town"]');
  await wait(500);
  check(await page.evaluate(() => window.genesis.town.isOpen && document.body.classList.contains('town-open')), 'Walk the streets opens the town view');
  const plan = await page.evaluate(() => { const p = window.genesis.town.plan; return { sid: p.sid, people: p.housing.people, lots: p.lots.length, fields: p.fields.length, households: p.households.length, housed: p.lots.reduce((a, l) => a + l.residents.length, 0) }; });
  check(plan.sid === sid && plan.housed === plan.people && plan.lots > 0, `the plan houses everyone (${JSON.stringify(plan)})`);
  const head = await page.$eval('#townview .tv-head', (e) => e.textContent);
  check(head.includes(`${plan.people} people`) && head.includes(`${plan.households} households`), 'the header reports people and households from the plan');
  await page.screenshot({ path: `${out}/t1-town.png` });

  // 1b. the town's hours: the clock runs, can be held, and moves people along the streets
  const clock = () => page.$eval('#townview .tv-clock', (e) => e.textContent);
  const h0 = await page.evaluate(() => window.genesis.town.view.hour);
  await wait(1500);
  const h1 = await page.evaluate(() => window.genesis.town.view.hour);
  check(h0 >= 7 && h0 < 8.5 && h1 - h0 > 0.3 && h1 - h0 < 1.5, `the town opens in the morning and its hours run (${h0.toFixed(2)} → ${h1.toFixed(2)})`);
  await page.click('#townview [data-tv="hold"]');
  const h2 = await page.evaluate(() => window.genesis.town.view.hour);
  await wait(800);
  check(Math.abs((await page.evaluate(() => window.genesis.town.view.hour)) - h2) < 1e-9 && (await clock()).includes('▶ Hours'), 'the hours can be held');
  // the morning walk: who is on the move, and where
  const morning = await page.evaluate(async () => {
    const t = window.genesis.town, v = t.view, p = t.plan;
    const lot = new Map(p.lots.map((l) => [l.id, l]));
    const snap = (h) => { v.hour = h; return new Map(p.people.map((f) => [f.id, v.placeAt(p, f, h, lot)])); };
    const a = snap(7.2), b = snap(7.5);
    v.hour = 7.5;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let walking = 0, moved = 0, out = 0;
    for (const [id, x] of b) { if (x?.out) out++; if (x?.walking) { walking++; const y = a.get(id); if (y && Math.hypot(x.gx - y.gx, x.gy - y.gy) > 0.5) moved++; } }
    return { walking, moved, out, drawn: v.hitFigs.length, text: document.querySelector('#townview .tv-clock').textContent };
  });
  check(morning.walking > 0 && morning.moved > 0, `people walk to work in the morning (${morning.walking} on the move at 07:30, ${morning.moved} of them further along than at 07:12)`);
  check(morning.drawn === morning.out && morning.text.includes('07:30') && morning.text.includes(`${morning.out} out of doors`), `everyone out of doors is drawn and counted (${morning.drawn} drawn, clock: "${morning.text.trim()}")`);
  await page.screenshot({ path: `${out}/t1b-morning.png` });
  const night = await page.evaluate(async () => {
    const t = window.genesis.town, v = t.view, p = t.plan;
    const lot = new Map(p.lots.map((l) => [l.id, l]));
    const bright = () => { const c = v.canvas, x = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < x.length; i += 4 * 97) s += x[i] + x[i + 1] + x[i + 2]; return s; };
    v.hour = 12; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const day = bright(), dayOut = v.hitFigs.length;
    v.hour = 23; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const stay = p.people.filter((f) => f.doing === 'in the stocks' || !f.home).length;
    return { day, night: bright(), dayOut, nightOut: v.hitFigs.length, stay, people: p.people.length, text: document.querySelector('#townview .tv-clock').textContent };
  });
  check(night.nightOut === night.stay && night.dayOut > night.people * 0.8 && night.night < night.day * 0.75, `by night the streets empty and the town darkens (${night.dayOut} out at midday, ${night.nightOut} at 23:00; brightness ${Math.round((night.night / night.day) * 100)}% of midday)`);
  await page.screenshot({ path: `${out}/t1c-night.png` });
  await page.evaluate(() => { window.genesis.town.view.hour = 12; }); // the clicks below are made at midday, with the hours held

  // 2. click a home: its household is listed
  // (the first, own homes before shared ones, that is on screen and not under a panel or behind another)
  const homes = await page.evaluate(() => { const L = window.genesis.town.plan.lots.filter((x) => x.residents.length), own = (l) => (l.kind === 'dwelling' ? 0 : 1); return L.sort((a, b) => own(a) - own(b)).map((l) => ({ id: l.id, residents: l.residents })); });
  let home = homes[0], pt = null;
  for (const l of homes) { pt = await pointFor(page, { kind: 'lot', id: l.id }); if (pt) { home = l; break; } }
  check(!!pt, 'the home can be pointed at');
  if (pt) await page.mouse.click(pt.x, pt.y);
  await wait(300);
  let sel = await page.evaluate(() => window.genesis.town.view.selected);
  const homeNames = await page.evaluate((ids) => ids.map((id) => { const c = window.genesis.w.cById.get(id); return `${c.name} ${c.surname}`; }), home.residents);
  let txt = await info(page);
  check(sel.kind === 'lot' && sel.id === home.id && homeNames.every((n) => txt.includes(n)), `clicking a home lists its ${homeNames.length} residents (${sel.kind} ${sel.id})`);
  await page.screenshot({ path: `${out}/t2-home.png` });

  // 3. click a person: the info and the inspector follow them
  // a whole-pixel point on a person that the view's own hit test confirms (mouse events report integer coordinates)
  const fig = await page.evaluate(() => {
    const v = window.genesis.town.view; const r = v.canvas.getBoundingClientRect();
    const n = v.hitFigs.length, order = [...Array(n).keys()].sort((a, b) => Math.abs(a - n / 2) - Math.abs(b - n / 2));
    for (const i of order) {
      const f = v.hitFigs[i];
      const x = Math.round(r.left + f.x) - r.left, y = Math.round(r.top + f.y - f.r) - r.top;
      const h = v.hit(x, y);
      if (h.kind === 'cit' && document.elementFromPoint(r.left + x, r.top + y) === v.canvas) return { id: h.id, x: r.left + x, y: r.top + y };
    }
    return null;
  });
  check(!!fig, 'a person can be pointed at');
  if (fig) await page.mouse.click(fig.x, fig.y);
  await wait(400);
  sel = await page.evaluate(() => ({ town: window.genesis.town.view.selected, app: window.genesis.sel }));
  const pname = await page.evaluate((id) => { const c = window.genesis.w.cById.get(id); return `${c.name} ${c.surname}`; }, sel.town.id ?? -1);
  txt = await info(page);
  check(sel.town.kind === 'cit' && sel.app.kind === 'citizen' && sel.app.id === sel.town.id && txt.includes(pname), `clicking a person selects ${pname} in the town and the inspector`);
  const doing = await page.evaluate((id) => window.genesis.town.plan.people.find((p) => p.id === id)?.doing, sel.town.id);
  check(!!doing && txt.includes(doing), `their activity comes from the plan ("${doing}")`);
  await page.screenshot({ path: `${out}/t3-person.png` });

  // 4. a public building, if any, and a worked field
  const blds = await page.evaluate(() => window.genesis.town.plan.lots.filter((x) => x.kind === 'building').map((l) => ({ id: l.id, type: l.type })));
  if (blds.length) {
    let bld = blds[0];
    for (const l of blds) { pt = await pointFor(page, { kind: 'lot', id: l.id }); if (pt) { bld = l; break; } }
    check(!!pt, `the ${bld.type} can be pointed at`);
    if (pt) await page.mouse.click(pt.x, pt.y);
    await wait(300);
    sel = await page.evaluate(() => window.genesis.town.view.selected);
    check(sel.kind === 'lot' && sel.id === bld.id, `clicking the ${bld.type} selects it`);
  }
  await page.locator('#townview [data-tv="fit"]').click(); // (retries if the view's bar is rebuilt under the click)
  await page.mouse.move(860, 500);
  await page.mouse.wheel({ deltaY: 500 }); // out, to see the fields
  await wait(200);
  // the first worked field that is on screen and not under a panel
  const fields = await page.evaluate(() => window.genesis.town.plan.fields.map((f) => ({ tile: f.tile, n: f.workers.length })));
  let fld = null;
  pt = null;
  for (const f of fields) { pt = await pointFor(page, { kind: 'field', tile: f.tile }); if (pt) { fld = f; break; } }
  if (fld && pt) {
    await page.mouse.click(pt.x, pt.y);
    await wait(300);
    sel = await page.evaluate(() => window.genesis.town.view.selected);
    txt = await info(page);
    check(sel.kind === 'field' && sel.tile === fld.tile && txt.includes(`${fld.n} at work here`), `clicking a worked field lists its ${fld.n} workers`);
    await page.screenshot({ path: `${out}/t4-field.png` });
  } else check(false, `no worked field to click (${fields.length} in the plan)`);

  check(await page.evaluate(() => window.genesis.speed === 0), 'the world stood still while it was clicked');

  // 5. zoom, then the view keeps up with the world while it runs
  const z0 = await page.evaluate(() => window.genesis.town.view.zoom);
  await page.mouse.move(860, 500);
  await page.mouse.wheel({ deltaY: -400 });
  await wait(200);
  check((await page.evaluate(() => window.genesis.town.view.zoom)) > z0, 'the wheel zooms in');
  await page.screenshot({ path: `${out}/t5-zoom.png` });
  await page.evaluate(() => document.querySelector('#townview [data-tv="fit"]').click()); // found and clicked at once: the bar is drawn anew as the view changes
  const t0 = await page.evaluate(() => window.genesis.w.tick);
  await page.evaluate(() => window.genesis.setSpeed(3));
  const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 4000) requestAnimationFrame(f); else res(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
  const after = await page.evaluate(() => ({ tick: window.genesis.w.tick, planTick: window.genesis.town.plan.tick }));
  check(after.tick > t0 && after.planTick >= after.tick - 1, `the town follows the running world (${after.tick - t0} days; plan of day ${after.planTick})`);
  check(fps > 20, `frame rate with the town open at speed 3: ${fps.toFixed(1)} fps`);
  await page.evaluate(() => window.genesis.setSpeed(0));

  // 6. Esc returns to the map; V reopens for the selected person's home
  await page.keyboard.press('Escape');
  await wait(200);
  check(!(await page.evaluate(() => window.genesis.town.isOpen)), 'Esc returns to the map');
  const cid = await page.evaluate(() => { const g = window.genesis; const c = g.w.citizens.find((x) => x.home >= 0 && x.prof !== 'child'); g.select({ kind: 'citizen', id: c.id }); return c.id; });
  await wait(300);
  await page.keyboard.press('KeyV');
  await wait(400);
  const reopened = await page.evaluate((cid) => ({ open: window.genesis.town.isOpen, sid: window.genesis.town.sid, home: window.genesis.w.cById.get(cid).home }), cid);
  check(reopened.open && reopened.sid === reopened.home, 'V opens the selected person\'s town');
  await page.screenshot({ path: `${out}/t6-v.png` });
  await page.keyboard.press('KeyV');
  await wait(200);
  check(!(await page.evaluate(() => window.genesis.town.isOpen)), 'V closes it again');
} catch (e) {
  fails.push(String(e));
  console.log(`FAIL ${e.stack ?? e}`);
} finally {
  await browser.close();
  spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']);
  await wait(500);
  console.log(`errors: ${errors.length ? errors.join('\n') : 'none'}`);
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  process.exit(fails.length || errors.length ? 1 : 0);
}
