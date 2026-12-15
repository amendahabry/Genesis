// ─── Municipal budgets ─────────────────────────────────────────────────────
// Each season a town's governor divides the treasury's surplus (above a reserve
// for wages and upkeep) between six lines. The shares come from the governor's
// temperament, the realm's culture and the town's conditions, or from the
// realm's decree when a ruler sets one (Ruler Mode). Every line acts on the
// simulation; coins go to real people or real towns, never into the void.

import { clamp } from '../core/util';
import type { World } from './world';
import type { Citizen, Faction, Settlement } from './types';
import { book } from './finance';
import { wageOf, housingOf } from './economy';

export const BUDGET_LINES = ['relief', 'works', 'schools', 'welfare', 'defense', 'festivals'] as const;
export type BudgetLine = (typeof BUDGET_LINES)[number];
export type Budget = Record<BudgetLine, number>;

export const BUDGET_TEXT: Record<BudgetLine, { name: string; icon: string; what: string }> = {
  relief: { name: 'Famine relief', icon: '🌾', what: 'buys grain from towns with a surplus' },
  works: { name: 'Public works', icon: '🏗️', what: 'pays labourers to build and pave roads' },
  schools: { name: 'Schools', icon: '📚', what: 'pays teachers; more children are schooled' },
  welfare: { name: 'Welfare', icon: '🤲', what: 'supports the poorest households' },
  defense: { name: 'Defence', icon: '🛡️', what: 'pays for more soldiers' },
  festivals: { name: 'Festivals', icon: '🎉', what: 'a celebration, at most once a year' },
};

export function emptyBudget(): Budget { return { relief: 0, works: 0, schools: 0, welfare: 0, defense: 0, festivals: 0 }; }

/** The reserve a town keeps before spending anything: about a season of wages and upkeep. */
export function reserveOf(w: World, s: Settlement) { return 40 + (s._pop ?? 0) * 6 + wageOf(w, s) * (s.desiredSoldiers + s.desiredScholars + s.desiredPriests) * 30; }

/** What the governor wants, before any decree. */
export function governorBudget(w: World, s: Settlement, f: Faction, L: Citizen | undefined): Budget {
  const pop = Math.max(1, s._pop ?? 1);
  const lt = L?.traits ?? { kind: 0.5, int: 0.5, amb: 0.5, agg: 0.5, cha: 0.5 } as Citizen['traits'];
  const atWar = Object.values(f.relations).some((r) => r.state === 'war');
  const foodDays = s.stock.food / pop;
  let poor = 0;
  for (const c of s._res ?? []) if (c.prof !== 'child' && c.wealth < 5) poor++;
  const poorShare = poor / pop;
  const crowd = pop / housingOf(w, s);
  const b: Budget = {
    relief: s.famine * 4 + (foodDays < 30 ? 1.5 * (1 - foodDays / 30) : 0),
    works: 0.5 + lt.amb * 0.6 + (crowd > 0.9 ? 0.8 : 0) + (s.building ? 0.4 : 0),
    schools: (0.25 + lt.int * 0.8 + f.culture.openness * 0.6) * (f.techs.includes('writing') ? 1 : 0.35),
    welfare: 0.25 + lt.kind * 0.8 + f.culture.collectivism * 0.7 + poorShare * 2,
    defense: 0.2 + f.culture.militarism * 0.7 + lt.agg * 0.5 + (atWar ? 2 : 0) + (s.unrest > 0.4 ? 0.4 : 0),
    festivals: 0.1 + lt.cha * 0.35 + f.culture.piety * 0.15 + Math.max(0, 0.5 - s.happiness),
  };
  return normalise(b);
}

export function normalise(b: Budget): Budget {
  const sum = BUDGET_LINES.reduce((a, k) => a + Math.max(0, b[k]), 0) || 1;
  const out = emptyBudget();
  for (const k of BUDGET_LINES) out[k] = Math.max(0, b[k]) / sum;
  return out;
}

