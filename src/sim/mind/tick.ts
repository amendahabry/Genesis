// ─── The Living Mind: one day ────────────────────────────────────────────────
// Runs at the end of each day, after the world has settled. Worlds without minds
// return at once and draw nothing from any random stream, so their histories are
// exactly what they were before minds existed.

import { weighUp } from './ponder';
import type { World } from '../world';
import { awaken, fade, fill, mindOf, openPlans } from './mind';
import { live, sense, surroundings, witness } from './perceive';
import { isPlayer, keepOff, pursue } from './intent';
import { talkDay } from './converse';
import { culture, letters, reflect } from './culture';
import { liveDay } from './life';
import { tidy } from './own';
import { bondsDay } from './bonds';
import { findSecrets, pledgeDay } from './pledges';
import { aimsDay } from './ambitions';
import { gatherDay, invitesDay } from './gather';
import { awakenDay } from './awaken';
import { makeDay, worksDay } from './works';
import { circlesDay } from './circles';
import { sayingsDay } from './sayings';
import type { MindState } from './types';

const DEAD_KEPT = 24;

/** Wake minds in the largest settlement (a new world), or in the one given. */
export function awakenWorld(w: World, n: number, set?: number): MindState | undefined {
  const s = set !== undefined ? w.sById.get(set) : largest(w);
  return s ? awaken(w, s.id, n) : undefined;
}
function largest(w: World) {
  const pop = new Map<number, number>();
  for (const c of w.citizens) pop.set(c.home, (pop.get(c.home) ?? 0) + 1);
  return w.settlements.slice().sort((a, b) => (pop.get(b.id) ?? 0) - (pop.get(a.id) ?? 0) || a.id - b.id)[0];
}

export function mindTick(w: World) {
  const M = w.ext.mind;
  if (!M) return;
  if (!w.sById.has(M.set)) resettle(w, M);
  witness(w, M);
  for (const m of M.minds) {
    const c = w.cById.get(m.id);
    if (!c) { if (m.awake) { m.awake = false; for (const p of openPlans(m)) { p.st = 'dropped'; p.end = w.tick; p.out = 'Death came first'; } } continue; }
    // those who have moved away think on unseen; they wake again if they come back
    if (c.home !== M.set && c.home >= 0 && c.migration === undefined) { m.awake = false; continue; }
    if (!m.awake) continue;
    live(w, M, m, c);
    sense(w, M, m, c);
    if ((w.tick + m.id) % 7 === 0) surroundings(w, M, m, c);
    fade(w, c, m);
    if (!isPlayer(w, c)) { keepOff(w, m, c); pursue(w, M, m, c); }
    reflect(w, M, m, c);
    letters(w, M, m, c);
    if (M.life) { liveDay(w, M, m, c); bondsDay(w, M, m, c); aimsDay(w, M, m, c); if ((w.tick + m.id) % 30 === 0) findSecrets(w, M, m, c); }
  }
  if (M.life) { tidy(w, M); pledgeDay(w, M); gatherDay(w, M); sayingsDay(w, M); awakenDay(w, M); circlesDay(w, M); weighUp(w, M); makeDay(w, M); worksDay(w, M); invitesDay(w, M); }
  talkDay(w, M);
  if (w.tick % 10 === 0) culture(w, M);
  if (w.tick % 15 === 0) { fill(w, M); bury(w, M); }
}

/** The town is gone: the community is now wherever most of its people went. */
function resettle(w: World, M: MindState) {
  const at = new Map<number, number>();
  for (const m of M.minds) { const c = w.cById.get(m.id); if (c && w.sById.has(c.home)) at.set(c.home, (at.get(c.home) ?? 0) + 1); }
  const best = [...at].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? largest(w)?.id;
  if (best === undefined) return;
  M.set = best;
  for (const m of M.minds) { const c = w.cById.get(m.id); if (c?.home === best) m.awake = true; }
}

/** The minds of the dead are kept a while for the archive; the oldest are let go. */
function bury(w: World, M: MindState) {
  const dead = M.minds.filter((m) => !w.cById.has(m.id));
  if (dead.length <= DEAD_KEPT) return;
  const go = new Set(dead.slice(0, dead.length - DEAD_KEPT).map((m) => m.id));
  M.minds = M.minds.filter((m) => !go.has(m.id));
  M._by = undefined;
  // news no living person remembers goes with them; ideas are kept, being the record of what was thought
  const known = new Set<number>();
  for (const m of M.minds) for (const b of m.know) known.add(b.i);
  for (const l of M.lore) if (l.parent !== undefined && known.has(l.id)) known.add(l.parent);
  M.lore = M.lore.filter((l) => l.k === 'idea' || known.has(l.id) || w.tick - l.t < 240);
  M._lore = undefined;
}

export { mindOf };
