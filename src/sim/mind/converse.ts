// ─── The Living Mind: conversations ──────────────────────────────────────────
// Two people who are near each other talk because one of them has something on
// their mind: a question, news, a conviction, a fear, a promise to keep. Afterwards
// both are changed: in what they know and believe, how they feel, how far they
// trust, and what they mean to do next.

import { talkers } from './types';
import { ownOf } from './own';
import { sway } from './life';
import { bentOf, talkBents } from './awaken';
import { clamp } from '../../core/util';
import type { World } from '../world';
import { DAYS_PER_YEAR, type Citizen } from '../types';
import { adjustRel } from '../citizens';
import { bond } from './bonds';
import { AMBITION_TEXT, PROF_SKILL, type AmbitionKind } from '../persona';
import { buildBlocked } from '../economy';
import { HYP, TOPIC, leaning } from './topics';
import { answer, conceive, dice, feel, fullName, hold, holds, know, loreOf, nameOf, pass, phrase, rotate, settle, social, standsOut, trustMove, wonder } from './mind';
import { beginGranary, finish, isPlayer } from './intent';
import { near, nearestKnown, react } from './perceive';
import { askLine, capital, ground, newsLead, stop, tell, unknownLine } from './words';
import { Talk, actOn, asTold, blamed, concerns, exchange, kinWord, knowsOf, persuade, root, saidTo, type Concern, type Side } from './talk';
import type { Conversation, MindState } from './types';

const REACH = 2.1; // tiles: within earshot in the lanes of a town
const he = (c: Citizen) => (c.sex ? 'he' : 'she');
const him = (c: Citizen) => (c.sex ? 'him' : 'her');
const his = (c: Citizen) => (c.sex ? 'his' : 'her');
const He = (c: Citizen) => capital(he(c));

const TRY: Partial<Record<string, string>> = {
  rest: 'Leave a field be for a season, and see.',
  spare: 'Hunt somewhere else for a season, and see what comes back.',
  tally: 'Count them: who falls ill, and after how many.',
  watch: 'Count the days from one first cold night to the next.',
};
const LESSONS: Record<string, string[]> = {
  farmer: ['Do not sow by the count of days alone. Feel the ground with your hand first.', 'Leave the weakest rows standing until the end. They tell you what the soil wants.'],
  fisher: ['Watch where the birds sit down. The fish are under them.', 'You pull too early. Wait until the line goes heavy, then wait again.'],
  hunter: ['Keep the wind on your face. If you can smell them, they cannot smell you.', 'Never follow the first track. Follow the one it joins.'],
  woodcutter: ['Look up before you look at the trunk. The crown tells you where it will fall.', 'Let the axe do the work. You are fighting it.'],
  miner: ['Tap and listen. Good stone rings and bad stone thuds.', 'Never turn your back on a wall you have just cut.'],
  craftsman: ['Cut it a little too large. You can always take more away.', 'When it goes wrong, stop. Most things are ruined in the mending.'],
  merchant: ['Ask what they need before you say what you carry.', 'A price given quickly is a price too low.'],
  scholar: ['Settle what you expect before you go and look, or you will fool yourself.', 'Say it so a child could follow, or you do not know it yet.'],
  soldier: ['Watch the shoulders and not the hands.', 'Whoever is angry first has lost.'],
  priest: ['Listen longer than you speak. They came to be heard.', 'Never promise what is not yours to give.'],
};

type Scene = (T: Talk, x: Concern) => void;

// ─── a question ──────────────────────────────────────────────────────────────
const question: Scene = (T, x) => {
  const { w, M, a, b } = T, A = a.c, B = b.c, q = x.q!;
  q.asked.push(B.id); if (q.asked.length > 12) q.asked.shift();
  M.n.asked++;
  T.say(a, 'ask', askLine(M, A, B, q.topic, q.txt, q.why));
  // asked, a person may find they have a view after all
  if (!answer(M, b.m, q.topic, 0.42) && dice(M, (r) => r.chance(0.2 + B.traits.int * 0.35 + (TOPIC[q.topic].expert.includes(B.prof) ? 0.3 : 0)))) {
    const h = dice(M, (r) => r.weighted(TOPIC[q.topic].hyps, (z) => Math.max(0.04, 0.35 + leaning(B, b.m, z))))!;
    conceive(w, M, b.m, `${q.topic}.${h.id}`, clamp(0.5 + leaning(B, b.m, h) * 0.5, 0.42, 0.68));
  }
  const ans = answer(M, b.m, q.topic, 0.42);
  if (ans) {
    const r = exchange(T, b, a, ans.l, ans.b, '', true);
    if (r === 'adopted' || r === 'agreed') {
      const h = HYP.get(ans.l.key)!.h;
      if (h.trial && ans.b.how !== 'tested') T.say(b, 'suggest', `If you want to be sure, there is a way. ${TRY[h.trial]}`);
      actOn(T, a, ans.l);
      const made = T.out.find((z) => z.who === A.id && z.k === 'intent');
      const plan = made && a.m.plans.find((p) => p.id === made.ref);
      if (plan) T.say(a, 'resolve', phrase(M, 'resolve', [`Then I will ${plan.txt}. And I will tell you what comes of it.`, `I will do it. I will ${plan.txt}.`, `Good. I mean to ${plan.txt}, and then we shall both know.`]));
    }
    T.sum = [`I asked ${B.name}: ${q.txt} ${He(B)} said that ${ans.l.txt}`, `${A.name} asked me: ${q.txt} I said that ${ans.l.txt}`];
  } else {
    const ref = nearestKnown(w, M, B, q.topic, [A.id, ...q.asked]);
    T.say(b, 'unknown', `${unknownLine(M, B, q.topic)} ${ref ? phrase(M, 'refer', [`Ask ${ref.name}. ${He(ref)} might.`, `${ref.name} would be the one to ask.`, `Have you tried ${ref.name}?`]) : ''}`);
    if (dice(M, (r) => r.chance(B.traits.cur * 0.8))) {
      const nq = wonder(w, M, b.m, q.topic, `${A.name} asked me, and I had no answer`);
      if (nq) { T.note(b, 'question', `${B.name} began to wonder about it too`, nq.id); T.say(b, 'wonder', phrase(M, 'wonder', ['Now you have set me wondering.', 'It will bother me too, now.'])); }
    }
    if (ref && q.asked.length < 4) T.plan(a, { k: 'seek', who: ref.id, topic: q.topic, why: `${B.name} said ${ref.name} might know` });
    T.sum = [`I asked ${B.name}: ${q.txt} ${He(B)} did not know`, `${A.name} asked me: ${q.txt} I had no answer`];
  }
  T.sig += 0.2; T.warm(2);
  if (x.p) finish(w, M, a.m, x.p, 'done', `I asked ${B.name}, as I meant to`, 0.1);
};

