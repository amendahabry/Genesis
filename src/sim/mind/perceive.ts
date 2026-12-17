// ─── The Living Mind: perception ─────────────────────────────────────────────
// The only door from the world into a mind. Three things come through it:
//   1. what happened to the person (the memories the simulation gives them),
//   2. what happened in front of them (public events in the town while they are in it,
//      and small private ones only if they were part of it, kin, or standing near),
//   3. what their own work and body tell them (their field, their hunt, their hunger,
//      the neighbours lying sick, prices at the market, the cold coming back).
// Nothing else does. What happens in other towns, secret matters, and other people's
// minds stay unknown until someone who knows tells them.

import { clamp } from '../../core/util';
import type { World } from '../world';
import { DAYS_PER_YEAR, type Citizen, type Memory, type Settlement, type WorldEvent } from '../types';
import { HYP, TOPIC, leaning } from './topics';
import { answer, conceive, dice, feel, hold, holds, loreOf, MEM_TOPIC, mindOf, nameOf, newLore, remember, think, wonder, fullName, inOwnWords } from './mind';
import { tell } from './words';
import type { Belief, Lore, Mind, MindState, Topic } from './types';

/** In the town and free to see what goes on there. */
export function present(_w: World, c: Citizen, s: Settlement): boolean {
  return c.home === s.id && !c.trip && c.army === undefined && c.migration === undefined && Math.hypot(c.x - s.x, c.y - s.y) <= s.radius + 2.5;
}
export const near = (a: Citizen, b: Citizen, d: number) => Math.hypot(a.x - b.x, a.y - b.y) <= d;

const SECRET = /🕵️|[Ss]pies|[Ss]py |[Ss]aboteurs|[Cc]onspir|plotters|An agent of|were aggrieved/;
/** Reckonings no one in the town could make: they belong to the archive, not to anyone's eyes. */
const LEDGER = /%|output per person|enters the .* Age|awakens\./;
const strip = (s: string) => s.replace(/^[^\p{L}\p{N}]+/u, '').replace(/ \([^)]*\)/g, '').replace(/\.$/, '');

function topicOf(e: WorldEvent): { topic: Topic; v: number } {
  const x = e.txt;
  if (e.cat === 'religion') return { topic: 'gods', v: 0.1 };
  if (/[Ff]amine|granaries are empty/.test(x)) return { topic: 'hunger', v: -0.8 };
  if (/Drought/.test(x)) return { topic: 'hunger', v: -0.6 };
  if (/Fever|Pox|Cough|Blight|Plague|Flux|Sweat|Rot|has run its course/.test(x) && e.cat === 'disaster') return { topic: 'sickness', v: /run its course/.test(x) ? 0.3 : -0.7 };
  if (e.cat === 'disaster') return { topic: 'gods', v: -0.6 };
  if (e.cat === 'divine') return { topic: 'gods', v: /curs|smite|barren|blight/i.test(x) ? -0.5 : 0.4 };
  if (e.cat === 'war') return { topic: 'war', v: /Peace|repelled/.test(x) ? 0.5 : -0.6 };
  if (/robbed|theft|exiled|imprisoned|hanged|murder/.test(x)) return { topic: 'justice', v: -0.5 };
  if (/killed/.test(x)) return { topic: 'justice', v: -0.8 };
  if (/came to blows/.test(x)) return { topic: 'justice', v: -0.3 };
  if (e.cat === 'death') return { topic: 'death', v: -0.5 };
  if (e.cat === 'birth' || /were wed/.test(x)) return { topic: 'kin', v: 0.4 };
  if (e.cat === 'politics') return { topic: 'rule', v: /Revolution|crisis|crushed|revolt/.test(x) ? -0.4 : 0.05 };
  if (e.cat === 'discovery') return { topic: 'craft', v: 0.5 };
  if (/festival/.test(x)) return { topic: 'kin', v: 0.5 };
  if (/family left|settlers/.test(x)) return { topic: 'strangers', v: -0.05 };
  if (/manor/.test(x)) return { topic: 'riches', v: 0 };
  if (e.cat === 'economy') return { topic: 'riches', v: /Hard times|ruin/.test(x) ? -0.4 : 0.2 };
  return { topic: 'craft', v: 0.2 };
}

