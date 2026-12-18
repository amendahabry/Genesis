// ─── The Human Condition: when people come together ──────────────────────────
// A family at its evening meal, the town gathered over a hardship, mourners at a death,
// guests at a wedding. Each person comes with what they know and who they are, and
// speaks for themselves. At a town meeting only what the engine can carry out may be
// proposed; each takes a side from their own values and temper, the voices count as
// far as the others respect the speaker, and what was decided, who was against it, and
// who then did their part are all recorded.

import { clamp } from '../../core/util';
import type { World } from '../world';
import type { Citizen } from '../types';
import { PROF_SKILL } from '../persona';
import { kinOf } from '../mortal';
import { dice, feel, mindOf, nameOf, phrase, remember, think } from './mind';
import { present } from './perceive';
import { bond, tie } from './bonds';
import { psyche } from './psyche';
import { TOPIC } from './topics';
import { BENT, bentIn, heldBents, sharesBent, type Interest } from './awaken';
import type { Mind, MindState } from './types';

export type GatherKind = 'meal' | 'assembly' | 'funeral' | 'wedding';
export type Proposal = 'share' | 'pray' | 'wait';
export interface Gathering {
  id: number; t: number; k: GatherKind; who: number[]; about: string;
  lines: { who: number; txt: string; act?: string }[];
  votes?: { by: number; for: Proposal; w: number }[]; decided?: Proposal; gave?: number[]; held?: number[];
}
export const PROPOSAL_TEXT: Record<Proposal, string> = { share: 'every household with food to spare gives some to the town’s store', pray: 'everyone goes to pray together for relief', wait: 'nothing is done for now; it will pass' };

const body = (w: World, M: MindState, id: number) => { const m = mindOf(w, id), c = w.cById.get(id); return m?.awake && c ? { m, c } : undefined; };
const log = (M: MindState, g: Gathering) => {
  const L = (M.gatherings ??= []); L.push(g);
  // ordinary meals go first when the record is full; meetings, funerals and weddings are kept longer
  while (L.length > 200) { const i = L.findIndex((x) => x.k === 'meal'); L.splice(i >= 0 ? i : 0, 1); }
};

/** Each day: perhaps a family meal, perhaps a town meeting. Funerals and weddings are called from where they happen. */
export function gatherDay(w: World, M: MindState) {
  if (!M.life) return;
  const s = w.sById.get(M.set);
  if (!s) return;
  const here = M.minds.map((m) => body(w, M, m.id)).filter((x): x is NonNullable<typeof x> => !!x && x.c.home === s.id && present(w, x.c, s));
  // family meals: a household in which two or more think, now and then
  const homes = new Map<number, typeof here>();
  for (const x of here) { const head = x.c.spouse >= 0 && x.c.spouse < x.c.id && w.cById.has(x.c.spouse) ? x.c.spouse : x.c.parents.find((p) => w.cById.get(p)?.home === s.id) ?? x.c.id; const L = homes.get(head); if (L) L.push(x); else homes.set(head, [x]); }
  for (const [head, L] of homes) if (L.length >= 2 && (w.tick + head) % 9 === 0) meal(w, M, L);
  // a town meeting over a hardship: at most once a season
  const last = (M.gatherings ?? []).filter((g) => g.k === 'assembly').pop();
  if (last && w.tick - last.t < 30) return;
  const pop = Math.max(1, s._pop ?? here.length), sick = (s._res ?? []).filter((c) => c.disease > 0).length;
  const hungry = s.stock.food < pop * 1.5, ill = sick >= Math.max(2, pop * 0.08);
  if ((hungry || ill) && here.length >= 4) assembly(w, M, here, hungry ? 'the empty stores' : 'the sickness in the town');
  // and once a year, before the cold, how the town will get through the winter
  else if (w.seasonIdx === 2 && here.length >= 4 && (!last || w.tick - last.t > 90) && dice(M, (r) => r.chance(0.1))) assembly(w, M, here, 'the coming winter');
}