/** The shares a town follows: the realm's decree if there is one (obeyed as far as the town is loyal). */
export function townBudget(w: World, s: Settlement, f: Faction, L: Citizen | undefined): Budget {
  const own = governorBudget(w, s, f, L);
  const decree = w.playerRealm() === f ? f.decree?.budget : undefined;
  if (!decree) return own;
  const k = clamp(0.35 + s.loyalty * 0.65, 0, 1); // a disloyal governor follows his own mind
  const d = normalise({ ...emptyBudget(), ...decree });
  const out = emptyBudget();
  for (const line of BUDGET_LINES) out[line] = d[line] * k + own[line] * (1 - k);
  return out;
}

/** Seasonal spending of the surplus. Returns what was spent per line. */
export function spendBudget(w: World, s: Settlement, f: Faction, L: Citizen | undefined): Budget {
  const spent = emptyBudget();
  const shares = townBudget(w, s, f, L);
  s.budget = shares;
  const surplus = s.treasury - reserveOf(w, s);
  if (surplus <= 5) return spent;
  const pot = surplus * 0.5;
  const res = (s._res ?? []).filter((c) => w.cById.has(c.id));
  const wage = wageOf(w, s);
  // highest priority first; what a line cannot use rolls over to the next
  const order = [...BUDGET_LINES].sort((a, b) => shares[b] - shares[a] || BUDGET_LINES.indexOf(a) - BUDGET_LINES.indexOf(b));
  let carry = 0;
  for (const line of order) {
    const offered = pot * shares[line] + carry;
    let amount = offered;
    if (amount < 1) { carry = amount; continue; }
    switch (line) {
      case 'relief': amount = buyRelief(w, s, amount); break;
      case 'works': amount = publicWorks(w, s, res, amount, wage); break;
      case 'schools': amount = fundSchools(w, s, res, amount); break;
      case 'welfare': amount = payWelfare(s, res, amount); break;
      case 'defense': {
        // next season the town keeps this many more soldiers; their wages are paid as usual,
        // so the coins stay in the treasury until then and only their cost is counted here
        s.defensePosts = Math.min(Math.ceil((s._pop ?? 0) * 0.08), Math.floor(amount / (wage * 30)));
        amount = s.defensePosts * wage * 30;
        break;
      }
      case 'festivals': amount = holdFestival(w, s, res, amount, L); break;
    }
    spent[line] = amount;
    // an earmark is not money left over: the festival share does not roll on
    carry = line === 'festivals' ? 0 : Math.max(0, offered - amount);
  }
  s.lastSpent = spent;
  return spent;
}

/** Buy food from the nearest town (same realm or trading partner) that has a surplus: coins and grain both move. */
function buyRelief(w: World, s: Settlement, amount: number): number {
  const pop = Math.max(1, s._pop ?? 1);
  if (s.stock.food / pop > 40) return 0;
  let best: Settlement | undefined, bd = Infinity;
  for (const o of w.settlements) {
    if (o === s || (o.faction !== s.faction && !(s.tradeWith[o.id] > 0))) continue;
    const spare = o.stock.food - Math.max(1, o._pop ?? 1) * 45;
    if (spare < 20) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d < bd) { bd = d; best = o; }
  }
  if (!best) return 0;
  const price = best.price.food * 1.15; // a premium for selling grain away
  const q = Math.min(amount / price, best.stock.food - Math.max(1, best._pop ?? 1) * 45);
  if (q < 5) return 0;
  const cost = q * price;
  best.stock.food -= q; s.stock.food += q;
  s.treasury -= cost; best.treasury += cost;
  book(s, 'relief', -cost); book(best, 'gift', cost);
  if (s.famine > 0.2) w.log('economy', 2, `${s.name} bought ${Math.round(q)} measures of grain from ${best.name} to relieve the famine.`, { set: s.id });
  return cost;
}