// ─── news, gossip and old tales ──────────────────────────────────────────────
const news: Scene = (T, x) => {
  const { w, M, a, b } = T, A = a.c, B = b.c, bl = x.b!, old = x.kind === 'tale';
  const l = asTold(w, M, a, x.l!, bl, old);
  const known = knowsOf(M, b.m, l);
  bl.told.push(B.id); if (bl.told.length > 14) bl.told.shift();
  saidTo(w, a.m, B.id, `ev:${root(M, l).id}`);
  T.sum = [`I told ${B.name} that ${tell(l, A.id, -9)}`, `${A.name} told me that ${tell(l, B.id, -9)}`];
  const sn = bl.how === 'told' && bl.from !== undefined && bl.from !== B.id ? nameOf(w, bl.from) : '';
  const years = Math.round((w.tick - l.t) / DAYS_PER_YEAR);
  const lead = old ? phrase(M, 'tale', [`You will not remember this, ${B.name}. It was ${years} years ago.`, 'Let me tell you something from before your time.', `My knees remember it, if no one else does. ${years} years back.`]) : newsLead(M, B, l.v, w.tick - l.t < 20);
  T.say(a, 'tell', `${lead} ${stop(capital(tell(l, A.id, B.id)))} ${sn ? phrase(M, 'src', [`I had it from ${sn}.`, `So ${sn} says.`, `${sn} told me.`]) : ''}`);
  const truth = known && loreOf(M, known.i);
  if (known && truth && truth.id !== l.id && l.twist && (known.how === 'saw' || known.how === 'lived')) {
    // the listener was there
    T.say(b, 'correct', `${phrase(M, 'correct', ['That is not how it was. I was there.', 'No. I saw it, and it was not like that.'])} ${stop(capital(tell(truth, B.id, A.id)))}`);
    hold(w, a.m, truth, 0.8, 'told', B.id);
    const wrong = know(a.m, l.id); if (wrong) wrong.c *= 0.3;
    trustMove(w, b.m, A.id, -0.06); feel(a.m, 'shame', 0.2);
    bond(w, M, b.m, B, A.id, 'caught-out', `${A.name} told it wrong, and I was there`, T.id);
    T.note(a, 'belief', `${A.name} was set right by ${B.name}, who had been there`, l.id);
    T.sig += 0.2; M.n.changed++;
    return;
  }
  if (known) { T.say(b, 'known', phrase(M, 'known', ['I had heard.', 'So I heard. It is a small town.', 'I know. I keep thinking of it.'])); T.warm(1); return; }
  const c1 = clamp(bl.c * (0.3 + social(w, b.m, A.id).trust * 0.75) - (l.twist ? B.traits.int * 0.12 : 0), 0.1, 0.95);
  hold(w, b.m, l, c1, 'told', A.id);
  pass(w, M, l, A.id, B.id, 'told', T.id);
  T.note(b, 'news', `${B.name} learned that ${tell(l)}`, l.id);
  const subject = l.who.find((id) => id !== A.id && id !== B.id);
  const close = subject !== undefined && ((B.rel.get(subject) ?? 0) > 40 || B.spouse === subject || B.parents.includes(subject) || B.children.includes(subject));
  const bad = blamed(l);
  react(b.m, B, l.topic, l.v * c1 * (close ? 1 : 0.45));
  if (c1 < 0.45) T.say(b, 'doubt', phrase(M, 'disb', ['I would want to hear that from someone who was there.', 'People say all kinds of things.', 'Who told you that? I do not believe half of it.']));
  else if (bad !== undefined && bad !== B.id && bad !== A.id) {
    const bn = nameOf(w, bad);
    if ((B.rel.get(bad) ?? 0) > 40 || kinWord(B, w.cById.get(bad) ?? B)) {
      T.say(b, 'defend', phrase(M, 'defend', [`Not ${bn}. I know ${bn}.`, `You should be careful what you say of ${bn} to me.`]));
      adjustRel(B, A.id, -8); trustMove(w, b.m, A.id, -0.05); feel(b.m, 'anger', 0.15);
      bond(w, M, b.m, B, A.id, 'colder', `${A.name} spoke ill of ${bn} to me`, T.id);
      T.note(b, 'rel', `${B.name} took ${bn}’s part`);
    } else {
      T.say(b, 'shock', phrase(M, 'shock', [`${bn}? And I have shared bread with ${bn}.`, `Then I know what ${bn} is, now.`, `I will remember that when ${bn} next wants something.`]));
      adjustRel(B, bad, -Math.round(10 + 14 * c1 * Math.abs(l.v))); trustMove(w, b.m, bad, -0.1 * c1);
      if (c1 > 0.5) bond(w, M, b.m, B, bad, 'colder', `I heard what ${bn} did: ${tell(l)}`, T.id);
      T.note(b, 'rel', `${B.name} thinks worse of ${bn}`, bad); T.sig += 0.2;
    }
  } else if (l.v < -0.3) {
    const sj = subject !== undefined ? nameOf(w, subject) : '';
    T.say(b, 'grieve', l.topic === 'death' && sj ? (close ? phrase(M, 'grieve.c', [`No. Not ${sj}.`, `${sj}… when?`]) : phrase(M, 'grieve', [`Poor ${sj}. And the family?`, 'So soon. It does not seem right.', 'We should go to the house. No one should sit alone with that.'])) : phrase(M, 'dread', ['What will we do?', 'And we are the ones who will pay for it.', 'I had a feeling something was coming.', 'It is always us.']));
  } else if (l.v > 0.2) T.say(b, 'glad', phrase(M, 'glad', ['Well, that is something.', 'I am glad. We could use some gladness.', 'About time.']));
  else T.say(b, 'heed', phrase(M, 'heed', ['Is that so.', 'And what do people make of it?', 'I wonder what comes of that.']));
  if (Math.abs(l.v) * l.imp > 1.4 && c1 > 0.5 && dice(M, (r) => r.chance(0.1 + B.traits.cur * 0.4))) {
    const q = wonder(w, M, b.m, l.topic, `${A.name} told me that ${tell(l, B.id, -9)}`);
    if (q) { T.note(b, 'question', `${B.name} began to wonder: ${q.txt}`, q.id); T.say(b, 'wonder', q.txt); T.sig += 0.15; }
  }
  if (l.topic === 'hunger' && l.v < 0 && B.fear === 'hunger') T.plan(b, { k: 'store', topic: 'hunger', lore: l.id, why: `${A.name} says times are getting hard` });
  if (old) T.sig += 0.15;
  T.warm(2);
};

