// ─── The Embodied World, Phase 9: seamless observation ───────────────────────────
// Three ways of watching one world, switched between at will without a pause, a reload or a second world:
// - the world: the map and the histories, as they were;
// - a settlement: down in its streets, free to walk; who is about and what they are doing, the talks under way (to
//   listen to), the day's gatherings, the hour and the day's weather in its people's words;
// - a life: one person followed (from behind, through their eyes, or from above), with what they are doing now,
//   their day hour by hour, their talks, the people in their life and what has happened to them lately.
// What these panels show is read from the world as it is (their day as presence and life.ts lay it, their talks,
// their bonds and memories); nothing here changes it.

import type { World } from '../sim/world';
import type { Citizen } from '../sim/types';
import { DAYS_PER_YEAR } from '../sim/types';
import type { Pose } from '../sim/presence';
import { PROF_LABEL } from '../sim/world';
import { kinOf } from '../sim/mortal';
import { esc } from './dom';

export type View = 'world' | 'settlement' | 'life';
export const VIEWS: { id: View; icon: string; label: string; desc: string }[] = [
  { id: 'world', icon: '🗺️', label: 'World', desc: 'the map and its histories' },
  { id: 'settlement', icon: '🏘️', label: 'Settlement', desc: 'down in a town’s streets: who is about, the talks under way' },
  { id: 'life', icon: '👤', label: 'Life', desc: 'one person followed through their days' },
];

const hm = (h: number) => { const x = ((h % 24) + 24) % 24, H = Math.floor(x), M = Math.floor((x - H) * 60); return `${String(H).padStart(2, '0')}:${String(M).padStart(2, '0')}`; };
export function when(w: World, t: number) {
  const d = w.tick - t;
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : `in year ${Math.floor(t / DAYS_PER_YEAR) + 1}`;
}
const first = (w: World, id: number) => w.cById.get(id)?.name.split(' ')[0] ?? w.archive.get(id)?.name.split(' ')[0] ?? 'someone';

// ─── a settlement now ─────────────────────────────────────────────────────────
export interface Around { id: number; name: string; doing: string; d: number; talking: boolean }
export interface TownNow {
  sid: number; name: string; hour?: number; weather?: string; pop: number; thinking: boolean;
  /** People about the observer, the nearest first (out of doors; d in metres). */
  people: Around[];
  /** How many are indoors now (at home, at work inside), out of those the day covers. */
  inside: number;
  talks: { key: string; ids: number[]; names: string[]; about?: string }[];
  gatherings: { what: string; h0?: number; names: string[] }[];
}

/**
 * What is going on in a town now, about a point (tiles). `poses` are presence's for the hour (the thinking town of a
 * world lived day by day); other towns are told from where the simulation has their people.
 */
export function townNow(w: World, sid: number, o: { hour?: number; at?: { x: number; y: number }; poses?: Map<number, Pose>; pos?: (id: number) => { x: number; y: number } | undefined; talks?: { key: string; ids: number[] }[]; weather?: string; within?: number }): TownNow | undefined {
  const s = w.sById.get(sid);
  if (!s) return undefined;
  const M = w.ext.mind, P = o.poses, at = o.at ?? { x: s.x, y: s.y }, R = o.within ?? 60;
  const people: Around[] = [];
  let inside = 0;
  const talking = new Set((o.talks ?? []).flatMap((t) => t.ids));
  if (P && P.size) {
    for (const p of P.values()) {
      if (p.inside) { inside++; continue; }
      const c = w.cById.get(p.id), q = o.pos?.(p.id);
      if (!c || !q) continue; // (where they are drawn, in tiles: a pose's own x, y are the plan's cells)
      const d = Math.hypot(q.x - at.x, q.y - at.y) * 36;
      if (d <= R) people.push({ id: p.id, name: c.name, doing: p.act === 'walk' && p.to ? `walking to ${p.to}` : p.doing, d, talking: talking.has(p.id) || !!p.talking });
    }
  } else {
    for (const c of s._res ?? []) {
      const d = Math.hypot((c._rx ?? c.x) - at.x, (c._ry ?? c.y) - at.y) * 36;
      if (d <= R) people.push({ id: c.id, name: c.name, doing: c.prof === 'child' ? 'a child of the town' : c.prof === 'idle' ? 'without work' : PROF_LABEL[c.prof].toLowerCase(), d, talking: talking.has(c.id) });
    }
  }
  people.sort((a, b) => a.d - b.d);
  const talks = (o.talks ?? []).map((t) => {
    const conv = t.key.startsWith('c') ? M?.convs.find((v) => v.id === +t.key.slice(1)) : undefined;
    return { key: t.key, ids: t.ids, names: t.ids.map((id) => first(w, id)), about: conv?.subj };
  });
  const gatherings = (M?.gatherings ?? []).filter((g) => g.t === w.tick && w.cById.get(g.who[0])?.home === sid)
    .map((g) => ({ what: `${g.k === 'assembly' ? 'a town meeting' : g.k === 'funeral' ? 'a burial' : g.k === 'wedding' ? 'a wedding' : g.k === 'meal' ? 'a meal together' : g.k}${g.about ? ` (${g.about})` : ''}`, names: g.who.slice(0, 5).map((id) => first(w, id)) }));
  return { sid, name: s.name, hour: o.hour, weather: o.weather, pop: s._pop ?? s._res?.length ?? 0, thinking: !!M?.life && M.set === sid, people, inside, talks, gatherings };
}

