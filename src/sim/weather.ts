// ─── The Embodied World, Phase 8: one weather ────────────────────────────────────
// The weather where one stands, as the simulation has it. In and around a town it is that town's day (weatherOf,
// src/sim/mind/awaken.ts): the very weather its people live by. On a day it rains they stay indoors (presence.ts),
// they say "it is raining" when asked, and the 3D town shows rain, wet ground, a wind in the trees and the sound of
// it. Away from towns, where no one lives a day, it is the climate's rain field (World.rainAt), as before.
//
// Before this, the 3D town drew its rain from the rain field alone. That field changes over months, so a wet
// region showed rain for weeks on end while its people, on their dry days, sat out on their doorsteps and said the
// sky was clear.
//
// It only reads the world: no random numbers, nothing kept, so saves, replays and the simulation's course are as
// they were.

import type { World } from './world';
import type { Settlement } from './types';
import { weatherOf } from './mind/awaken';

export interface Weather {
  /** Rain or snow falling, 0..1 (1: as hard as it falls). */
  fall: number;
  /** How much of a storm it is, 0..1 (thunder and lightning when over 0.2 and not snow). */
  storm: number;
  /** Whether what falls is snow. */
  snow: boolean;
  /** The wind, 0..1: still air about 0.1, a breeze 0.5, a strong wind 1. */
  wind: number;
  /** How much of the sky is cloud, 0..1. */
  cloud: number;
  /** The town whose day this is (none: the rain field's weather, away from towns). */
  town?: number;
  /** In the people's words, when it is a town's day. */
  words?: string;
}

/** Within this many tiles of a town (a tile is 36 m) its day is the weather; by FAR it is the rain field's. */
export const NEAR = 3, FAR = 6;

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The rain field's weather: `rain` about 1 is ordinary, above 1.3 a storm (as the renderer has always read it). */
export function fieldWeather(rain: number, cold: boolean): Weather {
  const storm = smooth(1.3, 1.55, rain);
  return { fall: smooth(1.08, 1.4, rain), storm, snow: cold, wind: 0.25 + 0.75 * smooth(0.9, 1.6, rain), cloud: smooth(0.95, 1.25, rain) };
}

/** A town's weather today, from its people's day (weatherOf). */
export function townWeather(w: World, s: Settlement, day = w.tick): Weather {
  const W = weatherOf(w, s, day), wet = w.rainAt(s.x, s.y);
  const hard = /hard/.test(W.sky), snow = /snow/.test(W.sky);
  const fall = W.fall ? (hard ? 1 : 0.55 + 0.25 * smooth(1, 1.4, wet)) : 0;
  const storm = hard ? 1 : 0;
  // the wind as they say it is (a downpour with thunder in still air is still air: the trees do not toss)
  const wind = /still/.test(W.wind) ? 0.1 : /breeze/.test(W.wind) ? 0.5 : 1;
  const cloud = W.fall ? 1 : /grey/.test(W.sky) ? 0.85 : /come and go/.test(W.sky) ? 0.45 : 0.1;
  return { fall, storm, snow, wind, cloud, town: s.id, words: `${W.sky}, and ${W.wind}` };
}

/**
 * The weather at a point (tiles): the nearest lived-in town's day within NEAR tiles of it, the rain field's weather
 * from FAR tiles out, and between the two a mix.
 */
export function weatherHere(w: World, x: number, y: number, cold: boolean): Weather {
  const field = fieldWeather(w.rainAt(x, y), cold);
  const s = w.nearestSettlement(x, y, (s) => (s._pop ?? 0) > 0);
  if (!s) return field;
  const k = 1 - smooth(NEAR, FAR, Math.hypot(s.x - x, s.y - y));
  if (k <= 0) return field;
  const t = townWeather(w, s);
  if (k >= 1) return t;
  const mix = (a: number, b: number) => a + (b - a) * k;
  return { fall: mix(field.fall, t.fall), storm: mix(field.storm, t.storm), snow: k > 0.5 ? t.snow : field.snow, wind: mix(field.wind, t.wind), cloud: mix(field.cloud, t.cloud), town: k > 0.5 ? t.town : undefined, words: k > 0.5 ? t.words : undefined };
}
