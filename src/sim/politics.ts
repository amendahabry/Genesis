import { clamp } from '../core/util';
import type { World } from './world';
import {
  type Army, type Citizen, type Faction, type Relation, type Settlement, DAYS_PER_YEAR,
  warlike,
} from './types';
import { availableTechs, computeFx, eraOf, ERAS, TECH_BY_ID } from './tech';
import { driftLanguage, peopleName } from './names';
import { adjustRel } from './citizens';
import { relocate } from './society';
import { hasB, countB, setWorkTile } from './economy';
import { book } from './finance';
import { installRuler, successorByLaw, lawOf, noteClaims, statecraftTick } from './statecraft';
import { openWarRecord, recordBattle, recordConquest, closeWarRecord, closeWarsOf, snapshotCulture } from './history';

export function ensureRelation(w: World, a: Faction, b: Faction): Relation {
  let r = a.relations[b.id];
  if (!r) {
    r = { opinion: a.parent === b.id || b.parent === a.id ? 10 : 0, state: 'peace', since: w.tick, warScore: 0, casualties: 0, incidents: 0 };
    a.relations[b.id] = r;
  }
  return r;
}

const alive = (f: Faction) => !f.dead;

// ─── titles ──────────────────────────────────────────────────────────────────
const RANKS: [string, string][] = [['Chief', 'Chieftess'], ['Prince', 'Princess'], ['King', 'Queen'], ['Emperor', 'Empress']];
function rankOf(f: Faction): number {
  const n = f._settlements?.length ?? 0;
  return n >= 8 ? 3 : n >= 4 ? 2 : n >= 2 ? 1 : 0;
}
/** Form of government: fixed once established, changed only by reform or revolution (statecraft.ts). */
export function govForm(f: Faction): 'monarchy' | 'republic' | 'theocracy' {
  if (f.form === 'monarchy' || f.form === 'republic' || f.form === 'theocracy') return f.form;
  if (f.culture.piety > 0.72 && f.religion >= 0) return 'theocracy';
  if (f.culture.collectivism > 0.62 && f.culture.tradition < 0.4) return 'republic';
  return 'monarchy';
}
export function rulerTitle(f: Faction, sex: 0 | 1): string {
  const form = govForm(f);
  if (form === 'republic') return rankOf(f) >= 2 ? 'Consul' : 'Elder';
  if (form === 'theocracy') return rankOf(f) >= 2 ? 'High Prophet' : 'High Priest' + (sex === 0 ? 'ess' : '');
  return RANKS[rankOf(f)][sex === 1 ? 0 : 1];
}
function factionName(f: Faction): string {
  const root = f.root ?? f.name;
  const form = govForm(f);
  const rank = rankOf(f);
  const era = eraOf(f.techs);
  if (form === 'republic') return rank >= 2 ? `${root} Republic` : rank === 1 ? `${root} League` : era >= 2 ? `Free City of ${root}` : `${root} Commune`;
  if (form === 'theocracy') return rank >= 2 ? `Holy ${root}` : `${root} Theocracy`;
  if (rank === 3) return `${root} Empire`;
  if (rank === 2) return f.culture.militarism > 0.65 ? `${root} Dominion` : `Kingdom of ${root}`;
  if (rank === 1) return era >= 1 ? `Principality of ${root}` : `${root} Chiefdom`;
  return era >= 2 ? `City of ${root}` : `${root} Tribe`;
}

function updateTitles(w: World) {
  for (const c of w.citizens) if (c.title) c.title = undefined;
  for (const f of w.factions) {
    if (!alive(f)) continue;
    const r = w.cById.get(f.ruler);
    if (r) {
      f.rulerTitle = rulerTitle(f, r.sex);
      r.title = `${f.rulerTitle} of ${f.root ?? f.name}`;
    }
    f.form ??= govForm(f);
    // names only change on real growth (or a change of government), not every border flicker
    const rank = rankOf(f);
    if (rank > (f.rank ?? 0) || rank < (f.rank ?? 0) - 1) { f.rank = rank; renameFaction(w, f); }
  }
  for (const s of w.settlements) {
    const L = w.cById.get(s.leader);
    if (L && !L.title) L.title = `Governor of ${s.name}`;
  }
}

export function renameFaction(w: World, f: Faction) {
  const nn = factionName(f);
  if (nn !== f.name && f._settlements?.length) {
    w.log('politics', 4, `The ${f.name} proclaims itself the ${nn}.`, { fac: f.id, set: f.capital });
    w.hist(f, `Became the ${nn}`);
    f.name = nn;
  }
  const r = w.cById.get(f.ruler);
  if (r) { f.rulerTitle = rulerTitle(f, r.sex); r.title = `${f.rulerTitle} of ${f.root ?? f.name}`; }
}

// ─── leaders ─────────────────────────────────────────────────────────────────
function leaderScore(w: World, c: Citizen) {
  const age = w.ageOf(c);
  return c.renown + c.traits.cha * 40 + c.skills.lead * 0.5 + c.traits.amb * 15 + c.traits.int * 10 + (age > 25 && age < 65 ? 10 : 0) + w.rng.range(0, 8);
}

function heirOf(w: World, prevId: number, pool: Citizen[]): Citizen | undefined {
  const prev = w.cById.get(prevId) ?? w.archive.get(prevId);
  if (!prev) return;
  const kids = (prev.children ?? []).map((id) => w.cById.get(id)).filter((k): k is Citizen => !!k && pool.includes(k) && w.ageOf(k) >= 16);
  kids.sort((a, b) => a.born - b.born);
  return kids[0];
}

export function chooseLeader(w: World, s: Settlement) {
  const f = w.fById.get(s.faction);
  if (f && f.capital === s.id && w.cById.has(f.ruler)) {
    s.leader = f.ruler;
    return;
  }
  const pool = (s._res ?? []).filter((c) => c.prof !== 'child' && w.ageOf(c) >= 18 && c.army === undefined);
  if (!pool.length) { s.leader = -1; return; }
  let pick: Citizen | undefined;
  if (f && f.culture.tradition > 0.5) pick = heirOf(w, s.leader, pool);
  if (!pick) {
    let bs = -Infinity;
    for (const c of pool) { const sc = leaderScore(w, c); if (sc > bs) { bs = sc; pick = c; } }
  }
  if (!pick) return;
  s.leader = pick.id;
  pick.renown += 10;
  pick.skills.lead = Math.min(100, pick.skills.lead + 5);
  pick.title = `Governor of ${s.name}`;
  w.hist(pick, `Became governor of ${s.name}`, 'title');
  w.remember(pick, { k: 'promoted', v: 0.6, w: 0.7, set: s.id, txt: `Chosen to lead ${s.name}` });
  w.log('politics', 2, `${pick.name} ${pick.surname} now governs ${s.name}.`, { cit: pick.id, set: s.id, fac: s.faction });
}

