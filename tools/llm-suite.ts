// Benchmark language models the way the game uses them. For each setup it starts llama.cpp's
// server, sends the game's own prompts, and measures time, answers accepted, memory, and what
// several requests at once do to the total. Stops only the servers it starts.
//   npx tsx tools/llm-suite.ts <llama-server> <out.json> <model.gguf> [more.gguf ...] [--only gpu,cpu] [--n 10]
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createWorld } from '../src/sim/world';
import { OpenAICompatible, type ChatRequest } from '../src/ai/provider';
import { reflectTask, sayTask, wordsTask } from '../src/ai/tasks';
import { TRAVELLER } from '../src/sim/mind/types';

const a = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = a.indexOf(k); return i >= 0 ? a.splice(i, 2)[1] : d; };
const only = opt('--only', 'gpu,cpu').split(','), N = +opt('--n', '10');
const [exe, out, ...models] = a;
const PORT = 8139;

const w = createWorld({ name: 'Bench', seed: 11, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 24 });
for (let i = 0; i < 480; i++) w.step();
const M = w.ext.mind!, awake = M.minds.filter((m) => m.awake && w.cById.has(m.id));
type T = { build: () => ChatRequest | undefined; read: (j: unknown) => { ok: unknown } | { no: string } };
const real = (x: T | undefined): x is T => !!x;
const jobs: Record<string, T[]> = {
  words: M.convs.filter((c) => c.sig > 0.4).slice(-N).map((c): T | undefined => wordsTask(w, c)).filter(real),
  reflect: awake.slice(0, N).map((m): T | undefined => reflectTask(w, m)).filter(real),
  sort: ['The soil needs rest', 'Would you pray for rain?', 'What do you remember of the hungry year?', 'You are wrong about the gods'].map((s) => sayTask(w, TRAVELLER, awake[0].id, s)),
};
const ps = (cmd: string) => { try { return execFileSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' }).trim(); } catch { return ''; } };
const memory = (pid: number) => ({
  ramMB: Math.round(+ps(`(Get-Process -Id ${pid}).WorkingSet64`) / 1048576),
  gpuMB: Math.round(+ps(`((Get-Counter '\\GPU Process Memory(pid_${pid}_*)\\Dedicated Usage' -ErrorAction SilentlyContinue).CounterSamples | Measure-Object CookedValue -Sum).Sum`) / 1048576),
});
const SETUPS: Record<string, string[]> = { gpu: ['-ngl', '99', '-dev', 'Vulkan0'], cpu: ['-ngl', '0', '-dev', 'none', '-t', '6'] };
const results: object[] = [];
for (const model of models) for (const where of only) {
  const name = basename(model).replace(/-Q4.*/, '');
  console.log(`\n# ${name} on ${where}`);
  let log = '';
  const t0 = performance.now();
  const srv = spawn(exe, ['-m', model, '--host', '127.0.0.1', '--port', String(PORT), '-c', '8192', '-np', '2', '--jinja', ...SETUPS[where]], { stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
  const p = new OpenAICompatible(`http://127.0.0.1:${PORT}/v1`);
  let up = false;
  while (!up && srv.exitCode === null && performance.now() - t0 < 180_000) { try { up = (await fetch(`http://127.0.0.1:${PORT}/health`)).ok; } catch { /* loading */ } await new Promise((r) => setTimeout(r, 300)); }
  if (!up) { console.log('did not start:', log.slice(-600)); srv.kill(); results.push({ name, where, failed: log.slice(-300) }); continue; }
  await p.probe(AbortSignal.timeout(5000));
  const row: Record<string, unknown> = { name, where, loadS: +((performance.now() - t0) / 1000).toFixed(1) };
  const one = async (t: T) => {
    const q = t.build(); if (!q) return undefined;
    const s = performance.now();
    try { const r = await p.complete(q, AbortSignal.timeout(180_000)); const ms = performance.now() - s; let v: { ok: unknown } | { no: string }, json = true; try { v = t.read(JSON.parse(r.text)); } catch { json = false; v = { no: 'not JSON' }; } return { ms, out: r.outTokens, inn: r.inTokens, json, v, text: r.text }; }
    catch (e) { return { ms: performance.now() - s, out: 0, inn: 0, json: false, v: { no: String(e) }, text: '' }; }
  };
  for (const [k, list] of Object.entries(jobs)) {
    const R = []; for (const t of list) { const r = await one(t); if (r) R.push(r); }
    const ms = R.map((r) => r.ms).sort((x, y) => x - y), sum = ms.reduce((x, y) => x + y, 0);
    row[k] = { calls: R.length, medianS: +(ms[ms.length >> 1] / 1000).toFixed(2), worstS: +(ms[ms.length - 1] / 1000).toFixed(2), tokensIn: Math.round(R.reduce((x, r) => x + r.inn, 0) / R.length), tokensOut: Math.round(R.reduce((x, r) => x + r.out, 0) / R.length), tokS: +(R.reduce((x, r) => x + r.out, 0) / (sum / 1000)).toFixed(1), validJson: R.filter((r) => r.json).length, accepted: R.filter((r) => 'ok' in r.v).length, refused: R.flatMap((r) => ('no' in r.v ? [r.v.no] : [])), samples: R.slice(0, 5).map((r) => r.text) };
    console.log(k, JSON.stringify({ ...(row[k] as object), samples: undefined }));
  }
  row.memory = memory(srv.pid!);
  // the same eight requests, one at a time and then two at a time
  const eight = jobs.reflect.slice(0, 8);
  for (const lanes of [1, 2]) {
    const q = eight.slice(), s = performance.now(); let toks = 0;
    await Promise.all(Array.from({ length: lanes }, async () => { for (let t = q.shift(); t; t = q.shift()) toks += (await one(t))?.out ?? 0; }));
    const sec = (performance.now() - s) / 1000;
    row[`lanes${lanes}`] = { requests: eight.length, seconds: +sec.toFixed(1), perMinute: +(eight.length / sec * 60).toFixed(1), tokS: +(toks / sec).toFixed(1) };
  }
  console.log(JSON.stringify({ memory: row.memory, lanes1: row.lanes1, lanes2: row.lanes2, loadS: row.loadS }));
  results.push(row);
  srv.kill(); await new Promise((r) => (srv.exitCode !== null ? r(0) : srv.once('exit', r)));
  writeFileSync(out, JSON.stringify(results, null, 1));
}
