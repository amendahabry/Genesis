// ─── The Living Mind: thoughts of their own ──────────────────────────────────
// Where words from a language model become part of someone's mind. A model may offer a
// thought, a question, a view, a line of talk, a memory of a talk, or something to do.
// Each must say what it rests on, and may rest only on what is in that person's mind or
// in front of them today. Claims about the world that they have no ground for are
// refused; opinions are not, however wrong. Nothing here alters the world except by way
// of an intention, a habit or a trial that the engine itself allows and carries out.

import { talkers } from './types';
import { skyOf, talkBents, weatherOf } from './awaken';
import { clamp } from '../../core/util';
import type { World } from '../world';
import type { Citizen } from '../types';
import { adjustRel } from '../citizens';
import { adopt, isPlayer, menu } from './intent';
import { HYP, TOPIC } from './topics';
import { CAP, conceive, feel, fullName, know, loreOf, mindOf, nameOf, remember, social, think, trustMove, trustOf } from './mind';
import { near, present } from './perceive';
import { tell } from './words';
import { REPORTS, contradicts, judge, sources, unfounded } from './claims';
import { bond, talkBonds } from './bonds';
import { canPromise, promise, secretSaid, secretText } from './pledges';
import { GAUGE_TEXT, SIGHTS, barTrial, fits, gauge, give, goAndSee, sway, trialText, turnHabit, type Sight } from './life';
import { ACTIVITIES, EMOTIONS, GAUGES, TOPICS, TRAVELLER, VOICE, type Activity, type Basis, type Conversation, type Emotion, type IntentKind, type Mind, type MindState, type Own, type Topic, type Trial } from './types';

export type Act =
  | { k: 'plan'; plan: IntentKind; who?: number }
  | { k: 'habit'; a: Activity; more: boolean; who?: number }
  | { k: 'look'; at: Sight }
  | { k: 'give'; what: 'food' | 'coins'; who: number }
  | { k: 'trial'; did: Trial['did']; gauge: Trial['gauge']; expect: Trial['expect']; days: number; who?: number };
export interface Offered { txt: string; subj: string }
export const STANCES = ['agree', 'unsure', 'doubt', 'disagree'] as const;
export type Stance = (typeof STANCES)[number];
export type OwnRecord =
  | { k: 'life'; on: boolean }
  | { k: 'muse'; who: number; thought: string; refs: string[]; feel?: Emotion; ask?: Offered; view?: Offered; act?: Act }
  | { k: 'open'; a: number; b: number; why: string; subj: string; refs: string[]; h?: number; more?: number[]; gather?: number; scene?: string }
  | { k: 'turn'; conv: number; who: number; txt: string; refs: string[]; stance?: Stance; subj?: string; end?: boolean; h?: number; promise?: string }
  | { k: 'try'; who: number; own: number; act: Act }
  | { k: 'close'; conv: number; why: string }
  | { k: 'after'; conv: number; who: number; mem: string; warm: number; ask?: Offered; view?: Offered; sway?: { ref: string; up: boolean }; act?: Act };
export interface Done { ok: boolean; why?: string; conv?: Conversation; barred?: string; made?: number[] }

export const LINES = 10; // a talk is over by then, whatever is left to say
const no = (why: string): Done => ({ ok: false, why });
const clean = (s: unknown, max: number): string | undefined => {
  if (typeof s !== 'string') return undefined;
  const t = s.replace(/[\u0000-\u001f\u007f<>{}]/g, ' ').replace(/\s+/g, ' ').trim();
  return t && t.length <= max ? t : undefined;
};

const clipTo = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + '…');

