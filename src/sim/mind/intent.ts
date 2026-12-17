// ─── The Living Mind: intentions ─────────────────────────────────────────────
// What a person means to do, and doing it. An intention can be suggested by talk,
// reflection, a language model or the player, but only this file acts on the world,
// and only through the rules everyone lives by: open trades, stocked markets, land
// the town owns, coins actually held. `bar` says why something cannot be done; it is
// asked when an intention is formed and again every day it is carried out.

import { clamp } from '../../core/util';
import type { World } from '../world';
import { DAYS_PER_YEAR, type Citizen, type Profession } from '../types';
import { BUILDINGS, buildBlocked, setWorkTile, tileOutputValue } from '../economy';
import { adjustRel, pickMigrationTarget, professionScores, relocateFamily } from '../citizens';
import { PROF_SKILL } from '../persona';
import { book } from '../finance';
import { HYP } from './topics';
import { conceive, feel, fullName, loreOf, mindOf, nameOf, openPlans, remember, settle, social, think, trustMove } from './mind';
import { landAt, near, present } from './perceive';
import type { IntentKind, Intention, Mind, MindState, Topic } from './types';

export interface Wish { k: IntentKind; why: string; conv?: number; who?: number; topic?: Topic; tile?: number; lore?: number; prof?: string; doc?: number }

const KEY: Partial<Record<IntentKind, string>> = { rest: 'soil.tired', spare: 'game.hunted', tally: 'sickness.touch', watch: 'seasons.wheel' };
export const trialKey = (k: IntentKind) => KEY[k];
export const literate = (w: World, c: Citizen) => !!w.fById.get(c.faction)?.techs.includes('writing') && (c.edu >= 1 || c.skills.lore >= 25);
export const isPlayer = (w: World, c: Citizen) => w.ext.player?.cit === c.id;
const free = (w: World, c: Citizen) => c.army === undefined && c.migration === undefined && !c.trip && c.jailUntil <= w.tick;

/** Why this person cannot do this now, or undefined if they can. */
export function bar(w: World, M: MindState, m: Mind, c: Citizen, x: Wish): string | undefined {
  const s = w.sById.get(c.home);
  if (!s) return 'has no home';
  if (!w.cById.has(c.id) || w.ageOf(c) < 14) return 'is not of age';
  if (!free(w, c)) return 'is away or not free';
  const other = x.who !== undefined ? w.cById.get(x.who) : undefined;
  // a small town knows who is already looking into a thing
  if (KEY[x.k] && M.minds.filter((o) => o !== m && o.awake && o.plans.some((p) => p.k === x.k && (p.st === 'doing' || p.st === 'waiting'))).length >= 2) return 'others are already seeing to it';
  switch (x.k) {
    case 'rest': if (c.prof !== 'farmer' || c.workTile < 0) return 'works no field'; return bestOther(w, c, new Set([...avoiding(m), c.workTile])) < 0 ? 'there is no other land to live from meanwhile' : undefined;
    case 'spare': if (c.prof !== 'hunter' || c.workTile < 0) return 'does not hunt'; return bestOther(w, c, new Set([...avoiding(m), c.workTile])) < 0 ? 'there is nowhere else to hunt' : undefined;
    case 'yield': return x.tile === undefined ? 'no land named' : bestOther(w, c, new Set([...avoiding(m), x.tile])) < 0 ? 'there is no other land to live from' : undefined;
    case 'tally': return (s._res ?? []).some((o) => o.disease && w.cById.has(o.id)) ? undefined : 'no one is sick now';
    case 'watch': return undefined;
    case 'store': return c.wealth < s.price.food * 4 ? 'has no coins to spare' : s.stock.food < (s._pop ?? 1) * 2 ? 'the market has nothing to spare' : undefined;
    case 'seek': case 'report': case 'mend':
      return !other || other.home !== c.home ? 'they are not here' : !mindOf(w, other.id)?.awake ? 'they cannot be drawn into talk' : undefined;
    case 'help': return !other || other.home !== c.home ? 'they are not here' : c.wealth < 12 ? 'has too little to give' : undefined;
    case 'learn': { if (!other || other.home !== c.home) return 'the teacher is not here'; const sk = PROF_SKILL[other.prof]; return !sk ? 'they have no trade to teach' : other.skills[sk] < c.skills[sk] + 8 ? 'they know no more of it' : undefined; }
    case 'switch': { if (c.prof === 'elder') return 'is past starting a new trade'; const o = professionScores(w, c, s).find(([p]) => p === x.prof); return !x.prof || x.prof === c.prof ? 'already does that work' : !o ? 'that work is not open here' : undefined; }
    case 'petition': return s.building ? 'the town is already building' : buildBlocked(w, s, w.fById.get(s.faction)!, 'granary') ?? (s.leader === c.id ? undefined : !mindOf(w, s.leader)?.awake || !w.cById.has(s.leader) ? 'there is no leader who will hear it' : undefined);
    case 'pray': return undefined;
    case 'write': return literate(w, c) ? undefined : 'cannot write';
    case 'read': return literate(w, c) && M.docs.some((d) => d.id === x.doc && d.set === c.home && !d.read.includes(c.id)) ? undefined : 'cannot read it';
    case 'leave': return w.playerRealm()?.ruler === c.id || w.fById.get(c.faction)?.ruler === c.id ? 'leads this people' : pickMigrationTarget(w, c, s) ? undefined : 'knows of nowhere better';
  }
}

