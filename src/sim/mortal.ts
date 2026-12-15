// ─── Mortal Mode: one life, lived from inside the simulation ─────────────────
// The player takes up an existing person. That person keeps eating, working,
// ageing, falling ill and being talked to like everyone else; what changes is
// that the player, not the person's own deliberation, decides their work, home,
// learning, love, quarrels, politics and journeys. Every action goes through the
// same rules the world applies to everyone (prices, vacancies, treasuries,
// opinions, laws, distances), so its consequences are the simulation's own.

import { clamp } from '../core/util';
import type { World } from './world';
import { PROF_LABEL } from './world';
import type { Citizen, Faction, PlayerLife, Profession, Settlement } from './types';
import { DAYS_PER_YEAR } from './types';
import { wageOf, sellGoods, setWorkTile, hasB } from './economy';
import { professionScores, adjustRel, compatibility, fight, pickMigrationTarget, relocateFamily, planTrip } from './citizens';
import { estateCost, ESTATES, socialClass, CLASSES } from './persona';
import { startMigration } from './society';
import { govForm } from './politics';

export const ADULT = 14;
const name = (c: { name: string; surname: string }) => `${c.name} ${c.surname}`;

export function playerLife(w: World): PlayerLife | undefined { return w.ext.player; }
export function playerCitizen(w: World): Citizen | undefined {
  const P = w.ext.player;
  return P && P.cit >= 0 ? w.cById.get(P.cit) : undefined;
}

/** Take up a life. Any living person can be chosen; children can act once they come of age. */
export function possess(w: World, c: Citizen, how: 'chosen' | 'heir' = 'chosen'): string {
  const P: PlayerLife = w.ext.player ?? { cit: -1, since: w.tick, autoWork: true, studyUntil: 0, candidate: -1, lastTalk: {}, lastCampaign: -1e9, deeds: [], lives: [] };
  w.ext.player = P;
  P.cit = c.id;
  P.since = w.tick;
  P.autoWork = true;
  P.studyUntil = 0;
  P.candidate = -1;
  P.lastTalk = {};
  P.ended = undefined;
  P.lives.push({ id: c.id, name: name(c), from: w.tick });
  if (P.lives.length > 60) P.lives.shift();
  const txt = how === 'heir' ? `Carried the family's story on as ${name(c)}` : `Began to live as ${name(c)}`;
  deed(w, P, c, txt);
  return txt;
}

/** Let go of the life: the person decides for themselves again. */
export function release(w: World) {
  const P = w.ext.player;
  if (!P) return;
  const c = playerCitizen(w);
  if (c) { c.nextThink = w.tick + 1; const life = P.lives[P.lives.length - 1]; if (life && life.id === c.id) life.to = w.tick; }
  P.cit = -1;
  P.candidate = -1;
  P.studyUntil = 0;
}

function deed(w: World, P: PlayerLife, c: Citizen, txt: string) {
  P.deeds.push({ t: w.tick, txt, cit: c.id });
  if (P.deeds.length > 200) P.deeds.splice(0, P.deeds.length - 200);
}

export type Result = { ok: boolean; msg: string };
const no = (msg: string): Result => ({ ok: false, msg });

/** Why the person cannot act at all right now (or undefined if they can). */
export function blocked(w: World, c: Citizen): string | undefined {
  if (w.ageOf(c) < ADULT) return `${c.name} is a child of ${Math.floor(w.ageOf(c))}: time must pass before they can make their own choices.`;
  if (c.jailUntil > w.tick) return `${c.name} is in jail for another ${Math.ceil((c.jailUntil - w.tick) / DAYS_PER_YEAR * 12)} months.`;
  if (c.migration !== undefined) return `${c.name} is on the road with settlers, looking for a new home.`;
  if (c.army !== undefined) return `${c.name} is away with the army.`;
  if (!c._s) return `${c.name} has no home town right now.`;
  return undefined;
}

// ─── work ────────────────────────────────────────────────────────────────────
export interface JobOption { prof: Profession; open: boolean; why: string; prospect: number }

