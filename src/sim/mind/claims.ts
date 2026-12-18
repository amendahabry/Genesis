// ─── The Living Mind: what a person has grounds to say ───────────────────────
// Every sentence someone says is sorted by what it claims and what it rests on:
//   seen, lived   something they saw or went through themselves
//   told, rumor   something they were told (a rumor: by someone they hardly trust, or barely believe)
//   inferred      a guess or reasoning that builds on what they know
//   guess         a guess, hope, fear or question that builds on nothing in particular
//   opinion       a general view of how things are ("silver does not make seeds grow")
//   unsure        their own unproven view, stated as though it were so
//   misremembered a faded memory told wrongly: only a memory that has faded may be
//   lie           a falsehood they have reason to tell (a secret they keep)
//   unfounded     a particular fact that nothing in their mind supports
// Only `unfounded` is refused. Everything else stands as what that person believes or
// says, with its ground; none of it is ever taken as true by the world.
//
// The check reads words, not meaning: it compares the content words of a claim with
// the person's memories, beliefs, surroundings and what was said to them. It is cheap
// and deterministic, and errs both ways; tools/claim-audit.ts measures how often.

import { talkers } from './types';
import type { World } from '../world';
import type { Citizen } from '../types';
import { loreOf, nameOf } from './mind';
import { stems, surround } from './own';
import { tell } from './words';
import { trialText } from './life';
import type { Conversation, Mind, MindState } from './types';

export const CLAIM_KINDS = ['seen', 'lived', 'told', 'rumor', 'inferred', 'guess', 'opinion', 'unsure', 'misremembered', 'lie', 'unfounded'] as const;
export type ClaimKind = (typeof CLAIM_KINDS)[number];
/** One sentence of something said, what kind of claim it is and what it rests on. */
export interface Claim { s: string; k: ClaimKind; ref?: string; from?: number; fit: number }

/** A thing in someone's mind a claim could rest on. `fade`: how far the memory has faded, 0 fresh .. 1 nearly gone. */
export interface Source { ref: string; txt: string; k: 'seen' | 'lived' | 'told' | 'rumor' | 'own' | 'idea' | 'heard-guess'; from?: number; fade: number; age?: number }

