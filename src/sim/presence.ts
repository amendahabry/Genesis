// ─── The Embodied World: physical presence ────────────────────────────────────
// Where each thinking person of a town is, hour by hour, and what their body is doing there: derived from what
// the simulation already decided for their day (their lived day's slots, src/sim/mind/life.ts), today's
// gatherings and circle meetings (gather.ts, circles.ts), and talks under way. Nothing here is decorative and
// nothing is invented: a person walks to a friend's door because their day says they visit that friend, goes out
// to the high ground after dark because their day says they watch the sky, kneels at the shrine because they pray.
//
// It only reads the world. It draws no random numbers (variety comes from fixed hashes of who and when), keeps
// no state in the world, and so changes nothing in saves, replays or the simulation's own course.
//
// Space is the town plan's cell grid (src/sim/townplan.ts): one cell is 12 m, CELLS cells to a world tile.
// Every place is anchored to something the plan holds (a lot, its door, its doorstep, a field, the square, open
// ground the plan knows), so any view can put the person at its own drawing of that thing: the 2D town view by
// cell, the 3D village by the lot's built door.
//
// A day is a list of legs: stays (at a place, doing something, with someone) and walks between them along the
// town's ways (routeBetween), at a walking pace in metres an hour. People leave a building by its door and go in
// by it; while inside they are not seen.

import { CELLS, routeBetween, townPlan, type Lot, type TownPlan } from './townplan';
import type { World } from './world';
import type { Citizen, Settlement } from './types';
import type { Slot } from './mind/types';
import type { Interest } from './mind/awaken';
import { weatherOf } from './mind/awaken';
import { slotAt } from './mind/life';
import { talkers } from './mind/types';

/** A cell of the plan's grid, in metres. */
export const CELL_M = 12;
/** An adult's walking pace: 4.4 km an hour, in cells an hour. */
export const WALK_CELLS_H = 4400 / CELL_M;

/** What the body is doing: how a view should pose it. */
export type Act = 'walk' | 'stand' | 'sit' | 'work' | 'kneel' | 'gaze' | 'talk' | 'eat' | 'sleep';
/** Why they are where they are: a slot of their day, a gathering, a talk, or someone else's errand they joined. */
export type Cause = Slot['k'] | 'gathering' | 'talk' | 'joined' | 'night';

/** A place, anchored to the plan. `cell` is the grid cell walked to; `x, y` the point stood on (cells, fractional). */
export interface Place {
  key: string; // one key for one shared place: those with the same key at once are together
  name: string; // in words: "home", "Teso's doorstep", "the shrine", "the high ground east of the town"
  x: number; y: number; cell: number;
  lot?: string; inside?: boolean; // inside a lot's building: not seen
  face?: number; // which way one faces there, if it matters (radians in the grid: 0 is +x, π/2 is +y)
  look?: 'up' | 'down'; // the sky, or the ground being worked
}
export interface Stay { k: 'stay'; h0: number; h1: number; at: Place; act: Act; doing: string; cause: Cause; with: number[]; ref?: number }
export interface Walk { k: 'walk'; h0: number; h1: number; from: Place; to: Place; pts: [number, number][]; len: number[]; doing: string; cause: Cause }
export type Leg = Stay | Walk;
/** `partial`: someone shown only for the hours another's day takes them along (a child taught, a friend); otherwise not covered. */
export interface Itinerary { id: number; legs: Leg[]; partial?: boolean }

/** A body at an hour: where, facing which way, doing what, and why. `inside`: in that lot's building, unseen. */
export interface Pose {
  id: number; x: number; y: number; face: number; act: Act; doing: string; cause: Cause;
  inside?: string; place: string; with: number[]; look?: 'up' | 'down';
  /** Where they are walking to, while walking. */
  to?: string;
}

/** A talk under way, as a view knows it: who, and from what hour. The first spoken to is met where they are. */
export interface TalkAt { conv: number; ids: number[]; to: number; h0: number; h1?: number }

/** A day of presence in one town: everyone it covers, the places it found, and the day it was made for. */
export interface PresenceDay { sid: number; tick: number; who: Map<number, Itinerary>; spots: Spots; plan: TownPlan }

