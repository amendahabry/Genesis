// ─── Language models: independent minds ──────────────────────────────────────
// Here a model does more than word what the rules decided. One person at a time is
// given what is in their own mind and in front of their own eyes, and asks, thinks,
// speaks or resolves for themselves. A prompt is built from that one person only: the
// other's thoughts, the state of the world and the hidden rules are never in it. What
// comes back is an offer. The engine (sim/mind/own.ts) decides what stands.

import { talkers } from '../sim/mind/types';
import { PROF_SKILL } from '../sim/persona';
import type { World } from '../sim/world';
import type { Citizen } from '../sim/types';
import { TECHS } from '../sim/tech';
import { AMBITION_TEXT, temperament, type AmbitionKind } from '../sim/persona';
import { FEELING, loreOf, mindOf, moodOf, nameOf, standsOut, trustOf } from '../sim/mind/mind';
import { knownAs } from '../sim/mind/player';
import { isPlayer, menu, planText } from '../sim/mind/intent';
import { near, present } from '../sim/mind/perceive';
import { tell } from '../sim/mind/words';
import { TOPIC } from '../sim/mind/topics';
import { tieText } from '../sim/mind/bonds';
import { canPromise, pledgesOf, secretText, secretsKnown } from '../sim/mind/pledges';
import { psyText, voice } from '../sim/mind/psyche';
import { aimsText } from '../sim/mind/ambitions';
import { sayingOf } from '../sim/mind/sayings';
import { ACT_TEXT, GAUGE_TEXT, SIGHTS, SIGHT_TEXT, barTrial, fits, gauge } from '../sim/mind/life';
import { BENT, bentIn, bentOf, bentsText, heldBents } from '../sim/mind/awaken';
import { PROPOSAL_TEXT, groupsToday } from '../sim/mind/gather';
import { WORK_TEXT, type Work } from '../sim/mind/works';
import { LINES, alike, liveTalk, ownOf, surround, type Act, type Offered, type Stance } from '../sim/mind/own';
import { submit, type Applied, type Incoming } from '../sim/mind/record';
import { ACTIVITIES, GAUGES, TOPICS, TRAVELLER, VOICE, type Conversation, type Emotion, type Gauge, type Mind, type MindState, type Trial } from '../sim/mind/types';
import type { ChatRequest } from './provider';
import type { Budget, MindService } from './service';
import { unfit, type Bounds } from './guard';

/** A model on this computer costs nothing but its time, so it may be kept busy. */
export const LIVE_BUDGET: Budget = { perMinute: 60, tokensPerHour: 3_000_000, queue: 6, timeout: 60_000, context: 7_000 };

