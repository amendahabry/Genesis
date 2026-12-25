// ─── Town plan: the layout of one settlement, derived from the simulation ───
// Nothing here is decoration or invention. Every lot stands for something the
// world holds: a household's own home (hut, house or manor, by its estate), the
// communal houses the town's housing is counted in (a longhouse for 12 and 7 per
// house built), each public building in `s.buildings`, the construction site,
// and the land tiles residents actually work. Every resident is placed where
// their state puts them: at the field they work, the building their trade uses,
// the site they build, or at home; those away (army, caravan, settlers) are listed.
//
// The layout is deterministic: the same town on the same day always gives the
// same plan. Lots are allocated outward from the square in a stable order (public
// buildings in the order they were built, households by age), so a growing town
// keeps most of its streets.
//
// The layout follows the land. Lots keep off the lines that the world's roads
// and rivers run along and prefer gentle ground to steep. Streets are the cheapest ways from the square to every door and worked
// field, where climbing and fording cost more and the roads cost less, and each
// person's walk from home to where the plan puts them follows those streets.

import type { World } from './world';
import { BUILDINGS } from './economy';
import { isWater, type BuildingType, type Citizen, type Profession, type Settlement } from './types';

export const CELLS = 3; // building cells along one world tile

export type LotKind = 'plaza' | 'keep' | 'building' | 'site' | 'longhouse' | 'house' | 'dwelling' | 'tents';
export interface Lot {
  id: string; kind: LotKind; gx: number; gy: number; size: number;
  door?: number; // grid index of the street cell in front of it (none if walled in)
  type?: BuildingType; built?: number; progress?: number; // public buildings and the site
  household?: number; estate?: number; cap?: number; // homes
  residents: number[]; // who sleeps here
  present: number[]; // who is here now
}
export type FieldUse = 'farm' | 'fish' | 'wood' | 'hunt' | 'mine';
export interface Field { tile: number; tx: number; ty: number; use: FieldUse; workers: number[] }
export interface Figure {
  id: number; lot?: string; tile?: number; doing: string; home?: string;
  /** Grid cells walked from the home's door to where they spend the day (absent if they stay at home). */
  walk?: number[];
}
/** The cell grid around the town: what runs along each cell and the street network. */
export interface TownGrid {
  off: number; span: number; // cell (gx, gy) is index (gy + off) * span + (gx + off)
  line: Uint8Array; // 0 open land, 1 road, 2 river, 3 a road over a river (a bridge), 255 water or off the map
  slope: Float32Array; // steepness of the cell's tile
  dist: Float32Array; // walking cost from the square (Infinity if unreachable)
  prev: Int32Array; // next cell towards the square (-1 at the square)
  street: Uint8Array; // 1 on a street someone uses
}
export interface Household { key: number; members: number[]; estate: number }
export interface TownPlan {
  sid: number; tick: number; cx: number; cy: number; R: number;
  lots: Lot[]; fields: Field[]; people: Figure[]; away: { id: number; why: string }[];
  households: Household[]; housing: { people: number; capacity: number; tents: number };
  byCell: Map<string, string>; // "gx,gy" -> lot id
  grid: TownGrid;
}

const LINK: [number, number, number, number][] = [[1, 0, 2, 1], [-1, 0, 0, 1], [0, 1, 1, 2], [0, -1, 1, 0]]; // direction, and the cell of the tile it leaves by
const flat = (h: number) => Math.max(0, h); // water lies flat at sea level
/** Roads run between road tiles (and into the town's own tile); rivers between river tiles and into open water. */
export function linksOf(w: World, tx: number, ty: number, cx: number, cy: number) {
  const T = w.T, i = T.idx(tx, ty);
  const out = { road: [] as number[], river: [] as number[], isRoad: false, isRiver: false };
  if (isWater(T.biome[i])) return out;
  out.isRoad = T.road[i] > 0.25;
  out.isRiver = !!T.river[i];
  LINK.forEach(([dx, dy], k) => {
    const nx = tx + dx, ny = ty + dy;
    if (!T.inb(nx, ny)) return;
    const n = T.idx(nx, ny), nw = isWater(T.biome[n]);
    if (out.isRoad && !nw && (T.road[n] > 0.25 || (nx === cx && ny === cy))) out.road.push(k);
    if (out.isRiver && (nw || T.river[n])) out.river.push(k);
  });
  return out;
}
/** Steepness of a tile: the larger height change across it. */
export function tileSlope(w: World, tx: number, ty: number) {
  const T = w.T;
  const h = (x: number, y: number) => flat(T.height[T.idx(Math.min(T.W - 1, Math.max(0, x)), Math.min(T.H - 1, Math.max(0, y)))]);
  return Math.max(Math.abs(h(tx + 1, ty) - h(tx - 1, ty)), Math.abs(h(tx, ty + 1) - h(tx, ty - 1))) / 2;
}

