// ─── Statecraft: dynasties, laws of succession, elections, power blocs,
// plots and coups, civil wars, separatism, political marriages and claims,
// trade pacts and espionage.
//
// Nothing here fires on a timer or a die roll alone: every change of power
// grows out of measured conditions (who holds wealth and arms, who is unhappy
// and why, who is related to whom) and the chronicle cites them as causes.

import { clamp } from '../core/util';
import type { World } from './world';
import {
  type Bloc, type BlocKind, type Citizen, type Dynasty, type Faction, type Plot, type Settlement, type SuccessionLaw, DAYS_PER_YEAR,
  warlike,
} from './types';
import { adjustRel } from './citizens';
import { relocate } from './society';
import { socialClass } from './persona';
import { declareWar, ensureRelation, splinterFaction, rulerTitle, renameFaction, govForm } from './politics';
import { TECH_BY_ID, availableTechs } from './tech';
import { book } from './finance';
import { rulerTick } from './ruler';

const alive = (f: Faction) => !f.dead;
const fullName = (c: { name: string; surname: string }) => `${c.name} ${c.surname}`;
const isAdultAtHome = (c: Citizen) => c.prof !== 'child' && c.home >= 0 && c.migration === undefined;
const adultsOf = (w: World, f: Faction) => w.citizens.filter((c) => c.faction === f.id && isAdultAtHome(c));
/** `adultsOf` for every realm at once, in one pass: each list holds the same people in the same order. */
function adultsByRealm(w: World) {
  const m = new Map<number, Citizen[]>();
  for (const c of w.citizens) {
    if (!isAdultAtHome(c)) continue;
    let a = m.get(c.faction);
    if (!a) m.set(c.faction, a = []);
    a.push(c);
  }
  return m;
}

// ─── laws ───────────────────────────────────────────────────────────────────
export const LAW_TEXT: Record<SuccessionLaw, string> = {
  strongest: 'the strongest leads', primogeniture: 'eldest child inherits', elective: 'the great families elect',
  election: 'the citizens vote', clergy: 'the priesthood chooses',
};
export const FORM_TEXT: Record<string, string> = { monarchy: 'Monarchy', republic: 'Republic', theocracy: 'Theocracy' };

/** The succession law that fits a state's form and customs. */
export function fittingLaw(f: Faction): SuccessionLaw {
  const form = govForm(f);
  if (form === 'republic') return 'election';
  if (form === 'theocracy') return 'clergy';
  if ((f.rank ?? 0) === 0 && f.techs.length < 4) return 'strongest';
  return f.culture.tradition > 0.35 ? 'primogeniture' : 'elective';
}
export function lawOf(f: Faction): SuccessionLaw { return f.law ?? fittingLaw(f); }

// ─── dynasties ──────────────────────────────────────────────────────────────
export function dynastyOf(w: World, id?: number): Dynasty | undefined {
  if (id === undefined) return undefined;
  return w.ext.dynasties.find((d) => d.id === id);
}

/** A child belongs to the more prestigious house of its two parents. */
export function inheritDynasty(w: World, a: Citizen, b: Citizen): number | undefined {
  const da = dynastyOf(w, a.dynasty), db = dynastyOf(w, b.dynasty);
  if (da && db) return da.prestige >= db.prestige ? da.id : db.id;
  return (da ?? db)?.id;
}

function founderHouse(w: World, c: Citizen, f: Faction): Dynasty {
  // a ruler with no house founds one, unless a parent's house can be claimed
  for (const pid of c.parents) {
    const p = w.cById.get(pid) ?? w.archive.get(pid);
    const d = dynastyOf(w, p?.dynasty);
    if (d) { c.dynasty = d.id; return d; }
  }
  const d: Dynasty = { id: w.id(), name: c.surname, founder: c.id, founded: w.tick, faction: f.id, prestige: 10, reigns: [] };
  w.ext.dynasties.push(d);
  c.dynasty = d.id;
  // the ruler's living children and spouse join the house
  for (const k of c.children) { const kc = w.cById.get(k); if (kc && kc.dynasty === undefined) kc.dynasty = d.id; }
  w.hist(c, `Founded the House of ${d.name}`, 'reign');
  return d;
}

/** Called whenever a faction's ruler changes, by any means: keeps the record of reigns. */
function recordReign(w: World, f: Faction) {
  const prevId = f.reignOf;
  const ruler = w.cById.get(f.ruler);
  // close the previous reign
  if (prevId !== undefined) {
    const prev = w.cById.get(prevId) ?? w.archive.get(prevId);
    const pd = dynastyOf(w, prev?.dynasty);
    const open = pd?.reigns.find((r) => r.ruler === prevId && r.faction === f.id && r.to === undefined);
    if (open) open.to = w.tick;
  }
  f.reignOf = f.ruler;
  const how = f.reignHow ?? 'acclaimed';
  f.reignHow = undefined;
  if (!ruler) return;
  const form = govForm(f);
  // republics have office-holders, not ruling houses
  if (form === 'republic') return;
  const d = dynastyOf(w, ruler.dynasty) ?? founderHouse(w, ruler, f);
  d.reigns.push({ ruler: ruler.id, faction: f.id, from: w.tick, how });
  if (d.reigns.length > 60) d.reigns.splice(0, d.reigns.length - 60);
  d.prestige += 5;
  if (d.faction !== f.id && !d.reigns.some((r) => r.faction === d.faction && r.to === undefined)) d.faction = f.id;
}

// ─── installing a ruler ─────────────────────────────────────────────────────
export function installRuler(w: World, f: Faction, ruler: Citizen, how: string, cap?: Settlement) {
  cap ??= w.sById.get(f.capital);
  f.ruler = ruler.id;
  f.reignHow = how;
  if (cap && ruler.home !== cap.id) relocate(w, ruler, cap, true);
  if (cap) cap.leader = ruler.id;
  ruler.renown += 30;
  ruler.skills.lead = Math.min(100, ruler.skills.lead + 10);
  f.rulerTitle = rulerTitle(f, ruler.sex);
  ruler.title = `${f.rulerTitle} of ${f.root ?? f.name}`;
  w.hist(ruler, `Became ${ruler.title} (${how})`, 'reign');
  w.hist(f, `${fullName(ruler)} became ${f.rulerTitle} (${how})`);
  w.remember(ruler, { k: 'promoted', v: 0.8, w: 1, fac: f.id, txt: `Took the throne of the ${f.name}` });
  recordReign(w, f);
}