/** All work, with whether it is open to the person here and why not. Prospects come from the same scoring the world uses. */
export function jobOptions(w: World, c: Citizen): JobOption[] {
  const s = c._s;
  if (!s) return [];
  const scored = new Map(professionScores(w, c, s));
  const pop = s._pop ?? 0;
  const counts = s._counts as Record<Profession, number> | undefined;
  const wage = wageOf(w, s);
  const all: Profession[] = ['farmer', 'fisher', 'hunter', 'woodcutter', 'miner', 'craftsman', 'merchant', 'soldier', 'scholar', 'priest', 'idle'];
  return all.map((prof) => {
    const sc = scored.get(prof);
    let why = '';
    if (sc === undefined) {
      if (prof === 'farmer' || prof === 'fisher' || prof === 'hunter' || prof === 'woodcutter' || prof === 'miner') why = `no ${prof === 'fisher' ? 'fishing waters' : prof === 'miner' ? 'quarry or mine' : prof === 'hunter' ? 'game' : prof === 'woodcutter' ? 'forest' : 'farmland'} near ${s.name}`;
      else if (prof === 'craftsman') why = 'no raw materials or no market for crafts';
      else if (prof === 'merchant') why = pop < 12 ? 'the town is too small for trade' : (counts?.merchant ?? 0) >= pop * 0.08 + 1 ? 'enough merchants already' : 'no profitable route from here';
      else if (prof === 'soldier') why = (counts?.soldier ?? 0) >= s.desiredSoldiers ? 'the garrison is full' : 'the treasury cannot pay another soldier';
      else if (prof === 'scholar') why = c.edu < 1 && c.skills.lore <= 20 ? 'needs schooling first' : pop < 12 ? 'the town is too small' : (counts?.scholar ?? 0) >= s.desiredScholars ? 'no post for a scholar' : 'the treasury cannot pay a scholar';
      else if (prof === 'priest') why = s.religion < 0 ? 'the town has no faith' : c.religion !== s.religion ? 'needs the town\'s faith' : (counts?.priest ?? 0) >= s.desiredPriests ? 'no post at the temple' : 'the treasury cannot pay a priest';
    }
    if (prof === 'merchant' && sc !== undefined && c.wealth < 15) why = 'needs 15 coins to buy goods';
    void wage;
    return { prof, open: sc !== undefined && !why, why, prospect: sc ?? 0 };
  });
}

function takeJob(w: World, P: PlayerLife, c: Citizen, prof: Profession | 'auto'): Result {
  if (prof === 'auto') { P.autoWork = true; c.nextThink = w.tick + 1; deed(w, P, c, 'Left the choice of work to fortune'); return { ok: true, msg: `${c.name} will find work as they see fit.` }; }
  if (c.prof === 'elder') return no(`${c.name} has retired; elders no longer take up work.`);
  const opt = jobOptions(w, c).find((o) => o.prof === prof);
  if (!opt || !opt.open) return no(`Not possible: ${opt?.why ?? 'no such work'}.`);
  if (c.prof === prof) { P.autoWork = false; return { ok: true, msg: `${c.name} keeps working as a ${PROF_LABEL[prof].toLowerCase()}.` }; }
  const old = c.prof;
  c.prof = prof;
  c.profSince = w.tick;
  P.autoWork = false;
  setWorkTile(w, c, -1);
  c.nextThink = w.tick + 1; // a field or boat is found at once
  const txt = `Became a ${PROF_LABEL[prof].toLowerCase()} in ${c._s!.name}${old !== 'idle' ? ` (was ${PROF_LABEL[old].toLowerCase()})` : ''}`;
  w.hist(c, txt);
  deed(w, P, c, txt);
  return { ok: true, msg: txt + '.' };
}

// ─── learning ────────────────────────────────────────────────────────────────
export function tuitionOf(w: World, s: Settlement) { return Math.round(wageOf(w, s) * 20); }
export function teacherOf(w: World, c: Citizen): Citizen | undefined {
  const s = c._s;
  return s?._res?.filter((o) => o !== c && o.prof === 'scholar').sort((a, b) => b.skills.lore - a.skills.lore)[0];
}
function study(w: World, P: PlayerLife, c: Citizen): Result {
  const s = c._s!;
  if (c.edu >= 3) return no(`${c.name} is already learned; there is nothing more the schools of ${s.name} can teach.`);
  if (P.studyUntil > w.tick) return no(`${c.name} is already studying.`);
  const teacher = teacherOf(w, c);
  if (!teacher && !hasB(s, 'library')) return no(`${s.name} has no scholar or library to learn from.`);
  const fee = tuitionOf(w, s);
  if (c.wealth < fee) return no(`A season of study costs ${fee} coins; ${c.name} has ${Math.floor(c.wealth)}.`);
  c.wealth -= fee;
  if (teacher) { teacher.wealth += fee; adjustRel(teacher, c.id, 10); adjustRel(c, teacher.id, 8); }
  else { s.treasury += fee; }
  P.studyUntil = w.tick + 30;
  const txt = `Paid ${fee} coins to study ${teacher ? `with ${name(teacher)}` : `at the library of ${s.name}`} for a season`;
  w.hist(c, txt);
  deed(w, P, c, txt);
  return { ok: true, msg: txt + '. No wages while studying.' };
}

