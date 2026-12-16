// ─── First steps: a short guided first action in Mortal, Ruler and Director ───
// A card under the mode's own card names three things to try. A step is ticked
// only when the world shows its result: a deed the life or the reign recorded,
// a decree a season old with the ordered town checked, a shot the director cut
// or a story it exported. The card then quotes that result, never a promise.
// The step logic is pure (no DOM) so the unit tests can drive it.
import type { World } from '../sim/world';
import { playerCitizen, blocked, ADULT } from '../sim/mortal';
import { throneOf } from '../sim/ruler';
import { BUILDINGS } from '../sim/economy';
import { esc } from './dom';

export type GuideMode = 'mortal' | 'ruler' | 'director';
export const GUIDE_MODES: GuideMode[] = ['mortal', 'ruler', 'director'];

/** Something the player did that succeeded, with what the world recorded about it. */
export interface Mark {
  k: string; // the action's kind: an Act or RulerAct `k`, or a director control
  t: number; // world tick when it happened
  deed?: number; // index of the deed it recorded in the player's life
  txt?: string; // what the world recorded or the director showed
  set?: number; // a town the action concerned
  type?: string; // the building ordered
  treasury?: number; // the capital's treasury when it happened
}

export interface GuideCtx { w: World; marks: Mark[]; shots: number; reel: number }

export interface GuideStep {
  id: string;
  title: string;
  how: string; // HTML: which button or key
  target: string; // selector of the button to point at
  /** The recorded result that ticks the step, or undefined while it is still to do. */
  done(c: GuideCtx): string | undefined;
}

/** A mark of one of the kinds whose deed the player's life still holds unchanged. */
function recorded(c: GuideCtx, kinds: string[]): Mark | undefined {
  const P = c.w.ext.player;
  if (!P) return undefined;
  return c.marks.find((m) => kinds.includes(m.k) && m.deed !== undefined && P.deeds.some((d) => d.t === m.t && d.txt === m.txt));
}
const quote = (m: Mark | undefined) => (m ? m.txt : undefined);

const DECREES = ['tax', 'tithe', 'levy', 'scholars', 'priests', 'budget', 'build'];
export const SEASON = 30;

export const STEPS: Record<GuideMode, GuideStep[]> = {
  mortal: [
    { id: 'work', title: 'Choose how to spend your days', how: '<b>💼 Work</b> (<kbd>J</kbd>): take up a trade, or <b>📚 Learn</b>', target: '[data-life="work"]',
      done: (c) => quote(recorded(c, ['job', 'study'])) },
    { id: 'people', title: 'Spend time with someone', how: '<b>💬 People</b> (<kbd>N</kbd>): visit a neighbour or bring a gift', target: '[data-life="people"]',
      done: (c) => quote(recorded(c, ['talk', 'gift', 'propose'])) },
    { id: 'market', title: 'Buy or sell at the market', how: '<b>🛒 Market</b> (<kbd>B</kbd>): food for the days ahead, or sell what you grew', target: '[data-life="market"]',
      done: (c) => quote(recorded(c, ['buy', 'sell'])) },
  ],
  ruler: [
    { id: 'treasury', title: 'Set a tax or the budget', how: '<b>💰 Treasury</b> (<kbd>J</kbd>): what every town owes, and what it spends on', target: '[data-realm="treasury"]',
      done: (c) => quote(recorded(c, ['tax', 'tithe', 'levy', 'scholars', 'priests', 'budget'])) },
    { id: 'build', title: 'Order a town to build', how: '<b>🏘️ Towns</b> (<kbd>U</kbd>): choose what a town builds next', target: '[data-realm="towns"]',
      done: (c) => quote(recorded(c, ['build'])) },
    { id: 'season', title: 'Let a season pass under your rule', how: 'Let time run (<kbd>Space</kbd>) for 30 days, then see what came of it', target: '.speed',
      done: (c) => seasonResult(c) },
  ],
  director: [
    { id: 'hold', title: 'Hold on a shot', how: '<b>⏸ Hold</b> (<kbd>K</kbd>) keeps the camera where it is', target: '[data-dir="hold"]',
      done: (c) => c.marks.find((m) => m.k === 'hold')?.txt },
    { id: 'next', title: 'Cut to the next story', how: '<b>⏭ Next</b> (<kbd>N</kbd>) cuts to the best thing happening now', target: '[data-dir="next"]',
      done: (c) => c.marks.find((m) => m.k === 'next')?.txt },
    { id: 'export', title: 'Export what you filmed', how: '<b>🎞 Export</b> (<kbd>E</kbd>): a story file or a narration script', target: '[data-dir="reel"]',
      done: (c) => c.marks.find((m) => m.k === 'export')?.txt },
  ],
};