/** Pick a successor by law. Returns the person and a phrase for how they came to power. */
export function successorByLaw(w: World, f: Faction, prevId: number, pool: Citizen[], score: (c: Citizen) => number): { c: Citizen; how: string } | undefined {
  if (!pool.length) return undefined;
  const law = lawOf(f);
  // an heir named by the late ruler (Ruler Mode) comes first, where the law allows an heir at all
  const named = f.decree?.heir !== undefined ? w.cById.get(f.decree.heir) : undefined;
  if (f.decree) f.decree.heir = undefined;
  if (named && law !== 'election' && pool.includes(named)) return { c: named, how: 'as the named heir' };
  const prev = w.cById.get(prevId) ?? w.archive.get(prevId);
  const best = () => { let b: Citizen | undefined, bs = -Infinity; for (const c of pool) { const s = score(c); if (s > bs) { bs = s; b = c; } } return b; };
  if (law === 'primogeniture' && prev) {
    // eldest living child; then a grandchild through the eldest line; then a sibling; then the house
    const kids = (prev.children ?? []).map((id) => w.cById.get(id)).filter((k): k is Citizen => !!k && w.ageOf(k) >= 16 && k.faction === f.id);
    kids.sort((a, b) => a.born - b.born);
    if (kids[0]) return { c: kids[0], how: 'by right of birth' };
    for (const kid of (prev.children ?? []).map((id) => w.cById.get(id) ?? w.archive.get(id))) {
      const g = (kid?.children ?? []).map((id) => w.cById.get(id)).filter((k): k is Citizen => !!k && w.ageOf(k) >= 16 && k.faction === f.id).sort((a, b) => a.born - b.born)[0];
      if (g) return { c: g, how: 'as grandchild of the late ruler' };
    }
    const sib = (prev.parents ?? []).flatMap((pid) => (w.cById.get(pid) ?? w.archive.get(pid))?.children ?? [])
      .map((id) => w.cById.get(id)).filter((k): k is Citizen => !!k && k.id !== prevId && k.faction === f.id && w.ageOf(k) >= 16).sort((a, b) => a.born - b.born)[0];
    if (sib) return { c: sib, how: 'as sibling of the late ruler' };
    const house = prev.dynasty;
    if (house !== undefined) {
      const kin = pool.filter((c) => c.dynasty === house).sort((a, b) => score(b) - score(a))[0];
      if (kin) return { c: kin, how: `as kin of the House of ${dynastyOf(w, house)?.name}` };
    }
    const b = best();
    return b ? { c: b, how: 'the line having failed, by acclamation' } : undefined;
  }
  if (law === 'elective') {
    // the great families (top by renown and wealth) each vote for the candidate they favour
    const electors = pool.slice().sort((a, b) => b.renown + b.wealth / 20 - (a.renown + a.wealth / 20)).slice(0, 9);
    const cands = pool.slice().sort((a, b) => score(b) - score(a)).slice(0, 4);
    const votes = new Map<number, number>();
    for (const e of electors) {
      let pick = cands[0], ps = -Infinity;
      for (const c of cands) { const v = score(c) * 0.02 + (c.id === e.id ? 1.5 : 0) + (e.rel.get(c.id) ?? 0) * 0.03 + (c.dynasty !== undefined && c.dynasty === e.dynasty ? 0.8 : 0); if (v > ps) { ps = v; pick = c; } }
      votes.set(pick.id, (votes.get(pick.id) ?? 0) + 1);
    }
    const winner = cands.slice().sort((a, b) => (votes.get(b.id) ?? 0) - (votes.get(a.id) ?? 0))[0];
    return { c: winner, how: `elected by the great families (${votes.get(winner.id) ?? 0} of ${electors.length} votes)` };
  }
  if (law === 'election') {
    const r = holdElection(w, f, pool, score, false);
    return r ? { c: r.winner, how: r.how } : undefined;
  }
  if (law === 'clergy') {
    const priests = pool.filter((c) => c.prof === 'priest' && (f.religion < 0 || c.religion === f.religion));
    const src = priests.length ? priests : pool;
    let b: Citizen | undefined, bs = -Infinity;
    for (const c of src) { const s = score(c) + c.faith * 30 + c.skills.lore * 0.3; if (s > bs) { bs = s; b = c; } }
    return b ? { c: b, how: 'chosen by the priesthood' } : undefined;
  }
  const b = best();
  return b ? { c: b, how: 'acclaimed as the strongest' } : undefined;
}

// ─── elections ──────────────────────────────────────────────────────────────
const TERM = DAYS_PER_YEAR * 8;

/** A real vote: a sample of adults weigh each candidate by friendship, faith, station, home and the state of the nation. */
export function holdElection(w: World, f: Faction, pool: Citizen[], score: (c: Citizen) => number, incumbentRuns: boolean) {
  const inc = w.cById.get(f.ruler);
  const cands = pool.filter((c) => w.ageOf(c) < 75 && c.jailUntil <= w.tick && c.notoriety < 40).sort((a, b) => score(b) - score(a)).slice(0, 3);
  if (incumbentRuns && inc && !cands.includes(inc) && w.ageOf(inc) < 75 && inc.faction === f.id) cands.push(inc);
  // the player's person, if they declared their candidacy here (mortal.ts)
  const P = w.ext.player;
  const pc = P && P.candidate === f.id ? w.cById.get(P.cit) : undefined;
  if (pc && P) {
    P.candidate = -1;
    if (pool.includes(pc) && pc.jailUntil <= w.tick && pc.notoriety < 40) { if (!cands.includes(pc)) cands.push(pc); }
    else P.deeds.push({ t: w.tick, txt: `Could not stand in the ${f.name} election (${pc.faction !== f.id ? 'no longer of this people' : w.ageOf(pc) < 25 ? 'too young' : pc.jailUntil > w.tick ? 'in jail' : 'too notorious'})`, cit: pc.id });
  }
  if (!cands.length) return undefined;
  // how is the incumbent judged?
  let verdict = 0;
  const causes: number[] = [];
  const recession = w.recall(`fac:${f.id}:recession`, TERM);
  if (f.econ?.state === 'recession' && recession) { verdict -= 0.5; causes.push(recession); }
  if (f.econ?.state === 'boom') verdict += 0.35;
  for (const s of f._settlements ?? []) {
    const fam = w.recall(`set:${s.id}:famine`, TERM);
    if (fam) { verdict -= 0.15; if (causes.length < 4) causes.push(fam); }
  }
  const wars = Object.values(f.relations).filter((r) => r.state === 'war');
  for (const r of wars) verdict += r.warScore > 10 ? 0.15 : r.warScore < -10 ? -0.3 : -0.05;
  verdict = clamp(verdict, -1, 0.8);
  // voters: a deterministic sample of adults
  const adults = pool.length > 320 ? Array.from({ length: 320 }, (_, i) => pool[Math.floor((i * pool.length) / 320)]) : pool;
  const tally = new Map<number, number>();
  const cls = new Map<number, number>(cands.map((c) => [c.id, socialClass(w, c)]));
  for (const v of adults) {
    const vc = socialClass(w, v);
    let pick = cands[0], ps = -Infinity;
    for (const c of cands) {
      let u = c.traits.cha * 0.6 + c.renown / 120 + (v.rel.get(c.id) ?? 0) * 0.015;
      if (c.religion === v.religion && v.religion >= 0) u += 0.25 * (0.5 + v.faith);
      u -= Math.abs((cls.get(c.id) ?? 2) - vc) * 0.08;
      if (c.home === v.home) u += 0.25;
      if (inc && c.id === inc.id) u += verdict + 0.15; // incumbency, for better or worse
      u += w.rng.gauss() * 0.35;
      if (u > ps) { ps = u; pick = c; }
    }
    tally.set(pick.id, (tally.get(pick.id) ?? 0) + 1);
  }
  const ranked = cands.slice().sort((a, b) => (tally.get(b.id) ?? 0) - (tally.get(a.id) ?? 0));
  const winner = ranked[0];
  const pct = (c: Citizen) => Math.round(((tally.get(c.id) ?? 0) / adults.length) * 100);
  const runner = ranked[1];
  const how = `elected with ${pct(winner)}% of the vote`;
  const lostInc = inc && inc !== winner && cands.includes(inc);
  const ev = w.log('politics', 4, `🗳️ The ${f.name} held an election: ${fullName(winner)} won with ${pct(winner)}% of the vote${runner ? `, ahead of ${fullName(runner)} (${pct(runner)}%)` : ''}.${lostInc ? ` The sitting ${f.rulerTitle} was voted out${verdict < -0.2 ? ' after hard times' : ''}.` : ''}`, { fac: f.id, cit: winner.id, set: f.capital, causes: lostInc ? causes : [] });
  w.note(`fac:${f.id}:election`, ev);
  f.nextElection = w.tick + TERM;
  if (pc && P && cands.includes(pc)) {
    const txt = winner === pc ? `Won the ${f.name} election with ${pct(pc)}% of the vote` : `Lost the ${f.name} election with ${pct(pc)}% of the vote (${fullName(winner)} won with ${pct(winner)}%)`;
    w.hist(pc, txt, winner === pc ? 'reign' : undefined);
    P.deeds.push({ t: w.tick, txt, cit: pc.id });
  }
  return { winner, how, ev };
}

