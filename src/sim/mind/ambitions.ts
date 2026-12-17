// ─── The Human Condition: what people want from their lives ──────────────────
// One or two aspirations a person holds at a time. Each is measured by the engine (a
// skill's rank, coins, a spouse, children, the respect others actually have for them),
// each gives them a next step they can really take (practise in the evenings, work late,
// go and see someone, help a neighbour who goes short), and each is weighed now and
// then: progress brings hope; none brings disappointment, and enough of that, for a
// pessimist sooner than a hopeful soul, makes them give it up and want something else.
// Getting what they wanted changes them too.

import { clamp } from '../../core/util';
import type { World } from '../world';
import type { Citizen } from '../types';
import { PROF_SKILL, rankOfSkill, type AmbitionKind } from '../persona';
import { dice, feel, nameOf, remember, think } from './mind';
import { experience, psyche } from './psyche';
import { give as giveTo } from './life';
import type { Activity, Mind, MindState } from './types';

export const AIMS = ['master', 'prosper', 'companion', 'children', 'respect', 'lead', 'understand', 'help', 'independent', 'legacy', 'tradition', 'faith', 'explore'] as const;
export type AimKind = (typeof AIMS)[number];
export interface Aim {
  id: number; k: AimKind; t: number;
  pri: number; // how much it matters to them now, 0..1
  prog: number; best: number; // how far along it is, 0..1, as they see it
  checks: { t: number; p: number; felt: 'hope' | 'stuck' | 'setback' }[];
  eff?: number; // days they gave to its next step
  st: 'held' | 'done' | 'given up'; end?: number; why: string; out?: string;
}

export const AIM_TEXT: Record<AimKind, string> = {
  master: 'to become a master of my trade', prosper: 'to see my household prosper', companion: 'to find someone to share my life with', children: 'to raise children of my own',
  respect: 'to be respected in this town', lead: 'to be the one people turn to', understand: 'to understand how the world works', help: 'to look after those who go short',
  independent: 'to owe nothing to anyone', legacy: 'to leave something behind me', tradition: 'to pass my trade on to my children', faith: 'to live close to the gods', explore: 'to see what lies beyond the fields',
};
/** The next step, in their words, and what they would do with their free hours for it. */
const STEP: Record<AimKind, [string, Activity]> = {
  master: ['practise my trade in the evenings', 'practice'], prosper: ['work late and put something by', 'work'], companion: ['spend my evenings with people, and see who I could love', 'visit'],
  children: ['make a home with my family', 'family'], respect: ['do my work well where people can see it', 'work'], lead: ['go about the town and be heard', 'visit'],
  understand: ['watch things closely and think them over', 'reflect'], help: ['find out who goes short and help them', 'visit'], independent: ['pay what I owe and keep my coins', 'work'],
  legacy: ['set down what I know', 'reflect'], tradition: ['teach my children what I know', 'family'], faith: ['pray each day', 'pray'], explore: ['walk out further than I have', 'wander'],
};
const FROM_DREAM: Partial<Record<AmbitionKind, AimKind>> = { rule: 'lead', riches: 'prosper', mastery: 'master', found: 'lead', family: 'children', faith: 'faith', glory: 'respect', knowledge: 'understand', love: 'companion', peace: 'independent' };

