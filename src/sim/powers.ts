import { clamp } from '../core/util';
import type { World } from './world';
import { Biome, DAYS_PER_YEAR, isWater } from './types';
import { classify, computeFishAccess, computeLandmasses, deriveTile, isCoast } from './worldgen';
import { burn, quake } from './environment';
import { infect } from './society';
import { makeLanguage, peopleName, plagueName } from './names';

// Divine interventions: the player shapes the environment; the people react.

export type PowerId = 'inspect' | 'bless' | 'blight' | 'rain' | 'drought' | 'raise' | 'lower' | 'forest' | 'fire' | 'meteor' | 'plague' | 'bounty' | 'inspire' | 'quake' | 'tribe' | 'heal';

export const POWERS: { id: PowerId; name: string; icon: string; desc: string; radius: number; group: string }[] = [
  { id: 'inspect', name: 'Inspect', icon: '🔍', desc: 'Select settlements and citizens', radius: 0, group: 'Observe' },
  { id: 'bless', name: 'Bless Land', icon: '🌱', desc: 'Restore and enrich soil', radius: 4, group: 'Nature' },
  { id: 'rain', name: 'Rain', icon: '🌧️', desc: 'Raise moisture permanently', radius: 5, group: 'Nature' },
  { id: 'forest', name: 'Grow Forest', icon: '🌳', desc: 'Plant woodland', radius: 3, group: 'Nature' },
  { id: 'raise', name: 'Raise Land', icon: '⛰️', desc: 'Lift terrain (even from the sea)', radius: 3, group: 'Terrain' },
  { id: 'lower', name: 'Lower Land', icon: '🕳️', desc: 'Sink terrain into lakes and seas', radius: 3, group: 'Terrain' },
  { id: 'blight', name: 'Blight', icon: '🥀', desc: 'Exhaust the soil', radius: 4, group: 'Wrath' },
  { id: 'drought', name: 'Drought', icon: '☀️', desc: 'Dry out the land', radius: 5, group: 'Wrath' },
  { id: 'fire', name: 'Wildfire', icon: '🔥', desc: 'Burn forests', radius: 4, group: 'Wrath' },
  { id: 'quake', name: 'Earthquake', icon: '🌋', desc: 'Shake settlements', radius: 8, group: 'Wrath' },
  { id: 'meteor', name: 'Meteor', icon: '☄️', desc: 'Devastate an area', radius: 3, group: 'Wrath' },
  { id: 'plague', name: 'Plague', icon: '☠️', desc: 'Seed a disease in a town', radius: 0, group: 'Wrath' },
  { id: 'bounty', name: 'Bounty', icon: '🍞', desc: 'Fill a granary with food', radius: 0, group: 'Grace' },
  { id: 'heal', name: 'Heal', icon: '✨', desc: 'Cure disease and wounds in a town', radius: 0, group: 'Grace' },
  { id: 'inspire', name: 'Inspire', icon: '💡', desc: 'A flash of insight for a people', radius: 0, group: 'Grace' },
  { id: 'tribe', name: 'New Tribe', icon: '👣', desc: 'Spawn a wandering people', radius: 0, group: 'Grace' },
];

function forDisk(w: World, cx: number, cy: number, r: number, fn: (i: number, k: number) => void) {
  const T = w.T;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = Math.floor(cx) + dx, y = Math.floor(cy) + dy;
    if (!T.inb(x, y)) continue;
    const d = Math.hypot(dx, dy);
    if (d > r) continue;
    fn(T.idx(x, y), 1 - d / (r + 1));
  }
}

function reclassify(w: World, cx: number, cy: number, r: number) {
  const T = w.T;
  forDisk(w, cx, cy, r + 1, (i) => {
    const x = i % T.W, y = (i / T.W) | 0;
    const wasWater = isWater(T.biome[i]);
    const h = T.height[i];
    let b = classify(h, T.moist[i], clamp(T.temp[i] + w.climate.temp, 0, 1), T.river[i] > 0, isCoast(T, x, y));
    if (h < 0 && b <= 1 && wasWater && T.biome[i] === Biome.Lake) b = Biome.Lake;
    if (h < 0 && !wasWater) b = Biome.Lake;
    T.biome[i] = b;
    const keepCult = T.cult[i], keepRoad = T.road[i];
    deriveTile(T, i, w.noise, w.settings.fertility);
    T.cult[i] = keepCult; T.road[i] = keepRoad;
    w.dirtyTiles.add(i);
  });
  computeFishAccess(T);
  computeLandmasses(T);
  w.terrainVersion++;
  w.territoryDirty = true;
}

