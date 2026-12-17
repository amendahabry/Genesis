// ─── The Living Mind: reflection, writing, and what a community comes to hold ─
// In quiet hours a person goes over what has happened to them and may come out of
// it changed. What enough people hold becomes a teaching with a name; two teachings
// about the same thing divide a town; those who can write leave what they thought to
// people they will never meet; and what has been proved in the fields can, when the
// people are ready for it, shorten the road to a discovery they are already seeking.
// Nothing here grants knowledge for having been said: only for having been tested.

import { clamp } from '../../core/util';
import type { World } from '../world';
import { DAYS_PER_YEAR, type Citizen, type EventCat } from '../types';
import { TECH_BY_ID } from '../tech';
import { AMBITION_TEXT, type AmbitionKind } from '../persona';
import { CAP, answer, conceive, dice, feel, fullName, hold, know, loreOf, mindOf, nameOf, openPlans, phrase, remember, settle, think } from './mind';
import { adopt, finish, isPlayer, literate, menu } from './intent';
import { persuade } from './talk';
import { capital, plain, stop } from './words';
import { HYP, TOPIC, leaning } from './topics';
import { ELDERS } from './types';
import type { Doc, Episode, Lore, Mind, MindState, Topic, ValueKey } from './types';

// ─── reflection ──────────────────────────────────────────────────────────────
/** Which value an experience speaks to: what went wrong is what comes to matter. */
const STIRS: Partial<Record<Topic, [ValueKey, ValueKey]>> = {
  death: ['family', 'family'], kin: ['family', 'family'], justice: ['fairness', 'honour'], rule: ['freedom', 'order'], riches: ['fairness', 'wealth'], gods: ['knowledge', 'faith'],
  war: ['order', 'honour'], hunger: ['order', 'family'], sickness: ['family', 'knowledge'], soil: ['knowledge', 'knowledge'], game: ['knowledge', 'freedom'], seasons: ['knowledge', 'knowledge'], strangers: ['order', 'freedom'],
};
/** What a hard year can do to what someone wants of life. */
const TURNS: Partial<Record<Topic, AmbitionKind>> = { death: 'family', hunger: 'peace', sickness: 'knowledge', war: 'peace', gods: 'faith', justice: 'peace' };

