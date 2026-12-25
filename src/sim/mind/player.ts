// ─── The Living Mind: the player speaks ──────────────────────────────────────
// A player can ask, advise, teach, make requests, argue and share what they have
// been through. Who they are matters: a voice from nowhere, a traveller passing
// through, or a neighbour with a history. Citizens keep their own counsel. They may
// refuse, doubt, mishear or say nothing, and they remember what was said to them.
// They know only what they have met with: a stranger's name only once it is told them,
// another townsperson only if their paths have crossed.

import { clamp } from '../../core/util';
import type { World } from '../world';
import { DAYS_PER_YEAR, type Citizen } from '../types';
import { adjustRel } from '../citizens';
import { AMBITION_TEXT, type AmbitionKind } from '../persona';
import { HYP, TOPIC, leaning } from './topics';
import { CAP, FEELING, answer, dice, feel, holds, loreByKey, mindOf, moodOf, nameOf, newLore, openPlans, recall, remember, settle, social, standsOut, trustMove, wonder } from './mind';
import { slotAt } from './life';
import { BENT } from './awaken';
import { adopt, bar, planText, type Wish } from './intent';
import { persuade, theirs } from './talk';
import { agreeLine, capital, claim, doubtLine, ground, stop, unknownLine } from './words';
import { TRAVELLER, VOICE, type Conversation, type IntentKind, type Line, type Mind, type MindState, type Outcome, type Slot, type Topic } from './types';

export const SAY_ACTS = ['greet', 'ask', 'recall', 'dream', 'opinion', 'advise', 'debate', 'teach', 'request', 'experience', 'name', 'doing', 'family', 'worries', 'introduce'] as const;
export type SayAct = (typeof SAY_ACTS)[number];
/** What a player says to a citizen. The act decides what happens; `txt` is how it was worded. */
export interface Say {
  from: number; // VOICE, TRAVELLER, or the citizen the player lives as
  to: number;
  act: SayAct;
  topic?: Topic;
  idea?: string; // "topic.hypothesis": what is taught, advised or argued for
  plan?: IntentKind; // what is requested
  who?: number; // whom it is about
  txt?: string;
  name?: string; // the name the player gives themselves (introduce)
  h?: number; // the hour of the day it is said at, when the day is played through by the hour
}

/** Whom the citizen believes they are speaking with, from the way the world is being played. */
export function speakerFor(w: World, mode?: string): number {
  const P = w.ext.player;
  if (P && P.cit >= 0 && w.cById.has(P.cit)) return P.cit;
  return (mode ?? w.ext.mode) === 'god' ? VOICE : TRAVELLER;
}

/**
 * The name a citizen knows the speaker by, if any: the one they gave when they told it, or, for someone of the
 * world, theirs if the two have had to do with each other (kin, anyone the citizen has a feeling about, has spoken
 * with or remembers).
 * A voice or a traveller has no name until they give one.
 */
