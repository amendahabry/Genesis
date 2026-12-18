# The Awakening

The Human Condition gave each thinking citizen of a "lives" world what they know, who
they are, their ties, promises, secrets and aims. Left alone, though, they still talked
mostly about getting by: in the last hour measured before this stage, 80% of the talks
the model voiced, 74% of the questions people came to and 81% of their ideas were mainly
about food, stores, prices and work. This stage gives them a world beyond their needs to
notice, things to care about, questions that come from what they saw, answers that
differ, things they make, people they gather with, and talk among several at once.

The same rules hold as before. Everything runs in the simulation, deterministically,
with or without a model. The model only proposes words, through `submit`, and every
record is logged so a replay without a model gives the same world. The words shown
are made by a model or by rules from each person's records. They are not evidence that
anyone is conscious, and the archive says so where it shows them.

## 1. What people notice (`src/sim/mind/awaken.ts`)

Each day, each thinking person may notice one thing beyond their needs, chosen from
what is actually around them at that hour:

- **The sky.** There is one sky for the whole world, from the day and the seed: a
  30-day moon, eclipses, a comet every few years, a night of falling stars each year,
  and two wandering stars whose meetings can be counted. Everyone in every town sees
  the same thing on the same night.
- **The land around them** within 14 tiles: peaks and their direction, rivers, the sea,
  forest, desert, snow, ruins, smoke from another town.
- **Creatures** of the land and the season, and anything they hunt or fish.
- **Life:** births, ages, children, the old, the sick.
- **People:** how siblings and neighbours differ, and how lives end differently.
- **Making:** buildings lately raised, a craftsman at work.
- **Music.**
- **Justice:** who is jailed, rich beside poor, taxes.
- **The gods.**
- **Their own body and feelings.**
- **The town:** how it grows or shrinks year to year.
- **Strange things.**
- **Old stories** from the town's own chronicle.

Only what the person could see from where they are is offered. A sighting names only
people of their own town, and the same sight is not noticed twice within 150 days.

## 2. What comes to draw them

There are 14 interests ("bents"): the sky, birds and beasts, the land, healing, why
people are as they are, making things well, music, stories, the past, what life is
for, numbers, the gods, what is fair, and what lies beyond. These are only names for
where a person's attention keeps going. What they hold is always their own sightings.

- **How a bent grows.** What is noticed feeds a bent, more so when it was striking and
  when the person's nature leans that way. Each person's leanings are measured against
  the town's average, so the whole town does not drift one way. Seeing the same kind
  of thing again stirs them less each time.
- **Held bents.** A bent becomes held at 0.45 and fades if neglected. A held bent records
  when it began and the sighting it began with.
- **Talk.** A talk full of a bent's words feeds those whose nature takes to it.
- **What it changes.** A held bent changes what is noticed next. It also changes how
  free hours are spent: watching the sky, going after what draws them, alone or with
  someone who shares it, or teaching a child. It changes whom they seek out (the
  `kindred` and `wonder` invites), what the model is told about them, and what
  they talk about. Something striking seen lately becomes a `marvel` concern; the one
  told may not care, may take it as a sign, may want it counted, or may disagree.

## 3. Questions and answers (`src/sim/mind/ponder.ts`)

A striking sighting may leave a curious person with a question about that very thing:

- "Why does the moon change its face?"
- "Why does the sun rise in a different place as the year turns?"
- "Why are people so unlike, even children of the same mother?"
- "Why should one person have so much more than another who works as hard?"

How likely this is depends on curiosity, intelligence and the bent. Seeing it again,
someone who carries the question may settle on an answer, though many never do. The
answer they reach follows their nature: the pious toward the gods, the careful toward
counting, the doubting toward "no one can know", the warm toward the heart.

Each answer is sorted by what kind of claim it makes:

