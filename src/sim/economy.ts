import { clamp } from '../core/util';
import { spendBudget, reserveOf } from './budget';
import type { World } from './world';
import { zeroGoods } from './world';
import {
  type BuildingType, type Citizen, type Faction, type Good, type Profession, type Settlement, BASE_PRICE, DAYS_PER_SEASON, GOODS,
} from './types';
import { professionCounts } from './citizens';
import { book, payUpkeep, spoilRate, storageCap } from './finance';
import { checkRevolt, chooseLeader } from './politics';

export const BUILDINGS: Record<BuildingType, { name: string; wood: number; stone: number; days: number; icon: string; desc: string }> = {
  house: { name: 'Houses', wood: 16, stone: 0, days: 15, icon: '🏠', desc: '+7 housing' },
  granary: { name: 'Granary', wood: 20, stone: 10, days: 35, icon: '🌾', desc: 'Halves food spoilage' },
  workshop: { name: 'Workshop', wood: 25, stone: 10, days: 35, icon: '🔨', desc: 'Artisans +30%' },
  market: { name: 'Market', wood: 30, stone: 20, days: 45, icon: '⚖️', desc: 'Trade and taxes +20%' },
  temple: { name: 'Temple', wood: 20, stone: 40, days: 60, icon: '⛩️', desc: 'Faith, happiness' },
  library: { name: 'Library', wood: 30, stone: 30, days: 60, icon: '📚', desc: 'Scholars +60%' },
  barracks: { name: 'Barracks', wood: 30, stone: 20, days: 45, icon: '🛡️', desc: 'Soldiers train faster' },
  walls: { name: 'Walls', wood: 10, stone: 80, days: 120, icon: '🧱', desc: 'Defense +50%' },
  aqueduct: { name: 'Aqueduct', wood: 10, stone: 100, days: 150, icon: '🚰', desc: 'Health, fewer plagues' },
};

const BUILDING_BIT: Record<BuildingType, number> = { house: 1, granary: 2, workshop: 4, market: 8, temple: 16, library: 32, barracks: 64, walls: 128, aqueduct: 256 };
export function buildingMask(s: Settlement) { let m = 0; for (const b of s.buildings) m |= BUILDING_BIT[b.type]; return m; }
/** Does the settlement have this building? Uses the per-tick bitmask when available. */
export function hasB(s: Settlement, t: BuildingType) {
  return s._bm !== undefined ? (s._bm & BUILDING_BIT[t]) !== 0 : s.buildings.some((b) => b.type === t);
}
export function countB(s: Settlement, t: BuildingType) { let n = 0; for (const b of s.buildings) if (b.type === t) n++; return n; }

export function housingOf(_w: World, s: Settlement) { return 12 + countB(s, 'house') * 7; }

export function toolsBonus(s: Settlement) {
  return 1 + 0.3 * Math.min(1, s.stock.tools / Math.max(1, (s._adults ?? 1) * 0.3)) + (hasB(s, 'workshop') ? 0.05 : 0);
}

export function wageOf(_w: World, s: Settlement) { return s.price.food * 1.7 + 0.3; }

export function sellGoods(w: World, c: Citizen, s: Settlement, g: Good, amt: number) {
  if (amt <= 0) return;
  const income = amt * s.price[g] * (hasB(s, 'market') ? 1.1 : 1);
  const tax = income * s.taxRate;
  s.stock[g] += amt;
  c.wealth += income - tax;
  s.treasury += tax;
  book(s, 'tax', tax);
  s.production[g] += amt;
  s.taxToday = (s.taxToday ?? 0) + tax;
}

export function tileOutputValue(w: World, t: number, prof: Profession): number {
  const T = w.T;
  switch (prof) {
    case 'farmer': return T.fert[t] * (1 - 0.6 * Math.min(1, T.wood[t])) + T.cult[t] * 0.08;
    case 'fisher': return T.fishAcc[t];
    case 'hunter': return T.game[t];
    case 'woodcutter': return T.wood[t];
    case 'miner': return T.stone[t] * 0.6 + T.ore[t] * 1.5;
    default: return 0;
  }
}