/** Take in one day's public happenings. */
export function witness(w: World, M: MindState) {
  const s = w.sById.get(M.set);
  const ev = w.events;
  let i = ev.length;
  while (i > 0 && ev[i - 1].id > M.lastEv) i--;
  for (; i < ev.length; i++) {
    const e = ev[i];
    M.lastEv = e.id;
    if (e.set === undefined || (e.x === undefined && !s) || SECRET.test(e.txt) || LEDGER.test(e.txt) || e.mind) continue;
    const seers: Mind[] = [];
    const place = w.sById.get(e.set);
    if (!place) continue;
    for (const m of M.minds) {
      const c = w.cById.get(m.id);
      if (!c || !m.awake) continue;
      // a merchant at another town sees what happens there, and carries it home
      const there = c.home === e.set ? present(w, c, place) : Math.hypot(c.x - place.x, c.y - place.y) < 1.6;
      if (!there) continue;
      const actor = e.cit !== undefined ? w.cById.get(e.cit) : undefined;
      const involved = e.cit === c.id;
      const close = e.cit !== undefined && (c.spouse === e.cit || c.parents.includes(e.cit) || c.children.includes(e.cit) || (c.rel.get(e.cit) ?? 0) > 45);
      if (e.imp <= 1 && !involved && !close && !(actor && near(actor, c, 0.5))) continue;
      seers.push(m);
    }
    if (!seers.length) continue;
    const { topic, v } = topicOf(e);
    const l = newLore(w, M, { k: 'event', key: `ev:${e.id}`, topic, txt: strip(e.txt), who: e.cit !== undefined ? [e.cit] : [], nm: e.cit !== undefined ? [nameOf(w, e.cit)] : [], by: seers[0].id, v, imp: e.imp, ev: e.id, set: e.set });
    for (const m of seers) take(w, M, m, l, 'saw');
  }
}

/** A happening enters a mind at first hand: known, felt, remembered, and sometimes wondered at. */
function take(w: World, M: MindState, m: Mind, l: Lore, how: 'saw' | 'lived') {
  const c = w.cById.get(m.id)!;
  hold(w, m, l, 0.97, how);
  const kin = l.who.some((id) => id !== c.id && (c.spouse === id || c.parents.includes(id) || c.children.includes(id)));
  const self = l.who.includes(c.id);
  const k = (l.imp / 5) * (kin ? 1.5 : self ? 1.3 : 0.7);
  react(m, c, l.topic, l.v * clamp(k, 0.15, 1.2));
  const txt = tell(l, c.id);
  remember(w, M, m, { k: 'event', txt: txt[0].toUpperCase() + txt.slice(1), v: l.v, w: clamp(0.12 + k * 0.6, 0.1, 1), who: l.who.filter((x) => x !== c.id), topic: l.topic, lore: l.id });
  if (Math.abs(l.v) * k > 0.42) ponder(w, M, m, c, l.topic, txt);
}

export function react(m: Mind, c: Citizen, topic: Topic, v: number) {
  const t = c.traits;
  if (v >= 0) { feel(m, 'joy', v * 0.4); if (topic === 'gods' || topic === 'craft') feel(m, 'wonder', v * 0.5); return; }
  const x = -v;
  if (topic === 'death' || topic === 'kin') { feel(m, 'sorrow', x * 0.6); feel(m, 'fear', x * 0.1); }
  else if (topic === 'justice' || topic === 'rule' || topic === 'riches') { feel(m, 'anger', x * (0.25 + t.agg * 0.35)); feel(m, 'fear', x * 0.15); }
  else { feel(m, 'fear', x * (0.5 - t.str * 0.2)); feel(m, 'sorrow', x * 0.25); if (topic === 'gods') feel(m, 'wonder', x * 0.3); }
}