// ─── power blocs ────────────────────────────────────────────────────────────
function blocOf(w: World, c: Citizen, f: Faction): BlocKind {
  if (c.prof === 'priest') return 'clergy';
  if (c.prof === 'soldier') return 'military';
  const cl = socialClass(w, c);
  if (cl >= 4 && c.id !== f.ruler) return 'nobility';
  if (c.prof === 'merchant' || c.prof === 'craftsman') return 'merchants';
  return 'commoners';
}

/** Measure who holds power in each state, and how content they are. */
export function measureBlocs(w: World) {
  const acc = new Map<number, Map<BlocKind, { n: number; power: number; mood: number; loyal: number }>>();
  for (const c of w.citizens) {
    if (c.prof === 'child' || c.home < 0) continue;
    const f = w.fById.get(c.faction);
    if (!f || !alive(f)) continue;
    let m = acc.get(f.id);
    if (!m) acc.set(f.id, (m = new Map()));
    const k = blocOf(w, c, f);
    let b = m.get(k);
    if (!b) m.set(k, (b = { n: 0, power: 0, mood: 0, loyal: 0 }));
    const pw = 1 + Math.min(6, c.wealth / ((c._s?.avgWealth ?? 20) + 20)) + c.renown / 25 + (k === 'military' ? 2 : 0);
    b.n++;
    b.power += pw;
    b.mood += c.happy * pw;
    b.loyal += clamp((c.rel.get(f.ruler) ?? 0) / 100, -1, 1) * pw;
  }
  for (const f of w.factions) {
    if (!alive(f)) continue;
    const m = acc.get(f.id);
    if (!m) { f.blocs = []; continue; }
    let total = 0;
    for (const b of m.values()) total += b.power;
    const ruler = w.cById.get(f.ruler);
    const atWar = Object.values(f.relations).filter((r) => r.state === 'war');
    const losing = atWar.some((r) => r.warScore < -15);
    const famine = (f._settlements ?? []).some((s) => s.famine > 0.15);
    const blocs: Bloc[] = [];
    for (const [k, b] of m) {
      let mood = b.mood / b.power + b.loyal / b.power * 0.25;
      let grievance: string | undefined;
      if (k === 'clergy' && ruler && f.religion >= 0 && ruler.religion !== f.religion) { mood -= 0.2; grievance = 'the ruler keeps another faith'; }
      if (k === 'military' && losing) { mood -= 0.15; grievance = 'a losing war'; }
      if (k === 'military' && !atWar.length && f.culture.militarism > 0.65) { mood -= 0.06; grievance ??= 'idle swords'; }
      if (k === 'merchants' && f.econ?.state === 'recession') { mood -= 0.15; grievance = 'the recession'; }
      if (k === 'commoners' && famine) { mood -= 0.15; grievance = 'hunger'; }
      if ((k === 'nobility' || k === 'clergy') && f.decree?.lawChanged !== undefined && w.tick - f.decree.lawChanged < DAYS_PER_YEAR * 3) { mood -= 0.1; grievance ??= 'the ruler set aside custom'; }
      if (k === 'nobility' && ruler && ruler.renown < 40 && (w.tick - (f.reignOf === ruler.id ? (dynastyOf(w, ruler.dynasty)?.reigns.at(-1)?.from ?? 0) : 0)) < DAYS_PER_YEAR * 3) { mood -= 0.05; grievance = 'an untested ruler'; }
      blocs.push({ k, n: b.n, power: b.power / total, mood: clamp(mood, 0, 1), grievance });
    }
    blocs.sort((a, b) => b.power - a.power);
    f.blocs = blocs;
  }
}

/** Support for the current ruler: power-weighted contentment of the blocs. */
export function regimeSupport(f: Faction): number {
  let s = 0;
  for (const b of f.blocs ?? []) s += b.power * b.mood;
  return s;
}

// ─── plots and coups ────────────────────────────────────────────────────────
export function plotStrength(w: World, p: Plot) {
  let s = 0;
  for (const id of p.members) {
    const c = w.cById.get(id);
    if (!c) continue;
    s += 1 + c.renown / 25 + (c.prof === 'soldier' ? 2.5 : 0) + (c.title ? 2 : 0);
  }
  if (p.backers?.length) s += backing(p);
  return s;
}
/** Foreign coins behind a plot buy arms and friends: 1 of strength per BACKING_COINS coins, at most BACKING_MAX. */
export const BACKING_COINS = 60;
export const BACKING_MAX = 6;
export function backing(p: Plot) { return Math.min(BACKING_MAX, (p.backers ?? []).reduce((a, b) => a + b.coins, 0) / BACKING_COINS); }

