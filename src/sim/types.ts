// ─── GENESIS simulation data model ───────────────────────────────────────────
// Everything here is plain data so the world serializes to JSON (typed arrays
// are base64-encoded). Fields that start with "_" are transient caches rebuilt
// every tick and are never saved.

export const DAYS_PER_SEASON = 30;
export const DAYS_PER_YEAR = 120;
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;

export enum Biome {
  DeepOcean, Ocean, Lake, Beach, Desert, Savanna, Grassland, Forest,
  Rainforest, Taiga, Tundra, Snow, Hills, Mountains, Swamp,
}
export const BIOME_NAMES = ['Deep Ocean', 'Ocean', 'Lake', 'Beach', 'Desert', 'Savanna', 'Grassland', 'Forest',
  'Rainforest', 'Taiga', 'Tundra', 'Glacier', 'Hills', 'Mountains', 'Swamp'];
export const isWater = (b: number) => b <= Biome.Lake;

export type Good = 'food' | 'wood' | 'stone' | 'ore' | 'tools' | 'luxury';
export const GOODS: Good[] = ['food', 'wood', 'stone', 'ore', 'tools', 'luxury'];
export const BASE_PRICE: Record<Good, number> = { food: 1, wood: 1.2, stone: 1.5, ore: 3, tools: 6, luxury: 7 };

export type Profession =
  | 'child' | 'elder' | 'farmer' | 'fisher' | 'hunter' | 'woodcutter' | 'miner'
  | 'craftsman' | 'merchant' | 'scholar' | 'soldier' | 'priest' | 'idle';
export const WORK_PROFESSIONS: Profession[] = ['farmer', 'fisher', 'hunter', 'woodcutter', 'miner', 'craftsman', 'merchant', 'scholar', 'soldier', 'priest'];

export interface Traits {
  str: number; // strength
  int: number; // intellect
  cha: number; // charisma
  amb: number; // ambition
  soc: number; // sociability
  agg: number; // aggression
  kind: number; // kindness / honesty
  pie: number; // piety
  cur: number; // curiosity / wanderlust
}
export type TraitKey = keyof Traits;

export interface Skills {
  farm: number; craft: number; war: number; lore: number; trade: number; lead: number;
}

export type MemoryKind =
  | 'famine' | 'plague' | 'war' | 'battle_won' | 'battle_lost' | 'lost_kin' | 'married' | 'child'
  | 'robbed' | 'attacked' | 'helped' | 'migrated' | 'founded' | 'disaster' | 'conquered' | 'blessed' | 'cursed'
  | 'friend' | 'feud' | 'prosperity' | 'converted' | 'exile' | 'revolt' | 'promoted' | 'dream' | 'crime' | 'jailed' | 'plot' | 'persecuted';

export interface Memory {
  t: number; // tick
  k: MemoryKind;
  v: number; // valence -1..1
  w: number; // weight / intensity, decays
  who?: number; // citizen id involved
  fac?: number; // faction involved
  set?: number; // settlement involved
  txt: string;
}

export type LifeKind = 'born' | 'edu' | 'career' | 'married' | 'child' | 'moved' | 'title' | 'crime' | 'war' | 'faith' | 'found' | 'death' | 'ambition' | 'home' | 'plot' | 'reign' | 'deed';
export interface LifeEvent { t: number; txt: string; k?: LifeKind; }

export type GoalKind = 'survive' | 'wealth' | 'family' | 'mastery' | 'power' | 'found' | 'revenge' | 'faith' | 'explore' | 'content';
export interface Goal { k: GoalKind; target?: number; since: number; progress: number; }

