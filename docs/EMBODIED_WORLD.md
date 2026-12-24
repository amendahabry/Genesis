# The Embodied World

The Awakening gave the thinking people of a town interests, questions, works and circles of their own. Until now
they were met mostly through panels, the archive and transcripts. This stage puts them in their town as bodies:
people who walk to where their day takes them, can be recognized, speak aloud and can be approached.

The rules of the earlier stages hold. The simulation stays authoritative and deterministic. Everything shown of a
person is derived from what the simulation holds about them. Nothing here writes to the world, so saves, replays
and the course of the world are unchanged. A model only proposes words, as before.

Status: Phase 0 done. Phase 1 (physical presence) has its core and a first view; see §2.

## 0. The foundation

### Tests and typecheck

At c87b925, with the uncommitted work in the tree (the second round of performance fixes in `economy.ts`,
`politics.ts`, `statecraft.ts`, `terrainMesh.ts` and `renderer.ts`): `npx tsc --noEmit` clean, `npm test`
184 of 184. That uncommitted work is left as it is and is not part of these commits.

### Talks that all ended the same way

The Awakening's open point: talks with the model most often ended in plans to meet or help. Measured with
`tools/endings.ts`, which sorts each talk's last two lines into a plan (meeting, going, helping, lending, paying,
"my word"), a goodbye, or the matter itself, and counts endings that are near copies of another:

| Run | Talks | Ended on a plan | Ended on the matter | "my word" / "ten coins" lines | Endings alike another |
|---|---|---|---|---|---|
| a0 (Human Condition, last hour) | 14 | 79% | 21% | 23% | 14% |
| aw1 | 23 | 96% | 4% | 18% | 43% |
| aw2 | 18 | 83% | 11% | 16% | 17% |
| cg2 (circle) | 5 | 60% | 40% | 18% | 0% |

The endings read: "Tomorrow evening at the well. I'll be there." / "I keep my word with Riai, and the debt stays
between us." / "Ten coins back by next season is fair."

**Cause.** From the second line of every talk, each speaker was offered up to three promises the engine can carry
out ("meet Teso at the well tomorrow evening", "lend Teso ten coins"), whatever the talk was about. Every promise
between the two from the last 30 days was also put before them, kept ones included. A small model takes what it is
offered: a promise is an easy way to close, and a promise already kept invites "I keep my word".

**The change** (`src/ai/cognition.ts`, `turnTask`):
- promises are offered only once the talk has turned to doing something: the last line, or the one before,
  speaks of help, work, food, coins, mending, the fields, going or meeting together (`turnedToDoing`);
- once a promise has been made in a talk, no more are offered in it;
- what is between the two is told only while it is current: an open promise falling due within three days, or one
  let down in the last fifteen; kept promises are no longer repeated to them.

Only what the model is asked changes. The engine's promises, their keeping and breaking, and replay are as before.
Test: `tests/mind-own.test.ts`, "promises are offered once a talk turns to doing something…".

Measured with the model, the same town, seed and pace as aw2 (`aw3`): *pending, see §0 results below*.

### Group talks with the model

Real-model group talks had been seen only for a circle (cg2). To find days when gatherings become group talks, the
aw2 town was run by the rules for 900 days (`test-output/gather-find.ts`, a scratch tool):

- **Group talks come from circles and town meetings only.** Over 900 days: circle meetings on 31 days, town
  meetings on 8 (9 people each), family meals with three or more thinking people on 10.
- **640 family meals were held, 630 with two thinking people.** A group talk needs three, so meals almost never
  become one.
- **No funeral and no wedding was recorded as a gathering in 900 days.** Mourners and guests are counted only among
  the 20 thinking people and must be close to the dead or the couple; in a town of 20 minds among some 150 people
  that almost never gives the two or three needed.

These are left for Phase 5 (gatherings), where they matter most: mourners, guests and family at table should
include people who do not think with the model, present and drawn, even if only those who do think speak.

A real-model session was resumed from a save made on day 780 of that run, one day before a town meeting and with two
circle meetings in the following fortnight: *pending, see §0 results below*.

### The 24-hour soak

`bash tools/soak.sh soak 24` is unchanged and still runs as documented (checked end to end earlier with
`LEG=3 bash tools/soak.sh trial 1 1`). It is for an overnight run; it was not run in this session.

## 1. Pace

A person walks 4.4 km an hour, so crossing a town of this size takes three to six minutes of the town's day. At the
live pace (one day in 60 to 480 seconds), that is between a tenth of a second and two seconds on screen: true to
the day, but too quick to watch. The model also takes about ten seconds a line.

