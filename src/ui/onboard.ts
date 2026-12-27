// ─── Menus, settings and the first steps of a new player ────────────────────
import { cleanUrl, isLocal } from '../ai/provider';
import type { World } from '../sim/world';
import type { GameMode } from '../sim/types';
import { esc } from './dom';
import { openModal, closeModal } from './modals';
import { AUTOSAVE_CHOICES, defaults, type Settings } from './settings';

// ─── Welcome: how will you enter this world? ────────────────────────────────
const ENTRIES: { id: GameMode; icon: string; label: string; desc: string }[] = [
  { id: 'god', icon: '✨', label: 'As a god', desc: 'Shape the land and the weather; bless, punish, and watch them remember.' },
  { id: 'observer', icon: '👁', label: 'As an observer', desc: 'Only watch: follow people, read the chronicle, study the charts.' },
  { id: 'mortal', icon: '🧑', label: 'As one person', desc: 'Choose a life and live it: work, love, quarrels, elections, journeys.' },
  { id: 'ruler', icon: '👑', label: 'As a ruler', desc: 'Take a throne: taxes, laws, armies, alliances, and the risk of losing it all.' },
  { id: 'director', icon: '🎬', label: 'As a director', desc: 'Let the camera find the story as it happens, and export it for video.' },
];

export function welcomeDialog(w: World, tour: boolean, onPick: (m: GameMode, tour: boolean) => void) {
  const m = openModal(`✦ ${esc(w.settings.name)} is born`, `
    <p class="wl-lead">${w.citizens.length} people in ${w.settlements.length} settlements, ${w.factions.filter((f) => !f.dead).length} peoples. Nothing that follows is scripted. How will you enter their world?</p>
    <div class="wl-grid">${ENTRIES.map((e, i) => `<button class="wl-card${i === 0 ? ' first' : ''}" data-wl="${e.id}"><span class="wl-ico">${e.icon}</span><b>${e.label}</b><span class="small muted">${e.desc}</span></button>`).join('')}</div>
    <label class="wl-tour"><input type="checkbox" data-wl-tour ${tour ? 'checked' : ''}> Show me around first (a one-minute tour)</label>
    <p class="muted small">You can change the way you play at any time with the buttons at the top (or <kbd>Shift</kbd> + <kbd>G</kbd> <kbd>O</kbd> <kbd>M</kbd> <kbd>R</kbd> <kbd>D</kbd>); the world carries on.</p>`, 'welcome pausing');
  m.querySelector<HTMLElement>('.wl-card')?.focus();
  m.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-wl]') as HTMLElement | null;
    if (!b) return;
    const t = m.querySelector<HTMLInputElement>('[data-wl-tour]')!.checked;
    closeModal();
    onPick(b.dataset.wl as GameMode, t);
  });
}

// ─── The tour: a few highlighted stops around the screen ────────────────────
export interface TourStep { sel: string; title: string; text: string }
export const TOUR: TourStep[] = [
  { sel: '#map', title: 'Your world', text: 'Drag to move, scroll to zoom. Click a town or a person to learn about them; double-click to follow someone.' },
  { sel: '.speed', title: 'Time', text: '<kbd>Space</kbd> pauses, <kbd>1</kbd>–<kbd>5</kbd> set the speed. A year passes in 120 days.' },
  { sel: '#gamemodes', title: 'How you take part', text: 'God, Observer, Mortal, Ruler or Director. Switch whenever you like: the world goes on, only your means of acting change.' },
  { sel: '#tools', title: 'Map and powers', text: 'Map views show terrain, realms, faiths, mood, fertility, resources and trade. In God mode the powers below shape the land; drag to paint them.' },
  { sel: '#inspector', title: 'The inspector', text: 'Whatever you select is explained here: a person’s life, a town’s market and budget, a realm’s politics. Every name is a link.' },
  { sel: '#feed', title: 'Living history', text: 'Everything that happens, as it happens. Click an entry to go there; the full chronicle, wars and legends are under History.' },
  { sel: '.topnav', title: 'Books of the world', text: 'History, charts, technology, relations, people, moments to return to, and saves. <kbd>☰</kbd> opens the menu and settings; <kbd>H</kbd> shows every key.' },
];

