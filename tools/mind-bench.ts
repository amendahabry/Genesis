// What minds cost: days simulated per second, the longest day, memory and save size,
// in the same world with and without them. No language model takes part.
//   npx tsx --expose-gc tools/mind-bench.ts [seed] [years]
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { createWorld } from '../src/sim/world';
import { serializeWorld } from '../src/sim/serialize';

const [seed, years] = [+(process.argv[2] ?? 42), +(process.argv[3] ?? 20)];
const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) console.log('(run with --expose-gc for a memory figure that can be trusted)');
const rows: Record<string, string | number>[] = [];
function measure(minds: number) {
  gc?.(); const h0 = process.memoryUsage().heapUsed;
  const w = createWorld({ name: 'Bench', seed, width: 176, height: 110, tribes: 7, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, ...(minds ? { minds } : {}) });
  const days: number[] = [];
  const t0 = performance.now();
  for (let d = 0; d < years * 120; d++) { const a = performance.now(); w.step(); days.push(performance.now() - a); }
  const ms = performance.now() - t0;
  gc?.(); const heap = (process.memoryUsage().heapUsed - h0) / 1048576;
  const json = serializeWorld(w), M = w.ext.mind, own = M ? JSON.stringify(M).length : 0;
  days.sort((a, b) => a - b);
  return { minds, people: w.citizens.length, 'days/s': Math.round(days.length / (ms / 1000)), 'day p50 ms': +days[days.length >> 1].toFixed(2), 'p99 ms': +days[Math.floor(days.length * 0.99)].toFixed(2), 'max ms': +days[days.length - 1].toFixed(1), 'heap MB': +heap.toFixed(1), 'save KB': Math.round(json.length / 1024), 'of it minds KB': Math.round(own / 1024), 'zipped KB': Math.round(gzipSync(json).length / 1024), talks: M?.n.convs ?? 0 };
}
// each world is let go before the next is measured, and one unmeasured run goes first, so that the first row does not pay for the compiler
measure(12);
for (const minds of [0, 12, 24, 30]) rows.push(measure(minds));
console.table(rows);
