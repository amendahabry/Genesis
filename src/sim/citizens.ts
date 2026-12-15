import { clamp } from '../core/util';
import type { World } from './world';
import { emptyCounts } from './world';
import {
  type Citizen, type Settlement, type Profession, type Good, DAYS_PER_YEAR, DAYS_PER_SEASON, GOODS,
} from './types';
import { housingOf, toolsBonus, wageOf, sellGoods, chooseWorkTile, tileOutputValue, findTrade, hasB, bestTileEstimate, setWorkTile } from './economy';
import { startMigration, relocate, maybeFoundReligion, tryConvert, infect } from './society';
import { book } from './finance';
import { comingOfAge, schooling, checkCareer, checkAmbition, considerHome, professionAffinity, ambitionGoalBonus, socialClass, placeAppeal, fearPush } from './persona';
import { commitTheft, considerCrime, caravanRobbery, murderTrial } from './crime';
import { inheritDynasty } from './statecraft';

const SEASON_FARM = [0.9, 1.3, 1.25, 0.15];
const ADULT_AGE = 14;
/** Fertility is evaluated every BIRTH_CHECK days (staggered by id) with a matching probability. */
const BIRTH_CHECK = 5;

export function updateCitizen(w: World, c: Citizen) {
  const age = w.ageOf(c);
  const s = c._s;

  // ── life stages ──
  if (c.prof === 'child' && age >= ADULT_AGE) {
    c.prof = 'idle';
    c.profSince = w.tick;
    c.nextThink = w.tick + 1;
    w.hist(c, `Came of age${s ? ' in ' + s.name : ''}`);
    comingOfAge(w, c, s);
  } else if (c.prof !== 'child' && c.prof !== 'elder' && age > 58 + c.traits.str * 10 && c.army === undefined && !c.trip && c.migration === undefined) {
    c.prof = 'elder';
    c.profSince = w.tick;
    setWorkTile(w, c, -1);
    w.hist(c, 'Retired as an elder');
  }

  // ── eating ──
  if (c.migration === undefined) eat(w, c, s);

  // ── health & disease ──
  const fx = w.fxOf(c.faction);
  if (c.hunger > 0.45) c.health -= (c.hunger - 0.4) * 0.03;
  if (c.disease) {
    const p = w.plagues.find((x) => x.id === c.disease);
    if (p && !p.ended) {
      c.health -= p.lethality * 0.028 * (1 - fx.health * 0.6) * (age < 5 || age > 60 ? 1.5 : 1);
      if (w.rng.chance(1 / p.duration)) {
        c.disease = 0;
        c.immune.push(p.id);
        if (c.immune.length > 8) c.immune.shift();
      }
    } else c.disease = 0;
  }
  if (w.seasonIdx === 3 && s && w.T.temp[s.tile] < 0.45) {
    // winter in cold lands needs firewood
    const needWood = 0.04;
    if (s.stock.wood >= needWood) s.stock.wood -= needWood;
    else c.health -= 0.006;
  }
  if (c.hunger < 0.3 && !c.disease) {
    const maxH = 1 - Math.max(0, age - 50) * 0.012;
    if (c.health < maxH) c.health = Math.min(maxH, c.health + 0.008 + fx.health * 0.004);
  }
  if (c.health <= 0) {
    const cause = c.disease ? `${w.plagues.find((p) => p.id === c.disease)?.name ?? 'disease'}` : c.hunger > 0.5 ? 'starvation' : w.seasonIdx === 3 ? 'the winter cold' : 'wounds';
    if (cause === 'starvation' && s) s.famine = Math.min(1, s.famine + 0.02);
    if (c.disease) { const p = w.plagues.find((x) => x.id === c.disease); if (p) p.deaths++; }
    w.kill(c, cause, { quiet: true });
    return;
  }
  // natural mortality (Gompertz curve, softened by medicine)
  if (c.mort === undefined) c.mort = mortality(age, fx.health);
  if (w.rng.chance(c.mort)) {
    w.kill(c, age < 5 ? 'childhood illness' : age > 55 ? 'old age' : w.rng.pick(['a fever', 'an accident', 'a sudden illness', 'a fall', 'a wound gone bad']), { quiet: age < 50 && !c.title });
    return;
  }

  // ── movement ──
  const jailed = c.jailUntil > w.tick;
  if (!jailed) move(w, c, s);

  // ── work ──
  const P = w.ext.player;
  const pc = !!P && P.cit === c.id;
  if (pc && P!.studyUntil > w.tick && s && !jailed) studyDay(w, c, s, P!);
  else if (s && !jailed && c.army === undefined && !c.trip && c.migration === undefined) work(w, c, s, age);
  if (c.trip) tripUpdate(w, c);

  // ── family ──
  if (s && c.sex === 0 && c.spouse >= 0 && age >= 16 && age <= 44 && (w.tick + c.id) % BIRTH_CHECK === 0) maybeBirth(w, c, s, age);

  // ── social life ──
  if (s && !jailed && c.prof !== 'child' && c.migration === undefined && w.rng.chance(0.05 + c.traits.soc * 0.12)) socialize(w, c, s, pc);

  // ── deliberate (staggered) ──
  if (w.tick >= c.nextThink) {
    think(w, c, s, age);
    c.nextThink = w.tick + w.rng.int(8, 22);
  }
}

function mortality(age: number, health: number) {
  const yearly = 0.0004 * Math.exp(0.088 * age) + (age < 5 ? 0.035 : 0);
  return (yearly * (1 - Math.min(0.5, health))) / DAYS_PER_YEAR;
}

// ─────────────────────────────────────────────────────────────────────────────
function provider(w: World, c: Citizen): Citizen | undefined {
  // dependents eat from family purses
  const ids = c.prof === 'child' ? c.parents : [...c.children, c.spouse];
  let best: Citizen | undefined;
  for (const id of ids) {
    const p = w.cById.get(id);
    if (p && p.home === c.home && p.prof !== 'child' && (!best || p.wealth > best.wealth)) best = p;
  }
  return best;
}