// ─── market & property ───────────────────────────────────────────────────────
export function marketOffer(w: World, c: Citizen) {
  const s = c._s!;
  const pop = Math.max(1, s._pop ?? 1);
  const foodQ = Math.max(0, Math.min(30 - c.food, s.stock.food - pop * 2, c.wealth / s.price.food));
  return {
    food: { qty: foodQ, price: s.price.food },
    sellFood: { qty: Math.max(0, c.food - 10), price: s.price.food * (hasB(s, 'market') ? 1.1 : 1) * (1 - s.taxRate) },
    luxury: { ok: s.stock.luxury >= 1, price: s.price.luxury },
    home: { next: c.estate < 3 ? ESTATES[c.estate + 1] : '', cost: c.estate < 3 ? Math.round(estateCost(c, s)) : 0 },
  };
}
function buy(w: World, P: PlayerLife, c: Citizen, item: 'food' | 'luxury' | 'home'): Result {
  const s = c._s!;
  const m = marketOffer(w, c);
  if (item === 'food') {
    const q = Math.floor(m.food.qty);
    if (q < 1) return no(c.wealth < s.price.food ? 'Not enough coins for food.' : c.food >= 29 ? 'The larder is full.' : `${s.name} has no food to spare.`);
    s.stock.food -= q; c.food += q; c.wealth -= q * s.price.food;
    deed(w, P, c, `Bought ${q} days of food in ${s.name}`);
    return { ok: true, msg: `Bought ${q} days of food for ${Math.round(q * s.price.food)} coins.` };
  }
  if (item === 'luxury') {
    if (!m.luxury.ok) return no(`The market of ${s.name} has no fine goods.`);
    if (c.wealth < s.price.luxury) return no(`Fine goods cost ${s.price.luxury.toFixed(1)} coins.`);
    s.stock.luxury -= 1; c.wealth -= s.price.luxury; c.lux = Math.min(1, c.lux + 0.35);
    deed(w, P, c, `Bought fine goods in ${s.name}`);
    return { ok: true, msg: `Bought fine goods for ${s.price.luxury.toFixed(1)} coins: a small pleasure.` };
  }
  if (c.estate >= 3) return no(`${c.name} already owns a manor.`);
  const cost = estateCost(c, s);
  if (c.wealth < cost) return no(`${m.home.next[0].toUpperCase() + m.home.next.slice(1)} in ${s.name} costs ${Math.round(cost)} coins; ${c.name} has ${Math.floor(c.wealth)}.`);
  c.wealth -= cost; s.treasury += cost; c.estate++;
  s.stock.wood -= Math.min(s.stock.wood, c.estate * 4);
  const txt = `Bought ${ESTATES[c.estate]} in ${s.name}`;
  w.hist(c, txt, 'home');
  deed(w, P, c, txt);
  if (c.estate === 3) w.log('social', 2, `${name(c)} built a manor in ${s.name}.`, { cit: c.id, set: s.id });
  return { ok: true, msg: `${txt} for ${Math.round(cost)} coins.` };
}
function sell(w: World, P: PlayerLife, c: Citizen): Result {
  const s = c._s!;
  const q = Math.floor(c.food - 10);
  if (q < 1) return no('Only enough food for the coming days; nothing to sell.');
  const before = c.wealth;
  c.food -= q;
  sellGoods(w, c, s, 'food', q);
  deed(w, P, c, `Sold ${q} days of food in ${s.name}`);
  return { ok: true, msg: `Sold ${q} days of food for ${Math.round(c.wealth - before)} coins after tax.` };
}

