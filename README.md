# GENESIS

An autonomous civilization simulator that runs entirely in the browser. A world is generated procedurally, then left to its people: they farm, trade, marry, quarrel, pray, migrate, found towns and empires, wage war and invent things. Nobody tells them to. You watch, inspect anything, and nudge the world with natural or divine powers.

No servers or AI services are needed. The simulation is local, deterministic, seeded TypeScript. One town in a world can be given minds ([The Living Mind](docs/LIVING_MIND.md)); a language model on your own computer can be connected, to improve their wording or, in an Independent Minds world, to let them think, ask and talk for themselves. It is off by default.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/ (works from any path)
npm run headless -- 150 777 -v   # simulate 150 years of seed 777 in the terminal
npm test           # the test suite
node tools/browser-test.mjs <outdir> 20   # end-to-end browser smoke test + screenshots (needs Edge)
```

See [PROJECT_STATUS.md](PROJECT_STATUS.md) for every check, measured benchmarks, decisions and known limitations.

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
- **Individuals**: fears, loves and lifelong dreams formed from what people lived through; schooling, careers and honours; homes and social class; crime, trials and punishment; biographies written only from recorded events; family trees.
- **Statecraft**: ruling houses and succession laws, elections, power blocs, plots, coups, civil wars, independence movements, royal marriages, claims, trade pacts and espionage.
- **Minds** (optional): in one settlement, up to 30 people perceive, remember, wonder, talk, argue, test ideas and change their minds and their plans because of it. Each knows only what they saw, learned or were told. Ideas spread, split and turn into schools, stories and writings, and you can trace every one to its source.
- **Technology**: 28 discoveries across 6 eras. Research is driven by scholars and a faction's needs, and each discovery modifies production, health, war and more.

Historic moments such as golden ages, collapses, new faiths and great battles are detected from what actually happens. None are scripted. Events record their causes, so the History dialog can answer "why?" with a chain of real, dated events.

## Interface

- **Ways to play** (`Shift+G` / `Shift+O` / `Shift+M` / `Shift+R`): **God** with powers; **Observer** to watch; **Mortal** to live one person's life. In Mortal mode you choose their work, study, purchases, friendships, marriage, duels, elections and journeys under the world's own rules. When they die, you carry on as an heir. **Ruler** (`Shift+R`) puts you on a realm's throne. You set taxes, tithes, spending, the army and other posts, and order buildings. You appoint governors, set laws, name an heir and choose the state faith. You decide war, peace, alliances, pacts, embargoes, gifts and spies. You send the armies against the towns you choose (or hold them home), name up to three generals whose command raises or lowers the odds in battle, split an army in the field, send each part where you will and join them again, bargain over towns at the peace table, and name a spymaster who uncovers plots against you, whose leaders you can arrest, execute or pardon. The spymaster can also keep agents in two foreign courts: each season they report, with dates, the armies, soldiers, treasury, opinion of you and the ruler's health there, warn of armies marching on your towns, and find conspiracies against the foreign ruler, which you can fund in secret, at a risk. Towns comply as far as they are loyal. Elections, coups, revolts, conquest or death can end the reign.
- **Director** (`Shift+D`): an automatic camera follows the story as it happens. It cuts to the beat most worth showing, on the map or inside a town, and captions it with the world's own records and the causes it recorded. It keeps a reel of shots with pictures. You can export the reel, or the story of any span of years, as a story file for Remotion or HyperFrames (described in `docs/STORY_FORMAT.md`) and as a narration script. Nothing is written by an AI or invented.
- **Menus, tour and settings**: a title screen with Continue, an in-game menu (☰ or Esc), a welcome screen asking how to enter each new world, a short guided tour for first-time players, a first-steps card the first time you play Mortal, Ruler or Director (three things to try, each ticked only when the world shows the result), and settings for sound, autosave, motion, pop-ups and starting speed, kept in your browser.
- **Sound**: music generated in the browser from the state of the world (darker in war and famine, slower in winter, higher as the ages pass) and sounds for great events. No audio files or services.
- **Walk the streets** (`V`, or the button in a town's panel): an isometric view of one town, built from the world. It shows every household's home, the communal houses and tents, the public buildings and the building site, the fields being worked, and each person where their day takes them. The ground follows the land's height, and the town keeps off its roads and rivers. Streets lead from every door to the square. The view keeps its own hours: people walk the streets to work in the morning, come home in the evening and go indoors at night, when lit windows show who is home. Click any of them to see who and what it is.
- **Map modes**: Terrain, Political, Faith, Mood, Fertility, Resources and Trade.
- **Inspection**: click anything to inspect it, and follow links through people, towns and peoples.
- **Time controls**: speed buttons, or keys `Space` and `1`–`5`.
- **The map**: animated water, seasons, clouds and rain from the simulated weather; towns built in their era's style; caravans, marching armies, plague, famine and unrest visible on the map; smooth zoom.
- **Minds**: a live feed of thoughts and talk, a Mind page for each thinking person, speech above the map, and **Talk**, where you ask, advise, teach, argue or request as whoever you are playing.
- **Dialogs**: the living-history feed; History (`C`: chronicle with causes, timeline, war records, realm histories, legends, ideas, search); People (`P`); charts, the technology tree and a diplomacy matrix.
- **New worlds**: presets (Peaceful Garden, Age of Strife, Ice Age, Cradle of Empires…), rulers' temper, climate, starting age, and shareable world codes that recreate a world exactly.
- **Moments** (`Y`): the world is kept every 10 years; return to any moment to replay the same history, or intervene and branch it.
- **Saving**: autosave plus named save slots in IndexedDB (gzipped), with `.genesis` file export and import.
- **Powers**: 27 powers that act on the simulation, from raising islands, mountains and rivers to founding or razing towns, fertility, revelation, plague and meteors. Land powers paint by dragging; `Ctrl+Z` undoes the last 4 acts.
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
  persona, crime, biography      individual lives
  statecraft, history            houses, laws, elections, plots; war records, realm histories
  mind/                          minds: perception, memory, belief, talk, intentions, culture
  finance, worldcode             ledgers and business cycle; world codes and presets
  environment, tech, names (procedural languages), stats, powers, serialize
src/ai       the optional language model: provider, queue, checks on what it returns
src/render   Canvas 2D: cached terrain painter (incremental), atmosphere (water, seasons, weather), overlays, entities
src/ui       vanilla-TS app shell, inspector panels, modals, charts, storage
```

1 tick is 1 day, and a year has 4 seasons of 30 days. The sim runs in a time-budgeted loop, at roughly 300–400 days per second for a few hundred people.
