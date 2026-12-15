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
import type { BuildingType, Citizen, Faction, PlayerLife, Settlement, SuccessionLaw } from './types';
import { DAYS_PER_YEAR } from './types';
import { BUDGET_LINES, type Budget } from './budget';
import { BUILDINGS, buildBlocked } from './economy';
import { book } from './finance';
import { adjustRel } from './citizens';
import { declareWar, ensureRelation, govForm, landHunger, makePeace } from './politics';
import { LAW_TEXT, lawOf, regimeSupport, spyOn } from './statecraft';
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
  | { k: 'war'; fac: number } | { k: 'peace'; fac: number; tribute: boolean } | { k: 'answer'; fac: number; kind: 'peace' | 'alliance'; yes: boolean }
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
      const r = spyOn(w, f, o);
      return { ok: true, msg: r.caught ? `${r.txt} The ${o.adjective} are furious.` : r.txt };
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
    return;
  }
  // the throne is lost: find out how, from what the world recorded
  let how = 'lost the throne';
  let ev: number | undefined;
  if (P.cit < 0) how = P.ended ? `died (${P.ended.cause})` : 'died';
  else if (!f || f.dead) how = 'the realm itself fell';
  else {
    for (let i = w.events.length - 1; i >= 0; i--) {
      const e = w.events[i];
      if (e.t < Math.max(P.since, w.tick - 2)) break; // only what happened as the throne was lost
      if (e.fac === f.id && (e.cat === 'politics' || e.cat === 'war') && e.imp >= 4) { how = e.txt; ev = e.id; break; }
    }
  }
  P.fell = { t: w.tick, realm: P.realm, how, ev };
  P.realm = undefined;
}
