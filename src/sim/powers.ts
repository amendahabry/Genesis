import { clamp } from '../core/util';
import type { World } from './world';
import { Biome, DAYS_PER_YEAR, isWater } from './types';
import { classify, computeFishAccess, computeLandmasses, deriveTile, isCoast } from './worldgen';
import { burn, quake } from './environment';
import { infect } from './society';
import { makeLanguage, peopleName, plagueName } from './names';
import { relocate } from './society';
import { TECH_BY_ID } from './tech';
import type { Settlement } from './types';

// Divine interventions: the player shapes the environment; the people react.

export type PowerId = 'inspect' | 'bless' | 'blight' | 'rain' | 'drought' | 'raise' | 'lower' | 'forest' | 'fire' | 'meteor' | 'plague' | 'bounty' | 'inspire' | 'quake' | 'tribe' | 'heal'
  | 'island' | 'mountain' | 'river' | 'warm' | 'cool' | 'ore' | 'game' | 'settle' | 'raze' | 'fertile' | 'barren' | 'gift';

export const POWERS: { id: PowerId; name: string; icon: string; desc: string; radius: number; group: string }[] = [
  { id: 'inspect', name: 'Inspect', icon: '🔍', desc: 'Select settlements and citizens', radius: 0, group: 'Observe' },
  { id: 'bless', name: 'Bless Land', icon: '🌱', desc: 'Restore and enrich soil', radius: 4, group: 'Nature' },
  { id: 'rain', name: 'Rain', icon: '🌧️', desc: 'Raise moisture permanently', radius: 5, group: 'Nature' },
  { id: 'forest', name: 'Grow Forest', icon: '🌳', desc: 'Plant woodland', radius: 3, group: 'Nature' },
  { id: 'raise', name: 'Raise Land', icon: '⛰️', desc: 'Lift terrain (even from the sea)', radius: 3, group: 'Terrain' },
  { id: 'lower', name: 'Lower Land', icon: '🕳️', desc: 'Sink terrain into lakes and seas', radius: 3, group: 'Terrain' },
  { id: 'island', name: 'Island', icon: '🏝️', desc: 'Lift a new island from the sea', radius: 6, group: 'Terrain' },
  { id: 'mountain', name: 'Mountain', icon: '🏔️', desc: 'Push up a peak (rich in stone and ore)', radius: 4, group: 'Terrain' },
  { id: 'river', name: 'River', icon: '🏞️', desc: 'Carve a river that runs downhill to the sea', radius: 1, group: 'Terrain' },
  { id: 'warm', name: 'Warm', icon: '🌤️', desc: 'Warm the local climate', radius: 6, group: 'Climate' },
  { id: 'cool', name: 'Cool', icon: '❄️', desc: 'Cool the local climate', radius: 6, group: 'Climate' },
  { id: 'ore', name: 'Ore Vein', icon: '⛏️', desc: 'Seed stone and metal ore', radius: 2, group: 'Climate' },
  { id: 'game', name: 'Wild Herds', icon: '🦌', desc: 'Fill the land with game and the waters with fish', radius: 4, group: 'Climate' },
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
  { id: 'settle', name: 'Found Town', icon: '🏘️', desc: 'Lead settlers from the nearest realm to found a town here', radius: 0, group: 'Grace' },
  { id: 'fertile', name: 'Fertility', icon: '👶', desc: 'Many children are born in a town for ten years', radius: 0, group: 'Grace' },
  { id: 'gift', name: 'Revelation', icon: '📜', desc: 'Reveal the knowledge a people is seeking', radius: 0, group: 'Grace' },
  { id: 'barren', name: 'Barrenness', icon: '🥚', desc: 'Few children are born in a town for ten years', radius: 0, group: 'Wrath' },
  { id: 'raze', name: 'Raze Town', icon: '💥', desc: 'Destroy a town; its people flee as refugees', radius: 0, group: 'Wrath' },
];

/** Powers that can be painted by dragging (applied repeatedly along a stroke). */
export const BRUSH_POWERS = new Set<PowerId>(['bless', 'blight', 'rain', 'drought', 'forest', 'raise', 'lower', 'island', 'mountain', 'warm', 'cool', 'ore', 'game']);

