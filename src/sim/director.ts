// ─── Director: scenes and narration from the recorded history ──────────────
// Everything here reads the world and changes nothing. A scene is built from
// events the world logged (quoted word for word), the causes the world recorded
// for them, and statistics the world sampled at the time. Nothing is invented:
// the only words added are dates, titles and joining phrases.
import type { World } from './world';
import type { WorldEvent, EventCat, StatPoint } from './types';
import { DAYS_PER_YEAR, DAYS_PER_SEASON, SEASONS } from './types';
import { causeChain } from './history';
import { encodeWorldCode } from './worldcode';

export const STORY_FORMAT = 'genesis-story';
export const STORY_VERSION = 1;

/** Events that happened together: a death and the succession it caused, a battle and the conquest. */
export interface Beat { lead: WorldEvent; events: WorldEvent[] }

export interface SceneCast { id: number; name: string; role: 'subject' | 'also'; alive: boolean }
export interface SceneCause { id: number; t: number; date: string; txt: string }
export interface SceneCamera {
  /** World tile coordinates of the shot's centre. */
  x: number; y: number;
  /** Map zoom in pixels per tile; 0 means "the whole world". */
  zoom: number;
  /** 'town' when the shot is best seen in the town view of `settlement`. */
  view: 'map' | 'town';
  settlement?: number;
}
export interface Scene {
  id: string;
  kind: 'event' | 'opening' | 'closing' | 'interlude';
  t: number; date: string;
  category: EventCat | 'world';
  importance: number;
  title: string;
  /** The recorded event texts, word for word, in the order they happened. */
  lines: string[];
  /** Recorded causes, earliest first. */
  why: SceneCause[];
  /** Facts sampled by the world at the time (population of the realm), if any. */
  context: string[];
  /** The voice-over: the lines, causes and context as spoken prose, without symbols. */
  narration: string;
  camera: SceneCamera;
  cast: SceneCast[];
  /** Ids of the world events this scene is made of. */
  events: number[];
  /** Suggested length on screen, from the words to be read. */
  seconds: number;
  /** A picture of the shot (JPEG data URL), when it was filmed live. */
  still?: string;
}

const CAT_WEIGHT: Record<EventCat, number> = {
  war: 7, divine: 6, disaster: 3, politics: 3, discovery: 4, religion: 3, settlement: 3, death: 1, economy: 1, social: 0, birth: -4,
};
const CAT_TITLE: Record<EventCat, string> = {
  war: 'War', politics: 'Power', religion: 'Faith', discovery: 'Discovery', disaster: 'Disaster', death: 'A death', birth: 'A birth',
  settlement: 'Settlement', economy: 'Fortunes', social: 'Society', divine: 'The hand of the gods',
};
/** Titles from what the event says, most specific first. */
const TITLE_RULES: [RegExp, string][] = [
  [/awakens/i, 'The beginning'],
  [/declared war/i, 'War is declared'], [/^\W*Battle of|routed|besieg/i, 'Battle'], [/conquer|captured|fell to/i, 'Conquest'],
  [/made peace|peace/i, 'Peace'], [/revolt|rebel|uprising/i, 'Revolt'], [/coup|plot|overthr/i, 'Conspiracy'],
  [/held an election/i, 'Election'], [/becomes .* succeeding|succeeding/i, 'Succession'], [/proclaimed/i, 'A new faith'],
  [/adopted .* as its faith|converted/i, 'Conversion'], [/discovered/i, 'Discovery'], [/famine|starv/i, 'Famine'],
  [/plague|blight|pox|fever|broke out/i, 'Plague'], [/founded|settled/i, 'A new town'], [/abandon/i, 'A town abandoned'],
  [/alliance|allied/i, 'Alliance'], [/died|was killed|slain/i, 'A death'], [/married/i, 'A wedding'],
];