/** A plot that ends badly may give away who paid for it; one that wins remembers its friends. */
function backersAfter(w: World, f: Faction, p: Plot, won: boolean, ruler: Citizen) {
  for (const b of p.backers ?? []) {
    const o = w.fById.get(b.fac);
    if (!o || o.dead) continue;
    if (won) { const r = ensureRelation(w, f, o); r.opinion = clamp(r.opinion + 25, -100, 100); continue; }
    if (!w.rng.chance(0.5)) continue;
    const r = ensureRelation(w, f, o);
    r.opinion = clamp(r.opinion - 35, -100, 100);
    r.incidents += 2;
    w.log('politics', 4, `🕵️ Coins of the ${o.name} were found among the plotters in the ${f.name}; ${fullName(ruler)} swore revenge.`, { fac: f.id, set: f.capital });
  }
}
export function loyalStrength(w: World, f: Faction) {
  const ruler = w.cById.get(f.ruler);
  let s = (ruler?.renown ?? 0) / 20 + regimeSupport(f) * 10;
  for (const st of f._settlements ?? []) s += (st._soldiers ?? 0) * (st.id === f.capital ? 1.5 : 0.4) * (0.5 + st.loyalty);
  return s;
}

function seedPlots(w: World, f: Faction, adultsBy: () => Map<number, Citizen[]>) {
  const ruler = w.cById.get(f.ruler);
  if (!ruler || w.ext.plots.some((p) => p.faction === f.id)) return;
  const support = regimeSupport(f);
  if (support > 0.6) return; // a content realm breeds no conspiracies
  const adults = adultsBy().get(f.id) ?? [];
  let lead: Citizen | undefined, ls = 0;
  for (const c of adults) {
    if (c.id === f.ruler || c.jailUntil > w.tick || w.ageOf(c) < 20) continue;
    const opinion = c.rel.get(f.ruler) ?? 0;
    const wantsThrone = (c.ambition?.k === 'rule' && !c.ambition.done) || c.goal.k === 'power';
    if (!wantsThrone || opinion > 10) continue;
    const sc = c.traits.amb * (1.2 - c.traits.kind) * (1 + c.renown / 40) * (1 - opinion / 100);
    if (sc > ls) { ls = sc; lead = c; }
  }
  if (!lead || !w.rng.chance(clamp((0.62 - support) * 1.5 * ls, 0, 0.6))) return;
  const bloc = blocOf(w, lead, f);
  const plot: Plot = { id: w.id(), faction: f.id, leader: lead.id, members: [lead.id], since: w.tick, aim: 'throne', bloc };
  w.ext.plots.push(plot);
  w.remember(lead, { k: 'plot', v: 0.2, w: 0.8, fac: f.id, txt: `Began to plot against ${fullName(ruler)}` });
}

function advancePlot(w: World, p: Plot): boolean {
  const f = w.fById.get(p.faction);
  const lead = w.cById.get(p.leader);
  const ruler = f ? w.cById.get(f.ruler) : undefined;
  if (!f || !alive(f) || !lead || lead.faction !== p.faction || !ruler) return false; // the plot dies with its leader or its cause
  p.members = p.members.filter((id) => w.cById.get(id)?.faction === p.faction);
  const r = w.rng;
  // recruitment: the discontented, and friends of the plotter
  const discontented = new Set((f.blocs ?? []).filter((b) => b.mood < 0.5).map((b) => b.k));
  const pool = lead._s?._res ?? [];
  for (let k = 0; k < 8 && pool.length; k++) {
    const c = pool[Math.floor(r.next() * pool.length)];
    if (c.prof === 'child' || p.members.includes(c.id) || c.id === ruler.id || c.spouse === ruler.id || c.parents.includes(ruler.id)) continue;
    const pull = (c.rel.get(lead.id) ?? 0) / 100 - (c.rel.get(ruler.id) ?? 0) / 100 + (discontented.has(blocOf(w, c, f)) ? 0.25 : -0.1) + c.traits.amb * 0.2 - c.traits.kind * 0.15;
    if (pull > 0.3 && r.chance(pull)) p.members.push(c.id);
  }
  // discovery
  const sharp = ruler.traits.int * 0.12 + w.fxOf(f.id).stability * 0.25;
  if (r.chance(clamp(0.04 + p.members.length * 0.012 + sharp, 0, 0.5))) {
    exposePlot(w, f, p, ruler, lead);
    if (p.backers?.length) backersAfter(w, f, p, false, ruler);
    return false;
  }
  // strike when strong enough, or when patience runs out
  const strength = plotStrength(w, p);
  const loyal = loyalStrength(w, f);
  const age = (w.tick - p.since) / DAYS_PER_YEAR;
  if (strength > loyal * 0.9 || (age > 3 && strength > loyal * 0.6 && lead.traits.agg > 0.5)) {
    strike(w, f, p, ruler, lead, strength, loyal);
    return false;
  }
  if (age > 8) return false; // the conspiracy quietly falls apart
  return true;
}

/**
 * The ruler acts on a plot the spymaster uncovered. Only the members known are touched; if the
 * leader is taken the plot ends, otherwise it goes on without those arrested.
 *  arrest: the leader is banished, the others jailed for a year.
 *  execute: the leader and the others known go to the gallows; their kin and their bloc never forget.
 *  pardon: the plotters are forgiven; the plot ends only if that wins their leader over.
 */