// ─── convictions and quarrels ────────────────────────────────────────────────
const idea: Scene = (T, x) => {
  const { w, M, a, b } = T, A = a.c, B = b.c, noun = TOPIC[x.topic].noun;
  const prev = a.m.soc[String(B.id)]?.conv;
  const before = prev !== undefined && M.convs.some((v) => v.id === prev && v.topic === x.topic && w.tick - v.t < DAYS_PER_YEAR * 2);
  const lead = x.kind === 'dispute' || before
    ? phrase(M, 'again', [`I have been thinking about what we said, ${B.name}.`, `You and I left something unfinished, ${B.name}.`, `I still think about ${noun}, ${B.name}, and what you said of it.`])
    : phrase(M, 'idea', [`${B.name}, I have been turning something over.`, `Tell me if this is foolish, ${B.name}.`, `Do you know what I think about ${noun}?`]);
  const r = exchange(T, a, b, x.l!, x.b!, lead);
  if (x.kind === 'dispute') saidTo(w, a.m, B.id, `again:${x.l!.key}`);
  const said = x.l!.txt;
  T.sum = r === 'opposed' ? [`I told ${B.name} that ${said}. We could not agree`, `${A.name} said that ${said}. I could not agree`]
    : r === 'doubted' ? [`I told ${B.name} that ${said}. ${He(B)} doubted it`, `${A.name} said that ${said}. I doubted it`]
    : T.lines.some((y) => y.act === 'yield') ? [`I told ${B.name} that ${said}, and ${he(B)} had the better of it`, `${A.name} said that ${said}. I showed ${him(A)} another way to see it`]
    : [`I told ${B.name} that ${said}. ${He(B)} agreed`, `${A.name} said that ${said}. I think ${he(A)} is right`];
  // an idea that does not convince can still leave a question behind
  if (r === 'doubted' && dice(M, (z) => z.chance(B.traits.cur * 0.45))) { const q = wonder(w, M, b.m, x.topic, `${A.name} says that ${said}, and I am not convinced`); if (q) { T.note(b, 'question', `${B.name} began to wonder: ${q.txt}`, q.id); T.say(b, 'wonder', q.txt); T.sig += 0.1; } }
  if (r === 'adopted' || r === 'agreed') { if (!T.lines.some((y) => y.act === 'yield')) actOn(T, b, x.l!); return; }
  if (r !== 'opposed') return;
  T.kind = 'dispute';
  const heat = (A.traits.agg + B.traits.agg) / 2 + ((a.m.emo.anger + b.m.emo.anger) / 2) * 0.5 - (A.traits.kind + B.traits.kind) * 0.2;
  const h = HYP.get(x.l!.key)!.h, o = answer(M, b.m, x.topic, 0.4);
  const trial = h.trial ?? (o && HYP.get(o.l.key)!.h.trial);
  if (heat > 0.3 && dice(M, (z) => z.chance(heat))) {
    T.say(a, 'heat', phrase(M, 'heat', ['You would say that. You have never looked past your own door.', `There is no talking to you, ${B.name}.`, 'Believe it, then, and see where it gets you.']));
    T.say(b, 'heat', phrase(M, 'heat2', ['And you have never once been wrong, to hear you tell it.', 'I will not stand here and be told what I know.', 'Then we have nothing more to say.']));
    feel(a.m, 'anger', 0.3); feel(b.m, 'anger', 0.35);
    T.note(a, 'feeling', 'It ended in raised voices'); T.warm(-12); T.sig += 0.25;
  } else if (trial && dice(M, (z) => z.chance(0.6))) {
    T.say(a, 'propose', phrase(M, 'propose', [`Then let us not argue. Let us find out. ${TRY[trial]}`, `We could go on like this all day. ${TRY[trial]}`]));
    T.say(b, 'accept', phrase(M, 'accept', ['Fair enough. I would like to know.', 'Do that, and I will believe what it shows.']));
    const key = h.trial ? x.l!.key : o!.l.key, ll = M.lore.find((z) => z.key === key)!;
    if (!T.plan(a, { k: trial, topic: x.topic, lore: ll.id, why: `${B.name} and I could not agree` })) T.plan(b, { k: trial, topic: x.topic, lore: ll.id, why: `${A.name} and I could not agree` });
    T.warm(2); T.sig += 0.15;
  } else {
    T.say(a, 'part', phrase(M, 'part', ['We will not settle it today.', 'Well. You have given me something to think about.', 'Perhaps we are each looking at one side of it.']));
    T.note(b, 'belief', `Neither moved: ${A.name} holds that ${h.short}${o ? `, ${B.name} that ${HYP.get(o.l.key)!.h.short}` : ''}`);
    T.warm(B.traits.kind + A.traits.kind > 1 ? 1 : -3); T.sig += 0.1;
  }
};