// ─── places ────────────────────────────────────────────────────────────────────
const h32 = (a: number, b: number) => {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const cellXY = (p: TownPlan, k: number): [number, number] => [(k % p.grid.span) - p.grid.off + 0.5, Math.floor(k / p.grid.span) - p.grid.off + 0.5];
const cellOf = (p: TownPlan, x: number, y: number) => {
  const gx = Math.floor(x) + p.grid.off, gy = Math.floor(y) + p.grid.off;
  return gx < 0 || gy < 0 || gx >= p.grid.span || gy >= p.grid.span ? -1 : gy * p.grid.span + gx;
};
const centre = (l: Lot): [number, number] => [l.gx + l.size / 2, l.gy + l.size / 2];

/** Open places around the town the plan knows: high ground, the river, the edge of the worked land, the way out. */
interface Spots { high?: Place; river?: Place; wild?: Place; edge?: Place; stones?: Place; well?: Place }
function spotsOf(w: World, p: TownPlan): Spots {
  const T = w.T, g = p.grid, out: Spots = {};
  let reach = 0;
  for (const l of p.lots) { const [x, y] = centre(l); reach = Math.max(reach, Math.hypot(x - CELLS / 2, y - CELLS / 2)); }
  const plaza = p.lots.find((l) => l.kind === 'plaza');
  if (plaza) { const k = cellOf(p, plaza.gx + 1.5, plaza.gy + 1.5); out.well = { key: 'well', name: 'the well in the square', x: plaza.gx + 1.5, y: plaza.gy + 1.5, cell: k, lot: 'plaza' }; }
  const height = (x: number, y: number) => { const tx = p.cx + Math.floor(x / CELLS), ty = p.cy + Math.floor(y / CELLS); return T.inb(tx, ty) ? T.height[T.idx(tx, ty)] : -1; };
  let hi = -Infinity, near = Infinity, far = -Infinity, wildBest = -Infinity, stoneBest = -Infinity;
  for (let k = 0; k < g.line.length; k++) {
    if (g.line[k] === 255 || !Number.isFinite(g.dist[k])) continue;
    const [x, y] = cellXY(p, k), d = Math.hypot(x - CELLS / 2, y - CELLS / 2);
    if (p.byCell.has(`${Math.floor(x)},${Math.floor(y)}`)) continue;
    if (g.line[k] & 2 && d < near) { near = d; out.river = { key: 'river', name: 'the riverbank', x, y, cell: k, look: 'down' }; }
    if (g.line[k] !== 0) continue;
    // a little way out past the last houses, where the sky is open: the highest such ground
    if (d > reach + 1 && d < reach + 6) {
      const s = height(x, y) + h32(p.sid, k) * 0.01;
      if (s > hi) { hi = s; out.high = { key: 'high', name: 'the high ground above the town', x, y, cell: k, look: 'up' }; }
      const sv = h32(p.sid * 7 + 1, k);
      if (sv > stoneBest) { stoneBest = sv; out.stones = { key: 'stones', name: 'the old stones outside the town', x, y, cell: k }; }
    }
    // past the worked land, for creatures and for walking out
    if (d > reach + 5 && d < reach + 12) { const sv = h32(p.sid * 13 + 2, k); if (sv > wildBest) { wildBest = sv; out.wild = { key: 'wild', name: 'the open land past the fields', x, y, cell: k }; } }
    if (d > far && d < reach + 9) { far = d; out.edge = { key: 'edge', name: 'the edge of the town’s land', x, y, cell: k }; }
  }
  return out;
}

/** A lot's places: inside it, and its doorstep (where its people sit out, and where visitors are met). */
function inside(p: TownPlan, l: Lot, name: string): Place {
  const [x, y] = centre(l);
  return { key: `in:${l.id}`, name, x, y, cell: l.door ?? cellOf(p, x, y), lot: l.id, inside: true };
}
function doorstep(p: TownPlan, l: Lot, name: string): Place {
  const [cx, cy] = centre(l);
  if (l.door === undefined || l.kind === 'plaza') {
    const k = cellOf(p, cx, cy);
    return { key: `at:${l.id}`, name, x: cx, y: cy, cell: k, lot: l.id };
  }
  const [dx, dy] = cellXY(p, l.door);
  // between the door's street cell and the building: the doorstep, facing the street
  const x = dx + (cx - dx) * 0.3, y = dy + (cy - dy) * 0.3;
  return { key: `at:${l.id}`, name, x, y, cell: l.door, lot: l.id, face: Math.atan2(dy - cy, dx - cx) };
}
function fieldSpot(w: World, p: TownPlan, tile: number, id: number): Place {
  const T = w.T, x = ((tile % T.W) - p.cx) * CELLS + 0.4 + h32(id, 1) * 2.2, y = (Math.floor(tile / T.W) - p.cy) * CELLS + 0.4 + h32(id, 2) * 2.2;
  return { key: `field:${tile}:${id}`, name: 'the land they work', x, y, cell: cellOf(p, x, y), look: 'down' };
}

/** Where each interest is followed (the circles' own places, gather.ts). */
const BENT_PLACE: Record<Interest, 'high' | 'wild' | 'well' | 'stones' | 'edge' | 'river' | 'workshop' | 'shrine' | 'home' | 'fire'> = {
  sky: 'high', creatures: 'wild', land: 'high', healing: 'home', people: 'well', making: 'workshop', music: 'fire', stories: 'fire',
  past: 'stones', meaning: 'fire', numbers: 'home', gods: 'shrine', justice: 'well', far: 'edge',
};
const BENT_ACT: Partial<Record<Interest, Act>> = { sky: 'gaze', making: 'work', gods: 'kneel', creatures: 'stand', land: 'stand', far: 'stand', people: 'stand', justice: 'stand' };

// ─── a day ─────────────────────────────────────────────────────────────────────
/** What someone means to be doing from an hour on: a place, a pose, words, and why. */
interface Plan1 { h: number; at: Place; act: Act; doing: string; cause: Cause; with: number[]; ref?: number }

/**
 * Presence for a town's thinking people today. `talks`: talks under way (a view's knowledge; omit for none).
 * Covers those with a lived day in this town, and anyone their day takes along (a child taught, a friend
 * who shares what draws them), for the hours they are taken.
 */
export function presenceDay(w: World, plan: TownPlan, talks: TalkAt[] = []): PresenceDay {
  const M = w.ext.mind, s = w.sById.get(plan.sid), spots = spotsOf(w, plan);
  const out: PresenceDay = { sid: plan.sid, tick: plan.tick, who: new Map(), spots, plan };
  if (!M?.life || !s) return out;
  const lots = new Map(plan.lots.map((l) => [l.id, l])), figs = new Map(plan.people.map((f) => [f.id, f]));
  const wx = weatherOf(w, s), cold = w.seasonIdx === 3;
  const fair = (h: number) => !wx.fall && h < 20.5 && !(cold && h > 18);
  const plaza = lots.get('plaza'), temple = plan.lots.find((l) => l.kind === 'building' && l.type === 'temple'), workshop = plan.lots.find((l) => l.kind === 'building' && l.type === 'workshop');
  const homeOf = (id: number) => { const f = figs.get(id); return f?.home ? lots.get(f.home) : undefined; };
  const name = (id: number) => w.cById.get(id)?.name ?? 'someone';
  const shrine = (): Place | undefined => temple ? doorstep(plan, temple, 'the temple') : spots.well && { ...spots.well, key: 'shrine', name: 'the shrine by the well' };
  const fire = (): Place | undefined => plaza && { ...doorstep(plan, plaza, 'the fire in the square'), key: 'fire' };
  const home = (id: number, h: number, out_: boolean): Place | undefined => {
    const l = homeOf(id);
    if (!l) return undefined;
    return out_ && fair(h) ? doorstep(plan, l, `${name(id)}’s doorstep`) : inside(plan, l, `${name(id)}’s home`);
  };
  const workPlace = (id: number): Place | undefined => {
    const f = figs.get(id);
    if (!f) return undefined;
    if (f.tile !== undefined) return fieldSpot(w, plan, f.tile, id);
    const l = f.lot ? lots.get(f.lot) : undefined;
    if (!l) return undefined;
    return l.kind === 'plaza' ? { ...doorstep(plan, l, 'the square'), key: 'square' } : l.id === f.home ? doorstep(plan, l, `${name(id)}’s doorstep`) : doorstep(plan, l, f.doing.replace(/^at /, ''));
  };
  const bentPlace = (id: number, b: Interest, h: number): Place | undefined => {
    switch (BENT_PLACE[b]) {
      case 'workshop': return workshop ? doorstep(plan, workshop, 'the workshop') : home(id, h, true);
      case 'shrine': return shrine();
      case 'fire': return fire();
      case 'home': return home(id, h, true);
      default: return spots[BENT_PLACE[b] as keyof Spots] ?? spots.edge;
    }
  };

  // 1. each thinking person's intentions, from their day
  const base = new Map<number, Plan1[]>();
  for (const m of M.minds) {
    const c = w.cById.get(m.id);
    if (!c || c.home !== plan.sid || !m.life || m.life.day.t !== w.tick || !m.life.day.slots.length || !figs.has(m.id)) continue;
    const L: Plan1[] = [];
    let last: Place | undefined;
    for (const sl of m.life.day.slots) {
      const x = intend(sl, m.id, c, last);
      if (x) { L.push(x); last = x.at; }
    }
    if (L.length) base.set(m.id, L);
  }
  function intend(sl: Slot, id: number, c: Citizen, last: Place | undefined): Plan1 | undefined {
    const P = (at: Place | undefined, act: Act, cause: Cause = sl.k, withs: number[] = []): Plan1 | undefined => at && { h: sl.h, at, act, doing: sl.txt, cause, with: withs };
    switch (sl.k) {
      case 'wake': return P(home(id, sl.h, false), 'stand');
      case 'sleep': return P(home(id, sl.h, false), 'sleep');
      case 'eat': return sl.h > 11 && sl.h < 14 && last && !last.inside ? P({ ...last }, 'eat') : P(home(id, sl.h, false), 'eat');
      case 'work': return P(workPlace(id) ?? home(id, sl.h, true), 'work');
      case 'practice': return P(workPlace(id) ?? home(id, sl.h, true), 'work');
      case 'family': return P(home(id, sl.h, true), 'sit');
      case 'rest': return P(home(id, sl.h, c.health > 0.35), 'sit');
      case 'reflect': return P(home(id, sl.h, true), 'sit');
      case 'pray': return P(shrine(), 'kneel');
      case 'gaze': return P(spots.high ?? spots.edge, 'gaze');
      case 'wander': { const k = h32(id, w.tick) ; return P(k < 0.4 ? spots.wild : k < 0.7 && spots.river ? spots.river : spots.edge ?? spots.wild, 'stand'); }
      case 'teach': return P(home(id, sl.h, true), 'sit', 'teach', sl.who !== undefined ? [sl.who] : []);
      case 'visit': return sl.who === undefined ? undefined : P(home(sl.who, sl.h, true), 'sit', 'visit', [sl.who]);
      case 'pursue': return sl.bent ? P(bentPlace(id, sl.bent, sl.h), BENT_ACT[sl.bent] ?? 'sit', 'pursue', sl.who !== undefined ? [sl.who] : []) : undefined;
    }
  }

  // 2. what today's gatherings ask of them: a town meeting in the square, mourners at the edge of the town, a
  //    wedding in the square, a circle at its own place. The hours are fixed by the kind: none is recorded.
  const windows = new Map<number, { h0: number; h1: number; at: Place; act: Act; doing: string; cause: Cause; with: number[]; ref?: number }[]>();
  const put = (id: number, x: { h0: number; h1: number; at: Place; act: Act; doing: string; cause: Cause; with: number[]; ref?: number }) => { const L = windows.get(id) ?? []; L.push(x); windows.set(id, L); };
  for (const g of M.gatherings ?? []) {
    if (g.t !== w.tick) continue;
    const who = g.who.filter((id) => base.has(id));
    if (g.k === 'assembly' && plaza) for (const id of who) put(id, { h0: 17, h1: 18.4, at: { ...doorstep(plan, plaza, 'the town meeting in the square'), key: `g${g.id}` }, act: 'stand', doing: `at the town meeting over ${g.about}`, cause: 'gathering', with: who.filter((x) => x !== id), ref: g.id });
    if (g.k === 'funeral' && spots.stones) for (const id of who) put(id, { h0: 10, h1: 11.5, at: { ...spots.stones, key: `g${g.id}`, name: 'the burial ground' }, act: 'stand', doing: `at the burial of ${g.about}`, cause: 'gathering', with: who.filter((x) => x !== id), ref: g.id });
    if (g.k === 'wedding' && plaza) for (const id of who) put(id, { h0: 15, h1: 16.4, at: { ...doorstep(plan, plaza, 'the wedding in the square'), key: `g${g.id}` }, act: 'stand', doing: `at the wedding of ${g.about}`, cause: 'gathering', with: who.filter((x) => x !== id), ref: g.id });
    // a family meal is already the evening meal of their days, at home
  }
  for (const x of M.circles ?? []) {
    if (x.ended !== undefined || x.met[x.met.length - 1] !== w.tick) continue;
    const who = x.members.filter((id) => base.has(id)), lead = x.lead;
    const at = bentPlace(lead, x.k, 19.2);
    if (at) for (const id of who) put(id, { h0: 19.2, h1: 21, at: { ...at, key: `c${x.id}`, inside: false }, act: BENT_ACT[x.k] === 'gaze' ? 'gaze' : 'sit', doing: `meets with ${x.name}`, cause: 'gathering', with: who.filter((y) => y !== id), ref: x.id });
  }

  // 3. those their day takes along: a friend who shares what draws them, a child being taught, someone visited.
  //    The simulation counts these hours as spent together by both (life.ts, spend), so both are shown there.
  const free = new Set<Cause>(['family', 'rest', 'reflect', 'wander', 'practice', 'pursue', 'gaze', 'pray', 'teach', 'visit']);
  for (const [id, L] of base) for (let i = 0; i < L.length; i++) {
    const x = L[i];
    if ((x.cause !== 'pursue' && x.cause !== 'teach' && x.cause !== 'visit') || !x.with.length) continue;
    const o = x.with[0], h1 = L[i + 1]?.h ?? 24;
    const theirs = base.get(o), now = theirs ? [...theirs].reverse().find((y) => y.h <= x.h + 0.01) : undefined;
    // the one visited is met at home if their own hour is free; otherwise the visit is made where they are
    if (x.cause === 'visit') {
      if (now && !free.has(now.cause)) { x.at = { ...now.at, key: `${now.at.key}:by`, x: now.at.x + 0.1, y: now.at.y + 0.06, face: Math.atan2(-0.06, -0.1) }; x.act = 'stand'; continue; }
      put(o, { h0: x.h, h1, at: x.at, act: x.act, doing: `has ${name(id)} come to visit`, cause: 'joined', with: [id] });
      continue;
    }
    // a thinking companion comes only if that hour is theirs to give; a child does as they are told
    if (theirs && now && !free.has(now.cause)) { x.with = []; continue; }
    put(o, { h0: x.h, h1, at: x.at, act: x.act, doing: x.cause === 'teach' ? `is taught by ${name(id)}` : `goes along with ${name(id)}`, cause: 'joined', with: [id] });
  }

  // 4. talks under way: the one who spoke first goes to where the other is, and they stay together
  for (const t of talks) {
    const host = t.to, at = whereAt(host, t.h0);
    if (!at) continue;
    const meet: Place = at.inside && homeOf(host) ? doorstep(plan, homeOf(host)!, `${name(host)}’s doorstep`) : at;
    for (const id of t.ids) put(id, { h0: t.h0, h1: t.h1 ?? Math.min(24, t.h0 + 1.5), at: { ...meet, key: `talk${t.conv}` }, act: 'talk', doing: id === host ? 'talks' : `talks with ${name(host)}`, cause: 'talk', with: t.ids.filter((x) => x !== id), ref: t.conv });
  }
  /**
   * Where someone actually is at an hour, as their legs so far have it (they set off a little after an intention's
   * hour, and walk): the place they are at, or the one they are walking to. Talks before this one count.
   */
  function whereAt(id: number, h: number): Place | undefined {
    const c = w.cById.get(id), L = c ? splice(base.get(id), windows.get(id) ?? []) : [];
    if (!c || !L.length) return placeAt(id, h);
    const legs = legsOf(w, plan, c, L);
    const g = legs.find((x) => h >= x.h0 && h < x.h1) ?? (h < legs[0].h0 ? legs[0] : legs[legs.length - 1]);
    return g.k === 'walk' ? g.to : g.at;
  }
  /** Where someone is at an hour: in a window laid over their day (a gathering, going along with someone, a talk), else where their day has them. */
  function placeAt(id: number, h: number): Place | undefined {
    const W = windows.get(id)?.filter((x) => h >= x.h0 && h < x.h1).at(-1);
    if (W) return W.at;
    const L = base.get(id);
    if (L) return [...L].reverse().find((y) => y.h <= h)?.at ?? L[0].at;
    const l = homeOf(id);
    return l ? doorstep(plan, l, `${name(id)}’s doorstep`) : undefined;
  }

  // 5. intentions and windows become legs: stays, and walks between them at a walking pace
  const ids = new Set([...base.keys(), ...windows.keys()]);
  for (const id of ids) {
    const c = w.cById.get(id);
    if (!c) continue;
    const L = splice(base.get(id), windows.get(id) ?? []);
    if (!L.length) continue;
    out.who.set(id, { id, legs: legsOf(w, plan, c, L), partial: !base.has(id) || undefined });
  }
  return out;
}

/** Windows laid over a day's intentions: each holds from its start to its end, then the day resumes. */
function splice(day: Plan1[] | undefined, win: { h0: number; h1: number; at: Place; act: Act; doing: string; cause: Cause; with: number[]; ref?: number }[]): (Plan1 & { h1?: number })[] {
  const L: (Plan1 & { h1?: number })[] = (day ?? []).map((x) => ({ ...x }));
  for (const x of win.sort((a, b) => a.h0 - b.h0)) {
    const resume = day ? [...day].reverse().find((y) => y.h <= x.h1) : undefined;
    // a window from the first moment of the day: they are first where they woke, and go from there
    const woke = L.length && L[0].h >= x.h0 && L[0].h < x.h1 && L[0].at.key !== x.at.key ? { ...L[0], h: Math.max(0, x.h0 - 0.01) } : undefined;
    for (let i = L.length - 1; i >= 0; i--) if (L[i].h >= x.h0 && L[i].h < x.h1) L.splice(i, 1);
    if (woke) L.push(woke);
    L.push({ h: x.h0, h1: day ? undefined : x.h1, at: x.at, act: x.act, doing: x.doing, cause: x.cause, with: x.with, ref: x.ref });
    // the day resumes, unless what was meant for that hour has less than half an hour left
    const next = day?.find((y) => y.h > x.h1)?.h ?? 24;
    if (resume && next - x.h1 >= 0.5 && !L.some((y) => y.h === x.h1)) L.push({ ...resume, h: x.h1 });
  }
  return L.sort((a, b) => a.h - b.h);
}

/** Stays and walks. A walk starts when the intention does (a few minutes either way, by who it is) and takes as long as the way is long. */
function legsOf(w: World, plan: TownPlan, c: Citizen, L: (Plan1 & { h1?: number })[]): Leg[] {
  const out: Leg[] = [];
  const age = w.ageOf(c), pace = WALK_CELLS_H * (age < 10 ? 0.8 : age > 60 ? 0.75 : 1) * (c.health < 0.5 ? 0.8 : 1);
  let t = L[0].h, at = L[0].at;
  for (let i = 0; i < L.length; i++) {
    const x = L[i], end = Math.max(x.h, L[i + 1]?.h ?? x.h1 ?? 24);
    if (i > 0 && x.at.key !== at.key) {
      // the way: out of the door, along the ways, in at the other
      const route = at.cell >= 0 && x.at.cell >= 0 ? routeBetween(plan.grid, at.cell, x.at.cell) : [];
      const pts: [number, number][] = [[at.x, at.y], ...route.map((k) => cellXY(plan, k)), [x.at.x, x.at.y]];
      const len = [0];
      for (let j = 1; j < pts.length; j++) len.push(len[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]));
      // people do not all set off on the hour: up to a quarter of an hour later, by who they are and when; but one
      // going to speak to someone goes at once
      const h0 = Math.max(t, x.h + (x.cause === 'talk' ? 0 : h32(c.id, Math.round(x.h * 10)) * 0.25)), dur = len[len.length - 1] / pace;
      if (h0 > t) out.push({ k: 'stay', h0: t, h1: h0, at, act: out.length ? (out[out.length - 1] as Stay).act ?? 'stand' : 'stand', doing: out.length ? out[out.length - 1].doing : x.doing, cause: out.length ? out[out.length - 1].cause : x.cause, with: [] });
      out.push({ k: 'walk', h0, h1: h0 + dur, from: at, to: x.at, pts, len, doing: `${verbTo(x)} ${x.at.name}`, cause: x.cause });
      t = h0 + dur;
    }
    if (end > t || i === L.length - 1) out.push({ k: 'stay', h0: t, h1: Math.max(t, end), at: x.at, act: x.act, doing: x.doing, cause: x.cause, with: x.with, ref: x.ref });
    t = Math.max(t, end); at = x.at;
  }
  // stays that follow a walk began when it ended: merge a stay into the one before at the same place
  const merged: Leg[] = [];
  for (const g of out) { const p = merged[merged.length - 1]; if (p && p.k === 'stay' && g.k === 'stay' && p.at.key === g.at.key && p.act === g.act && p.doing === g.doing) p.h1 = g.h1; else merged.push(g); }
  return merged;
}
const verbTo = (x: Plan1) => (x.at.inside ? 'going in at' : x.cause === 'visit' ? 'going to see someone at' : x.cause === 'talk' ? 'going to talk at' : 'going to');

