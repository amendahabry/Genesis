// ─── The Human Condition: promises and secrets ───────────────────────────────
// A promise is something the engine itself knows how to carry out between two people:
// helping with work, meeting at a place, lending and repaying, sharing an evening's
// occupation, keeping a confidence. It is made in talk, kept or broken on its day, and
// both sides remember which. Whether it is kept depends on whether it can be (sickness,
// absence, an empty purse) and whether they want to (loyalty, honour, how they feel about
// the other). The one let down judges by what they can see: if the cause is plain, it
// was a mishap; if not, it may have been a betrayal.
//
// A secret is something true of a person that others do not know: debts, crimes, a
// love not spoken, doubts, a hidden store. Only its owner's prompts ever carry it. It is
// passed on only by being said aloud, and who heard it is recorded.

import { talkers } from './types';
import { clamp } from '../../core/util';
import type { World } from '../world';
import type { Citizen } from '../types';
import { kinOf } from '../mortal';
import { dice, feel, fullName, mindOf, nameOf, remember, think } from './mind';
import { present } from './perceive';
import { bond, tie } from './bonds';
import { experience, psyche } from './psyche';
import type { Conversation, Mind, MindState } from './types';

export const PLEDGE_KINDS = ['help', 'meet', 'lend', 'repay', 'share', 'keep'] as const;
export type PledgeKind = (typeof PLEDGE_KINDS)[number];
export interface Pledge {
  id: number; k: PledgeKind; by: number; to: number; t: number; due: number;
  txt: string; // in the promiser's words: "help Nelt bring in the barley"
  what?: 'food' | 'coins'; n?: number; at?: string; // what is lent or owed, where they will meet
  secret?: number; // the confidence kept
  st: 'open' | 'kept' | 'broken' | 'failed' | 'released'; end?: number; out?: string; conv?: number;
}
export interface Secret { id: number; by: number; t: number; k: 'debt' | 'crime' | 'love' | 'doubt' | 'hoard' | 'grudge'; txt: string; about?: number; knows: number[]; spread?: [from: number, to: number, t: number][]; found?: number }