/** How far along it is, from the world as it is. */
export function progress(w: World, M: MindState, m: Mind, c: Citizen, k: AimKind, eff = 0): number {
  const avg = Math.max(10, w.sById.get(c.home)?.avgWealth ?? 30);
  const sk = PROF_SKILL[c.prof], kids = c.children.filter((id) => w.cById.has(id));
  switch (k) {
    case 'master': return sk ? clamp(c.skills[sk] / 68, 0, 1) : 0;
    case 'prosper': return clamp(c.wealth / (avg * 3) * 0.7 + c.estate / 3 * 0.3, 0, 1);
    case 'companion': { if (c.spouse >= 0 && w.cById.has(c.spouse)) return 1; const st = Object.values(m.soc).map((S) => S.st); return st.includes('courting') ? 0.6 : st.includes('drawn') ? 0.25 : 0; }
    case 'children': return c.spouse < 0 ? 0 : clamp(0.2 + kids.length * 0.4, 0, 1);
    case 'respect': { const r = others(w, M, c.id).map((S) => S.resp ?? 0.3); return clamp((r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0.3) * 0.8 + c.renown / 150, 0, 1); }
    case 'lead': return c.title || w.sById.get(c.home)?.leader === c.id ? 1 : clamp(c.renown / 60, 0, 0.9);
    case 'understand': return clamp((m.trials ?? []).filter((x) => x.st === 'done').length * 0.2 + (m.views ?? []).filter((v) => v.c > 0.7).length * 0.08 + c.skills.lore / 140 + eff / 400, 0, 1);
    case 'help': return clamp(m.ep.filter((e) => e.k === 'deed' && /^I gave /.test(e.txt)).length / 4, 0, 1);
    case 'independent': { const owes = (M.pledges ?? []).some((p) => p.k === 'repay' && p.by === c.id && p.st === 'open'); return owes ? 0.2 : clamp(0.4 + c.wealth / (avg * 4), 0, 1); }
    case 'legacy': return clamp(M.docs.filter((d) => d.by === c.id).length / 2 + c.renown / 200 + eff / 600, 0, 1);
    case 'tradition': { const p = c.prof; return kids.length ? clamp(kids.filter((id) => w.cById.get(id)!.prof === p).length * 0.6 + (sk ? kids.reduce((a, id) => a + w.cById.get(id)!.skills[sk], 0) / kids.length / 60 : 0) * 0.4, 0, 1) : 0; }
    case 'faith': return clamp(c.faith * 0.6 + eff / 300, 0, 1);
    case 'explore': return clamp(eff / 150, 0, 1);
  }
}
const others = (w: World, M: MindState, id: number) => M.minds.filter((o) => o.id !== id && o.awake).map((o) => o.soc[String(id)]).filter((S): S is NonNullable<typeof S> => !!S && S.aff !== undefined);

/** Whether it can be wanted at all, by this person now. */
function possible(w: World, c: Citizen, k: AimKind): boolean {
  const age = w.ageOf(c), wed = c.spouse >= 0 && w.cById.has(c.spouse);
  if (age < 16) return k === 'master' || k === 'understand' || k === 'explore' || k === 'respect';
  if (k === 'master') return !!PROF_SKILL[c.prof] && rankOfSkill(c.skills[PROF_SKILL[c.prof]!]) < 2;
  if (k === 'companion') return !wed;
  if (k === 'children') return wed && age < 45 && c.children.length < 4;
  if (k === 'tradition') return c.children.some((id) => w.cById.has(id)) && !!PROF_SKILL[c.prof];
  return true;
}

/** What they would want, given who they are and how their life stands. */
function wants(w: World, M: MindState, m: Mind, c: Citizen): [AimKind, number][] {
  const P = psyche(w, M, m, c).p, t = c.traits, dream = FROM_DREAM[c.ambition?.k as AmbitionKind];
  const base: Record<AimKind, number> = {
    master: 0.3 + P.ambition * 0.5 + t.int * 0.2, prosper: 0.2 + P.ambition * 0.4 + m.val.wealth * 0.5, companion: 0.2 + P.belong * 0.8, children: 0.2 + m.val.family * 0.7,
    respect: 0.1 + P.recognition * 0.8, lead: P.ambition * t.cha * 0.9, understand: m.val.knowledge * 0.6 + t.cur * 0.4, help: P.empathy * 0.7 + t.kind * 0.2,
    independent: m.val.freedom * 0.6 + (1 - P.trustful) * 0.3, legacy: Math.max(0, w.ageOf(c) - 40) / 40 * 0.7, tradition: m.val.family * 0.5 + 0.1, faith: m.val.faith * 0.6 + t.pie * 0.3, explore: t.cur * 0.6,
  };
  if (dream) base[dream] += 0.5;
  return AIMS.filter((k) => possible(w, c, k)).map((k) => [k, base[k]] as [AimKind, number]);
}

