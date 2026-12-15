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

import type { World } from './world';
import { BUILDINGS } from './economy';
import { isWater, type BuildingType, type Citizen, type Profession, type Settlement } from './types';

export const CELLS = 3; // building cells along one world tile

export type LotKind = 'plaza' | 'keep' | 'building' | 'site' | 'longhouse' | 'house' | 'dwelling' | 'tents';
export interface Lot {
  id: string; kind: LotKind; gx: number; gy: number; size: number;
  type?: BuildingType; built?: number; progress?: number; // public buildings and the site
  household?: number; estate?: number; cap?: number; // homes
  residents: number[]; // who sleeps here
  present: number[]; // who is here now
}
export type FieldUse = 'farm' | 'fish' | 'wood' | 'hunt' | 'mine';
export interface Field { tile: number; tx: number; ty: number; use: FieldUse; workers: number[] }
export interface Figure { id: number; lot?: string; tile?: number; doing: string; home?: string }
export interface Household { key: number; members: number[]; estate: number }
export interface TownPlan {
  sid: number; tick: number; cx: number; cy: number; R: number;
  lots: Lot[]; fields: Field[]; people: Figure[]; away: { id: number; why: string }[];
  households: Household[]; housing: { people: number; capacity: number; tents: number };
  byCell: Map<string, string>; // "gx,gy" -> lot id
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
  // cells outward from the square, ties broken by a fixed hash of the town
  const cells: [number, number, number][] = [];
  const rc = R * CELLS;
  const c0 = CELLS / 2;
  for (let gy = -rc; gy < rc + CELLS; gy++) for (let gx = -rc; gx < rc + CELLS; gx++) {
    const d = Math.hypot(gx + 0.5 - c0, gy + 0.5 - c0);
    if (d <= rc && landCell(gx, gy)) cells.push([gx, gy, d + h32(s.id * 31 + gx, gy) * 0.35]);
  }
  cells.sort((a, b) => a[2] - b[2]);
  const used = new Map<string, string>();
  const lots: Lot[] = [];
  const free = (gx: number, gy: number, n: number) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (used.has(`${gx + x},${gy + y}`) || !landCell(gx + x, gy + y)) return false;
    return true;
  };
  let cursor = 0;
  const place = (lot: Omit<Lot, 'gx' | 'gy'>, from = 0): Lot | undefined => {
    for (let i = Math.max(from, 0); i < cells.length; i++) {
      const [gx, gy] = cells[i];
      if (!free(gx, gy, lot.size)) continue;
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
    people.push({ id: c.id, lot: tile === undefined ? lot?.id : undefined, tile, doing, home });
  }
  const fields = [...fieldBy.values()].sort((a, b) => a.tile - b.tile);
  const capacity = 12 + s.buildings.filter((b) => b.type === 'house').length * 7;
  return { sid: s.id, tick: w.tick, cx, cy, R, lots, fields, people, away, households, housing: { people: res.length, capacity, tents }, byCell: used };
}
