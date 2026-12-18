// ─── The Living Mind: the mechanics of talk ──────────────────────────────────
// What one person has to say to another, how far it moves them, how news changes in
// the retelling, and the record a talk leaves in both. converse.ts holds the talks
// themselves. Everything said comes from the speaker's own mind, and is answered from
// the listener's. The words can be rephrased later by a language model; what happened
// cannot.

import { bentOf, sharesBent } from './awaken';
import { clamp } from '../../core/util';
import type { World } from '../world';
import { DAYS_PER_YEAR, type Citizen } from '../types';
import { adjustRel } from '../citizens';
import { PROF_SKILL } from '../persona';
import { HYP, TOPIC, leaning } from './topics';
import { CAP, GROUND, answer, dice, feel, hold, holds, know, loreOf, nameOf, newLore, openPlans, pass, phrase, remember, settle, social, standsOut, think, trustMove } from './mind';
import { adopt, finish, type Wish } from './intent';
import { bond } from './bonds';
import { agreeLine, capital, claim, doubtLine, ground, stop } from './words';
import type { Belief, ConvKind, Conversation, Intention, Line, Lore, Mind, MindState, Outcome, Question, Topic } from './types';

export interface Side { c: Citizen; m: Mind }
export interface Concern { kind: ConvKind; w: number; topic: Topic; why: string; l?: Lore; b?: Belief; q?: Question; p?: Intention; e?: import('./types').Episode }

/** The first telling that a version of some news goes back to. */
export function root(M: MindState, l: Lore): Lore {
  let x = l;
  for (let n = 0; x.parent !== undefined && n < 20; n++) { const p = loreOf(M, x.parent); if (!p) break; x = p; }
  return x;
}
/** The version of a happening this person already knows, if any. */
export function knowsOf(M: MindState, m: Mind, l: Lore): Belief | undefined {
  const r = root(M, l).id;
  return know(m, l.id) ?? m.know.find((b) => { const x = loreOf(M, b.i); return !!x && x.k === l.k && root(M, x).id === r; });
}
const was = (m: Mind, o: number, k: string) => m.soc[String(o)]?.said.includes(k) ?? false;
export function kinWord(c: Citizen, o: Citizen): string {
  if (c.spouse === o.id) return o.sex ? 'husband' : 'wife';
  if (c.parents.includes(o.id)) return o.sex ? 'father' : 'mother';
  if (c.children.includes(o.id)) return o.sex ? 'son' : 'daughter';
  return '';
}
/** Mark a subject as raised with someone, so that it is not raised in the same way again soon. */
export function saidTo(w: World, m: Mind, o: number, tag: string) {
  const S = social(w, m, o);
  if (!S.said.includes(tag)) { S.said.push(tag); if (S.said.length > 26) S.said.shift(); }
}

