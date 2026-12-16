// ─── Ruler Mode: governing a realm from its throne ──────────────────────────
// The player takes the throne of a realm by living its ruler (the same
// PlayerLife as Mortal Mode). While Ruler Mode is on, the throne no longer
// decides war, peace, alliances, pacts, spies or the state faith by itself;
// the player does, through decrees that act on the simulation's own levers:
// tax rates, the tithe to the capital, posts for soldiers, scholars and
// priests, budget shares, building orders, governors, the law of succession,
// the heir and foreign policy. Towns obey as far as they are loyal. Power is
// held only as long as the realm's own politics allow: elections, plots and
// coups, revolts, conquest and death all still apply, and a ruler who loses
// the throne goes on living as an ordinary person.

import { clamp } from '../core/util';
import type { World } from './world';
import type { Army, BuildingType, Citizen, Faction, Network, PlayerLife, Plot, Settlement, SuccessionLaw } from './types';
import { DAYS_PER_YEAR } from './types';
import { BUDGET_LINES, type Budget } from './budget';
import { BUILDINGS, buildBlocked } from './economy';
import { book } from './finance';
import { adjustRel } from './citizens';
import { cedeTown, declareWar, ensureRelation, estDefense, govForm, landHunger, makePeace, soldierPower, commandOf, commandFactor, generalsOf, armyGeneral, GENERALS_MAX } from './politics';
import { setWorkTile } from './economy';
import { LAW_TEXT, crushPlot, lawOf, loyalStrength, plotStrength, regimeSupport, spyOn, vigilanceOf, backing } from './statecraft';
import { possess, playerCitizen, type Result } from './mortal';

const name = (c: { name: string; surname: string }) => `${c.name} ${c.surname}`;
const no = (msg: string): Result => ({ ok: false, msg });
const alive = (f: Faction) => !f.dead;

/** The realm whose throne the player's person holds (whatever the mode). */
export function throneOf(w: World): Faction | undefined {
  const c = playerCitizen(w);
  if (!c) return undefined;
  const f = w.fById.get(c.faction);
  return f && alive(f) && f.ruler === c.id ? f : undefined;
}

/** Take up the life of a realm's ruler to govern it. */
export function takeThrone(w: World, f: Faction): Result {
  const r = w.cById.get(f.ruler);
  if (!r || !alive(f)) return no(`The ${f.name} has no ruler to follow right now.`);
  const P = w.ext.player;
  // the waits between decrees are a court's patience, and its neighbours': a different realm's court is not bound
  // by them (an heir carrying on the same realm is)
  const last = P?.realm ?? P?.fell?.realm;
  if (P?.cool && last !== undefined && last !== f.id) P.cool = {};
  if (!P || P.cit !== r.id) possess(w, r);
  w.ext.player!.realm = f.id;
  w.ext.player!.fell = undefined;
  return { ok: true, msg: `You hold the throne of the ${f.name} as ${name(r)}, ${f.rulerTitle}.` };
}

/** Called when Ruler Mode is entered while already living someone: governs their realm if they rule one. */
export function enterRule(w: World): Faction | undefined {
  const f = throneOf(w);
  if (f && w.ext.player) { w.ext.player.realm = f.id; w.ext.player.fell = undefined; }
  return f;
}

function deed(w: World, P: PlayerLife, txt: string) {
  P.deeds.push({ t: w.tick, txt, cit: P.cit });
  if (P.deeds.length > 200) P.deeds.splice(0, P.deeds.length - 200);
}

function cooling(P: PlayerLife, key: string, w: World, days: number): number {
  const cool = (P.cool ??= {});
  const left = (cool[key] ?? -1e9) + days - w.tick;
  return left > 0 ? left : 0;
}
function setCool(P: PlayerLife, key: string, w: World) { (P.cool ??= {})[key] = w.tick; }

// ─── what the throne sees ───────────────────────────────────────────────────
export interface RealmReport {
  f: Faction; ruler: Citizen; towns: Settlement[]; pop: number; capital?: Settlement;
  treasury: number; capTreasury: number; tax: number; loyalty: number; happiness: number; unrest: number;
  soldiers: number; support: number; form: string; law: SuccessionLaw; wars: Faction[]; heir?: Citizen;
}
export function realmReport(w: World, f: Faction): RealmReport | undefined {
  const ruler = w.cById.get(f.ruler);
  if (!ruler) return undefined;
  const towns = w.settlements.filter((s) => s.faction === f.id && s.abandoned === undefined);
  let pop = 0, treasury = 0, tax = 0, loyalty = 0, happiness = 0, unrest = 0, soldiers = 0;
  for (const s of towns) {
    const p = s._pop ?? 0;
    pop += p; treasury += s.treasury; tax += s.taxRate * p; loyalty += s.loyalty * p; happiness += s.happiness * p; unrest += s.unrest * p; soldiers += s._soldiers ?? 0;
  }
  const k = pop || 1;
  const capital = w.sById.get(f.capital);
  const wars = Object.entries(f.relations).filter(([, r]) => r.state === 'war').map(([id]) => w.fById.get(+id)!).filter((x) => x && alive(x));
  return {
    f, ruler, towns, pop, capital, treasury, capTreasury: capital?.treasury ?? 0, tax: tax / k, loyalty: loyalty / k, happiness: happiness / k, unrest: unrest / k,
    soldiers, support: regimeSupport(f), form: govForm(f), law: lawOf(f), wars, heir: f.decree?.heir !== undefined ? w.cById.get(f.decree.heir) : undefined,
  };
}

/** Candidates for a town's governorship: its adults, best first by the same qualities the world weighs. */
export function governorCandidates(w: World, s: Settlement, n = 6): Citizen[] {
  const f = w.fById.get(s.faction);
  return (s._res ?? [])
    .filter((c) => w.cById.has(c.id) && c.prof !== 'child' && w.ageOf(c) >= 18 && c.army === undefined && c.id !== s.leader && c.id !== f?.ruler && c.jailUntil <= w.tick)
    .sort((a, b) => govScore(w, b) - govScore(w, a)).slice(0, n);
}
export function govScore(w: World, c: Citizen) { return c.renown + c.traits.cha * 40 + c.skills.lead * 0.5 + c.traits.int * 10; }

/** Who could be named heir: the ruler's kin first, then the realm's notables. */
export function heirCandidates(w: World, f: Faction, n = 8): { c: Citizen; kin: string }[] {
  const r = w.cById.get(f.ruler);
  if (!r) return [];
  const out: { c: Citizen; kin: string }[] = [];
  const add = (c: Citizen | undefined, kin: string) => { if (c && c.id !== r.id && c.faction === f.id && w.ageOf(c) >= 16 && !out.some((o) => o.c === c)) out.push({ c, kin }); };
  for (const id of r.children) add(w.cById.get(id), 'child');
  for (const id of r.children) for (const g of w.cById.get(id)?.children ?? []) add(w.cById.get(g), 'grandchild');
  add(w.cById.get(r.spouse), 'spouse');
  for (const o of w.citizens) if (o.parents.some((p) => r.parents.includes(p))) add(o, 'sibling');
  const notables = w.citizens.filter((c) => c.faction === f.id && c.prof !== 'child' && c.home >= 0).sort((a, b) => b.renown - a.renown).slice(0, 12);
  for (const c of notables) add(c, c.dynasty !== undefined && c.dynasty === r.dynasty ? 'of the house' : 'notable');
  return out.slice(0, n);
}

/** Laws of succession a realm of this form may adopt. */
export function allowedLaws(f: Faction): SuccessionLaw[] {
  const form = govForm(f);
  if (form === 'republic') return ['election'];
  if (form === 'theocracy') return ['clergy', 'elective'];
  return ['primogeniture', 'elective', 'strongest'];
}

/** The faiths held in the realm, with how many adults keep each. */
export function realmFaiths(w: World, f: Faction): { id: number; name: string; n: number }[] {
  const m = new Map<number, number>();
  for (const c of w.citizens) if (c.faction === f.id && c.prof !== 'child' && c.religion >= 0) m.set(c.religion, (m.get(c.religion) ?? 0) + 1);
  return [...m].map(([id, n]) => ({ id, n, name: w.religions.find((r) => r.id === id)?.name ?? '?' })).sort((a, b) => b.n - a.n);
}