const stems = (s: string): Set<string> => new Set((s.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((x) => x.slice(0, 5)));
const PLACES = ['the well', 'the shrine', 'the market', 'the edge of the fields', 'the river'];
const offered = (o: number, w: World) => nameOf(w, o);

/** Why this promise would be one too many: made already, in this talk or still open, or a loan while one is unpaid. */
function already(M: MindState, now: number, by: number, to: number, k: PledgeKind, conv?: number): string | undefined {
  const L = M.pledges ?? [];
  if (L.some((x) => x.by === by && x.to === to && x.k === k && (x.st === 'open' || (conv !== undefined && x.conv === conv)))) return 'they have already promised that';
  if (k === 'lend' && L.some((x) => x.k === 'repay' && x.by === to && x.to === by && x.st === 'open')) return 'they are still owed from the last loan';
  // plans to be together, made again and again, become a loop of meeting only to plan the next meeting
  if ((k === 'meet' || k === 'share' || k === 'help') && L.some((x) => (x.k === 'meet' || x.k === 'share' || x.k === 'help') && ((x.by === by && x.to === to) || (x.by === to && x.to === by)) && now - x.t < 15 && (conv === undefined || x.conv !== conv))) return 'they have only just made plans together';
  if (k === 'lend' && L.some((x) => x.k === 'repay' && x.by === by && x.to === to && x.st === 'open')) return 'they owe this very person';
  return undefined;
}

/** The promises one person could make another today: the engine knows how to carry out each. */
export function canPromise(w: World, M: MindState, m: Mind, c: Citizen, o: number, conv?: number): { txt: string; p: Omit<Pledge, 'id' | 'st' | 't'> }[] {
  return offers(w, M, m, c, o).filter((x) => !already(M, w.tick, c.id, o, x.p.k, conv));
}
function offers(w: World, M: MindState, m: Mind, c: Citizen, o: number): { txt: string; p: Omit<Pledge, 'id' | 'st' | 't'> }[] {
  const oc = w.cById.get(o);
  if (!oc || oc.home !== c.home || !M.life) return [];
  const n = offered(o, w), out: { txt: string; p: Omit<Pledge, 'id' | 'st' | 't'> }[] = [];
  const due = w.tick + 1 + ((m.id + o) % 3);
  if (c.prof !== 'child' && c.health > 0.4) out.push({ txt: `help ${n} with their work ${due === w.tick + 1 ? 'tomorrow' : 'in a few days'}`, p: { k: 'help', by: c.id, to: o, due, txt: `help ${n} with their work` } });
  const at = PLACES[(m.id + o + w.tick) % PLACES.length];
  out.push({ txt: `meet ${n} at ${at} tomorrow evening`, p: { k: 'meet', by: c.id, to: o, due: w.tick + 1, at, txt: `meet ${n} at ${at}` } });
  if (c.food >= 10 && oc.food < 6) out.push({ txt: `lend ${n} food until the next season`, p: { k: 'lend', by: c.id, to: o, due: w.tick + 30, what: 'food', n: 5, txt: `lend ${n} five days of food` } });
  if (c.wealth >= 25) out.push({ txt: `lend ${n} ten coins until the next season`, p: { k: 'lend', by: c.id, to: o, due: w.tick + 30, what: 'coins', n: 10, txt: `lend ${n} ten coins` } });
  out.push({ txt: `go ${SHARE[(m.id + o) % SHARE.length]} with ${n} soon`, p: { k: 'share', by: c.id, to: o, due: w.tick + 2, at: SHARE[(m.id + o) % SHARE.length], txt: `go ${SHARE[(m.id + o) % SHARE.length]} with ${n}` } });
  // a confidence they have been given by this very person
  for (const s of secretsKnown(M, c.id)) if (s.by === o && !M.pledges?.some((p) => p.k === 'keep' && p.by === c.id && p.secret === s.id)) out.push({ txt: `keep what ${n} told you to yourself`, p: { k: 'keep', by: c.id, to: o, due: w.tick + 120, secret: s.id, txt: `keep ${n}’s secret` } });
  return out;
}
const SHARE = ['walking out to look at the land', 'to pray at the shrine', 'down to the river', 'gathering wood'];

/** A promise made aloud. The engine has already offered it, so it is only checked again. */
export function promise(w: World, M: MindState, c: Citizen, p: Omit<Pledge, 'id' | 'st' | 't'>, conv?: number): Pledge | string {
  const L = (M.pledges ??= []);
  if (L.filter((x) => x.by === c.id && x.st === 'open').length >= 4) return 'they have promised enough already';
  const why = already(M, w.tick, c.id, p.to, p.k, conv);
  if (why) return why;
  const x: Pledge = { ...p, id: M.next++, t: w.tick, st: 'open', conv };
  if (x.k === 'lend') {
    // lent now, owed back later: the loan is made at once, the repayment is the promise of the other
    const oc = w.cById.get(x.to);
    if (!oc) return 'there is no one to lend to';
    if (x.what === 'food' ? c.food < x.n! + 3 : c.wealth < x.n!) return 'they have not that much to lend';
    if (x.what === 'food') { c.food -= x.n!; oc.food += x.n!; } else { c.wealth -= x.n!; oc.wealth += x.n!; }
    x.st = 'kept'; x.end = w.tick; x.out = 'lent';
    L.push(x);
    const back: Pledge = { id: M.next++, k: 'repay', by: x.to, to: c.id, t: w.tick, due: x.due, what: x.what, n: x.n, txt: `repay ${c.name} ${x.what === 'food' ? `${x.n} days of food` : `${x.n} coins`}`, st: 'open', conv };
    L.push(back);
    const om = mindOf(w, x.to);
    if (om) { bond(w, M, om, oc, c.id, 'helped', `${c.name} lent me ${x.what === 'food' ? 'food' : 'coins'} when I needed it`, conv); remember(w, M, om, { k: 'event', txt: `${c.name} lent me ${x.what === 'food' ? 'food' : 'coins'}; I must pay it back by ${dayName(w, x.due)}`, v: 0.3, w: 0.7, who: [c.id], conv }); }
    secretDebt(w, M, x.to, c.id, back);
  } else L.push(x);
  if (L.length > 400) L.splice(0, L.length - 400);
  const m = mindOf(w, c.id);
  if (m) remember(w, M, m, { k: 'deed', txt: `I promised to ${x.txt}`, v: 0.1, w: 0.6, who: [x.to], conv });
  const om = mindOf(w, x.to);
  if (om && x.k !== 'lend') remember(w, M, om, { k: 'talk', txt: `${c.name} promised to ${x.txt.replace(new RegExp(`\\b${nameOf(w, x.to)}(’s)?\\b`), (_s, g) => (g ? 'my' : 'me'))}`, v: 0.2, w: 0.6, who: [c.id], conv });
  return x;
}
const dayName = (w: World, t: number) => (t - w.tick <= 1 ? 'tomorrow' : t - w.tick < 8 ? 'in a few days' : t - w.tick < 40 ? 'next season' : 'next year');

/** The promises falling due today: kept, broken, or let slip for want of the means. */
/** Whether one person can and will keep a promise today. Decided once a day for each promise. */
interface Decision { comes: boolean; cannot?: string; hard: boolean }
function decide(w: World, M: MindState, p: Pledge, c: Citizen, oc: Citizen): Decision {
  const m = mindOf(w, p.by), s = w.sById.get(c.home);
  // can they?
  const cannot = !s || !present(w, c, s) || c.home !== oc.home ? 'was away' : c.disease || c.health < 0.3 ? 'was sick' : c.jailUntil > w.tick ? 'was locked up'
    : p.k === 'repay' && (p.what === 'food' ? c.food < p.n! : c.wealth < p.n!) ? 'had nothing to pay with' : undefined;
  // will they?
  const P = m ? psyche(w, M, m, c).p : undefined, S = m ? tie(w, m, c, p.to) : undefined;
  const honour = m ? m.val.honour : 0.5, hard = p.k === 'repay' && (p.what === 'food' ? c.food < p.n! + 4 : c.wealth < p.n! + 10);
  const will = clamp(0.55 + (P?.loyalty ?? 0.5) * 0.3 + honour * 0.2 + (S?.aff ?? 0) * 0.2 - (S?.resent ?? 0) * 0.4 - (hard ? 0.25 : 0), 0.05, 0.98);
  return { comes: !cannot && dice(M, (r) => r.chance(will)), cannot, hard };
}

/** The promises falling due today: kept, broken, or let slip for want of the means. */
export function pledgeDay(w: World, M: MindState) {
  const L = M.pledges ?? [], decided = new Map<number, Decision>();
  const of = (p: Pledge, c: Citizen, oc: Citizen) => { let d = decided.get(p.id); if (!d) decided.set(p.id, (d = decide(w, M, p, c, oc))); return d; };
  for (const p of L) {
    if (p.st !== 'open' || p.due > w.tick) continue;
    if (p.k === 'keep') { p.st = 'kept'; p.end = w.tick; p.out = 'kept it to themselves'; continue; }
    const c = w.cById.get(p.by), oc = w.cById.get(p.to), m = mindOf(w, p.by), om = mindOf(w, p.to);
    if (!c || !oc) { p.st = 'released'; p.end = w.tick; p.out = !c ? 'they died first' : 'the other died first'; continue; }
    const d = of(p, c, oc);
    // two who each promised to meet the other: if neither came, neither was let down by the other
    const twin = p.k === 'meet' || p.k === 'share' ? L.find((x) => x !== p && x.k === p.k && x.by === p.to && x.to === p.by && x.due === p.due && x.st === 'open') : undefined;
    if (twin && !d.comes && !of(twin, oc, c).comes) {
      const went = p.k === 'share' ? `went ${p.at}` : `went to ${p.at ?? 'where we said'}`;
      for (const x of [p, twin]) { x.st = 'released'; x.end = w.tick; x.out = 'neither of them came'; }
      if (m) remember(w, M, m, { k: 'event', txt: `Neither ${oc.name} nor I ${went} as we had said`, v: -0.05, w: 0.3, who: [oc.id] });
      if (om) remember(w, M, om, { k: 'event', txt: `Neither ${c.name} nor I ${went} as we had said`, v: -0.05, w: 0.3, who: [c.id] });
      continue;
    }
    if (d.comes) keep(w, M, p, c, oc, m, om);
    else if (d.cannot) fail(w, M, p, c, oc, m, om, d.cannot);
    else breakIt(w, M, p, c, oc, m, om, d.hard);
  }
  // a secret told on reaches its owner in time
  for (const s of M.secrets ?? []) for (const [from, to, t] of s.spread ?? []) {
    if (s.found !== undefined || w.tick - t < 3 || to === s.by) continue;
    if (!dice(M, (r) => r.chance(0.04))) continue;
    s.found = w.tick;
    const m = mindOf(w, s.by), c = w.cById.get(s.by);
    if (!m || !c) continue;
    bond(w, M, m, c, from, 'spilled-secret', `${nameOf(w, from)} told ${nameOf(w, to)} what I had told them alone`);
    remember(w, M, m, { k: 'event', txt: `I found out ${nameOf(w, from)} told ${nameOf(w, to)} what I had trusted them with`, v: -0.7, w: 0.85, who: [from, to] });
    feel(m, 'anger', 0.3); feel(m, 'shame', 0.15);
    const pl = M.pledges?.find((p) => p.k === 'keep' && p.by === from && p.secret === s.id && p.st !== 'broken');
    if (pl) { pl.st = 'broken'; pl.end = w.tick; pl.out = `told ${nameOf(w, to)}`; }
  }
}

function keep(w: World, M: MindState, p: Pledge, c: Citizen, oc: Citizen, m?: Mind, om?: Mind) {
  p.st = 'kept'; p.end = w.tick;
  if (p.k === 'repay') { if (p.what === 'food') { c.food -= p.n!; oc.food += p.n!; } else { c.wealth -= p.n!; oc.wealth += p.n!; } p.out = 'paid back in full'; clearDebt(M, p); }
  else if (p.k === 'help') { const n = Math.round(2 + c.traits.str * 3); oc.food += n; p.out = `worked alongside them; ${n} more days of food came in`; }
  else p.out = p.k === 'meet' ? `met at ${p.at}` : `went ${p.at} together`;
  if (m) { remember(w, M, m, { k: 'deed', txt: `I kept my word to ${oc.name}: ${p.out}`, v: 0.3, w: 0.5, who: [oc.id] }); bond(w, M, m, c, oc.id, 'together', 'we kept our arrangement'); }
  if (om) { remember(w, M, om, { k: 'event', txt: `${c.name} kept their word to me: ${p.out}`, v: 0.4, w: 0.6, who: [c.id] }); bond(w, M, om, oc, c.id, 'kept-word', `${c.name} ${p.k === 'repay' ? 'paid me back' : 'did as they said they would'}`); }
  if (p.k === 'meet' || p.k === 'share') (M.meets ??= []).push({ a: c.id, b: oc.id, t: w.tick, at: p.at! });
}
function fail(w: World, M: MindState, p: Pledge, c: Citizen, oc: Citizen, m: Mind | undefined, om: Mind | undefined, why: string) {
  p.st = 'failed'; p.end = w.tick; p.out = `${c.name} ${why}`;
  if (m) { remember(w, M, m, { k: 'deed', txt: `I could not keep my word to ${oc.name}: I ${why.replace(/^was /, 'was ')}`, v: -0.3, w: 0.6, who: [oc.id] }); feel(m, 'shame', 0.12); }
  if (!om) return;
  // what the other can see: sickness and absence are plain; an empty purse is not, unless they trust them
  const plain = why !== 'had nothing to pay with' || tie(w, om, oc, c.id).trust > 0.6;
  if (plain) { bond(w, M, om, oc, c.id, 'let-down', `${c.name} could not ${p.txt.replace(/^\w+ \S+ /, '')}: they ${why}`); remember(w, M, om, { k: 'event', txt: `${c.name} could not keep their word: they ${why}`, v: -0.15, w: 0.5, who: [c.id] }); }
  else suspect(w, M, p, c, oc, om);
}
function breakIt(w: World, M: MindState, p: Pledge, c: Citizen, oc: Citizen, m: Mind | undefined, om: Mind | undefined, hard: boolean) {
  p.st = 'broken'; p.end = w.tick; p.out = hard ? `${c.name} kept back what was owed, in hard times` : `${c.name} did not come`;
  if (m) { remember(w, M, m, { k: 'deed', txt: `I did not keep my word to ${oc.name}${hard ? ': I could not spare it' : ''}`, v: -0.25, w: 0.6, who: [oc.id] }); feel(m, 'shame', 0.18); think(w, M, m, 'reflection', `I told ${oc.name} I would ${p.txt.replace(/^\w+ \S+ /, '')}, and I did not. ${hard ? 'We need it more.' : 'I had other things to do.'}`); }
  if (om) suspect(w, M, p, c, oc, om);
}
/** Let down with no reason they can see: was it on purpose? */
function suspect(w: World, M: MindState, p: Pledge, c: Citizen, oc: Citizen, om: Mind) {
  const S = tie(w, om, oc, c.id);
  if (S.trust > 0.75 && dice(M, (r) => r.chance(0.5))) { bond(w, M, om, oc, c.id, 'let-down', `${c.name} did not keep their word; there must have been a reason`); return; }
  bond(w, M, om, oc, c.id, 'broke-word', `${c.name} promised to ${p.txt.replace(new RegExp(`\\b${oc.name}(’s)?\\b`), (_s, g) => (g ? 'my' : 'me'))}, and did not`);
  remember(w, M, om, { k: 'event', txt: `${c.name} broke their word to me`, v: -0.5, w: 0.75, who: [c.id] });
  feel(om, 'anger', 0.2);
}

// ─── secrets ────────────────────────────────────────────────────────────────
export const secretsOf = (M: MindState, by: number) => (M.secrets ?? []).filter((s) => s.by === by);
export const secretsKnown = (M: MindState, who: number) => (M.secrets ?? []).filter((s) => s.by !== who && s.knows.includes(who));

/** What a person keeps to themselves, found in their own circumstances. Once a season. */
export function findSecrets(w: World, M: MindState, m: Mind, c: Citizen) {
  const L = (M.secrets ??= []), mine = L.filter((s) => s.by === c.id);
  const add = (k: Secret['k'], txt: string, about?: number) => { if (mine.some((s) => s.k === k && s.about === about) || mine.length >= 3) return; L.push({ id: M.next++, by: c.id, t: w.tick, k, txt, about, knows: [] }); };
  if (c.crimes > 0) add('crime', 'I once took what was not mine, and no one knows it was me');
  for (const [k, S] of Object.entries(m.soc)) {
    if (S.st === 'drawn') add('love', `I am in love with ${nameOf(w, +k)}, and have told no one`, +k);
    if ((S.resent ?? 0) > 0.5 && w.cById.get(+k) && kinOf(c, w.cById.get(+k)!)) add('grudge', `I cannot forgive ${nameOf(w, +k)}, though they are my own family`, +k);
  }
  if (c.food > 25 && (w.sById.get(c.home)?.stock.food ?? 99) < 10) add('hoard', 'I have food put by that I have not told the others of, while they go short');
  if (c.prof === 'priest' && c.faith < 0.35) add('doubt', 'I lead the prayers, but I am no longer sure the gods hear them');
  if (L.length > 300) L.splice(0, L.length - 300);
}
function secretDebt(w: World, M: MindState, by: number, to: number, p: Pledge) {
  (M.secrets ??= []).push({ id: M.next++, by, t: w.tick, k: 'debt', txt: `I owe ${nameOf(w, to)} ${p.what === 'food' ? `${p.n} days of food` : `${p.n} coins`}, and I would rather no one knew`, about: to, knows: [to] });
}
function clearDebt(M: MindState, p: Pledge) { const L = M.secrets ?? []; const i = L.findIndex((s) => s.k === 'debt' && s.by === p.by && s.about === p.to); if (i >= 0) L.splice(i, 1); }

/** The secret someone keeps, in words only they will ever be shown, and what they may do to keep it. */
export function secretText(M: MindState, who: number): string | undefined {
  const s = secretsOf(M, who).sort((a, b) => b.t - a.t)[0];
  return s && s.txt;
}

/** Said aloud in a talk: a secret spoken of is now known to whoever heard it. Owners confide; others tell on. */
export function secretSaid(w: World, M: MindState, v: Conversation, who: number, txt: string) {
  const A = stems(txt);
  if (A.size < 3) return;
  const hearers = talkers(v).filter((x) => x > 0 && x !== who);
  for (const s of M.secrets ?? []) {
    const own = s.by === who;
    if (!own && !s.knows.includes(who)) continue;
    const B = stems(s.txt); let n = 0; for (const x of B) if (A.has(x)) n++;
    if (n / Math.max(1, B.size) < 0.4) continue;
    for (const h of hearers) {
      if (s.knows.includes(h) || h === s.by) continue;
      s.knows.push(h);
      const hm = mindOf(w, h), hc = w.cById.get(h), c = w.cById.get(who);
      if (own) {
        // confided
        if (hm && hc) { bond(w, M, hm, hc, who, 'confided', `${c?.name} told me something they have told no one`, v.id); remember(w, M, hm, { k: 'talk', txt: `${c?.name} told me in confidence: ${s.txt.replace(/\bI\b/g, 'they').replace(/\bmy\b/g, 'their')}`, v: 0, w: 0.7, who: [who], conv: v.id }); }
        v.out.push({ who, k: 'news', txt: `${c?.name} confided in ${nameOf(w, h)}` });
      } else {
        (s.spread ??= []).push([who, h, w.tick]);
        if (hm) remember(w, M, hm, { k: 'talk', txt: `${c?.name} told me something about ${fullName(w, s.by)} that was told them in confidence`, v: -0.1, w: 0.6, who: [who, s.by], conv: v.id });
        v.out.push({ who, k: 'news', txt: `${c?.name} let slip what ${nameOf(w, s.by)} had told them` });
        const p = M.pledges?.find((x) => x.k === 'keep' && x.by === who && x.secret === s.id && x.st === 'open');
        if (p) { p.st = 'broken'; p.end = w.tick; p.out = `told ${nameOf(w, h)}`; }
      }
    }
  }
}

/** For panels: the promises a person has made or been made, open first. */
export function pledgesOf(M: MindState, who: number): Pledge[] {
  return (M.pledges ?? []).filter((p) => p.by === who || p.to === who).sort((a, b) => (a.st === 'open' ? 0 : 1) - (b.st === 'open' ? 0 : 1) || b.t - a.t);
}
export { experience };