export function chooseWorkTile(w: World, s: Settlement, prof: Profession, current: number): number {
  const tiles = s._tiles;
  if (!tiles || !tiles.length) return -1;
  const T = w.T;
  const workers = w.workers;
  let best = -1, bv = 0.02;
  const D = s._tileD;
  for (let k = 0; k < tiles.length; k++) {
    const t = tiles[k];
    const v0 = tileOutputValue(w, t, prof);
    if (v0 <= 0.02) continue;
    const occ = workers[t] - (t === current ? 1 : 0);
    const d = D && D.length === tiles.length ? D[k] : Math.hypot((t % T.W) + 0.5 - s.x, ((t / T.W) | 0) + 0.5 - s.y);
    const v = v0 / (1 + occ * 0.8) - d * 0.012 + (t === current ? 0.03 : 0);
    if (v > bv) { bv = v; best = t; }
  }
  return best;
}

/** Assign a work tile, keeping the per-tile worker counts exact (they are rebuilt identically on load). */
export function setWorkTile(w: World, c: Citizen, t: number) {
  if (c.workTile === t) return;
  if (c.workTile >= 0 && w.workers[c.workTile] > 0) w.workers[c.workTile]--;
  c.workTile = t;
  if (t >= 0) w.workers[t]++;
}

const EST_PROFS: Profession[] = ['farmer', 'fisher', 'hunter', 'woodcutter', 'miner'];
/** Best available tile per producer profession, cached for a few days (career estimates). */
export function bestTileEstimate(w: World, s: Settlement, prof: Profession): number {
  const cache = s.bestTiles;
  if (cache && w.tick - cache.t < 8) return cache.tiles[prof] ?? -1;
  const T = w.T;
  const tiles: Record<string, number> = {};
  const best: Record<string, number> = {};
  for (const p of EST_PROFS) { tiles[p] = -1; best[p] = 0.02; }
  for (const t of s._tiles ?? []) {
    const occ = w.workers[t];
    const d = Math.hypot((t % T.W) + 0.5 - s.x, ((t / T.W) | 0) + 0.5 - s.y) * 0.012;
    const div = 1 / (1 + occ * 0.8);
    for (const p of EST_PROFS) {
      const v0 = tileOutputValue(w, t, p);
      if (v0 <= 0.02) continue;
      const v = v0 * div - d;
      if (v > best[p]) { best[p] = v; tiles[p] = t; }
    }
  }
  s.bestTiles = { t: w.tick, tiles };
  return tiles[prof] ?? -1;
}

// ─── territory ───────────────────────────────────────────────────────────────
/**
 * Rebuild tile ownership, border contacts and work-tile occupancy.
 * `resize` recomputes each settlement's radius from its population; loading a
 * save passes false so the map is rebuilt exactly as it was when saved.
 */