/** Everything in one mind that something said could rest on, each with how it was come by. */
export function sources(w: World, M: MindState, m: Mind, c: Citizen, conv?: Conversation, trust: (id: number) => number = () => 0.5): Source[] {
  const out: Source[] = [];
  for (const e of m.ep) {
    const k = e.k === 'talk' ? 'told' : e.k === 'thought' ? 'own' : e.k === 'deed' ? 'lived' : e.k === 'trial' ? 'seen' : e.who.includes(c.id) ? 'lived' : 'seen';
    out.push({ ref: `e${e.id}`, txt: e.txt, k, from: e.k === 'talk' ? e.who[0] : undefined, fade: Math.max(0, Math.min(1, 1 - e.w / 0.6)), age: w.tick - e.t });
  }
  for (const b of m.know) {
    const l = loreOf(M, b.i);
    if (!l || b.c < 0.2) continue;
    const told = b.how === 'told' || b.how === 'taught' || b.how === 'read' || b.how === 'raised';
    const k = l.k === 'idea' ? 'idea' : !told ? (b.how === 'lived' ? 'lived' : 'seen') : b.c < 0.5 || (b.from !== undefined && trust(b.from) < 0.35) ? 'rumor' : 'told';
    out.push({ ref: `b${b.i}`, txt: l.k === 'idea' ? l.txt : tell(l, c.id), k, from: b.from, fade: Math.max(0, Math.min(0.8, (w.tick - b.last) / 400)) });
  }
  for (const h of m.heard ?? []) out.push({ ref: `h${h.id}`, txt: h.txt, k: h.vs ? 'rumor' : h.c >= 0.5 ? 'told' : 'rumor', from: h.from, fade: Math.max(0, Math.min(1, (w.tick - h.t) / 120)) });
  // what they keep to themselves is lived; what was confided to them, told
  for (const s of M.secrets ?? []) if (s.by === c.id) out.push({ ref: `x${s.id}`, txt: s.txt, k: 'lived', fade: 0 }); else if (s.knows.includes(c.id)) out.push({ ref: `x${s.id}`, txt: s.txt.replace(/\bI\b/g, nameOf(w, s.by)), k: 'told', from: s.by, fade: 0 });
  for (const p of M.pledges ?? []) if (p.by === c.id || p.to === c.id) {
    const extra = p.k === 'repay' || p.k === 'lend' ? `; ${nameOf(w, p.by)} gave ${p.n ?? ''} coins back to ${nameOf(w, p.to)}` : '';
    out.push({ ref: `q${p.id}`, txt: `${nameOf(w, p.by)} promised to ${p.txt}${extra}${p.st === 'open' ? '' : `; ${p.out ?? p.st}`}`, k: 'lived', fade: 0 });
    // a meeting under way: where they stand is plain to both
    if (p.k === 'meet' && p.at && conv && (p.due === w.tick || p.end === w.tick) && [conv.a, conv.b].includes(p.to) && [conv.a, conv.b].includes(p.by)) out.push({ ref: `q${p.id}`, txt: `we are here at ${p.at.replace(/^(to pray at |down to |to )/, '')} together, as we promised; we came and found each other`, k: 'seen', fade: 0 });
  }
  for (const v of m.views ?? []) { const o = M.own?.find((x) => x.id === v.i); if (o) out.push({ ref: `v${o.id}`, txt: o.txt, k: 'own', fade: 0 }); }
  for (const x of surround(w, M, m, c)) out.push({ ref: x.ref, txt: x.ref === 'n:larder' ? `${x.txt}; my store` : x.ref === 'n:weather' ? `${x.txt}; ${WEATHER_WORDS.filter(([re]) => re.test(x.txt)).map(([, t]) => t).join(', ')}` : x.ref === 'n:season' ? `${x.txt}${/wet/.test(x.txt) ? '; mud, puddles' : /dry/.test(x.txt) ? '; dust' : ''}` : x.txt, k: 'seen', fade: 0 });
  for (const t of m.trials ?? []) out.push({ ref: `e${t.id}`, txt: t.out ?? trialText(w, t), k: t.out ? 'seen' : 'lived', fade: 0 });
  for (const p of m.plans) out.push({ ref: `p${p.id}`, txt: `${p.txt}. ${p.why}. ${p.out ?? ''}`, k: p.out ? 'lived' : 'own', fade: 0 });
  conv?.lines.forEach((l, i) => {
    // each sentence said in this talk is as good as what it was: a guess heard is still a guess
    const S = l.cl ?? [[l.txt, 'told']];
    // (an unfounded sentence is never accepted, so it can be no ground: this matters only when old records are checked again)
    for (const [txt, k] of S) if (k !== 'unfounded') out.push({ ref: `s${i}`, txt, k: l.who === c.id ? 'own' : k === 'guess' || k === 'inferred' || k === 'unsure' ? 'heard-guess' : k === 'opinion' ? 'idea' : 'told', from: l.who === c.id ? undefined : l.who, fade: 0 });
  });
  if (conv?.why && conv.a === c.id) out.push({ ref: 's-', txt: `${conv.why} ${conv.subj ?? ''}`, k: 'own', fade: 0 });
  return out;
}

