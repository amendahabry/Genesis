# The Embodied World

The Awakening gave the thinking people of a town interests, questions, works and circles of their own. Until now
they were met mostly through panels, the archive and transcripts. This stage puts them in their town as bodies:
people who walk to where their day takes them, can be recognized, speak aloud and can be approached.

The rules of the earlier stages hold. The simulation stays authoritative and deterministic. Everything shown of a
person is derived from what the simulation holds about them. Nothing here writes to the world, so saves, replays
and the course of the world are unchanged. A model only proposes words, as before.

Status: Phase 0 done. Phase 1 (physical presence) has its core and a first view; see §2. Phase 2 (character representation) has its characters, gallery and close-up drawing in the 3D town; see §3.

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

Measured with the model (Qwen3.5-4B on the GTX 1050), the same town, seed and pace as aw2, one hour (`aw3`):

| Run | Talks | Ended on a plan | Ended with a bye | Ended on the matter | "my word" / "ten coins" lines | Endings alike another |
|---|---|---|---|---|---|---|
| aw2 | 18 | 15 (83%) | 1 (6%) | 2 (11%) | 18 (16%) | 3 (17%) |
| aw3 | 18 | 11 (61%) | 0 | 7 (39%) | 4 (3%) | 0 |

Talks now often end where the matter stands: "Wind can push a seed. It cannot pull a bone to mend itself."
/ "The rain brings mud that trips the feet." / "The sky is bright, Keia. It does not get tired like the ground."
Promises are still made where the talk was about work (11 in the hour), and the plans that remain are about the
work in hand ("I'll have you help me with the plow").

The other measures, aw2 against aw3 (`tools/diversity.ts`, `tools/mind-live-report.ts`):

| | aw2 | aw3 |
|---|---|---|
| Talks / distinct subjects | 21 / 21 | 21 / 21 |
| Talks mainly about getting by | 43% | 38% |
| Questions mainly about getting by | 27% | 23% |
| Ideas mainly about getting by | 37% | 31% |
| Spread of main subjects: talks / questions / ideas | 2.33 / 2.57 / 2.30 bits | 1.76 / 2.72 / 2.60 bits |
| How far apart people's minds are (0 alike, 1 nothing shared) | 0.67 | 0.71 |
| Lines adding almost nothing new | 7 of 114 (6.1%) | 14 of 133 (10.5%) |
| Lines refused as unfounded | 74 | 62 |
| Lines close to an earlier one | 1 (0.9%) | 0 |
| Model calls, failed | 344, 0 | 346, 0 |

Questions and ideas spread wider. Two measures went the wrong way. Talks' main subjects are less spread (most
of aw3's talks were about getting by, the sky or the land). More lines add almost nothing new: with fewer
promises to close on, some talks go on restating a point ("The earth will feel lighter with your hand." twice
over). One hour each is a small sample. If the next hours show the same, a talk that has stopped adding should be
let end without a plan. The replay without the model gave the same world to the last byte.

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
circle meetings in the following fortnight. It ran for 16 minutes of real time, one day a minute, days 780 to 795 (`gr1`):

- **Both meetings of the star-watchers' circle became group talks** (days 785 and 792), each with three people
  speaking (5 and 6 lines). They spoke to and about each other, and they disagreed: one held that the black storm was
  night, another had never seen it. The talks left marks: trust lost where one "knew otherwise", a 12-day watch
  begun, someone resolved to give more time to thinking. In the second talk, "Hot words, cold hearth" was a
  proverb that did not fit what was being said.
- **No town meeting was held.** In autumn a meeting over the coming winter is a chance each day. Once the model
  speaks, the run is no longer the rules-only run, and the draw that gave a meeting on day 781 there did not
  come here. A session that has to see a town meeting voiced needs a hardship meeting (empty stores or sickness),
  which is decided by the town's state, not by chance.
- The rest of the session was as in the hours before: 5 talks of their own, 84 model calls with none failed,
  1 of 29 lines adding almost nothing, no line repeated, and the replay without the model gave the same world to
  the last byte.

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

## 3. Character representation

### Choices

**Original procedural characters, no downloaded models.** Every person is built from what the simulation holds
about them, in code (`src/render/gl/figure.ts`), with no outside meshes, textures or rigs. The reasons:
- a person has to age continuously from birth to old age, and children have to resemble their parents. A fixed set of
  bought or downloaded models cannot do either;
- the figure has to match the portrait already shown in the panels (`src/ui/dom.ts`), which is drawn from the same
  hashes;
- there is no licence to track or to get wrong. Nothing here comes from outside the project, so §Licences has
  nothing to add for characters.

**One style throughout.** The figures are softly shaded and modelled smooth, and their colours are taken from the
portrait. They are stylized rather than realistic: no textures, and the proportions are close to life but simplified.
At the distances the town is watched from, the silhouette, the clothes and the colouring are what make a person
recognizable, and the face matters close up.

### What a person looks like (`src/sim/appearance.ts`)

`appearanceOf(w, c, atAge?)` is pure: it reads the person and returns everything a figure needs, with a `key` that
changes when the look does. It writes nothing.

