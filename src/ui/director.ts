// ─── Director Mode: an automatic camera that films the world as it happens ───
// It watches the event log, picks the beats worth showing (sim/director.ts scores
// them), cuts to them on the map or in the town view, captions them with the
// recorded text, and keeps a reel that can be exported as a story file.
import type { World } from '../sim/world';
import type { WorldEvent } from '../sim/types';
import type { Renderer } from '../render/renderer';
import type { TownOverlay } from './townview';
import { beatsFrom, sceneOf, scoreBeat, worldScene, storyOf, storyFile, storyScript, type Scene, type Story } from '../sim/director';
import { DAYS_PER_YEAR } from '../sim/types';
import { esc, toast } from './dom';
import { openModal, modalOpen } from './modals';

export interface DirectorHost {
  w: World; r: Renderer; town?: TownOverlay; speed: number; follow: boolean;
  setSpeed(n: number): void;
  select(s: { kind: 'citizen' | 'settlement' | 'faction' | 'world'; id?: number }, push?: boolean): void;
  openTown(sid?: number): void; closeTown(): void;
}

const CAT_ICON: Record<string, string> = {
  war: '⚔️', politics: '👑', religion: '🔆', discovery: '💡', disaster: '🌋', death: '🕯️', birth: '👶', settlement: '🏘', economy: '💰', social: '💬', divine: '✨', world: '🌍',
};
const REEL_MAX = 80;
/** Lowest score a beat needs to interrupt the quiet (an importance-3 event of an ordinary kind). */
const WORTH = 30;

interface Shot { scene: Scene; start: number; hold: number; still: boolean; record: boolean }

export class Director {
  on = false;
  held = false;
  townCuts = true;
  reel: Scene[] = [];
  shot?: Shot;
  shots = 0;
  private lastId = -1;
  private pending: WorldEvent[] = [];
  private inTown = false;
  private interludes = 0;
  private lastCat?: string;
  private lastFac?: number;
  private cap: HTMLElement;

  constructor(wrap: HTMLElement, private app: DirectorHost) {
    this.cap = document.createElement('div');
    this.cap.id = 'dircap';
    wrap.appendChild(this.cap);
  }

  get w() { return this.app.w; }

  start(now = performance.now()) {
    if (this.on) return;
    this.on = true;
    this.held = false;
    this.pending = [];
    this.lastId = this.w.events.length ? this.w.events[this.w.events.length - 1].id : -1;
    if (this.app.speed === 0) this.app.setSpeed(2);
    const open = worldScene(this.w, this.w.tick, 'interlude');
    if (open) this.cut({ ...open, kind: 'interlude', title: `${this.w.settings.name}, year ${this.w.year}` }, now, false);
  }

  stop() {
    if (!this.on) return;
    this.on = false;
    this.shot = undefined;
    this.cap.classList.remove('on');
    if (this.inTown) this.app.closeTown();
    this.inTown = false;
  }

  setWorld() { this.stop(); this.reel = []; this.shots = 0; }

  /** Show the scene on the map: for shots of the land and realms, and for a town shot whose town is gone. */
  private toMap(scene: Scene) {
    const w = this.w, r = this.app.r, cam = scene.camera;
    if (cam.zoom === 0) r.flyTo(w.T.W / 2, w.T.H / 2, Math.min(r.viewW / w.T.W, r.viewH / w.T.H));
    else r.flyTo(cam.x, cam.y, cam.zoom);
  }

  /** Called every animation frame. */
  frame(now: number) {
    if (!this.on || !this.w) return;
    this.collect();
    // the town being filmed emptied or was abandoned, and its view closed: show the place on the map instead
    if (this.inTown && !this.app.town?.isOpen) { this.inTown = false; if (this.shot) this.toMap(this.shot.scene); }
    if (modalOpen()) return;
    const s = this.shot;
    if (s && !s.still && now - s.start > 1600) { s.still = true; if (s.record) s.scene.still = this.capture(); }
    if (s && (this.held || now - s.start < s.hold)) return;
    this.next(now);
  }

  /** New events since the last frame join the waiting list; stale ones leave it. */
  private collect() {
    const ev = this.w.events;
    let i = ev.length - 1;
    while (i >= 0 && ev[i].id > this.lastId) i--;
    for (let j = i + 1; j < ev.length; j++) {
      const e = ev[j];
      if (e.imp >= 3 || (e.imp >= 2 && e.cit !== undefined && this.follows().has(e.cit))) this.pending.push(e);
    }
    if (ev.length) this.lastId = Math.max(this.lastId, ev[ev.length - 1].id);
    const t = this.w.tick;
    this.pending = this.pending.filter((e) => t - e.t <= 90);
    if (this.pending.length > 400) this.pending.splice(0, this.pending.length - 400);
  }