export function crushPlot(w: World, f: Faction, p: Plot, known: number[], how: 'arrest' | 'execute' | 'pardon'): { ended: boolean; txt: string } {
  const ruler = w.cById.get(f.ruler);
  const lead = w.cById.get(p.leader);
  if (!ruler || !lead) return { ended: false, txt: 'There is no one to act against.' };
  const taken = known.filter((id) => p.members.includes(id)).map((id) => w.cById.get(id)).filter((c): c is Citizen => !!c);
  if (how === 'pardon') {
    for (const c of taken) adjustRel(c, ruler.id, c === lead ? 35 : 20);
    const won = (lead.rel.get(ruler.id) ?? 0) > 10 || lead.traits.agg < 0.35;
    const ev = w.log('politics', 3, `${fullName(ruler)} pardoned the conspiracy of ${fullName(lead)}${won ? '; the plotters laid down their plans' : ', but the plotting goes on'}.`, { fac: f.id, cit: lead.id });
    for (const c of taken) w.hist(c, `Pardoned by ${fullName(ruler)} for plotting`, 'plot');
    if (won) w.ext.plots.splice(w.ext.plots.indexOf(p), 1);
    return { ended: won, txt: ev.txt };
  }
  const n = taken.length;
  const ev = w.log('politics', 4, `🗡️ ${fullName(ruler)} struck at the conspiracy of ${fullName(lead)} in the ${f.name}: ${how === 'execute' ? `${n} went to the gallows` : `${fullName(lead)} was banished${n > 1 ? ` and ${n - 1} jailed` : ''}`}.`, { fac: f.id, cit: lead.id, set: lead.home });
  w.note(`fac:${f.id}:plot`, ev);
  const bloc = (f.blocs ?? []).find((b) => b.k === p.bloc);
  if (bloc) bloc.mood = clamp(bloc.mood - (how === 'execute' ? 0.12 : 0.05), 0, 1);
  for (const c of taken) {
    w.hist(c, `${how === 'execute' ? 'Condemned' : 'Arrested'} as a conspirator against ${fullName(ruler)}`, 'plot');
    c.notoriety = Math.min(100, c.notoriety + 25);
    // kin remember
    for (const k of [c.spouse, ...c.parents, ...c.children]) {
      const kin = w.cById.get(k);
      if (!kin || kin === ruler) continue;
      adjustRel(kin, ruler.id, how === 'execute' ? -45 : -20);
      if (how === 'execute') w.remember(kin, { k: 'persecuted', v: -0.7, w: 1, fac: f.id, txt: `${c.name} was executed by ${fullName(ruler)}` });
    }
    if (how === 'execute') {
      if (c._s) c._s.unrest = clamp(c._s.unrest + 0.04, 0, 1);
      w.kill(c, `executed for treason against ${fullName(ruler)}`, { byFaction: f.id, quiet: true });
    } else if (c === lead) {
      const s = c._s;
      const dest = s && w.nearestSettlement(s.x, s.y, (x) => x.faction !== f.id && w.reachable(c.faction, s.x, s.y, x.x, x.y));
      if (dest) relocate(w, c, dest, true);
      adjustRel(c, ruler.id, -40);
    } else { c.jailUntil = w.tick + DAYS_PER_YEAR; adjustRel(c, ruler.id, -25); }
  }
  p.members = p.members.filter((id) => !taken.some((c) => c.id === id));
  const ended = taken.includes(lead) || !p.members.length;
  if (ended) w.ext.plots.splice(w.ext.plots.indexOf(p), 1);
  return { ended, txt: ev.txt };
}

function exposePlot(w: World, f: Faction, p: Plot, ruler: Citizen, lead: Citizen) {
  const n = p.members.length;
  const harsh = ruler.traits.agg - ruler.traits.kind * 0.5 + f.culture.tradition * 0.3;
  const ev = w.log('politics', 4, `🗡️ A plot against ${fullName(ruler)} was uncovered in the ${f.name}: ${n > 1 ? `${fullName(lead)} and ${n - 1} conspirator${n === 2 ? '' : 's'} ${harsh > 0.3 ? 'went to the gallows' : 'were banished'}` : `${fullName(lead)}, who plotted alone, ${harsh > 0.3 ? 'went to the gallows' : 'was banished'}`}.`, { fac: f.id, cit: lead.id, set: lead.home });
  w.note(`fac:${f.id}:plot`, ev);
  for (const id of p.members) {
    const c = w.cById.get(id);
    if (!c) continue;
    adjustRel(ruler, c.id, -60);
    c.notoriety = Math.min(100, c.notoriety + 25);
    w.hist(c, `Exposed as a conspirator against ${fullName(ruler)}`, 'plot');
    if (c === lead && harsh > 0.3) { w.kill(c, `executed for treason against ${fullName(ruler)}`, { byFaction: f.id, quiet: true }); continue; }
    if (c === lead || harsh > 0.6) {
      const s = c._s;
      const dest = s && w.nearestSettlement(s.x, s.y, (x) => x.faction !== f.id && w.reachable(c.faction, s.x, s.y, x.x, x.y));
      if (dest) relocate(w, c, dest, true);
    } else c.jailUntil = w.tick + 90;
  }
}

function strike(w: World, f: Faction, p: Plot, ruler: Citizen, lead: Citizen, strength: number, loyal: number) {
  const r = w.rng;
  const pWin = clamp(0.5 + (strength - loyal) / (strength + loyal + 1), 0.1, 0.9);
  const plotEv = w.log('politics', 3, `Conspirators led by ${fullName(lead)} moved against ${fullName(ruler)}.`, { fac: f.id, cit: lead.id });
  const blocs = (f.blocs ?? []).filter((b) => b.grievance).map((b) => w.log('politics', 1, `The ${b.k} of the ${f.name} were aggrieved: ${b.grievance}.`, { fac: f.id }).id);
  const causes = [plotEv.id, ...blocs.slice(0, 3)];
  const rec = w.recall(`fac:${f.id}:recession`, DAYS_PER_YEAR * 3);
  if (rec !== undefined) causes.push(rec);
  if (r.chance(pWin)) {
    const cap = w.sById.get(f.capital);
    const fate = r.chance(0.4 + lead.traits.agg * 0.4 - lead.traits.kind * 0.3) ? 'killed' : 'exiled';
    w.log('politics', 5, `🗡️ Coup in the ${f.name}! ${fullName(lead)} seized power; ${fullName(ruler)} was ${fate}.`, { fac: f.id, cit: lead.id, set: f.capital, causes });
    w.hist(f, `Coup: ${fullName(lead)} overthrew ${fullName(ruler)}`);
    if (fate === 'killed') w.kill(ruler, `killed in the coup of ${fullName(lead)}`, { killer: lead, quiet: true });
    else {
      w.hist(ruler, `Overthrown by ${fullName(lead)} and exiled`, 'plot');
      const dest = cap && w.nearestSettlement(cap.x, cap.y, (x) => x.faction !== f.id && w.reachable(f.id, cap.x, cap.y, x.x, x.y));
      if (dest) relocate(w, ruler, dest, true);
      if (w.cById.has(ruler.id)) { ruler.goal = { k: 'power', since: w.tick, progress: 0 }; w.ext.claims.push({ claimant: ruler.id, on: f.id, since: w.tick }); }
    }
    installRuler(w, f, lead, 'seized in a coup');
    w.hist(lead, `Seized the throne of the ${f.name}`, 'plot');
    if (p.backers?.length) backersAfter(w, f, p, true, ruler);
    for (const id of p.members) { const c = w.cById.get(id); if (c && c !== lead) { adjustRel(lead, c.id, 30); c.renown += 5; } }
    return;
  }
  // the coup fails: if the plotters hold a town of their own, the realm splits in civil war
  const s = lead._s;
  const base = s && s.id !== f.capital ? s : undefined;
  if (base && strength > loyal * 0.55 && lead.traits.agg > 0.35) {
    const nf = splinterFaction(w, f, lead, base);
    // other towns whose governors joined the plot go with them
    for (const st of f._settlements ?? []) {
      if (st === base || st.id === f.capital) continue;
      if (p.members.includes(st.leader)) {
        st.faction = nf.id;
        for (const c of st._res ?? []) if (w.cById.has(c.id)) c.faction = nf.id;
      }
    }
    w.territoryDirty = true;
    nf.reignHow = 'leader of the rebellion';
    const ev = w.log('war', 5, `🔥 Civil war! The failed coup of ${fullName(lead)} split the ${f.name}: the rebels hold ${base.name} as the ${nf.name}.`, { fac: nf.id, cit: lead.id, set: base.id, causes });
    w.note(`fac:${f.id}:civilwar`, ev);
    declareWar(w, f, nf, 'civil war', [ev.id]);
    if (p.backers?.length) backersAfter(w, f, p, false, ruler);
    return;
  }
  w.log('politics', 4, `The coup of ${fullName(lead)} against ${fullName(ruler)} failed.`, { fac: f.id, cit: lead.id, causes });
  if (p.backers?.length) backersAfter(w, f, p, false, ruler);
  w.kill(lead, `executed after a failed coup against ${fullName(ruler)}`, { byFaction: f.id, quiet: true });
  for (const id of p.members) { const c = w.cById.get(id); if (c) { c.jailUntil = w.tick + 120; adjustRel(ruler, c.id, -50); } }
}