function succession(w: World, f: Faction) {
  const prevId: number = f.succession ?? -1;
  f.succession = undefined;
  let cap = w.sById.get(f.capital);
  if (!cap || cap.faction !== f.id) {
    cap = f._settlements!.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
    if (!cap) return;
    f.capital = cap.id;
  }
  // never the one the throne passes from: dead, gone from the realm, or (alive and here) one who gave it up
  const pool = w.citizens.filter((c) => c.faction === f.id && c.home >= 0 && c.prof !== 'child' && w.ageOf(c) >= 16 && c.migration === undefined && c.id !== prevId);
  if (!pool.length) return;
  const form = govForm(f);
  // score once per candidate (leaderScore draws from the RNG)
  const scores = new Map<number, number>();
  for (const c of pool) scores.set(c.id, leaderScore(w, c) + (c.home === cap.id ? 10 : 0) + (form === 'theocracy' ? c.faith * 30 + (c.prof === 'priest' ? 25 : 0) : 0));
  const score = (c: Citizen) => scores.get(c.id) ?? 0;
  let best: Citizen | undefined, bs = -Infinity;
  for (const c of pool) { const sc = score(c); if (sc > bs) { bs = sc; best = c; } }
  const chosen = successorByLaw(w, f, prevId, pool, score);
  const lawful = chosen?.c;
  let how = chosen?.how ?? 'acclaimed';
  // an heir by birth may be contested
  const heir = lawOf(f) === 'primogeniture' ? lawful : undefined;
  let ruler = lawful ?? best!;
  // a powerful rival may contest an heir
  if (heir && best && best !== heir && best.traits.amb > 0.7 && best.renown > heir.renown + 15 && (best.rel.get(heir.id) ?? 0) < 10) {
    const p = 0.35 + best.traits.agg * 0.3 - f.culture.tradition * 0.3;
    if (w.rng.chance(p)) {
      w.log('politics', 4, `Succession crisis! ${best.name} ${best.surname} seized power from the heir ${heir.name} in the ${f.name}.`, { cit: best.id, fac: f.id, set: cap.id });
      how = 'seized from the rightful heir';
      w.ext.claims.push({ claimant: heir.id, on: f.id, since: w.tick });
      w.remember(heir, { k: 'exile', v: -0.9, w: 1.2, who: best.id, txt: `Robbed of the throne by ${best.name} ${best.surname}` });
      adjustRel(heir, best.id, -80);
      heir.goal = { k: 'power', since: w.tick, progress: 0 };
      ruler = best;
      cap.unrest = Math.min(1, cap.unrest + 0.3);
    }
  }
  installRuler(w, f, ruler, how, cap);
  const prev = w.archive.get(prevId) ?? w.cById.get(prevId);
  w.log('politics', 4, `${ruler.name} ${ruler.surname} becomes ${f.rulerTitle} of the ${f.name}${prev ? `, succeeding ${prev.name}` : ''} (${how}).`, { cit: ruler.id, fac: f.id, set: cap.id });
  noteClaims(w, f, prevId, ruler);
}

// ─── research ────────────────────────────────────────────────────────────────
function research(w: World, f: Faction) {
  const fx = w.fxOf(f.id);
  f.research.progress += (f._pop ?? 0) * 0.002 * fx.research;
  if (!f.research.tech || f.techs.includes(f.research.tech)) pickResearch(w, f);
  const t = f.research.tech ? TECH_BY_ID[f.research.tech] : undefined;
  if (!t) return;
  if (f.research.progress >= t.cost) {
    f.research.progress -= t.cost;
    const first = !w.factions.some((o) => o !== f && o.techs.includes(t.id));
    f.techs.push(t.id);
    f._techFx = computeFx(f.techs);
    w.totals.techs++;
    // credit an inventor
    const scholars = w.citizens.filter((c) => c.faction === f.id && c.prof === 'scholar');
    const inventor = scholars.length ? scholars.reduce((a, b) => (b.skills.lore + b.traits.int * 50 > a.skills.lore + a.traits.int * 50 ? b : a)) : undefined;
    const prevEra = eraOf(f.techs.filter((x) => x !== t.id));
    if (inventor) {
      inventor.renown += first ? 35 : 12;
      w.hist(inventor, `${first ? 'Invented' : 'Mastered'} ${t.name}`, 'deed');
    }
    w.log('discovery', first ? 4 : 3, `${t.icon} The ${f.name} ${first ? 'discovered' : 'learned'} ${t.name}${inventor ? ` thanks to the scholar ${inventor.name} ${inventor.surname}` : ''}.${first ? ' A first in the world!' : ''}`, { fac: f.id, set: f.capital, cit: inventor?.id });
    w.hist(f, `Learned ${t.name}`);
    if (t.era > prevEra) {
      w.log('discovery', 4, `The ${f.name} enters the ${ERAS[t.era]}.`, { fac: f.id, set: f.capital });
      w.hist(f, `Entered the ${ERAS[t.era]}`);
    }
    pickResearch(w, f);
  }
}

function pickResearch(w: World, f: Faction) {
  const opts = availableTechs(f.techs);
  if (!opts.length) { f.research.tech = null; return; }
  const famine = (f._settlements ?? []).some((s) => s.famine > 0.15);
  const atWar = Object.values(f.relations).some((r) => r.state === 'war');
  const plague = (f._settlements ?? []).some((s) => s.plagues.length > 0);
  const ruler = w.cById.get(f.ruler);
  const pick = w.rng.weighted(opts, (t) => {
    let wt = 1 / Math.sqrt(t.cost);
    const fx = t.fx;
    if (famine && (fx.food || fx.fertRegen)) wt *= 3;
    if (atWar && (fx.war || fx.defense)) wt *= 2.5;
    if (plague && (fx.plague || fx.health)) wt *= 3;
    if (fx.war) wt *= 0.6 + f.culture.militarism;
    if (fx.research) wt *= 0.7 + f.culture.openness * 0.6 + (ruler ? ruler.traits.int * 0.4 : 0);
    if (fx.trade) wt *= 0.6 + f.culture.openness;
    if (fx.stability) wt *= 0.6 + f.culture.tradition;
    if (fx.sailing) wt *= 0.5 + f.culture.openness;
    return wt;
  });
  f.research.tech = pick?.id ?? null;
}

// ─── strength ────────────────────────────────────────────────────────────────
export function soldierPower(w: World, c: Citizen) {
  return (0.5 + c.skills.war / 100) * (0.6 + c.traits.str * 0.6) * (0.4 + c.health * 0.6) * w.fxOf(c.faction).war;
}

// ─── generals ────────────────────────────────────────────────────────────────
// Only a player ruler names generals, so armies of other realms have none and
// fight exactly as before. A general's command multiplies the side's strength:
// a gifted one is worth up to 30% more, a poor one costs up to 12%. Measured over
// twelve 20-year worlds, the best three a realm can name average 0.33 (factor 1.06).
export const GENERALS_MAX = 3;
/** How well a person commands (0..1): war, leadership, wits and renown. */
export function commandOf(c: Citizen): number {
  return clamp(0.1 + (c.skills.war / 100) * 0.4 + (c.skills.lead / 100) * 0.3 + c.traits.int * 0.15 + Math.min(1, c.renown / 80) * 0.1, 0.05, 0.95);
}
/** Command at which a general neither helps nor hinders: about the realm's most able soldier, untested. */
export const COMMAND_PAR = 0.25;
export const GENERAL_RISK = 1 / 3;
export function commandFactor(cmd: number): number { return clamp(1 + 0.8 * (cmd - COMMAND_PAR), 0.88, 1.3); }
/** The realm's named generals still alive and in the realm. */
export function generalsOf(w: World, f: Faction): Citizen[] {
  return (f.decree?.generals ?? []).map((id) => w.cById.get(id)).filter((c): c is Citizen => !!c && c.faction === f.id);
}
/** A general at home in the town, ready to lead its defence. */
function defendingGeneral(w: World, s: Settlement): Citizen | undefined {
  const f = w.fById.get(s.faction);
  if (!f?.decree?.generals?.length) return undefined;
  return generalsOf(w, f).filter((c) => c.home === s.id && c.army === undefined && c.jailUntil <= w.tick && c.health > 0.3).sort((a, b) => commandOf(b) - commandOf(a) || a.id - b.id)[0];
}
/** The general leading an army, if still with it. */
export function armyGeneral(w: World, a: Army): Citizen | undefined {
  return a.general !== undefined && a.soldiers.includes(a.general) ? w.cById.get(a.general) : undefined;
}