| Sort | Example |
|---|---|
| a matter of fact | "It is the same moon, turning; it grows and shrinks in thirty days, always." |
| a matter of faith | "The gods give to some and not to others, for reasons of their own." |
| a view of life | "Happiness cannot be held, only noticed while it lasts." |
| a liking | (taste) |
| a guess past checking | "No one can know why the star wanders; we only see that it does." |

With a model, people's own thoughts, questions and ideas come from the model as before.
The model is now told what draws each person and may say what they have come to
believe.

**Ideas meet in talk.** When two people talk, one may find the other has wondered about
something they have an answer to, and offer it. Or the two may hold different answers
and have it out. Trust and how firmly each holds decide who is moved. Most are not
moved, but each now knows the other's answer.

**Two answers weighed.** Someone who comes to half believe two answers that pull
different ways notices it in time; the more thoughtful, the sooner. They settle it by
their nature:

- most keep the one nearer to how they see things;
- the doubting may let go of both ("Maybe no one can know");
- the open-hearted may find room for both.

## 4. Things made (`src/sim/mind/works.ts`)

People with a held bent, or who are courting, sometimes make something from their own
memories: a poem, a song, a story, a tale of how things came to be, a teaching, a
carving. Letters and journal entries come only once there is writing. The rules shape
the first form from the maker's memories. When a model is in use and has time, it
rewrites the work in the maker's voice; a draft that names people it may not, or adds
numbers, is refused.

Works are sung or told at gatherings and visits. Someone who hears a work twice learns
it, with their own reading ("It is about the gods, whatever its maker says"). A work is
lost when no one who knew it is left, unless it was written down. Each work keeps its
author, who carries it, how it was taken and when it was lost.

## 5. Circles (`src/sim/mind/circles.ts`)

Circles are never scripted. Every few days, someone who has repeatedly pursued a bent
with at least two others who also know each other may start meeting with them. If a
circle for that bent already exists in the town, they join it instead.

- **Leaving.** Members leave when they die, move away, lose the bent, or fall out with
  the one at its heart. A circle ends when fewer than two are left.
- **Meeting.** Each meeting is a memory for every member and strengthens their ties.
- **Splitting.** If members hold rival answers to a question the circle cares about,
  the minority may leave and found their own circle, "… who hold otherwise".
- **Children.** Teaching a child passes on what draws the teacher, and now and then a
  view they firmly hold. Only grown people think for themselves, so the child keeps it
  until they do (`M.young`). Then they remember who showed them and have a start on it,
  as far as their own nature takes to it. Over twenty years in a rules-only town, most
  grown pupils held at least one interest they had been shown; some let it go.

## 6. Talk among several (`src/sim/mind/gather.ts`, `src/ai/cognition.ts`)

A talk can hold more than two people (`Conversation.more`), and the scene is recorded
on it. Everything that lists a talk's people goes through one helper (`talkers`):
promises, bonds, claims, who is busy, and the UI.

**Which gatherings become talks.** When a model is in use, these become one live talk
voiced by the model:

- a town meeting
- a funeral
- a wedding
- a household at table
- a circle meeting

**What the simulation keeps.** It has already decided what was done: at a meeting, the
vote by respected voices on proposals the engine can carry out.

**What each speaker is told:**

- where they are and who is there
- how they feel about each person present
- at a meeting, which side they took

**How it opens.** A circle begins from something a member saw since it last met, not
from a set subject.

**Who speaks next.** The choice is weighted toward:

- someone named in the last line
- someone answering back
- someone who has said little
- someone whose interest it touches

**Ending.** One person may fall quiet and go while the rest talk on, and groups get more
lines before the talk ends. Repeats and settled agreement end a talk as before. Without
a model, the fixed lines remain as the fallback.

The talk is never just told to "discuss something else". New subjects come from new
experiences: a sighting, a question carried for weeks, a work heard, a gathering.

## 7. The archive of minds (`src/ui/archive.ts`)

The archive opens from the town's Minds section. Its tabs:

