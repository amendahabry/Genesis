// ─── The Human Condition: what people are to each other ──────────────────────
// A tie runs one way: what one person feels for another, who may feel quite otherwise.
// It has many sides (trust, affection, respect, attraction, loyalty, fear, resentment,
// jealousy, dependence, familiarity) and a short history of what made it so. It changes
// only through what happens between them: talk, agreement and quarrel, help, gifts,
// promises kept and broken, lies found out, time spent together, death. What someone is
// to another (friend, rival, sweetheart, estranged) follows from how they feel.
// The simulation's own opinion of one person for another (citizen.rel) follows
// affection, so the rest of the world sees the same people liking each other.

import { clamp } from '../../core/util';
import type { World } from '../world';
import type { Citizen } from '../types';
import { adjustRel, compatibility } from '../citizens';
import { kinOf } from '../mortal';
import { dice, feel, fullName, mindOf, nameOf, remember, social, think } from './mind';
import { experience, psyche, psyOf, type Experience } from './psyche';
import { funeral, wedding as weddingFeast } from './gather';
import type { Conversation, Mind, MindState, Social } from './types';

export const BOND_KINDS = ['friend', 'close', 'rival', 'estranged', 'drawn', 'courting', 'spurned'] as const;
export type BondKind = (typeof BOND_KINDS)[number];
type Dim = 'trust' | 'aff' | 'resp' | 'attr' | 'loyal' | 'fear' | 'resent' | 'jeal' | 'dep';

/** What happens between two people, from the side of the one it happens to. */
export const EVENTS = {
  talked: { aff: 0.01 },
  warmer: { aff: 0.08, trust: 0.02 },
  colder: { aff: -0.08, resent: 0.05 },
  agreed: { aff: 0.02, resp: 0.02 }, // they took my side
  disagreed: { resent: 0.03, resp: 0.01 }, // they spoke against me
  'caught-out': { trust: -0.08, resp: -0.05 }, // told me what I know is false
  given: { aff: 0.1, trust: 0.05, loyal: 0.06, dep: 0.05 },
  gave: { aff: 0.04 },
  'kept-word': { trust: 0.08, resp: 0.04, aff: 0.03 },
  'broke-word': { trust: -0.12, resent: 0.1, aff: -0.05 },
  'let-down': { trust: -0.04, aff: -0.01 }, // could not keep their word: not their fault
  'spilled-secret': { trust: -0.2, resent: 0.15, aff: -0.08, loyal: -0.1 },
  confided: { trust: 0.05, aff: 0.05, loyal: 0.03 },
  quarrel: { resent: 0.15, aff: -0.06 },
  apology: { resent: -0.08, aff: 0.03 },
  reconciled: { resent: -0.2, aff: 0.08, trust: 0.03 },
  together: { aff: 0.006 }, // an evening spent in each other's company
  drawn: { attr: 0.05 },
  wed: { aff: 0.2, loyal: 0.2, trust: 0.1, dep: 0.1 },
  envied: { jeal: 0.12, resent: 0.06 },
  threatened: { fear: 0.15, resent: 0.05 },
  helped: { dep: 0.05, aff: 0.05, trust: 0.03 },
} satisfies Record<string, Partial<Record<Dim, number>>>;
export type BondEvent = keyof typeof EVENTS;

const MINE: Partial<Record<BondEvent, Experience>> = { 'caught-out': 'lied', given: 'supported', gave: 'helped', 'broke-word': 'betrayed', 'spilled-secret': 'betrayed', 'kept-word': 'supported', quarrel: 'quarrelled', wed: 'loved', helped: 'supported' };

const isAdult = (w: World, c: Citizen) => w.ageOf(c) >= 16;
/** How long two people have known each other, and how much they have had to do with each other, as 0..1. */
export const familiarity = (w: World, S: Social) => clamp(Math.min(1, S.n / 12) * 0.6 + Math.min(1, (w.tick - (S.met ?? w.tick)) / 360) * 0.4, 0, 1);

