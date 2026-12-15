// ─── Individual depth: temperament, fears, loves, lifelong ambitions, schooling,
// careers, homes and social standing. Everything here changes what people do
// (careers, moves, marriages, goals); the labels are only the visible part.

import { clamp } from '../core/util';
import type { World } from './world';
import { type Citizen, type Settlement, type Profession, type GoalKind, DAYS_PER_YEAR } from './types';
import { hasB } from './economy';
import { book } from './finance';

export type Fear = 'hunger' | 'war' | 'plague' | 'poverty' | 'solitude' | 'failure' | 'the gods' | 'the sea' | 'strangers';
export type Love = 'the sea' | 'the forest' | 'the land' | 'learning' | 'commerce' | 'craft' | 'faith' | 'glory' | 'city life' | 'quiet' | 'family';
export type AmbitionKind = 'rule' | 'riches' | 'mastery' | 'found' | 'family' | 'faith' | 'glory' | 'knowledge' | 'love' | 'peace';

export const AMBITION_TEXT: Record<AmbitionKind, string> = {
  rule: 'to rule', riches: 'to grow rich', mastery: 'to master a trade', found: 'to found a town', family: 'to raise a large family',
  faith: 'to devote a life to the gods', glory: 'to win glory', knowledge: 'to understand the world', love: 'to find true love', peace: 'to live in peace',
};
const AMBITION_GOAL: Record<AmbitionKind, [GoalKind, number][]> = {
  rule: [['power', 1.2]], riches: [['wealth', 1]], mastery: [['mastery', 1]], found: [['found', 1]], family: [['family', 1]],
  faith: [['faith', 0.9]], glory: [['power', 0.6]], knowledge: [['mastery', 0.8]], love: [['family', 0.8]], peace: [['content', 0.8]],
};
/** Weight an ambition adds to a short-term goal. */
export function ambitionGoalBonus(c: Citizen, g: GoalKind): number {
  if (!c.ambition || c.ambition.done) return 0;
  for (const [k, v] of AMBITION_GOAL[c.ambition.k as AmbitionKind] ?? []) if (k === g) return v;
  return 0;
}

const LOVE_PROF: Partial<Record<Love, Profession[]>> = {
  'the sea': ['fisher'], 'the forest': ['woodcutter', 'hunter'], 'the land': ['farmer'], learning: ['scholar'], commerce: ['merchant'],
  craft: ['craftsman', 'miner'], faith: ['priest'], glory: ['soldier'],
};
/** How much this person's loves and fears pull them toward a profession. */
export function professionAffinity(c: Citizen, p: Profession): number {
  let k = 1;
  if (c.likes && LOVE_PROF[c.likes as Love]?.includes(p)) k *= 1.3;
  if (c.fear === 'war' && p === 'soldier') k *= 0.45;
  if (c.fear === 'the sea' && p === 'fisher') k *= 0.4;
  if (c.fear === 'hunger' && (p === 'farmer' || p === 'fisher' || p === 'hunter')) k *= 1.2;
  if (c.fear === 'poverty' && p === 'merchant') k *= 1.15;
  if (c.fear === 'the gods' && p === 'priest') k *= 1.3;
  return k;
}

/** Temperament in a few words, from traits alone. */
export function temperament(c: Citizen): string {
  const t = c.traits;
  const words: string[] = [];
  if (t.kind > 0.7) words.push('kind'); else if (t.kind < 0.3) words.push('ruthless');
  if (t.agg > 0.7) words.push('hot-tempered'); else if (t.agg < 0.25) words.push('gentle');
  if (t.amb > 0.72) words.push('ambitious');
  if (t.int > 0.72) words.push('clever'); else if (t.int < 0.25) words.push('simple');
  if (t.cha > 0.72) words.push('charming');
  if (t.pie > 0.72) words.push('devout'); else if (t.pie < 0.2) words.push('irreverent');
  if (t.cur > 0.72) words.push('restless');
  if (t.soc < 0.25) words.push('reclusive'); else if (t.soc > 0.75) words.push('gregarious');
  return words.slice(0, 4).join(', ') || 'unremarkable';
}

