// ─── The Living Mind: making minds, and what can be done to one ──────────────
// Small operations on one mind: waking it, holding and revising beliefs, storing
// and recalling episodes, feeling, wondering. No function here reads the world's
// truth into a mind; perceive.ts and talk.ts do that, under their own rules.

import { RNG } from '../../core/rng';
import { clamp } from '../../core/util';
import type { World } from '../world';
import { DAYS_PER_YEAR, type Citizen, type Memory } from '../types';
import { temperament } from '../persona';
import { HYP, TOPIC, leaning } from './topics';
import { EMOTIONS, TOPICS, VALUES, ELDERS, TRAVELLER, VOICE, type Belief, type Conversation, type Emotion, type Episode, type How, type Lore, type Mind, type MindState, type Question, type Social, type Thought, type Topic, type ValueKey } from './types';

export const ADULT = 14;
const CAP = { know: 70, ep: 90, qs: 10, plans: 14, refl: 24, feed: 700, convs: 500, lore: 900, docs: 160, log: 6000 };
export { CAP };

export const state = (w: World): MindState | undefined => w.ext.mind;
export function mindOf(w: World, id: number): Mind | undefined {
  const M = w.ext.mind;
  if (!M) return undefined;
  if (!M._by) M._by = new Map(M.minds.map((m) => [m.id, m]));
  return M._by.get(id);
}
export function loreOf(M: MindState, id: number): Lore | undefined {
  if (!M._lore) M._lore = new Map(M.lore.map((l) => [l.id, l]));
  return M._lore.get(id);
}
export const loreByKey = (M: MindState, key: string) => M.lore.find((l) => l.key === key && l.parent === undefined);

/** Draw from the minds' own random stream (saved with them; the world's stream is untouched). */
export function dice<T>(M: MindState, f: (r: RNG) => T): T {
  const r = new RNG(M.rng);
  const out = f(r);
  M.rng = r.state;
  return out;
}

// ─── waking ──────────────────────────────────────────────────────────────────
/** What a person is like at rest, from temperament. Feelings return to this. */
export function baseline(c: Citizen): Record<Emotion, number> {
  const t = c.traits;
  return { joy: clamp(0.25 + (t.soc - 0.5) * 0.2 + (c.happy - 0.5) * 0.5, 0.02, 0.8), sorrow: 0.06, fear: clamp(0.1 + (0.5 - t.str) * 0.1, 0.02, 0.3), anger: clamp(0.06 + (t.agg - 0.5) * 0.2, 0.02, 0.3), wonder: clamp(0.12 + (t.cur - 0.5) * 0.4, 0.02, 0.5), shame: 0.03 };
}

function valuesOf(c: Citizen): Record<ValueKey, number> {
  const t = c.traits;
  const v: Record<ValueKey, number> = {
    family: 0.35 + t.kind * 0.25 + (c.children.length ? 0.15 : 0) + (c.likes === 'family' ? 0.15 : 0),
    freedom: 0.25 + t.cur * 0.35 + t.amb * 0.1,
    order: 0.55 - t.cur * 0.25 + (c.prof === 'soldier' ? 0.15 : 0),
    faith: t.pie * 0.65 + c.faith * 0.25,
    knowledge: t.int * 0.4 + t.cur * 0.3 + (c.likes === 'learning' ? 0.2 : 0),
    wealth: t.amb * 0.5 + (1 - t.kind) * 0.15 + (c.fear === 'poverty' ? 0.2 : 0),
    honour: t.agg * 0.4 + t.amb * 0.2 + (c.likes === 'glory' ? 0.25 : 0),
    fairness: t.kind * 0.6 + 0.1,
  };
  for (const k of VALUES) v[k] = clamp(v[k], 0.02, 0.98);
  return v;
}