/** Something stirred the person enough to ask why. The curious ask more often. */
export function ponder(w: World, M: MindState, m: Mind, c: Citizen, topic: Topic, why: string) {
  if (!TOPIC[topic].hyps.length || topic === 'kin') return; // a birth or a wedding needs no explaining
  const p = 0.12 + c.traits.cur * 0.5 + c.traits.int * 0.15 + (m.love[topic] ?? 0) * 0.3;
  if (!dice(M, (r) => r.chance(p))) return;
  const q = wonder(w, M, m, topic, why);
  if (!q || answer(M, m, topic)) return;
  // an answer may suggest itself: the one that suits the person, held loosely
  const guess = dice(M, (r) => r.chance(0.25 + c.traits.int * 0.3) ? r.weighted(TOPIC[topic].hyps, (h) => Math.max(0.05, 0.4 + leaning(c, m, h))) : undefined);
  if (guess) conceive(w, M, m, `${topic}.${guess.id}`, clamp(0.4 + leaning(c, m, guess) * 0.5, 0.36, 0.62));
}

// ─── what happened to the person ─────────────────────────────────────────────
const TOWN_WIDE = new Set(['famine', 'disaster', 'war', 'conquered', 'prosperity', 'revolt']);

/** Third-person wording for a memory worth passing on, or nothing if it is the person's own affair. */
function asNews(w: World, c: Citizen, x: Memory): { txt: string; who: number[]; v: number; imp: number } | undefined {
  const o = x.who;
  switch (x.k) {
    case 'lost_kin': {
      const killed = /^(.+) was killed by/.exec(x.txt);
      if (killed && o !== undefined) return { txt: `{0} killed ${killed[1]}`, who: [o], v: -0.9, imp: 4 };
      const a = o !== undefined ? w.archive.get(o) : undefined;
      return a ? { txt: `{0} died of ${a.cause}`, who: [a.id], v: -0.6, imp: 2 } : undefined;
    }
    case 'married': return o !== undefined ? { txt: '{0} married {1}', who: [c.id, o], v: 0.5, imp: 2 } : undefined;
    case 'child': return o !== undefined ? { txt: '{0} had a child, {1}', who: [c.id, o], v: 0.5, imp: 1 } : undefined;
    case 'robbed': return o !== undefined ? { txt: '{0} robbed {1}', who: [o, c.id], v: -0.6, imp: 3 } : undefined;
    case 'attacked': return o !== undefined ? { txt: '{0} beat {1}', who: [o, c.id], v: -0.5, imp: 3 } : undefined;
    case 'helped': return o !== undefined && /time of need/.test(x.txt) ? { txt: '{0} helped {1} when there was nothing to eat', who: [o, c.id], v: 0.6, imp: 2 } : undefined;
    case 'plague': return { txt: `{0} fell ill with ${x.txt.replace('Fell ill with ', '')}`, who: [c.id], v: -0.5, imp: 2 };
    case 'feud': return o !== undefined && /feud/.test(x.txt) ? { txt: '{0} fell out with {1}', who: [c.id, o], v: -0.3, imp: 1 } : undefined;
    case 'promoted': return { txt: `{0} ${x.txt[0].toLowerCase()}${x.txt.slice(1)}`.replace('{0} chosen', '{0} was chosen').replace('{0} appointed', '{0} was appointed'), who: [c.id], v: 0.4, imp: 2 };
    default: return undefined;
  }
}

