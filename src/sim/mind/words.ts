// ─── The Living Mind: how things are put into words ──────────────────────────
// The wording used when no language model is present (and whenever one's output is
// refused). Every sentence is built from what the speaker holds in mind: who told
// them, what they saw, what they tried. Phrasings are taken in turn and coloured by
// temper, so the same words do not come back soon.

import type { World } from '../world';
import type { Citizen } from '../types';
import { HYP, TOPIC } from './topics';
import { loreOf, mindOf, nameOf, phrase, rotate } from './mind';
import { REASONS } from './reasons';
import type { Belief, Lore, Mind, MindState, Topic } from './types';

export const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const stop = (s: string) => (/[.!?]$/.test(s) ? s : s + '.');

/** Lore as one person says it to another: names become I, me, you where they should. */
export function tell(l: Lore, speaker = -99, hearer = -99): string {
  let txt = l.txt.replace(/\{(\d)('s)?\}/g, (_x, d: string, pos: string | undefined, at: number) => {
    const id = l.who[+d], nm = l.nm[+d] ?? 'someone';
    const subject = at === 0;
    if (id === speaker) return pos ? 'my' : subject ? 'I' : 'me';
    if (id === hearer) return pos ? 'your' : 'you';
    return pos ? `${nm}’s` : nm;
  });
  txt = txt.replace(/^(I|you) was\b/, (_m, p: string) => (p === 'I' ? 'I was' : 'you were'));
  return txt;
}
export const plain = (l: Lore) => tell(l);

export type Voice = 'blunt' | 'gentle' | 'learned' | 'devout' | 'plain';
export function voiceOf(c: Citizen): Voice {
  const t = c.traits;
  const o: [Voice, number][] = [['blunt', t.agg * 1.1 - t.kind * 0.4], ['gentle', t.kind * 0.9 - t.agg * 0.4], ['learned', t.int * 0.7 + c.edu * 0.15 - 0.1], ['devout', t.pie * 0.9 - 0.15], ['plain', 0.42]];
  return o.sort((a, b) => b[1] - a[1])[0][0];
}

/** The ground a person gives for a belief, true to how they came by it. */
export function ground(w: World, M: MindState, c: Citizen, b: Belief): string {
  if (b.note) return stop(capital(b.note));
  const who = b.from !== undefined ? nameOf(w, b.from) : '';
  const l = loreOf(M, b.i), why = l?.k === 'idea' ? REASONS[l.key] : undefined;
  if (why && b.how !== 'tested') {
    // an argument, something they went through themselves, or where they had it from: in turn
    const n = rotate(M, `gr.${c.id}`, 3);
    if (n === 0) return phrase(M, `why.${l!.key}`, why);
    const own = n === 1 && l!.topic !== 'kin' ? mindOf(w, c.id)?.ep.filter((e) => e.topic === l!.topic && e.k === 'event' && e.w > 0.15 && e.v < 0).sort((x, y) => y.w - x.w)[0] : undefined;
    if (own) return stop(own.txt);
    if (b.how === 'guessed') return phrase(M, `why.${l!.key}`, why);
  }
  switch (b.how) {
    case 'tested': return 'I have tried it, and it held.';
    case 'lived': case 'saw': return phrase(M, 'g.saw', ['I saw it myself.', 'I was there.', 'I have it from my own eyes.']);
    case 'told': case 'taught': return phrase(M, 'g.told', [`I had it from ${who}.`, `${who} told me, and I have turned it over since.`, `It was ${who} who said it first, to me at least.`]);
    case 'raised': { const p = b.from !== undefined ? (w.cById.get(b.from) ?? w.archive.get(b.from)) : undefined; const kin = p ? (p.sex ? 'father' : 'mother') : 'family'; return phrase(M, 'g.raised', [`My ${kin} always said so.`, `I had it from my ${kin}, before I could walk the fields.`]); }
    case 'read': return `It is written. ${who ? `${who} set it down.` : 'I read it.'}`;
    default: return phrase(M, 'g.guess', ['I have no proof. It is only what I have come to think.', 'I cannot show you. It is how it seems to me.', 'It came to me while I worked. I may be wrong.']);
  }
}

/** A conviction stated in the speaker's voice. */
export function claim(M: MindState, c: Citizen, l: Lore, sure: number): string {
  const x = l.txt;
  const v = voiceOf(c);
  const lists: Record<Voice, string[]> = {
    blunt: [`It is simple. ${capital(x)}`, `${capital(x)}. Anyone can see it`, `I will tell you what it is: ${x}`],
    gentle: [`I have come to feel that ${x}`, `Perhaps it is this: ${x}`, `I think ${x}`],
    learned: [`I have thought about it, and I believe ${x}`, `Consider this: ${x}`, `The best answer I have is that ${x}`],
    devout: [`I believe ${x}`, `I was shown, in my way, that ${x}`, `In my heart I know it: ${x}`],
    plain: [`I reckon ${x}`, `The way I see it, ${x}`, `If you ask me, ${x}`],
  };
  const s = phrase(M, `claim.${v}`, lists[v]);
  return stop(sure < 0.7 ? s.replace(/^It is simple\. |\. Anyone can see it$/g, '') : s);
}

export function askLine(M: MindState, c: Citizen, o: Citizen, topic: Topic, q: string, reason: string): string {
  const v = voiceOf(c);
  const lead: Record<Voice, string[]> = {
    blunt: [`${o.name}. A question.`, `Tell me something, ${o.name}.`, `${o.name}, you will have a view on this.`],
    gentle: [`${o.name}, may I ask you something?`, `I have been wanting to ask you, ${o.name}.`, `Have you a moment, ${o.name}?`],
    learned: [`${o.name}, something has been puzzling me.`, `I cannot work this out alone, ${o.name}.`, `${o.name}, help me think about ${TOPIC[topic].noun}.`],
    devout: [`${o.name}, something weighs on me.`, `I have prayed over this, ${o.name}, and I still do not know.`, `${o.name}, I would hear what you think.`],
    plain: [`${o.name}, you might know this.`, `I keep coming back to something, ${o.name}.`, `Do you ever wonder about ${TOPIC[topic].noun}, ${o.name}?`],
  };
  return `${phrase(M, `ask.${v}`, lead[v])}${reason ? ` ${stop(capital(reason))}` : ''} ${q}`;
}

export function doubtLine(M: MindState, c: Citizen, o: Citizen, own?: Lore): string {
  const v = voiceOf(c);
  const l: Record<Voice, string[]> = {
    blunt: ['No. I do not believe that.', `You are wrong, ${o.name}.`, 'That is talk, and nothing under it.'],
    gentle: ['I am not sure I can agree.', `I hear you, ${o.name}, but it does not sit right with me.`, 'Maybe. I would not say so myself.'],
    learned: ['How would you show that to someone who doubted it?', 'It could be so. It could as easily be otherwise.', 'One case does not make it certain.'],
    devout: ['That leaves out too much, I think.', 'I was not raised to believe that.', 'I would be careful saying so aloud.'],
    plain: ['I do not know about that.', 'Hm. I have never seen it that way.', 'You may be right, but I doubt it.'],
  };
  return phrase(M, `doubt.${v}`, l[v]) + (own ? ` ${phrase(M, 'own', ['To my mind', 'I would sooner say', 'I hold that'])} ${own.txt}.` : '');
}
export function agreeLine(M: MindState, c: Citizen, l: Lore): string {
  const v = voiceOf(c);
  const s = HYP.get(l.key)?.h.short ?? 'it';
  const x: Record<Voice, string[]> = {
    blunt: ['Yes. That is the sense of it.', 'Good. That I can use.', `Then ${s}. I should have seen it.`],
    gentle: ['That makes sense to me, now you say it.', 'Yes. I think you have put words to something I felt.', 'Thank you. I had not seen it so.'],
    learned: [`So ${s}. It would explain a good deal.`, 'That fits with what I have seen.', 'I had part of that. You have given me the rest.'],
    devout: ['I feel the truth of that.', 'Yes. It sounds like a true thing.', 'I will hold on to that.'],
    plain: ['You know, I think you are right.', `So ${s}. Well.`, 'That would be it, then.'],
  };
  return phrase(M, `agree.${v}`, x[v]);
}
export function unknownLine(M: MindState, c: Citizen, topic: Topic): string {
  const v = voiceOf(c);
  const l: Record<Voice, string[]> = {
    blunt: ['I have no idea.', 'Do I look like someone who would know?', 'Never thought about it.'],
    gentle: ['I wish I could tell you.', 'I do not know. I am sorry.', 'I have wondered that too, and got nowhere.'],
    learned: ['I do not know, and I will not pretend to.', `No one has ever explained ${TOPIC[topic].noun} to me either.`, 'That is a better question than I have an answer for.'],
    devout: ['Some things are not given to us to know.', 'I do not know. Perhaps we are not meant to.', 'I have asked the same, on my knees.'],
    plain: ['Could not tell you.', 'I never found out.', 'I have not the first notion.'],
  };
  return phrase(M, `dunno.${v}`, l[v]);
}

export function newsLead(M: MindState, o: Citizen, v: number, fresh: boolean): string {
  if (v < -0.5) return phrase(M, 'n.bad', [`${o.name}, have you heard?`, `It is bad news, ${o.name}.`, `Sit down a moment, ${o.name}.`]);
  if (v < 0) return phrase(M, 'n.ill', [`You will not like this, ${o.name}.`, `Have you heard, ${o.name}?`, `Keep this between us, ${o.name}.`]);
  if (v > 0.3) return phrase(M, 'n.good', [`Good news, ${o.name}.`, `You will be glad of this, ${o.name}.`, `${o.name}! Have you heard?`]);
  return fresh ? phrase(M, 'n.new', [`Did you hear, ${o.name}?`, `Something to tell you, ${o.name}.`]) : phrase(M, 'n.old', [`I never told you this, ${o.name}.`, `I was thinking of something, ${o.name}.`]);
}

export function beliefText(M: MindState, b: Belief): string { const l = loreOf(M, b.i); return l ? plain(l) : ''; }
export function feelingOf(m: Mind) { return m.emo; }