// ─── at an hour ────────────────────────────────────────────────────────────────
/** One person's pose at an hour, from their legs alone (no arranging with others). */
export function poseOf(it: Itinerary, hour: number): Pose | undefined {
  const L = it.legs, h = Math.max(0, Math.min(24, hour));
  if (it.partial && (h < L[0].h0 || h >= L[L.length - 1].h1)) return undefined;
  let g = L[L.length - 1];
  if (h < L[0].h0) g = L[0];
  else for (const x of L) if (h >= x.h0 && h < x.h1) { g = x; break; }
  if (g.k === 'walk') {
    const total = g.len[g.len.length - 1], d = total * Math.max(0, Math.min(1, (h - g.h0) / Math.max(1e-6, g.h1 - g.h0)));
    let j = 1;
    while (j < g.len.length - 1 && g.len[j] < d) j++;
    const a = g.pts[j - 1], b = g.pts[j], f = g.len[j] > g.len[j - 1] ? (d - g.len[j - 1]) / (g.len[j] - g.len[j - 1]) : 0;
    return { id: it.id, x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, face: Math.atan2(b[1] - a[1], b[0] - a[0]), act: 'walk', doing: g.doing, cause: g.cause, place: g.from.name, to: g.to.name, with: [] };
  }
  // before the day begins and after it ends, they are in bed
  const night = h < L[0].h0 || (h >= g.h1 && g === L[L.length - 1] && g.act === 'sleep');
  return { id: it.id, x: g.at.x, y: g.at.y, face: g.at.face ?? h32(it.id, 9) * Math.PI * 2, act: night ? 'sleep' : g.act, doing: night ? 'asleep' : g.doing, cause: night ? 'night' : g.cause, inside: g.at.inside ? g.at.lot : undefined, place: g.at.name, with: g.with, look: g.at.look };
}