export function planText(w: World, x: Wish): string {
  const n = x.who !== undefined ? nameOf(w, x.who) : '';
  switch (x.k) {
    case 'rest': return 'leave my field unworked for a season and see whether it recovers';
    case 'spare': return 'hunt elsewhere for a season and see whether the game comes back';
    case 'yield': return `keep off ${n ? `${n}’s` : 'a neighbour’s'} resting land`;
    case 'tally': return 'count who falls sick, and how many lay sick before them';
    case 'watch': return 'count the days until the cold returns';
    case 'store': return 'keep twenty days of food in the house';
    case 'seek': return `ask ${n} about it`;
    case 'report': return `tell ${n} what I found`;
    case 'help': return `help ${n} with what I can spare`;
    case 'learn': return `learn from ${n}`;
    case 'switch': return `take up work as a ${x.prof === 'craftsman' ? 'artisan' : x.prof}`;
    case 'petition': return 'ask for a granary to be built';
    case 'pray': return 'make an offering';
    case 'mend': return `make peace with ${n}`;
    case 'write': return 'set it down in writing';
    case 'read': return `read what ${n || 'they'} wrote`;
    case 'leave': return 'leave for somewhere better';
  }
}

/** Form an intention if the world allows it. Returns it, or why not. */
export function adopt(w: World, M: MindState, m: Mind, c: Citizen, x: Wish): Intention | string {
  const no = bar(w, M, m, c, x);
  if (no) return no;
  const open = openPlans(m);
  if (open.some((p) => p.k === x.k && p.who === x.who && p.topic === x.topic)) return 'already means to';
  if (open.length >= 4) return 'has enough on their mind';
  if (m.plans.some((p) => p.k === x.k && p.who === x.who && p.st !== 'waiting' && p.st !== 'doing' && w.tick - (p.end ?? 0) < (x.k === 'pray' || x.k === 'help' ? 60 : 240))) return 'did so not long ago';
  const days: Partial<Record<IntentKind, number>> = { rest: 110, spare: 110, yield: 70, tally: 90, watch: 270, store: 130, learn: 120, seek: 60, report: 120, mend: 60 };
  const p: Intention = { id: M.next++, k: x.k, t: w.tick, due: w.tick + (days[x.k] ?? 40), st: 'waiting', txt: planText(w, x), why: x.why, conv: x.conv, who: x.who, topic: x.topic, tile: x.tile, lore: x.lore, prof: x.prof, doc: x.doc };
  m.plans.push(p);
  if (m.plans.length > 14) { const i = m.plans.findIndex((q) => q.st !== 'waiting' && q.st !== 'doing'); m.plans.splice(i >= 0 ? i : 0, 1); }
  M.n.plans++;
  think(w, M, m, 'intent', `I will ${p.txt}.`, x.topic);
  return p;
}

