// ─── The Living Mind: a person's day ─────────────────────────────────────────
// The world counts whole days; this says what each thinking person does with theirs.
// Every morning a day is laid out from their needs, their work, the people they have
// and the habits they have formed. The hours matter: time with family draws people
// closer, practice teaches, rest mends. Habits change when a person resolves to change
// them. Experiments of their own are run here too: one thing done, one thing gauged, a
// fair reckoning at the end. All of it works with no language model.

import { bond } from './bonds';
import { aimWeight } from './ambitions';
import { clamp } from '../../core/util';
import type { World } from '../world';
import type { Citizen } from '../types';
import { adjustRel } from '../citizens';
import { PROF_SKILL } from '../persona';
import { setWorkTile } from '../economy';
import { dice, feel, loreOf, mindOf, nameOf, remember, think, trustMove } from './mind';
import { bestOther, isPlayer } from './intent';
import { landAt, present } from './perceive';
import { BENT, bentOf, feed, heldBents, sharesBent, type Interest } from './awaken';
import { DAYS_PER_YEAR } from '../types';
import { ACTIVITIES, type Activity, type Gauge, type Life, type Mind, type MindState, type Slot, type Trial } from './types';

export const ACT_TEXT: Record<Activity, string> = { family: 'time with my family', visit: 'visiting others', practice: 'practising my trade', wander: 'walking out and looking at things', pray: 'praying', rest: 'resting', reflect: 'sitting and thinking', work: 'working late' , gaze: 'watching the sky', pursue: 'what draws me', teach: 'teaching the young ones' };

export function lifeOf(c: Citizen, m: Mind): Life {
  if (m.life) return m.life;
  const t = c.traits;
  m.life = {
    hab: { family: 0.5 + t.kind * 0.8 + (c.likes === 'family' ? 0.5 : 0), visit: 0.2 + t.soc, practice: 0.1 + t.amb * 0.6, wander: 0.1 + t.cur * 0.7, pray: 0.05 + t.pie * 0.6, rest: 0.4 + (1 - t.amb) * 0.3, reflect: 0.1 + t.int * 0.5, work: 0.1 + t.amb * 0.4, gaze: 0.04 + t.cur * 0.15, pursue: 0.05, teach: 0.1 + t.kind * 0.2 },
    day: { t: -1, slots: [] }, turns: [],
  };
  return m.life;
}

const kinHere = (w: World, c: Citizen) => [c.spouse, ...c.children, ...c.parents].filter((id) => id >= 0 && w.cById.get(id)?.home === c.home);

/** Lay out today. Free hours go to what the person leans to, what they need, and what they have resolved. */
/** Someone in town who shares a bent and is known to: they pursue it together, sometimes. */
function kindred(w: World, m: Mind, c: Citizen, k: Interest): number | undefined {
  const s = w.sById.get(c.home);
  const o = (s?._res ?? []).filter((o) => o.id !== c.id && sharesBent(w, m, o.id, k) && m.soc[String(o.id)]?.st !== 'estranged').sort((a, b) => (c.rel.get(b.id) ?? 0) - (c.rel.get(a.id) ?? 0))[0];
  return o && (w.tick + c.id) % 3 !== 0 ? o.id : undefined;
}