export function recomputeTerritory(w: World, resize = true) {
  const T = w.T;
  T.owner.fill(-1);
  const score = new Float32Array(T.N);
  for (const s of w.settlements) {
    const pop = s._pop ?? 0;
    if (resize) s.radius = clamp(2.5 + Math.sqrt(pop) * 0.5, 2.5, 8.5);
    const R = Math.ceil(s.radius);
    const cx = Math.floor(s.x), cy = Math.floor(s.y);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx, y = cy + dy;
      if (!T.inb(x, y)) continue;
      const d = Math.hypot(dx, dy);
      if (d > s.radius) continue;
      const i = T.idx(x, y);
      const sc = 1 + (s.radius - d) / s.radius + pop * 0.0005;
      if (sc > score[i]) { score[i] = sc; T.owner[i] = s.id; }
    }
  }
  for (const s of w.settlements) s._tiles = [];
  for (let i = 0; i < T.N; i++) {
    const o = T.owner[i];
    if (o >= 0 && T.land(i)) w.sById.get(o)?._tiles!.push(i);
  }
  for (const s of w.settlements) {
    const tiles = s._tiles!;
    const D = new Float32Array(tiles.length);
    for (let k = 0; k < tiles.length; k++) D[k] = Math.hypot((tiles[k] % T.W) + 0.5 - s.x, ((tiles[k] / T.W) | 0) + 0.5 - s.y);
    s._tileD = D;
  }
  // border contacts between factions (used for diplomacy friction): each tile against its east, then its south
  // neighbour, in map order (no allocation per tile: this runs over the whole map)
  const borders = new Map<string, number>();
  const facOf = new Map<number, number>();
  for (const s of w.settlements) facOf.set(s.id, s.faction);
  const edge = (a: number, b: number) => {
    if (b < 0 || b === a) return;
    const fa = facOf.get(a)!, fb = facOf.get(b)!;
    if (fa === fb) return;
    const key = fa < fb ? `${fa}-${fb}` : `${fb}-${fa}`;
    borders.set(key, (borders.get(key) ?? 0) + 1);
  };
  for (let y = 0; y < T.H - 1; y++) for (let x = 0; x < T.W - 1; x++) {
    const i = T.idx(x, y);
    const a = T.owner[i];
    if (a < 0) continue;
    edge(a, T.owner[i + 1]);
    edge(a, T.owner[i + T.W]);
  }
  w.borders = borders;
  // rebuild work-tile occupancy
  if (w.workers.length !== T.N) w.workers = new Uint16Array(T.N);
  w.workers.fill(0);
  for (const c of w.citizens) if (c.workTile >= 0) w.workers[c.workTile]++;
  w.territoryDirty = false;
  w.territoryVersion++;
}