export class Tour {
  i = 0;
  private ring: HTMLElement;
  private bubble: HTMLElement;
  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.end(true); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.go(this.i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); this.go(this.i - 1); }
  };
  private onResize = () => this.place();

  constructor(private steps: TourStep[], private onEnd: (skipped: boolean) => void) {
    this.ring = document.createElement('div'); this.ring.id = 'tour-ring';
    this.bubble = document.createElement('div'); this.bubble.id = 'tour-bubble';
    this.bubble.setAttribute('role', 'dialog');
    document.body.append(this.ring, this.bubble);
    this.bubble.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-tour]') as HTMLElement | null;
      if (!b) return;
      if (b.dataset.tour === 'next') this.go(this.i + 1);
      else if (b.dataset.tour === 'back') this.go(this.i - 1);
      else this.end(true);
    });
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('resize', this.onResize);
    this.go(0);
  }

  get active() { return this.ring.isConnected; }

  go(i: number) {
    if (i >= this.steps.length) { this.end(false); return; }
    this.i = Math.max(0, i);
    const s = this.steps[this.i];
    const last = this.i === this.steps.length - 1;
    this.bubble.innerHTML = `<div class="small muted">${this.i + 1} of ${this.steps.length}</div><h4>${s.title}</h4><p>${s.text}</p>
      <div class="tb-acts"><button data-tour="skip" class="ghost">Skip tour</button><span></span>${this.i ? '<button data-tour="back">Back</button>' : ''}<button data-tour="next" class="primary">${last ? 'Start playing' : 'Next'}</button></div>`;
    this.place();
    this.bubble.querySelector<HTMLElement>('[data-tour="next"]')?.focus();
  }

  /** The ring around the step's element, the bubble beside it, inside the window. */
  place() {
    const el = document.querySelector(this.steps[this.i].sel) as HTMLElement | null;
    const r = el?.getBoundingClientRect() ?? new DOMRect(innerWidth / 2 - 100, innerHeight / 2 - 50, 200, 100);
    const pad = 6;
    Object.assign(this.ring.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const bw = 320, bh = this.bubble.offsetHeight || 170, m = 14;
    const spots = [
      { x: r.left + r.width / 2 - bw / 2, y: r.bottom + m }, // below
      { x: r.left + r.width / 2 - bw / 2, y: r.top - bh - m }, // above
      { x: r.right + m, y: r.top + r.height / 2 - bh / 2 }, // right
      { x: r.left - bw - m, y: r.top + r.height / 2 - bh / 2 }, // left
      { x: r.left + r.width / 2 - bw / 2, y: r.top + r.height / 2 - bh / 2 }, // over (large elements)
    ];
    const fits = (p: { x: number; y: number }) => p.x >= 8 && p.y >= 8 && p.x + bw <= innerWidth - 8 && p.y + bh <= innerHeight - 8;
    const p = spots.find(fits) ?? spots[4];
    Object.assign(this.bubble.style, { left: `${Math.min(innerWidth - bw - 8, Math.max(8, p.x))}px`, top: `${Math.min(innerHeight - bh - 8, Math.max(8, p.y))}px`, width: `${bw}px` });
  }

  end(skipped: boolean) {
    if (!this.active) return;
    this.ring.remove(); this.bubble.remove();
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('resize', this.onResize);
    this.onEnd(skipped);
  }
}

