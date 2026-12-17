// ─── What people wonder about, and the answers they can come to ──────────────
// Each topic is something the simulation really contains: soil that tires, herds
// that thin, stores that rot, a sickness that passes between people, a ruler, a
// war. A hypothesis marked with `trial` can be put to the test in the world, and
// only what the world then shows decides the result. The others are matters of
// conviction: they spread by temper, trust and argument, and no one can prove them.

import type { Citizen, Culture, Traits } from '../types';
import type { IntentKind, Mind, Topic, ValueKey } from './types';

export interface Hypothesis {
  id: string;
  txt: string; // a clause: "the soil grows tired when …"
  short: string; // "the soil grows tired"
  kind: 'nature' | 'faith' | 'politics' | 'thought';
  like?: Partial<Record<keyof Traits, number>>; // who leans to it
  val?: Partial<Record<ValueKey, number>>;
  trial?: IntentKind; // how it can be tested here
  tech?: string[]; // what proving it can bring closer, if the people are ready
  act?: IntentKind; // what those who hold it are moved to do
  culture?: Partial<Record<Exclude<keyof Culture, 'lang'>, number>>;
  school: string; // what people call those who hold it
  gloss?: Partial<Record<'pious' | 'stern' | 'gentle', string>>; // how it changes in some mouths
}
export interface TopicDef {
  q: string[]; // the question, spoken
  noun: string; // "the failing fields"
  icon: string;
  hyps: Hypothesis[];
  expert: string[]; // whose work teaches them about it
}

