import { RNG } from '../core/rng';
import { Noise2D } from '../core/noise';
import { cap, clamp, dist } from '../core/util';
import {
  type ArchivedCitizen, type Army, type Citizen, type Climate, type EventCat, type Faction, type LifeEvent, type Memory,
  type Migration, type Plague, type Religion, type Settlement, type StatPoint, type TechEffects, type WorldEvent,
  type WorldSettings, type Good, type Profession, type WorldExt, type LifeKind, defaultExt, DAYS_PER_YEAR, DAYS_PER_SEASON, GOODS, BASE_PRICE, SEASONS,
} from './types';
import { Tiles, generateTerrain } from './worldgen';
import { familyName, makeLanguage, peopleName, personName, placeName, driftLanguage } from './names';
import { computeFx, TECHS } from './tech';
import { updateCitizen } from './citizens';
import { comingOfAge } from './persona';
import { epithetOf } from './history';
import { settlementDaily, recomputeTerritory, settlementGovern, buildingMask } from './economy';
import { politicsTick, ensureRelation } from './politics';
import { societyTick } from './society';
import { environmentTick } from './environment';
import { recordStats } from './stats';
import { economyTick, book, closeLedger } from './finance';
import { emptyBudget } from './budget';
import { awakenWorld, mindTick } from './mind/tick';

export interface VisualFx { kind: 'meteor' | 'battle' | 'found' | 'plague' | 'bless' | 'fire' | 'quake' | 'flood' | 'revolt' | 'birth' | 'drought' | 'rain'; x: number; y: number; t: number; r?: number; }

export const SIM_VERSION = 5;

export class World {
  settings: WorldSettings;
  T: Tiles;
  rng: RNG;
  noise: Noise2D;
  tick = 0;
  nextId = 1;
  citizens: Citizen[] = [];
  cById = new Map<number, Citizen>();
  settlements: Settlement[] = [];
  sById = new Map<number, Settlement>();
  ruins: Settlement[] = [];
  factions: Faction[] = [];
  fById = new Map<number, Faction>();
  religions: Religion[] = [];
  plagues: Plague[] = [];
  armies: Army[] = [];
  migrations: Migration[] = [];
  events: WorldEvent[] = [];
  chronicle: WorldEvent[] = [];
  stats: StatPoint[] = [];
  archive = new Map<number, ArchivedCitizen>();
  climate: Climate = { temp: 0, rain: 0, tempDrift: 0, volcanic: 0 };
  counters = { births: 0, deaths: 0, trade: 0 };
  totals = { births: 0, deaths: 0, battles: 0, wars: 0, settlementsFounded: 0, techs: 0 };
  /** State of newer subsystems (saved as one block so the save layout stays stable). */
  ext: WorldExt = defaultExt();
  /** Save-format version this world was loaded from (undefined for new worlds). */
  loadedFrom?: number;
  // transient
  /** Infected citizens per plague id at the start of the tick. */
  _infected = new Map<number, number>();
  fx: VisualFx[] = [];
  dirtyTiles = new Set<number>();
  workers = new Uint16Array(0);
  deathCauses: Record<string, number> = {};
  borders = new Map<string, number>();
  territoryDirty = true;
  terrainVersion = 0;
  territoryVersion = 0;
  onEvent?: (e: WorldEvent) => void;

  constructor(settings: WorldSettings, T?: Tiles) {
    this.settings = settings;
    this.rng = new RNG(settings.seed);
    this.noise = new Noise2D(settings.seed + 77);
    this.T = T ?? generateTerrain(settings);
  }

  // ─── time ────────────────────────────────────────────────────────────────
  get year() { return Math.floor(this.tick / DAYS_PER_YEAR) + 1; }
  get seasonIdx() { return Math.floor((this.tick % DAYS_PER_YEAR) / DAYS_PER_SEASON); }
  get season() { return SEASONS[this.seasonIdx]; }
  dateStr(t = this.tick) {
    const y = Math.floor(t / DAYS_PER_YEAR) + 1;
    const s = SEASONS[Math.floor((t % DAYS_PER_YEAR) / DAYS_PER_SEASON)];
    return `${s}, Year ${y}`;
  }
  ageOf(c: { born: number }) { return (this.tick - c.born) / DAYS_PER_YEAR; }

  id() { return this.nextId++; }

  // ─── logging ─────────────────────────────────────────────────────────────
  log(cat: EventCat, imp: number, txt: string, refs: { cit?: number; set?: number; fac?: number; x?: number; y?: number; causes?: number[] } = {}) {
    if (refs.causes && !refs.causes.length) refs = { ...refs, causes: undefined };
    const e: WorldEvent = { id: this.id(), t: this.tick, cat, imp, txt, ...refs };
    if (e.causes) for (const id of e.causes) this.pin(id);
    if (e.x === undefined) {
      const s = refs.set !== undefined ? this.sById.get(refs.set) : undefined;
      const c = refs.cit !== undefined ? this.cById.get(refs.cit) : undefined;
      if (s) { e.x = s.x; e.y = s.y; } else if (c) { e.x = c.x; e.y = c.y; }
    }
    this.events.push(e);
    if (this.events.length > 4000) this.events.splice(0, 500);
    if (imp >= 3) {
      this.chronicle.push(e);
      if (this.chronicle.length > 6000) this.chronicle.splice(0, 500);
    }
    this.onEvent?.(e);
    return e;
  }