// ─── what is worth saying to this person ─────────────────────────────────────
export function concerns(w: World, M: MindState, a: Side, b: Side): Concern[] {
  const out: Concern[] = [];
  const { c, m } = a, o = b.c, t = c.traits;
  const S = social(w, m, o.id);
  const rel = c.rel.get(o.id) ?? 0;
  const push = (x: Concern, tag?: string) => { if (tag && S.said.includes(tag)) x.w *= 0.04; if (x.w > 0.03) out.push(x); };
  // promises first: an errand to this very person
  for (const p of openPlans(m)) {
    if (p.who !== o.id) continue;
    if (p.k === 'report') {
      const l = p.lore !== undefined ? loreOf(M, p.lore) : undefined;
      push({ kind: 'report', w: 6, topic: p.topic ?? 'craft', why: `I said I would tell ${o.name} what I found`, l, b: l && know(m, l.id), p });
    } else if (p.k === 'seek') {
      const q = m.qs.find((x) => x.topic === p.topic && x.st === 'open');
      if (q) push({ kind: 'question', w: 5, topic: q.topic, why: `I came looking for ${o.name} to ask this`, q, p });
      else finish(w, M, m, p, 'dropped', 'I no longer need to ask');
    } else if (p.k === 'mend') push({ kind: 'mending', w: 5, topic: 'justice', why: p.why, p });
    else if (p.k === 'petition' && w.sById.get(c.home)?.leader === o.id) push({ kind: 'deal', w: 5, topic: p.topic ?? 'store', why: p.why, p });
  }
  // a neighbour is working the land being rested
  for (const p of m.plans) {
    if ((p.k === 'rest' || p.k === 'spare') && p.st === 'doing' && !p.data?.[2] && o.workTile === p.tile && !was(m, o.id, `yield:${p.id}`)) {
      push({ kind: 'deal', w: 6, topic: p.topic ?? 'soil', why: `${o.name} is working the land I am leaving to rest`, p });
    }
  }
  // open questions, above all to those who should know
  for (const q of m.qs) {
    if (q.st !== 'open' || q.asked.includes(o.id)) continue;
    const ex = TOPIC[q.topic].expert;
    const fit = (ex.includes(o.prof) ? 1 : 0) + (ex.includes('elder') && w.ageOf(o) > 50 ? 0.7 : 0) + (S.trust - 0.4) + (o.edu - c.edu) * 0.15;
    push({ kind: 'question', w: (0.3 + fit * 0.5) * (0.3 + t.cur) * (1 + (m.love[q.topic] ?? 0)) * Math.pow(0.6, q.asked.length), topic: q.topic, why: q.why, q });
  }
  // what they know that this person may not have heard
  for (const bl of m.know) {
    const l = loreOf(M, bl.i);
    if (!l || bl.told.includes(o.id) || bl.c < 0.4) continue;
    if (l.k === 'event') {
      if (l.who.includes(o.id)) continue;
      const age = w.tick - l.t;
      const self = l.who.includes(c.id);
      const about = l.who.find((id) => id !== c.id);
      const tag = `ev:${root(M, l).id}`;
      if (age < 160) {
        const juicy = Math.abs(l.v) * 0.8 + l.imp * 0.12;
        const gossip = l.topic === 'justice' && about !== undefined && !self;
        const plainToAll = l.ev !== undefined && l.imp >= 2 && l.set === o.home && bl.how === 'saw' ? 0.12 : 1; // they will have seen it too
        const bent = gossip ? 0.5 + t.soc * 0.9 + (1 - t.kind) * 0.4 : 1 + t.soc * 0.5;
        push({ kind: gossip ? 'gossip' : 'news', w: juicy * Math.pow(0.5, age / 45) * bent * (self ? 0.5 + S.trust * 1.2 : 1) * plainToAll, topic: l.topic, why: self ? 'it happened to me' : bl.how === 'told' ? 'I had only just heard it' : 'I had seen it happen', l, b: bl }, tag);
      } else if (age > DAYS_PER_YEAR * 2 && l.imp >= 3 && w.ageOf(c) > w.ageOf(o) + 12) {
        push({ kind: 'tale', w: 0.35 + (w.ageOf(c) > 50 ? 0.5 : 0) + t.soc * 0.2, topic: l.topic, why: `${o.name} is too young to remember it`, l, b: bl }, tag);
      }
    } else if (bl.c >= 0.58) {
      const zeal = (bl.c - 0.4) * (0.4 + t.cha * 0.5 + t.soc * 0.3) * (1 + (m.love[l.topic] ?? 0)) * (bl.how === 'tested' ? 1.6 : 1)
        * ((root(M, l).hold ?? 0) > M.cap * 0.55 ? 0.2 : 1); // what nearly everyone holds is no longer worth saying
      if (was(m, o.id, `differs:${l.topic}`)) push({ kind: 'dispute', w: zeal * (0.8 + t.agg * 1.4), topic: l.topic, why: `${o.name} and I do not see it alike`, l, b: bl }, `again:${l.key}`);
      else push({ kind: 'idea', w: zeal * 1.5, topic: l.topic, why: bl.how === 'tested' ? 'I had proved it and wanted it known' : `I had been thinking about ${TOPIC[l.topic].noun}`, l, b: bl }, `idea:${l.key}`);
    }
  }
  const e = standsOut(c, m);
  if (e.x > 0.16 && e.e !== 'joy' && e.e !== 'wonder') {
    const why = e.e === 'fear' ? 'I was afraid, and tired of being afraid alone' : e.e === 'anger' ? 'I was angry, and it had to go somewhere' : 'it was too much to carry quietly';
    push({ kind: 'worry', w: (0.4 + e.x * 2) * (0.2 + S.trust * 1.3), topic: 'death', why }, `worry:${Math.floor(w.tick / 90)}`);
  }
  if (c.ambition && !c.ambition.done && S.trust > 0.5) push({ kind: 'dream', w: 0.15 + (S.trust - 0.5) * 0.8, topic: 'kin', why: `I trusted ${o.name} with it` }, 'dream');
  const sk = PROF_SKILL[c.prof];
  if (sk && c.skills[sk] > 45 && c.skills[sk] > o.skills[sk] + 12 && (PROF_SKILL[o.prof] === sk || w.ageOf(o) < 22)) {
    push({ kind: 'teaching', w: 0.5 + t.kind * 0.6 + (kinWord(c, o) ? 0.4 : 0), topic: 'craft', why: `${o.name} could do with some showing` }, 'teach');
  }
  if (rel < -25 && t.kind > 0.5 && t.agg < 0.6) push({ kind: 'mending', w: (t.kind - 0.4) * 1.4, topic: 'justice', why: `it had gone on long enough between ${o.name} and me` }, `mend:${Math.floor(w.tick / 200)}`);
  // something they noticed lately, beyond their needs: told to someone who might care, above all to one who shares the bent
  if (M.life) for (const e of m.ep.slice(-12)) {
    if (!e.wonder || w.tick - e.t > 6 || e.w < 0.3) continue;
    const mine = bentOf(m, e.wonder)?.v ?? 0, theirs = sharesBent(w, m, o.id, e.wonder) ? 1.8 : 1;
    push({ kind: 'marvel', w: e.w * (0.5 + mine * 1.5 + t.soc * 0.4) * theirs * (0.6 + S.trust), topic: 'seasons', why: e.txt, e }, `marvel:${e.id}`);
  }
  push({ kind: 'smalltalk', w: 0.12 + t.soc * 0.12, topic: 'kin', why: 'we met in the lane' }, `small:${Math.floor(w.tick / 60)}`);
  // no one harps on the same sort of thing day after day
  const lately: Partial<Record<ConvKind, number>> = {};
  for (let i = M.convs.length - 1, n = 0; i >= 0 && n < 60 && w.tick - M.convs[i].t < 240; i--, n++) { const v = M.convs[i]; if (v.a === c.id) lately[v.kind] = (lately[v.kind] ?? 0) + 1; }
  for (const x of out) if (!x.p) x.w /= 1 + (lately[x.kind] ?? 0) * 0.6;
  return out;
}

