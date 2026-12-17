// A lives world run with no language model: what the rules alone make of people's lives.
// npx tsx tools/human-probe.ts [days] [seed]
import { createWorld } from '../src/sim/world';
import { AIM_TEXT } from '../src/sim/mind/ambitions';
import { shiftsText } from '../src/sim/mind/psyche';

const days = +(process.argv[2] ?? 360), seed = +(process.argv[3] ?? 11);
const w = createWorld({ name: 'Probe', seed, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 20, lives: true });
const t0 = Date.now();
for (let i = 0; i < days; i++) w.step();
const M = w.ext.mind!;
const live = M.minds.filter((m) => w.cById.has(m.id));
const st: Record<string, number> = {}, logk: Record<string, number> = {};
for (const m of live) for (const S of Object.values(m.soc)) { if (S.st) st[S.st] = (st[S.st] ?? 0) + 1; for (const l of S.log ?? []) logk[l.k] = (logk[l.k] ?? 0) + 1; }
const aims: Record<string, number> = {};
for (const m of M.minds) for (const a of m.aims ?? []) aims[`${a.k}:${a.st}`] = (aims[`${a.k}:${a.st}`] ?? 0) + 1;
console.log(`${days} days in ${((Date.now() - t0) / 1000).toFixed(1)} s; ${live.length} living minds`);
console.log('ties now:', st);
console.log('what made them:', logk);
console.log('aims:', aims);
console.log('pledges:', (M.pledges ?? []).length, 'secrets:', (M.secrets ?? []).map((s) => s.k).join(','));
console.log('mourning:', live.filter((m) => m.mourn).length, '; shifts:', live.reduce((a, m) => a + (m.psy?.log.length ?? 0), 0));
console.log('weddings:', w.events.filter((e) => /were wed/.test(e.txt)).map((e) => `${e.t}: ${e.txt}`).join('\n  '));
for (const m of live.slice(0, 4)) {
  const c = w.cById.get(m.id)!;
  console.log(`\n${c.name} ${c.surname}: ${m.psy?.identity}`);
  console.log('  aims:', (m.aims ?? []).map((a) => `${AIM_TEXT[a.k]} [${a.st}, ${a.prog.toFixed(2)}${a.out ? `: ${a.out}` : ''}]`).join('; '));
  console.log('  changed:', m.psy ? shiftsText(m.psy, 3).join(' | ') : '');
  console.log('  ties:', Object.entries(m.soc).filter(([, S]) => S.st).map(([k, S]) => `${w.cById.get(+k)?.name ?? k} ${S.st}`).join(', '));
}
console.log('\nfeed sample:'); for (const f of M.feed.filter((f) => /trust|courting|friend|rival|speaking|gone|stopped hoping|set out|drawn|drifted/.test(f.txt)).slice(-14)) console.log(`  ${f.t} ${w.cById.get(f.who)?.name ?? f.who}: ${f.txt}`);