/** Take up a new aim. */
function adopt(w: World, M: MindState, m: Mind, c: Citizen, why: string): Aim | undefined {
  // not what they hold, nor what they have done, nor what they gave up within a few years
  const held = new Set((m.aims ?? []).filter((a) => a.st === 'held' || a.st === 'done' || (a.st === 'given up' && w.tick - (a.end ?? 0) < 360)).map((a) => a.k));
  const opts = wants(w, M, m, c).filter(([k]) => !held.has(k) && progress(w, M, m, c, k) < 0.9);
  if (!opts.length) return undefined;
  const k = dice(M, (r) => r.weighted(opts, (x) => x[1] * x[1]))![0];
  const p = progress(w, M, m, c, k);
  const a: Aim = { id: M.next++, k, t: w.tick, pri: 0.6, prog: p, best: p, checks: [], st: 'held', why };
  (m.aims ??= []).push(a);
  if (m.aims.length > 12) m.aims.splice(0, m.aims.length - 12);
  return a;
}

/** Each day: hold one or two aims; every twenty days weigh how each is going. */
export function aimsDay(w: World, M: MindState, m: Mind, c: Citizen) {
  if (!M.life) return;
  const held = () => (m.aims ?? []).filter((a) => a.st === 'held');
  if (!m.aims) {
    adopt(w, M, m, c, c.ambition ? 'I have wanted it since I was young' : 'it is what I want');
    if (dice(M, (r) => r.chance(0.6))) adopt(w, M, m, c, 'it matters to me');
  }
  // a day given to the next step is a day towards it, as they feel it
  for (const a of held()) if ((m.life?.day.slots ?? []).some((s) => s.k === STEP[a.k][1])) a.eff = (a.eff ?? 0) + 1;
  if ((w.tick + m.id) % 30 !== 0) return;
  const P = psyche(w, M, m, c).p;
  for (const a of held()) {
    if (!possible(w, c, a.k) && a.k !== 'companion') { give(w, M, m, c, a, a.k === 'children' ? 'I have no one to raise them with now' : 'it is no longer something I can do'); continue; }
    const p = progress(w, M, m, c, a.k, a.eff), d = p - a.prog;
    a.prog = p;
    if (p >= 0.98) { done(w, M, m, c, a); continue; }
    const felt: Aim['checks'][number]['felt'] = d > 0.006 ? 'hope' : d < -0.05 ? 'setback' : 'stuck';
    a.checks.push({ t: w.tick, p: Math.round(p * 100) / 100, felt }); if (a.checks.length > 10) a.checks.shift();
    if (p > a.best) a.best = p;
    if (felt === 'hope') { feel(m, 'joy', 0.06); a.pri = clamp(a.pri + 0.05, 0, 1); continue; }
    // stuck or set back: disappointment, and less heart for it; how much depends on who they are
    const run = a.checks.slice().reverse().findIndex((x) => x.felt === 'hope');
    const dry = run < 0 ? a.checks.length : run;
    feel(m, 'sorrow', felt === 'setback' ? 0.1 : 0.04);
    a.pri = clamp(a.pri - (0.02 + (1 - P.optimism) * 0.04 + (felt === 'setback' ? 0.06 : 0)), 0, 1);
    if (dry === 3) think(w, M, m, 'reflection', `I wanted ${AIM_TEXT[a.k].replace(/^to /, 'to ')}, and I am no nearer than I was. ${P.optimism > 0.5 ? 'It will come.' : 'Perhaps it was never for me.'}`);
    const limit = 5 + Math.round(P.patience * 4 + P.optimism * 4 + P.ambition * 3);
    if (dry >= limit || a.pri < 0.05) give(w, M, m, c, a, `${years(w.tick - a.t)} I have tried, and come no nearer`);
  }
  // the one who wants to look after others does, when someone near them goes short and they have enough
  if (held().some((a) => a.k === 'help') && c.food >= 8) {
    const s = w.sById.get(c.home), need = (s?._res ?? []).filter((o) => o.id !== c.id && o.food < 2 && o.hunger > 0.3).sort((x, y) => y.hunger - x.hunger || x.id - y.id)[0];
    if (need) giveTo(w, M, m, c, need.id, 'food', 'they went short');
  }
  // with nothing to want, or room for a second, take up something new; a change of life can open one
  const h = held();
  if (!h.length || (h.length === 1 && (w.tick + m.id) % 60 === 0 && dice(M, (r) => r.chance(0.3)))) adopt(w, M, m, c, h.length ? 'my life has room for it' : 'I must want something');
}

