// ─── The Awakening: people drawn together by what draws them ─────────────────
// No circle is founded by decree. Two people who share a bent and know it go off and
// pursue it together; when one of them has done so again and again with two or more
// others, and those others know each other, they have become a circle: those who
// watch the stars, the singers, those who sit and talk of life. A circle meets on its
// own evening, and its meetings feed its members' bents, draw them closer, and give
// them something to talk about.
//
// It changes as its people do. Someone whose bent fades, or who has fallen out with
// the one at its heart, stops coming. Members who settle on different answers to the
// same question (one sees a sign where another counts days) pull against each other,
// and when each side has two or more, the smaller side goes off and meets on its own:
// a rival circle, holding its own answer. Members teach the young of their families
// what they know, and a circle can outlive its founder.

import type { World } from '../world';
import { dice, mindOf, nameOf, remember } from './mind';
import { present } from './perceive';
import { bond } from './bonds';
import { BENT, bentOf, feed, type Interest } from './awaken';
import { ownOf } from './own';
import type { Mind, MindState } from './types';

export interface Circle {
  id: number; k: Interest; name: string; t: number; set: number;
  members: number[]; lead: number;
  met: number[]; // the days it met, latest last (a few kept)
  left: [number, number, string][]; // who stopped coming, when, and why
  held?: string; // the answer its members hold, if they hold one in common
  from?: number; // the circle it broke away from
  ended?: number; endWhy?: string;
}

const NAMES: Record<Interest, string> = {
  sky: 'those who watch the stars', creatures: 'the watchers of beasts', land: 'the walkers', healing: 'those who know the herbs', people: 'those who watch people',
  making: 'the makers', music: 'the singers', stories: 'the tellers', past: 'the keepers of the old days', meaning: 'those who sit and talk of life',
  numbers: 'the counters', gods: 'the vigil-keepers', justice: 'those who ask what is fair', far: 'those who go further',
};
const PLACE: Record<Interest, string> = { sky: 'on the rise after dark', creatures: 'at the edge of the trees', land: 'out on the paths', healing: 'by the herb beds', people: 'in the square', making: 'at a bench', music: 'by the fire', stories: 'by the fire', past: 'at the oldest house', meaning: 'by the well at dusk', numbers: 'over a tally stick', gods: 'at the shrine', justice: 'in the square', far: 'at the last houses' };

/** Those who have gone off together to pursue the bent, by how often: kept on each person's ties. */
export function together(m: Mind, o: number, k: Interest): number { return m.soc[String(o)]?.with?.[k] ?? 0; }

/** Each day: circles form where the same people keep pursuing a bent together; they meet, lose people, and split. */
export function circlesDay(w: World, M: MindState) {
  if (!M.life) return;
  const C = (M.circles ??= []);
  // forming: someone who has pursued a bent with two or more others, three times or more each, and those others know each other
  if (w.tick % 5 === 0) for (const m of M.minds) {
    const c = w.cById.get(m.id);
    if (!m.awake || !c) continue;
    for (const [k, n] of Object.entries(bentsWith(m))) {
      const kk = k as Interest, mates = n.filter((o) => together(m, o, kk) >= 3);
      if (mates.length < 2) continue;
      // a circle for this already meeting here, with any of them in it: the newcomers join it instead
      const old = C.find((x) => x.ended === undefined && x.k === kk && x.set === c.home && [m.id, ...mates].some((id) => x.members.includes(id)) && x.from === undefined);
      if (old) { for (const id of [m.id, ...mates]) if (!old.members.includes(id) && old.members.length < 8 && !old.left.some(([y]) => y === id)) { old.members.push(id); const om = mindOf(w, id); if (om) remember(w, M, om, { k: 'event', txt: `I have started going to ${old.name}, ${PLACE[kk]}`, v: 0.3, w: 0.4, who: old.members.filter((y) => y !== id) }); } continue; }
      const known = mates.filter((o) => mates.some((p) => p !== o && (mindOf(w, o)?.soc[String(p)]?.n ?? 0) > 0));
      if (known.length < 2) continue;
      const x: Circle = { id: M.next++, k: kk, name: NAMES[kk], t: w.tick, set: c.home, members: [m.id, ...known.slice(0, 5)], lead: m.id, met: [], left: [] };
      C.push(x);
      for (const id of x.members) { const om = mindOf(w, id); if (om) remember(w, M, om, { k: 'event', txt: id === m.id ? `We have started meeting, ${x.members.filter((y) => y !== id).map((y) => nameOf(w, y)).join(', ')} and I, ${PLACE[kk]}, for ${BENT[kk].name}` : `${nameOf(w, m.id)} has got a few of us meeting ${PLACE[kk]}, for ${BENT[kk].name}`, v: 0.4, w: 0.5, who: x.members.filter((y) => y !== id) }); }
      M.feed.push({ id: M.next++, t: w.tick, who: m.id, k: 'interest', txt: `${nameOf(w, m.id)} and others have begun meeting: ${x.name}`, by: 'rules' });
    }
  }
  for (const x of C) {
    if (x.ended !== undefined) continue;
    // who has gone: dead, moved away, lost the bent, or fallen out with the one at its heart
    for (const id of x.members.slice()) {
      const c = w.cById.get(id), m = mindOf(w, id);
      const why = !c || !m ? 'died' : c.home !== x.set ? 'moved away' : (bentOf(m, x.k)?.v ?? 0) < 0.2 ? `no longer cares for ${BENT[x.k].name}` : id !== x.lead && m.soc[String(x.lead)]?.st === 'estranged' ? `fell out with ${nameOf(w, x.lead)}` : undefined;
      if (!why) continue;
      x.members = x.members.filter((y) => y !== id); x.left.push([id, w.tick, why]);
      if (id === x.lead && x.members.length) { x.lead = x.members.slice().sort((a, b) => (bentOf(mindOf(w, b)!, x.k)?.v ?? 0) - (bentOf(mindOf(w, a)!, x.k)?.v ?? 0))[0]; }
    }
    if (x.members.length < 2) { x.ended = w.tick; x.endWhy = x.left.length ? `its last members went: ${x.left.slice(-2).map(([id, , y]) => `${nameOf(w, id)} ${y}`).join('; ')}` : 'it dwindled'; continue; }
    // its evening: members who are in town meet
    if ((w.tick + x.id) % 7 !== 0) continue;
    const here = x.members.filter((id) => { const c = w.cById.get(id), s = c && w.sById.get(c.home); return c && s && present(w, c, s); });
    if (here.length < 2) continue;
    x.met.push(w.tick); if (x.met.length > 12) x.met.shift();
    for (const id of here) {
      const m = mindOf(w, id)!, c = w.cById.get(id)!;
      const e = remember(w, M, m, { k: 'event', txt: `I met with ${here.filter((y) => y !== id).map((y) => nameOf(w, y)).join(', ')} ${PLACE[x.k]}, as we do`, v: 0.3, w: 0.35, who: here.filter((y) => y !== id) });
      feed(w, M, m, c, x.k, 0.35, e, e.txt);
      for (const o of here) if (o !== id) bond(w, M, m, c, o, 'together', `we meet ${PLACE[x.k]}`);
    }
    split(w, M, x, here);
  }
}