const TAKES: Record<string, Stance | null> = { neither: null, agree: 'agree', disagree: 'disagree', 'not sure': 'unsure', 'not convinced': 'doubt' };
const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…');
export const str = (x: unknown): string => {
  const s = typeof x === 'string' ? x.trim().replace(/\s+/g, ' ') : '';
  if (s.length < 100 || /[.!?…”"’']$/.test(s)) return s;
  // it ran into its length limit: end at the last whole sentence, or else the last whole word
  const end = Math.max(s.lastIndexOf('. '), s.lastIndexOf('! '), s.lastIndexOf('? '));
  return end > s.length * 0.4 ? s.slice(0, end + 1) : `${s.replace(/[\s,;:]*\S*$/, '')}…`;
};
const TECH_IDS = TECHS.map((t) => t.id);
const FEELS: Record<string, Emotion> = { glad: 'joy', grieved: 'sorrow', afraid: 'fear', angry: 'anger', ashamed: 'shame', curious: 'wonder' };

// The fixed part of every prompt comes first, so that a server can keep its reading of it.
const HOUSE = `You are the mind of one person in a small early town. They farm, hunt, build or pray. They have never heard of modern life, science or other countries.
Think and speak only as this person, as "I", in plain, concrete, everyday English, as working people talk. Short sentences that make sense one after another. No poetry, no riddles, no proverbs, no speeches.
You know only what is listed. You may wonder, guess, doubt and be wrong, but never report an event, name, number or family member that is not listed.
Answer with JSON only, on one line.`;
const MUSE = `${HOUSE}
Look for what is particular: one thing this person has seen, and something about it nobody has asked yet. Stay with one matter.
"from": the numbers of the one to three things your thought comes from.
"thought": what goes through your mind, one or two sentences.
"question": something about it you want to know and have never asked; or "none".
"idea": your own guess at how it is or why, or what you have come to believe about it, in one plain sentence; or "none".
"subject": what it is about, in two to four words.
"do": what you now resolve to do, if the thought calls for something; otherwise "nothing". Choose "test my idea" only if days of doing or watching something could show whether it is so.
"go_to": whom you want to talk with about it, or "no one".`;
const TURN = `${HOUSE}
You are talking with someone face to face. Say "you" to them, never their name as if they were elsewhere. Speak about the matter itself, from your own life. Do not go along with something you have not seen or heard of yourself: say you do not know of it, or ask how they know. Answer what they ask, if you can. Do not repeat what has been said.
You may agree, doubt it, disagree, say you do not know, ask something back, or turn to another matter that is on your mind. You need not answer every question: you may joke, complain, brush it off, say very little, or leave, as you would. Never repeat what you have already said; if there is nothing more, say goodbye your own way.
"from": the numbers of the things of yours that you draw on.
"stance": how you take what was just said: "agree", "disagree", "not convinced", "not sure", or "neither" if there is nothing in it to agree or disagree with.
"say": your words aloud, one or two short sentences.
"subject": what the talk is now about, in two to four words.
"leave": true if you have said what you had to say, or have had enough.
"promise": if you give your word in what you say, which of the things offered; otherwise "nothing". Say it aloud too.`;
const AFTER = `${HOUSE}
A talk is over. You are alone again and think it over.
"remember": what you will remember of this talk, as "I", in one sentence, with what was actually said.
"warmth": how you feel about them now. Being contradicted, refused or doubted can leave a person cooler; being helped or understood, warmer. Often it is "no different".
"changed": which of the beliefs listed this moved, as "believe 1 more" if the talk spoke for it, "believe 1 less" if it spoke against it; or "none".
"question": something it leaves you wanting to know, that was not answered; or "none".
"idea": a new view you now hold because of it, in one plain sentence that could turn out true or false; or "none".
"subject": what it is about, in two to four words.
"do": what you now resolve to do, if the talk calls for something; otherwise "nothing". Choose "test my idea" only if days of doing or watching something could show whether it is so.`;
const TEST = `${HOUSE}
You have an idea and want to find out for yourself whether it is so.
"reason": in one short sentence, what you would see if it were so.
"watch": the one thing that would show it, or "nothing here would show it".
"by": what you will do meanwhile. Choose "only watch" unless doing the thing is part of the idea.
"expect": if your idea is right, will there be more of what you watch, less, or the same?`;

// ─── what one person has before them ─────────────────────────────────────────
interface Item { ref: string; txt: string }
const boundsOf = (w: World, c: Citizen): Bounds => ({ techs: w.fById.get(c.faction)?.techs ?? [], knownTechs: TECH_IDS, names: new Set() });
const trade = (c: Citizen) => (c.prof === 'idle' ? 'labourer' : c.prof === 'craftsman' ? 'artisan' : c.prof);
/**
 * Someone, as the one whose words are asked for (`me`) knows them. The player (a voice, a traveller, or one's own
 * person in the world) is named only by a name `me` knows them by (knownAs): given, or known from dealings.
 */
const person = (w: World, id: number, me?: number) => {
  const c = me !== undefined ? w.cById.get(me) : undefined, m = me !== undefined ? mindOf(w, me) : undefined;
  const player = id === VOICE || id === TRAVELLER || id === w.ext.player?.cit;
  const n = player && c && m ? knownAs(w, c, m, id) : undefined;
  if (id === VOICE) return n ? `a voice with no body, that calls itself ${n}` : 'a voice with no body';
  if (id === TRAVELLER) return n ? `a traveller who calls themselves ${n}` : 'a traveller';
  return player && c && m ? n ?? 'someone you do not know' : nameOf(w, id);
};

function self(w: World, m: Mind, c: Citizen): string {
  const s = standsOut(c, m), f = w.fById.get(c.faction);
  const kin = [c.spouse >= 0 && w.cById.has(c.spouse) ? `${c.sex ? 'wife' : 'husband'} ${nameOf(w, c.spouse)}` : '', ...c.children.filter((id) => w.cById.has(id)).slice(0, 3).map((id) => `${w.cById.get(id)!.sex ? 'son' : 'daughter'} ${nameOf(w, id)}`)].filter(Boolean);
  const loves = TOPICS.filter((t) => (m.love[t] ?? 0) > 0.45).sort((a, b) => m.love[b]! - m.love[a]!).slice(0, 2).map((t) => TOPIC[t].noun);
  const tech = (f?.techs ?? []).slice(-3).map((id) => TECHS.find((t) => t.id === id)?.name.toLowerCase()).filter(Boolean);
  return `You are ${c.name}, ${c.sex ? 'man' : 'woman'} of ${Math.floor(w.ageOf(c))}, ${trade(c)} in ${w.sById.get(c.home)?.name ?? 'the town'}. ${temperament(c)}. You feel ${FEELING[s.x > 0.12 ? s.e : moodOf(m)]}.`
    + (m.psy ? ` ${psyText(m.psy)}` : '') + (m.aims ? ` ${aimsText(m)}` : '') + (m.mourn ? ` You are grieving for ${nameOf(w, m.mourn.who)}.` : '')
    + (w.ext.mind?.life && m.bents ? ` ${bentsText(w, m)}` : '') + ` ${voice(w, c, m)}` + (w.ext.mind?.life && sayingOf(w.ext.mind, c.id) ? ` A saying you hold to: “${sayingOf(w.ext.mind, c.id)}”` : '')
    + ` Family here: ${kin.join(', ') || 'none'}.${c.ambition && !c.ambition.done && !m.aims ? ` You want ${AMBITION_TEXT[c.ambition.k as AmbitionKind]}.` : ''}${loves.length ? ` Your thoughts often go to ${loves.join(' and ')}.` : ''}${tech.length ? ` Your people know ${tech.join(', ')}.` : ''}`;
}

/** A handful of things from one mind, each with its reference: some new, some old, some their own. */
export function items(w: World, M: MindState, m: Mind, c: Citizen, rnd: () => number, about?: { who?: number; txt?: string }, n = 8): Item[] {
  const out: Item[] = [], put = (ref: string, txt: string) => { if (txt && out.length < n && !out.some((x) => x.ref === ref || alike(x.txt, txt) > 0.7)) out.push({ ref, txt: clip(txt, 170) }); };
  const rel = (txt: string, who: number[] = []) => (about?.txt ? alike(txt, about.txt) * 6 : 0) + (about?.who !== undefined && who.includes(about.who) ? 1 : 0);
  // what they noticed beyond their needs counts for more if it is the kind of thing that draws them
  const eps = m.ep.map((e) => ({ e, v: e.w * Math.pow(0.5, (w.tick - e.t) / 25) * 2 + rel(e.txt, e.who) + rnd() * 0.35 + (e.wonder ? 0.2 + (bentOf(m, e.wonder)?.v ?? 0) * 0.8 : 0) })).sort((a, b) => b.v - a.v);
  for (const x of eps.slice(0, 3)) put(`e${x.e.id}`, `${ago(w.tick - x.e.t)}: ${x.e.txt}`);
  // purse, larder and market come to mind when they press: a hungry or penniless person thinks of little else
  const pressed = c.hunger > 0.3 || c.food < 3 || c.wealth < 5;
  const here = surround(w, M, m, c).map((x) => ({ x, v: rnd() + rel(x.txt) + (/:(sick|site|by|land)$/.test(x.ref) ? 0.3 : 0) - (!pressed && M.life && /:(larder|purse|market)$/.test(x.ref) ? 0.6 : 0) })).sort((a, b) => b.v - a.v);
  for (const { x } of here.slice(0, about ? 1 : M.life ? 2 : 3)) put(x.ref, `Now: ${x.txt}`);
  const mine = [...(m.views ?? []).map((v) => ({ id: v.i, v: rel(ownOf(M, v.i)?.txt ?? '') + Math.pow(0.5, (w.tick - v.t) / 30), pre: v.c > 0.6 ? 'I believe' : v.c > 0.35 ? 'I half believe' : 'I doubt' })), ...(m.asks ?? []).map((id) => ({ id, v: rel(ownOf(M, id)?.txt ?? '') + 0.3 + rnd() * 0.4, pre: 'I have wondered' }))].sort((a, b) => b.v - a.v);
  for (const x of mine.slice(0, 2)) { const o = ownOf(M, x.id); if (o) put(`v${o.id}`, `${x.pre}: ${o.txt}`); }
  const know = m.know.map((b) => ({ b, l: loreOf(M, b.i) })).filter((x) => x.l && x.b.c > 0.3).map((x) => ({ ...x, txt: x.l!.k === 'idea' ? x.l!.txt : tell(x.l!, c.id) })).map((x) => ({ ...x, v: rel(x.txt) + rnd() * 0.5 + x.b.c * 0.2 })).sort((a, b) => b.v - a.v);
  for (const x of know.slice(0, 2)) put(`b${x.b.i}`, x.l!.k === 'idea' ? `I ${x.b.c > 0.6 ? 'think' : 'half think'} ${x.txt}` : `I ${x.b.from !== undefined ? 'was told' : 'know'}: ${x.txt}`);
  for (const x of eps.slice(3)) put(`e${x.e.id}`, `${ago(w.tick - x.e.t)}: ${x.e.txt}`);
  return out;
}
const ago = (d: number) => (d < 2 ? 'Today' : d < 6 ? 'These last days' : d < 30 ? 'This season' : d < 120 ? 'This year' : 'Long ago');

// ─── what they could do about it ─────────────────────────────────────────────
interface Choices { act: Map<string, Act>; who?: number }
const pick = <T>(a: T[], n: number, rnd: () => number): T[] => a.map((x) => [rnd(), x] as const).sort((x, y) => x[0] - y[0]).slice(0, n).map((x) => x[1]);
const BY: Partial<Record<Trial['did'], string>> = { watch: 'only watch', family: 'sit with my family every evening', practice: 'practise my trade every evening', wander: 'walk out every evening', pray: 'pray every day', rest: 'rest every evening', reflect: 'sit and think every evening', work: 'work until dark every day', fallow: 'leave my field alone' };
function choices(w: World, M: MindState, m: Mind, c: Citizen, rnd: () => number, who?: number): Choices {
  const act = new Map<string, Act>();
  for (const at of SIGHTS) if (gauge(w, c, at, {}) !== undefined) act.set(`go and see for myself ${SIGHT_TEXT[at]}`, { k: 'look', at });
  for (const x of pick(menu(w, M, m, c), 3, rnd)) act.set(clip(planText(w, x), 90), { k: 'plan', plan: x.k, who: x.who });
  const hab = m.life?.hab;
  const O = who ?? [...c.rel].filter(([id, r]) => r > 15 && w.cById.get(id)?.home === c.home && id !== c.spouse).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (O !== undefined && O > 0) {
    act.set(`go to see ${nameOf(w, O)} more often`, { k: 'habit', a: 'visit', more: true, who: O });
    if (c.food >= 6) act.set(`give ${nameOf(w, O)} some of my food`, { k: 'give', what: 'food', who: O });
    if (c.wealth >= 12) act.set(`give ${nameOf(w, O)} some of my coins`, { k: 'give', what: 'coins', who: O });
  }
  for (const a of pick([...ACTIVITIES], 3, rnd)) {
    if (a === 'visit') continue;
    if (a === 'family' && ![c.spouse, ...c.children, ...c.parents].some((id) => w.cById.get(id)?.home === c.home)) continue;
    if (hab && hab[a] < 1.6) act.set(`give more of my evenings to ${ACT_TEXT[a]}`, { k: 'habit', a, more: true });
    if (hab && hab[a] > 1) act.set(`give less of my evenings to ${ACT_TEXT[a]}`, { k: 'habit', a, more: false });
  }
  return { act, who: O };
}
/** Only what the idea speaks of is offered to watch: watching the stores says nothing of the gods. */
function tests(w: World, m: Mind, c: Citizen, rnd: () => number, O: number | undefined, idea: string): { by: Map<string, Trial['did']>; on: Map<string, Gauge> } {
  const by = new Map<string, Trial['did']>(), on = new Map<string, Gauge>();
  for (const g of pick([...GAUGES], GAUGES.length, rnd)) if (g !== 'warmth' && fits(idea, g) && barTrial(w, m, c, { did: 'watch', gauge: g, days: 12 }) === undefined) on.set(GAUGE_TEXT[g], g);
  if (O !== undefined && O > 0 && fits(idea, 'warmth')) on.set(`how warmly ${nameOf(w, O)} treats me`, 'warmth');
  for (const [d, t] of Object.entries(BY) as [Trial['did'], string][]) if (barTrial(w, m, c, { did: d, gauge: d === 'fallow' ? 'land' : 'body', days: 12 }) === undefined) by.set(t, d);
  if (O !== undefined && O > 0) by.set(`visit ${nameOf(w, O)} every day`, 'visit');
  return { by, on };
}
const TEST_IT = 'test my idea';
const doList = (x: Choices) => `\n\nThings you could do: nothing; ${TEST_IT}; ${[...x.act.keys()].join('; ')}.`;
const doSchema = (x: Choices) => ({ enum: ['nothing', TEST_IT, ...x.act.keys()] });
/** How they feel about the other after a talk, in words: asked for a number, models never choose one below nought. */
const WARMTH: Record<string, number> = { 'angry with them': -2, 'cooler towards them': -1, 'no different': 0, 'warmer towards them': 1, 'much closer to them': 2 };
/** A subject is a few words: anything after a stop was cut off. */
const subject = (x: unknown) => str(x).replace(/[.,;:].*$/, '').trim();
const none = (s: string) => !s || /^(none|nothing|no|n\/a|null|-)\.?$/i.test(s);
const refs = (r: unknown, it: Item[]) => (Array.isArray(r) ? [...new Set(r)] : []).map((n) => it[Number(n) - 1]?.ref).filter((x): x is string => !!x);
const numbered = (it: Item[]) => it.map((x, i) => `${i + 1}. ${x.txt}`).join('\n');
const ids = (it: Item[], max = 3) => ({ type: 'array', minItems: 1, maxItems: max, items: { type: 'integer', minimum: 1, maximum: it.length } });
const sentence = (max: number) => ({ type: 'string', maxLength: max });

export type Read<T> = { ok: T } | { no: string };
export interface Task<T> { build: () => ChatRequest | undefined; read: (j: unknown) => Read<T> }
/** Words a person could not have; the claims in them are the engine's to judge. */
const wrong = (w: World, c: Citizen, ...txt: string[]) => { for (const t of txt) { const no = t && unfit(t, boundsOf(w, c)); if (no) return no; } return undefined; };
/** A question or view is kept only if it is one: a question asks, a view says something. */
const askOf = (q: string, subj: string): Offered | undefined => (none(q) || !q.endsWith('?') || q.length < 12 ? undefined : { txt: q, subj });
const viewOf = (v: string, subj: string): Offered | undefined => (none(v) || v.endsWith('?') || v.length < 12 ? undefined : { txt: v, subj });

// ─── thinking ────────────────────────────────────────────────────────────────
export interface Mused { muse: Extract<Incoming, { k: 'muse' }>; go?: { to: number; subj: string }; test: boolean }
export function museTask(w: World, m: Mind, rnd: () => number): Task<Mused> | undefined {
  const M = w.ext.mind!, c = w.cById.get(m.id), s = c && w.sById.get(c.home);
  if (!c || !s) return undefined;
  let it: Item[] = [], ch: Choices, folk: Citizen[] = [];
  return {
    build: () => {
      if (!w.cById.has(c.id) || liveTalk(M, c.id)) return undefined;
      it = items(w, M, m, c, rnd); ch = choices(w, M, m, c, rnd);
      if (it.length < 2) return undefined;
      folk = M.minds.filter((x) => x.awake && x.id !== c.id && !liveTalk(M, x.id) && w.tick - (m.soc[x.id]?.last ?? -99) > 3).map((x) => w.cById.get(x.id)).filter((o): o is Citizen => !!o && o.home === c.home && present(w, o, s) && !isPlayer(w, o))
        .map((o) => ({ o, v: (c.rel.get(o.id) ?? 0) / 60 + (near(o, c, 4) ? 0.5 : 0) + trustOf(w, m, o.id) + rnd() })).sort((a, b) => b.v - a.v).slice(0, 5).map((x) => x.o);
      const before = m.refl.slice(-2).map((x) => x.txt);
      return {
        system: MUSE, temperature: 0.8, maxTokens: 220,
        user: `${self(w, m, c)}\n\nWhat you have before you:\n${numbered(it)}\n\nPeople you could go to: ${folk.map((o) => `${o.name} (${trade(o)}, ${feelFor(w, m, c, o.id)})`).join('; ') || 'no one now'}.${before.length ? `\nYou have already thought this, so think of something else: ${before.map((x) => `“${clip(x, 120)}”`).join(' ')}` : ''}${doList(ch)}`,
        schema: {
          type: 'object', additionalProperties: false, required: ['from', 'feeling', 'thought', 'question', 'idea', 'subject', 'do', 'go_to'],
          properties: { from: ids(it), feeling: { enum: Object.keys(FEELS) }, thought: sentence(240), question: sentence(150), idea: sentence(150), subject: sentence(40), do: doSchema(ch), go_to: { enum: ['no one', ...folk.map((o) => o.name)] } },
        },
      };
    },
    read: (j) => {
      const r = j as Record<string, unknown>, thought = str(r.thought), subj = subject(r.subject), q = str(r.question), v = str(r.idea);
      if (thought.length < 8) return { no: 'there was no thought' };
      const bad = wrong(w, c, thought, none(q) ? '' : q, none(v) ? '' : v, subj);
      if (bad) return { no: bad };
      if (m.refl.slice(-6).some((x) => alike(x.txt, thought) > 0.6)) return { no: 'they had thought that already' };
      const to = folk.find((o) => o.name === r.go_to);
      return { ok: { muse: { k: 'muse', who: c.id, thought, refs: refs(r.from, it), feel: FEELS[str(r.feeling)], ask: askOf(q, subj), view: viewOf(v, subj), act: ch.act.get(str(r.do)) }, go: to && subj ? { to: to.id, subj } : undefined, test: r.do === TEST_IT } };
    },
  };
}
function feelFor(w: World, m: Mind, c: Citizen, o: number): string {
  if (w.ext.mind?.life && m.soc[String(o)]?.aff !== undefined) return tieText(w, m, c, o);
  if (o === c.spouse) return c.sex ? 'your wife' : 'your husband';
  if (c.children.includes(o)) return 'your child';
  if (c.parents.includes(o)) return 'your parent';
  const r = c.rel.get(o) ?? 0, t = trustOf(w, m, o);
  return `${r > 50 ? 'close to you' : r > 15 ? 'a friend' : r < -30 ? 'someone you cannot stand' : r < -8 ? 'someone you do not like' : 'someone you know a little'}, ${t > 0.6 ? 'trusted' : t < 0.35 ? 'not trusted' : 'neither trusted nor distrusted'}`;
}

// ─── talking ─────────────────────────────────────────────────────────────────
const heard = (w: World, v: Conversation, me: number) => v.lines.map((l) => `${l.who === me ? 'You' : person(w, l.who, me)}: ${l.txt}`).join('\n');
/** How they begin: not every talk starts the same way. It follows how they feel and what is between them. */
function opener(w: World, m: Mind, c: Citizen, o: number, rnd: () => number): string {
  const S = m.soc[String(o)], ways: [string, number][] = [
    ['Begin: tell them what you saw or think, and ask them something real.', 1],
    ['Begin with a word about the day or their work, as neighbours do, before you come to it.', 0.8 + c.traits.soc],
    ['Begin by asking their advice: you are not sure what to make of it.', 0.4 + (1 - (m.psy?.p.esteem ?? 0.5))],
    ['Begin with a grumble: it has been weighing on you.', (1 - (m.psy?.p.optimism ?? 0.5)) * 1.2 + m.emo.anger],
    ['Begin lightly, with a joke if one comes to you.', c.traits.cha * 0.9 + m.emo.joy],
  ];
  if (m.mourn) ways.push([`You are grieving for ${nameOf(w, m.mourn.who)}; you came for some comfort as much as for the matter.`, 2.5]);
  const oc = w.cById.get(o), sk = PROF_SKILL[c.prof];
  if (oc && sk && c.skills[sk] > 50 && w.ageOf(oc) + 8 < w.ageOf(c)) ways.push(['You know your work better than they do; begin by showing or telling them something of it, as an older hand does.', 0.9]);
  if (w.ageOf(c) > 55) ways.push(['Begin with something from long ago that this brings back to you.', 0.9]);
  const told = (m.heard ?? []).filter((h) => h.from !== o && h.c > 0.4).pop();
  if (told) ways.push([`Begin by passing on what ${nameOf(w, told.from)} told you: “${told.txt}”`, 0.6 + (1 - (m.psy?.p.loyalty ?? 0.5))]);
  if (S?.rift) ways.push([`You have not made up your quarrel about ${S.rift.about}. It shows in how you begin.`, 2]);
  if (m.emo.joy > 0.5) ways.push(['You are in good spirits, and it shows.', 1.2]);
  let x = rnd() * ways.reduce((a, b) => a + b[1], 0);
  for (const [t, v] of ways) { x -= v; if (x <= 0) return t; }
  return ways[0][0];
}

/** Words of doing: needing a hand, work, food, coins, going somewhere together. */
const DOING = /\b(help|helps|helping|hand|work|working|need|needs|lend|borrow|owe|owes|pay|repay|coins?|food|hungry|starv\w*|grain|stores?|harvest|carry|build|fix|mend|dig|plant|field|fields|together|come with|go with|meet|tomorrow|tonight)\b/i;
/** Whether the talk has turned to doing something: the last line, or one of the two before it, speaks of it. */
export function turnedToDoing(v: Conversation, n = v.lines.length): boolean {
  return v.lines.slice(Math.max(0, n - 2), n).some((l) => DOING.test(l.txt));
}

/** One person's next line. They know their own mind and what has been said aloud, and nothing of what the other is thinking. */
/** `warn`: what they were about to say last time with no ground for it; they are told so, once. */
export function turnTask(w: World, v: Conversation, who: number, rnd: () => number, warn?: string): Task<Extract<Incoming, { k: 'turn' }>> | undefined {
  const M = w.ext.mind!, c = w.cById.get(who), m = mindOf(w, who);
  if (!c || !m) return undefined;
  let it: Item[] = [], n = 0, offers: string[] = [];
  const others = talkers(v).filter((x) => x !== who);
  return {
    build: () => {
      if (!v.live || !w.cById.has(who)) return undefined;
      n = v.lines.length;
      const last = v.lines[n - 1], first = n === 0, joins = !talkers(v).includes(who);
      it = items(w, M, m, c, rnd, { who: last?.who ?? others[0], txt: `${v.subj} ${last?.txt ?? v.why}` }, 6);
      const open = first && v.a === who, group = !!v.more?.length;
      const g = v.gather !== undefined ? (M.gatherings ?? []).find((x) => x.id === v.gather) : undefined, mine = g?.votes?.find((x) => x.by === who)?.for;
      const scene = group ? `${v.scene ?? ''} Here with you: ${others.filter((o) => !v.gone?.includes(o)).map((o) => `${person(w, o, c.id)} (${feelFor(w, m, c, o)})`).join(', ')}.${mine ? ` At the meeting you wanted that ${PROPOSAL_TEXT[mine]}.` : ''}\n\n${first ? `You speak first. What is on your mind: “${v.why}”` : `Said so far:\n${heard(w, v, who)}\n\nSpeak to whoever you like here, by name, or to all of them. You might take up what someone said, disagree, make light of it, say what it brings back from your own life, or say very little.`}`
        : open ? `You have gone to ${person(w, v.b, c.id)} (${feelFor(w, m, c, v.b)}) because of this thought of yours: “${v.why}” You want to talk about: ${v.subj}. ${opener(w, m, c, v.b, rnd)}`
        : `${joins ? `You are close by and overhear ${others.map((o) => person(w, o, c.id)).join(' and ')} talking. You break in.` : `You are talking with ${others.map((o) => `${person(w, o, c.id)} (${o > 0 ? feelFor(w, m, c, o) : 'a stranger'})`).join(' and ')}.`}\n\nSaid so far:\n${heard(w, v, who)}\n\nAnswer ${person(w, last.who, c.id)}.`;
      // what is between them, what they keep to themselves, and what they could give their word to
      const to = others.length === 1 && others[0] > 0 ? others[0] : undefined;
      // only what is still current between them: an open promise falling due within days, or one let down lately.
      // Older or kept promises are left out: offered every turn, they turned many talks into "I keep my word".
      const between = to === undefined ? [] : pledgesOf(M, who).filter((p) => (p.by === to || p.to === to) && (p.st === 'open' ? p.due - w.tick <= 3 : p.st !== 'kept' && w.tick - (p.end ?? 0) < 15)).slice(0, 2)
        .map((p) => p.by === who ? `You promised to ${p.txt}${p.st === 'open' ? '' : p.st === 'kept' ? ', and did' : p.st === 'failed' ? ', and could not' : ', and did not'}.` : `They promised to ${p.txt.replace(c.name, 'you')}${p.st === 'open' ? '' : p.st === 'kept' ? ', and did' : p.st === 'failed' ? ', and could not' : ', and did not'}.`);
      const sec = M.life ? secretText(M, who) : undefined;
      // whether they would lie to keep it: the unkind, the proud and the frightened would sooner deny it
      const deny = !!sec && m.psy !== undefined && (c.traits.kind < 0.4 || (m.psy.p.esteem > 0.7 && m.psy.p.recognition > 0.6) || m.emo.fear > 0.5);
      // gossip comes from who they are: the disloyal, or those with a grudge, are tempted to pass on what they were told in confidence
      const told = M.life && m.psy ? secretsKnown(M, who).find((s) => !others.includes(s.by) && !s.knows.includes(others[0]) && (m.psy!.p.loyalty < 0.4 || (m.soc[String(s.by)]?.resent ?? 0) > 0.4)) : undefined;
      // promises are offered only once the talk has turned to doing something, and one promise per talk is enough:
      // offered on every turn, they became the commonest way to close a talk (docs/EMBODIED_WORLD.md §0)
      const pledged = (M.pledges ?? []).some((p) => p.conv === v.id);
      offers = to !== undefined && M.life && n >= 1 && !pledged && turnedToDoing(v, n) ? canPromise(w, M, m, c, to, v.id).map((x) => x.txt).sort(() => rnd() - 0.5).slice(0, 3) : [];
      const more = [...between, sec ? `Something you have told no one: ${sec}. ${deny ? 'If it comes up, you would sooner deny it than admit it.' : 'Keep it, unless you trust them enough to confide it.'}` : '', told ? `${person(w, told.by)} told you in confidence: ${told.txt.replace(/\bI\b/g, 'they').replace(/\bmy\b/g, 'their')}. You are tempted to pass it on.` : '', offers.length ? `If it fits what is said, you could give your word to: ${offers.join('; ')}. Only if you mean it.` : ''].filter(Boolean).join('\n');
      const careful = (more ? `\n${more}` : '') + (warn ? `\n\nYou were about to say: ${warn}. But you never saw that or heard it from anyone. Say only what you know; a guess must sound like a guess.` : '');
      return {
        system: TURN, temperature: 0.8, maxTokens: 150,
        user: `${self(w, m, c)}\n\nWhat you have before you:\n${numbered(it)}\n\n${scene}${careful}`,
        schema: { type: 'object', additionalProperties: false, required: ['from', ...(open ? [] : ['stance']), 'say', 'subject', ...(n >= 3 ? ['leave'] : [])], properties: { from: ids(it, 2), ...(open ? {} : { stance: { enum: Object.keys(TAKES) } }), say: sentence(240), subject: sentence(40), ...(n >= 3 ? { leave: { type: 'boolean' } } : {}), ...(offers.length ? { promise: { enum: ['nothing', ...offers] } } : {}) } },
      };
    },
    read: (j) => {
      const r = j as Record<string, unknown>, txt = str(r.say).replace(/^["“](.*)["”]$/, '$1').replace(new RegExp(`^(${c.name}|You|I)\\s*:\\s*`), '');
      if (txt.length < 2) return { no: 'nothing was said' };
      if (!v.live || v.lines.length !== n) return { no: 'the talk had moved on' };
      const bad = wrong(w, c, txt, str(r.subject)); if (bad) return { no: bad };
      if (v.lines.some((l) => alike(l.txt, txt) > 0.6)) return { no: 'that had been said already' };
      return { ok: { k: 'turn', conv: v.id, who, txt, refs: refs(r.from, it), stance: TAKES[str(r.stance)] ?? undefined, subj: subject(r.subject) || undefined, end: r.leave === true, promise: offers.includes(str(r.promise)) ? str(r.promise) : undefined } };
    },
  };
}

/** What one of them makes of it afterwards, alone. */
export interface Thought2 { after: Extract<Incoming, { k: 'after' }>; test: boolean }
export function afterTask(w: World, v: Conversation, who: number, rnd: () => number = () => 0.5): Task<Thought2> | undefined {
  const M = w.ext.mind!, c = w.cById.get(who), m = mindOf(w, who), o = who === v.a ? v.b : v.a;
  if (!c || !m) return undefined;
  let held: Item[] = [], ch: Choices;
  return {
    build: () => {
      if (v.live || v.after?.includes(who) || !w.cById.has(who)) return undefined;
      const said = v.lines.map((l) => l.txt).join(' ');
      held = [...(m.views ?? []).map((x) => ({ ref: `v${x.i}`, txt: ownOf(M, x.i)?.txt ?? '' })), ...m.know.map((b) => ({ ref: `b${b.i}`, l: loreOf(M, b.i) })).filter((x) => x.l?.k === 'idea').map((x) => ({ ref: x.ref, txt: x.l!.txt }))]
        .filter((x) => x.txt).map((x) => ({ x, v: alike(x.txt, said) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3).map((x) => x.x); // only what the talk touched on
      ch = choices(w, M, m, c, rnd, o > 0 ? o : undefined);
      return {
        system: AFTER, temperature: 0.8, maxTokens: 210,
        user: `${self(w, m, c)}\n\nYou have just talked with ${person(w, o, c.id)}:\n${heard(w, v, who)}\n\nNow you are alone again and think it over.${held.length ? `\nThings you believed before:\n${numbered(held)}` : ''}${doList(ch)}`,
        schema: {
          type: 'object', additionalProperties: false, required: ['remember', 'warmth', ...(held.length ? ['changed'] : []), 'question', 'idea', 'subject', 'do'],
          properties: { remember: sentence(200), warmth: { enum: Object.keys(WARMTH) }, ...(held.length ? { changed: { enum: ['none', ...held.flatMap((_, i) => [`believe ${i + 1} more`, `believe ${i + 1} less`])] } } : {}), question: sentence(150), idea: sentence(150), subject: sentence(40), do: doSchema(ch) },
        },
      };
    },
    read: (j) => {
      const r = j as Record<string, unknown>, mem = str(r.remember), q = str(r.question), i = str(r.idea), subj = subject(r.subject);
      if (mem.length < 8) return { no: 'nothing was remembered' };
      const bad = wrong(w, c, mem, none(q) ? '' : q, none(i) ? '' : i); if (bad) return { no: bad };
      const x = /^believe (\d) (more|less)$/.exec(str(r.changed)), ref = x && held[+x[1] - 1]?.ref;
      return { ok: { test: r.do === TEST_IT, after: { k: 'after', conv: v.id, who, mem, warm: WARMTH[str(r.warmth)] ?? 0, ask: askOf(q, subj), view: viewOf(i, subj), sway: ref ? { ref, up: x![2] === 'more' } : undefined, act: ch.act.get(str(r.do)) } } };
    },
  };
}

// ─── making ──────────────────────────────────────────────────────────────────
const MAKE = `You give words to something one person in a small early town has made: a song, a poem, a story, a tale of how things came to be, a teaching, a carving, a letter or a page of a journal.
They have never heard of modern life, science or other countries. Use only what they lived and saw, listed below, and their own way of talking. No name, number or event that is not listed.
Plain, concrete words, as working people use them. A song or poem: 4 to 10 short lines. A story, tale, teaching, letter or journal: 4 to 8 sentences. A carving: one or two sentences saying what is carved and how.
It should sound like this one person and no one else. Do not explain it. Answer with JSON only, on one line.`;
/** Put a work someone made into words, from the same memories the rough form was made of. */
export function workTask(w: World, x: Work): Task<Extract<Incoming, { k: 'work' }>> | undefined {
  const M = w.ext.mind!, c = w.cById.get(x.by), m = mindOf(w, x.by);
  if (!c || !m) return undefined;
  const mem = x.from.map((id) => m.ep.find((e) => e.id === id)?.txt).filter((t): t is string => !!t);
  if (mem.length < 2) return undefined;
  const folk = new Set([...(w.sById.get(c.home)?._res ?? []).map((o) => o.name), c.name, c.surname, ...x.from.flatMap((id) => m.ep.find((e) => e.id === id)?.txt.match(/\b\p{Lu}[\p{L}’'-]+/gu) ?? [])]);
  return {
    build: () => (x.voice === 'model' || !w.cById.has(x.by) ? undefined : {
      system: MAKE, temperature: 0.9, maxTokens: 320,
      user: `${self(w, m, c)}\n\nYou have made ${WORK_TEXT[x.k]}${x.to !== undefined ? ` for ${nameOf(w, x.to)}` : ''}, out of ${BENT[x.bent].name}. What it comes from:\n${mem.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\nIts rough form, called “${x.title}”:\n${x.txt}\n\nGive it its words, and a short title.`,
      schema: { type: 'object', additionalProperties: false, required: ['title', 'text'], properties: { title: sentence(60), text: { type: 'string', maxLength: 1200 } } },
    }),
    read: (j) => {
      const r = j as Record<string, unknown>, txt = str(r.text).trim(), title = str(r.title).trim().replace(/^["“]|["”]$/g, '');
      if (txt.length < 30) return { no: 'it was empty' };
      if (title.length < 2 || title.length > 60) return { no: 'it had no title' };
      const no = wrong(w, c, txt, title); if (no) return { no };
      // a name must be one of the town's or the maker's own; a number, one they had
      const body = txt.replace(/(^|[.!?…:;/\n]["”’]?\s*|["“‘]\s*)\p{Lu}/gu, (y) => y.toLowerCase());
      for (const y of body.match(/\b\p{Lu}[\p{L}’'-]+/gu) ?? []) if (!folk.has(y.replace(/[’']s$/, '')) && !/^(I|God|Gods)$/.test(y)) return { no: `it named “${y}”, whom they do not know` };
      const given = new Set(mem.join(' ').match(/\d+/g) ?? []);
      for (const n of txt.match(/\d+/g) ?? []) if (!given.has(n)) return { no: `it made up a number (${n})` };
      void M;
      return { ok: { k: 'work', id: x.id, txt: txt.replace(/\n+/g, ' / ').replace(/\s+/g, ' ').slice(0, 1400), title } };
    },
  };
}

// ─── finding out ─────────────────────────────────────────────────────────────
/** How someone means to learn whether a view of theirs is so, from what they can truly do and gauge. Often, nothing would show it. */
export function testTask(w: World, who: number, own: number, rnd: () => number): Task<Extract<Incoming, { k: 'try' }>> | undefined {
  const M = w.ext.mind!, c = w.cById.get(who), m = mindOf(w, who), o = ownOf(M, own);
  if (!c || !m || !o) return undefined;
  let x: ReturnType<typeof tests>, O: number | undefined;
  return {
    build: () => {
      if (!w.cById.has(who)) return undefined;
      O = choices(w, M, m, c, rnd).who; x = tests(w, m, c, rnd, O, o.txt);
      if (!x.by.size || !x.on.size) return undefined;
      return {
        system: TEST, temperature: 0.3, maxTokens: 110,
        user: `${self(w, m, c)}\n\nYour idea: “${o.txt}”\nIt came from: ${o.basis.map((b) => clip(b.txt, 120)).join('; ')}.\n\nThings you could watch: ${[...x.on.keys()].join('; ')}; nothing here would show it.\nThings you could do meanwhile: ${[...x.by.keys()].join('; ')}.`,
        schema: { type: 'object', additionalProperties: false, required: ['reason', 'watch', 'by', 'expect'], properties: { reason: sentence(140), watch: { enum: ['nothing here would show it', ...x.on.keys()] }, by: { enum: [...x.by.keys()] }, expect: { enum: ['more', 'less', 'same'] } } },
      };
    },
    read: (j) => {
      const r = j as Record<string, unknown>, did = x.by.get(str(r.by)), gauge = x.on.get(str(r.watch)), expect = r.expect;
      if (!gauge) return { no: 'nothing they could watch would show it' };
      if (!did || (expect !== 'more' && expect !== 'less' && expect !== 'same')) return { no: 'it was no trial' };
      return { ok: { k: 'try', who, own, act: { k: 'trial', did, gauge, expect, days: did === 'fallow' ? 30 : 12, who: did === 'visit' || gauge === 'warmth' ? O : undefined } } };
    },
  };
}

// ─── the director ────────────────────────────────────────────────────────────
export interface Note { t: number; what: 'muse' | 'open' | 'turn' | 'after' | 'try' | 'close' | 'work'; who: number; ok: boolean; why?: string; barred?: string; conv?: number; made?: number[]; act?: Act; ms?: number }
interface Talk { v: Conversation; misses: number; due: number[]; busy: boolean; asked: boolean; warn?: string; warned?: number }

/**
 * Chooses whose mind the model serves next: a talk under way first, then those who came
 * away from one, then whoever something has happened to, or who has waited longest.
 * Everything is asked for between two days and applied between two days.
 */
export class Cognition {
  watch = new Set<number>();
  /** The hour shown on the clock, to stamp what is said. */
  hour: () => number = () => 12;
  talksAtOnce = 1; // each one more makes every talk slower by as much
  on = true;
  private ready: (() => void)[] = [];
  private talks: Talk[] = [];
  private last = new Map<number, number>();
  private pending = new Set<number>();
  constructor(private w: World, readonly service: MindService, private note: (n: Note) => void = () => {}, private rnd: () => number = Math.random) {}

  update() {
    const w = this.w, M = w.ext.mind;
    if (!M?.life || w.midTick) return;
    for (const f of this.ready.splice(0)) f();
    const outside = (v: Conversation) => v.a <= 0 || v.a === w.ext.player?.cit;
    for (const v of M.convs) if (v.live && v.kind === 'own' && !this.talks.some((t) => t.v === v)) this.talks.push({ v, misses: 0, due: [], busy: false, asked: false });
    // while days run too fast for it, only someone the player is speaking with still thinks
    for (const t of this.talks) if (this.on || outside(t.v)) this.follow(t);
    this.talks = this.talks.filter((t) => t.v.live || t.due.length || t.busy);
    // opening a gathering's talk asks nothing of the model, so it need not wait for it to be idle
    if (this.on && this.assemble()) { /* a gathering's talk begun */ }
    else if (this.on && this.service.idle && !this.invite() && !this.giveWords()) this.think();
  }
  /** Something someone made lately, still in its rough form: the model gives it words, now and then, when nothing else waits. */
  private worded = new Set<number>();
  private giveWords(): boolean {
    const w = this.w, M = w.ext.mind!;
    if ((w.tick + this.worded.size) % 3 !== 0) return false; // thoughts and talk come first
    const x = (M.works ?? []).find((y) => y.voice === 'rules' && y.lost === undefined && w.tick - y.t < 10 && !this.worded.has(y.id) && w.cById.has(y.by));
    if (!x) return false;
    this.worded.add(x.id);
    const t = workTask(w, x);
    if (!t) return false;
    this.service.ask({ kind: 'after', fresh: true, ...t, patience: 60_000, done: (r) => this.ready.push(() => void this.put(r, 'work', x.by)), lapse: (why) => this.ready.push(() => this.fail('work', x.by, why)) });
    return true;
  }
  /** People gathered today talk among themselves, several at once: one such talk at a time. */
  private assembled = new Set<string>();
  private groupsAt = -1;
  private groups: ReturnType<typeof groupsToday> = [];
  private assemble(): boolean {
    const w = this.w, M = w.ext.mind!, h = this.hour();
    // a gathering lasts its day: its talk may begin beside one other already under way, not wait for it
    if (h < 7 || h >= 22 || this.talking.length > this.talksAtOnce || this.talking.some((v) => v.more?.length)) return false;
    if (this.groupsAt !== w.tick) { this.groupsAt = w.tick; this.groups = groupsToday(w, M); }
    for (const x of this.groups) {
      if (this.assembled.has(x.key) || [x.a, x.b, ...x.more].some((id) => this.pending.has(id) || liveTalk(M, id) || isPlayer(w, w.cById.get(id)!))) continue;
      this.assembled.add(x.key);
      if (this.assembled.size > 300) this.assembled = new Set([...this.assembled].slice(-100));
      if (this.put({ k: 'open', a: x.a, b: x.b, more: x.more, gather: x.gather, scene: x.scene, why: x.why, subj: x.subj, refs: x.refs, h }, 'open', x.a).ok) return true;
    }
    return false;
  }
  /** A reason from their lives to seek someone out today: a talk begins with no thought asked for. One a day each. */
  private invited = new Set<string>();
  private invite(): boolean {
    const w = this.w, M = w.ext.mind!, h = this.hour();
    if (h < 8 || h >= 21 || this.talking.length >= this.talksAtOnce) return false;
    for (const x of M.invites ?? []) {
      const key = `${w.tick}:${x.a}:${x.b}`;
      const ca = w.cById.get(x.a);
      if (!ca || this.invited.has(key) || isPlayer(w, ca) || this.pending.has(x.a) || this.pending.has(x.b)) continue;
      this.invited.add(key);
      if (this.invited.size > 500) this.invited = new Set([...this.invited].slice(-200));
      if (this.put({ k: 'open', a: x.a, b: x.b, why: x.why, subj: x.subj, refs: x.refs, h }, 'open', x.a).ok) return true;
    }
    return false;
  }
  /** Talks under way now. */
  get talking(): Conversation[] { return this.talks.filter((t) => t.v.live).map((t) => t.v); }
  close() { this.on = false; this.ready = []; this.service.close(); }

  private put(r: Incoming, what: Note['what'], who: number, conv?: number): Applied {
    const a = submit(this.w, r);
    this.note({ t: this.w.tick, what, who, ok: a.ok, why: a.why, barred: a.barred, conv: a.conv?.id ?? conv, made: a.made, act: 'act' in r ? r.act : undefined, ms: this.service.stats.lastMs });
    return a;
  }
  private fail(what: Note['what'], who: number, why: string, conv?: number) { this.note({ t: this.w.tick, what, who, ok: false, why, conv, ms: this.service.stats.lastMs }); }

  private follow(t: Talk) {
    const w = this.w, v = t.v;
    if (t.busy) return;
    if (v.live) {
      const lastWho = v.lines[v.lines.length - 1]?.who;
      if (lastWho === undefined && (v.a <= 0 || w.ext.player?.cit === v.a)) return; // the player has yet to speak
      const outside = v.a <= 0 || w.ext.player?.cit === v.a;
      let who = lastWho === undefined ? v.a : lastWho === v.b ? v.a : v.b;
      if (v.c !== undefined && lastWho !== v.c && v.lines[v.lines.length - 2]?.who !== v.c && this.rnd() < 0.5) who = v.c;
      if (v.more?.length && lastWho !== undefined) who = this.next(v, lastWho) ?? who;
      if (outside && who === v.a) return; // it is the player's turn
      const j = !outside ? this.intruder(t) : undefined;
      if (j !== undefined) who = j;
      const task = turnTask(w, v, who, this.rnd, t.warned === v.lines.length ? t.warn : undefined);
      if (!task) { this.end(t, 'one of them was gone'); return; }
      t.busy = true;
      const near = this.watch.has(v.a) || this.watch.has(v.b);
      // saying again what was said counts double: a second time and the talk is over, rather than asking a third
      const miss = (why: string) => { t.busy = false; this.fail('turn', who, why, v.id); t.misses += /said already/.test(why) ? 2 : 1; if (v.live && t.misses >= 3) this.end(t, /said already/.test(why) ? 'there was nothing more to say' : 'the words ran out'); };
      this.service.ask({
        kind: outside ? 'player' : near ? 'followed' : 'talk', fresh: true, ...task,
        done: (r) => this.ready.push(() => {
          const a = this.put({ ...r, h: this.hour() }, 'turn', who, v.id), said = /had no ground to say “(.*)”/.exec(a.why ?? '');
          t.busy = false;
          if (a.ok) t.misses = 0;
          else if (said && t.warned !== v.lines.length) { t.warn = said[1]; t.warned = v.lines.length; } // told so, they try once more
          else if (v.live && ++t.misses >= 3) this.end(t, 'the words ran out');
        }),
        lapse: (why) => this.ready.push(() => miss(why)),
      });
      return;
    }
    if (!t.asked) { t.asked = true; t.due = v.lines.length > 1 ? talkers(v).filter((x) => x > 0 && x !== w.ext.player?.cit && !v.after?.includes(x)) : []; }
    const who = t.due.shift();
    if (who === undefined) return;
    const task = afterTask(w, v, who, this.rnd);
    if (!task) return;
    t.busy = true;
    this.service.ask({ kind: 'after', fresh: true, ...task, done: (r) => this.ready.push(() => { t.busy = false; const a = this.put(r.after, 'after', who, v.id); if (a.ok && r.test) this.test(who, a); }), lapse: (why) => this.ready.push(() => { t.busy = false; this.fail('after', who, why, v.id); }) });
  }
  /** They want to find out for themselves: ask how, and let the engine say whether that can be done. */
  private test(who: number, a: Applied) {
    const M = this.w.ext.mind!, own = a.made?.find((i) => ownOf(M, i)?.k === 'view'), t = own !== undefined ? testTask(this.w, who, own, this.rnd) : undefined;
    if (t) this.service.ask({ kind: 'after', fresh: true, ...t, patience: 60_000, done: (r) => this.ready.push(() => void this.put(r, 'try', who)), lapse: (why) => this.ready.push(() => this.fail('try', who, why)) });
  }
  private end(t: Talk, why: string) { if (t.v.live) this.put({ k: 'close', conv: t.v.id, why }, 'close', t.v.a, t.v.id); }

  /** In a group, who speaks next: one named, one answered back, one who has said little, one it touches. */
  private next(v: Conversation, lastWho: number): number | undefined {
    const w = this.w, last = v.lines[v.lines.length - 1]?.txt ?? '', about = bentIn(`${v.subj ?? ''} ${last}`, 1);
    const L = talkers(v).filter((x) => x !== lastWho && x > 0 && !v.gone?.includes(x) && w.cById.has(x) && !isPlayer(w, w.cById.get(x)!));
    if (!L.length) return undefined;
    const wt = L.map((x) => {
      const nm = w.cById.get(x)!.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), m = mindOf(w, x);
      return (new RegExp(`\\b${nm}\\b`).test(last) ? 5 : 1) * (v.lines[v.lines.length - 2]?.who === x ? 1.5 : 1) / (1 + v.lines.filter((l) => l.who === x).length) * (about && m && heldBents(m).some((b) => b.k === about) ? 2 : 1);
    });
    let r = this.rnd() * wt.reduce((a, b) => a + b, 0);
    for (let i = 0; i < L.length; i++) if ((r -= wt[i]) <= 0) return L[i];
    return L[L.length - 1];
  }
  /** Now and then someone standing close cannot help but join in. */
  private intruder(t: Talk): number | undefined {
    const w = this.w, M = w.ext.mind!, v = t.v;
    if (v.c !== undefined || v.more?.length || v.lines.length < 2 || v.lines.length > LINES - 4 || t.misses || this.rnd() > 0.12) return undefined;
    const s = w.sById.get(v.set), b = w.cById.get(v.b);
    if (!s || !b) return undefined;
    return M.minds.find((x) => { const o = w.cById.get(x.id); return x.awake && x.id !== v.a && x.id !== v.b && o && o.home === v.set && !isPlayer(w, o) && present(w, o, s) && near(o, b, 2.2) && o.traits.soc + o.traits.cur > 1 && !liveTalk(M, x.id); })?.id;
  }

  private think() {
    const w = this.w, M = w.ext.mind!;
    let best: Mind | undefined, bv = 0.5;
    for (const m of M.minds) {
      const c = w.cById.get(m.id);
      if (!m.awake || !c || isPlayer(w, c) || this.pending.has(m.id) || liveTalk(M, m.id)) continue;
      const s = w.sById.get(c.home);
      if (!s || !present(w, c, s)) continue;
      const since = w.tick - (this.last.get(m.id) ?? w.tick - 8);
      const fresh = m.ep.reduce((a, e) => Math.max(a, w.tick - e.t <= since && e.k !== 'talk' ? e.w : 0), 0);
      if (fresh < 0.15 && since < 12 && !this.watch.has(m.id)) continue; // nothing new has happened to them: no new thought is worth asking for
      const v = since / 6 + (since > 0 ? fresh : 0) + c.traits.cur * 0.4 + this.rnd() * 0.5 + (this.watch.has(m.id) ? 1.5 : 0) - (since < 1 ? 3 : 0);
      if (v > bv) { bv = v; best = m; }
    }
    if (!best) return;
    const m = best, id = m.id, task = museTask(w, m, this.rnd);
    this.last.set(id, w.tick);
    if (!task) return;
    this.pending.add(id);
    this.service.ask({
      kind: 'muse', fresh: true, ...task, patience: 45_000,
      done: (r) => this.ready.push(() => {
        this.pending.delete(id);
        const a = this.put(r.muse, 'muse', id);
        if (a.ok && r.test) this.test(id, a);
        // a thought that held is worth taking to someone, if there is room for another talk
        const h = this.hour();
        if (a.ok && r.go && h >= 6 && h < 21.5 && this.talking.length < this.talksAtOnce) this.put({ k: 'open', a: id, b: r.go.to, why: r.muse.thought, subj: r.go.subj, refs: r.muse.refs, h: this.hour() }, 'open', id);
      }),
      lapse: (why) => this.ready.push(() => { this.pending.delete(id); this.fail('muse', id, why); }),
    });
  }
}
