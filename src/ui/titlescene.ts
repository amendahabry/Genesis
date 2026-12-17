// The title screen's moving picture: a world seen from a slow camera at the golden hour.
// - With no world loaded, a backdrop world of its own: generated from a fixed seed and simulated for
//   its first decades while the title is up (in small slices, so the page stays responsive). What
//   the camera shows is that world as it really is; nothing on it is staged.
// - Back on the title from a game, the game's own world, paused, through the game's own renderer
//   (App applies the same `Flight` to it).
// The light's hour is the picture's alone, as in photo mode; the reduced-motion setting holds the camera still.
import { createWorld, type World } from '../sim/world';
import type { WorldSettings } from '../sim/types';
import { Renderer } from '../render/renderer';
import { GlRenderer, hideGlCanvas } from '../render/gl/glRenderer';
import { chooseEngine, loadGfx } from '../render/gl/quality';
import { esc } from './dom';

/** The backdrop world (chosen for its coasts, mountains and several realms close together). */
export const BACKDROP: WorldSettings = { name: 'Aurelia', seed: 777, width: 150, height: 94, tribes: 7, seaLevel: 0, fertility: 1, disasterRate: 1, plagueRate: 1 };
/** How many years the backdrop world lives through while the title is up. */
const BACKDROP_YEARS = 30;
const LEG_SECONDS = 22;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** A slow camera path over a world's largest towns: close over each, drawn back between them. */
export class Flight {
  private stops: { x: number; y: number; name: string; id: number }[] = [];
  private picked = 0;
  t0 = -1;
  constructor(private w: World) { this.pick(); }

  /** The stops: the largest towns, in a tour that avoids long jumps. */
  private pick() {
    const w = this.w;
    const ss = w.settlements.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0)).slice(0, 6);
    if (!ss.length) { this.stops = [{ x: w.T.W / 2, y: w.T.H / 2, name: '', id: -1 }]; return; }
    const tour = [ss.shift()!];
    while (ss.length) {
      const l = tour[tour.length - 1];
      ss.sort((a, b) => Math.hypot(a.x - l.x, a.y - l.y) - Math.hypot(b.x - l.x, b.y - l.y));
      tour.push(ss.shift()!);
    }
    this.stops = tour.map((s) => ({ x: s.x, y: s.y, name: s.name, id: s.id }));
    this.picked = w.tick;
  }

  /** Places the camera for time `t` (ms); returns the town the camera is over, if any. */
  apply(r: Renderer, t: number, still: boolean): number {
    if (this.t0 < 0) this.t0 = t;
    // the towns change as the world lives: look again each simulated decade
    if (this.w.tick - this.picked > 1200) this.pick();
    const fit = Math.min(r.viewW / this.w.T.W, r.viewH / this.w.T.H);
    const n = this.stops.length;
    const sec = still ? 0 : (t - this.t0) / 1000;
    const leg = Math.floor(sec / LEG_SECONDS), f = (sec / LEG_SECONDS) - leg;
    const a = this.stops[leg % n], b = this.stops[(leg + 1) % n];
    // linger over a town for the first half of the leg (drifting a little), then travel to the next
    const go = smooth(Math.max(0, (f - 0.45) / 0.55));
    const drift = still ? 0 : (f * 2.2);
    r.cam.x = a.x + (b.x - a.x) * go + drift * (1 - go);
    r.cam.y = a.y + (b.y - a.y) * go + drift * 0.4 * (1 - go);
    // close over the towns, drawn back on the way (in log space, so the speed of the zoom feels even)
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const near = Math.log(fit * 6.5), far = Math.log(fit * Math.max(2.2, 6.5 - dist / 9));
    r.cam.zoom = Math.exp(near + (far - near) * Math.sin(Math.PI * go));
    if (r instanceof GlRenderer) {
      r.hourHeld = true;
      // a slow sunset and back, once a minute and a half
      r.hour = still ? 17.6 : 17.7 + 1.45 * Math.sin((t - this.t0) / 90000 * Math.PI * 2 - Math.PI / 2);
    }
    return go < 0.5 ? a.id : b.id;
  }
}

/** The backdrop with no world loaded: its own world, renderer and frame loop. */
export class TitleScene {
  private host: HTMLElement;
  private canvas: HTMLCanvasElement;
  w?: World;
  r?: Renderer;
  private flight?: Flight;
  private raf = 0;
  private stopped = false;
  private onResize = () => this.r?.resize();

  constructor(parent: HTMLElement, private still: () => boolean) {
    this.host = document.createElement('div');
    this.host.id = 'title-scene';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ts-map';
    this.host.append(this.canvas);
    parent.prepend(this.host);
  }

  /** Builds the backdrop world and starts the picture (after the title has painted, so the menu is usable at once). */
  start() {
    setTimeout(() => {
      if (this.stopped) return;
      const q = new URLSearchParams(location.search).get('backdrop');
      if (q === 'off') return;
      try {
        this.w = createWorld({ ...BACKDROP, seed: q && /^\d+$/.test(q) ? +q : BACKDROP.seed });
        const webgl = chooseEngine(loadGfx()) === 'webgl';
        try { this.r = webgl ? new GlRenderer(this.canvas, this.w) : new Renderer(this.canvas, this.w); } catch { hideGlCanvas(); this.r = new Renderer(this.canvas, this.w); }
        this.r.drawOverlay = false;
        this.r.showLabels = false;
        this.r.showCitizens = true;
        this.r.instant = true;
        this.r.resize();
        this.flight = new Flight(this.w);
        window.addEventListener('resize', this.onResize);
        this.raf = requestAnimationFrame((t) => this.frame(t));
      } catch (e) { console.warn('title backdrop unavailable', e); }
    }, 60);
  }

  private frame(t: number) {
    if (this.stopped || !this.w || !this.r) return;
    this.raf = requestAnimationFrame((tt) => this.frame(tt));
    const w = this.w;
    // the backdrop world lives its first decades, a few days a frame
    if (w.year <= BACKDROP_YEARS) w.advance(6, 5);
    const at = this.flight!.apply(this.r, t, this.still());
    this.r.clampCam();
    this.r.running = w.year <= BACKDROP_YEARS;
    this.r.draw(t);
    if (!this.host.classList.contains('on')) this.host.classList.add('on');
    titleCaption(w, at);
  }

  /** Stops and frees the backdrop (before a game's world takes the screen). */
  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    this.r?.dispose();
    this.r = undefined;
    this.w = undefined;
    this.host.remove();
    titleCaption(undefined, -1);
  }
}

/** The caption under the title's picture: the town the camera is over, as it is now. */
export function titleCaption(w: World | undefined, sid: number) {
  const cap = document.getElementById('title-caption');
  if (!cap) return;
  const s = w?.sById.get(sid), f = s ? w!.fById.get(s.faction) : undefined;
  const html = s && f ? `<b>${esc(s.name)}</b><span>${f.capital === s.id ? 'capital of the' : 'a town of the'} ${esc(f.name)} · ${s._pop ?? 0} ${s._pop === 1 ? 'person' : 'people'} · Year ${w!.year}</span>` : '';
  if (cap.dataset.html === html) return;
  cap.dataset.html = html;
  cap.innerHTML = html;
  cap.classList.toggle('on', !!html);
}
