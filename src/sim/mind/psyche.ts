// ─── The Human Condition: who someone is ────────────────────────────────────
// A lasting psychological make-up for each thinking person: what they value and hold
// to be right, how they see themselves, how they attach to others, and the leanings of
// temper that colour how they take what happens to them. It starts from their nature
// (traits) and childhood, and it changes only through experience, and slowly: one
// slight seldom changes anyone, but a second betrayal in a year makes a person warier.
// Every change keeps the experiences that caused it, in words.

import { clamp } from '../../core/util';
import type { World } from '../world';
import type { Citizen } from '../types';
import { dice, think } from './mind';
import { coin } from './sayings';
import { VALUES, type Mind, type MindState, type ValueKey } from './types';

export const PSY = ['esteem', 'sensitive', 'empathy', 'courage', 'envy', 'patience', 'loyalty', 'impulse', 'optimism', 'belong', 'recognition', 'ambition', 'trustful'] as const;
export type PsyKey = (typeof PSY)[number];
export type Attach = 'secure' | 'anxious' | 'avoidant';
/** One change in who someone is, and what brought it about. */
export interface Shift { t: number; k: PsyKey; d: number; why: string; eps: number[] }
export interface Psyche {
  p: Record<PsyKey, number>; // 0..1
  attach: Attach;
  principles: ValueKey[]; // what they hold right above all
  identity: string; // how they would say who they are
  idT: number; // when they last saw themselves anew
  marks: Record<string, [t: number, ep: number, why: string][]>; // experiences still working on them
  log: Shift[];
}

/** What kinds of experience do to a person, a little at a time. */
export const EXPERIENCES = {
  betrayed: { trustful: -0.07, loyalty: -0.02, esteem: -0.02, optimism: -0.03 },
  lied: { trustful: -0.05 },
  supported: { trustful: 0.04, belong: 0.03, optimism: 0.03, esteem: 0.02 },
  scorned: { esteem: -0.04, sensitive: 0.02, envy: 0.02 },
  praised: { esteem: 0.04, recognition: -0.02, optimism: 0.02 },
  lost: { optimism: -0.05, sensitive: 0.03, belong: 0.03 },
  failed: { esteem: -0.03, optimism: -0.03, ambition: -0.02 },
  succeeded: { esteem: 0.04, optimism: 0.03, courage: 0.02 },
  helped: { empathy: 0.03, esteem: 0.02 },
  forgave: { patience: 0.03, empathy: 0.02 },
  quarrelled: { patience: -0.02, sensitive: 0.01 },
  loved: { optimism: 0.04, belong: -0.03, trustful: 0.02, esteem: 0.03 },
  rejected: { esteem: -0.05, sensitive: 0.03, courage: -0.02 },
  hungry: { optimism: -0.02, envy: 0.02 },
} satisfies Record<string, Partial<Record<PsyKey, number>>>;
export type Experience = keyof typeof EXPERIENCES;
const WINDOW = 240; // two years: older experiences no longer add to a pattern

/** Their make-up as it stands, changing nothing (for prompts and panels). */
export const psyOf = (m: Mind): Psyche | undefined => m.psy;

/** Their make-up, formed from their nature on first need. */
export function psyche(w: World, M: MindState, m: Mind, c: Citizen): Psyche {
  if (m.psy) return m.psy;
  const t = c.traits;
  const j = () => dice(M, (r) => r.range(-0.08, 0.08));
  const p = {
    esteem: 0.35 + t.cha * 0.3 + Math.min(0.2, c.renown / 200) + j(),
    sensitive: 0.3 + (1 - t.agg) * 0.3 + (1 - t.str) * 0.15 + j(),
    empathy: 0.15 + t.kind * 0.65 + j(),
    courage: 0.2 + t.agg * 0.35 + t.str * 0.25 + j(),
    envy: 0.1 + t.amb * 0.35 + (1 - t.kind) * 0.3 + j(),
    patience: 0.2 + (1 - t.agg) * 0.5 + t.int * 0.15 + j(),
    loyalty: 0.25 + t.kind * 0.35 + t.pie * 0.2 + j(),
    impulse: 0.15 + t.agg * 0.4 + (1 - t.int) * 0.25 + j(),
    optimism: 0.25 + c.happy * 0.45 + j(),
    belong: 0.2 + t.soc * 0.55 + j(),
    recognition: 0.15 + t.amb * 0.4 + t.cha * 0.2 + j(),
    ambition: 0.1 + t.amb * 0.75 + j(),
    trustful: 0.25 + t.kind * 0.3 + t.soc * 0.25 + j(),
  } as Record<PsyKey, number>;
  for (const k of PSY) p[k] = clamp(p[k], 0.03, 0.97);
  const raised = c.parents.filter((id) => w.cById.has(id) || w.archive.has(id)).length;
  const attach: Attach = p.belong > 0.55 && p.sensitive > 0.55 ? 'anxious' : p.belong < 0.35 || raised === 0 ? 'avoidant' : 'secure';
  const principles = [...VALUES].sort((a, b) => m.val[b] - m.val[a]).slice(0, 2);
  m.psy = { p, attach, principles, identity: '', idT: w.tick, marks: {}, log: [] };
  m.psy.identity = selfImage(w, m, c);
  return m.psy;
}