export interface Citizen {
  id: number;
  name: string;
  surname: string;
  sex: 0 | 1; // 0 female, 1 male
  born: number;
  x: number; y: number; tx: number; ty: number;
  home: number; // settlement id, -1 = none (travelling)
  faction: number;
  religion: number; // -1 none
  faith: number; // 0..1
  traits: Traits;
  skills: Skills;
  prof: Profession;
  profSince: number;
  workTile: number; // tile index, -1 none
  health: number; // 0..1
  hunger: number; // 0 fed .. 1 starving
  happy: number; // 0..1
  wealth: number;
  food: number; // personal store
  renown: number;
  spouse: number; // -1
  parents: number[];
  children: number[];
  rel: Map<number, number>; // opinion -100..100 of other citizens (saved as [id, value] pairs in insertion order)
  goal: Goal;
  mem: Memory[];
  hist: LifeEvent[];
  disease: number; // plague id, 0 = healthy
  immune: number[]; // plague ids
  nextThink: number;
  trip?: Trip; // merchant journey
  army?: number; // army id
  migration?: number; // migration id
  title?: string; // e.g. "Ruler of X"
  mort?: number; // cached daily mortality, refreshed when thinking
  expect: number; // material comfort this person has grown used to (hedonic adaptation)
  lux: number; // recent enjoyment of luxuries, decays
  fear: string; // shaped by childhood (see persona.ts)
  likes: string;
  ambition?: { k: string; since: number; done?: number; failed?: number };
  edu: number; // 0 unschooled .. 3 learned
  rank: number; // career rank in the current profession
  mentor?: number;
  estate: number; // 0 shared roof, 1 hut, 2 house, 3 manor
  crimes: number;
  notoriety: number; // 0..100, decays
  jailUntil: number;
  dynasty?: number;
  // transient (derived every tick, never saved)
  _s?: Settlement;
  _dead?: boolean;
  _i?: number; // index in world.citizens
  _rx?: number; _ry?: number; // smoothed position for drawing
}

export interface Trip {
  from: number; to: number; good: Good; qty: number; cost: number; phase: 'out' | 'back';
}

export interface Building { type: BuildingType; built: number; decay?: number; }
export type BuildingType = 'house' | 'granary' | 'workshop' | 'market' | 'temple' | 'library' | 'barracks' | 'walls' | 'aqueduct';

export interface Construction { type: BuildingType; progress: number; need: number; wood: number; stone: number; started?: number; }

export interface Settlement {
  id: number;
  name: string;
  x: number; y: number;
  tile: number;
  founded: number;
  founder: number;
  faction: number;
  leader: number; // governor citizen id
  stock: Record<Good, number>;
  price: Record<Good, number>;
  treasury: number;
  taxRate: number;
  buildings: Building[];
  building?: Construction;
  radius: number;
  happiness: number;
  loyalty: number; // to its faction, 0..1
  unrest: number;
  famine: number; // days of shortage (smoothed)
  religion: number;
  plagues: number[]; // active plague ids
  tradeWith: Record<number, number>; // settlement id -> trade volume (decays)
  desiredSoldiers: number;
  desiredScholars: number;
  desiredPriests: number;
  hist: LifeEvent[];
  peakPop: number;
  abandoned?: number; // tick abandoned
  ruinsUntil?: number;
  // per-season aggregates for UI
  production: Record<Good, number>;
  lastProduction: Record<Good, number>;
  // persisted working state (was hidden in transient fields before save v4)
  taxToday?: number;
  taxAvg?: number;
  avgWealth?: number;
  failedBuild?: BuildingType;
  conqueredAt?: number;
  separatism: number; // 0..1 desire for independence, from measured grievances
  origin?: number; // faction that founded this town
  budget: import('./budget').Budget; // this season's spending shares (sum 1)
  lastSpent: import('./budget').Budget; // coins spent per line last season
  schoolFund: number; // coins paid to teachers, consumed as children advance in schooling
  defensePosts: number; // extra soldier posts funded by the defence line
  lastFestival: number; // tick of the last festival (-1 = never)
  festivalFund: number; // coins earmarked (still in the treasury) for the next festival
  fertileUntil: number; // divine blessing of children (tick), 0 = none
  barrenUntil: number; // divine curse of barrenness (tick), 0 = none
  drought?: boolean;
  noSite?: boolean;
  tradeOpp?: number;
  bestTiles?: { t: number; tiles: Record<string, number> };
  rain?: number;
  rainT?: number;
  ledger?: Record<string, number>; // treasury movements this season (+income / -expense)
  lastLedger?: Record<string, number>;
  // transient
  _res?: Citizen[];
  _pop?: number;
  _adults?: number;
  _tiles?: number[];
  _soldiers?: number;
  _housing?: number;
}