export function layDay(w: World, M: MindState, m: Mind, c: Citizen): Slot[] {
  const L = lifeOf(c, m), s = w.sById.get(c.home), out: Slot[] = [];
  for (const a of ACTIVITIES) L.hab[a] ??= a === 'gaze' ? 0.04 + c.traits.cur * 0.15 : a === 'teach' ? 0.1 + c.traits.kind * 0.2 : 0.05; // lives from before these were ways to spend an evening
  const held = heldBents(m), young = [...c.children].filter((id) => { const k = w.cById.get(id); return k && k.home === c.home && w.tick - k.born < DAYS_PER_YEAR * 14 && w.tick - k.born > DAYS_PER_YEAR * 4; });
  const ill = c.disease > 0 || c.health < 0.35, late = dice(M, (r) => r.next());
  const up = 5.5 + (1 - c.traits.amb) * 1.5 + late * 0.5 + (ill ? 1.5 : 0);
  const kin = kinHere(w, c), works = c.prof !== 'child' && c.prof !== 'idle' && c.prof !== 'elder';
  out.push({ h: up, k: 'wake', txt: ill ? 'wakes unwell' : 'wakes' }, { h: up + 0.4, k: 'eat', txt: c.hunger > 0.35 ? 'eats what little there is' : kin.length ? 'eats with the household' : 'eats alone' });
  const trial = m.trials?.find((x) => x.st === 'doing' && x.did !== 'watch' && x.did !== 'fallow');
  const pick = (not: Set<Activity>): Activity => {
    const ws = ACTIVITIES.filter((a) => !not.has(a)).map((a) => {
      let v = L.hab[a] * aimWeight(m, a);
      if (a === 'family' && !kin.length) v = 0;
      if (a === 'rest') v *= ill ? 4 : c.health < 0.6 ? 1.8 : 1;
      if (a === 'visit') v *= (m.emo.sorrow > 0.3 || m.emo.joy > 0.5 ? 1.5 : 1) * (0.6 + (m.psy?.p.belong ?? 0.4));
      // grief keeps a person at home, at prayer and with their thoughts
      if (m.mourn) v *= a === 'reflect' || a === 'pray' || a === 'family' ? 2 : a === 'visit' || a === 'wander' ? 0.5 : 1;
      if (a === 'pray') v *= 1 + m.emo.fear * 1.5;
      if (a === 'wander') v *= ill || w.seasonIdx === 3 ? 0.4 : 1;
      if ((a === 'work' || a === 'practice') && !works) v = 0;
      // what draws them claims their free hours, more the stronger it is
      if (a === 'pursue') v = held.length ? v + held[0].v * 1.6 + (held[1]?.v ?? 0) * 0.6 : 0;
      if (a === 'gaze') v *= 1 + (bentOf(m, 'sky')?.v ?? 0) * 4 + (w.seasonIdx === 3 ? -0.5 : 0);
      if (a === 'teach') v = young.length && c.prof !== 'child' ? v * (1 + (m.psy?.p.empathy ?? 0.4)) : 0;
      return [a, v] as const;
    });
    return dice(M, (r) => r.weighted(ws, (x) => Math.max(0.0001, x[1])))![0];
  };
  const visitee = (): number | undefined => {
    if (trial?.did === 'visit' && trial.who !== undefined) return trial.who;
    if (L.to !== undefined && (L.toUntil ?? 0) > w.tick && w.cById.get(L.to)?.home === c.home) return L.to;
    // no one goes to see someone they are not speaking to; the one they are courting, they go to see often
    const S = (o: number) => m.soc[String(o)], near = (o: number) => (S(o)?.st === 'courting' || S(o)?.st === 'drawn' ? 40 : S(o)?.st === 'close' ? 15 : 0) + Math.max(0, (S(o)?.aff ?? 0) * 20);
    const opts = (s?._res ?? []).filter((o) => o.id !== c.id && !kin.includes(o.id) && (c.rel.get(o.id) ?? 0) > 0 && S(o.id)?.st !== 'estranged');
    return opts.length ? dice(M, (r) => r.weighted(opts, (o) => 5 + (c.rel.get(o.id) ?? 0) + near(o.id)))?.id : undefined;
  };
  const put = (h: number, a: Activity) => {
    let who = a === 'visit' ? visitee() : a === 'teach' ? dice(M, (r) => r.pick(young)) : undefined;
    if (a === 'visit' && who === undefined) a = 'wander';
    // a bent is pursued, if they have one; with someone who shares it, if they know of one nearby
    const bent = a === 'pursue' ? dice(M, (r) => r.weighted(held.slice(0, 2), (b) => b.v))?.k : undefined;
    if (a === 'pursue' && !bent) a = 'reflect';
    if (bent) who = kindred(w, m, c, bent);
    out.push({ h, k: a, who, bent, txt: bent ? `${BENT[bent].doing}${who !== undefined ? ` with ${nameOf(w, who)}` : ''}` : doing(w, c, a, who) });
  };
  const used = new Set<Activity>();
  if (works && !ill) {
    out.push({ h: up + 1, k: 'work', txt: workText(c) }, { h: 12, k: 'eat', txt: 'stops to eat' }, { h: 12.6, k: 'work', txt: workText(c) });
  } else { const a = ill ? 'rest' : pick(used); used.add(a); put(up + 1, a); out.push({ h: 12, k: 'eat', txt: 'stops to eat' }); const b = ill ? 'rest' : pick(used); used.add(b); put(12.6, b); }
  // what was resolved lately is kept to on most evenings; later it is only a habit among others
  const vow = L.turns.filter((x) => x.more && w.tick - x.t < 25 && !(x.k === 'family' && !kin.length) && !(x.k === 'visit' && (x.who === undefined || w.cById.get(x.who)?.home !== c.home))).pop();
  const keeps = !!vow && !ill && dice(M, (r) => r.next()) < 0.7;
  const first = trial ? (trial.did as Activity) : keeps ? vow.k : pick(used);
  used.add(first);
  put(16.5, first);
  out.push({ h: 18.5, k: 'eat', txt: kin.length ? 'shares the evening meal' : 'eats the evening meal alone' });
  used.delete('family');
  put(19.2, pick(used));
  out.push({ h: 21 + c.traits.cur * 0.8, k: 'sleep', txt: 'sleeps' });
  return out.sort((a, b) => a.h - b.h);
}
const WORK: Record<string, string> = { farmer: 'works the field', fisher: 'fishes', hunter: 'hunts', woodcutter: 'cuts wood', miner: 'digs stone', craftsman: 'works at the bench', merchant: 'sees to trade', scholar: 'studies', soldier: 'drills', priest: 'tends the shrine' };
const workText = (c: Citizen) => WORK[c.prof] ?? 'does what needs doing';
function doing(w: World, c: Citizen, a: Activity, who?: number): string {
  switch (a) {
    case 'family': return 'sits with the family';
    case 'visit': return `visits ${nameOf(w, who!)}`;
    case 'practice': return 'practises the trade alone';
    case 'wander': return w.seasonIdx === 3 ? 'walks out into the cold' : 'walks out past the last houses';
    case 'pray': return 'prays';
    case 'rest': return 'rests';
    case 'reflect': return 'sits and thinks';
    case 'work': return c.prof === 'farmer' ? 'goes back to the field until dark' : 'works on until dark';
    case 'gaze': return 'sits out watching the sky';
    case 'pursue': return 'goes off on their own';
    case 'teach': return `teaches ${who !== undefined ? nameOf(w, who) : 'the young ones'}`;
  }
}