export function live(w: World, M: MindState, m: Mind, c: Citizen) {
  // today's are taken in tomorrow: more may still be added to the day, by the player or by others' deeds
  for (const x of c.mem) {
    if (x.t <= m.memT || x.t >= w.tick) continue;
    const topic = MEM_TOPIC[x.k] ?? 'kin';
    const own = inOwnWords(x.txt);
    if (m.ep.some((e) => e.txt === own && w.tick - e.t < DAYS_PER_YEAR)) continue;
    let l: Lore | undefined;
    if (TOWN_WIDE.has(x.k)) {
      // the public event, where there is one, is the same piece of news for everyone
      l = M.lore.find((y) => y.k === 'event' && y.topic === topic && y.ev !== undefined && w.tick - y.t <= 3);
      if (!l && x.set !== undefined) {
        const key = `mem:${x.k}:${x.set}:${Math.floor(x.t / 20)}`;
        l = M.lore.find((y) => y.key === key) ?? newLore(w, M, { k: 'event', key, topic, txt: x.txt.replace(/^(Lived through|Endured|Survived|Suffered|Celebrated) /, '').replace(/^./, (a) => a.toUpperCase()), who: [], nm: [], by: c.id, v: x.v, imp: 3 });
      }
    } else {
      const n = asNews(w, c, x);
      if (n) {
        const key = `mem:${x.k}:${n.who.slice().sort((a, b) => a - b).join('-')}:${Math.floor(x.t / 30)}`;
        // a death is one piece of news, however many mourn it
        l = (topic === 'death' ? M.lore.find((y) => y.k === 'event' && y.topic === 'death' && y.who[0] === n.who[0] && w.tick - y.t < 60) : undefined)
          ?? M.lore.find((y) => y.key === key) ?? newLore(w, M, { k: 'event', key, topic, txt: n.txt, who: n.who, nm: n.who.map((id) => nameOf(w, id)), by: c.id, v: n.v, imp: n.imp });
      }
    }
    if (l) hold(w, m, l, 0.98, 'lived');
    react(m, c, topic, x.v * Math.min(1, x.w));
    remember(w, M, m, { k: 'event', txt: own, v: x.v, w: Math.min(1, 0.25 + x.w * 0.75), who: x.who !== undefined ? [x.who] : [], topic, lore: l?.id });
    if (x.w * Math.abs(x.v) > 0.3) { think(w, M, m, 'thought', inner(M, c, x, own), topic); ponder(w, M, m, c, topic, own); }
  }
  m.memT = w.tick - 1;
}

function inner(M: MindState, c: Citizen, x: Memory, own: string): string {
  const k: Partial<Record<Memory['k'], string[]>> = {
    lost_kin: ['The house is too quiet now.', 'I keep turning to say something, and no one is there.', 'I should have said more while I could.'],
    married: ['I am not alone in this any more.', 'We will make something good of it.'],
    child: ['So small. Everything I do is for someone now.', 'I must be better than I have been.'],
    robbed: ['They looked me in the face the next morning.', 'I will not leave my door unwatched again.'],
    attacked: ['I will not forget that.', 'My hands still shake.'],
    famine: ['I can think of nothing but food.', 'Never again, if I can help it.'],
    plague: ['Everything aches. Who did I have it from?', 'If I get up from this, I will not waste a day.'],
    helped: ['They did not have to do that.', 'I owe a debt, and not only of coin.'],
    disaster: ['All that work, gone in a day.', 'What did we do to earn this?'],
    promoted: ['They see it now.', 'I must not let it go to my head.'],
    war: ['They are coming for what we have.', 'I want it to be over.'],
  };
  const l = k[x.k];
  if (!l) return own + '.';
  const i = (M.used[`in.${x.k}`] = (M.used[`in.${x.k}`] ?? 0) + 1);
  void c;
  return l[i % l.length];
}

// ─── the senses ──────────────────────────────────────────────────────────────
const LAND: Record<string, { topic: Topic; layer: 'fert' | 'game' | 'wood'; drop: number; say: (pct: number) => string }> = {
  farmer: { topic: 'soil', layer: 'fert', drop: 0.1, say: (p) => `My field gives about ${p} in the hundred less than when I first worked it` },
  hunter: { topic: 'game', layer: 'game', drop: 0.16, say: (p) => `I find about ${p} in the hundred less game than when I began to hunt there` },
  woodcutter: { topic: 'forest', layer: 'wood', drop: 0.16, say: (p) => `Where I cut, about ${p} in the hundred of the trees are gone already` },
};
/** What the person can tell of the land they stand on and work. Read only while they are there. */
export function landAt(w: World, prof: string, tile: number): number { const L = LAND[prof]; return L && tile >= 0 ? w.T[L.layer][tile] : 0; }
const seenLately = (w: World, m: Mind, t: Topic, days: number) => m.sense.seen?.[t] !== undefined && w.tick - m.sense.seen[t]! < days;
const mark = (w: World, m: Mind, t: Topic) => { (m.sense.seen ??= {})[t] = w.tick; };