// ─── a promise kept ──────────────────────────────────────────────────────────
const report: Scene = (T, x) => {
  const { w, M, a, b } = T, A = a.c, B = b.c, l = x.l, bl = x.b, noun = TOPIC[x.topic].noun;
  const trial = [...a.m.ep].reverse().find((e) => e.k === 'trial' && e.topic === x.topic);
  T.say(a, 'report', `${phrase(M, 'rep', [`${B.name}, I said I would tell you. I have done it.`, `You remember what we talked about, ${B.name}? ${capital(noun)}.`, `I have an answer for you, ${B.name}.`])} ${trial ? stop(trial.txt) : bl ? ground(w, M, A, bl) : ''}`);
  if (l && bl) {
    const short = HYP.get(l.key)!.h.short;
    const had = holds(M, b.m, l.key);
    const c0 = had?.c ?? 0.3;
    if (bl.c >= 0.5) {
      persuade(w, M, A.id, b, l, bl.how, bl.c, T.id);
      if (holds(M, b.m, l.key)!.c >= 0.5) {
        T.say(b, 'agree', phrase(M, 'rep.y', ['You really did it. Then there is no more to argue.', 'So it is true. I must tell the others.', 'I would not have believed it without your doing it.']));
        T.note(b, 'belief', `${B.name} is ${c0 >= 0.5 ? 'surer' : 'convinced'} that ${short}`, l.id);
        settle(w, b.m, l.topic, l.id); actOn(T, b, l);
      } else { T.say(b, 'doubt', phrase(M, 'rep.n', ['Once is not always.', 'It may have come out so by chance.'])); T.note(b, 'belief', `${B.name} heard the result and still doubts it`, l.id); }
    } else {
      if (had) { if (had.c >= 0.5) M.n.changed++; had.c *= 0.5; }
      T.say(b, 'accept', phrase(M, 'rep.f', ['Then I was wrong. Better to know.', 'Hm. I was so sure of it.']));
      T.note(b, 'belief', `${B.name} no longer thinks that ${short}`, l.id);
    }
    if (!bl.told.includes(B.id)) bl.told.push(B.id);
  }
  finish(w, M, a.m, x.p!, 'done', `I told ${B.name} what I had found, as I promised`, 0.3);
  T.warm(7); T.sig += 0.5;
  T.sum = [`I went back to ${B.name} with what I had found about ${noun}`, `${A.name} came back, as promised, and told me what ${he(A)} had found about ${noun}`];
};

// ─── what weighs on a person, and what they hope for ─────────────────────────
const worry: Scene = (T, x) => {
  const { w, M, a, b } = T, A = a.c, B = b.c, e = standsOut(A, a.m).e;
  const fresh = (z: { w: number; t: number }) => z.w * Math.pow(0.5, (w.tick - z.t) / 60);
  const cause = a.m.ep.filter((z) => z.v < -0.2 && z.k === 'event').sort((p, r) => fresh(r) - fresh(p))[0];
  T.topic = cause?.topic ?? x.topic;
  saidTo(w, a.m, B.id, `worry:${Math.floor(w.tick / 90)}`);
  const lead = e === 'fear' ? ['I do not sleep well lately.', `Can I say something, ${B.name}? I am afraid.`] : e === 'anger' ? ['I am so angry I could spit.', `Do not tell me to be calm, ${B.name}.`] : ['Some days I cannot see the point of getting up.', `I have no one else to say this to, ${B.name}.`];
  T.say(a, 'confide', `${phrase(M, `worry.${e}`, lead)} ${cause ? stop(cause.txt) : ''}`);
  const like = b.m.ep.filter((z) => z.topic === T.topic && z.k === 'event' && z.v <= -0.5 && (z.lore === undefined || z.lore !== cause?.lore) && z.txt !== cause?.txt).sort((p, r) => r.w - p.w)[0];
  if (B.traits.kind * 0.7 + social(w, b.m, A.id).trust * 0.6 > 0.55) {
    T.say(b, 'comfort', like ? `${phrase(M, 'same', ['I know something of that.', 'You are not the only one.'])} ${stop(like.txt)} ${phrase(M, 'same2', ['It does not go away, but it gets lighter.', 'I am still here. So will you be.'])}` : phrase(M, 'comfort', [`Come and sit with us tonight, ${A.name}.`, 'You do not have to carry it by yourself.', 'I do not know what to say, but I am glad you told me.']));
    a.m.emo[e] *= 0.6; feel(a.m, 'joy', 0.08);
    T.note(a, 'feeling', `${A.name} felt less alone`); T.warm(8); T.sig += 0.25;
    if (A.wealth < B.wealth * 0.3 && (A.hunger > 0.2 || A.wealth < 5)) T.plan(b, { k: 'help', who: A.id, topic: 'riches', why: `${A.name} told me how things were` });
  } else {
    T.say(b, 'dismiss', phrase(M, 'dismiss', ['We all have troubles.', 'What do you want me to do about it?', 'It will pass, or it will not.']));
    feel(a.m, 'shame', 0.15); T.note(a, 'feeling', `${A.name} wished ${he(A)} had said nothing`); T.warm(-5); T.sig += 0.15;
  }
  if (T.topic === 'hunger') T.plan(a, { k: 'store', topic: 'hunger', why: 'I do not want to be caught like that again' });
  T.sum = [`I told ${B.name} what was weighing on me`, `${A.name} told me what was weighing on ${him(A)}`];
};