function eat(w: World, c: Citizen, s: Settlement | undefined) {
  const need = c.prof === 'child' ? 0.55 : 1;
  if (c.food < need && s) {
    const price = s.price.food;
    const buyer = (c.prof === 'child' || c.prof === 'elder' ? provider(w, c) : undefined) ?? c;
    const want = (s.stock.food > (s._pop ?? 1) * 6 ? need * 4 : need) - c.food;
    let qty = Math.min(want, s.stock.food, buyer.wealth / price);
    if (qty > 0) {
      s.stock.food -= qty;
      buyer.wealth -= qty * price;
      c.food += qty;
    }
    if (c.food < need && s.stock.food > 0) {
      // welfare from the settlement granary
      const welfareRate = 0.25 + w.fById.get(s.faction)!.culture.collectivism * 0.75;
      const q = Math.min(need - c.food, s.stock.food, (s.treasury * welfareRate) / price);
      if (q > 0) { s.stock.food -= q; s.treasury -= q * price; c.food += q; book(s, 'welfare', -q * price); }
    }
    if (c.food < need && c.prof !== 'child' && c.prof !== 'elder' && c.health > 0.25) {
      // forage in the wild: poor but better than nothing
      const t = s.tile;
      const forage = 0.5 * (0.4 + w.T.game[t] * 0.5 + w.T.fishAcc[t] * 0.4) * (w.seasonIdx === 3 ? 0.4 : 1);
      c.food += forage;
    }
  }
  if (c.food >= need) {
    c.food -= need;
    c.hunger = Math.max(0, c.hunger - 0.1);
  } else {
    const frac = c.food / need;
    c.food = 0;
    c.hunger = Math.min(1, c.hunger + 0.09 * (1 - frac));
  }
}