function meal(w: World, M: MindState, L: { m: Mind; c: Citizen }[]) {
  const g: Gathering = { id: M.next++, t: w.tick, k: 'meal', who: L.map((x) => x.c.id), about: 'the day', lines: [] };
  for (const x of L) {
    const worry = x.m.mourn ? `I keep thinking of ${nameOf(w, x.m.mourn.who)}.` : x.c.hunger > 0.4 ? 'There is not enough on the table.' : x.m.emo.joy > 0.5 ? 'It was a good day.' : (x.m.aims ?? []).find((a) => a.st === 'held' && a.checks.at(-1)?.felt !== 'hope') ? 'I am getting nowhere with what I want.' : phrase(M, 'meal', ['The work was long today.', 'Pass the bread.', 'Nothing much happened.', 'The weather is turning.', 'I saw the neighbours at the well.']);
    g.lines.push({ who: x.c.id, txt: worry });
    for (const y of L) if (y !== x) { const S = tie(w, x.m, x.c, y.c.id); S.n++; S.last = w.tick; bond(w, M, x.m, x.c, y.c.id, 'together', 'we ate together'); }
  }
  // the children learn a little of their parents' trade at the table
  for (const x of L) for (const y of L) if (x.c.parents.includes(y.c.id) && w.ageOf(x.c) < 18) { const k = PROF_SKILL[y.c.prof]; if (k) x.c.skills[k] = Math.min(100, x.c.skills[k] + Math.min(0.5, y.c.skills[k] * 0.01)); }
  log(M, g);
}