| Tab | Shows |
|---|---|
| Thoughts | live thoughts, with what each came from |
| Talks | talks under way and lately, with portraits, place and subject; 🔊 reads one aloud with the browser's own voices, so nothing leaves the machine |
| Questions | searchable; who asked, since when, from what, and every answer held, with who holds it and what sort of claim it is |
| Ideas | by subject: who first thought it, who holds or doubts it now, how often it was passed on |
| Works | by kind: the text, author, who carries it, how it was taken, lost or written |
| Circles | members, who left and why, splits |
| People | one person's life of the mind: what draws them and since when, what they hold and ask, what they want, how they have changed, circles, works, ties; and a button to speak with them, through the existing talk dialog, where they may disagree, refuse or ask back |

Each entry is marked "model" or "rules" according to who put it into words.

**The life card** also lists what draws a person.

**The town view at the live pace** shows a sign over people:

- ✨ watching the sky, out of doors at hours they would otherwise be in
- 🧭 going after what draws them
- 📖 teaching a child
- 💬 talking

People who have gone to someone stand around them, so a group talk is seen as a group.

## 8. Saves and replay

All new state is optional on `w.ext.mind`, so older saves load unchanged:

- `bents` on a mind
- `ints` and `with` on a tie
- `works`, `circles`, `towns` and `young` on the mind state
- `more`, `gather`, `scene` and `gone` on a talk

Habits for new activities are filled in for old lives (`L.hab[a] ??=`). The model's new
records, `work` and `open` with `more`, `gather` and `scene`, are logged and replay to the
same bytes.

## 9. Tests and tools

- `tests/awaken.test.ts`: one sky; local, diverging noticing; a held bent in free hours
  and in the prompt; save and load; questions with differing answers; works made,
  learned and lost, and the model's `work` record; circles forming and losing members;
  group talks with someone leaving; childhood teaching; answers meeting in talk and
  being weighed.