// ─── people ──────────────────────────────────────────────────────────────────
export interface Acquaintance { c: Citizen; mine: number; theirs: number; kin: string }
export function kinOf(c: Citizen, o: Citizen): string {
  if (c.spouse === o.id) return 'spouse';
  if (c.parents.includes(o.id)) return 'parent';
  if (c.children.includes(o.id)) return 'child';
  if (o.parents.some((p) => c.parents.includes(p))) return 'sibling';
  return '';
}
/** Family, then people the person knows, then a few strangers in town. */
export function acquaintances(w: World, c: Citizen, strangers = 6): Acquaintance[] {
  const seen = new Set<number>([c.id]);
  const out: Acquaintance[] = [];
  const add = (o: Citizen | undefined) => {
    if (!o || seen.has(o.id)) return;
    seen.add(o.id);
    out.push({ c: o, mine: c.rel.get(o.id) ?? 0, theirs: o.rel.get(c.id) ?? 0, kin: kinOf(c, o) });
  };
  for (const id of [c.spouse, ...c.children, ...c.parents]) add(w.cById.get(id));
  const known = Array.from(c.rel.entries()).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  for (const [id] of known) { const o = w.cById.get(id); if (o && o.home === c.home) add(o); if (out.length > 24) break; }
  const res = (c._s?._res ?? []).filter((o) => o.prof !== 'child' && !seen.has(o.id));
  // strangers: a stable selection that changes week by week
  const week = Math.floor(w.tick / 7);
  res.sort((a, b) => ((a.id * 2654435761 + week) % 1000) - ((b.id * 2654435761 + week) % 1000));
  for (const o of res.slice(0, strangers)) add(o);
  return out;
}
export function canMarry(w: World, c: Citizen, o: Citizen): string | undefined {
  if (c.spouse >= 0) return `${c.name} is already married.`;
  if (o.spouse >= 0) return `${o.name} is married.`;
  if (o.sex === c.sex) return `In this world only a man and a woman marry.`;
  if (w.ageOf(o) < 16 || w.ageOf(c) < 16) return 'Too young to marry.';
  if (Math.abs(w.ageOf(o) - w.ageOf(c)) >= 14) return 'Too far apart in age for the customs of this world.';
  if (kinOf(c, o)) return 'They are family.';
  if (o.home !== c.home) return `${o.name} lives elsewhere.`;
  return undefined;
}
function social(w: World, P: PlayerLife, c: Citizen, k: 'talk' | 'gift' | 'propose' | 'duel', id: number): Result {
  const o = w.cById.get(id);
  const s = c._s!;
  if (!o) return no('That person is no longer alive.');
  if (o.home !== c.home || o.migration !== undefined) return no(`${o.name} is not in ${s.name}.`);
  if (o.prof === 'child' && k !== 'talk') return no(`${o.name} is a child.`);
  const before = o.rel.get(c.id) ?? 0;
  const after = () => Math.round((o.rel.get(c.id) ?? 0) - before);
  const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
  if (k === 'talk') {
    const last = P.lastTalk[o.id] ?? -1e9;
    if (w.tick - last < 1) return no(`${c.name} already spent today with ${o.name}.`);
    P.lastTalk[o.id] = w.tick;
    const comp = compatibility(w, c, o);
    const delta = (comp - 0.45) * 14 + c.traits.cha * 8 + 3 + w.rng.gauss() * 4;
    adjustRel(o, c.id, delta);
    adjustRel(c, o.id, delta * 0.8 + o.traits.cha * 3);
    const mine = c.rel.get(o.id) ?? 0;
    if (mine > 60 && !c.mem.some((m) => m.k === 'friend' && m.who === o.id)) w.remember(c, { k: 'friend', v: 0.5, w: 0.5, who: o.id, txt: `Became close friends with ${o.name}` });
    const d = after();
    const mood = d >= 6 ? 'They got on well' : d > 0 ? 'A pleasant hour' : d > -4 ? 'An awkward conversation' : 'They did not get along';
    deed(w, P, c, `Spent time with ${name(o)}: ${mood.toLowerCase()} (${sign(d)})`);
    // forget visit records of the long dead
    if (Object.keys(P.lastTalk).length > 400) P.lastTalk = {};
    return { ok: true, msg: `${mood}. ${o.name}'s opinion of ${c.name}: ${Math.round(o.rel.get(c.id) ?? 0)} (${sign(d)}).` };
  }
  if (k === 'gift') {
    const amt = Math.max(5, Math.round(c.wealth * 0.1));
    if (c.wealth < amt) return no(`A fitting gift costs ${amt} coins.`);
    c.wealth -= amt; o.wealth += amt;
    adjustRel(o, c.id, clamp(6 + (amt / (o.wealth + 10)) * 30, 6, 28));
    if (o.hunger > 0.3) w.remember(o, { k: 'helped', v: 0.6, w: 0.6, who: c.id, txt: `${name(c)} helped in a time of need` });
    const d = after();
    deed(w, P, c, `Gave ${amt} coins to ${name(o)} (${sign(d)})`);
    return { ok: true, msg: `Gave ${amt} coins to ${o.name}. Their opinion: ${Math.round(o.rel.get(c.id) ?? 0)} (${sign(d)}).` };
  }
  if (k === 'propose') {
    const bar = canMarry(w, c, o);
    if (bar) return no(bar);
    const theirs = o.rel.get(c.id) ?? 0;
    const p = theirs <= 25 ? 0 : clamp((theirs - 25) / 55 + (compatibility(w, c, o) - 0.5) * 0.5, 0, 0.95);
    if (w.rng.chance(p)) {
      w.marry(c, o);
      deed(w, P, c, `Married ${name(o)}`);
      return { ok: true, msg: `${o.name} said yes! ${name(c)} and ${name(o)} are married.` };
    }
    adjustRel(o, c.id, -6);
    adjustRel(c, o.id, -4);
    w.remember(c, { k: 'feud', v: -0.25, w: 0.4, who: o.id, txt: `Was turned down by ${o.name}` });
    const txt = `Proposed to ${name(o)} and was refused`;
    w.hist(c, txt);
    deed(w, P, c, txt);
    return { ok: false, msg: theirs <= 25 ? `${o.name} hardly knows ${c.name} (opinion ${Math.round(theirs)}) and refused. Spend time together first.` : `${o.name} refused, for now.` };
  }
  // duel
  if (w.ageOf(o) < ADULT) return no('One does not duel a child.');
  const f = w.fById.get(s.faction);
  const honour = !!f && (f.culture.tradition > 0.55 || f.culture.militarism > 0.6);
  const txt = `Challenged ${name(o)} to a duel in ${s.name}`;
  w.hist(c, txt, 'deed');
  deed(w, P, c, txt + (honour ? '' : ' (duels are not lawful here)'));
  fight(w, c, o, s, 'duel');
  const alive = w.cById.has(c.id), theyLive = w.cById.has(o.id);
  if (!alive) return { ok: true, msg: `${c.name} fell in the duel.` };
  if (!theyLive) return { ok: true, msg: `${o.name} was killed in the duel.${honour ? '' : ` Duels are murder in the ${f?.name ?? 'realm'}: ${c.name} will face the law.`}` };
  // the loser carries the memory of the beating (fight() records it)
  const won = !c.mem.some((m) => m.k === 'attacked' && m.who === o.id && m.t === w.tick);
  return { ok: true, msg: `${won ? `${c.name} beat ${o.name}` : `${o.name} beat ${c.name}`}; both live. Health now ${Math.round(c.health * 100)}%.` };
}