/** The two sides' strength at a town and the attacker's chance, generals included. */
export function battleOdds(w: World, a: Army, s: Settlement) {
  const att = a.soldiers.map((id) => w.cById.get(id)!).filter(Boolean);
  const defenders = (s._res ?? []).filter((c) => c.prof === 'soldier' && c.army === undefined);
  const militia = (s._res ?? []).filter((c) => c.prof !== 'soldier' && c.prof !== 'child' && c.prof !== 'elder' && c.army === undefined && c.traits.agg > 0.45);
  const attGen = armyGeneral(w, a), defGen = defendingGeneral(w, s);
  let attP = att.reduce((x, c) => x + soldierPower(w, c), 0);
  if (attGen) attP *= commandFactor(commandOf(attGen));
  const walls = countB(s, 'walls');
  let defP = (defenders.reduce((x, c) => x + soldierPower(w, c), 0) + militia.length * 0.25) * (1 + walls * 0.5 * w.fxOf(s.faction).defense);
  if (defGen) defP *= commandFactor(commandOf(defGen));
  const pWin = Math.pow(attP, 1.5) / (Math.pow(attP, 1.5) + Math.pow(defP + 0.1, 1.5));
  return { att, defenders, militia, attP, defP, pWin, attGen, defGen };
}

function factionMilitary(w: World, f: Faction): number {
  let m = 0;
  for (const s of f._settlements ?? []) m += (s._soldiers ?? 0) * 1.2 * w.fxOf(f.id).war + (s._adults ?? 0) * 0.12;
  for (const a of w.armies) if (a.faction === f.id) m += a.soldiers.length * 1.2 * w.fxOf(f.id).war;
  return m;
}

// ─── diplomacy ───────────────────────────────────────────────────────────────

function cultureSim(a: Faction, b: Faction) {
  const ca = a.culture, cb = b.culture;
  return 1 - (Math.abs(ca.collectivism - cb.collectivism) + Math.abs(ca.militarism - cb.militarism) + Math.abs(ca.tradition - cb.tradition) + Math.abs(ca.piety - cb.piety) + Math.abs(ca.openness - cb.openness)) / 5;
}

function rulerAgg(w: World, f: Faction) { return w.cById.get(f.ruler)?.traits.agg ?? 0.5; }

/** How badly a people needs more land: crowding, hunger, nowhere left to settle. */
export function landHunger(w: World, f: Faction): number {
  let h = 0, n = 0;
  for (const s of f._settlements ?? []) {
    const pop = s._pop ?? 0;
    if (!pop) continue;
    const tiles = s._tiles?.length ?? 1;
    h += Math.max(0, pop / (tiles * 0.8) - 0.6) + s.famine * 1.5 + (s.noSite ? 0.4 : 0);
    n++;
  }
  return n ? Math.min(1.5, h / n) : 0;
}

function grudge(w: World, f: Faction, other: Faction) {
  const r = w.cById.get(f.ruler);
  if (!r) return 0;
  let g = 0;
  for (const m of r.mem) if (m.fac === other.id && m.v < 0) g += -m.v * Math.min(1.5, m.w);
  return g;
}

export function declareWar(w: World, a: Faction, b: Faction, reason: string, causes: number[] = []) {
  const ra = ensureRelation(w, a, b), rb = ensureRelation(w, b, a);
  ra.state = rb.state = 'war';
  ra.since = rb.since = w.tick;
  ra.warScore = rb.warScore = 0;
  ra.casualties = rb.casualties = 0;
  ra.opinion = Math.min(ra.opinion, -40);
  rb.opinion = Math.min(rb.opinion, -50);
  w.totals.wars++;
  const cap = w.sById.get(b.capital);
  const ev = w.log('war', 5, `⚔️ The ${a.name} declared war on the ${b.name}${reason ? ` (${reason})` : ''}.`, { fac: a.id, set: b.capital, x: cap?.x, y: cap?.y, causes });
  w.note(`war:${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`, ev);
  openWarRecord(w, a, b, reason, ev, causes);
  w.hist(a, `Declared war on the ${b.name}`);
  w.hist(b, `Attacked by the ${a.name}`);
  for (const c of w.citizens) {
    if (c.faction === b.id && c.prof !== 'child') w.remember(c, { k: 'war', v: -0.5, w: 0.6, fac: a.id, txt: `The ${a.adjective} attacked our people` });
  }
  // allies honour their pacts
  for (const o of w.factions) {
    if (!alive(o) || o === a || o === b) continue;
    if (o.relations[b.id]?.state === 'alliance' && (o.relations[a.id]?.state ?? 'peace') === 'peace' && (o.relations[a.id]?.opinion ?? 0) < 30) {
      const ro = ensureRelation(w, o, a), ar = ensureRelation(w, a, o);
      ro.state = ar.state = 'war'; ro.since = ar.since = w.tick; ro.warScore = ar.warScore = 0; ro.casualties = ar.casualties = 0;
      const jev = w.log('war', 4, `The ${o.name} honours its alliance and joins the war against the ${a.name}.`, { fac: o.id, set: o.capital, causes: [ev.id] });
      openWarRecord(w, o, a, `honouring the alliance with the ${b.name}`, jev, [ev.id]);
    }
  }
}

export function makePeace(w: World, a: Faction, b: Faction, terms?: { tribute: boolean; note: string }) {
  const ra = a.relations[b.id], rb = b.relations[a.id];
  if (!ra || !rb) return;
  const winner = ra.warScore >= rb.warScore ? a : b;
  const loser = winner === a ? b : a;
  ra.state = rb.state = 'truce';
  ra.since = rb.since = w.tick;
  const wc = w.sById.get(winner.capital), lc = w.sById.get(loser.capital);
  let tribute = 0;
  if (wc && lc && Math.abs(ra.warScore - rb.warScore) > 15 && (terms?.tribute ?? true)) {
    tribute = lc.treasury * 0.35;
    lc.treasury -= tribute;
    wc.treasury += tribute;
    book(lc, 'tribute', -tribute);
    book(wc, 'tribute', tribute);
  }
  const decisive = Math.abs(ra.warScore - rb.warScore) > 15;
  const pev = w.log('war', 4, `🕊️ Peace between the ${a.name} and the ${b.name}.${tribute > 1 ? ` The ${loser.adjective} pay ${Math.round(tribute)} coins in tribute.` : ''}${terms?.note ? ` ${terms.note}` : ''}`, { fac: winner.id, set: winner.capital });
  closeWarRecord(w, a, b, decisive ? winner : undefined, tribute, pev, decisive ? `the ${loser.adjective} sued for peace` : 'both sides made peace, neither victorious');
  w.hist(a, `Made peace with the ${b.name}`);
  w.hist(b, `Made peace with the ${a.name}`);
  // armies go home
  for (const army of w.armies) if ((army.faction === a.id && army.enemyFaction === b.id) || (army.faction === b.id && army.enemyFaction === a.id)) army.state = 'return';
}

/** A town handed from one realm to another by treaty: its people change allegiance and remember it. */
export function cedeTown(w: World, s: Settlement, from: Faction, to: Faction) {
  s.faction = to.id;
  s.conqueredAt = w.tick;
  s.loyalty = 0.35;
  s.unrest = Math.min(1, s.unrest + 0.15);
  s.leader = -1;
  for (const c of s._res ?? []) {
    if (!w.cById.has(c.id)) continue;
    c.faction = to.id;
    w.remember(c, { k: 'conquered', v: -0.5, w: 0.9, fac: to.id, set: s.id, txt: `${s.name} was handed to the ${to.adjective} by treaty` });
  }
  // armies raised there go home to their own realm
  for (const a of w.armies) if (a.from === s.id && a.faction === from.id && from.capital >= 0) a.from = from.capital;
  w.territoryDirty = true;
  w.hist(s, `Ceded by the ${from.name} to the ${to.name}`);
  w.hist(from, `Ceded ${s.name} to the ${to.name}`);
  w.hist(to, `Gained ${s.name} from the ${from.name} by treaty`);
  return w.log('war', 4, `📜 By treaty, ${s.name} passes from the ${from.name} to the ${to.name}.`, { fac: to.id, set: s.id });
}