const PROF_TOPIC: Record<string, Topic> = { farmer: 'soil', hunter: 'game', woodcutter: 'forest', craftsman: 'craft', merchant: 'strangers', priest: 'gods', scholar: 'seasons', soldier: 'war', fisher: 'seasons', elder: 'kin' };
const LOVE_TOPIC: Record<string, Topic> = { 'the sea': 'strangers', 'the forest': 'forest', 'the land': 'soil', learning: 'seasons', commerce: 'riches', craft: 'craft', faith: 'gods', glory: 'war', family: 'kin', 'city life': 'rule', quiet: 'death' };
const FEAR_TOPIC: Record<string, Topic> = { hunger: 'hunger', war: 'war', plague: 'sickness', poverty: 'riches', 'the gods': 'gods', strangers: 'strangers', solitude: 'death' };

const INHERITED: Topic[] = ['gods', 'death', 'kin', 'justice', 'rule', 'strangers', 'riches', 'war'];
export const MEM_TOPIC: Partial<Record<Memory['k'], Topic>> = { famine: 'hunger', plague: 'sickness', war: 'war', conquered: 'war', lost_kin: 'death', married: 'kin', child: 'kin', robbed: 'justice', attacked: 'justice', helped: 'riches', migrated: 'strangers', founded: 'strangers', disaster: 'gods', blessed: 'gods', cursed: 'gods', friend: 'kin', feud: 'justice', prosperity: 'kin', converted: 'gods', exile: 'justice', jailed: 'justice', crime: 'justice', promoted: 'craft', dream: 'kin', persecuted: 'gods' };

export function wake(w: World, M: MindState, c: Citizen): Mind {
  const had = mindOf(w, c.id);
  if (had) { had.awake = true; return had; }
  const love: Partial<Record<Topic, number>> = {};
  const like = (t: Topic | undefined, x: number) => { if (t) love[t] = Math.min(1, (love[t] ?? 0) + x); };
  like(PROF_TOPIC[c.prof], 0.4); like(LOVE_TOPIC[c.likes], 0.45); like(FEAR_TOPIC[c.fear], 0.3);
  dice(M, (r) => { like(r.pick(TOPICS), 0.3); });
  const m: Mind = {
    id: c.id, since: w.tick, awake: true, emo: baseline(c), val: valuesOf(c), know: [], ep: [], qs: [], plans: [], soc: {}, refl: [], love,
    now: { t: w.tick, txt: '', by: 'rules' }, sense: {}, memT: -1, spoke: w.tick - 20, mused: w.tick,
  };
  M.minds.push(m);
  M._by?.set(c.id, m);
  // what a person already carries: the memories the simulation gave them, not the world's records
  for (const x of c.mem) remember(w, M, m, { k: 'event', t: x.t, txt: inOwnWords(x.txt), v: x.v, w: Math.min(1, x.w), who: x.who !== undefined ? [x.who] : [], topic: MEM_TOPIC[x.k] });
  m.memT = w.tick;
  // what they were raised on: their parents' convictions, if their parents had any
  for (const pid of c.parents) {
    const p = mindOf(w, pid);
    if (!p) continue;
    for (const b of p.know) {
      const l = loreOf(M, b.i);
      if (!l || l.k !== 'idea' || b.c < 0.6 || know(m, l.id)) continue;
      const h = HYP.get(l.key)!.h;
      const c0 = clamp(0.45 + leaning(c, m, h) * 0.6 + (c.traits.cur < 0.5 ? 0.1 : -0.05), 0.15, 0.8);
      pass(w, M, l, pid, c.id, 'raised');
      hold(w, m, l, c0, 'raised', pid);
    }
  }
  // what everyone grows up hearing: a few convictions of the old people, the ones that suited this child
  const old = dice(M, (r) => INHERITED.filter(() => r.chance(0.3)));
  for (const t of old) {
    if (answer(M, m, t, 0.4)) continue;
    const h = dice(M, (r) => r.weighted(TOPIC[t].hyps, (x) => Math.max(0.03, 0.25 + leaning(c, m, x))))!;
    const key = `${t}.${h.id}`;
    const l = loreByKey(M, key) ?? newLore(w, M, { k: 'idea', key, topic: t, txt: h.txt, who: [], nm: [nameOf(w, ELDERS)], by: ELDERS, v: 0, imp: 2 });
    if (!know(m, l.id)) hold(w, m, l, clamp(0.5 + leaning(c, m, h) * 0.5, 0.35, 0.72), 'raised');
  }
  m.now = { t: w.tick, txt: firstThought(c), by: 'rules' };
  return m;
}
function firstThought(c: Citizen) {
  const amb: Record<string, string> = { rule: 'One day they will ask me what to do.', riches: 'I will not be poor when I am old.', mastery: 'I want my work to be spoken of.', found: 'There must be good land no one has named yet.', family: 'I want a full house.', faith: 'I want to live as the gods would have me live.', glory: 'I want my name remembered.', knowledge: 'There is so much that no one can explain to me.', love: 'I would like to be known by someone.', peace: 'A quiet life would be enough.' };
  return amb[c.ambition?.k ?? ''] ?? 'Another day.';
}
/** The simulation writes memories without a subject ("Married Tor"): give them one. */
export function inOwnWords(txt: string) {
  const gone = /^Mourned (.+) \((.+)\)$/.exec(txt);
  if (gone) return `I mourned ${gone[1]}, who died of ${gone[2]}`;
  if (/^(Married|Gave|Became|Began|Lived|Endured|Survived|Suffered|Witnessed|Fell|Helped|Celebrated|Mourned|Saw|Fulfilled|Never|Left|Rose|Took|Fled)\b/.test(txt)) return 'I ' + (txt.startsWith('Never') ? 'n' : txt[0].toLowerCase()) + txt.slice(1);
  if (/^(Beaten|Robbed|Exiled|Imprisoned|Converted|Chosen|Appointed|Dismissed|Called|Fed|Touched|Cursed)\b/.test(txt)) return 'I was ' + txt[0].toLowerCase() + txt.slice(1);
  if (txt.startsWith('Was ')) return 'I was ' + txt.slice(4);
  if (txt.startsWith('Caravan ')) return 'My caravan was ' + txt.slice(8);
  return txt;
}