Watching a town live therefore needs a slower pace than the live pace. One day in 24 minutes (a minute of the
town's day a second) makes a walk last minutes and fits a spoken line to the time it takes to say. That pace is
for the settlement and life observers (Phases 6 and 9). The presence itself keeps true walking times, so any pace
shows the same thing.

## 2. Physical presence (`src/sim/presence.ts`)

### What decides where someone is

Each thinking person already has a lived day: hours for waking, eating, work, and evening hours given to family,
visits (to someone named), practising a trade, walking out, prayer, rest, thought, watching the sky, what draws
them (with someone who shares it, sometimes) and teaching a child (`layDay`, `src/sim/mind/life.ts`). The
simulation counts those hours: a visit warms both, the sky watched stirs wonder, a child taught learns. Presence
makes each of them a place and a body:

| Hour of their day | Where | Body |
|---|---|---|
| wake, morning and evening meal, sleep | inside their home | unseen; the home's window is lit |
| work, practice | their field strip, or the door of their trade's building (workshop, market, temple, library, barracks), or their own doorstep | working |
| midday meal | where they work | eating |
| family, rest, reflection | their doorstep in fair weather and light; otherwise inside | sitting |
| visit | the doorstep of the one they visit, who sits with them if that hour is theirs to give; otherwise where that person is | sitting or standing |
| prayer | the temple's door, or the shrine by the well | kneeling |
| watching the sky | the highest open ground a little way past the last houses | looking up |
| walking out | the open land past the fields, the riverbank, or the edge of the town's land | standing |
| what draws them | that interest's place, as for circles: the high ground (sky, the land), past the fields (creatures), the well (people, justice), the workshop (making), the fire in the square (music, stories, meaning), the old stones (the past), the shrine (the gods), the edge of the town (what lies beyond), home (healing, numbers) | by the interest: gazing, working, kneeling, sitting |
| teaching a child | their doorstep, with the child | sitting |

Over these come today's gatherings: a town meeting fills the square from 17:00 to 18:24, mourners stand at the
burial ground from 10:00, a wedding is held in the square from 15:00, and a circle meets at its own place from
19:12. A talk under way (`talksAt`) brings the one who opened it to where the other is, and keeps them together
until it ends.

The weather is the town's own (`weatherOf`): rain or snow sends people indoors who would otherwise sit out.

### Companions

When someone's day takes another along (a friend who shares what draws them, a child taught, a friend visited), the
simulation counts the hours as spent together by both. Presence therefore shows both. A thinking companion comes
only if that hour is theirs to give; otherwise the one who wanted company goes alone. Someone shown only for the hours
another takes them along is marked `partial`, and is not covered outside those hours.

### Moving

A day becomes legs: stays and walks. A walk starts when the intention does, a few minutes later by who it is (so a
town does not move on the hour as one), and follows the town's ways from door to door (`routeBetween` in the town
plan's street grid) at 4.4 km an hour: a fifth slower for children, a quarter for the old, a fifth for the unwell.
People leave a building by its door and go in by it. When a gathering or a talk ends they go back to what their day
meant for that hour, unless less than half an hour of it is left.

At any hour (`posesAt`) each person has a position, a facing, a body (`walk`, `stand`, `sit`, `work`, `kneel`,
`gaze`, `talk`, `eat`, `sleep`), the words of what they are doing, and why (`cause`: the slot of their day, a
gathering, a talk, or someone else's errand they joined). Those at the same place at once are arranged around it,
facing its middle: two people about 1.2 m apart and facing each other, more in a ring.

### Space

Positions are in the town plan's cell grid (12 m a cell), anchored to what the plan holds: a lot, its doorstep, a
field strip, the square, or open ground the plan knows (`spots`: high ground, riverbank, open land past the fields,
the old stones, the edge of the town's land). A view puts the person at its own drawing of that thing. The 2D town
view does so now. The 3D village will do the same with Phase 2's characters, at the lots' built doors.

### What it does not do (yet)

- **People who do not think with the model keep the old placement**, the same for every day. Presence covers the
  thinking people and anyone their day takes along.
- **Routes run along the plan's tree of ways from the square**, so a walk between two neighbours may go by way of
  a junction nearer the square. A path search between any two cells would be shorter.
- **The hours of gatherings are fixed by their kind**, because the simulation records the day of a gathering but
  not its hour.
- **Inside a building no one is placed.** People are unseen indoors, as in the 2D view.

### Tests (`tests/presence.test.ts`)

- presence only reads the world: the same day twice, nothing changed, the same after a save and load;
- a day is unbroken: legs follow one another, no one walks faster than a walking pace, every walk ends where
  the next stay is, and sampled every minute no one jumps;
- what is seen is what their day says: in the test town, 13 kinds of hours checked against the slot of the day at
  that hour (work, prayer at the shrine, the sky from the high ground looking up, a friend's doorstep, asleep indoors
  at 2:00…);
- one who visits walks there, and the two sit 0.6 to 2.5 m apart, facing each other (6 visits in the test town);
- a town meeting brings its people to the square together; a talk brings the one who opens it to the other, and
  they face each other at a talking distance.

Building a day's presence for a town of 21 covered people takes about 6 ms, once a day, and again when a talk begins or
ends; the poses each frame are a lookup and a small arrangement.