// ─── separatism and independence ────────────────────────────────────────────
function separatism(w: World, f: Faction) {
  const cap = w.sById.get(f.capital);
  if (!cap) return;
  const reach = Math.max(30, Math.sqrt(w.T.W * w.T.H) * 0.35);
  for (const s of f._settlements ?? []) {
    if (s.id === f.capital) { s.separatism = 0; continue; }
    const reasons: string[] = [];
    let t = 0;
    if (s.conqueredAt !== undefined && w.tick - s.conqueredAt < DAYS_PER_YEAR * 80) { t += 0.3 * (1 - (w.tick - s.conqueredAt) / (DAYS_PER_YEAR * 80)); reasons.push('conquest'); }
    if (s.origin !== undefined && s.origin !== f.id && w.fById.get(s.origin) && !w.fById.get(s.origin)!.dead) { t += 0.1; }
    if (s.religion >= 0 && f.religion >= 0 && s.religion !== f.religion) { t += 0.2; reasons.push('faith'); }
    const d = Math.hypot(s.x - cap.x, s.y - cap.y);
    if (d > reach) { t += Math.min(0.25, (d - reach) / reach * 0.25); reasons.push('distance'); }
    t += s.unrest * 0.4 + Math.max(0, s.taxRate - 0.15) * 1.5 - s.loyalty * 0.35 + (1 - s.happiness) * 0.15;
    s.separatism = clamp(s.separatism + (clamp(t, 0, 1) - s.separatism) * 0.12, 0, 1);
    // a separatist town with an ambitious governor and a weak centre declares independence
    if (s.separatism < 0.55 || (s._pop ?? 0) < 15) continue;
    const gov = w.cById.get(s.leader);
    if (!gov || gov.id === f.ruler || gov.traits.amb < 0.5 || gov.dynasty !== undefined && gov.dynasty === w.cById.get(f.ruler)?.dynasty) continue;
    const weak = Object.values(f.relations).some((r) => r.state === 'war') || regimeSupport(f) < 0.5;
    if (!weak || !w.rng.chance(0.25 * s.separatism)) continue;
    const causes: number[] = [];
    for (const k of ['conquered', 'famine', 'plague', 'sacked']) { const e = w.recall(`set:${s.id}:${k}`, DAYS_PER_YEAR * 40); if (e !== undefined) causes.push(e); }
    const nf = splinterFaction(w, f, gov, s);
    nf.reignHow = 'leader of independence';
    const why = reasons.length ? ` (${reasons.map((x) => ({ conquest: 'never reconciled to conquest', faith: 'a different faith', distance: 'far from the capital' } as Record<string, string>)[x]).join(', ')})` : '';
    const ev = w.log('politics', 5, `🏳️ ${s.name} declared independence from the ${f.name} under ${fullName(gov)}${why}.`, { fac: nf.id, cit: gov.id, set: s.id, causes });
    w.note(`fac:${f.id}:secession`, ev);
    w.hist(gov, `Led ${s.name} to independence`, 'plot');
    const ruler = w.cById.get(f.ruler);
    if (ruler && w.playerRealm() !== f && w.rng.chance(0.25 + ruler.traits.agg * 0.5 + f.culture.militarism * 0.2)) declareWar(w, f, nf, 'to restore the realm', [ev.id]);
    return; // one secession per realm per year
  }
}

// ─── political marriages and claims ─────────────────────────────────────────
function marriageable(w: World, c: Citizen | undefined): c is Citizen {
  if (!c || c.spouse >= 0 || c.prof === 'child' || c.migration !== undefined || c.army !== undefined) return false;
  const a = w.ageOf(c);
  return a >= 16 && a <= 40;
}

function politicalMarriages(w: World) {
  const live = w.factions.filter((f) => alive(f) && govForm(f) !== 'republic' && w.cById.has(f.ruler));
  for (const a of live) {
    const ra = w.cById.get(a.ruler)!;
    const kidsA = ra.children.map((id) => w.cById.get(id)).filter((k): k is Citizen => marriageable(w, k));
    if (!kidsA.length) continue;
    for (const b of live) {
      if (b === a || b.id < a.id) continue;
      const rel = a.relations[b.id], relB = b.relations[a.id];
      if (!rel || !relB || rel.state === 'war' || rel.opinion < 5 || relB.opinion < 5) continue;
      const rb = w.cById.get(b.ruler)!;
      const kidsB = rb.children.map((id) => w.cById.get(id)).filter((k): k is Citizen => marriageable(w, k));
      const pc = w.ext.player?.cit ?? -1; // the player's person is not married off by the court
      const pair = kidsA.flatMap((x) => kidsB.filter((y) => y.sex !== x.sex && x.id !== pc && y.id !== pc).map((y) => [x, y] as const))[0];
      if (!pair || !w.rng.chance(0.25 + (rel.opinion + relB.opinion) / 400)) continue;
      // the child of the smaller realm goes to the larger court
      const [x, y] = pair;
      const [mover, stayer, from, to] = (a._pop ?? 0) >= (b._pop ?? 0) ? [y, x, b, a] : [x, y, a, b];
      const court = w.sById.get(to.capital);
      if (!court) continue;
      const moverName = fullName(mover), stayerName = fullName(stayer), parentName = fullName(from === a ? ra : rb);
      relocate(w, mover, court, true);
      w.marry(stayer, mover);
      rel.opinion = Math.min(100, rel.opinion + 20); relB.opinion = Math.min(100, relB.opinion + 20);
      const ev = w.log('politics', 4, `💍 A royal match: ${moverName}, child of ${parentName} of the ${from.name}, wed ${stayerName} of the ${to.name}, binding the two houses.`, { fac: to.id, cit: mover.id, set: court.id });
      w.note(`match:${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`, ev);
      w.hist(from, `${moverName} married into the ${to.name}`);
      w.hist(to, `${moverName} of the ${from.name} married ${stayerName}`);
      return; // one match a year keeps it rare and meaningful
    }
  }
}

