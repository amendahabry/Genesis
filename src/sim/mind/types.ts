// ─── The Living Mind: data model ─────────────────────────────────────────────
// A mind is what one person knows, believes, feels, remembers, wonders and means
// to do. It is plain data, saved with the world. The world's truth never enters a
// mind directly: it comes in through perception (perceive.ts), talk (talk.ts),
// reading or the person's own trials, and each belief keeps how it was come by.
//
// These are models of cognition inside a simulation. Nothing here claims that a
// citizen is conscious or that its generated introspection is felt.

export const EMOTIONS = ['joy', 'sorrow', 'fear', 'anger', 'wonder', 'shame'] as const;
export type Emotion = (typeof EMOTIONS)[number];
export const VALUES = ['family', 'freedom', 'order', 'faith', 'knowledge', 'wealth', 'honour', 'fairness'] as const;
export type ValueKey = (typeof VALUES)[number];
export const TOPICS = ['soil', 'game', 'forest', 'store', 'sickness', 'hunger', 'seasons', 'death', 'gods', 'rule', 'riches', 'war', 'strangers', 'justice', 'kin', 'craft'] as const;
export type Topic = (typeof TOPICS)[number];

/** How a person came by something they hold to be so. */
export type How = 'lived' | 'saw' | 'tested' | 'told' | 'taught' | 'raised' | 'read' | 'guessed';

/** One telling: who passed it to whom, and when. */
export interface Passing { t: number; from: number; to: number; how: How; conv?: number }

/**
 * Something that can be known and passed on: a thing that happened ('event') or a
 * thought about how the world is ('idea'). The registry is the record of cultural
 * history: where each began, who carried it, and how it changed (`parent`).
 */
export interface Lore {
  id: number;
  k: 'event' | 'idea';
  key: string; // events: unique per happening; ideas: "topic.hypothesis"
  topic: Topic;
  txt: string; // "{0} robbed {1}": people are filled in from `nm`, or as I / you when they speak
  who: number[];
  nm: string[]; // the names as they were then
  t: number;
  by: number; // who first saw or thought it
  set: number;
  v: number; // -1..1 how good or bad
  imp: number; // 1..5
  parent?: number; // the version this one was changed from
  twist?: 'blame' | 'omen' | 'swell' | 'gloss'; // how it was changed
  ev?: number; // the world event it records, if any
  also?: number[]; // others who came to the same idea on their own
  pass: Passing[]; // the most recent tellings
  told: number; // all tellings
  rose?: number; // when an idea became a common teaching
  school?: string; // the name people gave those who hold it
  faded?: number;
  hold?: number; // how many held it when last counted
  proof?: number; // trials that bore it out
  against?: number; // trials that did not
}

/** What one person makes of one piece of lore. c < 0.35: heard of it and does not believe it. */
export interface Belief {
  i: number; // lore id
  c: number; // 0..1
  how: How;
  from?: number;
  t: number; // when first held
  last: number; // when last heard, told or borne out
  told: number[]; // who this person has told
  note?: string; // the ground for it, in the person's own words
}

export interface Episode {
  id: number; t: number;
  k: 'event' | 'talk' | 'trial' | 'deed' | 'thought';
  txt: string; v: number; w: number; // valence, weight (fades)
  who: number[]; topic?: Topic; lore?: number; conv?: number;
  wonder?: import('./awaken').Interest; // noticed beyond their needs: what kind of thing it was
}

export interface Question {
  id: number; topic: Topic; txt: string; why: string; t: number; asked: number[];
  st: 'open' | 'settled' | 'dropped'; ans?: number; end?: number;
}

export const INTENTS = ['rest', 'spare', 'tally', 'watch', 'store', 'seek', 'report', 'help', 'learn', 'switch', 'petition', 'pray', 'mend', 'write', 'read', 'leave', 'yield'] as const;
export type IntentKind = (typeof INTENTS)[number];
export interface Intention {
  id: number; k: IntentKind; t: number; due: number;
  st: 'waiting' | 'doing' | 'done' | 'failed' | 'dropped';
  txt: string; // "leave the north field unworked for a season"
  why: string;
  conv?: number; // the conversation it came from
  who?: number; topic?: Topic; tile?: number; lore?: number;
  prof?: string;
  data?: number[]; // what is being measured
  ids?: number[]; // people counted (a tally of the sick)
  doc?: number;
  began?: number;
  out?: string; // what came of it
  end?: number;
}

export interface Social {
  trust: number; n: number; last: number; conv?: number; said: string[];
  ints?: import('./awaken').Interest[]; // what they know draws the other
  with?: Partial<Record<import('./awaken').Interest, number>>; // times they have pursued a bent together
  // how one person feels about another, in a world lived day by day (bonds.ts); each 0..1 but affection, -1..1
  aff?: number; resp?: number; attr?: number; loyal?: number; fear?: number; resent?: number; jeal?: number; dep?: number;
  met?: number; // when they first came to know each other
  st?: import('./bonds').BondKind; stT?: number; // what they are to each other, and since when
  rift?: { t: number; about: string; conv?: number }; // a quarrel not made up
  gone?: number; // when they died, and were mourned
  log?: { t: number; k: string; why: string; conv?: number }[]; // what made it so
  called?: string; // the name the other gave themselves, when they told it (a traveller, a voice, a stranger)
  anon?: boolean; // first met as a stranger (the player): known by face, not by name, until they give it
}

