// Long-run balance report: `npm run balance -- [years] [seeds] [aggression]`
// Runs several seeds for many years and prints decade summaries of the
// quantities that tend to drift out of balance (food hoards, happiness,
// wealth inequality, extinction, war frequency), plus warnings.
import { createWorld, type World } from '../src/sim/world';
import { DAYS_PER_YEAR } from '../src/sim/types';

const years = +(process.argv[2] ?? 200);
const seeds = (process.argv[3] ?? '11,22,33,44').split(',').map(Number);
const aggression = process.argv[4] !== undefined ? +process.argv[4] : undefined; // 0 peaceful … 2 warlike

function gini(xs: number[]) {
  if (!xs.length) return 0;
  const a = xs.map((x) => Math.max(0, x)).sort((p, q) => p - q);
  let cum = 0, sum = 0;
  for (let i = 0; i < a.length; i++) { cum += a[i] * (i + 1); sum += a[i]; }
  return sum ? (2 * cum) / (a.length * sum) - (a.length + 1) / a.length : 0;
}

function snapshot(w: World) {
  const n = Math.max(1, w.citizens.length);
  let food = 0, happy = 0, hungry = 0, idle = 0, adults = 0;
  for (const s of w.settlements) food += s.stock.food;
  for (const c of w.citizens) {
    happy += c.happy;
    if (c.hunger > 0.45) hungry++;
    if (c.prof !== 'child' && c.prof !== 'elder') { adults++; if (c.prof === 'idle') idle++; }
  }
  const live = w.factions.filter((f) => !f.dead);
  let wars = 0;
  for (const f of live) for (const k in f.relations) if (f.relations[k].state === 'war' && f.id < +k) wars++;
  return {
    pop: w.citizens.length, sets: w.settlements.length, facs: live.length, wars,
    foodPC: food / n, happy: happy / n, hungry: hungry / n, idle: adults ? idle / adults : 0,
    gini: gini(w.citizens.map((c) => c.wealth)), techs: Math.max(0, ...live.map((f) => f.techs.length)),
  };
}

const warnings: string[] = [];
const finals: ReturnType<typeof snapshot>[] = [];
for (const seed of seeds) {
  const w = createWorld({ name: 'Balance', seed, width: 176, height: 110, tribes: 7, seaLevel: 0, disasterRate: 1, plagueRate: 1, fertility: 1, ...(aggression !== undefined ? { aggression } : {}) });
  const t0 = performance.now();
  console.log(`\nseed ${seed}`);
  console.log('  year   pop  sets facs wars foodPC happy hungry idle  gini techs');
  let happyHigh = 0, foodHigh = 0;
  for (let y = 1; y <= years; y++) {
    for (let d = 0; d < DAYS_PER_YEAR; d++) w.step();
    if (w.citizens.length === 0) { warnings.push(`seed ${seed}: extinction in year ${y}`); break; }
    if (y % 10 === 0) {
      const s = snapshot(w);
      if (s.happy > 0.72) happyHigh++;
      if (s.foodPC > 40) foodHigh++;
      console.log(`  ${String(y).padStart(4)} ${String(s.pop).padStart(5)} ${String(s.sets).padStart(5)} ${String(s.facs).padStart(4)} ${String(s.wars).padStart(4)} ` +
        `${s.foodPC.toFixed(1).padStart(6)} ${s.happy.toFixed(2).padStart(5)} ${s.hungry.toFixed(2).padStart(6)} ${s.idle.toFixed(2).padStart(4)} ${s.gini.toFixed(2).padStart(5)} ${String(s.techs).padStart(5)}`);
    }
  }
  const s = snapshot(w);
  finals.push(s);
  if (happyHigh >= years / 20) warnings.push(`seed ${seed}: happiness above 0.72 for most decades`);
  if (foodHigh >= years / 20) warnings.push(`seed ${seed}: food hoards above 40/person for most decades`);
  console.log(`  (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
}
const avg = (k: keyof ReturnType<typeof snapshot>) => finals.reduce((a, s) => a + (s[k] as number), 0) / Math.max(1, finals.length);
console.log(`\nfinal averages: pop ${avg('pop').toFixed(0)}, foodPC ${avg('foodPC').toFixed(1)}, happy ${avg('happy').toFixed(2)}, hungry ${avg('hungry').toFixed(2)}, gini ${avg('gini').toFixed(2)}, peoples ${avg('facs').toFixed(1)}`);
console.log(warnings.length ? 'WARNINGS:\n  ' + warnings.join('\n  ') : 'no balance warnings');