const PRINCIPLE: Record<ValueKey, string> = { family: 'that family comes first', freedom: 'that no one should be anyone’s master', order: 'that things must be done properly and in their place', faith: 'that the gods must be honoured', knowledge: 'that a thing should be understood before it is judged', wealth: 'that a household must be provided for', honour: 'that a word given must be kept', fairness: 'that everyone should get their due' };
const ROLE: Record<string, string> = { farmer: 'a farmer', hunter: 'a hunter', fisher: 'a fisher', woodcutter: 'a woodcutter', craftsman: 'a craftsman', merchant: 'a trader', scholar: 'a learned one', soldier: 'a soldier', priest: 'a priest', miner: 'a miner', elder: 'an elder', idle: 'a labourer', child: 'a child' };
/** How they would say who they are: their work, their place among their own, what they hold to. */
export function selfImage(w: World, m: Mind, c: Citizen): string {
  const kids = c.children.filter((id) => w.cById.has(id)).length, wed = c.spouse >= 0 && w.cById.has(c.spouse);
  const kin = kids ? `${c.sex ? 'a father' : 'a mother'} of ${kids === 1 ? 'one' : kids}` : wed ? (c.sex ? 'a husband' : 'a wife') : c.spouse >= 0 ? (c.sex ? 'a widower' : 'a widow') : '';
  const p = m.psy?.principles ?? [...VALUES].sort((a, b) => m.val[b] - m.val[a]).slice(0, 1);
  return `${ROLE[c.prof] ?? 'one of the town'}${kin ? ` and ${kin}` : ''}, who holds ${PRINCIPLE[p[0]]}`;
}

/**
 * Something happened to them that works on who they are. Once is a small thing; the same again
 * within two years moves them further, and the change is remembered with what caused it.
 */
export function experience(w: World, M: MindState, m: Mind, c: Citizen, k: Experience, why: string, ep = -1): Shift[] {
  if (!M.life) return [];
  const P = psyche(w, M, m, c), list = (P.marks[k] ??= []);
  // the same kind of thing again within days is one occasion, not a pattern
  if (list.length && w.tick - list[list.length - 1][0] < 10) return [];
  list.push([w.tick, ep, why]);
  while (list.length && w.tick - list[0][0] > WINDOW) list.shift();
  if (list.length > 6) list.shift();
  const n = list.length, out: Shift[] = [];
  // a first time shades them; a pattern changes them
  const scale = n === 1 ? 0.25 : n === 2 ? 1 : 1.4;
  for (const [key, d] of Object.entries(EXPERIENCES[k]) as [PsyKey, number][]) {
    const was = P.p[key], now = clamp(was + d * scale, 0.03, 0.97);
    if (Math.abs(now - was) < 0.004) continue;
    P.p[key] = now;
    if (n >= 2) {
      const s: Shift = { t: w.tick, k: key, d: Math.round((now - was) * 1000) / 1000, why: [...new Set(list.slice(-3).map((x) => x[2]))].join('; '), eps: list.map((x) => x[1]).filter((x) => x >= 0) };
      P.log.push(s); out.push(s);
    }
  }
  if (P.log.length > 30) P.log.splice(0, P.log.length - 30);
  // when it has changed them, they notice it in themselves
  if (out.length) coin(w, M, m, c, k, [...new Set(list.slice(-2).map((x) => x[2]))].join(', and '));
  if (out.length) think(w, M, m, 'reflection', `${CHANGE[k]} ${[...new Set(list.slice(-2).map((x) => x[2]))].join(', and ')}.`, undefined, 'rules');
  return out;
}
const CHANGE: Record<Experience, string> = {
  betrayed: 'I trust people less than I did, since', lied: 'I believe less of what I am told, since', supported: 'I find I can lean on people, since', scorned: 'I think less of myself since', praised: 'I hold my head higher since',
  lost: 'The world seems harder since', failed: 'I doubt myself since', succeeded: 'I feel I can do what I set out to since', helped: 'I care more for others since', forgave: 'I have learned to let things go, since',
  quarrelled: 'I have grown short-tempered, since', loved: 'I feel I am not alone, since', rejected: 'I have grown wary of hoping, since', hungry: 'I grudge others their full bellies, since',
};

