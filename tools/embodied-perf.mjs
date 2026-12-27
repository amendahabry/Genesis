// The Embodied World, Phase 11: performance and reliability, measured on this machine with everything running at
// once: the 3D town drawn by the browser (on the integrated GPU), a language model and the voice server (Kokoro on
// the CPU). The reference settlement (A Town Alive, §11) is watched from its street at the live pace, in turn: by the
// rules alone; with the model thinking; with the model and someone speaking without a pause; with a model that takes
// every question and never answers; and then with the graphics presets.
// The model is a stand-in that answers after DELAY ms (10 s, about what a line takes the 4B model on the GTX 1050).
// Name a model file to load the real one on that card instead. Its driver has been lost under this load, and Windows
// has crashed after it (docs/EMBODIED_WORLD.md §12): save your work first. For each: the frame rate and its slow frames, the main thread's long tasks, the
// pace of the world, every request to the model and the voice server (latency, tokens), the talks' timing in the
// game's hours, memory (the page's heap, each process's working set, the GPUs' memory) and CPU and GPU use.
// Then: speech asked again (the voice server's disk cache).
//   npx vite build && [ONLY=rules,model,voices,stalled,presets] [VARGS="--threads 4"] [DELAY=10000] \
//     node tools/embodied-perf.mjs [outdir] [seconds per scenario] [model file]
import puppeteer from 'puppeteer-core';
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output/perf', SECS = Number(process.argv[3] ?? 20), MODEL = process.argv[4], DELAY = Number(process.env.DELAY ?? 10_000);
mkdirSync(out, { recursive: true });
const PORT = 4202, LPORT = 8139, VPORT = 8144, PY = 'D:/ai-tools/genesis-voice/.venv/Scripts/python.exe', G = 'D:/ai-tools/genesis-llm';
const NVSMI = 'C:/Program Files/NVIDIA Corporation/NVSMI/nvidia-smi.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const accOf = (h) => (h >= 5 && h < 22.5 ? ((h - 5) / 17.5) * 0.9 : 0.9 + ((h < 5 ? h + 24 : h) - 22.5) / 6.5 * 0.1);
const pct = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : null);
const kill = (pid) => { try { execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ } };
for (const p of [PORT, LPORT, VPORT]) {
  try { const r = await fetch(`http://127.0.0.1:${p}/`); if (r) throw new Error(`port ${p} is in use: stop what holds it first`); } catch (e) { if (/in use/.test(e.message)) throw e; }
}