  // ─── causal memory ───────────────────────────────────────────────────────
  /** Remember `e` as the latest event of kind `key` (e.g. "set:12:famine"). */
  note(key: string, e: WorldEvent | number | undefined) {
    if (e === undefined) return;
    this.ext.causeIdx[key] = [typeof e === 'number' ? e : e.id, this.tick];
  }
  /** The latest event noted under `key`, if it happened within `maxAge` days. */
  recall(key: string, maxAge = Infinity): number | undefined {
    const r = this.ext.causeIdx[key];
    return r && this.tick - r[1] <= maxAge ? r[0] : undefined;
  }
  /** Collect the recalled causes among several keys. */
  causesOf(keys: string[], maxAge: number): number[] {
    const out: number[] = [];
    for (const k of keys) { const id = this.recall(k, maxAge); if (id !== undefined && !out.includes(id)) out.push(id); }
    return out;
  }
  /** Find an event by id in the logs (chronicle, recent events or pinned causes). */
  eventById(id: number): WorldEvent | undefined {
    return this.findIn(this.chronicle, id) ?? this.findIn(this.events, id) ?? this.ext.pinned.find((e) => e.id === id);
  }
  private findIn(list: WorldEvent[], id: number): WorldEvent | undefined {
    // logs are in id order: binary search
    let lo = 0, hi = list.length - 1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1, v = list[m].id;
      if (v === id) return list[m];
      if (v < id) lo = m + 1; else hi = m - 1;
    }
    return undefined;
  }
  /** Keep a cited event even if it is minor and would be trimmed from the logs. */
  pin(id: number) {
    if (this.findIn(this.chronicle, id) || this.ext.pinned.some((e) => e.id === id)) return;
    const e = this.findIn(this.events, id);
    if (!e) return;
    this.ext.pinned.push(e);
    if (this.ext.pinned.length > 4000) this.ext.pinned.splice(0, 500);
  }

  addFx(kind: VisualFx['kind'], x: number, y: number, r?: number) {
    this.fx.push({ kind, x, y, t: performance.now(), r });
    if (this.fx.length > 200) this.fx.shift();
  }

  hist(target: { hist: LifeEvent[] }, txt: string, k?: LifeKind) {
    target.hist.push(k ? { t: this.tick, txt, k } : { t: this.tick, txt });
    if (target.hist.length > 48) {
      // forget an ordinary line before a structured life event
      // ordinary lines go first, then the least defining structured ones; birth is kept
      let i = target.hist.findIndex((h) => !h.k);
      if (i < 0) i = target.hist.findIndex((h) => h.k === 'war' || h.k === 'child' || h.k === 'career' || h.k === 'moved');
      if (i < 0) i = target.hist.findIndex((h) => h.k !== 'born');
      target.hist.splice(i, 1);
    }
  }

  remember(c: Citizen, m: Omit<Memory, 't'>) {
    // Similar recent memories reinforce instead of duplicating.
    const same = c.mem.find((x) => x.k === m.k && x.who === m.who && x.fac === m.fac && this.tick - x.t < DAYS_PER_YEAR);
    if (same) {
      same.w = Math.min(1.5, same.w + m.w * 0.5);
      same.t = this.tick;
      return;
    }
    c.mem.push({ ...m, t: this.tick });
    if (c.mem.length > 24) {
      // forget the faintest memory
      let mi = 0;
      for (let i = 1; i < c.mem.length; i++) if (c.mem[i].w < c.mem[mi].w) mi = i;
      c.mem.splice(mi, 1);
    }
  }

  fxOf(factionId: number): TechEffects {
    const f = this.fById.get(factionId);
    if (!f) return computeFx([]);
    if (!f._techFx) f._techFx = computeFx(f.techs);
    return f._techFx;
  }

  // ─── creation ────────────────────────────────────────────────────────────
  createFaction(name: string, adjective: string, hue: number, lang = makeLanguage(this.rng), parent?: Faction): Faction {
    const r = this.rng;
    const base = parent?.culture;
    const drift = (v: number | undefined) => clamp(v === undefined ? r.trait(0.5, 0.22) : v + r.gauss() * 0.12, 0.02, 0.98);
    const f: Faction = {
      id: this.id(), name, adjective, hue, founded: this.tick, ruler: -1, capital: -1,
      culture: {
        collectivism: drift(base?.collectivism), militarism: drift(base?.militarism), tradition: drift(base?.tradition),
        piety: drift(base?.piety), openness: drift(base?.openness), lang,
      },
      techs: parent ? parent.techs.slice() : [], research: { tech: null, progress: 0 }, relations: {}, religion: parent?.religion ?? -1,
      hist: [], parent: parent?.id, rulerTitle: 'Chief',
    };
    f._pop = 0;
    f._settlements = [];
    this.factions.push(f);
    this.fById.set(f.id, f);
    for (const o of this.factions) if (o !== f && !o.dead) { ensureRelation(this, f, o); ensureRelation(this, o, f); }
    return f;
  }

  foundSettlement(x: number, y: number, faction: Faction, founder: Citizen | null, name?: string): Settlement {
    const T = this.T;
    const tx = Math.round(x), ty = Math.round(y);
    const s: Settlement = Object.assign(blankSettlement(), {
      id: this.id(), name: name ?? placeName(this.rng, faction.culture.lang), x: tx + 0.5, y: ty + 0.5, tile: T.idx(tx, ty),
      founded: this.tick, founder: founder?.id ?? -1, faction: faction.id, leader: founder?.id ?? -1, origin: faction.id,
      stock: { food: 60, wood: 20, stone: 5, ore: 0, tools: 2, luxury: 0 },
      price: { ...BASE_PRICE }, treasury: 30, taxRate: 0.12, buildings: [], radius: 3, happiness: 0.6, loyalty: 0.85, unrest: 0,
      famine: 0, religion: -1, plagues: [], tradeWith: {}, desiredSoldiers: 1, desiredScholars: 0, desiredPriests: 0, hist: [],
      peakPop: 0, production: zeroGoods(), lastProduction: zeroGoods(),
    });
    this.settlements.push(s);
    this.sById.set(s.id, s);
    if (faction.capital < 0 || !this.sById.has(faction.capital)) faction.capital = s.id;
    T.cult[s.tile] = 1;
    this.territoryDirty = true;
    this.totals.settlementsFounded++;
    this.hist(s, founder ? `Founded by ${founder.name} ${founder.surname}` : 'Founded');
    this.addFx('found', s.x, s.y);
    return s;
  }

  createCitizen(o: {
    x: number; y: number; faction: Faction; home: number; sex?: 0 | 1; born?: number; parents?: Citizen[]; surname?: string; religion?: number;
  }): Citizen {
    const r = this.rng;
    const sex = o.sex ?? (r.chance(0.5) ? 1 : 0);
    const [p1, p2] = o.parents ?? [];
    // Traits are inherited with mutation; culture nudges the mean.
    const inh = (k: keyof Citizen['traits'], cultureMean?: number) => {
      const m = p1 && p2 ? (p1.traits[k] + p2.traits[k]) / 2 : cultureMean ?? 0.5;
      return clamp(m + r.gauss() * (p1 ? 0.13 : 0.18), 0, 1);
    };
    const cu = o.faction.culture;
    const c: Citizen = Object.assign(blankCitizen(), {
      id: this.id(),
      name: personName(r, cu.lang, sex),
      surname: o.surname ?? familyName(r, cu.lang),
      sex, born: o.born ?? this.tick,
      x: o.x, y: o.y, tx: o.x, ty: o.y, home: o.home, faction: o.faction.id,
      religion: o.religion ?? -1, faith: o.religion !== undefined && o.religion >= 0 ? 0.5 : 0,
      traits: {
        str: inh('str'), int: inh('int'), cha: inh('cha'), amb: inh('amb'), soc: inh('soc'),
        agg: inh('agg', 0.35 + cu.militarism * 0.3), kind: inh('kind', 0.6 - cu.militarism * 0.15 + cu.collectivism * 0.1),
        pie: inh('pie', 0.3 + cu.piety * 0.4), cur: inh('cur', 0.35 + cu.openness * 0.3),
      },
      skills: { farm: 5, craft: 5, war: 5, lore: 2, trade: 3, lead: 2 },
      prof: 'child', profSince: this.tick, workTile: -1,
      health: 1, hunger: 0, happy: 0.6, wealth: 0, food: 4, renown: 0,
      spouse: -1, parents: o.parents ? o.parents.map((p) => p.id) : [], children: [], rel: new Map(),
      goal: { k: 'content', since: this.tick, progress: 0 }, mem: [], hist: [], disease: 0, immune: [],
      nextThink: this.tick + r.int(1, 30),
    });
    if (p1) { c.rel.set(p1.id, 60); p1.rel.set(c.id, 70); p1.children.push(c.id); }
    if (p2) { c.rel.set(p2.id, 60); p2.rel.set(c.id, 70); p2.children.push(c.id); }
    c._i = this.citizens.length;
    this.citizens.push(c);
    this.cById.set(c.id, c);
    return c;
  }

  /** Spawn an adult founder population (initial tribes, divine spawns). */
  spawnAdult(x: number, y: number, faction: Faction, home: number, surname?: string): Citizen {
    const r = this.rng;
    const age = r.range(15, 45);
    const c = this.createCitizen({ x, y, faction, home, born: this.tick - Math.round(age * DAYS_PER_YEAR), surname });
    c.prof = 'idle';
    c.wealth = r.range(5, 20);
    c.food = 10;
    c.skills.farm = r.range(5, 30); c.skills.craft = r.range(2, 20); c.skills.war = r.range(2, 25);
    c.skills.lore = r.range(0, 10); c.skills.trade = r.range(0, 12); c.skills.lead = r.range(0, 15);
    c.religion = faction.religion;
    c.estate = r.chance(0.6) ? 1 : 0;
    this.hist(c, `Came of age among the ${faction.adjective} people`);
    comingOfAge(this, c, this.sById.get(home));
    return c;
  }

  archiveCitizen(c: Citizen, cause: string) {
    const notable = c.renown > 25 || !!c.title;
    const a: ArchivedCitizen = {
      id: c.id, name: c.name, surname: c.surname, born: c.born, died: this.tick, cause, faction: c.faction, title: c.title,
      renown: c.renown, sex: c.sex, parents: c.parents, children: c.children, spouse: c.spouse,
      hist: notable ? c.hist.slice() : c.hist.filter((h) => h.k).slice(-12),
      dynasty: c.dynasty, prof: c.prof, home: c.home, ambition: c.ambition, traits: notable ? c.traits : undefined, crimes: c.crimes || undefined,
    };
    if (notable) a.epithet = epithetOf(a);
    this.archive.set(c.id, a);
    if (this.archive.size > 20000) {
      // forget the least remembered: oldest non-notable dead
      let removed = 0;
      for (const [id, x] of this.archive) {
        if (x.renown < 20 && !x.title) { this.archive.delete(id); if (++removed > 1500) break; }
      }
    }
  }

  /** The realm the player governs: only in Ruler Mode, and only while their person holds the throne. */
  playerRealm(): Faction | undefined {
    const P = this.ext.player;
    if (!P || P.cit < 0 || this.ext.mode !== 'ruler') return undefined;
    const c = this.cById.get(P.cit);
    const f = c ? this.fById.get(c.faction) : undefined;
    return f && !f.dead && f.ruler === c!.id ? f : undefined;
  }

  kill(c: Citizen, cause: string, opts: { killer?: Citizen; byFaction?: number; quiet?: boolean } = {}) {
    if (!this.cById.has(c.id)) return;
    const age = this.ageOf(c);
    this.hist(c, `Died: ${cause} (age ${Math.floor(age)})`, 'death');
    const P = this.ext.player;
    if (P && P.cit === c.id) {
      // the player's life ends: remember who could carry it on (children, grandchildren, spouse, siblings)
      const kids = c.children.map((id) => this.cById.get(id)).filter((k): k is Citizen => !!k);
      const grand = kids.flatMap((k) => k.children).filter((id) => this.cById.has(id));
      const sibs = this.citizens.filter((o) => o !== c && o.parents.some((p) => c.parents.includes(p))).map((o) => o.id);
      const heirs = [...kids.map((k) => k.id), ...grand, ...(this.cById.has(c.spouse) ? [c.spouse] : []), ...sibs].filter((id, i, a) => a.indexOf(id) === i);
      P.ended = { id: c.id, t: this.tick, cause, heirs };
      const life = P.lives[P.lives.length - 1];
      if (life && life.id === c.id) { life.to = this.tick; life.cause = cause; }
      P.cit = -1;
      P.candidate = -1;
      P.studyUntil = 0;
    }
    this.archiveCitizen(c, cause);
    this.cById.delete(c.id);
    c._dead = true;
    if (c.workTile >= 0 && this.workers[c.workTile] > 0) this.workers[c.workTile]--;
    c.workTile = -1;
    this.removeFromList(c);
    this.counters.deaths++;
    const ck = cause.startsWith('slain') ? 'slain' : cause.startsWith('fell in battle') ? 'battle' : /Pox|Fever|Cough|Blight|Plague|Flux|Sweat|Rot/.test(cause) ? 'plague' : cause;
    this.deathCauses[ck] = (this.deathCauses[ck] ?? 0) + 1;
    this.totals.deaths++;
    // Inheritance: wealth to spouse or children in the same settlement.
    const heirs = [c.spouse, ...c.children].map((id) => this.cById.get(id)).filter((x): x is Citizen => !!x);
    if (heirs.length) {
      const share = (c.wealth + c.food * 0.5) / heirs.length;
      for (const h of heirs) h.wealth += share;
      // the family home passes to the spouse, else the eldest child living there
      const homeHeir = heirs.filter((h) => h.home === c.home).sort((a, b) => (a.id === c.spouse ? -1 : b.id === c.spouse ? 1 : a.born - b.born))[0];
      if (homeHeir && c.estate > homeHeir.estate) { homeHeir.estate = c.estate; if (c.estate >= 2) this.hist(homeHeir, `Inherited the family ${c.estate === 3 ? 'manor' : 'house'}`, 'home'); }
    } else {
      const s = this.sById.get(c.home);
      if (s) { s.treasury += c.wealth; book(s, 'gift', c.wealth); } // heirless estates go to the town
    }
    // Grief and grudges.
    const kin = [c.spouse, ...c.children, ...c.parents];
    for (const id of kin) {
      const k = this.cById.get(id);
      if (!k) continue;
      this.remember(k, {
        k: 'lost_kin', v: -0.8, w: 1, who: opts.killer?.id ?? c.id, fac: opts.byFaction,
        txt: opts.killer ? `${c.name} was killed by ${opts.killer.name} ${opts.killer.surname}` : `Mourned ${c.name} (${cause})`,
      });
      k.happy = Math.max(0, k.happy - 0.25);
      if (opts.killer && k.traits.agg > 0.4 && this.ageOf(k) > 14 && k.goal.k !== 'revenge') {
        k.goal = { k: 'revenge', target: opts.killer.id, since: this.tick, progress: 0 };
        this.hist(k, `Swore vengeance on ${opts.killer.name} ${opts.killer.surname}`);
      }
    }
    const sp = this.cById.get(c.spouse);
    if (sp) { sp.spouse = -1; this.hist(sp, `Widowed when ${c.name} died`, 'married'); }
    // Remove from armies & migrations.
    if (c.army !== undefined) {
      const a = this.armies.find((x) => x.id === c.army);
      if (a) a.soldiers = a.soldiers.filter((id) => id !== c.id);
    }
    if (c.migration !== undefined) {
      const m = this.migrations.find((x) => x.id === c.migration);
      if (m) {
        m.members = m.members.filter((id) => id !== c.id);
        if (m.leader === c.id) m.leader = m.members[0] ?? -1;
      }
    }
    const imp = c.title ? 4 : c.renown > 40 ? 3 : c.renown > 15 ? 2 : 1;
    if (!opts.quiet || imp >= 3) {
      this.log('death', imp, `${c.title ? c.title + ' ' : ''}${c.name} ${c.surname} died at ${Math.floor(age)}: ${cause}.`, { cit: c.id, set: c.home, fac: c.faction, x: c.x, y: c.y });
    }
    // Political vacancies are resolved by politics tick.
    for (const s of this.settlements) if (s.leader === c.id) s.leader = -1;
    for (const f of this.factions) if (f.ruler === c.id) { f.ruler = -1; f.succession = c.id; }
  }

  /** O(1) swap-removal from the citizen list (index kept in c._i). */
  removeFromList(c: Citizen) {
    const L = this.citizens;
    let idx = c._i !== undefined && L[c._i] === c ? c._i : L.indexOf(c);
    if (idx < 0) return;
    const last = L[L.length - 1];
    L[idx] = last;
    last._i = idx;
    L.pop();
    c._i = undefined;
  }

  marry(a: Citizen, b: Citizen) {
    a.spouse = b.id; b.spouse = a.id;
    a.rel.set(b.id, Math.max(a.rel.get(b.id) ?? 0, 70));
    b.rel.set(a.id, Math.max(b.rel.get(a.id) ?? 0, 70));
    // Wife usually takes husband's family name, unless culture/charisma says otherwise.
    const [w, h] = a.sex === 0 ? [a, b] : [b, a];
    if (this.rng.chance(0.75)) w.surname = h.surname; else h.surname = w.surname;
    this.remember(a, { k: 'married', v: 0.8, w: 1, who: b.id, txt: `Married ${b.name}` });
    this.remember(b, { k: 'married', v: 0.8, w: 1, who: a.id, txt: `Married ${a.name}` });
    this.hist(a, `Married ${b.name} ${b.surname}`, 'married');
    this.hist(b, `Married ${a.name} ${a.surname}`, 'married');
    if (b.home !== a.home && a.home >= 0) b.home = a.home;
    const imp = a.title || b.title ? 3 : 1;
    this.log('social', imp, `${a.name} and ${b.name} ${h.surname} were wed.`, { cit: a.id, set: a.home });
  }

  // ─── queries ─────────────────────────────────────────────────────────────
  nearestSettlement(x: number, y: number, filter?: (s: Settlement) => boolean): Settlement | undefined {
    let best: Settlement | undefined, bd = Infinity;
    for (const s of this.settlements) {
      if (filter && !filter(s)) continue;
      const d = (s.x - x) ** 2 + (s.y - y) ** 2;
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  /** Can citizens of this faction travel from a to b (same landmass, or sailing)? */
  reachable(fac: number, ax: number, ay: number, bx: number, by: number): boolean {
    const T = this.T;
    const ia = T.idx(clamp(Math.floor(ax), 0, T.W - 1), clamp(Math.floor(ay), 0, T.H - 1));
    const ib = T.idx(clamp(Math.floor(bx), 0, T.W - 1), clamp(Math.floor(by), 0, T.H - 1));
    if (T.landmass[ia] === T.landmass[ib] && T.landmass[ia] >= 0) return true;
    return this.fxOf(fac).sailing > 0;
  }

  rainAt(x: number, y: number): number {
    const yr = this.tick / DAYS_PER_YEAR;
    const n = this.noise.fbm(x * 0.035 + yr * 0.31, y * 0.035 - yr * 0.17, 3);
    return clamp(1 + n * 0.9 + this.climate.rain, 0.25, 1.5);
  }

  pop() { return this.citizens.length; }

  // ─── main loop ───────────────────────────────────────────────────────────
  /** Rebuild per-tick caches (residents, populations). Cheap: O(citizens). */
  indexTransient() {
    for (const s of this.settlements) {
      if (s._res) s._res.length = 0; else s._res = [];
      s._pop = 0; s._adults = 0; s._soldiers = 0; s._inf = 0; s._counts = emptyCounts(); s._countsT = this.tick; s._bm = buildingMask(s);
    }
    this._infected.clear();
    for (const f of this.factions) {
      f._pop = 0;
      if (f._settlements) f._settlements.length = 0; else f._settlements = [];
      f._atWar = false;
      for (const k in f.relations) if (f.relations[k].state === 'war') { f._atWar = true; break; }
    }
    for (const s of this.settlements) this.fById.get(s.faction)?._settlements!.push(s);
    for (const c of this.citizens) {
      const s = c.home >= 0 ? this.sById.get(c.home) : undefined;
      c._s = s;
      if (s) {
        s._res!.push(c); s._pop!++;
        s._counts![c.prof]++;
        if (c.prof !== 'child') s._adults!++;
        if (c.prof === 'soldier' && c.army === undefined) s._soldiers!++;
        if (c.disease) s._inf!++;
      }
      if (c.disease) this._infected.set(c.disease, (this._infected.get(c.disease) ?? 0) + 1);
      const f = this.fById.get(c.faction);
      if (f) f._pop!++;
    }
  }

  /** Advance one whole day. */
  step() {
    if (this._cursor) { this.finishTick(); return; }
    this.beginTick();
    this.citizenBatch(Infinity);
    this.endTick();
  }

  /** A day in progress: the citizens snapshot and how far through it we are. */
  private _cursor: { list: Citizen[]; i: number } | null = null;
  get midTick() { return this._cursor !== null; }

  /**
   * Run up to `maxTicks` days within roughly `budgetMs` of wall time. A day may be
   * split across calls (citizens are processed in batches), so a huge world never
   * freezes the interface; results are identical to calling step().
   * Returns the number of days completed.
   */
  advance(maxTicks: number, budgetMs: number, batch = 512): number {
    const t0 = performance.now();
    let done = 0;
    // a day's first and last steps (indexes and territory; towns, society, politics) are its costliest: when one would
    // overrun the frame's budget by half again, it waits for the next frame, where it comes first. The same steps run in the same
    // order either way; only the frame they land in changes.
    // (the first step of a call always runs, so every call makes progress)
    let worked = false;
    const room = (expect: number) => { const spent = performance.now() - t0; return !worked || spent < budgetMs * 0.25 || spent + expect <= budgetMs * 1.5; };
    while (performance.now() - t0 < budgetMs) {
      if (!this._cursor) {
        if (done >= maxTicks || !room(this.beginMs)) break;
        const b0 = performance.now();
        this.beginTick(); worked = true;
        this.beginMs = this.beginMs * 0.8 + (performance.now() - b0) * 0.2;
      }
      const dayDone = this.citizenBatch(batch);
      if (dayDone) {
        if (!room(this.endMs)) break;
        const e0 = performance.now();
        this.endTick();
        this.endMs = this.endMs * 0.8 + (performance.now() - e0) * 0.2;
        done++;
      }
      worked = true;
    }
    return done;
  }
  /** How long a day's first and last steps have been taking, smoothed (for `advance`; not part of the world). */
  private beginMs = 0;
  private endMs = 0;

  /** Complete a day that advance() left half-done (before saving, for instance). */
  finishTick() {
    if (!this._cursor) return;
    this.citizenBatch(Infinity);
    this.endTick();
  }

  private beginTick() {
    this.tick++;
    const t = this.tick;
    this.indexTransient();
    if (t % DAYS_PER_SEASON === 0) for (const s of this.settlements) closeLedger(s); // new season, new books
    if (this.territoryDirty || t % DAYS_PER_SEASON === 0) recomputeTerritory(this);
    environmentTick(this);
    // citizens iterate over a snapshot: deaths and births mutate the live array
    this._cursor = { list: this.citizens.slice(), i: 0 };
  }

  /** Update up to n citizens of the current day. Returns true when all are done. */
  private citizenBatch(n: number): boolean {
    const cur = this._cursor!;
    const end = Math.min(cur.list.length, cur.i + n);
    for (let i = cur.i; i < end; i++) { const c = cur.list[i]; if (!c._dead) updateCitizen(this, c); }
    cur.i = end;
    return end >= cur.list.length;
  }

  private endTick() {
    this._cursor = null;
    const t = this.tick;
    // settlements
    for (const s of this.settlements.slice()) {
      settlementDaily(this, s);
      if ((t + s.id) % DAYS_PER_SEASON === 0) settlementGovern(this, s);
    }
    // 5. society (religion, plague, migrations) and politics
    societyTick(this);
    politicsTick(this);

    // 6. stats and economic accounting
    if (t % DAYS_PER_SEASON === 0) { recordStats(this); economyTick(this); }

    // 7. the minds of one community, where they have been woken (no cost and no effect elsewhere)
    if (this.ext.mind) mindTick(this);
  }
}

/**
 * Every citizen object is created from this template, so all of them share one
 * hidden class (V8 keeps property access monomorphic and fast). Loaded saves
 * are normalised through it too, because JSON drops undefined optional fields.
 */
export function blankCitizen(): Citizen {
  return {
    id: 0, name: '', surname: '', sex: 0, born: 0, x: 0, y: 0, tx: 0, ty: 0, home: -1, faction: -1, religion: -1, faith: 0,
    traits: { str: 0.5, int: 0.5, cha: 0.5, amb: 0.5, soc: 0.5, agg: 0.5, kind: 0.5, pie: 0.5, cur: 0.5 },
    skills: { farm: 0, craft: 0, war: 0, lore: 0, trade: 0, lead: 0 },
    prof: 'child', profSince: 0, workTile: -1, health: 1, hunger: 0, happy: 0.6, wealth: 0, food: 0, renown: 0,
    spouse: -1, parents: [], children: [], rel: new Map(), goal: { k: 'content', since: 0, progress: 0 }, mem: [], hist: [],
    disease: 0, immune: [], nextThink: 0,
    trip: undefined, army: undefined, migration: undefined, title: undefined, mort: undefined, expect: 0.5, lux: 0,
    fear: '', likes: '', ambition: undefined, edu: 0, rank: 0, mentor: undefined, estate: 0, crimes: 0, notoriety: 0, jailUntil: 0, dynasty: undefined,
    _s: undefined, _dead: false, _i: 0, _rx: undefined, _ry: undefined,
  };
}

/** Fixed-shape settlement template (see blankCitizen). */
export function blankSettlement(): Settlement {
  return {
    id: 0, name: '', x: 0, y: 0, tile: 0, founded: 0, founder: -1, faction: -1, leader: -1,
    stock: zeroGoods(), price: { ...BASE_PRICE }, treasury: 0, taxRate: 0.1, buildings: [], building: undefined, radius: 3,
    happiness: 0.6, loyalty: 0.8, unrest: 0, famine: 0, religion: -1, plagues: [], tradeWith: {}, desiredSoldiers: 0, desiredScholars: 0,
    desiredPriests: 0, hist: [], peakPop: 0, abandoned: undefined, ruinsUntil: undefined, production: zeroGoods(), lastProduction: zeroGoods(),
    taxToday: 0, taxAvg: 0, avgWealth: 10, failedBuild: undefined, conqueredAt: undefined, separatism: 0, origin: undefined, fertileUntil: 0, barrenUntil: 0, budget: emptyBudget(), lastSpent: emptyBudget(), schoolFund: 0, defensePosts: 0, lastFestival: -1, festivalFund: 0, drought: false, noSite: false, tradeOpp: 0,
    bestTiles: undefined, rain: undefined, rainT: undefined, ledger: {}, lastLedger: {},
    _res: undefined, _pop: 0, _adults: 0, _tiles: undefined, _soldiers: 0, _housing: 0, _counts: undefined, _countsT: -1, _bm: undefined, _tileD: undefined,
  };
}

export function emptyCounts(): Record<Profession, number> {
  return { child: 0, elder: 0, farmer: 0, fisher: 0, hunter: 0, woodcutter: 0, miner: 0, craftsman: 0, merchant: 0, scholar: 0, soldier: 0, priest: 0, idle: 0 };
}

export function zeroGoods(): Record<Good, number> {
  return { food: 0, wood: 0, stone: 0, ore: 0, tools: 0, luxury: 0 };
}

export const PROF_LABEL: Record<Profession, string> = {
  child: 'Child', elder: 'Elder', farmer: 'Farmer', fisher: 'Fisher', hunter: 'Hunter', woodcutter: 'Woodcutter', miner: 'Miner',
  craftsman: 'Artisan', merchant: 'Merchant', scholar: 'Scholar', soldier: 'Soldier', priest: 'Priest', idle: 'Laborer',
};

// ─── new world ─────────────────────────────────────────────────────────────
export function createWorld(settings: WorldSettings): World {
  const w = new World(settings);
  const T = w.T;
  const r = w.rng;
  // Candidate homeland sites: fertile land, preferably by water.
  const cands: { i: number; score: number }[] = [];
  for (let y = 4; y < T.H - 4; y += 2) for (let x = 4; x < T.W - 4; x += 2) {
    const i = T.idx(x, y);
    if (!T.land(i) || T.fertMax[i] < 0.4) continue;
    let sc = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const j = T.idx(x + dx, y + dy);
      sc += T.fertMax[j] + T.fishAcc[j] * 0.5 + T.wood[j] * 0.15;
    }
    if (T.river[i]) sc += 4;
    cands.push({ i, score: sc + r.range(0, 6) });
  }
  cands.sort((a, b) => b.score - a.score);
  const placed: { x: number; y: number }[] = [];
  let landN = 0;
  for (let i = 0; i < T.N; i++) if (T.land(i)) landN++;
  const minD = Math.max(12, Math.min(40, Math.sqrt(landN / settings.tribes) * 0.8));
  for (const c of cands) {
    if (placed.length >= settings.tribes) break;
    const x = c.i % T.W, y = (c.i / T.W) | 0;
    if (placed.some((p) => dist(p.x, p.y, x, y) < minD)) continue;
    placed.push({ x, y });
  }
  const hues: number[] = [];
  for (const p of placed) {
    const lang = makeLanguage(r);
    const pn = peopleName(r, lang);
    let hue = r.range(0, 360);
    for (let k = 0; k < 20 && hues.some((h) => Math.min(Math.abs(h - hue), 360 - Math.abs(h - hue)) < 28); k++) hue = r.range(0, 360);
    hues.push(hue);
    const f = w.createFaction(pn.name, pn.adjective, hue, lang);
    f.root = pn.root;
    const s = w.foundSettlement(p.x, p.y, f, null);
    w.log('settlement', 4, `The ${f.adjective} people settled at ${s.name}.`, { set: s.id, fac: f.id });
    w.hist(f, `Settled at ${s.name}`);
    const n = Math.max(6, Math.round(r.int(14, 24) * (settings.startPop ?? 1)));
    const families = Array.from({ length: Math.ceil(n / 4) }, () => familyName(r, lang));
    const adults: Citizen[] = [];
    for (let k = 0; k < n; k++) adults.push(w.spawnAdult(s.x + r.range(-1.5, 1.5), s.y + r.range(-1.5, 1.5), f, s.id, r.pick(families)));
    // pair up some couples, give them children
    const men = adults.filter((a) => a.sex === 1), women = adults.filter((a) => a.sex === 0);
    for (let k = 0; k < Math.min(men.length, women.length); k++) {
      if (r.chance(0.7)) {
        const a = men[k], b = women[k];
        a.spouse = b.id; b.spouse = a.id; b.surname = a.surname;
        a.rel.set(b.id, 70); b.rel.set(a.id, 70);
        const kids = r.int(0, 3);
        for (let q = 0; q < kids; q++) {
          const ch = w.createCitizen({ x: s.x, y: s.y, faction: f, home: s.id, parents: [a, b], surname: a.surname, born: w.tick - r.int(1, 12) * DAYS_PER_YEAR });
          ch.religion = f.religion;
        }
      }
    }
    // leader: most charismatic
    adults.sort((a, b) => b.traits.cha + b.traits.amb - (a.traits.cha + a.traits.amb));
    const chief = adults[0];
    chief.title = `Chief of the ${f.adjective}`;
    chief.renown = 30;
    s.leader = chief.id;
    f.ruler = chief.id;
    f.reignHow = 'first chief of the people';
    s.founder = chief.id;
    w.hist(chief, `Led the ${f.adjective} people to ${s.name}`);
    for (const g of GOODS) s.price[g] = BASE_PRICE[g];
    s.stock.food = w.citizens.filter((c) => c.home === s.id).length * 20;
    for (const c of w.citizens) if (c.home === s.id) c.nextThink = w.tick + r.int(1, 4);
    // a later start: the people already know everything of the earlier ages
    if (settings.startEra) {
      f.techs = TECHS.filter((t) => t.era < settings.startEra!).map((t) => t.id);
      f._techFx = computeFx(f.techs);
      if (f.techs.length) w.hist(f, `Began in the ${['Stone', 'Bronze', 'Iron', 'Classical', 'Medieval', 'Renaissance'][settings.startEra] ?? 'later'} Age`);
    }
  }
  w.log('discovery', 5, `The world of ${settings.name} awakens. ${placed.length} peoples take their first steps.`);
  recordStats(w);
  if (settings.minds) { const M = awakenWorld(w, settings.minds); if (M && settings.lives) M.life = true; }
  return w;
}