/**
 * A season after the first decree: the capital's treasury then and now, and
 * what the ordered town is doing about the order, read from the world.
 */
export function seasonResult(c: GuideCtx): string | undefined {
  const w = c.w;
  const first = c.marks.find((m) => DECREES.includes(m.k) && recorded(c, [m.k]));
  if (!first || w.tick < first.t + SEASON) return undefined;
  const f = throneOf(w);
  const cap = f && w.sById.get(f.capital);
  const parts: string[] = [];
  if (cap && first.treasury !== undefined) {
    const d = Math.round(cap.treasury - first.treasury);
    parts.push(`${cap.name}'s treasury ${Math.round(first.treasury)} → ${Math.round(cap.treasury)} (${d >= 0 ? '+' : ''}${d})`);
  }
  const b = [...c.marks].reverse().find((m) => m.k === 'build' && m.set !== undefined && m.type && recorded(c, ['build']));
  const s = b && w.sById.get(b.set!);
  if (b && s) {
    const bname = b.type === 'house' ? 'new houses' : `the ${BUILDINGS[b.type as keyof typeof BUILDINGS]?.name.toLowerCase() ?? b.type}`;
    const began = w.events.find((e) => e.t >= b.t && e.set === s.id && e.txt.startsWith(`${s.name} began `) && e.txt.includes(' by order of '));
    const k = s.building;
    if (s.faction !== f?.id) parts.push(`${s.name} is no longer yours`);
    else if (k && k.type === b.type && (k.started ?? 0) >= b.t) parts.push(`${s.name} is building ${bname}: ${Math.round((k.progress / k.need) * 100)}% done`);
    else if (began) parts.push(began.txt.replace(/\.$/, ''));
    else if (f?.decree?.orders?.[s.id] === b.type) parts.push(`${s.name} will start ${bname} once ${k ? 'its current work is done' : 'it can'}`);
    else parts.push(`${s.name} could not start ${bname} when its turn came`);
  }
  return parts.length ? parts.join('; ') : `A season has passed since your first decree`;
}

/** The steps of a mode with their results, in order; `next` is the first one still to do. */
export function progress(mode: GuideMode, c: GuideCtx) {
  const steps = STEPS[mode].map((s) => ({ step: s, result: s.done(c) }));
  return { steps, next: steps.find((s) => s.result === undefined)?.step, complete: steps.every((s) => s.result !== undefined) };
}

/** Whether the mode has what the guide needs: a life, a throne, a running director. */
export function guideReady(w: World, mode: GuideMode, directorOn: boolean) {
  if (mode === 'mortal') { const c = playerCitizen(w); return !!c && w.ageOf(c) >= ADULT; }
  if (mode === 'ruler') return !!throneOf(w);
  return directorOn;
}

const TITLES: Record<GuideMode, string> = { mortal: 'Your first days', ruler: 'Your first season', director: 'Your first cut' };
const DONE: Record<GuideMode, string> = {
  mortal: 'That is a life begun. Every deed is kept under <b>📖 Story</b> (<kbd>L</kbd>).',
  ruler: 'That is a reign begun. Every decree is kept under <b>📜 Reign</b> (<kbd>L</kbd>).',
  director: 'That is a film begun. The camera carries on by itself.',
};

