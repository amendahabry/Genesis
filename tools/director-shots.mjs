// Watches Director Mode for ten minutes over four new worlds and checks every shot 2.2 seconds
// after its cut, as tools/director-test.mjs checks its first one: the town view shows the
// shot's town, or the map camera is at (or flying to) the place. Rare cases show up here that
// one test run seldom meets. Usage: node tools/director-shots.mjs
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
const PORT = 4192;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', args: ['--window-size=1720,1000'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0; const bad = [];
try {
  for (let world = 0; world < 4; world++) {
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true })));
    await page.setViewport({ width: 1720, height: 1000 });
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
    await page.click('#t-quick'); await wait(800);
    await page.evaluate(() => { const g = window.genesis; g.setSpeed(0); for (let i = 0; i < 120 * 30; i++) g.w.step(); });
    await page.keyboard.down('Shift'); await page.keyboard.press('KeyD'); await page.keyboard.up('Shift');
    await wait(600);
    await page.evaluate(() => window.genesis.setSpeed(3));
    // in the page: 2.2 s after every cut, the same check the test makes
    await page.evaluate(() => {
      const g = window.genesis, d = g.director; window.__res = [];
      let seen = -1;
      setInterval(() => {
        if (!d.shot || d.shots === seen) return;
        seen = d.shots; const shot = d.shot, n = d.shots;
        setTimeout(() => {
          if (d.shots !== n) return; // moved on
          const s = shot.scene, cam = s.camera;
          const town = g.town.isOpen ? g.town.sid : null;
          let ok;
          if (cam.view === 'town' && town !== null) ok = town === cam.settlement;
          else { const tx = g.r.flyTarget?.x ?? g.r.cam.x, ty = g.r.flyTarget?.y ?? g.r.cam.y; ok = Math.hypot(tx - cam.x, ty - cam.y) < 3 || cam.zoom === 0; }
          const t = cam.settlement === undefined ? null : g.w.sById.get(cam.settlement);
          window.__res.push({ ok, kind: s.kind, title: s.title, cam, town, inTown: d.inTown, now: { x: g.r.cam.x, y: g.r.cam.y, z: g.r.cam.zoom, fly: g.r.flyTarget }, set: t ? { ab: t.abandoned ?? null, pop: t._pop } : cam.settlement === undefined ? null : 'gone' });
        }, 2200);
      }, 50);
    });
    await wait(150000);
    const res = await page.evaluate(() => window.__res);
    total += res.length; bad.push(...res.filter((r) => !r.ok));
    console.log(`world ${world}: ${res.length} shots checked, ${res.filter((r) => !r.ok).length} off; town shots ${res.filter((r) => r.cam.view === 'town').length}`);
    await page.close();
  }
} finally {
  for (const b of bad.slice(0, 8)) console.log(JSON.stringify(b));
  console.log(`total ${total}, off ${bad.length}`);
  await browser.close(); spawn('taskkill', ['/pid', String(server.pid), '/T', '/F']); await wait(500); process.exit(0);
}