/** What the day's hours do to a person. Small, and by the world's own measures. */
export function spend(w: World, m: Mind, c: Citizen) {
  const S = m.life!.day.slots;
  for (let i = 0; i < S.length; i++) {
    const x = S[i], hrs = Math.min(5, (S[i + 1]?.h ?? 24) - x.h);
    if (x.k === 'work' && x.h > 15) { const k = PROF_SKILL[c.prof]; if (k) c.skills[k] = Math.min(100, c.skills[k] + 0.02 * hrs); c.health = Math.max(0.05, c.health - 0.0008 * hrs); continue; }
    switch (x.k) {
      case 'family': for (const id of kinHere(w, c)) { const o = w.cById.get(id)!; adjustRel(c, id, 0.15 * hrs); adjustRel(o, c.id, 0.15 * hrs); } feel(m, 'joy', 0.015 * hrs); m.emo.sorrow *= 1 - 0.01 * hrs; c.happy = clamp(c.happy + 0.0015 * hrs, 0, 1); break;
      case 'visit': {
        const o = x.who !== undefined ? w.cById.get(x.who) : undefined;
        if (!o || o.home !== c.home) break;
        adjustRel(c, o.id, 0.3 * hrs); adjustRel(o, c.id, 0.3 * hrs); feel(m, 'joy', 0.02 * hrs); c.happy = clamp(c.happy + 0.0015 * hrs, 0, 1);
        const om = mindOf(w, o.id); if (om) trustMove(w, om, c.id, 0.002 * hrs); trustMove(w, m, o.id, 0.002 * hrs); break;
      }
      case 'practice': { const k = PROF_SKILL[c.prof]; if (k) c.skills[k] = Math.min(100, c.skills[k] + 0.03 * hrs * (0.5 + c.traits.int)); break; }
      case 'wander': feel(m, 'wonder', 0.02 * hrs); m.emo.anger *= 1 - 0.01 * hrs; break;
      case 'pray': if (c.religion >= 0) c.faith = Math.min(1, c.faith + 0.001 * hrs); m.emo.fear *= 1 - 0.02 * hrs; break;
      case 'rest': c.health = Math.min(1, c.health + 0.0012 * hrs); break;
      case 'reflect': m.emo.anger *= 1 - 0.015 * hrs; m.emo.shame *= 1 - 0.015 * hrs; break;
      case 'gaze': feel(m, 'wonder', 0.025 * hrs); m.emo.fear *= 1 - 0.01 * hrs; break;
      case 'pursue': feel(m, 'wonder', 0.02 * hrs); feel(m, 'joy', 0.01 * hrs); c.happy = clamp(c.happy + 0.001 * hrs, 0, 1); if (x.bent === 'making' && c.skills.craft !== undefined) c.skills.craft = Math.min(100, c.skills.craft + 0.02 * hrs); if (x.bent === 'healing' || x.bent === 'stories' || x.bent === 'past' || x.bent === 'numbers') c.skills.lore = Math.min(100, c.skills.lore + 0.015 * hrs); if (x.who !== undefined && x.bent) { adjustRel(c, x.who, 0.25 * hrs); const o = w.cById.get(x.who), om = mindOf(w, x.who); if (o) adjustRel(o, c.id, 0.25 * hrs); for (const [p, q] of [[m, x.who], [om, c.id]] as const) { const S = p?.soc[String(q)]; if (S) { const W = (S.with ??= {}); W[x.bent] = (W[x.bent] ?? 0) + 1; } } } break;
      case 'teach': { const k = x.who !== undefined ? w.cById.get(x.who) : undefined; if (k && k.home === c.home) { const sk = PROF_SKILL[c.prof]; if (sk) k.skills[sk] = Math.min(100, k.skills[sk] + 0.03 * hrs * (c.skills[sk] / 100)); k.skills.lore = Math.min(100, k.skills.lore + 0.01 * hrs); adjustRel(c, k.id, 0.2 * hrs); adjustRel(k, c.id, 0.2 * hrs); const km = mindOf(w, k.id), H = heldBents(m)[0];
        // a child who does not yet think for themselves keeps it until they do
        if (!km && w.ext.mind && (H || (m.views ?? []).some((v) => v.c > 0.6))) { const Y = (w.ext.mind.young ??= {}), y = (Y[k.id] ??= { b: [], v: [] }); if (H) { const b = y.b.find((x) => x[0] === H.k && x[2] === c.id); if (b) b[1] = Math.min(1, b[1] + 0.02 * hrs); else if (y.b.length < 6) y.b.push([H.k, 0.02 * hrs, c.id]); } const f = (m.views ?? []).filter((v) => v.c > 0.6).sort((a, b) => b.c - a.c)[0]; if (f && (w.tick + c.id + k.id) % 4 === 0 && !y.v.some((x) => x[0] === f.i) && y.v.length < 6) y.v.push([f.i, c.id]); if (Object.keys(Y).length > 150) for (const id of Object.keys(Y)) if (!w.cById.has(+id)) delete Y[id]; }
        if (km && H && w.ext.mind) feed(w, w.ext.mind, km, k, H.k, 0.3, undefined, `${c.name} showed me ${BENT[H.k].name}`);
        // and, now and then, what they hold: a child takes it on as far as they trust the one teaching, and may grow out of it
        const M = w.ext.mind, mine = M && km ? (m.views ?? []).filter((v) => v.c > 0.6 && !km.views?.some((z) => z.i === v.i)).sort((a, b) => b.c - a.c)[0] : undefined;
        if (M && km && mine && (w.tick + c.id + k.id) % 4 === 0) { const o = M.own?.find((x) => x.id === mine.i); if (o) { sway(w, M, km, o.id, 0.35, `${c.name} taught me so`, 'told', c.id); o.pass.push({ t: w.tick, from: c.id, to: k.id, how: 'taught' }); } } } feel(m, 'joy', 0.01 * hrs); break; }
    }
  }
}