/** A proposal from another realm to the player's: it waits for an answer instead of being settled by the court. */
function offerToPlayer(w: World, realm: Faction, from: Faction, kind: 'peace' | 'alliance') {
  const d = (realm.decree ??= {});
  const offers = (d.offers ??= []);
  if (offers.some((o) => o.from === from.id && o.kind === kind)) return;
  const ev = w.log('politics', 3, kind === 'peace' ? `🕊️ The ${from.name} sent envoys to the ${realm.name} to sue for peace.` : `🤝 The ${from.name} proposed an alliance to the ${realm.name}.`, { fac: from.id, set: realm.capital });
  offers.push({ from: from.id, kind, t: w.tick, ev: ev.id });
}

function diplomacy(w: World) {
  const live = w.factions.filter(alive);
  const r = w.rng;
  const realm = w.playerRealm(); // the player decides war, peace and alliances for this realm
  // every realm's trade with each other realm, summed once: the same links added in the same order as
  // summing a's towns' links to b's towns one pair at a time (nothing below changes a town's trade or its realm; a union ends the pass)
  const tradeOf = new Map<number, Map<number, number>>();
  for (const a of live) {
    const m = new Map<number, number>();
    for (const s of a._settlements ?? []) for (const k in s.tradeWith) {
      const fb = w.sById.get(+k)?.faction;
      if (fb !== undefined) m.set(fb, (m.get(fb) ?? 0) + s.tradeWith[k]);
    }
    tradeOf.set(a.id, m);
  }
  // a realm's land hunger and strength, worked out once: nothing below changes a town's people, hunger or land,
  // or an army's size or side (a war declared or a peace made changes relations, and armies' orders only)
  const hungerOf = new Map<number, number>(), militaryOf = new Map<number, number>();
  const hungerFor = (f: Faction) => { let v = hungerOf.get(f.id); if (v === undefined) hungerOf.set(f.id, v = landHunger(w, f)); return v; };
  const militaryFor = (f: Faction) => { let v = militaryOf.get(f.id); if (v === undefined) militaryOf.set(f.id, v = factionMilitary(w, f)); return v; };
  for (const a of live) {
    for (const b of live) {
      if (a === b) continue;
      const rel = ensureRelation(w, a, b);
      const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
      const border = w.borders.get(key) ?? 0;
      const capA = w.sById.get(a.capital), capB = w.sById.get(b.capital);
      const d = capA && capB ? Math.hypot(capA.x - capB.x, capA.y - capB.y) : 999;
      if (border === 0 && d > 70 && rel.state === 'peace' && Math.abs(rel.opinion) < 5) continue; // no meaningful contact
      const trade = tradeOf.get(a.id)?.get(b.id) ?? 0;
      const relA = w.religions.find((x) => x.id === a.religion);
      let relig = 0;
      if (a.religion >= 0 && a.religion === b.religion) relig = 15;
      else if (a.religion >= 0 && b.religion >= 0) relig = -3 - (relA?.tenets.zeal ?? 0.5) * 14;
      const near = border > 0 || d < 40;
      const hunger = near ? hungerFor(a) * 30 : 0;
      const mA0 = militaryFor(a), mB0 = militaryFor(b) + 1;
      const opportunism = near && rulerAgg(w, a) > 0.55 && mA0 > mB0 * 1.4 ? (rulerAgg(w, a) - 0.4) * 30 : 0;
      const xeno = (1 - a.culture.openness) * 14;
      const target =
        Math.min(30, trade * 0.02) + relig + (cultureSim(a, b) - 0.75) * 60 - Math.min(40, border * 0.9) - rel.incidents * 5 - hunger - opportunism - xeno +
        (rel.state === 'alliance' ? 15 : 0) - grudge(w, a, b) * 22 + (a.parent === b.id || b.parent === a.id ? 8 : 0) -
        (rel.state === 'war' ? 30 : 0) - (rel.state === 'truce' ? 10 : 0) - Math.max(0, 25 - d) * 0.6 -
        (near ? (warlike(w.settings) - 1) * 14 : 0); // the world's temper: neighbours sour (or soften) toward each other
      rel.opinion = clamp(rel.opinion + (target - rel.opinion) * 0.08 + r.gauss() * 1.5, -100, 100);
      rel.incidents *= 0.96;
      const rulerA = w.cById.get(a.ruler);
      if (!rulerA) continue;
      // border incidents
      if (border > 0 && rel.state !== 'war' && r.chance(Math.min(0.2, border * 0.004 * (0.3 + rulerA.traits.agg) * (1.3 - cultureSim(a, b)) * (1 + hungerFor(a)) * warlike(w.settings)))) {
        rel.incidents += 1;
        const rb = ensureRelation(w, b, a);
        rb.incidents += 1;
        w.log('politics', 2, `Border skirmish between the ${a.adjective} and the ${b.adjective}.`, { fac: a.id, set: b.capital });
      }
      if (rel.state === 'truce' && w.tick - rel.since > DAYS_PER_YEAR * 12) { rel.state = 'peace'; b.relations[a.id].state = 'peace'; }
      if (a === realm) continue; // the player's realm: the throne decides (ruler.ts)
      if (rel.state === 'peace') {
        // war?
        if (rel.opinion < -20) {
          const mA = militaryFor(a), mB = militaryFor(b) + 1;
          const ratio = mA / mB;
          const zeal = relig < 0 ? 1 + (relA?.tenets.zeal ?? 0) - (relA?.tenets.pacifism ?? 0) : 1;
          const hunger = (a._settlements ?? []).some((s) => s.famine > 0.2) ? 1.6 : 1;
          const p = 0.04 * ((-rel.opinion - 15) / 50) * (0.3 + rulerA.traits.agg) * (0.4 + a.culture.militarism) * clamp(ratio - 0.7, 0, 2) * zeal * hunger * Math.pow(warlike(w.settings), 1.3);
          if (r.chance(p)) {
            const reasons: string[] = [];
            if (grudge(w, a, b) > 0.5) reasons.push(`${rulerA.name} remembers old wrongs`);
            if (border > 10) reasons.push('border disputes');
            if (relig < -10) reasons.push('religious zeal');
            if (hunger > 1) reasons.push('hunger for fertile land');
            if (rel.incidents > 2) reasons.push('repeated skirmishes');
            declareWar(w, a, b, reasons.slice(0, 2).join(' and ') || 'ambition');
          }
        } else if (rel.opinion > 50 && (b.relations[a.id]?.opinion ?? 0) > 50 && r.chance(0.04)) {
          if (b === realm) { offerToPlayer(w, b, a, 'alliance'); continue; }
          rel.state = 'alliance';
          b.relations[a.id].state = 'alliance';
          rel.since = w.tick;
          w.log('politics', 3, `🤝 The ${a.name} and the ${b.name} forged an alliance.`, { fac: a.id, set: a.capital });
          w.hist(a, `Allied with the ${b.name}`);
          w.hist(b, `Allied with the ${a.name}`);
        }
      } else if (rel.state === 'alliance') {
        if (rel.opinion < 15) {
          rel.state = 'peace';
          b.relations[a.id].state = 'peace';
          w.log('politics', 3, `The alliance between the ${a.name} and the ${b.name} has dissolved.`, { fac: a.id });
        } else if ((a._settlements?.length ?? 0) <= 2 && (b._pop ?? 0) > (a._pop ?? 0) * 3 && cultureSim(a, b) > 0.75 && a.religion === b.religion && r.chance(0.006 * (1 - rulerA.traits.amb))) {
          unite(w, a, b);
          return;
        }
      } else if (rel.state === 'war') {
        const dur = (w.tick - rel.since) / DAYS_PER_YEAR;
        const weary = rel.casualties / ((a._pop ?? 0) + 1);
        const pPeace = dur < 1 ? 0 : 0.01 + weary * 1.5 + Math.abs(rel.warScore) * 0.002 + rulerA.traits.kind * 0.02 + dur * 0.004;
        if (r.chance(pPeace)) {
          if (b === realm) offerToPlayer(w, b, a, 'peace');
          else makePeace(w, a, b);
        }
      }
    }
  }
}