function notice(w: World, M: MindState, m: Mind, c: Citizen, topic: Topic, txt: string, v: number, wt = 0.35) {
  mark(w, m, topic);
  remember(w, M, m, { k: 'event', txt, v, w: wt, who: [], topic });
  react(m, c, topic, v * 0.5);
  const q = m.qs.find((x) => x.topic === topic && x.st === 'open');
  if (!q) ponder(w, M, m, c, topic, txt);
}

/** Evidence the person has seen bears on an idea they have heard of. */
export function evidence(w: World, M: MindState, m: Mind, key: string, d: number, note: string): Belief | undefined {
  const b = holds(M, m, key);
  if (!b) return undefined;
  const was = b.c;
  b.c = clamp(b.c + d * (d > 0 ? 1 - b.c : b.c), 0.02, 0.99);
  b.last = w.tick;
  if (d > 0) { b.note = note; if (b.how === 'guessed' || b.how === 'told') b.how = 'saw'; }
  if ((was < 0.5) !== (b.c < 0.5)) { M.n.changed++; think(w, M, m, 'idea', d > 0 ? `${note}. So it may be true after all: ${HYP.get(key)!.h.txt}.` : `${note}. I was wrong to think that ${HYP.get(key)!.h.txt}.`, HYP.get(key)!.topic); }
  return b;
}

export function sense(w: World, M: MindState, m: Mind, c: Citizen) {
  const s = w.sById.get(c.home);
  if (!s) return;
  const S = m.sense;
  // the land under their hands
  const L = LAND[c.prof];
  if (L && c.workTile >= 0 && Math.hypot(c.x - ((c.workTile % w.T.W) + 0.5), c.y - (((c.workTile / w.T.W) | 0) + 0.5)) < 0.9) {
    const v = w.T[L.layer][c.workTile];
    if (S.tile !== c.workTile) { S.tile = c.workTile; S.tileT = w.tick; S.field = v; }
    else if (v > S.field!) { S.field = v; S.tileT = w.tick; }
    else if (w.tick - S.tileT! > 40 && v < S.field! * (1 - L.drop) && !seenLately(w, m, L.topic, 200)) notice(w, M, m, c, L.topic, L.say(Math.round((1 - v / S.field!) * 100)), -0.35, 0.45);
  }
  if (!present(w, c, s)) return;
  if ((w.tick + m.id) % 4 !== 0) return;
  // hunger, their own and what the market shows
  if (c.hunger > 0.35 && !seenLately(w, m, 'hunger', 90)) notice(w, M, m, c, 'hunger', 'I have gone to sleep hungry more nights than not', -0.7, 0.7);
  const price = s.price.food;
  if (S.price === undefined || w.tick - S.priceT! > DAYS_PER_YEAR) { S.price = price; S.priceT = w.tick; }
  else if (price > S.price * 1.6 && !seenLately(w, m, 'hunger', 150)) { notice(w, M, m, c, 'hunger', `Food costs ${(price / S.price).toFixed(1)} times what it did`.replace('.0 times', ' times'), -0.4); S.price = price; S.priceT = w.tick; }
  // the stores: the surplus that rots can be smelled
  if (s.stock.food > (s._cap ?? Infinity) * 1.02 && !seenLately(w, m, 'store', 260)) notice(w, M, m, c, 'store', `The stores of ${s.name} are over-full, and what does not fit is rotting in the open`, -0.2, 0.3);
  // neighbours lying sick, counted only if the person is counting
  const ill = (s._res ?? []).filter((o) => o.disease && o !== c && near(o, c, 2.6)).length;
  if (ill > 0 && !seenLately(w, m, 'sickness', 120)) notice(w, M, m, c, 'sickness', ill === 1 ? 'One of my neighbours is lying sick' : `${ill} of my neighbours are lying sick`, -0.45, 0.45);
  // dry years
  if (s.drought && !seenLately(w, m, 'hunger', 200)) notice(w, M, m, c, 'hunger', `No rain worth the name has fallen on ${s.name}`, -0.45, 0.4);
  if (s.drought) evidence(w, M, m, 'hunger.sky', 0.06, 'I have seen the dry year with my own eyes');
  // the cold returning: one day is kept in mind each year
  if (w.tick % DAYS_PER_YEAR < DAYS_PER_YEAR * 0.75 + 5 && w.seasonIdx === 3) {
    const W = (S.winters ??= []);
    if (!W.length || w.tick - W[W.length - 1] > 60) {
      W.push(w.tick - (w.tick % 30)); // the first cold night, as everyone in the town speaks of it
      if (W.length > 6) W.shift();
      if (!seenLately(w, m, 'seasons', 600) && dice(M, (r) => r.chance(0.1 + c.traits.cur * 0.25))) notice(w, M, m, c, 'seasons', 'The first cold night came again', -0.1, 0.2);
    }
  }
  // who has much and who has little is plain to see
  if (!seenLately(w, m, 'riches', 500) && c.wealth < (s.avgWealth ?? 20) * 0.35 && dice(M, (r) => r.chance(0.04))) {
    const rich = (s._res ?? []).find((o) => o.estate >= 3 || o.wealth > (s.avgWealth ?? 20) * 5 + 100);
    if (rich) { notice(w, M, m, c, 'riches', `${fullName(w, rich.id)} has more than one house can use, and I count what is in the jar`, -0.35, 0.35); mark(w, m, 'riches'); }
  }
  // how the town is led is felt in its taxes
  if (!seenLately(w, m, 'rule', 500) && (s.taxRate > 0.19 || s.unrest > 0.35) && dice(M, (r) => r.chance(0.05))) notice(w, M, m, c, 'rule', s.unrest > 0.35 ? `People in ${s.name} are muttering against those who lead` : `One measure in ${Math.max(2, Math.round(1 / s.taxRate))} of what I earn goes to the treasury`, -0.3, 0.3);
  // the death of someone known outside the family: the empty place is noticed
  for (const k in m.soc) {
    const id = +k;
    if (id < 0 || w.cById.has(id) || m.soc[k].said.includes('dead')) continue;
    m.soc[k].said.push('dead');
    const a = w.archive.get(id);
    if (!a || m.know.some((b) => { const l = loreOf(M, b.i); return l?.topic === 'death' && l.who.includes(id); })) continue;
    const key = `dead:${id}`;
    const l = M.lore.find((y) => y.key === key) ?? newLore(w, M, { k: 'event', key, topic: 'death', txt: `{0} died of ${a.cause}`, who: [id], nm: [a.name], by: c.id, v: -0.5, imp: 2, t: a.died });
    take(w, M, m, l, 'saw');
  }
}

