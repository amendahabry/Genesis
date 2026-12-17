// Turns the measurements into Markdown tables (for docs/PERFORMANCE.md):
//   node tools/measure-report.mjs test-output/measure/results.json [test-output/measure/bench.json] [--before old.json]
// results.json comes from tools/gfx-measure.mjs; bench.json from `npm run bench -- --json …` (headless simulation);
// --before compares the population runs with an earlier results.json.
import fs from 'node:fs';

const R = JSON.parse(fs.readFileSync(process.argv[2] ?? 'test-output/measure/results.json', 'utf8'));
const B = process.argv[3] && !process.argv[3].startsWith('--') && fs.existsSync(process.argv[3]) ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : null;
const bi = process.argv.indexOf('--before');
const OLD = bi > 0 ? JSON.parse(fs.readFileSync(process.argv[bi + 1], 'utf8')) : null;
const out = [];
const P = (s) => out.push(s);
const n = (x) => x.toLocaleString('en-US');
const cell = (m) => `${Math.round(m.fps)} / ${Math.round(m.low1)}${m.scale < 0.995 ? ` (×${m.scale.toFixed(2)})` : ''}`;

P(`Measured ${R.date.slice(0, 10)} on ${R.gpu}.`);
P('');
if (R.load.length) {
  P('### Loading and memory (High preset, 1920×1080 window)');
  P('');
  P('| People | Towns | Map (tiles) | Save | Restore and build | First frame | Landscape complete | JS heap | GPU memory |');
  P('|---|---|---|---|---|---|---|---|---|');
  for (const l of R.load) P(`| ${n(l.pop)} | ${l.towns} | ${l.map} | ${l.mb} MB | ${n(l.restoreMs)} ms | +${n(l.firstFrameMs)} ms | ${n(l.settledMs)} ms | ${l.heapMB} MB | ${l.gpuMB} MB |`);
  P('');
}
if (R.pop.length) {
  P('### Population (High preset, 1920×1080 window, dynamic resolution as shipped)');
  P('');
  P('Frames per second, average / 1% low, with the resolution scale dynamic resolution settled on where it is below 1; running is speed 3 ("fast").');
  P('');
  const views = [...new Set(R.pop.map((r) => r.view))];
  P(`| People | ${views.map((v) => `${v} paused | ${v} running`).join(' | ')} | Days per second | Simulation per frame |`);
  P(`|---|${views.map(() => '---|---').join('|')}|---|---|`);
  for (const w of [...new Set(R.pop.map((r) => r.world))]) {
    const rs = R.pop.filter((r) => r.world === w);
    const run = rs.filter((r) => r.speed);
    const dps = run.map((r) => r.daysPerSec), sim = run.map((r) => r.simMs);
    P(`| ${n(w)} | ${views.map((v) => { const a = rs.find((r) => r.view === v && !r.speed), b = rs.find((r) => r.view === v && r.speed); return `${a ? cell(a) : ''} | ${b ? cell(b) : ''}`; }).join(' | ')} | ${Math.min(...dps)}–${Math.max(...dps)} | ${Math.min(...sim)}–${Math.max(...sim)} ms |`);
  }
  P('');
  if (R.pop.some((r) => r.mainMs !== undefined)) {
    P('#### Where a frame goes (same runs)');
    P('');
    P('GPU time of the 3D drawing (timer queries) / the page\'s whole main-thread work per frame (scripts, style, layout, paint), in ms. A frame lasts at least the longer of the two; the two mostly take turns rather than overlap.');
    P('');
    P(`| People | ${views.map((v) => `${v} paused | ${v} running`).join(' | ')} |`);
    P(`|---|${views.map(() => '---|---').join('|')}|`);
    for (const w of [...new Set(R.pop.map((r) => r.world))]) {
      const rs = R.pop.filter((r) => r.world === w);
      const c = (m) => (m ? `${m.gpuMs ?? '–'} / ${m.mainMs ?? '–'}` : '');
      P(`| ${n(w)} | ${views.map((v) => `${c(rs.find((r) => r.view === v && !r.speed))} | ${c(rs.find((r) => r.view === v && r.speed))}`).join(' | ')} |`);
    }
    P('');
  }
  if (OLD?.pop?.length) {
    P('#### Before and after (milestone 7 build → this build)');
    P('');
    P('Average fps, 1% low, and (running) days per second.');
    P('');
    P('| People | View | Paused: fps | Paused: 1% low | Running: fps | Running: 1% low | Running: days/s |');
    P('|---|---|---|---|---|---|---|');
    const ar = (a, b) => `${Math.round(a)} → **${Math.round(b)}**`;
    for (const r of R.pop.filter((r) => !r.speed)) {
      const o0 = OLD.pop.find((o) => o.world === r.world && o.view === r.view && !o.speed);
      const r3 = R.pop.find((o) => o.world === r.world && o.view === r.view && o.speed);
      const o3 = OLD.pop.find((o) => o.world === r.world && o.view === r.view && o.speed);
      if (!o0 || !r3 || !o3) continue;
      P(`| ${n(r.world)} | ${r.view} | ${ar(o0.fps, r.fps)} | ${ar(o0.low1, r.low1)} | ${ar(o3.fps, r3.fps)} | ${ar(o3.low1, r3.low1)} | ${o3.daysPerSec} → **${r3.daysPerSec}** |`);
    }
    P('');
  }
}
if (R.matrix.length) {
  for (const res of [...new Set(R.matrix.map((r) => r.res))]) {
    const rs = R.matrix.filter((r) => r.res === res);
    P(`### ${res} window (map ${rs[0].map} pixels), world paused`);
    P('');
    const views = [...new Set(rs.map((r) => r.view))];
    P(`| Preset | ${views.join(' | ')} | Frame time p50 / p99 (worst view) |`);
    P(`|---|${views.map(() => '---').join('|')}|---|`);
    for (const p of [...new Set(rs.map((r) => r.preset))]) {
      const pr = rs.filter((r) => r.preset === p);
      const worst = pr.slice().sort((a, b) => a.fps - b.fps)[0];
      P(`| ${p} | ${views.map((v) => { const m = pr.find((r) => r.view === v); return m ? cell(m) : ''; }).join(' | ')} | ${worst.msP50} / ${worst.msP99} ms |`);
    }
    P('');
  }
}
if (B) {
  P('### Simulation alone (headless Node, no rendering)');
  P('');
  P('| People (start → end) | Towns | Map | ms per day (mean / p95) | Days per second | Save | Save / load | Heap |');
  P('|---|---|---|---|---|---|---|---|');
  for (const r of B.rows) P(`| ${n(r.startPop)} → ${n(r.endPop)} | ${r.settlements} | ${r.map} | ${r.msPerTick} / ${r.p95} | ${r.daysPerSec} | ${r.saveMB} MB | ${r.saveMs} / ${r.loadMs} ms | ${r.heapMB} MB |`);
  P('');
}
if (R.errors?.length) P(`Errors during the run: ${R.errors.join('; ')}`);
console.log(out.join('\n'));