/** The tie from one person to another, with the sides it starts with. */
export function tie(w: World, m: Mind, c: Citizen, o: number): Social {
  const S = social(w, m, o);
  if (S.aff === undefined) {
    const oc = w.cById.get(o), kin = oc ? kinOf(c, oc) : '', r = (c.rel.get(o) ?? 0) / 100;
    S.aff = clamp(r * 0.8 + (kin ? 0.35 : 0), -1, 1); S.resp = clamp(0.3 + (oc ? Math.min(0.3, oc.renown / 200) : 0) + (kin === 'parent' ? 0.2 : 0), 0, 1);
    S.attr = 0; S.loyal = kin ? 0.5 : 0.1; S.fear = 0; S.resent = clamp(-r * 0.5, 0, 1); S.jeal = 0; S.dep = kin === 'parent' && w.ageOf(c) < 16 ? 0.6 : kin === 'spouse' ? 0.4 : 0;
    S.met = Math.min(w.tick, oc ? Math.max(oc.born, c.born) + (kin ? 0 : 360) : w.tick);
    if (kin === 'spouse') S.log = [{ t: S.met, k: 'wed', why: 'we have long been married' }];
  }
  return S;
}

/**
 * Something happened between them. `m` is whom it happened to; `o` the other. How hard it lands
 * depends on who they are: the sensitive are hurt more, the patient resent less, the loyal stay loyal.
 */
export function bond(w: World, M: MindState, m: Mind, c: Citizen, o: number, k: BondEvent, why: string, conv?: number): Social | undefined {
  if (!M.life || o <= 0 || o === c.id) return undefined;
  const S = tie(w, m, c, o), P = psyche(w, M, m, c).p;
  for (const [d, x] of Object.entries(EVENTS[k]) as [Dim, number][]) {
    let v = x;
    if (d === 'resent' && v > 0) v *= (0.5 + P.sensitive) * (1.3 - P.patience);
    if (d === 'trust' && v < 0) v *= 0.7 + (1 - P.trustful) * 0.6;
    if (d === 'aff' && v < 0) v *= 0.6 + P.sensitive * 0.8;
    if (d === 'jeal') v *= 0.4 + P.envy;
    if (d === 'loyal' && v < 0) v *= 1.4 - P.loyalty;
    const lo = d === 'aff' ? -1 : 0;
    S[d] = clamp((S[d] ?? 0) + v, lo, d === 'trust' ? 0.98 : 1);
  }
  if (k === 'quarrel') S.rift = { t: w.tick, about: why, conv };
  if (k === 'reconciled') delete S.rift; // deleted, not set undefined: a save keeps no empty keys, and key order must match a loaded world's
  const da = (EVENTS[k] as Partial<Record<Dim, number>>).aff ?? 0;
  if (da) adjustRel(c, o, Math.round(da * 40));
  if (k !== 'together' && k !== 'talked') { (S.log ??= []).push({ t: w.tick, k, why, conv }); if (S.log.length > 12) S.log.shift(); }
  const e = MINE[k];
  if (e) experience(w, M, m, c, e, k === 'quarrel' ? `I quarrelled with ${nameOf(w, o)} over ${why}` : why);
  label(w, M, m, c, o, S);
  return S;
}

/** What they are to each other now, from how one feels about the other. A change is news. */
function label(w: World, M: MindState, m: Mind, c: Citizen, o: number, S: Social) {
  const oc = w.cById.get(o);
  const fam = familiarity(w, S), aff = S.aff ?? 0, attr = S.attr ?? 0, resent = S.resent ?? 0;
  const theirs = oc && mindOf(w, o)?.soc[String(c.id)];
  let st: BondKind | undefined;
  if (S.rift && resent > 0.55 && w.tick - S.rift.t > 30) st = 'estranged';
  else if (resent > 0.45 && (S.resp ?? 0) > 0.3 && aff < 0.2) st = 'rival';
  else if (oc && attr > 0.4 && c.spouse !== o && free(w, c) && free(w, oc)) st = S.st === 'spurned' ? 'spurned' : (theirs?.attr ?? 0) > 0.3 && (theirs?.aff ?? 0) > 0.3 ? 'courting' : 'drawn';
  else if (aff > 0.75 && S.trust > 0.65 && fam > 0.4) st = 'close';
  else if (aff > 0.5 && S.trust > 0.55 && fam > 0.25) st = 'friend';
  if (st === S.st) return;
  const was = S.st;
  if (st) S.st = st; else delete S.st;
  S.stT = w.tick;
  const a = c.name, b = nameOf(w, o);
  const news: Partial<Record<BondKind, string>> = { friend: `${a} counts ${b} a friend`, close: `${b} has become ${a}’s close friend`, rival: `${a} has come to see ${b} as a rival`, estranged: `${a} and ${b} are no longer on speaking terms`, drawn: `${a} finds ${b} on their mind more than they would say`, courting: `${a} is courting ${b}` };
  const txt = st ? news[st] : was === 'estranged' ? `${a} and ${b} speak again` : was === 'friend' || was === 'close' ? `${a} and ${b} have drifted apart` : undefined;
  if (txt) M.feed.push({ id: M.next++, t: w.tick, who: c.id, k: 'thought', topic: 'kin', txt, by: 'rules' });
  void dice;
}
const free = (w: World, c: Citizen) => isAdult(w, c) && (c.spouse < 0 || !w.cById.has(c.spouse));