export function reflect(w: World, M: MindState, m: Mind, c: Citizen) {
  if (w.tick - m.mused < 45 || isPlayer(w, c)) return;
  if (!dice(M, (r) => r.chance(0.03 + c.traits.int * 0.03))) return;
  const since = m.ep.filter((e) => e.t > m.mused && e.w > 0.2).sort((a, b) => b.w * (0.4 + Math.abs(b.v)) - a.w * (0.4 + Math.abs(a.v))).slice(0, 3);
  m.mused = w.tick;
  if (!since.length) return;
  const e = since[0], topic = e.topic ?? 'kin';
  const st = STIRS[topic];
  let turned = '';
  if (st) { const k = e.v < 0 ? st[0] : st[1]; m.val[k] = clamp(m.val[k] + 0.05 * e.w, 0.02, 0.98); turned = k; }
  // what is long over weighs less once it has been looked at
  for (const k of ['sorrow', 'anger', 'fear', 'shame'] as const) m.emo[k] *= 0.85;
  let txt = musing(M, m, e, topic, turned);
  // a blow hard enough can change what a person wants
  const want = TURNS[topic];
  if (want && e.v < -0.5 && e.w > 0.75 && c.ambition && !c.ambition.done && c.ambition.k !== want && dice(M, (r) => r.chance(0.25))) {
    const old = AMBITION_TEXT[c.ambition.k as AmbitionKind];
    c.ambition = { k: want, since: w.tick };
    w.hist(c, `No longer longed ${old}, but ${AMBITION_TEXT[want]}, after: ${e.txt.replace(/\.$/, '')}`);
    txt = `I used to want ${old}. Since then it seems a small thing. Now I want ${AMBITION_TEXT[want]}.`;
  }
  m.refl.push({ t: w.tick, txt, by: 'rules', from: since.map((x) => x.id) });
  if (m.refl.length > CAP.refl) m.refl.shift();
  think(w, M, m, 'reflection', txt, topic);
  // an old question nobody could answer: some give it up, some find an answer of their own
  for (const q of m.qs) {
    if (q.st !== 'open') continue;
    if (w.tick - q.t > 200 && c.traits.cur < 0.5) { settle(w, m, q.topic, undefined, 'dropped'); continue; }
    const a = answer(M, m, q.topic, 0.62);
    if (a) { settle(w, m, q.topic, a.l.id); continue; }
    if ((q.asked.length >= 2 || w.tick - q.t > 90) && dice(M, (r) => r.chance(0.25 + c.traits.int * 0.5))) {
      const h = dice(M, (r) => r.weighted(TOPIC[q.topic].hyps, (x) => Math.max(0.04, 0.35 + leaning(c, m, x))));
      if (h) conceive(w, M, m, `${q.topic}.${h.id}`, clamp(0.5 + leaning(c, m, h) * 0.6, 0.4, 0.75));
    }
    break;
  }
  // and from what they have come to think, something to do
  if (openPlans(m).length < 3 && dice(M, (r) => r.chance(0.35 + c.traits.amb * 0.3))) {
    const list = menu(w, M, m, c);
    const x = list.length ? dice(M, (r) => r.weighted(list, (y) => WANT(c, m, y.k))) : undefined;
    if (x) adopt(w, M, m, c, x);
  }
}
/** How much a kind of undertaking draws this person. */
function WANT(c: Citizen, m: Mind, k: string): number {
  const t = c.traits;
  switch (k) {
    case 'rest': case 'spare': case 'tally': case 'watch': return 0.3 + t.cur * 1.6 + m.val.knowledge;
    case 'seek': return 0.4 + t.cur + t.soc * 0.5;
    case 'store': return c.fear === 'hunger' ? 1.4 : 0.35;
    case 'mend': return t.kind * 1.2;
    case 'help': return t.kind * 1.4 + m.val.fairness * 0.5;
    case 'pray': return m.val.faith * 1.3 + m.emo.fear;
    case 'write': return 0.2 + t.int + m.val.knowledge * 0.6;
    case 'leave': return m.val.freedom * 0.4;
    default: return 0.4;
  }
}

function musing(M: MindState, m: Mind, e: Episode, topic: Topic, turned: string): string {
  const ev = stop(e.txt);
  const close: Record<string, string[]> = {
    family: ['In the end there are only a few people who matter.', 'I should go home earlier.'], freedom: ['No one should have the whole of another person’s life in their hand.', 'I do not like being told that it must be so.'],
    order: ['It would go better if each of us kept to what was agreed.', 'Someone has to see that things are ready before they are needed.'], faith: ['I felt, for a moment, that I was not alone in it.', 'I gave thanks, and meant it.'],
    knowledge: ['There is a reason for it. There is always a reason.', 'I would sooner know than be comforted.'], wealth: ['I would like never to have to ask anyone for anything.', 'Coins do not mend it, but they keep the rain out.'],
    honour: ['I want to be able to look back on how I stood.', 'People remember who stayed.'], fairness: ['It should not fall on the same people each time.', 'It was not right, and everybody knew it was not right.'],
  };
  const lead = e.v < -0.2 ? phrase(M, 'm.bad', ['I keep going back to it.', 'It still wakes me.', 'I have stopped telling people about it, but I have not stopped thinking about it.'])
    : e.v > 0.3 ? phrase(M, 'm.good', ['I find I am smiling at nothing.', 'I want to keep this one.', 'Not everything goes wrong.'])
    : phrase(M, 'm.mid', ['I have been turning it over.', 'A small thing, perhaps, and yet.', 'I did not think it would stay with me.']);
  void m; void topic;
  return `${ev} ${lead}${turned ? ` ${phrase(M, `m.${turned}`, close[turned])}` : ''}`;
}