/** Begin the Living Mind in a settlement: up to `cap` of its adults wake. */
export function awaken(w: World, setId: number, cap = 24): MindState | undefined {
  const s = w.sById.get(setId);
  if (!s) return undefined;
  if (w.ext.mind) return w.ext.mind;
  const M: MindState = {
    v: 1, set: setId, cap: clamp(Math.round(cap), 2, 30), born: w.tick, rng: (w.settings.seed ^ 0x5bd1e995 ^ Math.imul(setId + 1, 2654435761) ^ w.tick) >>> 0,
    next: 1, lastEv: w.events.length ? w.events[w.events.length - 1].id : 0, minds: [], lore: [], convs: [], feed: [], docs: [], log: [], used: {}, proven: [], split: [],
    n: { convs: 0, changed: 0, learned: 0, asked: 0, plans: 0, kept: 0, trials: 0, insights: 0 },
  };
  w.ext.mind = M;
  fill(w, M);
  return M;
}

/** Wake more of the community while there is room: the children of minds first, then whoever is best known. */
export function fill(w: World, M: MindState) {
  let free = M.cap - M.minds.filter((m) => m.awake).length;
  if (free <= 0) return;
  const pool = w.citizens.filter((c) => c.home === M.set && w.ageOf(c) >= ADULT && c.migration === undefined && !mindOf(w, c.id)?.awake);
  const score = (c: Citizen) => (mindOf(w, c.id) ? 100 : 0) + (c.parents.some((p) => mindOf(w, p)) ? 50 : 0) + Math.min(40, c.renown) + (c.spouse >= 0 && mindOf(w, c.spouse) ? 15 : 0) - w.ageOf(c) * 0.1;
  pool.sort((a, b) => score(b) - score(a) || a.id - b.id);
  for (const c of pool) { if (free-- <= 0) break; wake(w, M, c); }
}

