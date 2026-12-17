# The Living Mind

One settlement in a world can have people who think: who perceive, feel, remember, wonder, talk, test what they
are told, change their minds and act on it. Up to 30 people at a time have an awake mind; everyone else lives by the
simulation's ordinary rules.

This is a model of minds made of rules, memory and seeded chance, with an optional language model for wording. It
makes no claim that anyone in it is conscious, or that what they say of themselves is evidence of experience.

## See it

- **New world → The Living Mind**, or the *Thinking minds* slider on any new world.
- In an existing world, select a settlement and press **Wake the minds of …**. One settlement per world.
- The **Minds** feed (bottom) shows thoughts and talk as they happen. It filters by kind, person, bookmarks, family,
  subject, and settlement or people. Click a line to read the whole conversation.
- A thinking person has a **Mind** page beside their Life page: what they are thinking, intend, wonder, feel,
  believe (how surely, and from whom), remember, have said, whom they trust, what news reached them, what they
  concluded and what they tried. **Follow** keeps the camera on them; **Their feed** narrows the feed to them.
- **Talk** lets you ask, advise, teach, argue, request and share, or type freely. Who you are matters: God is heard as a
  bodiless voice, an observer as a traveller, and in Mortal or Ruler Mode you are the person you play. They may doubt or refuse.
- **History → Ideas** traces each idea to whoever began it, who passed it to whom, how it changed, the schools and
  quarrels it caused, the stories that bent in the telling, and writings.
- `npx tsx tools/mind-demo.ts 11` prints one conversation that changed what someone did, then the same day with the two
  kept from talking. [LIVING_MIND_RUN.md](LIVING_MIND_RUN.md) is ten recorded years of that town.

## How it works (`src/sim/mind/`)

| File | Part |
|---|---|
| `types.ts` | The data of a mind: emotions, values, interests, episodes, beliefs, questions, intentions, trust, reflections |
| `perceive.ts` | What reaches a person: what they lived, saw or were near to. Nothing else does |
| `mind.ts` | Feeling, remembering and forgetting, believing, wondering, thinking |
| `topics.ts`, `reasons.ts` | What can be wondered about, the rival answers, and the arguments for each |
| `converse.ts`, `talk.ts`, `words.ts` | Who talks, why, how a conversation goes and what comes of it |
| `intent.ts` | Intentions, checked against the world when formed and while carried out |
| `culture.ts` | Reflection, writing and reading, schools, divisions, the lineage of ideas |
| `player.ts` | What a player's words can mean |
| `record.ts` | The only door for anything from outside: player words and model output |

**Limits on knowledge.** Every belief records how it was come by, from whom and when. News travels by witness and word of
mouth. A question has several rival answers, and evidence counts for more than hearsay.

**Discovery.** People test some answers in the world itself (resting a field, counting the cold). Proof can shorten the road
to a technology their people are already able to seek. It never grants one, and no words do.

**Determinism.** Minds use their own random stream, so a world without them replays exactly as before. Outside input is
logged with its date and replays with no model present.

## The optional language model (`src/ai/`)

Off by default, and nothing depends on it. One shared service (`service.ts`) serves every mind: a priority queue, one request
at a time, a budget, a cache, time limits, and a rest after failures. The simulation never waits for it.

The model may only put into words what the simulation has already decided, or pick from choices it was offered. `guard.ts`
rejects anything malformed or that mentions what these people cannot know, and the simulation's own words stay. Output is
never run as code.

It speaks to any server with the OpenAI chat format (llama.cpp, Ollama, LM Studio). **Settings → Minds** holds the address. The
game warns you if it is not on your own computer, because citizens' words and yours would be sent there. To run a local one:

```bash
node tools/mind-server.mjs <path to llama-server> <path to model.gguf>
npx tsx tools/mind-llm-bench.ts          # latency and acceptance on your machine
```

**Not yet tried with a real model.** The service, checks and replay are tested with stand-in providers, and the browser test
includes one that answers nonsense. How well a real model writes here, and how fast, is unmeasured.

## What it costs

`npx tsx --expose-gc tools/mind-bench.ts <seed> 20`: 20 years, 176×110, i7-8750H, Node 24, no language model.

| Seed | minds | people | days/s | day p50 ms | p99 ms | max ms | heap MB | save KB | of it minds KB | zipped KB | talks |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 42 | 0 | 392 | 1396 | 0.59 | 2.39 | 29 | 3.5 | 3021 | 0 | 635 | 0 |
| 42 | 12 | 388 | 1099 | 0.77 | 2.7 | 10.1 | 6.9 | 3977 | 886 | 806 | 625 |
| 42 | 24 | 363 | 914 | 0.89 | 3.59 | 17.1 | 7.9 | 4691 | 1624 | 960 | 1520 |
| 42 | 30 | 380 | 994 | 0.82 | 3.29 | 26.4 | 7.4 | 4644 | 1551 | 937 | 1094 |
| 11 | 0 | 351 | 1294 | 0.66 | 2.36 | 12.2 | 4.9 | 3213 | 0 | 675 | 0 |
| 11 | 12 | 287 | 1079 | 0.77 | 2.77 | 18.3 | 7.1 | 4111 | 992 | 823 | 587 |
| 11 | 24 | 302 | 851 | 0.98 | 3.49 | 16.6 | 9.5 | 5276 | 2058 | 1064 | 1437 |
| 11 | 30 | 349 | 796 | 1.02 | 3.96 | 33.7 | 9.3 | 5473 | 2137 | 1104 | 1443 |

Days per second varied by roughly 10 to 30% between repeated runs, so read small differences as noise. Worlds with and without
minds also diverge, because people act differently, so the rows do not hold the same population.

## Checks

- `npm test`: `tests/mind.test.ts` (memory, information boundaries, decision checks, relationships, saves, replay, writings) and
  `tests/mind-ai.test.ts` (the model service).
- `node tools/mind-test.mjs [outdir]`: all of the above screens, played in a real browser.
- `npx tsx tools/mind-report.ts [seed] [years] [minds]`: let a town live and write down what it did.

## Known limits

- One community per world, at most 30 awake minds.
- Without a model, wording repeats: in the recorded ten-year run 65% of the lines spoken were different from one another, and
  over 30 years it was 63%.
- The ideas people can hold are a written catalogue. They choose, combine, test, reword and pass them on; they do not invent
  ideas outside it.
- Writing has to be discovered, then learned. In six Stone and Bronze Age runs the thinking town had no writing within 80 years. Worlds begun in the
  Iron Age have it, and the first writings appeared there between years 5 and 16.
- A small town can shrink to a handful of people, and its conversations with it.