/** How one person feels about another, in words, for a prompt: only what is so. Changes nothing. */
export function tieText(w: World, m: Mind, c: Citizen, o: number): string {
  const S = m.soc[String(o)], oc = w.cById.get(o), kin = oc ? kinOf(c, oc) : '';
  const out: string[] = [];
  if (kin) out.push(`your ${kin === 'spouse' ? (oc!.sex ? 'husband' : 'wife') : kin === 'parent' ? (oc!.sex ? 'father' : 'mother') : kin === 'child' ? (oc!.sex ? 'son' : 'daughter') : oc!.sex ? 'brother' : 'sister'}`);
  if (!S) return [...out, 'someone you hardly know'].join('; ');
  const L: Record<BondKind, string> = { friend: 'a friend of yours', close: 'your close friend', rival: 'your rival', estranged: 'you have not been on speaking terms since your quarrel', drawn: 'you are drawn to them, and have said nothing', courting: 'you are courting', spurned: 'they turned you away' };
  if (S.st) out.push(L[S.st]);
  const t = S.trust, a = S.aff ?? 0;
  out.push(a > 0.5 ? 'you are fond of them' : a < -0.3 ? 'you dislike them' : a < 0 ? 'you do not much like them' : familiarity(w, S) < 0.15 ? 'you hardly know them' : 'you get on well enough');
  if (t < 0.3) out.push('you do not trust them'); else if (t > 0.75) out.push('you trust them');
  if ((S.resp ?? 0) > 0.65) out.push('you look up to them');
  if ((S.fear ?? 0) > 0.4) out.push('you are afraid of them');
  if ((S.jeal ?? 0) > 0.4) out.push('you are jealous of them');
  if ((S.dep ?? 0) > 0.45) out.push('you depend on them');
  if (S.rift && S.st !== 'estranged') out.push(`you quarrelled about ${S.rift.about} and have not made it up`);
  const last = S.log?.[S.log.length - 1];
  if (last && w.tick - last.t < 60 && /broke|spilled|caught|given|kept|wed/.test(last.k)) out.push(`lately: ${last.why}`);
  return out.join('; ');
}

// ─── talk ────────────────────────────────────────────────────────────────────
const SORRY = /\b(sorry|forgive me|i was wrong|my fault|i should not have|i spoke harshly)\b/i;
/** After a talk: a quarrel, an apology, or making up. */
export function talkBonds(w: World, M: MindState, v: Conversation) {
  if (!M.life || v.lines.length < 2) return;
  const ids = [v.a, v.b, v.c].filter((x): x is number => x !== undefined && x > 0);
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    const m = mindOf(w, a), c = w.cById.get(a);
    if (!m?.awake || !c) continue;
    // what b said, line after line, to a
    let against = 0, with_ = 0, sorry = false;
    v.lines.forEach((l, i) => {
      if (l.who !== b) return;
      if (SORRY.test(l.txt)) sorry = true; // said to whoever is there
      if (i === 0 || v.lines[i - 1].who !== a) return; // a reply to a
      if (l.act === 'disagree') against++; else if (l.act === 'agree') with_++;
    });
    const S = m.soc[String(b)], about = v.subj ?? 'what was said';
    if (sorry && S?.rift) {
      const P = psyche(w, M, m, c).p;
      bond(w, M, m, c, b, 'apology', `${nameOf(w, b)} said they were sorry`, v.id);
      if (P.patience + P.empathy > (S.resent ?? 0) * 2 + 0.6) { bond(w, M, m, c, b, 'reconciled', `${nameOf(w, b)} said sorry, and I forgave them`, v.id); experience(w, M, m, c, 'forgave', `I forgave ${nameOf(w, b)}`); v.out.push({ who: a, k: 'rel', txt: `${c.name} forgave ${nameOf(w, b)}` }); }
      else v.out.push({ who: a, k: 'rel', txt: `${c.name} is not ready to forgive ${nameOf(w, b)}` });
    } else if (S?.rift && with_ >= 2 && !against) { bond(w, M, m, c, b, 'reconciled', `we talked about ${about} and found we agreed`, v.id); v.out.push({ who: a, k: 'rel', txt: `${c.name} and ${nameOf(w, b)} have made it up` }); }
    else if (against >= 2 && !S?.rift) { bond(w, M, m, c, b, 'quarrel', about, v.id); v.out.push({ who: a, k: 'rel', txt: `${c.name} came away angry with ${nameOf(w, b)}` }); }
  }
}

