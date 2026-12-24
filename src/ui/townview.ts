// ─── Town view overlay: walk the streets of one settlement ──────────────────
import type { World } from '../sim/world';
import { PROF_LABEL } from '../sim/world';
import { townPlan, type TownPlan, type Lot } from '../sim/townplan';
import { BUILDINGS } from '../sim/economy';
import { ESTATES } from '../sim/persona';
import { BIOME_NAMES, SEASONS, type Citizen, type Settlement } from '../sim/types';
import { posesAt, presenceDay, talksAt, type PresenceDay } from '../sim/presence';
import { TownView, hourName, type TownHit } from '../render/townview';
import { esc, citLink, facLink, portrait } from './dom';
import { fmt } from '../core/util';

const name = (c: { name: string; surname: string }) => `${c.name} ${c.surname}`;
const USE_TEXT = { farm: 'Fields', fish: 'Fishing grounds', wood: 'Woodland being felled', hunt: 'Hunting grounds', mine: 'Quarry and mine' } as const;

export class TownOverlay {
  el: HTMLElement;
  view: TownView;
  plan: TownPlan | null = null;
  sid = -1;
  private lastPlan = -1;
  private lastInfo = '';
  private drag: { x: number; y: number; px: number; py: number; moved: boolean } | null = null;
  /** The view's hours run on their own: a day of the town takes this many seconds to watch. */
  static DAY_SECONDS = 48;
  hoursHeld = false;
  /** At the live pace the hours are the world's own, not the picture's. */
  lived: number | undefined;
  private lastTime = -1;
  private lastClock = '';