// ─── daily settlement economy ───────────────────────────────────────────────
export function settlementDaily(w: World, s: Settlement) {
  const pop = s._pop ?? 0;
  if (pop === 0) {
    if (w.tick - s.founded > 20) abandon(w, s);
    return;
  }
  const f = w.fById.get(s.faction)!;
  const fx = w.fxOf(s.faction);
  s.peakPop = Math.max(s.peakPop, pop);
  // spoilage and wear: food is perishable, and storage is finite
  const granary = hasB(s, 'granary');
  s.stock.food *= 1 - spoilRate(w, s, granary);
  const storeCap = storageCap(w, s);
  s._cap = storeCap;
  if (s.stock.food > storeCap) s.stock.food -= (s.stock.food - storeCap) * 0.1; // the surplus rots in the open
  s.stock.tools = Math.max(0, s.stock.tools - (s._adults ?? 0) * 0.003);
  s.stock.luxury *= 0.999;
  s.stock.stone *= 0.9985;
  s.stock.ore *= 0.9985;
  s.stock.wood = Math.max(0, s.stock.wood * 0.999 - pop * 0.015); // fuel and repairs
  // prices follow scarcity
  const adults = s._adults ?? 0;
  const target: Record<Good, number> = {
    food: Math.min(pop * 18 + 10, storeCap * 0.7),
    wood: pop * 0.8 + 8 + (s.building ? s.building.wood : 0) * 1.5,
    stone: pop * 0.4 + 4 + (s.building ? s.building.stone : 0) * 1.5,
    ore: adults * 0.25 + 2,
    tools: adults * 0.35 + 1,
    luxury: pop * 0.15 + 1,
  };
  for (const g of GOODS) {
    const ratio = (target[g] + 5) / (s.stock[g] + 5);
    const p = BASE_PRICE[g] * Math.pow(clamp(ratio, 0.06, 8), 0.75);
    s.price[g] += (p - s.price[g]) * 0.08;
  }
  // construction
  const b = s.building;
  if (b && w.tick - (b.started ?? w.tick) > 240 && (b.wood > 0.01 || b.stone > 0.01)) {
    s.building = undefined; // materials never arrived
    s.failedBuild = b.type;
  } else if (b) {
    for (const g of ['wood', 'stone'] as const) {
      if (b[g] > 0) {
        const take = Math.min(b[g], s.stock[g], s.treasury / s.price[g]);
        if (take > 0) { b[g] -= take; s.stock[g] -= take; s.treasury -= take * s.price[g]; book(s, 'build', -take * s.price[g]); }
      }
    }
    if (b.wood <= 0.01 && b.stone <= 0.01) {
      b.progress += 1 + Math.sqrt(pop) * 0.1 * fx.defense;
      if (b.progress >= b.need) {
        s.buildings.push({ type: b.type, built: w.tick });
        s.building = undefined;
        const B = BUILDINGS[b.type];
        if (b.type !== 'house') {
          w.log('settlement', b.type === 'walls' || b.type === 'temple' || b.type === 'aqueduct' ? 3 : 2, `${s.name} completed a ${B.name.toLowerCase()}.`, { set: s.id, fac: s.faction });
          w.hist(s, `Built a ${B.name.toLowerCase()}`);
        }
      }
    }
  }
  // famine & mood (sampled)
  if ((w.tick + s.id) % 5 === 0) {
    let hungry = 0, happy = 0, wealth = 0;
    for (const c of s._res!) { if (c.hunger > 0.45) hungry++; happy += c.happy; wealth += c.wealth; }
    const hf = hungry / pop;
    const prev = s.famine;
    s.famine = clamp(s.famine * 0.8 + hf * 0.4, 0, 1);
    s.happiness = happy / pop;
    s.avgWealth = wealth / pop;
    if (prev < 0.3 && s.famine >= 0.3) {
      const causes = w.causesOf([`set:${s.id}:drought`, `set:${s.id}:blight`, `set:${s.id}:sacked`, `set:${s.id}:flood`, `set:${s.id}:plague`, `set:${s.id}:quake`, `set:${s.id}:locust`], 360);
      const e = w.log('disaster', 3, `Famine grips ${s.name}. The granaries are empty.`, { set: s.id, fac: s.faction, causes });
      w.note(`set:${s.id}:famine`, e);
      w.hist(s, 'Suffered a famine');
      for (const c of s._res!) w.remember(c, { k: 'famine', v: -0.7, w: 0.9, set: s.id, txt: `Lived through the famine in ${s.name}` });
    }
  }
  // trade memory fades
  for (const k in s.tradeWith) {
    s.tradeWith[k] *= 0.994;
    if (s.tradeWith[k] < 1 || !w.sById.has(+k)) delete s.tradeWith[k];
  }
  // daily tax intake (for budgeting)
  s.taxAvg = (s.taxAvg ?? 0) * 0.97 + (s.taxToday ?? 0) * 0.03;
  s.taxToday = 0;
  // season book-keeping
  if (w.tick % DAYS_PER_SEASON === 0) { s.lastProduction = s.production; s.production = zeroGoods(); }
  if (f.capital === s.id) s.loyalty = Math.max(s.loyalty, 0.8);
}

function abandon(w: World, s: Settlement) {
  w.settlements.splice(w.settlements.indexOf(s), 1);
  w.sById.delete(s.id);
  s.abandoned = w.tick;
  w.ruins.push(s);
  if (w.ruins.length > 120) w.ruins.shift();
  w.T.ruin[s.tile] = 1;
  w.dirtyTiles.add(s.tile);
  w.territoryDirty = true;
  w.log('settlement', s.peakPop > 40 ? 4 : 3, `${s.name} has been abandoned. Only ruins remain.`, { set: s.id, fac: s.faction, x: s.x, y: s.y });
  const f = w.fById.get(s.faction);
  if (f) {
    w.hist(f, `Lost ${s.name} (abandoned)`);
    if (f.capital === s.id) f.capital = -1;
  }
  for (const c of w.citizens) {
    if (c.trip && (c.trip.to === s.id)) { /* handled on arrival */ }
  }
}

/** Trade is forbidden when either realm has declared an embargo on the other. */
export function embargoed(w: World, a: number, b: number): boolean {
  if (a === b) return false;
  return !!(w.fById.get(a)?.relations[b]?.embargo || w.fById.get(b)?.relations[a]?.embargo);
}