/** Something built or learned that answers an old puzzle, seen by those who live with it. */
export function surroundings(w: World, M: MindState, m: Mind, c: Citizen) {
  const s = w.sById.get(c.home);
  if (!s || c.home !== M.set) return;
  const spoil = w.fxOf(s.faction).spoil * (s.buildings.some((b) => b.type === 'granary') ? 0.45 : 1);
  if (m.sense.spoil !== undefined && spoil < m.sense.spoil * 0.8) evidence(w, M, m, 'store.damp', 0.5, 'Since we have kept the food closed away, far less of it spoils');
  m.sense.spoil = spoil;
}

export function nearestKnown(w: World, M: MindState, c: Citizen, topic: Topic, not: number[]): Citizen | undefined {
  // someone whose work or years make them worth asking: this much anyone in town can see
  const ex = TOPIC[topic].expert;
  let best: Citizen | undefined, bv = 0;
  for (const m of M.minds) {
    if (!m.awake || m.id === c.id || not.includes(m.id)) continue;
    const o = w.cById.get(m.id);
    if (!o || o.home !== c.home) continue;
    const v = (ex.includes(o.prof) ? 2 : 0) + (w.ageOf(o) > 50 && ex.includes('elder') ? 1.2 : 0) + o.edu * 0.3 + (c.rel.get(o.id) ?? 0) / 80 + Math.min(1, w.ageOf(o) / 60);
    if (v > bv) { bv = v; best = o; }
  }
  return best && mindOf(w, best.id) ? best : undefined;
}