export interface ForeignView { o: Faction; rel: string; ours: number; theirs: number; trade: number; pact: boolean; embargo: boolean; warScore: number; near: boolean }
export function foreignViews(w: World, f: Faction): ForeignView[] {
  const out: ForeignView[] = [];
  for (const o of w.factions) {
    if (o === f || !alive(o)) continue;
    const r = f.relations[o.id], t = o.relations[f.id];
    if (!r && !t) continue;
    let trade = 0;
    for (const s of f._settlements ?? []) for (const k in s.tradeWith) if (w.sById.get(+k)?.faction === o.id) trade += s.tradeWith[k];
    const key = f.id < o.id ? `${f.id}-${o.id}` : `${o.id}-${f.id}`;
    out.push({ o, rel: r?.state ?? 'peace', ours: r?.opinion ?? 0, theirs: t?.opinion ?? 0, trade, pact: !!r?.pact, embargo: !!r?.embargo, warScore: (r?.warScore ?? 0) - (t?.warScore ?? 0), near: (w.borders.get(key) ?? 0) > 0 });
  }
  return out.sort((a, b) => (b.rel === 'war' ? 1 : 0) - (a.rel === 'war' ? 1 : 0) || b.trade - a.trade || Math.abs(b.ours) - Math.abs(a.ours));
}

/** The grievances the realm could cite against another, measured the way the court would. */
function casusBelli(w: World, f: Faction, o: Faction): string {
  const reasons: string[] = [];
  const r = f.relations[o.id];
  const key = f.id < o.id ? `${f.id}-${o.id}` : `${o.id}-${f.id}`;
  if ((w.borders.get(key) ?? 0) > 10) reasons.push('border disputes');
  if (f.religion >= 0 && o.religion >= 0 && f.religion !== o.religion) reasons.push('religious zeal');
  if (landHunger(w, f) > 0.4) reasons.push('hunger for fertile land');
  if ((r?.incidents ?? 0) > 2) reasons.push('repeated skirmishes');
  if (w.ext.claims.some((c) => c.on === o.id && w.cById.get(c.claimant)?.faction === f.id)) reasons.push('a claim to their throne');
  return reasons.slice(0, 2).join(' and ');
}

// ─── decrees ────────────────────────────────────────────────────────────────
export type RulerAct =
  | { k: 'tax'; v: number } | { k: 'tithe'; v: number } | { k: 'levy'; v: number } | { k: 'scholars'; v: number } | { k: 'priests'; v: number }
  | { k: 'budget'; b: Partial<Budget> | null }
  | { k: 'build'; set: number; type: BuildingType | null }
  | { k: 'appoint'; set: number; cit: number }
  | { k: 'war'; fac: number } | { k: 'peace'; fac: number; tribute: boolean; cede?: number[]; give?: number[] } | { k: 'answer'; fac: number; kind: 'peace' | 'alliance'; yes: boolean }
  | { k: 'target'; set: number | null } | { k: 'stance'; v: 'attack' | 'defend' } | { k: 'recall' }
  | { k: 'general'; cit: number; on: boolean }
  | { k: 'order'; army: number; set: number | null }
  | { k: 'split'; army: number; n: number; set: number | null; gen?: boolean }
  | { k: 'merge'; army: number; into: number }
  | { k: 'network'; fac: number; on: boolean }
  | { k: 'abet'; fac: number; plot: number; amt: number }
  | { k: 'spymaster'; cit: number | null } | { k: 'plot'; plot: number; how: 'arrest' | 'execute' | 'pardon' }
  | { k: 'alliance'; fac: number } | { k: 'unally'; fac: number } | { k: 'pact'; fac: number } | { k: 'embargo'; fac: number; on: boolean }
  | { k: 'gift'; fac: number; amt: number } | { k: 'spy'; fac: number }
  | { k: 'law'; law: SuccessionLaw } | { k: 'faith'; rel: number } | { k: 'heir'; cit: number | null }
  | { k: 'abdicate' };

const pct = (x: number) => `${Math.round(x * 100)}%`;
const aBuilding = (t: BuildingType) => (t === 'house' ? 'new houses' : t === 'walls' ? 'walls' : `${t === 'aqueduct' ? 'an' : 'a'} ${BUILDINGS[t].name.toLowerCase()}`);
export const LEVELS = { tax: [0.02, 0.4], tithe: [0, 0.5], levy: [0.5, 2.5], scholars: [0, 2.5], priests: [0, 2.5] } as const;

export function rule(w: World, a: RulerAct): Result {
  const P = w.ext.player;
  const f = throneOf(w);
  const me = playerCitizen(w);
  if (!P || !f || !me) return no('You do not hold a throne.');
  const d = (f.decree ??= {});
  const res = ruleIn(w, P, f, me, d, a);
  if (res.ok) deed(w, P, res.msg);
  return res;
}