function unite(w: World, small: Faction, big: Faction) {
  w.log('politics', 5, `The ${small.name} peacefully joined the ${big.name}.`, { fac: big.id, set: small.capital });
  w.hist(big, `Absorbed the ${small.name} by treaty`);
  for (const s of w.settlements) if (s.faction === small.id) { s.faction = big.id; s.loyalty = 0.6; }
  for (const c of w.citizens) if (c.faction === small.id) c.faction = big.id;
  for (const a of w.armies) if (a.faction === small.id) a.faction = big.id;
  for (const m of w.migrations) if (m.faction === small.id) m.faction = big.id;
  killFaction(w, small, 'united');
  w.territoryDirty = true;
}

function killFaction(w: World, f: Faction, how: 'fell' | 'united') {
  f.dead = w.tick;
  closeWarsOf(w, f);
  for (const o of w.factions) {
    const r = o.relations[f.id];
    if (r && r.state === 'war') r.state = 'peace';
  }
  if (how === 'fell') {
    let peak = 0;
    for (const p of w.stats) peak = Math.max(peak, p.facPop[f.id] ?? 0);
    w.log('politics', peak > 40 ? 5 : 3, `The ${f.name} has fallen. Its people are scattered or ruled by others.`, { fac: f.id });
    w.hist(f, 'Fell');
  }
}

// ─── armies & battles ────────────────────────────────────────────────────────
function launchCampaigns(w: World, f: Faction) {
  const enemies = Object.entries(f.relations).filter(([, r]) => r.state === 'war').map(([id]) => w.fById.get(+id)!).filter((x) => x && alive(x));
  if (!enemies.length) return;
  // the player's orders: hold the army home, or march on a chosen town
  const orders = w.playerRealm() === f ? f.decree : undefined;
  if (orders?.stance === 'defend') return;
  const ordered = orders?.target !== undefined ? w.sById.get(orders.target) : undefined;
  const aim = ordered && enemies.some((e) => e.id === ordered.faction) ? ordered : undefined;
  const ruler = w.cById.get(f.ruler);
  for (const s of f._settlements ?? []) {
    if (w.armies.some((a) => a.from === s.id && a.state === 'march')) continue;
    let soldiers = (s._res ?? []).filter((c) => c.prof === 'soldier' && c.army === undefined && c.health > 0.5 && !c.trip);
    // a player on the throne governs from court: the armies they send do not carry them off to war
    if (orders) soldiers = soldiers.filter((c) => c.id !== f.ruler && !orders.generals?.includes(c.id));
    // too few soldiers: a town at war raises a levy from its able-bodied adults
    if (soldiers.length < 3 && (s._pop ?? 0) >= 14) {
      const want = Math.min(6, Math.ceil((s._pop ?? 0) * (0.06 + f.culture.militarism * 0.06))) - soldiers.length;
      const able = (s._res ?? []).filter((c) => c.prof !== 'soldier' && c.prof !== 'child' && c.prof !== 'priest' && c.army === undefined && !c.trip && c.migration === undefined && c.health > 0.6 && c.jailUntil <= w.tick && w.ageOf(c) < 45 && c.id !== f.ruler && c.id !== s.leader)
        .sort((a, b) => b.traits.str + b.skills.war / 100 - (a.traits.str + a.skills.war / 100)).slice(0, Math.max(0, want));
      for (const c of able) {
        c.prof = 'soldier';
        c.profSince = w.tick;
        setWorkTile(w, c, -1);
        w.remember(c, { k: 'war', v: -0.2, w: 0.5, set: s.id, txt: `Called up to fight for ${s.name}` });
        soldiers.push(c);
      }
      if (able.length) w.log('war', 2, `${s.name} raised a levy of ${able.length} to fight.`, { fac: f.id, set: s.id });
    }
    if (soldiers.length < 3) continue;
    // choose a target: nearest reachable enemy settlement
    let target: Settlement | undefined, bd = Infinity;
    for (const e of enemies) for (const t of e._settlements ?? []) {
      const d = Math.hypot(t.x - s.x, t.y - s.y);
      if (d < bd && d < 50 * w.fxOf(f.id).travel && w.reachable(f.id, s.x, s.y, t.x, t.y)) { bd = d; target = t; }
    }
    const byOrder = !!aim && Math.hypot(aim.x - s.x, aim.y - s.y) < 75 * w.fxOf(f.id).travel && w.reachable(f.id, s.x, s.y, aim.x, aim.y);
    if (byOrder) target = aim;
    if (!target) continue;
    const sendN = Math.ceil(soldiers.length * 0.7);
    const party = soldiers.sort((a, b) => soldierPower(w, b) - soldierPower(w, a)).slice(0, sendN);
    // a named general free to lead: one living here first, else the nearest who can ride here
    const gen = orders?.generals?.length ? freeGeneral(w, f, s) : undefined;
    let strength = party.reduce((a, c) => a + soldierPower(w, c), 0);
    if (gen) strength = (strength + soldierPower(w, gen)) * commandFactor(commandOf(gen));
    const defense = estDefense(w, target!);
    // by order the generals march against longer odds, but not to certain death
    if (strength < defense * (byOrder ? 0.35 : 0.55 - (ruler?.traits.agg ?? 0.5) * 0.25)) continue;
    const army: Army = { id: w.id(), faction: f.id, from: s.id, target: target.id, soldiers: party.map((c) => c.id), x: s.x, y: s.y, state: 'march', started: w.tick, enemyFaction: target.faction };
    for (const c of party) { c.army = army.id; setWorkTile(w, c, -1); }
    if (gen) {
      if (gen.home !== s.id) { w.hist(gen, `Rode to ${s.name} to take command`, 'war'); relocate(w, gen, s, false); }
      gen.army = army.id; setWorkTile(w, gen, -1);
      army.soldiers.unshift(gen.id);
      army.general = gen.id;
    }
    w.armies.push(army);
    w.log('war', 3, `An army of ${army.soldiers.length} marches from ${s.name} against ${target.name}${gen ? `, led by General ${gen.name} ${gen.surname}` : ''}.`, { fac: f.id, set: s.id, x: s.x, y: s.y, ...(gen ? { cit: gen.id } : {}) });
  }
}

/** A named general not in the field, healthy and free, who lives in the town or can reach it. */
export function freeGeneral(w: World, f: Faction, s: Settlement): Citizen | undefined {
  const free = generalsOf(w, f).filter((c) => c.army === undefined && !c.trip && c.migration === undefined && c.jailUntil <= w.tick && c.health > 0.5 && c.home >= 0);
  const here = free.filter((c) => c.home === s.id);
  if (here.length) return here.sort((a, b) => commandOf(b) - commandOf(a) || a.id - b.id)[0];
  const near = free.map((c) => ({ c, h: w.sById.get(c.home)! })).filter(({ h }) => h && Math.hypot(h.x - s.x, h.y - s.y) < 40 * w.fxOf(f.id).travel && w.reachable(f.id, h.x, h.y, s.x, s.y));
  return near.sort((a, b) => Math.hypot(a.h.x - s.x, a.h.y - s.y) - Math.hypot(b.h.x - s.x, b.h.y - s.y) || a.c.id - b.c.id)[0]?.c;
}