/** A town meeting: proposals the engine can carry out, sides taken, a decision, and who did their part. */
function assembly(w: World, M: MindState, here: { m: Mind; c: Citizen }[], about: string) {
  const s = w.sById.get(M.set)!, ill = /sick/.test(about);
  // who comes: those who care, and those whose word counts
  const respect = (id: number) => { const r = here.filter((x) => x.c.id !== id).map((x) => x.m.soc[String(id)]?.resp ?? 0.3); return r.reduce((a, b) => a + b, 0) / Math.max(1, r.length); };
  const come = here.filter((x) => w.ageOf(x.c) >= 16).sort((a, b) => respect(b.c.id) - respect(a.c.id) || a.c.id - b.c.id).slice(0, 9);
  if (come.length < 3) return;
  const g: Gathering = { id: M.next++, t: w.tick, k: 'assembly', who: come.map((x) => x.c.id), about, lines: [], votes: [] };
  const opts: Proposal[] = ill ? ['pray', 'wait'] : ['share', 'pray', 'wait'];
  for (const [i, x] of come.entries()) {
    const P = psyche(w, M, x.m, x.c).p, v = x.m.val;
    const score: Record<Proposal, number> = {
      share: v.fairness * 0.8 + P.empathy * 0.6 + (x.c.hunger > 0.3 ? 0.6 : 0) + (x.c.food < 6 ? 0.3 : 0) - (x.c.food > 15 ? v.wealth * 1.5 + (1 - P.empathy) * 0.5 : 0),
      pray: v.faith * 1.2 + x.c.traits.pie * 0.5 + (ill ? 0.3 : 0),
      wait: P.optimism * 0.9 + (1 - P.courage) * 0.2 + (x.c.food > 15 ? 0.5 + v.wealth * 0.5 : 0) + (about === 'the coming winter' && s.stock.food > (s._pop ?? 10) * 3 ? 0.4 : 0),
    };
    const pick = opts.slice().sort((a, b) => score[b] - score[a] + dice(M, (r) => r.range(-0.15, 0.15)))[0];
    const w8 = 0.5 + respect(x.c.id);
    g.votes!.push({ by: x.c.id, for: pick, w: w8 });
    g.lines.push({ who: x.c.id, act: pick, txt: say(w, x.m, x.c, pick, about, g.id + i) });
  }
  const tot: Record<Proposal, number> = { share: 0, pray: 0, wait: 0 };
  for (const v of g.votes!) tot[v.for] += v.w;
  g.decided = opts.slice().sort((a, b) => tot[b] - tot[a])[0];
  // carried out by the engine, and each takes it as they will
  g.gave = []; g.held = [];
  if (g.decided === 'share') for (const x of come) {
    if (x.c.food < 12) continue;
    const P = psyche(w, M, x.m, x.c).p, against = g.votes!.find((v) => v.by === x.c.id)!.for !== 'share';
    if (against && P.loyalty < 0.45 && x.m.val.wealth > 0.5) { g.held.push(x.c.id); continue; }
    const n = Math.min(4, Math.floor(x.c.food / 4)); x.c.food -= n; s.stock.food += n; g.gave.push(x.c.id);
  }
  if (g.decided === 'pray') for (const x of come) { x.c.faith = clamp(x.c.faith + 0.03, 0, 1); x.m.emo.fear *= 0.8; }
  for (const x of come) {
    const mine = g.votes!.find((v) => v.by === x.c.id)!.for, won = mine === g.decided;
    remember(w, M, x.m, { k: 'event', txt: `The town met over ${about}; it was decided that ${PROPOSAL_TEXT[g.decided]}${won ? ', as I wanted' : `, though I wanted ${mine === 'wait' ? 'to wait' : mine === 'pray' ? 'us to pray' : 'us to share'}`}`, v: won ? 0.2 : -0.2, w: 0.6, who: g.who.filter((o) => o !== x.c.id) });
    if (!won) feel(x.m, 'anger', 0.08);
    for (const y of come) {
      if (y === x) continue;
      const theirs = g.votes!.find((v) => v.by === y.c.id)!.for;
      if (theirs === mine) bond(w, M, x.m, x.c, y.c.id, 'agreed', `${y.c.name} stood with me at the meeting over ${about}`);
      else if (dice(M, (r) => r.chance(0.35))) bond(w, M, x.m, x.c, y.c.id, 'disagreed', `${y.c.name} spoke against me at the meeting over ${about}`);
      if (g.held.includes(y.c.id) && !g.held.includes(x.c.id)) bond(w, M, x.m, x.c, y.c.id, 'colder', `${y.c.name} kept their food back when the town agreed to share`);
    }
  }
  for (const id of g.held) { const b = body(w, M, id); if (b) think(w, M, b.m, 'reflection', `They decided we should all give to the store. I did not. My own come first.`); }
  M.feed.push({ id: M.next++, t: w.tick, who: come[0].c.id, k: 'thought', topic: 'hunger', txt: `The town met over ${about}: ${PROPOSAL_TEXT[g.decided]}. ${come.filter((x) => g.votes!.find((v) => v.by === x.c.id)!.for !== g.decided).map((x) => x.c.name).join(', ') || 'No one'} spoke against it.${g.held.length ? ` ${g.held.map((id) => nameOf(w, id)).join(', ')} kept their food back.` : ''}`, by: 'rules' });
  log(M, g);
}
/** What each says for their side, from their own circumstances, in their own way. */
function say(w: World, m: Mind, c: Citizen, p: Proposal, about: string, gid: number): string {
  const kids = c.children.filter((id) => w.cById.get(id) && w.ageOf(w.cById.get(id)!) < 14).length, pick = (l: string[]) => l[gid % l.length];
  const why = c.hunger > 0.35 ? (kids ? 'My children are hungry. ' : 'I have gone hungry myself. ') : m.mourn ? `I have buried ${nameOf(w, m.mourn.who)}; I do not want to bury more. ` : '';
  if (p === 'share') return why + (c.food > 15 ? pick(['I have some put by, and I will give my part. Let every house that can, do the same.', 'My store is not empty. I would rather give now than watch my neighbours starve.', 'We should pool what we have. I will put in mine first.']) : pick(['Those with full stores should give to the town. We cannot all go hungry while some eat.', 'Some houses have more than they need. Let them share it.', 'If we each give a little, no one need starve.']));
  if (p === 'pray') return why + pick([`This is in the gods’ hands. Let us pray together over ${about}.`, 'We have forgotten the gods, and this is what comes of it. Let us go to them together.', 'I do not know what else to do but pray. Let us do it together, at least.']);
  return why + (c.food > 20 ? pick(['It will pass. Every house should look to its own.', 'I worked for what I have put by. I will not be told to give it away.', 'We have had hard times before. Wait, and see.']) : pick(['We have seen worse. It will pass if we keep our heads.', 'I do not see what talking will change. Wait.', 'It is too soon to do anything. Let us see how it goes.']));
}