// a guess, a hope, a fear, a wish, an intention, a question: not a report of how things are
const HEDGE = /\?|\b(maybe|perhaps|might|may|could|would|should|must be|must have|probably|likely|seems?|as if|as though|if|unless|wonder\w*|guess|suppose|fear|afraid|worry|worried|worries|hope|wish|i'll|we'll|i will|we will|i shall|we shall|tomorrow|i (?:do not|don't) (?:trust|like|believe|know|want)|i thought|we thought|(?:we|let us|let's) (?:go|start|begin|walk|gather)\b|(?:is|are) coming|soon|dream\w*|i think|we think|i believe|i doubt|i do not know|i don't know|not sure|who knows|will|shall|going to|let us|let's|i must|we must|i need|we need|i want|i ought|shows?|means?|so that|that is why|because)\b/i;
// a report of what happened or how a particular thing is, as opposed to how things go in general
const PAST = /\b(was|were|had|did|took|taken|sold|left|went|came|saw|seen|found|gave|given|told|said|made|built|ate|eaten|hid|hidden|stole|stolen|fled|died|lost|brought|bought|kept|got|heard|met|knew|fell|ran|grew|began|broke|paid|threw|wore|carried)\b|\b(i|we|he|she|they|you) \p{L}{3,}ed\b/iu;
const PLACE = /\bin the (yard|stores?|granar\p{L}*|barns?|fields?|market|town|road|river|forest|square|huts?|houses?)\b/iu;
const PARTICULAR = /\b(i|my|mine)\b|\bwe (\p{L}+ed|saw|took|found|had|did|went|sold)\b|\bthe (\p{L}+ ){1,2}(is|are|was|were|has|have|had|stands?|lies|lie|holds?)\b|\b(i|we) (see|hear|watch|know)\b/iu;
// words that carry no claim of their own
const FILLER = new Set(['there', 'their', 'yours', 'about', 'other', 'every', 'thing', 'thing', 'somet', 'anyth', 'nothi', 'every', 'peopl', 'perso', 'still', 'alrea', 'other', 'aroun', 'today', 'yeste', 'tomor', 'anymo', 'enoug', 'never', 'alway', 'often', 'agree', 'right', 'wrong', 'think', 'said', 'says', 'tell', 'told', 'know', 'knows', 'speak', 'spoke', 'asked', 'yes', 'true', 'indeed', 'reall', 'reason', 'because', 'thoug', 'thoug', 'maybe', 'perha', 'wonde']);
// words that name the same thing in a small town
const SAME: Record<string, string> = {};
for (const g of ['store stores storeh granar granr barns barn larde cella', 'hungr starv famin', 'grain corn wheat barle seeds', 'sick sickn ill illne fever cough plagu', 'coins coin silve money', 'house home homes hut huts', 'field field soil earth groun lands land', 'rotte rots rot rotti spoil spoil mould moldy', 'eaten eats eating food foods meal meals bread', 'empty bare', 'full fille plent'])
  for (const x of g.split(' ')) SAME[x] = g.split(' ')[0];
const norm = (A: Set<string>) => new Set([...A].map((x) => SAME[x] ?? x));
const content = (s: string, names: Map<string, number>) => {
  const n = s.replace(/[\p{L}’'-]+/gu, (x) => (names.has(x.replace(/[’']s$/, '')) ? ' ' : x));
  return norm(new Set([...stems(n)].filter((x) => !FILLER.has(x))));
};
/** What share of a claim's content words one text holds. A claim of one or two words must be held whole. */
const cover = (A: Set<string>, txt: string) => {
  if (!A.size) return 1;
  const B = norm(stems(txt)); let n = 0; for (const x of A) if (B.has(x)) n++;
  return A.size <= 2 && n < A.size ? n / A.size / 2 : n / A.size;
};
// a claim to have seen or done it oneself, or to repeat someone's words
const WITNESSED = /\b(i|we) (saw|see|seen|watched|watch|found|noticed|counted|looked)\b|\b(i|we) have (seen|watched|found)\b/i;
const QUOTED = /\b(\p{Lu}\p{L}+) (says|said|told me|tells me|thinks)\b/u;

/** The words people use for the weather they can see, so that saying it in their own way counts as having seen it. */
const WEATHER_WORDS: [RegExp, string][] = [
  [/sky is clear/, 'clear sky, bright, blue, sun shining, sunny, cloudless'], [/clouds come and go/, 'clouds, clearing, sun and shade, passing clouds'],
  [/grey and low/, 'grey, dark, dull, overcast, heavy clouds, gloomy'], [/raining/, 'rain, wet, drops, puddles, soaked, downpour'], [/thunder/, 'thunder, storm, lightning'],
  [/snow/, 'snow, white, flakes, cold'], [/still/, 'still, calm, quiet, no wind'], [/breeze/, 'breeze, wind, air moving, light wind'], [/strong wind/, 'strong wind, gusts, blowing hard, roaring, howling, loud'],
];
const KIND: Record<Source['k'], ClaimKind> = { seen: 'seen', lived: 'lived', told: 'told', rumor: 'rumor', own: 'unsure', idea: 'opinion', 'heard-guess': 'rumor' };

/**
 * Sort what someone says into claims, each with its ground.
 * `names`: the names of people (with their ids) and places (0) this speaker may use; they carry no claim of their own.
 * `secret`: something they keep from others; a denial or a story to hide it is a lie they have reason to tell.
 */