  private follows() {
    const f = new Set<number>(this.w.ext.bookmarks);
    const p = this.w.ext.player;
    if (p && p.cit >= 0) f.add(p.cit);
    return f;
  }

  /** Cut to the best waiting beat; with nothing worth it, an interlude once the current shot has run long enough. */
  next(now = performance.now(), force = false) {
    const w = this.w;
    const ready = this.pending.filter((e) => e.t < w.tick); // the day is over, so its beat is complete
    const realm = w.ext.player?.realm;
    let best: ReturnType<typeof beatsFrom>[number] | undefined, bs = -Infinity;
    for (const b of beatsFrom(ready)) {
      const sc = scoreBeat(b, { lastCat: this.lastCat as never, lastFac: this.lastFac, follow: this.follows(), realm });
      if (sc > bs || (sc === bs && best && b.lead.id < best.lead.id)) { bs = sc; best = b; }
    }
    if (best && bs >= WORTH) {
      const ids = new Set(best.events.map((e) => e.id));
      this.pending = this.pending.filter((e) => !ids.has(e.id));
      this.cut(sceneOf(w, best), now, true);
      return;
    }
    if (!force && this.shot && now - this.shot.start < this.shot.hold + 5000) return;
    this.cut(this.interlude(), now, false);
  }

  /** A quiet moment: the world as it stands, its largest town, or an army on the march. */
  private interlude(): Scene {
    const w = this.w;
    const k = this.interludes++ % 3;
    const base = worldScene(w, w.tick, 'interlude')!;
    if (k === 1) {
      const s = w.settlements.filter((x) => (x._pop ?? 0) > 0).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0) || a.id - b.id)[0];
      const f = s && w.fById.get(s.faction);
      if (s) return {
        ...base, id: `i${w.tick}t`, title: s.name, category: 'settlement',
        lines: [`${s._pop} people live in ${s.name}${f ? `, in the ${f.name}` : ''}.`], narration: `${w.season} of year ${w.year}. ${s._pop} people live in ${s.name}${f ? `, in the ${f.name}` : ''}.`,
        camera: { x: s.x, y: s.y, zoom: 11, view: 'town', settlement: s.id },
      };
    }
    if (k === 2 && w.armies.length) {
      const a = w.armies.slice().sort((x, y) => y.soldiers.length - x.soldiers.length || x.id - y.id)[0];
      const from = w.sById.get(a.from), to = w.sById.get(a.target), f = w.fById.get(a.faction);
      const txt = `An army of ${a.soldiers.length}${f ? ` of the ${f.name}` : ''} ${a.state === 'march' ? `marches${to ? ` on ${to.name}` : ''}` : `returns${from ? ` to ${from.name}` : ''}`}.`;
      return { ...base, id: `i${w.tick}a`, title: 'On the march', category: 'war', lines: [txt], narration: `${w.season} of year ${w.year}. ${txt}`, camera: { x: a.x, y: a.y, zoom: 9, view: 'map' } };
    }
    return base;
  }

  /** Point the camera, caption the shot, and keep it in the reel. */
  cut(scene: Scene, now: number, record: boolean) {
    const app = this.app, w = this.w;
    const prev = this.shot;
    if (prev && prev.record && !prev.still) { prev.still = true; prev.scene.still = this.capture(); } // cut short: keep what was on screen
    const cam = scene.camera;
    const ts = cam.view === 'town' && this.townCuts && cam.settlement !== undefined ? w.sById.get(cam.settlement) : undefined;
    app.follow = false;
    const was = this.inTown;
    if (ts && ts.abandoned === undefined) app.openTown(ts.id);
    this.inTown = !!ts && ts.abandoned === undefined && !!app.town?.isOpen;
    if (!this.inTown) { if (was && app.town?.isOpen) app.closeTown(); this.toMap(scene); }
    const lead = scene.cast.find((c) => c.alive);
    if (lead) app.select({ kind: 'citizen', id: lead.id }, false);
    else if (cam.settlement !== undefined && w.sById.has(cam.settlement)) app.select({ kind: 'settlement', id: cam.settlement }, false);
    this.shot = { scene, start: now, hold: Math.max(4000, scene.seconds * 1000), still: false, record };
    this.shots++;
    if (scene.kind === 'event') {
      this.lastCat = scene.category;
      const e = w.eventById(scene.events[0]);
      this.lastFac = e?.fac;
    }
    if (record) {
      this.reel.push(scene);
      if (this.reel.length > REEL_MAX) this.reel.shift();
    }
    this.caption(scene);
  }

  private caption(s: Scene) {
    const why = s.why.length ? `<div class="dc-why">${s.why.map((c) => `<p><b>Earlier, ${esc(c.date)}:</b> ${esc(c.txt)}</p>`).join('')}</div>` : '';
    const ctx = s.context.length ? `<div class="dc-ctx">${s.context.map(esc).join(' ')}</div>` : '';
    this.cap.innerHTML = `<div class="dc-k">${CAT_ICON[s.category] ?? '•'} ${esc(s.date)}${s.kind === 'interlude' ? ' · <span class="muted">meanwhile</span>' : ''}</div>
      <h3>${esc(s.title)}</h3><div class="dc-lines">${s.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>${why}${ctx}
      <i class="dc-bar" style="animation-duration:${Math.max(4000, s.seconds * 1000)}ms"></i>`;
    this.cap.classList.remove('on');
    void this.cap.offsetWidth; // restart the entrance animation
    this.cap.classList.add('on');
    this.cap.classList.toggle('held', this.held);
  }

  hold(on = !this.held) {
    this.held = on;
    this.cap.classList.toggle('held', on);
    if (!on && this.shot) this.shot.start = performance.now() - this.shot.hold + 1500; // move on shortly
  }

  /** A picture of the shot as it stands (the map or the town), 640×360 JPEG. */
  capture(): string | undefined {
    const src = (this.inTown ? this.app.town?.view.canvas : document.getElementById('map')) as HTMLCanvasElement | null;
    if (!src || !src.width || !src.height) return undefined;
    const c = document.createElement('canvas');
    c.width = 640; c.height = 360;
    const g = c.getContext('2d')!;
    const k = Math.max(c.width / src.width, c.height / src.height);
    const dw = src.width * k, dh = src.height * k;
    g.drawImage(src, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
    try { return c.toDataURL('image/jpeg', 0.72); } catch { return undefined; }
  }

  exportReel(): Story { return storyFile(this.w, this.reel, 'reel', { title: `${this.w.settings.name}: as filmed, years ${yearOf(this.reel[0]?.t ?? this.w.tick)} to ${yearOf(this.reel[this.reel.length - 1]?.t ?? this.w.tick)}` }); }
  exportHistory(fromYear: number, toYear: number, n: number): Story {
    const from = (fromYear - 1) * DAYS_PER_YEAR, to = Math.min(this.w.tick, toYear * DAYS_PER_YEAR - 1);
    return storyFile(this.w, storyOf(this.w, from, to, n, this.follows()), 'history');
  }
}

