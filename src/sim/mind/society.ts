// ─── The Human Condition: the society as a whole, for the one watching ───────
// Read-only. What happened in people's lives over a span of days, each item taken from
// a record (a tie's log, a promise, an aim, a death mourned, a change in someone), so a
// report never says anything the simulation did not record. And the web of ties.

import type { World } from '../world';
import { AIM_TEXT } from './ambitions';
import { nameOf } from './mind';
import { PROPOSAL_TEXT } from './gather';
import type { MindState, Social } from './types';

/** Their aims are in their own words ("my household"); told of them, they are theirs. */
export const theirs = (s: string) => s.replace(/\bmy\b/g, 'their').replace(/\bme\b/g, 'them').replace(/\bI\b/g, 'they');

export interface Story { t: number; who: number[]; k: string; txt: string; weight: number; ev: string; conv?: number }

const PAIR: Record<string, [number, (a: string, b: string, why: string) => string]> = {
  quarrel: [3, (a, b, why) => `${a} and ${b} quarrelled over ${why.replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase())}.`],
  reconciled: [3, (a, b) => `${a} and ${b} made up.`],
  apology: [2, (a, b) => `${b} said sorry to ${a}.`],
  'broke-word': [4, (a, b, why) => `${a} feels betrayed: ${why}.`],
  'let-down': [1.5, (a, b, why) => `${b} let ${a} down, through no fault of their own: ${why}.`],
  'kept-word': [1.5, (a, b) => `${b} kept their word to ${a}.`],
  'spilled-secret': [4, (a, b, why) => `${a} found out that ${why.replace(/^\S+ /, `${b} `)}.`],
  confided: [2, (a, b) => `${b} confided in ${a}.`],
  'caught-out': [2.5, (a, b, why) => `${a} knew better than what ${b} told them: ${why.replace(/, which I know is not so$/, '')}.`],
  given: [2, (a, b, why) => `${why.replace(/^\S+ gave me/, `${b} gave ${a}`).replace(/\bI\b/g, 'they')}.`],
  wed: [5, (a, b) => `${a} married ${b}.`],
  envied: [2, (a, _b, why) => `${a} is jealous: ${why}.`],
  colder: [1, (a, b, why) => `${a} thinks less of ${b}: ${why}.`],
};
const sentence = (s: string) => s.replace(/\.\.$/, '.').replace(/^\w/, (x) => x.toUpperCase());

