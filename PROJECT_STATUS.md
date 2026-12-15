# GENESIS: project status

Living record of what exists, what was measured, the decisions behind it, and exactly where work continues.
All numbers below were measured on this machine (Windows 11, Node via `tsx`, Edge for browser tests), not estimated.

## How to verify

| Command | What it checks |
|---|---|
| `npx tsc --noEmit` | Typecheck (src, tools, tests) |
| `npm test` | 49 tests: determinism, save/load continuity, invariants, migration (v3/v4 to v5), split-day equivalence, economy, individuals, politics, history, divine powers, world codes, snapshots, municipal budgets, Mortal Mode |
| `npm run build` | Production bundle |
| `npm run balance -- [years] [seeds] [aggression]` | Multi-seed long run with warnings for runaway food, saturated mood, hunger, collapse; optional rulers' temper |
| `npm run bench -- 500,2000,5000,10000,25000 --ticks 200 --json out.json` | Scaling benchmark |
| `npx tsx tools/people-report.ts [seed] [years]` | Lives report: crime, schooling, careers, homes, class, dreams, sample biographies |
| `npx tsx tools/politics-report.ts [seed] [years]` | Reigns, laws, elections, plots, coups, civil wars, claims, pacts |
| `node tools/browser-test.mjs <outdir> <seconds>` | Serves `dist/` (run the build first), drives Edge, clicks through panels, dialogs, history, powers; checks save/load returns the identical world; screenshots |
| `node tools/visual-tour.mjs <outdir> <seconds>` | Screenshots at five zoom levels and in winter, with measured frame times |
| `node tools/powers-test.mjs <outdir>` | Drives divine powers through the UI: drag-painting, founding, razing, Ctrl+Z undo |
| `npx tsx tools/make-load-world.ts 5000,10000 test-output` then `node tools/load-test.mjs 5000,10000 test-output --json out.json` | Rendering and simulation under active load in the real app |
| `node tools/profile-frames.mjs <size> <speed> <world\|town>` | CPU profile of the running app (self time per function) |
| `node tools/mortal-test.mjs <outdir>` | Plays Mortal Mode in the real app: modes, choosing a life, work, market, people, journey, story, save/reload, death and an heir; checks each action changed the world |
| `node tools/replay-test.mjs <outdir>` | Presets, world codes, starting conditions; marks a Moment, returns to it and checks the same history replays |

## Milestones (local commits only, nothing pushed)

| Commit | Milestone |
|---|---|
| e30ca85 | Baseline as found (verified) |
| 0130428 | Save integrity: versioned saves (v4), migrations, exact save/load continuity, test suite |
| 28b6dbe | Performance: 2-3x faster ticks; resumable days so a frame never blocks |
| f3ca9d6 | Economy: storage and spoilage, hedonic happiness, ledgers, upkeep, public works, tariffs, business cycle, causal memory |
| 849a338 | Individuals: fears, loves, lifelong dreams, schooling, careers, homes, class, crime and justice, biographies, family trees, bookmarks |
| b35b079 | Statecraft: ruling houses, succession laws, elections, power blocs, plots and coups, civil wars, separatism, royal matches and claims, trade pacts, espionage |
| 0b23391 | History: war records, realm histories, turning points, causal chains, legends, timeline, searchable archive |
| 7529863 | Visuals: atmosphere (water, seasons, clouds, rain), era architecture, smooth camera, caravans, armies, visible trouble |
| 1482464 | Divine powers: creation, climate, resources, towns, fertility, revelation; brush painting and undo |
| 58cf67f | Replayability: presets, starting conditions, world codes, moments in time |
| 469f196 | Temper shapes relations; replay test; balance by temper; benchmarks; status |
| 9b32523 | 3.0 Phase 0: stabilization (measured performance, faster rendering and snapshots, municipal budgets) |
| (this commit) | 3.0 Phases 1-2: game modes (God, Observer, Mortal) and Mortal Mode |

## Features by area

### Simulation core
- Deterministic: one seeded RNG, saved with the world. Same seed + same inputs give an identical world (tested by state hash).
- Save/load continues the *exact* same history (tested: hash after reload + 700 days equals uninterrupted run).
- Saves are versioned (`format: genesis-world`, `v: 4`). Older saves migrate (v3 to v4); newer and pre-v3 saves are refused with a clear message.
- Resumable days: `World.advance(maxTicks, budgetMs)` splits a day's citizen updates across frames; results are identical to whole steps (tested).
- Fields starting with `_` are derived caches and never saved; everything else is state.

