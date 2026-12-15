// Long-run political history: what emerged, how often. Usage: npx tsx tools/politics-report.ts [years] [seeds...]
import { createWorld } from '../src/sim/world';
import { DAYS_PER_YEAR } from '../src/sim/types';
import { govForm } from '../src/sim/politics';
import { lawOf } from '../src/sim/statecraft';

const years = +(process.argv[2] ?? 200);
const seeds = process.argv.slice(3).map(Number);
if (!seeds.length) seeds.push(11, 22, 33);
const KINDS: [string, RegExp][] = [
  ['war declared', /declared war/], ['civil war', /Civil war!/], ['independence', /declared independence/], ['revolt split', /rose in revolt/],
  ['revolution', /Revolution in/], ['coup', /Coup in the/], ['coup failed', /coup of .* failed/], ['plot exposed', /plot against .* was uncovered/],
  ['election', /held an election/], ['voted out', /voted out/], ['reform', /became a (monarchy|republic|theocracy)/], ['royal match', /A royal match/],
  ['claim', /claims the throne/], ['claim pressed', /resolved to press the claim/], ['claim won', /won the throne of/], ['pact', /signed a trade pact/],
  ['pact lapsed', /trade pact .* lapsed/], ['spy caught', /spy of the .* was caught/], ['tech stolen', /stole the secrets/], ['sabotage', /Saboteurs/],
  ['succession crisis', /Succession crisis/], ['peace', /Peace between/], ['conquest', /has fallen to the/], ['faction fell', /has fallen\. Its people/],
];
for (const seed of seeds) {
  const w = createWorld({ name: 'P', seed, width: 176, height: 110, tribes: 8, seaLevel: 0, disasterRate: 1, plagueRate: 1, fertility: 1 });
  const counts: Record<string, number> = {};
  const samples: Record<string, string> = {};
  const log = w.log.bind(w);
  (w as any).log = (...a: Parameters<typeof w.log>) => {
    const e = log(...a);
    for (const [k, re] of KINDS) if (re.test(e.txt)) { counts[k] = (counts[k] ?? 0) + 1; samples[k] ??= `Y${Math.floor(w.tick / DAYS_PER_YEAR) + 1} ${e.txt}${e.causes?.length ? `  [${e.causes.length} cause(s)]` : ''}`; }
    return e;
  };
  const t0 = performance.now();
  for (let i = 0; i < years * DAYS_PER_YEAR; i++) w.step();
  const live = w.factions.filter((f) => !f.dead);
  console.log(`\n=== seed ${seed}: ${years}y in ${((performance.now() - t0) / 1000).toFixed(1)}s · pop ${w.citizens.length} · ${live.length} states alive of ${w.factions.length} ever`);
  console.log(Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(' · '));
  console.log('forms', live.map((f) => `${f.name} [${govForm(f)}/${lawOf(f)}${f.blocs?.length ? ` support ${(f.blocs.reduce((a, b) => a + b.power * b.mood, 0)).toFixed(2)}` : ''}]`).join('; '));
  const ds = w.ext.dynasties.slice().sort((a, b) => b.reigns.length - a.reigns.length).slice(0, 4);
  console.log('houses', ds.map((d) => `${d.name}: ${d.reigns.length} reigns, prestige ${d.prestige.toFixed(0)} (${Array.from(new Set(d.reigns.map((r) => r.how))).slice(0, 4).join('; ')})`).join(' | '));
  const wr = w.ext.wars;
  const fought = wr.filter((r) => r.battles.length > 0);
  console.log(`wars recorded ${wr.length}: ${fought.length} with battles, ${wr.reduce((a, r) => a + r.battles.length, 0)} battles, ${wr.reduce((a, r) => a + r.dead[0] + r.dead[1], 0)} dead, ${wr.filter((r) => r.conquests.length).length} with conquests, ${wr.filter((r) => r.winner !== undefined).length} decided`);
  console.log('plots active', w.ext.plots.length, 'claims', w.ext.claims.length, 'separatist towns', w.settlements.filter((s) => s.separatism > 0.4).length);
  for (const [k, s] of Object.entries(samples)) console.log(`  ${k.padEnd(18)} ${s.slice(0, 190)}`);
}