const years = (d: number) => { const y = Math.round(d / 120); return y <= 1 ? 'A whole year' : `${['', '', 'Two', 'Three', 'Four', 'Five', 'Six'][y] ?? 'Many'} years`; };

function done(w: World, M: MindState, m: Mind, c: Citizen, a: Aim) {
  a.st = 'done'; a.end = w.tick; a.prog = 1; a.out = 'it came to pass';
  remember(w, M, m, { k: 'event', txt: `I did what I set out to: ${AIM_TEXT[a.k].replace(/^to /, '')}`, v: 0.8, w: 0.95, who: [] });
  think(w, M, m, 'reflection', `I set out ${AIM_TEXT[a.k]}, and I have. ${a.k === 'companion' && c.spouse >= 0 ? `I have ${nameOf(w, c.spouse)}.` : 'I hardly know what to want now.'}`);
  experience(w, M, m, c, 'succeeded', `I managed ${AIM_TEXT[a.k].replace(/^to /, 'to ')}`);
  w.hist(c, `Achieved what they had set out to do: ${AIM_TEXT[a.k].replace(/^to /, '')}`, 'ambition');
  feel(m, 'joy', 0.3);
  adopt(w, M, m, c, 'having done the last, I want this next');
}
function give(w: World, M: MindState, m: Mind, c: Citizen, a: Aim, why: string) {
  a.st = 'given up'; a.end = w.tick; a.out = why;
  remember(w, M, m, { k: 'thought', txt: `I have given up hoping ${AIM_TEXT[a.k]}: ${why}`, v: -0.5, w: 0.75, who: [] });
  think(w, M, m, 'reflection', `I have stopped hoping ${AIM_TEXT[a.k]}. ${why[0].toUpperCase()}${why.slice(1)}.`);
  experience(w, M, m, c, 'failed', `I gave up hoping ${AIM_TEXT[a.k]}`);
  feel(m, 'sorrow', 0.15);
  w.hist(c, `Gave up hoping ${AIM_TEXT[a.k]}`, 'ambition');
}

/** What their aims make them do with their free hours: the step towards the one that matters most. */
export function aimWeight(m: Mind, a: Activity): number {
  let v = 1;
  for (const x of m.aims ?? []) if (x.st === 'held' && STEP[x.k][1] === a) v += x.pri * 1.2;
  return v;
}

/** Their aims, in words, for a prompt: what they want, how it is going, and the next step. */
export function aimsText(m: Mind): string {
  const h = (m.aims ?? []).filter((a) => a.st === 'held').sort((a, b) => b.pri - a.pri);
  if (!h.length) return '';
  const how = (a: Aim) => { const l = a.checks[a.checks.length - 1]; return !l ? 'you have only begun' : l.felt === 'hope' ? 'it is going well' : l.felt === 'setback' ? 'you have lost ground' : a.checks.length > 2 && a.checks.slice(-3).every((x) => x.felt !== 'hope') ? 'you are no nearer and it weighs on you' : 'it is slow'; };
  return `What you want from life: ${h.map((a) => `${AIM_TEXT[a.k]} (${how(a)}; your next step: ${STEP[a.k][0]})`).join('; ')}.`;
}
export const stepOf = (k: AimKind) => STEP[k];
