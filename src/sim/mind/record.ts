// ─── The Living Mind: what comes in from outside ─────────────────────────────
// Language-model output and the player's words are the only things that reach the
// minds from outside the simulation, and this is their only way in. Each is checked
// here against what the engine allows, applied between two days, and written down
// with its date. Stepping a world made from the same settings and applying the same
// records on the same days gives the same history, with no model present.

import type { World } from '../world';
import { CAP, mindOf, think, wonder } from './mind';
import { adopt, isPlayer, menu } from './intent';
import { playerSay } from './player';
import { applyOwn } from './own';
import { voiceWork } from './works';
import { TOPICS, VALUES, type Conversation, type MindRecord } from './types';

const clean = (s: unknown, max: number): string | undefined => {
  if (typeof s !== 'string') return undefined;
  const t = s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return t && t.length <= max ? t : undefined;
};

type Undated<T> = T extends unknown ? Omit<T, 't'> : never;
export type Incoming = Undated<MindRecord>;
/** `barred`: the words stood, but what they meant to do could not be done. `made`: views and questions that were new. */
export interface Applied { ok: boolean; why?: string; conv?: Conversation; barred?: string; made?: number[] }

/** Check and apply one thing from outside, today. Nothing changes if it is refused. */
export function submit(w: World, r: Incoming): Applied {
  const M = w.ext.mind;
  if (!M) return { ok: false, why: 'no minds' };
  if (w.midTick) w.finishTick(); // records fall between days
  const res = apply(w, { ...r, t: w.tick } as MindRecord);
  if (res.ok) {
    M.log.push({ ...r, t: w.tick } as MindRecord);
    if (M.log.length > CAP.log) { M.log.splice(0, 500); M.cut = (M.cut ?? 0) + 500; }
  }
  return res;
}

function apply(w: World, r: MindRecord): Applied {
  const M = w.ext.mind!;
  switch (r.k) {
    case 'words': {
      const v = M.convs.find((x) => x.id === r.conv);
      if (!v) return { ok: false, why: 'that talk is forgotten' };
      if (!Array.isArray(r.lines) || r.lines.length !== v.lines.length) return { ok: false, why: 'wrong number of lines' };
      const L = r.lines.map((x) => clean(x, 320));
      if (L.some((x) => !x)) return { ok: false, why: 'a line was empty or too long' };
      // a player's own words are theirs
      v.lines.forEach((x, i) => { if (!(v.kind === 'player' && x.who === v.a)) x.txt = L[i]!; });
      v.by = 'model';
      return { ok: true, conv: v };
    }
    case 'reflect': {
      const m = mindOf(w, r.who), c = w.cById.get(r.who), thought = clean(r.thought, 320);
      if (!m || !c || !m.awake) return { ok: false, why: 'no such mind' };
      if (!thought) return { ok: false, why: 'no thought' };
      if (r.value !== undefined && !VALUES.includes(r.value)) return { ok: false, why: 'unknown value' };
      if (r.wonder !== undefined && !TOPICS.includes(r.wonder)) return { ok: false, why: 'unknown topic' };
      // a plan must be one the engine itself would offer this person today
      const plan = r.plan === undefined ? undefined : isPlayer(w, c) ? undefined : menu(w, M, m, c).find((x) => x.k === r.plan);
      if (r.plan !== undefined && !plan) return { ok: false, why: 'that cannot be done now' };
      think(w, M, m, 'reflection', thought, undefined, 'model');
      m.refl.push({ t: w.tick, txt: thought, by: 'model', from: [] });
      if (m.refl.length > CAP.refl) m.refl.shift();
      if (r.value) m.val[r.value] = Math.min(0.98, m.val[r.value] + 0.02);
      if (r.wonder) wonder(w, M, m, r.wonder, 'it came to me while I was thinking');
      if (plan) adopt(w, M, m, c, plan);
      return { ok: true };
    }
    case 'work': {
      const txt = clean(r.txt, 1400), title = r.title === undefined ? undefined : clean(r.title, 80);
      if (!txt || (r.title !== undefined && !title)) return { ok: false, why: 'the words were empty or too long' };
      const no = voiceWork(M, r.id, txt, title);
      return no ? { ok: false, why: no } : { ok: true };
    }
    case 'doc': {
      const d = M.docs.find((x) => x.id === r.doc), txt = clean(r.txt, 1400);
      if (!d || !txt) return { ok: false, why: 'no such writing' };
      d.txt = txt; d.voice = 'model';
      return { ok: true };
    }
    case 'say': {
      const v = playerSay(w, r.say);
      return typeof v === 'string' ? { ok: false, why: v } : { ok: true, conv: v };
    }
    default: return applyOwn(w, r);
  }
}

/** Step a world forward to day `until`, putting each record back on its own day. */
export function replay(w: World, log: readonly MindRecord[], until: number): { applied: number; refused: number } {
  let i = 0, applied = 0, refused = 0;
  const due = () => { while (i < log.length && log[i].t <= w.tick) { const { t, ...r } = log[i++]; void t; if (submit(w, structuredClone(r) as Incoming).ok) applied++; else refused++; } };
  due();
  while (w.tick < until) { w.step(); due(); }
  return { applied, refused };
}