export function townSheet(n: TownNow, sel?: number): string {
  const head = `<div class="obs-h"><b>🏘️ ${esc(n.name)}</b><span class="muted small">${n.pop} people${n.hour !== undefined ? ` · ${hm(n.hour)}` : ''}</span></div>`
    + (n.weather ? `<div class="obs-wx small muted">${esc(n.weather[0].toUpperCase() + n.weather.slice(1))}.</div>` : '');
  const near = n.people.slice(0, 8).map((p) => `<li data-cit="${p.id}" class="${p.id === sel ? 'on' : ''}"><b>${esc(p.name.split(' ')[0])}</b> <span>${esc(p.doing)}</span>${p.talking ? ' 💬' : ''}<em class="muted small">${Math.round(p.d)} m</em></li>`).join('');
  const about = `<h5>About you</h5>${near ? `<ul class="obs-list">${near}</ul>` : '<p class="muted small">No one out of doors near here.</p>'}${n.inside ? `<p class="muted small">${n.inside} indoors.</p>` : ''}`;
  const talks = n.talks.length ? `<h5>Talks under way</h5><ul class="obs-list">${n.talks.map((t) => `<li data-listen="${esc(t.key)}">🔊 <b>${esc(t.names.slice(0, 3).join(', '))}</b>${t.about ? ` <span>${esc(t.about)}</span>` : ''}</li>`).join('')}</ul>` : '';
  const gath = n.gatherings.length ? `<h5>Today</h5><ul class="obs-list">${n.gatherings.map((g) => `<li>${esc(g.what)} <span class="muted small">${esc(g.names.join(', '))}</span></li>`).join('')}</ul>` : '';
  const keys = `<p class="obs-keys muted small">${n.thinking ? 'W A S D walk · Q E turn · click someone to see them · T speak with them · X listen to a talk' : 'W A S D walk · Q E turn · click someone to see them'}${sel !== undefined ? ' · F follow their life' : ''}</p>`;
  return head + about + talks + gath + keys;
}

// ─── a life now ───────────────────────────────────────────────────────────────
export interface LifeNow {
  id: number; name: string; age: number; what: string; home?: string;
  now?: string; where?: string; with: string[];
  day: { h: number; txt: string; cur: boolean }[];
  talks: { id: number; when: string; with: string; about: string; last?: string; live: boolean }[];
  people: { id: number; name: string; is: string; warm: number }[];
  lately: { when: string; txt: string }[];
  feels?: string;
}

const BOND: Record<string, string> = { friend: 'a friend', close: 'a close friend', rival: 'a rival', estranged: 'estranged', drawn: 'drawn to them', courting: 'courting', spurned: 'spurned' };
const KIN: Record<string, string> = { spouse: 'spouse', parent: 'parent', child: 'child', sibling: 'sibling' };
const FEEL: [string, string][] = [['joy', 'glad'], ['sorrow', 'sorrowful'], ['fear', 'afraid'], ['anger', 'angry'], ['hope', 'hopeful']];

