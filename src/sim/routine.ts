// ─── The Embodied World, Phase 8: a household's hours ────────────────────────────
// When a household is up and when it goes to bed, today: from the days its thinking members lay out (their 'wake'
// and 'sleep' slots, src/sim/mind/life.ts); for others, as layDay would lay a day for them (rising between 5:45 and
// 7:15 by how driven they are, later when ill; to bed between 21:00 and 21:50 by how curious). The 3D town lights
// a home's windows after dark only while someone in it is still up (and again before dawn once someone is), and
// its hearth smokes most at the morning and evening meals, banked low while they sleep.
//
// It only reads the world: nothing random, nothing kept.

import type { World } from './world';
import type { Citizen } from './types';

export interface Hours { rise: number; bed: number }
/** The hours of a household no one could be asked about (the middle of layDay's ranges). */
export const USUAL: Hours = { rise: 6.5, bed: 21.4 };
/** The evening meal (layDay's), and how long after waking the first is eaten. */
export const SUPPER = 18.5, BREAKFAST_AFTER = 0.4;
/** The working day as layDay lays it (an hour after rising, about 7:30, until the evening's own pursuits at 16:30). */
export const FORGE: [number, number] = [7.5, 16.5];

const away = (c: Citizen) => c.army !== undefined || c.migration !== undefined || !!c.trip;

/** One person's hours today. */
export function personHours(w: World, c: Citizen): Hours {
  const m = w.ext.mind?.minds.find((x) => x.id === c.id);
  const slots = m?.life && m.life.day.t === w.tick ? m.life.day.slots : undefined;
  const rise = slots?.find((s) => s.k === 'wake')?.h, bed = slots?.find((s) => s.k === 'sleep')?.h;
  const ill = c.disease > 0 || c.health < 0.35;
  return {
    rise: rise ?? 5.5 + (1 - c.traits.amb) * 1.5 + 0.25 + (ill ? 1.5 : 0),
    bed: bed ?? 21 + c.traits.cur * 0.8,
  };
}

/**
 * A household's hours: the first of its grown members up, the last to bed (children go up and down with them).
 * None when no one of it sleeps at home tonight (away with an army, settlers or a caravan).
 */
export function householdHours(w: World, ids: number[]): Hours | undefined {
  const here = ids.map((id) => w.cById.get(id)).filter((c): c is Citizen => !!c && !away(c));
  if (!here.length) return undefined;
  const grown = here.filter((c) => c.prof !== 'child');
  const hs = (grown.length ? grown : here).map((c) => personHours(w, c));
  return { rise: Math.min(...hs.map((h) => h.rise)), bed: Math.max(...hs.map((h) => h.bed)) };
}

/** Whether someone of a household with these hours is up at `hour`. */
export function upAt(h: Hours, hour: number) { return (hour >= h.rise && hour < h.bed) || (h.bed > 24 && hour < h.bed - 24); }

/**
 * The hours as one number for the shaders' window and smoke attributes: 0 is a home dark all night, otherwise
 * 1 + rise (quarter hours) × 128 + (bed − 12) (quarter hours). Decoded by `HOURS_GLSL`.
 */
export function hoursCode(h: Hours | undefined): number {
  if (!h) return 0;
  const r = Math.max(0, Math.min(47, Math.round(h.rise * 4))), b = Math.max(0, Math.min(127, Math.round((h.bed - 12) * 4)));
  return 1 + r * 128 + b;
}
export function decodeHours(code: number): Hours | undefined {
  if (code < 0.5) return undefined;
  const v = Math.round(code) - 1;
  return { rise: Math.floor(v / 128) / 4, bed: (v % 128) / 4 + 12 };
}

/**
 * GLSL: `float upNow(float code, float hour)`, 1 while someone of the household is up (eased over a quarter hour),
 * and `float mealNow(float code, float hour)`, near 1 about the morning and evening meals, when the hearth is fed.
 */
export const HOURS_GLSL = `
float hoursRise(float code) { return floor((floor(code + 0.5) - 1.0) / 128.0) / 4.0; }
float hoursBed(float code) { return mod(floor(code + 0.5) - 1.0, 128.0) / 4.0 + 12.0; }
float upNow(float code, float hour) {
  if (code < 0.5) return 0.0;
  float r = hoursRise(code), b = hoursBed(code);
  float up = smoothstep(r - 0.25, r, hour) * (1.0 - smoothstep(b - 0.25, b, hour));
  if (b > 24.0) up = max(up, 1.0 - smoothstep(b - 24.25, b - 24.0, hour));
  return up;
}
float mealNow(float code, float hour) {
  if (code < 0.5) return 0.0;
  float r = hoursRise(code) + ${BREAKFAST_AFTER.toFixed(2)}, e = ${SUPPER.toFixed(2)};
  return exp(-pow((hour - r - 0.2) / 0.6, 2.0)) + exp(-pow((hour - e + 0.3) / 0.8, 2.0));
}`;