const seasonOf = (t: number) => SEASONS[Math.floor((t % DAYS_PER_YEAR) / DAYS_PER_SEASON)];
const yearOf = (t: number) => Math.floor(t / DAYS_PER_YEAR) + 1;
/** Text for the voice: leading symbols and emoji removed, nothing else changed. */
export const spoken = (txt: string) => txt.replace(/^[^\p{L}\p{N}"'(]+/u, '').replace(/[\p{Extended_Pictographic}️]/gu, '').replace(/\s{2,}/g, ' ').trim();
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const hash = (n: number) => { let x = n | 0; x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); return (x ^ (x >>> 16)) >>> 0; };

/** The statistics sample in force at day t (the latest taken on or before it). */
export function statAt(w: World, t: number): StatPoint | undefined {
  let best: StatPoint | undefined;
  for (const p of w.stats) { if (p.t <= t) best = p; else break; }
  return best ?? w.stats[0];
}

/** Group events into beats: events within two days that share a person, town or realm, or cite one another. */
export function beatsFrom(events: WorldEvent[]): Beat[] {
  const sorted = events.slice().sort((a, b) => a.t - b.t || a.id - b.id);
  const beats: Beat[] = [];
  const open: Beat[] = [];
  for (const e of sorted) {
    while (open.length && e.t - open[0].events[open[0].events.length - 1].t > 2) open.shift();
    const join = open.find((b) => b.events.length < 3 && b.events.some((x) => related(x, e)));
    if (join) {
      join.events.push(e);
      if (e.imp > join.lead.imp) join.lead = e;
    } else {
      const b = { lead: e, events: [e] };
      beats.push(b);
      open.push(b);
    }
  }
  return beats;
}
function related(a: WorldEvent, b: WorldEvent) {
  if (a.causes?.includes(b.id) || b.causes?.includes(a.id)) return true;
  if (a.cat === 'birth' || b.cat === 'birth') return false;
  if (a.cit !== undefined && a.cit === b.cit) return true;
  if (a.set !== undefined && a.set === b.set && a.cat === b.cat) return true;
  if (a.fac === undefined || a.fac !== b.fac) return false;
  if (a.cat === b.cat && a.cat !== 'death') return true;
  // a ruler's death and the succession that follows it
  const [d, p] = a.cat === 'death' ? [a, b] : [b, a];
  return d.cat === 'death' && p.cat === 'politics' && /succeeding/.test(p.txt);
}

export interface ScoreCtx { lastCat?: EventCat | 'world'; lastFac?: number; follow?: Set<number>; realm?: number; catCount?: Record<string, number> }
/** How much a beat deserves the camera. Deterministic; prefers weight, consequence and variety. */
export function scoreBeat(b: Beat, ctx: ScoreCtx = {}): number {
  const e = b.lead;
  let s = e.imp * 10 + CAT_WEIGHT[e.cat] + Math.min(3, b.events.length - 1) * 2;
  if (b.events.some((x) => x.causes?.length)) s += 5;
  if (/held an election/i.test(e.txt) && !/voted out/i.test(e.txt)) s -= 6;
  if (ctx.follow && b.events.some((x) => x.cit !== undefined && ctx.follow!.has(x.cit))) s += 12;
  if (ctx.realm !== undefined && b.events.some((x) => x.fac === ctx.realm)) s += 6;
  if (ctx.lastCat === e.cat) s -= 6;
  if (ctx.lastFac !== undefined && e.fac === ctx.lastFac) s -= 4;
  if (ctx.catCount) s -= 5 * (ctx.catCount[e.cat] ?? 0);
  return s;
}

function personName(w: World, id: number) {
  const c = w.cById.get(id) ?? w.archive.get(id);
  return c ? { name: `${c.name} ${c.surname}`, alive: w.cById.has(id) } : undefined;
}

/** A scene for one beat, built only from what was recorded. */
export function sceneOf(w: World, b: Beat): Scene {
  const e = b.lead;
  const evs = b.events.slice().sort((a, c) => a.t - c.t || a.id - c.id);
  const inBeat = new Set(evs.map((x) => x.id));
  // recorded causes of any event in the beat, earliest first
  const why: SceneCause[] = [];
  const seenCause = new Set<number>();
  for (const x of evs) for (const { e: c } of causeChain(w, x, 2)) {
    if (inBeat.has(c.id) || seenCause.has(c.id)) continue;
    seenCause.add(c.id);
    why.push({ id: c.id, t: c.t, date: w.dateStr(c.t), txt: c.txt });
  }
  why.sort((a, c) => a.t - c.t || a.id - c.id);
  why.splice(0, Math.max(0, why.length - 2));
  const lines = evs.map((x) => x.txt);
  const said = lines.join(' ');
  // names change (a chiefdom becomes a league): a name is used only if the events themselves use it
  const fac = e.fac !== undefined ? w.fById.get(e.fac) : undefined;
  const s = e.set !== undefined ? w.sById.get(e.set) : undefined;
  const facName = fac && said.includes(fac.name) ? fac.name : undefined;
  // the realm's size then, from the statistics sampled at the time
  const context: string[] = [];
  const sp = statAt(w, e.t);
  if (fac && sp && Math.abs(sp.t - e.t) <= DAYS_PER_SEASON && sp.facPop[fac.id]) context.push(`${facName ? `The ${facName}` : 'The realm'} then counted ${sp.facPop[fac.id]} people.`);
  // title
  const rule = TITLE_RULES.find(([re]) => re.test(e.txt));
  const place = s && said.includes(s.name) ? s.name : facName ?? s?.name;
  const title = `${rule ? rule[1] : CAT_TITLE[e.cat]}${place ? ` · ${place}` : ''}`;
  // cast: the people the events name, the lead's first
  const cast: SceneCast[] = [];
  for (const x of [e, ...evs]) if (x.cit !== undefined && !cast.some((c) => c.id === x.cit)) {
    const p = personName(w, x.cit);
    if (p) cast.push({ id: x.cit, name: p.name, role: x === e ? 'subject' : 'also', alive: p.alive });
  }
  // camera: the town view for what happens inside a town, the map for wars, realms and the land
  const at = evs.find((x) => x.x !== undefined) ?? e;
  const townish = e.set !== undefined && e.cat !== 'war' && e.cat !== 'divine' && !(e.cat === 'religion' && /adopted/.test(e.txt));
  const zoom = ({ war: 9, disaster: 8, settlement: 11, politics: 7, religion: 8, divine: 7 } as Partial<Record<EventCat, number>>)[e.cat] ?? 9;
  const camera: SceneCamera = { x: at.x ?? w.T.W / 2, y: at.y ?? w.T.H / 2, zoom: at.x === undefined ? 0 : zoom, view: townish ? 'town' : 'map', ...(e.set !== undefined ? { settlement: e.set } : {}) };
  const narration = narrate(e.t, lines, why, context, e.id);
  return {
    id: `e${e.id}`, kind: 'event', t: e.t, date: w.dateStr(e.t), category: e.cat, importance: e.imp, title, lines, why, context, narration,
    camera, cast, events: evs.map((x) => x.id), seconds: secondsFor(narration),
  };
}

/** Spoken prose: a dated opening, the events, then what led to them. Only recorded text and dates. */
export function narrate(t: number, lines: string[], why: SceneCause[], context: string[], seed: number): string {
  const se = seasonOf(t), y = yearOf(t);
  const opener = hash(seed) % 2 === 0 ? `${se} of year ${y}.` : `Year ${y}, ${se.toLowerCase()}.`;
  const body = lines.map((l) => endStop(spoken(l))).join(' ');
  const causes = why.map((c) => `Earlier, in the ${seasonOf(c.t).toLowerCase()} of year ${yearOf(c.t)}: ${endStop(spoken(c.txt))}`).join(' ');
  return [opener, body, causes, ...context].filter(Boolean).join(' ');
}
const endStop = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);
const secondsFor = (narr: string) => Math.round(Math.min(24, Math.max(5, 2 + words(narr) / 2.6)) * 10) / 10;

