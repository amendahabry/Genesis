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

### Independent minds

- **New world → Independent Minds** (or tick *They live day by day*), with a local language model switched on in Settings.
- Choose **🕯️ Live** (key 6). One day then takes two minutes (a setting), and the clock, the town and everyone's routine follow the hour.
- A **live talk** shows above the feed. Open it to read each line as it is said, and what brought the talk on.
- A **Mind** page adds: today by the hour, what brought a thought on, views and questions of their own with every turn those
  views took and why, trials under way, and how their days have changed.
- **Talk**: type anything. They answer from their own mind, and the days slow down while you speak.
- Search past talks and thoughts in the feed. A settlement's page has a digest of each day's most telling talks, and
  **History → Ideas** lists what was first thought of there.
- **Settings → Read talks aloud** speaks the talk you are watching.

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
| `life.ts` | A person's day by the hour, habits, going to see, giving, and trials of their own |
| `own.ts` | Thoughts, talks and actions offered by a model: what they must rest on, what is refused, what they change |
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

In ordinary worlds with minds, the model may only put into words what the simulation has already decided, or pick from choices it was offered. `guard.ts`
rejects anything malformed or that mentions what these people cannot know, and the simulation's own words stay. Output is
never run as code.

It speaks to any server with the OpenAI chat format (llama.cpp, Ollama, LM Studio). **Settings → Minds** holds the address. The
game warns you if it is not on your own computer, because citizens' words and yours would be sent there. To run a local one:

```bash
node tools/mind-server.mjs <path to llama-server> <path to model.gguf>
npx tsx tools/llm-suite.ts <llama-server> out.json <models…>   # compare models on the game's prompts
npx tsx tools/mind-live.ts out.json --minutes 60               # leave a town alone with a model
npx tsx tools/mind-live-report.ts out.json report.md           # what happened in it
```

## Independent minds (`src/ai/cognition.ts`, `src/sim/mind/own.ts`)

In a world lived day by day the model does more than word things. It is given one person at a time and offers what that
person thinks, asks, says or resolves. The engine then decides what stands.

1. **Notice.** The prompt holds about eight things from that one mind: recent and old memories, what is in front of them today,
   beliefs, earlier views and questions, family, needs and ambition. It never holds another person's thoughts or the state of the world.
2. **Think.** The answer names the things it came from, a thought, perhaps a question, a guess and something to do, and
   whom they want to talk to.
3. **Talk.** Each line is a separate request made from the speaker's own mind and what has been said aloud. They may agree,
   doubt, disagree, change the subject, or leave. Someone standing close may join in.
4. **Think it over.** Each of them, alone, decides what to remember, whether they like the other more or less, which belief moved,
   and what to do.
5. **Act.** The engine offers only actions that exist: going to see something, giving, a change of habit, an intention, or a trial
   (do one thing, watch one thing, for 12 to 30 days). It carries them out with its own rules and says what they found.

**What is refused.** Anything resting on nothing in that mind; names, numbers and family they do not have; deaths, thefts, wars and the
like they have not heard of; things they claim to have seen or been told and were not; words for what is not yet discovered;
repetition; and any action the world does not allow. A guess, a fear, a question or a wrong opinion is always
allowed, and changes nothing except their mind.

These checks work on words, not meaning. They miss some unfounded statements: see the recorded run for how many.

**Trials** compare the first third of the days with the last. A change in the person's own body or spirits counts only beyond what
their neighbours went through in the same days. The view it came from is strengthened or weakened by the result. One trial on one
person proves little, and the townspeople do not know that.

**Replay.** Every accepted piece is recorded with its date. Stepping the same world with the same records, and no model, gives
the same world byte for byte. Without a model, people still live their days, keep habits and talk by the rules.

**Never in the way.** Requests run one at a time in the background, the player's first. The queue is short and has time limits. An
answer that comes after a talk has moved on is dropped. A talk the model cannot finish ends by itself.

## Choosing a model

Measured on this computer (i7-8750H, 32 GB, GTX 1050 4 GB, llama.cpp b13418 with Vulkan, 4-bit models):

| Model, on | reading / writing tokens a second | a reworded talk / a reflection, median s | accepted | requests a minute, 1 lane / 2 lanes | RAM / GPU MB |
|---|---|---|---|---|---|
| Qwen3.5-2B, GTX 1050 | 278 / 42 | 5.1 / 3.2 | 18 of 20 | 38.1 / 16.0 | 3345 / 1440 |
| Qwen3.5-2B, CPU | 116 / 15 | 10.0 / 6.4 | 18 of 20 | 17.3 / 20.5 | 3432 / none |
| **Qwen3.5-4B, GTX 1050** | 114 / 20 | 11.2 / 6.5 | 20 of 20 | 19.8 / 14.1 | 7059 / 3083 |
| Qwen3.5-4B, CPU | 42 / 8.5 | 24.8 / 13.6 | 20 of 20 | 9.7 / 12.7 | 8087 / none |

Every answer was valid in form; what was not accepted broke a rule of the game. The Intel UHD 630 gave no result, and why was not
looked into. Other work ran on the CPU for part of the suite, so real figures may be slightly better.

**Chosen: the 4B on the GTX 1050, one request at a time.** The 2B is about twice as fast, but left to think for itself it wrote mostly
word salad ("cut the sky"), while the 4B stayed on real events. Two requests at once were slower in all on this card. In play the
picture is drawn by the Intel GPU in the browser used for testing, so the two did not compete there.

## Hearing them

*Read talks aloud* uses the browser's own speech with voices installed on this computer. Voices that send text to a service
are never used. There is nothing to download or license, and it needs no GPU. It sounds plain. Better local
voices exist, but none fits for now: Piper's current engine is GPL-3.0, with licences that differ by voice, and Kokoro's weights are
Apache-2.0 but the usual way of turning English into sounds for it is GPL. Both would also compete with the language model
and the picture for the same small computer. Their speed here was not measured.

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
- `tests/mind-own.test.ts`: lived days, grounding, what a prompt may hold, trials, the whole loop with a stand-in model, replay and saves.
- `node tools/lives-test.mjs [outdir] [url]`: independent minds in a real browser, with a stand-in model or a real one.
- `node tools/mind-test.mjs [outdir]`: all of the above screens, played in a real browser.
- `npx tsx tools/mind-report.ts [seed] [years] [minds]`: let a town live and write down what it did.

## Known limits

- One community per world, at most 30 awake minds.
- Without a model, wording repeats: in the recorded ten-year run 65% of the lines spoken were different from one another, and
  over 30 years it was 63%.
- Without a model, the ideas people can hold are a written catalogue. They choose, combine, test, reword and pass them on, and do not invent
  ideas outside it. With one, they also form views and questions of their own.
- **People state invented facts in talk.** In the recorded hour, about 24 of 53 lines read by eye asserted something
  specific the speaker had no grounds for, and others then believed it. The world is not changed by it, but do not read their
  talk as news. Talk also goes round in circles, in new words each time.
- Most trials do not really test the idea they came from: the model often picks "watch the stores". The result still moves the view.
- With a 4B model on a GTX 1050, a new talk began about every three and a half minutes, and only one talk is held at a time.
- Writing has to be discovered, then learned. In six Stone and Bronze Age runs the thinking town had no writing within 80 years. Worlds begun in the
  Iron Age have it, and the first writings appeared there between years 5 and 16.
- A small town can shrink to a handful of people, and its conversations with it.