### Economy (M2)
- Granary capacity from households, granaries and pottery; spoilage from technology and granaries; food above capacity rots quickly. Long-run food per person fell from **69 to about 17 days** (200 years, 3 seeds).
- Happiness compares comfort (food, crowding, relative wealth, health, luxuries, home) with **adapted expectations**: good times stop feeling good, losses hurt. Long-run mood fell from **0.81 to 0.61-0.62** with no collapse.
- Seasonal treasury ledger for every settlement (taxes, trade, tariffs, wages, welfare, works, upkeep, festivals, tribute, loot, ransom, gifts). Tested: the ledger accounts for every coin.
- Building upkeep; unpaid buildings decay and fall to ruin (logged, with causes).
- Public works employ idle labourers when the treasury can pay; tariffs on foreign traders (lower under a trade pact); roads speed travel.
- Booms and recessions are recognised from measured output per person (year on year), and the chronicle cites the recorded conditions (war, famine, plague, drought, decay).

### Individuals (M3)
- **Coming of age** forms a *fear* from lived memories (famine survivors fear hunger, war orphans fear war) and temperament, a *love* from parents' trades and the land, and a *lifelong ambition* (rule, riches, mastery, found a town, family, faith, glory, knowledge, love, peace).
  - These change behaviour: profession choice, migration targets, fleeing feared dangers, and short-term goals.
  - Dreams can be fulfilled or given up in old age, and both are remembered.
- **Schooling** depends on writing, libraries, scholars, parents' learning and family savings. Apprenticeship: a parent's craft gives a head start. Scholars need schooling.
- **Careers**: Apprentice, Journeyman, Master and Grandmaster per trade. Honours are given once and logged. Skills have diminishing returns, so mastery is rare: in one 100-year run, 14 of 462 adults were grandmasters.
- **Homes and class**:
  - People buy a hut, house or manor priced relative to local savings. Homes are inherited by the spouse or eldest child, and sold when the family moves.
  - Social class (outcast to royalty) comes from title, kinship to the ruler, home, wealth and notoriety. Class affects marriage.
- **Crime and justice**:
  - Theft happens when motive (poverty, hunger, envy, criminal past) outweighs conscience and policing.
  - Notorious locals rob caravans.
  - Unlawful killings (not honour-culture duels) go to murder trials.
  - The governor judges, and severity depends on their temperament, the culture's tradition and written law: fines, prison (prisoners don't work or travel), exile, or hanging.
  - Families feel the shame.
  - All cases are kept in a crime log.
- **Biographies** are generated only from structured life events (born, schooling, marriage, moves, titles, foundings, faith, careers, crimes, battles, homes, dreams, death).
  - Phrasing variety comes from a hash of the person's id, not the world RNG.
  - Tested: reading biographies never changes the world, and every dated claim refers to a recorded year.
- **UI**:
  - Citizen panel: character, fears and loves, education and mentor, wealth and home, record, lifelong dream, biography.
  - Family tree (3 generations up and down).
  - People register (`P`): search, bookmarks, most renowned living, legends of the past.
  - Bookmark, follow, bless, curse and smite.

### Politics (M4)
- **Governments and laws:** tribal, monarchy, republic, theocracy; succession laws (strongest, primogeniture, elective, election, clergy) that mature over time; forms change through reform when culture, blocs and hard times call for it.
- **Ruling houses:** dynasties with founders, reigns recorded with how each ruler came to power; heirs by law, contested heirs become claimants.
- **Elections:** sampled voters weigh friendship, faith, class, home and the incumbent's record (recession, famine, wars); terms of 8 years; results cite causes.
- **Power blocs** (nobility, clergy, military, merchants, commoners) with measured grievances and regime support.
- **Plots** recruit from aggrieved blocs and end in discovery, coups, or civil war (a splinter state); **separatism** from conquest, faith, distance, tax and unrest leads to independence.
- **Royal matches, claims and claim wars, trade pacts, espionage** (tech theft, sabotage).
- Towns at war raise levies.