// ─── writing and reading ─────────────────────────────────────────────────────
export function letters(w: World, M: MindState, m: Mind, c: Citizen) {
  if (isPlayer(w, c)) return;
  for (const p of openPlans(m)) {
    if (p.k === 'write' && w.tick - p.t >= 8) {
      if (!literate(w, c)) { finish(w, M, m, p, 'dropped', 'I have not the letters for it'); continue; }
      const d = compose(w, M, m, c);
      p.doc = d.id;
      finish(w, M, m, p, 'done', `I have written it down, and called it “${d.title}”`, 0.4);
    } else if (p.k === 'read' && w.tick - p.t >= 4) {
      const d = M.docs.find((x) => x.id === p.doc);
      if (!d || !literate(w, c)) { finish(w, M, m, p, 'dropped', 'I could not read it'); continue; }
      study(w, M, m, c, d);
      finish(w, M, m, p, 'done', `I have read “${d.title}”, which ${d.nm} wrote`, 0.2);
    }
  }
  if ((w.tick + c.id) % 20 || !literate(w, c)) return;
  // of what lies unread: someone they trust, a subject they care for, something new, something others speak of
  let d: Doc | undefined, top = -1;
  for (const x of M.docs) {
    if (x.set !== c.home || x.by === c.id || x.read.includes(c.id)) continue;
    const topic = loreOf(M, x.lore[0])?.topic;
    const v = (m.soc[x.by]?.trust ?? 0.4) + (topic ? m.love[topic] ?? 0 : 0) * 0.6 + Math.max(0, 1 - (w.tick - x.t) / (DAYS_PER_YEAR * 4)) * 0.6 + Math.min(4, x.read.length) * 0.08;
    if (v > top) { top = v; d = x; }
  }
  if (d && dice(M, (r) => r.chance(0.1 + c.traits.cur * 0.3))) { adopt(w, M, m, c, { k: 'read', doc: d.id, who: d.by, why: `${d.nm} left it for whoever would read it`, topic: loreOf(M, d.lore[0])?.topic }); return; }
  const own = M.docs.filter((x) => x.by === c.id);
  if (own.length < 6 && (!own.length || w.tick - own[own.length - 1].t > DAYS_PER_YEAR) && dice(M, (r) => r.chance(0.02 + m.val.knowledge * 0.06))) adopt(w, M, m, c, { k: 'write', why: 'so that it is not lost with me', topic: 'kin' });
}

function compose(w: World, M: MindState, m: Mind, c: Citizen): Doc {
  const firm = m.know.map((b) => ({ b, l: loreOf(M, b.i)! })).filter((x) => x.l?.k === 'idea' && x.b.c > 0.7 && !M.docs.some((d) => d.by === c.id && d.k === 'treatise' && d.lore[0] === x.l.id)).sort((a, b) => (b.b.how === 'tested' ? 1 : 0) + b.b.c - (a.b.how === 'tested' ? 1 : 0) - a.b.c)[0];
  const year = w.year;
  let d: Omit<Doc, 'id'>;
  const base = { by: c.id, nm: `${c.name} ${c.surname}`, t: w.tick, set: c.home, read: [], voice: 'rules' as const };
  if (firm && (firm.b.how === 'tested' || c.traits.int > 0.55)) {
    const rival = m.know.map((b) => ({ b, l: loreOf(M, b.i)! })).find((x) => x.l?.k === 'idea' && x.l.topic === firm.l.topic && x.l.key !== firm.l.key);
    const from = firm.b.from !== undefined ? ` I first had it from ${nameOf(w, firm.b.from)}.` : '';
    d = { ...base, k: 'treatise', title: `On ${TOPIC[firm.l.topic].noun}`, lore: [firm.l.id], txt: `I, ${c.name}, set this down in the year ${year}. I hold that ${firm.l.txt}.${from} ${firm.b.note ? stop(capital(firm.b.note)) : 'I have not proved it, and I say so.'}${rival ? ` There are those who say that ${rival.l.txt}. I have listened to them.` : ''} Whoever reads this should try it for themselves.` };
  } else {
    const best = m.ep.slice().sort((a, b) => b.w * (0.5 + Math.abs(b.v)) - a.w * (0.5 + Math.abs(a.v))).slice(0, 3).sort((a, b) => a.t - b.t);
    const last = m.refl[m.refl.length - 1];
    d = { ...base, k: 'journal', title: `The days of ${c.name}`, lore: best.map((e) => e.lore).filter((x): x is number => x !== undefined), txt: `${best.map((e) => `In the ${w.dateStr(e.t).toLowerCase()}: ${stop(e.txt)}`).join(' ')} ${last ? last.txt : 'I do not know who will read this.'}` };
  }
  const n = M.docs.filter((x) => x.title === d.title).length;
  if (n) d.title += n === 1 ? ', again' : `, a ${['third', 'fourth', 'fifth', 'sixth'][n - 2] ?? 'further'} time`;
  const doc: Doc = { id: M.next++, ...d };
  M.docs.push(doc);
  // what no one opens is lost first, the oldest of it before the rest; never the page just written
  if (M.docs.length > CAP.docs) { let k = 0; for (let i = 1; i < M.docs.length - 1; i++) if (M.docs[i].read.length < M.docs[k].read.length) k = i; M.docs.splice(k, 1); }
  const first = M.docs.length === 1;
  const e = w.log('discovery', first ? 3 : 2, `${c.name} ${c.surname} wrote “${doc.title}”${first ? ', the first writing anyone in the town had left for others' : ''}.`, { cit: c.id, set: c.home });
  e.mind = true;
  return doc;
}