// ─── politics ────────────────────────────────────────────────────────────────
export function politicalStanding(w: World, c: Citizen) {
  const f = w.fById.get(c.faction);
  const s = c._s;
  const republic = !!f && govForm(f) === 'republic';
  return {
    faction: f, republic,
    nextElection: republic && f!.nextElection !== undefined ? f!.nextElection : undefined,
    candidate: w.ext.player?.candidate === f?.id,
    governor: s ? w.cById.get(s.leader) : undefined,
    ruler: f ? w.cById.get(f.ruler) : undefined,
    campaignCost: Math.round(15 + c.wealth * 0.1),
    cls: CLASSES[socialClass(w, c)],
  };
}
function stand(w: World, P: PlayerLife, c: Citizen): Result {
  const f = w.fById.get(c.faction);
  if (!f) return no('Not part of any people.');
  if (govForm(f) !== 'republic') return no(`The ${f.name} does not elect its ${f.rulerTitle}: ${f.rulerTitle === 'Elder' || f.rulerTitle === 'Chief' ? 'custom' : 'birth or force'} decides.`);
  if (w.ageOf(c) < 25) return no('Candidates must be at least 25.');
  if (c.notoriety >= 40) return no(`${c.name} is too notorious to stand.`);
  if (f.ruler === c.id) return no(`${c.name} already holds office and will stand again.`);
  P.candidate = f.id;
  const when = f.nextElection !== undefined ? Math.max(0, Math.ceil((f.nextElection - w.tick) / DAYS_PER_YEAR)) : 0;
  const txt = `Declared a candidacy for ${f.rulerTitle} of the ${f.name}`;
  w.hist(c, txt);
  deed(w, P, c, txt);
  return { ok: true, msg: `${txt}. The vote is ${when <= 0 ? 'within the year' : `in about ${when} year${when > 1 ? 's' : ''}`}; voters weigh friendship, renown, faith, class and home town.` };
}
function campaign(w: World, P: PlayerLife, c: Citizen): Result {
  const s = c._s!;
  if (w.tick - P.lastCampaign < 10) return no('Supporters need a little time between rallies (10 days).');
  const cost = Math.round(15 + c.wealth * 0.1);
  if (c.wealth < cost) return no(`A gathering costs ${cost} coins.`);
  c.wealth -= cost;
  // the coins feed the town: food and drink bought from its sellers
  const sellers = (s._res ?? []).filter((o) => o !== c && (o.prof === 'farmer' || o.prof === 'craftsman' || o.prof === 'merchant'));
  if (sellers.length) for (const o of sellers) o.wealth += cost / sellers.length; else s.treasury += cost;
  P.lastCampaign = w.tick;
  const res = (s._res ?? []).filter((o) => o !== c && o.prof !== 'child');
  let swayed = 0;
  for (let k = 0; k < Math.min(14, res.length); k++) {
    const o = res[Math.floor(w.rng.next() * res.length)];
    const d = 2 + c.traits.cha * 7 + (o.religion === c.religion && c.religion >= 0 ? 2 : 0) - Math.abs(socialClass(w, o) - socialClass(w, c)) * 1.5;
    adjustRel(o, c.id, d);
    if (d > 3) swayed++;
  }
  c.renown += cost / 6;
  c.skills.lead = Math.min(100, c.skills.lead + 0.6);
  const txt = `Held a gathering in ${s.name} (${cost} coins): ${swayed} people warmed to ${c.name}`;
  deed(w, P, c, txt);
  return { ok: true, msg: txt + `. Renown is now ${Math.round(c.renown)}.` };
}