### History (M5)
- **War records:** named wars (Nth X–Y War, War of the X Succession, civil wars, wars of independence) with causes, battles, conquests, dead, and outcome.
- **Realm histories** with turning points (decade changes of 40%+ paired with the chronicle events of the time), culture snapshots every 10 years, epithets earned by recorded deeds (the Usurper, the Conqueror, the Wise...).
- **History dialog** (`C`): chronicle with "why?" causal chains, SVG timeline, wars, realms, legends and great houses, search. Tested: histories are read-only and cite only real, dated records.

### Visuals (M6)
- **Atmosphere:** wave crests masked to water; seasons from tile temperature (winter snow and sea ice, autumn forests, dry summers); clouds and rain drawn from the simulation's own rain field, so the weather on screen is the weather the farms feel.
- **Smooth camera:** eased zoom around the cursor, fly-to on focus.
- **Towns by era and LOD:** dots from afar; up close, huts (Stone), timber and thatch (Bronze/Iron), stone and terracotta (Classical+); capital keep with banner, temple, granary, market, library, walls with towers, workshop smoke; towns sized in world units.
- **Movement:** citizens glide between simulated positions; caravans as ox carts coloured by cargo; armies as ranks of soldiers with marching lines.
- **Trouble is visible:** plague miasma, famine rings, unrest fires, status under town names; realm names across their lands when zoomed out.
- Measured: 16.7 ms median frame (60 fps) at every zoom level, paused and running, 1,000-person world.

### Divine powers (M7)
- Terrain: raise, lower, **island, mountain, river** (carved downhill to the sea). Climate: **warm, cool**, rain, drought. Resources: **ore veins, wild herds**, forest, bless and blight soil.
- Towns and peoples: **found a town** (real settlers from the nearest town), **raze a town** (residents die or flee as refugees), new tribe, bounty, heal, plague, inspire, **revelation** (completes the researched tech), **fertility / barrenness** (a decade of more or fewer births).
- Individuals: bless, curse, smite. Disasters: fire, quake, meteor.
- Land powers paint by dragging; a stroke is one history event. **Undo** (Ctrl+Z) restores a full snapshot taken before each act (4 kept).

### Replayability (M8)
- **Starting conditions:** rulers' temper (peaceful to warlike), climate (ice age to hothouse), starting age (Stone/Bronze/Iron), first peoples' size, plus size, peoples, oceans, fertility, disasters, plague.
- **Presets:** Classic, Peaceful Garden, Age of Strife, Archipelago, Supercontinent, Ice Age, Cradle of Empires, Harsh World.
- **World codes** (`G1.…`): shown in the world overview with a copy button; pasting one recreates the world exactly.
- **Moments in time** (`Y`): a snapshot every 10 years (last 12 kept) plus marked moments; returning pauses there and replays the identical history unless you intervene (tested in the browser).
- Temper measured over 150 years × 3 seeds: **peaceful 2.7 wars, classic 16.3, warlike 44.7** per world; 200-year runs at both extremes have no balance warnings (peaceful pop 1,066 and 14 peoples; warlike pop 585 and 10 peoples).
- Classic settings are stored as absent, so existing seeds and saves produce identical worlds (tested).

### Inherited from the baseline (preserved)
Procedural worlds (biomes, rivers, resources), citizens with traits, skills, memories, relationships, marriage and children; settlements, buildings, markets, trade, migration; factions, culture, technology, diplomacy, war, conquest, revolts, independence; religions, plagues, disasters, climate; divine powers; chronicle, charts, save slots, import/export.

## Performance (measured)

ms per simulated day, after a 30-day warm-up and 200 measured days. The benchmark tops towns up beyond carrying capacity, so population falls while it is measured; the "pop after" column gives the real size.

| Target | Baseline | M1 (perf) | M3 | M8 (now) | Pop after (M8) | Days/s (M8) | Save size, save / load (M8) |
|---|---|---|---|---|---|---|---|
| 500 | 2.98 | 1.80 | 1.56 | 2.09 | 492 | 479 | 2.7 MB, 67 / 24 ms |
| 2,000 | 7.75 | 3.50 | 4.40 | 5.74 | 1,836 | 174 | 5.9 MB, 139 / 71 ms |
| 5,000 | 24.0 | 12.0 | 11.0 | 12.8 | 3,217 | 78 | 10.7 MB, 190 / 73 ms |
| 10,000 | 48.9 | 19.5 | 22.8 | 22.2 | 5,707 | 45 | 20.5 MB, 369 / 157 ms |
| 25,000 | 152 | 58 | 67.6 | 68.7 | 13,626 | 15 | 50.5 MB, 1,091 / 405 ms |