export function estDefense(w: World, s: Settlement) {
  let d = 0;
  for (const c of s._res ?? []) if (c.prof === 'soldier' && c.army === undefined) d += soldierPower(w, c);
  d += (s._adults ?? 0) * 0.15;
  const walls = countB(s, 'walls');
  return d * (1 + walls * 0.5 * w.fxOf(s.faction).defense);
}

function armyTick(w: World) {
  for (let i = w.armies.length - 1; i >= 0; i--) {
    const a = w.armies[i];
    a.soldiers = a.soldiers.filter((id) => w.cById.has(id));
    if (!a.soldiers.length) { w.armies.splice(i, 1); continue; }
    if (a.general !== undefined && !a.soldiers.includes(a.general)) delete a.general;
    const home = w.sById.get(a.from);
    const tgt = w.sById.get(a.target);
    if (a.state === 'march') {
      const rel = w.fById.get(a.faction)?.relations[tgt?.faction ?? -1];
      if (!tgt || tgt.faction === a.faction || !rel || rel.state !== 'war') a.state = 'return';
    }
    const dest = a.state === 'march' ? tgt! : home ?? w.nearestSettlement(a.x, a.y, (s) => s.faction === a.faction);
    if (!dest) {
      // homeless army disbands where it stands
      for (const id of a.soldiers) { const c = w.cById.get(id); if (c) { c.army = undefined; } }
      w.armies.splice(i, 1);
      continue;
    }
    const dx = dest.x - a.x, dy = dest.y - a.y, d = Math.hypot(dx, dy);
    const speed = 0.45 * w.fxOf(a.faction).travel;
    if (d > 1) {
      a.x += (dx / d) * Math.min(speed, d);
      a.y += (dy / d) * Math.min(speed, d);
    }
    // soldiers follow the banner
    a.soldiers.forEach((id, k) => {
      const c = w.cById.get(id)!;
      const ang = k * 2.4;
      const rr = 0.25 + Math.sqrt(k) * 0.12;
      c.tx = a.x + Math.cos(ang) * rr;
      c.ty = a.y + Math.sin(ang) * rr;
      c.food = Math.max(c.food, 1.5); // armies forage on the march
    });
    if (d <= 1) {
      if (a.state === 'march') battle(w, a, dest);
      else {
        for (const id of a.soldiers) {
          const c = w.cById.get(id);
          if (!c) continue;
          c.army = undefined;
          if (c.home !== dest.id) relocate(w, c, dest, false);
        }
        const loot = a.loot ?? 0;
        if (loot) { dest.treasury += loot; book(dest, 'loot', loot); }
        w.armies.splice(i, 1);
      }
    }
  }
}

function battle(w: World, a: Army, s: Settlement) {
  const r = w.rng;
  const { att, defenders, militia, pWin, attGen, defGen } = battleOdds(w, a, s);
  const attackerWins = r.chance(pWin);
  const fa = w.fById.get(a.faction)!, fd = w.fById.get(s.faction)!;
  w.totals.battles++;
  w.addFx('battle', s.x, s.y);
  const casualties = (list: Citizen[], frac: number, killerFac: Faction, place: string) => {
    let n = 0;
    for (const c of list) {
      // a general commands from behind the line: a third of the ranks' risk (the same one draw each)
      if (r.chance(c === attGen || c === defGen ? frac * GENERAL_RISK : frac)) {
        n++;
        w.kill(c, `fell in battle at ${place}`, { byFaction: killerFac.id, quiet: true });
      } else {
        c.health = Math.max(0.1, c.health - r.range(0, 0.4));
        c.skills.war = Math.min(100, c.skills.war + 3);
      }
    }
    return n;
  };
  const [lossA, lossD] = attackerWins
    ? [casualties(att, r.range(0.05, 0.2), fd, s.name), casualties(defenders, r.range(0.4, 0.75), fa, s.name) + casualties(militia, 0.12, fa, s.name)]
    : [casualties(att, r.range(0.35, 0.65), fd, s.name), casualties(defenders, r.range(0.05, 0.2), fa, s.name) + casualties(militia, 0.04, fa, s.name)];
  const ra = ensureRelation(w, fa, fd), rd = ensureRelation(w, fd, fa);
  ra.casualties += lossA; rd.casualties += lossD;
  recordBattle(w, fa, fd, s.id, s.name, attackerWins, lossA, lossD);
  const led = `${attGen ? ` General ${attGen.name} ${attGen.surname} led the attack.` : ''}${defGen ? ` General ${defGen.name} ${defGen.surname} led the defence.` : ''}`;
  const survivors = att.filter((c) => w.cById.has(c.id));
  for (const c of survivors) {
    w.remember(c, { k: attackerWins ? 'battle_won' : 'battle_lost', v: attackerWins ? 0.4 : -0.6, w: 0.8, fac: fd.id, set: s.id, txt: `${attackerWins ? 'Victory' : 'Defeat'} at ${s.name}` });
    w.hist(c, `Fought at the battle of ${s.name} (${attackerWins ? 'victory' : 'defeat'})`, 'war');
    if (attackerWins) c.renown += 4;
  }
  for (const c of s._res ?? []) if (w.cById.has(c.id) && c.prof !== 'child') w.remember(c, { k: 'war', v: -0.6, w: 0.8, fac: fa.id, set: s.id, txt: `The ${fa.adjective} attacked ${s.name}` });
  const defLeft = defenders.filter((c) => w.cById.has(c.id)).length;
  if (attackerWins) {
    ra.warScore += 10; rd.warScore -= 10;
    if (defLeft === 0 && survivors.length >= 3 && r.chance(0.55 + fa.culture.militarism * 0.3)) {
      conquer(w, a, s, survivors, fa, fd);
    } else {
      const loot = s.treasury * 0.5;
      s.treasury -= loot;
      book(s, 'loot', -loot);
      s.stock.food *= 0.7;
      (a as any).loot = (a.loot ?? 0) + loot;
      w.note(`set:${s.id}:sacked`, w.log('war', 4, `⚔️ Battle of ${s.name}: the ${fa.adjective} routed the defenders (${lossD} dead vs ${lossA}) and plundered ${Math.round(loot)} coins.${led}`, { fac: fa.id, set: s.id }));
      w.hist(s, `Sacked by the ${fa.adjective}`);
      a.state = 'return';
    }
  } else {
    ra.warScore -= 8; rd.warScore += 8;
    w.log('war', 4, `🛡️ Battle of ${s.name}: the defenders repelled the ${fa.adjective} army (${lossA} attackers fell, ${lossD} defenders).${led}`, { fac: fd.id, set: s.id });
    w.hist(s, `Repelled a ${fa.adjective} attack`);
    a.state = 'return';
  }
  if (attGen || defGen) generalsAfter(w, s, attackerWins, attGen, fa, defGen, fd);
}

/** What a battle made of the generals in it: renown and skill for the victor, a recorded fall for the dead. */
function generalsAfter(w: World, s: Settlement, attackerWins: boolean, attGen: Citizen | undefined, fa: Faction, defGen: Citizen | undefined, fd: Faction) {
  for (const [g, won, f] of [[attGen, attackerWins, fa], [defGen, !attackerWins, fd]] as const) {
    if (!g) continue;
    if (!w.cById.has(g.id)) {
      w.log('war', 3, `General ${g.name} ${g.surname} of the ${f.adjective} fell at the battle of ${s.name}.`, { fac: f.id, set: s.id, cit: g.id });
      continue;
    }
    g.skills.lead = Math.min(100, g.skills.lead + (won ? 3 : 1));
    g.skills.war = Math.min(100, g.skills.war + 2);
    if (won) g.renown += 8;
    w.hist(g, `${won ? 'Won' : 'Lost'} the battle of ${s.name} in command`, 'war');
  }
}

