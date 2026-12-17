# The Human Condition

Independent Minds gave the citizens of a "lives" world their own thoughts, talk and
experiments through a local language model. This stage is about what makes those
lives worth following for hours: what each person actually knows, who they are and
how that changes, what they are to each other, the promises and secrets between
them, and what they want from life.

All of it runs in the simulation, deterministically, with or without a model. The
model only ever proposes words; the engine decides what they mean and whether they
are allowed. Everything here is off in worlds without "lives".

## 1. What people know, and what they only say (`src/sim/mind/claims.ts`)

Every sentence a person says aloud is split into clauses and each clause is sorted,
by deterministic rules, by what it claims and what it rests on:

| Kind | Meaning |
|---|---|
| seen | they saw it themselves (a memory of looking, their surroundings, a trial's result) |
| lived | it happened to them, or is about their own body, home, work, debts or secrets |
| told | someone told them, and they believe it |
| rumor | told by someone they do not trust, or barely believed, or a guess taken on from someone trusted |
| inferred | two things they know, put together, said as a conclusion |
| guess | hedged: maybe, perhaps, I think, will, if |
| opinion | a general view, not about anything particular |
| unsure | their own earlier thought, said as fact |
| misremembered | close to something they once knew, now faded |
| lie | a denial of something they keep secret |
| unfounded | none of the above: nothing they have supports it |

Sources are the person's own: episodes, beliefs, what they heard and how far they
believe it, their views, surroundings, trials, plans, secrets, promises and the lines
already spoken in the talk. Nothing about the world as it really is enters unless the
person perceived it.

What follows from it:

- **An unfounded line is refused** ("X had no ground to say ..."). The speaker is asked
  once more for that line, with what they were about to say and why it was refused.
  The checker costs no extra model call.
- **Hearing is believing, as far as trust goes.** Each report in a line becomes a
  `Heard` item in each listener's mind: its kind, who said it, and how far they believe
  it (trust, adjusted for kind). A second mouth strengthens it. A listener who saw or
  lived otherwise doubts it, trusts the speaker less, and remembers why.
- **Lies come from the person, not the model's whim.** A person's secret is in their
  prompt; those whose nature leans that way (unkind, proud and hungry for respect, or
  afraid) are told they would sooner deny it. A denial is classed `lie` and accepted:
  people do lie. Listeners who cannot know believe it as if lived. One who knows the
  truth (the lender, for a denied debt) catches it.
- **A citizen's statement never becomes world state.** Heard items, beliefs and
  memories are per mind; nothing said changes stores, coins or events.
- **The listener's own affairs do not contradict the speaker's.** "I have no coins"
  from one person is not contradicted by another's full purse.

Accuracy (hand-labelled lines from the Independent Minds hour, see
`tools/claim-audit.ts`, `tools/data/hour-labels*.json`): on six talks labelled first
and tuned against, 0.77 recall and 0.85 precision for "unfounded"; on six held-out
talks labelled blind before any further tuning, 0.77 recall and 0.59 precision at
first look, and 0.77 / 0.77 after the "we" rule was narrowed (two of the misses were
my own labelling errors). It is a rule set over words, and it errs both ways: it can
refuse a reasonable inference phrased unusually, and accept an invention that
happens to reuse a remembered sentence's words.

## 2. Who someone is (`src/sim/mind/psyche.ts`)

Thirteen leanings (self-esteem, sensitivity, empathy, courage, envy, patience,
loyalty, impulsiveness, optimism, need to belong, need for recognition, ambition,
trustfulness), an attachment style (secure, anxious, avoidant), the two values they
hold as principles, and a sense of who they are ("a miner and a mother of one, who
holds that family comes first"). All start from traits and upbringing.

They change only through experience, and slowly. Each kind of experience (betrayed,
lied to, supported, scorned, praised, bereaved, failed, succeeded, forgave, ...)
is remembered for two years. A first time barely shades a person; a second within two
years changes them, and a third more so. Each change is logged with the experiences
that caused it, and the person notices it in themselves ("I trust people less than I
did, since Nelt broke his word about the barley, and Womeii told everyone what I had
told her alone").

## 3. What people are to each other (`src/sim/mind/bonds.ts`)

A tie runs one way and has many sides: trust, affection, respect, attraction (adults
only), loyalty, fear, resentment, jealousy, dependence and familiarity, plus an
unresolved quarrel if there is one, and a short log of what made it so.

It changes only through events between the two: talking, agreeing, speaking against,
being caught in a falsehood, gifts, loans, promises kept or broken, confidences, quarrels,
apologies, making up, evenings spent together, attraction, a wedding, jealousy, death.
How hard each lands depends on the person: the sensitive are hurt more, the patient
resent less, the trusting lose trust more slowly. Fondness not kept up drifts back.

What they are to each other follows from it: friend, close friend, rival, estranged
(a quarrel left to set), drawn (unspoken), courting (when both are drawn and fond),
spurned. Two free adults courting long enough marry, in the world's own records.
A quarrel can be made up by apology, if the person's patience and empathy outweigh
their resentment, or by finding they agree after all. A death of someone dear brings
mourning: a time when they stay home, pray and reflect more, and visit less.

The old rule-made talks feed the same ties: raised voices become a quarrel, peace made
becomes reconciliation, a friend spoken ill of cools them towards the speaker.

## 4. Promises and secrets (`src/sim/mind/pledges.ts`)

A promise is one the engine can carry out between two people: help with work, meet
at a named place, go somewhere together, lend food or coins (repaid by a promise of
the borrower), keep a confidence. In a talk the speaker is offered up to three that
fit their means; one is made only when they choose it and say it. Anything else they
promise is only words.

On its day a promise is kept, failed or broken. Whether they can (present, healthy,
not locked up, able to pay) and whether they will (loyalty, honour, fondness for the
other, resentment, hardship) are both checked. The one let down judges by what they
can see: sickness or absence is plain, a mishap; an empty purse is believed only by
someone who trusts them; otherwise it is a betrayal, unless they trust them a great
deal and give them the benefit of the doubt.

A secret is something true of a person that others do not know: a debt, a crime, an
unspoken love, a grudge against kin, a hidden store while others go short, a priest's
doubt. Only its owner's prompts carry it. It is known to another only by being said
aloud in their hearing, and who heard it is recorded. A confidence draws people
closer. Someone told a secret is tempted to pass it on only if they are disloyal or
hold a grudge against its owner; if they do, the owner may find out, and then knows
who told.

## 5. What they want from life (`src/sim/mind/ambitions.ts`)

One or two aims at a time, chosen from who they are and how their life stands: master
their trade, a prosperous household, someone to share life with, children, respect,
to lead, to understand the world, to look after those who go short, to owe nothing,
to leave something behind, to pass on their trade, to live close to the gods, to see
beyond the fields. Each is measured by the engine (skill rank, coins and house, a
spouse, children, the respect others in fact have for them, trials concluded, gifts
given, debts) and gives a next step that shapes how they spend free hours.

Every thirty days each aim is weighed. Progress brings hope and more heart for it;
none brings disappointment and less; enough of that (sooner for the gloomy and
impatient) and they give it up, remember why, and want something else. Achieving it
changes them too.

## 6. How they speak

Each person has a voice from their years, schooling, trade and temper ("you put things
in terms of weather, soil and seasons; you are blunt, and can be sharp"), and talks
begin in different ways depending on how they feel and what is between them: a
neighbourly word first, asking advice, a grumble, a joke, coming for comfort while
grieving, or with an unresolved quarrel showing.

## Saves and replay

All new state lives in the mind state (`Mind.psy`, `Mind.aims`, `Mind.mourn`,
`Mind.heard`, new optional fields on `Social`, `MindState.pledges/secrets/meets`) and is
created on first need, so older saves load unchanged and grow it as they run. Accepted
model output is still recorded and replayed as before; promises ride on the turn
record. A log recorded by an earlier version will not replay exactly in this one,
because the world's own daily rules now differ for lives worlds.

## Measurements

Every number here comes from a run whose files are in `test-output/llm/` (not committed;
produced by `tools/mind-live.ts` and `tools/mind-live-report.ts`).

### Baseline: the Independent Minds hour (`hour.json`, commit 541743a code)

Measured again with the tools of this stage (`tools/claim-audit.ts` replays the record
in a clean copy of that commit and runs the checker over every spoken line):

| | |
|---|---|
| Lines with a claim nothing they knew supported | 51 of 151 by the checker (33.8%); 22 of 53 by hand in six talks (42%) |
| Lines adding almost nothing new (novelty < 0.25) | 25 of 151 (16.6%); in 5 of 18 talks two such lines ran together |
| Trials whose gauge has anything to do with the idea | 37 of 61 |
| Model calls | 403, of which 358 accepted; 107 thoughts gave only 18 talks |
| Relationships that moved | 110 warmer, 1 colder |
| Time per answer (median) | thought 12.4 s, line 7.8 s, afterthought 12.5 s |

### Phase 0 run (`p0.json`, 20 minutes, 20 minds, days 240 to 259)

The claim checker, refusal with one retry, circling detection, the trial/idea fit rule
and the idle-thought throttle; before psychology, ties, promises and aims existed.

| | |
|---|---|
| Lines refused as unfounded | 16; 11 times the speaker then said something they had grounds for |
| Accepted sentences by kind | inferred 12, seen 9, opinion 9, guess 8, lived 6, unsure 4, rumor 1 |
| Stale lines | 2 of 20 (10%); no talk had to be ended for circling |
| Trials watching what their idea speaks of | 20 of 20 |
| Heard and kept as testimony | 16, of which 7 "doubted": 4 of those were false, the listener's own larder taken to contradict the speaker's (fixed: a person's own affairs no longer contradict someone else's) |
| Relationships that moved | 30 warmer, 0 colder: still nothing negative, which is what the ties of §3 address |
| Time per answer (median) | thought 12.9 s, line 7.2 s, afterthought 12.1 s, trial 5.7 s |
| Model calls | 119, none failed; the record replays to the same world byte for byte |

Reading the refusals by hand showed false ones: "I stay dry inside the house", "I go
out and pray to the sun", "But Ri, I have never seen you out there", "You look right,
Dolt". Habitual doings, absences and remarks to the listener are now grounded or
opinions. Checked again against the hand labels after that change: the tuned set is
unchanged (0.77 recall, 0.85 precision); the held-out set fell from 0.77 / 0.77 to
0.69 / 0.69 (one more miss, "Your back is tired, not the earth", and one more false
refusal). The trade was made because the fixed refusals were frequent in real talk;
it is a word-level checker and these figures should be read as roughly three in four.

### Without a model (`tools/human-probe.ts 720 <seed>`)

Two years of a lives world on rules alone, seeds 11 and 5, after tuning so that
fondness fades without contact and only real warmth counts:

| | seed 11 | seed 5 |
|---|---|---|
| What changed between people | colder 27, quarrel 16, wed 11, warmer 6, drawn 3 | colder 34, quarrel 14, wed 8, drawn 23 |
| Ties at the end | close 9, friend 4 | close 6, friend 3 |

An earlier version, before that tuning, ended with 132 friendships among 20 people,
all of them warm, and aims abandoned within a year because their gauges could not
move without a model; both were fixed before this table was taken.
