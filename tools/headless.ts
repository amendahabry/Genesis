// Headless simulation run: `npm run headless -- [years] [seed]`
// Prints yearly summaries and timing so the simulation can be balanced and
// checked for crashes without a browser.
import { createWorld } from '../src/sim/world';
import { serializeWorld, deserializeWorld } from '../src/sim/serialize';
import { DAYS_PER_YEAR } from '../src/sim/types';
import { eraOf, ERAS } from '../src/sim/tech';

const years = +(process.argv[2] ?? 100);
const seed = +(process.argv[3] ?? 12345);
const verbose = process.argv.includes('-v');

const t0 = performance.now();
const w = createWorld({ name: 'Test', seed, width: 160, height: 100, tribes: 7, seaLevel: 0, disasterRate: 1, plagueRate: 1, fertility: 1 });
console.log(`worldgen ${(performance.now() - t0).toFixed(0)}ms, pop ${w.citizens.length}, settlements ${w.settlements.length}`);
let imp: Record<string, number> = {};
w.onEvent = (e) => {
  imp[e.cat] = (imp[e.cat] ?? 0) + 1;
  if (verbose ? e.imp >= 3 : e.imp >= 4) console.log(`  [Y${w.year}] ${e.txt}`);
};
let tSim = 0;
for (let y = 1; y <= years; y++) {
  const ts = performance.now();
  for (let d = 0; d < DAYS_PER_YEAR; d++) w.step();
  tSim += performance.now() - ts;
  if (y % 10 === 0 || y === 1) {
    const live = w.factions.filter((f) => !f.dead);
    const profs: Record<string, number> = {};
    for (const c of w.citizens) profs[c.prof] = (profs[c.prof] ?? 0) + 1;
    const st = w.stats[w.stats.length - 1];
    console.log(
      `Y${w.year} pop=${w.citizens.length} sets=${w.settlements.length} facs=${live.length} wars=${st?.wars} rels=${w.religions.filter((r) => (r.followers ?? 0) > 0).length} ` +
      `happy=${st?.happy.toFixed(2)} wealth=${st?.wealth.toFixed(1)} food=${st?.food.toFixed(0)} age=${st?.avgAge.toFixed(1)} maxTech=${st?.techs} era=${ERAS[Math.max(...live.map((f) => eraOf(f.techs)), 0)]} ` +
      `ms/yr=${(tSim / Math.min(y, 10)).toFixed(0)}`,
    );
    console.log('   profs', JSON.stringify(profs));
    console.log('   deaths', JSON.stringify(w.deathCauses), 'births', w.totals.births);
    w.deathCauses = {};
    if (verbose) for (const s of w.settlements.slice(0, 6)) console.log(`   ${s.name} pop=${s._pop} food=${s.stock.food.toFixed(0)} pf=${s.price.food.toFixed(2)} wood=${s.stock.wood.toFixed(0)} tr=${s.treasury.toFixed(0)} hap=${s.happiness.toFixed(2)} fam=${s.famine.toFixed(2)} b=${s.buildings.length} loyal=${s.loyalty.toFixed(2)} unrest=${s.unrest.toFixed(2)}`);
    const rels: string[] = [];
    for (const f of live) for (const k in f.relations) { const r = f.relations[k]; const o = w.fById.get(+k); if (o && !o.dead) rels.push(`${r.opinion.toFixed(0)}:${r.state}:${r.incidents.toFixed(1)}`); }
    console.log('   rels', rels.sort((a, b) => parseFloat(a) - parseFloat(b)).slice(0, 12).join(' '));
    const bt = [...w.borders.values()];
    console.log('   borders', bt.join(','));
    tSim = 0;
    imp = {};
  }
  if (w.citizens.length === 0) { console.log('EXTINCTION'); break; }
}
const t1 = performance.now();
const json = serializeWorld(w);
const w2 = deserializeWorld(json);
for (let d = 0; d < 30; d++) w2.step();
console.log(`save ${(json.length / 1e6).toFixed(2)}MB roundtrip ok in ${(performance.now() - t1).toFixed(0)}ms; reloaded pop ${w2.citizens.length}`);