/** The dead are mourned by those who were close to them, together. */
export function funeral(w: World, M: MindState, dead: number) {
  const close = M.minds.map((m) => body(w, M, m.id)).filter((x): x is NonNullable<typeof x> => !!x && ((x.m.soc[String(dead)]?.aff ?? 0) > 0.3 || !!(w.archive.get(dead) && (x.c.spouse === dead || x.c.parents.includes(dead) || x.c.children.includes(dead)))));
  if (close.length < 2) return;
  const g: Gathering = { id: M.next++, t: w.tick, k: 'funeral', who: close.map((x) => x.c.id), about: nameOf(w, dead), lines: close.slice(0, 4).map((x) => ({ who: x.c.id, txt: x.m.soc[String(dead)]?.rift ? `We never made up our quarrel. Now we never will.` : phrase(M, 'mourn', [`${nameOf(w, dead)} was good to me.`, 'I keep expecting to see them at the door.', 'The gods keep them.', 'I do not know what we will do without them.']) })) };
  for (const x of close) for (const y of close) if (x !== y) bond(w, M, x.m, x.c, y.c.id, 'helped', `we mourned ${nameOf(w, dead)} together`);
  log(M, g);
}

/** A wedding brings together those close to either of them. */
export function wedding(w: World, M: MindState, a: number, b: number) {
  const guests = M.minds.map((m) => body(w, M, m.id)).filter((x): x is NonNullable<typeof x> => !!x && x.c.id !== a && x.c.id !== b && ((x.m.soc[String(a)]?.aff ?? 0) > 0.3 || (x.m.soc[String(b)]?.aff ?? 0) > 0.3 || !!(w.cById.get(a) && kinOf(x.c, w.cById.get(a)!)) || !!(w.cById.get(b) && kinOf(x.c, w.cById.get(b)!))));
  const g: Gathering = { id: M.next++, t: w.tick, k: 'wedding', who: [a, b, ...guests.map((x) => x.c.id)], about: `${nameOf(w, a)} and ${nameOf(w, b)}`, lines: [] };
  for (const x of guests) { feel(x.m, 'joy', 0.15); remember(w, M, x.m, { k: 'event', txt: `I was at the wedding of ${nameOf(w, a)} and ${nameOf(w, b)}`, v: 0.4, w: 0.5, who: [a, b] }); }
  log(M, g);
}

