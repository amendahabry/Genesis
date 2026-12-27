# The Embodied World

The Awakening gave the thinking people of a town interests, questions, works and circles of their own. Until now
they were met mostly through panels, the archive and transcripts. This stage puts them in their town as bodies:
people who walk to where their day takes them, can be recognized, speak aloud and can be approached.

The rules of the earlier stages hold. The simulation stays authoritative and deterministic. Everything shown of a
person is derived from what the simulation holds about them. Nothing here writes to the world, so saves, replays
and the course of the world are unchanged. A model only proposes words, as before.

Status: Phase 0 done. Phase 1 (physical presence) has its core and a first view; see §2. Phase 2 (character representation) has its characters, gallery and close-up drawing in the 3D town; see §3. Phase 3 (individual voices) has its engines compared, a voice for each person and a local voice server; see §4. Phase 4 (spatial conversations): talks happen between bodies in the 3D town and are heard from where the observer stands; see §5. Phase 5 (group gatherings): each kind of gathering arranged its own way, with its grave or fire; see §6. Phase 6 (the observer camera): turning, the street at a person's height, following from behind and through someone's eyes, watching a talk, glides; see §7.  Phase 7 (meeting the inhabitants): in the street, face to face; name, doing, family, troubles; no name known until given; see §8. Phase 8 (the physical environment and the day's atmosphere): one weather, the households' hours in their windows and smoke, a fire's light, and the sound of the place; see §9. Phase 9 (seamless observation): the world, a settlement and a life, watched in turn on one world, and the interface hidden entirely; see §10.  Phase 10 (one reference settlement): A Town Alive, its people met after their first year, their own talks walked to and heard, and no one in the river; see §11. Phase 11 (performance and reliability): slow answers, busy voices and a reset graphics chip handled, measured with a stand-in for the model; see §12. Phase 12 (acceptance): the whole of it tested together and a day recorded, with a stand-in for the model; the session with the real model has not been run; see §13.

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

## 4. Individual voices

### What was looked at

Hardware: an Intel i7-8750H (6 cores, 12 threads), 32 GB of memory, and the GTX 1050. The GTX 1050 belongs to the
language model and crashed Windows under CUDA earlier on this machine (see `D:\ai-tools\arabic-tts`), so every
voice engine here runs on the CPU only.

| Engine | Kind | Voices | Its licence | Its voices' licence |
|---|---|---|---|---|
| **Kokoro-82M** (hexgrad), PyTorch | StyleTTS2-like, 82 M parameters | 28 English (American and British), graded A to F by its author | Apache-2.0 | Apache-2.0 (in the same repository) |
| **Kokoro-82M ONNX** (onnx-community export) | the same model for ONNX Runtime, full and 8-bit | the same | Apache-2.0 | the same |
| **Piper** (`piper-tts` 1.9.2) | VITS, very light | one per voice file; `libritts_r` holds 904 speakers | GPL-3.0-or-later | each voice its own, see below |
| Browser speech (`speechSynthesis`) | the voices of the operating system | Windows: a few | the browser's and the operating system's | the operating system's |

**Piper's voices show why a voice's licence must be read, not assumed.** The model cards, as downloaded:
- `en_US-libritts_r-medium`: LibriTTS-R, CC BY 4.0 (attribution);
- `en_GB-northern_english_male-medium`: CC BY-SA 4.0;
- `en_GB-alan-medium`: "All rights reserved", **not licensed for commercial use**;
- `en_US-ryan-high`: CC BY-NC-SA 4.0, **non-commercial**;
- `en_US-amy-medium` and `en_GB-jenny_dioco-medium`: "see URL", not settled here.

**The software around the models:**
- `kokoro` and `misaki` (Kokoro's text front end): Apache-2.0;
- `onnxruntime` and `faster-whisper`: MIT;
- `torch`: BSD-3-Clause;
- `spacy` and `en_core_web_sm`: MIT;
- `phonemizer-fork` and the espeak-ng library that `espeakng-loader` brings: GPL-3.0;
- `scipy`: BSD.

The GPL parts (espeak-ng, phonemizer, Piper) run only inside the separate local voice server. They are not part of
GENESIS and are not shipped with it: GENESIS talks to the server over HTTP on this computer. Anyone distributing a
voice server would have to meet those licences themselves.

Nothing here is a paid service, and nothing is sent off the computer.

### The benchmark (`tools/voice/bench.py`)

The test set was 24 lines from the aw3 hour, chosen across the range of lengths (3 to 40 words, about 1 to 9 s of
speech). The engines ran on 4 CPU threads, one line at a time, with the language model not running. Intelligibility
was measured by Whisper small.en (int8, on the CPU), which transcribed each clip; the word error rate is over
ordinary words, because names are not in any recognizer's vocabulary.

| Engine | Voice | Wait for the audio of a line (median / longest) | Speed | CPU seconds per second of speech | Word error |
|---|---|---|---|---|---|
| Kokoro, PyTorch | af_heart | 2968 / 5338 ms | 1.6× real time | 2.26 | 3.6% |
| Kokoro, PyTorch | am_michael | 3178 / 5797 ms | 1.7× | 2.22 | 4.4% |
| Kokoro, ONNX 8-bit | af_heart | 2053 / 3592 ms | 2.2× | 1.74 | 3.6% |
| Kokoro, ONNX 8-bit | am_michael | 2397 / 4194 ms | 2.3× | 1.73 | 4.4% |
| Kokoro, ONNX 8-bit | bf_emma | 2223 / 3495 ms | 2.3× | 1.73 | 3.6% |
| Kokoro, ONNX 8-bit | bm_george | 2393 / 4107 ms | 2.3× | 1.72 | 4.4% |
| Kokoro, ONNX full | af_heart | 2052 / 3666 ms | 2.2× | 1.74 | 3.6% |
| Kokoro, ONNX full | am_michael | 2351 / 4240 ms | 2.2× | 1.77 | 4.0% |
| Piper | libritts_r #12 | 68 / 1387 ms | 15× | 0.37 | 4.8% |
| Piper | libritts_r #400 | 63 / 141 ms | 21× | 0.36 | 4.4% |
| Piper | northern_english_male | 91 / 186 ms | 21× | 0.34 | 8.9% |

What the numbers say:
- **Intelligibility is alike**, 3.6–4.8% word error, except the northern voice at 8.9%. Some of Kokoro's errors are
  names read as English words: "Da" as "duh", fixed since (see names below).
- **Speed is where they differ.** Piper is ten times faster and uses a fifth of the CPU. Kokoro makes a line in about
  half the time it takes to say it, so a line is ready before the one before it ends, provided lines are asked for
  ahead. At 1.7 cores while speaking, it is a real load on a CPU that also runs the simulation and feeds the
  integrated graphics.
- **The 8-bit ONNX model is no faster than the full one on this CPU.** It is used because its file is a quarter of
  the size (92 against 326 MB) and it sounds the same by this measure.

**Naturalness was not measured by ear in this session.** Kokoro is widely judged far more natural than Piper's
medium voices, and its author's grades rank its voices. Still, that is for the listener to confirm:
`test-output/voice-bench/listen.html` plays every line in every voice side by side.

**Choice:** Kokoro-82M through ONNX Runtime, 8-bit, is the default voice server. It is natural to the extent its
reputation holds, and it is Apache-licensed throughout, voices included. Its cost is acceptable because lines are
made ahead and cached. Piper is the fallback candidate for weaker machines: it is fast and libritts_r is CC BY.
It is not wired in yet, because its 904 speakers are not labelled by sex or age, so a voice could not be matched
to a person.

### Each person's voice (`src/sim/voice.ts`)

`voiceOf(w, c, atAge?)` is pure, like `appearanceOf`: the same person sounds the same in every session and after a
save and load, and asking writes nothing.
- **Timbre**: a weighted blend of two of the engine's voices of their sex, chosen from those graded C or better
  (10 women's, 5 men's), with weights of their own, kept for life. In a test town, 137 adults have 137 different
  voices and 132 different blends of timbre. The engine's stock voices are 28, of which 15 are graded C or better.
- **Accent**: one of the engine's two English accents, the same for everyone of a realm.
- **Age**: a child's pitch is up to about 4.5 semitones higher and their pace quicker; a boy's voice falls through his
  teens; the old are a little lower and slower. Pitch is moved by resampling, with the pace adjusted so that the
  length comes out as asked.
- **Pace**: from temperament. The hot-tempered and charming are quicker, the devout and simple slower; illness
  slows speech.
- **Emotional delivery**: Kokoro has no control for emotion, so delivery is carried by pace, pitch and pauses.
  - How a line is meant (its act in the talk): a doubt is slower, lower and comes after a pause to think; a
    disagreement is quicker; agreement comes readily.
  - The speaker's strongest feeling, when strong: grief is slower and lower; fear and joy quicker and higher.
  - The engine itself reads punctuation (? ! , .) as intonation and rhythm.

### Names

Invented names must sound the same every time.
- **One pronunciation per name.** The first time a name is met, the server writes its sounds to `names.json` in its
  data folder. From then on that name is always read with those sounds, in any sentence, whatever a later front end
  would say. A name can be corrected there by hand.
- **Names are read by spelling rules.** The front end's dictionary would read "Da" as "duh", so names are always
  given espeak-ng's reading of their spelling instead: "Da" is "dah", "Teso" is "TEE-so", "Keia" is "KAY-uh".
  Only words that are names of people or places in the world are treated this way.
- **What is not settled.** Some readings are an English speaker's guess at a foreign spelling ("Ri" as "rye"). The
  world's language generator (`Language` in `sim/types.ts`) does not say how its vowels sound, so there is no
  truer reading to give yet.

### Speaking in the game (`src/ui/voices.ts`, `tools/voice/server.py`)

- **Asynchronous**: a line is asked of the server when it is next or the one after. Each is made while the one before
  plays, and nothing in the world waits for speech.
- **Natural timing**: a pause before each line, set by how it is meant. It is longer before the answer to a question,
  a doubt or a disagreement, and varies a little.
- **Not overwhelming**: one voice at a time, never more than three lines behind. Older lines are dropped before they
  are made.
- **Cached**: lines are kept on the server's disk (keyed by engine, model revision, voice, accent, pace, pitch, text
  and the sounds of the names in it) and decoded in the page. A talk heard again costs nothing.
- **Subtitles**, optional: the speaker's name and the words while they are spoken.
- **Settings**: "Read talks aloud" as before, plus "Each person's own voice", the voice server's address (it must be
  on this computer, or the setting is refused), and "Subtitles". The archive's 🔊 plays a whole talk in its people's
  own voices when the server runs.