/** A one-phrase archetype for headers and biographies. */
export function archetype(c: Citizen): string {
  const t = c.traits;
  if (t.amb > 0.68 && t.kind < 0.35 && t.cha > 0.55) return 'a schemer';
  if (t.amb > 0.68 && t.cha > 0.6) return 'a born leader';
  if (t.agg > 0.68 && t.str > 0.6) return 'a brawler';
  if (t.int > 0.7 && t.cur > 0.6) return 'a seeker of knowledge';
  if (t.pie > 0.72) return 'a pious soul';
  if (t.kind > 0.72 && t.soc > 0.6) return 'a generous heart';
  if (t.cur > 0.72) return 'a wanderer at heart';
  if (t.soc < 0.25) return 'a loner';
  if (t.amb < 0.3 && t.kind > 0.5) return 'a quiet, contented sort';
  return 'an ordinary person';
}

// ─── coming of age ──────────────────────────────────────────────────────────
/** Childhood leaves its mark: fears from what was lived through, loves from family and land. */
export function comingOfAge(w: World, c: Citizen, s: Settlement | undefined) {
  const r = w.rng;
  const t = c.traits;
  // fears are shaped by memories first, temperament second
  const fears: [Fear, number][] = [
    ['hunger', c.mem.some((m) => m.k === 'famine') ? 3 : 0.3],
    ['war', c.mem.some((m) => m.k === 'war' || m.k === 'conquered' || (m.k === 'lost_kin' && m.fac !== undefined)) ? 3 : 0.3 + (1 - t.agg) * 0.4],
    ['plague', c.mem.some((m) => m.k === 'plague') ? 2.5 : 0.25],
    ['poverty', 0.3 + t.amb * 0.6],
    ['solitude', t.soc * 0.8],
    ['failure', t.amb * t.int * 1.2],
    ['the gods', t.pie * 0.7],
    ['the sea', 0.2],
    ['strangers', (1 - t.cur) * 0.5],
  ];
  c.fear = r.weighted(fears, (f) => f[1] * f[1])?.[0] ?? '';
  // loves follow the parents' work, the land around, and temperament
  const parentProfs = c.parents.map((id) => w.cById.get(id)?.prof).filter(Boolean) as Profession[];
  const fromParent = (p: Profession) => (parentProfs.includes(p) ? 1.5 : 0);
  const coastal = s ? w.T.fishAcc[s.tile] > 0.3 : false;
  const loves: [Love, number][] = [
    ['the sea', (coastal ? 0.8 : 0.1) + fromParent('fisher')],
    ['the forest', 0.3 + fromParent('woodcutter') + fromParent('hunter')],
    ['the land', 0.5 + fromParent('farmer')],
    ['learning', t.int * t.cur * 1.5 + fromParent('scholar')],
    ['commerce', t.cha * t.amb + fromParent('merchant')],
    ['craft', 0.4 + fromParent('craftsman')],
    ['faith', t.pie * 0.9 + fromParent('priest')],
    ['glory', t.agg * t.amb * 1.4 + fromParent('soldier')],
    ['city life', t.soc * 0.6],
    ['quiet', (1 - t.soc) * 0.6],
    ['family', 0.3 + t.kind * 0.5],
  ];
  c.likes = r.weighted(loves, (l) => l[1] * l[1])?.[0] ?? '';
  // a lifelong ambition
  const amb: [AmbitionKind, number][] = [
    ['rule', t.amb * t.cha * 1.6],
    ['riches', t.amb * (1.2 - t.kind) + (c.fear === 'poverty' ? 0.5 : 0)],
    ['mastery', t.int * 0.5 + t.str * 0.2 + (c.fear === 'failure' ? 0.5 : 0)],
    ['found', t.amb * t.cur * 1.1],
    ['family', t.kind * t.soc + (c.likes === 'family' ? 0.6 : 0)],
    ['faith', t.pie * 0.9 + (c.likes === 'faith' ? 0.5 : 0)],
    ['glory', t.agg * t.amb * 1.3 + (c.likes === 'glory' ? 0.5 : 0)],
    ['knowledge', t.int * t.cur * 1.1 + (c.likes === 'learning' ? 0.5 : 0)],
    ['love', t.soc * 0.5 + (c.fear === 'solitude' ? 0.6 : 0)],
    ['peace', (1 - t.amb) * t.kind * 0.9],
  ];
  const a = r.weighted(amb, (x) => x[1] * x[1])?.[0] ?? 'peace';
  c.ambition = { k: a, since: w.tick };
  // schooling sets a head start
  c.skills.lore = Math.min(100, c.skills.lore + c.edu * 8);
  c.skills.trade = Math.min(100, c.skills.trade + c.edu * 3);
  // apprenticeship: a parent's craft rubs off
  const mentor = c.parents.map((id) => w.cById.get(id)).filter((p): p is Citizen => !!p && p.home === c.home && p.prof !== 'child').sort((a2, b2) => b2.renown - a2.renown)[0];
  if (mentor) {
    const sk = PROF_SKILL[mentor.prof];
    if (sk) c.skills[sk] = Math.min(100, c.skills[sk] + Math.min(15, mentor.skills[sk] * 0.25));
    c.mentor = mentor.id;
  }
  if (c.edu >= 2) w.hist(c, `Finished ${c.edu >= 3 ? 'a scholar’s education' : 'school'}${s && hasB(s, 'library') ? ` at the library of ${s.name}` : ''}`, 'edu');
  w.hist(c, `Longed ${AMBITION_TEXT[a]}${c.fear ? `; feared ${c.fear}` : ''}`, 'ambition');
}