export function knownAs(w: World, c: Citizen, m: Mind, from: number): string | undefined {
  const S = m.soc[String(from)];
  if (S?.called) return S.called;
  if (S?.anon && !(c.spouse === from || c.parents.includes(from) || c.children.includes(from))) return undefined; // met, but never told
  if (from >= 0) { const p = w.cById.get(from); if (p && (c.rel.has(from) || (S?.n ?? 0) > 0 || m.ep.some((e) => e.who.includes(from)) || c.spouse === from || c.parents.includes(from) || c.children.includes(from))) return p.name; }
  return undefined;
}
/** How the citizen thinks of the speaker, in what they remember of it. */
function speakerName(w: World, c: Citizen, m: Mind, from: number): string {
  const n = knownAs(w, c, m, from);
  return from === VOICE ? (n ? `The voice that calls itself ${n}` : 'A voice') : from === TRAVELLER ? (n ? `The traveller ${n}` : 'The traveller') : n ?? 'A stranger';
}
/** "The traveller" in the middle of a sentence. */
const low = (s: string) => s.replace(/^(The|A) /, (x) => x.toLowerCase());
/** A name as given: letters only, one or two words, capitalised. */
export function cleanName(s: string | undefined): string | undefined {
  const words = (s ?? '').normalize('NFC').replace(/[^\p{L}\s'’-]/gu, ' ').trim().split(/\s+/).filter((x) => /\p{L}/u.test(x)).slice(0, 2);
  const n = words.map((x) => x[0].toUpperCase() + x.slice(1).toLowerCase()).join(' ');
  return n && n.length <= 24 ? n : undefined;
}

/** Why a citizen cannot be spoken with now, if they cannot. */
export function unreachable(w: World, from: number, to: number): string | undefined {
  const c = w.cById.get(to), m = mindOf(w, to);
  if (!c) return 'They are no longer living.';
  if (!m || !m.awake) return 'Their mind is not awake in this world.';
  if (c.trip || c.army !== undefined || c.migration !== undefined) return `${c.name} is away.`;
  if (from > 0) {
    const p = w.cById.get(from);
    if (!p) return 'You have no body to speak with.';
    if (from === to) return 'That is you.';
    if (p.home !== c.home || Math.hypot(p.x - c.x, p.y - c.y) > 9) return `${c.name} is too far away. Go to the same town first.`;
  }
  return undefined;
}

export function playerSay(w: World, say: Say): Conversation | string {
  const M = w.ext.mind;
  if (!M) return 'No minds are awake in this world.';
  const far = unreachable(w, say.from, say.to);
  if (far) return far;
  if (!SAY_ACTS.includes(say.act)) return 'That is not something to say.';
  const idea = say.idea ? HYP.get(say.idea) : undefined;
  if (say.idea && !idea) return 'No one here would understand that.';
  return new Audience(w, M, say).run();
}

const YOU: Record<SayAct, string> = { greet: 'Good day.', ask: 'What do you make of this?', recall: 'What do you remember?', dream: 'What do you want from life?', opinion: 'What do you think of them?', advise: 'Hear a piece of advice.', debate: 'I think you are wrong.', teach: 'Let me show you something.', request: 'Will you do something for me?', experience: 'I have been through something of the kind.', name: 'What is your name?', doing: 'What are you doing?', family: 'Tell me about your family.', worries: 'What troubles you?', introduce: 'Let me tell you my name.' };

class Audience {
  c: Citizen; m: Mind; p?: Citizen; pm?: Mind;
  lines: Line[] = []; out: Outcome[] = []; id: number;
  trust: number; topic: Topic; sig = 0.5; sum = '';
  constructor(public w: World, public M: MindState, public s: Say) {
    this.c = w.cById.get(s.to)!; this.m = mindOf(w, s.to)!;
    if (s.from > 0) { this.p = w.cById.get(s.from); this.pm = mindOf(w, s.from); }
    // one of the world met as a stranger stays known by face alone: talking does not tell a name
    if (s.from >= 0 && knownAs(w, this.c, this.m, s.from) === undefined) social(w, this.m, s.from).anon = true;
    this.id = M.next++;
    this.trust = social(w, this.m, s.from).trust;
    this.topic = s.topic ?? (s.idea ? HYP.get(s.idea)!.topic : 'kin');
  }
  say(txt: string, act: string) { this.lines.push({ who: this.c.id, act, txt: txt.replace(/\s+/g, ' ').trim() }); }
  note(k: Outcome['k'], txt: string, ref?: number) { this.out.push({ who: this.c.id, k, txt, ref }); }
  /** The exchange moves how the citizen feels about the speaker. */
  move(d: number) {
    trustMove(this.w, this.m, this.s.from, d / 100);
    if (this.p) { adjustRel(this.c, this.p.id, d); adjustRel(this.p, this.c.id, d * 0.5); }
    if (Math.abs(d) >= 4) this.note('rel', d > 0 ? `${this.c.name} trusts you a little more` : `${this.c.name} trusts you less`);
  }
  get ruler() { const f = this.w.fById.get(this.c.faction); return !!this.p && f?.ruler === this.p.id; }
  get S() { return social(this.w, this.m, this.s.from); }
  /** The name they know the speaker by, if they know one. */
  get known() { return knownAs(this.w, this.c, this.m, this.s.from); }
  /** Something remembered of the speaker, said to them: "The traveller asked me …" becomes "You asked me …". */
  toYou(txt: string): string {
    const n = this.known, names = ['The traveller', 'A voice', 'The voice that calls itself', 'A stranger', ...(n ? [n] : [])].map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp(`^(?:${names.join('|')})(?: [\\p{Lu}][\\p{L}'’-]*)*(?= )`, 'u');
    return re.test(txt) ? txt.replace(re, 'You').replace(/\btheir\b/g, 'your').replace(/\bthem\b/g, 'you').replace(/\bthey\b/g, 'you') : txt;
  }
  /** The speaker, as they will remember them. */
  get them() { return speakerName(this.w, this.c, this.m, this.s.from); }

  run(): Conversation {
    const { w, M, s, c, m } = this;
    const given = (s.txt ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 280);
    this.lines.push({ who: s.from, act: s.act, txt: given || this.plainWords() });
    const first = this.S.n === 0;
    // a voice with no body is not an everyday thing
    if (first && s.from === VOICE) {
      feel(m, 'wonder', 0.5); feel(m, 'fear', c.traits.pie > 0.5 ? 0.1 : 0.35);
      this.say(c.traits.pie > 0.55 ? 'Who speaks? … I am listening.' : 'Who is there? There is no one here. I must be tired.', 'awe');
      const key = `voice:${c.id}`;
      const l = loreByKey(M, key) ?? newLore(w, M, { k: 'event', key, topic: 'gods', txt: '{0} heard a voice where there was no one', who: [c.id], nm: [c.name], by: c.id, v: 0.5, imp: 3 });
      if (!m.know.some((b) => b.i === l.id)) m.know.push({ i: l.id, c: 0.9, how: 'lived', t: w.tick, last: w.tick, told: [] });
    } else if (!first && s.act !== 'greet') {
      // what passed between them before is not forgotten
      const last = M.convs.find((x) => x.id === this.S.conv);
      if (last && w.tick - last.t > 20 && last.topic === this.topic) this.say(`You spoke to me of ${TOPIC[last.topic].noun} before. I have not forgotten.`, 'recall');
    }
    if (this.trust < 0.14 && s.act !== 'greet' && s.act !== 'introduce') {
      this.say(c.traits.agg > 0.5 ? 'I have nothing to say to you.' : 'I would rather not talk, if it is all the same to you.', 'refuse');
      this.sum = `${this.them} tried to speak with me. I would not`;
      this.move(-1);
    } else this[s.act]();
    return this.close();
  }

  plainWords(): string {
    const { s, w } = this, h = s.idea ? HYP.get(s.idea)!.h : undefined;
    if (h && (s.act === 'advise' || s.act === 'teach' || s.act === 'debate')) return `${s.act === 'debate' ? 'You are mistaken. I say that' : 'Believe me when I tell you:'} ${h.txt}.`;
    if (s.act === 'ask') return s.topic ? TOPIC[s.topic].q[0] : 'What is on your mind?';
    if (s.act === 'request' && s.plan) return `Will you ${planText(w, { k: s.plan, why: '', who: s.who }).replace(/\bmy\b/g, 'your')}?`;
    if (s.act === 'opinion' && s.who !== undefined) return `What do you think of ${nameOf(w, s.who)}?`;
    if (s.act === 'introduce' && cleanName(s.name)) return `My name is ${cleanName(s.name)}.`;
    return YOU[s.act];
  }

  // ── asking ────────────────────────────────────────────────────────────────
  greet() {
    const { c, m, w } = this;
    const last = m.ep.slice().reverse().find((e) => e.k === 'talk' && e.who.includes(this.s.from));
    const e = standsOut(c, m);
    const n = this.known;
    if (this.lines.some((l) => l.act === 'awe')) { this.sig = 0.2; this.sum = `${this.them} spoke to me`; return; } // a voice heard for the first time is greeting enough
    this.say(last ? `You again${n ? `, ${n}` : ''}. ${stop(this.toYou(last.txt))} I remember.` : this.s.from === VOICE ? (n ? `I hear you, ${n}.` : 'I hear you.') : n ? `Good day, ${n}.` : this.p ? 'Good day. I do not think we have met.' : 'You are not from here. Sit, if you like.', 'greet');
    this.say(e.x > 0.15 ? `You find me ${FEELING[e.e]}. ${stop(m.now.txt || 'I could not say why')}` : stop(m.now.txt || 'There is work to do, as always'), 'mood');
    this.move(this.S.last >= 0 && w.tick - this.S.last < 3 ? 0 : 3);
    this.sig = 0.2; this.sum = `${this.them} greeted me, and we spoke a little`;
  }
  ask() {
    const { w, M, c, m, s } = this;
    if (!s.topic) {
      const q = m.qs.find((x) => x.st === 'open');
      this.say(q ? `${q.txt} That is what I keep asking myself.` : stop(m.now.txt || 'Nothing that would interest you'), 'mood');
      this.move(2); this.sum = `${this.them} asked what was on my mind`; return;
    }
    const a = answer(M, m, s.topic, 0.4);
    const mine = recall(w, m, { topic: s.topic }, 1)[0];
    if (a) {
      const shy = a.b.c > 0.6 && HYP.get(a.l.key)!.h.kind === 'politics' && this.trust < 0.35;
      if (shy) { this.say('I have a view on that, and I keep it to myself. You understand.', 'guard'); this.sum = `${this.them} asked me about ${TOPIC[s.topic].noun}. I kept my view to myself`; return; }
      this.say(`${claim(M, c, a.l, a.b.c)} ${ground(w, M, c, a.b)}`, 'claim');
      if (mine && mine.k === 'event' && this.trust > 0.4) this.say(stop(mine.txt), 'recall');
      this.sum = `${this.them} asked me about ${TOPIC[s.topic].noun}. I said that ${a.l.txt}`;
    } else {
      this.say(`${unknownLine(M, c, s.topic)} ${mine ? stop(mine.txt) : ''}`, 'unknown');
      if (dice(M, (r) => r.chance(c.traits.cur * 0.8))) { const q = wonder(w, M, m, s.topic, `${this.them} asked me, and I had no answer`); if (q) { this.note('question', `${c.name} began to wonder: ${q.txt}`, q.id); this.say('But now I would like to know.', 'wonder'); } }
      this.sum = `${this.them} asked me about ${TOPIC[s.topic].noun}, and I did not know`;
    }
    this.move(2);
  }
  recall() {
    const { w, c, m, s } = this;
    const list = s.topic || s.who !== undefined ? recall(w, m, { topic: s.topic, who: s.who }, 3) : m.ep.slice().sort((a, b) => b.w - a.w).slice(0, 3);
    if (!list.length) this.say('Nothing comes to mind. It may be that I was not there.', 'unknown');
    else if (this.trust < 0.3 && list[0].v < -0.4) this.say('There are things I do not speak of to people I hardly know.', 'guard');
    else {
      for (const e of list.slice(0, this.trust > 0.5 ? 3 : 2)) { const y = Math.round((w.tick - e.t) / DAYS_PER_YEAR); this.say(`${y >= 1 ? `${y === 1 ? 'A year' : `${y} years`} ago. ` : ''}${stop(e.txt)}`, 'recall'); }
      if (list[0].v < -0.4) feel(m, 'sorrow', 0.1);
    }
    this.move(3); this.sum = `${this.them} asked me what I remember${s.topic ? ` about ${TOPIC[s.topic].noun}` : ''}`; void c;
  }
  dream() {
    const { w, c, s } = this;
    if (this.trust < 0.36) this.say('That is not a thing I tell people I do not know.', 'guard');
    else if (c.ambition) this.say(c.ambition.done ? `I wanted ${AMBITION_TEXT[c.ambition.k as AmbitionKind]}, and I have had it. Few can say so.` : `I want ${AMBITION_TEXT[c.ambition.k as AmbitionKind]}. There. Now you know.`, 'confide');
    else this.say('To get to the end of the day, mostly.', 'mood');
    if (this.trust >= 0.36 && c.fear) this.say(`And if you want to know what keeps me awake: ${c.fear}.`, 'confide');
    this.move(this.trust < 0.36 ? -1 : 4); this.sum = `${this.them} asked me what I want from life`;
  }
  opinion() {
    const { w, m, c, s } = this, o = s.who;
    if (o === undefined || (!w.cById.has(o) && !w.archive.has(o))) { this.say('Who do you mean?', 'unknown'); this.sum = `${this.them} asked me about someone`; return; }
    const n = nameOf(w, o), rel = c.rel.get(o), ep = recall(w, m, { who: o }, 1)[0], kin = kinWord(w, c, o);
    if (o === c.id) { this.say('That is me.', 'unknown'); this.sum = `${this.them} asked me about myself`; return; }
    if (kin) this.say(`${n} is my ${kin}.`, 'claim');
    if (rel === undefined && !ep && !kin) this.say(`${n}? I could not tell you. We have hardly spoken.`, 'unknown');
    else if (this.trust < 0.35 && (rel ?? 0) < -15) this.say(`I would sooner not say what I think of ${n}.`, 'guard');
    else this.say(`${(rel ?? 0) > 55 ? `There is no one I would sooner have beside me than ${n}.` : (rel ?? 0) > 20 ? `${n} is good people.` : (rel ?? 0) < -45 ? `I want nothing to do with ${n}.` : (rel ?? 0) < -15 ? `${n} and I do not get on.` : `${n}? We nod to each other.`} ${ep ? stop(ep.txt) : ''}`, 'claim');
    this.move(1); this.sum = `${this.them} asked me about ${n}`;
  }

  // ── trying to change a mind ────────────────────────────────────────────────
  advise() { this.sway('told'); }
  teach() { this.sway('taught'); }
  debate() { this.sway('taught', true); }
  sway(how: 'told' | 'taught', hard = false) {
    const { w, M, c, m, s } = this;
    if (!s.idea) { this.say(`I do not follow you. ${c.traits.cur > 0.5 ? 'Say it another way?' : ''}`, 'unknown'); this.sig = 0.15; this.sum = `${this.them} told me something I could not follow`; return; }
    let { h, topic } = HYP.get(s.idea)!;
    let key = s.idea;
    // words are not always heard as they were meant
    const slip = (1 - c.traits.int) * 0.14 + (s.from === VOICE ? 0.12 : 0);
    const other = TOPIC[topic].hyps.filter((x) => x.id !== h.id);
    if (other.length && dice(M, (r) => r.chance(slip))) {
      h = dice(M, (r) => r.weighted(other, (x) => Math.max(0.05, 0.4 + leaning(c, m, x))))!;
      key = `${topic}.${h.id}`;
      this.say(`So what you mean is that ${h.txt}.`, 'mishear');
      this.note('belief', `${c.name} misunderstood you`);
    }
    const tag = `push:${key}`, before = holds(M, m, key)?.c ?? 0.3, rival = answer(M, m, topic, 0.5);
    const tries = this.S.said.filter((x) => x === tag).length;
    this.S.said.push(tag); if (this.S.said.length > 26) this.S.said.shift();
    this.sum = `${this.them} told me that ${h.txt}`;
    if (rival?.l.key === key) {
      this.say(`${agreeLine(M, c, rival.l)} I have thought so for some time.`, 'agree');
      const b = rival.b; b.c = clamp(b.c + (1 - b.c) * 0.12, 0, 0.97);
      this.note('belief', `${c.name} already thought so, and is surer of it`, rival.l.id); this.move(5);
      this.resolve(key); return;
    }
    if (tries >= 2) { this.say('You have said so before. Saying it again does not make it truer.', 'weary'); this.move(-6); this.sum += ', again'; return; }
    const l = loreByKey(M, key) ?? newLore(w, M, { k: 'idea', key, topic, txt: h.txt, who: [], nm: [this.them], by: s.from, v: 0, imp: 2 });
    const sure = clamp(0.8 + (this.ruler ? 0.05 : 0), 0, 0.9);
    const r = persuade(w, M, s.from, { c, m }, l, how, sure, this.id);
    const b = holds(M, m, key)!;
    if (r.adopted) {
      b.how = how;
      this.say(agreeLine(M, c, l), 'agree');
      this.note('belief', r.was ? `${c.name} gave up the belief that ${HYP.get(r.was.key)!.h.short}, and now holds that ${h.short}` : `${c.name} now believes that ${h.short}`, l.id);
      settle(w, m, topic, l.id); this.move(6); this.sig = 0.8; this.sum += `. I think it may be so`;
      this.resolve(key);
    } else if (rival) {
      this.say(`${doubtLine(M, c, { name: this.known ?? 'friend' } as Citizen, rival.l)} ${ground(w, M, c, rival.b)}`, 'oppose');
      this.note('belief', `${c.name} still holds that ${HYP.get(rival.l.key)!.h.short}`, rival.l.id);
      this.move(hard ? (c.traits.cur > 0.6 ? 2 : -4) : -1); this.sum += `. I do not agree`;
      if (hard && c.traits.agg > 0.55) feel(m, 'anger', 0.15);
      const t = h.trial ?? HYP.get(rival.l.key)!.h.trial;
      if (t && c.traits.cur > 0.45) { const p = adopt(w, M, m, c, { k: t, topic, lore: l.id, why: `${low(this.them)} and I could not agree` }); if (typeof p !== 'string') { this.say(`There is a way to settle it. I will ${p.txt}.`, 'resolve'); this.note('intent', `${c.name} means to ${theirs(p.txt)}`, p.id); this.sig = 0.8; } }
    } else {
      this.say(`${doubtLine(M, c, { name: this.known ?? 'friend' } as Citizen)} ${b.c > before + 0.04 ? 'But I will think about it.' : ''}`, 'doubt');
      this.note('belief', `${c.name} was not convinced${b.c > before + 0.04 ? ', but is thinking about it' : ''}`, l.id); this.move(hard ? -2 : 1); this.sum += `. I am not sure of it`;
    }
  }
  /** Won over, they may decide on something themselves. */
  resolve(key: string) {
    const { w, M, c, m } = this, { h, topic } = HYP.get(key)!;
    const k = h.trial ?? h.act;
    if (!k || k === 'help' || k === 'mend' || !dice(M, (r) => r.chance(0.3 + c.traits.cur * 0.5))) return;
    const p = adopt(w, M, m, c, { k, topic, lore: holds(M, m, key)?.i, why: `${low(this.them)} said so, and I want to see for myself` });
    if (typeof p !== 'string') { this.say(`I will ${p.txt}.`, 'resolve'); this.note('intent', `${c.name} means to ${theirs(p.txt)}`, p.id); }
  }

  // ── asking for a deed ──────────────────────────────────────────────────────
  request() {
    const { w, M, c, m, s } = this;
    if (!s.plan) { this.say('What is it you want of me?', 'unknown'); this.sum = `${this.them} wanted something of me`; return; }
    const x: Wish = { k: s.plan, who: s.who, topic: s.topic ?? ({ rest: 'soil', spare: 'game', tally: 'sickness', watch: 'seasons', store: 'hunger', petition: 'store', pray: 'gods', mend: 'justice', help: 'riches' } as Partial<Record<IntentKind, Topic>>)[s.plan], why: `${low(this.them)} asked it of me`, conv: undefined };
    this.topic = x.topic ?? this.topic;
    const what = planText(w, x);
    this.sum = `${this.them} asked me to ${what}`;
    const no = bar(w, M, m, c, x);
    if (no) { this.say(`I could not if I wanted to. ${capital(no.replace(/^has /, 'I have ').replace(/^works /, 'I work ').replace(/^does not /, 'I do not ').replace(/^is /, 'I am ').replace(/^knows /, 'I know ').replace(/^cannot /, 'I cannot ').replace(/^leads /, 'I lead ').replace(/^already does /, 'I already do '))}.`, 'refuse'); this.sum += ', which I cannot do'; return; }
    const h = HYP.get({ rest: 'soil.tired', spare: 'game.hunted', tally: 'sickness.touch', watch: 'seasons.wheel', store: 'hunger.unready', pray: 'gods.hear', mend: 'justice.mend', help: 'riches.share', petition: 'store.damp' }[s.plan as string] ?? '');
    const cost = { rest: 0.16, spare: 0.16, store: 0.08, leave: 0.5, help: 0.2, petition: 0.14, mend: 0.2 }[s.plan as string] ?? 0.05;
    const will = this.trust * 0.8 + c.traits.kind * 0.2 - c.traits.agg * 0.12 - cost + (h ? leaning(c, m, h.h) * 0.5 : 0) + (h && (holds(M, m, `${h.topic}.${h.h.id}`)?.c ?? 0) > 0.5 ? 0.2 : 0)
      + (this.ruler ? 0.2 : 0) + (s.from === VOICE ? c.traits.pie * 0.25 : 0);
    const yes = dice(M, (r) => r.chance(clamp((will - 0.18) * 1.9, 0.03, 0.95)));
    const p = yes ? adopt(w, M, m, c, x) : undefined;
    if (p && typeof p !== 'string') {
      this.say(this.ruler ? `As you say. I will ${what}.` : `All right. I will ${what}.`, 'accept');
      this.note('intent', `${c.name} means to ${theirs(what)}`, p.id); this.move(3); this.sig = 0.8; this.sum += '. I said I would';
    } else if (typeof p === 'string') { this.say(`Not now. ${p === 'already means to' ? 'I had already decided to.' : p === 'did so not long ago' ? 'I did so not long ago.' : 'I have too much to see to as it is.'}`, 'refuse'); this.sum += '. I could not take it on'; }
    else { this.say(this.trust < 0.35 ? 'And why should I do that for you?' : c.traits.agg > 0.55 ? 'No.' : 'I would rather not. I have my reasons.', 'refuse'); this.note('intent', `${c.name} refused`); this.move(-1); this.sum += '. I refused'; }
  }
  experience() {
    const { w, M, c, m, s } = this, t = this.topic;
    const like = recall(w, m, { topic: t }, 1)[0];
    if (like) this.say(`Then you know. ${stop(like.txt)}`, 'share');
    else this.say(`I have never had to face that. I am ${c.traits.kind > 0.5 ? 'sorry that you did' : 'glad of it'}.`, 'heed');
    if (like && like.v < 0) { const mood = moodOf(m); if (mood !== 'joy') m.emo[mood] *= 0.7; this.note('feeling', `${c.name} felt less alone`); }
    if (dice(M, (r) => r.chance(c.traits.cur * 0.5))) { const q = wonder(w, M, m, t, `of what ${low(this.them)} told me`); if (q) { this.say(q.txt, 'wonder'); this.note('question', `${c.name} began to wonder: ${q.txt}`, q.id); } }
    this.move(like ? 7 : 3); this.sum = `${this.them} told me of their own trouble with ${TOPIC[t].noun}`;
  }

  // ── who they are, and how they are ─────────────────────────────────────────
  name() {
    const { w, c, s } = this, young = w.ageOf(c) < 16;
    const par = young ? c.parents.map((x) => w.cById.get(x)).find((x) => x && x.home === c.home) : undefined;
    const knew = s.from >= 0 && this.known !== undefined && !this.S.called;
    if (knew) this.say(`You know my name well enough. ${c.name}.`, 'name');
    else if (s.from === VOICE) this.say(`${c.name}. ${c.name} ${c.surname}. Who is it that asks?`, 'name');
    else this.say(young ? `${c.name}.${par ? ` I am ${par.name}'s ${c.sex ? 'son' : 'daughter'}.` : ''}` : `I am ${c.name} ${c.surname}.`, 'name');
    if (!this.known && s.from !== VOICE) this.say('And what do they call you?', 'ask');
    this.move(2); this.sig = 0.2; this.sum = `${this.them} asked my name, and I told them`;
  }
  introduce() {
    const { w, c, s } = this, nm = cleanName(s.name ?? nameIn(s.txt ?? ''));
    if (!nm) { this.say('I did not catch your name.', 'unknown'); this.sig = 0.1; this.sum = `${this.them} told me their name, and I did not catch it`; return; }
    const before = this.known;
    if (before === nm) this.say(`I know who you are, ${nm}.`, 'greet');
    else {
      if (before) this.say(`${nm}? I had you down as ${before}.`, 'doubt');
      else this.say(s.from === VOICE ? `${nm}. A voice with a name. I will remember it.` : `${nm}. I will remember it.${w.ageOf(c) >= 16 ? ` I am ${c.name}.` : ''}`, 'greet');
      this.S.called = nm;
      this.note('rel', `${c.name} knows you now as ${nm}`);
    }
    this.move(3); this.sig = 0.3; this.sum = `${this.them} told me their name`;
  }
  doing() {
    const { w, c, m, s } = this;
    const slot = m.life && s.h !== undefined ? slotAt(m.life.day.slots, s.h) : undefined;
    if (slot?.k === 'sleep') { this.say(s.h! > 12 ? 'I was asleep. What is it?' : 'Sleeping, until a moment ago.', 'mood'); feel(m, 'anger', c.traits.agg * 0.1); this.move(-1); this.sum = `${this.them} woke me to ask what I was doing`; return; }
    this.say(slot ? nowWords(w, c, slot) : c.prof === 'child' ? 'Playing, when no one finds me a job.' : c.prof === 'idle' ? 'Looking for work. There is not much.' : `I ${WORK_I[c.prof] ?? 'do what needs doing'}, most days.`, 'mood');
    if (slot?.bent && this.trust > 0.3) this.say(`It is ${BENT[slot.bent].name} that draws me. I cannot leave it alone.`, 'confide');
    else if (this.trust > 0.4 && m.now.txt) this.say(`And thinking. ${stop(m.now.txt.split(/(?<=[.;!?])\s/)[0].replace(/;$/, ''))}`, 'mood');
    this.move(2); this.sig = 0.2; this.sum = `${this.them} asked what I was doing`;
  }
  family() {
    const { w, c, m } = this;
    const who = (id: number) => w.cById.get(id) ?? w.archive.get(id);
    const alive = (id: number) => w.cById.has(id);
    const kids = c.children.filter((id) => who(id)), live = kids.filter(alive), lost = kids.filter((id) => !alive(id));
    const sp = c.spouse >= 0 ? w.cById.get(c.spouse) : undefined;
    const mate = (x: { sex: 0 | 1 }) => (x.sex ? 'husband' : 'wife');
    const count = (n: number, one: string) => (n === 1 ? `a ${one}` : `${n === 2 ? 'two' : n === 3 ? 'three' : n === 4 ? 'four' : n} ${one === 'child' ? 'children' : one + 's'}`);
    const list = (ids: number[]) => { const n = ids.map((x) => nameOf(w, x)); return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0]; };
    if (!sp && !kids.length && !c.parents.some(alive)) { this.say(c.parents.length ? 'There is no one. Not any more.' : 'No one. There is just me.', 'mood'); }
    else if (this.trust < 0.3) {
      const bits = [sp ? `a ${mate(sp)}` : '', live.length ? count(live.length, 'child') : ''].filter(Boolean);
      this.say(`${bits.length ? `I have ${bits.join(' and ')}.` : 'There is my mother and father.'} That is all a stranger needs to know.`, 'guard');
    } else {
      if (sp) { const r = c.rel.get(sp.id) ?? 0; this.say(`My ${mate(sp)} is ${sp.name}.${r > 45 ? ' I could not have done better.' : r < -10 ? ' We do not always get on.' : ''}`, 'claim'); }
      if (live.length) this.say(`${live.length === 1 ? 'One child' : `${capital(count(live.length, 'child'))}`}: ${list(live.slice(0, 4))}${live.length > 4 ? ', and more' : ''}.`, 'claim');
      if (lost.length) this.say(lost.length === 1 ? `We lost ${nameOf(w, lost[0])}.` : `We buried ${lost.length} of them.`, 'mood');
      const par = c.parents.filter((x) => who(x)), pl = par.filter(alive);
      if (par.length) this.say(pl.length === par.length ? `My ${par.length > 1 ? 'mother and father are' : `${(who(pl[0])!.sex ? 'father' : 'mother')} is`} still with us.` : pl.length ? `My ${who(pl[0])!.sex ? 'father' : 'mother'} is still living. ${par.length > 1 ? 'The other is gone.' : ''}` : `My ${par.length > 1 ? 'parents are' : 'parent is'} gone.`, 'claim');
      // and something remembered of one of them, if the speaker is trusted with it
      const kin = new Set([...kids, ...c.parents, ...(c.spouse >= 0 ? [c.spouse] : [])]);
      const e = this.trust > 0.5 ? m.ep.filter((x) => x.who.some((o) => kin.has(o)) && Math.abs(x.v) > 0.3).sort((a, b) => b.w - a.w)[0] : undefined;
      if (e) { this.say(stop(e.txt), 'recall'); if (e.v < 0) feel(m, 'sorrow', 0.05); }
    }
    this.move(3); this.sig = 0.3; this.sum = `${this.them} asked me about my family`;
  }
  worries() {
    const { w, c, m } = this;
    // what troubles them, and whether it is a thing one says to anyone (open) or only to someone trusted
    const got: { v: number; txt: string; open: boolean }[] = [];
    const add = (v: number, txt: string, open: boolean) => got.push({ v, txt, open });
    if (c.hunger > 0.35) add(c.hunger, 'There is not enough to eat in my house.', true);
    if (c.disease > 0) add(0.8, 'I am not well, and it is not getting better.', true);
    for (const id of [...c.children, c.spouse, ...c.parents]) { const k = w.cById.get(id); if (k && k.disease > 0 && k.home === c.home) { add(0.75, `${k.name} is sick. I sit up with ${k.sex ? 'him' : 'her'} at night.`, true); break; } }
    if (m.mourn && m.mourn.until > w.tick) add(0.9, `I have not got over losing ${nameOf(w, m.mourn.who)}.`, false);
    for (const [k, S] of Object.entries(m.soc)) if (S.rift && S.gone === undefined && w.cById.has(+k)) { add(0.55, `${nameOf(w, +k)} and I fell out over ${S.rift.about}. It is not mended.`, false); break; }
    const q = m.qs.find((x) => x.st === 'open'); if (q) add(0.4, `${stop(q.txt)} I keep turning it over.`, true);
    const p = openPlans(m)[0]; if (p) add(0.35, `I mean to ${p.txt}, and I do not know how it will go.`, true);
    if (m.emo.fear > 0.45) add(m.emo.fear * 0.7, 'I am afraid, and I could not tell you of what.', false);
    if (c.fear) add(0.3, `If you want to know what keeps me awake: ${c.fear}.`, false);
    got.sort((a, b) => b.v - a.v);
    const n = this.trust < 0.3 ? 1 : this.trust < 0.55 ? 2 : 3, told = (this.trust < 0.3 ? got.filter((x) => x.open) : got).slice(0, n);
    if (!told.length) this.say(got.length ? 'Nothing I would trouble a stranger with.' : 'Nothing much. The work, the weather. Like anyone.', got.length ? 'guard' : 'mood');
    else for (const x of told) this.say(x.txt, x.open ? 'claim' : 'confide');
    if (told.some((x) => !x.open)) { const e = moodOf(m); if (e !== 'joy' && e !== 'wonder') m.emo[e] *= 0.9; this.note('feeling', `${c.name} was glad to have said it`); }
    this.move(told.length ? 4 : 1); this.sig = told.length ? 0.4 : 0.2; this.sum = `${this.them} asked what troubles me${told.length ? `, and I told them` : ''}`;
  }

  close(): Conversation {
    const { w, M, m, s, c } = this;
    const conv: Conversation = { id: this.id, t: w.tick, set: c.home, a: s.from, b: c.id, kind: 'player', topic: this.topic, why: 'You began it', lines: this.lines, out: this.out, sig: this.sig, by: 'rules', x: c.x, y: c.y };
    M.convs.push(conv); if (M.convs.length > CAP.convs) M.convs.splice(0, 50);
    const S = this.S; S.n++; S.last = w.tick; S.conv = conv.id;
    const e = { k: 'talk' as const, v: (this.S.trust - 0.4) * 0.8, w: clamp(0.25 + this.sig * 0.6 + (S.n === 1 ? 0.15 : 0), 0, 0.95), topic: this.topic, conv: conv.id };
    remember(w, M, m, { ...e, txt: stop(this.sum), who: [s.from] });
    if (this.pm) { remember(w, M, this.pm, { ...e, txt: `I spoke with ${c.name} about ${TOPIC[this.topic].noun}.`, who: [c.id] }); social(w, this.pm, c.id).conv = conv.id; }
    return conv;
  }
}

const WORK_I: Record<string, string> = { farmer: 'work my field', fisher: 'fish', hunter: 'hunt', woodcutter: 'cut wood', miner: 'dig stone', craftsman: 'work at my bench', merchant: 'see to my trade', scholar: 'study', soldier: 'drill with the others', priest: 'tend the shrine', elder: 'sit with the old ones and give advice' };
const WORK_ING: Record<string, string> = { farmer: 'working my field', fisher: 'fishing', hunter: 'hunting', woodcutter: 'cutting wood', miner: 'digging stone', craftsman: 'at my bench', merchant: 'seeing to my trade', scholar: 'at my studies', soldier: 'at drill', priest: 'tending the shrine' };
/** What someone is doing at this hour of their day, in their own words. */
function nowWords(w: World, c: Citizen, x: Slot): string {
  const who = x.who !== undefined ? nameOf(w, x.who) : undefined;
  switch (x.k) {
    case 'wake': return 'I am only just up.';
    case 'eat': return c.hunger > 0.35 ? 'Eating what there is. It is not much.' : 'Eating. Sit, if you like.';
    case 'work': return `I am ${WORK_ING[c.prof] ?? 'at my work'}.`;
    case 'family': return 'I am with my family. This is our hour.';
    case 'visit': return who ? `I am going to see ${who}.` : 'Visiting.';
    case 'practice': return 'Practising my trade. One never knows it well enough.';
    case 'wander': return 'Walking. Just walking, and looking.';
    case 'pray': return 'Praying. Or I was.';
    case 'rest': return 'Resting. I need it.';
    case 'reflect': return 'Sitting and thinking.';
    case 'gaze': return 'Watching the sky.';
    case 'pursue': return x.bent ? `${capital(BENT[x.bent].pursuit)}${who ? `, with ${who}` : ''}.` : 'Something of my own.';
    case 'teach': return `Teaching ${who ?? 'the young ones'}.`;
    default: return 'Nothing much.';
  }
}
/** What `o` is to `c`, if they are kin. */
function kinWord(w: World, c: Citizen, o: number): string | undefined {
  const x = w.cById.get(o) ?? w.archive.get(o);
  if (!x) return undefined;
  if (c.spouse === o) return x.sex ? 'husband' : 'wife';
  if (c.parents.includes(o)) return x.sex ? 'father' : 'mother';
  if (c.children.includes(o)) return x.sex ? 'son' : 'daughter';
  const ps = (x as { parents?: number[] }).parents ?? [];
  if (ps.some((p) => c.parents.includes(p))) return x.sex ? 'brother' : 'sister';
  return undefined;
}
/** A name given in a sentence ("my name is …", "call me …", "I am Anwen"). */
export function nameIn(s: string): string | undefined {
  const m = /\b(?:my name is|my name's|name's|call me|i am called|i'm called|they call me)\s+([\p{L}][\p{L}'’-]*(?:\s+[\p{Lu}][\p{L}'’-]*)?)/iu.exec(s)
    ?? /\b(?:[Ii] am|[Ii]'m|[Ii]’m|[Tt]his is)\s+(\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’-]*)?)/u.exec(s);
  return m && !/^(the|a|an|not|here|from|just|only|sorry|afraid|tired|well|fine)$/i.test(m[1]) ? m[1] : undefined;
}

// ─── understanding typed words without a model ───────────────────────────────
const WORDS: Record<Topic, RegExp> = {
  soil: /\b(soil|field|fields|harvest|crop|crops|farm|farming|sow|land|fallow)\b/i, game: /\b(hunt|hunting|deer|herd|herds|game|beast|beasts)\b/i, forest: /\b(forest|tree|trees|wood|woods|axe)\b/i,
  store: /\b(rot|rots|rotting|spoil|spoils|granary|stores?)\b/i, sickness: /\b(sick|sickness|ill|illness|fever|plague|disease|cough)\b/i, hunger: /\b(hunger|hungry|famine|starve|starving|food|eat)\b/i,
  seasons: /\b(season|seasons|winter|cold|year|summer|calendar)\b/i, death: /\b(death|die|dies|died|dead|grave|mourn)\b/i, gods: /\b(god|gods|pray|prayer|faith|spirit|spirits|temple)\b/i, rule: /\b(rule|ruler|king|queen|chief|leader|lead|govern|power|vote|tax|taxes)\b/i,
  riches: /\b(rich|riches|poor|money|coin|coins|wealth|share|fair)\b/i, war: /\b(war|fight|fighting|battle|peace|enemy|enemies|soldiers?)\b/i, strangers: /\b(stranger|strangers|foreign|foreigners|traveller|abroad|elsewhere)\b/i,
  justice: /\b(justice|punish|crime|wrong|thief|steal|stole|revenge|forgive)\b/i, kin: /\b(tradition|traditions|ancestors|old ways|custom|family|children|parents)\b/i, craft: /\b(craft|skill|trade|work)\b/i,
};
/** Words that mark each idea, so a typed claim can be matched to one the people could hold. */
const CUES: Record<string, RegExp> = {
  'soil.tired': /rest|tired|fallow|leave (it|the field|the land)|unworked/i, 'soil.thanks': /thank|grateful/i, 'soil.rain': /rain|dry/i, 'game.hunted': /too (many|much|hard)|spare|over-?hunt/i, 'game.fled': /fear|learn|fled|hide/i, 'game.spirits': /spirit|guard|withh/i,
  'forest.slow': /slow|grow|shrink|replant/i, 'forest.endless': /endless|no end|always more/i, 'store.damp': /damp|air|cover|seal|dry/i, 'store.greed': /greed|hoard/i, 'sickness.touch': /touch|near|contag|catch|pass(es)?|spread|apart/i, 'sickness.wrong': /punish|sin|wrong/i, 'sickness.air': /air|filth|dirt|water|clean/i,
  'hunger.unready': /put by|save|store up|prepare|ready/i, 'hunger.hoard': /hoard|too much|few hold/i, 'hunger.sky': /dry|rain|drought/i, 'seasons.wheel': /same|count|days|return|circle|ring/i, 'seasons.will': /sent|will of|no one can/i,
  'death.near': /near|stay|with us|remember/i, 'death.rest': /rest|sleep|nothing/i, 'death.elsewhere': /elsewhere|another|beyond|after/i, 'gods.hear': /hear|listen(s|ing)? to|answer/i, 'gods.silent': /no one|silent|not real|do not exist|no gods/i, 'gods.deeds': /deed|help|do for/i,
  'rule.strong': /strong/i, 'rule.asked': /choose|vote|ask(ed)?|elect/i, 'rule.blood': /famil|blood|born|old houses/i, 'riches.earned': /earn|theirs|yours/i, 'riches.share': /share|give/i, 'riches.luck': /luck|chance/i,
  'war.honour': /honou?r|must fight|glory/i, 'war.waste': /waste|peace|nothing|useless/i, 'strangers.same': /same|like us|trust|welcome/i, 'strangers.wary': /trouble|wary|danger|careful/i, 'justice.repay': /repa(y|id)|punish|pay for/i, 'justice.mend': /mend|forgive|heal/i, 'kin.keep': /keep|old ways are|respect/i, 'kin.test': /test|try|question|change/i,
};
const ASKS: [RegExp, IntentKind][] = [
  [/\b(rest|leave)\b.*\b(field|land|soil)\b|fallow/i, 'rest'], [/hunt (elsewhere|somewhere else)|spare the (herd|game|deer)/i, 'spare'], [/count.*\b(sick|ill)\b/i, 'tally'], [/count.*\b(days|winter|cold)\b/i, 'watch'], [/(put by|store|keep|save).*\bfood\b/i, 'store'],
  [/granary/i, 'petition'], [/\bpray\b|offering/i, 'pray'], [/make peace|forgive|reconcile/i, 'mend'], [/write (it|this|that)? ?down|\bwrite\b/i, 'write'], [/\b(leave|move away)\b/i, 'leave'], [/\bhelp\b/i, 'help'],
];
/**
 * What a typed sentence amounts to, worked out by rule. It only ever produces acts and ideas
 * the people of this world could hold; anything else comes out as words they do not follow.
 */
export function parseSay(w: World, from: number, to: number, txt: string): Say {
  const s = txt.trim(), base = { from, to, txt: s };
  const topic = (Object.keys(WORDS) as Topic[]).find((t) => WORDS[t].test(s));
  const asking = /\?\s*$/.test(s) || /^(what|why|how|who|where|when|do|does|did|is|are|can|could|should|have|tell me)\b/i.test(s);
  const c = w.cById.get(to);
  // anyone of the town may be asked about, known to the one asked or not; those they know come first
  const town = c ? [...c.rel.keys(), ...(w.sById.get(c.home)?._res ?? []).map((x) => x.id)].filter((id) => id !== to && id !== from) : [];
  const named = town.find((id) => { const o = w.cById.get(id); return !!o && new RegExp(`\\b${o.name.replace(/[^\p{L}]/gu, '')}\\b`, 'iu').test(s); });
  const given = nameIn(s);
  if (given && !named && s.length < 80 && !/\?\s*$/.test(s)) return { ...base, act: 'introduce', name: given };
  if (/^(please|will you|would you|could you|can you|i (want|need|ask) you to|go and|you (should|must))\b/i.test(s)) {
    const a = ASKS.find(([re]) => re.test(s));
    if (a) return { ...base, act: 'request', plan: a[1], who: a[1] === 'help' || a[1] === 'mend' ? named : undefined, topic };
  }
  if (/\b(hello|good (day|morning|evening)|greetings|how are you)\b/i.test(s) && s.length < 60) return { ...base, act: 'greet' };
  if (asking) {
    if (/\b(your name|who are you|what are you called|what do they call you)\b/i.test(s)) return { ...base, act: 'name' };
    if (/\bwhat (are|were) you (doing|up to|at)\b|\bwhere are you (going|off to|headed)\b|\bbusy\b/i.test(s)) return { ...base, act: 'doing' };
    if (/\b(your (family|wife|husband|children|kids|son|daughter|mother|father|parents|folk|people at home))\b|\bare you married\b|\bhave you (any )?(children|kids)\b/i.test(s)) return { ...base, act: 'family' };
    if (/\b(worr(y|ies|ied|ying)|troubl(e|es|ing)|bother(s|ing)?|concern(s|ed)?|keeps you (up|awake))\b/i.test(s)) return { ...base, act: 'worries' };
    if (/remember|happened|tell me about your (life|past)/i.test(s)) return { ...base, act: 'recall', topic, who: named };
    if (/\b(want|dream|hope|wish|afraid|fear)\b.*\b(life|most|you)\b|what do you (want|hope|fear)/i.test(s)) return { ...base, act: 'dream' };
    if (named !== undefined) return { ...base, act: 'opinion', who: named };
    return { ...base, act: 'ask', topic };
  }
  if (/^(i (too )?(have|had|lost|was|once)|when i)\b/i.test(s) && topic) return { ...base, act: 'experience', topic };
  const ideas = [...HYP.keys()].filter((k) => CUES[k]?.test(s) && (!topic || k.startsWith(topic + '.')));
  const any = topic ? ideas[0] : ideas.length === 1 ? ideas[0] : undefined;
  if (any) return { ...base, act: /\b(wrong|mistaken|disagree|no,)\b/i.test(s) ? 'debate' : /\b(show|teach|learn|because)\b/i.test(s) ? 'teach' : 'advise', idea: any, topic };
  return { ...base, act: 'advise', topic };
}