/** When a ruler's line fails at home, kin abroad hold a claim to the throne. */
export function noteClaims(w: World, f: Faction, prevId: number, newRuler: Citizen) {
  const prev = w.cById.get(prevId) ?? w.archive.get(prevId);
  if (!prev || newRuler.dynasty === prev.dynasty && prev.dynasty !== undefined) return;
  for (const kid of prev.children ?? []) {
    const k = w.cById.get(kid);
    if (!k || k.faction === f.id || w.ageOf(k) < 16) continue;
    if (w.ext.claims.some((c) => c.claimant === k.id && c.on === f.id)) continue;
    w.ext.claims.push({ claimant: k.id, on: f.id, since: w.tick });
    w.hist(k, `Claimed the throne of the ${f.name} by blood`, 'plot');
    w.log('politics', 3, `${fullName(k)}, child of the late ${prev.name}, claims the throne of the ${f.name}.`, { fac: k.faction, cit: k.id });
  }
}

function pressClaims(w: World) {
  const claims = w.ext.claims;
  for (let i = claims.length - 1; i >= 0; i--) {
    const cl = claims[i];
    const k = w.cById.get(cl.claimant);
    const target = w.fById.get(cl.on);
    if (!k || !target || !alive(target) || w.tick - cl.since > DAYS_PER_YEAR * 40 || k.faction === cl.on) { claims.splice(i, 1); continue; }
    const host = w.fById.get(k.faction);
    if (!host || !alive(host)) continue;
    const rel = ensureRelation(w, host, target);
    if (cl.pressed !== undefined) {
      // the war for the claim is over: a decisive victory crowns the claimant
      if (rel.state === 'war') continue;
      const ours = rel.warScore, theirs = target.relations[host.id]?.warScore ?? 0;
      if (rel.state === 'truce' && ours - theirs > 30) {
        const ev = w.log('politics', 5, `👑 ${fullName(k)} won the throne of the ${target.name} by force of arms.`, { fac: target.id, cit: k.id, causes: [cl.pressed] });
        w.note(`fac:${target.id}:claim`, ev);
        const old = w.cById.get(target.ruler);
        if (old) { w.hist(old, `Deposed by the claimant ${fullName(k)}`, 'plot'); old.title = undefined; }
        installRuler(w, target, k, 'by right of claim, won in war');
      }
      claims.splice(i, 1);
      continue;
    }
    // press the claim by war if the host is strong enough and willing
    const hostRuler = w.cById.get(host.ruler);
    if (!hostRuler || rel.state !== 'peace' && rel.state !== 'truce' || host === w.playerRealm()) continue;
    const mine = host._pop ?? 0, theirs = target._pop ?? 0;
    const willing = (hostRuler.traits.amb + hostRuler.traits.agg) / 2 + (hostRuler.id === k.id || hostRuler.spouse === k.id || k.parents.includes(hostRuler.id) ? 0.25 : 0);
    if (rel.state === 'peace' && mine > theirs * 0.8 && w.rng.chance(clamp((willing - 0.45) * 0.4 * warlike(w.settings), 0, 0.3))) {
      const ev = w.log('politics', 3, `${fullName(hostRuler)} of the ${host.name} resolved to press the claim of ${fullName(k)} to the throne of the ${target.name}.`, { fac: host.id, cit: k.id });
      declareWar(w, host, target, `to press the claim of ${fullName(k)}`, [ev.id]);
      cl.pressed = ev.id;
    }
  }
}

// ─── trade pacts ────────────────────────────────────────────────────────────
function tradeVolume(w: World, a: Faction, b: Faction) {
  let v = 0;
  for (const s of a._settlements ?? []) for (const k in s.tradeWith) if (w.sById.get(+k)?.faction === b.id) v += s.tradeWith[k];
  return v;
}

function tradePacts(w: World) {
  const live = w.factions.filter(alive);
  const realm = w.playerRealm();
  for (const a of live) for (const b of live) {
    if (b.id <= a.id) continue;
    const ra = a.relations[b.id], rb = b.relations[a.id];
    if (!ra || !rb) continue;
    if (!ra.pact && (a === realm || b === realm)) continue; // the player negotiates the realm's pacts
    if (ra.pact) {
      if (ra.state === 'war' || ra.opinion < -5 || rb.opinion < -5) {
        ra.pact = rb.pact = false;
        w.log('politics', 3, `The trade pact between the ${a.name} and the ${b.name} has lapsed${ra.state === 'war' ? ' in war' : ''}.`, { fac: a.id });
      }
      continue;
    }
    if (ra.state === 'war' || ra.opinion < 20 || rb.opinion < 20) continue;
    const v = tradeVolume(w, a, b) + tradeVolume(w, b, a);
    const openness = (a.culture.openness + b.culture.openness) / 2;
    if (v > 60 && w.rng.chance(clamp(0.1 + openness * 0.3 + v / 2000, 0, 0.6))) {
      ra.pact = rb.pact = true;
      ra.opinion = Math.min(100, ra.opinion + 8); rb.opinion = Math.min(100, rb.opinion + 8);
      w.log('politics', 3, `📜 The ${a.name} and the ${b.name} signed a trade pact, lowering tariffs on ${Math.round(v)} coins of yearly trade.`, { fac: a.id, set: a.capital });
      w.hist(a, `Trade pact with the ${b.name}`);
      w.hist(b, `Trade pact with the ${a.name}`);
    }
  }
}

// ─── espionage ──────────────────────────────────────────────────────────────
function espionage(w: World) {
  const r = w.rng;
  const realm = w.playerRealm();
  for (const f of w.factions) {
    if (!alive(f) || f === realm) continue;
    const ruler = w.cById.get(f.ruler);
    if (!ruler) continue;
    const drive = ruler.traits.int * 0.5 + (1 - ruler.traits.kind) * 0.3 + ruler.traits.amb * 0.2;
    if (f.techs.length < 3 || !r.chance(clamp((drive - 0.4) * 0.12, 0, 0.08))) continue;
    // a rival: at war, or disliked and close
    let target: Faction | undefined, ts = 0;
    for (const k in f.relations) {
      const o = w.fById.get(+k), rel = f.relations[k];
      if (!o || !alive(o)) continue;
      const sc = (rel.state === 'war' ? 60 : 0) - rel.opinion;
      if (sc > 20 && sc > ts) { ts = sc; target = o; }
    }
    if (!target) continue;
    spyOn(w, f, target);
  }
}