function ruleIn(w: World, P: PlayerLife, f: Faction, me: Citizen, d: NonNullable<Faction['decree']>, a: RulerAct): Result {
  const cap = w.sById.get(f.capital);
  switch (a.k) {
    case 'tax': case 'tithe': case 'levy': case 'scholars': case 'priests': {
      const [lo, hi] = LEVELS[a.k];
      const v = clamp(a.v, lo, hi);
      d[a.k] = v;
      const txt = {
        tax: `Decreed a tax of ${pct(v)} on trade in every town`,
        tithe: v ? `Decreed that every town send ${pct(v)} of its taxes to ${cap?.name ?? 'the capital'}` : 'Lifted the tithe to the capital',
        levy: `Set the standing army at ${pct(v)} of custom`,
        scholars: `Set the posts for scholars at ${pct(v)} of custom`,
        priests: `Set the posts for priests at ${pct(v)} of custom`,
      }[a.k];
      return { ok: true, msg: `${txt}. Towns comply as they next govern, as far as they are loyal.` };
    }
    case 'budget': {
      if (!a.b) { d.budget = undefined; return { ok: true, msg: 'Left the spending of each town to its governor.' }; }
      const b: Partial<Budget> = {};
      let sum = 0;
      for (const k of BUDGET_LINES) { const v = Math.max(0, a.b[k] ?? 0); b[k] = v; sum += v; }
      if (sum <= 0) return no('A budget needs at least one line.');
      d.budget = b;
      return { ok: true, msg: `Decreed the towns' spending: ${BUDGET_LINES.filter((k) => (b[k] ?? 0) > 0).map((k) => `${k} ${pct((b[k] ?? 0) / sum)}`).join(', ')}.` };
    }
    case 'build': {
      const s = w.sById.get(a.set);
      if (!s || s.faction !== f.id) return no('That town is not yours to command.');
      if (!a.type) { if (d.orders) delete d.orders[s.id]; return { ok: true, msg: `Withdrew the building order for ${s.name}.` }; }
      const why = buildBlocked(w, s, f, a.type, true);
      if (why) return no(`${s.name} cannot build ${aBuilding(a.type)}: ${why}.`);
      (d.orders ??= {})[s.id] = a.type;
      return { ok: true, msg: `Ordered ${s.name} to build ${aBuilding(a.type)}${s.building ? ' once its current work is done' : ''}.` };
    }
    case 'appoint': {
      const s = w.sById.get(a.set);
      const c = w.cById.get(a.cit);
      if (!s || s.faction !== f.id) return no('That town is not yours to command.');
      if (s.id === f.capital) return no(`You govern ${s.name} yourself.`);
      if (!c || c.home !== s.id || c.prof === 'child' || w.ageOf(c) < 18 || c.army !== undefined) return no('Only a grown resident of the town can govern it.');
      const left = cooling(P, `gov:${s.id}`, w, DAYS_PER_YEAR);
      if (left) return no(`You named ${s.name}'s governor recently; the town needs ${Math.ceil(left / 30)} more months before another change.`);
      const old = w.cById.get(s.leader);
      s.leader = c.id;
      c.title = `Governor of ${s.name}`;
      c.renown += 10;
      c.skills.lead = Math.min(100, c.skills.lead + 5);
      adjustRel(c, me.id, 25);
      w.hist(c, `Appointed governor of ${s.name} by ${name(me)}`, 'title');
      w.remember(c, { k: 'promoted', v: 0.6, w: 0.7, set: s.id, who: me.id, txt: `Appointed to govern ${s.name}` });
      let tail = '';
      if (old && old.id !== c.id) {
        old.title = undefined;
        adjustRel(old, me.id, -35);
        w.hist(old, `Dismissed as governor of ${s.name} by ${name(me)}`, 'title');
        w.remember(old, { k: 'exile', v: -0.5, w: 0.8, who: me.id, set: s.id, txt: `Dismissed from the governorship of ${s.name}` });
        // a town that loved its old governor resents the change
        if (old.renown > c.renown + 10) { s.loyalty = clamp(s.loyalty - 0.05, 0, 1); tail = ` ${s.name} grumbled: ${old.name} was better known.`; }
        tail = ` ${name(old)} was dismissed and resents it.` + tail;
      }
      w.log('politics', 3, `${name(me)} appointed ${name(c)} governor of ${s.name}.`, { fac: f.id, set: s.id, cit: c.id });
      setCool(P, `gov:${s.id}`, w);
      return { ok: true, msg: `Appointed ${name(c)} governor of ${s.name}.${tail}` };
    }
    case 'war': {
      const o = w.fById.get(a.fac);
      if (!o || !alive(o) || o === f) return no('There is no such realm.');
      const r = ensureRelation(w, f, o);
      if (r.state === 'war') return no(`You are already at war with the ${o.name}.`);
      if (r.state === 'alliance') return no(`You are allied with the ${o.name}: dissolve the alliance first.`);
      const broke = r.state === 'truce';
      const reason = casusBelli(w, f, o) || `the ambition of ${name(me)}`;
      declareWar(w, f, o, reason);
      let tail = '';
      if (broke) {
        // breaking a truce is remembered by every court and unsettles the realm
        for (const x of w.factions) if (alive(x) && x !== f && x.relations[f.id]) x.relations[f.id].opinion = clamp(x.relations[f.id].opinion - 10, -100, 100);
        for (const s of f._settlements ?? []) s.unrest = clamp(s.unrest + 0.08, 0, 1);
        tail = ' Breaking the truce cost you the trust of every court and unsettled your towns.';
      }
      return { ok: true, msg: `Declared war on the ${o.name} (${reason}).${tail}` };
    }
    case 'peace': {
      const o = w.fById.get(a.fac);
      const r = o && f.relations[o.id], t = o && o.relations[f.id];
      if (!o || !r || !t || r.state !== 'war') return no('You are not at war with them.');
      const left = cooling(P, `peace:${o.id}`, w, 30);
      if (left) return no(`The ${o.adjective} sent your last envoys home ${30 - left} days ago; try again in ${left} days.`);
      setCool(P, `peace:${o.id}`, w);
      const lead = t.warScore - r.warScore; // how far they are ahead
      const dur = (w.tick - r.since) / DAYS_PER_YEAR;
      let offer = 0;
      if (a.tribute && cap) offer = Math.round(cap.treasury * 0.3);
      if (a.cede?.length || a.give?.length) return peaceTerms(w, f, o, d, offer, a.cede ?? [], a.give ?? []);
      // like any court, they will not talk peace in a war's first year unless paid, nor while far ahead
      const paid = offer > 0 && lead < 40 && offer >= 20 + Math.max(0, lead) * 3;
      const accepts = paid || ((lead < 10 || dur > 4) && dur >= 1);
      if (!accepts) {
        w.log('politics', 2, `The ${o.name} refused the ${f.adjective} envoys suing for peace.`, { fac: o.id, set: f.capital });
        const why = dur < 1 && lead < 10 ? 'the war is not yet a year old' : `they are winning (war score ${Math.round(-lead)} for you)`;
        return no(`The ${o.name} refused: ${why}${a.tribute ? `, and ${offer} coins did not tempt them` : '; coins might'}.`);
      }
      if (offer > 0 && cap) {
        const oc = w.sById.get(o.capital);
        cap.treasury -= offer; book(cap, 'tribute', -offer);
        if (oc) { oc.treasury += offer; book(oc, 'tribute', offer); }
      }
      makePeace(w, f, o);
      clearOffer(d, o.id, 'peace');
      return { ok: true, msg: `Made peace with the ${o.name}${offer ? `, paying ${offer} coins` : ''}.` };
    }
    case 'answer': {
      const o = w.fById.get(a.fac);
      const offer = d.offers?.find((x) => x.from === a.fac && x.kind === a.kind);
      if (!o || !offer) return no('There is no such proposal.');
      clearOffer(d, o.id, a.kind);
      const r = ensureRelation(w, f, o), t = ensureRelation(w, o, f);
      if (!a.yes) {
        t.opinion = clamp(t.opinion - (a.kind === 'alliance' ? 10 : 4), -100, 100);
        w.log('politics', 2, `The ${f.name} rejected the ${a.kind === 'peace' ? 'peace' : 'alliance'} offered by the ${o.name}.`, { fac: f.id, set: f.capital });
        return { ok: true, msg: `Rejected the ${a.kind} offered by the ${o.name}.` };
      }
      if (a.kind === 'peace') {
        if (r.state !== 'war') return no('The war is already over.');
        makePeace(w, f, o);
        return { ok: true, msg: `Accepted peace with the ${o.name}.` };
      }
      if (r.state !== 'peace') return no(`You cannot ally while ${r.state === 'war' ? 'at war' : `in ${r.state}`}.`);
      formAlliance(w, f, o);
      return { ok: true, msg: `Accepted an alliance with the ${o.name}.` };
    }
    case 'alliance': {
      const o = w.fById.get(a.fac);
      if (!o || !alive(o) || o === f) return no('There is no such realm.');
      const r = ensureRelation(w, f, o), t = ensureRelation(w, o, f);
      if (r.state !== 'peace') return no(r.state === 'alliance' ? 'You are already allies.' : `You cannot ally while ${r.state === 'war' ? 'at war' : 'in truce'}.`);
      const left = cooling(P, `ally:${o.id}`, w, 60);
      if (left) return no(`Your last envoys returned ${60 - left} days ago; try again in ${left} days.`);
      setCool(P, `ally:${o.id}`, w);
      if (t.opinion < 30) {
        w.log('politics', 2, `The ${o.name} declined an alliance with the ${f.name}.`, { fac: o.id });
        return no(`The ${o.name} declined: their opinion of you is ${Math.round(t.opinion)} (they ally above 30).`);
      }
      formAlliance(w, f, o);
      return { ok: true, msg: `Forged an alliance with the ${o.name}.` };
    }
    case 'unally': {
      const o = w.fById.get(a.fac);
      const r = o && f.relations[o.id], t = o && o.relations[f.id];
      if (!o || !r || !t || r.state !== 'alliance') return no('You are not allied with them.');
      r.state = t.state = 'peace';
      r.since = t.since = w.tick;
      t.opinion = clamp(t.opinion - 25, -100, 100);
      w.log('politics', 3, `The ${f.name} dissolved its alliance with the ${o.name}.`, { fac: f.id, set: f.capital });
      w.hist(f, `Dissolved the alliance with the ${o.name}`);
      return { ok: true, msg: `Dissolved the alliance with the ${o.name}; they will not forget it.` };
    }
    case 'pact': {
      const o = w.fById.get(a.fac);
      if (!o || !alive(o) || o === f) return no('There is no such realm.');
      const r = ensureRelation(w, f, o), t = ensureRelation(w, o, f);
      if (r.pact) return no('You already have a trade pact.');
      if (r.state === 'war') return no('Not while at war.');
      const left = cooling(P, `pact:${o.id}`, w, 60);
      if (left) return no(`Your last envoys returned ${60 - left} days ago; try again in ${left} days.`);
      setCool(P, `pact:${o.id}`, w);
      if (t.opinion < 0) return no(`The ${o.name} will not sign: their opinion of you is ${Math.round(t.opinion)}.`);
      r.pact = t.pact = true;
      r.embargo = false;
      r.opinion = clamp(r.opinion + 8, -100, 100); t.opinion = clamp(t.opinion + 8, -100, 100);
      w.log('politics', 3, `📜 The ${f.name} and the ${o.name} signed a trade pact.`, { fac: f.id, set: f.capital });
      w.hist(f, `Trade pact with the ${o.name}`); w.hist(o, `Trade pact with the ${f.name}`);
      return { ok: true, msg: `Signed a trade pact with the ${o.name}: tariffs between you fall from 9% to 2%.` };
    }
    case 'embargo': {
      const o = w.fById.get(a.fac);
      if (!o || !alive(o) || o === f) return no('There is no such realm.');
      const r = ensureRelation(w, f, o), t = ensureRelation(w, o, f);
      if (!!r.embargo === a.on) return no(a.on ? 'The embargo is already in force.' : 'There is no embargo.');
      r.embargo = a.on;
      if (a.on) {
        if (r.pact) { r.pact = t.pact = false; }
        t.opinion = clamp(t.opinion - 15, -100, 100);
        w.log('politics', 3, `The ${f.name} forbade all trade with the ${o.name}.`, { fac: f.id, set: f.capital });
        return { ok: true, msg: `Forbade all trade with the ${o.name}. Their merchants and yours lose the route; the ${o.adjective} take offence.` };
      }
      t.opinion = clamp(t.opinion + 4, -100, 100);
      w.log('politics', 2, `The ${f.name} lifted its embargo on the ${o.name}.`, { fac: f.id, set: f.capital });
      return { ok: true, msg: `Lifted the embargo on the ${o.name}.` };
    }
    case 'gift': {
      const o = w.fById.get(a.fac);
      const oc = o && w.sById.get(o.capital);
      if (!o || !alive(o) || !oc || o === f) return no('There is no court to receive it.');
      if (!cap) return no('You have no capital treasury.');
      const amt = Math.round(a.amt);
      if (amt < 10) return no('Too small a gift to send.');
      if (cap.treasury < amt) return no(`${cap.name}'s treasury holds only ${Math.floor(cap.treasury)} coins.`);
      const t = ensureRelation(w, o, f);
      if (t.state === 'war') return no('They will not receive envoys while at war; sue for peace instead.');
      cap.treasury -= amt; book(cap, 'gift', -amt);
      oc.treasury += amt; book(oc, 'gift', amt);
      const gain = clamp(amt / (10 + (o._pop ?? 0) * 0.3), 0, 25);
      t.opinion = clamp(t.opinion + gain, -100, 100);
      w.log('politics', 2, `The ${f.name} sent a gift of ${amt} coins to the court of the ${o.name}.`, { fac: f.id, set: o.capital });
      return { ok: true, msg: `Sent ${amt} coins to the ${o.name}; their opinion of you rose by ${Math.round(gain)} to ${Math.round(t.opinion)}.` };
    }
    case 'spy': {
      const o = w.fById.get(a.fac);
      if (!o || !alive(o) || o === f) return no('There is no such realm.');
      const left = cooling(P, `spy:${o.id}`, w, 60);
      if (left) return no(`Your spies are still lying low; send them again in ${left} days.`);
      setCool(P, `spy:${o.id}`, w);
      const sm = spymasterOf(w, f);
      const r = spyOn(w, f, o, (sm ? spySkill(sm) : 0) + (d.networks?.some((n) => n.fac === o.id) ? NETWORK_CUNNING : 0));
      return { ok: true, msg: r.caught ? `${r.txt} The ${o.adjective} are furious.` : r.txt };
    }
    case 'target': {
      if (a.set === null) { d.target = undefined; return { ok: true, msg: 'The generals will choose their own targets again.' }; }
      const s = w.sById.get(a.set);
      const r = s && f.relations[s.faction];
      if (!s || !r || r.state !== 'war') return no('You can only send the army against a town of a realm you are at war with.');
      d.target = s.id;
      if (d.stance === 'defend') d.stance = undefined;
      // armies already in the field turn toward it, if they can reach it
      let turned = 0;
      for (const army of w.armies) if (army.faction === f.id && army.state === 'march' && army.target !== s.id && w.reachable(f.id, army.x, army.y, s.x, s.y)) {
        army.target = s.id; army.enemyFaction = s.faction; turned++;
      }
      const o = w.fById.get(s.faction)!;
      return { ok: true, msg: `Ordered the army to march on ${s.name} of the ${o.name}${turned ? `; ${turned} arm${turned > 1 ? 'ies' : 'y'} in the field turned toward it` : ''}. Towns raise their levies and march as soon as they are strong enough.` };
    }
    case 'stance': {
      d.stance = a.v === 'defend' ? 'defend' : undefined;
      return { ok: true, msg: a.v === 'defend' ? 'The army will hold the towns and march nowhere.' : 'The army may take the field again.' };
    }
    case 'recall': {
      let n = 0;
      for (const army of w.armies) if (army.faction === f.id && army.state === 'march') { army.state = 'return'; n++; }
      if (!n) return no('No army of yours is marching.');
      return { ok: true, msg: `Recalled ${n} arm${n > 1 ? 'ies' : 'y'} from the field.` };
    }
    case 'general': return nameGeneral(w, P, f, me, d, a.cit, a.on);
    case 'network': return placeNetwork(w, f, d, a.fac, a.on);
    case 'abet': return abetPlot(w, P, f, d, a.fac, a.plot, a.amt);
    case 'order': case 'split': case 'merge': return armyOrder(w, f, a);
    case 'spymaster': {
      if (a.cit === null) {
        if (d.spymaster === undefined) return no('There is no spymaster to dismiss.');
        const old = w.cById.get(d.spymaster);
        const abroad = d.networks?.length ?? 0;
        d.spymaster = undefined; d.intel = [];
        if (d.networks) d.networks = [];
        if (old) adjustRel(old, me.id, -15);
        return { ok: true, msg: `Dismissed ${old ? name(old) : 'the spymaster'}; the watch on the court has ended${abroad ? `, and the agents in ${abroad} foreign court${abroad > 1 ? 's' : ''} came home` : ''}.` };
      }
      const c = w.cById.get(a.cit);
      if (!c || !spymasterCandidates(w, f, 99).includes(c)) return no('That person cannot serve as spymaster.');
      // the wait keeps rulers from trading spymasters at will; a post emptied by death or departure is filled at once
      const lost = d.spymaster !== undefined && !spymasterOf(w, f);
      const left = lost ? 0 : cooling(P, 'spymaster', w, 90);
      if (left) return no(`A new spymaster was named lately; the court will accept another in ${left} days.`);
      setCool(P, 'spymaster', w);
      d.spymaster = c.id; d.intel = [];
      adjustRel(c, me.id, 15);
      w.hist(c, `Named spymaster by ${name(me)}`, 'career');
      return { ok: true, msg: `Named ${name(c)} spymaster (skill ${Math.round(spySkill(c) * 100)}%). The watch begins next season.` };
    }
    case 'plot': {
      const intel = d.intel?.find((x) => x.plot === a.plot);
      const p = w.ext.plots.find((x) => x.id === a.plot && x.faction === f.id);
      if (!intel || !p) return no('Your spymaster knows of no such plot.');
      if (!w.cById.has(p.leader) || w.cById.get(p.leader)!.faction !== f.id) {
        d.intel = d.intel!.filter((x) => x.plot !== a.plot);
        return no('Its leader is dead or gone from the realm; your spymaster will report if the plotting goes on under someone else.');
      }
      const res = crushPlot(w, f, p, intel.known, a.how);
      if (res.ended) d.intel = d.intel!.filter((x) => x.plot !== a.plot);
      else intel.known = intel.known.filter((id) => p.members.includes(id));
      return { ok: true, msg: res.txt + (res.ended ? '' : ' The plot is not over: some conspirators are still free.') };
    }
    case 'law': {
      if (!allowedLaws(f).includes(a.law)) return no(`A ${govForm(f)} cannot adopt that law.`);
      if (lawOf(f) === a.law) return no('That is already the law.');
      const left = cooling(P, 'law', w, DAYS_PER_YEAR * 3);
      if (left) return no(`The law was changed too recently; the great families would not stand for it for another ${Math.ceil(left / DAYS_PER_YEAR)} years.`);
      setCool(P, 'law', w);
      f.law = a.law;
      d.lawChanged = w.tick;
      w.log('politics', 4, `⚖️ ${name(me)} changed the law of succession of the ${f.name}: ${LAW_TEXT[a.law]}.`, { fac: f.id, set: f.capital, cit: me.id });
      w.hist(f, `Law of succession: ${LAW_TEXT[a.law]} (by decree)`);
      return { ok: true, msg: `Changed the law of succession: ${LAW_TEXT[a.law]}. The nobility and clergy resent tampering with custom for the next three years.` };
    }
    case 'faith': {
      if (a.rel === f.religion) return no('That is already the state faith.');
      const rel = w.religions.find((r) => r.id === a.rel);
      const faiths = realmFaiths(w, f);
      if (!rel || !faiths.some((x) => x.id === a.rel)) return no('Nobody in the realm keeps that faith.');
      const left = cooling(P, 'faith', w, DAYS_PER_YEAR * 5);
      if (left) return no(`The faith was changed too recently; wait another ${Math.ceil(left / DAYS_PER_YEAR)} years.`);
      setCool(P, 'faith', w);
      const old = w.religions.find((r) => r.id === f.religion);
      f.religion = rel.id;
      d.lawChanged = w.tick;
      let upset = 0;
      for (const c of w.citizens) {
        if (c.faction !== f.id || c.prof === 'child' || c.religion < 0 || c.religion === rel.id) continue;
        upset++;
        w.remember(c, { k: 'persecuted', v: -0.3 * (0.5 + c.faith), w: 0.7, fac: f.id, txt: `The ${f.rulerTitle} put ${rel.name} above our faith` });
      }
      const ev = w.log('religion', 4, `🛐 ${name(me)} made ${rel.name} the faith of the ${f.name}${old ? `, setting aside ${old.name}` : ''}.`, { fac: f.id, set: f.capital, cit: me.id });
      w.note(`fac:${f.id}:faith`, ev);
      w.hist(f, `Adopted ${rel.name} by decree`);
      return { ok: true, msg: `Made ${rel.name} the state faith. ${upset} adults of other faiths took it badly; towns of another faith will be less loyal.` };
    }
    case 'heir': {
      if (govForm(f) === 'republic') return no('A republic elects its leaders; there is no heir to name.');
      if (a.cit === null) { d.heir = undefined; return { ok: true, msg: `Withdrew the naming of an heir: the law decides (${LAW_TEXT[lawOf(f)]}).` }; }
      const c = w.cById.get(a.cit);
      if (!c || c.faction !== f.id || w.ageOf(c) < 16 || c.id === me.id) return no('Only a grown member of the realm can be named heir.');
      d.heir = c.id;
      w.hist(c, `Named heir to the ${f.name} by ${name(me)}`, 'reign');
      adjustRel(c, me.id, 20);
      w.log('politics', 3, `${name(me)} named ${name(c)} heir to the ${f.name}.`, { fac: f.id, cit: c.id, set: f.capital });
      return { ok: true, msg: `Named ${name(c)} heir. A powerful rival may still contest the succession.` };
    }
    case 'abdicate': {
      f.succession = me.id;
      f.ruler = -1;
      me.title = undefined;
      w.hist(me, `Gave up the throne of the ${f.name}`, 'reign');
      w.hist(f, `${name(me)} abdicated`);
      const ev = w.log('politics', 4, `👑 ${name(me)} gave up the throne of the ${f.name}.`, { fac: f.id, cit: me.id, set: f.capital });
      w.note(`fac:${f.id}:abdication`, ev);
      P.fell = { t: w.tick, realm: f.id, how: ev.txt, ev: ev.id };
      P.realm = undefined;
      return { ok: true, msg: `Gave up the throne. The ${f.name} will choose a successor by its law; you live on as ${name(me)}.` };
    }
  }
}