/** What happened between and within people from day `from` to day `to`, most telling first. */
export function stories(w: World, M: MindState, from: number, to = w.tick): Story[] {
  const out: Story[] = [], seen = new Set<string>();
  const n = (id: number) => nameOf(w, id);
  for (const m of M.minds) {
    for (const [k, S] of Object.entries(m.soc) as [string, Social][]) {
      const o = +k;
      for (const x of S.log ?? []) {
        if (x.t < from || x.t > to || !PAIR[x.k] || x.why === 'we have long been married') continue;
        const key = ['wed', 'quarrel', 'reconciled'].includes(x.k) ? `${x.k}:${Math.min(m.id, o)}:${Math.max(m.id, o)}:${x.t}` : `${x.k}:${m.id}:${o}:${x.t}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const [wt, f] = PAIR[x.k];
        out.push({ t: x.t, who: [m.id, o], k: x.k, txt: sentence(f(n(m.id), n(o), x.why)), weight: wt, ev: `tie ${n(m.id)} → ${n(o)}`, conv: x.conv });
      }
      if (S.stT !== undefined && S.stT >= from && S.stT <= to && S.st && ['close', 'rival', 'estranged', 'courting'].includes(S.st)) {
        const T: Record<string, string> = { close: `${n(o)} has become ${n(m.id)}’s close friend.`, rival: `${n(m.id)} now sees ${n(o)} as a rival.`, estranged: `${n(m.id)} and ${n(o)} are no longer speaking.`, courting: `${n(m.id)} is courting ${n(o)}.` };
        out.push({ t: S.stT, who: [m.id, o], k: S.st, txt: T[S.st], weight: S.st === 'courting' ? 3 : 2.5, ev: `tie ${n(m.id)} → ${n(o)}` });
      }
    }
    for (const a of m.aims ?? []) if (a.end !== undefined && a.end >= from && a.end <= to) out.push({ t: a.end, who: [m.id], k: `aim ${a.st}`, txt: a.st === 'done' ? `${n(m.id)} did what they set out to do: ${theirs(AIM_TEXT[a.k]).replace(/^to /, '')}.` : `${n(m.id)} gave up hoping ${theirs(AIM_TEXT[a.k])}: “${a.out}”.`, weight: a.st === 'done' ? 3.5 : 3, ev: `aim of ${n(m.id)}` });
    if (m.mourn && m.mourn.t >= from && m.mourn.t <= to) out.push({ t: m.mourn.t, who: [m.id, m.mourn.who], k: 'grief', txt: `${n(m.id)} is grieving for ${n(m.mourn.who)}.`, weight: 4, ev: `grief of ${n(m.id)}` });
    for (const s of m.psy?.log ?? []) if (s.t >= from && s.t <= to && !seen.has(`psy:${m.id}:${s.t}`)) { seen.add(`psy:${m.id}:${s.t}`); out.push({ t: s.t, who: [m.id], k: 'changed', txt: `${n(m.id)} has changed, since “${s.why}”.`, weight: 2.5, ev: `psyche of ${n(m.id)}` }); }
  }
  for (const p of M.pledges ?? []) {
    if (p.t >= from && p.t <= to && p.k !== 'repay' && p.st !== 'kept') out.push({ t: p.t, who: [p.by, p.to], k: 'promise', txt: `${n(p.by)} promised to ${p.txt}.`, weight: 1.5, ev: `promise #${p.id}`, conv: p.conv });
    if (p.k === 'lend' && p.t >= from && p.t <= to) out.push({ t: p.t, who: [p.by, p.to], k: 'loan', txt: `${n(p.by)} lent ${n(p.to)} ${p.what === 'food' ? 'food' : 'coins'}.`, weight: 2, ev: `promise #${p.id}`, conv: p.conv });
  }
  for (const y of M.sayings ?? []) if (y.t >= from && y.t <= to) out.push({ t: y.t, who: [y.by], k: 'saying', txt: `${n(y.by)} has a saying of their own now: “${y.txt}”`, weight: 2.5, ev: `saying #${y.id}` });
  for (const g of M.gatherings ?? []) {
    if (g.t < from || g.t > to) continue;
    if (g.k === 'assembly' && g.decided) {
      const against = (g.votes ?? []).filter((v) => v.for !== g.decided).map((v) => n(v.by));
      out.push({ t: g.t, who: g.who, k: 'assembly', txt: `The town met over ${g.about} and decided that ${PROPOSAL_TEXT[g.decided]}.${against.length ? ` ${against.join(', ')} ${against.length === 1 ? 'was' : 'were'} against it.` : ''}${g.held?.length ? ` ${g.held.map(n).join(', ')} kept their food back.` : ''}`, weight: 4.5, ev: `meeting #${g.id}` });
    }
    if (g.k === 'funeral') out.push({ t: g.t, who: g.who, k: 'funeral', txt: `${g.who.map(n).join(', ')} mourned ${g.about} together.`, weight: 3.5, ev: `funeral #${g.id}` });
  }
  for (const v of M.convs) if (v.t >= from && v.t <= to) for (const l of v.lines) if ((l.cl ?? []).some((x) => x[1] === 'lie')) out.push({ t: v.t, who: [l.who], k: 'lie', txt: `${n(l.who)} lied: “${l.txt}”`, weight: 3, ev: `talk #${v.id}`, conv: v.id });
  // the same thing felt both ways is one story
  const JOINT: Record<string, (a: string, b: string, why: string) => string> = { colder: (a, b, why) => (/^we fell out /.test(why) ? `${a} and ${b} fell out ${why.replace(/^we fell out /, '')}.` : `${a} and ${b} have cooled towards each other: ${why}.`), close: (a, b) => `${a} and ${b} have become close friends.`, 'kept-word': (a, b) => `${a} and ${b} kept their word to each other.` };
  const keep: Story[] = [];
  for (const x of out) {
    const twin = JOINT[x.k] && keep.find((y) => y.k === x.k && y.who[0] === x.who[1] && y.who[1] === x.who[0] && Math.abs(y.t - x.t) <= 3);
    if (twin) { const why = (x.txt.split(': ')[1] ?? '').replace(/\.$/, ''); twin.txt = sentence(JOINT[x.k](n(x.who[0]), n(x.who[1]), why)); twin.weight += 0.5; continue; }
    keep.push(x);
  }
  return keep.sort((a, b) => b.weight - a.weight || b.t - a.t);
}

/** The web of ties among those who think: one edge for each direction that has become something. */
export function network(w: World, M: MindState): { nodes: number[]; edges: { a: number; b: number; st?: string; aff: number; trust: number; rift: boolean; last?: string }[] } {
  const nodes = M.minds.filter((m) => m.awake && w.cById.has(m.id)).map((m) => m.id), on = new Set(nodes), edges = [];
  for (const m of M.minds) {
    if (!on.has(m.id)) continue;
    for (const [k, S] of Object.entries(m.soc)) {
      const o = +k;
      if (!on.has(o) || S.aff === undefined) continue;
      if (!S.st && !S.rift && Math.abs(S.aff) < 0.35 && (S.resent ?? 0) < 0.3) continue;
      const L = S.log?.[S.log.length - 1];
      edges.push({ a: m.id, b: o, st: S.st, aff: S.aff, trust: S.trust, rift: !!S.rift, last: L ? `${L.k}: ${L.why}` : undefined });
    }
  }
  return { nodes, edges };
}

/** One person's life since minds woke, told in order from what was recorded about them, and only that. */
export function lifeStory(w: World, M: MindState, id: number): string[] {
  const m = M.minds.find((x) => x.id === id), c = w.cById.get(id) ?? w.archive.get(id);
  if (!m || !c) return [];
  const out: { t: number; s: string }[] = [], n = (x: number) => nameOf(w, x);
  const P = m.psy;
  const head = `${n(id)}${P ? `, ${P.identity}` : ''}.`;
  for (const s of stories(w, M, 0, w.tick)) if (s.who.includes(id) && s.k !== 'promise' && s.k !== 'assembly') out.push({ t: s.t, s: s.txt });
  for (const a of m.aims ?? []) out.push({ t: a.t, s: `${n(id)} set out ${theirs(AIM_TEXT[a.k])} (“${a.why}”).` });
  for (const g of M.gatherings ?? []) if (g.k === 'assembly' && g.who.includes(id)) { const v = g.votes?.find((x) => x.by === id); if (v) out.push({ t: g.t, s: `At the meeting over ${g.about}, ${n(id)} spoke for ${v.for === 'share' ? 'sharing' : v.for === 'pray' ? 'prayer' : 'waiting'}${v.for === g.decided ? ', and carried the day' : ', and lost'}${g.held?.includes(id) ? ', and then kept their food back' : g.gave?.includes(id) ? ', and gave their share' : ''}.` }); }
  for (const p of M.pledges ?? []) if (p.by === id && p.k !== 'lend' && p.st !== 'open' && p.st !== 'released') out.push({ t: p.end ?? p.t, s: `${n(id)} ${p.st === 'kept' ? 'kept their word' : p.st === 'failed' ? 'could not keep their word' : 'broke their word'} to ${n(p.to)} (${p.txt.replace(/^\w+ /, (x) => x)}).` });
  if (!w.cById.has(id)) out.push({ t: w.archive.get(id)?.died ?? w.tick, s: `${n(id)} died.` });
  const seen = new Set<string>();
  return [head, ...out.sort((a, b) => a.t - b.t).filter((x) => !seen.has(x.s) && !!seen.add(x.s)).map((x) => `day ${x.t}: ${x.s}`)];
}
