// Writes the fixed worlds and camera positions of the visual gallery (tools/gfx-gallery.mjs), so that
// screenshots before and after a renderer change show the same places on the same dates.
//   npx tsx tools/make-gallery.ts [dir]
// Worlds:
//   summer  an organic history: seed 9001, 150 years, mid-summer
//   winter  the same world 60 days later, in deep winter
//   staged  a test fixture, not a history: the summer world with its realms given the technologies of
//           successive eras and its largest towns filled with people and buildings, to show dense cities
//           and every era's architecture side by side
import fs from 'node:fs';
import { createWorld, type World } from '../src/sim/world';
import { serializeWorld } from '../src/sim/serialize';
import { TECHS, eraOf } from '../src/sim/tech';
import { Biome, isWater, DAYS_PER_YEAR } from '../src/sim/types';

const dir = process.argv[2] ?? 'test-output/gallery';
fs.mkdirSync(dir, { recursive: true });

const w = createWorld({ name: 'Gallery', seed: 9001, width: 176, height: 110, tribes: 7, seaLevel: 0, fertility: 1, disasterRate: 1, plagueRate: 1 });
const until = (t: number) => { while (w.tick < t) w.step(); };
until(149 * DAYS_PER_YEAR + 45); // year 150, mid-summer
const summer = serializeWorld(w);

/** The best tile by a score, over land or water. */
function best(world: World, score: (i: number) => number): { x: number; y: number } {
  const T = world.T;
  let bi = 0, bs = -Infinity;
  for (let i = 0; i < T.N; i++) { const s = score(i); if (s > bs) { bs = s; bi = i; } }
  return { x: (bi % T.W) + 0.5, y: Math.floor(bi / T.W) + 0.5 };
}
/** How many tiles within r of i satisfy a test. */
function around(world: World, i: number, r: number, test: (j: number) => boolean) {
  const T = world.T, x = i % T.W, y = Math.floor(i / T.W);
  let n = 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const j = T.idx(x + dx, y + dy); if (T.inb(x + dx, y + dy) && test(j)) n++; }
  return n;
}
const towns = (world: World) => world.settlements.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0) || a.id - b.id);

function spots(world: World) {
  const T = world.T;
  const big = towns(world)[0];
  const nearTown = (i: number) => { const x = i % T.W, y = Math.floor(i / T.W); return Math.min(...world.settlements.map((s) => Math.hypot(s.x - x, s.y - y))); };
  const ocean = (j: number) => T.biome[j] === Biome.Ocean || T.biome[j] === Biome.DeepOcean;
  return {
    big: { x: big.x, y: big.y, name: big.name },
    mountains: best(world, (i) => T.biome[i] === Biome.Mountains || T.biome[i] === Biome.Snow ? around(world, i, 4, (j) => T.biome[j] === Biome.Mountains || T.biome[j] === Biome.Snow) + around(world, i, 6, (j) => !isWater(T.biome[j]) && T.biome[j] !== Biome.Mountains) * 0.3 : -1),
    coast: best(world, (i) => T.land(i) && around(world, i, 1, ocean) > 0 ? around(world, i, 5, ocean) * 0.5 + around(world, i, 5, (j) => T.land(j)) * 0.5 - nearTown(i) * 1.5 : -Infinity),
    forest: best(world, (i) => T.land(i) && T.wood[i] > 0.5 ? around(world, i, 3, (j) => T.wood[j] > 0.5) - nearTown(i) * 0.2 : -1),
    river: best(world, (i) => T.river[i] && T.land(i) ? around(world, i, 4, (j) => !!T.river[j]) + around(world, i, 4, (j) => T.cult[j] > 0.25) * 0.4 : -1),
  };
}
const sumSpots = spots(w);

until(149 * DAYS_PER_YEAR + 105); // the same year, deep winter
const winter = serializeWorld(w);
const winSpots = spots(w);
// the heaviest rain in either season (the rain field is the simulation's own)
const rainiest = (world: World) => { let b = { x: 0, y: 0, rain: 0 }; for (let y = 2; y < world.T.H - 2; y += 2) for (let x = 2; x < world.T.W - 2; x += 2) { const r = world.rainAt(x, y); if (r > b.rain && world.T.land(world.T.idx(x, y))) b = { x, y, rain: r }; } return b; };
const storm = rainiest(w);