/** The cells walked from one grid cell to another along the streets (both ends included). */
export function routeBetween(g: TownGrid, a: number, b: number): number[] {
  const up = (i: number) => { const p: number[] = []; for (let k = i, n = 0; k >= 0 && n < 4000; k = g.prev[k], n++) p.push(k); return p; };
  const pa = up(a), pb = up(b);
  const at = new Map(pa.map((c, k) => [c, k]));
  for (let m = 0; m < pb.length; m++) {
    const k = at.get(pb[m]);
    if (k !== undefined) return [...pa.slice(0, k + 1), ...pb.slice(0, m).reverse()];
  }
  return [...pa, ...pb.reverse()]; // unreachable: no shared street
}

const FIELD_OF: Partial<Record<Profession, FieldUse>> = { farmer: 'farm', fisher: 'fish', woodcutter: 'wood', hunter: 'hunt', miner: 'mine' };
const BIG = new Set<BuildingType>(['market', 'temple', 'library', 'barracks', 'aqueduct']);
const WORKS_AT: Partial<Record<Profession, BuildingType>> = { craftsman: 'workshop', merchant: 'market', scholar: 'library', priest: 'temple', soldier: 'barracks' };

function h32(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Group the residents into households: a married couple with the children living with them; others alone. */
export function householdsOf(w: World, s: Settlement): Household[] {
  const res = (s._res ?? []).filter((c) => w.cById.has(c.id) && c.home === s.id);
  const here = new Set(res.map((c) => c.id));
  const keyOf = new Map<number, number>();
  const adult = (c: Citizen) => c.prof !== 'child';
  for (const c of res) if (adult(c)) keyOf.set(c.id, c.spouse >= 0 && here.has(c.spouse) && adult(w.cById.get(c.spouse)!) ? Math.min(c.id, c.spouse) : c.id);
  for (const c of res) if (!adult(c)) {
    const p = c.parents.find((id) => here.has(id) && keyOf.has(id));
    keyOf.set(c.id, p !== undefined ? keyOf.get(p)! : c.id);
  }
  const m = new Map<number, Household>();
  for (const c of res) {
    const k = keyOf.get(c.id)!;
    let hh = m.get(k);
    if (!hh) m.set(k, (hh = { key: k, members: [], estate: 0 }));
    hh.members.push(c.id);
    if (adult(c)) hh.estate = Math.max(hh.estate, c.estate);
  }
  for (const hh of m.values()) hh.members.sort((a, b) => a - b);
  return [...m.values()].sort((a, b) => a.key - b.key);
}

/** The plan of a settlement today. */
export function townPlan(w: World, s: Settlement): TownPlan {
  const T = w.T;
  const cx = Math.floor(s.x), cy = Math.floor(s.y);
  const res = (s._res ?? []).filter((c) => w.cById.has(c.id) && c.home === s.id);
  // the land worked from this town decides how far the view reaches
  let reach = Math.max(3, Math.ceil(s.radius) + 1);
  for (const c of res) if (c.workTile >= 0 && FIELD_OF[c.prof]) reach = Math.max(reach, Math.ceil(Math.hypot((c.workTile % T.W) - cx, ((c.workTile / T.W) | 0) - cy)));
  const R = Math.min(9, reach + 1);
  const landCell = (gx: number, gy: number) => {
    const tx = cx + Math.floor(gx / CELLS), ty = cy + Math.floor(gy / CELLS);
    return T.inb(tx, ty) && !isWater(T.biome[T.idx(tx, ty)]);
  };
  // the grid: what runs along each cell, and how steep its tile is
  const rc = R * CELLS;
  const c0 = CELLS / 2;
  const off = rc, span = 2 * rc + CELLS, NC = span * span;
  const gi = (gx: number, gy: number) => (gx < -off || gy < -off || gx >= span - off || gy >= span - off ? -1 : (gy + off) * span + (gx + off));
  const line = new Uint8Array(NC).fill(255), slope = new Float32Array(NC);
  for (let ty = -R; ty <= R; ty++) for (let tx = -R; tx <= R; tx++) {
    const wx = cx + tx, wy = cy + ty;
    if (!T.inb(wx, wy) || isWater(T.biome[T.idx(wx, wy)])) continue;
    const L = linksOf(w, wx, wy, cx, cy), sl = tileSlope(w, wx, wy);
    for (let ly = 0; ly < CELLS; ly++) for (let lx = 0; lx < CELLS; lx++) {
      const k = gi(tx * CELLS + lx, ty * CELLS + ly);
      if (k < 0) continue;
      line[k] = 0; slope[k] = sl;
    }
    const mark = (links: number[], on: boolean, bit: number) => {
      if (!on) return;
      const k = gi(tx * CELLS + 1, ty * CELLS + 1);
      if (k >= 0) line[k] |= bit;
      for (const d of links) { const [, , lx, ly] = LINK[d]; const e = gi(tx * CELLS + lx, ty * CELLS + ly); if (e >= 0) line[e] |= bit; }
    };
    mark(L.road, L.isRoad, 1);
    mark(L.river, L.isRiver, 2);
  }
  const lineAt = (gx: number, gy: number) => { const k = gi(gx, gy); return k < 0 ? 255 : line[k]; };
  // cells outward from the square, gentle ground before steep, ties broken by a fixed hash of the town
  const cells: [number, number, number][] = [];
  for (let gy = -rc; gy < rc + CELLS; gy++) for (let gx = -rc; gx < rc + CELLS; gx++) {
    const d = Math.hypot(gx + 0.5 - c0, gy + 0.5 - c0);
    if (d > rc || !landCell(gx, gy)) continue;
    const k = gi(gx, gy);
    const cost = d + slope[k] * 100 + h32(s.id * 31 + gx, gy) * 0.35;
    cells.push([gx, gy, cost]);
  }
  cells.sort((a, b) => a[2] - b[2]);
  const used = new Map<string, string>();
  const lots: Lot[] = [];
  // nothing is built on a road or a river; the square may sit where the roads meet
  const free = (gx: number, gy: number, n: number, onRoad = false) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (used.has(`${gx + x},${gy + y}`) || !landCell(gx + x, gy + y)) return false;
      const v = lineAt(gx + x, gy + y);
      if (v === 255 || (v & 2) || ((v & 1) && !onRoad)) return false;
    }
    return true;
  };
  let cursor = 0;
  const place = (lot: Omit<Lot, 'gx' | 'gy'>, from = 0): Lot | undefined => {
    for (let i = Math.max(from, 0); i < cells.length; i++) {
      const [gx, gy] = cells[i];
      if (!free(gx, gy, lot.size, lot.kind === 'plaza')) continue;
      const L = { ...lot, gx, gy } as Lot;
      for (let y = 0; y < lot.size; y++) for (let x = 0; x < lot.size; x++) used.set(`${gx + x},${gy + y}`, L.id);
      lots.push(L);
      return L;
    }
    return undefined;
  };
  const f = w.fById.get(s.faction);
  // the square at the heart of town, then the public buildings in the order they were built
  place({ id: 'plaza', kind: 'plaza', size: 2, residents: [], present: [] });
  s.buildings.forEach((b, i) => {
    if (b.type === 'house' || b.type === 'walls') return;
    place({ id: `b${i}`, kind: 'building', type: b.type, built: b.built, size: BIG.has(b.type) ? 2 : 1, residents: [], present: [] });
  });
  if (s.building) place({ id: 'site', kind: 'site', type: s.building.type, progress: s.building.progress / Math.max(1, s.building.need), size: s.building.type === 'house' ? 1 : BIG.has(s.building.type) ? 2 : 1, residents: [], present: [] });
  // homes start beyond the public quarter
  cursor = Math.min(cells.length, Math.max(24, lots.reduce((a, l) => a + l.size * l.size, 0) * 2));
  const households = householdsOf(w, s);
  const ruler = f && f.capital === s.id ? f.ruler : -1;
  const lotOf = new Map<number, string>(); // citizen -> home lot
  // the ruler's household lives in the keep
  const rulerHh = households.find((h) => h.members.includes(ruler));
  if (rulerHh) {
    const k = place({ id: `k${rulerHh.key}`, kind: 'keep', household: rulerHh.key, estate: rulerHh.estate, size: 2, residents: rulerHh.members.slice(), present: [] });
    if (k) for (const id of rulerHh.members) lotOf.set(id, k.id);
  }
  // households with a home of their own
  for (const hh of households) {
    if (hh === rulerHh || hh.estate < 1) continue;
    const L = place({ id: `h${hh.key}`, kind: 'dwelling', household: hh.key, estate: hh.estate, size: hh.estate >= 3 ? 2 : 1, residents: hh.members.slice(), present: [] }, cursor);
    if (L) for (const id of hh.members) lotOf.set(id, L.id);
  }
  // the rest share the town's housing: a longhouse for 12, then 7 in every house built
  const shared: Lot[] = [];
  const longhouse = place({ id: 'long', kind: 'longhouse', cap: 12, size: 2, residents: [], present: [] }, cursor);
  if (longhouse) shared.push(longhouse);
  s.buildings.forEach((b, i) => {
    if (b.type !== 'house') return;
    const L = place({ id: `b${i}`, kind: 'house', type: 'house', built: b.built, cap: 7, size: 1, residents: [], present: [] }, cursor);
    if (L) shared.push(L);
  });
  let si = 0;
  const overflow: number[] = [];
  for (const hh of households) {
    if (hh === rulerHh || hh.estate >= 1) continue;
    for (const id of hh.members) {
      while (si < shared.length && shared[si].residents.length >= (shared[si].cap ?? 0)) si++;
      if (si < shared.length) { shared[si].residents.push(id); lotOf.set(id, shared[si].id); } else overflow.push(id);
    }
  }
  // no room left: tents, four to a cell
  let tents = 0;
  for (let i = 0; i < overflow.length; i += 4) {
    const L = place({ id: `t${i / 4}`, kind: 'tents', size: 1, residents: overflow.slice(i, i + 4), present: [] }, cursor);
    if (L) { tents++; for (const id of L.residents) lotOf.set(id, L.id); }
  }
  // streets: the cheapest ways out from the square, over open land, roads and fords
  const dist = new Float32Array(NC).fill(Infinity), prev = new Int32Array(NC).fill(-1), street = new Uint8Array(NC);
  const blocked = new Uint8Array(NC);
  for (const [key, id] of used) if (id !== 'plaza') { const [x, y] = key.split(',').map(Number); const k = gi(x, y); if (k >= 0) blocked[k] = 1; }
  const heap: number[] = []; // binary heap of cell indices by dist
  const push = (k: number) => { heap.push(k); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (dist[heap[p]] < dist[heap[i]] || (dist[heap[p]] === dist[heap[i]] && heap[p] < heap[i])) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; for (const c of [l, r]) if (c < heap.length && (dist[heap[c]] < dist[heap[m]] || (dist[heap[c]] === dist[heap[m]] && heap[c] < heap[m]))) m = c; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const plazaLot = lots.find((l) => l.kind === 'plaza');
  const well = plazaLot ? gi(plazaLot.gx + 1, plazaLot.gy + 1) : -1; // every street starts at the well in the square
  if (well >= 0) { dist[well] = 0; push(well); }
  const done = new Uint8Array(NC);
  while (heap.length) {
    const k = pop();
    if (done[k]) continue;
    done[k] = 1;
    const x = (k % span) - off, y = ((k / span) | 0) - off;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = gi(x + dx, y + dy);
      if (n < 0 || done[n] || blocked[n] || line[n] === 255) continue;
      const v = line[n];
      const step = ((v & 1) ? 0.45 : 1) + slope[n] * 25 + ((v & 2) && !(v & 1) ? 6 : 0);
      if (dist[k] + step < dist[n]) { dist[n] = dist[k] + step; prev[n] = k; push(n); }
    }
  }
  const pave = (k: number) => { for (let i = k, n = 0; i >= 0 && n < NC; i = prev[i], n++) street[i] = 1; };
  // each lot's door: the nearest street cell beside it, on the side facing the viewer if it is as near
  for (const l of lots) {
    if (l.kind === 'plaza') continue;
    let best = -1, bc = Infinity;
    for (let t = 0; t < l.size; t++) {
      for (const [x, y, back] of [[l.gx + l.size, l.gy + t, 0], [l.gx + t, l.gy + l.size, 0], [l.gx - 1, l.gy + t, 0.6], [l.gx + t, l.gy - 1, 0.6]]) {
        const k = gi(x, y);
        // not onto the river (unless there is nothing else): a doorstep there would stand in its water
        const wet = (line[k] & 2) && !(line[k] & 1) ? 40 : 0;
        if (k >= 0 && Number.isFinite(dist[k]) && dist[k] + back + wet < bc) { bc = dist[k] + back + wet; best = k; }
      }
    }
    if (best >= 0) { l.door = best; pave(best); }
  }
  const doorOf = (l?: Lot) => (l?.kind === 'plaza' ? well : l?.door);
  /** The nearest reachable cell of a worked tile: where a worker steps onto their land. */
  const fieldEntry = (tile: number) => {
    const tx = (tile % T.W) - cx, ty = ((tile / T.W) | 0) - cy;
    let best = -1;
    for (let ly = 0; ly < CELLS; ly++) for (let lx = 0; lx < CELLS; lx++) { const k = gi(tx * CELLS + lx, ty * CELLS + ly); if (k >= 0 && Number.isFinite(dist[k]) && (best < 0 || dist[k] < dist[best])) best = k; }
    return best;
  };
  // fields: the tiles residents work
  const fieldBy = new Map<number, Field>();
  const people: TownPlan['people'] = [];
  const away: TownPlan['away'] = [];
  const lotById = new Map(lots.map((l) => [l.id, l]));
  const firstOf = (t: BuildingType) => lots.find((l) => l.kind === 'building' && l.type === t);
  const plaza = lotById.get('plaza');
  const site = lotById.get('site');
  for (const c of res) {
    const home = lotOf.get(c.id);
    if (c.army !== undefined) { away.push({ id: c.id, why: 'away with the army' }); continue; }
    if (c.migration !== undefined) { away.push({ id: c.id, why: 'on the road with settlers' }); continue; }
    if (c.trip) { away.push({ id: c.id, why: `on a trade journey${w.sById.get(c.trip.to) ? ` to ${w.sById.get(c.trip.to)!.name}` : ''}` }); continue; }
    let lot: Lot | undefined, tile: number | undefined, doing: string;
    const use = FIELD_OF[c.prof];
    if (c.jailUntil > w.tick) { lot = plaza; doing = 'in the stocks'; }
    else if (c.disease) { lot = lotById.get(home ?? ''); doing = 'sick at home'; }
    else if (use && c.workTile >= 0) {
      tile = c.workTile;
      let fd = fieldBy.get(tile);
      if (!fd) fieldBy.set(tile, (fd = { tile, tx: tile % T.W, ty: (tile / T.W) | 0, use, workers: [] }));
      fd.workers.push(c.id);
      doing = { farm: 'working the fields', fish: 'fishing', wood: 'felling timber', hunt: 'hunting', mine: 'quarrying' }[use];
    } else if (WORKS_AT[c.prof]) {
      const b = firstOf(WORKS_AT[c.prof]!);
      if (b) { lot = b; doing = `at the ${BUILDINGS[b.type!].name.toLowerCase()}`; }
      else if (c.prof === 'soldier') { lot = plaza; doing = 'keeping watch'; }
      else if (c.prof === 'merchant' || c.prof === 'priest') { lot = plaza; doing = c.prof === 'merchant' ? 'trading in the square' : 'preaching in the square'; }
      else { lot = lotById.get(home ?? ''); doing = c.prof === 'scholar' ? 'studying at home' : 'working at home'; }
    } else if (c.prof === 'idle' && site) { lot = site; doing = `building the ${BUILDINGS[site.type!].name.toLowerCase()}`; }
    else if (c.prof === 'idle') { lot = plaza; doing = 'looking for work'; }
    else if (c.prof === 'child') { lot = lotById.get(home ?? '') ?? plaza; doing = 'at play'; }
    else { lot = lotById.get(home ?? ''); doing = 'at home'; }
    lot ??= plaza;
    if (lot && tile === undefined) lot.present.push(c.id);
    const fig: Figure = { id: c.id, lot: tile === undefined ? lot?.id : undefined, tile, doing, home };
    // the day's walk: out of the home's door, along the streets, to the door or the land of the day's work
    const from = doorOf(lotById.get(home ?? ''));
    const to = tile !== undefined ? fieldEntry(tile) : lot && lot.id !== home ? doorOf(lot) : undefined;
    if (from !== undefined && from >= 0 && to !== undefined && to >= 0 && from !== to && c.jailUntil <= w.tick) {
      fig.walk = routeBetween({ prev } as TownGrid, from, to);
      for (const k of fig.walk) street[k] = 1;
    }
    people.push(fig);
  }
  const fields = [...fieldBy.values()].sort((a, b) => a.tile - b.tile);
  const capacity = 12 + s.buildings.filter((b) => b.type === 'house').length * 7;
  return {
    sid: s.id, tick: w.tick, cx, cy, R, lots, fields, people, away, households, housing: { people: res.length, capacity, tents }, byCell: used,
    grid: { off, span, line, slope, dist, prev, street },
  };
}