/** A brush stroke repeats the same act many times in a day: it is one event in the history. */
function divineLog(w: World, imp: number, txt: string, meta: Parameters<World['log']>[3] = {}) {
  for (let k = w.events.length - 1; k >= 0 && k >= w.events.length - 8; k--) {
    const e = w.events[k];
    if (e.t !== w.tick) break;
    if (e.cat === 'divine' && e.txt === txt) return e;
  }
  return w.log('divine', imp, txt, meta);
}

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
      divineLog(w, 3, `The heavens blessed the soil${s ? ` around ${s.name}` : ''}.`, { set: s?.id, x, y });
      return 'Soil blessed';
    case 'blight':
      forDisk(w, x, y, 4, (i, k) => { if (T.land(i)) { T.fert[i] *= 1 - 0.85 * k; T.game[i] *= 0.5; w.dirtyTiles.add(i); } });
      w.addFx('drought', x, y, 4);
      const be = divineLog(w, 3, `A blight withered the fields${s ? ` around ${s.name}` : ''}.`, { set: s?.id, x, y });
      if (s) w.note(`set:${s.id}:blight`, be);
      return 'Blight cast';
    case 'rain':
      forDisk(w, x, y, 5, (i, k) => { T.moist[i] = clamp(T.moist[i] + 0.15 * k, 0, 1); });
      reclassify(w, x, y, 5);
      w.addFx('rain', x, y, 5);
      divineLog(w, 2, `Rains drenched the land${s ? ` near ${s.name}` : ''}.`, { set: s?.id, x, y });
      return 'Rains fall';
    case 'drought':
      forDisk(w, x, y, 5, (i, k) => { T.moist[i] = clamp(T.moist[i] - 0.15 * k, 0, 1); T.fert[i] *= 1 - 0.4 * k; });
      reclassify(w, x, y, 5);
      w.addFx('drought', x, y, 5);
      if (s) for (const c of s._res ?? []) w.remember(c, { k: 'disaster', v: -0.5, w: 0.6, set: s.id, txt: 'Suffered the unnatural drought' });
      divineLog(w, 3, `A merciless drought struck${s ? ` ${s.name}` : ''}.`, { set: s?.id, x, y });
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
          divineLog(w, 4, `${o.name} sank beneath the waters.`, { set: o.id });
          const alt = w.nearestSettlement(o.x, o.y, (z) => z !== o && T.land(z.tile));
          for (const c of o._res ?? []) if (w.cById.has(c.id) && alt) { c.home = alt.id; c.faction = alt.faction; }
        }
      }
      return id === 'raise' ? 'Land rises' : 'Land sinks';
    }
    case 'fire':
      burn(w, Math.floor(x), Math.floor(y), 4);
      divineLog(w, 2, `Fire rained on the forests${s ? ` near ${s.name}` : ''}.`, { set: s?.id, x, y });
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
      divineLog(w, 4, `☄️ A star fell from the heavens${s ? ` upon ${s.name}` : ''}, killing ${killed}.`, { set: s?.id, x, y });
      return `Meteor: ${killed} killed`;
    }
    case 'plague': {
      if (!s) return null;
      const p = { id: w.id(), name: plagueName(r, s.name), origin: s.id, started: w.tick, virulence: r.range(0.25, 0.45), lethality: r.range(0.25, 0.6), duration: r.range(12, 28), infected: 0, deaths: 0, peak: 0 };
      w.plagues.push(p);
      for (let k = 0; k < 4; k++) infect(w, s, p.id);
      divineLog(w, 4, `☠️ ${p.name} was unleashed upon ${s.name}.`, { set: s.id });
      return p.name;
    }
    case 'bounty':
      if (!s) return null;
      s.stock.food += 30 + (s._pop ?? 0) * 15;
      s.famine = 0;
      for (const c of s._res ?? []) w.remember(c, { k: 'blessed', v: 0.8, w: 0.8, set: s.id, txt: 'Fed by a miraculous bounty' });
      w.addFx('bless', s.x, s.y, 3);
      divineLog(w, 3, `🍞 A miraculous bounty filled the granaries of ${s.name}.`, { set: s.id });
      return 'Bounty given';
    case 'heal':
      if (!s) return null;
      for (const c of s._res ?? []) { if (c.disease) { c.immune.push(c.disease); c.disease = 0; } c.health = Math.max(c.health, 0.95); c.hunger = Math.min(c.hunger, 0.2); }
      w.addFx('bless', s.x, s.y, 3);
      divineLog(w, 3, `✨ The sick of ${s.name} were healed by a miracle.`, { set: s.id });
      return 'Healed';
    case 'inspire': {
      const fid = targetFaction ?? s?.faction;
      const f = fid !== undefined ? w.fById.get(fid) : undefined;
      if (!f) return null;
      f.research.progress += 400;
      divineLog(w, 3, `💡 A flash of divine insight came to the ${f.name}.`, { fac: f.id, set: f.capital });
      return `${f.name} inspired`;
    }
    case 'island': {
      // a dome of land, highest in the middle, that rises above the sea
      forDisk(w, x, y, 6, (i, k) => { const target = 0.02 + 0.16 * k * k; if (T.height[i] < target) T.height[i] += (target - T.height[i]) * 0.85; T.moist[i] = clamp(T.moist[i] + 0.06 * k, 0, 1); });
      reclassify(w, x, y, 6);
      forDisk(w, x, y, 6, (i) => { if (T.land(i)) { T.fert[i] = T.fertMax[i]; T.wood[i] = T.woodMax[i]; } });
      w.addFx('bless', x, y, 5);
      divineLog(w, 3, `🏝️ An island rose from the waters.`, { x, y });
      return 'An island rises';
    }
    case 'mountain': {
      forDisk(w, x, y, 4, (i, k) => { T.height[i] += 0.22 * k * k + 0.04 * k; });
      reclassify(w, x, y, 4);
      forDisk(w, x, y, 4, (i, k) => { if (T.land(i)) { T.stone[i] = Math.min(1, T.stone[i] + 0.5 * k); T.ore[i] = Math.min(1, T.ore[i] + 0.3 * k * k); } });
      w.addFx('quake', x, y, 4);
      divineLog(w, 3, `🏔️ A mountain was raised${s ? ` beside ${s.name}` : ''}.`, { set: s?.id, x, y });
      return 'A mountain rises';
    }
    case 'river': {
      const n = carveRiver(w, x, y);
      if (!n) return null;
      divineLog(w, 3, `🏞️ A new river began to flow${s ? ` past ${s.name}` : ''}.`, { set: s?.id, x, y });
      return `A river of ${n} leagues`;
    }
    case 'warm':
    case 'cool': {
      const d = id === 'warm' ? 0.06 : -0.06;
      forDisk(w, x, y, 6, (i, k) => { T.temp[i] = clamp(T.temp[i] + d * k, 0, 1); });
      reclassify(w, x, y, 6);
      return id === 'warm' ? 'The air warms' : 'The air cools';
    }
    case 'ore':
      forDisk(w, x, y, 2, (i, k) => { if (T.land(i)) { T.ore[i] = Math.min(1, T.ore[i] + 0.5 * k); T.stone[i] = Math.min(1, T.stone[i] + 0.4 * k); w.dirtyTiles.add(i); } });
      w.addFx('bless', x, y, 2);
      divineLog(w, 2, `⛏️ Veins of ore appeared in the earth${s ? ` near ${s.name}` : ''}.`, { set: s?.id, x, y });
      return 'Ore seeded';
    case 'game':
      forDisk(w, x, y, 4, (i, k) => { if (T.land(i)) T.game[i] = Math.min(1, T.game[i] + 0.6 * k); else T.fish[i] = Math.min(1, T.fish[i] + 0.4 * k); });
      computeFishAccess(T);
      w.addFx('bless', x, y, 4);
      divineLog(w, 2, `🦌 Herds and shoals multiplied${s ? ` around ${s.name}` : ''}.`, { set: s?.id, x, y });
      return 'Herds multiply';
    case 'settle': {
      const i = T.idx(clamp(Math.floor(x), 0, T.W - 1), clamp(Math.floor(y), 0, T.H - 1));
      if (!T.land(i) || T.biome[i] === Biome.Mountains) return null;
      const near = w.nearestSettlement(x, y);
      if (near && Math.hypot(near.x - x, near.y - y) < 4) return null;
      // the nearest town with people to spare sends settlers
      const src = w.nearestSettlement(x, y, (o) => (o._pop ?? 0) >= 12);
      if (!src) return null;
      const f = w.fById.get(src.faction)!;
      const movers = (src._res ?? []).filter((c) => c.prof !== 'child' && c.army === undefined && !c.trip && c.spouse < 0 && !c.title).slice(0, 6);
      const fams = (src._res ?? []).filter((c) => c.spouse >= 0 && c.prof !== 'child' && c.army === undefined && !c.trip && !c.title).slice(0, 4);
      const group = [...new Set([...movers, ...fams, ...fams.flatMap((c) => c.children.map((k) => w.cById.get(k)).filter((k): k is NonNullable<typeof k> => !!k && k.home === src.id))])];
      if (group.length < 3) return null;
      const leader = group.reduce((a, b) => (b.traits.cha + b.traits.amb > a.traits.cha + a.traits.amb ? b : a));
      const st = w.foundSettlement(x, y, f, leader);
      for (const c of group) relocate(w, c, st, true);
      w.hist(leader, `Founded ${st.name}, guided by a sign from the heavens`, 'found');
      st.stock.food += group.length * 25;
      src.stock.food = Math.max(0, src.stock.food - group.length * 10);
      w.addFx('bless', st.x, st.y, 2);
      const ev = divineLog(w, 4, `🏘️ Guided by a sign from the heavens, ${leader.name} ${leader.surname} led ${group.length} settlers from ${src.name} to found ${st.name}.`, { set: st.id, fac: f.id, cit: leader.id });
      w.note(`set:${st.id}:founded`, ev);
      return `${st.name} founded`;
    }
    case 'raze': {
      if (!s) return null;
      const f = w.fById.get(s.faction);
      const refuge = w.nearestSettlement(s.x, s.y, (o) => o !== s && o.faction === s.faction) ?? w.nearestSettlement(s.x, s.y, (o) => o !== s);
      let dead = 0, fled = 0;
      // everyone who calls the town home, including those away at war or on the road
      for (const c of w.citizens.filter((o) => o.home === s.id)) {
        if (!w.cById.has(c.id)) continue;
        if (r.chance(0.25)) { w.kill(c, `killed when ${s.name} was destroyed by the heavens`, { quiet: true }); dead++; continue; }
        w.remember(c, { k: 'disaster', v: -1, w: 1.4, set: s.id, txt: `Fled the destruction of ${s.name}` });
        if (refuge) { relocate(w, c, refuge, true); fled++; }
        else { w.kill(c, `perished in the wilderness after ${s.name} was destroyed`, { quiet: true }); dead++; }
      }
      forDisk(w, s.x, s.y, 2, (i) => { T.cult[i] = 0; T.road[i] = 0; T.fert[i] *= 0.4; w.dirtyTiles.add(i); });
      const ev = divineLog(w, 5, `💥 ${s.name} was destroyed by the wrath of the heavens: ${dead} died${fled ? `, ${fled} fled${refuge ? ` to ${refuge.name}` : ''}` : ''}.`, { set: s.id, fac: s.faction, x: s.x, y: s.y });
      if (f) { w.note(`fac:${f.id}:razed`, ev); w.hist(f, `Lost ${s.name} to the wrath of the heavens`); }
      w.addFx('meteor', s.x, s.y, 3);
      // the empty town becomes a ruin
      s._pop = 0;
      razeEmpty(w, s);
      return `${s.name} destroyed`;
    }
    case 'fertile':
    case 'barren': {
      if (!s) return null;
      const until = w.tick + DAYS_PER_YEAR * 10;
      if (id === 'fertile') { s.fertileUntil = until; s.barrenUntil = 0; } else { s.barrenUntil = until; s.fertileUntil = 0; }
      const ev = divineLog(w, 3, id === 'fertile' ? `👶 The heavens blessed the families of ${s.name} with children.` : `🥚 A curse of barrenness fell upon ${s.name}.`, { set: s.id, fac: s.faction });
      w.note(`set:${s.id}:${id}`, ev);
      for (const c of s._res ?? []) if (c.spouse >= 0) w.remember(c, { k: id === 'fertile' ? 'blessed' : 'cursed', v: id === 'fertile' ? 0.5 : -0.5, w: 0.6, set: s.id, txt: id === 'fertile' ? 'Felt the heavens bless the family' : 'Lived under the curse of barrenness' });
      w.addFx(id === 'fertile' ? 'bless' : 'drought', s.x, s.y, 2);
      return id === 'fertile' ? `${s.name}: a decade of children` : `${s.name}: barren years`;
    }
    case 'gift': {
      const fid = targetFaction ?? s?.faction;
      const f = fid !== undefined ? w.fById.get(fid) : undefined;
      if (!f) return null;
      if (!f.research.tech || f.techs.includes(f.research.tech)) return null;
      const t = TECH_BY_ID[f.research.tech];
      if (!t) return null;
      f.research.progress = Math.max(f.research.progress, t.cost);
      const ev = divineLog(w, 3, `📜 The heavens revealed the secret of ${t.name} to the ${f.name}.`, { fac: f.id, set: f.capital });
      w.note(`fac:${f.id}:revelation`, ev);
      return `${t.name} revealed`;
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
      divineLog(w, 4, `👣 A new people, the ${pn.adjective}, appeared and settled ${st.name}.`, { set: st.id, fac: f.id });
      return `${pn.adjective} people arrive`;
    }
  }
  return null;
}