function conquer(w: World, a: Army, s: Settlement, survivors: Citizen[], fa: Faction, fd: Faction) {
  const wasCapital = fd.capital === s.id;
  recordConquest(w, fa, fd, s.id, s.name);
  s.faction = fa.id;
  s.conqueredAt = w.tick;
  s.loyalty = 0.2;
  s.unrest = 0.3;
  const oldLeader = w.cById.get(s.leader);
  for (const c of s._res ?? []) {
    if (!w.cById.has(c.id)) continue;
    c.faction = fa.id;
    w.remember(c, { k: 'conquered', v: -0.8, w: 1.1, fac: fa.id, set: s.id, txt: `${s.name} was conquered by the ${fa.adjective}` });
  }
  if (oldLeader && w.cById.has(oldLeader.id)) {
    if (w.rng.chance(0.4)) w.kill(oldLeader, `executed by the ${fa.adjective} conquerors`, { byFaction: fa.id });
    else {
      w.hist(oldLeader, `Deposed when ${s.name} fell`);
      const refuge = w.nearestSettlement(s.x, s.y, (x) => x.faction === fd.id && x !== s);
      if (refuge) relocate(w, oldLeader, refuge, false);
    }
  }
  s.leader = -1;
  // part of the army garrisons the town
  const stay = (a.general !== undefined ? survivors.filter((c) => c.id !== a.general) : survivors).slice(0, Math.ceil(survivors.length / 2));
  for (const c of stay) {
    c.army = undefined;
    relocate(w, c, s, false);
  }
  a.soldiers = a.soldiers.filter((id) => !stay.some((c) => c.id === id));
  a.state = 'return';
  const ra = ensureRelation(w, fa, fd), rd = ensureRelation(w, fd, fa);
  ra.warScore += wasCapital ? 40 : 20; rd.warScore -= wasCapital ? 40 : 20;
  w.territoryDirty = true;
  w.note(`set:${s.id}:conquered`, w.log('war', 5, `🏴 ${s.name} has fallen to the ${fa.name}!${wasCapital ? ` The ${fd.adjective} capital is lost.` : ''}`, { fac: fa.id, set: s.id }));
  w.hist(s, `Conquered by the ${fa.name}`);
  w.hist(fa, `Conquered ${s.name}`);
  w.hist(fd, `Lost ${s.name} to the ${fa.name}`);
  const gen = w.cById.get(a.soldiers[0] ?? stay[0]?.id);
  if (gen) { gen.renown += 20; w.hist(gen, `Led the conquest of ${s.name}`, 'war'); }
  if (wasCapital) fd.capital = -1;
}

// ─── revolts & secession ─────────────────────────────────────────────────────
export function checkRevolt(w: World, s: Settlement) {
  const r = w.rng;
  const f = w.fById.get(s.faction);
  if (!f || !r.chance(0.3 * s.unrest)) return;
  const res = (s._res ?? []).filter((c) => c.prof !== 'child' && c.army === undefined && w.cById.has(c.id));
  const leaderCand = res
    .filter((c) => c.id !== f.ruler && c.id !== s.leader && c.happy < 0.5 && w.ageOf(c) > 18)
    .sort((a, b) => b.traits.amb * b.traits.cha + b.renown / 60 - (a.traits.amb * a.traits.cha + a.renown / 60))[0];
  if (!leaderCand || leaderCand.traits.amb < 0.45) return;
  const rebels = res.filter((c) => c.happy < 0.45 || (c.rel.get(leaderCand.id) ?? 0) > 40);
  const loyal = res.filter((c) => c.prof === 'soldier' && c.happy >= 0.45);
  const rebelP = rebels.length * (0.4 + leaderCand.traits.cha * 0.6) * r.range(0.7, 1.3);
  const loyalP = loyal.reduce((x, c) => x + soldierPower(w, c), 0) * 1.5 + s.loyalty * res.length * 0.2 + 1;
  const isCapital = f.capital === s.id;
  w.addFx('revolt', s.x, s.y);
  if (rebelP > loyalP) {
    for (const c of rebels) w.remember(c, { k: 'revolt', v: 0.4, w: 0.8, set: s.id, who: leaderCand.id, txt: `Rose up with ${leaderCand.name} in ${s.name}` });
    leaderCand.renown += 30;
    if (isCapital) {
      const old = w.cById.get(f.ruler);
      if (old) {
        w.hist(old, `Overthrown by ${leaderCand.name} ${leaderCand.surname}`);
        if (r.chance(0.5)) w.kill(old, `killed in the revolution of ${s.name}`, { killer: leaderCand });
      }
      f.ruler = leaderCand.id;
      f.reignHow = 'by revolution';
      s.leader = leaderCand.id;
      leaderCand.title = `${rulerTitle(f, leaderCand.sex)} of ${f.root ?? f.name}`;
      // revolutions shift culture toward the rebels, and may sweep away the old form of government
      f.culture.tradition = clamp(f.culture.tradition - 0.15, 0, 1);
      f.culture.collectivism = clamp(f.culture.collectivism + (leaderCand.traits.kind - 0.5) * 0.3, 0, 1);
      if (govForm(f) !== 'republic' && f.culture.collectivism > 0.55 && leaderCand.traits.kind > 0.5) {
        f.form = 'republic'; f.law = 'election'; f.nextElection = w.tick + DAYS_PER_YEAR * 8;
        renameFaction(w, f);
      }
      w.log('politics', 5, `🔥 Revolution in ${s.name}! ${leaderCand.name} ${leaderCand.surname} overthrew ${old ? `${old.name} ${old.surname}` : 'the old order'} and now rules the ${f.name}.`, { cit: leaderCand.id, fac: f.id, set: s.id });
      w.hist(f, `Revolution led by ${leaderCand.name} ${leaderCand.surname}`);
      w.hist(leaderCand, `Led the revolution of ${s.name}`, 'plot');
    } else {
      const nf = splinterFaction(w, f, leaderCand, s);
      w.log('politics', 5, `🔥 ${s.name} rose in revolt! Led by ${leaderCand.name} ${leaderCand.surname}, it broke away from the ${f.name} as the ${nf.name}.`, { cit: leaderCand.id, fac: nf.id, set: s.id });
      w.hist(leaderCand, `Led ${s.name} to independence`, 'plot');
      const ra = ensureRelation(w, f, nf);
      ra.opinion = -50;
      const ruler = w.cById.get(f.ruler);
      if (ruler && w.playerRealm() !== f && r.chance((0.3 + ruler.traits.agg * 0.5) * Math.min(1, 0.3 + warlike(w.settings)))) declareWar(w, f, nf, 'to crush the rebellion');
    }
    s.unrest = 0.05;
    s.loyalty = 0.8;
  } else {
    // the uprising is crushed
    if (r.chance(0.5)) w.kill(leaderCand, `executed for rebellion in ${s.name}`, { byFaction: f.id });
    else {
      w.hist(leaderCand, `Exiled after a failed uprising in ${s.name}`);
      const dest = w.nearestSettlement(s.x, s.y, (x) => x.faction !== f.id && w.reachable(f.id, s.x, s.y, x.x, x.y));
      if (dest) relocate(w, leaderCand, dest, false);
    }
    for (const c of rebels) if (w.cById.has(c.id)) w.remember(c, { k: 'revolt', v: -0.6, w: 0.8, fac: f.id, set: s.id, txt: `Our uprising in ${s.name} was crushed` });
    w.log('politics', 4, `An uprising in ${s.name} led by ${leaderCand.name} ${leaderCand.surname} was crushed.`, { fac: f.id, set: s.id });
    w.hist(s, 'Uprising crushed');
    s.unrest = 0.15;
  }
}