// ─── peace terms with towns ─────────────────────────────────────────────────
/** What a town is worth at the peace table, in points of war score. */
export function townPrice(s: Settlement): number { return Math.round(15 + (s._pop ?? 0) * 0.5 + s.buildings.length * 2); }
/** How a court weighs terms: what it gains, how far ahead it stands, and what it must give up. */
export function weighTerms(w: World, f: Faction, o: Faction, offer: number, cede: Settlement[], give: Settlement[]) {
  const r = f.relations[o.id], t = o.relations[f.id];
  const lead = (t?.warScore ?? 0) - (r?.warScore ?? 0); // how far they are ahead
  const dur = r ? (w.tick - r.since) / DAYS_PER_YEAR : 0;
  const gain = (offer > 0 ? Math.max(0, offer - 20) / 3 : 0) + give.reduce((a, s) => a + townPrice(s), 0);
  const cost = cede.reduce((a, s) => a + townPrice(s), 0);
  const score = gain + Math.max(0, -lead) - Math.max(0, lead) - cost;
  const accepts = score >= 0 && (dur >= 1 || gain > 0) && !(lead >= 60 && gain === 0);
  return { lead, dur, gain, cost, score, accepts };
}
function peaceTerms(w: World, f: Faction, o: Faction, d: NonNullable<Faction['decree']>, offer: number, cedeIds: number[], giveIds: number[]): Result {
  const cede = cedeIds.map((id) => w.sById.get(id)).filter((s): s is Settlement => !!s && s.faction === o.id && s.id !== o.capital);
  const give = giveIds.map((id) => w.sById.get(id)).filter((s): s is Settlement => !!s && s.faction === f.id && s.id !== f.capital);
  if (cede.length !== cedeIds.length) return no('You can only demand their towns, and never their capital.');
  if (give.length !== giveIds.length) return no('You can only offer your own towns, and never your capital.');
  if (cede.length && give.length) return no('Demand towns or offer them, not both at once.');
  const v = weighTerms(w, f, o, offer, cede, give);
  if (!v.accepts) {
    w.log('politics', 2, `The ${o.name} refused the ${f.adjective} terms for peace.`, { fac: o.id, set: f.capital });
    const why = v.dur < 1 && v.gain === 0 ? 'the war is not yet a year old' : cede.length ? `${cede.map((s) => s.name).join(' and ')} would cost them ${v.cost} points of war score, and you lead by only ${Math.max(0, Math.round(-v.lead))}` : `they lead the war by ${Math.round(v.lead)} and what you offer is worth ${Math.round(v.gain)}`;
    return no(`The ${o.name} refused: ${why}.`);
  }
  const cap = w.sById.get(f.capital);
  if (offer > 0 && cap) {
    const oc = w.sById.get(o.capital);
    cap.treasury -= offer; book(cap, 'tribute', -offer);
    if (oc) { oc.treasury += offer; book(oc, 'tribute', offer); }
  }
  for (const s of cede) cedeTown(w, s, o, f);
  for (const s of give) cedeTown(w, s, f, o);
  if (cede.length) { const t = ensureRelation(w, o, f); t.opinion = clamp(t.opinion - 12 * cede.length, -100, 100); }
  const names = (l: Settlement[]) => l.map((s) => s.name).join(' and ');
  makePeace(w, f, o, { tribute: false, note: cede.length ? `The ${o.adjective} cede ${names(cede)}.` : `The ${f.adjective} cede ${names(give)}.` });
  clearOffer(d, o.id, 'peace');
  return { ok: true, msg: `Made peace with the ${o.name}: ${cede.length ? `they cede ${names(cede)}` : `you cede ${names(give)}`}${offer ? `, and you pay ${offer} coins` : ''}.` };
}

