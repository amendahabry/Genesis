// Scaling benchmark: `npm run bench -- [sizes] [--ticks N] [--json out.json]`
// Builds worlds pre-populated to a target number of citizens, warms them up,
// then measures the cost of simulation ticks, save size and save/load time.
// Sizes default to 500,2000,5000,10000,25000.
import { createWorld, type World } from '../src/sim/world';
import { buildWorld } from './build-world';
import { serializeWorld, deserializeWorld } from '../src/sim/serialize';
import { DAYS_PER_YEAR } from '../src/sim/types';
import fs from 'node:fs';

const args = process.argv.slice(2);
const sizes = (args.find((a) => /^\d+(,\d+)*$/.test(a)) ?? '500,2000,5000,10000,25000').split(',').map(Number);
const ticksArg = args.indexOf('--ticks');
const measureTicks = ticksArg >= 0 ? +args[ticksArg + 1] : 240;
const jsonArg = args.indexOf('--json');
const jsonOut = jsonArg >= 0 ? args[jsonArg + 1] : undefined;

interface Row { target: number; startPop: number; endPop: number; settlements: number; map: string; msPerTick: number; p95: number; daysPerSec: number; saveMB: number; saveMs: number; loadMs: number; heapMB: number; }
const rows: Row[] = [];
for (const target of sizes) {
  const t0 = performance.now();
  const w = buildWorld(target);
  const genMs = performance.now() - t0;
  for (let i = 0; i < 30; i++) w.step(); // warm-up (JIT, territory, first decisions)
  const startPop = w.citizens.length;
  const times: number[] = [];
  for (let i = 0; i < measureTicks; i++) {
    const a = performance.now();
    w.step();
    times.push(performance.now() - a);
  }
  const sum = times.reduce((a, b) => a + b, 0);
  const sorted = times.slice().sort((a, b) => a - b);
  const s0 = performance.now();
  const json = serializeWorld(w);
  const saveMs = performance.now() - s0;
  const l0 = performance.now();
  deserializeWorld(json);
  const loadMs = performance.now() - l0;
  const row: Row = {
    target, startPop, endPop: w.citizens.length, settlements: w.settlements.length, map: `${w.T.W}x${w.T.H}`,
    msPerTick: +(sum / times.length).toFixed(3), p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2),
    daysPerSec: Math.round(1000 / (sum / times.length)), saveMB: +(json.length / 1e6).toFixed(2), saveMs: Math.round(saveMs), loadMs: Math.round(loadMs),
    heapMB: Math.round(process.memoryUsage().heapUsed / 1e6),
  };
  rows.push(row);
  console.log(`target=${target} gen=${genMs.toFixed(0)}ms pop ${row.startPop}->${row.endPop} sets=${row.settlements} map=${row.map} ` +
    `ms/tick=${row.msPerTick} p95=${row.p95} => ${row.daysPerSec} days/s (${(row.daysPerSec / DAYS_PER_YEAR).toFixed(1)} yr/s) save=${row.saveMB}MB ${row.saveMs}ms load=${row.loadMs}ms heap=${row.heapMB}MB`);
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ date: new Date().toISOString(), node: process.version, measureTicks, rows }, null, 2));