// ─── feeling ─────────────────────────────────────────────────────────────────
export function feel(m: Mind, e: Emotion, x: number) { m.emo[e] = clamp(m.emo[e] + x * (x > 0 ? 1 - m.emo[e] * 0.6 : 1), 0, 1); }
export function moodOf(m: Mind): Emotion { let b: Emotion = 'joy', bv = -1; for (const e of EMOTIONS) if (m.emo[e] > bv) { bv = m.emo[e]; b = e; } return b; }
export const FEELING: Record<Emotion, string> = { joy: 'content', sorrow: 'grieving', fear: 'afraid', anger: 'angry', wonder: 'curious', shame: 'ashamed' };
/** The feeling that stands out from this person's ordinary self, with how strongly. */
export function standsOut(c: Citizen, m: Mind): { e: Emotion; x: number } {
  const b = baseline(c);
  let e: Emotion = 'joy', x = -1;
  for (const k of EMOTIONS) { const d = m.emo[k] - b[k]; if (d > x) { x = d; e = k; } }
  return { e, x };
}

// ─── remembering ─────────────────────────────────────────────────────────────
export function remember(w: World, M: MindState, m: Mind, e: Omit<Episode, 'id' | 't'> & { t?: number }): Episode {
  const ep: Episode = { id: M.next++, t: w.tick, ...e };
  m.ep.push(ep);
  if (m.ep.length > CAP.ep) {
    // the faintest goes first; a weight of one day's news against years keeps the great ones
    let k = 0, kw = Infinity;
    for (let i = 0; i < m.ep.length - 8; i++) if (m.ep[i].w < kw) { kw = m.ep[i].w; k = i; }
    m.ep.splice(k, 1);
  }
  return ep;
}
/** What comes to mind about a person or a subject: the weightiest and most recent, never more than `n`. */
export function recall(w: World, m: Mind, about: { who?: number; topic?: Topic; lore?: number }, n = 4): Episode[] {
  const score = (e: Episode) => (about.who !== undefined && e.who.includes(about.who) ? 1 : 0) + (about.topic && e.topic === about.topic ? 0.9 : 0) + (about.lore !== undefined && e.lore === about.lore ? 1 : 0);
  return m.ep.map((e) => ({ e, s: score(e) })).filter((x) => x.s > 0)
    .map((x) => ({ e: x.e, s: x.s * (0.35 + x.e.w) * Math.pow(0.5, (w.tick - x.e.t) / (DAYS_PER_YEAR * 4)) })).sort((a, b) => b.s - a.s || b.e.id - a.e.id).slice(0, n).map((x) => x.e);
}

// ─── believing ───────────────────────────────────────────────────────────────
export const know = (m: Mind, lore: number): Belief | undefined => m.know.find((b) => b.i === lore);
/** The belief a person holds under an idea's key, whichever version of it they were told. */
export function holds(M: MindState, m: Mind, key: string): Belief | undefined { return m.know.find((b) => loreOf(M, b.i)?.key === key); }
/** A person's strongest answer to a topic, if they have one they half believe. */
export function answer(M: MindState, m: Mind, t: Topic, min = 0.45): { b: Belief; l: Lore } | undefined {
  let best: { b: Belief; l: Lore } | undefined;
  for (const b of m.know) {
    const l = loreOf(M, b.i);
    if (l && l.k === 'idea' && l.topic === t && b.c >= min && (!best || b.c > best.b.c)) best = { b, l };
  }
  return best;
}
export function hold(w: World, m: Mind, l: Lore, c: number, how: How, from?: number, note?: string): Belief {
  const had = know(m, l.id);
  if (had) {
    had.c = clamp(Math.max(had.c, c), 0, 0.99); had.last = w.tick;
    if (note) had.note = note;
    if (GROUND[how] > GROUND[had.how]) { had.how = how; if (how === 'tested' || how === 'lived' || how === 'saw') had.from = undefined; else had.from = from; }
    return had;
  }
  const b: Belief = { i: l.id, c: clamp(c, 0, 0.99), how, from, t: w.tick, last: w.tick, told: [], note };
  m.know.push(b);
  if (m.know.length > CAP.know) {
    // old news is forgotten before convictions
    const M = w.ext.mind!;
    let k = -1, kv = Infinity;
    for (let i = 0; i < m.know.length - 5; i++) {
      const x = m.know[i], lx = loreOf(M, x.i);
      const v = (lx?.k === 'idea' ? 3 : 0) + (lx?.imp ?? 0) * 0.3 + x.c - (w.tick - x.last) / DAYS_PER_YEAR;
      if (v < kv) { kv = v; k = i; }
    }
    if (k >= 0) m.know.splice(k, 1);
  }
  return b;
}
/** How firm the ground under a belief is, by how it was come by. */
export const GROUND: Record<How, number> = { tested: 0.6, lived: 0.48, saw: 0.45, read: 0.38, taught: 0.36, raised: 0.3, told: 0.26, guessed: 0.18 };