export function splinterFaction(w: World, parent: Faction, leader: Citizen, s: Settlement | null): Faction {
  const r = w.rng;
  const lang = driftLanguage(r, parent.culture.lang);
  const pn = peopleName(r, lang);
  const hue = (parent.hue + r.range(40, 320)) % 360;
  const nf = w.createFaction(pn.name, pn.adjective, hue, lang, parent);
  nf.root = pn.root;
  nf.name = `${pn.root} ${s ? 'Free State' : 'Tribe'}`;
  // the new people's culture reflects its founder
  nf.culture.militarism = clamp(nf.culture.militarism * 0.6 + leader.traits.agg * 0.4, 0, 1);
  nf.culture.openness = clamp(nf.culture.openness * 0.6 + leader.traits.cur * 0.4, 0, 1);
  nf.culture.piety = clamp(nf.culture.piety * 0.7 + leader.traits.pie * 0.3, 0, 1);
  nf.religion = leader.religion >= 0 ? leader.religion : parent.religion;
  nf.ruler = leader.id;
  nf.reignHow = s ? 'founder of the new state' : 'founder';
  nf.form = parent.form === 'republic' && leader.traits.amb < 0.6 ? 'republic' : 'monarchy';
  nf._techFx = undefined;
  if (s) {
    nf.capital = s.id;
    s.faction = nf.id;
    s.leader = leader.id;
    for (const c of s._res ?? []) if (w.cById.has(c.id)) c.faction = nf.id;
    w.territoryDirty = true;
  }
  leader.faction = nf.id;
  leader.title = `${rulerTitle(nf, leader.sex)} of ${nf.root}`;
  w.hist(nf, `Founded by ${leader.name} ${leader.surname}, breaking from the ${parent.name}`);
  w.hist(parent, `The ${nf.name} broke away`);
  const ra = ensureRelation(w, nf, parent), rb = ensureRelation(w, parent, nf);
  ra.opinion = -20; rb.opinion = -30;
  return nf;
}

declare module './types' {
  interface Faction { root?: string; rank?: number; form?: string; }
}

// ─── per-tick orchestration ─────────────────────────────────────────────────
export function politicsTick(w: World) {
  const t = w.tick;
  for (const f of w.factions) {
    if (!alive(f)) continue;
    if (!f._settlements!.length) {
      if (!w.migrations.some((m) => m.faction === f.id) && t - f.founded > 5) killFaction(w, f, 'fell');
      continue;
    }
    if (!w.sById.has(f.capital) || w.sById.get(f.capital)!.faction !== f.id) {
      const cap = f._settlements!.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
      const old = f.capital;
      f.capital = cap.id;
      if (old >= 0) w.log('politics', 3, `${cap.name} becomes the new capital of the ${f.name}.`, { fac: f.id, set: cap.id });
    }
    const ruler = w.cById.get(f.ruler);
    if (!ruler || ruler.faction !== f.id) {
      if (ruler && ruler.faction !== f.id) f.succession = ruler.id;
      succession(w, f);
    }
    research(w, f);
    if ((t + f.id) % 15 === 0) launchCampaigns(w, f);
  }
  armyTick(w);
  if (t % 10 === 0) diplomacy(w);
  if (t % DAYS_PER_YEAR === 0) yearly(w);
  statecraftTick(w);
}

function yearly(w: World) {
  updateTitles(w);
  if (w.tick % (DAYS_PER_YEAR * 10) === 0) snapshotCulture(w);
  // every realm's people in one pass (the same sums, added in the same order, as one pass per realm; nothing below
  // changes anyone's realm, work, traits or faith)
  type Sums = { n: number; agg: number; pie: number; cur: number; kind: number; rel: Map<number, number> };
  const sums = new Map<number, Sums>();
  for (const c of w.citizens) {
    if (c.prof === 'child') continue;
    let a = sums.get(c.faction);
    if (!a) sums.set(c.faction, a = { n: 0, agg: 0, pie: 0, cur: 0, kind: 0, rel: new Map() });
    a.n++; a.agg += c.traits.agg; a.pie += c.traits.pie * (0.5 + c.faith); a.cur += c.traits.cur; a.kind += c.traits.kind;
    if (c.religion >= 0) a.rel.set(c.religion, (a.rel.get(c.religion) ?? 0) + 1);
  }
  for (const f of w.factions) {
    if (!alive(f)) continue;
    // culture drifts toward the character of its people
    const a = sums.get(f.id);
    const n = a?.n ?? 0, agg = a?.agg ?? 0, pie = a?.pie ?? 0, cur = a?.cur ?? 0, kind = a?.kind ?? 0;
    const relCount = a?.rel ?? new Map<number, number>();
    if (n) {
      const k = 0.04;
      f.culture.militarism = clamp(f.culture.militarism + ((agg / n) * 1.2 - 0.1 - f.culture.militarism) * k + (Object.values(f.relations).some((r) => r.state === 'war') ? 0.01 : -0.003), 0, 1);
      f.culture.piety = clamp(f.culture.piety + ((pie / n) * 1.3 - f.culture.piety) * k, 0, 1);
      f.culture.openness = clamp(f.culture.openness + ((cur / n) * 1.2 - f.culture.openness) * k, 0, 1);
      f.culture.collectivism = clamp(f.culture.collectivism + ((kind / n) - f.culture.collectivism) * k, 0, 1);
      f.culture.tradition = clamp(f.culture.tradition + (w.tick - f.founded > DAYS_PER_YEAR * 50 ? 0.004 : 0), 0, 1);
    }
    // state religion follows the majority
    let bestR = -1, bc = 0;
    for (const [rid, cnt] of relCount) if (cnt > bc) { bc = cnt; bestR = rid; }
    if (bestR >= 0 && bc > n * 0.4 && bestR !== f.religion && w.playerRealm() !== f) {
      const rel = w.religions.find((x) => x.id === bestR);
      if (rel) {
        w.log('religion', 4, `The ${f.name} adopted ${rel.name} as its faith.`, { fac: f.id, set: f.capital });
        w.hist(f, `Adopted ${rel.name}`);
      }
      f.religion = bestR;
    }
    // golden ages are recognized, not scripted
    const hist = w.stats.slice(-40);
    if (hist.length >= 40 && (!f.goldenAge || w.tick - f.goldenAge > DAYS_PER_YEAR * 60)) {
      const p0 = hist[0].facPop[f.id] ?? 0, p1 = hist[hist.length - 1].facPop[f.id] ?? 0;
      const happy = (f._settlements ?? []).reduce((a, s) => a + s.happiness * (s._pop ?? 0), 0) / Math.max(1, f._pop ?? 1);
      if (p0 > 30 && p1 > p0 * 1.35 && happy > 0.58 && !Object.values(f.relations).some((r) => r.state === 'war')) {
        f.goldenAge = w.tick;
        const ruler = w.cById.get(f.ruler);
        w.log('politics', 5, `✨ A golden age dawns for the ${f.name}${ruler ? ` under ${ruler.name} ${ruler.surname}` : ''}: its people prosper and multiply.`, { fac: f.id, set: f.capital });
        w.hist(f, 'Entered a golden age');
        if (ruler) { ruler.renown += 25; w.hist(ruler, 'Presided over a golden age'); }
      }
    }
  }
}

export { hasB };