const dream: Scene = (T) => {
  const { w, M, a, b } = T, A = a.c, B = b.c, k = A.ambition!.k as AmbitionKind, want = AMBITION_TEXT[k];
  saidTo(w, a.m, B.id, 'dream');
  T.say(a, 'confide', `${phrase(M, 'dream', [`I will tell you something I do not tell people, ${B.name}.`, `Do you know what I want, ${B.name}?`, 'You will laugh.'])} I want ${want}.`);
  const own = B.ambition && !B.ambition.done ? (B.ambition.k as AmbitionKind) : undefined;
  if (own === k) {
    T.say(b, 'share', phrase(M, 'dream.s', ['So do I. I never said it aloud until now.', 'You too? I thought it was only me.']));
    T.warm(12); T.note(b, 'rel', `They found they want the same thing: ${want}`); T.sig += 0.25;
  } else if (B.traits.kind > 0.4) {
    T.say(b, 'encourage', `${phrase(M, 'dream.y', ['Then you should not wait for someone to hand it to you.', 'I believe you could.', 'That is not a foolish thing to want.'])} ${own ? `${phrase(M, 'dream.o', ['For myself, I want', 'Me, I want'])} ${AMBITION_TEXT[own]}.` : ''}`);
    if (own) saidTo(w, b.m, A.id, 'dream');
    feel(a.m, 'joy', 0.15); T.warm(7);
  } else { T.say(b, 'dismiss', phrase(M, 'dream.n', ['People like us do not get to want that.', 'Wanting is easy.'])); feel(a.m, 'shame', 0.1); T.warm(-4); }
  const sk = PROF_SKILL[A.prof];
  if ((k === 'mastery' || k === 'knowledge') && sk && B.skills[sk] > A.skills[sk] + 8) T.plan(a, { k: 'learn', who: B.id, topic: 'craft', why: 'to be better at what I do' });
  T.sum = [`I told ${B.name} that I want ${want}`, `${A.name} told me what ${he(A)} wants most: ${want}`];
};

const teaching: Scene = (T) => {
  const { w, M, a, b } = T, A = a.c, B = b.c, sk = PROF_SKILL[A.prof]!, trade = A.prof === 'craftsman' ? 'artisan' : A.prof;
  saidTo(w, a.m, B.id, 'teach');
  T.say(a, 'teach', `${phrase(M, 'teach', [`Here, ${B.name}. Let me show you something.`, `You work hard, ${B.name}, but you are making it harder.`, 'No one told me this until I had done it wrong for years.'])} ${phrase(M, `les.${A.prof}`, LESSONS[A.prof] ?? LESSONS.craftsman)}`);
  if (B.traits.agg - B.traits.cur > 0.3) {
    T.say(b, 'refuse', phrase(M, 'teach.n', ['I know how to do my own work.', 'I have managed this long.'])); T.warm(-3);
    T.sum = [`I tried to show ${B.name} something of my trade, and ${he(B)} would not have it`, `${A.name} tried to tell me how to do my work`];
    return;
  }
  T.say(b, 'thank', phrase(M, 'teach.y', ['Show me again. Slowly.', 'So that is what I have been doing wrong.', 'I wish someone had said that years ago.']));
  B.skills[sk] = Math.min(100, B.skills[sk] + 0.8 * (0.6 + B.traits.int)); M.n.learned++;
  T.note(b, 'skill', `${B.name} learned something of the ${trade}’s trade`);
  if (dice(M, (r) => r.chance(0.35 + B.traits.cur * 0.4))) T.plan(b, { k: 'learn', who: A.id, topic: 'craft', why: `${A.name} knows it better than most` });
  T.warm(6); T.sig += 0.2;
  T.sum = [`I showed ${B.name} something of my trade`, `${A.name} showed me something of ${his(A)} trade`];
};

// ─── asking for something ────────────────────────────────────────────────────
function petition(T: Talk, x: Concern) {
  const { w, M, a, b } = T, A = a.c, B = b.c, p = x.p!, s = w.sById.get(A.home)!;
  const bl = holds(M, a.m, 'store.damp') ?? holds(M, a.m, 'hunger.unready') ?? holds(M, a.m, 'hunger.sky');
  T.say(a, 'request', `${phrase(M, 'pet', [`${B.name}, you lead here. Hear me on this.`, `I have come to ask something for all of us, ${B.name}.`])} We need a proper granary. ${bl ? `${stop(capital(loreOf(M, bl.i)!.txt))} ${ground(w, M, A, bl)}` : ''}`);
  T.sum = [`I asked ${B.name} to have a granary built`, `${A.name} asked me to have a granary built`];
  const no = s.building ? 'the builders are already at work on something else' : buildBlocked(w, s, w.fById.get(s.faction)!, 'granary') ? 'the town cannot manage it yet' : undefined;
  const will = B.traits.kind * 0.35 + B.traits.int * 0.35 + social(w, b.m, A.id).trust * 0.5 + (s.famine > 0.1 ? 0.4 : 0) + (bl && bl.how === 'tested' ? 0.2 : 0) - 0.55;
  if (!no && dice(M, (r) => r.chance(clamp(0.35 + will, 0.05, 0.95))) && beginGranary(w, s.id)) {
    T.say(b, 'grant', phrase(M, 'grant', ['You are right, and I should have seen it. We will build one.', 'Then it will be done. I will speak to the builders today.']));
    T.note(b, 'trade', `${B.name} ordered a granary for ${s.name}`);
    finish(w, M, a.m, p, 'done', `I asked ${B.name} for a granary, and ${he(B)} gave the word`, 0.7);
    w.log('settlement', 3, `${s.name} began a granary after ${fullName(w, A.id)} persuaded ${fullName(w, B.id)} that the town needed one.`, { cit: A.id, set: s.id, fac: s.faction }).mind = true;
    A.renown += 5; T.warm(6); T.sig += 0.6;
    return;
  }
  T.say(b, 'refuse', no ? `I do not say no, ${A.name}. But ${no}.` : phrase(M, 'deny', ['There are other things the town needs first.', 'And who will pay for it? You?', 'We have managed without one so far.']));
  finish(w, M, a.m, p, 'failed', `I asked ${B.name} for a granary, and was refused`, -0.3); feel(a.m, 'anger', 0.15);
  if (!no && dice(M, (r) => r.chance(0.5))) { const q = wonder(w, M, a.m, 'rule', `${B.name} would not hear me about the granary`); if (q) T.note(a, 'question', `${A.name} began to wonder: ${q.txt}`, q.id); }
  T.warm(-3); T.sig += 0.3;
}