// ─── persuasion ──────────────────────────────────────────────────────────────
export interface Swayed { moved: number; adopted: boolean; was?: Lore; held: Lore }
/** How far hearing an idea moves someone. Evidence, trust, temper, and what they already believe decide it. */
export function persuade(w: World, M: MindState, from: number, to: Side, l: Lore, how: Belief['how'], sure: number, conv?: number, sought = false): Swayed {
  const { h } = HYP.get(l.key)!;
  const t = to.c.traits;
  const trust = social(w, to.m, from).trust;
  const before = answer(M, to.m, l.topic, 0.5);
  const mine = holds(M, to.m, l.key);
  const rival = before && before.l.key !== l.key ? before : undefined;
  const shown = how === 'tested' || how === 'lived' || how === 'saw';
  const open = 0.32 + trust * 0.65 + (t.cur - 0.5) * 0.25 + (shown ? (t.int - 0.4) * 0.3 : 0) + (sought ? 0.22 : 0); // those who asked are readier to hear
  const pull = GROUND[how] * open + leaning(to.c, to.m, h) * 0.42 - (rival ? rival.b.c * (0.1 + GROUND[rival.b.how] * 0.42) : 0);
  const c0 = mine?.c ?? 0.3;
  let c1 = c0;
  if (pull > 0) c1 = c0 + Math.max(0, sure - c0) * clamp(pull * 2.4, 0, 0.92);
  else if (rival) rival.b.c = clamp(rival.b.c + 0.03, 0, 0.97); // pushed, people dig in
  // some take an idea in their own way, and it is that version they pass on
  let held = mine ? loreOf(M, mine.i)! : l;
  const g = h.gloss && !mine && c1 >= 0.5 ? (t.pie > 0.62 ? h.gloss.pious : t.agg > 0.62 ? h.gloss.stern : t.kind > 0.66 ? h.gloss.gentle : undefined) : undefined;
  if (g && g !== l.txt && dice(M, (r) => r.chance(0.6))) {
    held = M.lore.find((x) => x.key === l.key && x.txt === g) ?? newLore(w, M, { k: 'idea', key: l.key, topic: l.topic, txt: g, who: [], nm: [to.c.name], by: to.c.id, v: 0, imp: 2, parent: l.id, twist: 'gloss' });
  }
  if (mine) { mine.c = clamp(c1, 0, 0.99); mine.last = w.tick; } else hold(w, to.m, held, c1, 'told', from);
  pass(w, M, held, from, to.c.id, 'told', conv);
  const adopted = c0 < 0.5 && c1 >= 0.5;
  if (rival && c1 > rival.b.c * 0.9) rival.b.c *= 0.62;
  const now = answer(M, to.m, l.topic, 0.5);
  if (before && now && now.l.key !== before.l.key) M.n.changed++;
  if (adopted) { M.n.learned++; to.m.love[l.topic] = Math.min(1, (to.m.love[l.topic] ?? 0) + 0.1); }
  return { moved: c1 - c0, adopted, was: before?.l, held };
}