const yearOf = (t: number) => Math.floor(t / DAYS_PER_YEAR) + 1;

export function directorHud(d: Director): string {
  const s = d.shot?.scene;
  return `<div class="lh-top"><div class="dh-ico">🎬</div><div><b>Director</b><div class="small muted">${d.shots} shot${d.shots === 1 ? '' : 's'} · ${d.reel.length} in the reel</div></div></div>
    <div class="dh-now small">${s ? `${s.kind === 'interlude' ? 'Meanwhile: ' : 'Now: '}<b>${esc(s.title)}</b>` : 'Waiting for something to happen…'}</div>
    <div class="lh-acts dh-acts">
      <button data-dir="next" title="Cut to the next shot (N)"><span>⏭</span><em>Next</em></button>
      <button data-dir="hold" class="${d.held ? 'on' : ''}" title="Stay on this shot (K)"><span>${d.held ? '▶' : '⏸'}</span><em>${d.held ? 'Go on' : 'Hold'}</em></button>
      <button data-dir="town" class="${d.townCuts ? 'on' : ''}" title="Cut into the town view for what happens in towns"><span>🏘</span><em>Towns</em></button>
      <button data-dir="reel" title="The reel, and export a story (E)"><span>🎞</span><em>Export</em></button>
    </div>`;
}

