// ─── The Human Condition: sayings ────────────────────────────────────────────
// Culture begins small: a person whom experience has changed may put it into words, a
// saying of their own ("Lend to a friend and you may lose both"). Sayings pass from one
// person to another when they spend an evening or a meal together, last as long as
// someone remembers them (outliving their maker), and are forgotten when no one does.
// Each who knows one takes it their own way: someone whose life has taught them the
// opposite keeps it as a thing people say, and says it with scorn.

import type { World } from '../world';
import type { Citizen } from '../types';
import { dice, mindOf, nameOf, think } from './mind';
import type { Experience } from './psyche';
import type { Mind, MindState } from './types';

export interface Saying { id: number; by: number; t: number; txt: string; from: Experience; why: string; knows: [who: number, t: number, how: 'made' | 'heard' | 'scorn', from?: number][]; lost?: number }

/** Sayings for what experience teaches: plain words, from a world of fields, wells and hearths. */
const COIN: Partial<Record<Experience, string[]>> = {
  betrayed: ['A promise is wind until it is kept.', 'Lend to a friend and you may lose both.', 'Count your sacks after a guest has gone.'],
  lied: ['Believe what you see at the well, not what you hear there.', 'A smooth tongue and an empty hand go together.'],
  supported: ['A neighbour near is worth more than kin far off.', 'Two backs carry what one cannot.'],
  lost: ['Speak your peace before the frost; no one knows whose turn it is.', 'Graves teach what elders could not.'],
  failed: ['The field does not care how hard you wished.', 'A long road walked badly is still walked.'],
  succeeded: ['Sow every day and you will reap one day.', 'The stubborn ox ploughs the field.'],
  forgave: ['A grudge is a stone you carry for someone else.', 'Anger eats its own bread first.'],
  quarrelled: ['Hot words, cold hearth.', 'Every quarrel has two mouths.'],
  loved: ['A shared bowl is never empty.', 'Love keeps the fire when wood runs out.'],
  rejected: ['Do not knock where the door is barred.', 'Hope is a thin blanket in winter.'],
  hungry: ['A full belly does not believe the empty one.', 'The rich man’s grain rots while the poor man counts.'],
  scorned: ['Low words stay with you longer than high ones.'],
  praised: ['A good name is worth a full store.'],
  helped: ['What you give returns by another road.'],
};
/** What would make someone hold a saying the other way round. */
const AGAINST: Partial<Record<Experience, (m: Mind) => boolean>> = {
  betrayed: (m) => (m.psy?.p.trustful ?? 0.5) > 0.75, lied: (m) => (m.psy?.p.trustful ?? 0.5) > 0.75, supported: (m) => (m.psy?.p.trustful ?? 0.5) < 0.25,
  succeeded: (m) => (m.psy?.p.optimism ?? 0.5) < 0.25, failed: (m) => (m.psy?.p.optimism ?? 0.5) > 0.75, forgave: (m) => (m.psy?.p.patience ?? 0.5) < 0.25,
  hungry: (m) => (m.psy?.p.empathy ?? 0.5) < 0.25,
};

/** After experience has changed someone: perhaps they put it into words. */
export function coin(w: World, M: MindState, m: Mind, c: Citizen, k: Experience, why: string) {
  const L = COIN[k];
  if (!L || !M.life || !dice(M, (r) => r.chance(0.15 + c.traits.int * 0.2 + c.traits.cha * 0.15))) return;
  const S = (M.sayings ??= []);
  const txt = L.find((x) => !S.some((y) => y.txt === x && !y.lost));
  if (!txt) return;
  S.push({ id: M.next++, by: c.id, t: w.tick, txt, from: k, why, knows: [[c.id, w.tick, 'made']] });
  if (S.length > 120) S.splice(0, S.length - 120);
  think(w, M, m, 'idea', `${txt} I have learned that much, since ${why}.`);
}

/** Who knows what, as of now: sayings pass on shared evenings; those no living person remembers are lost. */
export function sayingsDay(w: World, M: MindState) {
  for (const s of M.sayings ?? []) {
    if (s.lost !== undefined) continue;
    s.knows = s.knows.filter(([id]) => w.cById.has(id));
    if (!s.knows.length) { s.lost = w.tick; continue; }
  }
  // an evening together: one may say one of theirs, and the other keeps it, their own way
  for (const m of M.minds) {
    if (!m.awake || !w.cById.has(m.id)) continue;
    for (const sl of m.life?.day.slots ?? []) {
      if ((sl.k !== 'visit' && sl.k !== 'family') || sl.who === undefined || sl.who <= 0) continue;
      const mine = (M.sayings ?? []).filter((s) => s.lost === undefined && s.knows.some(([id, , how]) => id === m.id && how !== 'scorn') && !s.knows.some(([id]) => id === sl.who));
      if (!mine.length || !dice(M, (r) => r.chance(0.08))) continue;
      const s = mine[dice(M, (r) => r.int(0, mine.length - 1))], om = mindOf(w, sl.who);
      const scorn = !!om && !!AGAINST[s.from]?.(om);
      s.knows.push([sl.who, w.tick, scorn ? 'scorn' : 'heard', m.id]);
      if (om?.awake) think(w, M, om, 'thought', scorn ? `${nameOf(w, m.id)} says, “${s.txt}” That is not how I have found it.` : `${nameOf(w, m.id)} says, “${s.txt}” There is something in that.`);
    }
  }
}

/** A saying a person knows and holds, for a prompt; their own way of putting things. */
export function sayingOf(M: MindState, who: number): string | undefined {
  const s = (M.sayings ?? []).filter((x) => x.lost === undefined && x.knows.some(([id, , how]) => id === who && how !== 'scorn')).sort((a, b) => b.t - a.t)[0];
  return s?.txt;
}