  constructor(host: HTMLElement, public w: World, private onCitizen: (id: number) => void) {
    this.el = document.createElement('div');
    this.el.id = 'townview';
    this.el.innerHTML = `<canvas></canvas><div class="tv-head"></div><div class="tv-info"></div>
      <div class="tv-clock small"><span class="tv-time" title="The town view keeps its own hours; the world counts whole days. Who goes where comes from today's plan."></span><button data-tv="hold" title="Stop or start the town's hours">⏸ Hours</button></div>
      <div class="tv-legend small">Drag to look around · wheel to zoom · click a home, building, field or person · <kbd>Esc</kbd> back to the map</div>`;
    host.appendChild(this.el);
    this.view = new TownView(this.el.querySelector('canvas')!, w);
    const cv = this.view.canvas;
    cv.addEventListener('mousedown', (e) => { this.drag = { x: e.clientX, y: e.clientY, px: this.view.panX, py: this.view.panY, moved: false }; });
    window.addEventListener('mouseup', (e) => {
      if (!this.drag || !this.isOpen) { this.drag = null; return; }
      const moved = this.drag.moved;
      this.drag = null;
      if (moved || e.target !== cv) return;
      const r = cv.getBoundingClientRect();
      const h = this.view.hit(e.clientX - r.left, e.clientY - r.top);
      this.view.selected = h;
      this.lastInfo = '';
      if (h.kind === 'cit') this.onCitizen(h.id);
      this.renderInfo();
    });
    cv.addEventListener('mousemove', (e) => {
      const r = cv.getBoundingClientRect();
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
        this.view.panX = this.drag.px + dx; this.view.panY = this.drag.py + dy;
        return;
      }
      this.view.hover = this.view.hit(e.clientX - r.left, e.clientY - r.top);
      cv.style.cursor = this.view.hover.kind === 'none' ? 'grab' : 'pointer';
    });
    cv.addEventListener('mouseleave', () => { this.view.hover = { kind: 'none' }; });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      const mx = e.clientX - r.left - r.width / 2, my = e.clientY - r.top - r.height / 2;
      const k = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const z = Math.min(3, Math.max(0.3, this.view.zoom * k));
      const f = z / this.view.zoom;
      this.view.panX = mx - (mx - this.view.panX) * f; this.view.panY = my - (my - this.view.panY) * f;
      this.view.zoom = z;
    }, { passive: false });
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-tv]') as HTMLElement | null;
      if (!b) return;
      if (b.dataset.tv === 'close') this.close();
      else if (b.dataset.tv === 'fit' && this.plan) this.view.fit(this.plan);
      else if (b.dataset.tv === 'hold') { this.hoursHeld = !this.hoursHeld; this.lastClock = ''; }
      else if (b.dataset.tv === 'lot') { this.view.selected = { kind: 'lot', id: b.dataset.id! }; this.lastInfo = ''; this.renderInfo(); }
    });
    window.addEventListener('resize', () => { if (this.isOpen) this.view.resize(); });
  }

  get isOpen() { return this.el.classList.contains('on'); }

  open(sid: number) {
    const s = this.w.sById.get(sid);
    if (!s) return false;
    this.sid = sid;
    this.el.classList.add('on');
    this.view.resize();
    this.plan = townPlan(this.w, s);
    this.lastPlan = this.w.tick;
    this.view.selected = { kind: 'none' };
    this.view.hour = 7; // the morning walk to work
    this.lastTime = -1;
    this.view.fit(this.plan);
    this.lastInfo = '';
    this.renderHead();
    this.renderInfo();
    return true;
  }
  close() { this.el.classList.remove('on'); this.sid = -1; this.plan = null; }
  setWorld(w: World) { this.w = w; this.view.w = w; this.close(); }

  /** Called every animation frame while open. */
  frame(time: number, marked: number[]) {
    const s = this.w.sById.get(this.sid);
    if (!s || s.abandoned !== undefined) { this.close(); return; }
    if (this.w.tick !== this.lastPlan) {
      this.plan = townPlan(this.w, s);
      this.lastPlan = this.w.tick;
      this.renderHead();
      this.renderInfo();
    }
    this.view.marked = new Set(marked);
    if (this.lived !== undefined && !this.hoursHeld) this.view.hour = this.lived;
    else if (!this.hoursHeld && this.lastTime >= 0) this.view.hour = (this.view.hour + (Math.min(250, time - this.lastTime) / 1000) * (24 / TownOverlay.DAY_SECONDS)) % 24;
    this.lastTime = time;
    this.present(s);
    this.renderClock();
    this.view.draw(this.plan!, time);
  }

  /** Where the town's thinking people are at the view's hour: rebuilt each day, and when a talk begins or ends. */
  private presence: PresenceDay | null = null;
  private presenceKey = '';
  private present(s: Settlement) {
    const M = this.w.ext.mind;
    if (!M?.life || M.set !== s.id || !this.plan) { this.view.poses.clear(); this.presence = null; return; }
    const talks = talksAt(this.w, s.id, this.view.hour), key = `${this.plan.tick}:${talks.map((t) => `${t.conv}/${t.ids.join('.')}`).join(',')}`;
    if (key !== this.presenceKey || !this.presence) { this.presence = presenceDay(this.w, this.plan, talks); this.presenceKey = key; }
    this.view.poses = posesAt(this.presence, this.view.hour);
  }

  private renderClock() {
    const h = this.view.hour;
    const p = this.plan;
    let out = 0, walking = 0;
    if (p) {
      const byId = new Map(p.lots.map((l) => [l.id, l]));
      for (const f of p.people) { const at = this.view.placeAt(p, f, h, byId); if (at?.out) { out++; if (at.walking) walking++; } }
    }
    const hh = Math.floor(h), mm = Math.floor((h - hh) * 6) * 10;
    // only the text changes, so the button stays put under the pointer
    const txt = `🕓 ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ${hourName(h)} · ${out} out of doors${walking ? `, ${walking} on the move` : ''}`;
    const btn = this.hoursHeld ? '▶ Hours' : '⏸ Hours';
    if (txt + btn === this.lastClock) return;
    this.lastClock = txt + btn;
    this.el.querySelector('.tv-time')!.textContent = txt;
    this.el.querySelector('.tv-clock [data-tv="hold"]')!.textContent = btn;
  }

  private renderHead() {
    const w = this.w, s = w.sById.get(this.sid), p = this.plan;
    if (!s || !p) return;
    const f = w.fById.get(s.faction);
    const gov = w.cById.get(s.leader);
    this.el.querySelector('.tv-head')!.innerHTML = `<div><b>${esc(s.name)}</b> <span class="muted small">${f ? facLink(w, f.id) : ''} · ${SEASONS[w.seasonIdx]} of year ${w.year}</span></div>
      <div class="small">${p.housing.people} people in ${p.households.length} households · housing for ${p.housing.capacity}${p.housing.tents ? ` · <span class="neg">${p.housing.tents} tent${p.housing.tents > 1 ? 's' : ''}</span>` : ''}${p.away.length ? ` · ${p.away.length} away` : ''} · treasury ${fmt(Math.round(s.treasury))}${gov ? ` · governed by ${citLink(w, gov.id)}` : ''}</div>
      <div class="tv-btns"><button data-tv="fit" title="Fit the town">⤢</button><button data-tv="close" title="Back to the map (Esc)">✕ Map</button></div>`;
  }

  private renderInfo() {
    const html = this.info(this.view.selected);
    if (html === this.lastInfo) return;
    this.lastInfo = html;
    this.el.querySelector('.tv-info')!.innerHTML = html;
  }

  private personRow(c: Citizen, extra = '') {
    const w = this.w, p = this.plan!;
    const fig = p.people.find((x) => x.id === c.id);
    const away = p.away.find((x) => x.id === c.id);
    return `<li>${portrait(w, c, 22)} ${citLink(w, c.id)} <span class="muted small">${PROF_LABEL[c.prof]}, ${Math.floor(w.ageOf(c))}${extra} · ${esc(away?.why ?? fig?.doing ?? '')}</span></li>`;
  }
  private people(ids: number[], max = 40) {
    const cs = ids.map((id) => this.w.cById.get(id)).filter((c): c is Citizen => !!c);
    return `<ul class="tv-list">${cs.slice(0, max).map((c) => this.personRow(c)).join('')}${cs.length > max ? `<li class="muted small">and ${cs.length - max} more</li>` : ''}</ul>`;
  }

  private info(h: TownHit): string {
    const w = this.w, p = this.plan, s = w.sById.get(this.sid);
    if (!p || !s) return '';
    if (h.kind === 'cit') {
      const c = w.cById.get(h.id);
      if (!c) return '<p class="muted">They are no longer here.</p>';
      const fig = p.people.find((x) => x.id === c.id);
      const home = p.lots.find((l) => l.residents.includes(c.id));
      const work = fig?.lot && fig.lot !== home?.id ? p.lots.find((l) => l.id === fig.lot) : undefined;
      return `<div class="tv-card">${portrait(w, c, 48)}<div><b>${citLink(w, c.id)}</b><div class="small">${PROF_LABEL[c.prof]}, ${Math.floor(w.ageOf(c))}${c.title ? ` · ${esc(c.title)}` : ''}</div><div class="small muted">${esc(fig?.doing ?? '')}</div></div></div>
        <p class="small">${home ? `Lives in <a class="lnk" data-tv="lot" data-id="${home.id}">${esc(this.lotName(home))}</a>` : 'Has no bed in town'}${work ? ` · now at <a class="lnk" data-tv="lot" data-id="${work.id}">${esc(this.lotName(work))}</a>` : ''}${fig?.tile !== undefined ? ` · working the land (${BIOME_NAMES[w.T.biome[fig.tile]].toLowerCase()})` : ''}.</p>
        <p class="small">${fmt(Math.floor(c.wealth))} coins · ${ESTATES[c.estate]} · mood ${Math.round(c.happy * 100)}% · health ${Math.round(c.health * 100)}%</p>`;
    }
    if (h.kind === 'lot') {
      const l = p.lots.find((x) => x.id === h.id);
      if (!l) return '';
      return `<h4>${esc(this.lotName(l))}</h4>${this.lotBody(l)}`;
    }
    if (h.kind === 'field') {
      const T = w.T, ti = h.tile;
      const fd = p.fields.find((x) => x.tile === ti);
      const fert = T.fertMax[ti] > 0 ? Math.round((T.fert[ti] / T.fertMax[ti]) * 100) : 0;
      return `<h4>${fd ? USE_TEXT[fd.use] : BIOME_NAMES[T.biome[ti]]}</h4><p class="small">${BIOME_NAMES[T.biome[ti]]}${T.river[ti] ? ', by the river' : ''}${T.road[ti] > 0.25 ? ', on a road' : ''}. Soil ${fert}% of its best${T.woodMax[ti] > 0.1 ? ` · timber ${Math.round((T.wood[ti] / T.woodMax[ti]) * 100)}%` : ''}${T.stone[ti] > 0.1 ? ' · stone' : ''}${T.ore[ti] > 0.1 ? ' · ore' : ''}${T.fish[ti] > 0.1 ? ' · fish' : ''}.</p>
        ${fd ? `<p class="small">${fd.workers.length} at work here:</p>${this.people(fd.workers)}` : '<p class="muted small">Nobody from the town works this land today.</p>'}`;
    }
    const counts = new Map<string, number>();
    for (const l of p.lots) counts.set(l.kind, (counts.get(l.kind) ?? 0) + 1);
    return `<h4>${esc(s.name)} today</h4>
      <p class="small">${counts.get('dwelling') ?? 0} households own a home; the rest share ${(counts.get('house') ?? 0) + (counts.get('longhouse') ?? 0)} communal house${(counts.get('house') ?? 0) + (counts.get('longhouse') ?? 0) === 1 ? '' : 's'}${p.housing.tents ? ` and ${p.housing.tents} tent${p.housing.tents > 1 ? 's' : ''}, for want of room` : ''}. ${p.fields.length} tiles of land are worked.</p>
      ${p.away.length ? `<p class="small">Away from town:</p><ul class="tv-list">${p.away.slice(0, 20).map((a) => { const c = w.cById.get(a.id); return c ? `<li>${citLink(w, c.id)} <span class="muted small">${esc(a.why)}</span></li>` : ''; }).join('')}</ul>` : ''}
      <p class="muted small">Click a home, a building, a field or a person. Everything here is drawn from the town as it stands: its households, buildings, works and people.</p>`;
  }

  lotName(l: Lot): string {
    const w = this.w;
    const head = l.household !== undefined ? w.cById.get(l.household) : undefined;
    switch (l.kind) {
      case 'plaza': return 'The square';
      case 'keep': return `The keep, home of ${head ? name(head) : 'the ruler'}`;
      case 'dwelling': return `${['', 'Hut', 'House', 'Manor'][l.estate ?? 1]} of the ${head?.surname ?? ''} household`;
      case 'longhouse': return 'The longhouse';
      case 'house': return 'Communal house';
      case 'tents': return 'Tents';
      case 'site': return `Building site: ${BUILDINGS[l.type!].name.toLowerCase()}`;
      default: return BUILDINGS[l.type!].name;
    }
  }

  private lotBody(l: Lot): string {
    const w = this.w, s = w.sById.get(this.sid)!;
    const here = l.present.filter((id) => !l.residents.includes(id));
    switch (l.kind) {
      case 'plaza': return `${here.length || l.present.length ? `<p class="small">In the square now:</p>${this.people(l.present)}` : '<p class="muted small">The square is quiet.</p>'}`;
      case 'keep': case 'dwelling': {
        const head = l.household !== undefined ? w.cById.get(l.household) : undefined;
        return `<p class="small">${ESTATES[l.estate ?? 0][0].toUpperCase() + ESTATES[l.estate ?? 0].slice(1)}. ${l.residents.length} ${l.residents.length === 1 ? 'person lives' : 'people live'} here.</p>${this.people(l.residents)}`;
      }
      case 'longhouse': case 'house': return `<p class="small">Shared by those without a home of their own: ${l.residents.length} of ${l.cap} places taken${l.built !== undefined ? `; built ${w.dateStr(l.built)}` : ''}.</p>${this.people(l.residents)}`;
      case 'tents': return `<p class="small">The town's houses are full; ${l.residents.length} sleep under canvas until more are built.</p>${this.people(l.residents)}`;
      case 'site': {
        const b = s.building;
        return `<p class="small">${b ? `${Math.round((b.progress / Math.max(1, b.need)) * 100)}% done${b.wood > 0.01 || b.stone > 0.01 ? `; waiting for ${b.wood > 0.01 ? `${Math.ceil(b.wood)} wood ` : ''}${b.stone > 0.01 ? `${Math.ceil(b.stone)} stone` : ''}` : ''}${b.started !== undefined ? `; begun ${w.dateStr(b.started)}` : ''}.` : ''} ${BUILDINGS[l.type!].desc}.</p>${here.length ? `<p class="small">At work:</p>${this.people(here)}` : '<p class="muted small">Nobody is working on it today.</p>'}`;
      }
      default: return `<p class="small">${BUILDINGS[l.type!].desc}.${l.built !== undefined ? ` Built ${w.dateStr(l.built)}.` : ''}</p>${here.length ? `<p class="small">Inside now:</p>${this.people(here)}` : '<p class="muted small">Nobody is inside today.</p>'}`;
    }
  }
}

