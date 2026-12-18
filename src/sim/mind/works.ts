// ─── The Awakening: things people make out of their lives ────────────────────
// Songs, stories, accounts of what happened, myths, poems, teachings, carvings and,
// once the town can write, letters and journals. A work comes from one person: what
// draws them, what they have lived and noticed, how they feel. It is made from their
// own memories (each line of a rule-made work is one of them, shaped), and if a
// language model is present it is put into words by the model, from the same
// memories, and recorded so that a replay gives the same words.
//
// A work lives in the people who know it. It is sung or told at meals, weddings and
// funerals and on visits, and learned by those who hear it more than once; each
// who learns it may take it their own way. When the last who knew an unwritten work
// dies, it is lost. A work written down in a town with writing outlives everyone, and
// can be found and read a century after its maker is gone.

import type { World } from '../world';
import { DAYS_PER_YEAR, type Citizen } from '../types';
import { dice, mindOf, nameOf, remember } from './mind';
import { present } from './perceive';
import { BENT, heldBents, type Interest } from './awaken';
import type { Episode, Mind, MindState } from './types';

export type WorkKind = 'song' | 'story' | 'account' | 'myth' | 'poem' | 'teaching' | 'carving' | 'letter' | 'journal';
export const WORK_TEXT: Record<WorkKind, string> = { song: 'a song', story: 'a story', account: 'an account of what happened', myth: 'a tale of how things came to be', poem: 'a poem', teaching: 'a teaching', carving: 'a carving', letter: 'a letter', journal: 'a page of a journal' };
export interface Work {
  id: number; by: number; nm: string; t: number; set: number; k: WorkKind; bent: Interest; title: string; txt: string;
  from: number[]; // the memories it was made from
  knows: [number, number, 'made' | 'learned'][]; // who carries it, since when
  heard: number; // times it has been sung or told
  takes: [number, string][]; // what those who learned it made of it
  to?: number; // a letter's one reader
  written?: boolean; lost?: number; voice: 'rules' | 'model';
}

const CAP_WORKS = 400;
const writes = (w: World, set: number) => { const s = w.sById.get(set), f = s && w.factions.find((x) => x.id === s.faction); return !!f?.techs.includes('writing'); };

/** What a bent leads a person to make, given what their town knows. */
function kindFor(w: World, c: Citizen, k: Interest, love: boolean): WorkKind {
  const wr = writes(w, c.home);
  if (love) return wr ? 'letter' : 'song';
  switch (k) {
    case 'music': return 'song';
    case 'stories': return 'story';
    case 'past': return wr ? 'journal' : 'account';
    case 'gods': return c.prof === 'priest' ? 'teaching' : 'myth';
    case 'sky': return c.traits.pie > 0.55 ? 'myth' : 'poem';
    case 'meaning': return wr && c.traits.int > 0.6 ? 'journal' : 'poem';
    case 'making': return 'carving';
    case 'justice': case 'people': return c.traits.cha > 0.55 ? 'teaching' : 'story';
    default: return c.traits.cha > 0.5 ? 'song' : 'story';
  }
}

/** What a memory is of, in a word or two: the first thing its words name that a bent cares about. */
function thingOf(txt: string, k: Interest): string {
  const VERB = /^(carv|build|shap|weav|made|sing|sang|count|pray|heal|danc|chant|measur|remember|told|tell|stor)/i;
  for (const re of [BENT[k].words, ...Object.values(BENT).map((b) => b.words)]) for (const m of txt.matchAll(new RegExp(re.source, 'gi'))) if (!VERB.test(m[0])) return m[0].toLowerCase().replace(/^(the|a) /, '');
  return BENT[k].name;
}
const low = (s: string) => (/^(I|[A-Z][a-z]+ [A-Z])/.test(s) ? s : s[0].toLowerCase() + s.slice(1));