// ─── retelling ───────────────────────────────────────────────────────────────
/** News told at second hand changes: someone is blamed, an omen is seen, the numbers grow. */
export function asTold(w: World, M: MindState, a: Side, l: Lore, b: Belief, old: boolean): Lore {
  if (b.how !== 'told' && !old) return l;
  if (l.twist === 'blame' || l.twist === 'omen') return l;
  const t = a.c.traits;
  if (!dice(M, (r) => r.chance(0.1 + t.soc * 0.14 + (1 - t.int) * 0.12 + (old ? 0.12 : 0)))) return l;
  const foe = [...a.c.rel].filter(([id, v]) => v < -20 && w.cById.has(id) && !l.who.includes(id)).sort((x, y) => x[1] - y[1])[0];
  let txt = l.txt, who = l.who, nm = l.nm, twist: Lore['twist'];
  if (l.v < -0.3 && foe && t.kind < 0.6 && l.topic !== 'gods') {
    twist = 'blame';
    who = [...who, foe[0]]; nm = [...nm, nameOf(w, foe[0])];
    txt = `${txt}, and they say {${who.length - 1}} had a hand in it`;
  } else if (t.pie > 0.55 && l.imp >= 2) {
    twist = 'omen'; txt = `${txt}, and there were signs of it beforehand for those who looked`;
  } else {
    // the {0} of a name is not a number to be swollen
    const s = txt.replace(/(?<!\{)\b(\d+)\b(?!\})/g, (n) => String(Math.ceil(+n * 1.5) + 1));
    if (s === txt) return l;
    twist = 'swell'; txt = s;
  }
  return M.lore.find((x) => x.parent === l.id && x.txt === txt)
    ?? newLore(w, M, { k: 'event', key: l.key, topic: l.topic, txt, who, nm, by: a.c.id, v: clamp(l.v * 1.15, -1, 1), imp: l.imp, parent: l.id, twist, ev: l.ev, t: l.t, set: l.set });
}
/** Who comes off badly in a piece of news. */
export function blamed(l: Lore): number | undefined {
  if (l.twist === 'blame') return l.who[l.who.length - 1];
  return l.topic === 'justice' && l.v < -0.25 && /^\{0\} (robbed|beat|killed)/.test(l.txt) ? l.who[0] : undefined;
}

/** A plan as others would put it. */
export const theirs = (txt: string) => txt.replace(/\bmy\b/g, 'their').replace(/\bI found\b/g, 'they found');