function study(w: World, M: MindState, m: Mind, c: Citizen, d: Doc) {
  d.read.push(c.id);
  for (const id of d.lore) {
    const l = loreOf(M, id);
    if (!l) continue;
    if (l.k === 'idea') {
      const bl = mindOf(w, d.by)?.know.find((b) => b.i === id);
      const had = know(m, id);
      persuade(w, M, d.by, { c, m }, l, 'read', bl?.c ?? 0.8);
      const now = know(m, id) ?? m.know.find((b) => loreOf(M, b.i)?.key === l.key);
      if (now && !had) { now.how = 'read'; now.from = d.by; }
      const p = l.pass[l.pass.length - 1]; if (p && p.to === c.id && p.t === w.tick) p.how = 'read';
    } else if (!know(m, id)) { hold(w, m, l, 0.7, 'read', d.by); l.pass.push({ t: w.tick, from: d.by, to: c.id, how: 'read' }); l.told++; }
  }
  feel(m, 'wonder', 0.15);
  remember(w, M, m, { k: 'deed', txt: `I read what ${d.nm} wrote: “${d.title}”`, v: 0.2, w: 0.4, who: [d.by], topic: loreOf(M, d.lore[0])?.topic });
}

// ─── what the community holds ────────────────────────────────────────────────
const CAT: Record<string, EventCat> = { nature: 'discovery', faith: 'religion', politics: 'politics', thought: 'social' };
/** The awake minds that hold an idea, in whichever version. */
export function holders(M: MindState, key: string, min = 0.55): Mind[] {
  return M.minds.filter((m) => m.awake && m.know.some((b) => b.c >= min && loreOf(M, b.i)?.key === key));
}

export function culture(w: World, M: MindState) {
  const awake = M.minds.filter((m) => m.awake).length;
  const s = w.sById.get(M.set);
  if (!s || awake < 4) return;
  const f = w.fById.get(s.faction);
  const need = Math.max(4, Math.ceil(awake * 0.25));
  const common = new Map<Topic, Lore[]>();
  const record = (cat: EventCat, imp: number, txt: string, cit?: number) => { w.log(cat, imp, txt, { set: s.id, fac: s.faction, cit }).mind = true; };
  for (const l of M.lore) {
    if (l.k !== 'idea' || l.parent !== undefined) continue;
    const { h } = HYP.get(l.key)!;
    const H = holders(M, l.key);
    l.hold = H.length;
    if (H.length >= 3) { const a = common.get(l.topic) ?? []; a.push(l); common.set(l.topic, a); }
    if (H.length >= need && l.rose === undefined && l.told >= 3) {
      l.rose = w.tick; l.school = h.school; l.faded = undefined;
      const who = l.by > 0 ? ` It is traced to ${fullName(w, l.by)}.` : ' No one can say who said it first.';
      record(CAT[h.kind], 3, `${capital(h.school)} of ${s.name}: ${H.length} people now hold that ${l.txt}.${who}`, l.by > 0 ? l.by : undefined);
    } else if (l.rose !== undefined && l.faded === undefined && H.length <= 1 && w.tick - l.rose > DAYS_PER_YEAR / 2) {
      l.faded = w.tick;
      record(CAT[h.kind], 3, `Hardly anyone in ${s.name} still holds that ${l.txt}. ${capital(h.school)} are no more.`);
    } else if (l.faded !== undefined && H.length >= need) { l.faded = undefined; record(CAT[h.kind], 3, `${capital(h.school)} of ${s.name} are heard again: ${h.short}.`); }
    // a teaching held by many slowly bends the ways of the people, by no more than a tenth all told
    if (l.rose !== undefined && l.faded === undefined && h.culture && f) {
      const share = (H.length / awake) * Math.min(1, (s._pop ?? 0) / Math.max(1, f._pop ?? 1));
      for (const k in h.culture) {
        const d = h.culture[k as keyof typeof h.culture]! * 0.0015 * share;
        const key = `drift:${f.id}:${k}`, done = M.used[key] ?? 0;
        if (Math.abs(done + d) > 0.1) continue;
        M.used[key] = done + d;
        const cu = f.culture as unknown as Record<string, number>;
        cu[k] = clamp(cu[k] + d, 0, 1);
      }
    }
    insight(w, M, l, H, record);
  }
  for (const [topic, ls] of common) {
    if (ls.length < 2) continue;
    const [x, y] = ls.sort((a, b) => (b.hold ?? 0) - (a.hold ?? 0) || a.id - b.id);
    const key = [x.key, y.key].sort().join('|');
    if ((y.hold ?? 0) < Math.max(3, awake * 0.15) || M.split.includes(key)) continue;
    M.split.push(key);
    record(CAT[HYP.get(x.key)!.h.kind], 3, `${s.name} is divided over ${TOPIC[topic].noun}. Some hold that ${x.txt}; others, that ${y.txt}.`);
  }
}