/** Record a telling in the history of an idea or a piece of news. */
export function pass(w: World, _M: MindState, l: Lore, from: number, to: number, how: How, conv?: number) {
  l.told++;
  l.pass.push({ t: w.tick, from, to, how, conv });
  if (l.pass.length > 60) l.pass.splice(8, 1); // the first tellings are kept: they show where it began
}

export function newLore(w: World, M: MindState, l: Omit<Lore, 'id' | 'pass' | 'told' | 'set' | 't'> & { t?: number; set?: number }): Lore {
  const out: Lore = { id: M.next++, t: w.tick, set: M.set, pass: [], told: 0, ...l };
  M.lore.push(out);
  M._lore?.set(out.id, out);
  return out;
}

export const nameOf = (w: World, id: number): string => {
  if (id === VOICE) return 'the Voice';
  if (id === TRAVELLER) return 'the traveller';
  if (id === ELDERS) return 'those who came before';
  const c = w.cById.get(id) ?? w.archive.get(id);
  return c ? c.name : 'someone';
};
export const fullName = (w: World, id: number): string => { const c = w.cById.get(id) ?? w.archive.get(id); return c ? `${c.name} ${c.surname}` : nameOf(w, id); };

/** An idea comes to a person on their own: the first to have it is its author, later ones are noted beside them. */
export function conceive(w: World, M: MindState, m: Mind, key: string, c: number, note?: string, how: How = 'guessed'): Belief {
  const { topic, h } = HYP.get(key)!;
  const had = holds(M, m, key);
  if (had) { had.c = clamp(Math.max(had.c, c), 0, 0.99); had.last = w.tick; if (note) { had.note = note; if (GROUND[how] > GROUND[had.how]) had.how = how; } return had; }
  let l = loreByKey(M, key);
  if (!l) l = newLore(w, M, { k: 'idea', key, topic, txt: h.txt, who: [], nm: [nameOf(w, m.id)], by: m.id, v: 0, imp: 2 });
  else if (l.by !== m.id && !(l.also ??= []).includes(m.id) && l.also.length < 40) l.also.push(m.id);
  think(w, M, m, 'idea', `${h.txt[0].toUpperCase()}${h.txt.slice(1)}. I think that is it.`, topic);
  return hold(w, m, l, c, how, undefined, note);
}

// ─── wondering and thinking ──────────────────────────────────────────────────
export function wonder(w: World, M: MindState, m: Mind, topic: Topic, why: string): Question | undefined {
  if (!TOPIC[topic].hyps.length) return undefined;
  const same = m.qs.find((q) => q.topic === topic && q.st === 'open');
  if (same) return same;
  if (m.qs.some((q) => q.topic === topic && q.st !== 'open' && w.tick - (q.end ?? 0) < DAYS_PER_YEAR * 2)) return undefined;
  const sure = answer(M, m, topic, 0.8);
  if (sure) return undefined;
  const txt = TOPIC[topic].q[rotate(M, `q.${topic}`, TOPIC[topic].q.length)];
  const q: Question = { id: M.next++, topic, txt, why, t: w.tick, asked: [], st: 'open' };
  m.qs.push(q);
  if (m.qs.length > CAP.qs) { const i = m.qs.findIndex((x) => x.st !== 'open'); m.qs.splice(i >= 0 ? i : 0, 1); }
  m.love[topic] = Math.min(1, (m.love[topic] ?? 0) + 0.08);
  think(w, M, m, 'question', txt, topic);
  return q;
}
export function settle(w: World, m: Mind, topic: Topic, lore?: number, st: 'settled' | 'dropped' = 'settled') {
  for (const q of m.qs) if (q.topic === topic && q.st === 'open') { q.st = st; q.ans = lore; q.end = w.tick; }
}

