// How long a language model takes over the prompts the game really sends, and how many of
// its answers the guard lets through.
//   npx tsx tools/mind-llm-bench.ts [address] [talks]      (a server must be running)
import { createWorld } from '../src/sim/world';
import { DEFAULT_URL, OpenAICompatible, cleanUrl } from '../src/ai/provider';
import { reflectTask, sayTask, wordsTask } from '../src/ai/tasks';
import { TRAVELLER } from '../src/sim/mind/types';

const url = cleanUrl(process.argv[2] ?? DEFAULT_URL), n = +(process.argv[3] ?? 12);
if (!url) throw new Error('That is not an address');
const p = new OpenAICompatible(url);
const name = await p.probe(AbortSignal.timeout(5000)).catch((e: Error) => { console.error(`No model answers at ${url}: ${e.message}`); process.exit(1); });
const w = createWorld({ name: 'Bench', seed: 11, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 24 });
for (let i = 0; i < 480; i++) w.step();
const M = w.ext.mind!, awake = M.minds.filter((m) => m.awake && w.cById.has(m.id));
const jobs = {
  words: M.convs.filter((c) => c.sig > 0.4).slice(-n).map((c) => wordsTask(w, c)),
  reflect: awake.slice(0, n).map((m) => reflectTask(w, m)),
  understand: ['The soil needs rest', 'Would you pray for rain?', 'What do you remember of the hungry year?', 'You are wrong about the gods'].map((s) => sayTask(w, TRAVELLER, awake[0].id, s)),
};
console.log(`${name} at ${url}`);
for (const [k, list] of Object.entries(jobs)) {
  const ms: number[] = []; let ok = 0, out = 0, inn = 0; const no: string[] = [];
  for (const t of list) {
    const q = t?.build(); if (!t || !q) continue;
    const t0 = performance.now();
    const r = await p.complete(q, AbortSignal.timeout(180_000));
    ms.push(performance.now() - t0); out += r.outTokens; inn += r.inTokens;
    let v: { ok: unknown } | { no: string };
    try { v = t.read(JSON.parse(r.text)); } catch { v = { no: 'not JSON' }; }
    if ('ok' in v) { if (++ok <= 2) console.log(`  ${JSON.stringify(v.ok)}`); } else no.push(v.no);
  }
  ms.sort((a, b) => a - b);
  const sum = ms.reduce((a, b) => a + b, 0);
  console.log(`${k}: ${ms.length} calls, median ${(ms[ms.length >> 1] / 1000).toFixed(1)} s, worst ${(ms[ms.length - 1] / 1000).toFixed(1)} s, ${(inn / ms.length).toFixed(0)} tokens in, ${(out / ms.length).toFixed(0)} out, ${(out / (sum / 1000)).toFixed(1)} tokens/s, ${ok} accepted${no.length ? `; refused: ${no.join('; ')}` : ''}`);
}