/** A scene describing the whole world at day t, from the statistics sampled then. */
export function worldScene(w: World, t: number, kind: 'opening' | 'closing' | 'interlude', since?: number): Scene | undefined {
  const p = statAt(w, t);
  if (!p) return undefined;
  const lines = [`${p.pop} people lived in ${p.settlements} settlements, under ${p.factions} peoples.`];
  if (p.wars) lines.push(`${p.wars} ${p.wars === 1 ? 'war was' : 'wars were'} being fought.`);
  if (since !== undefined) {
    const p0 = statAt(w, since);
    if (p0 && p0.t < p.t) {
      const yrs = Math.max(1, Math.round((p.t - p0.t) / DAYS_PER_YEAR));
      lines.push(p.pop === p0.pop ? `In ${yrs} years their number had not changed.` : `In ${yrs} years their number had ${p.pop > p0.pop ? 'grown' : 'fallen'} from ${p0.pop} to ${p.pop}.`);
    }
  }
  const title = kind === 'opening' ? w.settings.name : kind === 'closing' ? `${w.settings.name}, year ${yearOf(p.t)}` : `The world, year ${yearOf(p.t)}`;
  const narration = [`${seasonOf(p.t)} of year ${yearOf(p.t)}.`, ...lines].join(' ');
  return {
    id: `${kind[0]}${p.t}`, kind, t: p.t, date: w.dateStr(p.t), category: 'world', importance: 3, title, lines, why: [], context: [], narration,
    camera: { x: w.T.W / 2, y: w.T.H / 2, zoom: 0, view: 'map' }, cast: [], events: [], seconds: secondsFor(narration),
  };
}