/** A person decides to give more or less of their time to something. */
export function turnHabit(w: World, M: MindState, m: Mind, c: Citizen, k: Activity, more: boolean, why: string, conv?: number, who?: number): string | undefined {
  const L = lifeOf(c, m);
  if (k === 'family' && !kinHere(w, c).length) return 'they have no family here';
  if (k === 'visit' && more && (who === undefined || w.cById.get(who)?.home !== c.home || who === c.id)) return 'there is no one of that name to visit';
  if (L.turns.some((x) => x.k === k && x.who === who && w.tick - x.t < 12)) return 'they resolved that only lately';
  L.hab[k] = clamp(more ? L.hab[k] * 1.6 + 0.35 : L.hab[k] * 0.45, 0.02, 3);
  if (k === 'visit' && more) { L.to = who; L.toUntil = w.tick + 40; }
  L.turns.push({ t: w.tick, k, more, why, conv, who });
  if (L.turns.length > 20) L.turns.shift();
  think(w, M, m, 'intent', `I will give ${more ? 'more' : 'less'} of my time to ${k === 'visit' && who !== undefined ? `seeing ${nameOf(w, who)}` : ACT_TEXT[k]}.`);
  return undefined;
}

// ─── gauging ─────────────────────────────────────────────────────────────────
export const GAUGE_TEXT: Record<Gauge, string> = { land: 'how rich the land I work is', price: 'what food costs at the market', stores: 'how full the town’s stores are', sick: 'how many lie sick', belly: 'how well I eat', body: 'how strong I feel', spirits: 'how my spirits are', skill: 'how good I am at my trade', warmth: 'how warmly they treat me' };
export function gauge(w: World, c: Citizen, g: Gauge, x: { who?: number; tile?: number }): number | undefined {
  const s = w.sById.get(c.home);
  if (!s) return undefined;
  switch (g) {
    case 'land': { const t = x.tile ?? c.workTile; return (c.prof === 'farmer' || c.prof === 'hunter' || c.prof === 'woodcutter') && t >= 0 ? landAt(w, c.prof, t) : undefined; }
    case 'price': return s.price.food;
    case 'stores': return s.stock.food / Math.max(1, s._pop ?? 1);
    case 'sick': return (s._res ?? []).filter((o) => o.disease).length;
    case 'belly': return 1 - c.hunger;
    case 'body': return c.health;
    case 'spirits': return c.happy;
    case 'skill': { const k = PROF_SKILL[c.prof]; return k ? c.skills[k] : undefined; }
    case 'warmth': return x.who !== undefined ? (w.cById.get(x.who)?.rel.get(c.id) ?? 0) + 100 : undefined;
  }
}
const OWN_BODY: Gauge[] = ['belly', 'body', 'spirits'];
function neighbours(w: World, c: Citizen, g: Gauge): number | undefined {
  if (!OWN_BODY.includes(g)) return undefined;
  const R = (w.sById.get(c.home)?._res ?? []).filter((o) => o.id !== c.id && w.ageOf(o) >= 14);
  return R.length < 3 ? undefined : R.reduce((a, o) => a + gauge(w, o, g, {})!, 0) / R.length;
}