// ─── reasons to seek someone out ─────────────────────────────────────────────
/** Someone's life gives them a reason to go and talk with someone today: no thought needs asking for to find it. */
export interface Invite { a: number; b: number; why: string; subj: string; refs: string[]; k: 'meet' | 'court' | 'mend' | 'comfort' | 'owed' | 'visit' | 'wonder' | 'kindred' | 'ask' }
/** Today's reasons, made fresh each day from what is so; the one voicing the talks takes them in turn. */
export function invitesDay(w: World, M: MindState) {
  if (!M.life) return;
  const out: Invite[] = [], ep = (m: Mind, re: RegExp) => m.ep.slice().reverse().find((e) => re.test(e.txt));
  const add = (x: Invite) => { if (!out.some((y) => y.a === x.a || y.b === x.a || y.a === x.b || y.b === x.b)) out.push(x); };
  // a meeting they arranged takes place today
  for (const g of (M.meets ?? []).filter((x) => x.t === w.tick)) {
    // only if the other came too: one who waited alone has been let down, and that is told elsewhere
    const stood = (M.pledges ?? []).some((p) => p.by === g.b && p.to === g.a && p.end === w.tick && p.st !== 'kept' && (p.k === 'meet' || p.k === 'share'));
    const m = mindOf(w, g.a), e = m && ep(m, /kept my word/);
    if (stood || !m || !e || w.tick - e.t > 1) continue;
    const at = g.at, go = /^(walking|to pray|down to|gathering)/.test(at);
    add({ a: g.a, b: g.b, why: go ? `We said we would go ${at} together, and here we are.` : `We said we would meet at ${at}, and here we are.`, subj: g.at.replace(/^(to pray at |down to |to )/, ''), refs: [`e${e.id}`], k: 'meet' });
  }
  for (const m of M.minds) {
    const c = w.cById.get(m.id);
    if (!m.awake || !c || (w.tick + m.id) % 6 !== 0) continue;
    for (const [k, S] of Object.entries(m.soc)) {
      const o = +k, oc = w.cById.get(o);
      if (!oc || oc.home !== c.home || o === c.id) continue;
      if (S.st === 'courting' || S.st === 'drawn') { const e = ep(m, new RegExp(oc.name)); if (e) add({ a: m.id, b: o, why: S.st === 'courting' ? `I want to see ${oc.name} again.` : `I keep finding reasons to pass by ${oc.name}’s door.`, subj: 'the two of us', refs: [`e${e.id}`], k: 'court' }); }
      else if (S.rift && w.tick - S.rift.t > 10 && (m.psy?.p.patience ?? 0) + (m.psy?.p.empathy ?? 0) > 0.9) { const e = ep(m, new RegExp(oc.name)); if (e) add({ a: m.id, b: o, why: `I have not spoken to ${oc.name} since we quarrelled about ${S.rift.about}. It has gone on long enough.`, subj: S.rift.about, refs: [`e${e.id}`], k: 'mend' }); }
    }
    // an evening at a friend's: what is on their mind comes up
    const vis = m.life?.day.slots.find((s) => s.k === 'visit' && s.who !== undefined && s.who > 0);
    const VS = vis && m.soc[String(vis.who)];
    if (vis && VS && (VS.st === 'friend' || VS.st === 'close' || (VS.aff ?? 0) > 0.35)) {
      const e = m.ep.slice().reverse().find((x) => x.w > 0.3 && x.k !== 'talk' && w.tick - x.t < 10);
      if (e) add({ a: m.id, b: vis.who!, why: e.txt, subj: e.topic ? (TOPIC[e.topic]?.noun ?? 'the day') : 'the day', refs: [`e${e.id}`], k: 'visit' });
    }
    // something striking seen today: told to whoever is likeliest to care
    const struck = m.ep.slice(-6).reverse().find((e) => e.wonder && e.t === w.tick && e.w >= 0.5);
    if (struck) {
      const to = folkFor(w, m, c, struck.wonder!);
      if (to !== undefined) add({ a: m.id, b: to, why: struck.txt, subj: BENT[struck.wonder!].name, refs: [`e${struck.id}`], k: 'wonder' });
    }
    // what draws them, and someone known to share it: sought out now and then
    const H = heldBents(m)[0];
    if (H && (w.tick + m.id * 7) % 11 === 0) {
      const e = m.ep.slice().reverse().find((x) => x.wonder === H.k);
      const to = folkFor(w, m, c, H.k, true);
      if (e && to !== undefined) add({ a: m.id, b: to, why: `I have been thinking about ${BENT[H.k].name} again: ${e.txt}`, subj: BENT[H.k].name, refs: [`e${e.id}`], k: 'kindred' });
    }
    // a question carried a long while: taken to someone who might know, an old one or one who shares the bent
    const q = (m.asks ?? []).map((id) => (M.own ?? []).find((o) => o.id === id)).find((o) => o && o.st === 'open' && w.tick - o.t > 20 && (w.tick + o.id) % 17 === 0);
    if (q) {
      const k = bentIn(`${q.subj} ${q.txt}`), to = k !== undefined ? folkFor(w, m, c, k) : undefined;
      if (to !== undefined) add({ a: m.id, b: to, why: `I keep asking myself: ${q.txt}`, subj: q.subj, refs: [`v${q.id}`], k: 'ask' });
    }
    // a friend in mourning
    for (const [k, S] of Object.entries(m.soc)) { const om = mindOf(w, +k); if (om?.mourn && w.tick - om.mourn.t < 20 && (S.aff ?? 0) > 0.4) { const e = ep(m, /grieve|is dead|died/) ?? m.ep[m.ep.length - 1]; if (e) add({ a: m.id, b: +k, why: `${nameOf(w, +k)} has lost ${nameOf(w, om.mourn.who)}. I should go to them.`, subj: nameOf(w, om.mourn.who), refs: [`e${e.id}`], k: 'comfort' }); } }
    // a debt come due
    for (const p of M.pledges ?? []) if (p.k === 'repay' && p.to === m.id && p.st === 'open' && p.due - w.tick <= 3 && p.due >= w.tick) { const e = ep(m, /lent|repay|pay it back/i) ?? m.ep[m.ep.length - 1]; if (e) add({ a: m.id, b: p.by, why: `${nameOf(w, p.by)} owes me, and the day is nearly here.`, subj: 'what is owed', refs: [`e${e.id}`], k: 'owed' }); }
  }
  M.invites = out;
}

