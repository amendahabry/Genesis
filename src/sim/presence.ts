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
import { isWater, type Citizen, type Settlement } from './types';
import type { Slot } from './mind/types';
import type { Interest } from './mind/awaken';
import { weatherOf } from './mind/awaken';
import { slotAt } from './mind/life';
import { kinOf } from './mortal';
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
export interface Stay extends Formed { k: 'stay'; h0: number; h1: number; at: Place; act: Act; doing: string; cause: Cause; with: number[]; ref?: number }
/** How a gathering stands, sits or kneels (§ Phase 5): each kind its own way. */
export type Form = 'meeting' | 'funeral' | 'wedding' | 'circle' | 'meal';
/** One's part in a gathering: its form, their role in it, and their order (the most respected first, the closest first). */
export interface Formed { form?: Form; role?: string; rank?: number }
/** A window laid over someone's day (a gathering, going along with someone, a talk). */
interface Win extends Formed { h0: number; h1: number; at: Place; act: Act; doing: string; cause: Cause; with: number[]; ref?: number }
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
  /** At a gathering: its form and their part in it. */
  form?: Form; role?: string;
  /** Talking where they are, in a talk held at a gathering. */
  talking?: boolean;
}

/** A talk under way, as a view knows it: who, and from what hour. The first spoken to is met where they are. */
export interface TalkAt { conv: number; ids: number[]; to: number; h0: number; h1?: number }

/** A day of presence in one town: everyone it covers, the places it found, and the day it was made for. */
export interface PresenceDay { sid: number; tick: number; who: Map<number, Itinerary>; spots: Spots; plan: TownPlan; inPlace?: { ids: number[]; h0: number; h1: number }[] }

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
    if (g.line[k] !== 0) continue;
    // the riverbank: open ground beside the river's channel (not in it: the water is there), the nearest to the town
    const span = g.span, beside = [k - 1, k + 1, k - span, k + span].find((n) => n >= 0 && n < g.line.length && (g.line[n] & 2) && !(g.line[n] & 1));
if (beside !== undefined && d < near) {
      let [rx, ry] = cellXY(p, beside), bx = x + (rx - x) * 0.15, by = y + (ry - y) * 0.15;
      if (d > reach) { // past the houses the river is drawn wider than its channel: the bank of its tile there
        const ax = Math.floor(rx / CELLS), ay = Math.floor(ry / CELLS), t = T.inb(p.cx + ax, p.cy + ay) ? T.idx(p.cx + ax, p.cy + ay) : -1;
        if (t >= 0 && T.river[t]) { const b = riverbank(w, t); bx = ax * CELLS + b.u; by = ay * CELLS + b.v; rx = (ax + 0.5) * CELLS; ry = (ay + 0.5) * CELLS; }
      }
      near = d; out.river = { key: 'river', name: 'the riverbank', x: bx, y: by, cell: k, look: 'down', face: Math.atan2(ry - by, rx - bx) };
    }
    // out on the land the picture's rivers are wider than their channel: no standing place on a river's own tile
    const tx = p.cx + Math.floor(x / CELLS), ty = p.cy + Math.floor(y / CELLS);
    if (d > reach) {
      const riv = (ax: number, ay: number) => T.inb(ax, ay) && !!T.river[T.idx(ax, ay)];
      const cx = ((Math.floor(x) % CELLS) + CELLS) % CELLS, cy = ((Math.floor(y) % CELLS) + CELLS) % CELLS, ex = cx === 0 ? -1 : cx === CELLS - 1 ? 1 : 0, ey = cy === 0 ? -1 : cy === CELLS - 1 ? 1 : 0;
      // (and none in the cells along a river tile's side: its water, meandering, can reach into them)
      if (riv(tx, ty) || (ex && riv(tx + ex, ty)) || (ey && riv(tx, ty + ey)) || (ex && ey && riv(tx + ex, ty + ey))) continue;
    }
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
/**
 * On a river's tile, the corner farthest from water (cells from the tile's own corner), and which way is in from it.
 * The river runs from the middle to the tiles it joins; the sea and lakes are whole tiles. Where the land beside the
 * corner is dry, a few steps over the tile's edge: the river as drawn winds, and can come near its corners.
 */