/**
 * Proof shortens the road. If an idea has been tested here, and others accept it, and the
 * people are at this moment seeking a discovery it bears on (so every earlier step is already
 * theirs), their work moves ahead once, by 6% of its cost. It never grants the discovery.
 */
function insight(w: World, M: MindState, l: Lore, H: Mind[], record: (cat: EventCat, imp: number, txt: string, cit?: number) => void) {
  const { h } = HYP.get(l.key)!;
  const s = w.sById.get(M.set)!, f = w.fById.get(s.faction);
  if (!h.tech || !f || H.length < 3) return;
  const t = f.research.tech;
  if (!t || !h.tech.includes(t) || f.techs.includes(t) || M.proven.includes(`${f.id}:${l.key}`)) return;
  if (!TECH_BY_ID[t].req.every((r) => f.techs.includes(r))) return;
  const prover = H.find((m) => m.know.some((b) => b.c > 0.75 && (b.how === 'tested' || b.how === 'saw') && loreOf(M, b.i)?.key === l.key));
  if (!prover) return;
  M.proven.push(`${f.id}:${l.key}`);
  f.research.progress += TECH_BY_ID[t].cost * 0.06;
  M.n.insights++;
  const p = w.cById.get(prover.id);
  if (p) p.renown += 4;
  record('discovery', 3, `What ${fullName(w, prover.id)} showed in ${s.name}, that ${h.short}, has brought the ${f.name} closer to ${TECH_BY_ID[t].name}.`, prover.id);
}

/** The life of an idea, for the archive: where it began, who carried it, how it changed. */
export function lineage(w: World, M: MindState, l: Lore): { t: number; txt: string }[] {
  const out: { t: number; txt: string }[] = [];
  out.push({ t: l.t, txt: l.by === ELDERS ? 'Handed down from before anyone living' : l.k === 'idea' ? `First thought of by ${fullName(w, l.by)}` : `First told by ${fullName(w, l.by)}` });
  for (const p of l.pass) out.push({ t: p.t, txt: p.how === 'raised' ? `${nameOf(w, p.to)} was raised on it by ${nameOf(w, p.from)}` : p.how === 'read' ? `${nameOf(w, p.to)} read it in ${nameOf(w, p.from)}’s writing` : `${nameOf(w, p.from)} told ${nameOf(w, p.to)}` });
  for (const v of M.lore) if (v.parent === l.id) out.push({ t: v.k === 'event' ? (v.pass[0]?.t ?? v.t) : v.t, txt: `Changed in ${nameOf(w, v.by)}’s telling: “${capital(plain(v))}”` });
  if (l.rose !== undefined) out.push({ t: l.rose, txt: `Became a common teaching: ${l.school}` });
  if (l.faded !== undefined) out.push({ t: l.faded, txt: 'Passed out of common belief' });
  return out.sort((a, b) => a.t - b.t);
}