export interface Reflection { t: number; txt: string; by: 'rules' | 'model'; from: number[] }

/** Running notes of the senses: what was last noticed of a person's own work and surroundings. */
export interface Senses {
  tile?: number; tileT?: number; field?: number; // the land worked, since when, and what it was like then
  price?: number; priceT?: number;
  sick?: number[]; // flat [tick, ill seen] pairs while a sickness lasts
  winters?: number[]; // ticks at which the cold was felt to return
  spoil?: number;
  seen?: Partial<Record<Topic, number>>; // when each topic was last noticed
}

export interface Mind {
  id: number; // citizen id
  since: number;
  awake: boolean;
  emo: Record<Emotion, number>;
  val: Record<ValueKey, number>;
  know: Belief[];
  ep: Episode[];
  qs: Question[];
  plans: Intention[];
  soc: Record<string, Social>;
  refl: Reflection[];
  love: Partial<Record<Topic, number>>; // interest per topic
  now: { t: number; txt: string; by: 'rules' | 'model'; basis?: Basis[] };
  sense: Senses;
  memT: number; // the citizen's own memories up to this tick have been taken in
  spoke: number; // last conversation
  mused: number; // last reflection
  // independent minds (absent in worlds without daily lives)
  life?: Life; views?: Stand[]; asks?: number[]; trials?: Trial[];
  trace?: [lore: number, t: number, c: number][]; // how far each common belief was held, whenever it moved
  heard?: Heard[]; // what others have told them happened or is so, and how far they believe it
  psy?: import('./psyche').Psyche; // who they are, and how that has changed
  mourn?: { who: number; t: number; until: number }; // grieving someone
  bents?: import('./awaken').Bent[]; // what draws them, beyond their needs (awaken.ts)
  aims?: import('./ambitions').Aim[]; // what they want from life, and what became of it
}

/**
 * Something one person told another as so. It is held as the listener's belief only: `c` is how
 * far they believe it (from their trust in the speaker and whether it was said as seen with their
 * own eyes), `vs` what they themselves saw that says otherwise. The world never reads it.
 */
export interface Heard { id: number; t: number; txt: string; from: number; conv?: number; k: import('./claims').ClaimKind; c: number; vs?: string; on?: number }

// ─── independent minds: what people think up for themselves ─────────────────
/** What a thought rests on: something in this very mind, or something in front of it that day, as it read then. */
export interface Basis { ref: string; txt: string }
/**
 * A view or a question of someone's own, in words that are in no catalogue. It is opinion, never fact:
 * nothing in the world reads it as true. `pass` is whom it was told to.
 */
export interface Own { id: number; k: 'view' | 'ask'; by: number; t: number; txt: string; subj: string; topic: Topic; basis: Basis[]; conv?: number; pass: Passing[]; ans?: number; st?: 'open' | 'settled' }
/** How far one person holds an Own view, and every turn it has taken in them. */
export interface Stand { i: number; c: number; t: number; how: How; from?: number; log: { t: number; c: number; why: string; conv?: number }[] }

export const ACTIVITIES = ['family', 'visit', 'practice', 'wander', 'pray', 'rest', 'reflect', 'work', 'gaze', 'pursue', 'teach'] as const;
export type Activity = (typeof ACTIVITIES)[number];
/** What a person can gauge for themselves, day by day, without knowing anything hidden. */
export const GAUGES = ['land', 'price', 'stores', 'sick', 'belly', 'body', 'spirits', 'skill', 'warmth'] as const;
export type Gauge = (typeof GAUGES)[number];
export interface Trial {
  id: number; own: number; t: number; days: number; did: Activity | 'watch' | 'fallow'; who?: number; gauge: Gauge; expect: 'more' | 'less' | 'same';
  st: 'doing' | 'done' | 'dropped'; why: string; conv?: number; tile?: number;
  obs: number[]; // what was gauged, a day at a time
  town: number[]; // the same for the neighbours, where that means anything: to tell a change of one's own from everyone's
  got?: 'more' | 'less' | 'same'; out?: string; end?: number;
}
export interface Slot { h: number; k: 'wake' | 'eat' | 'sleep' | Activity; who?: number; txt: string; bent?: import('./awaken').Interest }
export interface Life {
  hab: Record<Activity, number>; // what this person gives their free hours to
  to?: number; toUntil?: number; // someone they have resolved to see often
  day: { t: number; slots: Slot[] };
  turns: { t: number; k: Activity; more: boolean; why: string; conv?: number; who?: number }[]; // how their days have changed, and why
}

