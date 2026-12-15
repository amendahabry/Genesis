// Builds a world pre-populated to a target number of citizens (shared by the
// benchmark and the browser load test).
import { createWorld, type World } from '../src/sim/world';

export const seed = 20261215;

export /** A world big enough for `target` people, with towns topped up to that population. */
function buildWorld(target: number): World {
  const area = Math.max(176 * 110, target * 4.2);
  const width = Math.round(Math.sqrt(area * 1.6));
  const height = Math.round(width / 1.6);
  const tribes = Math.max(6, Math.min(140, Math.round(target / 180)));
  const w = createWorld({ name: 'Bench', seed, width, height, tribes, seaLevel: 0, disasterRate: 1, plagueRate: 1, fertility: 1 });
  const r = w.rng;
  let k = 0;
  // fill towns round-robin with adults (plus housing and food so they are not instantly starving)
  while (w.citizens.length < target && w.settlements.length) {
    const s = w.settlements[k++ % w.settlements.length];
    const f = w.fById.get(s.faction)!;
    const c = w.spawnAdult(s.x + r.range(-1.5, 1.5), s.y + r.range(-1.5, 1.5), f, s.id);
    c.religion = f.religion;
  }
  for (const s of w.settlements) {
    const pop = w.citizens.filter((c) => c.home === s.id).length;
    const houses = Math.ceil(pop / 7);
    for (let i = 0; i < houses; i++) s.buildings.push({ type: 'house', built: 0 });
    s.stock.food = pop * 20;
    s.stock.wood = pop * 2;
    s.treasury = pop * 5;
  }
  w.territoryDirty = true;
  return w;
}