/** A rough first form, made only of the maker's own memories: each line one thing they lived or saw. */
function draft(w: World, k: WorkKind, c: Citizen, E: Episode[], bent: Interest, to?: number): { title: string; txt: string } {
  const L = E.map((e) => e.txt.replace(/[.;,]+$/, ''));
  const end = (l: string) => (/[?!]$/.test(l) ? l : `${l}.`);
  const first = L[0] ?? 'the days go by', thing = thingOf(first, bent);
  switch (k) {
    case 'song': case 'poem': return { title: `${k === 'song' ? 'The song of the' : 'On the'} ${thing}`, txt: [...L.map((l, i) => (i % 2 ? `and ${low(l)}` : l)), k === 'song' ? `and I sing it, so it is not forgotten.` : 'and that is all I know of it.'].join(' /\n') };
    case 'story': case 'account': return { title: `${k === 'story' ? 'The tale' : 'What happened'} of the ${thing}`, txt: `${c.name} tells it like this. ${L.map((l, i) => end(i ? low(l) : l)).join(' Then ')} That is how it was.` };
    case 'myth': return { title: `How the ${thing} came to be`, txt: `In the beginning no one had seen it. ${L.map(end).join(' ')} The old ones say it has always been so, and it is a sign.` };
    case 'teaching': return { title: `What ${c.name} teaches`, txt: `${L.map(end).join(' ')} So I say: look at what is in front of you before you judge it.` };
    case 'carving': return { title: `The ${thing}, carved`, txt: `Carved in wood: ${L.slice(0, 2).map(low).join(', and ')}.` };
    case 'letter': return { title: `To ${to !== undefined ? nameOf(w, to) : 'someone'}`, txt: `${to !== undefined ? nameOf(w, to) : 'You'}, ${L.map(low).join('. ')}. I think of you when I see it.` };
    case 'journal': return { title: `${c.name}'s days`, txt: L.map(end).join(' ') };
  }
}

/** Some days someone makes something of what has been on their heart: those with a bent that leads to making, now and then. */
export function makeDay(w: World, M: MindState) {
  if (!M.life) return;
  const W = (M.works ??= []);
  for (const m of M.minds) {
    const c = w.cById.get(m.id), s = c && w.sById.get(c.home);
    if (!m.awake || !c || !s || !present(w, c, s) || c.prof === 'child') continue;
    if ((w.tick + m.id * 13) % 10 !== 0) continue; // a person is in the mood to make something on some days, not every day
    const H = heldBents(m)[0], love = Object.entries(m.soc).find(([, S]) => S.st === 'courting');
    if (!H && !love) continue;
    const k = H?.k ?? 'music';
    const lead = (c.traits.cha * 0.4 + c.traits.int * 0.3 + (H?.v ?? 0.3) * 0.5) * (['music', 'stories', 'past', 'gods', 'meaning', 'making', 'sky'].includes(k) ? 1 : 0.5);
    const stir = Math.max(m.emo.joy, m.emo.sorrow, m.emo.wonder ?? 0);
    const last = W.filter((x) => x.by === m.id).pop();
    if (last && w.tick - last.t < 90) continue;
    if (!dice(M, (r) => r.chance(Math.min(0.35, lead * 0.22 + stir * 0.12)))) continue;
    const to = love ? +love[0] : undefined;
    const kind = kindFor(w, c, k, !!love && dice(M, (r) => r.chance(0.4)));
    const E0 = (kind === 'letter' || (love && kind === 'song') ? m.ep.filter((e) => e.who.includes(to!)) : m.ep.filter((e) => e.wonder === k || (e.wonder && e.w >= 0.5))).slice(-12).sort((a, b) => b.w - a.w);
    const E = E0.filter((e, i) => E0.findIndex((y) => y.txt === e.txt) === i).slice(0, 4).sort((a, b) => a.t - b.t);
    if (E.length < 2) continue;
    const d = draft(w, kind, c, E, k, to);
    const x: Work = { id: M.next++, by: m.id, nm: `${c.name} ${c.surname}`, t: w.tick, set: c.home, k: kind, bent: k, title: d.title, txt: d.txt, from: E.map((e) => e.id), knows: [[m.id, w.tick, 'made']], heard: 0, takes: [], to, written: (kind === 'letter' || kind === 'journal') && writes(w, c.home), voice: 'rules' };
    W.push(x);
    remember(w, M, m, { k: 'deed', txt: `I made ${WORK_TEXT[kind]}: “${x.title}”`, v: 0.4, w: 0.5, who: to !== undefined ? [to] : [] });
    M.feed.push({ id: M.next++, t: w.tick, who: m.id, k: 'interest', txt: `${c.name} made ${WORK_TEXT[kind]}, “${x.title}”`, by: 'rules' });
    if (W.length > CAP_WORKS) { const i = W.findIndex((y) => y.lost !== undefined) ; W.splice(i >= 0 ? i : 0, 1); }
  }
}