export const CONV_KINDS = ['question', 'news', 'gossip', 'idea', 'dispute', 'teaching', 'worry', 'dream', 'deal', 'report', 'mending', 'tale', 'smalltalk', 'player', 'own', 'marvel'] as const;
export type ConvKind = (typeof CONV_KINDS)[number];
/** `cl`: each sentence and what kind of claim it was (claims.ts), for lines that were checked. `nov`: the share of its words new to the talk. */
export interface Line { who: number; act: string; txt: string; basis?: Basis[]; h?: number; cl?: [string, import('./claims').ClaimKind][]; nov?: number }
export interface Outcome { who: number; k: 'belief' | 'rel' | 'feeling' | 'intent' | 'question' | 'skill' | 'news' | 'trade'; txt: string; ref?: number }
export interface Conversation {
  id: number; t: number; set: number; a: number; b: number; kind: ConvKind; topic: Topic;
  why: string; // what moved the first speaker to speak
  lines: Line[]; out: Outcome[];
  sig: number; // 0..1 how much it mattered: decides which talks are worth a language model's time
  by: 'rules' | 'model';
  x: number; y: number;
  // independent conversations: held a turn at a time
  subj?: string; live?: boolean; last?: number; c?: number; more?: number[]; gather?: number; scene?: string; gone?: number[]; basis?: Basis[]; fin?: string; after?: number[];
}

export interface Thought { id: number; t: number; who: number; k: 'thought' | 'question' | 'reflection' | 'intent' | 'result' | 'idea' | 'interest'; topic?: Topic; txt: string; by: 'rules' | 'model'; basis?: Basis[] }

export interface Doc { id: number; by: number; nm: string; t: number; set: number; k: 'journal' | 'treatise'; title: string; txt: string; lore: number[]; read: number[]; voice: 'rules' | 'model' }

/**
 * Everything that entered the minds from outside the simulation, with the day it did:
 * accepted language-model output and the player's words. Replaying these on the same days
 * in a world made from the same settings gives the same history, with no model present.
 */
export type MindRecord =
  | { t: number; k: 'words'; conv: number; lines: string[] }
  | { t: number; k: 'reflect'; who: number; thought: string; value?: ValueKey; plan?: string; wonder?: Topic }
  | { t: number; k: 'doc'; doc: number; txt: string }
  | { t: number; k: 'work'; id: number; txt: string; title?: string }
  | { t: number; k: 'say'; say: import('./player').Say }
  | ({ t: number } & import('./own').OwnRecord);

/** Ids for whoever speaks to citizens from outside a living body. */
export const VOICE = -1, TRAVELLER = -2;
/** The unnamed people before anyone living: where inherited convictions come from. */
export const ELDERS = -3;

export interface MindState {
  v: 1;
  cut?: number; // records dropped from the front of `log`: a full replay is then no longer possible
  set: number; // the settlement whose people think
  cap: number; // how many minds may be awake at once
  born: number;
  rng: number; // the minds' own random stream: the world's is never touched by thought alone
  next: number;
  lastEv: number; // last world event taken in
  minds: Mind[];
  lore: Lore[];
  convs: Conversation[];
  feed: Thought[];
  docs: Doc[];
  log: MindRecord[];
  used: Record<string, number>; // phrasing rotation, so people do not repeat themselves
  proven: string[]; // "faction:topic.hypothesis" insights already credited to research
  split: string[]; // quarrels of belief already recorded
  own?: Own[]; // views and questions people have thought up, with how they spread
  life?: boolean; // daily lives and independent minds are on
  pledges?: import('./pledges').Pledge[]; // promises made between people, and what became of them
  secrets?: import('./pledges').Secret[]; // what people keep to themselves, and who else knows
  meets?: { a: number; b: number; t: number; at: string }[]; // arranged meetings that took place
  gatherings?: import('./gather').Gathering[]; // meals, meetings, funerals and weddings
  works?: import('./works').Work[]; // songs, stories and the rest, while anyone carries them
  circles?: import('./circles').Circle[]; // people drawn together by a shared bent
  /** What a child was taught before they came to think for themselves: [what draws, how much, by whom] and [view, by whom]. Given to them when they wake. */
  young?: Record<string, { b: [string, number, number][]; v: [number, number][] }>;
  towns?: Record<number, { t: number; n: number }>; // how many lived in each town a year ago, as its people remember
  invites?: import('./gather').Invite[]; // today's reasons for someone to seek someone out
  sayings?: import('./sayings').Saying[]; // what experience taught someone, in words that pass between people
  n: { convs: number; changed: number; learned: number; asked: number; plans: number; kept: number; trials: number; insights: number };
  _by?: Map<number, Mind>;
  _lore?: Map<number, Lore>;
}

declare module '../types' {
  interface WorldEvent { mind?: boolean } // recorded by the minds themselves, so not witnessed a second time
  interface WorldExt { mind?: MindState }
  interface WorldSettings { lives?: boolean; minds?: number } // wake this many minds in the first settlement (absent: none)
}

/** Everyone in a talk: the two who began it, one who joined, and the rest of a gathering. */
export const talkers = (v: { a: number; b: number; c?: number; more?: number[] }): number[] => [v.a, v.b, ...(v.c !== undefined ? [v.c] : []), ...(v.more ?? [])];