export interface Culture {
  collectivism: number; // vs individualism
  militarism: number;
  tradition: number; // hereditary rule, conservatism
  piety: number;
  openness: number; // trade, migrants, ideas
  // name generator (phonology)
  lang: Language;
}

export interface Language {
  onsets: string[]; vowels: string[]; codas: string[]; endings: string[]; placeSuffix: string[]; syl: [number, number];
}

export type DiploState = 'peace' | 'war' | 'alliance' | 'truce';
export interface Relation {
  opinion: number; // -100..100
  state: DiploState;
  since: number;
  warScore: number; // positive => this faction winning
  casualties: number;
  incidents: number; // decaying count of border incidents
  pact?: boolean; // trade agreement: low tariffs, more caravans
  embargo?: boolean; // this faction forbids trade with the other (Ruler Mode)
}

/** Standing orders a ruler gives the realm. Towns follow them as far as they are loyal. */
export interface Decree {
  budget?: Partial<import('./budget').Budget>; // spending shares every town should follow
  tax?: number; // the tax rate the throne demands of every town (towns comply as far as they are loyal)
  tithe?: number; // share of each town's tax income sent to the capital every season (0..0.5)
  levy?: number; // size of the standing army relative to custom (0.5..2.5)
  scholars?: number; // posts for scholars relative to custom (0..2.5)
  priests?: number; // posts for priests relative to custom (0..2.5)
  orders?: Record<number, BuildingType>; // settlement id -> building the throne ordered next
  heir?: number; // designated heir (monarchies and theocracies)
  lawChanged?: number; // tick the ruler last changed the law of succession or the state faith
  offers?: { from: number; kind: 'peace' | 'alliance'; t: number; ev?: number }[]; // proposals from other realms awaiting an answer
  target?: number; // enemy settlement the armies are ordered to march on
  stance?: 'attack' | 'defend'; // 'defend': no new campaigns, soldiers stay home
  spymaster?: number; // citizen who keeps watch for plots
  intel?: Intel[]; // conspiracies the spymaster has uncovered
  generals?: number[]; // citizens named to command the realm's armies (at most GENERALS_MAX)
  networks?: Network[]; // the spymaster's agents in foreign courts
}

/** Agents the spymaster keeps in a foreign court, and what they last reported. Every figure is what was true on the day noted. */
export interface Network {
  fac: number; since: number;
  armies?: { t: number; list: { id: number; soldiers: number; from: number; target: number; targetFac: number; state: 'march' | 'return' }[] };
  soldiers?: { t: number; n: number };
  treasury?: { t: number; capital: number; total: number };
  opinion?: { t: number; v: number }; // what their court thinks of ours
  ruler?: { t: number; id: number; age: number; health: number; heir?: number };
  plots: Intel[]; // conspiracies against their ruler the agents have found
  warned: number[]; // armies marching on our towns already reported
}

/** What the spymaster knows of one plot: only what was found out, never more than is true. */
export interface Intel {
  plot: number; leader: number; known: number[]; found: number; seen: number;
  strength: number; loyal: number; // the plotters' strength and the loyal soldiers', as last estimated
  aim: 'throne' | 'secede';
}