// the staged fixture: the winter world back at summer is not possible, so stage from a fresh copy of summer
const { deserializeWorld } = await import('../src/sim/serialize');
const st = deserializeWorld(summer);
const alive = st.factions.filter((f) => !f.dead && f._settlements?.length).sort((a, b) => a.id - b.id);
const eraCaps: { era: number; x: number; y: number; name: string; realm: string }[] = [];
// the first six realms are set to exactly the eras 0 to 5 (later knowledge removed); the rest keep their own
alive.slice(0, 6).forEach((f, era) => {
  f.techs = f.techs.filter((id) => (TECHS.find((t) => t.id === id)?.era ?? 0) <= era);
  for (const t of TECHS) if (t.era <= era && !f.techs.includes(t.id)) f.techs.push(t.id);
  f.research.tech = null;
  const cap = st.sById.get(f.capital) ?? f._settlements![0];
  // fill the capital: people, houses and the era's buildings
  const target = 60 + era * 70;
  let have = st.citizens.filter((c) => c.home === cap.id).length;
  while (have < target) { const c = st.spawnAdult(cap.x + st.rng.range(-2, 2), cap.y + st.rng.range(-2, 2), f, cap.id); c.religion = f.religion; have++; }
  const want: string[] = ['granary', 'workshop', 'market', 'temple', 'library', 'barracks', 'walls', 'aqueduct'].slice(0, 2 + era + (era >= 3 ? 2 : 0));
  for (const b of want) if (!cap.buildings.some((x) => x.type === b)) cap.buildings.push({ type: b as never, built: st.tick });
  const houses = Math.ceil(have / 6) - cap.buildings.filter((b) => b.type === 'house').length;
  for (let i = 0; i < houses; i++) cap.buildings.push({ type: 'house', built: st.tick });
  cap.stock.food = have * 30; cap.stock.wood = have * 3; cap.treasury = have * 6;
  eraCaps.push({ era: eraOf(f.techs), x: cap.x, y: cap.y, name: cap.name, realm: f.name });
});
st.territoryDirty = true;
for (let i = 0; i < 5; i++) st.step();
const staged = serializeWorld(st);
const dense = towns(st)[0];

fs.writeFileSync(`${dir}/summer.json`, summer);
fs.writeFileSync(`${dir}/winter.json`, winter);
fs.writeFileSync(`${dir}/staged.json`, staged);

// the scenes: a world, a camera (tile coordinates, zoom in screen pixels per tile, 'fit' for the whole map;
// at 1920 pixels across, zoom 10 shows 192 tiles, 28 about 70, 96 twenty: a street)
// and, for renderers that have one, an hour of the day (noon when not given)
const S = (name: string, world: string, x: number | 'fit', y: number, zoom: number | 'fit', extra: Record<string, unknown> = {}) => ({ name, world, x, y, zoom, ...extra });
const B = sumSpots.big, WB = winSpots.big;
const scenes = [
  S('01-world', 'summer', 'fit', 0, 'fit'),
  S('02-kingdom', 'summer', B.x, B.y, 10),
  S('03-town', 'summer', B.x, B.y, 28),
  S('04-street', 'summer', B.x, B.y, 96),
  S('05-mountains', 'summer', sumSpots.mountains.x, sumSpots.mountains.y, 16),
  S('06-coast', 'summer', sumSpots.coast.x, sumSpots.coast.y, 24),
  S('07-forest', 'summer', sumSpots.forest.x, sumSpots.forest.y, 32),
  S('08-river', 'summer', sumSpots.river.x, sumSpots.river.y, 24),
  S('09-night-town', 'summer', B.x, B.y, 28, { hour: 22 }),
  S('10-winter-kingdom', 'winter', WB.x, WB.y, 10),
  S('11-winter-town', 'winter', WB.x, WB.y, 28),
  S('12-storm', 'winter', storm.x, storm.y, 14),
  S('13-dense-city', 'staged', dense.x, dense.y, 28),
  S('14-dense-street', 'staged', dense.x, dense.y, 96),
  ...eraCaps.map((c) => S(`15-era${c.era}`, 'staged', c.x, c.y, 40, { era: c.era, town: c.name })),
  // milestone 4: the time of day and the weather
  S('16-dawn-kingdom', 'summer', B.x, B.y, 10, { hour: 6.4 }),
  S('17-dusk-town', 'summer', B.x, B.y, 28, { hour: 19.3 }),
  S('18-night-street', 'summer', B.x, B.y, 96, { hour: 23 }),
  S('19-night-city', 'staged', dense.x, dense.y, 28, { hour: 22.5 }),
  S('20-storm-close', 'winter', storm.x, storm.y, 24),
  S('21-storm-dusk', 'winter', storm.x, storm.y, 24, { hour: 18.8 }),
];
fs.writeFileSync(`${dir}/scenes.json`, JSON.stringify({ made: 'tools/make-gallery.ts', storm, scenes }, null, 1));
console.log(`summer: year ${Math.floor(149 + 45 / DAYS_PER_YEAR) + 1}, ${JSON.parse(summer).citizens?.length ?? '?'} people; staged eras ${eraCaps.map((c) => c.era).join(',')}; dense city ${dense.name} (${dense._pop}); storm rain ${storm.rain.toFixed(2)}`);
console.log(`${scenes.length} scenes written to ${dir}`);