/** Why this person cannot run this trial, or undefined if they can. */
/** What an idea must speak of for watching each thing to say anything about it. */
export const GAUGE_WORDS: Record<Gauge, RegExp> = {
  land: /\b(land|lands|field|fields|soil|earth|ground|crops?|harvest|grain|corn|wheat|seeds?|roots?|plough|plow|stalks?|tired)\b/i,
  price: /\b(price|prices|cost|costs|dear|cheap|market|buy|sell|coins?|silver|trade|pay)\b/i,
  stores: /\b(stores?|storehouses?|granar\w*|barns?|grain|corn|food|kept|keep|hoard\w*|hid\w*|rot\w*|spoil\w*|saved?)\b/i,
  sick: /\b(sick\w*|ill|illness|fever|plague|cough|disease|health|healthy|heal\w*|dying)\b/i,
  belly: /\b(eat|eats|ate|hunger|hungry|food|bread|meal|belly|bellies|fed|feed|starv\w*)\b/i,
  body: /\b(strong|strength|weak|tired|back|body|bones|health|healthy|rest|sleep|work too)\b/i,
  spirits: /\b(lifts?|lifted|cheer\w*|mood|weary|happy|glad|sad|sorrow|spirits?|heart|joy|grief|lonely|peace|calm|angry|worry|afraid|fear)\b/i,
  skill: /\b(skill\w*|craft|trade|hands|tools?|learn\w*|practi\w*|better at|master)\b/i,
  warmth: /\b(friend\w*|love|like|trust|warm\w*|kind|neighbou?rs?|treat\w*|share\w*|give|gives|help\w*)\b/i,
};
/** Whether watching this could say anything about the idea: it must speak of what is watched. */
export const fits = (idea: string, g: Gauge) => GAUGE_WORDS[g].test(idea);