export const PROF_SKILL: Partial<Record<Profession, keyof Citizen['skills']>> = {
  farmer: 'farm', fisher: 'farm', hunter: 'war', woodcutter: 'farm', miner: 'craft', craftsman: 'craft', merchant: 'trade', scholar: 'lore',
  soldier: 'war', priest: 'lore',
};

/** Children learn letters where there are books, teachers and families who can spare them. */
export function schooling(w: World, c: Citizen, s: Settlement, age: number) {
  if (age < 6 || c.edu >= 3) return;
  const parents = c.parents.map((id) => w.cById.get(id)).filter((p): p is Citizen => !!p);
  const lore = parents.reduce((a, p) => Math.max(a, p.skills.lore), 0);
  const wealth = parents.reduce((a, p) => a + p.wealth, 0);
  const scholars = s._counts?.scholar ?? 0;
  const f = w.fById.get(s.faction);
  const writing = f?.techs.includes('writing') ? 1 : 0.25;
  // a town that pays its teachers schools more of its children (budget.ts)
  const funded = (s.schoolFund ?? 0) >= 3;
  const p = 0.012 * writing * (0.3 + c.traits.int) * (1 + lore / 40 + Math.min(1, wealth / 200) + (hasB(s, 'library') ? 1.2 : 0) + Math.min(1, scholars * 0.3) + (funded ? 1 : 0)) / (1 + c.edu * 1.5);
  if (w.rng.chance(p)) { c.edu++; if (funded) s.schoolFund -= 3; }
}