const deal: Scene = (T, x) => {
  const { w, M, a, b } = T, A = a.c, B = b.c, p = x.p!;
  if (p.k === 'petition') { petition(T, x); return; }
  saidTo(w, a.m, B.id, `yield:${p.id}`);
  const rest = p.k === 'rest';
  T.say(a, 'request', `${B.name}, I have a thing to ask. I am leaving that ${rest ? 'field' : 'ground'} alone until the season turns, to see whether it recovers. It tells me nothing while you are working it.`);
  const will = (B.rel.get(A.id) ?? 0) / 100 + B.traits.kind * 0.5 + B.traits.cur * 0.4 + social(w, b.m, A.id).trust * 0.4 - 0.55;
  let ok = will > 0.1, paid = 0;
  if (!ok && will > -0.35 && A.wealth > 14) {
    paid = Math.round(clamp(4 + (0.1 - will) * 20, 4, 12));
    T.say(b, 'bargain', `It is good ${rest ? 'land' : 'hunting'}, ${A.name}. Make it worth my while. ${paid} coins.`);
    ok = A.wealth > paid * 2;
    if (!ok) T.say(a, 'weigh', 'That is more than I can spare.');
  }
  const y = ok ? T.plan(b, { k: 'yield', who: A.id, tile: p.tile, topic: x.topic, why: `${A.name} asked me to` }) : undefined;
  if (y) {
    if (paid) { T.say(a, 'pay', 'Done. And I will tell you what I find.'); A.wealth -= paid; B.wealth += paid; T.note(a, 'trade', `${A.name} paid ${B.name} ${paid} coins to leave the land be`); }
    else T.say(b, 'accept', phrase(M, 'yield.y', ['I can work elsewhere for a season. I would like to know myself.', 'All right. But you tell me what comes of it.']));
    T.warm(5); T.sig += 0.5;
  } else { T.say(b, 'refuse', phrase(M, 'yield.n', ['I have mouths to feed. I cannot leave good land standing idle for a notion.', 'No. That is where I work.'])); T.warm(-4); T.sig += 0.2; }
  T.sum = [`I asked ${B.name} to keep off the land I am resting. ${He(B)} ${y ? 'agreed' : 'would not'}`, `${A.name} asked me to keep off some land for a season. I ${y ? 'agreed' : 'refused'}`];
};

// ─── making peace, and passing the time ──────────────────────────────────────
const mending: Scene = (T, x) => {
  const { w, M, a, b } = T, A = a.c, B = b.c;
  const bad = a.m.ep.some((e) => e.who.includes(B.id) && e.v < -0.1);
  T.say(a, 'regret', `${phrase(M, 'mend', [`${B.name}. Wait. I do not want to go on like this.`, `We used to nod to each other at least, ${B.name}.`, `I have come to make peace, ${B.name}, if you will have it.`])} ${bad ? phrase(M, 'mend2', ['I have not forgotten it, but I would like to put it down.', 'What is done is done.']) : ''}`);
  const ok = dice(M, (r) => r.chance(clamp(0.25 + B.traits.kind * 0.6 - B.traits.agg * 0.35 + social(w, b.m, A.id).trust * 0.3, 0.05, 0.95)));
  T.say(b, ok ? 'forgive' : 'refuse', ok ? phrase(M, 'mend.y', ['It took something to come here. All right.', 'I am tired of it too.', 'Sit down, then. We will start again.']) : phrase(M, 'mend.n', ['You should have thought of that before.', 'Not yet.', 'Say it to someone who believes you.']));
  if (ok) { T.warm(30); for (const s of [a, b]) { feel(s.m, 'joy', 0.22); s.m.emo.anger *= 0.4; } T.note(a, 'rel', `${A.name} and ${B.name} made peace`); }
  else { feel(a.m, 'sorrow', 0.2); T.warm(-2); T.note(a, 'rel', `${B.name} would not make peace`); }
  T.sig += 0.4; saidTo(w, a.m, B.id, `mend:${Math.floor(w.tick / 200)}`);
  if (x.p) finish(w, M, a.m, x.p, ok ? 'done' : 'failed', ok ? `${B.name} and I have made peace` : `${B.name} would not make peace with me`, ok ? 0.6 : -0.4);
  T.sum = ok ? [`${B.name} and I made peace`, `${A.name} came to make peace, and I let it go`] : [`I tried to make peace with ${B.name}, and was turned away`, `${A.name} wanted to make peace. I was not ready`];
};

const smalltalk: Scene = (T) => {
  const { w, M, a, b } = T, A = a.c, B = b.c, sn = w.seasonIdx;
  saidTo(w, a.m, B.id, `small:${Math.floor(w.tick / 60)}`);
  const last = a.m.ep.some((e) => e.who.includes(B.id) && e.k === 'talk' && w.tick - e.t < 400);
  const season = [
    [`The ground is softening, ${B.name}.`, `Good to see the sun, ${B.name}.`], [`Hot work today, ${B.name}.`, `Have you any shade to spare, ${B.name}?`],
    [`A fair harvest, ${B.name}, would you say?`, `The leaves are early this year, ${B.name}.`], [`Cold enough for you, ${B.name}?`, `${B.name}. How is your woodpile?`],
  ][sn] ?? [`${B.name}.`];
  T.say(a, 'greet', last && rotate(M, 'small.x', 2) ? `${B.name}. ${phrase(M, 'small.l', ['I was thinking of what you said last time.', 'We keep meeting like this.', 'I hoped I would run into you.'])}` : phrase(M, `small.${sn}`, season));
  T.say(b, 'greet', B.hunger > 0.3 ? 'I would be better for a meal.' : B.disease ? 'I should not stand too near you. I am not well.' : kinWord(A, B) ? phrase(M, 'small.k', ['Have you eaten?', 'Come home before dark.', 'You work too much.']) : phrase(M, 'small.r', ['I cannot complain. It would do no good if I did.', 'Better than last year.', 'Ask me again at the end of the season.', `Well enough, ${A.name}. And you?`]));
  T.warm(2); T.sig = 0.08;
  T.sum = [`${B.name} and I passed the time of day`, `${A.name} and I passed the time of day`];
};

