// Long-run report on individual lives: crime, careers, schooling, homes, dreams, a sample biography.
// Usage: npx tsx tools/people-report.ts [seed] [years]
import { createWorld } from '../src/sim/world';
import { biography } from '../src/sim/biography';
import { socialClass, CLASSES, bestRank } from '../src/sim/persona';
import { DAYS_PER_YEAR } from '../src/sim/types';

const seed = +(process.argv[2] ?? 777), years = +(process.argv[3] ?? 100);
const w = createWorld({ name: 'R', seed, width: 176, height: 110, tribes: 7, seaLevel: 0, disasterRate: 1, plagueRate: 1, fertility: 1 });
const t0 = performance.now();
for (let i = 0; i < years * DAYS_PER_YEAR; i++) w.step();
const ms = performance.now() - t0;
const tally = (xs: (string | number)[]) => { const m: Record<string, number> = {}; for (const x of xs) m[String(x)] = (m[String(x)] ?? 0) + 1; return m; };
const adults = w.citizens.filter((c) => c.prof !== 'child');
console.log(`seed ${seed}, ${years}y in ${(ms / 1000).toFixed(1)}s · pop ${w.citizens.length} · towns ${w.settlements.length}`);
console.log('sentences', tally(w.ext.crimeLog.map((e) => e.sentence.replace(/\d+ /, 'N '))));
console.log('crimes', tally(w.ext.crimeLog.map((e) => e.crime)), 'jailed now', adults.filter((c) => c.jailUntil > w.tick).length);
console.log('education', tally(adults.map((c) => c.edu)));
console.log('rank', tally(adults.map((c) => bestRank(c))), 'estate', tally(adults.map((c) => c.estate)));
console.log('class', tally(adults.map((c) => CLASSES[socialClass(w, c)])));
console.log('fears', tally(adults.map((c) => c.fear)));
console.log('dreams', tally(adults.map((c) => c.ambition?.k ?? '-')), 'fulfilled', adults.filter((c) => c.ambition?.done).length, 'failed', adults.filter((c) => c.ambition?.failed).length);
const dead = Array.from(w.archive.values()).filter((a) => a.ambition?.done).length;
console.log('archived', w.archive.size, 'dead with fulfilled dreams', dead);
const star = adults.slice().sort((a, b) => b.renown - a.renown)[0];
console.log('\n' + biography(w, star.id).join('\n\n'));
const ancient = Array.from(w.archive.values()).sort((a, b) => b.renown - a.renown)[0];
if (ancient) console.log('\n— ' + biography(w, ancient.id).join('\n\n'));
const q = (xs: number[]) => { const s = xs.slice().sort((a, b) => a - b); return [0.1, 0.25, 0.5, 0.75, 0.9, 0.99].map((p) => Math.round(s[Math.floor(p * (s.length - 1))])); };
console.log('\nwealth q10..q99', q(adults.map((c) => c.wealth)), 'avgWealth towns', q(w.settlements.map((s) => s.avgWealth ?? 0)));
console.log('top skill q', q(adults.map((c) => Math.max(c.skills.farm, c.skills.craft, c.skills.war, c.skills.lore, c.skills.trade))));