/** Follow the steepest way down from a point, marking a river until it reaches water. */
function carveRiver(w: World, x: number, y: number): number {
  const T = w.T;
  let cx = Math.floor(x), cy = Math.floor(y);
  if (!T.inb(cx, cy) || !T.land(T.idx(cx, cy))) return 0;
  const seen = new Set<number>();
  let n = 0;
  for (let step = 0; step < 400; step++) {
    const i = T.idx(cx, cy);
    if (!T.land(i)) break;
    seen.add(i);
    T.river[i] = 1;
    T.moist[i] = clamp(T.moist[i] + 0.12, 0, 1);
    n++;
    // pick the lowest unvisited neighbour; carve through small rises so the river always finds the sea
    let best = -1, bh = Infinity;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (!T.inb(nx, ny)) continue;
      const j = T.idx(nx, ny);
      if (seen.has(j)) continue;
      const h = T.height[j] - (T.river[j] ? 0.01 : 0);
      if (h < bh) { bh = h; best = j; }
    }
    if (best < 0) break;
    if (bh > T.height[i]) T.height[best] = T.height[i] - 0.001; // erode a channel
    cx = best % T.W; cy = (best / T.W) | 0;
  }
  // banks get wetter; reclassify the whole course
  for (const i of seen) { const px = i % T.W, py = (i / T.W) | 0; forDisk(w, px, py, 1, (j) => { T.moist[j] = clamp(T.moist[j] + 0.04, 0, 1); }); }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const i of seen) { const px = i % T.W, py = (i / T.W) | 0; minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py); }
  for (const i of seen) w.dirtyTiles.add(i);
  reclassify(w, (minX + maxX) / 2, (minY + maxY) / 2, Math.ceil(Math.max(maxX - minX, maxY - minY) / 2) + 2);
  return n;
}

function razeEmpty(w: World, s: Settlement) {
  w.settlements.splice(w.settlements.indexOf(s), 1);
  w.sById.delete(s.id);
  s.abandoned = w.tick;
  w.ruins.push(s);
  if (w.ruins.length > 120) w.ruins.shift();
  w.T.ruin[s.tile] = 1;
  w.dirtyTiles.add(s.tile);
  w.territoryDirty = true;
  const f = w.fById.get(s.faction);
  if (f && f.capital === s.id) f.capital = -1;
}

export function setClimate(w: World, temp: number, rain: number) {
  w.climate.tempDrift = temp * 0.01;
  w.climate.rain = rain;
}

export { DAYS_PER_YEAR };