/** One spy mission of f against target. Returns what came of it. */
/** Send spies; `cunning` (a spymaster's skill, 0..1) makes them harder to catch. */
/** How watchful a court is against foreign agents (0..1): its ruler's wits and the realm's order. */
export function vigilanceOf(w: World, target: Faction) {
  return (w.cById.get(target.ruler)?.traits.int ?? 0.5) * 0.4 + w.fxOf(target.id).stability * 0.6;
}
export function spyOn(w: World, f: Faction, target: Faction, cunning = 0): { caught: boolean; txt: string } {
  const r = w.rng;
  const vigilance = vigilanceOf(w, target);
  const caught = r.chance(clamp(0.25 + vigilance * 0.5 - cunning * 0.3, 0.05, 0.8));
  const capT = w.sById.get(target.capital);
  if (caught) {
    const relT = ensureRelation(w, target, f);
    relT.opinion = clamp(relT.opinion - 18, -100, 100);
    relT.incidents += 2;
    const ev = w.log('politics', 3, `🕵️ A spy of the ${f.name} was caught in ${capT?.name ?? 'the capital'} of the ${target.name}.`, { fac: target.id, set: target.capital });
    w.note(`spy:${f.id}-${target.id}`, ev);
    return { caught: true, txt: ev.txt };
  }
  // what can be stolen? knowledge first, then sabotage
  const known = new Set(f.techs);
  const stealable = target.techs.filter((t) => !known.has(t) && availableTechs(f.techs).some((x) => x.id === t));
  if (stealable.length) {
    const t = TECH_BY_ID[stealable[Math.floor(r.next() * stealable.length)]];
    f.research.tech = t.id;
    f.research.progress += t.cost * 0.5;
    return { caught: false, txt: w.log('discovery', 3, `🕵️ Spies of the ${f.name} stole the secrets of ${t.name} from the ${target.name}.`, { fac: f.id, set: f.capital }).txt };
  } else if (capT && capT.treasury > 20) {
    const loss = capT.treasury * 0.15;
    capT.treasury -= loss;
    book(capT, 'tribute', -loss);
    capT.unrest = Math.min(1, capT.unrest + 0.05);
    return { caught: false, txt: w.log('politics', 2, `🕵️ Saboteurs struck the treasury of ${capT.name}; ${Math.round(loss)} coins were lost.`, { fac: target.id, set: capT.id }).txt };
  }
  return { caught: false, txt: `The spies of the ${f.name} returned from the ${target.name} with nothing worth taking.` };
}

// ─── government reform ──────────────────────────────────────────────────────
/** A change of government needs both the customs and the people who want it. */
function reform(w: World, f: Faction) {
  const form = govForm(f);
  const c = f.culture;
  const blocs = new Map((f.blocs ?? []).map((b) => [b.k, b]));
  const pw = (k: BlocKind) => blocs.get(k)?.power ?? 0;
  let next: 'monarchy' | 'republic' | 'theocracy' | undefined;
  let why = '';
  const support = regimeSupport(f);
  const hardTimes = f.econ?.state === 'recession' || (f._settlements ?? []).some((s) => s.famine > 0.15);
  if (form !== 'republic' && c.collectivism > 0.55 && c.tradition < 0.55 && pw('merchants') + pw('commoners') > 0.55 && (support < 0.62 || hardTimes) && (w.cById.get(f.ruler)?.renown ?? 0) < 90) {
    next = 'republic'; why = hardTimes ? 'in hard times, merchants and commoners demanded a say' : 'merchants and commoners demanded a say';
  } else if (form !== 'theocracy' && c.piety > 0.68 && f.religion >= 0 && pw('clergy') > 0.08 && support < 0.7) {
    next = 'theocracy'; why = 'the priesthood claimed authority';
  } else if (form !== 'monarchy' && c.tradition > 0.6 && c.collectivism < 0.45 && pw('nobility') + pw('military') > 0.35) {
    next = 'monarchy'; why = 'the great families and the army wanted a crown';
  }
  if (!next || !w.rng.chance(0.15)) return;
  const old = FORM_TEXT[form];
  f.form = next;
  f.law = fittingLaw(f);
  const ev = w.log('politics', 5, `⚖️ The ${f.name} became a ${FORM_TEXT[next].toLowerCase()}: ${why}. Succession: ${LAW_TEXT[f.law]}.`, { fac: f.id, set: f.capital });
  w.note(`fac:${f.id}:reform`, ev);
  w.hist(f, `Reformed from ${old} to ${FORM_TEXT[next]}`);
  renameFaction(w, f);
  // a new republic holds its first election at once
  if (next === 'republic') f.nextElection = w.tick;
}

// ─── orchestration ──────────────────────────────────────────────────────────
export function statecraftTick(w: World) {
  // record every change of ruler, however it happened
  for (const f of w.factions) if (alive(f) && f.ruler !== f.reignOf && f.ruler >= 0) recordReign(w, f);
  const t = w.tick;
  if (t % 30 === 7) {
    // seasonal: conspiracies and spies
    // the realms' adults, gathered once when first needed (seeding a plot changes no one's realm, work or home)
    let by: Map<number, Citizen[]> | undefined;
    const adultsBy = () => (by ??= adultsByRealm(w));
    for (const f of w.factions) if (alive(f) && f.blocs?.length) seedPlots(w, f, adultsBy);
    w.ext.plots = w.ext.plots.filter((p) => advancePlot(w, p));
    espionage(w);
  }
  if (t % DAYS_PER_YEAR === 45) {
    measureBlocs(w);
    for (const f of w.factions) {
      if (!alive(f)) continue;
      f.law ??= fittingLaw(f);
      // customs mature: a tribe that has become a kingdom settles how the crown passes
      const fit = fittingLaw(f);
      if (f.law !== fit && (f.law === 'strongest' || (fit !== 'election' && fit !== 'clergy' && w.rng.chance(0.1)))) {
        f.law = fit;
        w.log('politics', 3, `⚖️ The ${f.name} adopted a new law of succession: ${LAW_TEXT[fit]}.`, { fac: f.id, set: f.capital });
        w.hist(f, `Law of succession: ${LAW_TEXT[fit]}`);
      }
      reform(w, f);
      separatism(w, f);
      // scheduled elections in republics
      if (govForm(f) === 'republic') {
        f.nextElection ??= t + TERM;
        if (t >= f.nextElection) {
          const pool = adultsOf(w, f).filter((c) => w.ageOf(c) >= 25);
          const res = holdElection(w, f, pool, (c) => c.renown + c.traits.cha * 40 + c.skills.lead * 0.5 + c.traits.amb * 15, true);
          if (res && res.winner.id !== f.ruler) {
            const old = w.cById.get(f.ruler);
            if (old) { old.title = undefined; w.hist(old, `Left office after the election`, 'reign'); }
            installRuler(w, f, res.winner, res.how);
          } else if (res) w.hist(res.winner, 'Re-elected', 'reign');
        }
      }
    }
    politicalMarriages(w);
    pressClaims(w);
    tradePacts(w);
    for (const d of w.ext.dynasties) d.prestige *= 0.99;
  }
  rulerTick(w);
}