- **Fallback**: without the server, the browser's own voices, as before.
- **The server**: it listens on 127.0.0.1 and answers only pages from this computer. It takes 735 MB of memory and
  about 14 s to start, and it makes one line at a time on 4 threads, below normal priority (§12). Run it with
  `D:/ai-tools/genesis-voice/.venv/Scripts/python.exe tools/voice/server.py`. The environment is set up as in
  `tools/voice/README.md`.

Measured in the real app (`tools/voices-test.mjs`, Kokoro ONNX 8-bit):
- a three-line talk was spoken in order, with subtitles;
- each line started within 15 ms of the end of its pause, so none waited for synthesis;
- heard again, every line came from the cache;
- a burst of ten lines left seven unsaid rather than falling behind;
- with no server, the line went to the browser's voices.

### Tests

- `tests/voice.test.ts`: a voice is stable and read-only, and the same after a save and load. Voices differ from
  person to person and use only voices of the right sex. A realm shares an accent, and timbre is kept for life. Age
  is heard: children high and quick, a boy's voice breaking, the old lower and slower. Delivery follows how a line is
  meant and what the speaker feels. Quotation marks and the like are removed before speaking.
- `tools/voices-test.mjs`: the in-app run above.
- `tools/voice/bench.py`: the benchmark and its listening page.

### What it does not do (yet)

- **No positional sound** in this phase; Phase 4 places voices in space (§5).
- **Not checked with the language model running.** The voice server and the language model have not been run
  together. Both share the CPU, and the model also uses it in part, so their effect on each other is not yet measured.
- **No laughter, sighs or whispers.** Kokoro does not make them.
- **No Piper option**, for the reason above.

## 5. Spatial conversations

A talk now happens in the 3D town, between two bodies, and is heard there from where the observer stands.

### Where the people stand (`src/render/gl/glRenderer.ts`, `src/render/gl/life.ts`)