/** Everything this person could sensibly decide on now: what a model or a player may choose among. */
export function menu(w: World, M: MindState, m: Mind, c: Citizen): Wish[] {
  const out: Wish[] = [];
  const add = (x: Wish) => { if (out.length < 8 && !openPlans(m).some((p) => p.k === x.k) && !bar(w, M, m, c, x)) out.push(x); };
  for (const b of m.know) { const l = loreOf(M, b.i); if (l?.k !== 'idea' || b.c < 0.4) continue; const h = HYP.get(l.key)!.h; if (h.trial && b.how !== 'tested' && b.c < 0.82) add({ k: h.trial, why: h.short, topic: l.topic, lore: l.id }); }
  const q = m.qs.find((x) => x.st === 'open');
  if (q && q.asked.length < 4) for (const k in m.soc) if (+k > 0 && w.cById.get(+k)?.home === c.home && !q.asked.includes(+k) && m.soc[k].trust > 0.45) { add({ k: 'seek', who: +k, topic: q.topic, why: q.txt }); break; }
  add({ k: 'store', why: 'to be ready if the food runs short', topic: 'hunger' });
  const foe = [...c.rel].find(([id, v]) => v < -25 && w.cById.get(id)?.home === c.home);
  if (foe) add({ k: 'mend', who: foe[0], why: 'the quarrel has gone on long enough', topic: 'justice' });
  const poor = [...c.rel].map(([id, v]) => ({ o: w.cById.get(id), v })).find((x) => x.o && x.v > 5 && x.o.home === c.home && (x.o.hunger > 0.25 || x.o.disease > 0 || x.o.wealth < 4));
  if (poor) add({ k: 'help', who: poor.o!.id, why: `${poor.o!.name} has less than I do`, topic: 'riches' });
  add({ k: 'pray', why: 'something weighs on me', topic: 'gods' });
  if (m.ep.length > 5) add({ k: 'write', why: 'so that it is not lost', topic: 'kin' });
  if (c.happy < 0.35) add({ k: 'leave', why: 'there is little here for me', topic: 'strangers' });
  return out;
}

// ─── land ────────────────────────────────────────────────────────────────────
export function avoiding(m: Mind): Set<number> { const S = new Set<number>(); for (const p of m.plans) if (p.tile !== undefined && (p.st === 'doing' || p.st === 'waiting') && (p.k === 'yield' || (p.k !== 'seek' && p.st === 'doing' && !p.data?.[2]))) S.add(p.tile); return S; }
export function bestOther(w: World, c: Citizen, avoid: Set<number>): number {
  const s = w.sById.get(c.home);
  if (!s) return -1;
  let best = -1, bv = 0.03;
  const T = w.T;
  for (const t of s._tiles ?? []) {
    if (avoid.has(t)) continue;
    const v0 = tileOutputValue(w, t, c.prof);
    if (v0 <= 0.02) continue;
    const occ = w.workers[t] - (t === c.workTile ? 1 : 0);
    const v = v0 / (1 + occ * 0.8) - Math.hypot((t % T.W) + 0.5 - s.x, ((t / T.W) | 0) + 0.5 - s.y) * 0.012 + (t === c.workTile ? 0.03 : 0);
    if (v > bv) { bv = v; best = t; }
  }
  return best;
}
/** Keep to what was resolved about the land, whatever habit suggests. */
export function keepOff(w: World, m: Mind, c: Citizen) {
  if (c.workTile < 0) return;
  const a = avoiding(m);
  if (!a.has(c.workTile)) return;
  const t = bestOther(w, c, a);
  if (t >= 0) { setWorkTile(w, c, t); c.tx = (t % w.T.W) + 0.5; c.ty = ((t / w.T.W) | 0) + 0.5; }
}

// ─── carrying it out ─────────────────────────────────────────────────────────
function end(w: World, M: MindState, m: Mind, p: Intention, st: 'done' | 'failed' | 'dropped', out: string, v = 0) {
  p.st = st; p.out = out; p.end = w.tick;
  if (st === 'done') M.n.kept++;
  if (st !== 'dropped') {
    remember(w, M, m, { k: p.k === 'rest' || p.k === 'spare' || p.k === 'tally' || p.k === 'watch' ? 'trial' : 'deed', txt: out, v, w: st === 'done' ? 0.6 : 0.35, who: p.who !== undefined ? [p.who] : [], topic: p.topic, lore: p.lore });
    think(w, M, m, 'result', out, p.topic);
  }
}
export const finish = end;