/**
 * Everyone covered, at an hour, arranged: those who share a place at once stand or sit around it, a little
 * apart and facing its middle (two face each other at a talking distance; more make a ring).
 */
export function posesAt(day: PresenceDay, hour: number): Map<number, Pose> {
  const out = new Map<number, Pose>(), at = new Map<string, Pose[]>();
  for (const it of day.who.values()) {
    const p = poseOf(it, hour);
    if (!p) continue;
    out.set(it.id, p);
    if (p.act === 'walk' || p.inside) continue;
    const g = it.legs.find((x) => x.k === 'stay' && hour >= x.h0 && hour < x.h1) as Stay | undefined;
    const key = g?.at.key ?? `${p.x},${p.y}`;
    if (key.startsWith('field:')) continue; // each works their own strip
    const L = at.get(key) ?? []; L.push(p); at.set(key, L);
  }
  for (const L of at.values()) {
    if (L.length < 2) continue;
    L.sort((a, b) => a.id - b.id);
    const cx = L[0].x, cy = L[0].y;
    // 1.2 m apart for two; a ring for more, about 0.7 m of ring for each
    const r = L.length === 2 ? 0.6 / CELL_M : Math.max(0.9, (0.7 * L.length) / (2 * Math.PI)) / CELL_M;
    const a0 = h32(L[0].id, L.length) * Math.PI * 2;
    L.forEach((p, i) => {
      const a = a0 + (i / L.length) * Math.PI * 2;
      p.x = cx + Math.cos(a) * r; p.y = cy + Math.sin(a) * r;
      p.face = a + Math.PI; // towards the middle
    });
  }
  return out;
}