export function barTrial(w: World, m: Mind, c: Citizen, x: Pick<Trial, 'did' | 'gauge' | 'who' | 'days'>): string | undefined {
  if (!Number.isInteger(x.days) || x.days < 5 || x.days > 40) return 'a trial takes from 5 to 40 days';
  if ((m.trials ?? []).filter((t) => t.st === 'doing').length >= 2) return 'they are already trying other things';
  if (m.trials?.some((t) => t.st === 'doing' && t.did === x.did && t.gauge === x.gauge)) return 'they are already trying that';
  if ((x.did === 'visit' || x.gauge === 'warmth') && (x.who === undefined || x.who === c.id || w.cById.get(x.who)?.home !== c.home)) return 'there is no one of that name here';
  if (x.did === 'family' && !kinHere(w, c).length) return 'they have no family here';
  if (x.did === 'practice' && !PROF_SKILL[c.prof]) return 'they have no trade to practise';
  if (x.did === 'fallow' && (c.prof !== 'farmer' || c.workTile < 0 || x.gauge !== 'land')) return 'they work no field to leave alone';
  if (x.did === 'fallow' && bestOther(w, c, new Set([c.workTile])) < 0) return 'there is no other land to live from meanwhile';
  return gauge(w, c, x.gauge, x) === undefined ? 'they have no way to gauge that' : undefined;
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const GOT: Record<Gauge, [string, string]> = { land: ['the land grew richer', 'the land grew poorer'], price: ['food grew dearer', 'food grew cheaper'], stores: ['the stores filled', 'the stores sank'], sick: ['more lay sick', 'fewer lay sick'], belly: ['I ate better', 'I ate worse'], body: ['I felt stronger', 'I felt weaker'], spirits: ['my spirits rose', 'my spirits sank'], skill: ['my hands learned', 'my hands lost something'], warmth: ['they grew warmer to me', 'they grew colder to me'] };
const SAME: Record<Gauge, string> = { land: 'the land stayed as it was', price: 'food cost what it did before', stores: 'the stores stayed as they were', sick: 'as many lay sick as before', belly: 'I ate as I always do', body: 'I felt no different', spirits: 'my spirits were the same', skill: 'my hands were no better', warmth: 'they were no different to me' };
const DID: Record<Trial['did'], string> = { family: 'I sat with my family every evening', visit: 'I went to see {} every day', practice: 'I practised my trade every evening', wander: 'I walked out every evening', pray: 'I prayed every day', rest: 'I rested every evening', reflect: 'I sat and thought every evening', work: 'I worked until dark every day', watch: 'I only watched', fallow: 'I left my field alone' , gaze: 'I sat out watching the sky every evening', pursue: 'I gave my evenings to what draws me', teach: 'I taught the young ones every evening' };

const WILL: Record<Trial['did'], string> = { family: 'I will sit with my family every evening', visit: 'I will go to see {} every day', practice: 'I will practise my trade every evening', wander: 'I will walk out every evening', pray: 'I will pray every day', rest: 'I will rest every evening', reflect: 'I will sit and think every evening', work: 'I will work until dark every day', watch: 'I will only watch', fallow: 'I will leave my field alone' , gaze: 'I will sit out watching the sky every evening', pursue: 'I will give my evenings to what draws me', teach: 'I will teach the young ones every evening' };
/** What someone has set themselves to find out, in their own words. */
export const trialText = (w: World, x: Trial) => `For ${x.days} days ${WILL[x.did].replace('{}', x.who !== undefined ? nameOf(w, x.who) : '')} and keep an eye on ${GAUGE_TEXT[x.gauge].replace('they treat', x.who !== undefined ? `${nameOf(w, x.who)} treats` : 'they treat')}`;

// ─── going to see, and giving ────────────────────────────────────────────────
export const SIGHTS = ['stores', 'price', 'sick', 'land'] as const;
export type Sight = (typeof SIGHTS)[number];
export const SIGHT_TEXT: Record<Sight, string> = { stores: 'how full the town’s stores are', price: 'what food costs at the market', sick: 'who lies sick, and how they are', land: 'how my land is doing' };
/** Someone goes and looks. What they find is how it truly is, as far as eyes can tell. */
export function goAndSee(w: World, M: MindState, m: Mind, c: Citizen, at: Sight, conv?: number): string | undefined {
  const s = w.sById.get(c.home);
  if (!s || !present(w, c, s)) return 'they are away';
  if (m.sense.seen?.[`go:${at}` as never] !== undefined && w.tick - (m.sense.seen[`go:${at}` as never] as number) < 8) return 'they looked only lately';
  const g = gauge(w, c, at, {});
  if (g === undefined) return 'there is nothing of theirs to look at';
  let txt: string, v = 0;
  if (at === 'stores') { v = g < 2 ? -0.5 : g > 12 ? 0.4 : 0; txt = g < 0.5 ? 'the town’s stores are all but empty' : g < 3 ? 'there is little left in the town’s stores' : g < 12 ? 'the town’s stores hold a fair amount of food' : 'the town’s stores are well filled'; }
  else if (at === 'price') { v = g > 1.6 ? -0.3 : g < 0.7 ? 0.3 : 0; txt = g > 1.6 ? 'food is dear at the market' : g < 0.7 ? 'food is cheap at the market' : 'food costs about what it should at the market'; }
  else if (at === 'sick') { const l = (s._res ?? []).filter((o) => o.disease && o.id !== c.id); v = l.length ? -0.4 : 0.2; txt = !l.length ? 'no one in the town lies sick' : l.length === 1 ? `${l[0].name} is the only one who lies sick` : `${l.length} people lie sick, ${l[0].name} and ${l[1].name} among them`; }
  else { const was = m.sense.field ?? g, r = landAt(w, c.prof, c.workTile); v = r < was * 0.94 ? -0.4 : 0.2; txt = r < was * 0.94 ? 'my land gives less than when I began on it' : r > was * 1.04 ? 'my land is better than when I began on it' : 'my land is as it was when I began on it'; }
  (m.sense.seen ??= {})[`go:${at}` as never] = w.tick as never;
  remember(w, M, m, { k: 'event', txt: `I went to see for myself, and ${txt}`, v, w: 0.6, who: [], conv });
  think(w, M, m, 'result', `I went to see for myself: ${txt}.`);
  return undefined;
}
/** Someone gives what they can spare. It leaves one house and enters another. */
export function give(w: World, M: MindState, m: Mind, c: Citizen, who: number | undefined, what: 'food' | 'coins', why: string, conv?: number): string | undefined {
  const o = who !== undefined ? w.cById.get(who) : undefined, s = w.sById.get(c.home);
  if (!o || o.id === c.id || o.home !== c.home || !s || !present(w, c, s)) return 'there is no one of that name here';
  if (what === 'food' ? c.food < 6 : c.wealth < 12) return what === 'food' ? 'they have no food to spare' : 'they have no coins to spare';
  const n = what === 'food' ? Math.min(5, Math.floor(c.food / 3)) : Math.min(15, Math.floor(c.wealth / 4));
  if (what === 'food') { c.food -= n; o.food += n; } else { c.wealth -= n; o.wealth += n; }
  adjustRel(c, o.id, 3); adjustRel(o, c.id, 8); feel(m, 'joy', 0.12);
  c.happy = clamp(c.happy + 0.01, 0, 1);
  const g = what === 'food' ? 'some of my food' : 'some of my coins';
  remember(w, M, m, { k: 'deed', txt: `I gave ${o.name} ${g}`, v: 0.4, w: 0.55, who: [o.id], conv });
  think(w, M, m, 'result', `I gave ${o.name} ${g}.`);
  const om = mindOf(w, o.id);
  if (om) { trustMove(w, om, c.id, 0.08); feel(om, 'joy', 0.15); remember(w, M, om, { k: 'event', txt: `${c.name} gave me ${what === 'food' ? 'food' : 'coins'} without my asking`, v: 0.5, w: 0.6, who: [c.id] }); }
  bond(w, M, m, c, o.id, 'gave', `I gave ${o.name} ${g}`, conv);
  if (om) bond(w, M, om, o, c.id, 'given', `${c.name} gave me ${what === 'food' ? 'food' : 'coins'} when I needed it`, conv);
  void why;
  return undefined;
}

/** One day of a person's own experiments. */
export function tryOn(w: World, M: MindState, m: Mind, c: Citizen) {
  for (const x of m.trials ?? []) {
    if (x.st !== 'doing') continue;
    const now = gauge(w, c, x.gauge, x);
    if (now === undefined || (x.who !== undefined && w.cById.get(x.who)?.home !== c.home)) { drop(w, M, m, x, 'I could not go on with it'); continue; }
    if (x.did === 'fallow' && c.workTile === x.tile) { const alt = bestOther(w, c, new Set([x.tile!])); if (alt < 0) { drop(w, M, m, x, 'I had to go back to working that land'); continue; } setWorkTile(w, c, alt); }
    x.obs.push(now);
    const nb = neighbours(w, c, x.gauge); if (nb !== undefined) x.town.push(nb);
    if (w.tick - x.t < x.days) continue;
    const k = Math.max(1, Math.floor(x.obs.length / 3)), a = mean(x.obs.slice(0, k)), b = mean(x.obs.slice(-k));
    // a change everyone shared is not the doing of one person's habit
    const all = x.town.length === x.obs.length ? mean(x.town.slice(-k)) - mean(x.town.slice(0, k)) : 0;
    const d = (b - a - all) / Math.max(0.05, Math.abs(a));
    x.got = d > 0.04 ? 'more' : d < -0.04 ? 'less' : 'same';
    x.st = 'done'; x.end = w.tick;
    const bears = x.got === x.expect, did = DID[x.did].replace('{}', x.who !== undefined ? nameOf(w, x.who) : '');
    x.out = `For ${w.tick - x.t} days ${did}, and ${x.got === 'same' ? SAME[x.gauge] : GOT[x.gauge][x.got === 'more' ? 0 : 1]}${all && Math.abs(all) / Math.max(0.05, Math.abs(a)) > 0.04 ? ', past what everyone saw' : ''}. ${bears ? 'It was as I thought.' : 'It was not as I thought.'}`;
    M.n.trials++; M.n.kept++;
    sway(w, M, m, x.own, bears ? 0.35 : -0.35, x.out, 'tested', undefined, x.conv);
    feel(m, 'wonder', 0.25); feel(m, 'joy', bears ? 0.2 : 0);
    remember(w, M, m, { k: 'trial', txt: x.out, v: bears ? 0.4 : 0, w: 0.75, who: x.who !== undefined ? [x.who] : [], topic: M.own?.find((o) => o.id === x.own)?.topic });
    think(w, M, m, 'result', x.out);
    // what helped is kept up: the trial becomes a habit
    if (x.did !== 'watch' && x.did !== 'fallow' && bears && (x.gauge === 'spirits' || x.gauge === 'body' || x.gauge === 'skill' || x.gauge === 'warmth') && x.got === 'more') turnHabit(w, M, m, c, x.did, true, x.out, x.conv, x.who);
  }
}
function drop(w: World, M: MindState, m: Mind, x: Trial, why: string) { x.st = 'dropped'; x.out = why; x.end = w.tick; think(w, M, m, 'result', `${why}.`); }

/** Move how far a person holds a view of someone's own making, and keep why. */
export function sway(w: World, M: MindState, m: Mind, own: number, d: number, why: string, how: 'told' | 'tested' | 'guessed' = 'told', from?: number, conv?: number) {
  const V = (m.views ??= []);
  let v = V.find((x) => x.i === own);
  const was = v?.c ?? 0.4;
  if (!v) {
    v = { i: own, c: was, t: w.tick, how, from, log: [] }; V.push(v);
    if (V.length > 24) { let k = 0; for (let i = 1; i < V.length - 1; i++) if (V[i].c < V[k].c) k = i; V.splice(k, 1); }
  }
  v.c = clamp(was + (d > 0 ? (1 - was) * d : was * d), 0.02, 0.97);
  if (how === 'tested') v.how = 'tested';
  if ((was >= 0.5) !== (v.c >= 0.5) && v.log.length) M.n.changed++;
  v.log.push({ t: w.tick, c: v.c, why, conv });
  if (v.log.length > 24) v.log.splice(1, 1);
}

/** One day of one life. */
export function liveDay(w: World, M: MindState, m: Mind, c: Citizen) {
  const L = lifeOf(c, m), s = w.sById.get(c.home);
  if (!s || isPlayer(w, c) || !present(w, c, s)) { L.day = { t: w.tick, slots: [] }; return; }
  // yesterday's hours have been lived: they count now, and a new day is laid out
  if (L.day.t === w.tick - 1) spend(w, m, c);
  tryOn(w, M, m, c);
  L.day = { t: w.tick, slots: layDay(w, M, m, c) };
  const T = (m.trace ??= []);
  for (const b of m.know) {
    if (loreOf(M, b.i)?.k !== 'idea') continue;
    let last: number | undefined; for (let i = T.length - 1; i >= 0; i--) if (T[i][0] === b.i) { last = T[i][2]; break; }
    if (last === undefined || Math.abs(last - b.c) > 0.08) T.push([b.i, w.tick, Math.round(b.c * 100) / 100]);
  }
  if (T.length > 240) T.splice(0, T.length - 240);
}
/** Where the day stands at an hour. */
export function slotAt(day: Slot[], h: number): Slot | undefined { let x: Slot | undefined; for (const s of day) if (s.h <= h) x = s; return x ?? day[day.length - 1]; }
