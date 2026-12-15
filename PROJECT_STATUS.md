# GENESIS: project status

Living record of what exists, what was measured, the decisions behind it, and exactly where work continues.
All numbers below were measured on this machine (Windows 11, Node via `tsx`, Edge for browser tests), not estimated.

## How to verify

| Command | What it checks |
|---|---|
| `npx tsc --noEmit` | Typecheck (src, tools, tests) |
| `npm test` | 15 tests: determinism, save/load continuity, invariants, migration, split-day equivalence, economy, individuals |
| `npm run build` | Production bundle |
| `npm run balance` | 200-year multi-seed long run with warnings for runaway food, saturated mood, hunger, collapse |
| `npm run bench -- 500,2000,5000,10000,25000 --ticks 200 --json out.json` | Scaling benchmark |
| `npx tsx tools/people-report.ts [seed] [years]` | Lives report: crime, schooling, careers, homes, class, dreams, sample biographies |
| `node tools/browser-test.mjs <outdir> <seconds>` | Serves `dist/` (run the build first), drives Edge, clicks through panels, dialogs, powers, save/load, takes screenshots |

## Milestones (local commits only, nothing pushed)

| Commit | Milestone |
|---|---|
| e30ca85 | Baseline as found (verified) |
| 0130428 | Save integrity: versioned saves (v4), migrations, exact save/load continuity, test suite |
| 28b6dbe | Performance: 2-3x faster ticks; resumable days so a frame never blocks |
| f3ca9d6 | Economy: storage and spoilage, hedonic happiness, ledgers, upkeep, public works, tariffs, business cycle, causal memory |
| 849a338 | Individuals: fears, loves, lifelong dreams, schooling, careers, homes, class, crime and justice, biographies, family trees, bookmarks |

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

### Inherited from the baseline (preserved)
Procedural worlds (biomes, rivers, resources), citizens with traits, skills, memories, relationships, marriage and children; settlements, buildings, markets, trade, migration; factions, culture, technology, diplomacy, war, conquest, revolts, independence; religions, plagues, disasters, climate; divine powers; chronicle, charts, save slots, import/export.

## Performance (measured)

ms per simulated day, after a 30-day warm-up and 200 measured days. The benchmark tops towns up beyond carrying capacity, so population falls while it is measured; the "pop after" column gives the real size.

| Target | Baseline | M1 (perf) | M3 (now) | Pop after (M3) | Days/s (M3) | Save size, save / load |
|---|---|---|---|---|---|---|
| 500 | 2.98 | 1.80 | 1.56 | 509 | 640 | 2.6 MB, 77 / 19 ms |
| 2,000 | 7.75 | 3.50 | 4.40 | 1,865 | 227 | 5.6 MB, 167 / 74 ms |
| 5,000 | 24.0 | 12.0 | 11.0 | 3,613 | 91 | 10.7 MB, 184 / 86 ms |
| 10,000 | 48.9 | 19.5 | 22.8 | 6,081 | 44 | 19.6 MB, 361 / 127 ms |
| 25,000 | 152 | 58 | 67.6 | 15,120 | 15 | 50.0 MB, 927 / 481 ms |

Raw files: `bench-results/baseline.json`, `bench-results/m1-optimized.json`, `bench-results/m3-people.json`. Run-to-run noise is about ±10%. The M3 individual systems cost roughly 0-15% over M1. Each citizen costs about 3.7-4.5 µs per day.

**What this means in play:** up to about 2,000 people the sim runs several years per second at top speed. At 10,000 people it runs about 0.4 years per second, and the UI stays smooth because each frame has a budget (resumable days). 25,000 people works, but slowly: about 15 days per second.

## Architectural decisions
1. **The simulation stays on the main thread (for now).** The UI reads world objects synchronously in many places. Resumable days with a per-frame budget already keep rendering smooth. A Worker would need a snapshot protocol for every panel. Next step if needed: move `World` into a worker and send each frame a compact view (positions as a typed array, plus panel data on demand).
2. **Fixed-shape objects** (`blankCitizen`, `blankSettlement`) keep V8 property access monomorphic. Loaded saves are normalised through the same templates, which also fills in defaults for fields added later, so saves migrate cheaply.
3. **Causal memory**: `w.note(key, event)` records conditions such as a famine, drought, war or decay. Later events cite them as `causes`. Cited events are pinned so they survive log trimming. This drives "why did this happen" text and never invents causes.
4. **Narrative is deterministic and factual.** Biographies and chronicle text are templates over recorded events. No LLM and no network. Variation comes from id hashes.
5. **Relationships are `Map<number, number>`**, saved as ordered pairs so iteration order, and therefore determinism, survives reload.

## Known limitations
- The benchmark worlds are over-populated at start, so large-world numbers measure a population in decline.
- Wars are rare in long runs (about 0-1 per decade across 10-12 peoples). To be addressed in politics (M4).
- Treasuries in rich towns overflow into frequent festivals. Government spending priorities are part of M4.
- The archive of the dead is capped at 20,000 entries (the oldest, least renowned are dropped). Family trees through forgotten ancestors stop there.
- Grandchildren in the family tree are grouped by parent but the groups are not labelled.

## Continuation point
Next: **M4 politics**, built on `ext.dynasties` (type already in place):
- dynasties and reigns
- government types (tribal, monarchy, republic, theocracy) with succession laws and republic elections
- factions or power blocs inside a state, with plots and coups
- civil wars, separatism and independence driven by measured grievances
- political marriages and claims; trade pacts (`Relation.pact`); espionage
- treasury spending priorities
- more emergent wars (claims, grievances, resources)

After that:
- **M5 history:** causal chains in the UI, war records, turning points, a searchable archive.
- **M6 visuals:** era architecture, LOD, weather, caravans and armies, animated water.
- **M7 divine tools** and undo.
- **M8 replayability:** presets, snapshots and rewind, world codes.