// ─── one talk as it unfolds ──────────────────────────────────────────────────
export class Talk {
  lines: Line[] = [];
  out: Outcome[] = [];
  sig = 0.2;
  /** What each will remember of it, in their own words. */
  sum: [string, string] = ['', ''];
  id: number;
  constructor(public w: World, public M: MindState, public a: Side, public b: Side, public kind: ConvKind, public topic: Topic, public why: string) { this.id = M.next++; }
  say(s: Side, act: string, txt: string) { this.lines.push({ who: s.c.id, act, txt: txt.replace(/\s+/g, ' ').trim() }); }
  note(s: Side, k: Outcome['k'], txt: string, ref?: number) { this.out.push({ who: s.c.id, k, txt, ref }); }
  warm(d: number) {
    const { w, a, b } = this;
    adjustRel(a.c, b.c.id, d); adjustRel(b.c, a.c.id, d);
    trustMove(w, a.m, b.c.id, d / 130); trustMove(w, b.m, a.c.id, d / 130);
    // in a world of lives, what passed between them is part of what they are to each other
    if (this.M.life) for (const [x, y] of [[a, b], [b, a]] as const) {
      const about = TOPIC[this.topic]?.noun ?? 'what was said', S = x.m.soc[String(y.c.id)];
      const k = d <= -8 ? 'quarrel' : d < -1 ? 'colder' : d >= 20 ? (S?.rift ? 'reconciled' : 'warmer') : d >= 8 ? 'warmer' : undefined;
      if (k) bond(w, this.M, x.m, x.c, y.c.id, k, k === 'quarrel' ? about : k === 'reconciled' ? `${y.c.name} and I made peace` : d > 0 ? `we talked of ${about}` : `we fell out over ${about}`, this.id);
    }
    if (Math.abs(d) >= 3) this.note(a, 'rel', d > 0 ? `${a.c.name} and ${b.c.name} grew closer` : `${a.c.name} and ${b.c.name} parted on worse terms`);
  }
  plan(s: Side, x: Wish): Intention | undefined {
    const p = adopt(this.w, this.M, s.m, s.c, { conv: this.id, ...x });
    if (typeof p === 'string') return undefined;
    this.note(s, 'intent', `${s.c.name} means to ${theirs(p.txt)}`, p.id);
    this.sig += 0.2;
    return p;
  }
  /** Close the talk: both remember it, and it enters the record. */
  close(): Conversation {
    const { w, M, a, b } = this;
    const conv: Conversation = { id: this.id, t: w.tick, set: a.c.home, a: a.c.id, b: b.c.id, kind: this.kind, topic: this.topic, why: this.why, lines: this.lines, out: this.out, sig: clamp(this.sig, 0, 1), by: 'rules', x: a.c.x, y: a.c.y };
    M.convs.push(conv);
    if (M.convs.length > CAP.convs) M.convs.splice(0, 50);
    M.n.convs++;
    for (const i of [0, 1] as const) {
      const s = i ? b : a, o = i ? a : b;
      const S = social(w, s.m, o.c.id);
      S.n++; S.last = w.tick; S.conv = conv.id;
      s.m.spoke = w.tick;
      s.m.love[this.topic] = Math.min(1, (s.m.love[this.topic] ?? 0) + 0.03);
      remember(w, M, s.m, { k: 'talk', txt: stop(this.sum[i] || `${o.c.name} and I talked about ${TOPIC[this.topic].noun}`), v: clamp((s.c.rel.get(o.c.id) ?? 0) / 100, -1, 1) * 0.4, w: 0.2 + conv.sig * 0.6, who: [o.c.id], topic: this.topic, conv: conv.id });
    }
    return conv;
  }
}