/** The card's HTML for a mode in progress. */
export function guideHtml(mode: GuideMode, c: GuideCtx): string {
  const p = progress(mode, c);
  const n = p.steps.filter((s) => s.result !== undefined).length;
  const me = mode === 'mortal' && !p.complete ? playerCitizen(c.w) : undefined;
  const wait = me && blocked(c.w, me);
  const items = p.steps.map(({ step, result }) => `<li class="${result !== undefined ? 'done' : step === p.next ? 'next' : ''}" data-step="${step.id}">
      <i>${result !== undefined ? '✓' : step === p.next ? '›' : '·'}</i><div><b>${esc(step.title)}</b>
      ${result !== undefined ? `<div class="gd-res small">${esc(result)}</div>` : step === p.next ? `<div class="small muted">${step.how}</div>` : ''}</div></li>`).join('');
  return `<div class="gd-head"><b>🧭 ${TITLES[mode]}</b><span class="small muted">${n} of ${p.steps.length}</span><button data-guide="hide" class="ghost" title="Hide these steps">✕</button></div>
    ${wait ? `<p class="gd-wait small">For now: ${esc(wait)}</p>` : ''}
    <ol class="gd-steps">${items}</ol>
    ${p.complete ? `<p class="gd-done small">${DONE[mode]}</p><div class="gd-acts"><button data-guide="close" class="primary">Carry on</button></div>` : ''}`;
}

/** The card itself: kept beside the mode's card, refreshed with it. */
export class Guide {
  mode?: GuideMode;
  marks: Mark[] = [];
  el: HTMLElement;
  private html = '';
  /** A mode whose steps were all done while the card was shown, waiting for "Carry on". */
  finished = false;

  constructor(wrap: HTMLElement, private onEnd: (mode: GuideMode, how: 'done' | 'hidden') => void) {
    this.el = document.createElement('div');
    this.el.id = 'guide';
    this.el.setAttribute('aria-live', 'polite');
    wrap.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-guide]') as HTMLElement | null;
      if (!b || !this.mode) return;
      const m = this.mode;
      this.stop();
      if (b.dataset.guide === 'hide' && !this.finished) this.onEnd(m, 'hidden');
      this.finished = false;
    });
  }

  get active() { return !!this.mode; }

  /** Begin a mode's steps from nothing done. */
  start(mode: GuideMode) {
    this.mode = mode;
    this.marks = [];
    this.finished = false;
    this.html = '';
  }

  stop() {
    this.mode = undefined;
    this.marks = [];
    this.html = '';
    this.el.classList.remove('on');
    this.el.innerHTML = '';
    document.querySelectorAll('.guide-next').forEach((e) => e.classList.remove('guide-next'));
  }

  /** Something the player did succeeded. Only kept while the card is up. */
  mark(m: Mark) { if (this.mode) this.marks.push(m); }

  /** Redraw beside the card at `hud`, point at the next button; report a mode just completed. */
  update(c: GuideCtx, hud: HTMLElement | null) {
    if (!this.mode) return;
    const p = progress(this.mode, c);
    if (p.complete && !this.finished) { this.finished = true; this.onEnd(this.mode, 'done'); }
    const html = guideHtml(this.mode, c);
    if (html !== this.html) { this.el.innerHTML = html; this.html = html; }
    this.el.classList.add('on');
    const r = hud && hud.classList.contains('on') ? hud.getBoundingClientRect() : null;
    const top = r ? r.bottom - (this.el.offsetParent?.getBoundingClientRect().top ?? 0) + 8 : 12;
    this.el.style.top = `${Math.round(top)}px`;
    if (r) this.el.style.width = `${Math.round(r.width)}px`;
    const want = p.next ? document.querySelector(p.next.target) : null;
    document.querySelectorAll('.guide-next').forEach((e) => { if (e !== want) e.classList.remove('guide-next'); });
    want?.classList.add('guide-next');
  }
}