// ─── generals and the armies in the field ───────────────────────────────────
/** Who could be named general: grown, able, in the realm, not already serving the court in another way. */
export function generalCandidates(w: World, f: Faction, n = 10): Citizen[] {
  const named = new Set(f.decree?.generals ?? []);
  const out: Citizen[] = [];
  for (const s of f._settlements ?? []) for (const c of s._res ?? []) {
    const age = w.ageOf(c);
    if (c.faction !== f.id) continue; // a town's residents may include another realm's people: only our own serve
    if (named.has(c.id) || c.prof === 'child' || age < 18 || age > 60 || c.health < 0.5 || c.id === f.ruler || c.id === f.decree?.spymaster || c.jailUntil > w.tick || c.army !== undefined || c.trip || c.migration !== undefined) continue;
    if (w.settlements.some((x) => x.leader === c.id)) continue; // governors keep their towns
    if (w.ext.plots.some((p) => p.faction === f.id && p.leader === c.id)) continue;
    out.push(c);
  }
  return out.sort((a, b) => commandOf(b) - commandOf(a) || a.id - b.id).slice(0, n);
}

function nameGeneral(w: World, P: PlayerLife, f: Faction, me: Citizen, d: NonNullable<Faction['decree']>, id: number, on: boolean): Result {
  const c = w.cById.get(id);
  if (!on) {
    if (!d.generals?.includes(id)) return no('That person is not one of your generals.');
    d.generals = d.generals.filter((x) => x !== id);
    for (const a of w.armies) if (a.general === id) delete a.general;
    if (c) { adjustRel(c, me.id, -10); w.hist(c, `Relieved of command by ${name(me)}`, 'career'); }
    return { ok: true, msg: `Relieved ${c ? name(c) : 'the general'} of command${c?.army !== undefined ? '; they march on as a soldier' : ''}.` };
  }
  if (!c || !generalCandidates(w, f, 999).includes(c)) return no('That person cannot be named general.');
  if ((d.generals?.length ?? 0) >= GENERALS_MAX) return no(`The realm has ${GENERALS_MAX} generals already; relieve one first.`);
  (d.generals ??= []).push(c.id);
  const was = c.prof;
  if (c.prof !== 'soldier') { c.prof = 'soldier'; c.profSince = w.tick; setWorkTile(w, c, -1); }
  c.renown += 5;
  adjustRel(c, me.id, 12);
  w.hist(c, `Named general by ${name(me)}`, 'career');
  const cmd = commandOf(c);
  return { ok: true, msg: `Named ${name(c)} general (command ${Math.round(cmd * 100)}%: armies they lead fight at ${Math.round(commandFactor(cmd) * 100)}% of their strength)${was !== 'soldier' ? `; they leave their work as ${was} to take up arms` : ''}. A general leads the next army to march from their town or near it, and leads its defence while at home.` };
}