export interface Faction {
  id: number;
  name: string;
  adjective: string;
  hue: number;
  founded: number;
  ruler: number;
  capital: number;
  culture: Culture;
  techs: string[];
  research: { tech: string | null; progress: number };
  relations: Record<number, Relation>;
  religion: number;
  hist: LifeEvent[];
  dead?: number; // tick destroyed
  goldenAge?: number;
  parent?: number;
  rulerTitle: string;
  succession?: number; // id of the ruler whose death/departure must be resolved
  econ?: { gdp: number[]; state: 'normal' | 'boom' | 'recession'; since: number }; // output per person by season
  law?: SuccessionLaw;
  reignOf?: number; // ruler whose reign is on record (detects every change of ruler)
  reignHow?: string; // how the next ruler came to power, set by whoever installs them
  decree?: Decree; // standing orders from the throne (set by a ruler the player controls)
  blocs?: Bloc[]; // power blocs within the state, measured yearly
  nextElection?: number;
  cultureHist?: number[][]; // [tick, collectivism, militarism, tradition, piety, openness] per decade
  // transient
  _pop?: number;
  _settlements?: Settlement[];
  _mil?: number;
  _techFx?: TechEffects;
}

export interface TechEffects {
  food: number; wood: number; stone: number; ore: number; craft: number; war: number; research: number; trade: number;
  health: number; happiness: number; defense: number; spoil: number; travel: number; fertRegen: number; plague: number; stability: number;
  sailing: number;
}

export interface Tech {
  id: string; name: string; cost: number; req: string[]; era: number; desc: string; fx: Partial<TechEffects>; icon: string;
}

export interface Religion {
  id: number; name: string; founder: number; founded: number; hue: number;
  tenets: { zeal: number; pacifism: number; charity: number; asceticism: number };
  origin: number; // settlement id
  followers?: number; // transient count
  deity: string;
}

export interface Plague {
  id: number; name: string; origin: number; started: number; virulence: number; lethality: number; duration: number;
  infected: number; deaths: number; ended?: number; peak: number;
}

export interface Army {
  id: number; faction: number; from: number; target: number; soldiers: number[];
  x: number; y: number; state: 'march' | 'return'; started: number; enemyFaction: number;
  loot?: number;
  general?: number; // citizen who commands it (named by a player ruler); undefined: no general
}

export interface Migration {
  id: number; leader: number; members: number[]; from: number; faction: number;
  x: number; y: number; tx: number; ty: number; started: number; food: number; reason: string; independent: boolean;
}

export type EventCat = 'birth' | 'death' | 'social' | 'economy' | 'politics' | 'war' | 'disaster' | 'discovery' | 'religion' | 'settlement' | 'divine';

export interface WorldEvent {
  id: number; t: number; cat: EventCat; imp: number; // importance 1..5
  txt: string; x?: number; y?: number;
  cit?: number; set?: number; fac?: number;
  causes?: number[]; // ids of earlier events that led to this one (recorded, never invented)
}

export interface StatPoint {
  t: number; pop: number; births: number; deaths: number; food: number; wealth: number; happy: number;
  techs: number; trade: number; settlements: number; factions: number; wars: number; soldiers: number;
  facPop: Record<number, number>; relPop: Record<number, number>; temp: number; avgAge: number;
}

export interface ArchivedCitizen {
  id: number; name: string; surname: string; born: number; died: number; cause: string; faction: number;
  title?: string; renown: number; hist?: LifeEvent[]; parents?: number[]; children?: number[]; spouse?: number; sex: 0 | 1;
  dynasty?: number; prof?: string; home?: number; ambition?: { k: string; done?: number; failed?: number }; traits?: Traits; crimes?: number;
  epithet?: string;
}

export interface Climate { temp: number; rain: number; tempDrift: number; volcanic: number; }

