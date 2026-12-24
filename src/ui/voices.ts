// ─── Voices: the people of a town heard speaking ────────────────────────────
// Each line of a talk being watched is spoken in its speaker's own voice (sim/voice.ts), made by the local voice
// server (tools/voice/server.py) when one is running on this computer, else by the browser's own voices.
// - asynchronous: a line is asked for as soon as it is said, while the one before is still playing, so the next
//   is usually ready when its turn comes; nothing waits on the speech, and the world never does;
// - natural timing: a pause before each line, longer before an answer to a question, a doubt or a disagreement;
// - not overwhelming: one voice at a time, and never more than a few lines behind: older unspoken lines are dropped;
// - cached: a line already made is kept here (and on the server's disk), so replaying a talk costs nothing;
// - optional subtitles: the speaker's name and the words, while they are spoken.
// Nothing is sent anywhere but this computer: the server's address must be local.
import type { World } from '../sim/world';
import type { Conversation } from '../sim/mind/types';
import { deliver, type Delivery } from '../sim/voice';
import { isLocal } from '../ai/provider';
import { Aloud } from './lives';

import { DEFAULT_VOICE_URL } from './settings';
export { DEFAULT_VOICE_URL };
const BEHIND = 3; // the most lines waiting to be spoken
const KEEP = 160; // lines kept decoded here

interface Item { w: World; who: number; name: string; txt: string; d: Delivery; names: string[]; audio?: Promise<AudioBuffer | null> }
const AHEAD = 2; // lines asked of the server before their turn: the next, and the one after

export class Voices {
  enabled = false;
  local = true; // use the local voice server when it answers
  subtitles = true;
  url = DEFAULT_VOICE_URL;
  /** How loud a speaker is now, 0..1 (Phase 4: by distance from the observer). */
  gainFor?: (who: number) => number;
  /** Whether the server answered when last asked (undefined: not yet asked). */
  up: boolean | undefined;
  /** The lines spoken lately: who, the words, when they began and how long they lasted (ms), the subtitle shown. */
  log: { who: number; txt: string; at: number; dur: number; pause: number; sub: string }[] = [];
  stats = { asked: 0, cached: 0, made: 0, failed: 0, dropped: 0, browser: 0, waitMs: [] as number[] };
  private ctx?: AudioContext;
  private store = new Map<string, Promise<AudioBuffer | null>>();
  private queue: Item[] = [];
  private busy = false;
  private once = false; // a talk replayed on request plays even when following aloud is off
  private said = new Map<number, number>();
  private checked = 0;
  private now?: AudioBufferSourceNode;
  private sub?: HTMLDivElement;
  private browser = new Aloud();

  /** The server's state, asked again at most every 20 seconds. */
  async check(force = false): Promise<boolean> {
    if (!force && this.up !== undefined && performance.now() - this.checked < 20000) return this.up;
    this.checked = performance.now();
    if (!isLocal(this.url)) return (this.up = false);
    try {
      const r = await fetch(`${this.url}/health`, { signal: AbortSignal.timeout(1500) });
      this.up = r.ok && (await r.json()).ok === true;
    } catch { this.up = false; }
    return this.up;
  }

  /** New lines of a talk that is being watched (as the earlier browser reading did). */
  follow(w: World, v: Conversation) {
    if (!this.enabled) return;
    const n = this.said.get(v.id) ?? Math.max(0, v.lines.length - 1);
    for (let i = n; i < v.lines.length; i++) { const l = v.lines[i]; this.say(w, l.who, l.txt, l.act, v.lines[i - 1]?.txt); }
    this.said.set(v.id, v.lines.length);
    if (this.said.size > 60) this.said.delete(this.said.keys().next().value!);
  }

  /** Whether a line asked for now would be spoken in the person's own voice. */
  async usable() { return this.local && (await this.check()); }

  /** A whole talk, from its first line (the archive's 🔊), whether or not talks are being followed aloud. */
  replay(w: World, v: Conversation) {
    this.stop();
    this.once = true;
    v.lines.forEach((l, i) => this.say(w, l.who, l.txt, l.act, v.lines[i - 1]?.txt, true));
  }