// ── the model: the stand-in, or the real one on the GTX 1050 ───────────────────────────────────────────────────────────────────────────────────────
const t0 = Date.now();
let stalled = false, asked = 0;
const words = ['otter', 'ladder', 'smoke', 'basket', 'echo', 'shadow', 'pebble', 'feather', 'kettle', 'thistle', 'candle', 'hollow'];
const fake = MODEL ? undefined : createServer((q, r) => {
  r.setHeader('access-control-allow-origin', '*'); r.setHeader('access-control-allow-headers', '*');
  if (q.method === 'OPTIONS') { r.end(); return; }
  r.setHeader('content-type', 'application/json');
  if (!q.url.endsWith('/chat/completions')) { r.end(JSON.stringify({ data: [{ id: 'stand-in' }] })); return; }
  let body = ''; q.on('data', (d) => (body += d)).on('end', () => {
    if (stalled) return; // taken, and never answered
    const P = JSON.parse(body).response_format.json_schema.schema.properties, k = ++asked, x = words[k % 12], y = words[(k * 5 + ((k / 12) | 0)) % 12], a = {};
    for (const f in P) a[f] = f === 'from' ? [1] : f === 'question' ? `Why does the ${x} never stand beside the ${y}?` : f === 'idea' ? `The ${x} belongs with the ${y}.` : f === 'subject' ? `${x} and ${y}` : f === 'warmth' ? 1 : f === 'leave' ? k % 13 === 0 : f === 'go_to' ? P[f].enum.at(-1) : P[f].enum ? P[f].enum[k % P[f].enum.length] : `I keep turning over the ${x} and the ${y}.`;
    setTimeout(() => r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(a) } }], usage: { prompt_tokens: 100, completion_tokens: 30 } })), DELAY);
  });
}).listen(LPORT, '127.0.0.1');
const llama = !MODEL ? undefined : spawn(`${G}/llama/llama-server.exe`, ['-m', `${G}/models/${MODEL}`, '--host', '127.0.0.1', '--port', String(LPORT), '-c', '4096', '-np', '1', '-ngl', '99', '-dev', 'Vulkan0', '--jinja', '--cache-ram', '2048', '-cms', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
let llog = ''; for (const o of [llama?.stdout, llama?.stderr]) o?.on('data', (d) => { llog += d; });
for (let k = 0; k < 240; k++) { try { const r = await fetch(`http://127.0.0.1:${LPORT}/health`); if (r.ok) break; } catch { /* loading */ } await wait(500); }
const modelLoad = (Date.now() - t0) / 1000;
// ── the voices, on the CPU, with an empty cache (every line made, until asked again) ─────────────────────────────────
const data = `${out}/voice-data`;
rmSync(data, { recursive: true, force: true });
const t1 = Date.now();
const voice = spawn(PY, ['-X', 'utf8', 'tools/voice/server.py', '--port', String(VPORT), '--data', data, '--quiet', ...(process.env.VARGS ?? '').split(' ').filter(Boolean)], { stdio: ['ignore', 'pipe', 'pipe'] });
let vlog = ''; voice.stdout.on('data', (d) => { vlog += d; }); voice.stderr.on('data', (d) => { vlog += d; });
let vhealth;
for (let k = 0; k < 240; k++) { try { const r = await fetch(`http://127.0.0.1:${VPORT}/health`); if (r.ok) { vhealth = await r.json(); break; } } catch { /* loading */ } await wait(500); }
const voiceLoad = (Date.now() - t1) / 1000;
console.log(`model ${MODEL ?? `stand-in (${DELAY} ms an answer)`} up in ${modelLoad.toFixed(1)} s; voices (${vhealth?.engine}) up in ${voiceLoad.toFixed(1)} s`);

// ── the system, sampled every two seconds: processes, GPU engines and memory, the CPU ─────────────────────────────────
const PS = `
$ErrorActionPreference = 'SilentlyContinue'
while ($true) {
  $p = Get-CimInstance Win32_Process -Filter "Name='msedge.exe' or Name='llama-server.exe' or Name='python.exe'" | ForEach-Object { [pscustomobject]@{ id = $_.ProcessId; parent = $_.ParentProcessId; name = $_.Name; ws = $_.WorkingSetSize; priv = $_.PrivatePageCount; cpu = $_.KernelModeTime + $_.UserModeTime; tag = $(if ($_.CommandLine -match 'puppeteer_dev') { 'page' } elseif ($_.CommandLine -match 'server.py') { 'voice' } else { '' }) } }
  $c = (Get-Counter -Counter '\\GPU Engine(*)\\Utilization Percentage','\\GPU Adapter Memory(*)\\Dedicated Usage','\\GPU Adapter Memory(*)\\Shared Usage','\\Processor(_Total)\\% Processor Time' -SampleInterval 1 -MaxSamples 1).CounterSamples | Where-Object { $_.CookedValue -gt 0 } | ForEach-Object { [pscustomobject]@{ k = $_.Path; v = $_.CookedValue } }
  $nv = & '${NVSMI}' --query-gpu=utilization.gpu,memory.used --format=csv,noheader,nounits
  [pscustomobject]@{ at = [DateTimeOffset]::Now.ToUnixTimeMilliseconds(); p = @($p); c = @($c); nv = "$nv" } | ConvertTo-Json -Compress -Depth 4
}`;
const samples = [];
const sampler = spawn('powershell', ['-NoProfile', '-Command', PS], { stdio: ['ignore', 'pipe', 'pipe'] });
let sbuf = ''; sampler.stdout.on('data', (d) => { sbuf += d; let i; while ((i = sbuf.indexOf('\n')) >= 0) { const l = sbuf.slice(0, i).trim(); sbuf = sbuf.slice(i + 1); if (l.startsWith('{')) try { samples.push(JSON.parse(l)); } catch { /* partial */ } } });

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { shell: true });
for (let k = 0; k < 60; k++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* not up yet */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new', protocolTimeout: 900_000, args: ['--window-size=1920,1080', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'] });
const errors = [], results = { machine: {}, load: { model: modelLoad, voices: voiceLoad, voiceEngine: vhealth?.engine }, scenarios: [] };
let page;
try {
  page = await browser.newPage();
  await page.evaluateOnNewDocument((u, v) => {
    localStorage.setItem('genesis.settings.v1', JSON.stringify({ askMode: false, toured: true, llm: false, llmUrl: u, liveDay: 120, speak: false, localVoices: true, voiceUrl: v, subtitles: true }));
    // what is measured: every frame's time, long tasks, and every request to the model and the voice server
    const P = (window.__perf = { on: false, frames: [], long: [], req: [] });
    const tick = () => { if (P.on) P.frames.push(performance.now()); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    try { new PerformanceObserver((l) => { if (P.on) for (const e of l.getEntries()) P.long.push(e.duration); }).observe({ type: 'longtask' }); } catch { /* not offered */ }
    const of = window.fetch.bind(window);
    window.fetch = async (u, o) => {
      const url = String(u?.url ?? u), kind = url.includes('/chat/completions') ? 'llm' : url.includes('/speak') ? 'tts' : undefined;
      if (!kind) return of(u, o);
      const rec = { kind, at: performance.now(), on: P.on, body: kind === 'tts' ? o?.body : undefined };
      P.req.push(rec);
      try {
        const r = await of(u, o);
        rec.ms = performance.now() - rec.at; rec.status = r.status; rec.cache = r.headers.get('X-Cache') ?? undefined;
        if (kind === 'llm') r.clone().json().then((d) => { rec.inTok = d.usage?.prompt_tokens; rec.outTok = d.usage?.completion_tokens; rec.ms = performance.now() - rec.at; }).catch(() => {});
        return r;
      } catch (e) { rec.ms = performance.now() - rec.at; rec.err = String(e?.message ?? e).slice(0, 80); throw e; }
    };
  }, `http://127.0.0.1:${LPORT}/v1`, `http://127.0.0.1:${VPORT}`);
  await page.setViewport({ width: 1920, height: 1080 });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`); });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  results.machine.gpu = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'), x = gl?.getExtension('WEBGL_debug_renderer_info'); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
  results.machine.cpu = execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_Processor).Name"').toString().trim();
  results.machine.ram = execSync('powershell -NoProfile -Command "[math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory/1GB)"').toString().trim() + ' GB';
  console.log(`drawn by: ${results.machine.gpu}`);

  // the reference settlement, as the player makes it
  await page.evaluate(() => [...document.querySelectorAll('#title-btns button')].find((b) => /new|create/i.test(b.textContent)).click());
  await page.waitForSelector('[data-preset="town"]'); await page.click('[data-preset="town"]');
  await page.$eval('#nw-seed', (e) => { e.value = '42'; });
  await page.click('#nw-go');
  await page.waitForFunction(() => window.genesis?.w?.tick >= 360 && window.genesis.speed > 0, { timeout: 180000, polling: 200 });
  results.gfx = await page.evaluate(() => window.genesis.gfx.get());
  // into its street, at the live pace
  await page.evaluate(() => { const g = window.genesis; g.select({ kind: 'settlement', id: g.w.ext.mind.set }); });
  await page.click('#views [data-view="settlement"]');
  await page.click('#sp-live');
  await wait(8000);

  const sysOf = (a, b) => {
    const S = samples.filter((s) => s.at >= a && s.at <= b);
    if (S.length < 2) return {};
    const grp = (p) => (p.tag === 'page' ? 'browser' : p.name === 'llama-server.exe' ? 'model' : p.tag === 'voice' ? 'voices' : undefined);
    const mem = { browser: [], model: [], voices: [] }, cpu = {};
    for (const s of S) { const m = { browser: 0, model: 0, voices: 0 }; for (const p of s.p) { const k = grp(p); if (k) m[k] += p.ws; } for (const k in m) mem[k].push(m[k] / 2 ** 20); }
    const first = S[0], last = S.at(-1), secs = (last.at - first.at) / 1000;
    for (const k of ['browser', 'model', 'voices']) {
      const t = (s) => s.p.filter((p) => grp(p) === k).reduce((x, p) => x + p.cpu, 0);
      cpu[k] = r1((t(last) - t(first)) / 1e7 / secs * 100); // per cent of one core
    }
    // GPU engines by adapter: the one the model's process uses is the NVIDIA, the browser's the Intel
    const eng = {}, owner = {};
    const ids = new Map(); for (const p of last.p) ids.set(p.id, grp(p));
    for (const s of S) for (const c of s.c) {
      const m = /pid_(\d+)_luid_(0x[0-9a-f]+_0x[0-9a-f]+).*engtype_(\w+)/i.exec(c.k);
      if (!m) continue;
      const key = `${m[2]}:${m[3]}`; eng[key] = (eng[key] ?? 0) + c.v / S.length;
      const who = ids.get(Number(m[1])); if (who) owner[m[2]] = who === 'model' ? 'NVIDIA (the model)' : owner[m[2]] ?? 'Intel (the browser)';
    }
    const gpu = {};
    for (const [k, v] of Object.entries(eng)) { const [l, e] = k.split(':'); const name = owner[l] ?? l; gpu[name] ??= {}; gpu[name][e] = r1(v); }
    const adm = {};
    for (const s of S) for (const c of s.c) { const m = /gpu adapter memory\((luid_)?(0x[0-9a-f]+_0x[0-9a-f]+)[^)]*\)\\(dedicated|shared) usage/i.exec(c.k); if (m) { const k = `${owner[m[2]] ?? m[2]} ${m[3]}`; adm[k] = Math.max(adm[k] ?? 0, c.v / 2 ** 20); } }
    const total = S.flatMap((s) => s.c.filter((c) => /processor\(_total\)/i.test(c.k)).map((c) => c.v));
    const nv = S.map((s) => s.nv.split(',').map(Number)).filter((x) => x.length === 2 && x.every(Number.isFinite));
    return {
      memMB: Object.fromEntries(Object.entries(mem).map(([k, v]) => [k, { mean: Math.round(mean(v)), max: Math.round(Math.max(...v)) }])),
      cpuPctOfCore: cpu, cpuTotalPct: r1(mean(total)),
      gpuEnginePct: gpu, gpuMemMB: Object.fromEntries(Object.entries(adm).map(([k, v]) => [k, Math.round(v)])),
      nvidia: { utilPct: r1(mean(nv.map((x) => x[0]))), utilMax: Math.max(...nv.map((x) => x[0])), memMB: Math.max(...nv.map((x) => x[1])) },
    };
  };

  /** One way of watching: `set` the settings, `gfx` the graphics; the day from `hour`, for `secs` seconds. */
  const scenario = async (name, set, gfx, secs = SECS, hour = 8, speech = false) => {
    await page.evaluate((s, gf) => { const g = window.genesis; g.applySettings({ ...g.settings, ...s }); if (gf) g.gfx.apply(gf); }, set, gfx);
    await page.evaluate((a) => { window.genesis.acc = a; }, accOf(hour));
    await page.evaluate((on) => {
      const g = window.genesis; clearInterval(window.__say); let i = 0;
      const who = g.w.ext.mind.minds.filter((m) => m.awake).map((m) => m.id), n = Math.round(performance.now());
      if (on) window.__say = setInterval(() => { if (g.aloud.queue.length < 2) { i++; g.aloud.say(g.w, who[i % who.length], `This is line ${n + i}, said by one of the people of the town while the others go about their work.`, 'say'); } }, 250);
    }, speech);
    await wait(4000);
    const before = await page.evaluate(() => {
      const g = window.genesis, P = window.__perf; P.frames = []; P.long = []; P.on = true;
      const M = g.w.ext.mind;
      return { t: performance.now(), tick: g.w.tick, acc: g.acc, convs: M.convs.length, heap: performance.memory?.usedJSHeapSize, voice: { ...g.aloud.stats, waitMs: undefined } };
    });
    const wall0 = Date.now(), heap = [], live = [];
    for (let s = 0; s < secs; s += 5) {
      await wait(5000);
      const x = await page.evaluate(() => { const g = window.genesis, M = g.w.ext.mind; return { heap: performance.memory?.usedJSHeapSize, hour: g.hour, live: M.convs.filter((v) => v.live).map((v) => ({ id: v.id, n: v.lines.length, h0: v.lines[0]?.h })), waiting: g.muse?.service?.stats?.waiting }; });
      heap.push(x.heap); live.push(x);
    }
    const wall1 = Date.now();
    const after = await page.evaluate((b) => {
      const g = window.genesis, P = window.__perf; P.on = false;
      const M = g.w.ext.mind, fr = P.frames, dt = fr.slice(1).map((t, i) => t - fr[i]);
      const own = M.convs.filter((v) => v.id > 0 && v.kind === 'own' && M.convs.indexOf(v) >= b.convs - 50 && v.lines.some((l) => l.h !== undefined)).slice(-40)
        .map((v) => ({ id: v.id, live: v.live, t: v.t, hs: v.lines.map((l) => l.h), fin: v.fin, n: v.lines.length }));
      const req = P.req.filter((r) => r.ms !== undefined && r.at + r.ms >= b.t).map((r) => ({ kind: r.kind, ms: r.ms, status: r.status, cache: r.cache, inTok: r.inTok, outTok: r.outTok, err: r.err }));
      const st = g.muse?.service?.stats;
      return { dt, long: P.long, t: performance.now(), tick: g.w.tick, acc: g.acc, heap: performance.memory?.usedJSHeapSize, own, req, service: st && { ...st }, voice: { ...g.aloud.stats, waitMs: g.aloud.stats.waitMs.slice(-50) }, figures: { ...g.r.life?.counts }, scale: g.r.stats?.scale };
    }, before);
    const dt = after.dt, secsW = (after.t - before.t) / 1000;
    const days = after.tick - before.tick + (after.acc - before.acc);
    const llm = after.req.filter((r) => r.kind === 'llm' && r.status === 200), tts = after.req.filter((r) => r.kind === 'tts' && r.status === 200);
    const gaps = after.own.flatMap((v) => v.hs.slice(1).map((h, i) => (h - v.hs[i] + 24) % 24)).filter((x) => Number.isFinite(x));
    const res = {
      name, secs: r1(secsW), gfx: gfx ?? null,
      frames: { n: dt.length, fps: r1(1000 / mean(dt)), low1: r1(1000 / mean([...dt].sort((a, b) => b - a).slice(0, Math.max(1, Math.round(dt.length / 100))))), p50: r1(pct(dt, 0.5)), p95: r1(pct(dt, 0.95)), p99: r1(pct(dt, 0.99)), max: r1(Math.max(...dt)), over50: dt.filter((x) => x > 50).length, over100: dt.filter((x) => x > 100).length },
      longTasks: { n: after.long.length, ms: Math.round(after.long.reduce((a, b) => a + b, 0)), max: r1(Math.max(0, ...after.long)) },
      world: { days: r1(days), daysPerMin: r1(days / secsW * 60), expected: r1(60 / 120) },
      model: llm.length ? { answers: llm.length, failed: after.req.filter((r) => r.kind === 'llm' && r.status !== 200).length, p50: Math.round(pct(llm.map((r) => r.ms), 0.5)), p95: Math.round(pct(llm.map((r) => r.ms), 0.95)), max: Math.round(Math.max(...llm.map((r) => r.ms))), outTokPerS: r1(llm.reduce((a, r) => a + (r.outTok ?? 0), 0) / (llm.reduce((a, r) => a + r.ms, 0) / 1000)), inTok: Math.round(mean(llm.map((r) => r.inTok ?? 0))), outTok: Math.round(mean(llm.map((r) => r.outTok ?? 0))), service: after.service && { ok: after.service.ok, refused: after.service.refused, lapsed: after.service.lapsed, waiting: after.service.waiting } } : null,
      speech: after.req.some((r) => r.kind === 'tts') ? { lines: tts.length, made: tts.filter((r) => r.cache !== 'hit').length, failed: after.req.filter((r) => r.kind === 'tts' && r.status !== 200).length, p50: Math.round(pct(tts.map((r) => r.ms), 0.5)), p95: Math.round(pct(tts.map((r) => r.ms), 0.95)), max: Math.round(Math.max(...tts.map((r) => r.ms))), voice: { asked: after.voice.asked - before.voice.asked, made: after.voice.made - before.voice.made, cached: after.voice.cached - before.voice.cached, dropped: after.voice.dropped - before.voice.dropped, far: after.voice.far - before.voice.far, browser: after.voice.browser - before.voice.browser } } : null,
      talks: after.own.length ? { own: after.own.length, lines: after.own.reduce((a, v) => a + v.n, 0), gapHoursP50: r1(pct(gaps, 0.5)), gapHoursMax: r1(Math.max(...gaps)), liveAtEnd: after.own.filter((v) => v.live).length, lateLines: after.own.flatMap((v) => v.hs).filter((h) => h >= 22 || h < 5).length } : null,
      heapMB: { start: Math.round(before.heap / 2 ** 20), end: Math.round(after.heap / 2 ** 20), max: Math.round(Math.max(...heap) / 2 ** 20) },
      sys: sysOf(wall0, wall1),
      queue: live.map((x) => x.waiting ?? 0),
    };
    results.scenarios.push(res);
    writeFileSync(`${out}/perf.json`, JSON.stringify(results, null, 1)); // kept as it goes, should the machine go down
    console.log(`\n── ${name}`);
    console.log(`   frames  ${res.frames.fps} fps (1% low ${res.frames.low1}); p50 ${res.frames.p50} p95 ${res.frames.p95} p99 ${res.frames.p99} max ${res.frames.max} ms; ${res.frames.over50} over 50 ms; long tasks ${res.longTasks.n} (${res.longTasks.ms} ms, max ${res.longTasks.max})`);
    console.log(`   world   ${res.world.days} days in ${res.secs} s (${res.world.daysPerMin}/min; the live pace asks ${res.world.expected})`);
    if (res.model) console.log(`   model   ${res.model.answers} answers, p50 ${res.model.p50} ms, p95 ${res.model.p95}, max ${res.model.max}; ${res.model.outTokPerS} tok/s; ${res.model.inTok} in / ${res.model.outTok} out; failed ${res.model.failed}; queue ${res.queue.join(' ')}`);
    if (res.speech) console.log(`   speech  ${res.speech.lines} lines (${res.speech.made} made), p50 ${res.speech.p50} ms, p95 ${res.speech.p95}, max ${res.speech.max}; ${JSON.stringify(res.speech.voice)}`);
    if (res.talks) console.log(`   talks   ${res.talks.own} talks, ${res.talks.lines} lines; ${res.talks.gapHoursP50} game hours between lines (max ${res.talks.gapHoursMax}); ${res.talks.liveAtEnd} under way at the end; ${res.talks.lateLines} lines after 22:00`);
    console.log(`   memory  heap ${res.heapMB.start}→${res.heapMB.end} MB (max ${res.heapMB.max}); ${JSON.stringify(res.sys.memMB)}; GPU ${JSON.stringify(res.sys.gpuMemMB)}`);
    console.log(`   load    CPU ${res.sys.cpuTotalPct}% of all cores; by process (% of a core) ${JSON.stringify(res.sys.cpuPctOfCore)}; GPU engines ${JSON.stringify(res.sys.gpuEnginePct)}; nvidia-smi ${JSON.stringify(res.sys.nvidia)}`);
    return res;
  };

  const only = (process.env.ONLY ?? '').split(',').filter(Boolean);
  const want = (k) => !only.length || only.includes(k);
  if (want('rules')) await scenario('rules alone (no model, no voices)', { llm: false, speak: false });
  if (want('model')) await scenario('the model thinking (no voices)', { llm: true, speak: false });
  if (want('voices')) await scenario('the model thinking, someone always speaking', { llm: true, speak: true }, undefined, SECS, 8, true);
  if (want('stalled') && !MODEL) { stalled = true; await scenario('a model that never answers, someone always speaking', { llm: true, speak: true }, undefined, SECS, 8, true); stalled = false; }
  if (want('presets')) for (const p of ['low', 'medium', 'high']) await scenario(`the model and voices, ${p} graphics`, { llm: true, speak: true }, { preset: p }, SECS, 10, true);
  await page.evaluate((gf) => { clearInterval(window.__say); window.genesis.gfx.apply(gf); }, results.gfx);

  // speech asked again: what the voice server has on its disk is sent at once
  const bodies = (await page.evaluate(() => window.__perf.req.filter((r) => r.kind === 'tts' && r.status === 200 && r.body).map((r) => r.body))).slice(0, 20);
  if (bodies.length) {
    const ms = [];
    for (const b of bodies) { const t = performance.now(); const r = await fetch(`http://127.0.0.1:${VPORT}/speak`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: b }); await r.arrayBuffer(); ms.push({ ms: performance.now() - t, hit: r.headers.get('X-Cache') === 'hit' }); }
    results.cache = { lines: ms.length, hits: ms.filter((x) => x.hit).length, p50: r1(pct(ms.map((x) => x.ms), 0.5)), max: r1(Math.max(...ms.map((x) => x.ms))) };
    console.log(`\n── speech asked again: ${results.cache.hits} of ${results.cache.lines} from the cache, p50 ${results.cache.p50} ms, max ${results.cache.max} ms`);
  }
  results.errors = errors;
  console.log(errors.length ? `\nerrors:\n${errors.slice(0, 10).join('\n')}` : '\nno errors');
} finally {
  writeFileSync(`${out}/perf.json`, JSON.stringify(results, null, 1));
  writeFileSync(`${out}/llama.log`, llog.slice(-20000)); writeFileSync(`${out}/voice.log`, vlog.slice(-20000));
  await browser.close();
  for (const p of [server, llama, voice, sampler]) if (p) kill(p.pid);
  writeFileSync(`${out}/samples.json`, JSON.stringify(samples.slice(-3)));
  fake?.closeAllConnections(); fake?.close();
}
process.exit(0);