- `tools/archive-test.mjs`: the archive through the real UI in Edge (every tab, search,
  works by kind, a person's page, speaking to them, the life card, the signs in the town).
- `tools/awaken-probe.ts [days] [seed]`: a rules-only town summarized.
- `tools/diversity.ts <run.json>`: what talks, questions and ideas are mainly about,
  how spread out that is, and how far apart people's minds are.
- `tools/awaken-report.ts <save.json>`: interests, noticing, questions and answers,
  ideas passed and weighed, works, circles, group talks, teaching.

## 10. Measurements

### Before: the last hour of The Human Condition (`a0`, at fba7601)

Qwen3.5-4B Q4_K_M on a GTX 1050, 20 minds, seed 11, one day every 60 s, 60 minutes.

| | h2 (before the fixes) | a0 (after) |
|---|---|---|
| Testimony doubted by someone who saw otherwise | 34 of 84 (40%) | 6 of 50 (12%) |
| Trials refused: nothing they could watch would show it | 16 | 9 |
| Lines refused as unfounded; then said something grounded | 57; 19 | 59; 24 |
| Replies: agree / disagree / doubt | 38 / 17 / 16 | 46 / 7 / 9 |
| Lines adding almost nothing | 14.9% | 13.1% |
| Model calls; tokens read | 331; 290,773 | 313; 277,382 |

So the fixes for false distrust and needless refusals worked: wrongful doubt of what
someone was told fell to a third.

Diversity at a0 (`tools/diversity.ts`). Main subject "getting by":

- talks 80%
- questions 74%
- ideas 81%

Spread of main subjects: talks 0.91 bits, questions 0.88, ideas 0.74. People's minds
were 0.78 apart (0 alike, 1 nothing shared).

### The first hour with the Awakening (`aw1`, at 70f9193)

Same model, town, seed and pace as a0.

| | a0 | aw1 |
|---|---|---|
| Talks: main subject getting by | 80% | 74% |
| Talks touching anything beyond getting by | 80% | 100% |
| Questions: main subject getting by | 74% | 27% |
| Ideas: main subject getting by | 81% | 45% |
| Spread of main subjects (talks / questions / ideas, bits) | 0.91 / 0.88 / 0.74 | 1.15 / 2.91 / 2.22 |
| Distinct talk subjects | 15 of 15 | 22 of 23 |
| How far apart minds are | 0.78 | 0.75 |
| Talks begun; lines | 17; 84 | 24; 172 |
| Thoughts accepted | 68 | 22 |
| Replies: agree / disagree / doubt | 46 / 7 / 9 | 117 / 10 / 12 |
| Lines adding almost nothing | 13.1% | 20.3% |
| Near-repeats of an earlier line | 1.2% | 6.4% |
| Lines refused as unfounded | 59 | 54 |
| Testimony wrongly doubted | 6 of 50 | 9 of 89 |
| Model calls; tokens read | 313; 277,382 | 357; 327,948 |
| Replay without a model | same to the byte | same to the byte |

From the save at day 280 (`tools/awaken-report.ts`):

- **Noticing:** 125 sightings kept, spread over people, the sky, making, creatures,
  the land, meaning, music, healing and what lies beyond.
- **Held bents:** 7 people already held one (why people are as they are, the sky).
- **Works:** 4, two of them put into words by the model. One, Keia's "The Sky's
  Beginning", begins: "Green light hung in the north, moving like cloth in the wind. A
  storm came so black that it was night at midday…"
- **Circles and group talks:** none. Neither formed within these 60 days, and no
  hardship called a meeting.

Reading the transcripts:

**What worked.** Talk now starts from things seen and wondered about, and people disagree
over what no one can settle. For example:

> Narii: The dead stay near the ones who remember them, Rafaus. They wait for the soil to wake them up again.
> Rafaus: I have never seen a song wake the dead. The dead stay where they fall, Narii. They sleep in the dark earth.

**The loop.** Two pairs fell into a loop. A kept promise to meet opened a talk in which
they promised to meet again, and each said back what the other said ("I will walk the
land with you tomorrow evening"). Riai and Riamchem talked six times, four of them about
"walking out to look at the land". The talks about the dead and the falling stars also
drifted into plans once the disagreement was spent. This is where the rise in
agreement and near-repeats came from, and where the model's time went instead of
thoughts.

**The fixes (9e4500e):**

- Plans to be together are not offered again between the same two within 15 days,
  except within the one talk making them.
- Three agreements running that add little end a talk.

**A false refusal (e6f05ea).** Ri was refused for answering "They sit close tonight"
about the two wandering stars, because the sky a person is said to see did not include
them. Now it includes the wandering stars and the falling stars.

### The second hour (`aw2`, at 9e4500e, after the fixes)

| | a0 | aw1 | aw2 |
|---|---|---|---|
| Talks: main subject getting by | 80% | 74% | 43% |
| Questions: main subject getting by | 74% | 27% | 27% |
| Ideas: main subject getting by | 81% | 45% | 37% |
| Spread of main subjects (talks / questions / ideas, bits) | 0.91 / 0.88 / 0.74 | 1.15 / 2.91 / 2.22 | 2.33 / 2.57 / 2.30 |
| Questions only about getting by; reaching beyond it | 42%; 47% | 15%; 65% | 12%; 77% |
| Original questions; new views | 66; 95 | 55; 77 | 78; 99 |
| Own views that moved; crossed belief and doubt | 37; 20 | 27; 16 | 39; 22 |
| Thoughts accepted | 68 | 22 | 51 |
| Talks begun; lines | 17; 84 | 24; 172 | 23; 114 |
| Replies: agree / disagree / doubt | 46 / 7 / 9 | 117 / 10 / 12 | 49 / 17 / 14 |
| Lines adding almost nothing | 13.1% | 20.3% | 6.1% |
| Near-repeats of an earlier line | 1.2% | 6.4% | 0.9% |
| Lines refused as unfounded; then grounded | 59; 24 | 54; 23 | 74; 30 |
| Testimony wrongly doubted | 6 of 50 | 9 of 89 | 1 of 80 |
| Model calls; tokens read; tokens written | 313; 277k; 27k | 357; 328k; 28k | 344; 306k; 28k |
| Errors; replay | 0; exact | 0; exact | 0; exact |

What the second hour's talks were about:

- why people differ
- the far shore
- happiness
- the red star
- the body mending
- dry wind
- the stars
- making things well
- whether the gods hear
- songs
- the river
- the tired fields
- wood and tools

The answers people came to now include matters of faith (22 of 66, against 4 of 42 in
aw1). One example:

> Deine: Ri, tell me something. If I scrape my knee, the mud stays on. If I fall, the
> bone sets right. How does a man know his bone is fixed when he can't see it?
> Ri: Bone sets like the soil after rain. You feel waiting while the earth heals.

The loop of plans was gone, and so was most of the echoing. Two things remained.

**Weather refusals.** Talks died of refusals about the weather ("The wind is too strong",
"The sky is clearing"). The world gave people no weather beyond dry or wet. Now each
town has one weather a day (80b96cf): sky and wind, the same for everyone there. With
the words people use for it, plain talk about the day passes, and talk against it is
refused. The claim audit is unchanged: recall 0.77 and precision 0.85 on the labelled
set, 0.69 and 0.69 on the held-out set.

**Plans still end talks.** Talks still end in plans, more briefly now. The engine offers
promises it can carry out in every turn, and the model takes them up as a way to close a
talk. That is how people part, so it is not wrong, but it is the commonest ending.

### A circle talks (`cg1`, `cg2`)

Neither hour had a circle or a meeting, since circles take a year or more to form. So a
rules-only town was saved at day 702, when its star-watchers' circle (three people)
had formed, and the model ran on it for 15 minutes (`--resume`).

**cg1: no group talk.** One talk runs at a time, and a new one opened only when the
model was idle. A gathering lasts its day, and that day two others were talking
through it. Now a gathering's talk may begin beside one other (8be4990).

**cg2: the circle talks.**

> Skukiya: You think the sky is just a roof? No, it's a roof. But the stars move, and so does the sun, and that is not a roof.
> Zaius: I have wondered how far away the stars are, further than the mountains. They look very close at night.
> Qaiel: You ask how far they are? I do not know. Maybe further than the mountains. Maybe closer.
> Zaius: The sky is not a roof. It is an open place where the cold comes from. I will keep my eyes open for the wind.
> Skukiya: Those stars didn't fall from the sky. They were there before, and they're gone now. Where did they go?
> Qaiel: The sky is open. That means the wind comes in from everywhere, not just up. How do you know if they fell down?
> Skukiya: The stars fell and the wind came in. Who knows what's next?

(The replay check in these two runs says "DIFFERENT". That is expected: it rebuilds
the world from day 0 with the script's own settings, and this town was made with others.)

## 11. What is open

- **Gatherings in a long run.** Town meetings, funerals and weddings voiced as group
  talks have been tested only with the rules and the stand-in model, not with the real
  model in a long run. The 24-hour soak (`bash tools/soak.sh soak 24`) is where circles,
  splits, works passing between generations and group talks will show over years.
- **Puzzles without a model.** The rules' questions and answers come from a small
  catalogue per bent (`PUZZLES`). With a model, questions and ideas are its own and
  differ every run; without one, the same questions recur from town to town.
- **Plans as an ending.** Talks with the model still most often end in plans to meet or
  help. That is how people part, but it is the commonest ending; offering promises less
  often, or only when the talk has turned to doing something, is the next thing to try.
- **Few held bents in an hour.** Within an hour (60 days) few people come to hold a
  bent (7 of 20); held bents and works become common over years.
- **Figurative speech.** Lines like "The wind is too strong to hear a whisper" are still
  refused when only part of them is grounded.