/** The result of a trial, weighed. Whoever was waiting to hear is to be told. */
function conclude(w: World, M: MindState, m: Mind, p: Intention, bears: boolean | undefined, note: string) {
  const key = KEY[p.k]!;
  const { topic } = HYP.get(key)!;
  M.n.trials++;
  if (bears === undefined) { end(w, M, m, p, 'failed', `${note}. It proves nothing either way.`, -0.1); return; }
  const b = conceive(w, M, m, key, bears ? 0.6 : 0.3, undefined, 'tested');
  const l = loreOf(M, b.i)!;
  const root = M.lore.find((x) => x.key === key && x.parent === undefined) ?? l;
  if (bears) { b.c = clamp(b.c + (1 - b.c) * 0.7, 0, 0.97); root.proof = (root.proof ?? 0) + 1; feel(m, 'joy', 0.35); feel(m, 'wonder', 0.3); settle(w, m, topic, l.id); }
  else { b.c *= 0.35; root.against = (root.against ?? 0) + 1; M.n.changed++; feel(m, 'wonder', 0.25); }
  b.how = 'tested'; b.from = undefined; b.note = note; b.last = w.tick;
  // other answers to the same question lose ground to what was seen
  for (const x of m.know) { const y = loreOf(M, x.i); if (bears && y?.k === 'idea' && y.topic === topic && y.key !== key) x.c *= 0.55; }
  end(w, M, m, p, 'done', `${note}. ${bears ? `So it is true: ${HYP.get(key)!.h.short}` : 'So that was not it'}.`, bears ? 0.6 : 0);
  m.love[topic] = Math.min(1, (m.love[topic] ?? 0) + 0.15);
  // the one whose words set this going is owed the answer
  const cv = p.conv !== undefined ? M.convs.find((x) => x.id === p.conv) : undefined;
  const c = w.cById.get(m.id)!;
  const to = cv ? (cv.a === m.id ? cv.b : cv.a) : undefined;
  if (to !== undefined && to > 0) adopt(w, M, m, c, { k: 'report', who: to, topic, lore: l.id, why: 'they set me on to it' });
}

const pct = (a: number, b: number) => Math.round(Math.abs(b / Math.max(0.001, a) - 1) * 100);