export const TOPIC: Record<Topic, TopicDef> = {
  soil: {
    noun: 'the tired fields', icon: '🌾', expert: ['farmer'],
    q: ['Why does the same field give less than it used to?', 'I work the field as hard as ever, and it gives me less. Why?', 'What takes the strength out of a field?'],
    hyps: [
      { id: 'tired', kind: 'nature', short: 'the soil grows tired', txt: 'the soil grows tired when it is worked without rest', like: { int: 0.5, cur: 0.3 }, val: { knowledge: 0.4 }, trial: 'rest', act: 'rest', tech: ['agriculture', 'irrigation', 'croprotation'], school: 'the Resters',
        gloss: { pious: 'the soil is a living thing, and it is owed its rest', stern: 'a field must be left alone in its turn, and whoever breaks that robs us all' } },
      { id: 'thanks', kind: 'faith', short: 'the land was never thanked', txt: 'the land gives less to those who take and never give thanks', like: { pie: 0.8, int: -0.2 }, val: { faith: 0.6 }, act: 'pray', culture: { piety: 1 }, school: 'the Thankful' },
      { id: 'rain', kind: 'nature', short: 'the rain is failing', txt: 'the fields thin because less rain falls than when we came', like: { cur: 0.2 }, school: 'the Rain-watchers' },
    ],
  },
  game: {
    noun: 'the thinning herds', icon: '🦌', expert: ['hunter'],
    q: ['Where have the herds gone?', 'I walk twice as far for half the game. Why?', 'Why are there fewer deer where we hunt?'],
    hyps: [
      { id: 'hunted', kind: 'nature', short: 'we hunt the herds too hard', txt: 'the herds thin because we take more than are born', like: { int: 0.5, kind: 0.2 }, val: { knowledge: 0.3 }, trial: 'spare', act: 'spare', tech: ['husbandry'], school: 'the Sparing Hunters',
        gloss: { pious: 'the herds are lent to us, and we have taken more than was lent' } },
      { id: 'fled', kind: 'nature', short: 'the herds have learned to fear us', txt: 'the herds have learned our paths and keep away from them', like: { cur: 0.3 }, school: 'the Far-walkers' },
      { id: 'spirits', kind: 'faith', short: 'the beasts are being withheld', txt: 'something that guards the beasts is keeping them from us', like: { pie: 0.8 }, val: { faith: 0.5 }, act: 'pray', culture: { piety: 1 }, school: 'the Asking Hunters' },
    ],
  },
  forest: {
    noun: 'the shrinking forest', icon: '🌲', expert: ['woodcutter'],
    q: ['Will the trees come back where we have cut?', 'The edge of the forest is further off each year. Does no one else see it?'],
    hyps: [
      { id: 'slow', kind: 'nature', short: 'trees grow slower than axes cut', txt: 'a tree takes a lifetime to grow and a morning to fell, so the forest must shrink', like: { int: 0.4, kind: 0.2 }, val: { knowledge: 0.3 }, tech: ['woodworking'], school: 'the Forest-keepers' },
      { id: 'endless', kind: 'thought', short: 'the forest has no end', txt: 'there will always be more forest beyond the next hill', like: { amb: 0.4, cur: -0.2 }, val: { wealth: 0.3 }, school: 'the Axe-men' },
    ],
  },
  store: {
    noun: 'the rotting stores', icon: '🏺', expert: ['farmer', 'craftsman'],
    q: ['Why does good food rot in the store?', 'Half of what we put by was spoiled. What gets into it?'],
    hyps: [
      { id: 'damp', kind: 'nature', short: 'damp and air spoil food', txt: 'food left open to damp and air spoils, and food kept covered lasts', like: { int: 0.5 }, val: { knowledge: 0.3 }, act: 'petition', tech: ['pottery'], school: 'the Careful Storers' },
      { id: 'greed', kind: 'thought', short: 'hoarded food rots', txt: 'food rots when it is kept from the hungry', like: { kind: 0.7 }, val: { fairness: 0.6 }, culture: { collectivism: 1 }, school: 'the Open Hands' },
    ],
  },
  sickness: {
    noun: 'the sickness', icon: '🤒', expert: ['priest', 'scholar', 'elder'],
    q: ['Why does sickness take one house and then the next?', 'How does a sickness find its way from one person to another?', 'What brings the sickness?'],
    hyps: [
      { id: 'touch', kind: 'nature', short: 'sickness passes between people', txt: 'sickness passes from the sick to those who stay near them', like: { int: 0.5, cur: 0.4 }, val: { knowledge: 0.4 }, trial: 'tally', tech: ['medicine', 'sanitation'], school: 'the Counters' },
      { id: 'wrong', kind: 'faith', short: 'sickness is a punishment', txt: 'sickness comes to a town that has done wrong', like: { pie: 0.7, agg: 0.2 }, val: { faith: 0.5, order: 0.2 }, act: 'pray', culture: { piety: 1 }, school: 'the Penitents' },
      { id: 'air', kind: 'nature', short: 'bad air brings sickness', txt: 'sickness rises from filth and standing water', like: { int: 0.2 }, school: 'the Clean Wells' },
    ],
  },
  hunger: {
    noun: 'hunger', icon: '🍞', expert: ['farmer', 'elder', 'merchant'],
    q: ['Why did the food run out?', 'How can a town with so many fields go hungry?', 'What must we do so that no one starves again?'],
    hyps: [
      { id: 'unready', kind: 'thought', short: 'we did not put enough by', txt: 'hunger comes to those who put nothing by in the good months', like: { int: 0.3, amb: 0.2 }, val: { order: 0.3, family: 0.3 }, act: 'store', school: 'the Savers' },
      { id: 'hoard', kind: 'politics', short: 'some hold too much', txt: 'there is food enough, and a few hold more than their share', like: { kind: 0.4, agg: 0.3 }, val: { fairness: 0.7 }, culture: { collectivism: 1 }, school: 'the Levellers' },
      { id: 'sky', kind: 'nature', short: 'dry years bring hunger', txt: 'the dry years bring hunger, and dry years will come again', like: { cur: 0.3 }, val: { knowledge: 0.2 }, act: 'store', tech: ['irrigation'], school: 'the Rain-watchers' },
    ],
  },
  seasons: {
    noun: 'the turning year', icon: '❄️', expert: ['elder', 'scholar', 'fisher'],
    q: ['Does the cold come back after the same count of days?', 'Who tells the winter when to come?', 'Could someone know the day the cold will return?'],
    hyps: [
      { id: 'wheel', kind: 'nature', short: 'the year turns like a ring', txt: 'the cold returns after the same count of days, every time', like: { int: 0.6, cur: 0.4 }, val: { knowledge: 0.5 }, trial: 'watch', tech: ['agriculture', 'mathematics', 'astronomy'], school: 'the Day-counters' },
      { id: 'will', kind: 'faith', short: 'winter comes when it is sent', txt: 'winter comes when it is sent, and no one can count it', like: { pie: 0.8 }, val: { faith: 0.5 }, culture: { piety: 1 }, school: 'the Waiting Ones' },
    ],
  },
  death: {
    noun: 'the dead', icon: '🕯️', expert: ['priest', 'elder'],
    q: ['Where do they go, when they go?', 'Do the dead know that we speak of them?', 'What is left of someone when they stop breathing?'],
    hyps: [
      { id: 'near', kind: 'faith', short: 'the dead stay near us', txt: 'the dead stay near the people who remember them', like: { pie: 0.4, kind: 0.4 }, val: { family: 0.6 }, culture: { tradition: 1 }, school: 'the Rememberers' },
      { id: 'rest', kind: 'thought', short: 'death is only rest', txt: 'death is a rest like sleep, with nothing in it to fear', like: { pie: -0.5, int: 0.3 }, val: { knowledge: 0.2 }, school: 'the Quiet Sleepers' },
      { id: 'elsewhere', kind: 'faith', short: 'the dead go on elsewhere', txt: 'the dead walk on to another country, and we will follow them', like: { pie: 0.7, cur: 0.2 }, val: { faith: 0.5 }, act: 'pray', culture: { piety: 1 }, school: 'the Followers' },
    ],
  },
  gods: {
    noun: 'the gods', icon: '🔆', expert: ['priest'],
    q: ['Does anything hear us when we pray?', 'If the gods are kind, why do they let this happen?', 'Who was the first to speak with the gods, and how did they know?'],
    hyps: [
      { id: 'hear', kind: 'faith', short: 'we are heard', txt: 'something hears us when we ask, even when it does not answer', like: { pie: 0.9 }, val: { faith: 0.8 }, act: 'pray', culture: { piety: 1 }, school: 'the Heard' },
      { id: 'silent', kind: 'thought', short: 'no one is listening', txt: 'no one is listening, and what is done here is done by us', like: { pie: -0.8, int: 0.4 }, val: { knowledge: 0.3, freedom: 0.3 }, culture: { piety: -1 }, school: 'the Plain Speakers' },
      { id: 'deeds', kind: 'thought', short: 'deeds are the only prayer', txt: 'the only prayer worth anything is what we do for one another', like: { kind: 0.8 }, val: { fairness: 0.4, family: 0.2 }, act: 'help', culture: { collectivism: 1 }, school: 'the Doers' },
    ],
  },
  rule: {
    noun: 'who should lead', icon: '👑', expert: ['elder', 'soldier', 'scholar'],
    q: ['Why should one person decide for all of us?', 'What gives anyone the right to lead?', 'Would we choose the same leader, if we were asked?'],
    hyps: [
      { id: 'strong', kind: 'politics', short: 'the strong should lead', txt: 'the strongest should lead, because no one else can hold what we have', like: { agg: 0.7, str: 0.4, kind: -0.3 }, val: { honour: 0.5, order: 0.3 }, culture: { militarism: 1 }, school: 'the Strong Hand' },
      { id: 'asked', kind: 'politics', short: 'those who are led should choose', txt: 'those who are led should be asked who leads them', like: { kind: 0.3, cur: 0.4, int: 0.3 }, val: { freedom: 0.6, fairness: 0.4 }, culture: { tradition: -1, openness: 1 }, school: 'the Askers' },
      { id: 'blood', kind: 'politics', short: 'the old families should lead', txt: 'the families who led us here should go on leading us', like: { cur: -0.5, pie: 0.2 }, val: { order: 0.6, family: 0.3 }, culture: { tradition: 1 }, school: 'the Old Houses' },
    ],
  },
  riches: {
    noun: 'the rich and the poor', icon: '⚖️', expert: ['merchant', 'craftsman'],
    q: ['Why do some have so much, when others work as hard?', 'Is what a person earns theirs alone?', 'How much is enough for one house?'],
    hyps: [
      { id: 'earned', kind: 'politics', short: 'what you earn is yours', txt: 'what a person earns is theirs, and no one else has a claim on it', like: { amb: 0.6, kind: -0.4 }, val: { wealth: 0.6, freedom: 0.3 }, culture: { collectivism: -1 }, school: 'the Own-Hands' },
      { id: 'share', kind: 'politics', short: 'plenty should be shared', txt: 'no one should have two of anything while a neighbour has none', like: { kind: 0.7, amb: -0.3 }, val: { fairness: 0.8 }, act: 'help', culture: { collectivism: 1 }, school: 'the Sharers' },
      { id: 'luck', kind: 'thought', short: 'it is mostly luck', txt: 'most of what divides rich from poor is luck', like: { int: 0.4 }, val: { fairness: 0.2 }, school: 'the Dice-throwers' },
    ],
  },
  war: {
    noun: 'the fighting', icon: '⚔️', expert: ['soldier'],
    q: ['What do we win, when we win?', 'Why do people who have never met want each other dead?', 'Could it have been settled with words?'],
    hyps: [
      { id: 'honour', kind: 'politics', short: 'a people must fight', txt: 'a people that will not fight is soon no people at all', like: { agg: 0.7 }, val: { honour: 0.7 }, culture: { militarism: 1 }, school: 'the Spears' },
      { id: 'waste', kind: 'politics', short: 'war only wastes', txt: 'nothing won by war is worth the names of the dead', like: { kind: 0.6, agg: -0.5 }, val: { family: 0.4, fairness: 0.3 }, culture: { militarism: -1 }, school: 'the Peace-speakers' },
    ],
  },
  strangers: {
    noun: 'people from elsewhere', icon: '🧭', expert: ['merchant', 'fisher'],
    q: ['What kind of people live beyond the hills?', 'Do they tell the same stories we do, over there?', 'Should we trust someone whose parents we never knew?'],
    hyps: [
      { id: 'same', kind: 'thought', short: 'strangers are much like us', txt: 'people elsewhere want the same things we want', like: { cur: 0.6, kind: 0.4 }, val: { freedom: 0.3 }, culture: { openness: 1 }, school: 'the Open Doors' },
      { id: 'wary', kind: 'politics', short: 'strangers bring trouble', txt: 'trouble comes in with people nobody knows', like: { cur: -0.6, agg: 0.3 }, val: { order: 0.5 }, culture: { openness: -1 }, school: 'the Watchful' },
    ],
  },
  justice: {
    noun: 'wrongs and what they are owed', icon: '🪢', expert: ['elder', 'priest'],
    q: ['What should be done with someone who wrongs us?', 'Does punishing a person mend anything?', 'If a hungry person steals, who did wrong?'],
    hyps: [
      { id: 'repay', kind: 'politics', short: 'a wrong must be repaid', txt: 'a wrong that is not repaid will be done again', like: { agg: 0.6, kind: -0.2 }, val: { honour: 0.5, order: 0.4 }, culture: { militarism: 1 }, school: 'the Even Scales' },
      { id: 'mend', kind: 'thought', short: 'wrongs should be mended', txt: 'it is better to mend a wrong than to add another to it', like: { kind: 0.7 }, val: { fairness: 0.5, family: 0.2 }, act: 'mend', culture: { collectivism: 1 }, school: 'the Menders' },
    ],
  },
  kin: {
    noun: 'the old ways', icon: '🔥', expert: ['elder'],
    q: ['Must we do a thing because our parents did it?', 'Who decided it should be done this way?', 'What will our children say we got wrong?'],
    hyps: [
      { id: 'keep', kind: 'thought', short: 'the old ways are proven ways', txt: 'the old ways kept our people alive, and that is proof enough', like: { cur: -0.6, pie: 0.3 }, val: { order: 0.5, family: 0.5 }, culture: { tradition: 1 }, school: 'the Keepers' },
      { id: 'test', kind: 'thought', short: 'old ways should be tried', txt: 'an old way should be tried like any other, and dropped if it fails', like: { cur: 0.6, int: 0.5 }, val: { knowledge: 0.6, freedom: 0.2 }, culture: { tradition: -1, openness: 1 }, school: 'the Tryers' },
    ],
  },
  craft: { noun: 'good work', icon: '🔨', expert: ['craftsman'], q: ['How did you learn to do that so well?'], hyps: [] },
};

export const HYP = new Map<string, { topic: Topic; h: Hypothesis }>();
for (const t in TOPIC) for (const h of TOPIC[t as Topic].hyps) HYP.set(`${t}.${h.id}`, { topic: t as Topic, h });

/** How well an answer suits a person, from about -0.6 (against their grain) to 0.6. */
export function leaning(c: Citizen, m: Mind, h: Hypothesis): number {
  let s = 0;
  for (const k in h.like) s += h.like[k as keyof Traits]! * (c.traits[k as keyof Traits] - 0.5);
  for (const k in h.val) s += h.val[k as ValueKey]! * (m.val[k as ValueKey] - 0.5);
  return Math.max(-0.6, Math.min(0.6, s));
}