// ─── The menu ───────────────────────────────────────────────────────────────
export type MenuItem = 'resume' | 'save' | 'saves' | 'settings' | 'graphics' | 'photo' | 'help' | 'tour' | 'new' | 'title';
export function menuDialog(w: World, onPick: (k: MenuItem) => void) {
  const item = (k: MenuItem, icon: string, label: string, sub = '') => `<button data-mn="${k}"><span>${icon}</span><b>${label}</b>${sub ? `<em class="small muted">${sub}</em>` : ''}</button>`;
  const m = openModal(`☰ ${esc(w.settings.name)} <span class="muted small">· ${esc(w.season)} of year ${w.year}</span>`, `<div class="mn-list">
    ${item('resume', '▶', 'Resume')}
    ${item('save', '💾', 'Save now', 'Ctrl+S')}
    ${item('saves', '📂', 'Saves and files', 'load, export, import')}
    ${item('settings', '⚙', 'Settings', 'sound, motion, autosave')}
    ${item('graphics', '🖥', 'Graphics', 'presets, quality, benchmark')}
    ${item('photo', '📷', 'Photo mode', 'O: screenshots, camera paths')}
    ${item('help', '❔', 'How to play', 'every key, every mode')}
    ${item('tour', '🧭', 'Take the tour')}
    ${item('new', '🌍', 'New world')}
    ${item('title', '✦', 'Title screen', 'saves this world first')}
  </div>`, 'narrow menu pausing');
  m.querySelector<HTMLElement>('[data-mn="resume"]')?.focus();
  m.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-mn]') as HTMLElement | null;
    if (!b) return;
    closeModal();
    onPick(b.dataset.mn as MenuItem);
  });
}

