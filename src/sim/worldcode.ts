// ─── World codes & presets ────────────────────────────────────────────────
// A world code carries everything needed to regenerate a world exactly: share
// it and someone else gets the same land, peoples and, until either of you
// intervenes, the same history. Format (all fields required, '.'-separated):
//   G1.<name>.<seed base36>.<W>x<H>.<tribes>.<sea×100>.<fert×100>.<dis×100>.<plague×100>.<aggr×100>.<climate×100>.<era>.<pop×100>
// A world whose people think carries one more field: how many minds wake in its first town,
// and a 1 after it if they live day by day (routines, and views and trials of their own).

import type { WorldSettings } from './types';

const num = (v: number) => String(Math.round(v * 100));

export function encodeWorldCode(s: WorldSettings): string {
  const name = encodeURIComponent(s.name).replace(/\./g, '%2E');
  return ['G1', name, (s.seed >>> 0).toString(36), `${s.width}x${s.height}`, s.tribes, num(s.seaLevel), num(s.fertility), num(s.disasterRate), num(s.plagueRate),
    num(s.aggression ?? 1), num(s.climate ?? 0), s.startEra ?? 0, num(s.startPop ?? 1), ...(s.minds ? [s.minds] : []), ...(s.minds && s.lives ? [1] : [])].join('.');
}

const inRange = (v: number, lo: number, hi: number) => Number.isFinite(v) && v >= lo && v <= hi;

/** Parse a world code; returns null (never throws) if it is not a valid code. */
export function decodeWorldCode(code: string): WorldSettings | null {
  const p = code.trim().split('.');
  if (p.length < 13 || p.length > 15 || p[0] !== 'G1') return null;
  let name: string;
  try { name = decodeURIComponent(p[1]).slice(0, 24); } catch { return null; }
  const seed = parseInt(p[2], 36);
  const [W, H] = p[3].split('x').map(Number);
  const n = (i: number) => Number(p[i]) / 100;
  const s: WorldSettings = {
    name: name || 'Genesis', seed: seed >>> 0, width: W, height: H, tribes: Number(p[4]), seaLevel: n(5), fertility: n(6), disasterRate: n(7), plagueRate: n(8),
    aggression: n(9), climate: n(10), startEra: Number(p[11]), startPop: n(12),
  };
  const ok = Number.isFinite(seed) && inRange(W, 64, 400) && inRange(H, 48, 300) && Number.isInteger(s.tribes) && inRange(s.tribes, 1, 30)
    && inRange(s.seaLevel, -0.3, 0.3) && inRange(s.fertility, 0.3, 2) && inRange(s.disasterRate, 0, 5) && inRange(s.plagueRate, 0, 5)
    && inRange(s.aggression!, 0, 3) && inRange(s.climate!, -1, 1) && Number.isInteger(s.startEra) && inRange(s.startEra!, 0, 2) && inRange(s.startPop!, 0.3, 3);
  if (!ok) return null;
  if (p.length === 15) { if (p[14] !== '1') return null; s.lives = true; }
  if (p.length >= 14) { const m = Number(p[13]); if (!Number.isInteger(m) || !inRange(m, 2, 30)) return null; s.minds = m; }
  // classic values are stored as absent, so a code reproduces exactly the world that made it
  if (s.aggression === 1) delete s.aggression;
  if (s.climate === 0) delete s.climate;
  if (s.startEra === 0) delete s.startEra;
  if (s.startPop === 1) delete s.startPop;
  return s;
}

/** `lived`: days the world lives before it is first seen (behind the loading screen; the world code still makes it
 *  exactly, the days being the same days any world lives). */
export interface Preset { id: string; name: string; icon: string; desc: string; s: Partial<WorldSettings>; lived?: number }

/** Starting scenarios. Each only sets conditions; what happens next still emerges. */
export const PRESETS: Preset[] = [
  { id: 'classic', name: 'Classic', icon: '✦', desc: 'Balanced lands, seven peoples, ordinary fortune.', s: { tribes: 7, seaLevel: 0, fertility: 1, disasterRate: 1, plagueRate: 1, aggression: 1, climate: 0, startEra: 0, startPop: 1 } },
  { id: 'mind', name: 'The Living Mind', icon: '💭', desc: 'One town whose people wonder, talk, remember and change each other’s minds. Gentle lands, so you can listen.', s: { tribes: 5, fertility: 1.25, disasterRate: 0.5, aggression: 0.5, startPop: 1.6, minds: 24 } },
  { id: 'lives', name: 'Independent Minds', icon: '🌱', desc: 'A small town lived day by day. With a local language model, its people ask questions no one wrote for them, argue, and act on what they come to think.', s: { tribes: 5, fertility: 1.25, disasterRate: 0.5, aggression: 0.5, startPop: 1.6, minds: 16, lives: true } },
  // The Embodied World, Phase 10: the reference settlement. One town of about 26 thinking people, lived day by day,
  // met after their first year together, when what draws each of them, their friendships and their circles have
  // had time to form. Nothing about it is staged: it is the first town of an ordinary world of five peoples.
  { id: 'town', name: 'A Town Alive', icon: '🏘️', desc: 'One town of some 26 thinking people, met after their first year together: walk its streets, hear them talk, follow a life. Richest with a local language model.', s: { tribes: 5, fertility: 1.25, disasterRate: 0.5, aggression: 0.5, startPop: 2, minds: 26, lives: true }, lived: 360 },
  { id: 'garden', name: 'Peaceful Garden', icon: '🕊️', desc: 'Rich soil, gentle skies, rulers slow to anger.', s: { tribes: 6, fertility: 1.25, disasterRate: 0.5, plagueRate: 0.5, aggression: 0.25, climate: 0.15 } },
  { id: 'strife', name: 'Age of Strife', icon: '⚔️', desc: 'Many crowded peoples, thin soil, warlike rulers.', s: { tribes: 12, fertility: 0.9, aggression: 1.8, startPop: 1.2 } },
  { id: 'archipelago', name: 'Archipelago', icon: '🏝️', desc: 'Scattered islands; seafaring and isolation.', s: { tribes: 8, seaLevel: 0.12 } },
  { id: 'pangaea', name: 'Supercontinent', icon: '🌍', desc: 'One great landmass where every border touches.', s: { tribes: 10, seaLevel: -0.12, width: 240, height: 150 } },
  { id: 'ice', name: 'Ice Age', icon: '❄️', desc: 'A cold world; only the south is kind.', s: { climate: -0.8, fertility: 0.9, plagueRate: 0.7 } },
  { id: 'cradle', name: 'Cradle of Empires', icon: '🏛️', desc: 'Large peoples who begin in the Iron Age.', s: { tribes: 6, startEra: 2, startPop: 1.6, aggression: 1.2 } },
  { id: 'harsh', name: 'Harsh World', icon: '🌋', desc: 'Poor soil, frequent disasters and plagues.', s: { fertility: 0.7, disasterRate: 2.5, plagueRate: 2 } },
];
