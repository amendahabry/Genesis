import { clamp } from '../core/util';
import type { World } from './world';
import { Biome, DAYS_PER_YEAR, isWater } from './types';
import { GAME_BASE } from './worldgen';

const SLICES = 20;

/** Slow ecological processes: soil recovery, regrowth, roads fading, climate. */
export function environmentTick(w: World) {
  const T = w.T;
  const slice = w.tick % SLICES;
  const dt = SLICES;
  for (let i = slice; i < T.N; i += SLICES) {
    const b = T.biome[i];
    if (isWater(b)) continue;
    const fmax = T.fertMax[i];
    if (T.fert[i] < fmax) {
      const owner = T.owner[i];
      const regen = owner >= 0 ? w.fxOf(w.sById.get(owner)?.faction ?? -1).fertRegen : 1;
      T.fert[i] = Math.min(fmax, T.fert[i] + (fmax - T.fert[i]) * 0.006 * dt * regen + 0.0002 * dt);
    }
    if (T.cult[i] > 0) T.cult[i] = Math.max(0, T.cult[i] - 0.0025 * dt);
    if (T.cult[i] < 0.25 && T.wood[i] < T.woodMax[i]) T.wood[i] = Math.min(T.woodMax[i], T.wood[i] + (T.woodMax[i] - T.wood[i]) * 0.0007 * dt + 0.00005 * dt);
    const gb = GAME_BASE[b] ?? 0.1;
    if (T.game[i] < gb) T.game[i] = Math.min(gb, T.game[i] + (gb - T.game[i]) * 0.004 * dt);
    if (T.road[i] > 0) T.road[i] = Math.max(0, T.road[i] * (1 - 0.0011 * dt) - 0.00005 * dt);
  }
  if (w.tick % DAYS_PER_YEAR === 0) yearlyClimate(w);
  if (w.tick % 30 === 10) naturalHazards(w);
}

function yearlyClimate(w: World) {
  const c = w.climate;
  const r = w.rng;
  c.temp = clamp(c.temp + r.gauss() * 0.012 - c.temp * 0.04 + c.tempDrift, -0.5, 0.5);
  c.rain = clamp(c.rain + r.gauss() * 0.02 - c.rain * 0.1, -0.5, 0.5);
  c.volcanic = Math.max(0, c.volcanic * 0.6);
  // regional droughts are emergent from the rain field
  for (const s of w.settlements) {
    const rain = w.rainAt(s.x, s.y);
    if (rain < 0.55 && (s._pop ?? 0) > 8) {
      if (!s.drought) {
        w.note(`set:${s.id}:drought`, w.log('disaster', 3, `☀️ Drought parches the fields around ${s.name}.`, { set: s.id, fac: s.faction }));
        w.addFx('drought', s.x, s.y, 6);
        for (const c of s._res ?? []) w.remember(c, { k: 'disaster', v: -0.4, w: 0.5, set: s.id, txt: `Endured the drought at ${s.name}` });
      }
      s.drought = true;
    } else s.drought = false;
  }
}

function naturalHazards(w: World) {
  const r = w.rng;
  const T = w.T;
  const rate = w.settings.disasterRate;
  if (rate <= 0) return;
  for (const s of w.settlements) {
    const pop = s._pop ?? 0;
    if (pop < 5) continue;
    const rain = w.rainAt(s.x, s.y);
    // floods along rivers in wet years
    if (T.river[s.tile] && rain > 1.3 && w.seasonIdx === 0 && r.chance(0.08 * rate)) {
      const dead = (s._res ?? []).filter(() => r.chance(0.03));
      s.stock.food *= 0.6;
      for (const c of dead) w.kill(c, 'drowned in the flood', { quiet: true });
      for (const c of s._res ?? []) if (w.cById.has(c.id)) w.remember(c, { k: 'disaster', v: -0.6, w: 0.7, set: s.id, txt: `Survived the great flood at ${s.name}` });
      // silt enriches the fields
      for (const t of s._tiles ?? []) if (T.river[t]) T.fert[t] = Math.min(T.fertMax[t] * 1.2, T.fert[t] + 0.2);
      w.note(`set:${s.id}:flood`, w.log('disaster', 3, `🌊 The river flooded ${s.name}${dead.length ? `, drowning ${dead.length}` : ''}.`, { set: s.id }));
      w.addFx('flood', s.x, s.y, 5);
    }
    // wildfires in dry forests
    if (w.seasonIdx === 1 && rain < 0.7 && r.chance(0.02 * rate)) {
      const forest = (s._tiles ?? []).filter((t) => T.wood[t] > 0.5);
      if (forest.length > 5) {
        const origin = r.pick(forest);
        burn(w, origin % T.W, (origin / T.W) | 0, 4);
        w.log('disaster', 2, `🔥 Wildfire swept the forests near ${s.name}.`, { set: s.id });
      }
    }
    // earthquakes near mountains
    if (r.chance(0.0015 * rate)) {
      let mountains = 0;
      for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
        const x = Math.floor(s.x) + dx, y = Math.floor(s.y) + dy;
        if (T.inb(x, y) && T.biome[T.idx(x, y)] === Biome.Mountains) mountains++;
      }
      if (mountains > 6) quake(w, s.x, s.y, 0.5 + r.next() * 0.5);
    }
  }
}

export function burn(w: World, cx: number, cy: number, rad: number) {
  const T = w.T;
  for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
    const x = cx + dx, y = cy + dy;
    if (!T.inb(x, y) || dx * dx + dy * dy > rad * rad) continue;
    const i = T.idx(x, y);
    if (!T.land(i)) continue;
    if (w.rng.chance(0.75)) {
      T.wood[i] *= 0.1;
      T.game[i] *= 0.3;
      T.fert[i] = Math.min(T.fertMax[i] * 1.1, T.fert[i] + 0.05); // ash
      w.dirtyTiles.add(i);
    }
  }
  w.addFx('fire', cx + 0.5, cy + 0.5, rad);
}

export function quake(w: World, x: number, y: number, power: number) {
  const r = w.rng;
  let killed = 0, ruined = 0;
  for (const s of w.settlements) {
    const d = Math.hypot(s.x - x, s.y - y);
    if (d > 10) continue;
    const k = power * (1 - d / 10);
    for (const c of (s._res ?? []).slice()) if (w.cById.has(c.id) && r.chance(0.05 * k)) { w.kill(c, 'crushed in the earthquake', { quiet: true }); killed++; }
    s.buildings = s.buildings.filter(() => { const keep = !r.chance(0.25 * k); if (!keep) ruined++; return keep; });
    for (const c of s._res ?? []) if (w.cById.has(c.id)) w.remember(c, { k: 'disaster', v: -0.7, w: 0.8, set: s.id, txt: `Survived the earthquake` });
  }
  const s = w.nearestSettlement(x, y);
  const e = w.log('disaster', 4, `🌋 An earthquake shook the land${s ? ` near ${s.name}` : ''}: ${killed} dead, ${ruined} buildings destroyed.`, { set: s?.id, x, y });
  for (const o of w.settlements) if (Math.hypot(o.x - x, o.y - y) <= 10) w.note(`set:${o.id}:quake`, e);
  w.addFx('quake', x, y, 10);
}