const enemyTown = (w: World, f: Faction, id: number) => {
  const s = w.sById.get(id);
  return s && f.relations[s.faction]?.state === 'war' ? s : undefined;
};
/** Whether an army where it stands can reach a town. */
export const armyReaches = (w: World, f: Faction, a: Army, s: Settlement) => Math.hypot(s.x - a.x, s.y - a.y) < 75 * w.fxOf(f.id).travel && w.reachable(f.id, a.x, a.y, s.x, s.y);
/** Two armies close enough to join. */
export const MERGE_DIST = 2.5;

function armyOrder(w: World, f: Faction, a: { k: 'order'; army: number; set: number | null } | { k: 'split'; army: number; n: number; set: number | null; gen?: boolean } | { k: 'merge'; army: number; into: number }): Result {
  const army = w.armies.find((x) => x.id === a.army && x.faction === f.id);
  if (!army) return no('That army is not yours, or no longer in the field.');
  const from = w.sById.get(army.from);
  if (a.k === 'merge') {
    const into = w.armies.find((x) => x.id === a.into && x.faction === f.id && x !== army);
    if (!into) return no('There is no such army of yours to join.');
    if (Math.hypot(into.x - army.x, into.y - army.y) > MERGE_DIST) return no('The two armies are too far apart to join; they must meet first.');
    for (const id of army.soldiers) { const c = w.cById.get(id); if (c) c.army = into.id; }
    into.soldiers.push(...army.soldiers);
    const gen = armyGeneral(w, into) ?? armyGeneral(w, army);
    if (gen) into.general = gen.id;
    w.armies.splice(w.armies.indexOf(army), 1);
    const to = w.sById.get(into.target);
    return { ok: true, msg: `Joined ${army.soldiers.length} soldiers to the army of ${into.soldiers.length} ${into.state === 'march' ? `marching on ${to?.name ?? '?'}` : 'going home'}${gen ? `, under General ${name(gen)}` : ''}.` };
  }
  const tgt = a.set === null ? undefined : enemyTown(w, f, a.set);
  if (a.set !== null) {
    if (!tgt) return no('You can only send an army against a town of a realm you are at war with.');
    if (!armyReaches(w, f, army, tgt)) return no(`${tgt.name} is out of this army's reach.`);
  }
  if (a.k === 'order') {
    if (!tgt) {
      if (army.state === 'return') return no('That army is already going home.');
      army.state = 'return';
      return { ok: true, msg: `Ordered the army of ${army.soldiers.length} home to ${from?.name ?? 'its town'}.` };
    }
    army.target = tgt.id; army.enemyFaction = tgt.faction; army.state = 'march';
    return { ok: true, msg: `Sent the army of ${army.soldiers.length} against ${tgt.name}.` };
  }
  // split: a detachment of n leaves the army
  const n = Math.round(a.n);
  if (army.soldiers.length < 6) return no('An army needs at least 6 soldiers to be split.');
  if (!(n >= 3 && army.soldiers.length - n >= 3)) return no(`Each part needs at least 3 soldiers: detach between 3 and ${army.soldiers.length - 3}.`);
  const gen = armyGeneral(w, army);
  const withGen = !!a.gen && !!gen;
  // the detachment takes soldiers of every strength alike: every other one, strongest first
  const ranked = army.soldiers.filter((id) => id !== army.general).map((id) => w.cById.get(id)!).filter(Boolean).sort((x, y) => soldierPower(w, y) - soldierPower(w, x) || x.id - y.id);
  const out: number[] = [];
  if (withGen) out.push(gen!.id);
  for (let i = 1; i < ranked.length && out.length < n; i += 2) out.push(ranked[i].id);
  for (let i = 0; i < ranked.length && out.length < n; i += 2) if (!out.includes(ranked[i].id)) out.push(ranked[i].id);
  const part: Army = { id: w.id(), faction: f.id, from: army.from, target: tgt?.id ?? army.target, soldiers: out, x: army.x, y: army.y, state: tgt ? 'march' : 'return', started: w.tick, enemyFaction: tgt?.faction ?? army.enemyFaction };
  if (withGen) { part.general = gen!.id; delete army.general; }
  army.soldiers = army.soldiers.filter((id) => !out.includes(id));
  for (const id of out) { const c = w.cById.get(id); if (c) c.army = part.id; }
  w.armies.push(part);
  w.log('war', 2, `The ${f.adjective} army split: ${out.length} soldiers ${tgt ? `turned against ${tgt.name}` : `went home to ${from?.name ?? 'their town'}`}${withGen ? ` under General ${name(gen!)}` : ''}.`, { fac: f.id, x: army.x, y: army.y, ...(tgt ? { set: tgt.id } : {}) });
  return { ok: true, msg: `Split the army: ${out.length} soldiers ${tgt ? `march on ${tgt.name}` : 'go home'}${withGen ? ` under General ${name(gen!)}` : ''}, ${army.soldiers.length} stay ${army.state === 'march' ? `on the march to ${w.sById.get(army.target)?.name ?? '?'}` : 'on the way home'}.` };
}

/** Enemy towns the army could be sent against, with the odds as the generals see them. */
export function campaignTargets(w: World, f: Faction) {
  const out: { s: Settlement; o: Faction; dist: number; defense: number; strength: number; reach: boolean }[] = [];
  const mine = (f._settlements ?? []);
  // the army each of our towns would send (its strongest 70% of soldiers at home, as launchCampaigns does),
  // in the same measure as a town's defence
  const power = new Map<number, number>();
  for (const s of mine) {
    const ps = (s._res ?? []).filter((c) => c.prof === 'soldier' && c.army === undefined && c.health > 0.5 && !c.trip && c.id !== f.ruler && !f.decree?.generals?.includes(c.id)).map((c) => soldierPower(w, c)).sort((a, b) => b - a);
    power.set(s.id, ps.length >= 3 ? ps.slice(0, Math.ceil(ps.length * 0.7)).reduce((a, b) => a + b, 0) : 0);
  }
  for (const k in f.relations) {
    if (f.relations[k].state !== 'war') continue;
    const o = w.fById.get(+k);
    if (!o || !alive(o)) continue;
    for (const s of o._settlements ?? []) {
      let dist = Infinity, reach = false, strength = 0;
      for (const m of mine) {
        const dd = Math.hypot(s.x - m.x, s.y - m.y);
        if (dd < dist) dist = dd;
        if (dd < 75 * w.fxOf(f.id).travel && w.reachable(f.id, m.x, m.y, s.x, s.y)) { reach = true; strength = Math.max(strength, power.get(m.id) ?? 0); }
      }
      out.push({ s, o, dist, defense: estDefense(w, s), strength, reach });
    }
  }
  return out.sort((a, b) => Number(b.reach) - Number(a.reach) || a.dist - b.dist);
}