/** Words for how they are: for a prompt ("you ..."), or for the observer ("they ..."). Only what stands out. */
export function psyText(P: Psyche, they = false): string {
  const p = P.p, out: string[] = [];
  const say = (you: string, them: string) => out.push(they ? them : you);
  const hi = (k: PsyKey, a: [string, string], b?: [string, string]) => { if (p[k] > 0.68) say(...a); else if (b && p[k] < 0.3) say(...b); };
  hi('trustful', ['you take people at their word', 'takes people at their word'], ['you are slow to trust anyone', 'is slow to trust anyone']);
  hi('esteem', ['you think well of yourself', 'thinks well of themselves'], ['you think little of yourself', 'thinks little of themselves']);
  hi('sensitive', ['you are easily hurt', 'is easily hurt']);
  hi('empathy', ['you feel for others', 'feels for others'], ['other people’s troubles leave you cold', 'is unmoved by other people’s troubles']);
  hi('courage', ['you speak your mind to anyone', 'speaks their mind to anyone'], ['you avoid trouble with those above you', 'avoids trouble with those above them']);
  hi('envy', ['you envy those who have more', 'envies those who have more']);
  hi('patience', ['you are patient', 'is patient'], ['you are quick to anger', 'is quick to anger']);
  hi('impulse', ['you speak before you think', 'speaks before thinking']);
  hi('optimism', ['you expect things to turn out well', 'expects things to turn out well'], ['you expect the worst', 'expects the worst']);
  hi('recognition', ['you want to be respected', 'wants to be respected']);
  hi('belong', ['you hate to be alone', 'hates to be alone']);
  const att = P.attach === 'anxious' ? (they ? 'fears those close to them will leave' : 'you fear the people close to you will leave you') : P.attach === 'avoidant' ? (they ? 'keeps people at a distance' : 'you keep people at a distance') : '';
  const list = [...out.slice(0, 4), att].filter(Boolean);
  if (they) return list.length ? `${list.join('; ')}.` : '';
  return `You see yourself as ${P.identity}.${list.length ? ` ${list.join('; ')}.` : ''}`;
}

/** How they have changed, in their own words, newest first. */
export function shiftsText(P: Psyche, n = 3): string[] {
  const W: Record<PsyKey, [string, string]> = { trustful: ['more trusting', 'warier of people'], esteem: ['surer of themselves', 'less sure of themselves'], sensitive: ['more easily hurt', 'thicker-skinned'], empathy: ['kinder', 'harder'], courage: ['bolder', 'more timid'], envy: ['more envious', 'less envious'], patience: ['more patient', 'quicker to anger'], loyalty: ['more loyal', 'less loyal'], impulse: ['rasher', 'more careful'], optimism: ['more hopeful', 'gloomier'], belong: ['more in need of company', 'more content alone'], recognition: ['hungrier for respect', 'less hungry for respect'], ambition: ['more ambitious', 'less ambitious'] };
  // one experience can change several things at once: said together
  const out: { t: number; why: string; w: string[] }[] = [];
  for (const s of P.log.slice().reverse()) { const o = out.find((x) => x.t === s.t && x.why === s.why); if (o) o.w.push(W[s.k][s.d > 0 ? 0 : 1]); else out.push({ t: s.t, why: s.why, w: [W[s.k][s.d > 0 ? 0 : 1]] }); }
  return out.slice(0, n).map((x) => `${x.w.join(', ')}: ${x.why}`);
}

// ─── how they speak ──────────────────────────────────────────────────────────
const TRADE_TALK: Record<string, string> = { farmer: 'weather, soil and seasons', fisher: 'the water and the catch', hunter: 'tracks, beasts and the woods', woodcutter: 'timber and the forest', miner: 'stone and dark places', craftsman: 'tools and how things are made', merchant: 'prices, bargains and who owes what', scholar: 'careful distinctions', soldier: 'plain orders and old fights', priest: 'the gods and what is owed them', elder: 'how things were done before' };
/** A way of speaking of their own, from their years, schooling, trade and temper: so no two sound alike. */
export function voice(w: World, c: Citizen, m: Mind): string {
  const t = c.traits, age = w.ageOf(c), P = m.psy?.p, out: string[] = [];
  if (age < 20) out.push('you speak quickly and are sure of yourself');
  else if (age > 58) out.push('you speak slowly and bring up how things used to be');
  if (c.edu >= 2) out.push('you choose your words with care and like a well-turned phrase');
  else if (t.int < 0.35 || c.edu === 0) out.push('you use short, plain words');
  if (TRADE_TALK[c.prof]) out.push(`you put things in terms of ${TRADE_TALK[c.prof]}`);
  if (t.agg > 0.68) out.push('you are blunt, and can be sharp');
  else if (t.kind > 0.72) out.push('you speak gently');
  if (t.cha > 0.7) out.push('you like a joke, even about hard things');
  if (t.soc < 0.28) out.push('you say little, and only what you must');
  if ((P?.impulse ?? 0) > 0.65) out.push('you jump from one thing to the next');
  if ((P?.optimism ?? 0.5) < 0.3) out.push('you grumble');
  if (t.pie > 0.75 && c.prof !== 'priest') out.push('you call on the gods without thinking');
  // keep it to a few, in an order that is always the same for the same person
  const pick = out.filter((_, i) => i < 2 || (c.id + i) % 2 === 0).slice(0, 4);
  return pick.length ? `How you talk: ${pick.join('; ')}.` : '';
}