// ─── careers ────────────────────────────────────────────────────────────────
export const RANKS = ['Apprentice', 'Journeyman', 'Master', 'Grandmaster'];
export function rankOfSkill(v: number) { return v >= 93 ? 3 : v >= 68 ? 2 : v >= 35 ? 1 : 0; }
const PROF_NOUN: Partial<Record<Profession, string>> = {
  farmer: 'farmer', fisher: 'fisher', hunter: 'hunter', woodcutter: 'woodcutter', miner: 'miner', craftsman: 'artisan', merchant: 'merchant',
  scholar: 'scholar', soldier: 'soldier', priest: 'priest',
};
export function careerTitle(c: Citizen): string | undefined {
  const sk = PROF_SKILL[c.prof];
  const noun = PROF_NOUN[c.prof];
  if (!sk || !noun) return undefined;
  return `${RANKS[rankOfSkill(c.skills[sk])]} ${noun}`;
}
const SKILL_BIT: Record<keyof Citizen['skills'], number> = { farm: 0, craft: 1, war: 2, lore: 3, trade: 4, lead: 5 };
const PROF_BIT: Partial<Record<Profession, number>> = { farmer: 0, fisher: 1, hunter: 2, woodcutter: 3, miner: 4, craftsman: 5, merchant: 6, scholar: 7, soldier: 8, priest: 9 };
/** Recognise promotions as skills grow. `c.rank` holds honours already given (2 bits per trade) so they are never repeated. */
export function checkCareer(w: World, c: Citizen) {
  const sk = PROF_SKILL[c.prof];
  const pb = PROF_BIT[c.prof];
  if (!sk || pb === undefined) return;
  void SKILL_BIT;
  const rk = rankOfSkill(c.skills[sk]);
  const had = (c.rank >> (pb * 2)) & 3;
  if (rk > had) {
    c.rank = (c.rank & ~(3 << (pb * 2))) | (rk << (pb * 2));
    if (rk >= 2) {
      c.renown += rk === 3 ? 15 : 6;
      w.hist(c, `Recognised as a ${careerTitle(c)!.toLowerCase()}`, 'career');
      w.remember(c, { k: 'promoted', v: 0.6, w: 0.7, txt: `Became a ${careerTitle(c)!.toLowerCase()}` });
      if (rk === 3) w.log('social', 2, `${c.name} ${c.surname} is hailed as a ${careerTitle(c)!.toLowerCase()}${c._s ? ` in ${c._s.name}` : ''}.`, { cit: c.id, set: c.home });
    }
  }
}
/** Highest honour reached in any trade (0..3). */
export function bestRank(c: Citizen) { let m = 0; for (let i = 0; i < 10; i++) m = Math.max(m, (c.rank >> (i * 2)) & 3); return m; }

// ─── homes and standing ─────────────────────────────────────────────────────
export const ESTATES = ['a shared roof', 'a hut', 'a house', 'a manor'];
const ESTATE_COST = [0, 0.4, 1.6, 6]; // in multiples of the town's average savings
/** People with savings buy themselves a better home; the town sells the plot. */
export function estateCost(c: Citizen, s: Settlement) {
  return ESTATE_COST[Math.min(3, c.estate + 1)] * ((s.avgWealth ?? 20) + 20) * (0.8 + (s._pop ?? 0) / 300);
}
export function considerHome(w: World, c: Citizen, s: Settlement) {
  if (c.estate >= 3) return;
  const cost = estateCost(c, s);
  if (c.wealth < cost * 1.5) return;
  c.wealth -= cost;
  s.treasury += cost;
  book(s, 'gift', cost);
  c.estate++;
  s.stock.wood -= Math.min(s.stock.wood, c.estate * 4); // timber for the new home
  if (c.estate >= 2) w.hist(c, `Bought ${ESTATES[c.estate]} in ${s.name}`, 'home');
  if (c.estate === 3) w.log('social', 2, `${c.name} ${c.surname} built a manor in ${s.name}.`, { cit: c.id, set: s.id });
}

export const CLASSES = ['outcast', 'poor', 'commoner', 'prosperous', 'gentry', 'nobility', 'royalty'];
/** Social standing, from title, wealth, home, renown and reputation. */
export function socialClass(w: World, c: Citizen): number {
  const f = w.fById.get(c.faction);
  if (f && (f.ruler === c.id || (f.ruler >= 0 && (c.parents.includes(f.ruler) || c.spouse === f.ruler)))) return 6;
  if (c.notoriety > 40) return 0;
  if (c.title || (c.dynasty !== undefined && c.renown > 30)) return 5;
  const avg = c._s?.avgWealth ?? 20;
  if (c.estate >= 3 || c.wealth > avg * 5 + 150) return 4;
  if (c.estate >= 2 || c.wealth > avg * 1.6) return 3;
  if (c.wealth < avg * 0.3 && c.estate === 0) return 1;
  return 2;
}