function riverbank(w: World, tile: number): { u: number; v: number; su: number; sv: number } {
  const T = w.T, tx = tile % T.W, ty = Math.floor(tile / T.W), C = CELLS / 2;
  const wet = (dx: number, dy: number) => T.inb(tx + dx, ty + dy) && isWater(T.biome[T.idx(tx + dx, ty + dy)]);
  const river = (dx: number, dy: number) => T.inb(tx + dx, ty + dy) && !!T.river[T.idx(tx + dx, ty + dy)];
  const dry = (dx: number, dy: number) => T.inb(tx + dx, ty + dy) && !wet(dx, dy) && !river(dx, dy);
  const round: [number, number][] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) round.push([dx, dy]);
  let arms = round.filter(([dx, dy]) => river(dx, dy));
  if (arms.length < 2) arms = arms.concat(round.filter(([dx, dy]) => wet(dx, dy))); // its mouth: on into the sea or a lake
  let best = { u: 0.1, v: 0.1, su: 1, sv: 1 }, far = -1;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const px = sx * (C + (dry(sx, 0) && dry(sx, sy) ? 0.4 : -0.1)), py = sy * (C + (dry(0, sy) && dry(sx, sy) ? 0.4 : -0.1)); // from the tile's middle
    let d = Math.hypot(px, py);
    for (const [ax, ay] of arms) { const t = Math.max(0, Math.min(1, (px * ax + py * ay) / ((ax * ax + ay * ay) * CELLS))); d = Math.min(d, Math.hypot(px - ax * CELLS * t, py - ay * CELLS * t)); }
    for (const [dx, dy] of round) if (wet(dx, dy)) d = Math.min(d, Math.hypot(Math.max(0, Math.abs(px - dx * CELLS) - C), Math.max(0, Math.abs(py - dy * CELLS) - C)));
    if (d > far) { far = d; best = { u: px + C, v: py + C, su: -sx, sv: -sy }; }
  }
  return best;
}
function fieldSpot(w: World, p: TownPlan, tile: number, id: number): Place {
  const T = w.T, bank = T.river[tile] ? riverbank(w, tile) : undefined;
  // (a river's land is worked from its bank; elsewhere anywhere in the tile)
  const u = bank ? bank.u + bank.su * h32(id, 1) * 0.35 : 0.4 + h32(id, 1) * 2.2, v = bank ? bank.v + bank.sv * h32(id, 2) * 0.35 : 0.4 + h32(id, 2) * 2.2;
  const x = ((tile % T.W) - p.cx) * CELLS + u, y = (Math.floor(tile / T.W) - p.cy) * CELLS + v;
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
interface Plan1 extends Formed { h: number; at: Place; act: Act; doing: string; cause: Cause; with: number[]; ref?: number }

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
  /** A part of the square for a gathering: 7 m from its middle (where the well or the fire pit is), on a side of its own. */
  const square = (nm: string, side: number): Place | undefined => {
    if (!plaza) return undefined;
    const d = doorstep(plan, plaza, nm), a = (side * Math.PI) / 2, x = d.x + (Math.cos(a) * 7) / CELL_M, y = d.y + (Math.sin(a) * 7) / CELL_M;
    return { ...d, x, y, cell: cellOf(plan, x, y), face: undefined };
  };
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
  const windows = new Map<number, Win[]>();
  const put = (id: number, x: Win) => { const L = windows.get(id) ?? []; L.push(x); windows.set(id, L); };
  for (const g of M.gatherings ?? []) {
    if (g.t !== w.tick) continue;
    const who = g.who.filter((id) => base.has(id)), others = (id: number) => who.filter((x) => x !== id);
    if (g.k === 'assembly' && plaza) {
      // the most respected speaks first and stands before the others; those who wanted the same stand together
      const order = g.votes ? g.votes.slice().sort((x, y) => y.w - x.w || x.by - y.by).map((v) => v.by) : who;
      const side = (id: number) => g.votes?.find((v) => v.by === id)?.for ?? 'none';
      for (const id of who) { const r = order.indexOf(id); put(id, { h0: GATHER_HOURS.assembly[0], h1: GATHER_HOURS.assembly[1], at: { ...square('the town meeting in the square', 0)!, key: `g${g.id}` }, act: 'stand', doing: `at the town meeting over ${g.about}`, cause: 'gathering', with: others(id), ref: g.id, form: 'meeting', role: r === 0 ? 'lead' : `side:${side(id)}`, rank: r < 0 ? 99 : r }); }
    }
    if (g.k === 'funeral' && spots.stones) {
      // the nearest kin of the dead kneel at the grave; the others stand round, heads bowed
      const dead = deadOf(g.about, g.t), kin = (id: number) => { const c = w.cById.get(id); return !!dead && !!c && (c.spouse === dead || c.parents.includes(dead) || c.children.includes(dead)); };
      for (const id of who) put(id, { h0: GATHER_HOURS.funeral[0], h1: GATHER_HOURS.funeral[1], at: { ...spots.stones, key: `g${g.id}`, name: 'the burial ground', look: 'down' }, act: kin(id) ? 'kneel' : 'stand', doing: `at the burial of ${g.about}`, cause: 'gathering', with: others(id), ref: g.id, form: 'funeral', role: kin(id) ? 'kin' : 'mourner', rank: g.who.indexOf(id) });
    }
    if (g.k === 'wedding' && plaza) {
      // the two in the middle; each one's own people on their side
      const [a, b] = g.who, lean = (id: number) => { const m = M.minds.find((x) => x.id === id), c = w.cById.get(id), A = w.cById.get(a), B = w.cById.get(b);
        const ka = !!(c && A && kinOf(c, A)), kb = !!(c && B && kinOf(c, B)), fa = m?.soc[String(a)]?.aff ?? 0, fb = m?.soc[String(b)]?.aff ?? 0;
        return ka && !kb ? 'a' : kb && !ka ? 'b' : fa > fb + 0.05 ? 'a' : fb > fa + 0.05 ? 'b' : 'guest'; };
      for (const id of who) put(id, { h0: GATHER_HOURS.wedding[0], h1: GATHER_HOURS.wedding[1], at: { ...square('the wedding in the square', 2)!, key: `g${g.id}` }, act: 'stand', doing: id === a || id === b ? `is wed to ${name(id === a ? b : a)}` : `at the wedding of ${g.about}`, cause: 'gathering', with: others(id), ref: g.id, form: 'wedding', role: id === a ? 'couple:a' : id === b ? 'couple:b' : lean(id), rank: g.who.indexOf(id) });
    }
    if (g.k === 'meal') {
      // a household's evening meal: out of doors at their own door when the evening is fair, else indoors as always
      const l = homeOf(who[0]), at = who.filter((id) => homeOf(id) === l);
      if (l && at.length >= 2 && fair(18.5)) for (const id of at) put(id, { h0: GATHER_HOURS.meal[0], h1: GATHER_HOURS.meal[1], at: { ...doorstep(plan, l, `${name(who[0])}’s doorstep`), key: `g${g.id}` }, act: 'eat', doing: 'shares the evening meal out of doors', cause: 'gathering', with: at.filter((x) => x !== id), ref: g.id, form: 'meal', rank: g.who.indexOf(id) });
    }
  }
  /** The one a funeral is for: the archived person of that name who died by then (gather.ts records the name). */
  function deadOf(nm: string, t: number): number | undefined {
    let best: number | undefined, bt = -Infinity;
    for (const [id, a] of w.archive) if (`${a.name} ${a.surname}`.trim() === nm || a.name === nm) if (a.died <= t + 1 && a.died > bt) { bt = a.died; best = id; }
    return best;
  }
  for (const x of M.circles ?? []) {
    if (x.ended !== undefined || x.met[x.met.length - 1] !== w.tick) continue;
    const who = x.members.filter((id) => base.has(id)), lead = x.lead;
    const b = bentPlace(lead, x.k, 19.2), at = b?.key === 'fire' ? square('a fire of their own in the square', 1) : b;
    if (at) for (const id of who) put(id, { h0: 19.2, h1: 21, at: { ...at, key: `c${x.id}`, inside: false }, act: BENT_ACT[x.k] === 'gaze' ? 'gaze' : 'sit', doing: `meets with ${x.name}`, cause: 'gathering', with: who.filter((y) => y !== id), ref: x.id, form: 'circle', role: id === lead ? 'lead' : 'member', rank: id === lead ? 0 : 1 + x.members.indexOf(id) });
  }

  // 3. those their day takes along: a friend who shares what draws them, a child being taught, someone visited.
  //    The simulation counts these hours as spent together by both (life.ts, spend), so both are shown there.
  const free = new Set<Cause>(['family', 'rest', 'reflect', 'wander', 'practice', 'pursue', 'gaze', 'pray', 'teach', 'visit']);
  for (const [id, L] of base) for (let i = 0; i < L.length; i++) {
    const x = L[i];
    if ((x.cause !== 'pursue' && x.cause !== 'teach' && x.cause !== 'visit') || !x.with.length) continue;
    const o = x.with[0], h1 = L[i + 1]?.h ?? 24;
    const theirs = base.get(o), plain = theirs ? [...theirs].reverse().find((y) => y.h <= x.h + 0.01) : undefined;
    // a gathering they are at (a meeting, a burial, a wedding, a circle) is where they are, whatever their day says
    const met = windows.get(o)?.find((y) => x.h + 0.01 >= y.h0 && x.h < y.h1);
    const now = met ? { at: met.at, cause: met.cause } : plain;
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
    // a talk among those gathered (a meeting, a circle, a household at table): held where they are, as they are
    const gkey = (id: number) => windows.get(id)?.find((x) => t.h0 >= x.h0 && t.h0 < x.h1 && /^[gc]\d/.test(x.at.key))?.at.key;
    const k0 = gkey(t.ids[0]);
    if (k0 && t.ids.length >= 2 && t.ids.every((id) => gkey(id) === k0)) { (out.inPlace ??= []).push({ ids: t.ids, h0: t.h0, h1: t.h1 ?? Math.min(24, t.h0 + 1.5) }); continue; }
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
function splice(day: Plan1[] | undefined, win: Win[]): (Plan1 & { h1?: number })[] {
  const L: (Plan1 & { h1?: number })[] = (day ?? []).map((x) => ({ ...x }));
  for (const x of win.sort((a, b) => a.h0 - b.h0)) {
    const resume = day ? [...day].reverse().find((y) => y.h <= x.h1) : undefined;
    // a window from the first moment of the day: they are first where they woke, and go from there
    const woke = L.length && L[0].h >= x.h0 && L[0].h < x.h1 && L[0].at.key !== x.at.key ? { ...L[0], h: Math.max(0, x.h0 - 0.01) } : undefined;
    for (let i = L.length - 1; i >= 0; i--) if (L[i].h >= x.h0 && L[i].h < x.h1) L.splice(i, 1);
    if (woke) L.push(woke);
    L.push({ h: x.h0, h1: day ? undefined : x.h1, at: x.at, act: x.act, doing: x.doing, cause: x.cause, with: x.with, ref: x.ref, form: x.form, role: x.role, rank: x.rank });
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
    if (end > t || i === L.length - 1) out.push({ k: 'stay', h0: t, h1: Math.max(t, end), at: x.at, act: x.act, doing: x.doing, cause: x.cause, with: x.with, ref: x.ref, form: x.form, role: x.role, rank: x.rank });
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
  return { id: it.id, x: g.at.x, y: g.at.y, face: g.at.face ?? h32(it.id, 9) * Math.PI * 2, act: night ? 'sleep' : g.act, doing: night ? 'asleep' : g.doing, cause: night ? 'night' : g.cause, inside: g.at.inside ? g.at.lot : undefined, place: g.at.name, with: g.with, look: g.at.look, form: g.form, role: g.role };
}

/**
 * Everyone covered, at an hour, arranged: those who share a place at once stand or sit around it, a little
 * apart and facing its middle (two face each other at a talking distance; more make a ring).
 */
export function posesAt(day: PresenceDay, hour: number): Map<number, Pose> {
  const out = new Map<number, Pose>(), at = new Map<string, Placed[]>();
  for (const it of day.who.values()) {
    const p = poseOf(it, hour);
    if (!p) continue;
    out.set(it.id, p);
    if (p.act === 'walk' || p.inside) continue;
    const g = it.legs.find((x) => x.k === 'stay' && hour >= x.h0 && hour < x.h1) as Stay | undefined;
    const key = g?.at.key ?? `${p.x},${p.y}`;
    if (key.startsWith('field:')) continue; // each works their own strip
    const L = at.get(key) ?? []; L.push({ p, g }); at.set(key, L);
  }
  for (const [key, L] of at) if (L.length >= 2) arrange(key, L);
  // a talk held where they are gathered: they talk where they stand, sit or kneel, and the gathering keeps its shape
  for (const t of day.inPlace ?? []) if (hour >= t.h0 && hour < t.h1) for (const id of t.ids) {
    const p = out.get(id);
    if (!p || p.inside || p.act === 'walk' || p.act === 'sleep') continue;
    p.talking = true;
    if (p.act === 'stand') p.act = 'talk';
  }
  return out;
}

interface Placed { p: Pose; g?: Stay }
const TAU = Math.PI * 2, M1 = 1 / CELL_M;
/** A number in [0, 1) from a string: which way a gathering turns, the same each time. */
const hstr = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };

/**
 * Those at one place, arranged as what brings them there asks (sizes in metres; positions in plan cells):
 * - a town meeting: the most respected before the others, who stand in an arc facing them, those of one mind together;
 * - a burial: the nearest kin kneeling at the grave, the others in a ring behind them;
 * - a wedding: the two facing each other in the middle, each one's own people on their side of the ring around them;
 * - a circle: seated in a ring, the one who leads it at its head; a household at its meal: close round, seated;
 * - otherwise (a visit, a talk, sitting out together): two face each other 1.2 m apart, more make a ring.
 */
function arrange(key: string, L: Placed[]) {
  const form = L.find((e) => e.g?.form)?.g?.form, cx = L[0].p.x, cy = L[0].p.y;
  const place = (e: Placed, a: number, r: number, face = a + Math.PI) => { e.p.x = cx + Math.cos(a) * r * M1; e.p.y = cy + Math.sin(a) * r * M1; e.p.face = face; e.p.form = form; e.p.role = e.g?.role; };
  const byRank = (x: Placed, y: Placed) => (x.g?.rank ?? 99) - (y.g?.rank ?? 99) || x.p.id - y.p.id;
  const ring = (E: Placed[], r: number, a0: number) => E.forEach((e, i) => place(e, a0 + (i / E.length) * TAU, r));
  /** Along an arc centred on `mid`, each `gap` metres from the next. */
  const arc = (E: (Placed | null)[], r: number, mid: number, gap: number, most = Math.PI * 0.95) => {
    const span = Math.min(most, (E.length * gap) / r);
    E.forEach((e, i) => { if (e) place(e, mid - span / 2 + (span * (i + 0.5)) / E.length, r); });
  };
  const a0 = hstr(key) * TAU;
  switch (form) {
    case 'meeting': {
      const lead = L.find((e) => e.g?.role === 'lead') ?? L.slice().sort(byRank)[0];
      const SIDES = ['side:share', 'side:pray', 'side:wait', 'side:none'], sideOf = (e: Placed) => SIDES.indexOf(e.g?.role ?? 'side:none');
      const crowd = L.filter((e) => e !== lead).sort((x, y) => sideOf(x) - sideOf(y) || byRank(x, y));
      // a step's gap between those of one mind and the next
      const slots: (Placed | null)[] = [];
      crowd.forEach((e, i) => { if (i && sideOf(e) !== sideOf(crowd[i - 1])) slots.push(null); slots.push(e); });
      place(lead, 0, 0, a0); // facing the crowd
      arc(slots, Math.max(2.6, (slots.length * 0.8) / (Math.PI * 0.9)), a0, 0.8);
      return;
    }
    case 'funeral': {
      const kin = L.filter((e) => e.g?.role === 'kin').sort(byRank), rest = L.filter((e) => e.g?.role !== 'kin').sort(byRank);
      const r1 = Math.max(1.0, (kin.length * 0.7) / TAU), r2 = Math.max(r1 + 1.2, (rest.length * 0.75) / TAU);
      ring(kin, r1, a0); ring(rest, r2, a0 + Math.PI / Math.max(1, rest.length));
      return;
    }
    case 'wedding': {
      const A = L.find((e) => e.g?.role === 'couple:a'), B = L.find((e) => e.g?.role === 'couple:b');
      if (A) place(A, a0, 0.45, a0 + Math.PI);
      if (B) place(B, a0 + Math.PI, 0.45, a0);
      const guests = L.filter((e) => e !== A && e !== B).sort(byRank), free = guests.filter((e) => e.g?.role === 'guest');
      const sa = [...guests.filter((e) => e.g?.role === 'a'), ...free.filter((_, i) => i % 2 === 0)], sb = [...guests.filter((e) => e.g?.role === 'b'), ...free.filter((_, i) => i % 2 === 1)];
      const R = Math.max(2.4, (guests.length * 0.8) / TAU);
      arc(sa, R, a0, 0.8); arc(sb, R, a0 + Math.PI, 0.8);
      return;
    }
    case 'circle': ring(L.sort(byRank), Math.max(1.2, (L.length * 0.8) / TAU), a0); return;
    case 'meal': ring(L.sort(byRank), Math.max(0.75, (L.length * 0.65) / TAU), a0); return;
  }
  // 1.2 m apart for two; a ring for more, about 0.7 m of ring for each
  L.sort((a, b) => a.p.id - b.p.id);
  const r = L.length === 2 ? 0.6 / CELL_M : Math.max(0.9, (0.7 * L.length) / TAU) / CELL_M;
  const b0 = h32(L[0].p.id, L.length) * TAU;
  L.forEach((e, i) => {
    const a = b0 + (i / L.length) * TAU;
    e.p.x = cx + Math.cos(a) * r; e.p.y = cy + Math.sin(a) * r;
    e.p.face = a + Math.PI; // towards the middle
  });
}

/** What a gathering brings to its place, for views to draw: the grave at a burial, the fire a circle sits round. */
export interface Prop { k: 'grave' | 'fire'; x: number; y: number; key: string; name: string }
export function propsAt(day: PresenceDay, hour: number): Prop[] {
  const out = new Map<string, Prop>();
  for (const it of day.who.values()) {
    const g = it.legs.find((x) => x.k === 'stay' && hour >= x.h0 && hour < x.h1) as Stay | undefined;
    if (!g || (g.form !== 'funeral' && g.form !== 'circle') || out.has(g.at.key)) continue;
    out.set(g.at.key, { k: g.form === 'funeral' ? 'grave' : 'fire', x: g.at.x, y: g.at.y, key: g.at.key, name: g.at.name });
  }
  return [...out.values()];
}

/** How long two stay together after a talk's last line (hours): a word of leave-taking, then each goes on. */
export const LINGER = 0.1;
/** How long two stand waiting for the next words of a talk under way (hours) before going on with their day: a slow
 *  model's answer takes a few hours of a short live day. */
export const WAIT = 4;
/** The hour by which those still talking go home. */
export const PART = 22.5;

/** Talks of the day in a town, as presence needs them: who, the one first spoken to, from what hour, and until when
 *  for those over. Talks over stay in, so the two are not snatched back into their day when a talk ends. */
export function talksAt(w: World, sid: number, hour: number): TalkAt[] {
  const M = w.ext.mind;
  if (!M) return [];
  const out: TalkAt[] = [];
  // the talks the rules held today (with no model, all of them): at the hours their own days left free (ruleTalks)
  for (const [id, r] of ruleTalks(w, sid)) out.push({ conv: id, ids: r.ids, to: r.to, h0: r.hs[0], h1: r.h1 });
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

// ─── the rules' talks, in the day ─────────────────────────────────────────────────────────────────────────────
// With no language model the rules still hold talks (converse.ts: a question asked, news passed on, an idea argued,
// a word at work), recorded for the day with no hour: the simulation counts days, not hours. A view that plays the
// day by the hour needs one. It is found here from the two people's own day, as the rest of presence is: the first
// to speak takes it up in an hour their day leaves free (or, for a word in passing, any waking hour), when the other
// is up and neither is already in another talk; each line takes as long as its words. Fixed hashes, no state kept
// in the world: the same day always gives the same hours, and nothing in saves, replays or the course of the world
// changes. A talk whose lines already carry their hours (a model's, held a turn at a time) keeps them.
const TALK_FREE = new Set<Slot['k']>(['visit', 'family', 'rest', 'reflect', 'wander', 'practice', 'pursue', 'gaze', 'pray', 'teach', 'eat']);
const IN_PASSING = new Set(['smalltalk', 'news', 'deal', 'report']);
/** How long a line takes to say, in the day's hours: its words, within bounds. */
export const lineHours = (txt: string) => Math.min(0.9, Math.max(0.2, txt.split(/\s+/).length * 0.03));
export interface RuleTalk { ids: number[]; to: number; hs: number[]; h1: number }
const ruleMemo = new WeakMap<object, { key: string; out: Map<number, RuleTalk> }>();
/** Today's talks held by the rules in a town, each with when it began, when each line was said, and until when the
 *  two stay together (hours). Keyed by conversation. */
export function ruleTalks(w: World, sid: number): Map<number, RuleTalk> {
  const M = w.ext.mind;
  if (!M?.life || M.set !== sid) return new Map();
  const today: import('./mind/types').Conversation[] = [];
  for (let i = M.convs.length - 1; i >= 0 && M.convs[i].t >= w.tick; i--) {
    const v = M.convs[i];
    if (v.t === w.tick && v.set === sid && v.kind !== 'own' && v.kind !== 'player' && !v.live && v.lines.length && v.lines[0].h === undefined) today.push(v);
  }
  today.reverse();
  const key = `${w.tick}:${sid}:${today.map((v) => v.id).join(',')}:${(M.gatherings ?? []).filter((g) => g.t === w.tick).map((g) => g.id).join(',')}:${(M.circles ?? []).filter((x) => x.met[x.met.length - 1] === w.tick).map((x) => x.id).join(',')}`, memo = ruleMemo.get(M);
  if (memo?.key === key) return memo.out;
  const out = new Map<number, RuleTalk>(), busy = new Map<number, [number, number][]>();
  const slots = (id: number) => { const m = M.minds.find((x) => x.id === id); return m?.life?.day.t === w.tick ? m.life.day.slots : undefined; };
  const up = (id: number, h: number) => { const d = slots(id); if (!d) return h >= 7 && h < 21; const s = slotAt(d, h); return !!s && s.k !== 'sleep'; };
  const free = (id: number, h0: number, h1: number) => !(busy.get(id) ?? []).some(([a, b]) => h0 < b && h1 > a);
  // the day's gatherings and circle meetings come first: no one is called away from a burial, a wedding or the table
  const hold = (id: number, h0: number, h1: number) => { const L = busy.get(id) ?? []; L.push([h0, h1]); busy.set(id, L); };
  for (const g of M.gatherings ?? []) if (g.t === w.tick && GATHER_HOURS[g.k]) for (const id of g.who) hold(id, ...GATHER_HOURS[g.k]);
  for (const x of M.circles ?? []) if (x.ended === undefined && x.met[x.met.length - 1] === w.tick) for (const id of x.members) hold(id, 19.2, 21);
  for (const v of today) {
    const ids = talkers(v).filter((x) => x > 0 && !v.gone?.includes(x) && w.cById.get(x)?.home === sid);
    if (ids.length < 2 || !ids.includes(v.a)) continue;
    const durs = v.lines.map((l) => lineHours(l.txt)), len = durs.reduce((x, y) => x + y, 0) + LINGER;
    const passing = IN_PASSING.has(v.kind), mine = slots(v.a) ?? [];
    // the hours it could begin: the start of a slot of the first speaker's that fits (a little into it), else midday
    let cands = mine.filter((s) => s.h >= 7 && s.h + len <= 21.5 && (passing ? s.k !== 'sleep' : TALK_FREE.has(s.k))).map((s) => s.h + 0.15 + h32(v.id, Math.round(s.h * 10)) * 0.35);
    cands = cands.filter((h) => ids.every((id) => up(id, h) && up(id, h + len) && free(id, h, h + len)));
    if (!cands.length) cands = [12.4, 17.6, 19.9].filter((h) => ids.every((id) => free(id, h, h + len)));
    if (!cands.length) continue;
    const h0 = cands[Math.floor(h32(v.id, w.tick) * cands.length)];
    const hs: number[] = [];
    let h = h0;
    for (const d of durs) { hs.push(h); h += d; }
    const h1 = Math.min(24, h + LINGER);
    for (const id of ids) hold(id, h0, h1);
    out.set(v.id, { ids, to: v.b, hs, h1 });
  }
  ruleMemo.set(M, { key, out });
  return out;
}

/** The hours a gathering is held at, by its kind (as presence places it), and when each of its recorded words is said
 *  there: spread over its hours. A meal is out of doors only on a fair evening; indoors, its words are not heard. */
export const GATHER_HOURS: Record<string, [number, number]> = { assembly: [17, 18.4], funeral: [10, 11.5], wedding: [15, 16.4], meal: [18.5, 19.4] };
export function gatherLineHours(g: { k: string; lines: unknown[] }): number[] {
  const at = GATHER_HOURS[g.k];
  if (!at || !g.lines.length) return [];
  const step = (at[1] - at[0] - 0.2) / g.lines.length;
  return g.lines.map((_, i) => at[0] + 0.1 + i * step);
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
  /** Talks under way as this view has shown them: together from h0 until h1, `n` lines said so far. */
  private held = new Map<number, { h0: number; h1: number; n: number }>();
  private heldAt = -1;
  /**
   * How long those in a talk under way stay together, when each line may take the model seconds or a minute: from when
   * the talk was first seen until WAIT after its last line, longer with each line. If they had gone their ways when a
   * late line comes, they walk back to each other rather than appear there; a talk that ends while they still stand
   * together ends then, not back at its last line.
   */
  private hold(w: World, talks: TalkAt[], hour: number): TalkAt[] {
    if (this.heldAt !== w.tick) { this.heldAt = w.tick; this.held.clear(); }
    const M = w.ext.mind!;
    return talks.map((t) => {
      const v = M.convs.find((x) => x.id === t.conv);
      let s = this.held.get(t.conv);
      if (!v?.live) {
        if (!s || t.h1 === undefined) return t;
        if (s.n >= 0) { if (hour >= s.h0 && hour < s.h1) s.h1 = Math.min(24, hour + LINGER); s.n = -1; } // over: seen just now
        return { ...t, h0: s.h0, h1: s.h1 };
      }
      const last = v.lines[v.lines.length - 1]?.h, until = (h: number) => Math.max(Math.min(24, h + 0.5), Math.min(PART, h + WAIT));
      if (!s) this.held.set(t.conv, s = { h0: t.h0, h1: until(last ?? t.h0), n: v.lines.length });
      else if (s.n !== v.lines.length) {
        s.n = v.lines.length;
        if (hour >= s.h1) s.h0 = hour;
        s.h1 = until(last ?? hour);
      }
      return { ...t, h0: s.h0, h1: s.h1 };
    });
  }
  /** The poses at an hour, or none when the town is not the thinking town of a world lived day by day. */
  poses(w: World, s: Settlement, hour: number, plan?: TownPlan): Map<number, Pose> {
    const M = w.ext.mind;
    if (!M?.life || M.set !== s.id) { this.day = null; this.plan = null; this.key = ''; return new Map(); }
    if (plan) this.plan = plan;
    else if (!this.plan || this.plan.sid !== s.id || this.plan.tick !== w.tick) this.plan = townPlan(w, s);
    const talks = this.hold(w, talksAt(w, s.id, hour), hour), key = `${this.plan.sid}:${this.plan.tick}:${talks.map((t) => `${t.conv}/${t.ids.join('.')}/${t.h0}/${t.h1 ?? ''}`).join(',')}`;
    if (key !== this.key || !this.day) { this.day = presenceDay(w, this.plan, talks); this.key = key; }
    return posesAt(this.day, hour);
  }
}
