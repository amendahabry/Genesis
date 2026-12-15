# GENESIS

An autonomous civilization simulator that runs entirely in the browser. A world is generated procedurally, then left to its people: they farm, trade, marry, quarrel, pray, migrate, found towns and empires, wage war and invent things. Nobody tells them to. You watch, inspect anything, and nudge the world with natural or divine powers.

No servers or AI APIs are involved. Everything is local, deterministic, seeded TypeScript.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/ (works from any path)
npm run headless -- 150 777 -v   # simulate 150 years of seed 777 in the terminal
node tools/browser-test.mjs <outdir> 20   # end-to-end browser smoke test + screenshots (needs Edge)
```

## What is simulated

- **World**: continents, islands, mountains, rivers and lakes come from Perlin noise. There are 12 biomes. Fertility, forests, game, fish, stone and ore are tracked per tile and regrow over time. Climate drifts and produces droughts. Floods, wildfires and earthquakes occur.
- **Citizens**: each person has 9 traits (inherited from parents with mutation), 6 skills that grow with practice, and needs for food, health and happiness. Each also has a goal, decaying memories, up to 16 relationships, a faith and a life history.
  - Decisions use utility AI. People pick professions by expected income, local shortage and aptitude, then choose work tiles, trade routes, partners, migrations and revolts the same way.
  - Death follows Gompertz mortality, plus starvation, plague, war, violence and disasters. The dead are archived and remain inspectable.
- **Economy**: each settlement runs a market where prices float with stock against demand. Money is minted when goods are sold and taxed by rulers, and it pays wages for soldiers, scholars and priests.
  - Settlements build houses, granaries, workshops, temples, libraries, walls and more from materials bought on the market.
  - Merchants carry goods between towns and spread ideas, faith and disease along the way.
- **Society**: crowding and ambition push groups to migrate and found colonies, which may break away as new peoples.
  - Pious, charismatic people found religions after hardship. Plagues emerge in crowded towns and travel with traders.
  - Families pass on wealth. Grief, feuds and revenge carry through memories.
- **Politics**: factions have rulers, succession and succession crises, titles (Tribe → Chiefdom → Kingdom → Empire) and government forms. Culture drifts, and a language drifts with it.
  - Opinions between factions come from trade, shared faith, cultural similarity, border friction, land hunger and xenophobia. These lead to wars, alliances, truces, tribute and unions.
  - Armies march, fight battles and conquer towns. Unhappy towns revolt or secede.
- **Technology**: 28 discoveries across 6 eras. Research is driven by scholars and a faction's needs, and each discovery modifies production, health, war and more.

Historic moments such as golden ages, collapses, new faiths and great battles are detected from what actually happens. None are scripted.

## Interface

- **Map modes**: Terrain, Political, Faith, Mood, Fertility, Resources and Trade.
- **Inspection**: click anything to inspect it, and follow links through people, towns and peoples.
- **Time controls**: speed buttons, or keys `Space` and `1`–`5`.
- **Dialogs**: the living-history feed, a searchable chronicle, historical charts, the technology tree and a diplomacy matrix.
- **Saving**: autosave plus named save slots in IndexedDB (gzipped), with `.genesis` file export and import.
- **Powers**: 16 powers, from blessing land and rain to meteors, plague and founding a new tribe.
- **Help**: press `H` for help and the shortcut list.

## Architecture

```
src/core     rng (seeded, serializable), noise, utils
src/sim      pure simulation, no DOM: runs in the browser or headless
  worldgen   terrain + tile struct-of-arrays (typed arrays)
  world      World state, step order, births/deaths, logging
  citizens   per-person daily update and utility-AI decisions
  economy    markets, territory, construction, governance
  society    migration, religion, plague
  politics   diplomacy, war, succession, research, titles
  environment, tech, names (procedural languages), stats, powers, serialize
src/render   Canvas 2D: cached per-pixel terrain painter (incremental), overlays, entities
src/ui       vanilla-TS app shell, inspector panels, modals, charts, storage
```

1 tick is 1 day, and a year has 4 seasons of 30 days. The sim runs in a time-budgeted loop, at roughly 300–400 days per second for a few hundred people.