/** Whom to take something of a bent to: one known to share it first, then the old (for the past and stories), then a friend. */
function folkFor(w: World, m: Mind, c: Citizen, k: Interest, only = false): number | undefined {
  const s = w.sById.get(c.home), here = (s?._res ?? []).filter((o) => o.id !== c.id && !o._dead && m.soc[String(o.id)]?.st !== 'estranged' && mindOf(w, o.id)?.awake);
  const kin = here.find((o) => sharesBent(w, m, o.id, k));
  if (kin || only) return kin?.id;
  if (k === 'past' || k === 'stories') { const old = here.filter((o) => w.ageOf(o) > 55).sort((a, b) => w.ageOf(b) - w.ageOf(a))[0]; if (old) return old.id; }
  return here.filter((o) => (m.soc[String(o.id)]?.aff ?? 0) > 0.3 || [c.spouse, ...c.children, ...c.parents].includes(o.id)).sort((a, b) => (m.soc[String(b.id)]?.aff ?? 0) - (m.soc[String(a.id)]?.aff ?? 0))[0]?.id;
}

/** People gathered today, who could talk together: a town meeting, mourners, wedding guests, a
 *  family at table, a circle meeting. Each comes with their own reason to be there and their own
 *  side; the model voices the talk, and the simulation has already decided what was done. */