// ─── something seen ──────────────────────────────────────────────────────────
// One tells what they noticed; the other has seen it too, or not, and makes of it what their own nature
// and bents make of it: a sign, a thing that comes round, a thing to be counted, a beauty, nothing at all.
const marvel: Scene = (T, x) => {
  const { w, M, a, b } = T, A = a.c, B = b.c, e = x.e!, k = e.wonder!;
  saidTo(w, a.m, B.id, `marvel:${e.id}`);
  const saw = b.m.ep.some((y) => y.wonder === k && w.tick - y.t < 8 && alikeWords(y.txt, e.txt));
  T.say(a, 'tell', `${phrase(M, 'marvel.o', ['Did you see it?', `${B.name}, listen.`, 'I have to tell someone.', 'You will think me foolish.'])} ${e.txt}.`);
  const theirs = bentOf(b.m, k)?.v ?? 0, gods = (bentOf(b.m, 'gods')?.v ?? 0) + B.traits.pie * 0.5, count = (bentOf(b.m, 'numbers')?.v ?? 0) + B.traits.int * 0.4, deep = (bentOf(b.m, 'meaning')?.v ?? 0) + B.traits.int * 0.3;
  const care = theirs + B.traits.cur * 0.6 + (saw ? 0.3 : 0);
  if (care < 0.35) {
    T.say(b, 'shrug', phrase(M, 'marvel.n', ['I had work to do. I did not look.', 'Hm. And the goats still need milking.', 'If you say so.']));
    T.warm(-1); T.sig = 0.1;
    T.sum = [`I told ${B.name} about it; ${B.name} did not care`, `${A.name} told me about something they had seen; I had other things to do`];
    return;
  }
  const way = gods > count && gods > deep ? 'sign' : count > deep ? 'count' : 'deep';
  T.say(b, saw ? 'agree' : 'wonder', `${saw ? phrase(M, 'marvel.s', ['I saw it too.', 'Yes. I was out, I saw.']) : phrase(M, 'marvel.u', ['I did not see it.', 'I missed it.'])} ${way === 'sign' ? phrase(M, 'marvel.g', ['That is no common thing. It means something.', 'The gods do not do such things for nothing.']) : way === 'count' ? phrase(M, 'marvel.c', ['Things like that come round again. Someone should count the days.', 'I wonder if it happened before, in the old ones\' time.']) : phrase(M, 'marvel.d', ['Maybe it means nothing, and is only there.', 'It makes you feel small, does it not?'])}`);
  const A_way = (bentOf(a.m, 'gods')?.v ?? 0) + A.traits.pie * 0.5 > (bentOf(a.m, 'numbers')?.v ?? 0) + A.traits.int * 0.4 ? 'sign' : 'count';
  if (A_way !== way && way !== 'deep') { T.say(a, 'disagree', A_way === 'sign' ? 'Counting it will not tell you what it is for.' : 'A sign of what? It is the same sky as always, only we were looking.'); T.warm(-1); }
  else { T.say(a, 'agree', phrase(M, 'marvel.a', ['That is what I thought.', 'Yes. Yes, that is it.', 'I will look again tonight.'])); T.warm(4); }
  T.sig = 0.3 + care * 0.3;
  T.sum = [`I told ${B.name} what I had seen. ${B.name} ${way === 'sign' ? 'took it for a sign' : way === 'count' ? 'wanted it counted' : 'was quiet about it'}`, `${A.name} told me: ${e.txt.slice(0, 90)}`];
};
const alikeWords = (p: string, q: string) => { const A = new Set(p.toLowerCase().match(/\p{L}{5,}/gu) ?? []); return (q.toLowerCase().match(/\p{L}{5,}/gu) ?? []).filter((x) => A.has(x)).length >= 2; };

/** Answers people came to themselves meet in talk: one offers what they hold to one who has wondered
 *  the same thing, or two who hold otherwise have it out. Trust and how firmly each holds decide who
 *  is moved; most are not, but each now knows the other's answer. */