/** Why a town cannot build this now (or undefined if it can): the same conditions its governor weighs. */
export function buildBlocked(w: World, s: Settlement, f: Faction, type: BuildingType, ignoreCurrent = false): string | undefined {
  const pop = s._pop ?? 0;
  const tech = (t: string, name: string) => (f.techs.includes(t) ? undefined : `needs ${name}`);
  if (s.building && !ignoreCurrent) return `already building a ${BUILDINGS[s.building.type].name.toLowerCase()}`;
  switch (type) {
    case 'house': return undefined;
    case 'granary': return hasB(s, 'granary') ? 'has one' : pop < 15 ? 'needs 15 people' : undefined;
    case 'workshop': return hasB(s, 'workshop') ? 'has one' : pop < 22 ? 'needs 22 people' : undefined;
    case 'market': return hasB(s, 'market') ? 'has one' : pop < 30 ? 'needs 30 people' : tech('currency', 'currency');
    case 'temple': return hasB(s, 'temple') ? 'has one' : s.religion < 0 ? 'the town has no faith' : pop < 20 ? 'needs 20 people' : undefined;
    case 'library': return hasB(s, 'library') ? 'has one' : pop < 30 ? 'needs 30 people' : tech('writing', 'writing');
    case 'barracks': return hasB(s, 'barracks') ? 'has one' : pop < 30 ? 'needs 30 people' : undefined;
    case 'walls': return countB(s, 'walls') >= (pop > 150 ? 2 : 1) ? 'walled already' : pop < 25 ? 'needs 25 people' : tech('masonry', 'masonry');
    case 'aqueduct': return hasB(s, 'aqueduct') ? 'has one' : pop < 80 ? 'needs 80 people' : tech('engineering', 'engineering');
  }
}