// ─── the spymaster ──────────────────────────────────────────────────────────
export function spySkill(c: Citizen): number {
  return clamp(0.2 + c.traits.int * 0.35 + c.skills.lore / 250 + c.skills.lead / 400 + Math.min(1, c.renown / 100) * 0.15, 0.1, 0.9);
}
export function spymasterOf(w: World, f: Faction): Citizen | undefined {
  const id = f.decree?.spymaster;
  const c = id !== undefined ? w.cById.get(id) : undefined;
  return c && c.faction === f.id ? c : undefined;
}
export function spymasterCandidates(w: World, f: Faction, n = 8): Citizen[] {
  const out: Citizen[] = [];
  for (const s of f._settlements ?? []) for (const c of s._res ?? []) {
    if (c.faction !== f.id || c.prof === 'child' || c.id === f.ruler || c.jailUntil > w.tick || c.army !== undefined || w.ageOf(c) < 18) continue;
    if (w.ext.plots.some((p) => p.faction === f.id && p.leader === c.id)) continue; // a plotter will not be offered, though one may hide among the rest
    out.push(c);
  }
  return out.sort((a, b) => spySkill(b) - spySkill(a) || a.id - b.id).slice(0, n);
}

/**
 * Each season the spymaster watches the court. A plot is found with a chance that grows with the
 * spymaster's skill and the plot's size; once found, more of its members come to light over time.
 * Only true members are ever reported.
 */
function spymasterWatch(w: World, f: Faction, P: PlayerLife) {
  const d = f.decree!;
  const sm = spymasterOf(w, f);
  if (d.spymaster !== undefined && !sm) {
    const was = w.cById.get(d.spymaster) ?? w.archive.get(d.spymaster);
    deed(w, P, `Lost the spymaster ${was ? name(was) : ''}${w.cById.has(d.spymaster) ? ', who left the realm' : ', who died'}; the court is unwatched${d.networks?.length ? ', and the agents abroad, unpaid and unled, scatter' : ''}.`);
    d.spymaster = undefined;
    d.intel = [];
    if (d.networks) d.networks = [];
    if (P.cool?.spymaster !== undefined) delete P.cool.spymaster; // the post is empty, not traded: it may be filled at once
    return;
  }
  if (!sm) return;
  const skill = spySkill(sm);
  if (d.networks?.length) watchAbroad(w, f, P, d, sm, skill);
  const r = w.rng;
  const live = new Set(w.ext.plots.filter((p) => p.faction === f.id).map((p) => p.id));
  d.intel = (d.intel ?? []).filter((x) => live.has(x.plot));
  for (const p of w.ext.plots) {
    if (p.faction !== f.id) continue;
    const lead = w.cById.get(p.leader);
    if (!lead || lead.faction !== f.id) { d.intel = d.intel.filter((x) => x.plot !== p.id); continue; } // dead with its leader: nothing to report
    let intel = d.intel.find((x) => x.plot === p.id);
    if (!intel) {
      if (!r.chance(clamp(skill * (0.3 + p.members.length * 0.04), 0, 0.85))) continue;
      intel = { plot: p.id, leader: p.leader, known: [p.leader], found: w.tick, seen: w.tick, strength: 0, loyal: 0, aim: p.aim };
      d.intel.push(intel);
      deed(w, P, `🗝 ${name(sm)} uncovered a conspiracy against you, led by ${name(lead)}.`);
    }
    // more names come to light, of those still living in the realm
    const living = (id: number) => w.cById.get(id)?.faction === f.id;
    for (const id of p.members) if (!intel.known.includes(id) && living(id) && r.chance(skill * 0.5)) intel.known.push(id);
    intel.known = intel.known.filter((id) => p.members.includes(id) && living(id));
    intel.leader = p.leader;
    intel.strength = Math.round(plotStrength(w, p as Plot) * 10) / 10;
    intel.loyal = Math.round(loyalStrength(w, f) * 10) / 10;
    intel.seen = w.tick;
  }
}

// ─── the spymaster abroad ───────────────────────────────────────────────────
export const NETWORKS_MAX = 2;
export const NETWORK_COST = 60; // coins from the capital to set agents up in a court
export const NETWORK_UPKEEP = 15; // coins from the capital each season to keep them
export const NETWORK_CUNNING = 0.2; // agents in place make a mission of spies harder to catch
/** Chance a court's agents learn a given thing in a season. */
export const learnChance = (skill: number) => clamp(0.35 + skill * 0.6, 0.35, 0.9);
/** Chance a network is uncovered in a season. */
export const caughtChance = (w: World, o: Faction, skill: number) => clamp(0.06 + vigilanceOf(w, o) * 0.15 - skill * 0.08, 0.03, 0.25);
/** Chance an agent carrying coins to plotters is taken. */
export const courierCaught = (w: World, o: Faction, skill: number) => clamp(0.15 + vigilanceOf(w, o) * 0.25 - skill * 0.15, 0.05, 0.4);
export function networkIn(f: Faction, o: number): Network | undefined { return f.decree?.networks?.find((n) => n.fac === o); }

function placeNetwork(w: World, f: Faction, d: NonNullable<Faction['decree']>, fac: number, on: boolean): Result {
  const o = w.fById.get(fac);
  const net = networkIn(f, fac);
  if (!on) {
    if (!net) return no('You keep no agents there.');
    d.networks = d.networks!.filter((n) => n !== net);
    return { ok: true, msg: `Called the agents home from the ${o?.name ?? 'court'}.` };
  }
  if (!o || !alive(o) || o === f) return no('There is no such realm.');
  const sm = spymasterOf(w, f);
  if (!sm) return no('Only a spymaster can set agents in a foreign court; name one first.');
  if (net) return no(`You already keep agents in the ${o.name}.`);
  if ((d.networks?.length ?? 0) >= NETWORKS_MAX) return no(`Your spymaster can run agents in ${NETWORKS_MAX} courts at most; call one home first.`);
  const cap = w.sById.get(f.capital);
  if (!cap || cap.treasury < NETWORK_COST) return no(`Setting agents in a court costs ${NETWORK_COST} coins from the capital's treasury.`);
  cap.treasury -= NETWORK_COST;
  book(cap, 'tribute', -NETWORK_COST);
  (d.networks ??= []).push({ fac: o.id, since: w.tick, plots: [], warned: [] });
  return { ok: true, msg: `${name(sm)} set agents in the court of the ${o.name} for ${NETWORK_COST} coins (${NETWORK_UPKEEP} each season). Their first report comes at the turn of the season.` };
}

/**
 * Each season every network reports what it could learn, true on that day, or is found out.
 * Agents never invent: a figure not learned this season keeps its older date.
 */