export interface WorldSettings {
  name: string; seed: number; width: number; height: number; tribes: number; seaLevel: number;
  disasterRate: number; plagueRate: number; fertility: number;
  // starting conditions (optional: absent means the classic defaults, so older saves and seeds are unchanged)
  aggression?: number; // 0 peaceful … 1 normal … 2 hostile: how readily rulers choose war
  climate?: number; // -1 ice age … 0 temperate … +1 hothouse
  startEra?: number; // 0 Stone, 1 Bronze, 2 Iron: peoples begin knowing every earlier technology
  startPop?: number; // size of the first peoples (×)
}

/** How readily rulers choose war in this world (1 = classic). */
export const warlike = (s: WorldSettings) => s.aggression ?? 1;

/** Saved state of subsystems added after save format v3. */
export interface WarBattle { t: number; set: number; setName: string; att: number; winner: number; lossA: number; lossD: number }
export interface WarRecord {
  id: number; name: string; a: number; b: number; aName: string; bName: string; aAdj: string; bAdj: string;
  start: number; end?: number; reason: string; declared: number; causes: number[];
  battles: WarBattle[]; conquests: { t: number; set: number; setName: string; by: number }[];
  dead: [number, number]; winner?: number; tribute?: number; ending?: string; peace?: number; kind: 'war' | 'civil' | 'claim' | 'independence' | 'ally';
}
export type SuccessionLaw = 'strongest' | 'primogeniture' | 'elective' | 'election' | 'clergy';
export type BlocKind = 'nobility' | 'clergy' | 'military' | 'merchants' | 'commoners';
export interface Bloc { k: BlocKind; n: number; power: number; mood: number; grievance?: string }
export interface Plot { id: number; faction: number; leader: number; members: number[]; since: number; aim: 'throne' | 'secede'; bloc: BlocKind; backers?: { fac: number; coins: number; t: number }[] }
export interface Claim { claimant: number; on: number; since: number; pressed?: number }
export interface Dynasty { id: number; name: string; founder: number; founded: number; faction: number; prestige: number; reigns: { ruler: number; faction: number; from: number; to?: number; how: string }[]; }
export interface WorldExt {
  bookmarks: number[]; // citizen ids the player follows
  crimeLog: { t: number; who: number; crime: string; sentence: string; set: number }[];
  dynasties: Dynasty[];
  plots: Plot[];
  claims: Claim[];
  wars: WarRecord[];
  /** Causal memory: latest notable event per key (e.g. "set:12:famine") as [eventId, tick]. */
  causeIdx: Record<string, [number, number]>;
  /** Events cited as causes that would otherwise fall out of the bounded logs. */
  pinned: WorldEvent[];
  /** The life the player lives in Mortal Mode (absent when nobody is possessed). */
  player?: PlayerLife;
  /** The game mode the world was last played in (UI state that travels with the save). */
  mode?: GameMode;
}

export type GameMode = 'god' | 'observer' | 'mortal' | 'ruler' | 'director';

export interface PlayerLife {
  cit: number; // the citizen lived, -1 after death until another life is chosen
  since: number; // tick this life was taken up
  autoWork: boolean; // let the person choose their own work (as before possession)
  studyUntil: number; // tick until which the person studies instead of working
  candidate: number; // faction id the person stands for election in, -1 none
  lastTalk: Record<string, number>; // citizen id -> tick of the last visit (one a day each)
  lastCampaign: number;
  deeds: { t: number; txt: string; cit: number }[]; // what the player chose and what came of it
  lives: { id: number; name: string; from: number; to?: number; cause?: string }[]; // every life lived, in order
  ended?: { id: number; t: number; cause: string; heirs: number[] }; // the last life, if it ended
  cool?: Record<string, number>; // tick each kind of decree was last issued (envoys, spies, appointments, laws)
  realm?: number; // faction the player governs (or last governed) in Ruler Mode
  fell?: { t: number; realm: number; how: string; ev?: number }; // how the player last lost power
}
export function defaultExt(): WorldExt {
  return { bookmarks: [], crimeLog: [], dynasties: [], plots: [], claims: [], wars: [], causeIdx: {}, pinned: [] };
}