export function think(w: World, M: MindState, m: Mind, k: Thought['k'], txt: string, topic?: Topic, by: 'rules' | 'model' = 'rules') {
  m.now = { t: w.tick, txt, by };
  M.feed.push({ id: M.next++, t: w.tick, who: m.id, k, topic, txt, by });
  if (M.feed.length > CAP.feed) M.feed.splice(0, 100);
}

/** Take phrasings in turn, so the same words are not heard again until the others have been used. */
export function rotate(M: MindState, key: string, n: number): number { const i = M.used[key] ?? 0; M.used[key] = (i + 1) % 1e6; return i % n; }
export function phrase(M: MindState, key: string, list: string[]): string { return list[rotate(M, key, list.length)]; }

// ─── others ──────────────────────────────────────────────────────────────────
/** How far someone would be trusted on first meeting. */
function firstTrust(w: World, m: Mind, id: number): number {
  const c = w.cById.get(m.id), t = c?.traits;
  // a bodiless voice or a passing traveller is trusted as far as temper allows
  if (id === VOICE) return 0.12 + (t?.pie ?? 0.5) * 0.5 + (c?.faith ?? 0) * 0.15;
  if (id === TRAVELLER) return 0.16 + (t?.cur ?? 0.5) * 0.35 + (t?.kind ?? 0.5) * 0.1;
  const kin = !!c && (c.spouse === id || c.parents.includes(id) || c.children.includes(id));
  return clamp((kin ? 0.68 : 0.4) + (c?.rel.get(id) ?? 0) / 400 + ((t?.kind ?? 0.5) - 0.5) * 0.1, 0.05, 0.95);
}
/** Trust as it stands, changing nothing: anything that only looks (a prompt, a panel) must use this. */
export const trustOf = (w: World, m: Mind, id: number): number => m.soc[String(id)]?.trust ?? firstTrust(w, m, id);
export function social(w: World, m: Mind, id: number): Social {
  const k = String(id);
  let s = m.soc[k];
  if (!s) {
    s = m.soc[k] = { trust: firstTrust(w, m, id), n: 0, last: -1, said: [] };
    const ids = Object.keys(m.soc);
    if (ids.length > 60) { let o = ids[0]; for (const i of ids) if (i !== k && m.soc[i].last < m.soc[o].last) o = i; if (o !== k) delete m.soc[o]; }
  }
  return s;
}
export function trustMove(w: World, m: Mind, id: number, d: number) { const s = social(w, m, id); s.trust = clamp(s.trust + d, 0.02, 0.98); }

export const openPlans = (m: Mind) => m.plans.filter((p) => p.st === 'waiting' || p.st === 'doing');
export function personLine(w: World, c: Citizen) { return `${c.name} ${c.surname}, ${Math.floor(w.ageOf(c))}, ${c.prof === 'idle' ? 'labourer' : c.prof}; ${temperament(c)}`; }
export function convById(M: MindState, id: number): Conversation | undefined { return M.convs.find((c) => c.id === id); }

/** Feelings fade to temperament, memories grow faint. Once a day for each mind. */
export function fade(w: World, c: Citizen, m: Mind) {
  const b = baseline(c);
  for (const e of EMOTIONS) m.emo[e] += (b[e] - m.emo[e]) * 0.035;
  if ((w.tick + m.id) % 15 === 0) for (let i = m.ep.length - 1; i >= 0; i--) { const e = m.ep[i]; e.w *= e.w > 0.8 ? 0.994 : 0.97; if (e.w < 0.04) m.ep.splice(i, 1); }
}