// ─── journeys ────────────────────────────────────────────────────────────────
export interface Destination { s: Settlement; dist: number; ok: boolean; why: string; f?: Faction }
export function destinations(w: World, c: Citizen): Destination[] {
  const s = c._s;
  if (!s) return [];
  const maxD = 40 * w.fxOf(c.faction).travel;
  return w.settlements.filter((o) => o !== s).map((o) => {
    const dist = Math.hypot(o.x - s.x, o.y - s.y);
    const f = w.fById.get(o.faction);
    let why = '';
    if (dist > maxD) why = 'too far to travel with what this people knows';
    else if (!w.reachable(c.faction, s.x, s.y, o.x, o.y)) why = 'cannot be reached overland or by known sea routes';
    else if (f && f.id !== c.faction && f.relations[c.faction]?.state === 'war') why = `the ${f.name} is at war with your people`;
    return { s: o, dist, ok: !why, why, f };
  }).sort((a, b) => a.dist - b.dist);
}
function moveTo(w: World, P: PlayerLife, c: Citizen, to: number): Result {
  const d = destinations(w, c).find((x) => x.s.id === to);
  if (!d) return no('No such town.');
  if (!d.ok) return no(`Cannot move to ${d.s.name}: ${d.why}.`);
  const fromName = c._s!.name;
  const estate = c.estate;
  relocateFamily(w, c, d.s, 'by their own choice');
  if (c.home !== d.s.id) return no('The move did not happen.');
  P.autoWork = true; // new town, new work: until the player chooses again
  const txt = `Moved from ${fromName} to ${d.s.name}${d.f && d.f.id !== c.faction ? '' : ''}${estate > 0 ? ' (the old home was sold for half its worth)' : ''}`;
  deed(w, P, c, txt);
  return { ok: true, msg: `${txt}. ${c.name} is now of the ${w.fById.get(c.faction)?.name ?? 'wilds'}.` };
}
function found(w: World, P: PlayerLife, c: Citizen): Result {
  const s = c._s!;
  if (w.ageOf(c) < 18 || w.ageOf(c) >= 60) return no('Settlers follow someone between 18 and 60.');
  if (c.renown + c.traits.cha * 40 <= 25) return no(`Nobody would follow ${c.name} yet: more renown is needed (now ${Math.round(c.renown)}).`);
  if ((s._pop ?? 0) < 18 && s.famine < 0.3) return no(`${s.name} is too small to spare settlers.`);
  const f = w.fById.get(s.faction);
  if (f?.ruler === c.id) return no('A ruler cannot abandon the realm to found a village.');
  startMigration(w, c, s);
  if (c.migration === undefined) return no(s.noSite ? 'No free land is within reach of this town.' : 'Settlers left this town less than a year ago; none are ready to go again.');
  const m = w.migrations.find((x) => x.id === c.migration);
  const txt = `Led ${m ? m.members.length : 'a band of'} settlers out of ${s.name} to found a new home`;
  w.hist(c, txt, 'deed');
  deed(w, P, c, txt);
  return { ok: true, msg: txt + '.' };
}
function caravan(w: World, P: PlayerLife, c: Citizen): Result {
  if (c.prof !== 'merchant') return no(`Only merchants lead caravans; ${c.name} is a ${PROF_LABEL[c.prof].toLowerCase()}.`);
  if (c.trip) return no(`${c.name} is already on the road.`);
  if (!planTrip(w, c, c._s!)) return no('No profitable deal from here right now: prices are too even, or there is too little coin.');
  const t = c.trip!;
  const dest = w.sById.get(t.to);
  const txt = `Set out with ${Math.round(t.qty)} ${t.good} for ${dest?.name ?? 'a far town'} (spent ${Math.round(t.cost)} coins)`;
  deed(w, P, c, txt);
  return { ok: true, msg: txt + '.' };
}