- **The portrait's colouring, exactly.** Skin, hair colour, greying (from 55, white from 68), hair style, beard
  and headwear are worked out with the same hashes and thresholds as the portrait. A test compares the two for
  200 people of a world.
- **Inherited features.** Eighteen features (jaw, cheekbones, chin, nose width, length and bridge, brow, eye size and
  spacing, lips, ears, forehead, height, build, eye colour, how early they grey and go bald, freckles) are each the
  parents' mean, drawn 72% of the way toward it, plus some of the person's own. A test shows that children are closer
  to their parents than to others, by more than half.
- **Age.** Stature follows a growth curve: a third of adult height at two, half at five, three quarters at ten,
  full by eighteen. A child's head is larger for its body. From middle age come wrinkles, then a stoop; greying and
  balding follow the portrait. Small children wear a smock and carry nothing. Elders past 66 walk with a staff.
- **Clothing by era, trade, wealth and season.** Hide and wraps in the first ages, then wool and linen, later
  dyed cloth with trims. Each trade has its garment and cloth: a farmer's tunic, a straw hat in summer, a soldier's
  spear and cloak, a priest's robe, a merchant's dyed coat. Wealth adds dye, trim and fewer patches. Winter adds a
  cloak or hood.
- **The tool of their trade**: hoe, axe, pick, hammer, net, basket, scroll, spear or staff.

### The figure (`src/render/gl/figure.ts`)

One skinned mesh per person, about 9,000 to 14,000 triangles, in one draw call, with 20 bones and vertex colours.
- **The face is modelled.** The skull is shaped by the jaw, cheekbone, chin and forehead features. The eyes (white,
  iris in the person's eye colour, pupil, a lid that droops a little more with age), brows, nose, lips and ears all
  sit on the face's own surface. The nose is one smooth wedge, and the lower lip is on the jaw so the mouth opens to
  speak. Lines of age are added at the mouth and the forehead.
- **Hair and beards grow on the head's own shape.** Hair is a shell over the skull. Outside the hair, the shell sinks
  under the skin, so the hairline is where two smooth surfaces meet. The same is done for beards over jaw and cheeks,
  leaving the mouth bare.
- **Animations**, procedural, on the same skeleton:
  - walking: the stride follows the distance moved, so feet do not slide;
  - standing idle: breathing, weight shifts and glances;
  - working with their tool, by trade;
  - sitting (on a stool where there is none to sit on) and eating;
  - kneeling in prayer;
  - sitting on the ground looking up at the sky;
  - talking: the speaker gestures and moves the jaw, and the listener holds still with the head a little to one side.
- Age shows in motion too: the old stoop, take shorter strides and swing their arms less.

### In the town (`src/render/gl/life.ts`)

Close to the camera, the people drawn taller than 36 pixels are drawn as themselves, nearest first. Everyone else
stays the instanced figure in the trade colour, as before. A figure is built at most two a frame and rebuilt when
the person's look changes (they age, change trade or season). It is freed four seconds after leaving the view. How
many people are drawn this way is a graphics setting, "Close-up characters": low 8, medium 16, high 32, ultra 48,
cinematic 64, or none.

Measured on the Intel UHD 630 at 1920×1080, in the reference settlement's street views (`tools/gfx-gallery.mjs
--scenes tools/slice-scenes.json`):

| Scene | No close-up characters | 32 |
|---|---|---|
| v02-street | 15.0 fps (1% low 12.0) | 14.3 fps (1% low 12.0) |
| v03-lane | 13.9 fps (1% low 11.8) | 13.6 fps (1% low 11.8) |

The characters cost about 2–5% there. That machine's frame rate in these views is set by the town and the land,
not the people.

### The gallery (`characters.html`, `tools/characters-gallery.mjs`)

A page for judging the characters by eye, served by the dev server. It is not part of the game. It makes a world
(seed 42, 900 days) and shows real people of its town:
- ten thinking people in a line, each at something their days hold;
- a family: two parents and their children;
- one person at seven ages, 4 to 82;
- faces close up.

`node tools/characters-gallery.mjs [outdir] [seed] [days]` takes the pictures (default `test-output/characters/`),
writes who was shown and their triangle counts, and times the frame rate with everyone moving: 60 fps, the
display's limit, with 23 people on the Intel UHD 630.

### Tests (`tests/appearance.test.ts`)

- colouring matches the portrait for 200 people of a world (skin and hair, read from the portrait's own SVG);
- the look is the same asked twice and after a save and load, looking changes nothing in the world, and no two of
  60 people share a key;
- children are closer to their parents than to others;
- age: growth, wrinkles, stoop, greying, balding, the small child's smock, no tool for a child;
- the tools and garments of each trade.

### What it does not do (yet)

- **The 3D view does not place people by presence.** It still puts them where the simulation's day puts them, so
  its people walk and stand but do not yet sit, kneel, work or talk there. Those poses are seen in the gallery.
  Joining presence to the 3D town is the observer's work (Phase 6).
- **Close up, the figures are still simple**: no fingers, cloth that does not move, hair as one shell. They are
  meant to be watched at the distance of a street, not a portrait.
- **Expressions** beyond speaking (smiles, grief, anger) are not yet shown.