/** Recorded events between two days, from the chronicle and the recent log, without repeats. */
export function eventsBetween(w: World, from: number, to: number, minImp = 3): WorldEvent[] {
  const seen = new Set<number>();
  const out: WorldEvent[] = [];
  for (const list of [w.chronicle, w.events]) for (const e of list) {
    if (e.t < from || e.t > to || e.imp < minImp || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
  }
  return out.sort((a, b) => a.t - b.t || a.id - b.id);
}

/** The story of a span of history: an opening, the most telling beats in order, and a closing. */
export function storyOf(w: World, from: number, to: number, max = 12, follow?: Set<number>): Scene[] {
  const beats = beatsFrom(eventsBetween(w, from, to));
  const gap = Math.max(1, Math.floor((to - from) / (max * 3)));
  const chosen: Beat[] = [];
  const catCount: Record<string, number> = {};
  const left = beats.slice();
  while (chosen.length < max && left.length) {
    let bi = -1, bs = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const b = left[i];
      if (chosen.some((c) => Math.abs(c.lead.t - b.lead.t) < gap)) continue;
      const sc = scoreBeat(b, { catCount, follow });
      if (sc > bs || (sc === bs && b.lead.id < left[bi].lead.id)) { bs = sc; bi = i; }
    }
    if (bi < 0) break;
    const b = left.splice(bi, 1)[0];
    chosen.push(b);
    catCount[b.lead.cat] = (catCount[b.lead.cat] ?? 0) + 1;
  }
  chosen.sort((a, b) => a.lead.t - b.lead.t || a.lead.id - b.lead.id);
  const out: Scene[] = [];
  const open = worldScene(w, from, 'opening');
  if (open) out.push(open);
  for (const b of chosen) out.push(sceneOf(w, b));
  const close = worldScene(w, to, 'closing', from);
  if (close && (!open || close.t > open.t)) out.push(close);
  return out;
}

export interface Story {
  format: typeof STORY_FORMAT; version: number; generator: string;
  title: string;
  world: { name: string; seed: number; code: string };
  source: 'reel' | 'history';
  range: { from: number; to: number; fromDate: string; toDate: string };
  fps: number; width: number; height: number; durationInFrames: number;
  scenes: (Scene & { from: number; durationInFrames: number })[];
}

/** A story file for video tools: scenes with frame timings (Remotion `<Sequence from durationInFrames>`, HyperFrames clips). */
export function storyFile(w: World, scenes: Scene[], source: Story['source'], opts: { fps?: number; width?: number; height?: number; title?: string } = {}): Story {
  const fps = opts.fps ?? 30;
  let at = 0;
  const timed = scenes.map((s) => {
    const d = Math.round(s.seconds * fps);
    const r = { ...s, from: at, durationInFrames: d };
    at += d;
    return r;
  });
  const from = scenes.length ? Math.min(...scenes.map((s) => s.t)) : w.tick;
  const to = scenes.length ? Math.max(...scenes.map((s) => s.t)) : w.tick;
  return {
    format: STORY_FORMAT, version: STORY_VERSION, generator: 'GENESIS Director',
    title: opts.title ?? `${w.settings.name}: years ${yearOf(from)} to ${yearOf(to)}`,
    world: { name: w.settings.name, seed: w.settings.seed, code: encodeWorldCode(w.settings) },
    source, range: { from, to, fromDate: w.dateStr(from), toDate: w.dateStr(to) },
    fps, width: opts.width ?? 1920, height: opts.height ?? 1080, durationInFrames: at, scenes: timed,
  };
}

/** The narration as a plain script, with a time code for each scene. */
export function storyScript(st: Story): string {
  const tc = (f: number) => { const s = Math.floor(f / st.fps); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const out = [`${st.title}`, `${st.world.name} · world code ${st.world.code} · ${st.scenes.length} scenes · ${tc(st.durationInFrames)}`, ''];
  for (const s of st.scenes) {
    out.push(`[${tc(s.from)}] ${s.title} (${s.date})`);
    out.push(s.narration, '');
  }
  out.push('Every line above was recorded by the simulation; dates and titles are added for reading.');
  return out.join('\n');
}