// ─── lifelong ambitions ─────────────────────────────────────────────────────
/** Check whether a lifelong dream has come true (or is lost for good). */
export function checkAmbition(w: World, c: Citizen, age: number) {
  const a = c.ambition;
  if (!a || a.done || a.failed) return;
  const k = a.k as AmbitionKind;
  let done = false;
  switch (k) {
    case 'rule': done = !!c.title; break;
    case 'riches': done = c.wealth > Math.max(200, (c._s?.avgWealth ?? 30) * 5); break;
    case 'mastery': done = bestRank(c) >= 2; break;
    case 'found': done = w.settlements.some((s) => s.founder === c.id) || w.ruins.some((s) => s.founder === c.id); break;
    case 'family': done = c.children.length >= 4; break;
    case 'faith': done = (c.prof === 'priest' && c.faith > 0.92 && c.skills.lore > 40) || w.religions.some((r) => r.founder === c.id); break;
    case 'glory': done = c.renown > 60; break;
    case 'knowledge': done = c.skills.lore > 70; break;
    case 'love': done = c.spouse >= 0 && (c.rel.get(c.spouse) ?? 0) > 80; break;
    case 'peace': done = age >= 60 && c.happy > 0.5; break;
  }
  if (done) {
    a.done = w.tick;
    c.renown += 5;
    w.remember(c, { k: 'dream', v: 0.9, w: 1.2, txt: `Fulfilled a lifelong dream: ${AMBITION_TEXT[k]}` });
    w.hist(c, `Fulfilled a lifelong dream: ${AMBITION_TEXT[k]}`, 'ambition');
    w.log('social', c.title ? 3 : c.renown > 40 ? 2 : 1, `${c.name} ${c.surname} fulfilled a lifelong dream: ${AMBITION_TEXT[k]}.`, { cit: c.id, set: c.home });
  } else if (age > 62 && k !== 'peace') {
    a.failed = w.tick;
    w.remember(c, { k: 'dream', v: -0.5, w: 0.9, txt: `Never managed ${AMBITION_TEXT[k]}` });
    w.hist(c, `Grew old without managing ${AMBITION_TEXT[k]}`, 'ambition');
  }
}

/** Migration preferences from loves and fears (added to a destination's appeal). */
export function placeAppeal(w: World, c: Citizen, o: Settlement): number {
  let v = 0;
  const pop = o._pop ?? 0;
  if (c.likes === 'city life') v += Math.min(20, pop / 8);
  if (c.likes === 'quiet') v -= Math.min(20, pop / 8);
  if (c.likes === 'the sea' && w.T.fishAcc[o.tile] > 0.3) v += 8;
  if (c.fear === 'plague' && o.plagues.length) v -= 40;
  if (c.fear === 'hunger') v -= o.famine * 40;
  if (c.fear === 'war' && w.fById.get(o.faction)?._atWar) v -= 30;
  if (c.fear === 'strangers' && o.faction !== c.faction) v -= 20;
  return v;
}

/** Fear can drive people out (a plague-fearer flees a sick town). */
export function fearPush(w: World, c: Citizen, s: Settlement): string | undefined {
  if (c.fear === 'plague' && s.plagues.length) return 'fleeing the plague';
  if (c.fear === 'war' && s.unrest > 0.5) return 'fleeing the unrest';
  if (c.fear === 'hunger' && s.famine > 0.2) return 'fearing another famine';
  return undefined;
}

export const LIFE_YEARS = DAYS_PER_YEAR;
export { clamp };