function download(name: string, text: string, mime: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'world';

/** The reel, and the story of any span of history, as files for Remotion or HyperFrames. */
export function storyDialog(w: World, d: Director, onExport?: (what: string) => void) {
  const first = Math.min(w.chronicle[0]?.t ?? w.tick, w.events[0]?.t ?? w.tick);
  const y0 = yearOf(first), y1 = w.year;
  const reel = d.reel.map((s, i) => `<li>${s.still ? `<img src="${s.still}" alt="">` : '<div class="noimg">no picture</div>'}<div><div class="small muted">${CAT_ICON[s.category] ?? ''} ${esc(s.date)}</div><b>${esc(s.title)}</b><div class="small">${esc(s.lines[0] ?? '')}</div></div><button data-sd="drop" data-i="${i}" title="Remove from the reel">✕</button></li>`).join('');
  const m = openModal('🎞 Story export', `
    <div class="sd-grid">
      <section><h4>The reel <span class="muted small">· ${d.reel.length} shot${d.reel.length === 1 ? '' : 's'} filmed this session</span></h4>
        ${reel ? `<ul class="sd-reel">${reel}</ul>` : '<p class="muted">Nothing filmed yet. Let the director run for a while.</p>'}
        <div class="actions"><button data-sd="reel-json" ${d.reel.length ? '' : 'disabled'}>⬇ Story file (JSON)</button><button data-sd="reel-txt" ${d.reel.length ? '' : 'disabled'}>⬇ Narration script</button><button data-sd="clear" ${d.reel.length ? '' : 'disabled'}>Clear the reel</button></div>
      </section>
      <section><h4>A span of history</h4>
        <p class="small muted">The director picks the most telling moments of the years you choose from the world's records (kept from year ${y0}).</p>
        <div class="sd-form"><label>From year <input type="number" data-sf="from" min="${y0}" max="${y1}" value="${Math.max(y0, y1 - 50)}"></label><label>to year <input type="number" data-sf="to" min="${y0}" max="${y1}" value="${y1}"></label><label>Scenes <input type="number" data-sf="n" min="3" max="30" value="12"></label><button data-sd="preview">Preview</button></div>
        <ol class="sd-prev small"></ol>
        <div class="actions"><button data-sd="hist-json">⬇ Story file (JSON)</button><button data-sd="hist-txt">⬇ Narration script</button></div>
      </section>
    </div>
    <p class="muted small">Every line in a story is an event the world recorded, quoted as it was logged, with the causes it recorded and figures it sampled at the time; only dates, titles and joining words are added. The story file gives each scene its frame timing (30 fps), camera, cast and picture, ready for a Remotion <code>&lt;Sequence&gt;</code> or a HyperFrames clip; the format is described in <code>docs/STORY_FORMAT.md</code>. The world code in the file recreates the world.</p>`, 'story pausing');
  const range = () => {
    const v = (k: string) => +(m.querySelector<HTMLInputElement>(`[data-sf="${k}"]`)!.value || 0);
    const a = Math.max(y0, Math.min(v('from'), v('to'))), b = Math.min(y1, Math.max(v('from'), v('to')));
    return { a, b, n: Math.max(3, Math.min(30, v('n') || 12)) };
  };
  m.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-sd]') as HTMLElement | null;
    if (!b || b.hasAttribute('disabled')) return;
    const k = b.dataset.sd;
    const name = slug(w.settings.name);
    if (k === 'drop') { d.reel.splice(+b.dataset.i!, 1); storyDialog(w, d); }
    else if (k === 'clear') { d.reel = []; storyDialog(w, d); }
    else if (k === 'reel-json' || k === 'reel-txt') {
      const st = d.exportReel();
      if (k === 'reel-json') download(`genesis-story-${name}-reel-y${yearOf(st.range.from)}-${yearOf(st.range.to)}.json`, JSON.stringify(st, null, 1), 'application/json');
      else download(`genesis-story-${name}-reel-y${yearOf(st.range.from)}-${yearOf(st.range.to)}.txt`, storyScript(st), 'text/plain');
      toast(`🎞 Exported ${st.scenes.length} scenes (${Math.round(st.durationInFrames / st.fps)} s).`);
      onExport?.(`Exported the reel: ${st.scenes.length} scene${st.scenes.length === 1 ? '' : 's'}, ${Math.round(st.durationInFrames / st.fps)} s, as ${k === 'reel-json' ? 'a story file' : 'a narration script'}`);
    } else {
      const { a, b: bb, n } = range();
      const st = d.exportHistory(a, bb, n);
      if (k === 'preview') {
        m.querySelector('.sd-prev')!.innerHTML = st.scenes.map((s) => `<li><span class="muted">${esc(s.date)}</span> · <b>${esc(s.title)}</b> <span class="muted">${s.seconds}s</span></li>`).join('');
        return;
      }
      if (k === 'hist-json') download(`genesis-story-${name}-y${a}-${bb}.json`, JSON.stringify(st, null, 1), 'application/json');
      else download(`genesis-story-${name}-y${a}-${bb}.txt`, storyScript(st), 'text/plain');
      toast(`🎞 Exported ${st.scenes.length} scenes (${Math.round(st.durationInFrames / st.fps)} s).`);
      onExport?.(`Exported years ${a} to ${bb}: ${st.scenes.length} scene${st.scenes.length === 1 ? '' : 's'}, ${Math.round(st.durationInFrames / st.fps)} s, as ${k === 'hist-json' ? 'a story file' : 'a narration script'}`);
    }
  });
}