// ─── each day ────────────────────────────────────────────────────────────────
/** A day of being with others: time together, grief for the dead, quarrels left to fester, love that grows or is turned away. */
export function bondsDay(w: World, M: MindState, m: Mind, c: Citizen) {
  psyche(w, M, m, c);
  // an evening with someone brings them a little closer
  for (const s of m.life?.day.slots ?? []) if ((s.k === 'visit' || s.k === 'family') && s.who !== undefined && s.who > 0 && w.cById.has(s.who)) {
    // both were there: the one visited spent the evening too
    const oc = w.cById.get(s.who)!, om = mindOf(w, s.who);
    for (const [x, xc, y, yc] of [[m, c, s.who, oc], ...(om?.awake ? [[om, oc, c.id, c]] : [])] as [Mind, Citizen, number, Citizen][]) {
      const S = tie(w, x, xc, y); S.n++; S.last = w.tick;
      bond(w, M, x, xc, y, 'together', 'we spent the evening together');
      if (free(w, xc) && free(w, yc) && !kinOf(xc, yc) && Math.abs(w.ageOf(xc) - w.ageOf(yc)) < 15 && compatibility(w, xc, yc) > 0.4 && (S.aff ?? 0) > 0.3) bond(w, M, x, xc, y, 'drawn', 'the evenings with them');
    }
  }
  for (const [k, S] of Object.entries(m.soc)) {
    const o = +k;
    if (o <= 0 || S.aff === undefined) continue;
    // death
    if (!w.cById.has(o) && S.gone === undefined) {
      S.gone = w.tick;
      const dear = (S.aff ?? 0) > 0.35 || !!(w.archive.get(o) && (c.spouse === o || c.parents.includes(o) || c.children.includes(o)));
      if (dear) mourn(w, M, m, c, o, S);
      // the first to mourn calls the others together
      if (dear && !(M.gatherings ?? []).some((g) => g.k === 'funeral' && g.about === nameOf(w, o) && w.tick - g.t < 5)) funeral(w, M, o);
      continue;
    }
    // fondness not kept up drifts back towards what it was before they knew each other; kin stay kin
    const oc = w.cById.get(o);
    if (w.tick - S.last > 7 && (S.aff ?? 0) > 0.1 && !(oc && kinOf(c, oc))) S.aff = (S.aff ?? 0) - 0.0025;
    // attraction with no one to feed it fades
    if ((S.attr ?? 0) > 0 && w.tick - S.last > 20) S.attr = Math.max(0, (S.attr ?? 0) - 0.003);
    // married by the way of the world, without courting in these pages: still a wedding to them
    if (c.spouse === o && !(S.log ?? []).some((x) => x.k === 'wed')) bond(w, M, m, c, o, 'wed', `I married ${nameOf(w, o)}`);
    // a quarrel left alone sets hard, or fades
    if (S.rift && w.tick - S.rift.t > 60) { S.resent = clamp((S.resent ?? 0) - 0.002, 0, 1); if ((S.resent ?? 0) < 0.2) delete S.rift; }
    if ((w.tick + o) % 10 === 0) label(w, M, m, c, o, S);
  }
  if (m.mourn && w.tick >= m.mourn.until) { think(w, M, m, 'reflection', `I can think of ${nameOf(w, m.mourn.who)} now without the ache of it.`); delete m.mourn; }
  wedding(w, M, m, c);
  // jealousy: the one they are drawn to is courting someone else
  for (const [k, S] of Object.entries(m.soc)) {
    if ((S.attr ?? 0) < 0.4 || S.st === 'courting') continue;
    const om = mindOf(w, +k);
    const other = om && Object.entries(om.soc).find(([j, T]) => +j !== c.id && T.st === 'courting');
    if (other && !(m.soc[other[0]]?.log ?? []).some((x) => x.k === 'envied' && w.tick - x.t < 60)) bond(w, M, m, c, +other[0], 'envied', `${nameOf(w, +k)} is courting ${nameOf(w, +other[0])}`);
  }
}