export interface Self { food: number; hungry: boolean; sick: boolean; coins: number }
export const selfOf = (c: Citizen): Self => ({ food: c.food, hungry: c.hunger > 0.35, sick: c.disease > 0, coins: c.wealth });
const OWN = /^(yes,?\s*|no,?\s*|but\s*|and\s*)?((my|our) (own )?(house|home|hut|store|food|larder|walls?|roof|hands?|back|feet|legs?|arms?|eyes|belly|bellies|stomach|bones|head|knees?|body|field|crops?|work|trade|tools?|children|family|wife|husband|son|daughter|mother|father)\b|(i am|i'm|i feel|i was|we are|i have|i work|i ate|i eat|i slept|i sleep)\b|i (always |often |usually |still |do )?(stay|go|pray|walk|keep|tend|cook|carry|fish|hunt|dig|cut|mend|wake|rise|sit|rest|wait|try|know how|remember)\b|(i|we) (have )?(never|not|hardly) (seen|heard|been|met|known|had)\b|it (has been |is )?weigh\w* on me|i (give|offer|owe|lend|will give|can give|will lend|can lend) you\b)/i;
/** Said to the listener about them or what they said: "You look tired", "You have it right". A view, not a report. */
const LAUGH = /^(ha(ha)*|heh|oh|ah),?\s*/i;
const SOCIAL = /^(good (morning|evening|day|night|health)|thank(s| you)\b|i (jest|was jesting|am jesting|only jest)|well met|greetings|farewell|go well|peace be|rest well|sleep well)\b/i;
const BODY = /\b(on|in) my (back|chest|shoulders?|head|hands?|bones|heart|belly|legs?|arms?|feet|neck)\b/i;
const TO_YOU = /^(yes,?\s*|no,?\s*|but\s*|and\s*|so\s*|well,?\s*)?(you|your words)( (look|seem|sound|are|have|speak|talk|say|mean|think|know|ask|always|never)\b(?! (seen|been|told|heard|gone|taken|sold|given)\b))/i;
/** Where something said of oneself plainly is not so, what it is that is not. */
function against(s: string, me: Self): string | undefined {
  const empty = /\b(empty|gone|nothing left|no food|little left|nearly out|almost out)\b/i, full = /\b(full|plenty|enough to eat|more than enough)\b/i;
  if (/\b(house|home|store|food|larder)\b/i.test(s)) { if (empty.test(s) && me.food > 10) return 'their house has food put by'; if (full.test(s) && me.food < 2) return 'their house is nearly bare'; }
  if (/\b(hungry|starving|famished)\b/i.test(s) && !/\bnot\b/i.test(s) && !me.hungry && me.food > 5) return 'they are not hungry';
  if (/\b(sick|ill|fever)\b/i.test(s) && /\b(i am|i'm|i feel)\b/i.test(s) && !/\bnot\b/i.test(s) && !me.sick) return 'they are not sick';
  if (/\b(no (coins|money|silver)|not enough (money|silver|coins)|poor)\b/i.test(s) && me.coins > 60) return 'they have coins enough';
  return undefined;
}

export function claimsOf(txt: string, src: Source[], names: Map<string, number>, secret?: string, trust?: (id: number) => number, self?: Self): Claim[] {
  const out: Claim[] = [];
  // each clause on its own: “I watched the sick, and now the land gives less” is two claims
  for (const raw of (txt.match(/[^.!?…]+[.!?…]*["”’]?/g) ?? []).flatMap((x) => (/\?/.test(x) ? [x] : x.split(/, but |, and |; /)))) {
    const s = raw.trim();
    if (!s) continue;
    const A = content(s, names);
    const best = src.map((x) => ({ x, f: cover(A, x.txt) })).sort((a, b) => b.f - a.f);
    const top = best[0], two = best.length > 1 ? cover(A, `${best[0].x.txt} ${best[1].x.txt}`) : top?.f ?? 0;
    const at = (k: ClaimKind, b = top) => out.push({ s, k, ref: b?.x.ref, from: b?.x.from, fit: Math.round((b?.f ?? 0) * 100) / 100 });
    // a denial of what they keep to themselves: a lie with a reason, from who they are and what they hide
    if (secret) { const core = secret.split(/, /)[0]; if (Math.max(cover(A, secret), cover(content(core, names), s)) >= 0.5 && polarity(s) !== polarity(core)) { at('lie'); continue; } }
    // someone named said so: then it must be something that person said, to them or before them
    const q = QUOTED.exec(s);
    if (q && names.has(q[1])) {
      const said = s.slice(q.index + q[0].length), Q = content(said, names);
      const by = src.map((x) => ({ x, f: cover(Q, x.txt) })).filter((b) => b.f >= 0.6 && (b.x.from === names.get(q[1]) || ((b.x.k === 'told' || b.x.k === 'rumor' || b.x.k === 'heard-guess') && b.x.txt.includes(q[1])))).sort((a, b) => b.f - a.f)[0];
      if (by) at(by.x.k === 'heard-guess' ? 'rumor' : 'told', by); else at('unfounded');
      continue;
    }
    // their own body, home and work: theirs to speak of, unless it plainly is not so
    // "But Ri, I have never ...": the person spoken to, named, is no part of the claim
    const v = /^((?:[Bb]ut|[Aa]nd|[Ss]o|[Yy]es|[Nn]o|[Ww]ell)\s*,?\s*)?(\p{Lu}\p{L}+),\s*/u.exec(s), t = (v && names.has(v[2]) ? (v[1] ?? '') + s.slice(v[0].length) : s).replace(LAUGH, '');
    // a greeting, thanks, a jest: no claim about the world at all
    if (SOCIAL.test(t)) { at('opinion'); continue; }
    // how their own body feels: theirs to say
    if (BODY.test(t) && !WITNESSED.test(t)) { at('lived'); continue; }
    if (TO_YOU.test(t) && !PAST.test(t.replace(TO_YOU, ''))) { at('opinion'); continue; }
    // "The cold bites harder when the belly is empty": how things go, not a report of what happened
    if (/\bwhen(ever)?\b/i.test(t) && !PAST.test(t) && !WITNESSED.test(t)) { at('opinion'); continue; }
    if (OWN.test(t)) { const no = self && against(s, self); at(no ? 'unfounded' : 'lived'); if (no) out[out.length - 1].ref = no; continue; }
    if (HEDGE.test(s)) { at(top && top.f >= 0.34 ? 'inferred' : 'guess'); continue; }
    if (!PAST.test(s) && !PARTICULAR.test(s) && !PLACE.test(s) && ![...s.matchAll(/[\p{L}’'-]+/gu)].some((x, i) => i > 0 && names.has(x[0].replace(/[’']s$/, '')))) { at('opinion'); continue; }
    // seen with one's own eyes: only what they did see or live through will do
    if (WITNESSED.test(s)) {
      const eye = best.find((b) => b.f >= 0.6 && (b.x.k === 'seen' || b.x.k === 'lived'));
      if (eye) { at(KIND[eye.x.k], eye); continue; }
    } else {
      const ok = best.find((b) => b.f >= 0.6 && b.x.k !== 'heard-guess');
      if (A.size === 0 || ok) { at(ok ? KIND[ok.x.k] : 'opinion', ok); continue; }
      // someone else's guess, taken for fact: only by someone who trusts them a great deal
      const g = best.find((b) => b.f >= 0.6 && b.x.k === 'heard-guess' && b.x.from !== undefined && (trust?.(b.x.from) ?? 0) >= 0.7);
      if (g) { at('rumor', g); continue; }
      // two things they know, put together
      if (two >= 0.8 && best.length > 1 && best[1].f >= 0.34 && best[0].x.k !== 'heard-guess' && best[1].x.k !== 'heard-guess') { at('inferred'); continue; }
    }
    // a memory that has faded may come back wrong; a fresh one may not
    const faded = best.find((b) => b.f >= 0.5 && b.x.fade >= 0.5);
    if (faded) { at('misremembered', faded); continue; }
    at('unfounded');
  }
  return out;
}

/** The first claim in something said that nothing in the speaker's mind supports. */
export const unfounded = (cl: Claim[]) => cl.find((x) => x.k === 'unfounded');

// ─── in the engine ───────────────────────────────────────────────────────────
/** The people (with ids) and places (0) one person may name. */
export function namesFor(w: World, M: MindState, m: Mind, c: Citizen, conv?: Conversation): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of w.settlements) out.set(s.name, 0);
  for (const f of w.factions) for (const x of f.name.split(' ')) out.set(x, 0);
  const ids = [...c.rel.keys(), ...Object.keys(m.soc).map(Number), c.spouse, ...c.parents, ...c.children, ...(conv ? talkers(conv) : [])];
  for (const o of w.sById.get(c.home)?._res ?? []) ids.push(o.id);
  for (const id of ids) { const o = id > 0 ? w.cById.get(id) ?? w.archive.get(id) : undefined; if (o) { out.set(o.surname, 0); out.set(o.name, o.id); } }
  void M;
  return out;
}
/** Sort what one person says, here and now, into claims with their grounds. */
export function judge(w: World, M: MindState, m: Mind, c: Citizen, txt: string, conv: Conversation | undefined, trust: (id: number) => number, secret?: string): Claim[] {
  return claimsOf(txt, sources(w, M, m, c, conv, trust), namesFor(w, M, m, c, conv), secret, trust, selfOf(c));
}

// a claim and its opposite: “the stores are full” against “the stores are empty”
const NEG = /\b(not|no|never|nothing|none|empty|gone|less|fewer|bare|lost|dry|cheap)\b|n['’]t\b/gi;
const polarity = (s: string) => (s.match(NEG)?.length ?? 0) % 2;
/** What a listener has of their own that says otherwise: something they saw or lived through, about the same thing. */
export function contradicts(src: Source[], claim: string): Source | undefined {
  // what it is about, leaving aside the words that say which way it is
  const A = new Set([...norm(stems(claim))].filter((x) => !FILLER.has(x) && !['empty', 'full', 'less', 'fewer', 'never', 'nothing', 'cheap', 'dear', 'dry', 'wet'].includes(x)));
  // too little said to set against anything; and promises, debts and what the listener did are the promise-keeping's
  // to judge (a word kept or broken is known from the promise itself), not a matter of having seen otherwise
  const all = [...norm(stems(claim))].filter((x) => !FILLER.has(x));
  if (all.length < 2 || /\b(you|your|yours)\b/i.test(claim)) return undefined;
  // a debt denied, to one who knows it is still owed: that alone of promises and debts is a matter of knowing otherwise
  if (/\b(owe\w*|debt)\b/i.test(claim)) return polarity(claim) === 1 ? src.find((x) => x.ref[0] === 'q' && /promised to repay/.test(x.txt) && !/;[^;]*(kept|broken|let slip|released|died)/.test(x.txt.replace(/; \S+ gave [^;]*/, ''))) : undefined;
  if (/\b(promis\w*|word|lent|lend|coins?|repa\w*|came|come|gave|give|given)\b/i.test(claim)) return undefined;
  const share = (txt: string) => { const B = norm(stems(txt)); let n = 0; for (const x of A) if (B.has(x)) n++; return n / A.size; };
  // when the speaker speaks of themselves, what the listener knows of their own body, purse and home says nothing of it
  const self = /\b(I|my|me|mine|I['’]m)\b/.test(claim);
  const mine = (x: Source) => /^n:(purse|larder|body|home|land)/.test(x.ref) || (x.ref[0] === 'e' && /\bmy (own )?(house|home|hut|store|larder|shelves|purse|coins|field|land|body|back|belly|family)\b/i.test(x.txt));
  // stores, prices, sickness and the land change: what they saw of them weeks ago says nothing against news of today
  const changes = /\b(store|stores|food|grain|price|prices|sick|sickness|ill|field|land|soil|larder|market)\b/i.test(claim);
  return src.find((x) => (x.k === 'seen' || x.k === 'lived') && x.ref[0] !== 'q' && !(changes && (x.age ?? 0) > 12) && !(self && mine(x)) && share(x.txt) >= 0.5 && polarity(x.txt) !== polarity(claim));
}
/** Claims worth keeping when heard: what someone says happened or is so, as opposed to guesses and opinions. */
export const REPORTS: ClaimKind[] = ['seen', 'lived', 'told', 'rumor', 'misremembered', 'lie'];