export interface Group { key: string; a: number; b: number; more: number[]; why: string; subj: string; scene: string; refs: string[]; gather?: number }
const SCENE: Record<GatherKind, (g: Gathering, w: World) => string> = {
  assembly: (g) => `The town has met over ${g.about}${g.decided ? `, and it was decided that ${PROPOSAL_TEXT[g.decided]}` : ''}. People are still standing about afterwards.`,
  funeral: (g) => `You are among those who have come to bury ${g.about}.`,
  wedding: (g) => `You are at the wedding of ${g.about}.`,
  meal: () => 'The household is at its evening meal.',
};
export function groupsToday(w: World, M: MindState): Group[] {
  if (!M.life) return [];
  const s = w.sById.get(M.set), out: Group[] = [];
  if (!s) return out;
  const free = (id: number) => { const b = body(w, M, id); return !!b && b.c.home === s.id && present(w, b.c, s) && w.ageOf(b.c) >= 12; };
  const refsOf = (id: number, re?: RegExp) => { const m = mindOf(w, id)!; const e = m.ep.slice().reverse().find((x) => x.t === w.tick && (!re || re.test(x.txt))) ?? m.ep.slice().reverse().find((x) => x.t === w.tick) ?? m.ep[m.ep.length - 1]; return e ? [`e${e.id}`] : []; };
  for (const g of M.gatherings ?? []) {
    if (g.t !== w.tick) continue;
    // the most respected speak first at a meeting; at the others, those closest to it
    const who = (g.votes ? g.votes.slice().sort((x, y) => y.w - x.w).map((v) => v.by) : g.who).filter(free);
    if (who.length < 3) continue;
    const mine = (id: number) => g.votes?.find((v) => v.by === id)?.for;
    const a = who[0], ma = mine(a);
    const why = g.k === 'assembly' ? `The town met over ${g.about}; I wanted that ${ma ? PROPOSAL_TEXT[ma] : 'something be done'}${g.decided && ma && ma !== g.decided ? ', and I was outvoted' : ''}.`
      : g.k === 'funeral' ? `We have buried ${g.about}.` : g.k === 'wedding' ? `${g.about} are wed today.` : g.lines.find((l) => l.who === a)?.txt ?? 'We are at table together.';
    out.push({ key: `g${g.id}`, a, b: who[1], more: who.slice(2, 6), why, subj: g.k === 'meal' ? 'the day' : g.about, scene: SCENE[g.k](g, w), refs: refsOf(a, new RegExp(g.about.split(' ')[0])), gather: g.id });
  }
  for (const x of M.circles ?? []) {
    if (x.ended !== undefined || x.met[x.met.length - 1] !== w.tick) continue;
    const who = [x.lead, ...x.members.filter((y) => y !== x.lead)].filter(free);
    if (who.length < 3) continue;
    // what they talk of is what one of them has lately seen or wondered about, not a set subject
    const seen = who.map((id) => ({ id, e: mindOf(w, id)!.ep.slice().reverse().find((e) => e.wonder && w.tick - e.t < 20 && e.t > (x.met[x.met.length - 2] ?? -1) && bentIn(e.txt, 1) === x.k) })).find((y) => y.e);
    const a = seen?.id ?? who[0];
    out.push({ key: `c${x.id}:${w.tick}`, a, b: who.find((y) => y !== a)!, more: who.filter((y) => y !== a).slice(1, 5), why: seen?.e ? `${seen.e.txt}. I want to tell the others.` : `We meet ${PLACE_OF[x.k]}, as we do, because ${BENT[x.k].name} draws us.`, subj: seen?.e ? phraseOf(seen.e.txt) : BENT[x.k].name, scene: `Your circle, ${x.name}, has met ${PLACE_OF[x.k]}.${x.held ? ` Most of you hold that ${x.held.replace(/^[A-Z]/, (c) => c.toLowerCase())}` : ''}`, refs: seen?.e ? [`e${seen.e.id}`] : refsOf(a) });
  }
  return out;
}
const PLACE_OF: Record<Interest, string> = { sky: 'out under the sky', creatures: 'out past the fields', land: 'up on the high ground', healing: 'at the house of one of you', people: 'by the well', making: 'at a workshop', music: 'by the fire', stories: 'by the fire', past: 'by the old stones', meaning: 'by the fire', numbers: 'at a doorstep', gods: 'at the shrine', justice: 'by the well', far: 'at the edge of town' };
const phraseOf = (t: string) => t.split(/[,;.]/)[0].split(' ').slice(0, 6).join(' ').toLowerCase();