  say(w: World, who: number, txt: string, act = 'say', prev?: string, all = false) {
    const c = w.cById.get(who) ?? w.archive.get(who);
    if (!c || !txt.trim()) return;
    const feel = strongest(w, who), d = deliver(w, c, txt, act, prev, feel);
    // the names in the line that belong to people, so the server keeps one way of saying each
    const names = [...new Set((d.text.match(/\b[A-Z][a-z'’-]+\b/g) ?? []).filter((x) => nameKnown(w, x)))];
    if (!this.local || this.up === false) { void this.check(); this.stats.browser++; this.browser.enabled = true; this.browser.say(w, who, txt); return; }
    this.stats.asked++;
    const item: Item = { w, who, name: c.name, txt, d, names };
    this.queue.push(item);
    if (!all) while (this.queue.length > BEHIND) { this.queue.shift(); this.stats.dropped++; }
    this.ahead();
    void this.pump();
  }

  private fetch(d: Delivery, names: string[]): Promise<AudioBuffer | null> {
    const body = JSON.stringify({ text: d.text, blend: d.profile.blend, accent: d.profile.accent, speed: d.speed, pitch: d.pitch, names });
    const hit = this.store.get(body);
    if (hit) { this.stats.cached++; return hit; }
    const t0 = performance.now();
    const p = (async () => {
      try {
        const r = await fetch(`${this.url}/speak`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(30000) });
        if (!r.ok) throw new Error(String(r.status));
        if (r.headers.get('X-Cache') === 'hit') this.stats.cached++; else this.stats.made++;
        this.stats.waitMs.push(Math.round(performance.now() - t0));
        if (this.stats.waitMs.length > 200) this.stats.waitMs.shift();
        return await this.audio().decodeAudioData(await r.arrayBuffer());
      } catch { this.stats.failed++; this.up = false; this.store.delete(body); return null; }
    })();
    this.store.set(body, p);
    if (this.store.size > KEEP) this.store.delete(this.store.keys().next().value!);
    return p;
  }

  /** Ask for the lines next in turn, so each is made while the one before plays; lines dropped unheard were never made. */
  private ahead() { for (const it of this.queue.slice(0, AHEAD)) it.audio ??= this.fetch(it.d, it.names); }

  private audio() { return (this.ctx ??= new AudioContext()); }

  private async pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length && (this.enabled || this.once)) {
        const it = this.queue.shift()!;
        const buf = await (it.audio ??= this.fetch(it.d, it.names));
        this.ahead();
        if (!this.enabled && !this.once) break;
        await sleep(it.d.pauseMs);
        if (!buf) { this.browser.enabled = true; this.browser.say(it.w, it.who, it.txt); continue; }
        await this.play(it, buf);
      }
    } finally { this.busy = false; this.once = false; this.subtitle(); }
  }

  private play(it: Item, buf: AudioBuffer) {
    const ctx = this.audio();
    if (ctx.state === 'suspended') void ctx.resume();
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; g.gain.value = Math.max(0, Math.min(1, this.gainFor?.(it.who) ?? 1));
    src.connect(g).connect(ctx.destination);
    this.now = src;
    this.subtitle(it);
    this.log.push({ who: it.who, txt: it.txt, at: performance.now(), dur: buf.duration * 1000, pause: it.d.pauseMs, sub: this.sub && !this.sub.hidden ? this.sub.textContent ?? '' : '' });
    if (this.log.length > 100) this.log.shift();
    return new Promise<void>((res) => { src.onended = () => { this.now = undefined; res(); }; src.start(); });
  }

  private subtitle(it?: Item) {
    if (!it || !this.subtitles) { if (this.sub) this.sub.hidden = true; return; }
    if (!this.sub) { this.sub = document.createElement('div'); this.sub.className = 'voice-sub'; this.sub.setAttribute('aria-live', 'polite'); document.body.appendChild(this.sub); }
    this.sub.hidden = false;
    this.sub.innerHTML = `<b></b> <span></span>`;
    (this.sub.firstChild as HTMLElement).textContent = `${it.name}:`;
    (this.sub.lastChild as HTMLElement).textContent = it.txt;
  }

  stop() {
    this.once = false;
    this.queue = []; this.said.clear();
    try { this.now?.stop(); } catch { /* already ended */ }
    this.browser.stop(); this.subtitle();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The speaker's strongest feeling, if strong enough to be heard. */
function strongest(w: World, who: number): string | undefined {
  const m = w.ext.mind?.minds.find((x) => x.id === who);
  if (!m?.emo) return undefined;
  let best: string | undefined, v = 0.55;
  for (const [k, x] of Object.entries(m.emo)) if (x > v) { v = x; best = k; }
  return best;
}

let nameCache: { w: World; tick: number; set: Set<string> } | undefined;
function nameKnown(w: World, x: string) {
  if (!nameCache || nameCache.w !== w || nameCache.tick !== w.tick) {
    const set = new Set<string>();
    for (const c of w.citizens) { set.add(c.name); set.add(c.surname); }
    for (const s of w.settlements) set.add(s.name);
    nameCache = { w, tick: w.tick, set };
  }
  return nameCache.set.has(x);
}
