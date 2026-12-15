import type { World } from './world';
import type { StatPoint } from './types';

export function recordStats(w: World) {
  let food = 0, wealth = 0, happy = 0, soldiers = 0, age = 0;
  const facPop: Record<number, number> = {}, relPop: Record<number, number> = {};
  for (const c of w.citizens) {
    wealth += c.wealth;
    happy += c.happy;
    age += w.ageOf(c);
    if (c.prof === 'soldier') soldiers++;
    facPop[c.faction] = (facPop[c.faction] ?? 0) + 1;
    if (c.religion >= 0) relPop[c.religion] = (relPop[c.religion] ?? 0) + 1;
  }
  for (const s of w.settlements) food += s.stock.food;
  const n = Math.max(1, w.citizens.length);
  const live = w.factions.filter((f) => !f.dead);
  let wars = 0;
  for (const f of live) for (const k in f.relations) if (f.relations[k].state === 'war' && f.id < +k) wars++;
  const techs = live.reduce((a, f) => Math.max(a, f.techs.length), 0);
  const p: StatPoint = {
    t: w.tick, pop: w.citizens.length, births: w.counters.births, deaths: w.counters.deaths, food, wealth: wealth / n, happy: happy / n,
    techs, trade: w.counters.trade, settlements: w.settlements.length, factions: live.length, wars, soldiers, facPop, relPop,
    temp: w.climate.temp, avgAge: age / n,
  };
  w.counters = { births: 0, deaths: 0, trade: 0 };
  w.stats.push(p);
  // keep long histories bounded by thinning old samples
  if (w.stats.length > 2400) w.stats = w.stats.filter((_, i) => i % 2 === 0 || i > w.stats.length - 600);
}