// ─── seasonal governance ─────────────────────────────────────────────────────
export function settlementGovern(w: World, s: Settlement) {
  const pop = s._pop ?? 0;
  if (pop === 0) return;
  const f = w.fById.get(s.faction)!;
  const fx = w.fxOf(s.faction);
  if (s.leader < 0 || !w.cById.has(s.leader) || w.cById.get(s.leader)!.home !== s.id) chooseLeader(w, s);
  const L = w.cById.get(s.leader);
  const atWar = Object.values(f.relations).some((r) => r.state === 'war');
  const lt = L?.traits;
  // taxes
  // an overflowing treasury lowers taxes: the coins stay with the households that earned them
  const overflow = clamp((s.treasury / reserveOf(w, s) - 2) / 4, 0, 1);
  s.taxRate = clamp(0.07 + f.culture.collectivism * 0.08 + (atWar ? 0.05 : 0) + (lt ? lt.amb * 0.05 - lt.kind * 0.03 : 0) - (s.happiness < 0.35 ? 0.03 : 0) - overflow * 0.06, 0.03, 0.3);
  // a ruler's decree (Ruler Mode): towns comply as far as they are loyal
  const decree = w.playerRealm() === f ? f.decree : undefined;
  const obey = clamp(0.35 + s.loyalty * 0.65, 0, 1);
  if (decree?.tax !== undefined) s.taxRate = clamp(decree.tax * obey + s.taxRate * (1 - obey), 0.02, 0.4);
  // staffing within budget
  const wage = wageOf(w, s);
  const income = s.taxAvg ?? 0;
  const budgetPosts = Math.max(0, (income * 0.9 + s.treasury / 120) / wage);
  let soldiers = pop * (0.025 + f.culture.militarism * 0.06) + (atWar ? pop * 0.07 : 0) + (lt ? lt.agg * pop * 0.02 : 0);
  let scholars = pop >= 12 ? pop * (0.01 + (f.techs.includes('writing') ? 0.02 : 0) + (lt ? lt.int * 0.02 : 0) + f.culture.openness * 0.01) : 0;
  let priests = s.religion >= 0 ? pop * (0.006 + f.culture.piety * 0.025) : 0;
  if (decree) {
    soldiers *= 1 + ((decree.levy ?? 1) - 1) * obey;
    scholars *= 1 + ((decree.scholars ?? 1) - 1) * obey;
    priests *= 1 + ((decree.priests ?? 1) - 1) * obey;
  }
  const total = soldiers + scholars + priests;
  if (total > budgetPosts && total > 0) {
    const k = budgetPosts / total;
    soldiers *= Math.max(k, atWar ? 0.6 : 0); scholars *= k; priests *= k;
  }
  s.desiredSoldiers = Math.max(atWar ? 2 : 1, Math.round(soldiers)) + (s.defensePosts ?? 0);
  s.desiredScholars = Math.round(scholars);
  s.desiredPriests = Math.round(priests);
  // trade opportunity estimate for would-be merchants
  s.tradeOpp = estimateTrade(w, s);
  // construction: a building the throne ordered comes first, if the town can build it
  const order = decree?.orders?.[s.id];
  if (order && !s.building) {
    delete decree!.orders![s.id];
    if (!buildBlocked(w, s, f, order)) {
      const B = BUILDINGS[order];
      const costMult = order === 'house' ? 1 : 1 + s.buildings.length * 0.03;
      s.building = { type: order, progress: 0, need: B.days, wood: B.wood * costMult, stone: B.stone * costMult, started: w.tick };
      w.log('settlement', 2, `${s.name} began ${order === 'house' ? 'new houses' : order === 'walls' ? 'walls' : `${order === 'aqueduct' ? 'an' : 'a'} ${B.name.toLowerCase()}`} by order of the ${f.rulerTitle}.`, { set: s.id, fac: f.id });
    }
  }
  if (!s.building) {
    const crowd = pop / housingOf(w, s);
    const opts: [BuildingType, number][] = [
      ['house', crowd > 0.8 ? crowd * 3 : 0],
      ['granary', !hasB(s, 'granary') && pop >= 15 ? 2 + (f.techs.includes('pottery') ? 0.5 : 0) : 0],
      ['workshop', !hasB(s, 'workshop') && pop >= 22 ? 1.2 : 0],
      ['market', !hasB(s, 'market') && pop >= 30 && f.techs.includes('currency') ? 1.6 : 0],
      ['temple', !hasB(s, 'temple') && s.religion >= 0 && pop >= 20 ? 0.8 + f.culture.piety : 0],
      ['library', !hasB(s, 'library') && pop >= 30 && f.techs.includes('writing') ? 1.1 + f.culture.openness * 0.5 : 0],
      ['barracks', !hasB(s, 'barracks') && pop >= 30 && f.culture.militarism > 0.5 ? 0.8 + (atWar ? 1 : 0) : 0],
      ['walls', f.techs.includes('masonry') && countB(s, 'walls') < (pop > 150 ? 2 : 1) && pop >= 25 ? (atWar ? 2.5 : 0.6 + f.culture.militarism * 0.5) : 0],
      ['aqueduct', !hasB(s, 'aqueduct') && pop >= 80 && f.techs.includes('engineering') ? 1.5 : 0],
    ];
    // a project that stalled last time waits unless stone is now available
    const failed = s.failedBuild;
    if (failed) for (const o of opts) if (o[0] === failed && s.stock.stone < BUILDINGS[failed as BuildingType].stone) o[1] *= 0.2;
    opts.sort((a, b) => b[1] - a[1]);
    const [type, prio] = opts[0];
    if (prio > 0.5) {
      const B = BUILDINGS[type];
      const costMult = type === 'house' ? 1 : 1 + s.buildings.length * 0.03;
      s.building = { type, progress: 0, need: B.days, wood: B.wood * costMult, stone: B.stone * costMult, started: w.tick };
    }
  }
  // buildings must be maintained
  payUpkeep(w, s);
  // the tithe: a share of the season's taxes goes to the capital
  if (decree?.tithe && s.id !== f.capital) {
    const cap = w.sById.get(f.capital);
    const due = Math.min(s.treasury * 0.5, (s.taxAvg ?? 0) * 30 * decree.tithe * obey);
    if (cap && cap.faction === f.id && due > 0.5) {
      s.treasury -= due; cap.treasury += due;
      book(s, 'tithe', -due); book(cap, 'tithe', due);
    }
  }
  // the surplus is spent by the season's budget (see budget.ts): relief, works, schools, welfare, defence, festivals
  spendBudget(w, s, f, L);
  // loyalty & unrest
  const cap = w.sById.get(f.capital);
  const dCap = cap ? Math.hypot(cap.x - s.x, cap.y - s.y) : 0;
  const ruler = w.cById.get(f.ruler);
  let conquered = 0;
  if (s.conqueredAt && w.tick - s.conqueredAt < 120 * 15) conquered = 0.25;
  const relMatch = s.religion < 0 || f.religion < 0 ? 0 : s.religion === f.religion ? 0.08 : -0.12;
  const loyTarget = clamp(0.5 + s.happiness * 0.35 - dCap * 0.006 - s.taxRate * 0.6 + fx.stability + (ruler ? ruler.traits.cha * 0.12 : -0.1) - conquered + relMatch - (decree?.tithe && s.id !== f.capital ? decree.tithe * 0.4 : 0), 0, 1);
  s.loyalty = clamp(s.loyalty + (loyTarget - s.loyalty) * 0.25, 0, 1);
  s.unrest = clamp(s.unrest * 0.75 + Math.max(0, 0.42 - s.happiness) * 0.6 + Math.max(0, 0.45 - s.loyalty) * 0.5 + s.famine * 0.2 - fx.stability * 0.1, 0, 1);
  if (s.unrest > 0.45) checkRevolt(w, s);
}