Raw files: `bench-results/baseline.json`, `bench-results/m1-optimized.json`, `bench-results/m3-people.json`, `bench-results/m8-final.json`. Run-to-run noise is about ±10%. Since M3, politics and history added nothing measurable at 10k-25k; small worlds are 15-35% slower per day (not yet profiled: the yearly statecraft and history work is a larger share of a small world's day). Rendering is separate from simulation and held 60 fps in the visual tour.

**What this means in play:** up to about 2,000 people the sim runs several years per second at top speed. At 10,000 people it runs about 0.4 years per second, and the UI stays smooth because each frame has a budget (resumable days). 25,000 people works, but slowly: about 15 days per second.

## Architectural decisions
1. **The simulation stays on the main thread (for now).** The UI reads world objects synchronously in many places. Resumable days with a per-frame budget already keep rendering smooth. A Worker would need a snapshot protocol for every panel. Next step if needed: move `World` into a worker and send each frame a compact view (positions as a typed array, plus panel data on demand).
2. **Fixed-shape objects** (`blankCitizen`, `blankSettlement`) keep V8 property access monomorphic. Loaded saves are normalised through the same templates, which also fills in defaults for fields added later, so saves migrate cheaply.
3. **Causal memory**: `w.note(key, event)` records conditions such as a famine, drought, war or decay. Later events cite them as `causes`. Cited events are pinned so they survive log trimming. This drives "why did this happen" text and never invents causes.
4. **Narrative is deterministic and factual.** Biographies and chronicle text are templates over recorded events. No LLM and no network. Variation comes from id hashes.
5. **Relationships are `Map<number, number>`**, saved as ordered pairs so iteration order, and therefore determinism, survives reload.

## Known limitations
- The benchmark worlds are over-populated at start, so large-world numbers measure a population in decline.
- Undo snapshots the whole world (85-90 ms in a 150-year medium world, about 0.5 s at 25,000 people), so divine acts hitch briefly on huge worlds. Moments and autosave are sliced (longest block ~40 ms). A diff-based undo would remove the rest.
- The simulation runs on the main thread (see decision 1 and the worker protocol under Phase 0).
- Republics become rarer late in long runs, as reform conditions are seldom met again.
- The old `chronicleDialog` in `src/ui/modals.ts` is unused (replaced by the History dialog) and could be removed.
- The archive of the dead is capped at 20,000 entries (the oldest, least renowned are dropped). Family trees through forgotten ancestors stop there.
- Grandchildren in the family tree are grouped by parent but the groups are not labelled.

## GENESIS 3.0: Enter the World

### Phase 0: engineering stabilization (done)

**Small-world "regression" (investigated, not real).** Interleaved runs of M3 (849a338) and HEAD, 800 measured days each, built from the same seed:

| | 500 target, ms/day | 2,000 target, ms/day | 2,000 pop after |
|---|---|---|---|
| M3 | 1.36, 1.48 | 4.32, 4.11 | 1,411 |
| HEAD | 1.40, 1.51 | 4.38, 4.44 | 1,514 |

Within 3% at 500 and 1-8% at 2,000 while simulating 7% more people: no regression. The earlier 15-35% came from short-run noise (±30% at small sizes over 200 days).

**Rendering under active load** (`tools/load-test.mjs`: loads populated worlds into the real app in Edge on this machine's Intel UHD 630, runs each speed, measures frames and the sim/draw split). Profiling (`tools/profile-frames.mjs`, CDP CPU profiles) found:
- The terrain blit dominated distant views: sampling a 2,072×1,296 canvas down every frame. **Mip levels** (8, 4, 2 px per tile, refreshed ≤4×/s) fixed it: paused 10k world **25 → 51 fps**.
- Citizens drawn one `fillRect` with a style change each: now **one path per colour**, one pass that also collects caravans, and a **stable id-sampled LOD** (≤3,000 dots) when far away.
- Outlined labels (`strokeText`) every frame: now **cached sprites**.
- Water: **half-resolution wave layer refreshed ~15×/s**; cloud shadow precomputed instead of a per-frame canvas filter.
- Terrain repaints **bounded per frame** (carried over), with clustered uploads only.
- **Adaptive simulation budget**: the sim gets what is left of a frame target after measured draw/UI time (22 ms at speeds 1-3, 30 at 4, 40 at 5).

| World | View | Speed | Before: fps | Now: fps | Days/s now | Sim + draw per frame now |
|---|---|---|---|---|---|---|
| 10k | world | paused | 26.9 | 50.8 | – | – + 9 ms |
| 10k | world | 3 | 20.0 | 29.8 | 10.2 | 9.4 + 11.0 ms |
| 10k | town | 3 | 24.0 | 31.9 | 21.4 | 11.1 + 9.7 ms |
| 10k | world | 5 | 11.1 | 16.1 | 13.5 | 20.4 + 17.7 ms |
| 5k | town | 3 | 30.3 | 45.4 | 30.2 | 5.0 + 5.5 ms |

Raw: `bench-results/load-baseline.json`, `bench-results/load-phase0.json`. Typical worlds (under 2,000 people) render at 60 fps while simulating (visual tour).

**Web Worker decision.** Measured: with rendering fixed, a 10k world under load spends ~10-20 ms per frame in the simulation and ~10-18 ms drawing on one thread. A worker would let both run in parallel. It was not done in this phase because the UI reads `World` synchronously in hundreds of places (panels, dialogs, renderer, powers, and now player actions). The protocol it needs, for when it is taken on:
1. The worker owns `World` and steps it with its own clock.
2. Each frame it posts a **render frame**: citizens as typed arrays (id, x, y, profession/disease code, trip/army flags), settlements, armies and factions as compact records, changed tile indices with new tile values, new events. Transferred, not cloned.
3. Panels and dialogs become **worker-side HTML builders** (they are already pure `(world) => html` functions): the UI asks for `panel(kind, id)` and receives HTML.
4. Every mutation (powers, mortal actions, decrees, undo, load) becomes a **command message**, applied by the worker between days, in order, so replay stays deterministic (commands can be logged with their tick).
5. Saves and snapshots are made in the worker and transferred as strings.

**Snapshots (Moments, undo, autosave)**:
- Tile base64 encoding was 60 ms of every save (an `Array.from` copy per chunk): a table-driven encoder makes it 6 ms (byte-identical to `btoa`, tested).
- The archive of the dead is immutable once written: each entry's JSON is cached.
- Full save of a 150-year medium world: **156 → 85-90 ms**.
- Moments and autosave use `serializeWorldAsync`: citizens are written in slices between frames while the simulation is held, so the longest blocking slice is **~40 ms** (output identical, tested). Divine acts wait while a snapshot is being written.
- Saves of identical worlds are now byte-identical (small lists are written with sorted keys; factions used to differ only in key order after a reload).

**Municipal budgets** (`src/sim/budget.ts`) replace the festival sink. Each season the governor splits the surplus above a reserve between famine relief (grain bought from towns with a surplus), public works (labourers paid; buildings advance or roads are paved), schools (teachers paid; schooling likelier), welfare (poorest adults), defence (funded soldier posts) and festivals (earmarked until a real feast is affordable, at most every other year unless spirits are low). Shares come from temperament, culture and conditions, or from a realm's decree (followed in proportion to loyalty: the hook for Ruler Mode). Overflowing treasuries lower taxes. Measured over 100 years × 3 seeds: festivals **1.18 → 0.45 per town-year**, people with schooling **29% → 43%**; 200-year gini 0.50 → 0.45, mood 0.62, no balance warnings. Shown in the settlement panel.

**Tests: 41 pass** (new: `tests/serialize.test.ts` 3, `tests/budget.test.ts` 5). Browser, powers and replay tests pass with no page errors.

### Phase 1: game modes (done: God, Observer, Mortal)

One world, switchable without restarting: buttons at the top or `Shift+G` / `Shift+O` / `Shift+M`. The mode is stored in the save (`ext.mode`) and restored on load.
- **God**: everything as before (powers, undo, bless, curse, smite).
- **Observer**: powers, undo and divine actions are hidden and refused; inspection, following, history and charts remain.
- **Mortal**: see Phase 2.

Ruler and Director are not shown yet: no mode appears before it works. The budget decree hook (`Faction.decree`, followed in proportion to loyalty) is the entry point for Ruler Mode.

### Phase 2: Mortal Mode (done)

**Simulation (`src/sim/mortal.ts`, hooks in citizens, society, statecraft, world).** `ext.player` records the life lived. A possessed person keeps living as everyone does: eating, ageing, falling ill, working the work they hold, being befriended, drafted, robbed or exiled. Only these choices pass to the player: work, home, luxuries, crime, courtship and marriage, quarrels, charity, migration and founding. Nobody (a suitor, a royal match, a migrating spouse, settlers) can marry or move the player's person without the player.

**Actions**, each using the world's own rules:

| Area | Action | Rules and effects |
|---|---|---|
| Work | Take up any work, or let them choose | Openings and prospects come from the same scoring the world uses (`professionScores`). Salaried posts need a vacancy and a treasury that can pay. Scholars need schooling; priests need the town's faith. Reasons are shown. |
| Learn | A season of study | Tuition goes to the town's best scholar, or to the treasury for a library. No wages while studying; lore rises daily; schooling may rise at the end. |
| Market | Buy food, sell food, fine goods, property | At market prices: the granary and coins change; sales are taxed; homes are bought from the town. |
| People | Visit, gift, propose, duel | One visit a day each; opinions move with compatibility and charisma. A proposal succeeds only when they think well of you. A duel uses `fight` and is murder outside honour cultures. |
| Politics | Stand for election, hold a gathering | In republics the person joins the real ballot (`holdElection`) and the result is recorded. A gathering's coins go to local sellers and warm a crowd. |
| Journey | Move, found a town, lead a caravan | Distance, reachability and war apply. The household moves and the home is sold for half. Founding uses `startMigration`; caravans use `planTrip`. |

**Death and succession**: when the person dies, `ext.player.ended` records the cause and heirs (children, grandchildren, spouse, siblings). The player continues as an heir, chooses another life, or switches mode. `lives` keeps every life lived.

**Interface (`src/ui/mortal.ts`)**:
- A life card on the map: portrait, needs, coins, home, status chips, seven action buttons, and the latest choice.
- A gold marker over the person at every zoom; the camera follows them.
- Tabbed life dialogs (time stops while one is open), each reporting the result of an action.
- Dialogs to choose a life and, on death, to carry it on; "Live this life" and "Let go of this life" in every citizen panel.
- Keys: `J` work, `B` market, `N` people, `U` journey, `L` story, `Enter` to find yourself.

**Verified**:
- `tests/mortal.test.ts` (8 tests): chosen work is kept; market purchases move goods and coins; friendship is earned and only a friend says yes; nobody marries the player's person; death, heirs and continuation; candidacy reaches the ballot and records the result; moving takes the family; a possessed world saves, loads and continues identically.
- `tools/mortal-test.mjs`: 23 checks in the real app, no page errors.
- Worlds where nobody is possessed produce byte-identical histories to Phase 0 (two seeds, 40 years).

**Limits**:
- Marriage follows the world's rule (a man and a woman, age gap under 14, same town).
- There are no mortal actions for joining plots or deserting the army.
- Travel is moving house; there are no visits without moving.
- Playing as a child means waiting for them to come of age.

## Continuation point
GENESIS 3.0: Phases 0, 1 and 2 are done. Next, in order:
1. **Phase 4, Ruler Mode**: take up a ruler and govern through `Faction.decree`: the budget shares already exist; add taxes, recruitment, diplomacy, laws, appointments and succession. Loss of power comes through existing elections, coups, civil wars and conquest.
2. **Phase 3, settlement view**: a close, isometric or 2D view of one town, built from its buildings, residents and their activities.
3. **Phase 5, Director Mode**: event detection from the causal chronicle, an automatic camera, captions, and story export (JSON for Remotion or HyperFrames).
4. **Phase 6**: main menu, onboarding, settings, audio.
5. The old continuation items: diff-based undo; the Web Worker, following the protocol above; removing the unused `chronicleDialog`.
