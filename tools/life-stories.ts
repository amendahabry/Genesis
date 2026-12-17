// Life stories from a live run's final world: what the record holds about each person, in order.
//   npx tsx tools/life-stories.ts <live.json> [how many] [--from <day>]
import { readFileSync } from 'node:fs';
import { deserializeWorld } from '../src/sim/serialize';
import { lifeStory } from '../src/sim/mind/society';

const a = process.argv.slice(2), i = a.indexOf('--from'), from = i >= 0 ? +a.splice(i, 2)[1] : 0;
const r = JSON.parse(readFileSync(a[0], 'utf8')) as { world: string };
const w = deserializeWorld(r.world), M = w.ext.mind!;
const told = M.minds.filter((m) => w.cById.has(m.id)).map((m) => ({ m, L: lifeStory(w, M, m.id) })).map((x) => ({ ...x, L: [x.L[0], ...x.L.slice(1).filter((l) => +(/^day (\d+)/.exec(l)?.[1] ?? 0) >= from)] })).sort((x, y) => y.L.length - x.L.length).slice(0, +(a[1] ?? 3));
for (const { L } of told) { console.log(''); for (const l of L) console.log(`  ${l}`); }