function estimateTrade(w: World, s: Settlement): number {
  let best = 0;
  const fx = w.fxOf(s.faction);
  const maxD = 45 * fx.travel;
  for (const o of w.settlements) {
    if (o === s) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d > maxD || !w.reachable(s.faction, s.x, s.y, o.x, o.y)) continue;
    const fo = w.fById.get(o.faction);
    if (fo?.relations[s.faction]?.state === 'war' || embargoed(w, s.faction, o.faction)) continue;
    for (const g of GOODS) {
      const margin = o.price[g] - s.price[g] * 1.1;
      if (margin <= 0) continue;
      const qty = Math.min(8, s.stock[g] * 0.2);
      const days = (d * 2) / (0.6 * fx.travel) + 2;
      best = Math.max(best, (margin * qty * fx.trade) / days);
    }
  }
  return best;
}

export function findTrade(w: World, s: Settlement, c: Citizen): { dest: Settlement; good: Good; qty: number } | undefined {
  const fx = w.fxOf(s.faction);
  const maxD = 45 * fx.travel;
  const capacity = (6 + c.skills.trade / 8) * (w.fById.get(s.faction)!.techs.includes('wheel') ? 1.5 : 1);
  let best: { dest: Settlement; good: Good; qty: number } | undefined, bv = 2;
  for (const o of w.settlements) {
    if (o === s) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d > maxD || !w.reachable(s.faction, s.x, s.y, o.x, o.y)) continue;
    const fo = w.fById.get(o.faction);
    if (fo?.relations[s.faction]?.state === 'war' || embargoed(w, s.faction, o.faction)) continue;
    for (const g of GOODS) {
      const margin = o.price[g] - s.price[g] * 1.1 - d * 0.01;
      if (margin <= 0) continue;
      const qty = Math.min(capacity, s.stock[g] * 0.25, c.wealth / s.price[g]);
      if (qty < 0.5) continue;
      const v = (margin * qty) / (d + 5) * 10;
      if (v > bv) { bv = v; best = { dest: o, good: g, qty }; }
    }
  }
  return best;
}

declare module './types' {
  interface Settlement { _counts?: Record<string, number>; _countsT?: number; _bm?: number; _tileD?: Float32Array; _inf?: number; _cap?: number; }
  interface Faction { _atWar?: boolean; }
}