/** One gives the other an idea, and the other answers it: the centre of questions, convictions and quarrels. */
export function exchange(T: Talk, a: Side, b: Side, l: Lore, bl: Belief, opener = '', sought = false): 'adopted' | 'agreed' | 'doubted' | 'opposed' {
  const { w, M } = T;
  const rival = answer(M, b.m, l.topic, 0.5);
  const same = rival?.l.key === l.key;
  const short = HYP.get(l.key)!.h.short;
  T.say(a, 'claim', `${opener} ${claim(M, a.c, l, bl.c)} ${ground(w, M, a.c, bl)}`);
  if (!bl.told.includes(b.c.id)) { bl.told.push(b.c.id); if (bl.told.length > 14) bl.told.shift(); }
  saidTo(w, a.m, b.c.id, `idea:${l.key}`);
  const r = persuade(w, M, a.c.id, b, l, bl.how, bl.c, T.id, sought);
  if (same) {
    T.say(b, 'agree', `${phrase(M, 'same', ['I have said so myself.', 'You too? Good. I was beginning to think I was the only one.', 'That is how I see it.', 'You will get no quarrel from me.', 'So I have thought, for a good while now.'])} ${rival!.b.note || rival!.b.how !== 'guessed' ? ground(w, M, b.c, rival!.b) : ''}`);
    bl.c = clamp(bl.c + (1 - bl.c) * 0.12, 0, 0.97);
    T.note(b, 'belief', `${b.c.name} already held that ${short}; both are surer of it`, l.id);
    T.warm(3); T.sig += 0.1;
    return 'agreed';
  }
  if (r.adopted) {
    T.say(b, 'agree', agreeLine(M, b.c, l));
    T.note(b, 'belief', r.was ? `${b.c.name} gave up the belief that ${HYP.get(r.was.key)!.h.short}, and now holds that ${short}` : `${b.c.name} now believes that ${short}`, l.id);
    if (r.held.txt !== l.txt) T.note(b, 'belief', `${b.c.name} understood it as: ${r.held.txt}`, r.held.id);
    think(w, M, b.m, 'idea', `${a.c.name} may be right. ${stop(capital(r.held.txt))}`, l.topic);
    settle(w, b.m, l.topic, l.id);
    feel(b.m, 'wonder', 0.15);
    T.warm(4); T.sig += 0.3;
    return 'adopted';
  }
  const own = rival;
  T.say(b, own ? 'oppose' : 'doubt', `${doubtLine(M, b.c, a.c, own?.l)} ${own ? ground(w, M, b.c, own.b) : ''}`);
  saidTo(w, a.m, b.c.id, `differs:${l.topic}`);
  if (!own) { T.note(b, 'belief', `${b.c.name} was not convinced${r.moved > 0.04 ? ', but is thinking about it' : ''}`, l.id); T.sig += 0.08; return 'doubted'; }
  saidTo(w, b.m, a.c.id, `differs:${l.topic}`);
  // it works both ways: the answer may move the one who began
  const back = persuade(w, M, b.c.id, a, own.l, own.b.how, own.b.c, T.id);
  if (!own.b.told.includes(a.c.id)) own.b.told.push(a.c.id);
  if (back.adopted) {
    T.say(a, 'yield', phrase(M, 'yield', ['That is a better answer than mine.', `I came to tell you something, ${b.c.name}, and I leave having learned something.`, 'I had not thought of that. I think you have it.']));
    T.note(a, 'belief', `${a.c.name} was won over: ${HYP.get(own.l.key)!.h.short}`, own.l.id);
    T.warm(5); T.sig += 0.35;
    return 'adopted';
  }
  return 'opposed';
}

/** After taking up an idea: what does the person do about it? */
export function actOn(T: Talk, s: Side, l: Lore) {
  const { w, M } = T, h = HYP.get(l.key)!.h, c = s.c;
  const b = holds(M, s.m, l.key);
  if (!b || b.c < 0.45) return;
  const x = { topic: l.topic, lore: l.id, why: h.short };
  if (h.trial && b.how !== 'tested' && b.c < 0.82 && dice(M, (r) => r.chance(0.25 + c.traits.cur * 0.5 + c.traits.int * 0.25)) && T.plan(s, { k: h.trial, ...x })) return;
  if (!h.act || h.act === h.trial || b.c <= 0.55) return;
  if (h.act === 'help') {
    const poor = [...c.rel.keys()].map((id) => w.cById.get(id)).find((o) => o && o.id !== c.id && o.home === c.home && o.wealth < c.wealth * 0.4 && (o.hunger > 0.15 || o.wealth < 8));
    if (poor) T.plan(s, { k: 'help', who: poor.id, ...x });
  } else if (h.act === 'mend') {
    const foe = [...c.rel].find(([id, v]) => v < -20 && w.cById.get(id)?.home === c.home);
    if (foe) T.plan(s, { k: 'mend', who: foe[0], ...x });
  } else T.plan(s, { k: h.act, ...x });
}