// ─── likeness ────────────────────────────────────────────────────────────────
const DULL = new Set('that this with have what when they them there then than your from been were will would could should about some into more most only very just does much many like before after again still even might must because which where while their these those make makes'.split(' '));
export const stems = (s: string): Set<string> => new Set((s.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((x) => !DULL.has(x)).map((x) => x.slice(0, 5)));
export function alike(a: string, b: string): number {
  const A = stems(a), B = stems(b);
  if (!A.size || !B.size) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  let n = 0; for (const x of A) if (B.has(x)) n++;
  return n / (A.size + B.size - n);
}
/** The share of a line's words that nobody in the talk had said yet: little means going over the same ground. */
export function novelty(v: Conversation, txt: string): number {
  const A = stems(txt), seen = new Set<string>();
  for (const l of v.lines) for (const x of stems(l.txt)) seen.add(x);
  if (!A.size) return 0;
  let n = 0; for (const x of A) if (!seen.has(x)) n++;
  return n / A.size;
}
export const STALE = 0.25;

/** The idea or question in the written catalogue that says the same thing, if one does. */
export function inCatalogue(txt: string, ask: boolean): string | undefined {
  if (ask) { for (const t of TOPICS) for (const q of TOPIC[t].q) if (alike(q, txt) >= 0.5) return t; return undefined; }
  for (const [k, x] of HYP) if (alike(x.h.txt, txt) >= 0.5 || alike(x.h.short, txt) >= 0.6) return k;
  return undefined;
}

const ABOUT: [Topic, RegExp][] = [
  ['soil', /\b(fields?|soil|crops?|harvest|seeds?|weeds?|grain|plough)/i], ['game', /\b(hunt|deer|game\b|tracks?\b|prey|snare)/i], ['forest', /\b(trees?|wood|forest|timber)/i], ['store', /\b(stores?\b|granar|jars?\b|spoil|rot\b|rotting)/i],
  ['sickness', /\b(sick|fever|cough|ill\b|illness|heal|wound)/i], ['hunger', /\b(hunger|hungry|famine|food|eat|meal)/i], ['seasons', /\b(winter|summer|spring|autumn|rain|snow|cold|sun\b|moon|stars?\b|season|weather|wind\b)/i],
  ['death', /\b(death|dead|dies?\b|dying|grave|bury|ghost)/i], ['gods', /\b(gods?\b|pray|spirit\b|shrine|offering|omen|sacred)/i], ['rule', /\b(leader|ruler|rule|chief|obey|council)/i], ['riches', /\b(coins?|rich|poor|wealth|price|market|trade\b)/i],
  ['war', /\b(wars?\b|battle|soldier|fight|army|spear)/i], ['strangers', /\b(stranger|travel|far away|other town|beyond)/i], ['justice', /\b(fair|steal|stole|thief|punish|wrong|justice|robbed)/i], ['kin', /\b(child|mother|father|wife|husband|family|son\b|daughter|marri|friend|love)/i], ['craft', /\b(tools?|craft|skill|hands|work)/i],
];
/** The nearest of the old subjects, for sorting and filtering only. */
export const topicFor = (txt: string): Topic => ABOUT.find(([, re]) => re.test(txt))?.[0] ?? 'kin';

// ─── what is in front of a person today ──────────────────────────────────────
/** Plain facts anyone standing where they stand could see or feel. Keys stay the same; the words say how it is now. */
export function surround(w: World, M: MindState, m: Mind, c: Citizen): Basis[] {
  const s = w.sById.get(c.home), out: Basis[] = [];
  const add = (k: string, txt: string) => out.push({ ref: `n:${k}`, txt });
  if (!s) return out;
  const rain = w.rainAt(c.x, c.y);
  if (M.life) { const S = skyOf(w); add('sky', `The moon is ${S.moon === 'new' ? 'dark' : S.moon === 'full' ? 'full' : S.moon}; ${S.long}${S.comet ? '; a star with a tail hangs in the evening sky' : ''}${S.eclipse ? '; the moon went red and dark tonight' : ''}${S.meet ? '; the red wandering star and the pale one sit side by side, close together' : ''}${S.redNearMoon ? '; the red wandering star is close by the moon' : ''}${S.falling ? '; stars are falling across the sky tonight' : ''}`); }
  if (M.life) { const W = weatherOf(w, s); add('weather', `Today ${W.sky}, and ${W.wind}`); }
  add('season', `It is ${w.season.toLowerCase()}, ${w.tick % 30 < 8 ? 'the start of it' : w.tick % 30 > 22 ? 'nearly over' : 'the middle of it'}${rain < 0.6 ? ', and dry' : rain > 1.2 ? ', and wet' : ''}`);
  add('body', c.disease ? 'I am sick' : c.hunger > 0.35 ? 'I am hungry' : c.health < 0.45 ? 'I am weak and tired' : c.hunger < 0.05 ? 'I have eaten well' : 'I am well enough');
  add('larder', c.food < 2 ? 'There is almost no food in my house' : c.food > 15 ? 'My house has plenty of food put by' : 'My house has some food put by');
  add('purse', c.wealth < 6 ? 'I have almost no coins' : c.wealth > 60 ? 'I have more coins than most' : 'I have a few coins');
  const sick = (s._res ?? []).filter((o) => o.disease && o.id !== c.id);
  if (sick.length) add('sick', sick.length === 1 ? `${sick[0].name} lies sick` : `${sick.length} people here lie sick`);
  if (s.price.food > 1.8) add('market', 'Food is dear at the market'); else if (s.price.food < 0.6) add('market', 'Food is cheap at the market');
  if (s.building) add('site', `They are building a ${s.building.type} in the town`);
  const g = gauge(w, c, 'land', {});
  if (g !== undefined && m.sense.field) add('land', g < m.sense.field * 0.94 ? 'The land I work gives less than when I began on it' : g > m.sense.field * 1.04 ? 'The land I work is better than when I began on it' : 'The land I work is as it was');
  if (c.prof !== 'child' && [c.spouse, ...c.children].every((id) => id < 0 || w.cById.get(id)?.home !== c.home)) add('home', 'No one waits for me at home');
  const by = M.minds.map((x) => w.cById.get(x.id)).filter((o): o is Citizen => !!o && o.id !== c.id && o.home === c.home && near(o, c, 2.2)).slice(0, 2);
  if (by.length) add('by', by.length > 1 ? `${by.map((o) => o.name).join(' and ')} are close by, at their work` : `${by[0].name} is close by, ${WORKING[by[0].prof] ?? 'doing nothing much'}`);
  return out;
}
const WORKING: Record<string, string> = { farmer: 'bent over a field', hunter: 'mending a snare', fisher: 'with wet nets', woodcutter: 'with an axe', craftsman: 'at a bench', merchant: 'counting goods', scholar: 'deep in thought', soldier: 'with a spear', priest: 'at the shrine', miner: 'grey with dust', elder: 'sitting in the sun' };

/** Turn a reference into what it stands for in this mind, or nothing if this mind has no such thing. */
export function ground(w: World, M: MindState, m: Mind, c: Citizen, ref: string, conv?: Conversation): Basis | undefined {
  const id = +ref.slice(1);
  switch (ref[0]) {
    case 'e': { const e = m.ep.find((x) => x.id === id); return e && { ref, txt: e.txt }; }
    case 'b': { const l = know(m, id) && loreOf(M, id); return l ? { ref, txt: l.k === 'idea' ? l.txt : tell(l, c.id) } : undefined; }
    case 'v': { const o = M.own?.find((x) => x.id === id); return o && (m.views?.some((v) => v.i === id) || m.asks?.includes(id)) ? { ref, txt: o.txt } : undefined; }
    case 'n': return surround(w, M, m, c).find((x) => x.ref === ref);
    case 's': return conv?.lines[id] ? { ref, txt: conv.lines[id].txt } : undefined;
  }
  return undefined;
}

// ─── claims ──────────────────────────────────────────────────────────────────
/** Everything a person could draw on when they speak of what has happened. */
export function knownText(w: World, M: MindState, m: Mind, c: Citizen, conv?: Conversation): string {
  const own = (i: number) => M.own?.find((o) => o.id === i)?.txt ?? '';
  return [...m.ep.map((e) => e.txt), ...m.know.map((b) => { const l = loreOf(M, b.i); return l ? (l.k === 'event' ? tell(l, c.id) : l.txt) : ''; }), ...(m.views ?? []).map((v) => own(v.i)), ...(m.asks ?? []).map(own),
    ...surround(w, M, m, c).map((x) => x.txt), ...(conv?.lines.map((l) => l.txt) ?? []), ...(m.trials ?? []).map((t) => t.out ?? ''), ...m.plans.map((p) => `${p.txt}. ${p.why}. ${p.out ?? ''}`)].join('. ');
}
// said as a guess, a fear, a question or a denial: not a report of something that happened
const HEDGE = /\?|\b(if|maybe|perhaps|might|may|could|would|wonder|fear|afraid|worry|think|believe|hope|guess|suppose|dream\w*|as though|as if|like a|when i die|one day|some day|never|nothing|not|no one|will|they say)\b/i;
const CLASSES: [string, RegExp][] = [
  ['a death', /\b(died|dead|killed|murder\w*|buried|mourn\w*|grave|passed away)\b/i], ['a theft', /\b(robb\w*|stole|stolen|thief|thieves|theft)\b/i], ['a wedding', /\b(married|wedding|wed)\b/i],
  ['a birth', /\b(was born|gave birth|newborn)\b/i], ['a sickness', /\b(sick|fever|cough|plague|ill|illness|disease|pox|flux)\b/i], ['a famine', /\b(famine|starv\w*)\b/i], ['a war', /\b(war|battle|raid\w*|army|armies|soldiers came)\b/i],
  ['a disaster', /\b(flood\w*|earthquake|burned down|burnt down|drought|wildfire)\b/i],
];
// said as something seen or told: there must be something like it in their mind
const WITNESS = /\b(?:i|we) (?:saw|heard|watched|met|found)\b(.*)|\b(?:\p{Lu}\p{L}+|he|she|they) (?:said|says|told|asked|tells)\b(.*)/u;
const words = (s: string): string[] => s.match(/[\p{L}’'-]+/gu) ?? [];
const FREE = new Set(['Chief', 'Chieftess', 'Chiefdom', 'Elder', 'King', 'Queen', 'Prince', 'Princess', 'Tribe', 'Mother', 'Father', 'I', 'God', 'Gods', 'Spring', 'Summer', 'Autumn', 'Winter', 'Voice', 'Traveller', 'Yes', 'No', 'Oh', 'Ah', 'Aye']);

/** Why someone has no ground to say this, or undefined if they may say it. Opinions, fears and guesses are theirs to have. */
export function groundless(w: World, M: MindState, m: Mind, c: Citizen, txt: string, conv?: Conversation): string | undefined {
  const known = knownText(w, M, m, c, conv);
  // kin they do not have
  const mine = (re: string) => new RegExp(`\\b(my|our) ((late|own|eldest|youngest|little|old|dear|dead|only|first|older|younger) )?(${re})\\b`, 'i').test(txt);
  if (mine('wife') && !(c.spouse >= 0 && c.sex === 1) && !/\b(married|wife)\b/i.test(known)) return 'has no wife';
  if (mine('husband') && !(c.spouse >= 0 && c.sex === 0) && !/\b(married|husband)\b/i.test(known)) return 'has no husband';
  const kids = c.children.map((id) => w.cById.get(id) ?? w.archive.get(id));
  if (mine('sons?|boys?') && !kids.some((k) => k?.sex === 1)) return 'has no son';
  if (mine('daughters?|girls?') && !kids.some((k) => k?.sex === 0)) return 'has no daughter';
  if (mine('child|children|grandchild|grandchildren|baby') && !kids.length) return 'has no child';
  if (mine('brothers?|sisters?|uncle|aunt|cousins?') && !w.citizens.some((o) => o.id !== c.id && o.parents.some((p) => c.parents.includes(p)))) return 'has no such kin';
  // names they could not know
  const ok = new Set([...words(known), c.name, c.surname, ...(w.fById.get(c.faction)?.name.split(' ') ?? []), ...(w.sById.get(c.home)?.name.split(' ') ?? [])]);
  const people = new Set<string>();
  for (const id of [...c.rel.keys(), ...Object.keys(m.soc).map(Number), c.spouse, ...c.parents, ...c.children, ...(conv ? talkers(conv) : [])]) { const o = id > 0 ? w.cById.get(id) ?? w.archive.get(id) : undefined; if (o) { ok.add(o.name); ok.add(o.surname); people.add(o.name); } }
  const body = txt.replace(/(^|[.!?…:;]["”’]?\s+|["“‘]\s*)\p{Lu}/gu, (x) => x.toLowerCase());
  for (const x of words(body)) { const n = x.replace(/[’']s$|[’']$/, ''); if (/^\p{Lu}\p{Ll}/u.test(n) && !FREE.has(n) && !ok.has(n)) return `knows no one and nowhere called ${n}`; }
  // numbers are facts
  const nums = new Set(known.match(/\d+/g) ?? []);
  for (const n of txt.match(/\d+/g) ?? []) if (!nums.has(n)) return `has no ground for the number ${n}`;
  // things said to have happened
  const K = known.split(/[.!?]+\s/);
  if (conv) K.push(conv.lines.map((l) => `${nameOf(w, l.who)} ${l.txt}`).join(' ')); // a whole talk may be told in one sentence
  for (const s of txt.match(/[^.!?]+[.!?]*/g) ?? []) {
    if (HEDGE.test(s)) continue;
    const seen = WITNESS.exec(s.replace(/\bI (saw|heard|watched|met|found)\b/g, 'i $1'));
    if (seen) {
      // names are left out of the likeness: it is what happened that must be known
      const A = stems((seen[1] ?? seen[2]).replace(/\p{Lu}[\p{L}’'-]+/gu, ' '));
      if (A.size > 1 && !K.some((x) => { const B = stems(x); let n = 0; for (const y of A) if (B.has(y)) n++; return n / A.size >= 0.34; })) return `never ${seen[1] !== undefined ? 'saw or heard' : 'was told'} “${clipTo(s.trim(), 60)}”`;
    }
    for (const [what, re] of CLASSES) {
      if (!re.test(s)) continue;
      const W = new Set(words(s).map((x) => x.replace(/[’']s$/, ''))), named = [...people].find((n) => W.has(n));
      if (what === 'a sickness' && /\b(i am|i feel)\b/i.test(s) && !c.disease) return 'is not sick';
      if (!K.some((x) => re.test(x) && (!named || x.includes(named)))) return `has not heard of ${what}${named ? ` that touched ${named}` : ''}`;
    }
  }
  return undefined;
}

// ─── applying ────────────────────────────────────────────────────────────────
interface Body { c: Citizen; m: Mind }
const bodyOf = (w: World, id: number | undefined): Body | undefined => { if (id === undefined || id <= 0) return undefined; const c = w.cById.get(id), m = mindOf(w, id); return c && m?.awake && !isPlayer(w, c) ? { c, m } : undefined; };
const basisOf = (w: World, M: MindState, P: Body, refs: unknown, conv?: Conversation): Basis[] => (Array.isArray(refs) ? refs : []).filter((x): x is string => typeof x === 'string').slice(0, 4).map((r) => ground(w, M, P.m, P.c, r, conv)).filter((x): x is Basis => !!x);
export const liveTalk = (M: MindState, id: number) => M.convs.find((v) => v.live && talkers(v).includes(id));
export const ownOf = (M: MindState, id: number): Own | undefined => M.own?.find((o) => o.id === id);
const inTalk = (v: Conversation) => talkers(v);

export function offer(w: World, M: MindState, m: Mind, k: 'view' | 'ask', o: Offered, basis: Basis[], conv?: number, by: 'model' | 'rules' = 'model'): number | undefined {
  const txt = clean(o.txt, 220)!, subj = clean(o.subj, 60) ?? 'something';
  const cat = inCatalogue(txt, k === 'ask');
  if (cat) { if (k === 'view') conceive(w, M, m, cat, 0.5); return undefined; } // nothing new: it is one of the common ideas
  const L = (M.own ??= []);
  let x = L.find((y) => y.k === k && alike(y.txt, txt) >= 0.6);
  if (!x) {
    x = { id: M.next++, k, by: m.id, t: w.tick, txt, subj, topic: topicFor(`${subj} ${txt}`), basis, conv, pass: [], st: k === 'ask' ? 'open' : undefined };
    L.push(x);
    if (L.length > 600) L.splice(0, L.length - 600);
    M.feed.push({ id: M.next++, t: w.tick, who: m.id, k: k === 'ask' ? 'question' : 'idea', topic: x.topic, txt, by, basis });
  }
  const id = x.id;
  if (k === 'ask') { const A = (m.asks ??= []); if (!A.includes(id)) { A.push(id); M.n.asked++; } if (A.length > 12) A.shift(); } else if (!m.views?.some((v) => v.i === id)) sway(w, M, m, id, 0.25, conv !== undefined ? 'it came out of talking' : 'it came to me', 'guessed', undefined, conv);
  m.love[x.topic] = Math.min(1, (m.love[x.topic] ?? 0) + 0.06);
  return id;
}

/** Try what they mean to do. Returns why not, if the world or their own state forbids it. */
export function enact(w: World, M: MindState, P: Body, a: Act, why: string, own: number | undefined, conv?: number): string | undefined {
  const { m, c } = P, who = 'who' in a && typeof a.who === 'number' ? a.who : undefined;
  if (a.k === 'plan') {
    const x = menu(w, M, m, c).find((y) => y.k === a.plan && (who === undefined || y.who === undefined || y.who === who));
    if (!x) return 'that cannot be done now';
    const p = adopt(w, M, m, c, { ...x, why, conv });
    return typeof p === 'string' ? p : undefined;
  }
  if (a.k === 'habit') return ACTIVITIES.includes(a.a) ? turnHabit(w, M, m, c, a.a, a.more === true, why, conv, who) : 'that is not a way to spend time';
  if (a.k === 'look') return SIGHTS.includes(a.at) ? goAndSee(w, M, m, c, a.at, conv) : 'that is not something to go and see';
  if (a.k === 'give') return a.what === 'food' || a.what === 'coins' ? give(w, M, m, c, who, a.what, why, conv) : 'that is not something to give';
  if (a.k !== 'trial' || (a.did !== 'watch' && a.did !== 'fallow' && !ACTIVITIES.includes(a.did)) || !GAUGES.includes(a.gauge) || !['more', 'less', 'same'].includes(a.expect)) return 'that is not something they could try';
  if (own === undefined) return 'there is no idea of their own to try';
  const x = { did: a.did, gauge: a.gauge, who, days: Math.round(Number(a.days)) };
  const bad = barTrial(w, m, c, x);
  if (bad) return bad;
  const idea = ownOf(M, own)?.txt ?? '';
  if (!fits(idea, a.gauge)) return `watching ${GAUGE_TEXT[a.gauge]} would not show whether ${low(idea)}`;
  if (m.trials?.some((t) => t.own === own && (t.st === 'doing' || w.tick - t.t < 40))) return 'they are already finding that out, or have lately';
  const t: Trial = { id: M.next++, own, t: w.tick, ...x, expect: a.expect, st: 'doing', why, conv, obs: [], town: [], tile: a.did === 'fallow' || a.gauge === 'land' ? c.workTile : undefined };
  (m.trials ??= []).push(t);
  if (m.trials.length > 12) m.trials.shift();
  M.n.plans++;
  const o = ownOf(M, own);
  think(w, M, m, 'intent', `${trialText(w, t)}${o ? `, to see whether it is so: ${low(o.txt)}` : ''}.`, o?.topic, 'model');
  return undefined;
}

const sayable = (w: World, M: MindState, P: Body, x: Offered | undefined, conv?: Conversation): string | undefined => {
  if (!x) return undefined;
  const t = clean(x.txt, 220);
  return t ? groundless(w, M, P.m, P.c, t, conv) : 'left it empty or said too much';
};
const low = (s: string) => (/^I\b/.test(s) ? s : s[0].toLowerCase() + s.slice(1)).replace(/[.]$/, '');
const latest = (M: MindState, m: Mind) => m.views?.filter((v) => v.c >= 0.35 && ownOf(M, v.i)).sort((a, b) => b.t - a.t)[0]?.i;
const spoken = (v: Conversation, m: Mind) => { for (let i = v.lines.length - 1; i >= 0; i--) for (const b of v.lines[i].basis ?? []) if (b.ref[0] === 'v' && m.views?.some((x) => x.i === +b.ref.slice(1))) return +b.ref.slice(1); return undefined; };

export function applyOwn(w: World, r: OwnRecord): Done {
  const M = w.ext.mind!;
  switch (r.k) {
    case 'life': M.life = r.on === true; return { ok: true };
    case 'muse': return muse(w, M, r);
    case 'open': return openTalk(w, M, r);
    case 'turn': return turn(w, M, r);
    case 'close': { const v = M.convs.find((x) => x.id === r.conv); if (!v?.live) return no('that talk is over'); shut(w, M, v, clean(r.why, 80) ?? 'it ended'); return { ok: true, conv: v }; }
    case 'after': return after(w, M, r);
    case 'try': {
      const P = bodyOf(w, r.who), v = P?.m.views?.find((x) => x.i === r.own), o = v && ownOf(M, r.own);
      if (!P || !o) return no('they hold no such idea');
      const bad = enact(w, M, P, r.act, o.txt, o.id, o.conv);
      if (bad) return no(bad);
      const talk = M.convs.find((x) => x.id === o.conv);
      if (talk) { talk.out.push({ who: r.who, k: 'intent', txt: `${P.c.name} resolved: ${P.m.now.txt}` }); talk.sig = Math.min(1, talk.sig + 0.25); }
      return { ok: true, conv: talk };
    }
  }
  return no('unknown record');
}

function muse(w: World, M: MindState, r: Extract<OwnRecord, { k: 'muse' }>): Done {
  const P = bodyOf(w, r.who), thought = clean(r.thought, 320);
  if (!P) return no('no such mind');
  if (!thought) return no('no thought');
  const basis = basisOf(w, M, P, r.refs);
  if (!basis.length) return no('it rested on nothing they know');
  const bad = groundless(w, M, P.m, P.c, thought) ?? sayable(w, M, P, r.ask) ?? sayable(w, M, P, r.view);
  if (bad) return no(`${P.c.name} ${bad}`);
  think(w, M, P.m, 'reflection', thought, topicFor(thought), 'model');
  const now = P.m.now;
  now.basis = basis; M.feed[M.feed.length - 1].basis = basis;
  P.m.refl.push({ t: w.tick, txt: thought, by: 'model', from: basis.filter((b) => b.ref[0] === 'e').map((b) => +b.ref.slice(1)) });
  if (P.m.refl.length > CAP.refl) P.m.refl.shift();
  P.m.mused = w.tick;
  if (r.feel && EMOTIONS.includes(r.feel)) feel(P.m, r.feel, 0.12);
  const ask = r.ask && offer(w, M, P.m, 'ask', r.ask, basis), view = r.view && offer(w, M, P.m, 'view', r.view, basis);
  const barred = r.act && enact(w, M, P, r.act, thought, view ?? latest(M, P.m));
  P.m.now = now; // the resolve is in the feed; what is on their mind is still the thought
  return { ok: true, barred, made: [ask, view].filter((x): x is number => x !== undefined) };
}

function openTalk(w: World, M: MindState, r: Extract<OwnRecord, { k: 'open' }>): Done {
  const outside = r.a === VOICE || r.a === TRAVELLER || w.ext.player?.cit === r.a;
  const A = outside ? undefined : bodyOf(w, r.a), body = r.a > 0 ? w.cById.get(r.a) : undefined, B = bodyOf(w, r.b);
  if (!outside && !A) return no('no one to speak');
  if (!B || r.a === r.b) return no('no one to speak to');
  const s = w.sById.get(B.c.home), why = clean(r.why, 320), subj = clean(r.subj, 60);
  if (!s || !why || !subj) return no('nothing to speak of');
  if (!present(w, B.c, s) || B.c.jailUntil > w.tick) return no(`${B.c.name} is away`);
  if (body && (body.home !== B.c.home || !present(w, body, s) || body.jailUntil > w.tick)) return no('they are not in the same town today');
  const taken = [r.a, r.b].map((id) => liveTalk(M, id)).filter((v): v is Conversation => !!v);
  if (taken.length && !outside) return no('one of them is already talking');
  let basis: Basis[] = [];
  if (A) {
    basis = basisOf(w, M, A, r.refs);
    if (!basis.length) return no('it rested on nothing they know');
    const bad = groundless(w, M, A.m, A.c, `${why} ${subj}.`); if (bad) return no(`${A.c.name} ${bad}`);
    A.c.tx = B.c.x; A.c.ty = B.c.y; // they walk over
  }
  for (const v of taken) if (v.live) shut(w, M, v, `${nameOf(w, r.a)} came to speak`);
  const v: Conversation = { id: M.next++, t: w.tick, set: s.id, a: r.a, b: r.b, kind: 'own', topic: topicFor(`${subj} ${why}`), why, lines: [], out: [], sig: 0.3, by: 'model', x: B.c.x, y: B.c.y, subj, live: true, basis, after: [] };
  // a gathering: the others there, who are free and in the town, join it
  if (Array.isArray(r.more)) { const more = [...new Set(r.more)].filter((id) => typeof id === 'number' && id !== r.a && id !== r.b && !liveTalk(M, id) && bodyOf(w, id)?.c.home === s.id && present(w, bodyOf(w, id)!.c, s)).slice(0, 4); if (more.length) v.more = more; }
  if (typeof r.gather === 'number' && (M.gatherings ?? []).some((g) => g.id === r.gather)) v.gather = r.gather;
  if (v.more && typeof r.scene === 'string' && clean(r.scene, 300)) v.scene = clean(r.scene, 300);
  M.convs.push(v); if (M.convs.length > CAP.convs) M.convs.shift();
  M.n.convs++;
  return { ok: true, conv: v };
}

function turn(w: World, M: MindState, r: Extract<OwnRecord, { k: 'turn' }>): Done {
  const v = M.convs.find((x) => x.id === r.conv), txt = clean(r.txt, 320);
  if (!v?.live) return no('that talk is over');
  if (!txt) return no('nothing was said');
  if (v.lines.length >= LINES) return no('enough has been said');
  const prev = v.lines[v.lines.length - 1];
  if (prev?.who === r.who) return no('it is not their turn');
  const P = bodyOf(w, r.who), outside = r.who === v.a && !P;
  if (!outside && !P) return no('no such mind');
  const joins = !inTalk(v).includes(r.who);
  if (joins && (v.c !== undefined || !P || P.c.home !== v.set || liveTalk(M, r.who) || !present(w, P.c, w.sById.get(v.set)!))) return no('they are not part of this talk');
  let basis: Basis[] = [], cl: ReturnType<typeof judge> = [];
  if (P) {
    const bad = groundless(w, M, P.m, P.c, txt, v); if (bad) return no(`${P.c.name} ${bad}`);
    cl = judge(w, M, P.m, P.c, txt, v, (o) => trustOf(w, P.m, o), M.life ? secretText(M, r.who) : undefined);
    const u = unfounded(cl); if (u) return no(`${P.c.name} had no ground to say “${clipTo(u.s, 70)}”`);
    basis = basisOf(w, M, P, r.refs, v);
  }
  if (joins) { v.c = r.who; v.out.push({ who: r.who, k: 'news', txt: `${P!.c.name} overheard, and joined in` }); }
  const stance = r.stance && STANCES.includes(r.stance) ? r.stance : undefined;
  const nov = Math.round(novelty(v, txt) * 100) / 100;
  const line = { nov, who: r.who, act: stance ?? (txt.endsWith('?') ? 'ask' : 'say'), txt, basis: basis.length ? basis : undefined, h: typeof r.h === 'number' ? clamp(r.h, 0, 24) : undefined, cl: cl.length ? cl.map((x): [string, typeof x.k] => [x.s, x.k]) : undefined };
  v.lines.push(line);
  hear(w, M, v, line);
  if (P && M.life) {
    secretSaid(w, M, v, r.who, txt);
    // a promise made aloud, one of those the engine offered: anything else is only words
    const to = inTalk(v).find((x) => x !== r.who && x > 0), want = clean(r.promise, 120);
    const o = to !== undefined && want ? canPromise(w, M, P.m, P.c, to, v.id).find((x) => alike(x.txt, want) > 0.6) : undefined;
    if (o) { const p = promise(w, M, P.c, o.p, v.id); if (typeof p !== 'string') v.out.push({ who: r.who, k: 'intent', txt: `${P.c.name} promised to ${p.txt}` }); }
  }
  v.last = w.tick;
  const subj = clean(r.subj, 60);
  if (subj && alike(subj, v.subj ?? '') < 0.3 && topicFor(subj) !== v.topic) { v.out.push({ who: r.who, k: 'news', txt: `The talk turned to ${low(subj)}` }); v.subj = subj; v.topic = topicFor(subj); v.sig = Math.min(1, v.sig + 0.1); }
  if (P) {
    // a view spoken aloud is heard by the others, who take it as far as they trust the speaker
    for (const b of basis) if (b.ref[0] === 'v') {
      const o = ownOf(M, +b.ref.slice(1))!;
      for (const l of inTalk(v)) {
        const Q = l === r.who ? undefined : bodyOf(w, l);
        if (!Q || (o.k === 'view' ? Q.m.views?.some((z) => z.i === o.id) : Q.m.asks?.includes(o.id))) continue;
        o.pass.push({ t: w.tick, from: r.who, to: l, how: 'told', conv: v.id });
        if (o.k === 'view') sway(w, M, Q.m, o.id, (social(w, Q.m, r.who).trust - 0.5) * 0.6, `${P.c.name} said so`, 'told', r.who, v.id);
      }
    }
    if (prev && stance) {
      const d = stance === 'agree' ? 0.25 : stance === 'doubt' ? -0.15 : stance === 'disagree' ? -0.3 : 0;
      for (const b of prev.basis ?? []) if (d && b.ref[0] === 'v' && P.m.views?.some((z) => z.i === +b.ref.slice(1))) sway(w, M, P.m, +b.ref.slice(1), d, d > 0 ? `${nameOf(w, prev.who)} persuaded me` : `I did not believe ${nameOf(w, prev.who)}`, 'told', prev.who, v.id);
      trustMove(w, P.m, prev.who, stance === 'agree' ? 0.015 : stance === 'disagree' ? -0.015 : 0);
      // the one answered feels it: taken up, or spoken against
      const Q = bodyOf(w, prev.who);
      if (Q && (stance === 'agree' || stance === 'disagree')) bond(w, M, Q.m, Q.c, r.who, stance === 'agree' ? 'agreed' : 'disagreed', `${P.c.name} ${stance === 'agree' ? 'agreed with me' : 'spoke against me'} about ${low(v.subj ?? 'it')}`, v.id);
      if (d < 0) v.sig = Math.min(1, v.sig + 0.12);
    }
  }
  // two lines running that add nothing: they are going round in circles, and the talk ends
  const stale = v.lines.length >= 4 && nov < STALE && (v.lines[v.lines.length - 2].nov ?? 1) < STALE;
  // two short agreements running, the second adding little: it is settled, and people part rather than say it again
  const last2 = v.lines.slice(-2), settled = (v.lines.length >= 5 && last2.every((l) => l.act === 'agree' && l.txt.length < 70) && nov < 0.5)
    // or three agreements running, each saying back what the other said: there is no more to it
    || (v.lines.length >= 4 && v.lines.slice(-3).every((l) => l.act === 'agree') && (v.lines[v.lines.length - 2].nov ?? 1) < 0.7 && nov < 0.7);
  // in a group, one who has had enough falls quiet and goes; the rest talk on while two are left
  const group = !!v.more?.length, left = group && r.end === true && talkers(v).filter((x) => !v.gone?.includes(x)).length > 2;
  if (left) { (v.gone ??= []).push(r.who); v.out.push({ who: r.who, k: 'news', txt: `${nameOf(w, r.who)} said no more, and went` }); }
  if ((r.end === true && !left) || v.lines.length >= (group ? LINES + 2 * v.more!.length : LINES) || stale || settled) shut(w, M, v, r.end === true ? `${nameOf(w, r.who)} ended it` : settled ? 'it was settled, and they parted' : stale ? 'they were going over the same ground' : 'there was no more to say');
  return { ok: true, conv: v };
}

function after(w: World, M: MindState, r: Extract<OwnRecord, { k: 'after' }>): Done {
  const v = M.convs.find((x) => x.id === r.conv), P = bodyOf(w, r.who), mem = clean(r.mem, 260);
  if (!v || v.live || v.kind !== 'own') return no('that talk is not over');
  if (!P || !inTalk(v).includes(r.who)) return no('they were not there');
  if (v.after?.includes(r.who)) return no('they have already thought it over');
  if (!mem) return no('nothing was remembered');
  const bad = groundless(w, M, P.m, P.c, mem, v) ?? sayable(w, M, P, r.ask, v) ?? sayable(w, M, P, r.view, v);
  if (bad) return no(`${P.c.name} ${bad}`);
  (v.after ??= []).push(r.who);
  const warm = clamp(Math.round(Number(r.warm) || 0), -2, 2), others = inTalk(v).filter((x) => x !== r.who);
  remember(w, M, P.m, { k: 'talk', txt: mem, v: warm * 0.25, w: 0.35 + Math.abs(warm) * 0.12 + v.sig * 0.2, who: others, topic: v.topic, conv: v.id });
  if (warm) for (const o of others) { if (o > 0) { adjustRel(P.c, o, warm * 4); bond(w, M, P.m, P.c, o, warm > 0 ? 'warmer' : 'colder', clipTo(mem, 80), v.id); } trustMove(w, P.m, o, warm * 0.03); v.out.push({ who: r.who, k: 'rel', txt: `${P.c.name} thinks ${warm > 0 ? 'better' : 'less'} of ${nameOf(w, o)}` }); }
  if (warm) feel(P.m, warm < 0 ? 'anger' : 'joy', Math.abs(warm) * 0.06);
  if (r.sway && typeof r.sway.ref === 'string') {
    const id = +r.sway.ref.slice(1), up = r.sway.up === true, word = `${P.c.name} is ${up ? 'surer' : 'less sure'} that `;
    if (r.sway.ref[0] === 'v' && P.m.views?.some((z) => z.i === id) && ownOf(M, id)) { sway(w, M, P.m, id, up ? 0.25 : -0.3, mem, 'told', others[0], v.id); v.out.push({ who: r.who, k: 'belief', txt: word + low(ownOf(M, id)!.txt), ref: id }); }
    const b = r.sway.ref[0] === 'b' ? know(P.m, id) : undefined, l = b && loreOf(M, id);
    if (b && l?.k === 'idea') { const was = b.c; b.c = clamp(b.c + (up ? (1 - b.c) * 0.2 : -b.c * 0.25), 0.02, 0.97); b.last = w.tick; if ((was >= 0.5) !== (b.c >= 0.5)) M.n.changed++; v.out.push({ who: r.who, k: 'belief', txt: word + l.txt, ref: id }); }
  }
  const from = Math.max(0, v.lines.length - 2);
  const basis: Basis[] = v.lines.slice(from).map((l, i) => ({ ref: `s${from + i}`, txt: `${nameOf(w, l.who)}: ${l.txt}` }));
  const ask = r.ask && offer(w, M, P.m, 'ask', r.ask, basis, v.id), view = r.view && offer(w, M, P.m, 'view', r.view, basis, v.id);
  if (ask !== undefined) v.out.push({ who: r.who, k: 'question', txt: `${P.c.name} came away wondering: ${ownOf(M, ask)!.txt}`, ref: ask });
  if (view !== undefined) v.out.push({ who: r.who, k: 'belief', txt: `${P.c.name} came away thinking: ${ownOf(M, view)!.txt}`, ref: view });
  if (ask !== undefined || view !== undefined) v.sig = Math.min(1, v.sig + 0.12);
  const barred = r.act && enact(w, M, P, r.act, mem, view ?? spoken(v, P.m) ?? latest(M, P.m), v.id);
  if (r.act && !barred) { v.out.push({ who: r.who, k: 'intent', txt: `${P.c.name} ${r.act.k === 'look' || r.act.k === 'give' ? 'acted on it' : 'resolved'}: ${P.m.now.txt}` }); v.sig = Math.min(1, v.sig + 0.25); }
  return { ok: true, conv: v, barred, made: [ask, view].filter((x): x is number => x !== undefined) };
}

/** What was said as so is heard by the others in the talk, each believing it as far as they trust the one who said it. */
function hear(w: World, M: MindState, v: Conversation, line: Conversation['lines'][number]) {
  if (!line.cl || line.who <= 0) return;
  const said = nameOf(w, line.who);
  for (const l of inTalk(v)) {
    const Q = l === line.who ? undefined : bodyOf(w, l);
    if (!Q) continue;
    const src = sources(w, M, Q.m, Q.c, undefined, (o) => trustOf(w, Q.m, o)), H = (Q.m.heard ??= []);
    for (const [s, k] of line.cl) {
      if (!REPORTS.includes(k)) continue;
      const trust = trustOf(w, Q.m, line.who), vs = contradicts(src, s);
      // a lie sounds like something lived through: the listener cannot tell, unless they know better
      let c = clamp(trust * 0.8 + (k === 'seen' || k === 'lived' || k === 'lie' ? 0.15 : k === 'rumor' ? -0.15 : 0), 0.05, 0.95);
      if (vs) {
        // they know better: they saw it otherwise with their own eyes
        c = Math.min(c, 0.12);
        trustMove(w, Q.m, line.who, -0.04);
        bond(w, M, Q.m, Q.c, line.who, 'caught-out', `${said} told me ${low(clipTo(s, 60))}, which I know is not so`, v.id);
        remember(w, M, Q.m, { k: 'talk', txt: `${said} told me ${low(s)}, but I know otherwise: ${low(vs.txt)}`, v: -0.15, w: 0.4, who: [line.who], conv: v.id });
        v.out.push({ who: l, k: 'rel', txt: `${Q.c.name} knew otherwise, and trusts ${said} less` });
      }
      const old = H.find((h) => alike(h.txt, s) > 0.7);
      if (old) { if (!vs && old.from !== line.who) old.c = clamp(old.c + (1 - old.c) * c * 0.5, 0.05, 0.95); continue; } // heard from a second mouth
      H.push({ id: M.next++, t: w.tick, txt: s, from: line.who, conv: v.id, k, c, vs: vs?.ref });
      if (H.length > 40) H.shift();
    }
  }
}

/** A talk is over. Both have met and spoken, whatever they go on to make of it. */
export function shut(w: World, _M: MindState, v: Conversation, why: string) {
  v.live = false; v.fin = why;
  talkBonds(w, _M, v);
  // what the talk was about shows what draws them, and may draw the other a little
  if (_M.life && v.lines.length > 1 && v.b > 0 && v.a > 0) talkBents(w, _M, v.a, v.b, `${v.subj ?? ''} ${v.lines.map((l) => l.txt).join(' ')}`);
  const P = inTalk(v);
  for (const id of P) {
    const m = mindOf(w, id), c = w.cById.get(id);
    if (!m || !c) continue;
    m.spoke = w.tick;
    if (v.lines.length > 1) for (const o of P) if (o !== id) { const S = social(w, m, o); S.n++; S.last = w.tick; S.conv = v.id; if (o > 0) { adjustRel(c, o, 1); bond(w, _M, m, c, o, 'talked', 'we talked', v.id); } }
  }
}

/** Between days: talks no one finished are over, and whoever was left without a memory of one keeps the bare fact. */
export function tidy(w: World, M: MindState) {
  for (let i = M.convs.length - 1; i >= 0 && w.tick - M.convs[i].t < 40; i--) {
    const v = M.convs[i];
    if (v.kind !== 'own') continue;
    if (v.live && w.tick - (v.last ?? v.t) >= 2) shut(w, M, v, 'the day drew on, and they went their ways');
    if (v.live || w.tick - (v.last ?? v.t) < 5 || v.lines.length < 2) continue;
    for (const id of inTalk(v)) {
      const m = mindOf(w, id);
      if (!m || v.after?.includes(id)) continue;
      (v.after ??= []).push(id);
      const o = id === v.a ? v.b : v.a;
      remember(w, M, m, { k: 'talk', txt: `I talked with ${o > 0 ? fullName(w, o) : nameOf(w, o)} about ${low(v.subj ?? 'this and that')}`, v: 0.05, w: 0.3, who: [o], topic: v.topic, conv: v.id });
    }
  }
}