/** One day's work on a person's intentions. */
export function pursue(w: World, M: MindState, m: Mind, c: Citizen) {
  const T = w.T;
  for (const p of m.plans) {
    if (p.st !== 'waiting' && p.st !== 'doing') continue;
    if (w.tick > p.due) {
      if (p.k === 'store') end(w, M, m, p, 'done', `I have kept food by all this while: ${Math.floor(c.food)} days of it now`, 0.3);
      else if (p.k === 'yield') end(w, M, m, p, 'done', `I kept off ${p.who !== undefined ? `${nameOf(w, p.who)}’s` : 'their'} land, as I said I would`, 0.2);
      else end(w, M, m, p, 'dropped', 'It came to nothing');
      continue;
    }
    if (!free(w, c)) continue;
    const s = w.sById.get(c.home);
    if (!s) continue;
    switch (p.k) {
      case 'rest': case 'spare': {
        const prof = p.k === 'rest' ? 'farmer' : 'hunter';
        if (c.prof !== prof) { end(w, M, m, p, 'dropped', 'I have other work now'); break; }
        if (p.st === 'waiting') {
          if (c.workTile < 0) break;
          p.tile = c.workTile;
          const alt = bestOther(w, c, new Set([...avoiding(m), p.tile]));
          if (alt < 0) { end(w, M, m, p, 'failed', 'I have no other land to live from, so I cannot let it lie'); break; }
          p.st = 'doing'; p.began = w.tick; p.data = [landAt(w, prof, p.tile), 0, 0];
          c.profSince = Math.max(c.profSince, w.tick + 40); // they mean to see it through in their own trade
          setWorkTile(w, c, alt);
          c.tx = (alt % T.W) + 0.5; c.ty = ((alt / T.W) | 0) + 0.5;
          break;
        }
        const d = p.data!;
        if (w.workers[p.tile!] > 0) d[1]++;
        if (w.tick - p.began! < 50) break;
        // walk back and look
        d[2] = 1;
        const gx = (p.tile! % T.W) + 0.5, gy = ((p.tile! / T.W) | 0) + 0.5;
        if (Math.hypot(c.x - gx, c.y - gy) > 0.8) { c.tx = gx; c.ty = gy; break; }
        const now = landAt(w, prof, p.tile!), noun = p.k === 'rest' ? 'field' : 'hunting ground';
        if (now > d[0] * 1.03) conclude(w, M, m, p, true, `I left my ${noun} alone for fifty days, and it came back about ${Math.max(3, pct(d[0], now))} in the hundred richer`);
        else if (d[1] > 12) conclude(w, M, m, p, undefined, `I left my ${noun} alone, but others went on using it`);
        else conclude(w, M, m, p, false, `I left my ${noun} alone for fifty days, and it was no richer for it`);
        break;
      }
      case 'tally': {
        if (!present(w, c, s)) break;
        if (p.st === 'waiting') { p.st = 'doing'; p.began = w.tick; p.data = []; p.ids = (s._res ?? []).filter((o) => o.disease && w.cById.has(o.id)).map((o) => o.id); p.data.push(p.ids.length); break; }
        if ((w.tick - p.began!) % 4) break;
        const ill = (s._res ?? []).filter((o) => o.disease && w.cById.has(o.id)).map((o) => o.id);
        p.data!.push(ill.filter((id) => !p.ids!.includes(id)).length, ill.length);
        p.ids = ill;
        if (ill.length && p.data!.length < 19) break;
        // data: [ill0, new1, ill1, new2, ill2 …]: were more struck down after days when more lay sick?
        const pairs: [number, number][] = [];
        for (let i = 0; i + 1 < p.data!.length; i += 2) pairs.push([p.data![i], p.data![i + 1]]);
        pairs.sort((a, b) => a[0] - b[0]);
        const h = pairs.length >> 1, mean = (a: [number, number][]) => a.reduce((x, y) => x + y[1], 0) / Math.max(1, a.length);
        if (pairs.length < 4 || pairs[0][0] === pairs[pairs.length - 1][0]) conclude(w, M, m, p, undefined, 'The sickness passed before I had counted enough');
        else { const lo = mean(pairs.slice(0, h)), hi = mean(pairs.slice(-h)); conclude(w, M, m, p, hi > lo, `I counted the sick for ${w.tick - p.began!} days, and ${hi > lo ? 'more were struck down after the days when many already lay sick' : 'it fell on as many whether few or many already lay sick'}`); }
        break;
      }
      case 'watch': {
        p.st = 'doing'; p.began ??= w.tick;
        const W = (m.sense.winters ?? []);
        if (W.length >= 2 && W[W.length - 1] >= p.t) {
          const gap = W[W.length - 1] - W[W.length - 2];
          const full = Math.abs(gap - DAYS_PER_YEAR) <= 3;
          conclude(w, M, m, p, full ? true : undefined, full ? `I counted ${gap} days from one first cold night to the next, the same as the years before` : 'I lost count of the days');
        }
        break;
      }
      case 'store': {
        p.st = 'doing'; p.began ??= w.tick;
        const q = Math.min(4, 20 - c.food, s.stock.food - (s._pop ?? 1), (c.wealth - 3) / s.price.food);
        if (q >= 0.5) { s.stock.food -= q; c.food += q; c.wealth -= q * s.price.food; p.data = [(p.data?.[0] ?? 0) + q]; }
        break;
      }
      case 'help': {
        const o = w.cById.get(p.who!);
        if (!o) { end(w, M, m, p, 'dropped', 'I came too late'); break; }
        if (!near(c, o, 1.6)) { approach(c, o); break; }
        const no = bar(w, M, m, c, { k: 'help', who: p.who, why: '' });
        if (no) { end(w, M, m, p, 'dropped', `I could not: ${no}`); break; }
        const gift = clamp(c.wealth * 0.15, 3, 15);
        const amt = Math.round(gift);
        c.wealth -= amt; o.wealth += amt;
        adjustRel(o, c.id, 16); adjustRel(c, o.id, 5);
        const om = mindOf(w, o.id);
        if (om) { trustMove(w, om, c.id, 0.12); feel(om, 'joy', 0.2); }
        w.remember(o, { k: 'helped', v: 0.5, w: 0.5, who: c.id, txt: `${fullName(w, c.id)} helped in a time of need` });
        feel(m, 'joy', 0.15);
        end(w, M, m, p, 'done', `I gave ${o.name} ${amt} coins, and they did not have to ask`, 0.4);
        break;
      }
      case 'learn': {
        const o = w.cById.get(p.who!);
        const sk = o && PROF_SKILL[o.prof];
        if (!o || !sk || o.home !== c.home) { end(w, M, m, p, 'dropped', 'There is no one to teach me now'); break; }
        p.st = 'doing'; p.began ??= w.tick; p.data ??= [c.skills[sk], 0];
        if (!near(c, o, 2.2)) { if (w.tick % 3 === 0) approach(c, o); break; }
        if (w.tick % 3 === 0) { c.skills[sk] = Math.min(100, c.skills[sk] + 0.35 * (0.6 + c.traits.int) * clamp((o.skills[sk] - c.skills[sk]) / 30, 0.1, 1)); p.data[1]++; }
        if (p.data[1] >= 12) { M.n.learned++; c.mentor ??= o.id; end(w, M, m, p, 'done', `${o.name} has taught me a good deal of the trade`, 0.4); social(w, m, o.id).trust = clamp(social(w, m, o.id).trust + 0.08, 0, 0.98); }
        break;
      }
      case 'switch': {
        const no = bar(w, M, m, c, { k: 'switch', prof: p.prof, why: '' });
        if (no) { end(w, M, m, p, 'failed', `I meant to change my work, but ${no}`); break; }
        const old = c.prof;
        c.prof = p.prof as Profession; c.profSince = w.tick + 40; // they give it a fair try before thinking again
        setWorkTile(w, c, -1); c.nextThink = w.tick + 1;
        w.hist(c, `Became a ${label(c.prof)} (was ${label(old)}), ${p.why}`);
        end(w, M, m, p, 'done', `I have left the ${label(old)}’s work and taken up the ${label(c.prof)}’s`, 0.1);
        break;
      }
      case 'pray': {
        const coin = c.wealth >= 6 ? 1 : 0;
        if (coin) { c.wealth -= coin; s.treasury += coin; book(s, 'gift', coin); }
        if (c.religion >= 0) c.faith = Math.min(1, c.faith + 0.04);
        m.emo.fear *= 0.8; m.emo.sorrow *= 0.85;
        end(w, M, m, p, 'done', coin ? 'I left a coin and said what I had to say' : 'I had nothing to leave, so I only spoke', 0.2);
        break;
      }
      case 'leave': {
        const dest = pickMigrationTarget(w, c, s);
        if (bar(w, M, m, c, { k: 'leave', why: '' }) || !dest) { end(w, M, m, p, 'dropped', 'I have nowhere better to go'); break; }
        relocateFamily(w, c, dest, 'after long thought');
        end(w, M, m, p, 'done', `We have left ${s.name} for ${dest.name}`, 0);
        break;
      }
      case 'petition': {
        if (s.leader === c.id) {
          const no = bar(w, M, m, c, { k: 'petition', why: '' });
          if (no) { end(w, M, m, p, 'dropped', `It cannot be done: ${no}`); break; }
          beginGranary(w, s.id);
          end(w, M, m, p, 'done', 'I have given the word: we will build a granary', 0.4);
        } else { const o = w.cById.get(s.leader); if (!o) { end(w, M, m, p, 'dropped', 'There is no one to ask'); break; } p.who = o.id; if (w.tick % 2 === 0 && !near(c, o, 1.8)) approach(c, o); }
        break;
      }
      case 'seek': case 'report': case 'mend': {
        const o = w.cById.get(p.who!);
        if (!o || o.home !== c.home) { end(w, M, m, p, 'dropped', `${nameOf(w, p.who!)} is gone`); break; }
        p.st = 'doing';
        if (w.tick % 2 === 0 && !near(c, o, 1.8)) approach(c, o); // talk.ts takes it from here when they meet
        break;
      }
      case 'write': case 'read': break; // culture.ts
      case 'yield': p.st = 'doing'; break;
    }
  }
}
const label = (p: string) => (p === 'craftsman' ? 'artisan' : p === 'idle' ? 'labourer' : p);

/** Walk toward someone in the same town. */
export function approach(c: Citizen, o: Citizen) { c.tx = o.x; c.ty = o.y; }

/** The town begins a granary, by the same rules and cost as any building its governor orders. */
export function beginGranary(w: World, setId: number): boolean {
  const s = w.sById.get(setId);
  if (!s || s.building || buildBlocked(w, s, w.fById.get(s.faction)!, 'granary')) return false;
  const B = BUILDINGS.granary, k = 1 + s.buildings.length * 0.03;
  s.building = { type: 'granary', progress: 0, need: B.days, wood: B.wood * k, stone: B.stone * k, started: w.tick };
  return true;
}
