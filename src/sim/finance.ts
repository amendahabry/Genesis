// ─── Public finance, storage and the business cycle ─────────────────────────
// Every coin a settlement treasury gains or spends is booked in a seasonal
// ledger (shown in the UI and used by history). Buildings cost upkeep; unpaid
// upkeep lets them decay. Prosperity and recession are *recognised* from the
// measured output per person; they are never rolled as random events.

import { clamp } from '../core/util';
import type { World } from './world';
import { type BuildingType, type Faction, type Settlement, DAYS_PER_SEASON, GOODS } from './types';

export type LedgerKey = 'tax' | 'tariff' | 'tribute' | 'loot' | 'gift' | 'wages' | 'build' | 'welfare' | 'upkeep' | 'festival' | 'works' | 'ransom' | 'relief' | 'schools' | 'tithe';
export const LEDGER_LABEL: Record<LedgerKey, string> = {
  tax: 'Market taxes', tariff: 'Tariffs on foreign traders', tribute: 'Tribute', loot: 'Plunder', gift: 'Gifts & estates',
  wages: 'Salaries (soldiers, scholars, priests)', build: 'Building materials', welfare: 'Bread for the poor', upkeep: 'Upkeep of buildings',
  festival: 'Festivals', works: 'Public works wages', ransom: 'Fines & ransoms', relief: 'Famine relief (grain bought)', schools: 'Teachers', tithe: 'Tithe to the capital',
};

/** Record a treasury movement (positive = income). The caller changes the treasury itself. */
export function book(s: Settlement, key: LedgerKey, amt: number) {
  if (!amt) return;
  const L = (s.ledger ??= {});
  L[key] = (L[key] ?? 0) + amt;
}

/** Food a settlement can store before the surplus rots: cellars, granaries, sealed pottery. */
export function storageCap(w: World, s: Settlement): number {
  const pop = s._pop ?? 0;
  const f = w.fById.get(s.faction);
  const pottery = f?.techs.includes('pottery') ? 4 : 0;
  const granaries = s.buildings.reduce((n, b) => n + (b.type === 'granary' ? 1 : 0), 0);
  return 30 + pop * (10 + Math.min(2, granaries) * 16 + pottery);
}

/** Daily fraction of stored food that spoils. */
export function spoilRate(w: World, s: Settlement, granary: boolean): number {
  return 0.01 * w.fxOf(s.faction).spoil * (granary ? 0.45 : 1);
}

export const UPKEEP: Record<BuildingType, number> = { house: 0, granary: 2, workshop: 2, market: 3, temple: 4, library: 4, barracks: 5, walls: 6, aqueduct: 6 };

/** Seasonal upkeep. Buildings whose upkeep goes unpaid for a year fall into ruin. */
export function payUpkeep(w: World, s: Settlement) {
  for (let i = s.buildings.length - 1; i >= 0; i--) {
    const b = s.buildings[i];
    const cost = UPKEEP[b.type];
    if (!cost) continue;
    if (s.treasury >= cost) {
      s.treasury -= cost;
      book(s, 'upkeep', -cost);
      if (b.decay) b.decay = Math.max(0, b.decay - 1);
    } else {
      b.decay = (b.decay ?? 0) + 1;
      if (b.decay >= 4) {
        s.buildings.splice(i, 1);
        const e = w.log('economy', b.type === 'walls' || b.type === 'temple' || b.type === 'aqueduct' ? 3 : 2,
          `The ${b.type} of ${s.name} fell into ruin: the treasury could not pay for its upkeep.`, { set: s.id, fac: s.faction });
        w.note(`set:${s.id}:decay`, e);
        w.hist(s, `Lost its ${b.type} to neglect`);
      }
    }
  }
}

/** Close the season's books (called on the first day of each season). */
export function closeLedger(s: Settlement) {
  s.lastLedger = s.ledger ?? {};
  s.ledger = {};
}

/** Value of everything a settlement produced last season, in current prices. */
export function seasonOutput(s: Settlement): number {
  let v = 0;
  for (const g of GOODS) v += (s.lastProduction[g] ?? 0) * s.price[g];
  return v;
}

