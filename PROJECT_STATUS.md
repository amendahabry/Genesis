# GENESIS: project status

Living record of what exists, what was measured, the decisions behind it, and exactly where work continues.
All numbers below were measured on this machine (Windows 11, Node via `tsx`, Edge for browser tests), not estimated.

## How to verify

| Command | What it checks |
|---|---|
| `npx tsc --noEmit` | Typecheck (src, tools, tests) |
| `npm test` | 138 tests: minds and the language-model service, determinism, save/load continuity, invariants, migration (v3/v4 to v5), split-day equivalence, economy, individuals, politics, history, divine powers, world codes, snapshots, municipal budgets, Mortal Mode, Ruler Mode (with army orders, generals, split armies, peace terms, the spymaster and agents abroad), town plans (with streets, the land and a day's walks), Director stories, the first steps of each mode, settings and the music's response to the world |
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
| `node tools/ruler-test.mjs <outdir>` | Plays Ruler Mode in the real app: take a throne, tax, budget, levy and building decrees (checked against the towns a season later), a spymaster who uncovers a plot and an arrest, a gift, war and envoys for peace, an ordered march, a general named, an army split, a detachment sent and joined again, peace that cedes a town, save/reload, no war declared by the court on its own, abdication and living on |
| `node tools/town-test.mjs <outdir>` | Walks a town in the real app: opens it from the panel, its hours (running, held, the morning walk, night), clicks a home, a person, a building and a field and checks each against the world, zoom, frame rate with the town open while the world runs, Esc and V |
| `node tools/director-test.mjs <outdir>` | Plays Director Mode in the real app: captions and camera checked against the events, town cuts, hold and skip, interludes, pictures, reel and history exported as story files and checked against the world, frame rate, leaving the mode |
| `node tools/abroad-test.mjs <outdir>` | The spymaster abroad in the real app: no agents without a spymaster, agents set in a foreign court (paid), the court marked as watched, a season's report checked figure by figure against the world on its date and shown dated, a conspiracy found there with only true members named, coins sent to it (reaching the plotters or the courier taken, both accounted for), agents called home |
| `node tools/director-shots.mjs` | Watches Director Mode for ten minutes over four worlds and checks the camera on every shot, not only the first: for rare cases one director-test run seldom meets |
| `node tools/guide-test.mjs <outdir>` | The first steps of Mortal, Ruler and Director in the real app: the card appears and points at the right button, each step ticks only once the world shows the result and quotes it (a refused action ticks nothing; the season's report is checked against the capital and the ordered town), kept as done across a reload, hidden for good, brought back from Settings |
| `node tools/polish-test.mjs <outdir>` | A first-time player in the real app: title screen and settings, sound on the first click, welcome screen and tour, music following the world, event sounds, frame rate with sound, every setting taking effect and surviving a reload, the menu, title screen and back |
| `node tools/mind-test.mjs <outdir>` | The Living Mind in the real app: a world with minds, the feed and its filters, the Mind page, conversations, talking with someone who then remembers it, the record of ideas, speech on the map, settings, save/reload, waking a town by hand, and a stand-in language model that answers nonsense and is refused |
| `node tools/lives-test.mjs <outdir> [model url]` | Independent Minds in the real app, with a stand-in model or a real one: live pace, a talk line by line, a person's day, asking them anything, the fallback, search, digest, and a press on the life card surviving a redraw |
| `npx tsx tools/mind-live.ts <out.json> --minutes N` then `npx tsx tools/mind-live-report.ts <out.json> <report.md>` | A town left alone with a local model, and what happened in it |
| `npx tsx tools/mind-demo.ts [seed]` | Finds one spontaneous conversation that changed what someone did, and replays the day without it |
| `npx tsx tools/mind-report.ts [seed] [years] [minds]` | What a thinking town did on its own |
| `npx tsx --expose-gc tools/mind-bench.ts [seed] [years]` | What minds cost: speed, longest day, memory, save size |
| `npx tsx tools/endings.ts <run.json> ...` | How real-model talks end: on a plan, a goodbye or the matter, with lines and endings that repeat |
| `node tools/presence-test.mjs <outdir>` | Physical presence in the real town view: poses at six hours of the day, drawn where presence puts them, none drawn indoors, a visit followed from its walk to the doorstep |
| `npx tsx tools/reference-audit.ts [minds] [days] [seeds] [--json f]` | The reference settlement measured by the rules alone: the preset A Town Alive lived its year, then each thing the spec asks of its people (looks, voices, places, doings, talks, gatherings, interests, reactions, living on without the player) counted per seed |
| `node tools/reference-test.mjs <outdir> [seed]` | The reference settlement in the browser: A Town Alive made through the dialog and lived its year; the town waking, at work, a rule talk walked to and said line by line, a meal's words said at the table, a pursuit followed, nobody standing in the river, a life followed, one world throughout |
| `node tools/observation-test.mjs <outdir> [seed]` | Seamless observation in a lived town, by the rules alone: the World, Settlement and Life views switched on one world that runs on (no reload, no second world); the settlement's panel (who is about, the hour, its weather, a talk listened to from it); a life followed from behind and through their eyes with its day, talks and people, and the next person; the camera alone moving between the views; the interface hidden step by step and brought back; the flat town view as a settlement |
| `node tools/ambience-test.mjs <outdir> [seed]` | The physical environment in a lived town, by the rules alone: the place heard in the street (a worker's tool, footsteps, a murmur where people stand together, birds, crickets), rain drawn and heard on the days the people say it rains, the households' windows and hearths keeping their hours, a circle's fire crackling and lighting the night, silence from above and with the setting off |
| `node tools/meeting-test.mjs <outdir> [seed]` | Meeting the inhabitants in a lived town, by the rules alone: the one before the camera offered in the street; T: the camera before them, turned to the speaker (not to a voice), the town waiting; name, doing at the hour, family, troubles; a typed name taken and used; Esc walks on |
| `node tools/observer-test.mjs <outdir> [seed]` | The observer's camera in a lived town with a stand-in model: the glide from the whole world down to the town (frame by frame) and between far towns; the street (the camera's height, the haze); turning and walking; a click on a figure; following from behind and through someone's eyes; a talk watched from beside it (X), from near and from afar |
| `node tools/gatherings-test.mjs <outdir> [seed]` | Gatherings in the 3D town, one of each added to today's record and looked at in its hour: the burial (kin kneeling at the grave, heads bowed), the wedding (the two facing, guests round them), the town meeting (all facing the first to speak), the meal, the circle round its fire; props come and go; the burial in the town view |
| `node tools/spatial-test.mjs <outdir> [seed]` | Talks in the 3D town with the stand-in model and the voice server: the opener walks over, a talking distance, facing, drawn close up; the voice placed at its speaker, less clear further off, the next to answer reacting; two talks at once, the near one heard and the far one not; nothing heard out of earshot |
| `node tools/voices-test.mjs <outdir>` | Voices in the real app with the local voice server: a talk spoken in order with its pauses and subtitles, lines made ahead in time, heard again from the cache, a burst dropped rather than fall behind, the browser's voices without the server |
| `python tools/voice/bench.py <talks.json> <outdir>` (in the voice environment, tools/voice/README.md) | Speech engines compared on lines people said: wait, speed, CPU, memory, word error by Whisper, names, a listening page |
| `node tools/characters-gallery.mjs [outdir] [seed] [days]` | Pictures of a town's people as 3D characters (line-up at their activities, a family, one person at seven ages, faces), triangle counts and frame rate |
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
| ccbb418 | 3.0 Phases 1-2: game modes (God, Observer, Mortal) and Mortal Mode |
| 1f35159 | 3.0 Phase 4: Ruler Mode |
| 6aac50b | 3.0 Phase 3: settlement view |
| 9938eff | 3.0 Phase 5: Director Mode |
| 4eace40 | 3.0 Phase 6: menus, onboarding, settings, sound |
| 396c746 | 3.0 Ruler Mode depth: army orders, peace terms with towns, spymaster and plots |
| d32ca2f | Prophet founding lines read as prose ("after living through the famine") |
| 8fc444b | Town view depth: a layout that follows the land, streets, the town's hours and people walking them |
| 0317359 | First steps: a short guided first action in Mortal, Ruler and Director Mode |
| c37874c | Ruler Mode: generals, and orders for each army (split, send, join) |
| 31d2ac6 | Ruler Mode: the spymaster's agents abroad (reports, warnings, foreign plots and funding them) |
| 20895d1 | Director Mode: a town shot whose town empties is shown on the map (the rare director-test failure) |
| 8a25990 | `tools/ruler-test.mjs`: the spymaster section no longer depends on chance deaths and tiny realms |
| 2ab2d4b | `tools/ruler-test.mjs`: the march, terms, split and join run far more often; a dead spymaster can be replaced at once |
| fa3e70e | Why the throne falls in the test's war; a throne lost with its capital now says so |
| 7811923 | The self-declared war: not the civil war; the test's check now matches by realm, not name |
| (this commit) | `tools/ruler-test.mjs` plays on when a reign ends; an abdicated ruler is not chosen again; only a realm's own people are offered as spymaster or general; a new realm's court is not bound by the old court's waits |
| a0f4ded | The Embodied World 0: talks no longer all end in plans |
| 202f236 | The Embodied World 1: each thinking person has a body in their town |
| 8297032 | The Embodied World 2: each person looks like themselves |
| c226cfc | The Embodied World 3: each person speaks in a voice of their own |
| 5a0b46a | The Embodied World 4: talks happen in the town, and are heard from where one stands |
| 542b5a9 | The Embodied World 5: gatherings arranged as each kind asks |
| 0616955 | The Embodied World 6: the observer's camera, down in the street |
| e464380 | The Embodied World 7: meeting the inhabitants, face to face in the street |
| 2916b35 | The Embodied World 8: one weather, the households' hours, and the sound of the place |
| b79e39a | The Embodied World 9: seamless observation: the world, a settlement, a life |
| 819c4b1 | The Embodied World 10: one reference settlement, a town alive |
| f80d8a8 | The Embodied World 11: slow answers, busy voices and a reset graphics chip |
| 5f10948 | The Embodied World 12: the whole of it tested together, and a day recorded |
| (this commit) | The Embodied World: no one stands in the river |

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

Ruler (`Shift+R`) was added in Phase 4 and Director (`Shift+D`) in Phase 5.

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

### Phase 4: Ruler Mode (done)

**How it works.** The player takes a throne by living a realm's ruler: the same `PlayerLife` as Mortal Mode, plus `realm`. While Ruler Mode is on (`World.playerRealm()`), the throne's own deliberation stops for that realm: no wars it declares, peace it makes, alliances or pacts it signs, spies it sends, claims it presses or state faith it adopts by itself. Instead, peace and alliance proposals from other courts wait as offers for the player to accept or refuse (they lapse after 90 days). Everything else stays automatic: governors, armies (they march once war is declared), research, the economy, and other realms' decisions, including wars declared on the player. Outside Ruler Mode the council governs as before, even if the player's person holds the throne, and a dormant decree has no effect.

**Decrees** (`src/sim/ruler.ts`, hooks in economy, budget, politics, statecraft). Each acts through a lever the world already had:

| Area | Decree | How the world carries it out |
|---|---|---|
| Treasury | Tax rate (2–40%) | Each town blends it with its governor's rate by loyalty (`0.35 + 0.65 × loyalty`) when it next governs. Taxes weigh on happiness, loyalty and separatism through the existing formulas. |
| Treasury | Tithe to the capital (0–50%) | That share of each town's seasonal taxes moves to the capital (booked as `tithe` in both ledgers); paying towns lose loyalty. The capital's treasury is the purse for gifts and tribute. |
| Treasury | Spending shares | The municipal budget lines from Phase 0, blended by loyalty. |
| Army and posts | Standing army, scholars, priests (relative to custom) | These scale the posts each town staffs. Posts are still filled only while the treasury can pay, and every post takes a worker from the fields. |
| Towns | Order a building | The town begins it as soon as its current work is done, if the conditions hold (population, technology, faith). It still needs wood, stone and labour. |
| Towns | Appoint a governor | The appointee is grateful; the one dismissed resents it (opinion −35, a memory). A town grumbles if he was better known. One change per town per year. |
| Foreign | War | `declareWar` with a casus belli measured like the AI's (borders, faith, land hunger, skirmishes, claims), or "the ambition of …". Breaking a truce lowers every court's opinion by 10 and raises unrest. |
| Foreign | Sue for peace, with or without tribute | Refused in a war's first year (the AI's own rule) and while the enemy leads by 10 or more, unless the tribute is large enough. Envoys can be sent every 30 days. |
| Foreign | Alliance, trade pact, embargo, gift, spies | Alliances need the other court's opinion of you to be at least 30; pacts need it at least 0. An embargo stops trade both ways in `findTrade` and `estimateTrade`. Gifts move coins from capital to capital. Spies use the AI's `spyOn` and may be caught. |
| Law and faith | Law of succession (within the form of government), named heir, state faith | A change sets aside custom: nobility and clergy carry the grievance "the ruler set aside custom" for 3 years (lower support breeds plots). A new faith gives every adult of another faith a bad memory and costs loyalty in towns of another faith. A named heir succeeds unless a powerful rival contests (`successorByLaw`, then the existing contest). |
| Throne | Give up the throne | The realm chooses a successor by its law; the player lives on as that person. |

**Losing power.** Nothing protects the player: elections in republics, plots and coups (fed by support measured from the blocs), revolts, secession, conquest, succession crises and death all apply. `rulerTick` detects the lost throne and records how, citing the event the world logged at that moment. The "reign has ended" dialog offers: reign on as the successor if of your blood, live on as the deposed person (Mortal Mode), take another throne, live another life, or watch.

**Interface** (`src/ui/ruler.ts`):
- A throne card: support, loyalty, mood, treasury, wars, famine, unrest, restive towns, waiting envoys, and the next vote.
- A council dialog with six tabs (Treasury, Army & posts, Towns, Foreign, Law & faith, Reign) that reports each decree's result; time stops while it is open.
- A choose-a-throne dialog, and "Take this throne" / "Hold council" buttons in every realm panel.
- Keys: `Shift+R`; then `J` / `B` / `U` / `N` / `L` for tabs and `Enter` for the capital.

**Verified**:
- `tests/ruler.test.ts` (13 tests):
  - Ruling happens only in Ruler Mode.
  - A high tax gives towns higher rates, more income, lower mood and lower loyalty than a low tax from the same starting world.
  - The levy raises posts; the tithe reaches the capital and balances.
  - A building order is begun, and an impossible one is refused.
  - An appointment holds and has its resentments; appointments have a cooldown.
  - The court declares no war on its own; peace offers wait for the player.
  - Peace is refused while the enemy leads and in the first year, and accepted when even.
  - Gifts cost the treasury and warm the other court.
  - A law change angers the nobility and clergy.
  - A named heir succeeds on death and the loss is recorded; abdication works.
  - An unpopular republican ruler is voted out, with the vote recorded as the cause.
  - Decrees survive save/load and runs stay deterministic.
- `tools/ruler-test.mjs`: 23 checks in the real app, no page errors; passed 5 runs out of 5 on random worlds.
- Worlds without a ruler player give byte-identical states to Phase 2 (seeds 11 and 4242 at 40 years: `888e6d1f`, `9f08318f`, the same as before).
- Simulation speed: same world at 20 years, then 10 more years, three repetitions: 2,649–4,513 days/s as the council and 4,129–5,021 as a ruler. The runs diverge, so this shows no measurable overhead rather than an exact comparison.
- Older test fix: `tools/mortal-test.mjs` sometimes failed on random worlds (a visit to someone already at opinion 100; an heir who was a spouse, not a child). The checks now allow for both; 6 runs out of 6 pass.

**Limits**:
- The capital's treasury is the realm's purse; there is no separate state treasury or debt.
- The form of government cannot be changed by decree; reform and revolution still change it.
- Offers that wait unanswered for 90 days lapse.
- (Army targets, peace terms with towns and plots: see "Ruler Mode depth" below.)

### Ruler Mode depth (done)

Three new levers, each acting through the simulation's own machinery. All of them are gated on `World.playerRealm()`, so worlds without a ruler player are unchanged (hashes for seeds 11, 4242 and 777 at 40 years are identical to before).

**Army orders** (⚔ War tab, `O`).
- *March on a town.* `{k:'target'}` stores `decree.target`.
  - Only a town of a realm you are at war with can be ordered.
  - `launchCampaigns` sends every town that can reach the ordered town against it. "Can reach" means within 75 × the realm's travel range, by `World.reachable`.
  - These towns march when their soldiers are at least 0.35 of the target's estimated defence, against 0.55 minus aggression for a target the generals choose.
  - Armies already marching turn toward the order if they can reach it.
  - The order lapses when the town is taken or the war ends.
- *Hold the towns.* The defend stance stops all campaigns.
- *Recall.* Every army on the march turns home.
- *The player stays at court.* The levy no longer carries off the player's own ruler (found by the browser test, where a soldier-king the test had sent to war fell in battle). War can still come to the player's gates.
- *What the tab shows.*
  - Enemy towns, with distance and estimated defence.
  - For each, "our best army": the force the strongest of our towns within reach would send (its best 70% of soldiers at home, the same measure as defence). It is shown green when enough to march under an order.
  - The armies in the field.

**Peace terms with towns** (the same tab).
- *Price.* A court weighs terms in points of war score. A town is worth 15 + population/2 + 2 per building (`townPrice`).
- *Weighing.* `weighTerms` adds:
  - what the other court gains: coins at (amount − 20)/3, plus the towns you give;
  - your lead.

  From that it subtracts the court's own lead and the price of the towns you demand. It accepts when the sum is ≥ 0, and the war is at least a year old or something is given. A court that leads by 60 or more gives nothing away for free.
- *Limits.* Capitals are never ceded. You either demand towns or offer them, not both at once.
- *Cession.* `cedeTown` changes the town's allegiance:
  - Residents change faction and remember being "handed over by treaty".
  - Loyalty falls to 0.35 and unrest rises.
  - Armies raised there go home to their old capital.
  - The event is logged and kept in the town's and both realms' histories.
- *After the treaty.* The court that cedes resents it (−12 opinion per town). Peace is made by `makePeace` without the usual tribute, and the treaty is noted in its log line.
- *Unchanged.* The old envoy rules (with or without coins) apply exactly as before when no towns are named.

**The spymaster** (🗝 Court tab, `I`).
- *Naming.* The ruler names a spymaster from the realm's adults (not plot leaders, the jailed or soldiers in the field). Skill comes from wits, lore, leadership and renown (`spySkill`, 10–90%). A new appointment is possible every 90 days. Dismissal clears what is known.
- *Each season* (day 0 of each 30) the spymaster watches the court:
  - An unknown plot is found with chance skill × (0.3 + 0.04 per member), at most 85%.
  - Its leader is named at once; each further member comes to light with chance skill × 0.5 a season.
  - Only living, true members are ever reported, and nobody is falsely accused.
  - Plots whose leader has died or left are dropped.
  - The plot's strength is shown against loyal arms; plots strike at about 90%.
  - A spymaster who dies or leaves the realm is noted, and the court goes unwatched.
  - The spymaster also lowers the chance your spies abroad are caught.
- *Acting on a plot* (`crushPlot`):
  - **Arrest:** the leader is banished and the other known members are jailed for a year. Kin resent it (−20) and the plot's bloc sours (−0.05).
  - **Execute:** the known members die. Kin resent it deeply (−45) and remember being "persecuted". The bloc sours (−0.12) and the towns grow uneasy.
  - **Pardon:** opinion of the ruler rises among the known members. The plot ends only if this wins over its leader.
  - Unknown members stay free, and a plot goes on while its leader does.

**Tests.**
- `tests/ruler-depth.test.ts` (4 tests):
  - Ordered armies march only on the ordered town, where left alone they choose others; a defend stance sends none; recall turns them home; the player is never in a marching army.
  - A narrow lead does not buy a town but a larger one does; residents switch, the court resents it, and the town stays ceded; a town offered buys a peace that is otherwise refused.
  - A planted plot is found within 16 seasons and only its members are named; nothing is reported without a spymaster.
  - Arrest, execution and pardon have their effects; a dead leader leaves nothing to strike at.
  - Orders and intel survive save/load deterministically.
- `tools/ruler-test.mjs` now also plays the Court and War tabs in the real app:
  - names a spymaster and waits for a plot to be found;
  - checks it names only members, then arrests them;
  - orders a march on a chosen town;
  - demands a town in peace terms and checks the town changed hands.

**Test fixes found on the way.**
- `ruler-test.mjs` had no `catch`. An exception partway through ended the run, and the `process.exit` in `finally` still reported "all checks passed". It now records the exception as a failure, as the other browser tests do.
- The test takes the most secure throne on offer: the most populous realm at peace, not elective, with a young ruler, and with a neighbour worth fighting. Quick-start worlds are small at 25 years (realms of 3–85 people), and a 3-person realm once left no one to plot or to serve as spymaster.
- It waits for a held great moment before picking a throne.
- It waits for a busy capital to finish its current building before checking the ordered one.
- It pauses as soon as a reloaded world is running.
- The test's planted plot exists only between the plot day and the spymaster's day, so the test can never topple its own throne.

**Results.**
- `npm test`: 79 of 79 pass.
- State hashes at 40 years for seeds 11, 4242 and 777 are identical to before (`888e6d1f`, `9f08318f`, `2678b7a9`).
- Browser tests:
  - `ruler-test`: 15 runs out of 15 pass on fresh random worlds. The march and peace-terms checks ran in 11; the other 4 worlds had no realm with a second town within reach, and the test says so in its output.
  - `town-test`: 10 out of 10.
  - `browser`, `powers`, `replay`, `mortal`, `director` and `polish` pass.
- Simulation speed: the same world at 20 years, then 10 more years, three repetitions. The council ran at 2,558–3,278 days/s; a ruler with a spymaster and a march order at 2,302–3,211. The runs diverge, so this shows no measurable overhead rather than an exact comparison.

**Older test fix.** `tools/town-test.mjs` (Phase 3) failed 3 runs out of 5 on random worlds:
- It clicked a person at fractional coordinates, so the click could miss.
- It tried only the first field, which might be off screen after zooming out.

It now clicks a whole-pixel point that the view's own hit test confirms, and tries every worked field. It passes 10 runs out of 10.

**Limits.**
- No choice of generals, and armies cannot be split or merged by hand.
- Terms trade towns or coins, not both towns and land claims. A court will not cede its capital.
- The spymaster watches only your own court. Plots abroad are still learned only by sending spies.
- A ruler player still cannot join a plot against another realm.

### Phase 3: settlement view (done)

**The plan** (`src/sim/townplan.ts`) is derived from the world and never changes it.

Households are a married couple with the children who live with them; everyone else forms a household alone.

Lots sit on a grid of 3 cells per world tile. They are laid in a spiral out from the square, in this order:
1. The square.
2. The public buildings, in the order they were built. Market, temple, library, barracks and aqueduct take 2×2.
3. The building site.
4. In a capital, the ruler's keep.
5. A home for every household with an estate: a hut, a house, or a 2×2 manor.
6. The longhouse (12 places) and one communal house per built house (7 places) for households without a home of their own.
7. Tents for the overflow.

These are the simulation's own housing numbers (12 + 7 per house), so tents appear exactly when the town is overcrowded.

Fields are the tiles residents work, shown by use (farm, fish, wood, hunt, mine) with their workers.

People stand where their day's activity puts them:
- on their land;
- at their trade's building: craftsmen at the workshop, merchants at the market, scholars at the library, priests at the temple, soldiers at the barracks; otherwise in the square or at home;
- builders at the site;
- children and the sick at home;
- the jailed in the stocks.

Those with the army, migrating or travelling are listed as away. Lots keep their places from day to day: more than 90% stay put after a day, and a test checks this.

**Rendering** (`src/render/townview.ts`) is isometric Canvas 2D.
- Ground comes from the world tiles: biome, winter snow, forest from the timber left, rivers, roads.
- Fields are drawn by use and season.
- Buildings are depth-sorted blocks with era roofs. The site shows scaffolding and a progress bar. Extras: market stalls, a library dome, aqueduct arches, banners, workshop smoke, fishing boats.
- People are coloured by trade. The player and the selected person get a gold marker.
- Clicks are tested against building outlines.

**Interface** (`src/ui/townview.ts`):
- Open it with "🏘 Walk the streets" in a settlement panel, or press **V**. V picks the selected town, the selected person's or realm's town, your own person's town, or your capital. **Esc** or **V** returns to the map. Drag to pan; the wheel zooms.
- The header shows people, households, housing, tents, people away, treasury and governor.
- Clicking opens a side panel:
  - a home: its household and what each member is doing;
  - a communal house: its residents and places taken;
  - a building: what it does, when it was built, who is inside;
  - the site: progress and the wood or stone it waits for;
  - a field: biome, soil and timber left, its workers;
  - a person: their card, home and workplace. This also selects them in the inspector, so its actions (bless, follow, live this life…) apply.
- The plan is rebuilt whenever the day changes, so the town follows the running world.

**Verified**:
- `tests/townplan.test.ts`, 4 tests:
  - households partition the residents;
  - everyone is housed exactly once and is either shown or listed as away;
  - lots never overlap and capacities hold;
  - lots match the buildings and the site, homes match estates, and field workers match;
  - plans are deterministic and stable from day to day.
- `tools/town-test.mjs`: 17 checks in the real app, no page errors, 4 runs out of 4 on random worlds. On the way, a bug in the test itself was found and fixed: it chose fractional click points, while mouse events carry whole pixels.
- Measured:
  - a plan takes 0.54–0.77 ms to build for the largest town of three 60-year worlds (200 repetitions each);
  - a 90-person town open at speed 3 holds 57–60 fps in headless Edge, and the world map isn't drawn while the town is open.
- The simulation is untouched. Nothing under `src/sim` changed except the new read-only `townplan.ts`. All unit tests and browser tests (browser, powers, replay, mortal, ruler, town) pass.

**Limits**:
- People are shown where their day's activity puts them. They don't walk between places; only smoke and boats animate.
- The layout is a plan made from sim data, not real geography: lots spiral out from the square, centred on the town's tile.
- Walls are drawn as a ring around the town, not along a planned wall line.

### Phase 5: Director Mode (done)

**Stories from the record** (`src/sim/director.ts`). These functions only read the world; they change nothing, use no randomness, and call no outside service.
- **Beats.** Recorded events are grouped into beats: events within two days that cite one another, name the same person, happen in the same town with the same category, or happen in the same realm with the same category. A ruler's death and the succession it brings form one beat.
- **Scoring.** Each beat gets a deterministic score from importance, category, how many events it holds, whether causes were recorded, and whether it involves bookmarked people or the player. Unremarkable elections lose points, and repeating the last category or realm is penalised, for variety.
- **Scenes.** A scene quotes its events word for word and adds:
  - up to two recorded causes, from `causeChain`;
  - the realm's population from the statistics sample of that time;
  - a title taken from what the events say;
  - its cast and a camera: the town view for things that happen inside a town, the map otherwise.
- **Narration.** The voice-over is only a dated opener, the events, "Earlier, in the … of year …:" before each cause, and the sampled figures. A realm's name is used only when the events use it, because names change.
- **Stories of a span.** `storyOf` chooses the most telling beats of a span of years, spaced apart and varied, between an opening and a closing built from the statistics samples.
- **Files.** `storyFile` adds frame timings, the world code and `storyScript` (a plain script with time codes). The format is in `docs/STORY_FORMAT.md`.

**Live director** (`src/ui/director.ts`, `Shift+D`):
- It watches the event log and waits until a day is over, so a beat is complete before it's shown.
- It cuts to the best waiting beat. The camera flies there on the map, or the town view opens. The lead person is selected in the inspector.
- Each shot gets a caption: the date, the title, the recorded lines, the causes and the sampled figures, with a bar showing time left.
- When nothing is worth a cut, it shows interludes about the present moment: the whole world, the largest town in the town view, or the largest army on the march.
- The view is letterboxed; the minimap, legend and town panels are hidden, and event toasts are muted because the captions carry the news.
- The HUD has Next (**N**), Hold (**K**), a switch for town cuts, and Export (**E**).
- Each filmed shot keeps a 640×360 JPEG picture. It's taken 1.6 s in, or at the moment of the cut if the shot ends sooner. The reel holds 80 shots.
- The export dialog lists the reel with its pictures, and lets you remove shots or clear it. It downloads the reel, or the story of any span of years (with a preview), as a story file (JSON) or a narration script (TXT).

**Verified**:
- `tests/director.test.ts` (6 tests):
  - Every scene cites events the world has, quoted exactly, and its causes are real, earlier, recorded events.
  - Once the recorded texts, the sampled context and the fixed joining phrases are removed, nothing is left of the narration.
  - Context figures and the opening and closing scenes match the statistics samples.
  - Stories keep to their span, stay in order and vary in category; the same world gives an identical file.
  - A death and its succession form one beat.
  - Frame timings are contiguous.
  - Telling a story leaves the serialized world byte-identical.
- `tools/director-test.mjs`: 30–33 checks in the real app (the caption, camera and picture checks of the first shot run when that shot is still on screen), no page errors, 5 runs out of 5 on random worlds. Each check compares against the live world:
  - captions show the recorded text;
  - the camera reaches the event's place or town;
  - hold and skip work;
  - interludes include the largest town, and the Towns switch turns town cuts off;
  - every filmed scene carries a picture;
  - both kinds of exported file are checked event by event against the world's records, and the history file stays within its years.
- **Measured**:
  - 59.9 fps while directing at speed 3 in headless Edge;
  - building a 100-year, 12-scene story takes 1.4–1.9 ms (three seeds, 50 repetitions each).
- **The simulation is unchanged.** Nothing under `src/sim` was edited except the new read-only `director.ts`. All earlier browser tests still pass.

**Limits**:
- The story files have not been rendered through Remotion or HyperFrames: neither is installed or a dependency. `docs/STORY_FORMAT.md` shows how the fields map to a Remotion `<Sequence>` or a HyperFrames clip, as a sketch.
- Pictures exist only for shots filmed live. Scenes of a past span carry a camera and no picture.
- Recorded causes are sparse (about 1 in 20 major events has one), so most scenes have no "Earlier" lines.
- Event texts are quoted as logged. (The prophet line "proclaimed …, after lived through the famine" has since been fixed; see "Founding-line wording".)
- The director doesn't change speed by itself. It only starts the world if it was paused.

### Phase 6: menus, onboarding, settings, sound (done)

**Menus.**
- The title screen offers: Continue (the autosave, or the world left running), Create a new world, Quick start, Load, Settings, and How to play.
- In a world, **☰** in the top bar, or **Esc** with nothing left to cancel, opens the menu: Resume, Save now, Saves and files, Settings, How to play, Take the tour, New world, Title screen.
- Going to the title screen first autosaves and pauses. Continue returns at exactly the speed the world was left at.
- Keys don't reach the world while the title screen covers it.

**Onboarding** (`src/ui/onboard.ts`).
- Every new world opens a welcome screen showing its people, settlements and peoples, with five ways in: god, observer, one person, ruler, director. The choice switches the game mode.
- On a first world the screen offers a one-minute tour. It visits seven places:
  1. the map;
  2. time;
  3. the game modes;
  4. map views and powers;
  5. the inspector;
  6. living history;
  7. the top bar.
- At each stop the tour draws a ring around the element and places a note beside it, kept on screen. Arrow keys and Enter move through it, Esc skips it, and time is paused meanwhile.
- The tour is remembered once taken or skipped, and can be taken again from the menu or Settings. The welcome screen can be turned off.

**Settings** (`src/ui/settings.ts`).
- They are kept in this browser's `localStorage` and sanitized on load: wrong types and out-of-range values fall back to defaults, and unknown keys are dropped.
- Each one takes effect at once:
  - volume, music and its volume, event sounds and their volume;
  - autosave every 1, 3 or 10 minutes, or off (the frame loop's autosave reads it);
  - starting speed for new and loaded worlds;
  - pause when war is declared (kept in step with the map layer checkbox);
  - pop-ups for great events;
  - reduce motion: the renderer's `flyTo` and wheel zoom jump instead of gliding, and page animations are cut. The default follows the system's `prefers-reduced-motion`.
  - asking how to enter each new world.
- There is a Test sound button and Reset to defaults.

**Sound** (`src/ui/audio.ts`). Everything is made with WebAudio at play time: no audio files, no services. It starts only after the player's first click or key, as browsers require.
- **Music.** `musicMood(w)` is a pure function that reads only the world:
  - **War:** a minor key, faster, with a drum.
  - **Famine:** a minor key, slower.
  - **Winter:** lower, slower and sparser.
  - **Unease** (mood below 0.5): the dorian mode.
  - **Peace:** a major key, its density changing with the season.
  - The key rises two semitones with each age.
  - The title screen has its own setting.
  The music is pentatonic chords on detuned triangle waves with an echo, and an occasional bell melody.
- **Event sounds.** `sfxFor(e)` gives great events (importance 4 or more) a sound: drums for a war declared, a clash for a battle, bells for peace, a toll for a death, rising bells for a crown or a discovery, a rumble for a disaster, a choir for a faith, a horn for a founding, drums for an uprising, a shimmer for divine acts. Lesser events get a sound only when they concern a bookmarked person or the person you live. Sounds are spaced at least 0.35 s apart, and 1.5 s apart for the same kind. Speed and mode buttons click.

**Verified**:
- `tests/polish.test.ts` (3 tests):
  - Bad stored settings are made safe.
  - The music answers the world: war is minor, faster and drummed; winter is slower and sparser; famine is minor; the Iron Age is pitched exactly two steps higher.
  - Sounds map to events: an ordinary election is silent, and a minor death is silent unless it's someone you follow.
- `tools/polish-test.mjs`: 28 checks in the real app on a fresh profile, no page errors; 5 runs out of 5 after the last fix. The checks follow a first-time player:
  - the title screen and Settings, with a change stored at once;
  - no sound before the first click, then title music;
  - the welcome screen, and the tour: all 7 rings line up with their targets within 3 px, and every note stays on screen;
  - time resuming after the tour, with the tour remembered;
  - the music leaving the title mood, and great events heard;
  - the menu on Esc;
  - each of six settings taking effect and being stored: volume 0 brings the gain to 0.0000, reduce motion makes the camera jump, and with pop-ups off no great event made a pop-up (the check waits until at least one occurs);
  - the title screen and back, at the same speed;
  - settings surviving a reload, Continue offered after it, and the next world not forcing the tour.
- **Found and fixed**: Continue used to resume a world the player had paused before leaving. It now restores the exact speed.
- **Measured**: 58.8–59.9 fps at speed 3 with music and sounds playing, in headless Edge.
- **Earlier tests still pass.** The existing browser tests and tools now set `askMode: false, toured: true` before the page loads, so they keep driving the app directly. All 8 browser tests and 75 unit tests pass.
- **The simulation is unchanged**: no file under `src/sim` was touched.

**Limits**:
- The music is generative and simple: chords and bells, with no instruments or recorded sound. It changes mood only at chord boundaries (every 2.8–5 s).
- Sounds are throttled, so at high speed most great events pass in silence (for example, 5–8 sounds for 26–68 great events over 8 years in 4 seconds).
- The tour stops at fixed screen elements. It doesn't teach any mode's actions; the help and the welcome screen describe them.
- Settings are per browser. There are no profiles, and they aren't in save files.

## Founding-line wording (done)
When someone founds a faith, the chronicle names the hardship behind it, taken from that person's heaviest bad memory. Memories are written in the person's own voice ("Lived through the famine in Nyaeholt"), and the old line only lowercased the first letter, giving "proclaimed …, after lived through the famine in Nyaeholt".

- `afterClause` in `src/sim/society.ts` turns the memory into a clause that follows "after":
  - a leading past-tense verb becomes a gerund ("living through", "surviving", "mourning");
  - a passive one gets "being" ("being robbed of the throne by …");
  - "our" becomes "their";
  - "Mourned X (cause)" drops the bracketed cause and becomes "mourning X";
  - lines that begin with a name are kept as written ("Aria was killed by …").
- Only the wording changes. The memory chosen and the event it names are the same as before.

**Checks**:
- New unit test (people.test.ts): twelve memory forms, plus every founding line of a 60-year run; `npm test` 80 of 80 pass.
- New 40-year state hashes, because the logged text is part of the saved state: seed 11 `e81e2471`, seed 4242 `d3d50f73`, seed 777 `6b51f561` (were `888e6d1f`, `9f08318f`, `2678b7a9`).
- The saved worlds of all three seeds were compared line by line against the previous commit. Every differing line is a founding line (16, 10 and 18 lines), and each differs only in the word after "after". The rest of the history is identical.
- Sample lines: "proclaimed the Way of Dynaukrauun, after living through the famine in Nyaeholt"; "proclaimed the Nyaeqyun Mysteries, after mourning Yakhaea".
- Browser tests: replay, browser, polish, powers and mortal pass. The director test failed once in 23 runs and passed the other 22. The failing check wasn't captured, so its cause is not known. This change only alters text, and the director's "proclaimed" pattern still matches.

**Limits**: the converter knows the memory forms the simulation writes today. A new memory text starting with an unlisted verb would pass through unchanged.

## Town view depth (done)
**A layout that follows the land** (`src/sim/townplan.ts`, still read-only):
- Each tile's roads and rivers run along fixed lines of cells: from the tile's centre to each neighbour they connect to (roads to roads and into the town's own tile; rivers to rivers and open water). `linksOf` gives these, and the view draws exactly them.
- No lot is built on a road or a river. Only the square may sit where roads meet.
- Lots take gentle ground before steep: a cell's place in the order is its distance plus 100 × its tile's steepness (`tileSlope`).
  - Over the six largest towns of four seeds at 40 years, lot cells average a steepness of 0.042, against 0.056 for the same number of cells taken by distance alone, as the old layout did. That is 24% gentler.
  - The town spreads a little: lot cells are 4.3 cells from the square on average, against 3.7.
- A roadside bonus was tried and dropped. Near a town about 90% of cells already touch a road, so it made no measurable difference, and the layout doesn't claim to follow the roads.

**Streets**:
- A cheapest-path search runs from the well in the square over every cell not built on. A step costs 1, plus 25 × steepness, plus 6 to ford a river. Along a road it costs 0.45.
- Each lot's door is the cheapest street cell beside it, on its front side if that is as cheap. A door may open onto the square.
- A street is a cell on the way from a door, or from a worked field, to the square. Only those cells are drawn as streets.
- Each person whose day takes them away from home (a field, a workshop, the market, the site…) gets a walk: the street cells from their home's door to the door, or field, of their day's place, joined where their two ways to the square meet.

**The view** (`src/render/townview.ts`, `src/ui/townview.ts`):
- The ground rises and falls with the land's height (bilinear between tile centres, water at sea level, relative to the square). Slopes facing the light are brighter. Each lot stands level at the height of its centre.
- Rivers and roads run from tile to tile along their lines. Streets are drawn as paths, and where a street fords a river, as a plank bridge.
- **The town's hours.** The world counts whole days (a day lasts a quarter of a second at the slowest speed), so the view keeps its own clock: a town day takes 48 seconds to watch. It opens at 07:00. A clock at the lower left shows the hour, how many people are out of doors and how many are walking, and a button holds the hours.
  - Those with a walk leave home between 06:00 and 08:00, walk at 9 cells an hour, stay until 16:30–18:30, walk back and go in by 20:00–21:30.
  - Those who stay at home are out of doors from 07:00–08:00 until evening.
  - The sick stay in. The jailed stay in the stocks. Anyone without a bed in town stays where they are.
  - Each person's times vary by a fixed hash of their id. Only today's plan decides who goes where.
- Night darkens the town from 19:00 and lifts by 07:00. Windows are lit only in homes where someone is indoors at that hour.

**A Mortal Mode bug found on the way.** The People tab listed family living in other towns and townsfolk leaving as settlers with enabled visit, gift, proposal and duel buttons, and the action then refused ("X is not in Y"). `tools/mortal-test.mjs` failed 3 runs in 18 because of it. Such people are now marked as living elsewhere or on the road, and their buttons are disabled. The test now also checks that visits are offered only to people in town, and it reports what the dialog showed when a visit fails. 15 of 15 runs pass.

**Checks**:
- `tests/townplan.test.ts`, 5 new tests (9 in all):
  - no lot on a road, river or water; every lot has a door beside it, on a street that leads to the square;
  - every walk starts at the home door, ends at the door or field of the day's place, steps one cell at a time and never crosses a lot;
  - lot cells are at least 15% gentler than placing by distance alone (measured: 24%);
  - the roads and rivers drawn are the world's;
  - a whole day for every person in the four largest towns, in steps of 0.01 hour: out at midday where the plan puts them, indoors at night (except the jailed and those without a bed), never faster than walking pace, and on their walk's cells while walking. Drawing the town leaves the world's state hash unchanged.
- `npm test`: 85 of 85 pass.
- 40-year state hashes are unchanged (`e81e2471`, `d3d50f73`, `6b51f561`): the simulation was not touched.
- `tools/town-test.mjs` has 5 new checks, all run in the real app:
  - the town opens in the morning and its hours run;
  - the hours can be held;
  - at 07:30 people are on the move and further along than at 07:12;
  - everyone out of doors is drawn and counted in the clock;
  - at 23:00 nobody is out (78 people out at midday) and the picture is 55% as bright as at midday.
  - On its first runs the Hold button was rebuilt with the clock text every third of a second, so a click could hit a replaced button (2 of 10 runs). Now only its text changes, and 10 of 10 runs pass.
- Other browser tests pass: browser, replay, powers, polish, director, ruler and mortal.
- Measured:
  - building a plan takes 1.5–2.4 ms for towns of 48–62 people, against 0.5–0.9 ms before, because of the street search. It is rebuilt at most once a frame while a town is open;
  - 56.9 fps with the town open at speed 3 in headless Edge.

**Limits**:
- The hours are the view's own. The simulation has no time of day, so the walk out and back is how the view shows a day of the plan, not something the world decides.
- Everyone with a walk keeps the same hours. There are no market days, prayers or night shifts.
- Children stay at home, since the world gives them nowhere else to be.
- Lots on a slope stand level at their centre's height, with no terracing drawn.
- A person's walk goes by way of where their two ways to the square meet, which isn't always the shortest way between the two doors.

## First steps in Mortal, Ruler and Director (done)
The tour shows where things are; it doesn't show what to do first in a mode. Now, the first time a player enters Mortal, Ruler or Director Mode in this browser, a "First steps" card sits under the mode's own card with three things to try (`src/ui/firststeps.ts`):

| Mode | Steps | Ticked when |
|---|---|---|
| Mortal ("Your first days") | Choose how to spend your days (Work or Learn); spend time with someone (People); buy or sell at the market | the life records the deed (a job, a season of study, a visit, gift or proposal, a purchase or sale) |
| Ruler ("Your first season") | Set a tax or the budget; order a town to build; let a season pass | the reign records the decree; for the season, 30 days after the first decree |
| Director ("Your first cut") | Hold on a shot; cut to the next story; export what you filmed | the director holds a shot, cuts to a new one (its shot count rises), or a story file or script is written |

- The button for the next step glows; the card shows its key. Each ticked step shows its result **quoted from the world**: the deed's text, the shot's title, the scenes and seconds exported.
- The season step reports the capital's treasury then and now, and what the ordered town did with the order, read from the world: building it (with how far along), began it (the event's own words), waiting for current work, or could not start it.
- A step ticks only if the action succeeded and the player's life still holds the deed it recorded. A refused action ticks nothing. Withdrawing a building order doesn't count as giving one.
- The steps of a mode are kept as done in the browser's settings (`guided`) once all three are done, or when the card is hidden (✕). They are not offered again; Settings has "First steps again" to bring them back.
- The card waits while the player's person is a child, since a child can't choose yet. If a grown person can't act for now (in jail, with the army, on the road), the card says why, with the world's own reason.
- The card only reads the world. The simulation was not touched: 40-year hashes are unchanged (`e81e2471`, `d3d50f73`, `6b51f561`).

**Checks**:
- `tests/firststeps.test.ts`, 6 tests:
  - Mortal steps tick only on recorded deeds and quote them; a refused visit ticks nothing; a mark with no deed behind it never ticks; the purchase adds food;
  - the card waits for a child, and gives the jail as the reason a grown person can't act;
  - Ruler: a tax, an order and a season, with the season not ticked a day early; the report's treasury figures are the capital's and what it says of the town is true of the world; withdrawing an order doesn't tick;
  - Director steps tick only by their own kind;
  - reading the guide leaves the state hash unchanged;
  - stored `guided` values are cleaned.
- `npm test`: 91 of 91 pass.
- `tools/guide-test.mjs`: 34 checks in the real app, through all three modes, then reload, Settings, a new world and hiding. On its first runs it failed 1 in 6: the test raised the capital's treasury just before clicking a button on the throne card, and the card redrew with the new figure in between. The test now waits for the redraw (a player's click can't fall in that gap). 10 of 10 runs then pass.
- The other browser tests run with the card showing, as a new player would see it: browser, replay, powers, polish, town, mortal, ruler and director all pass, and mortal, ruler and director then passed 4 of 4 runs each.
- 60 fps in Director Mode with the card up (headless Edge).

**Limits**:
- Three steps per mode, the same for everyone. They don't adapt to what the player already knows.
- The Director steps are ticked by the director's own controls, which the world doesn't record; their results are what the director showed and wrote.
- Progress within a mode lasts for the session: leaving a mode half done and coming back later starts its steps again.
- God and Observer have no first steps of their own; the tour covers them.

## Ruler Mode: generals and the armies in the field (done)
Two more levers over the realm's armies, in the ⚔ War tab. Like the earlier Ruler Mode depth, only a player ruler names generals or gives orders to single armies; armies of other realms have no general and fight exactly as before. The 40-year hashes are unchanged (`e81e2471`, `d3d50f73`, `6b51f561`).

**Generals** (`src/sim/politics.ts`, `src/sim/ruler.ts`):
- The ruler names up to three generals from the realm's grown people (18–60, healthy, not the ruler, the spymaster, a governor, a plot leader, the jailed or anyone away). Someone named general leaves their work and becomes a soldier, gains a little renown and thinks better of the ruler. A general can be relieved; they resent it.
- *Command* (`commandOf`, 0–1) comes from skill at war (40%), leadership (30%), wits (15%) and renown (10%), plus a base of 0.1.
- *In battle* the side a general leads fights at `commandFactor` × its strength: 1 + 0.8 × (command − 0.25), between 88% and 130%. A poor general makes things worse. `battleOdds` computes both sides' strength and the attacker's chance; the battle uses it, and so does the test.
- *Leading an army.* When a town of the realm sends an army out, a named general free to lead goes with it: one living in that town first, else the nearest who can reach it (within 40 × travel range, by `World.reachable`), who rides there. The general is counted in deciding whether the army is strong enough to march. Named generals are not sent off as ordinary soldiers.
- *Leading a defence.* A named general at home in a town under attack leads its defence, with the same factor.
- *Risk.* A general commands from behind the line and falls at a third of the ranks' rate. That costs no extra random draws, so worlds without generals are unchanged. A general who falls is recorded ("General X of the Y fell at the battle of Z"). A general who survives gains leadership and war skill, plus renown for a victory, and the battle is kept in their life. A general killed or gone from the realm is struck from the roll, and the reign records it.
- The launch and battle lines name the general ("…, led by General X", "General X led the attack.").

**Orders for each army in the field:**
- *Send* one army against a reachable enemy town, or home.
- *Split* an army of 6 or more: the detachment (3 to n − 3 soldiers) takes every other soldier by strength, so both parts keep a mix of the strong and the weak. It marches on its own target or goes home, with the general if the ruler chooses. The split is logged.
- *Join* two armies within 2.5 tiles of each other. The joined army keeps its own general, or takes the other's.
- The realm-wide order ("march on this town") still turns every army in the field, as before.

**Measured:**
- The best three candidates a realm can name average a command of 0.35 (twelve worlds at 20 years; range 0.25–0.48), worth 1.07× in battle. The factor's midpoint was moved from 0.35 to 0.25 after the first measurement, which showed that a realm's best typically made no difference at all.
- Paired: for the same real army before the same enemy town, with the realm's best candidate in the ranks either way, giving them command raises the chance of winning from 58.8% to 61.5% on average (15 pairs), and from 39% to 43% in close fights (6 pairs).
- Over 54 worlds, 4 years of war each, with and without three named generals: 80 of 115 battles won (70%) and 35 towns taken with generals; 89 of 132 won (67%) and 29 taken without. These runs diverge after their first difference, so this is a sanity check, not a measurement of the effect.
- Generals led 67 attacks in those runs and 10 of them fell (15%). In the first version, where they fell at the ranks' rate, 5 of the 11 who led attacks fell.

**Checks:**
- `tests/generals.test.ts`, 7 tests:
  - the factor's bounds, and who may be named;
  - with a general's skills set high and low, the odds with and without command: the strength is exactly the soldiers' sum × the factor, the defence is unchanged, and the chance moves the right way;
  - naming: the person takes up arms, three at most, never the ruler or twice; relieving is recorded;
  - a named general leads the next army out, joins it at its town, and is named in the launch line; what the battle made of them is recorded;
  - split, send, join and send home, with every soldier in exactly one army; refused splits (too small a part), joins (too far) and orders (our own town, an unknown army);
  - save and reload with a general and a split army continues identically;
  - worlds without a ruler player have no generals and no such lines.
- `npm test`: 98 of 98 pass.
- `tools/ruler-test.mjs`, 4 new checks in the real app: a general is named and listed; a marching army is split (3 go home, with the general when it has one), with every soldier accounted for; the detachment is sent against the town; the two join again.
  - To find an army of six or more, the test lets the war run for up to 400 days, then puts the world back from a snapshot kept in the page, so the peace terms that follow meet the same war. In 3 of 12 runs no army of six took the field and the split was not exercised (the test says so).
  - Two faults in the new checks were found by repeated runs and fixed: a "Join" button for a third army that happened to stand nearby was clicked, and a town outside the detachment's reach was chosen. The test's exception handler also printed failures without "FAIL", which hid them from a filtered log; it now prefixes them.
  - In 20 runs, 4 failed in the older spymaster section, before any new step: the ruler or the spymaster died while the test waited for a plot to be found, or the chosen realm was too small to hold a plot. At the previous commit, 12 of 12 runs passed. The simulation is byte-identical for a ruler-held world with decrees, a spymaster and a war but no generals (three seeds, five years, compared against the previous commit), so this is chance in each new random world, not a change. Making that section independent of the ruler's lifespan is now a continuation item.
- Other browser tests pass: guide, mortal, director, town, polish, browser, replay and powers.

**Limits:**
- A general leads one army at a time and only from where they live or can ride to; they are not posted to a town by order.
- Command scales strength only. There is no tactics, terrain, or choice of when to give battle.
- A detachment leaves from where the army stands; it doesn't gather on the march.
- Other realms' courts don't name generals. Giving them generals would change every world's history; it is left for a deliberate balance pass.

## Ruler Mode: the spymaster abroad (done)
The spymaster now works beyond the realm (🗝 Court tab, "Agents abroad"; `src/sim/ruler.ts`, `src/sim/statecraft.ts`). As before, only a player ruler does this: the 40-year hashes are unchanged, and a ruler-held world with decrees, a spymaster, a spy mission and a war, but no agents abroad, is byte-identical to the previous commit (three seeds, five years).

**Agents in a foreign court:**
- The spymaster can keep agents in up to two courts. Setting them up costs 60 coins from the capital and 15 each season after; unpaid, they scatter. Without a spymaster (dismissed, dead or gone) they come home.
- *Each season* they report, for each of five things, with a chance of 35% + 60% × skill (72% with a realm's best spymaster, measured over 20 worlds): the realm's armies (size, from where, on what town, marching or going home), soldiers at home, the capital's and all towns' treasuries, what their court thinks of ours, and their ruler's age, health and heir. A figure learned is exactly the world's on that day; one not learned keeps its older date. The Court tab shows every figure with its date.
- *Warnings.* An army of theirs marching on one of our towns is reported in the reign's record once, when first seen.
- *Conspiracies abroad* are found as the spymaster finds them at home, a little harder: chance skill × (0.2 + 0.04 per member) a season, at most 70%. More members come to light with time. Only living, true members are named.
- *Risk.* Each season a network is found out with chance 6% + 15% × the court's vigilance − 8% × skill, between 3% and 25% (`vigilanceOf`: their ruler's wits and the realm's order, the same measure as for spies). The world logs it, their court's opinion of ours falls by 15 and incidents rise, and the agents are lost. Measured: 4.6% a season on average, about 17% a year.
- With agents in a court, spies sent there under 🌐 Foreign are 20 points of cunning harder to catch.

**Funding a foreign plot:**
- From a conspiracy the agents found, the ruler can send 50–400 coins to its leader, once a month per plot. The coins are the leader's, and they add to the plot's strength: 1 per 60 coins, at most 6 in all (`backing`, `plotStrength`).
- The courier may be taken: chance 15% + 25% × vigilance − 15% × skill, between 5% and 40%, measured at 12%. The coins are then lost, their court learns who sent them (opinion −25, incidents +2), and the world logs it.
- If the plot wins, its leader, now on the throne, thinks better of each backer's realm (+25). If it is exposed or the coup fails, each backer is found out with chance one in two (opinion −35, incidents +2, logged).
- Measured on 98 plots sampled from 20 worlds over 40 years (typical strength 4.1 against 11.2 loyal):

| Coins | Strength added | Coup odds if it struck | Plots pushed past their striking point |
|---|---|---|---|
| 0 | 0 | 17% | — |
| 120 | 2 | 26% | 16% |
| 240 | 4 | 38% | 31% |
| 360 | 6 | 48% | 59% |

  A capital holds about 1,100 coins (median), so this is a real lever with a real price. The first version gave 1 strength per 40 coins, up to 8, with agents found out 2.3% a season and couriers taken 6%. At those rates, 320 coins raised a coup's odds to 56% at almost no risk; the rates were raised before this commit.

**Checks:**
- `tests/abroad.test.ts`, 7 tests:
  - agents need a spymaster and the coins, two courts at most, never our own, and can be called home;
  - over eight seasons, every figure in a report is either learned that day and exactly the world's, or kept with its older date;
  - a planted conspiracy is found, with only true members named and a record in the reign; coins either reach the leader and add exactly their backing, or the courier is taken, the coins are lost and their court is angered; backing is capped;
  - a network found out is logged, angers their court and is lost;
  - an army marching on our capital is warned of exactly once;
  - a dismissed spymaster's agents come home; a world with agents saves and continues identically;
  - worlds without a ruler player keep no agents, fund no plots and log no such events.
- `npm test`: 105 of 105 pass.
- `tools/abroad-test.mjs`, 12 checks in the real app (listed under "How to verify"). For speed, the test makes the spymaster sharp and plants conspiracies abroad, one the day before a report whenever none it planted is alive, since their own court may expose one. In 12 runs, one lost its throne while the agents watched (a chance event in a new random world); the test now prefers thrones not up for election and reports how a throne was lost. The 8 runs after that change all passed.
- `tools/ruler-test.mjs`: in a realm of 6 people, 4 of them children, nobody can be named general and the general check failed. The test now reports that case as not exercised. Other browser tests pass: guide, mortal, director, town, polish, browser, replay and powers.
- One fault was found by comparing against the previous commit: losing a spymaster wrote an empty list of agents into the decree, so a ruler's save changed by a few bytes though nothing else did. The list is now touched only when there are agents.

**Limits:**
- The agents report figures, not intentions: there is no warning of a war before it is declared, since courts decide war on the day.
- What the realm sees of other realms elsewhere (the Foreign and War tabs) is still exact. The agents add what is otherwise hidden: plots, armies' aims, treasuries, the ruler's health.
- Only the player funds foreign plots; other courts do not meddle this way.

## The rare director-test failure (found and fixed)
`tools/director-test.mjs` failed about once in 23 runs, and the failing check had not been recorded.
- *Which check.* The test already printed every failed check; earlier test loops had kept only each run's last line. In 54 new runs with full logs, it failed twice, both times on "the camera flew to where it happened".
- *Finding the case.* That rate is too low to study one run at a time, so `tools/director-shots.mjs` checks every shot, not only the first. In 51 shots over four worlds it caught one: "Famine · Thoaia". The director had cut into Thoaia's town view; within two seconds the famine emptied the town, it was removed from the world, and the town view closed itself. Town shots did not move the map camera, so the viewer was left looking at the map 44 tiles away while the caption described the famine.
- *The fix* (`src/ui/director.ts`). When the town view closes under a town shot (the town emptied or was abandoned), the camera flies to the place on the map. An abandoned town, which still exists in the world, gets a map shot from the start, and so does a town shot whose town view does not open. The director still closes only a town view it opened itself.
- *Checks.* `tools/director-test.mjs` has three new checks, made with the world paused rather than waiting for a town to empty:
  - closing the filmed town's view sends the map camera to the town;
  - a town shot of a town that no longer exists is shown on the map;
  - an abandoned town (marked for the moment of the cut, then restored) is shown on the map.
  
  Against the old director code, the first and third fail; with the fix, all pass.
- *Results.* After the fix, the shot checker found no misplaced shot in 53. The director test passed 10 runs out of 10. The guide, polish, browser and replay tests pass, and `npm test` passes 105 of 105. The simulation was not touched.
- *Limit.* A one-in-25 failure cannot be ruled out by 10 runs. The evidence is the identified cause, the checks that fail without the fix, and the shot checker.

## ruler-test: the spymaster section made robust (done)
The section planted a plot each season and waited up to 40 seasons for the realm's best spymaster to find it, which failed about 1 run in 5. There were three causes:
- *The long wait.* The longer the world ran, the likelier the ruler died or the throne was lost. The test now makes its spymaster sharp (skill 0.9), so the plot is found in a season or two. This is a test of the court's controls and of the truth of what is reported; the odds themselves are covered by `tests/ruler-depth.test.ts` and `tests/abroad.test.ts`.
- *A dead spymaster.* The loop used to run all 40 seasons for nothing. Now the test names a new spymaster from the Court tab, as a player would, and says so.
- *Tiny realms.* A realm of 6 people, 4 of them children, had too few to conspire. Thrones with fewer than 10 grown people are now passed over when a larger one is offered. If the realm still has fewer than two eligible conspirators, the test reports the plot and arrest as not exercised instead of failing.

**Results.** In 20 runs, every run that reached the section passed it (19 of 19); the plot was found within one to five seasons. One run lost its throne earlier, 50 days after its first decrees. That is the same kind of natural fall, in a different section, and its message did not say how the throne fell; it now does. Outside the section, in those 20 runs the march on a town and the peace terms were not exercised 9 times (no reachable town besides a capital), and split and join 5 times (no army of six). These are reported, not failed.

## ruler-test: the war sections exercised more often (done)
Before this work, in 20 runs, the march on a town and the peace terms were skipped 9 times, and split and join 5 times. Diagnostics added along the way gave the causes; the changes:
- *A world with a target.* Some worlds at year 25 have no realm with a second town within reach of another. The test now makes a new world when that is so, at most four. Of 20 runs, 6 needed a second world and 2 a third.
- *A throne with a foe in reach.* Thrones are now chosen in this order: not elective (an election ends the whole test; one run lost its throne to a vote when the war came first), then with a town to march on, then with at least 10 grown people.
- *An army of six.* A town sends 70% of its free soldiers, and most capitals have 1–6. The levy decree is now set at its highest (2.5). The test also musters the capital's grown people to nine soldiers, as it plants a plot in the court section. That is set-up: the war is restored from a snapshot afterwards, and each person is taken off their work tile as the game's levy does. Armies of six or more count whether marching or going home.
- *Losses, and an empty court, reported.* These are now reported as not exercised, with the cause: a throne lost while the army is awaited, a war that ended, an enemy that fell during the envoys' wait, a realm with nobody able to serve as spymaster. A throne lost before the war sections, or during the envoys' wait, still ends the test, but now says how it fell. The throne card's Treasury button is clicked in the page, since the card redraws often (one run failed with a detached element).

**A game fix found by the test.** A spymaster named within 90 days of the last could not be named at all. That wait also applied when the spymaster had *died*, so a ruler whose spymaster died soon after appointment had no way to fill the post for months. In one run the test met this and saw "no spymaster" for eleven seasons. Now a post emptied by death or departure can be filled at once; dismissing a spymaster and naming another still waits. This touches only the player's own state: the 40-year hashes are unchanged. `tests/abroad.test.ts` has a new test: a dismissed spymaster still waits, and one who died is replaced at once, both before and after the seasonal watch records the loss.

**Results.** After the last change of substance, 28 runs out of 28 passed. In the first 20 of them:

| Section | Exercised before | Exercised now |
|---|---|---|
| March on a town, peace terms | 11 of 20 | 17 of 20 |
| Split, send, join | 15 of 20 | 12 of 20 |

Split and join was skipped 5 times because the throne fell during the war, and 3 times for no army of six. Run with the earlier, less careful throne choice, that rate was higher, but so were failures. `npm test`: 106 of 106.

**Limits.**
- In 5 of those 20 runs the throne fell within 30 to 200 days of the war. The test restores the world, so it passes, but split and join are not exercised. How the throne fell is now reported; the 8 later runs had no such fall, so the cause is not yet known.
- Twice in 20 earlier runs (and not since, in 48), the realm declared a war by itself during the test's two quiet years. The test now quotes such a declaration. One possible path is the civil war after a failed coup, logged as the realm declaring war on its rebels; this is unconfirmed.

## Why the throne falls in the test's war (found)
The war in `tools/ruler-test.mjs` was reproduced in Node over 53 worlds. The test's sequence: a firm throne with a foe in reach, the highest levy, war, and a march ordered on one of the foe's towns.
- *Measured.* Within 400 days, 33 of 53 thrones fell at war, against 9 of the same 53 left at peace. Most falls were the ruler killed in battle at their own town, or executed when it was conquered. At war, a town sends 70% of its free soldiers away, so a capital can be left with nobody to defend it (one battle there read "0 dead vs 0"). The test was declaring war on the first realm in reach, often a stronger one.
- *A game bug.* In 13 of the 47 falls in the first measurement, the player was told only "lost the throne". The capital had been conquered with the ruler in it, and the ruler became the conqueror's subject. The event saying so ("🏴 Sapaiost has fallen to the Denue Republic! The capital is lost.") is logged under the conqueror's realm, and the fall report looked only at the player's realm's own events. The report now also accepts a major war or politics event in the town where the ruler lived, or one naming the ruler, ranked below the realm's own record (`src/sim/ruler.ts`). Measured again, no fall is unexplained. A new test in `tests/generals.test.ts` replays that world: the fall must name a recorded event, quoted as logged, about the realm, the ruler or their town. It fails on the old code. Only the player's own state changes: the 40-year hashes are unchanged.
- *The test's war.* The test now declares war on the weakest realm with a town in reach. It prefers thrones that have such a weaker foe, and rulers under 55. Measured in Node, fighting the weakest foe instead of the first cut falls from 62% to 43% of reigns within 400 days (peace: 18%).
- *Other skips reported, not failed:* an enemy left with only its capital when the peace terms come (the terms then honestly offer no town). Failures now print what was checked: the general check prints its three values, and the spymaster check prints the refused person's state.

**Results.** In 20 runs after the last change, 18 passed. One lost its throne to a fever during the spymaster's wait, a natural fall before the war sections. One failed the general check right after the council accepted the naming. That check passed in every earlier batch; the values it now prints should show why. War-time throne losses that skipped split and join fell from 5 in 20 to 3 in 20 (old age, a battle, an execution). Split and join ran in 13 of 20, and the march in 19 of 20. `npm test`: 107 of 107.

**Unexplained, once in about 140 runs.** The Court tab offered a spymaster candidate the council then refused ("cannot serve"). Over 120 Court views in three worlds, every candidate offered met the rule's conditions, and the council pauses the world. So the list should not go stale, and the cause is not found. The check now prints the refused person's state.

## The self-declared war: not the civil war (investigated)
In one batch of 20 `tools/ruler-test.mjs` runs, twice the player's realm "declared war on its own" during the test's two quiet years. The text was not recorded. The question was whether this is the civil war after a failed coup.
- *The paths.* Five places in the simulation declare war. The AI's war decisions, punishing a rebellion, restoring the realm and pressing a claim all skip the player's realm. The player's own decree is reachable only from the council's war button; the game raises no browser dialog that could start one (the only `confirm` is for abdication), and unanswered requests never declare war. The civil war after a failed coup is not skipped: it is logged as the realm declaring war on its rebels.
- *Measured: not the civil war.* Over 120 ruler-held worlds for 6 years each (625 reign-years), with the test's 36% tax and highest levy, the player's realm declared no war at all, civil or other. A civil war needs a failed coup whose leader holds a town other than the capital, with a plot past 55% of the loyal strength.
- *Not a gap in rule.* `playerRealm()` could, in principle, be undefined for a while and then return (a ruler whose capital is taken and later retaken), letting the AI govern in between. Over 81 reigns at war for 720 days each, the realm stopped being the player's 49 times and never became theirs again. In the one self-declared war seen, the realm's ruler had been executed a year before, so the AI rightly governed it.
- *The check itself.* It matched wars by the realm's *name*. Splinter realms take random names from a drifted language with no check against names in use (in 60 worlds, no two living realms shared a name), and realms are renamed as they grow. A name can therefore be shared or change, counting another realm's war or missing ours. The check now matches the declaring realm's id, which `declareWar` records on the event, and quotes the text. In 10 runs after the change, the 8 that reached it passed; the other 2 lost their throne earlier to the ruler's natural death.

**Conclusion.** The two failures are not explained by any path found, and they have not recurred in 118 runs since. A name collision is possible but unproven. If it recurs, the check will now quote the event.

## ruler-test: a reign that ends goes on (done)
A ruler can die at any time: of a fever, a wound, old age or in battle. `tools/ruler-test.mjs` used to stop there. It now plays on as a player would.
- *The test.*
  - When the throne is lost mid-test, the test closes any open dialog and waits for the fall dialog, then checks that it was shown. If the successor is kin, it reigns on as the heir. Otherwise it takes another throne through "Take another throne". The checks that belonged to the old reign (the decrees' effect, the awaited building, the peace terms) are logged as not exercised. The end of the run lists every reign that ended and how it went on.
  - A new section 10 does this on purpose. After the abdication, it takes a throne again with Shift+R, kills the ruler with a sudden illness and checks that the reign goes on: under the heir in the same realm, or on another throne.
  - Smaller fixes: the war and law tabs are opened afresh after a new reign; the capital's coins are topped up before the gift; and the detachment is found by being new, not by having started that day.
- *Three game bugs found by it.*
  - **A new realm kept the old court's waits.** After a reign ended and the player took another realm's throne, the waits between decrees still applied. They are the old court's patience, so `takeThrone` now clears them when the realm changes. An heir of the same realm keeps them.
  - **A ruler who abdicated could be chosen again.** The succession could pick the very person who had just given up the throne; the new test shows it on the old code (seed 520). The person the throne passes from is now left out of that succession's candidates (`src/sim/politics.ts`). They can still be chosen in a later one. Measured after the fix, 4 of 80 who abdicated ruled again within 300 days, each after a different successor: one died two days after an election, the others reigned up to 264 days.
  - **Foreigners offered as spymaster and general.** The Court and War tabs listed every adult living in the realm's towns, including people of another realm. The council then refused them ("cannot serve", or a general named but never listed). Both lists now hold only the realm's own people. This explains the "unexplained, once in about 140 runs" spymaster refusal and the rare general-check failure above.
  - Each fix has a new test in `tests/abroad.test.ts`, and each test fails on the old code. Only player-reachable state changes: the 40-year hashes are unchanged (seed 11 e81e2471, 4242 d3d50f73, 777 6b51f561).
- *Results.* In the last 20 runs, all passed. Section 10 went on under the heir 8 times and on another throne 12 times; one run also survived a throne lost during the war. Natural deaths seen and survived across the batches: a fever, an accident, starvation, a revolution, a battle and old age. The guide, Mortal, replay, polish, browser and agents-abroad browser tests pass, and `npm test` passes 110 of 110.
- *Limits.* After a new reign the old war's peace terms, the awaited building and the decrees' effect go unchecked in that run. A Shift+R after the abdication can resume a throne the player's person holds again, chosen in a later succession as above. The test logs this and goes on (2 runs in the 80 after the fix).

## Project Ultra: the graphics overhaul
The brief asks for a fundamentally better-looking GENESIS: GPU rendering, detailed terrain, water and lighting, architecture, living detail, a new interface, graphics settings, photography and measured performance. The audit, the technology decision and the plan are in `docs/GRAPHICS.md`.

### Milestone 0: audit, decision and baseline (done)
- *Audit.* The renderer is Canvas 2D throughout, with terrain at 8 pixels per tile enlarged each frame. It has no elevation, no lighting, no street level, and every object is a CPU draw call. Four defects were seen in the baseline: rain hatching over the mountains, a lake halo, a town drawn over the sea, and empty space beyond the map edge.
- *Decision.* Three.js 0.187 (MIT) as the GPU layer, with GENESIS's own terrain and water shaders. The new renderer implements the existing renderer's interface. The Canvas renderer stays as the fallback and for before-and-after shots.
- *The gallery.* `tools/make-gallery.ts` writes three deterministic worlds (one an organic 150-year history, one a labelled staged fixture) and 20 camera positions. `tools/gfx-gallery.mjs` photographs them, paused, at any resolution, and times the frames.
- *Baseline.* At 1920×1080 on the Intel UHD 630 every scene averaged 60 fps paused, with 1% lows of 30 to 59 fps. Measured in headless Edge: it uses the integrated GPU, not the machine's GTX 1050.
- The simulation is untouched.

### Milestone 1: the WebGL foundation (done)
- `src/render/gl/`: a Three.js renderer behind the existing renderer interface. It has real elevation, a chunked terrain mesh with detail levels, a layered procedural terrain shader, water, sun shadows and haze. Zoom reaches street level. The Canvas renderer stays as the fallback (`?renderer=classic`). Details and the defects fixed are in `docs/GRAPHICS.md`, section 5.
- Graphics presets Low to Cinematic, with individual settings, in `quality.ts`; `window.genesis.gfx.get()` and `.apply()` change them live. Dynamic resolution is on in every preset but Cinematic.
- *Measured* on the Intel UHD 630 at 1080p, paused:
  - full detail runs at 26 to 32 fps average;
  - with dynamic resolution, about 58 to 60 fps at the world, kingdom and town views, and 49 fps at street level, at render scales of 0.60 to 0.66;
  - 1% lows stay near 20 fps.
- Tests:
  - `npm test` 110/110; the 40-year hashes are unchanged (`e81e2471`, `d3d50f73`, `6b51f561`); the simulation was not touched.
  - The browser, guide, mortal, town, abroad, powers, polish, replay, ruler and director tests pass.
  - Two test timing faults that the heavier frames exposed were fixed. The abroad test now waits for the throne itself. The ruler test presses Escape only while a dialog is open; otherwise Escape opened the pause menu, which hid the fall dialog.
- `ASSET_LICENSES.md` lists three.js (MIT) and states that every visual is generated by GENESIS's own code.
- *Published* at the user's request as a private Claude artifact, for trying it out (slug `04f0073e-5cc7-4d47-b119-d120bdb980c9`).
  - The artifact's copy loads the Cinzel and Inter fonts from the @fontsource packages on cdn.jsdelivr.net, which its security policy allows, instead of shipping the font files.
  - Giving up the throne now asks on the button itself (click twice): browsers refuse `confirm()` in sandboxed pages.
  - The ruler test never closes the fall dialog while clearing other dialogs. Closing it lost it, since the game shows the fall once.

### Milestone 2: landscape detail (done)
- *Rivers* (`src/render/gl/rivers.ts`): the simulation's river tiles traced into smooth, meandering lines that widen downstream, with a water level that never rises, a bed and banks carved into the terrain, and a flowing ribbon with rapids, waterfalls, winter ice and soft ends at the spring and mouth.
- *Highland lakes*: inland lakes in the hills hold their water at their own level in a carved basin; coastal lakes stay at the sea's level.
- *Trees* (`src/render/gl/trees.ts`): instanced broadleaves, conifers, palms and acacias by biome, as many as the simulation's wood, thinned by fields and roads, rebuilt as forests are felled and regrow. Autumn colours, bare snowy twigs in winter, snow on conifers, and a sway that strengthens in the simulation's storms. Each preset caps the count (6,000 to 80,000).
- *Roads* drawn as linked worn paths with ruts close up, replacing a lattice of stripes.
- Details, the defects found in the screenshots and fixed, and the measurements are in `docs/GRAPHICS.md`, section 6.
- Republished at the user's request to the same private Claude artifact (version `1797430998-56d6`).
- *Measured* on the Intel UHD 630 at 1080p, paused, High preset: 23 to 27 fps at full detail; with dynamic resolution, 53 fps at the world and kingdom views, 45 at the town and 42 at street level, at the 0.6 scale floor. That is 10 to 25% below milestone 1. 60 fps is not reached on this GPU at 1080p.
- Tests: `npm test` 110/110; the 40-year hashes are unchanged (`e81e2471`, `d3d50f73`, `6b51f561`); the browser, guide, mortal, town, abroad, powers, polish, replay, ruler and director tests pass. The simulation was not touched.

### Milestone 3: architecture and life (done)
- *Towns* (`src/render/gl/towns.ts`) built from the simulation's town plan: homes by each household's estate, shared housing and tents, every public building, the construction site at its real progress, the ruler's keep, the square and well, walls with gateways where roads leave, and ruins of fallen towns. Style by era (huts and thatch to stone cities), climate (flat roofs in hot dry lands, steep snowy roofs in the cold) and the realm's colours. Lanes among the buildings; no trees on them.
- *Life* (`src/render/gl/life.ts`): every citizen on screen at their simulated position, in their trade's colour, fishers in boats; merchants as ox carts carrying their goods; soldiers in ranks in their realm's colour; smoke only from forges and from homes someone is in. Nothing moves except as the simulation moves it.
- The 2D layer keeps markers, labels, banners, selection and signs of trouble in the WebGL renderer; the Canvas renderer is unchanged.
- *Measured* on the Intel UHD 630 at 1080p, paused, High preset, GPU otherwise idle: with dynamic resolution 50 fps at the world and kingdom views, 44 at the town and 40 at street level, 2 to 5% below milestone 2.
- Tests: `npm test` 110/110; hashes unchanged (`e81e2471`, `d3d50f73`, `6b51f561`); all ten browser tests pass. The simulation was not touched.
- Details and the defects fixed: `docs/GRAPHICS.md`, section 7.
- Republished at the user's request to the same private Claude artifact (version `1797439434-a052`).

### Milestone 4: atmosphere (done)
- *Time of day* (`src/render/gl/sky.ts`): the picture's own clock (a simulation step is a day), running only while the simulation runs; sun from east through north to west, warm dawn and dusk, moonlight, morning mist. Lit windows at night in homes where someone of the household sleeps that night (not away with an army, settlers or a caravan).
- *Weather from the rain field*: clouds and their shadows on everything, rain or snow around the camera in proportion to the field, storms with lightning only where the field reaches a storm, rougher seas. Fixed on the way: the water's storm effects had never shown (the shader read rain ÷ 2).
- *Post-processing*: bloom and a colour grade by the time of day (High and Ultra at dusk and night, Cinematic always). New settings `dayLength`, `post`, `precip` in every preset.
- *Measured* on the Intel UHD 630 at 1080p, High preset, dynamic resolution: by day 47 fps at the world and kingdom views, 43 at the town and 39 at street level (1 to 7% below M3); at night 56 to 58 fps.
- Tests: `npm test` 110/110; hashes unchanged; all ten browser tests pass (the guide test failed once at choosing a realm, before the dialog had opened, and passed when run again). The simulation was not touched.
- Details and the defects fixed: `docs/GRAPHICS.md`, section 8.
- Updated at the user's request in the same private Claude artifact (version `1797453069-240d`).

### Milestone 5: settings and photography (done)
- *Graphics panel* (menu → 🖥 Graphics, `src/ui/graphics.ts`): renderer, presets and every setting, live and kept in the browser; the renderer rebuilds in place when the engine or antialiasing changes.
- *Benchmark* in the panel: every preset at four views of the world, measured from the browser's frame callbacks with the world paused, and a suggestion; settings restored after. `tools/gfx-bench.mjs` runs it headless (UHD 630, 1024×648 map: Low to High at the 60 fps refresh except High's world view; Medium suggested).
- *The picture's clock* on the map, and *photo mode* (O): the map alone, with or without names and borders; the hour; depth of field; PNG pictures at the screen's size up to 8K; camera paths (keys, playback, save and open as JSON).
- *Frames for video tools*: `tools/render-path.mjs` renders a saved path over a saved world as a numbered PNG sequence with a manifest, for Remotion or HyperFrames.
- Fixed: the WebGL view ignored the Weather layer; dusk now looks like dusk.
- Tests: `npm test` 110/110; hashes unchanged; all ten browser tests pass (the polish test's expected menu now lists Graphics and Photo mode). The simulation was not touched.
- Details: `docs/GRAPHICS.md`, section 9.

### Milestone 6: the interface (done)
- Audit of every screen (`tools/ui-shots.mjs`) and fixes: the top bar now fits from 1280 to 2560 px (six buttons were off screen at 1720 px); the tool panel's clipped labels (a class name shared with the family tree); a granary reading wrapped to five lines; clouds over the information maps; glaciers' tile-stepped edges; Ruler mode's O key taken by photo mode.
- Heraldry for every realm (`src/render/heraldry.ts`), from its colour, id, parent, era, government and rank; in panels, dialogs, the Ruler panel and over capitals on the map.
- Portraits from family, age, work, wealth, rank and era.
- A cinematic title over a real backdrop world simulated live (or the game's own world on return), a loading screen naming its real steps (the world waits paused behind it), the minimal interface (Z), full screen (Shift+F) and a quick picture (Shift+S).
- Tests: `npm test` 110/110; hashes unchanged; all ten browser tests pass. Details: `docs/GRAPHICS.md`, section 10.

### Milestone 7: measurement (done)
- `tools/gfx-measure.mjs` measures the real app in Edge, writing the results as JSON:
  - every preset at four views and three resolutions;
  - four population sizes, paused and running;
  - loading times;
  - memory (JavaScript heap, and GPU memory counted from WebGL allocations).
- `tools/measure-report.mjs` turns those results into tables. `docs/PERFORMANCE.md` has the method, the tables, the conclusions and the open issues.
- Fixed, measured before and after:
  - Town meshes were rebuilt for every birth, death and departure. They are now rate-limited by kind of change: town work per frame fell from 6.7 to 1.5 ms with 10,000 people.
  - The simulation starved behind slow drawing. Speeds 3 to 5 now keep a share of the frame: 10,000 people went from 2–4 to 9–14 days a second outside the street view.
- Open: the street view slows after the world has run (cause not found); drawing a 25,000-person world costs about 32 ms of CPU a frame.
- Tests: `npm test` 110/110; hashes unchanged.
  - Browser tests: eight passed on the first run; ruler and powers each failed one check and passed on reruns.
  - The ruler test is already known to miss about one run in three.
  - The powers test then passed seven more runs. The failing check of its one failure was not captured.

### After milestone 7: the open performance issues (done)
- **Street-view slowdown:** caused by dashed lines drawn far off screen. They are now clipped to the screen.
- **GPU work:**
  - terrain detail follows the drawn resolution;
  - smoke is culled to the view;
  - instance uploads are limited to the slots in use;
  - towns have a far version and cast no shadows from afar.
- **CPU work:**
  - the minimap's land picture is painted at 2 px a tile;
  - the overlay is not re-uploaded in the terrain, political and trade modes;
  - distant towns skip detail rebuilds.
- **Simulation, with identical results:**
  - one pass for the yearly culture sums;
  - a day's costliest steps are held for the next frame when they would overrun.
- `tools/gfx-measure.mjs` now also records GPU time (timer queries), main-thread time per frame, and an optional `--trace`. `tools/measure-report.mjs` can show where each frame goes and a before/after comparison (`--before`).
- **Results:** see `docs/PERFORMANCE.md`.
  - 10,000 people, street view: 11 → 60 fps paused, 5 → 34 fps running.
  - 25,000 people, town view running: 13 → 34 fps and 1.2 → 5 days a second.
  - The 25,000-person world view running now advances 2.5 days a second (3.4 before), at twice the frame rate.
- **Tests:** `npm test` 110/110; determinism hashes unchanged; all ten browser tests passed on the first run.

### Visual quality correction V1: the asset pipeline and the reference village (done)

Details, measurements and what is still open: `docs/GRAPHICS.md` §13. Licences: `ASSET_LICENSES.md`.

- **Asset pipeline** (`tools/assets/`).
  - CC0 scans from Poly Haven and ambientCG, each listed with its source, author and licence.
  - Output: terrain layers (albedo, normal and roughness), PBR building materials, a vegetation atlas, two-LOD
    meshopt-compressed GLB props, and an HDR sky.
  - 114 files, 24 MB in `public/assets/`, as 512 or 1024 px sets.
- **The reference village.** Era 0 and 1 towns near the view are built in metres.
  - Buildings: stone footings, limewashed timber frames, thatch with eaves and ridges, doors, shuttered windows lit
    at night, chimneys, and the public buildings.
  - Organic lanes, yards, gardens and props; a palisade with gates.
  - A ground decal that takes rain and snow.
- **Trees close up.** Bark limbs and leaf-cluster crowns. **Ground cover:** grass, crops matching the field strips,
  bushes and stones.
- **People** at true scale with a walk cycle driven by the distance each citizen moves.
- **Terrain.** Texture arrays with distance-dependent detail, anti-tiling, triplanar rock, height-blended layers,
  wetness with puddles on bare earth, and fresh snow.
- **Light and weather.** Image-based light that yields to the low sun at dusk; soft shadows; ripple normals without
  2×2-pixel blocks; soft rain streaks and round flakes; soft smoke.
- **Image quality.** A native output resolution setting (1080/1440/2160, never an upscale), the measured internal
  resolution in the graphics panel, and the asset, ground-cover and soft-shadow settings. The default preset now
  follows the GPU: Medium on integrated chips, High otherwise, and any preset can still be chosen.
- **Gallery.** `tools/slice-scenes.json`: ten cameras (overview, street, lane, sunset, night, rain, snow, forest,
  river, fields).
  - "Before" (commit a302a64) and "after" at native 1080p, and "after" at native 4K.
  - Side-by-side sheets in `test-output/slice-compare/`.
- **Cost on the Intel UHD 630, at street level.**
  - High at native 1080p: 33 → 83–100 ms. High is a discrete-GPU preset.
  - The integrated default (Medium with dynamic resolution): 33 ms, the old High frame rate.
- **Open:**
  - screen-space AO;
  - GPU texture compression (KTX2);
  - ~~far trees~~: done. Impostors of the near trees, docs/GRAPHICS.md §13.9;
  - eras 2 and above;
  - more natural conifer cards.
- **Tests.**
  - `npm test`: 110/110. The simulation, saves and determinism are untouched (renderer-only changes).
  - All eleven browser tests pass when run with the GPU otherwise idle. Run alongside a gallery capture, the
    slower frames made polish, guide and powers fail, and all three passed on rerun.
  - V1's slower frames exposed a lost-click race: the inspector was rebuilt between the pointer's arrival and the
    press. Fixed in the app (no rebuild within 1.5 s of the pointer moving over it), and the browser and town
    tests now click through locators.
  - The town test then failed 2 of its first 7 runs (a worked-field click, and a 30 s wait). The last 3 runs
    passed.

## The Living Mind (done)

Design, use, costs and limits: `docs/LIVING_MIND.md`. A recorded run: `docs/LIVING_MIND_RUN.md`.

- **M1** (4229ba7): the cognitive core, conversations and their consequences, and the demonstration.
- **M2** (8481504): the optional language layer: one shared service, checks on its output, recording and replay.
- **M3 and M4**: the Mind page, the feed of thoughts and talk with filters, Talk, speech above the map, settings, the preset and
  waking a town by hand; the record of ideas in History. Fixed on the way: readers always took the oldest unread
  writing, so in long runs new writings found no readers.
- **M5**: reference run, benchmarks, documentation.
- `tools/polish-test.mjs` waits for the welcome dialog instead of 0.9 s; it failed the same way before this work. `tools/guide-test.mjs`
  failed now and then with "Node is detached" (a click racing a redraw), also before this work. Cause and fix: next section.

## Independent Minds (done; open points below)

Design, model choice, use and limits: `docs/LIVING_MIND.md`. The recorded hour: `docs/INDEPENDENT_MINDS_RUN.md`.

- **I1** (541743a): thoughts, questions, talks, trials and actions of their own from a local model, checked and carried out by the
  engine; days lived by the hour; recording and replay; model benchmarks.
- **I2**: the live pace, a person's day, what brought a thought on, belief histories, live talks, search, free conversation, the
  town's digest, reading aloud; the hour left alone, and what it led to changing in the prompts.
- **Lost clicks** (its own commit): the life and realm card was rebuilt whenever its numbers changed, so a redraw between press
  and release lost the click, for players as well as for `guide-test`. It now waits for the release.
  `guide-test` also met worlds (3 of 40 tried) where the town had nothing to trade or the chosen person already had
  a throne; it now avoids both and prints its seed, which it also takes as an argument. 11 runs of 11 passed, three of them on such worlds.

Open:
1. The model states invented facts in talk, and the word-level checks miss many (counted in the run document). A second, cheap check of each line
   against what the speaker knows is the next thing to try.
2. Trials often do not test the idea they came from.
3. One thinking community per world.

## The Human Condition (in progress)

Design and measurements: `docs/HUMAN_CONDITION.md`.

- **H1**: what people know and only say (a claim checker over every spoken line, refusal with one retry, testimony
  kept per listener with how far it is believed, lies from what a person hides); circling talk ended; trials only
  where the gauge fits the idea; idle minds not asked to think. Who someone is (leanings, attachment, principles,
  identity) and how experience changes it, with the causes kept. Directional ties with many sides, quarrels,
  apologies, reconciliation, courtship and marriage, grief. Promises the engine can carry out, kept, failed or
  broken and judged by what the other can see; secrets known only by being said aloud. Aims with engine-measured
  progress, next steps that shape free hours, disappointment and giving up. A voice for each person and
  openers that follow their state. The life card shows all of it, secrets marked as visible only to the observer.

- **H2**: the one-hour regression with the real model, and what it led to: reasons from people's lives open talks
  without a thought call; settled talks end; no repeated promises. Family meals, town meetings deciding by respected
  voices on proposals the engine can carry out, funerals and weddings. Sayings coined from experience that spread
  and are lost. A daily report of people's lives from the record, the web of ties, life stories, highlights while
  following someone. Saves every N minutes and resuming from one, for the 24-hour soak (`tools/soak.sh`).

Open: the 24-hour soak itself (`bash tools/soak.sh soak 24`, overnight); voicing
meetings with the model; more kinds of cultural work.

## The Awakening (done; long run pending)

Design and measurements: `docs/THE_AWAKENING.md`.

- **A1 (e805f7a)**: people notice the world beyond their needs from where they stand (one sky for the whole
  world, the land about them, creatures by season, birth, age and death, how people differ, building, music,
  injustice, the gods, their own body, the town's change, old stories), and come to care about parts of it:
  14 bents, grown from their own sightings as far as their nature leans, held or let fade; held bents claim
  free hours and are told to the model; striking sights become talk. `tools/diversity.ts` measures what
  talk, questions and ideas are about.
- **A2 (5668528)**: questions from what was seen and answers that differ by nature, sorted as fact, faith, a
  view of life, a liking or a guess; works made from memories (poems, songs, stories, myths, teachings,
  carvings, letters and journals with writing), learned by those who hear them, lost with the last who knew
  them, put into words by the model when it has time; circles from people who keep pursuing a bent together,
  who leave, end and split over rival answers.
- **A3 (12046e3)**: the archive of minds (thoughts and what set them off, talks read aloud by the browser,
  searchable questions, ideas and how they travelled, works, circles, each person's life of the mind, and
  speaking to them); the life card says what draws a person.
- **A4 (3ec1b0a)**: gatherings become live talks among several, voiced by the model; the simulation has
  already decided what was done; who speaks next by who was named, answered, quiet or touched; one may leave.
- **A5 (99b84e3)**: signs in the town view for watching the sky, following a bent, teaching, talking; groups
  stand together.
- **A6 (15fd6c5)**: what a child is taught waits until they think for themselves.
- **A7 (70f9193)**: answers people came to meet in rules talk, are argued and weighed; two answers that pull
  different ways are settled by nature (keep one, let both go, or room for both).

Measured before: the last Human Condition hour (`a0`): wrongful doubt of testimony fell from 40% to 12% after
the earlier fixes; 80% of talks, 74% of questions and 81% of ideas were mainly about getting by.
- **Fixes from the real-model hours**: the sky people see includes the wandering and falling stars (e6f05ea); no
  loop of plans to meet only to plan the next meeting, and three echoing agreements end a talk (9e4500e); a
  day's weather per town that people can see and speak of (80b96cf); a gathering's talk begins beside another
  under way (8be4990).

Measured with the model (Qwen3.5-4B on a GTX 1050, the same town and seed each hour): talks mainly about
getting by 80% → 43%, questions 74% → 27%, ideas 81% → 37%; spread of subjects 0.9 → 2.3–2.6 bits; lines adding
nothing 13% → 6%; testimony wrongly doubted 12% → 1%; replay exact. A star-watchers' circle talked as a group
under the sky. Open: gatherings voiced over a long run (the 24-hour soak), plans as the commonest ending.

## The Embodied World (in progress)

Design and measurements: `docs/EMBODIED_WORLD.md`.

- **Phase 0 (a0f4ded)**: 184 of 184 tests and the typecheck at the start. Talks mostly ended on a plan because every
  talk was offered promises from its second line, whatever it was about. Promises are now offered only once a talk
  turns to doing something, and no more after one is made; only current promises are told. Measured with the
  model (aw2 → aw3, same town and seed): talks ending on a plan 83% → 61%, on the matter itself 11% → 39%,
  "my word"/"ten coins" lines 16% → 3%, endings alike another 17% → 0%. Against it: lines adding almost nothing 6.1% →
  10.5%, and talks' main subjects less spread (2.33 → 1.76 bits); questions and ideas spread wider. Group talks come only from circles and
  town meetings; funerals and weddings almost never gather enough thinking people (left for Phase 5). In a
  16-minute model session from a save, both circle meetings became group talks of three; no town meeting fell in it.
- **Phase 1 (202f236)**: physical presence (`src/sim/presence.ts`): where each thinking person is, at any minute of
  the day, from their lived day: walks at a walking pace along the town's ways, stays at places with a pose
  (stand, sit, work, kneel, gaze, talk, eat, sleep), companions and visits, gatherings, talks; read-only and
  deterministic. The town view draws them there.
- **Phase 2 (this commit)**: character representation: `src/sim/appearance.ts` (the portrait's colouring,
  inherited features, growth and aging, clothing by era, trade, wealth and season, tools); `src/render/gl/figure.ts`
  (an original procedural skinned figure with a modelled face and procedural animations); the 3D town draws the
  people nearest the camera as themselves (graphics setting "Close-up characters"); a gallery page
  (`characters.html`).
- **Phase 3 (c226cfc)**: individual voices. Engines compared on lines people said (Kokoro-82M in PyTorch and
  ONNX, Piper, the browser); licences of every model and voice read from their cards (several Piper voices are not
  for commercial use). Each person has a voice of their own for life (`src/sim/voice.ts`: a blend of two engine
  voices of their sex, their realm's accent, age, temperament, and how each line is meant and felt), made by a
  local voice server (`tools/voice/server.py`: Kokoro-82M ONNX on the CPU, about 2× real time, one
  pronunciation kept per name, a disk cache), asked ahead while the line before plays, with subtitles; the
  browser's voices when it is not running.
- **Phase 4 (5a0b46a)**: spatial conversations. The 3D town places the thinking people by presence, as the town
  view does (one shared `TownPresence`). The opener of a talk sets off at once and walks to where the other really is;
  they face each other 1.2 m apart and stay a moment after the last line, then go on with their day. The one heard
  gestures; the next to answer nods, shakes their head or puts a hand to their chin first. Voices are placed at their
  speakers and heard from near the middle of the view: quieter and duller further off, not at all beyond 40 m; one at
  a time, the nearest talk first. Fixed on the way: presence met people where their plain day had them, held a dawn
  talk at the meeting place from dawn, and snatched talkers back into their day when a talk ended.
- **Phase 5 (542b5a9)**: group gatherings. Each gathering the simulation records is arranged as its kind asks:
  a town meeting facing its most respected, sides together; a burial with the kin kneeling at the grave; a wedding
  round the two, each family on its side; a circle seated round its fire; a household's meal out of doors on a fair
  evening. Group talks among those gathered are held where they are. The 3D town and the town view draw the grave
  and the fire. Gatherings in the square keep clear of its well or fire pit; a gathering now comes before a visit.

- **Phase 6 (0616955)**: the observer's camera (`src/render/gl/observer.ts`). The 3D view turns (Q/E,
  Alt+drag; WASD along it); zoomed in past the old closest it comes down into the street at a person's height,
  with the haze pushed out and the realms' marks faded. F, again and again on someone, follows from above, then
  walks behind them, then sees through their eyes. X goes to a talk under way and watches it from beside it, heard
  from there. Long moves glide up and down again. Fixed on the way: the camera's up was fixed to north (a rolled
  picture at any other heading); following tracked the simulation's tile, not the body drawn; a town whose middle
  was behind a level camera went unposed; stale drawn positions were kept once people were no longer drawn.

- **Phase 7 (e464380)**: meeting the inhabitants. In the street, the one before the camera is offered; T goes up
  to them: the camera stands 2.2 m before them, they turn to face the one speaking and leave off their work, the
  panel stands aside, the town waits while they talk, and their answers are spoken in their own voice. Five new
  things to say (`src/sim/mind/player.ts`): their name, what they are doing (from their day at that hour, recorded
  with the hour), their family, what troubles them (the private things only to someone trusted), and one's own name.
  Anyone of the town may be asked about. A stricter line on what they know of the speaker (`knownAs`): no name
  until given or known from dealings before; someone first met through the player stays known by face only; a
  voice is not greeted as a person; the model's prompts follow the same line. Tests: `tests/meeting.test.ts` (7),
  a face-to-face shot test in `tests/observer.test.ts`, `tools/meeting-test.mjs`.

- **Phase 8 (2916b35)**: the physical environment and the day's atmosphere.
  - **One weather** (`src/sim/weather.ts`). In and about a town, the 3D view draws the town's own day (weatherOf),
    the weather its people live by and speak of. Before, it drew the slow climate field, so rain could fall on
    people sitting out who said the sky was clear.
  - **A household's hours** (`src/sim/routine.ts`), from its members' own day. Windows are lit after dark only while
    someone is up; hearths smoke most at the morning and evening meals and are banked while the household sleeps; a
    forge smokes in the working day.
  - **A gathering's fire** lights the night.
  - **The sound of the place** (`src/ui/ambience.ts`), made in the browser with no files. It includes footsteps on the
    drawn stride; tools of those at work by trade; a murmur where people stand together; fires, forges, carts, rivers
    and the sea; wind, rain, thunder and the hush of snow from the weather; and birds, crickets and an owl by hour,
    season and land.
  - A setting, Sounds of the place.
  - Tests: `tests/ambience.test.ts` (10), `tools/ambience-test.mjs`.

- **Phase 9 (this commit)**: seamless observation (`src/ui/observe.ts`). Three ways of watching one world, on the
  top bar and with the backquote key, switched without a pause, a reload or a second world:
  - **World**: the map and its histories, as before.
  - **Settlement**: the camera goes down among a town's people, just above its street, facing them from dry ground.
    W A S D walk. A panel shows who is about (nearest first, what each is doing, who is talking), how many are
    indoors, the talks under way (click one to listen from beside it), the day's gatherings, the hour and the
    weather in its people's words. In the 2D renderer the flat town view is the settlement view.
  - **Life**: one person followed from behind (F: through their eyes, from above; Esc leaves). A panel shows what
    they are doing, where and with whom, their day hour by hour with the hour now marked, their latest talks with
    their last words, the people in their life (family first, then the bonds that matter most) and what has
    happened to them lately. `,` and `.` go to the previous or next person of their town.
  - The view also follows the camera: down in a town it is the settlement, back up over the map the world,
    following someone their life.
  - **Z** now goes in three steps: the whole interface, the map and its top bar, then nothing at all but the world
    (no bar, no panels, no names on the map). The world keeps living while it is watched. Z again or Esc brings
    everything back as it was.
  - Tests: `tests/observation.test.ts` (3), `tools/observation-test.mjs`. The other browser tests pass, except `town-test.mjs`, which fails the same way on the Phase 8 build (docs/EMBODIED_WORLD.md §10).

- **Phase 10**: one reference settlement (docs/EMBODIED_WORLD.md §11).
  - A preset, **A Town Alive**: an ordinary world whose thinking town (about 26 people) is met after its first
    year, lived by the simulation while it loads (four seasons). Nothing in it is scripted.
  - The rules' own talks (without a model) now have hours (`ruleTalks`, `presence.ts`): in free waking slots,
    never during a gathering, deterministic. The two walk to each other, face each other and are heard line by
    line in their own voices. A gathering's rule-made words are said at it, in order, once each speaker is there.
  - Rivers through a town keep to the channel its plan leaves them, narrowed and shallow; doors, the riverbank
    and the spots outside the town keep off the water. Nobody now stands in a river.
  - `tools/reference-audit.ts` measures the town against each item of the spec (table in §11).
  - Tests: `tests/reference.test.ts` (5), `tools/reference-test.mjs`.

- **Phase 11**: performance and reliability (docs/EMBODIED_WORLD.md §12), with a stand-in for the model.
  - Two who talk wait for a slow answer, and walk back for a late one. Speech no longer wanted is not made; a busy voice
    server is not taken for a missing one; speech kept is bounded. The town looks the same after a graphics reset.
  - A setting, Voices all around. `tools/embodied-perf.mjs` measures everything running at once: 51 to 56 fps in the
    street at the default preset, 60 on Low, about 28 to 37 on High.
  - The real model was not measured: the GTX 1050's driver was lost under it, and the PC restarted from a driver fault.
  - Tests: `tests/embodied-perf.test.ts` (7), `tools/embodied-test.mjs`.

- **Phase 12**: acceptance (docs/EMBODIED_WORLD.md §13), with a stand-in for the model.
  - **Not done: the autonomous session with the real model**, and nobody has listened to the voices.
  - `tests/acceptance.test.ts`: eight unguided days in which talk, bodies, identity, saving and replay hold together.
  - `tools/acceptance-record.mjs` records a day in the app; the pictures are in `docs/images/embodied-day.jpg`.
    `tools/voice/check.py` has Whisper write down what was said.
  - Fixed on the way: people near the camera were invisible after a world was loaded; hoes held in one hand and stuck out
    while eating or talking; a black sky at noon seen from the street; nights too dark; a follow camera inside walls.

## Continuation point
The Embodied World: Phases 0 to 12 done with a stand-in for the model (docs/EMBODIED_WORLD.md). Next: the session with the real model, which needs the GTX 1050: update the graphics drivers first. Also open from Phase 12: the voices listened to; five browser tests (`abroad`, `director`, `guide`, `mortal`, `ruler`) pause the world before loading is over, so it runs on under them (fixed in `town-test.mjs`). Open from Phase 11: the real model measured beside the game and the voices; one intermittent click check in `observer-test.mjs`. Open from Phase 10: about one talk a day by the rules alone (most talk needs the model); habits and trials need the model; rivers that widen round a town rather than narrow through it; a later-founded town's river narrowed only at the land's next rebuild. Open from Phase 9: the views for the ruler and mortal modes' own panels side by side; a settlement's landing judged in more towns; touch and gamepad. Open from Phase 8: the mix judged by ear; showers within a day; the town's animals; traders' calls at a market. Open from Phase 7: a guard that the model's words never name the player by a name not known; others joining a meeting; walking up to someone rather than arriving before them; people coming up to the observer of their own accord. Open from Phase 6: the frame rate in the street on the target machine; a camera that keeps out of walls; the slow frames as a town is built. Open from Phase 5: processions; voicing the rule-made words of gatherings; the floor at a meeting passing from speaker to speaker. Open from Phase 4: a murmur for talks out of earshot; someone joining or interrupting a talk. Open from Phase 3: voices and the language model running together, measured; naturalness judged by ear (`test-output/voice-bench/listen.html`).
The Awakening: A1–A7 and four fixes from three real-model runs (docs/THE_AWAKENING.md §10–11). Next: the 24-hour soak, `bash tools/soak.sh soak 24`, overnight, which now also exercises circles, works and group talks; then offering promises less often in talk.
The Human Condition: two real-model hours done (docs/HUMAN_CONDITION.md); the fixes after the second (fa0e893) are tested but not yet measured with the model. Next: the 24-hour soak, `bash tools/soak.sh soak 24` (checked end to end with `LEG=3 bash tools/soak.sh trial 1 1`), then read its transcripts and life stories (`tools/life-stories.ts`).
Project Ultra milestones 0 to 7 and the visual-quality slice V1 are done. Visual quality next, after V1's pictures are reviewed (docs/GRAPHICS.md §13.8): far-tree impostors are done (§13.9); next screen-space AO, KTX2 textures, then the village builder for eras 2 and above. Remaining performance work is listed under open issues in `docs/PERFORMANCE.md`: single simulation steps of 90 to 140 ms in the largest worlds, and the GPU-bound world view at 25,000 people. GENESIS 3.0: Phases 0 to 6, Ruler Mode depth, the founding-line wording, town view depth, the first steps of each mode, Ruler Mode generals, the spymaster abroad, the director-test failure, the ruler-test spymaster and war sections, the cause of the war-time falls, the self-declared war check and surviving the end of a reign in the ruler test are done. Next, in order:
1. `tools/ruler-test.mjs`: split and join still miss about 1 run in 3, when no army of six takes the field (a small realm, or a war that ends first).
2. The old continuation items: diff-based undo; the Web Worker, following the protocol above; removing the unused `chronicleDialog`.