function ideasMeet(T: Talk, w: World, M: MindState, a: Side, b: Side) {
  if (!dice(M, (r) => r.chance(0.4))) return;
  const held = (s: Side) => (s.m.views ?? []).filter((v) => v.c >= 0.5).map((v) => ({ v, o: ownOf(M, v.i) })).filter((x) => x.o?.k === 'view') as { v: { i: number; c: number }; o: NonNullable<ReturnType<typeof ownOf>> }[];
  for (const [p, q] of [[a, b], [b, a]] as const) for (const x of held(p)) {
    if (q.m.views?.some((z) => z.i === x.o.id)) continue;
    const rival = held(q).find((y) => y.o.subj === x.o.subj), ask = (q.m.asks ?? []).map((i) => ownOf(M, i)).find((o) => o?.subj === x.o.subj);
    if (!rival && !ask) continue;
    const t = social(w, q.m, p.c.id).trust;
    x.o.pass.push({ t: w.tick, from: p.c.id, to: q.c.id, how: 'told' });
    if (ask) {
      T.say(q, 'ask', `${T.lines.length ? phrase(M, 'own.lead', ['Something else I keep wondering.', 'Can I ask you something?', 'While we are talking:', 'You think about things.']) : ''} ${ask.txt}`);
      T.say(p, 'say', `${phrase(M, 'own.tell', ['I have thought about that.', 'I will tell you what I think.', 'I know what I think.'])} ${x.o.txt}`);
      const d = (t - 0.35) * 0.7;
      sway(w, M, q.m, x.o.id, d, d > 0 ? `${p.c.name} told me so` : `${p.c.name} said so, but I do not trust it`, 'told', p.c.id);
      T.say(q, d > 0.1 ? 'agree' : 'doubt', d > 0.1 ? phrase(M, 'own.yes', ['That could be it.', 'I had not thought of it like that.', 'Yes. I think that is right.']) : phrase(M, 'own.hm', ['Maybe. I do not know.', 'That is what you think.', 'Hm. I will think about it.']));
      const ps = `I told ${q.c.name} what I think about ${x.o.subj}`, qs = `I asked ${p.c.name} about ${x.o.subj}; they think that ${x.o.txt.replace(/^[A-Z]/, (k) => k.toLowerCase())}`;
      T.sum = p === a ? [ps, qs] : [qs, ps];
    } else if (rival) {
      T.say(p, 'say', x.o.txt);
      T.say(q, 'disagree', `${phrase(M, 'own.no', ['I do not hold with that.', 'No.', 'That is not how I see it.', 'You have it wrong, I think.'])} ${rival.o.txt}`);
      rival.o.pass.push({ t: w.tick, from: q.c.id, to: p.c.id, how: 'told' });
      const moved = dice(M, (r) => r.chance(clamp(0.12 + (t - 0.5) * 0.5 - (rival.v.c - 0.5) * 0.4, 0.02, 0.45)));
      sway(w, M, q.m, x.o.id, moved ? 0.35 : -0.25, moved ? `${p.c.name} put it better than I could answer` : `${p.c.name} said so; I hold otherwise`, 'told', p.c.id);
      if (!p.m.views?.some((z) => z.i === rival.o.id)) sway(w, M, p.m, rival.o.id, -0.25, `${q.c.name} said so; I hold otherwise`, 'told', q.c.id);
      if (moved) T.say(q, 'agree', phrase(M, 'own.moved', ['Maybe you are right. I will have to think again.', 'I had not seen it like that.']));
      else { T.say(p, 'disagree', phrase(M, 'own.held', ['Then we see it differently.', 'We will not agree on this.', 'Think what you like.'])); T.warm(-1); bond(w, M, q.m, q.c, p.c.id, 'disagreed', `${p.c.name} and I do not see ${x.o.subj} the same way`); }
      T.sig = Math.max(T.sig, 0.45);
      const ps = `${q.c.name} and I argued about ${x.o.subj}`, qs = `${p.c.name} and I argued about ${x.o.subj}${moved ? '; they may be right' : ''}`;
      T.sum = p === a ? [ps, qs] : [qs, ps];
    }
    return;
  }
}

const SCENES: Partial<Record<Concern['kind'], Scene>> = { question, news, gossip: news, tale: news, idea, dispute: idea, report, worry, dream, teaching, deal, mending, smalltalk, marvel };

/** Hold one conversation between two people, start to finish. */
export function converse(w: World, M: MindState, a: Side, b: Side, x: Concern): Conversation {
  const T = new Talk(w, M, a, b, x.kind, x.topic, x.why);
  (SCENES[x.kind] ?? smalltalk)(T, x);
  if (M.life && x.kind !== 'deal') ideasMeet(T, w, M, a, b);
  const v = T.close();
  if (M.life && v.lines.length > 1) talkBents(w, M, a.c.id, b.c.id, v.lines.map((l) => l.txt).join(' '));
  return v;
}

// ─── who talks today ─────────────────────────────────────────────────────────
const able = (w: World, c: Citizen) => !c.trip && c.army === undefined && c.migration === undefined && c.jailUntil <= w.tick && !isPlayer(w, c);

/** One day of talk. People meet only when they are near each other, and speak only when one has a reason. */
export function talkDay(w: World, M: MindState) {
  const here: Side[] = [];
  for (const m of M.minds) { if (!m.awake) continue; const c = w.cById.get(m.id); if (c && able(w, c) && !w._hush?.has(c.id)) here.push({ c, m }); }
  const busy = new Set<number>();
  // those taken up in a talk of their own
  if (M.life) for (let i = M.convs.length - 1; i >= 0 && w.tick - M.convs[i].t < 40; i--) { const v = M.convs[i]; if (v.live) for (const id of talkers(v)) busy.add(id); }
  for (const a of here) {
    if (busy.has(a.c.id)) continue;
    const errand = a.m.plans.some((p) => (p.st === 'doing' || p.st === 'waiting') && p.who !== undefined && (p.k === 'seek' || p.k === 'report' || p.k === 'mend' || p.k === 'petition'));
    const rested = w.tick - a.m.spoke;
    if (!errand && rested < 5) continue;
    const stir = Math.max(0, standsOut(a.c, a.m).x), asking = a.m.qs.filter((q) => q.st === 'open' && q.asked.length < 3).length;
    const p = errand ? 0.75 : 0.016 * (0.45 + a.c.traits.soc) * (1 + stir * 2.5) * (1 + Math.min(3, asking) * 0.2) * Math.min(2, 0.5 + rested / 40);
    if (!dice(M, (r) => r.chance(p))) continue;
    const opts: { b: Side; x: Concern }[] = [];
    for (const b of here) {
      if (b === a || busy.has(b.c.id) || b.c.home !== a.c.home || !near(a.c, b.c, REACH)) continue;
      let top: Concern | undefined;
      for (const x of concerns(w, M, a, b)) if (!top || x.w > top.w) top = x;
      if (top) { top.w *= clamp(0.6 + ((a.c.rel.get(b.c.id) ?? 0) + 40) / 140, 0.3, 1.6); opts.push({ b, x: top }); }
    }
    const pick = opts.length ? dice(M, (r) => r.weighted(opts, (o) => o.x.w * o.x.w)) : undefined;
    if (!pick) continue;
    busy.add(a.c.id); busy.add(pick.b.c.id);
    converse(w, M, a, pick.b, pick.x);
  }
}

// Transient, never saved: people kept from talking. The counterfactual test uses it.
declare module '../world' { interface World { _hush?: Set<number> } }