/**
 * Seasonal economic accounting for a people. Output per person is compared
 * year-on-year (four seasons, so the harvest cycle cancels out); sustained
 * falls are recognised as recessions and rises as booms, together with the
 * conditions recorded at the time.
 */
export function economyTick(w: World) {
  if (w.tick % DAYS_PER_SEASON !== 0) return;
  for (const f of w.factions) {
    if (f.dead) continue;
    const sets = f._settlements ?? [];
    let out = 0, pop = 0;
    for (const s of sets) { out += seasonOutput(s); pop += s._pop ?? 0; }
    const e = (f.econ ??= { gdp: [], state: 'normal', since: w.tick });
    e.gdp.push(pop ? out / pop : 0);
    if (e.gdp.length > 12) e.gdp.shift();
    if (e.gdp.length < 8 || pop < 25) continue;
    const n = e.gdp.length;
    const recent = (e.gdp[n - 1] + e.gdp[n - 2] + e.gdp[n - 3] + e.gdp[n - 4]) / 4;
    const before = (e.gdp[n - 5] + e.gdp[n - 6] + e.gdp[n - 7] + e.gdp[n - 8]) / 4;
    if (before <= 0) continue;
    const change = recent / before - 1;
    const prev = e.state;
    if (change < -0.15 && prev !== 'recession') e.state = 'recession';
    else if (change > 0.18 && prev !== 'boom') e.state = 'boom';
    else if (Math.abs(change) < 0.05 && prev !== 'normal' && w.tick - e.since > DAYS_PER_SEASON * 4) e.state = 'normal';
    if (e.state === prev) continue;
    e.since = w.tick;
    const pct = Math.round(Math.abs(change) * 100);
    if (e.state === 'recession') {
      const why = recessionContext(w, f);
      const ev = w.log('economy', 4, `📉 Hard times in the ${f.name}: output per person fell ${pct}% in a year${why.text ? `, ${why.text}` : ''}.`, { fac: f.id, set: f.capital, causes: why.causes });
      w.note(`fac:${f.id}:recession`, ev);
      w.hist(f, `Recession (output -${pct}%)`);
    } else if (e.state === 'boom') {
      const ev = w.log('economy', 3, `📈 The ${f.name} prospers: output per person rose ${pct}% in a year.`, { fac: f.id, set: f.capital });
      w.note(`fac:${f.id}:boom`, ev);
      w.hist(f, `Economic boom (+${pct}%)`);
    } else {
      w.log('economy', 2, `The economy of the ${f.name} has steadied.`, { fac: f.id, set: f.capital });
    }
  }
}

/** Conditions that coincided with a downturn, phrased from recorded state, with the events behind them. */
function recessionContext(w: World, f: Faction): { text: string; causes: number[] } {
  const parts: string[] = [];
  const causes: number[] = [];
  const add = (txt: string, key: string) => { parts.push(txt); const id = w.recall(key, 360); if (id !== undefined) causes.push(id); };
  const enemies = Object.entries(f.relations).filter(([, r]) => r.state === 'war').map(([id]) => w.fById.get(+id)).filter((x) => x && !x.dead);
  if (enemies.length) add(`amid war with the ${enemies[0]!.name}`, `war:${Math.min(f.id, enemies[0]!.id)}-${Math.max(f.id, enemies[0]!.id)}`);
  const sets = f._settlements ?? [];
  const famine = sets.filter((s) => s.famine > 0.25);
  if (famine.length) add(`with famine in ${famine[0].name}`, `set:${famine[0].id}:famine`);
  const plague = sets.find((s) => s.plagues.length);
  if (plague) { const p = w.plagues.find((x) => x.id === plague.plagues[0]); if (p) add(`while ${p.name} raged`, `plague:${p.id}`); }
  const drought = sets.find((s) => s.drought);
  if (drought) add(`as drought parched ${drought.name}`, `set:${drought.id}:drought`);
  const decayed = sets.find((s) => w.recall(`set:${s.id}:decay`, 360) !== undefined);
  if (decayed) add(`with buildings in ${decayed.name} falling to ruin`, `set:${decayed.id}:decay`);
  return { text: parts.slice(0, 2).join(' and '), causes };
}

export { clamp };