/** One person's life as it stands now: `pose` is where presence has them at `hour`, if they are in the thinking town. */
export function lifeNow(w: World, id: number, hour?: number, pose?: Pose): LifeNow | undefined {
  const c = w.cById.get(id);
  if (!c) return undefined;
  const M = w.ext.mind, m = M?.minds.find((x) => x.id === id), home = w.sById.get(c.home)?.name;
  const slots = m?.life && m.life.day.t === w.tick ? m.life.day.slots : [];
  let cur = -1;
  if (hour !== undefined) slots.forEach((s, i) => { if (s.h <= hour) cur = i; });
  if (hour !== undefined && cur < 0 && slots.length) cur = slots.length - 1; // before waking: still last night's sleep
  const day = slots.map((s, i) => ({ h: s.h, txt: s.txt, cur: i === cur }));
  const now = pose ? (pose.act === 'walk' && pose.to ? `walking to ${pose.to}` : pose.doing) : cur >= 0 ? slots[cur].txt : undefined;
  const where = pose ? (pose.act === 'walk' ? undefined : pose.place) : undefined;
  const withs = (pose?.with ?? []).filter((x) => x !== id).map((x) => first(w, x));
  // talks they took part in, the latest first
  const talks = (M?.convs ?? []).filter((v) => v.a === id || v.b === id || (v.more ?? []).includes(id)).slice(-40).reverse().slice(0, 4).map((v) => {
    const others = [v.a, v.b, ...(v.more ?? [])].filter((x) => x !== id && x >= 0);
    const last = [...v.lines].reverse().find((l) => l.txt);
    return { id: v.id, when: when(w, v.t), with: others.length ? others.map((x) => first(w, x)).join(', ') : v.a < 0 || v.b < 0 ? 'a voice' : 'someone', about: v.subj ?? v.why, last: last ? `${first(w, last.who)}: ${last.txt}` : undefined, live: !!v.live };
  });
  // the people in their life: family first, then those they feel most about
  const ppl = new Map<number, { id: number; name: string; is: string; warm: number }>();
  for (const o of [c.spouse, ...c.parents, ...c.children]) {
    const x = o !== undefined && o >= 0 ? w.cById.get(o) : undefined;
    if (x) ppl.set(x.id, { id: x.id, name: x.name, is: KIN[kinOf(c, x)] ?? 'family', warm: c.rel.get(x.id) ?? 0 });
  }
  const soc = m?.soc ?? {};
  const others = [...c.rel.entries()].filter(([o]) => !ppl.has(o) && w.cById.has(o)).map(([o, v]) => ({ o, v, s: soc[String(o)] }))
    .sort((a, b) => Math.abs(b.v) + (b.s?.st ? 40 : 0) - (Math.abs(a.v) + (a.s?.st ? 40 : 0))).slice(0, 6);
  for (const { o, v, s } of others) {
    const x = w.cById.get(o)!;
    ppl.set(o, { id: o, name: x.name, is: s?.st ? BOND[s.st] : s?.rift ? 'at odds' : v > 40 ? 'well liked' : v > 10 ? 'liked' : v < -30 ? 'disliked' : v < -5 ? 'not trusted' : 'known', warm: v });
  }
  // what has happened to them lately: their own episodes, else their memories and the events of their life
  const lately: { t: number; txt: string }[] = [];
  for (const e of m?.ep ?? []) if (e.k !== 'talk') lately.push({ t: e.t, txt: e.txt });
  for (const x of c.mem) lately.push({ t: x.t, txt: x.txt });
  for (const x of c.hist) lately.push({ t: x.t, txt: x.txt });
  const seen = new Set<string>();
  const late = lately.sort((a, b) => b.t - a.t).filter((x) => { const k = x.txt.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 5).map((x) => ({ when: when(w, x.t), txt: x.txt }));
  const feel = m ? FEEL.map(([k, word]) => [word, (m.emo as unknown as Record<string, number>)[k] ?? 0] as const).sort((a, b) => b[1] - a[1])[0] : undefined;
  return {
    id, name: c.name, age: Math.floor((w.tick - c.born) / DAYS_PER_YEAR), what: c.title ?? (c.prof === 'child' ? 'child' : PROF_LABEL[c.prof].toLowerCase()), home,
    now, where, with: withs, day, talks, people: [...ppl.values()].slice(0, 8), lately: late,
    feels: feel && feel[1] > 0.35 ? feel[0] : undefined,
  };
}

export function lifeSheet(n: LifeNow, how: string): string {
  const head = `<div class="obs-h"><b>👤 ${esc(n.name)}</b><span class="muted small">${n.age}, ${esc(n.what)}${n.home ? ` of ${esc(n.home)}` : ''}</span></div>`;
  const now = n.now ? `<div class="obs-now">${esc(n.now[0].toUpperCase() + n.now.slice(1))}${n.where && !n.now.includes(n.where) ? ` <span class="muted">· ${esc(n.where)}</span>` : ''}${n.with.length ? ` <span class="muted">· with ${esc(n.with.join(', '))}</span>` : ''}${n.feels ? ` <span class="muted">· ${esc(n.feels)}</span>` : ''}</div>` : '';
  const day = n.day.length ? `<h5>Today</h5><ol class="obs-day">${n.day.map((d) => `<li class="${d.cur ? 'cur' : ''}"><em>${hm(d.h)}</em> ${esc(d.txt)}</li>`).join('')}</ol>` : '';
  const talks = n.talks.length ? `<h5>Talks</h5><ul class="obs-list">${n.talks.map((t) => `<li data-conv="${t.id}">${t.live ? '💬' : '🗨️'} <b>${esc(t.with)}</b> <span>${esc(t.about)}</span> <em class="muted small">${esc(t.when)}</em>${t.last ? `<q>${esc(t.last.length > 110 ? t.last.slice(0, 107) + '…' : t.last)}</q>` : ''}</li>`).join('')}</ul>` : '';
  const people = n.people.length ? `<h5>People</h5><ul class="obs-ppl">${n.people.map((p) => `<li data-cit="${p.id}" class="${p.warm > 10 ? 'warm' : p.warm < -5 ? 'cold' : ''}"><b>${esc(p.name.split(' ')[0])}</b> <span>${esc(p.is)}</span></li>`).join('')}</ul>` : '';
  const lately = n.lately.length ? `<h5>Lately</h5><ul class="obs-list">${n.lately.map((x) => `<li>${esc(x.txt)} <em class="muted small">${esc(x.when)}</em></li>`).join('')}</ul>` : '';
  const keys = `<p class="obs-keys muted small">${esc(how)} · F: ${how.startsWith('From behind') ? 'through their eyes' : how.startsWith('Through') ? 'from above' : 'from behind'} · , . the previous or next person · Esc stop</p>`;
  return head + now + day + talks + people + lately + keys;
}