function mourn(w: World, M: MindState, m: Mind, c: Citizen, o: number, S: Social) {
  const Q = psyche(w, M, m, c), P = Q.p, who = fullName(w, o), close = (S.aff ?? 0) + (S.dep ?? 0);
  const days = Math.round(20 + close * 50 + P.sensitive * 40 + (Q.attach === 'anxious' ? 20 : 0));
  m.mourn = { who: o, t: w.tick, until: w.tick + days };
  feel(m, 'sorrow', 0.3 + close * 0.2);
  remember(w, M, m, { k: 'event', txt: `${who} is dead, and I grieve for them`, v: -0.8, w: 0.9, who: [o], topic: 'death' });
  experience(w, M, m, c, 'lost', `${who} died`);
  think(w, M, m, 'reflection', `${who} is gone. ${S.rift ? `We never made up our quarrel about ${S.rift.about}.` : (S.aff ?? 0) > 0.6 ? 'I keep turning to tell them things.' : 'I did not know how much they were part of my days.'}`);
}

/** Two people courting long enough, and fond enough of each other, marry. */
function wedding(w: World, M: MindState, m: Mind, c: Citizen) {
  for (const [k, S] of Object.entries(m.soc)) {
    if (S.st !== 'courting' || w.tick - (S.stT ?? w.tick) < 20) continue;
    const o = +k, oc = w.cById.get(o), om = mindOf(w, o), T = om?.soc[String(c.id)];
    if (!oc || !om || !T || T.st !== 'courting' || oc.home !== c.home || !free(w, c) || !free(w, oc) || kinOf(c, oc)) continue;
    if ((S.aff ?? 0) < 0.55 || (T.aff ?? 0) < 0.55 || (S.attr ?? 0) < 0.45 || (T.attr ?? 0) < 0.45) continue;
    c.spouse = o; oc.spouse = c.id;
    adjustRel(c, o, 30); adjustRel(oc, c.id, 30);
    const [wife, husband] = c.sex === 0 ? [c, oc] : [oc, c];
    if (wife.sex !== husband.sex && dice(M, (r) => r.chance(0.75))) wife.surname = husband.surname;
    w.hist(c, `Married ${fullName(w, o)}`, 'married'); w.hist(oc, `Married ${fullName(w, c.id)}`, 'married');
    w.log('social', 2, `${c.name} and ${oc.name} were wed in ${w.sById.get(c.home)?.name ?? 'their town'}, after a courtship everyone saw.`, { cit: c.id, set: c.home });
    bond(w, M, m, c, o, 'wed', `I married ${oc.name}`); bond(w, M, om, oc, c.id, 'wed', `I married ${c.name}`);
    delete S.st; delete T.st;
    weddingFeast(w, M, c.id, o);
    remember(w, M, m, { k: 'event', txt: `I married ${oc.name}`, v: 0.9, w: 1, who: [o], topic: 'kin' });
    remember(w, M, om, { k: 'event', txt: `I married ${c.name}`, v: 0.9, w: 1, who: [c.id], topic: 'kin' });
    return;
  }
}

/** Words for who someone is close to, quarrelling with, or grieving, for a panel. */
export function bondsOf(w: World, m: Mind): { o: number; S: Social }[] {
  return Object.entries(m.soc).map(([k, S]) => ({ o: +k, S })).filter((x) => x.o > 0 && x.S.aff !== undefined && (x.S.st || x.S.rift || Math.abs(x.S.aff ?? 0) > 0.3 || (x.S.log?.length ?? 0) > 0)).sort((a, b) => Math.abs(b.S.aff ?? 0) - Math.abs(a.S.aff ?? 0));
}
export { psyOf };