// ─────────────────────────────────────────────────────────────────────────────
function move(w: World, c: Citizen, s: Settlement | undefined) {
  const dx = c.tx - c.x, dy = c.ty - c.y;
  const d = Math.hypot(dx, dy);
  if (d > 0.05) {
    const T = w.T;
    const here = T.idx(clamp(c.x | 0, 0, T.W - 1), clamp(c.y | 0, 0, T.H - 1));
    // worn roads make travel quicker
    const speed = (c.trip ? 0.6 * w.fxOf(c.faction).travel : c.army !== undefined || c.migration !== undefined ? 0.5 : 0.35) * (0.7 + c.health * 0.3) * (1 + T.road[here] * 0.6);
    const k = Math.min(1, speed / d);
    c.x += dx * k;
    c.y += dy * k;
    const ti = T.idx(clamp(c.x | 0, 0, T.W - 1), clamp(c.y | 0, 0, T.H - 1));
    if (T.land(ti)) T.road[ti] = Math.min(1, T.road[ti] + (c.trip ? 0.03 : c.army !== undefined ? 0.012 : c.migration !== undefined ? 0.01 : 0.0008));
    return;
  }
  if (c.trip || c.army !== undefined || c.migration !== undefined) return;
  // pick next local destination
  if (!s) return;
  const r = w.rng;
  const T = w.T;
  if (c.workTile >= 0 && (c.prof === 'farmer' || c.prof === 'fisher' || c.prof === 'hunter' || c.prof === 'woodcutter' || c.prof === 'miner')) {
    const atWork = Math.hypot(c.x - ((c.workTile % T.W) + 0.5), c.y - (((c.workTile / T.W) | 0) + 0.5)) < 0.8;
    if (atWork && r.chance(0.5)) { c.tx = s.x + r.range(-1.2, 1.2); c.ty = s.y + r.range(-1.2, 1.2); }
    else { c.tx = (c.workTile % T.W) + r.range(0.15, 0.85); c.ty = ((c.workTile / T.W) | 0) + r.range(0.15, 0.85); }
  } else {
    const rad = c.prof === 'soldier' ? s.radius * 0.8 : c.prof === 'child' ? 1.2 : 1.6;
    c.tx = s.x + r.range(-rad, rad);
    c.ty = s.y + r.range(-rad, rad);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
function rainOf(w: World, s: Settlement) {
  if (s.rainT === undefined || w.tick - s.rainT >= 15) { s.rain = w.rainAt(s.x, s.y); s.rainT = w.tick; }
  return s.rain!;
}

/** Several workers on one tile share its yield (sqrt crowding). */
function share(w: World, t: number) { const n = w.workers[t] || 1; return n <= 1 ? 1 : 1 / Math.sqrt(n); }

export function productivity(w: World, c: Citizen, s: Settlement, skill: number): number {
  return (0.55 + (skill / 100) * 0.9) * (0.65 + 0.35 * c.health) * (1 - c.hunger * 0.4) * toolsBonus(s);
}

function gain(c: Citizen, k: keyof Citizen['skills'], amt: number) {
  // diminishing returns: the last steps to mastery take the longest
  c.skills[k] = Math.min(100, c.skills[k] + amt * (0.5 + c.traits.int) * (c.goal.k === 'mastery' ? 1.6 : 1) * Math.max(0.12, 1.15 - c.skills[k] / 110));
}

function work(w: World, c: Citizen, s: Settlement, age: number) {
  const T = w.T;
  const fx = w.fxOf(s.faction);
  const season = w.seasonIdx;
  const r = w.rng;
  switch (c.prof) {
    case 'child':
      if (r.chance(0.05)) { gain(c, 'lore', 0.05); gain(c, 'farm', 0.05); }
      return;
    case 'elder':
      if (r.chance(0.1)) gain(c, 'lore', 0.05);
      return;
    case 'farmer': {
      const t = c.workTile;
      if (t < 0) return;
      const val = tileOutputValue(w, t, 'farmer');
      const amt = 3.1 * val * share(w, t) * productivity(w, c, s, c.skills.farm) * SEASON_FARM[season] * fx.food * rainOf(w, s);
      T.fert[t] = Math.max(0, T.fert[t] - 0.0011 * amt);
      T.cult[t] = Math.min(1, T.cult[t] + 0.01);
      if (T.wood[t] > 0.05) T.wood[t] = Math.max(0, T.wood[t] - 0.003); // clearing
      sellGoods(w, c, s, 'food', amt);
      gain(c, 'farm', 0.02);
      return;
    }
    case 'fisher': {
      const t = c.workTile;
      if (t < 0) return;
      const amt = 2.3 * T.fishAcc[t] * share(w, t) * productivity(w, c, s, c.skills.farm) * (season === 3 ? 0.6 : 1) * Math.sqrt(fx.food);
      sellGoods(w, c, s, 'food', amt);
      gain(c, 'farm', 0.015);
      return;
    }
    case 'hunter': {
      const t = c.workTile;
      if (t < 0) return;
      const amt = 2.1 * T.game[t] * share(w, t) * productivity(w, c, s, (c.skills.war + c.skills.farm) / 2) * (season === 3 ? 0.7 : 1);
      T.game[t] = Math.max(0, T.game[t] - 0.004 * amt);
      sellGoods(w, c, s, 'food', amt);
      gain(c, 'war', 0.01); gain(c, 'farm', 0.01);
      return;
    }
    case 'woodcutter': {
      const t = c.workTile;
      if (t < 0) return;
      const amt = 2.4 * T.wood[t] * share(w, t) * productivity(w, c, s, c.skills.farm) * (0.7 + c.traits.str * 0.5) * fx.wood;
      T.wood[t] = Math.max(0, T.wood[t] - 0.0022 * amt);
      w.dirtyTiles.add(t);
      sellGoods(w, c, s, 'wood', amt);
      gain(c, 'farm', 0.01);
      return;
    }
    case 'miner': {
      const t = c.workTile;
      if (t < 0) return;
      const p = productivity(w, c, s, c.skills.craft) * (0.6 + c.traits.str * 0.6) * share(w, t);
      const stone = 1.6 * T.stone[t] * p * fx.stone;
      const ore = 0.7 * T.ore[t] * p * fx.ore;
      T.ore[t] = Math.max(0, T.ore[t] - 0.00015 * ore);
      sellGoods(w, c, s, 'stone', stone);
      if (ore > 0.01) sellGoods(w, c, s, 'ore', ore);
      gain(c, 'craft', 0.01);
      return;
    }
    case 'craftsman': {
      const p = productivity(w, c, s, c.skills.craft) * fx.craft;
      const toolMargin = s.price.tools - s.price.wood - 0.5 * s.price.ore;
      const luxMargin = s.price.luxury - 0.6 * s.price.wood - 0.4 * s.price.stone;
      if (s.stock.ore >= 0.5 && s.stock.wood >= 1 && toolMargin >= luxMargin * 0.8) {
        const out = Math.min(0.45 * p, s.stock.wood, s.stock.ore * 2);
        s.stock.wood -= out; s.stock.ore -= out * 0.5;
        c.wealth -= out * (s.price.wood + 0.5 * s.price.ore);
        sellGoods(w, c, s, 'tools', out);
      } else if (s.stock.wood >= 0.6 && s.stock.stone >= 0.4) {
        const out = Math.min(0.35 * p, s.stock.wood / 0.6, s.stock.stone / 0.4);
        s.stock.wood -= out * 0.6; s.stock.stone -= out * 0.4;
        c.wealth -= out * (0.6 * s.price.wood + 0.4 * s.price.stone);
        sellGoods(w, c, s, 'luxury', out);
      } else {
        // no materials: reconsider the trade soon
        c.profSince = -1e9;
        if (c.nextThink > w.tick + 4) c.nextThink = w.tick + r.int(1, 4);
      }
      gain(c, 'craft', 0.025);
      return;
    }
    case 'scholar': {
      const wage = wageOf(w, s) * 1.1;
      if (s.treasury >= wage) { s.treasury -= wage; c.wealth += wage; book(s, 'wages', -wage); }
      const f = w.fById.get(s.faction);
      if (f) {
        const lib = s.buildings.some((b) => b.type === 'library') ? 1.6 : 1;
        f.research.progress += 0.2 * (0.4 + c.traits.int) * (0.5 + c.skills.lore / 100) * fx.research * lib;
      }
      gain(c, 'lore', 0.03);
      return;
    }
    case 'priest': {
      const wage = wageOf(w, s) * 0.9;
      if (s.treasury >= wage) { s.treasury -= wage; c.wealth += wage; book(s, 'wages', -wage); }
      gain(c, 'lore', 0.015);
      c.faith = Math.min(1, c.faith + 0.002);
      return;
    }
    case 'soldier': {
      const wage = wageOf(w, s) * 1.2;
      if (s.treasury >= wage) { s.treasury -= wage; c.wealth += wage; book(s, 'wages', -wage); }
      else c.happy = Math.max(0, c.happy - 0.004);
      gain(c, 'war', 0.025);
      return;
    }
    case 'merchant':
      if (!c.trip && r.chance(0.2)) planTrip(w, c, s);
      return;
    case 'idle': {
      // day laborer: gathers a little food and helps construction
      const amt = 1.0 * productivity(w, c, s, c.skills.farm) * (season === 3 ? 0.4 : 1) * (0.4 + w.T.game[s.tile] * 0.4 + w.T.fishAcc[s.tile] * 0.3);
      sellGoods(w, c, s, 'food', amt);
      if (s.building) {
        // public works: the town pays laborers to build when it can afford to
        const pay = wageOf(w, s) * 0.6;
        if (s.treasury >= pay * 20) { s.treasury -= pay; c.wealth += pay; book(s, 'works', -pay); s.building.progress += 0.45; }
        else s.building.progress += 0.15;
      }
      return;
    }
  }
}

// ─── trade journeys ─────────────────────────────────────────────────────────
export function planTrip(w: World, c: Citizen, s: Settlement) {
  const deal = findTrade(w, s, c);
  if (!deal) return false;
  const { dest, good, qty } = deal;
  const cost = qty * s.price[good];
  s.stock[good] -= qty;
  c.wealth -= cost;
  c.trip = { from: s.id, to: dest.id, good, qty, cost, phase: 'out' };
  c.tx = dest.x + w.rng.range(-0.6, 0.6);
  c.ty = dest.y + w.rng.range(-0.6, 0.6);
  return true;
}

function tripUpdate(w: World, c: Citizen) {
  const t = c.trip!;
  if (Math.hypot(c.tx - c.x, c.ty - c.y) > 0.1) return;
  const here = w.sById.get(t.phase === 'out' ? t.to : t.from);
  if (!here) {
    // destination vanished: go home or settle where we are
    if (t.phase === 'out' && w.sById.has(t.from)) {
      const h = w.sById.get(t.from)!;
      t.phase = 'back'; t.qty = 0; c.tx = h.x; c.ty = h.y;
    } else {
      c.trip = undefined;
      const n = w.nearestSettlement(c.x, c.y);
      if (n) relocate(w, c, n, false);
    }
    return;
  }
  if (t.qty > 0 && caravanRobbery(w, c, here)) { /* the cargo is gone */ }
  if (t.qty > 0) {
    const revenue = t.qty * here.price[t.good];
    const tax = revenue * here.taxRate;
    const tariff = here.faction !== c.faction ? revenue * tariffRate(w, here.faction, c.faction) : 0;
    here.stock[t.good] += t.qty;
    c.wealth += revenue - tax - tariff;
    here.treasury += tax + tariff;
    book(here, 'tax', tax);
    book(here, 'tariff', tariff);
    const profit = revenue - tax - tariff - t.cost;
    c.skills.trade = Math.min(100, c.skills.trade + 0.6);
    c.renown += Math.max(0, profit) * 0.01;
    const other = w.sById.get(t.phase === 'out' ? t.from : t.to);
    if (other) {
      here.tradeWith[other.id] = (here.tradeWith[other.id] ?? 0) + revenue;
      other.tradeWith[here.id] = (other.tradeWith[here.id] ?? 0) + revenue;
      w.counters.trade += revenue;
      // ideas travel with traders
      diffuseIdeas(w, c, here, other);
    }
    if (c.disease) infect(w, here, c.disease);
    else if (here.plagues.length && w.rng.chance(0.35)) {
      const pid = here.plagues[0];
      if (!c.immune.includes(pid)) c.disease = pid;
    }
  }
  if (t.phase === 'out') {
    // buy a return cargo if profitable
    const home = w.sById.get(t.from);
    t.phase = 'back';
    t.qty = 0;
    t.cost = 0;
    if (home) {
      let best: Good | null = null, bm = 0;
      for (const g of GOODS) {
        const m = home.price[g] - here.price[g] * 1.15;
        if (m > bm && here.stock[g] > here._pop! * 0.5 + 4) { bm = m; best = g; }
      }
      if (best) {
        const qty = Math.min(6 + c.skills.trade / 10, here.stock[best] * 0.25, c.wealth / here.price[best]);
        if (qty > 0.5) { here.stock[best] -= qty; c.wealth -= qty * here.price[best]; t.qty = qty; t.cost = qty * here.price[best]; t.good = best; }
      }
      c.tx = home.x + w.rng.range(-0.6, 0.6);
      c.ty = home.y + w.rng.range(-0.6, 0.6);
    } else c.trip = undefined;
  } else {
    c.trip = undefined;
  }
}

/** Duty charged on goods a foreigner sells; trade pacts lower it. */
export function tariffRate(w: World, hostFaction: number, guestFaction: number): number {
  const rel = w.fById.get(hostFaction)?.relations[guestFaction];
  return rel?.pact ? 0.02 : 0.09;
}

function diffuseIdeas(w: World, c: Citizen, a: Settlement, b: Settlement) {
  if (a.faction === b.faction) return;
  const fa = w.fById.get(a.faction), fb = w.fById.get(b.faction);
  if (!fa || !fb) return;
  // Contact through trade warms relations and spreads technology.
  const ra = fa.relations[fb.id], rb = fb.relations[fa.id];
  if (ra) ra.opinion = Math.min(100, ra.opinion + 0.4 * fa.culture.openness);
  if (rb) rb.opinion = Math.min(100, rb.opinion + 0.4 * fb.culture.openness);
  if (w.rng.chance(0.05 * (0.5 + c.traits.int))) {
    const missingA = fb.techs.filter((t) => !fa.techs.includes(t));
    const missingB = fa.techs.filter((t) => !fb.techs.includes(t));
    if (fa.research.tech && missingA.includes(fa.research.tech)) fa.research.progress += 25 * fa.culture.openness;
    if (fb.research.tech && missingB.includes(fb.research.tech)) fb.research.progress += 25 * fb.culture.openness;
  }
}

// ─── births ─────────────────────────────────────────────────────────────────
function maybeBirth(w: World, c: Citizen, s: Settlement, age: number) {
  const sp = w.cById.get(c.spouse);
  if (!sp || sp.home !== c.home || c.hunger > 0.35 || c.health < 0.5) return;
  let living = 0, youngest = -Infinity;
  for (const id of c.children) {
    const k = w.cById.get(id);
    if (k) { living++; youngest = Math.max(youngest, k.born); }
  }
  if (w.tick - youngest < DAYS_PER_YEAR * 1.2) return;
  const crowd = (s._pop ?? 1) / housingOf(w, s);
  // land pressure: a town that outgrows its fields has fewer children
  const landCrowd = (s._pop ?? 1) / Math.max(8, (s._tiles?.length ?? 8) * 0.75);
  const p = (0.46 * BIRTH_CHECK / DAYS_PER_YEAR) * clamp(1.5 - landCrowd, 0.08, 1) * clamp(1 - living * 0.08, 0.15, 1) * clamp(2.1 - crowd, 0.12, 1) * (1 - s.famine * 0.8) * (age > 37 ? 0.45 : 1)
    * (s.fertileUntil > w.tick ? 2.2 : 1) * (s.barrenUntil > w.tick ? 0.15 : 1);
  if (!w.rng.chance(p)) return;
  const f = w.fById.get(s.faction)!;
  const baby = w.createCitizen({ x: c.x, y: c.y, faction: f, home: s.id, parents: [c, sp], surname: sp.sex === 1 ? sp.surname : c.surname, religion: c.religion });
  baby.dynasty = inheritDynasty(w, c, sp);
  baby.faith = c.religion >= 0 ? 0.4 : 0;
  w.counters.births++;
  w.totals.births++;
  w.hist(baby, `Born in ${s.name} to ${c.name} and ${sp.name}`, 'born');
  w.remember(c, { k: 'child', v: 0.7, w: 0.8, who: baby.id, txt: `Gave birth to ${baby.name}` });
  w.remember(sp, { k: 'child', v: 0.7, w: 0.8, who: baby.id, txt: `Became father of ${baby.name}` });
  w.hist(c, `Gave birth to ${baby.name}`, 'child');
  w.hist(sp, `Became father of ${baby.name}`, 'child');
  const royal = c.title || sp.title;
  w.log('birth', royal ? 3 : 1, `${baby.name} ${baby.surname} was born in ${s.name}${royal ? `, child of ${(sp.title ? sp : c).title}` : ''}.`, { cit: baby.id, set: s.id });
}

// ─── social life ─────────────────────────────────────────────────────────────
function opinionOf(c: Citizen, id: number) { return c.rel.get(id) ?? 0; }

export function adjustRel(c: Citizen, id: number, delta: number) {
  c.rel.set(id, clamp((c.rel.get(id) ?? 0) + delta, -100, 100));
}

export function relCount(c: Citizen) { return c.rel.size; }

/** The k-th acquaintance id in insertion order. */
function relAt(c: Citizen, k: number): number {
  let i = 0;
  for (const key of c.rel.keys()) if (i++ === k) return key;
  return -1;
}

export function pruneRel(c: Citizen) {
  let n = relCount(c);
  while (n > 16) {
    // forget the least significant acquaintance (never family)
    let worst = -1, wv = Infinity;
    for (const [id2, v] of c.rel) {
      if (id2 === c.spouse || c.children.includes(id2) || c.parents.includes(id2)) continue;
      const a = Math.abs(v);
      if (a < wv) { wv = a; worst = id2; }
    }
    if (worst < 0) break;
    c.rel.delete(worst);
    n--;
  }
}

export function isPC(w: World, c: Citizen) { return w.ext.player?.cit === c.id; }

export function compatibility(w: World, a: Citizen, b: Citizen) {
  const ta = a.traits, tb = b.traits;
  const diff = (Math.abs(ta.agg - tb.agg) + Math.abs(ta.kind - tb.kind) + Math.abs(ta.pie - tb.pie) + Math.abs(ta.soc - tb.soc) + Math.abs(ta.cur - tb.cur)) / 5;
  let comp = 1 - diff * 1.6;
  if (a.religion >= 0 && a.religion === b.religion) comp += 0.15;
  else if (a.religion >= 0 && b.religion >= 0) comp -= 0.1;
  if (a.surname === b.surname) comp += 0.1;
  comp -= Math.abs(socialClass(w, a) - socialClass(w, b)) * 0.08; // people marry within their station
  if (b.notoriety > 30) comp -= 0.2;
  return comp;
}

function socialize(w: World, c: Citizen, s: Settlement, pc = false) {
  const res = s._res!;
  if (res.length < 2) return;
  const r = w.rng;
  // Prefer existing acquaintances half of the time.
  let o: Citizen | undefined;
  if (r.chance(0.5)) {
    const n = relCount(c);
    if (n) o = w.cById.get(relAt(c, Math.floor(r.next() * n)));
    if (o && o.home !== c.home) o = undefined;
  }
  if (!o) o = r.pick(res);
  if (!o || o === c || o.prof === 'child' || o.migration !== undefined) return;
  const comp = compatibility(w, c, o);
  let delta = (comp - 0.45) * 14 + o.traits.cha * 5 + r.gauss() * 5;
  const prior = opinionOf(c, o.id);
  // quarrels
  if (prior < -20 && c.traits.agg > 0.55 && r.chance(0.3)) delta -= 8;
  adjustRel(c, o.id, delta);
  adjustRel(o, c.id, delta * 0.8 + c.traits.cha * 3);
  const now = opinionOf(c, o.id);

  if (now > 60 && prior <= 60) {
    w.remember(c, { k: 'friend', v: 0.5, w: 0.5, who: o.id, txt: `Became close friends with ${o.name}` });
  } else if (now < -55 && prior >= -55) {
    w.remember(c, { k: 'feud', v: -0.5, w: 0.6, who: o.id, txt: `Began a bitter feud with ${o.name} ${o.surname}` });
  }

  // romance
  const ca = w.ageOf(c), oa = w.ageOf(o);
  // nobody marries the player's person without the player's consent
  if (!pc && !isPC(w, o) && c.spouse < 0 && o.spouse < 0 && c.sex !== o.sex && ca >= 16 && oa >= 16 && Math.abs(ca - oa) < 14 && now > 30 && opinionOf(o, c.id) > 25) {
    const close = c.parents.some((p) => o!.parents.includes(p)) || c.parents.includes(o.id) || o.parents.includes(c.id);
    if (!close && r.chance(c.goal.k === 'family' || o.goal.k === 'family' ? 0.45 : 0.15)) {
      w.marry(c, o);
      if (c.goal.k === 'family') c.goal = { k: 'content', since: w.tick, progress: 0 };
      if (o.goal.k === 'family') o.goal = { k: 'content', since: w.tick, progress: 0 };
    }
  }

  // violence
  if (!pc && now < -60 && c.traits.agg > 0.6 && r.chance(0.08 * c.traits.agg)) fight(w, c, o, s, 'brawl');

  // faith spreads person to person
  if (o.religion >= 0 && o.religion !== c.religion) tryConvert(w, c, o);
  else if (c.religion >= 0 && c.religion !== o.religion) tryConvert(w, o, c);

  // charity
  if (!pc && c.traits.kind > 0.7 && c.wealth > 40 && o.hunger > 0.3 && r.chance(0.5)) {
    const gift = Math.min(c.wealth * 0.2, 15);
    c.wealth -= gift; o.wealth += gift;
    c.renown += 0.5;
    adjustRel(o, c.id, 25);
    w.remember(o, { k: 'helped', v: 0.6, w: 0.6, who: c.id, txt: `${c.name} ${c.surname} helped in a time of need` });
  }

  // desperate opportunism: a hungry, hard-hearted person may steal from a well-off acquaintance
  if (!pc && c.hunger > 0.4 && c.traits.kind < 0.35 && o.wealth > 25 && o.jailUntil <= w.tick && r.chance(0.15)) commitTheft(w, c, o, s);
}

export function fight(w: World, a: Citizen, b: Citizen, s: Settlement, kind: 'brawl' | 'duel') {
  const r = w.rng;
  const pa = (a.traits.str + a.skills.war / 100 + a.health) * r.range(0.6, 1.4);
  const pb = (b.traits.str + b.skills.war / 100 + b.health) * r.range(0.6, 1.4);
  const [win, lose] = pa >= pb ? [a, b] : [b, a];
  lose.health -= r.range(0.15, 0.45);
  adjustRel(lose, win.id, -30);
  adjustRel(win, lose.id, -10);
  w.remember(lose, { k: 'attacked', v: -0.7, w: 0.8, who: win.id, txt: `Beaten by ${win.name} ${win.surname} in a ${kind}` });
  const lethal = kind === 'duel' ? 0.45 : 0.08 * win.traits.agg;
  if (lose.health <= 0.05 || r.chance(lethal)) {
    w.log('death', 3, `${win.name} ${win.surname} killed ${lose.name} ${lose.surname} in a ${kind} in ${s.name}.`, { cit: win.id, set: s.id });
    w.hist(win, `Killed ${lose.name} ${lose.surname} in a ${kind}`, 'deed');
    s.unrest += 0.05;
    win.renown += kind === 'duel' ? 6 : -2;
    const victim = `${lose.name} ${lose.surname}`;
    w.kill(lose, `slain by ${win.name} ${win.surname}`, { killer: win, quiet: true });
    if (win.goal.k === 'revenge' && win.goal.target === lose.id) {
      win.goal = { k: 'content', since: w.tick, progress: 0 };
      w.remember(win, { k: 'feud', v: 0.3, w: 0.6, who: lose.id, txt: `Avenged against ${victim}` });
    }
    // duels are lawful where honour culture holds sway; any other killing is murder
    const f = w.fById.get(s.faction);
    const honour = kind === 'duel' && !!f && (f.culture.tradition > 0.55 || f.culture.militarism > 0.6);
    if (!honour) murderTrial(w, win, s, victim, kind === 'brawl' ? 0.8 : 0.6);
  } else if (kind === 'brawl') {
    w.log('social', 1, `${a.name} and ${b.name} came to blows in ${s.name}.`, { cit: a.id, set: s.id });
  }
}

// ─── deliberation: goals, careers, moving, faith ───────────────────────────
function think(w: World, c: Citizen, s: Settlement | undefined, age: number) {
  const r = w.rng;
  // memories fade
  for (let i = c.mem.length - 1; i >= 0; i--) {
    const m = c.mem[i];
    m.w *= m.w > 1 ? 0.995 : 0.985;
    if (m.w < 0.05) c.mem.splice(i, 1);
  }
  pruneRel(c);
  c.mort = mortality(age, w.fxOf(c.faction).health);
  updateHappiness(w, c, s);
  if (c.prof === 'child' && s) schooling(w, c, s, age);
  if (c.prof === 'child' || !s || c.migration !== undefined || c.army !== undefined) return;
  if (!c.ambition) comingOfAge(w, c, s); // worlds from older saves
  c.notoriety *= 0.993;
  if (c.jailUntil > w.tick) return; // nothing to decide behind bars
  const P = w.ext.player;
  if (P && P.cit === c.id) {
    // a possessed person: the player chooses home, work, love, crime and journeys (mortal.ts)
    checkCareer(w, c);
    checkAmbition(w, c, age);
    if (P.autoWork && c.prof !== 'elder' && !c.trip && (w.tick - c.profSince > 8 || c.prof === 'idle')) chooseProfession(w, c, s);
    if (WORKS_LAND.has(c.prof) && (c.workTile < 0 || w.T.owner[c.workTile] !== s.id || r.chance(0.1))) setWorkTile(w, c, chooseWorkTile(w, s, c.prof, c.workTile));
    circulate(c, s);
    c.renown *= 0.995;
    return;
  }
  chooseGoal(w, c, s, age);
  checkCareer(w, c);
  checkAmbition(w, c, age);
  considerHome(w, c, s);
  considerCrime(w, c, s);

  if (c.prof !== 'elder' && !c.trip && (w.tick - c.profSince > 8 || c.prof === 'idle')) chooseProfession(w, c, s);
  if ((c.prof === 'farmer' || c.prof === 'fisher' || c.prof === 'hunter' || c.prof === 'woodcutter' || c.prof === 'miner') && (c.workTile < 0 || w.T.owner[c.workTile] !== s.id || r.chance(0.1))) {
    setWorkTile(w, c, chooseWorkTile(w, s, c.prof, c.workTile));
  }

  // goals in action
  switch (c.goal.k) {
    case 'revenge': {
      const t = w.cById.get(c.goal.target ?? -1);
      if (!t) { c.goal = { k: 'content', since: w.tick, progress: 0 }; break; }
      if (t.home === c.home && r.chance(0.2 * c.traits.agg)) fight(w, c, t, s, 'duel');
      break;
    }
    case 'found':
      if (age > 18 && age < 50 && c.renown + c.traits.cha * 40 > 25 && r.chance(0.18)) startMigration(w, c, s);
      break;
    case 'faith':
      maybeFoundReligion(w, c, s);
      break;
    case 'family':
      if (c.spouse < 0) {
        // actively court someone suitable
        // look around town: meet a handful of people rather than survey everyone
        const res = s._res!;
        let o: Citizen | undefined;
        for (let k = 0; k < 10 && res.length; k++) {
          const q = res[Math.floor(r.next() * res.length)];
          if (q.sex !== c.sex && q.spouse < 0 && q.prof !== 'child' && Math.abs(w.ageOf(q) - age) < 12) { o = q; break; }
        }
        if (o) {
          adjustRel(c, o.id, 8 + c.traits.cha * 8);
          adjustRel(o, c.id, 4 + c.traits.cha * 10);
        }
      }
      break;
    case 'explore':
      if (c.home >= 0 && c.happy < 0.5 && r.chance(0.15)) {
        const dest = pickMigrationTarget(w, c, s);
        if (dest) { relocateFamily(w, c, dest, 'seeking new horizons'); }
      }
      break;
  }

  // fear drives some away before things get desperate
  const push = fearPush(w, c, s);
  if (push && r.chance(0.08 + c.traits.cur * 0.1)) {
    const dest = pickMigrationTarget(w, c, s);
    if (dest) { relocateFamily(w, c, dest, push); return; }
  }
  // leave a failing home
  const young = w.tick - s.founded < DAYS_PER_YEAR * 3;
  const desperate = young ? c.hunger > 0.75 : c.hunger > 0.4 || s.famine > 0.3;
  if (((c.happy < 0.32 && !young) || desperate) && (desperate || (s._pop ?? 0) > housingOf(w, s) * 1.3 || s.unrest > 0.5) && r.chance((desperate ? 0.25 : 0.1) + c.traits.cur * 0.2)) {
    const dest = pickMigrationTarget(w, c, s);
    if (dest) relocateFamily(w, c, dest, s.famine > 0.25 ? 'fleeing famine' : 'seeking a better life');
    else if (c.renown + c.traits.amb * 40 > 30 && age > 18 && age < 50) startMigration(w, c, s);
  }

  // luxuries for the comfortable
  c.lux *= 0.85;
  if (c.wealth > 40 && s.stock.luxury >= 1 && r.chance(0.4)) {
    s.stock.luxury -= 1;
    c.wealth -= s.price.luxury;
    c.lux = Math.min(1, c.lux + 0.35);
  }
  circulate(c, s);
  c.renown *= 0.995;
}

const WORKS_LAND = new Set<Profession>(['farmer', 'fisher', 'hunter', 'woodcutter', 'miner']);
/** Money slowly circulates (upkeep, gifts, festivals). */
function circulate(c: Citizen, s: Settlement) {
  if (c.wealth > 100) {
    const spend = (c.wealth - 100) * 0.04;
    c.wealth -= spend;
    s.treasury += spend * 0.3;
    book(s, 'gift', spend * 0.3);
  }
}

/** A day of study, paid for by the player (mortal.ts): no wages, but learning. */
function studyDay(w: World, c: Citizen, s: Settlement, P: NonNullable<World['ext']['player']>) {
  gain(c, 'lore', 0.12 + c.traits.int * 0.2 + (hasB(s, 'library') ? 0.08 : 0));
  if (P.studyUntil === w.tick + 1) {
    const before = c.edu;
    if (c.edu < 3 && w.rng.chance(0.45 + c.traits.int * 0.4 + (hasB(s, 'library') ? 0.1 : 0))) c.edu++;
    const txt = c.edu > before ? `Finished a season of study in ${s.name}: now ${['unschooled', 'lettered', 'schooled', 'learned'][c.edu]}` : `Finished a season of study in ${s.name}, but the lessons did not take`;
    w.hist(c, txt);
    P.deeds.push({ t: w.tick, txt, cit: c.id });
  }
}

/**
 * Material comfort: food, room to live, standing relative to the neighbours,
 * health and small luxuries. Happiness compares it with what the person has
 * grown used to, so lasting plenty stops feeling special (hedonic adaptation)
 * and a sudden fall hurts more than steady poverty.
 */
export function comfortOf(w: World, c: Citizen, s: Settlement) {
  const crowd = (s._pop ?? 1) / housingOf(w, s);
  const avgW = s.avgWealth ?? 10;
  return clamp(0.38 * (1 - c.hunger) + 0.17 * clamp(1.5 - crowd * 0.6 + c.estate * 0.12, 0, 1) + 0.2 * clamp(0.5 + ((c.wealth - avgW) / (avgW + 20)) * 0.5, 0, 1) + 0.1 * c.health + 0.1 * c.lux + 0.05 * (c.estate / 3), 0, 1);
}

function updateHappiness(w: World, c: Citizen, s: Settlement | undefined) {
  if (!s) return;
  const fx = w.fxOf(c.faction);
  const crowd = (s._pop ?? 1) / housingOf(w, s);
  const comfort = comfortOf(w, c, s);
  c.expect = clamp(c.expect + (comfort - c.expect) * 0.05, 0.1, 0.95);
  let memMood = 0;
  for (const m of c.mem) memMood += m.v * Math.min(1, m.w);
  memMood = clamp(memMood * 0.06, -0.2, 0.15);
  let friends = 0;
  for (const v of c.rel.values()) if (v > 40) friends++;
  const faithBonus = c.religion >= 0 && c.religion === s.religion ? 0.03 + (hasB(s, 'temple') ? 0.03 : 0) : 0;
  const f = w.fById.get(c.faction);
  const atWar = !!f?._atWar;
  const t = c.traits;
  const temper = (t.kind - 0.5) * 0.06 + (t.soc - 0.5) * 0.04 - (t.amb - 0.5) * 0.06; // content souls vs restless strivers
  const target =
    0.44 + (comfort - c.expect) * 0.6 + (comfort - 0.6) * 0.15 + memMood + temper +
    0.05 * Math.min(1, friends / 3) + (c.spouse >= 0 ? 0.04 : 0) + (c.children.length ? 0.02 : 0) +
    faithBonus + fx.happiness * 0.5 - c.hunger * 0.3 - s.famine * 0.1 - (atWar ? 0.05 : 0) - (c.disease ? 0.1 : 0) -
    s.taxRate * 0.25 - Math.max(0, crowd - 1.1) * 0.12;
  c.happy = clamp(c.happy + (target - c.happy) * 0.35, 0, 1);
}

function chooseGoal(w: World, c: Citizen, s: Settlement, age: number) {
  const t = c.traits;
  const r = w.rng;
  if (c.goal.k === 'revenge' && w.cById.has(c.goal.target ?? -1) && w.tick - c.goal.since < DAYS_PER_YEAR * 6) return;
  if (w.tick - c.goal.since < DAYS_PER_SEASON * 2 && c.goal.k !== 'content' && c.goal.k !== 'survive') return;
  const crowd = (s._pop ?? 1) / housingOf(w, s);
  let hardship = 0;
  for (const m of c.mem) if ((m.k === 'famine' || m.k === 'plague' || m.k === 'lost_kin' || m.k === 'war' || m.k === 'disaster') && m.w > 0.4) hardship += m.w;
  const opts: [Citizen['goal']['k'], number][] = [
    ['survive', c.hunger > 0.4 ? 3 : 0],
    ['family', c.spouse < 0 && age >= 16 && age < 42 ? 0.6 + t.soc : 0],
    ['wealth', 0.3 + t.amb * 0.8 - t.kind * 0.2],
    ['power', t.amb * t.cha * 1.4 + c.renown / 100],
    ['mastery', t.int * 0.6 + t.cur * 0.3],
    ['found', age > 18 && age < 50 ? t.amb * t.cur * (crowd > 1 ? 1.6 : 0.4) + (s.loyalty < 0.4 ? 0.3 : 0) : 0],
    ['faith', t.pie * (0.3 + hardship * 0.4)],
    ['explore', age < 35 ? t.cur * 0.5 : 0],
    ['content', 0.5 + t.kind * 0.3 - t.amb * 0.3],
  ];
  for (const o of opts) o[1] += ambitionGoalBonus(c, o[0]);
  const pick = r.weighted(opts, (o) => o[1] * o[1]);
  if (pick && pick[0] !== c.goal.k) {
    c.goal = { k: pick[0], since: w.tick, progress: 0 };
  }
}

const PRODUCERS: { prof: Profession; good: Good; base: number }[] = [
  { prof: 'farmer', good: 'food', base: 3.1 * 0.9 },
  { prof: 'fisher', good: 'food', base: 2.3 * 0.9 },
  { prof: 'hunter', good: 'food', base: 2.1 * 0.9 },
  { prof: 'woodcutter', good: 'wood', base: 2.4 },
  { prof: 'miner', good: 'stone', base: 1.6 },
];

function chooseProfession(w: World, c: Citizen, s: Settlement) {
  const r = w.rng;
  const scored = professionScores(w, c, s);
  let best: Profession = c.prof, bs = -Infinity;
  for (const [p, sc] of scored) {
    const v = sc * (p === c.prof ? 1.25 : 1) * professionAffinity(c, p) * r.range(0.85, 1.15);
    if (v > bs) { bs = v; best = p; }
  }
  if (best !== c.prof) {
    const old = c.prof;
    c.prof = best;
    c.profSince = w.tick;
    setWorkTile(w, c, -1);
    if (best === 'soldier' || best === 'scholar' || best === 'priest' || best === 'merchant' || w.rng.chance(0.3)) {
      w.hist(c, `Became a ${best === 'craftsman' ? 'artisan' : best === 'idle' ? 'laborer' : best}${old !== 'idle' ? ` (was ${old === 'craftsman' ? 'artisan' : old})` : ''}`);
    }
  }
}

/**
 * The work open to a person in their town and how good each looks (expected daily
 * income, weighed by fit and need). Professions missing from the list are closed to them.
 */
export function professionScores(w: World, c: Citizen, s: Settlement): [Profession, number][] {
  const t = c.traits;
  const tax = 1 - s.taxRate;
  const fx = w.fxOf(s.faction);
  const prod = productivity(w, c, s, 30);
  const scored: [Profession, number][] = [];
  for (const p of PRODUCERS) {
    const tile = c.prof === p.prof && c.workTile >= 0 ? c.workTile : bestTileEstimate(w, s, p.prof);
    if (tile < 0) continue;
    let val = tileOutputValue(w, tile, p.prof);
    let income = p.base * val * prod * s.price[p.good] * tax;
    if (p.prof === 'farmer') income *= fx.food * (w.seasonIdx === 3 ? 0.7 : 1);
    if (p.prof === 'miner') income += 0.7 * w.T.ore[tile] * prod * s.price.ore * tax;
    let fit = 1;
    if (p.prof === 'farmer' || p.prof === 'fisher') fit = 0.8 + (c.skills.farm / 100) * 0.6;
    if (p.prof === 'hunter') fit = 0.7 + t.str * 0.3 + t.agg * 0.2;
    if (p.prof === 'woodcutter') fit = 0.7 + t.str * 0.5;
    if (p.prof === 'miner') fit = 0.6 + t.str * 0.6;
    const urgency = p.good === 'food' ? 1 + c.hunger * 1.5 + s.famine : 1;
    scored.push([p.prof, income * fit * urgency]);
  }
  // artisans
  const toolMargin = s.price.tools - s.price.wood - 0.5 * s.price.ore;
  const luxMargin = s.price.luxury - 0.6 * s.price.wood - 0.4 * s.price.stone;
  // inputs are shared among all artisans: estimate what one more could actually get
  const crafters = professionCounts(s).craftsman - (c.prof === 'craftsman' ? 1 : 0) + 1;
  const inflow = (g: 'wood' | 'stone' | 'ore') => (s.lastProduction[g] + s.production[g]) / DAYS_PER_SEASON / 2;
  const avail = (g: 'wood' | 'stone' | 'ore', perUnit: number) => clamp((s.stock[g] / 30 + inflow(g)) / (perUnit * 0.4 * crafters), 0, 1);
  const craftOut = Math.max(0.45 * toolMargin * avail('ore', 0.5) * avail('wood', 1), 0.35 * luxMargin * avail('stone', 0.4) * avail('wood', 0.6));
  if (craftOut > 0) scored.push(['craftsman', craftOut * prod * fx.craft * tax * (0.6 + t.int * 0.3 + (c.skills.craft / 100) * 0.8) * (hasB(s, 'workshop') ? 1.3 : 1)]);
  // salaried posts
  const wage = wageOf(w, s);
  const counts = professionCounts(s, w.tick);
  const canPay = (mult: number) => s.treasury > wage * mult * 15;
  if (counts.soldier < s.desiredSoldiers && canPay(1.2)) scored.push(['soldier', wage * 1.2 * (0.4 + t.str * 0.4 + t.agg * 0.4 + (c.goal.k === 'power' ? 0.25 : 0))]);
  if (counts.scholar < s.desiredScholars && canPay(1.1) && (s._pop ?? 0) >= 12 && (c.edu >= 1 || c.skills.lore > 20)) scored.push(['scholar', wage * 1.1 * (0.3 + t.int * 0.8 + t.cur * 0.3 + (c.goal.k === 'mastery' ? 0.2 : 0))]);
  if (counts.priest < s.desiredPriests && canPay(0.9) && s.religion >= 0 && c.religion === s.religion) scored.push(['priest', wage * 0.9 * (0.2 + t.pie * 1.1 + t.cha * 0.2 + (c.goal.k === 'faith' ? 0.4 : 0))]);
  // traders
  if ((s._pop ?? 0) >= 12 && counts.merchant < (s._pop ?? 0) * 0.08 + 1) {
    const est = s.tradeOpp ?? 0;
    if (est > 0) scored.push(['merchant', est * (0.5 + t.cha * 0.4 + t.cur * 0.3 + (c.skills.trade / 100) * 0.6 + (c.goal.k === 'wealth' ? 0.3 : 0))]);
  }
  scored.push(['idle', 0.5 * s.price.food]);
  return scored;
}

/** Professions of a settlement's residents as of the start of the tick (built in indexTransient). */
export function professionCounts(s: Settlement, _tick = -1): Record<Profession, number> {
  if (s._counts) return s._counts as Record<Profession, number>;
  const out = emptyCounts();
  for (const c of s._res ?? []) out[c.prof]++;
  return out;
}

export function pickMigrationTarget(w: World, c: Citizen, s: Settlement): Settlement | undefined {
  let best: Settlement | undefined, bs = -Infinity;
  const maxD = 40 * w.fxOf(c.faction).travel;
  for (const o of w.settlements) {
    if (o === s) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d > maxD || !w.reachable(c.faction, s.x, s.y, o.x, o.y)) continue;
    const f = w.fById.get(o.faction);
    const rel = o.faction === c.faction ? 25 : f?.relations[c.faction]?.state === 'war' ? -100 : (f?.relations[c.faction]?.opinion ?? 0) * 0.2;
    const crowd = (o._pop ?? 1) / housingOf(w, o);
    const sc = o.happiness * 50 - o.famine * 60 - Math.max(0, crowd - 1) * 40 + rel - d * 0.6 + (o.religion === c.religion && c.religion >= 0 ? 10 : 0) - (f ? (1 - f.culture.openness) * 15 : 0) + placeAppeal(w, c, o);
    if (sc > bs) { bs = sc; best = o; }
  }
  return bs > s.happiness * 50 - s.famine * 60 + 5 ? best : undefined;
}

export function relocateFamily(w: World, c: Citizen, dest: Settlement, reason: string) {
  const from = c._s;
  // a family does not move away without the player's person, nor take them along unasked
  const pcId = w.ext.player?.cit ?? -1;
  if (pcId >= 0 && pcId !== c.id && (c.spouse === pcId || c.children.includes(pcId))) { const p = w.cById.get(pcId); if (p && p.home === c.home && p.prof !== 'child') return; }
  const fam = [c, w.cById.get(c.spouse), ...c.children.map((id) => w.cById.get(id)).filter((k) => k && k.prof === 'child')]
    .filter((x): x is Citizen => !!x && x.home === c.home && x.army === undefined && x.migration === undefined && !x.trip);
  for (const m of fam) relocate(w, m, dest, true);
  w.hist(c, `Moved to ${dest.name}${from ? ' from ' + from.name : ''}, ${reason}`, 'moved');
  w.remember(c, { k: 'migrated', v: 0.1, w: 0.5, set: dest.id, txt: `Left ${from?.name ?? 'home'} for ${dest.name}` });
  if (fam.length >= 3 || c.title) w.log('settlement', fam.length >= 5 || c.title ? 2 : 1, `The ${c.surname} family left ${from?.name ?? 'the wilds'} for ${dest.name}, ${reason}.`, { cit: c.id, set: dest.id });
}