/** How long two stay together after a talk's last line (hours): a word of leave-taking, then each goes on. */
export const LINGER = 0.1;

/** Talks of the day in a town, as presence needs them: who, the one first spoken to, from what hour, and until when
 *  for those over. Talks over stay in, so the two are not snatched back into their day when a talk ends. */
export function talksAt(w: World, sid: number, hour: number): TalkAt[] {
  const M = w.ext.mind;
  if (!M) return [];
  const out: TalkAt[] = [];
  for (const v of M.convs.slice(-30)) {
    if (v.set !== sid || v.t !== w.tick || v.kind !== 'own') continue;
    const ids = talkers(v).filter((x) => x > 0 && !v.gone?.includes(x));
    if (v.live) { out.push({ conv: v.id, ids, to: v.b, h0: Math.min(v.lines[0]?.h ?? hour, hour) }); continue; }
    // a talk over today: they stayed together until its last line, and a little after, then went on with their day
    const h0 = v.lines[0]?.h, h1 = v.lines[v.lines.length - 1]?.h;
    if (h0 !== undefined && h1 !== undefined) out.push({ conv: v.id, ids, to: v.b, h0, h1: Math.min(24, h1 + LINGER) });
  }
  return out;
}

/** The slot of someone's day at an hour, for views that want only the words. */
export const slotNow = (day: Slot[], hour: number) => slotAt(day, hour);

/**
 * A town's presence as a view keeps it: the plan and the day's presence, made again only when the day changes or a
 * talk begins or ends; the poses for any hour are then a lookup. Shared by the town view and the 3D town.
 */
export class TownPresence {
  plan: TownPlan | null = null;
  day: PresenceDay | null = null;
  private key = '';
  /** The poses at an hour, or none when the town is not the thinking town of a world lived day by day. */
  poses(w: World, s: Settlement, hour: number, plan?: TownPlan): Map<number, Pose> {
    const M = w.ext.mind;
    if (!M?.life || M.set !== s.id) { this.day = null; this.plan = null; this.key = ''; return new Map(); }
    if (plan) this.plan = plan;
    else if (!this.plan || this.plan.sid !== s.id || this.plan.tick !== w.tick) this.plan = townPlan(w, s);
    const talks = talksAt(w, s.id, hour), key = `${this.plan.sid}:${this.plan.tick}:${talks.map((t) => `${t.conv}/${t.ids.join('.')}/${t.h1 ?? ''}`).join(',')}`;
    if (key !== this.key || !this.day) { this.day = presenceDay(w, this.plan, talks); this.key = key; }
    return posesAt(this.day, hour);
  }
}