The 3D town used to show the thinking people where the simulation's coarse position put them, walking or standing.
It now places them by presence, as the town view does: both views ask one holder (`TownPresence` in
`src/sim/presence.ts`), which keeps the town plan and the day's presence and makes them again only when the day
changes or a talk begins or ends. The plan's cells are turned into the 3D town's coordinates as the village is built
from the same plan (`village.ts`: a cell is a third of a tile from the town's corner tile). Those indoors are not
drawn, as in the town view. The figures take the pose presence gives them: standing, sitting on the ground to look at
the sky, at work, kneeling, looking up or down, talking.

When two decide to speak:
- **They come together.** The one who opens the talk walks from where they are, along the town's ways at a walking
  pace, to where the other is (their doorstep, if the other is indoors). Where the other "is" is now where their legs
  so far actually put them: at a town meeting, out with a companion, at an earlier talk, or where they are walking to.
  Before this phase it was where their plain day had them, without those, and up to a quarter of an hour early; the
  browser test found talks held 80 m and more from where the one spoken to stood. The opener sets off at once (others
  set off up to a quarter of an hour after an intention's hour, §2; at the live pace that is several seconds, half a
  short talk). A talk that begins the moment their day
  does now starts from where they woke, not at the meeting place (fixed in this phase).
- **They face each other at a talking distance**, 1.2 m apart; three or more stand in a ring, facing its middle.
- **They stay until the talk ends**, and a moment after its last line (`LINGER`, a tenth of an hour), then each goes
  on with their day. Before this phase a finished talk vanished from presence at once and both were snatched back
  to wherever their day had them; talks over today now stay in, with their end.

### Turns, gestures and answers (`src/render/gl/figure.ts`, `src/ui/voices.ts`)

The one whose line is being heard is the one drawn speaking: hands moving with the words, the jaw, the head. The
others listen, head a little on one side, nodding now and then. In the pause before a reply (the delivery's
pause, §4), the one about to answer shows how they take what was said, by the reply's act: a nod when they agree,
a shake of the head when they disagree, a hand to the chin when they doubt or are unsure. With voices off, the one
who last said a line is drawn speaking for about as long as it would take to say.

### Heard in space

When the observer is in the town (the 3D view, close enough that people are drawn as figures), they listen from
near what they look at: a fifth of the way from the ground point in the middle of the view to the camera, turned as
the camera is. Close in among the houses that is about 6 m from the middle of the view; pulling the camera back
takes the ear up and away with it. (The first version listened from the camera itself, which even at the closest view
is about 30 m from what it looks at, so a talk in the middle of the view was always faint and muffled.) Each line is placed at its speaker (a WebAudio `PannerNode` with head-related panning, 1.5 m above the
ground, moved each frame as the speaker moves) and the listener follows the camera's position and direction:
- **Quieter with distance**: the inverse law from 2 m (`rolloffFactor` 1.2), so a talk at 4 m is a little under half
  as loud as at 2 m (0.45) and one at 20 m about a twelfth (0.085).
- **Clearer close by**: further off, the higher sounds go first (a low-pass filter from 20 kHz close by down to
  1.2 kHz at 40 m and beyond, `muffle()`), as speech sounds across a square.
- **Not heard out of earshot**: beyond 40 m (`EARSHOT`) a line is not spoken at all, nor made by the voice server.
  This is measured when the line is said, and again when its turn comes, from where the speaker is then (the voice
  comes from there). At the live pace a game hour passes in a few seconds, so a speaker may already have walked on
  by the time their line would play; it is then not heard.
- **A talk followed on purpose** (its panel open, a watched person, the archive's 🔊) is heard as before, wherever
  the observer is, unplaced.

### Several talks at once

Several talks can go on in different parts of the town; each is drawn where it is. Voices are not mixed: one line
is heard at a time. Of the lines waiting, the first of each talk is a candidate (a talk's lines keep their order),
and the nearest of those to the listener is spoken next; a followed talk counts as nearest. At most three lines
wait (§4), so a far talk does not hold up a near one, and moving the camera to a talk makes it the one heard. How many
talks the model holds at once is the cognition setting `talksAtOnce` (one by default, since each one more slows every
talk on this hardware); the rules for space above do not depend on it.

### Tests

- `tests/presence.test.ts`: the views share one presence, made once a day and the same as presence for the hour,
  and a town that is not the thinking town has none; a talk that begins at the first moment of the opener's day is
  walked to (fails without the fix); the one spoken to at a town meeting is met there (fails without the fix); a talk over today keeps both together until a little after its last line, then
  they walk on with no jump.
- `tests/voice.test.ts`: voices further off are muffled more, never below 1.2 kHz, and not at all close by.
- `tools/spatial-test.mjs`: the real app with a stand-in model and the voice server, at the live pace, the camera
  over the thinking town. It waits for a talk the model opens, then checks that the opener walked over, the distance,
  the facing, and that both are drawn as themselves. The stand-in opens only a few talks a day, so for the voices the
  test opens its own (as the app does when someone comes to speak with the player) and stands over it: its lines are
  heard, placed where the speaker stands; the one heard is the one drawn speaking; stepping back 25 m the voice is
  further and less clear; the next to answer reacts first. Then a second talk is opened more than 50 m away (beyond earshot): both go
  on at once, each where it is, and over the first, nothing of the second is heard and never two voices at once.
  Every line heard in the town was within earshot, and from six tiles away a talk is not heard. Pictures:
  `talk-close.png`, `talk-heard.png`, `talk-closer.png`.

### Results

Two runs of `tools/spatial-test.mjs` in a row, all checks passed in both (seed 42, the stand-in model, the Kokoro
voice server, headless Edge at 1600×900):

| Measure | Run 1 | Run 2 |
|---|---|---|
| Distance between the two talking | 1.20 m | 1.20 m |
| Facing (cosine of each one's heading to the other) | 1.00 / 1.00 | 1.00 / 1.00 |
| Voice off from its speaker | 0.00 m | 0.00 m |
| Heard close by: distance, clear to | 5.6 m, 15.6 kHz | 5.8 m, 15.3 kHz |
| Stepped back: distance, clear to | 28.4 m, 4.0 kHz | 30.0 m, 3.8 kHz |
| The answer before a reply | a nod | a shake of the head |
| Two talks at once: apart | 81 m | 110 m |
| Over the near one for 40 s: lines heard from it / from the far one | 5 / 0 (it said 4) | 5 / 0 (it said 4) |
| Two voices at once | never | never |
| Frames per second over a talk (headless, not the target machine) | 60.1 | 59.2 |

`tools/presence-test.mjs` (the town view against presence) passed after the changes to presence: everyone drawn where
presence puts them at five hours, no one indoors drawn, the visit walked to and sat at.

Getting there took a dozen runs, and most of what they found was in the game, not the test:
- The talkers were not drawn close up, because the close-up figures were chosen by the simulation's coarse position.
- A talk at the first moment of the opener's day had them at the meeting place from dawn.
- The one spoken to was met where their plain day had them, not where they were (above).
- The opener waited up to a quarter of an hour of game time (several seconds) before setting off.
- A finished talk snatched both back into their day.
- Lines played after their speaker had walked out of earshot.
- The listener at the camera made every talk sound far off.
The test had its own faults: it first waited at night, before any talks; then followed talks the stand-in model
rarely opens (it now opens its own, as the app does); and once it moved the camera to a place that was not a number.
That last made the listener's position not a number, and setting it threw an error in every frame, stopping each frame
partway. Sound now never stops a frame, and positions are checked before use.

### What it does not do (yet)

- **No murmur.** Talks out of earshot, or waiting their turn, make no sound; a murmur of voices in a busy square would
  be the next step.
- **No interruptions.** A talk ends when the model or the rules end it. Someone walking up to two who are talking
  does not join or interrupt them (group talks come from circles and town meetings, §0).
- **Only the thinking town.** Presence covers the town whose people think; elsewhere people are drawn where the
  simulation's coarse position puts them, as before.
- **Not checked with the language model running.** As in §4.

## 6. Group gatherings

People come together in the town as what brings them together asks. Every gathering shown is one the simulation
recorded (`gather.ts`: a town meeting, a burial, a wedding, a household's meal; `circles.ts`: a circle meeting), with
the people it recorded, at the hour its kind keeps. How they stand, sit or kneel comes from what the simulation
holds about each one; nothing is written back.

### Each kind its own way (`arrange` in `src/sim/presence.ts`)

| Gathering | When, where | How they are arranged, and from what |
|---|---|---|
| Town meeting | 17:00–18:24, the square | The most respected (the weight of their word in the meeting's votes) stands before the others, facing them; the rest stand in an arc facing that one, 0.8 m apart, those who wanted the same thing together, a step's gap between one side and the next |
| Burial | 10:00–11:30, the old stones outside the town | A grave (a mound, a stone at its head). The dead person's spouse, parents and children kneel at it; the others stand in a ring behind them; all heads bowed. The dead are found in the archive by the name the record keeps and the day they died. |
| Wedding | 15:00–16:24, the square | The two face each other 0.9 m apart in the middle; the guests stand in a ring facing them, each one's kin (or, failing kin, those fonder of them) on their side |
| Circle | 19:12–21:00, its own place (the high ground, the stones, the square…) | Seated on the ground in a ring round a fire, the one who leads it at its head |
| A household's meal | 18:30–19:24, their own doorstep, only on a fair evening | Seated close round, eating; on any other evening, indoors as always |

Gatherings in the square stand 7 m from its middle, each kind on its own side, clear of the fire pit (first era) or
the well (later). A circle that meets "at the fire in the square" lights a fire of its own there.

**A talk among those gathered is held where they are.** The model's group talks at a meeting, a circle or a meal
(gather.ts `groupsToday`) used to be laid over the gathering like any talk: the talkers moved into a second ring of
their own at the same place. Now a talk whose people are all at the same gathering leaves the gathering as it is:
those speaking are marked as talking where they stand, sit or kneel (standing, they take the talking pose; seated or
kneeling, the head comes up and a hand moves with the words), the others listen, and the voices are placed as in §5.

**A gathering comes before a visit.** Someone their day sends to visit a person who is at a gathering meets them
there, rather than taking them home from it (the circle test found a member taken away by a visitor).

### What the views draw

- **The 3D town** (`src/render/gl/props.ts`): the grave and the fire (stones, crossed logs, a flickering flame), there
  only while the gathering is. Circles and households at table sit on the ground, without stools. Standing mourners
  bow their heads.
- **The town view**: the same grave and fire, drawn at the scale its people are (about three times life size).

### Tests

- `tests/gatherings.test.ts` (8): the town meeting (facing the first to speak, an arc, sides together); the burial
  (kin kneeling nearest the grave, heads bowed, the grave there only for the burial); the wedding (the two facing at
  0.9 m, each family on its side); the meal out of doors on a fair evening; a circle (a ring round its fire, seated, the
  leader among them; fails without the visit fix); a talk held where they are gathered (no one moves; those talking
  marked); in the square, no one within 3.5 m of its middle; read-only and the same after a save. No two people closer
  than 0.6 m in any of them.
- `tools/gatherings-test.mjs`: the real app, the rules alone, the live pace's clock held. One of each gathering is
  added to today's record and each looked at in its hour in the 3D town (form, facing, kneeling, bowed heads, props,
  close-up figures), then the burial in the town view. Pictures `g1-burial.png` to `g6-town-burial.png`.

### Results

`tools/gatherings-test.mjs`, seed 42: all passed. The burial: 6 mourners, 2 kin kneeling, nearest 1.65 m apart, all 6
drawn close up. The wedding: 9 there, the two 0.9 m apart facing, nearest 0.8 m. The meeting: 8 there, all facing the
first to speak. The circle: 6 in a ring 1.2 m from the fire. 60 frames per second (headless, not the target machine).
The meal was indoors: that evening was not fair, so the out-of-doors meal was checked only by the unit test.

### What it does not do (yet)

- **The indoor meal is not tested** in a world whose evening is foul; only the out-of-doors case is.
- **No procession**: people walk to a gathering as to anything else, one by one, not together; the bride and groom do
  not arrive together, the dead are not carried.
- **Rule-made words are not spoken.** The lines a gathering records by the rules (a mourner's few words, a meal's
  talk) are not voiced; only the model's group talks are, as in §5.
- **The one first to speak at a meeting stays in front** for the whole meeting; who holds the floor does not change
  with each speaker, only who is marked as talking.
- **A first name finds the dead**: the funeral record keeps only a first name, so if two of that name died, the most
  recent before the burial is taken.

## 7. The observer's camera

The 3D map's camera was a point on the ground, a scale and a tilt that came with the scale, always facing north; at
its closest it stood some 27 m off and 10 m up. It now turns, comes down into the street, follows someone's body as
drawn, sees through their eyes, goes to a talk and watches it, and glides between far places. The geometry is in
`src/render/gl/observer.ts` (no three.js, unit-tested); the renderer and the app put it to use. Nothing here touches
the simulation.

### What one can do

| | How | What it does |
|---|---|---|
| Turn | <kbd>Q</kbd> <kbd>E</kbd>, <kbd>Alt</kbd>+drag | Turns the view about its middle; <kbd>WASD</kbd> and dragging then move the way it looks. <kbd>Home</kbd> faces north again. The middle and right buttons still pan, as before. |
| Down into the street | the wheel, past the old closest view | From the old closest (1600 px a tile) to the new (7000) the camera comes down to some 1.8 m, looking along the street at chest height. Walking there is at a brisk walk (2.5 m/s), not the map's pace. The wheel steps nearer or farther about the middle of the view. |
| Follow from behind | <kbd>F</kbd> twice on someone chosen | Third person: 5.5 m behind and 2 m up, turning slowly to the way they face. They stand in the lower middle of the picture, head to feet, the way ahead above them. |
| Through their eyes | <kbd>F</kbd> a third time | First person: at their eyes (1.62 m, lower for a child, seated or kneeling), the way they face; their own figure is not drawn. A bowed head looks a little down. <kbd>F</kbd> again stops. |
| Watch a talk | <kbd>X</kbd> | The nearest talk under way in the thinking town (its own talks, and those held where a gathering is), watched from beside it: across the line between them, at a person's height, at least 4.5 m off and far enough for all of them to be in the picture whole. The camera drifts slowly about them. <kbd>X</kbd> again: the next talk. <kbd>Esc</kbd> leaves. From afar, it glides down to them first. |
| Inspect | click | A click picks the figure as drawn there, its whole height (a person can be 300 px tall in the street), the nearest of those under the pointer. |
| A clean picture | automatic in a shot; <kbd>Z</kbd> for the panels | In a shot (behind, eyes, a talk) the map's own marks (names, borders, markers) are put away and come back after. In the street the realms' colours and borders fade from the ground. <kbd>Z</kbd> still hides the panels. |
| Camera paths | photo mode | Path keys keep the heading; paths made before keep facing north. |

### How

- **Heading** (`GlRenderer.heading`): the camera stands back from the ground point the other way to the heading. The
  camera's up is set each frame in the upright plane through its look. Before, up was fixed to north: right for a
  camera south of its target, a rolled picture for any other heading.
- **The street** (`streetness`): above the old closest view nothing changed. Below it the tilt rises from 68° to
  85°, the look rises to chest height, and the camera is kept above the ground under it. The haze is from about
  95 m to 430 m (it was 4 view-distances, which down in the street would have hidden all past 30 m). The near
  plane comes in to 12 cm. What is "in view" is bounded at 500 m (the top of a level view is sky).
- **Shots** (`behind`, `eyes`, `watchTalk`): a shot takes the camera's place; changing shot, or leaving one, is
  eased over 1.1 s from where the camera was. The ear is at the camera in a shot (out of one it is as in §5).
- **Following the body**: following now goes to where the figure is drawn (presence's place for them), not the
  simulation's tile position, so close up the camera does not drift away from the person on the screen.
- **Glides** (`glide`): flying to a far place (choosing a town or a person, a director's shot, X from afar) rises
  over the way and comes down at the end (van Wijk and Nuij's path, ρ = 1.4), in 0.5 to 4 s. The glide has its own
  clock, at most 1/30 s a frame, so a slow frame (a town's houses being built as the camera comes near) holds the
  picture still rather than leaping across part of the way. Moving the camera by any other means stops it.
- **The town is posed whenever the camera is in it.** In a level view, what is "in view" begins a few metres ahead,
  so a town's middle could be behind the camera and no one in it posed. Found by the test: the talk shot had no one
  to look at.

### First person and third person

Both are kept, as they do different things. **Third person** shows the person in their world: their walk, who they
meet, their gestures, the town around them. It is the better way to follow a life, and is what F gives first.
**First person** shows what they face: whom they talk with, eye to eye. It is weaker as a way to follow. Their own
body is not seen, their turns are eased so the picture does not jerk with every turn of their head, and when they
are indoors the camera stays at their door (presence keeps no rooms). The observer's own free camera in the street,
with no one followed, is first person in effect: it is where one stands.

### Tests

- `tests/observer.test.ts` (7):
  - headings and figure angles agree;
  - a drag moves the ground under the pointer at any heading;
  - the street begins at the old closest view;
  - the behind shot frames them head to feet;
  - the eyes shot looks the way they face;
  - a talk is watched across their line, from the camera's side, all in the picture whole, for 2 and for a ring of 8,
    at 4:3 and 16:9;
  - a glide arrives exactly, never goes nearer than its end or back along its way, never moves more than a tenth of
    a view a step, and rises over a long way.
- `tools/observer-test.mjs`: the real app, a lived town, the stand-in model so a talk can be held:
  - the glide from the whole world down to the town, frame by frame;
  - the rise between two far towns;
  - the street: the camera's height, the haze, no realm colours;
  - Q turns, W walks the way it looks;
  - a click on a figure;
  - F behind: distance, in the picture, no jumps, over 5 s;
  - F eyes: height, own figure hidden, looking out not down;
  - F stops, and the marks come back;
  - X: both talkers in the picture whole, the distance, the ear at the camera; Esc;
  - X from the whole world;
  - the frame rate in the street.
  - Pictures `o1-street.png` to `o6-from-afar.png`.

### Results

`tools/observer-test.mjs`, seed 42: all passed.
- **The glide** from the whole world to the town: 2.5 s of its own, 4.4 s on the wall headless (stalls of 0.2 to
  0.7 s as the town's houses and figures are built). Worst step 0.12 of a view.
- **Between two towns** 3.2 km apart it rose to 12 px a tile from 2400.
- **The street:** the camera 1.8 m over the ground, haze to 322 m.
- **Q and W:** Q turned 76° in a second; W walked 3.7 m in 1.5 s, none of it aside.
- **A click** on a figure 218 px tall picked it.
- **Behind:** 5.5 m in every one of 301 frames, in the picture in all, at most 0.01 m of movement in a frame.
- **Eyes:** 0.14 m from their head, 1.62 m up, their figure hidden.
- **A talk:** the two 1.2 m apart watched from 4.5 m at 1.70 m, both whole in the picture, heard from the camera.
- **Frame rate:** 60 frames per second in the street (headless; not the target machine).

Earlier tests still pass: unit 220 of 220; `spatial-test.mjs`, `gatherings-test.mjs`, `presence-test.mjs`.

### What it does not do (yet)

- **Not measured on the target machine.** A level view down a street sees farther than the old tilted one (to the
  haze, ~430 m), so more trees and land are drawn. 60 fps headless says nothing about Intel integrated graphics.
- **The slow frames as the camera comes near a town** (0.2 to 0.7 s headless) are the town being built, which was
  there before. The glide now waits through them rather than jumping, but they are still felt.
- **No collision.** The free camera in the street walks through houses and people; following and watching keep
  their distance by their geometry alone, so a wall between camera and person is not avoided.
- **Indoors is not seen.** Following someone who goes in leaves the camera at their door.
- **The 2D town view is unchanged**: it has its own camera, without turning or street level.
- **Talks of the old kind** (in a world without lives) are not watched with X: it needs the thinking town.

## 8. Meeting the inhabitants

The people of a thinking town could already be spoken with, from a panel: greeted, asked about a subject, about
their memories, what they want and what they think of someone; advised, argued with, asked to do something
(`src/sim/mind/player.ts`, from the Living Mind). Their answers come from their own beliefs, memories and bonds, and
are remembered. What this phase adds: the people one meets **in the street**, face to face; the everyday questions
that were missing; and a stricter line on what they can know of the one speaking to them.

### What one can ask

| Asked | Answered from |
|---|---|
| **Their name** ("What is your name?", "Who are you?") | Their name; a child says whose child they are. To a stranger they ask back: "And what do they call you?" To a voice: "Who is it that asks?" To someone who knows them: "You know my name well enough." |
| **What they are doing** ("What are you doing?", "Where are you off to?") | Their day at that very hour (`Mind.life.day`, the slots that also decide where their body is): working their field, eating, on their way to see someone, watching the sky. If what draws them is behind it, they say so (to someone they are open to). Asleep, they say you woke them. When the days are not played by the hour, what they do most days. |
| **Their family** ("Tell me about your family", "Have you any children?") | Spouse, children (and those lost), parents living or gone, from the citizen's own kin; with how they feel about their spouse and, to someone trusted, something remembered of one of them. To someone they are wary of: only how many, "That is all a stranger needs to know". |
| **What troubles them** ("What troubles you?", "Is something worrying you?") | What is so for them now: a hungry house, sickness (their own, or one of theirs), grief, a quarrel not made up, an open question, a plan they are unsure of, fear, the fear from their childhood. Things anyone may hear (hunger, sickness, their questions) are told to anyone; grief, quarrels and fears only to someone they trust; more the more they trust. Saying it eases what they feel a little. |
| **About someone else** (any name of the town) | Anyone of the town can be asked about now (before, only those the citizen knew). Kin are named as kin ("Ama is my daughter"). Someone they have never had to do with: "I could not tell you. We have hardly spoken." |
| **Your name** ("My name is Wren", "Call me Wren", "I am Wren") | Taken, kept in their mind (`Social.called`, saved with the world) and used from then on. A name is a fact, so the rules take it in even when the model answers everything else freely. |

These are five new acts (`name`, `doing`, `family`, `worries`, `introduce`) beside the ten there were. Typed words
are understood by rule (`parseSay`) and, with a model on, by the model first (`sayTask`, which now knows them). The
panel has a button for each, and "Ask about" lists the people they know, then the others of the town.

### What they can know of the one speaking

Who one is to them follows the way the world is played, as before (`speakerFor`): in God mode a voice with no body,
in Observer and Director a traveller passing through, in Mortal and Ruler one's own person. What changed:

- **No name until it is given or known** (`knownAs`). A voice or a traveller has none until they give one. One of the
  world is known by name only if the two have had to do with each other: kin, someone they have a feeling about,
  have spoken with or remember, before the player came to them. Before, every citizen greeted a mortal player by
  name, met or not. Someone first met through the player stays known by face, not by name (`Social.anon`): talking
  creates a feeling between them, and a feeling must not tell a name. They learn it when it is given.
- **The model is held to the same line.** The prompts that ask a model for a citizen's words (`wordsTask`, and the
  free talks of `cognition.ts`) describe the player only as the citizen knows them: "a traveller", "a traveller who
  calls themselves Wren", "A stranger (Zhur does not know their name)". The player's own portrait, which carries
  their name, is no longer sent for a player's talk (their words are never rewritten). Found by a test: the first
  version still gave the model the name.
- **The invisible observer is not seen.** The free camera in the street is no one: people do not turn to it, look at
  it or know it is there. Only when one speaks to them do they meet someone: the traveller, the voice or oneself.
- **A voice is not a person.** Heard for the first time, it is greeting enough ("Who speaks? … I am listening"), not
  that and "Good day" at once. In the street they do not turn to a voice: there is no one to turn to.
- **What they remember of you is said to you.** "The traveller Wren told me their name" is remembered; meeting again
  it is "You again, Wren. You told me your name. I remember."

### In the street

Down at street level (§7) the one nearest to what the camera looks at (within 6 m of it and 14 m of the camera, in
front of it) is offered at the foot of the screen: "**T** Talk with Tsian · farmer". **T** goes up to them:

- the camera stands **2.2 m before them**, on the side it came from, at eye height (1.62 m), looking at their face
  (lower if they sit, or are a child), and shifted so they stand left of the middle, clear of the panel; from there
  they fill the picture from the belt up;
- they **turn to the one speaking** (to the camera, or to the player's own body when one lives in the world and is
  drawn) and leave off what they were doing to talk; seated, they stay seated;
- the panel stands on the right without darkening the picture;
- **the town waits while they talk.** At the live pace a day is two minutes, so a talk of one minute would be half a
  day. Turning one figure to the camera while the simulation walked it elsewhere would show a body where the
  simulation does not have it. So the world pauses while the panel is open, as other dialogs that need the world to
  hold still already do, and every figure stays where the simulation has it;
- their answers are **spoken in their own voice** (§4) when voices are on, placed where they stand; with no voice the
  figure is seen to speak for as long as the words take;
- what is said is recorded with **the hour** it was said at, so replaying the record gives the same answers;
- **Esc** (or a click on the town) walks on: the shot ends, they are free to turn back to their day, and the town
  goes on.

T opens the discoveries panel, as before, whenever no one is offered.

### Tests

- `tests/meeting.test.ts` (7):
  - a stranger has no name until they give one; it is used, remembered and saved;
  - a voice is not taken for anyone; one of the town not yet met is not known by name, and is once they have dealings;
  - asked about others: kin as kin, someone never met as a stranger;
  - name, doing (at a working hour, asleep, without an hour), family (trusted and wary), troubles (wary: only what
    anyone may hear);
  - the meetings are remembered, and replaying the record gives the same world, hash for hash;
  - typed words: names, doings, family and troubles understood; "I am tired" is not taken for a name;
  - a model asked for their words is not told a name they do not know, and is once it is given; the model's sorting
    of typed words knows the new acts.
- `tests/observer.test.ts` (+1, 8): face to face: 2.2 m, on the side one came from, at eye height, a third of the
  half-width left of the middle, at 16:9 and 4:3.
- `tools/meeting-test.mjs`: the real app, a lived town, the rules alone:
  - God mode: the one before the camera is offered; T opens the panel beside the picture; the camera stands before
    them; they do not turn to a voice; the town waits; a voice is greeted as a voice;
  - Observer mode: they turn to face the camera; their face is in the picture and clear of the panel; name, doing
    (recorded with the hour, answered from their day), family, troubles; a typed name taken, kept and used; seen to
    speak; every exchange remembered;
  - Esc walks on, and the town goes on; no page errors.
  - Pictures `m1-hint.png`, `m2-meet.png`, `m3-after.png`.

### Results

`tools/meeting-test.mjs`, seed 42: all passed (24 checks). Met in the street at 10:12 in God mode, Tsian Saestogiaai,
a farmer and the chief, was offered with the camera some 8 m off. The camera stood 2.20 m before him at 1.68 m. To the voice: "Who speaks?
… I am listening." As a traveller he turned to face the camera (0° off), his face about 790 px clear of the panel:
- "I am Tsian Saestogiaai. And what do they call you?"
- "I am working my field. And thinking. The town met over the empty stores." He was at his field at that hour.
- "No one. There is just me." He has no living kin.
- "Half of what we put by was spoiled. What gets into it? I keep turning it over. If you want to know what keeps me
  awake: plague."
- "Wren. I will remember it. I am Tsian." Then: "You again, Wren. You told me your name. I remember."

The first picture of the meeting showed the top of his head: posed at work, he stayed bent over his field. Someone
met now straightens and talks.

Earlier tests still pass: unit 228 of 228; `observer-test.mjs`, `spatial-test.mjs`, `gatherings-test.mjs`,
`presence-test.mjs`.

### What it does not do (yet)

- **A model may still guess.** It is not told a name the citizen does not know, but nothing checks that its words
  never call the player by one (a guard on the model's words, as there is for undiscovered things, would).
- **Known by face is kept for good.** Someone first met as a stranger through the player stays nameless to them,
  even if the two later deal with each other in the simulation, until the name is given.
- **Only one at a time.** Two people standing together are met one by one; the other does not join in.
- **No approach on foot.** T brings the camera before them; there is no walk up to them, and nothing stands in the
  way (no collision, §7).
- **They do not start it.** People of the town do not come up to the observer of their own accord.
- **Not judged by ear or by players.** The words are the rules' own; how they read over a long talk, and how the
  voices sound saying them, is not yet tried by people.

## 9. The physical environment and the day's atmosphere

The aim: a town that feels lived in, in the light and the sound of the place, and only from what the simulation holds.
Most of the visual atmosphere was already there before this phase: the time of day, clouds, rain, snow and storms,
wet ground, chimney smoke, lit windows, trees in the wind and the seasons' colours. What was missing was sound
(there was music and event stings only), and a closer tie between what was drawn and what the people live.

### One weather (`src/sim/weather.ts`)

The 3D town drew its rain from the climate's rain field (World.rainAt). That field changes over months, so a wet
region showed rain for weeks, and a dry one never did. The people meanwhile live each day's own weather (weatherOf):
on a rainy day they stay indoors rather than sit out on their doorsteps (presence), and asked, they say it rains.
The two disagreed: rain was drawn over people sitting outdoors who said the sky was clear.

Now, in and about a town (within 3 tiles, about 110 m, blending to the field's by 6 tiles) the weather drawn and
heard is the town's day:
- **Rain, snow and storm**: rain falls on the days they say it rains, a downpour with lightning when they speak of
  thunder, snow when they say snow is falling. No rain on their dry days. The wet ground and fresh snow follow it.
- **The wind**: as they say it blows (still, a breeze, strong), in the trees and in the sound. A downpour with thunder
  in still air is still air.
- Away from towns, where no one lives a day, the rain field's weather is drawn as before. A photograph's chosen
  weather (the gallery) still picks the rain field's value it names.

Every day for 120 days, rain is drawn exactly on the days weatherOf says it rains (unit test).

### A household's hours (`src/sim/routine.ts`)

When a household is up and when it goes to bed today: from the 'wake' and 'sleep' of its thinking members' own day
(life.ts); for others, from layDay's own ranges (up between 5:45 and 7:15 by drive, later when ill; to bed between 21:00
and 21:50 by curiosity). A household's hours are its first grown member up and its last to bed.
- **Lit windows** (village and later-era towns): warm light after dark only while someone of the household is up, and
  again before dawn once someone is. Before, a home was lit all night if anyone slept there. Dark all night where
  everyone is away (an army, settlers, a caravan).
- **Hearth smoke**: most at the morning meal (just after rising) and the evening meal (18:30, layDay's), kept up while
  they are up, banked low while they sleep. A forge smokes through the working day (7:30 to 16:30, layDay's working
  hours) and is embers otherwise.
- The hours go to the shaders as one number per home (rise and bed to a quarter hour), and the hour as a uniform. So
  the light changes with the hour without rebuilding the town, which happens once a new day lays out new hours.

### A fire's light

A gathering's fire (a circle meets round one in the evening, Phase 5) lights the ground and the people about it
after dark: warm and flickering, reaching some 15 m. There is one light, at the fire nearest the camera, always in
the scene (dark by day), so no material is rebuilt when a fire is lit.

### The sound of the place (`src/ui/ambience.ts`)

All of it is made in the browser (WebAudio, from noise and oscillators), with no recordings, no files and nothing
fetched or licensed. It is heard from the same ear as the voices (§5): in the 3D town, people drawn, the 2D town
view shut. Each sound is placed: louder near, to the side it is on, muffled further off. A pure function
(`soundscape`) turns what is there into the mix, and the engine plays it. The mix is tested without a browser.

| Sound | From | When |
|---|---|---|
| Footsteps | each drawn figure walking within 20 m | a step each time its foot comes down as drawn (the stride's phase); on earth, wet ground or snow as the ground is drawn; children lighter. The one whose eyes the camera looks through is heard walking too; the free camera, being no one, makes no sound |
| Tools | someone whose day has them at work there (presence's 'work'), within 45 m | by trade: a farmer's hoe, a woodcutter's axe, a miner's pick, a craftsman's hammer, each at their own beat. Other trades work quietly |
| A murmur | two or more people standing, sitting, eating or talking together within earshot | from where they are; louder the more they are. A market crowd, a circle at its fire, a meeting; none for one alone, for passers-by or for those at prayer |
| A fire's crackle | a gathering's fire (presence's props) | while the gathering is there |
| A forge's roar | a workshop's forge within 50 m | in the working day (the hours its smoke keeps) |
| Carts | merchants' carts drawn within 60 m | creaking and rumbling |
| A river, the sea | the nearest point of a drawn river (150 m), of the sea (400 m) | a river louder the wider it is, splashing where it falls steeply; the surf swelling, more in a wind |
| Wind, leaves | the weather where one stands | the day's wind, gusting; leaves where there are trees (less in winter) |
| Rain, a storm, thunder | the weather where one stands | rain on rainy days, a heavier roar in a storm, thunder a moment after each flash of the drawn lightning; snow falls silently and fresh snow hushes the town |
| Birds | the hour, the season, the land, the weather | a dawn chorus, quieter by day, a little at dusk, none at night; more in spring, few in winter; more where the land has woods and game (the tiles' wood and game); none on rainy days, fewer in a strong wind |
| Crickets, an owl | the night, the season, warmth, woods | crickets on warm nights out of winter; an owl now and then near woods |

Birds, crickets and owls are not simulated one by one. They stand for the land's life in general, placed at random
about the listener, and never for anything that happened. That is the only decoration. High above the land only
the wind is heard: the ground's sounds fade out between 60 m and 500 m up.

Settings (Sound): **Sounds of the place** (on by default) and its volume; the master volume covers it.

### Tests

- `tests/ambience.test.ts` (10):
  - the town's weather against weatherOf for 120 days (rain, snow, thunder and wind as they say), and the mix towards
    the rain field away from towns, without changing the world;
  - the rain field's own weather;
  - a household's hours from its members' days or layDay's ranges; the shaders' code for them;
  - placed sounds (distance, side, muffle);
  - footsteps and tools;
  - the murmur;
  - fire, forge and carts;
  - birds, crickets and owls by hour, season, land and weather;
  - wind, rain, storm, snow and height;
  - rivers and the sea.
- `tools/ambience-test.mjs` (port 4199): a lived town in the real app, by the rules alone. It checks:
  - in the street the place is heard, and sound comes out (the ambience's own output measured);
  - beside a farmer at work, their hoe; beside someone walking, their steps; where people stand together, a murmur,
    and none beside one alone;
  - over several days, rain drawn and heard exactly on the days they say it rains, and the birds quiet;
  - the households' windows and hearths keeping their hours;
  - no birds and crickets at night;
  - a circle's fire crackling and lighting the night;
  - silence from high above and with the setting off.
  
  Pictures in `test-output/ambience`.

### Results

- Unit tests 238 of 238.
- `ambience-test.mjs`: all checks pass. The final version passed its run, and the three runs before it (the same
  test, without the arranged circle) passed too. Earlier failures were the test's own, and each was fixed:
  - hours too near a threshold;
  - a rainy morning taken for a dry one;
  - pairs looked for at hours when the town had none.
- Also pass: `presence-test.mjs`, `spatial-test.mjs`, `gatherings-test.mjs`, `observer-test.mjs`, `meeting-test.mjs`,
  `polish-test.mjs`, `replay-test.mjs`, `browser-test.mjs`, `lives-test.mjs`, `town-test.mjs`.

In the run (seed 42, a Stone Age town of 16 thinking people and 40 homes):
- Households up: 40 at 20:18, 31 at 21:18, 2 at 21:36, none from midnight to 5:00, 11 at 6:00, 40 at 6:54.
- Over each of the last three runs: 85 to 173 footsteps, 15 to 19 strokes of the hoe, 4 to 12 of the hammer, 40
  to 46 birds, 3 thunderclaps, and 32 crackles at the circle's fire.
- In a small town a whole day can pass without two people standing together out of doors: the noon meal is eaten
  in each one's field. The murmur then stays silent; the test looks across days (17:00 on the third day, four together).

Fixed on the way:
- **Thunder in still air.** The first version blew a gale through the trees on a day the people called a downpour
  in still air. The wind now follows their words.
- **Birds in the rain.** The first version left some birdsong on a rainy morning. They are now silent on rainy days.

### What it does not do (yet)

- **Not heard by a person.** The mix's levels are set by reasoning and measured only as output. How it sounds (too
  loud, too thin, the tools' timbre, the murmur's likeness to speech) is not yet judged by ear.
- **The day's weather is the whole day's.** It rains from midnight to midnight on a rainy day, as the people's day
  has it, with no showers that come and go within the day.
- **No animals of the town.** Dogs, livestock and poultry are not simulated, so none are heard or drawn.
- **Hours only where people live.** Non-thinking households keep layDay's ranges by their traits; the fire's light
  is one light, at the fire nearest the camera.
- **Market ambience is people only.** No calls of traders, coins or goods. A market is heard as its crowd.
- **Windows in the first era.** Stone Age round houses have no windows, so their households' hours show only in
  their smoke.

## 10. Seamless observation (`src/ui/observe.ts`)

The spec asks for three ways of watching: the world, a settlement and a life. You switch between them without
restarting or duplicating the world, and you can hide the interface entirely and simply watch.

### One world, three views
The views are a state of the app (`view: 'world' | 'settlement' | 'life'`), not separate screens. Switching changes
where the camera is and which panel is open. The world object, the clock and the live day are untouched. Switching
never pauses, reloads or copies anything. The browser test checks that the world object is the same one throughout
and that the day keeps advancing across every switch.

How you switch:
- the three buttons on the top bar (🗺️ World · 🏘️ Settlement · 👤 Life);
- the backquote key, which cycles the views;
- the camera itself. Zoom down into a town and the view becomes the settlement. Rise back over the map and it
  becomes the world. Follow someone (F, or the Follow button) and it becomes their life. Open the flat town view (V)
  and it is the settlement.

The view never decides anything for the world. It only reads the world.

### The world
This view is the strategic map and the histories as they were. Choosing it stops any follow or talk being watched,
closes the town view and, if the camera is down in a street, takes it back up over the map.

### A settlement
The settlement chosen is the one selected, else the selected person's home, then your own, then the thinking town,
then the town nearest the camera.

In 3D the camera glides down to the middle of where the town's people are, not to the town's mark, which may lie on
its river. It stops just above the street (zoom 2600) and faces the people from dry ground. Sixteen headings are
tried. Each one is scored by whether the camera would stand over water or a river, and by how many residents lie
ahead within 2.5 tiles. W A S D walk and Q E turn, as before. In 2D, the flat town view opens.

A docked panel (`townNow` → `townSheet`) shows:
- the town, its people and the hour;
- the weather in its people's words, when the 3D view is drawing that town's own weather (§9);
- **About you**: people out of doors near the observer, nearest first, with what each is doing ("walking to the
  well", "works the field") and a 💬 for those talking, plus how many are indoors. In the thinking town this comes
  from presence's poses at the drawn hour, with distances measured from where each body is drawn. Elsewhere it
  comes from the simulation's residents and their trades.
- **Talks under way**: the 3D view's `talksNow`. Clicking one watches it from beside it and hears it, as X does.
  X can now be sent to a named talk.
- **Today**: the day's gatherings of the town.
- the keys that apply.

Clicking a person selects them. The panel refreshes a few times a second and only rewrites its HTML when the
content changes.

### A life
The person chosen is the one selected, else your own, else the one in front of the camera, else a thinking person
of the town.

In 3D the camera follows them from behind. If they are far away, it glides down to them first, and the follow
begins when it arrives. In 2D it follows them on the map.

The panel (`lifeNow` → `lifeSheet`) shows:
- **what they are doing now**, where, with whom, and a strong feeling, if any. This comes from their pose at the hour
  when they are in the thinking town, else from their day's slot.
- **Today**: their day hour by hour (`m.life.day.slots`), with the slot now marked: the last one begun. Before they
  wake, it is still last night's sleep.
- **Talks**: their latest four, newest first, with whom, about what, when, and the last words said. A talk under way
  can be clicked to listen to it.
- **People**: family first (spouse, parents, children), then the people they feel most about. A bond of their own
  (friend, rival, courting…) counts extra. Each person is named by what they are to them, and warm or cold
  relationships are marked.
- **Lately**: what has happened to them. This is their mind's episodes (not talks), memories and life events,
  merged, newest first, with duplicates removed.

F goes round the cameras: from behind, through their eyes, from above. When the life view was chosen deliberately,
F never drops the follow; Esc or another view leaves it. When the follow came from F in another view, F behaves as
before (the third press stops). Comma and period go to the previous or next adult of their town, thinking people
first, and follow them in turn. Clicking someone in their People list follows that person instead.

### Watching with no interface
Z now goes in three steps:
1. the whole interface;
2. the map and its top bar (`hud-min`, as before);
3. nothing at all (`ui-none`).

The third step hides the top bar, the side panels, the feed, the minimap, the legend, the hints, toasts, the
observation panel and the clock. In 3D it also hides the map's own marks (names, borders and markers). The world
fills the window, keeps living, and the camera keeps doing what its view does, for example following a life. A hint
shows for three seconds and fades. Z again, or Esc, brings everything back as it was, the map's marks included. If a
shot ends while the interface is hidden, the marks it put away stay hidden until the interface returns. Spoken
subtitles are not hidden, since they are part of hearing the people.

### Not done
- The ruler and mortal modes keep their own panels (the realm, the life HUD). The views sit beside them and do not
  replace them.
- Where to land in a town is judged by water and people alone. In a crowded town the first frame may face a wall.
- There is no touch or gamepad control for the views.

### Verification
- `tests/observation.test.ts` (3):
  - a settlement's panel: everyone the day covers is either about or indoors, the nearest first, those talking
    marked, distances within a radius, a town with no thinking people told from the simulation, and an unknown town
    giving nothing;
  - a life's panel: their day with the slot now marked, what they are doing now from that slot without a pose and
    from presence with one, talks newest first, family first, something lately;
  - when things happened, in words.

  Both panel tests check that reading the world leaves its state hash unchanged.
- `tools/observation-test.mjs` (port 4200), in a lived town at the live pace, by the rules alone:
  - three views on the bar;
  - down into the town: the panel names it, gives the hour and who is about, and its list changes as the observer
    walks;
  - a talk under way appears in the panel and is listened to from it. Without a model no talk begins in the hours
    tested, so one is arranged, as the earlier tests do;
  - the life view follows from behind, shows their day with the slot now marked, what they are doing and their
    people; F goes through their eyes and from above while staying in their life; `.` follows the next person;
  - back to the world over the map, with the panel put away;
  - the camera alone switching between settlement and world;
  - Z in three steps: everything hidden, the canvas filling the window, the day going on, then Esc bringing it all
    back with the map's marks;
  - a life still followed while everything is hidden;
  - the flat town view counting as a settlement;
  - one world from first to last, with no errors.

  Pictures: `test-output/observation/o1`–`o6`.
- Unit tests: 241/241.
- Also pass: `observer-test.mjs`, `meeting-test.mjs`, `presence-test.mjs`, `spatial-test.mjs`,
  `gatherings-test.mjs`, `ambience-test.mjs`, `polish-test.mjs`, `browser-test.mjs`, `director-test.mjs`,
  `mortal-test.mjs`, `ruler-test.mjs`, `lives-test.mjs`, `replay-test.mjs`, `guide-test.mjs`, `powers-test.mjs`.
  `presence-test.mjs` and `ambience-test.mjs` each failed one timing check on the first run and passed on a rerun.
- `town-test.mjs` fails on this machine at varying points. The causes are a button rebuilt under a click ("Node is
  detached"), or a home or field not found where it was a moment before. The world runs on at speed 2 while the test
  clicks. A build of the Phase 8 commit, with the uncommitted source changes, fails it the same way, so it is not
  from this phase.

## 11. One reference settlement

The spec asks for one settlement of about 20 to 30 thinking people, developed into a convincing reference experience.
It must stay part of the real GENESIS world, not a separate scripted demonstration.

### The town
A new preset, **A Town Alive** (🏘️, `worldcode.ts`), makes an ordinary GENESIS world:
- 5 tribes, fertility 1.25, disasters and aggression at half;
- a start population of 2;
- 26 minds, with lives on.

Its only addition is `lived: 360`. The new-world dialog passes it to `start`, which runs the world through its first
year before the player sees it. The year shows as four loading steps: spring, summer, autumn and winter. The town
is met after its people have had a year together to make friends, quarrel, take up interests and form habits. The
world is made from its code and stepped by the simulation like any other. Nothing in it is scripted, staged or
specific to the preset. The year is skipped only if the dialog's settings are still exactly the preset's, so a
world made by hand or from a code is not aged.

On 176 × 110 land, the thinking town after the year had 26 thinking people on 10 of 12 seeds, and 21 or 22 on the
other two. A smaller map or 4 tribes gave towns of 7 to 19 on a sixth of the seeds, so the preset keeps 5 tribes on
the default land. Seed 7 has 19 or 20, depending on the day.

### What was needed
Most of what the spec lists was built in Phases 1 to 9 and works in any town. The audit below measured it in this
one, and three things were missing:

1. **The rules' talks had no hours.** Without a model, the talks of the day come from `talkDay` (`converse.ts`).
   These are questions, news, ideas, marvels and tales, between people who know each other, about the town's real
   matters. But their lines carried no hour, so presence never placed them and the 3D town never showed them. Only
   the model's own talks were walked to, faced and heard.

   `ruleTalks(w, sid)` (`presence.ts`) now gives each of today's rule talks a time:
   - It starts at one of the first speaker's free slots after 7:00. Talks in passing (smalltalk, news, a deal, a
     report) may also happen at work, but nobody is woken for one.
   - Every talker must be awake and free. The hours of today's gatherings and of circles that meet that day are
     held, so a talk never takes a diner from the table.
   - Lines follow one another, each lasting by its words (`lineHours`).
   - The hour is chosen by a fixed hash of the speaker and the day, so it is deterministic. The function reads the
     world and does not change it (the test checks the state hash), and it is memoised per day.

   `talksAt` now includes these talks, so presence walks the two to each other and puts them face to face. The 3D
   town's talk-watching (X, the settlement panel's *Talks under way*) works for them as for any other talk.
2. **Nobody said those lines aloud.** Each frame at the live pace, `dayAloud` goes through the lines whose hours
   have just passed:
   - It records each one (`dayLines`) and moves the speaker's mouth.
   - If voices are on and someone is listening, the speaker says it in their own voice. It is heard from where they
     stand, as a model's line is (§5).
   - A gathering's lines are said in order across the gathering's hours (`gatherLineHours`). Each is said only when
     its speaker is drawn at the gathering. Someone late from the fields speaks when they sit down, and a meal eaten
     indoors on a wet evening is not heard from the street.

   This closes an open point from Phase 5, "voicing the rule-made words of gatherings".
3. **People stood in the river.** The pictures of a meal at a doorstep and of a workshop showed only water where
   the people were. The town plan lays a river's channel as one 12 m line of cells through each river tile. The
   drawn river meandered up to 15 m from the tile's middle and was up to 30 m wide, so it covered doorsteps, lots
   and the "riverbank" spot. Now:
   - Within 2.2 tiles of a town's middle, the river keeps to the channel (no meander) and narrows to 1.4 m, easing
     back over the next 1.2 tiles (`buildRiverLines`'s `calm`, `TOWN_HW`).
   - Within 4.5 tiles, its bed is shallow, a ford a person wades.
   - Doors are not put on the river's cells unless there is no other choice.
   - The riverbank is open ground beside the channel, facing the water.
   - Spots out past the houses avoid river tiles and the cells along their sides.

   Over a day of the town, 1,380 figures out of doors were sampled. Before, dozens stood up to 2.6 m deep. After,
   nobody stood in the water, and a few, crossing to their fields, waded at most 0.6 m.

### How it measures
`tools/reference-audit.ts` (headless; `npx tsx tools/reference-audit.ts 26 30 42,7,1234,99`) makes the preset,
lives its year, then measures 30 days by the rules alone (no model, no player). The results are per spec item.
Where four values are given, they are for seeds 42, 7, 1234 and 99 in that order.

| The spec asks | Seeds 42 · 7 · 1234 · 99 |
|---|---|
| recognizable appearances | every look distinct, no near twins (26/26, 20/20, 26/26, 26/26) |
| distinct voices | every voice distinct; 0 or 1 share a blend with someone |
| moving between meaningful locations | 3.3–3.5 places a person a day; 85–92% at 3 or more; 10–12 kinds of place |
| visible daily activities | 7.3–7.6 postures, 27–40 different doings a day in the town |
| initiating conversations | 0.77 · 0.57 · 0.90 · 1.07 rule talks a day, all placed; 11–18 people began one in 30 days |
| gathering socially | 18–32 meals in 30 days (mean 2 people), an assembly now and then; groups of 3 or more out of doors on 0.27–0.77 evenings, up to 9 people |
| pursuing personal interests | 5 · 7 · 14 · 12 hold a bent, 1.4–4 hours of the day given to it |
| reacting to changing circumstances | leisure out of doors on 71–73% of dry days and 31–34% of wet; mourners at a death |
| continuing without the player | no player; talks in the first and second halves of the month 13/10 · 9/8 · 11/16 · 16/16 |

### Limits found
- **Talk is sparse by the rules alone.** About one talk a day for the town is what `talkDay` was calibrated to in
  earlier stages, and it was not raised here. With a local model, each thinking person's own talks come on top
  (§5). That is where most conversation comes from, and the preset's description says so.
- **Changes of habit and things tried come from the model.** With none, they are 0. Without a model, a town reacts
  through rules only: weather, deaths, the seasons' work, gatherings.
- **No circles form in the first year.** In the earlier runs, circles took longer to form. A town lived longer has
  them, and they are drawn as in Phase 5.
- **Gatherings are mostly meals of two.** Assemblies, funerals and weddings happen as the simulation brings them.
- **A town's river is narrowed only where the town stood when the land was drawn.** A town founded later gets its
  narrowed river at the land's next rebuild.
- **The narrow river looks like a stream.** Through a town, a great river becomes a stream. This is chosen over
  people standing in deep water. A river that could widen around a town's plan, with its houses set back from it,
  would be better.

### Verification
- `tests/reference.test.ts` (5):
  - the preset: 20 to 30 thinking people after its year, no player, its code reproducing it;
  - rule talks: their lines spaced and in waking hours, talks not overlapping for anyone, no clash with a
    gathering, deterministic, and no change to the world;
  - presence putting the two talkers face to face, under 4 m apart;
  - talks with their own hours (the model's) or under way left out;
  - gatherings' line hours.
- `tests/presence.test.ts`: the test of a talk over today now isolates its talk from the day's rule talks.
- `tools/reference-test.mjs <outdir> [seed]` (port 4201) makes **A Town Alive** in the browser through the
  new-world dialog and waits through its year (about 4.5 s), then checks:
  - early on, few are out; by 7:36 the town is up;
  - at 10:00, people are at work;
  - a rule talk: the two walk to each other and are posed talking, and each line is said in order as its hour
    comes;
  - a meal out of doors, its words said at the table;
  - someone at the very pursuit their day gives them, out of doors;
  - over a day, nobody standing in the water and nobody wading past the knee;
  - a life followed;
  - one world throughout, with no errors.

  It passes on seeds 42 and 7. The test allows 18 to 30 thinking people, since seed 7's town has 19. Pictures:
  `test-output/reference/r1`–`r6`.
- Unit tests: 246/246.
- Also pass: `presence`, `spatial`, `gatherings`, `observer`, `meeting`, `ambience`, `observation`, `voices`, `polish`,
  `browser`, `director`, `mortal`, `ruler`, `lives`, `replay`, `guide`, `powers`, `mind`, `load`, `archive` and
  `abroad` (`tools/*-test.mjs`). In the first full run, eight of these failed before loading the page, because a
  stray preview server of my own held vite's lock. `mortal-test.mjs` (a reload's person not yet chosen) and
  `archive-test.mjs` ("Node is detached") each failed once, then passed on a rerun with the rest. `town-test.mjs`
  still fails as in §10.

## 12. Performance and reliability

**The real language model was not measured in this phase.** On the first try the GTX 1050's driver was lost during
inference (`ErrorDeviceLost`, with a burst of nvlddmkm errors in the Windows log), and Windows later restarted from a
driver power failure (bugcheck 0x9F). The same burst is logged on two earlier dates. That the one caused the other is
inferred from the timing; the crash dumps were not read. Everything below uses a stand-in that answers after 10 s,
about what a line takes the 4B model. So the real model's latency, its memory and its load beside the game and the
voices are still to be measured. In the attempt, the model took 2.9 GB of the card and 550 MB of shared memory.

### What was found and fixed
- **Two who talk no longer walk away from a slow answer.** A talk under way was held for 1.5 hours of the day from its
  first line. At the default pace a 10 s answer takes 2 hours, so they left and the talk went on without them.
  `TownPresence` now keeps them together until 4 hours after the last line, and no later than 22:30. If they have gone
  when a late line comes, they walk back. A talk that ends while they stand together ends then. Only the view keeps
  this; nothing is written to the world.
- **Speech nobody wants is not made.** Lines dropped from the queue were still made by the server, one by one. A wanted
  line behind eight dropped ones took 15.2 s (four threads). The page now asks for two lines ahead at most and takes
  back those it drops, and the server skips a line whose page has gone: 3.1 s (measured on two threads).
- **A busy voice server is not a missing one.** A slow health answer sent the lines to the browser's voices. Now only a
  refusal, or silence from a server never yet heard from, does.
- **Stopping silences a line still being made.** It could go on to be spoken.
- **Speech kept is bounded**: 240 s decoded in the page (about 46 MB), 500 MB on the server's disk (`--cache-mb`), the
  longest unheard going first.
- **A reset graphics chip.** After a lost WebGL context the town came back much too dark, because the sky's light had
  been drawn on the GPU and was gone. It and the far trees' pictures are now made again.
- **Settings**: *Voices all around* (HRTF) can be turned off for left and right only, which is lighter. The graphics
  presets already set how many people are drawn as themselves (8 on Low to 64 on Cinematic); the rest are simple
  instanced figures.

Already so before this phase: the model is asked one thing at a time, with a limit on what waits, and is left alone for
longer each time it fails; speech is asked for asynchronously; one voice is heard at a time.

### Measured
`tools/embodied-perf.mjs`: A Town Alive (seed 42) from its street, 1920 × 1080, a day in 120 s, 20 s each. Intel
i7-8750H, UHD Graphics 630, headless Edge. "Speaking" is a line always waiting to be said.

| | Frames a second | 95% of frames within | Longest frame | CPU, all cores | Browser memory |
|---|---|---|---|---|---|
| rules alone | 55.8 | 19 ms | 146 ms | 11% | 1.5 GB |
| model (stand-in) | 56.3 | 20 ms | 129 ms | 15% | 1.6 GB |
| model, speaking | 51.3 | 23 ms | 152 ms | 46% | 1.6 GB |
| model never answers, speaking | 53.4 | 23 ms | 118 ms | 31% | 1.6 GB |
| Low, model, speaking | 59.7 | 18 ms | 72 ms | 30% | 1.5 GB |
| Medium, model, speaking | 52.9 | 23 ms | 158 ms | 34% | 1.7 GB |
| High, model, speaking | 28.1 | 39 ms | 2059 ms | 48% | 2.2 GB |

- The day kept its pace throughout, except on High (0.4 days a minute, not 0.5). High's 2 s frame came soon after the
  switch to it, when its larger textures load; an earlier 15 s run had 36.9 fps and a longest frame of 174 ms.
- The integrated GPU is the limit: it is fully busy in every row but Low (60%) and High (87%, with the long frame).
- The voice server takes about 0.95 GB, and 2 to 3.5 cores while speaking. A line already made comes back in 24 ms.

The voice server's settings, with the town being drawn, 8 lines each in alternating rounds, 5.4 s of speech a line:

| Threads, priority | A line takes | Frames a second |
|---|---|---|
| 2, below normal | 3.9 s | 53.5 |
| 4, below normal (used) | 3.1 s | 51.2 |
| 2, normal | 3.9 s | 53.3 |
| 4, normal | 3.2 s | 51.1 |

Priority made no difference here. Four threads leave more room for speech to keep up.

### Limits
- **Graphics timeouts.** In one run the page froze for 13.8 s as Windows logged a GPU timeout (LiveKernelEvent 141). The
  Intel chip was the busy one. It did not recur in the later runs. Such events are logged on this machine since October.
- **Samples are short**: a few lines of speech in each row, so the speech times in the app (5 to 10 s from asking,
  waiting behind the line before included) are rough.
- **Not listened to.** No one has judged by ear how the voices sound, or the two ways of placing them.

### Verification
- `tests/embodied-perf.test.ts` (7): waiting, parting and walking back with nobody faster than a walk; parting at night;
  a flood of talk; the same world with and without speech; speech kept within its bound; a busy server; the setting.
- `tools/embodied-test.mjs` (port 4203): a model that never answers, and a graphics context lost and given back
  (brightness ×1.00, mean difference 1.7 of 255).
- Unit tests: 253/253.
- Browser tests: 22 of 24 passed in one run. `observer-test.mjs` failed one check (a click on a figure) and passed on
  two reruns; the cause was not found. `town-test.mjs` still fails as in §10 ("Node is detached").

## 13. Acceptance

Everything together in one world, tested headless and recorded in the app. **All of it with the rules alone or with a
stand-in for the language model** (it answers in the shape asked, with words of no meaning). The autonomous session with
the real model that this phase asks for **has not been run**: it needs the GTX 1050, whose driver was lost under
llama.cpp shortly before this machine crashed.

### The tests (`tests/acceptance.test.ts`, `tests/figure.test.ts`)
One town lives eight days unguided. Hour by hour, what is seen of it is held against what its people do:

| What | Measured |
|---|---|
| Talks begun by themselves, lines said | 40, 140 |
| Lines of a talk under way said by people standing together | 98 of 100 (99 within 12 m) |
| Walks that ended where they were bound for | 187 of 187 |
| Those at a gathering seen at it | 2 of 2 |
| Same voice after eight days; same looks and voice after a save | all |
| Saved on day 4 and gone on with; replayed from the first day by the record alone | the same world, nothing refused |

A traveller's meeting on the fourth day is remembered. Only two attendances fell in these days, so gatherings rest
mostly on `tests/gatherings.test.ts`. The rest of what was asked for is covered piece by piece:

| Asked for | Where |
|---|---|
| Movement, choice of destination | `presence`, `reference`, `embodied-perf`, `acceptance` |
| Starting a talk in person | `presence`, `acceptance` |
| Gatherings attended | `gatherings`, `acceptance` |
| Identity kept | `appearance`, `acceptance` |
| Voice kept | `voice`, `acceptance` |
| Voices failing | `embodied-perf`, `tools/voices-test.mjs`, `tools/acceptance-record.mjs` |
| The observer's camera | `observer`, `tools/observer-test.mjs`, `tools/observation-test.mjs` |
| Speaking with citizens | `meeting`, `tools/meeting-test.mjs` |
| Saving and loading | `serialize`, `acceptance`, `tools/acceptance-record.mjs` |
| Replay | `mind`, `mind-own`, `acceptance` |

### The recorded day (`tools/acceptance-record.mjs`)
`npx vite build && node tools/acceptance-record.mjs [outdir] [seed] [parts]` makes A Town Alive (seed 42), lets it live
until a day holds a talk, a meal out of doors and someone at what draws them, and takes 17 pictures. Each is taken only
after presence says that what it shows is happening. The sheet: `docs/images/embodied-day.jpg`.

| Moment | What was seen |
|---|---|
| Waking | 26 of 26 asleep before dawn; the first out of the door at 07:10 |
| Travelling, working | on the way to the fields at 08:08; 26 at work out of doors at 10:12 |
| Two meet and talk | 48 m apart beforehand, 1.2 m apart as they talk; both lines heard, each in its own voice |
| A gathering | two share the evening meal out of doors |
| A personal interest | someone drawn to making, at the workshop at 19:54 |
| A person followed | six hours of one farmer's day, from the field to the shrine |
| Evening, night | sitting out at 20:42; 25 of 26 asleep by 21:43 |
| The player speaks with someone | name, work, family, troubles; the meeting is remembered |
| With the stand-in | two go to talk of their own accord; the voice server is stopped and the talk goes on |

A save made and loaded in the app is the same save, with all 26 where they were at that hour.

These are not wholly untouched footage. The clock is moved between moments and held for some pictures, days without all
three things are passed over, and most close pictures use a camera placed for the recording. The Life view, the meeting
and the night view are the game's own. They are still pictures; no film was made.

### Found by looking, and fixed
- **Hands and tools.** People at work swung the hoe with one hand, arms splayed, the blade never near the ground. The
  shaft now comes down to its mark with both hands on it. The tool is laid by to eat, sit, pray, talk or make something
  of their own; it used to stick out level before them. Staffs and spears stand upright.
- **The sky.** Seen from the street it was the near-black the map lies on, at midday too. It is now the sky's own colour.
- **The night** was too dark to make anything out down in the street: the picture brightens there as the eye would.
- **A wall in the way.** Following someone on their own doorstep put the camera inside the house. It now turns, as little
  as it must, to where the way is clear (`clearHeading` in `observer.ts`).

- **No one there after a load.** Once a second world was opened in the same page (a save loaded, a new world made),
  everyone near the camera was invisible: the figures' shared material was given its cloud shadows a second time and its
  shader no longer compiled. three.js only logs that, so no test had seen it. The material now goes with its world, and
  the recording fails on any shader error (257 before the fix, none after).

- **People in the river** (fixed after the phase's commit). Two people talking stood waist-deep in what looked like the
  sea and was a river's mouth. Those whose work tile has a river in it were put anywhere in the tile, in the channel too,
  and so were those who came to them there. They now work from the bank, at the corner farthest from the river, the sea
  and lakes (`riverbank` in `presence.ts`); so does the strolling place on the riverbank past the last houses. In 20
  worlds over 20 days no one standing out of doors is in the water as drawn (before, up to 13% of one town's samples
  were). `tests/dry.test.ts` holds four of the worlds where it happened. People walking may still ford a stream.

### The voices
**Nobody has listened to them: whether they sound natural is not known.** `tools/voice/check.py` has Whisper write down
the speech kept from the recording: of 61 words in 5 lines by 4 voices, 3 were
misheard, 2 of them a person's full name. No clip was silent or clipped.
That says the words can be made out, and no more.

### Limits
- The session with the real model: its talk, its speed and its load beside the game and the voices.
- By the rules alone a day has about one talk, and gatherings are small: the one recorded has two people.
- The hour of the day is not kept in a save. A loaded game begins that day again from its morning; the day is the same.
- On a steep bank the speech bubble sits off to one side. (People also stood a little above or below the ground there,
  up to 0.9 m where the land is drawn coarsely: their feet were set on the land's smooth curve, and the land is drawn
  as flat triangles between points of it. Those seen close now stand on the triangles, `src/render/gl/ground.ts`.)
- The figures are plain up close: stiff cloth, simple hands, and people talking stand much alike.

### Verification
- Unit tests: 257/257 (4 new: `acceptance`, two in `figure`, one in `observer`). Typecheck clean.
- Browser tests: all 24 passed in one run. After the fix for loading, the 12 that draw people or load worlds were run
  again: 11 passed, and `town-test.mjs` failed as in §10 to §12 ("Node is detached"). That was the test's own race (a
  button drawn anew between being found and clicked), now fixed. Of three runs since, two passed and one failed another
  check, clicking a worked field. Its cause was found later: the test paused the world 0.8 s after Quick start, before
  loading was over, and loading ends by setting the world going, so the town changed under the test. It now waits for
  loading to end and checks that the world stands still; it also tries each home and building until one is in clear
  view. Ten runs in ten random worlds passed. The `abroad`, `director`, `guide`, `mortal` and `ruler`
  tests paused too early in the same way and now wait too: three seconds after the pause the world used to be running in
  all five, and now stands still. Each passed twice.
- `tools/acceptance-record.mjs` (port 4204): all passed.
- After the river fix: unit tests 261/261; the recording and the browser tests of presence, the reference town, meeting,
  gatherings and observation passed.
