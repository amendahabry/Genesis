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

## 7. When people come together (`src/sim/mind/gather.ts`)

- **Family meals**: a household in which two or more think eats together every few
  days; each says what is on their mind (grief, hunger, a good day, an aim that is
  going nowhere, or small talk); the children learn a little of their parents' trade.
- **Town meetings**: when the stores run low or sickness spreads, and once a year
  before winter, up to nine adults meet, those whose word counts first. Only what the
  engine can carry out may be proposed: every household with food to spare gives some
  to the store, everyone prays together, or nothing is done. Each takes a side from
  their own values, temper and larder, says why in words from their own situation, and
  the voices count as far as the others respect the speaker. The decision is carried
  out at once. Someone who was against sharing, and is neither loyal nor generous, may
  keep their food back; the others see it, and it is remembered against them.
- **Funerals and weddings**: those who were close to the dead mourn together; those
  close to either partner come to a wedding.

## 8. Sayings (`src/sim/mind/sayings.ts`)

A person whom experience has changed may put it into a saying ("A promise is wind
until it is kept", after being let down twice). Sayings pass on shared evenings and
meals, are known by whoever heard them (and from whom), outlive their makers, and are
lost when no one living remembers them. Someone whose own life taught them otherwise
keeps a saying only as a thing people say, with scorn. A saying a person holds is part
of how they speak. Sayings are a fixed set of plain, pre-modern phrasings: the model
does not invent them.

## 9. For the one watching

- **The life card** shows who someone is and how they have changed (with causes),
  what they want and how it is going, what others are to them with the events behind
  each tie, their promises, their sayings, and their secrets and what they know of
  others' (marked as visible only to the observer).
- **In people's lives**: each day's stories from the record (quarrels, making up,
  betrayals, confidences, loans, weddings, griefs, meetings and who stood against them,
  aims achieved or abandoned, lies, changes in a person). Each line names the record it
  comes from; the report cannot say what was not recorded. Something felt both ways is
  told once.
- **The web of ties**: everyone who thinks, round a circle; one line per direction,
  coloured by what it is; hovering a line shows what last changed it.
- **Following a life**: while you follow someone, the moments that matter in their
  life appear as they happen.

## Cost of the richer person

Each prompt now carries who the person is, how they speak, what they want and, in a
talk, what is between the two of them. Measured on the thought prompt for 20 people
after 240 days (seed 11): the person's own description grew from 173 to 626 characters,
the whole prompt from about 756 to 863 tokens (+14%). The claim checker, the tie and
promise logic and the report add no model calls. Idle minds with nothing new are not
asked to think (`fresh < 0.15` and fewer than 12 days since their last thought).

## 10. Long runs

`tools/mind-live.ts` takes `--save-every <minutes>` (a full save, its size and time
recorded) and `--resume <save>`; errors are caught and recorded without stopping the
run. `tools/soak.sh <name> <hours>` runs two legs with the local model, the second
resumed from the first one's save, and writes a report for each. In a short check with
a stand-in model, a leg resumed from a save and the world replayed from day 0 with the
whole record came out identical to the last byte.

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

### The one-hour regression (`h1.json`, 60 minutes, 20 minds, days 240 to 299)

Everything up to commit 344bbb7, with the real model, left alone.

| | Independent Minds hour | This hour |
|---|---|---|
| Lines spoken with a claim nothing supported | 51 of 151 (checker) | none accepted; 23 refused, 13 times followed by a grounded line |
| Accepted sentences by kind | | opinion 90, inferred 40, guess 21, lived 18, told 9, seen 8, unsure 2, misremembered 1 |
| Trials whose gauge fits the idea | 37 of 61 | 58 of 58 |
| What changed between people | 110 warmer, 1 colder (opinion numbers only) | agreed 37, kept their word 17, spoke against 10, caught in a falsehood 8, helped 5, cooled 3, broke their word 3, quarrelled 2, gifts 2 |
| Promises | none existed | 30: 22 kept (meetings, help with work, loans, outings), 3 broken, 5 still open |
| People changed by experience | none existed | 65 shifts, each with its causes |
| Talks begun by the people themselves | 18 | 10 |
| Lines adding almost nothing new | 16.6% | 23.6%; 5 talks ended for circling |
| Time per answer (median) | thought 12.4 s, line 7.8 s, afterthought 12.5 s | thought 14.2 s, line 9.6 s, afterthought 15.5 s |
| Model calls | 403 | 321, 0 failed, 0 errors |
| Replay with no model | | 269 records, 0 refused, same world to the last byte |

No lies and no confidences occurred in the hour: the conditions (a secret, and someone
it comes up with) are rare in an hour, and no one in the hour had a secret but debts.

What the hour showed, and what was changed after it (not yet measured with the model):

- Talks were fewer, because the single model lane was mostly spent on thoughts and a talk
  began only when a thought said "go to someone". Now **people's lives give them reasons
  to seek each other out**: an arranged meeting taking place, courting, a quarrel a patient
  person wants to mend, a friend in mourning, a debt falling due, or an evening visit to
  a friend with something on their mind. Such a talk opens without a thought being asked
  for, and is recorded like any other. In a rules-only world this gives about one
  reason every four days, besides meetings people arrange in talk.
- Talks that settled into short agreements went round ("Take your axe. We start now."
  four times). Two short agreements running, the second adding little, now end the talk;
  a second repetition ends it rather than asking a third time.
- The same promise could be made twice in one talk, and a second loan while the first
  was unpaid. Neither is possible now.
- More false refusals: "I worry it won't", "Then the rain is coming", "It has been
  weighing on me like a stone in my boots", "I give you ten coins", "The cold bites
  harder when the belly is empty". Worry and things coming are guesses, feelings and
  offers are a person's own, general "when" statements are opinions. Agreement with the
  hand labels is unchanged by these (0.77 / 0.85 tuned, 0.69 / 0.69 held out).

### Reading the hour's lives (`tools/life-stories.ts test-output/llm/h1.json 4 --from 240`)

The life stories of the four busiest people in the hour, and four talks read in full,
showed what the counts did not:

- Two people each "caught the other in a falsehood" about the stores, when each had
  only seen them at a different time. Something that changes (stores, prices, sickness,
  the land) is no longer contradicted by what someone saw of it more than twelve days
  before, and the report says "knew better than what they were told", not "caught".
- People "changed" three times in six days from a run of kept promises. The same kind
  of experience within ten days is now one occasion.
- Two who promised to meet each other, neither of whom came, each felt betrayed by the
  other. Such promises are now decided together; if neither came, neither is let down.
- Someone who had just borrowed ten coins promised to lend ten back to the lender (the
  model chose the wrong offer). No loan is offered to someone one owes.
- The talks are plausible, with disagreement, arrangements made in passing and a third
  person joining, but nearly all of them circle the town's stores and food, which is
  what these people see most of.

### The second hour (`h2.json`, commit 1631b25, 23 minds, saves every 15 minutes)

| | First hour (h1) | Second hour (h2) |
|---|---|---|
| Talks the people began | 10, 72 lines | 20, 101 lines (4 opened by reasons from their lives, no thought asked for) |
| Lines adding almost nothing new | 23.6%; 5 talks ended for circling | 14.9%; 1 |
| Repeats near an earlier line | 2.8% | 0% |
| Accepted sentences by kind | opinion 90, inferred 40, guess 21, lived 18, told 9, seen 8 | opinion 81, inferred 56, lived 38, guess 30, seen 24, told 18, lie 2 |
| Lines refused as unfounded | 23 | 57 (19 followed by a grounded line) |
| What changed between people | agreed 37, kept-word 17, disagreed 10, caught-out 8, quarrel 2 | agreed 26, caught-out 18, kept-word 17, disagreed 14, quarrel 4, wed 2, reconciled 1 |
| Ties at the end | close 6, friend 3 | close 16, friend 4 |
| Promises | 30 (22 kept, 3 broken) | 33 (28 kept, 3 broken) |
| Lies | 0 | 2, each a denial of a secret (a debt) |
| Saves | none | 3, 1.9 to 2.2 MB (9 kB a day), 36 ms each |
| Time per answer (median) | thought 14.2 s, line 9.6 s | thought 13.8 s, line 9.5 s |
| Errors, failed calls | 0, 0 | 0, 0 |
| Replay with no model | same world to the last byte | same world to the last byte (265 records) |

Twice the talk and half the circling. Read as lives, though (`tools/life-stories.ts
test-output/llm/h2.json 3 --from 240`), two faults stood out, both fixed since and tested:

- **"Knowing better" than kind or true words.** Nigea and Teso "knew better" than "you
  did as promised", "good for you, Teso" and "I lent you those ten coins" (he had), and
  each time trusted the other less. A remark about the listener, about promises, gifts
  and loans, or with too little in it is no longer set against what someone saw. A
  denied debt still is, by one who knows it is owed. Of the 18 times in the hour, 4 would
  still count, all of them news of the town's stores.
- **Many more refusals, from the new kinds of talk.** Meetings brought greetings,
  thanks, jests, how a back or chest feels, "I'll meet you at the market tomorrow" and
  remarks on the place they stood. These are now opinions, intentions or the speaker's
  own; the meeting place is ground for both who came; a repayment is ground for both.
  20 of the 57 refused lines pass even with no sources (more with the real ones, which
  the meeting place and repayment add). Hand-label agreement is unchanged.
- Meeting talks opened when only one had come, and read "meet at walking out to look
  at the land". They now open only when both came, worded for the outing.

The two lies: Defae, who owes Fia, told Fia "I owe nothing to you... I keep my coins
close"; the second, Da's, is a borderline match (a doubt about the stores).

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