// ─── the single entry point ──────────────────────────────────────────────────
export type Act =
  | { k: 'job'; prof: Profession | 'auto' }
  | { k: 'study' }
  | { k: 'buy'; item: 'food' | 'luxury' | 'home' }
  | { k: 'sell' }
  | { k: 'talk' | 'gift' | 'propose' | 'duel'; who: number }
  | { k: 'stand' } | { k: 'campaign' }
  | { k: 'move'; to: number } | { k: 'found' } | { k: 'caravan' };

/** Apply one player action to the world, between days. */
export function act(w: World, a: Act): Result {
  const P = w.ext.player;
  const c = playerCitizen(w);
  if (!P || !c) return no('No life is being lived.');
  const why = blocked(w, c);
  if (why) return no(why);
  w.finishTick();
  switch (a.k) {
    case 'job': return takeJob(w, P, c, a.prof);
    case 'study': return study(w, P, c);
    case 'buy': return buy(w, P, c, a.item);
    case 'sell': return sell(w, P, c);
    case 'talk': case 'gift': case 'propose': case 'duel': return social(w, P, c, a.k, a.who);
    case 'stand': return stand(w, P, c);
    case 'campaign': return campaign(w, P, c);
    case 'move': return moveTo(w, P, c, a.to);
    case 'found': return found(w, P, c);
    case 'caravan': return caravan(w, P, c);
  }
}

/** People to suggest when choosing a life: a spread of ages, places and fortunes. */
export function suggestLives(w: World, n = 8): Citizen[] {
  const adults = w.citizens.filter((c) => w.ageOf(c) >= 16 && w.ageOf(c) < 45 && c.home >= 0 && c.migration === undefined && c.army === undefined && c.jailUntil <= w.tick);
  if (!adults.length) return [];
  const bySet = new Map<number, Citizen[]>();
  for (const c of adults) { const l = bySet.get(c.home) ?? []; l.push(c); bySet.set(c.home, l); }
  const out: Citizen[] = [];
  const towns = Array.from(bySet.keys()).sort((a, b) => (bySet.get(b)!.length - bySet.get(a)!.length));
  // the most different people of each town in turn: richest, poorest, the most renowned
  const picks = [(l: Citizen[]) => l.slice().sort((a, b) => b.wealth - a.wealth)[0], (l: Citizen[]) => l.slice().sort((a, b) => a.wealth - b.wealth)[0], (l: Citizen[]) => l.slice().sort((a, b) => b.renown - a.renown)[0]];
  for (let round = 0; out.length < n && round < picks.length; round++)
    for (const t of towns) { const c = picks[round](bySet.get(t)!); if (c && !out.includes(c)) out.push(c); if (out.length >= n) break; }
  return out;
}
export { pickMigrationTarget };