// ─── Settings ───────────────────────────────────────────────────────────────
export function settingsDialog(s: Settings, onChange: (s: Settings) => void, extra: { testSound: () => void; tour?: () => void; testModel: (url: string, model: string) => Promise<string>; modelState: () => string }) {
  const firstSteps = s.guided.length ? `<button data-sx="guided" title="Show the first steps of Mortal, Ruler and Director again">🧭 First steps again</button>` : '';
  const chk = (k: keyof Settings, label: string, sub = '') => `<label class="st-row"><span><b>${label}</b>${sub ? `<em class="small muted">${sub}</em>` : ''}</span><input type="checkbox" data-st="${k}" ${s[k] ? 'checked' : ''}></label>`;
  const rng = (k: keyof Settings, label: string) => `<label class="st-row"><span><b>${label}</b></span><input type="range" min="0" max="100" step="5" data-st="${k}" value="${Math.round((s[k] as number) * 100)}"><output>${Math.round((s[k] as number) * 100)}%</output></label>`;
  const sel = (k: keyof Settings, label: string, opts: [number, string][], sub = '') => `<label class="st-row"><span><b>${label}</b>${sub ? `<em class="small muted">${sub}</em>` : ''}</span><select data-st="${k}">${opts.map(([v, t]) => `<option value="${v}" ${s[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const m = openModal('⚙ Settings', `<div class="st-grid">
    <section><h4>Sound</h4>
      ${rng('volume', 'Volume')}
      ${chk('music', 'Music', 'made as you play; darker in war and famine, slower in winter')}
      ${rng('musicVol', 'Music volume')}
      ${chk('sfx', 'Sounds of events', 'wars, deaths of the great, discoveries, disasters')}
      ${rng('sfxVol', 'Sound volume')}
      ${chk('ambience', 'Sounds of the place', 'in the town: wind and rain, footsteps, tools at work, voices, fires, rivers, birds')}
      ${rng('ambVol', 'Place volume')}
      <div class="actions"><button data-sx="test">🔔 Test sound</button></div>
    </section>
    <section><h4>Play</h4>
      ${sel('autosaveMin', 'Autosave', AUTOSAVE_CHOICES.map((v) => [v, v ? `every ${v} minute${v > 1 ? 's' : ''}` : 'off'] as [number, string]))}
      ${sel('startSpeed', 'Starting speed', [[1, 'Slow'], [2, 'Normal'], [3, 'Fast']], 'for new and loaded worlds')}
      ${chk('pauseOnWar', 'Pause when war is declared')}
      ${chk('eventToasts', 'Pop-ups for great events')}
      ${chk('reduceMotion', 'Reduce motion', 'the camera jumps instead of flying; no animations')}
      ${chk('askMode', 'Ask how to enter each new world')}
      <div class="actions">${extra.tour ? '<button data-sx="tour">🧭 Take the tour</button>' : ''}${firstSteps}<button data-sx="reset">Reset to defaults</button></div>
    </section>
    <section class="st-wide"><h4>Minds</h4>
      ${chk('minds', 'Speech above the map', 'what people say, when you are close enough to hear it')}
      ${chk('speak', 'Read talks aloud', 'the talk you are watching; nothing is sent anywhere but this computer')}
      ${chk('localVoices', 'Each person’s own voice', 'from the local voice server (tools/voice/server.py) when it runs; otherwise the browser’s voices')}
      <label class="st-row"><span><b>Voice server</b><em class="small muted">on this computer only</em></span><input type="text" data-st="voiceUrl" value="${esc(s.voiceUrl)}" spellcheck="false"></label>
      ${chk('subtitles', 'Subtitles', 'the words being spoken, with the speaker’s name')}
      ${chk('surround', 'Voices all around', 'in the town, placed ahead, behind and to the sides, for headphones; off: only left and right, and lighter on the computer')}
      <label class="st-row"><span><b>A day at the live pace</b><em class="small muted">the 🕯️ speed, for worlds where people live day by day; a slower model needs longer days</em></span><select data-st="liveDay">${[[60, '1 minute'], [120, '2 minutes'], [240, '4 minutes'], [480, '8 minutes']].map(([v, l]) => `<option value="${v}" ${s.liveDay === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${chk('llm', 'Language model (optional)', 'lets people think, ask and talk beyond the written catalogue; without one, the simulation uses its own words')}
      <label class="st-row"><span><b>Address</b><em class="small muted">llama.cpp, Ollama, LM Studio or anything that speaks their chat format</em></span><input type="text" data-st="llmUrl" value="${esc(s.llmUrl)}" spellcheck="false"></label>
      <label class="st-row"><span><b>Model</b><em class="small muted">leave empty for the one the server has loaded</em></span><input type="text" data-st="llmModel" value="${esc(s.llmModel)}" spellcheck="false"></label>
      <div class="actions"><button data-sx="model">🔌 Test the connection</button> <span class="small muted" id="st-model">${esc(extra.modelState())}</span></div>
      <p class="small warn" id="st-far" ${isLocal(s.llmUrl) ? 'hidden' : ''}>This address is not on your own computer. What your citizens think and say, and what you type to them, would be sent there.</p>
    </section>
  </div><p class="muted small">Settings are kept in this browser only.</p>`, 'narrow settings');
  m.addEventListener('input', (e) => {
    const el = (e.target as HTMLElement).closest('[data-st]') as HTMLInputElement | HTMLSelectElement | null;
    if (!el) return;
    const k = el.dataset.st as keyof Settings;
    const next = { ...s } as Record<string, unknown>;
    if (el instanceof HTMLInputElement && el.type === 'checkbox') next[k] = el.checked;
    else if (el instanceof HTMLInputElement && el.type === 'range') { next[k] = +el.value / 100; (el.nextElementSibling as HTMLOutputElement).value = `${el.value}%`; }
    else if (el instanceof HTMLInputElement && el.type === 'text') { const v = k === 'llmUrl' ? cleanUrl(el.value) : k === 'voiceUrl' ? ((u) => (u && isLocal(u) ? u : undefined))(cleanUrl(el.value)) : el.value.trim(); if (v === undefined) return; next[k] = v; if (k === 'llmUrl') (m.querySelector('#st-far') as HTMLElement).hidden = isLocal(v); }
    else next[k] = +el.value;
    s = next as unknown as Settings;
    onChange(s);
  });
  m.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-sx]') as HTMLElement | null;
    if (!b) return;
    if (b.dataset.sx === 'test') extra.testSound();
    else if (b.dataset.sx === 'model') { const o = m.querySelector('#st-model') as HTMLElement; o.textContent = 'Asking…'; void extra.testModel(s.llmUrl, s.llmModel).then((t) => { o.textContent = t; }); }
    else if (b.dataset.sx === 'tour') { closeModal(); extra.tour?.(); }
    else if (b.dataset.sx === 'guided') { s = { ...s, guided: [] }; onChange(s); settingsDialog(s, onChange, extra); }
    else if (b.dataset.sx === 'reset') { const d = { ...defaults(), toured: s.toured, guided: s.guided }; onChange(d); settingsDialog(d, onChange, extra); }
  });
}