/** Works pass from the people who carry them to those who hear them; unwritten ones die with the last who knew them. */
export function worksDay(w: World, M: MindState) {
  if (!M.life || !M.works?.length) return;
  for (const x of M.works) {
    if (x.lost !== undefined) continue;
    x.knows = x.knows.filter(([id]) => w.cById.has(id));
    if (!x.knows.length && !x.written) { x.lost = w.tick; continue; }
    if (x.k === 'letter') continue; // a letter is for one reader
    // carried works are sung or told at meals, feasts and visits; one who has heard it twice has it
    for (const [id] of x.knows.slice(0, 6)) {
      const m = mindOf(w, id), c = w.cById.get(id);
      if (!m || !c || !m.life || m.life.day.t !== w.tick) continue;
      const g = (M.gatherings ?? []).find((y) => y.t === w.tick && y.who.includes(id));
      const vis = m.life.day.slots.find((sl) => (sl.k === 'visit' || sl.k === 'family' || sl.k === 'teach' || sl.k === 'pursue') && sl.who !== undefined);
      const hearers = g ? g.who.filter((o) => o !== id) : vis ? [vis.who!] : [];
      if (!hearers.length || !dice(M, (r) => r.chance(g ? 0.35 : 0.08))) continue;
      x.heard++;
      for (const o of hearers) {
        if (x.knows.some(([k]) => k === o)) continue;
        const om = mindOf(w, o);
        if (!om) continue;
        const before = om.ep.some((e) => e.txt.includes(`“${x.title}”`));
        remember(w, M, om, { k: 'talk', txt: `${c.name} ${x.k === 'song' ? 'sang' : 'told'} “${x.title}”${x.by !== id ? `, which ${nameOf(w, x.by)} made` : ''}`, v: 0.2, w: 0.3, who: [id] });
        if (before) { x.knows.push([o, w.tick, 'learned']); takeOn(w, M, x, o); }
      }
    }
  }
}

/** What one who learns a work makes of it: their own nature reads it. */
function takeOn(w: World, M: MindState, x: Work, o: number) {
  const c = w.cById.get(o), m = mindOf(w, o);
  if (!c || !m || x.takes.length > 12) return;
  const t = c.traits;
  const take = t.pie > 0.65 ? 'It is about the gods, whatever its maker says.' : t.kind > 0.65 ? 'It is about how we should treat one another.' : t.int > 0.65 ? `It is about ${BENT[x.bent].name}, and it is true as far as it goes.` : t.agg > 0.6 ? 'It is too soft; life is harder than that.' : 'It is beautiful, and that is enough.';
  x.takes.push([o, take]);
}

/** A model's words for a work replace the rough form; recorded, so that a replay has them without the model. */
export function voiceWork(M: MindState, id: number, txt: string, title?: string): string | undefined {
  const x = M.works?.find((y) => y.id === id);
  if (!x) return 'no such work';
  if (x.voice === 'model') return 'it already has its words';
  x.txt = txt; if (title) x.title = title; x.voice = 'model';
  return undefined;
}

/** Works still alive or kept, for the archive. */
export const worksOf = (M: MindState, by?: number): Work[] => (M.works ?? []).filter((x) => by === undefined || x.by === by || x.knows.some(([k]) => k === by));
export const workAge = (w: World, x: Work) => Math.floor((w.tick - x.t) / DAYS_PER_YEAR);