/** Apply a power at a world position. Returns a short description for the UI. */
export function applyPower(w: World, id: PowerId, x: number, y: number, targetFaction?: number): string | null {
  const T = w.T;
  const s = w.nearestSettlement(x, y, (o) => Math.hypot(o.x - x, o.y - y) < Math.max(3, o.radius));
  const r = w.rng;
  switch (id) {
    case 'bless':
      forDisk(w, x, y, 4, (i, k) => { if (T.land(i)) { T.fertMax[i] = Math.min(1.5, T.fertMax[i] + 0.15 * k); T.fert[i] = Math.min(T.fertMax[i], T.fert[i] + 0.4 * k); w.dirtyTiles.add(i); } });
      w.addFx('bless', x, y, 4);
      if (s) for (const c of s._res ?? []) w.remember(c, { k: 'blessed', v: 0.6, w: 0.6, set: s.id, txt: 'Witnessed the land blessed by the heavens' });
      w.log('divine', 3, `The heavens blessed the soil${s ? ` around ${s.name}` : ''}.`, { set: s?.id, x, y });
      return 'Soil blessed';
    case 'blight':
      forDisk(w, x, y, 4, (i, k) => { if (T.land(i)) { T.fert[i] *= 1 - 0.85 * k; T.game[i] *= 0.5; w.dirtyTiles.add(i); } });
      w.addFx('drought', x, y, 4);
      const be = w.log('divine', 3, `A blight withered the fields${s ? ` around ${s.name}` : ''}.`, { set: s?.id, x, y });
      if (s) w.note(`set:${s.id}:blight`, be);
      return 'Blight cast';
    case 'rain':
      forDisk(w, x, y, 5, (i, k) => { T.moist[i] = clamp(T.moist[i] + 0.15 * k, 0, 1); });
      reclassify(w, x, y, 5);
      w.addFx('rain', x, y, 5);
      w.log('divine', 2, `Rains drenched the land${s ? ` near ${s.name}` : ''}.`, { set: s?.id, x, y });
      return 'Rains fall';
    case 'drought':
      forDisk(w, x, y, 5, (i, k) => { T.moist[i] = clamp(T.moist[i] - 0.15 * k, 0, 1); T.fert[i] *= 1 - 0.4 * k; });
      reclassify(w, x, y, 5);
      w.addFx('drought', x, y, 5);
      if (s) for (const c of s._res ?? []) w.remember(c, { k: 'disaster', v: -0.5, w: 0.6, set: s.id, txt: 'Suffered the unnatural drought' });
      w.log('divine', 3, `A merciless drought struck${s ? ` ${s.name}` : ''}.`, { set: s?.id, x, y });
      return 'Drought';
    case 'forest':
      forDisk(w, x, y, 3, (i, k) => { if (T.land(i) && T.biome[i] !== Biome.Mountains) { T.moist[i] = clamp(T.moist[i] + 0.12 * k, 0, 1); } });
      reclassify(w, x, y, 3);
      forDisk(w, x, y, 3, (i, k) => { if (T.land(i)) { T.woodMax[i] = Math.max(T.woodMax[i], 0.9 * k + 0.2); T.wood[i] = T.woodMax[i]; T.cult[i] = 0; w.dirtyTiles.add(i); } });
      return 'Forest grows';
    case 'raise':
    case 'lower': {
      const sign = id === 'raise' ? 1 : -1;
      forDisk(w, x, y, 3, (i, k) => { T.height[i] += sign * 0.12 * k; });
      reclassify(w, x, y, 3);
      // drowned settlements are lost
      for (const o of w.settlements.slice()) {
        if (!T.land(o.tile)) {
          for (const c of (o._res ?? []).slice()) if (w.cById.has(c.id) && r.chance(0.5)) w.kill(c, 'drowned as the land sank', { quiet: true });
          w.log('divine', 4, `${o.name} sank beneath the waters.`, { set: o.id });
          const alt = w.nearestSettlement(o.x, o.y, (z) => z !== o && T.land(z.tile));
          for (const c of o._res ?? []) if (w.cById.has(c.id) && alt) { c.home = alt.id; c.faction = alt.faction; }
        }
      }
      return id === 'raise' ? 'Land rises' : 'Land sinks';
    }
    case 'fire':
      burn(w, Math.floor(x), Math.floor(y), 4);
      w.log('divine', 2, `Fire rained on the forests${s ? ` near ${s.name}` : ''}.`, { set: s?.id, x, y });
      return 'Wildfire';
    case 'quake':
      quake(w, x, y, 1);
      return 'Earthquake';
    case 'meteor': {
      let killed = 0;
      for (const c of w.citizens.slice()) {
        const d = Math.hypot(c.x - x, c.y - y);
        if (d < 3.5 && r.chance(1 - d / 4)) { w.kill(c, 'killed by a falling star', { quiet: true }); killed++; }
      }
      forDisk(w, x, y, 3, (i, k) => { T.height[i] -= 0.08 * k; T.fert[i] *= 0.2; T.wood[i] *= 0.05; T.cult[i] = 0; T.road[i] = 0; });
      reclassify(w, x, y, 3);
      if (s && Math.hypot(s.x - x, s.y - y) < 3) {
        s.buildings = s.buildings.filter(() => r.chance(0.3));
        s.stock.food *= 0.3;
        for (const c of s._res ?? []) if (w.cById.has(c.id)) w.remember(c, { k: 'disaster', v: -0.9, w: 1.2, set: s.id, txt: 'Saw a star fall from the sky' });
      }
      w.addFx('meteor', x, y, 3);
      w.log('divine', 4, `☄️ A star fell from the heavens${s ? ` upon ${s.name}` : ''}, killing ${killed}.`, { set: s?.id, x, y });
      return `Meteor: ${killed} killed`;
    }
    case 'plague': {
      if (!s) return null;
      const p = { id: w.id(), name: plagueName(r, s.name), origin: s.id, started: w.tick, virulence: r.range(0.25, 0.45), lethality: r.range(0.25, 0.6), duration: r.range(12, 28), infected: 0, deaths: 0, peak: 0 };
      w.plagues.push(p);
      for (let k = 0; k < 4; k++) infect(w, s, p.id);
      w.log('divine', 4, `☠️ ${p.name} was unleashed upon ${s.name}.`, { set: s.id });
      return p.name;
    }
    case 'bounty':
      if (!s) return null;
      s.stock.food += 30 + (s._pop ?? 0) * 15;
      s.famine = 0;
      for (const c of s._res ?? []) w.remember(c, { k: 'blessed', v: 0.8, w: 0.8, set: s.id, txt: 'Fed by a miraculous bounty' });
      w.addFx('bless', s.x, s.y, 3);
      w.log('divine', 3, `🍞 A miraculous bounty filled the granaries of ${s.name}.`, { set: s.id });
      return 'Bounty given';
    case 'heal':
      if (!s) return null;
      for (const c of s._res ?? []) { if (c.disease) { c.immune.push(c.disease); c.disease = 0; } c.health = Math.max(c.health, 0.95); c.hunger = Math.min(c.hunger, 0.2); }
      w.addFx('bless', s.x, s.y, 3);
      w.log('divine', 3, `✨ The sick of ${s.name} were healed by a miracle.`, { set: s.id });
      return 'Healed';
    case 'inspire': {
      const fid = targetFaction ?? s?.faction;
      const f = fid !== undefined ? w.fById.get(fid) : undefined;
      if (!f) return null;
      f.research.progress += 400;
      w.log('divine', 3, `💡 A flash of divine insight came to the ${f.name}.`, { fac: f.id, set: f.capital });
      return `${f.name} inspired`;
    }
    case 'tribe': {
      const i = T.idx(clamp(Math.floor(x), 0, T.W - 1), clamp(Math.floor(y), 0, T.H - 1));
      if (!T.land(i)) return null;
      const lang = makeLanguage(r);
      const pn = peopleName(r, lang);
      const f = w.createFaction(pn.name, pn.adjective, r.range(0, 360), lang);
      f.root = pn.root;
      const near = w.nearestSettlement(x, y);
      if (near && Math.hypot(near.x - x, near.y - y) < 5) return null;
      const st = w.foundSettlement(x, y, f, null);
      const n = r.int(12, 20);
      let chief = null as null | ReturnType<typeof w.spawnAdult>;
      for (let k = 0; k < n; k++) {
        const c = w.spawnAdult(st.x + r.range(-1, 1), st.y + r.range(-1, 1), f, st.id);
        if (!chief || c.traits.cha > chief.traits.cha) chief = c;
      }
      if (chief) { f.ruler = chief.id; f.reignHow = 'first chief of the people'; st.leader = chief.id; st.founder = chief.id; chief.renown = 25; }
      w.log('divine', 4, `👣 A new people, the ${pn.adjective}, appeared and settled ${st.name}.`, { set: st.id, fac: f.id });
      return `${pn.adjective} people arrive`;
    }
  }
  return null;
}

export function setClimate(w: World, temp: number, rain: number) {
  w.climate.tempDrift = temp * 0.01;
  w.climate.rain = rain;
}

export { DAYS_PER_YEAR };