/** The bents someone pursues with others, and with whom. */
function bentsWith(m: Mind): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [o, S] of Object.entries(m.soc)) for (const [k, n] of Object.entries(S.with ?? {})) if ((n ?? 0) >= 3) (out[k] ??= []).push(+o);
  return out;
}

/** Members who answer the circle's question differently pull apart; with two or more on each side, the smaller side goes. */
function split(w: World, M: MindState, x: Circle, here: number[]) {
  const ans = new Map<string, number[]>();
  for (const id of x.members) {
    const m = mindOf(w, id);
    for (const v of m?.views ?? []) {
      const o = ownOf(M, v.i);
      if (!o || v.c < 0.55 || !BENT[x.k].words.test(`${o.subj} ${o.txt}`)) continue;
      const L = ans.get(o.txt) ?? []; if (!L.includes(id)) L.push(id); ans.set(o.txt, L);
    }
  }
  const sides = [...ans].filter(([, L]) => L.length >= 2).sort((a, b) => b[1].length - a[1].length);
  if (sides.length && !x.held) x.held = sides[0][0];
  if (sides.length < 2 || x.members.length < 4) return;
  const [held, big] = sides[0], [other, small] = sides[1];
  const goers = small.filter((id) => !big.includes(id));
  if (goers.length < 2 || !dice(M, (r) => r.chance(0.3))) return;
  x.held = held;
  x.members = x.members.filter((id) => !goers.includes(id));
  for (const id of goers) x.left.push([id, w.tick, `could not agree that ${held.replace(/\.$/, '').replace(/^[A-Z]/, (s) => s.toLowerCase())}`]);
  const y: Circle = { id: M.next++, k: x.k, name: `${NAMES[x.k]} who hold otherwise`, t: w.tick, set: x.set, members: goers, lead: goers[0], met: [], left: [], held: other, from: x.id };
  (M.circles ??= []).push(y);
  for (const id of [...goers, ...x.members]) {
    const m = mindOf(w, id); if (!m) continue;
    remember(w, M, m, { k: 'event', txt: goers.includes(id) ? `We could not stay with ${nameOf(w, x.lead)}'s lot; we hold that ${other.replace(/\.$/, '').replace(/^[A-Z]/, (s) => s.toLowerCase())}, and we meet on our own now` : `${goers.map((g) => nameOf(w, g)).join(' and ')} have gone off to meet on their own; they would not hold that ${held.replace(/\.$/, '').replace(/^[A-Z]/, (s) => s.toLowerCase())}`, v: -0.2, w: 0.5, who: goers.includes(id) ? x.members : goers });
    const c = w.cById.get(id);
    if (c) for (const o of goers.includes(id) ? x.members : goers) if (here.includes(o)) bond(w, M, m, c, o, 'disagreed', `the circle split over ${BENT[x.k].name}`);
  }
  M.feed.push({ id: M.next++, t: w.tick, who: goers[0], k: 'interest', txt: `${NAMES[x.k]} have split: ${goers.map((g) => nameOf(w, g)).join(' and ')} meet on their own now`, by: 'rules' });
}

export const circlesOf = (M: MindState, id?: number): import('./circles').Circle[] => (M.circles ?? []).filter((x) => id === undefined || x.members.includes(id) || x.left.some(([y]) => y === id));