export function watchAbroad(w: World, f: Faction, P: PlayerLife, d: NonNullable<Faction['decree']>, sm: Citizen, skill: number) {
  const r = w.rng;
  const cap = w.sById.get(f.capital);
  const keep: Network[] = [];
  for (const net of d.networks ?? []) {
    const o = w.fById.get(net.fac);
    if (!o || !alive(o)) { deed(w, P, `The agents in a fallen court came home.`); continue; }
    if (!cap || cap.treasury < NETWORK_UPKEEP) { deed(w, P, `The agents in the ${o.name} went unpaid and scattered.`); continue; }
    cap.treasury -= NETWORK_UPKEEP;
    book(cap, 'tribute', -NETWORK_UPKEEP);
    if (r.chance(caughtChance(w, o, skill))) {
      const rel = ensureRelation(w, o, f);
      rel.opinion = clamp(rel.opinion - 15, -100, 100);
      rel.incidents += 1;
      const capO = w.sById.get(o.capital);
      w.log('politics', 3, `🕵️ A ring of spies of the ${f.name} was uncovered in ${capO?.name ?? 'the capital'} of the ${o.name}.`, { fac: o.id, set: o.capital });
      deed(w, P, `🗝 Our agents in the ${o.name} were uncovered; their court is angered.`);
      continue;
    }
    keep.push(net);
    const learn = () => r.chance(learnChance(skill));
    const t = w.tick;
    if (learn()) net.armies = { t, list: w.armies.filter((a) => a.faction === o.id).map((a) => ({ id: a.id, soldiers: a.soldiers.length, from: a.from, target: a.target, targetFac: a.enemyFaction, state: a.state })) };
    if (learn()) net.soldiers = { t, n: (o._settlements ?? []).reduce((a, s) => a + (s._soldiers ?? 0), 0) };
    if (learn()) { const c = w.sById.get(o.capital); net.treasury = { t, capital: Math.round(c?.treasury ?? 0), total: Math.round((o._settlements ?? []).reduce((a, s) => a + s.treasury, 0)) }; }
    if (learn()) net.opinion = { t, v: Math.round(o.relations[f.id]?.opinion ?? 0) };
    if (learn()) { const rl = w.cById.get(o.ruler); if (rl) net.ruler = { t, id: rl.id, age: Math.floor(w.ageOf(rl)), health: Math.round(rl.health * 100) / 100, heir: o.decree?.heir }; }
    // an army marching on one of our towns is worth a warning, once
    for (const a of net.armies?.t === t ? net.armies.list : []) {
      const s = w.sById.get(a.target);
      if (a.state !== 'march' || !s || s.faction !== f.id || net.warned.includes(a.id)) continue;
      net.warned.push(a.id);
      deed(w, P, `🗝 Our agents in the ${o.name} warn: an army of ${a.soldiers} marches from ${w.sById.get(a.from)?.name ?? 'their lands'} on ${s.name}.`);
    }
    net.warned = net.warned.filter((id) => w.armies.some((a) => a.id === id));
    // conspiracies against their ruler, found as the spymaster finds them at home, a little harder
    const live = new Set(w.ext.plots.filter((p) => p.faction === o.id).map((p) => p.id));
    net.plots = net.plots.filter((x) => live.has(x.plot));
    for (const p of w.ext.plots) {
      if (p.faction !== o.id) continue;
      const lead = w.cById.get(p.leader);
      if (!lead || lead.faction !== o.id) { net.plots = net.plots.filter((x) => x.plot !== p.id); continue; }
      let x = net.plots.find((q) => q.plot === p.id);
      if (!x) {
        if (!r.chance(clamp(skill * (0.2 + p.members.length * 0.04), 0, 0.7))) continue;
        x = { plot: p.id, leader: p.leader, known: [p.leader], found: t, seen: t, strength: 0, loyal: 0, aim: p.aim };
        net.plots.push(x);
        deed(w, P, `🗝 Our agents in the ${o.name} found a conspiracy against ${name(w.cById.get(o.ruler) ?? lead)}, led by ${name(lead)}.`);
      }
      for (const id of p.members) if (!x.known.includes(id) && w.cById.get(id)?.faction === o.id && r.chance(skill * 0.4)) x.known.push(id);
      x.known = x.known.filter((id) => p.members.includes(id) && w.cById.get(id)?.faction === o.id);
      x.leader = p.leader;
      x.strength = Math.round(plotStrength(w, p) * 10) / 10;
      x.loyal = Math.round(loyalStrength(w, o) * 10) / 10;
      x.seen = t;
    }
  }
  d.networks = keep;
}

/** Send coins to the leader of a plot the agents found abroad. The courier may be taken. */
function abetPlot(w: World, P: PlayerLife, f: Faction, d: NonNullable<Faction['decree']>, fac: number, plotId: number, amt: number): Result {
  const o = w.fById.get(fac);
  const net = networkIn(f, fac);
  const x = net?.plots.find((q) => q.plot === plotId);
  const p = w.ext.plots.find((q) => q.id === plotId && q.faction === fac);
  if (!o || !net || !x) return no('Your agents know of no such conspiracy.');
  const lead = p && w.cById.get(p.leader);
  if (!p || !lead || lead.faction !== o.id) return no('That conspiracy has come to an end.');
  const sm = spymasterOf(w, f);
  if (!sm) return no('Without a spymaster there is nobody to carry the coins.');
  const cap = w.sById.get(f.capital);
  amt = Math.round(amt);
  if (amt < 20) return no('Send at least 20 coins: less buys nothing.');
  if (!cap || cap.treasury < amt) return no(`The capital's treasury holds ${Math.floor(cap?.treasury ?? 0)} coins.`);
  const left = cooling(P, `abet:${plotId}`, w, 30);
  if (left) return no(`Coins went to these plotters lately; send more in ${left} days.`);
  setCool(P, `abet:${plotId}`, w);
  cap.treasury -= amt;
  book(cap, 'tribute', -amt);
  if (w.rng.chance(courierCaught(w, o, spySkill(sm)))) {
    const rel = ensureRelation(w, o, f);
    rel.opinion = clamp(rel.opinion - 25, -100, 100);
    rel.incidents += 2;
    w.log('politics', 3, `🕵️ An agent of the ${f.name} was taken in the ${o.name} carrying ${amt} coins for conspirators.`, { fac: o.id, set: o.capital });
    return { ok: true, msg: `The courier was taken with the ${amt} coins; the ${o.adjective} court knows someone pays its enemies, and that it was you. The plot goes on, unaided.` };
  }
  lead.wealth += amt;
  (p.backers ??= []).push({ fac: f.id, coins: amt, t: w.tick });
  x.strength = Math.round(plotStrength(w, p) * 10) / 10;
  return { ok: true, msg: `${amt} coins reached ${name(lead)}. Their conspiracy is now ${x.strength} strong against ${x.loyal} loyal (backing worth ${Math.round(backing(p) * 10) / 10}). If it fails, the coins may be traced to you; if it wins, its leader will remember.` };
}

function clearOffer(d: NonNullable<Faction['decree']>, from: number, kind: 'peace' | 'alliance') {
  if (d.offers) d.offers = d.offers.filter((x) => !(x.from === from && x.kind === kind));
}

function formAlliance(w: World, a: Faction, b: Faction) {
  const r = ensureRelation(w, a, b), t = ensureRelation(w, b, a);
  r.state = t.state = 'alliance';
  r.since = t.since = w.tick;
  w.log('politics', 3, `🤝 The ${a.name} and the ${b.name} forged an alliance.`, { fac: a.id, set: a.capital });
  w.hist(a, `Allied with the ${b.name}`);
  w.hist(b, `Allied with the ${a.name}`);
}

// ─── each day ───────────────────────────────────────────────────────────────
/** Keep the throne's affairs current: stale proposals lapse, and a lost throne is recorded with its cause. */
export function rulerTick(w: World) {
  const P = w.ext.player;
  if (!P || P.realm === undefined || w.ext.mode !== 'ruler') return;
  const f = w.fById.get(P.realm);
  const held = w.playerRealm();
  if (held && f === held) {
    const d = f.decree;
    if (d?.offers?.length) d.offers = d.offers.filter((o) => {
      const r = f.relations[o.from];
      return w.tick - o.t < 90 && !!r && (o.kind === 'peace' ? r.state === 'war' : r.state === 'peace');
    });
    // an order to march on a town lapses once it is taken or the war is over
    if (d?.target !== undefined) {
      const s = w.sById.get(d.target);
      if (!s || f.relations[s.faction]?.state !== 'war') d.target = undefined;
    }
    // generals who died or left the realm are struck from the roll
    if (d?.generals?.length) {
      const gone = d.generals.filter((id) => w.cById.get(id)?.faction !== f.id);
      for (const id of gone) {
        const c = w.cById.get(id), was = c ?? w.archive.get(id);
        deed(w, P, `Lost General ${was ? name(was) : 'unknown'}, ${c ? 'who left the realm' : 'who died'}.`);
      }
      if (gone.length) d.generals = d.generals.filter((id) => !gone.includes(id));
    }
    if (d && w.tick % 30 === 0) spymasterWatch(w, f, P);
    return;
  }
  // the throne is lost: find out how, from what the world recorded
  let how = 'lost the throne';
  let ev: number | undefined;
  if (P.cit < 0) how = P.ended ? `died (${P.ended.cause})` : 'died';
  else if (!f || f.dead) how = 'the realm itself fell';
  else {
    // the realm's own record first; failing that, what befell the ruler or their town (a conquest is logged
    // under the conqueror: "Sapaiost has fallen to the …", and its people, the ruler among them, are theirs now)
    const home = w.cById.get(P.cit)?.home;
    const about = (e: (typeof w.events)[number]) => e.fac === f.id ? 2 : e.cit === P.cit || (home !== undefined && home >= 0 && e.set === home) ? 1 : 0;
    let best = 0;
    for (let i = w.events.length - 1; i >= 0; i--) {
      const e = w.events[i];
      if (e.t < Math.max(P.since, w.tick - 2)) break; // only what happened as the throne was lost
      if ((e.cat !== 'politics' && e.cat !== 'war') || e.imp < 4) continue;
      const k = about(e);
      if (k > best) { how = e.txt; ev = e.id; best = k; }
      if (best === 2) break;
    }
  }
  P.fell = { t: w.tick, realm: P.realm, how, ev };
  P.realm = undefined;
}