/** Pay labourers: they speed the current building, or pave the roads around town. */
function publicWorks(w: World, s: Settlement, res: Citizen[], amount: number, wage: number): number {
  // labourers first; failing them, the poorest adults take the extra work
  let workers = res.filter((c) => c.prof === 'idle' && w.ageOf(c) >= 14);
  if (!workers.length) workers = res.filter((c) => c.prof !== 'child' && c.prof !== 'elder' && c.army === undefined).sort((a, b) => a.wealth - b.wealth).slice(0, Math.max(1, Math.ceil(res.length * 0.15)));
  if (!workers.length) return 0;
  const days = Math.min(30, Math.floor(amount / (wage * workers.length)));
  if (days < 1) return 0;
  const pay = wage * days;
  for (const c of workers) c.wealth += pay;
  const cost = pay * workers.length;
  s.treasury -= cost;
  book(s, 'works', -cost);
  const labour = workers.length * days * 0.45;
  if (s.building) s.building.progress += labour;
  else {
    // pave: raise the road on the town's busiest tiles nearest the centre
    const T = w.T;
    let left = labour / 4;
    for (let r = 1; r <= 3 && left > 0; r++) for (let dy = -r; dy <= r && left > 0; dy++) for (let dx = -r; dx <= r && left > 0; dx++) {
      const x = Math.floor(s.x) + dx, y = Math.floor(s.y) + dy;
      if (!T.inb(x, y)) continue;
      const i = T.idx(x, y);
      if (!T.land(i) || T.road[i] >= 1) continue;
      T.road[i] = Math.min(1, T.road[i] + 0.25); left--; w.dirtyTiles.add(i);
    }
  }
  return cost;
}

/** Teachers are paid (scholars and priests first); the fund makes schooling likelier (see persona.schooling). */
function fundSchools(w: World, s: Settlement, res: Citizen[], amount: number): number {
  const teachers = res.filter((c) => c.prof === 'scholar' || c.prof === 'priest' || c.edu >= 2);
  if (!teachers.length) return 0;
  for (const c of teachers) c.wealth += amount / teachers.length;
  s.treasury -= amount;
  s.schoolFund = (s.schoolFund ?? 0) + amount;
  book(s, 'schools', -amount);
  void w;
  return amount;
}

/** The poorest adults receive support, poorest first. */
function payWelfare(s: Settlement, res: Citizen[], amount: number): number {
  const poor = res.filter((c) => c.prof !== 'child' && c.wealth < 12).sort((a, b) => a.wealth - b.wealth);
  if (!poor.length) return 0;
  const each = amount / poor.length;
  for (const c of poor) c.wealth += each;
  s.treasury -= amount;
  book(s, 'welfare', -amount);
  return amount;
}

function holdFestival(w: World, s: Settlement, res: Citizen[], amount: number, L: Citizen | undefined): number {
  // the festival share is earmarked (it stays in the treasury) until it can pay for a real feast
  const cost = Math.max(30, res.length * 3);
  s.festivalFund = Math.min(cost * 2, (s.festivalFund ?? 0) + amount); // a feast's worth, not a hoard
  const suppliers = res.filter((c) => c.prof === 'craftsman' || c.prof === 'merchant' || c.prof === 'farmer');
  const gap = s.happiness < 0.45 ? 120 : 240; // every other year at most, yearly when spirits are low
  if (s.festivalFund < cost || w.tick - s.lastFestival < gap || !suppliers.length) return 0;
  const spend = Math.min(s.festivalFund, s.treasury);
  s.festivalFund = 0;
  s.lastFestival = w.tick;
  // the coins go to the town's craftsmen, merchants and farmers who supply the feast
  for (const c of suppliers) c.wealth += spend / suppliers.length;
  s.treasury -= spend;
  book(s, 'festival', -spend);
  for (const c of res) if (c.prof !== 'child') w.remember(c, { k: 'prosperity', v: 0.3, w: 0.45, set: s.id, txt: `Celebrated a festival in ${s.name}` });
  if (w.rng.chance(0.25)) w.log('social', (s._pop ?? 0) > 60 ? 2 : 1, `${s.name} held a festival${L ? ` funded by ${L.name} ${L.surname}` : ''}.`, { set: s.id, cit: L?.id });
  if (L) L.renown += 2;
  return spend;
}
