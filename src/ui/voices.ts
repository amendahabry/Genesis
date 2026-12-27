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
const KEEP_S = 240; // seconds of speech kept decoded here (about 46 MB at 48 kHz); the server's disk keeps the rest

interface Item { w: World; who: number; name: string; txt: string; act: string; conv?: number; heard: boolean; at?: [number, number, number]; d: Delivery; names: string[]; audio?: Promise<AudioBuffer | null>; ask?: string }
/** Beyond this many metres a talk is not heard, unless it is the one being followed in a panel. */
export const EARSHOT = 40;
/** Where the listener is and where the speakers are, in metres, for sound placed in space (the 3D town). */
export interface Space { listener(): { pos: [number, number, number]; fwd: [number, number, number]; up: [number, number, number] } | undefined; where(id: number): [number, number, number] | undefined }
const REACT: Record<string, 'nod' | 'shake' | 'think'> = { agree: 'nod', disagree: 'shake', doubt: 'think', unsure: 'think' };
const AHEAD = 2; // lines asked of the server before their turn: the next, and the one after; and the most asked at once

export class Voices {
  enabled = false;
  local = true; // use the local voice server when it answers
  /** Sound placed around the head (HRTF), or only to the left and right: lighter, and better on loudspeakers. */
  surround = true;
  subtitles = true;
  url = DEFAULT_VOICE_URL;
  /** How loud a speaker is now, 0..1, apart from distance. */
  gainFor?: (who: number) => number;
  /** The 3D town, when the observer is in it: each line is placed at its speaker and heard from the camera. */
  space?: Space;
  /** Who is speaking now, and who answers what was said (in the pause before their reply), for the figures. */
  speaker?: number;
  reacting?: { who: number; k: 'nod' | 'shake' | 'think'; at: number };
  private node?: { pan: PannerNode; low: BiquadFilterNode; who: number };
  /** Whether the server answered when last asked (undefined: not yet asked). */
  up: boolean | undefined;
  /** The lines spoken lately: who, the words, when they began and how long they lasted (ms), the subtitle shown. */
  log: { who: number; txt: string; at: number; dur: number; pause: number; sub: string; m?: number }[] = [];
  stats = { unplaced: 0, far: 0, asked: 0, cached: 0, made: 0, failed: 0, dropped: 0, given: 0, browser: 0, waitMs: [] as number[] };
  private ctx?: AudioContext;
  private store = new Map<string, { p: Promise<AudioBuffer | null>; s: number }>(); // s: seconds of speech, 0 until made
  private asking = new Map<string, AbortController>(); // lines being made now
  private queue: Item[] = [];
  private busy = false;
  private stops = 0; // how often all was silenced: a line fetched or paused before then is not said after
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
    } catch (e) { if (!(this.up && (e as Error)?.name === 'TimeoutError')) this.up = false; } // slow to say so while it makes a line: busy, not gone
    return this.up;
  }

  /** New lines of a talk that is being watched (as the earlier browser reading did). */
  follow(w: World, v: Conversation, heard = true) {
    if (!this.enabled) return;
    const n = this.said.get(v.id) ?? Math.max(0, v.lines.length - 1);
    for (let i = n; i < v.lines.length; i++) { const l = v.lines[i]; this.say(w, l.who, l.txt, l.act, v.lines[i - 1]?.txt, false, v.id, heard); }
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

  /** How far a speaker (or a point) is from the listener, in metres, when both are placed in the 3D town. */
  distance(who: number, at?: [number, number, number]): number | undefined {
    const L = this.space?.listener(), p = at ?? this.space?.where(who);
    const d = L && p ? Math.hypot(L.pos[0] - p[0], L.pos[1] - p[1], L.pos[2] - p[2]) : undefined;
    return d !== undefined && Number.isFinite(d) ? d : undefined;
  }

  /**
   * One line. `heard` is a talk followed on purpose (in a panel, or replayed): spoken wherever the observer is, not
   * placed. Other talks are heard only within earshot of the observer in the 3D town, and placed at the speaker.
   */
  say(w: World, who: number, txt: string, act = 'say', prev?: string, all = false, conv?: number, heard = true) {
    const c = w.cById.get(who) ?? w.archive.get(who);
    if (!c || !txt.trim()) return;
    if (!heard && !((this.distance(who) ?? Infinity) <= EARSHOT)) { this.skip(who, this.distance(who), 'said'); return; }
    const feel = strongest(w, who), d = deliver(w, c, txt, act, prev, feel);
    // the names in the line that belong to people, so the server keeps one way of saying each
    const names = [...new Set((d.text.match(/\b[A-Z][a-z'’-]+\b/g) ?? []).filter((x) => nameKnown(w, x)))];
    if (!this.local || this.up === false) { void this.check(); this.stats.browser++; this.browser.enabled = true; this.browser.say(w, who, txt); return; }
    this.stats.asked++;
    const item: Item = { w, who, name: c.name, txt, act, conv, heard, d, names, at: heard ? undefined : this.space?.where(who) };
    this.queue.push(item);
    if (!all) while (this.queue.length > BEHIND) { this.giveUp(this.queue.shift()!); this.stats.dropped++; }
    this.ahead();
    void this.pump();
  }

  private body(it: Item) { const d = it.d; return (it.ask ??= JSON.stringify({ text: d.text, blend: d.profile.blend, accent: d.profile.accent, speed: d.speed, pitch: d.pitch, names: it.names })); }

  /** A line no longer wanted: if it is still being made, the server is told to leave it, so the next is not kept waiting. */
  private giveUp(it: Item) {
    const k = it.audio && this.body(it), ac = k ? this.asking.get(k) : undefined;
    if (!ac || this.queue.some((x) => x.audio && this.body(x) === k)) return;
    this.stats.given++;
    ac.abort();
  }

  private fetch(it: Item): Promise<AudioBuffer | null> {
    const body = this.body(it), hit = this.store.get(body);
    if (hit) { this.stats.cached++; this.store.delete(body); this.store.set(body, hit); return hit.p; } // heard lately: kept longest
    const t0 = performance.now(), ac = new AbortController(), late = setTimeout(() => ac.abort(new Error('late')), 30000), kept = { p: null as unknown as Promise<AudioBuffer | null>, s: 0 };
    this.asking.set(body, ac);
    const p = (async () => {
      try {
        const r = await fetch(`${this.url}/speak`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: ac.signal });
        if (!r.ok) throw new Error(String(r.status));
        if (r.headers.get('X-Cache') === 'hit') this.stats.cached++; else this.stats.made++;
        this.stats.waitMs.push(Math.round(performance.now() - t0));
        if (this.stats.waitMs.length > 200) this.stats.waitMs.shift();
        const buf = await this.audio().decodeAudioData(await r.arrayBuffer());
        kept.s = buf.duration;
        this.trim();
        return buf;
      } catch {
        if (this.store.get(body) === kept) this.store.delete(body);
        const given = ac.signal.aborted && (ac.signal.reason as Error)?.message !== 'late'; // unwanted, not failed
        if (!given) { this.stats.failed++; this.up = false; }
        return null;
      } finally { clearTimeout(late); if (this.asking.get(body) === ac) this.asking.delete(body); this.ahead(); }
    })();
    kept.p = p;
    this.store.set(body, kept);
    return p;
  }

  /** Keep the speech heard last, up to KEEP_S seconds of it. */
  private trim() {
    let s = 0;
    for (const x of this.store.values()) s += x.s;
    for (const [k, x] of this.store) { if (s <= KEEP_S) break; if (x.s) { s -= x.s; this.store.delete(k); } }
  }

  /** Ask for the lines next in turn, so each is made while the one before plays; lines dropped unheard were never made. */
  private ahead() {
    if (!this.enabled && !this.once) return;
    for (const it of this.queue.slice(0, AHEAD)) if (!it.audio && (this.asking.size < AHEAD || this.store.has(this.body(it)))) it.audio = this.fetch(it);
  }

  private audio() { return (this.ctx ??= new AudioContext()); }

  private async pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length && (this.enabled || this.once)) {
        const it = this.next(), n = this.stops;
        const buf = await (it.audio ??= this.fetch(it));
        this.ahead();
        if (!this.enabled && !this.once) break;
        if (n !== this.stops || this.gone(it)) continue;
        // the pause before a line is when the one about to answer shows how they take what was said
        const k = REACT[it.act];
        if (k) this.reacting = { who: it.who, k, at: performance.now() };
        await sleep(it.d.pauseMs);
        if (n !== this.stops || this.gone(it)) continue;
        if (!buf) { this.browser.enabled = true; this.browser.say(it.w, it.who, it.txt); continue; }
        await this.play(it, buf);
      }
    } finally { this.busy = false; this.once = false; this.subtitle(); }
  }

  /**
   * The next line: the first waiting in each talk, and of those the nearest to the listener (a talk followed on
   * purpose counts as nearest). Lines of one talk keep their order.
   */
  private next(): Item {
    let best = 0, bd = Infinity;
    const seen = new Set<number | undefined>();
    this.queue.forEach((it, i) => {
      if (seen.has(it.conv)) return;
      seen.add(it.conv);
      const d = it.heard ? -1 : this.distance(it.who) ?? Infinity;
      if (d < bd) { bd = d; best = i; }
    });
    return this.queue.splice(best, 1)[0];
  }

  /** Lines not heard for being out of earshot: who, how far (m; none when not drawn), and when it was found. */
  /** The last place found not to be a number, for finding where it came from. */
  bad?: unknown;
  skipped: { who: number; m?: number; when: 'said' | 'turn' }[] = [];
  private skip(who: number, m: number | undefined, when: 'said' | 'turn') {
    this.stats.far++;
    this.skipped.push({ who, m: m === undefined ? undefined : Math.round(m), when });
    if (this.skipped.length > 30) this.skipped.shift();
  }

  /**
   * Out of earshot by the time its turn comes: the observer moved away, or (at the live pace a game hour passes in a
   * few seconds) its speaker has already walked on. The voice comes from where the speaker is now, so that is where
   * it is measured from; from where the line was said if the speaker is no longer drawn.
   */
  private gone(it: Item) {
    const m = this.distance(it.who) ?? this.distance(it.who, it.at);
    if (it.heard || (m ?? Infinity) <= EARSHOT + 5) return false;
    this.skip(it.who, m, 'turn');
    return true;
  }

  /** Each frame: the listener where the camera is, the voice where its speaker is now, muffled with distance. */
  tick() {
    const n = this.node, ctx = this.ctx, L = this.space?.listener();
    if (!ctx || !L) return;
    if (![...L.pos, ...L.fwd, ...L.up].every(Number.isFinite)) { this.stats.unplaced++; this.bad = { listener: L }; return; } // no place to listen from this frame
    const l = ctx.listener, t = ctx.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(L.pos[0], t); l.positionY.setValueAtTime(L.pos[1], t); l.positionZ.setValueAtTime(L.pos[2], t);
      l.forwardX.setValueAtTime(L.fwd[0], t); l.forwardY.setValueAtTime(L.fwd[1], t); l.forwardZ.setValueAtTime(L.fwd[2], t);
      l.upX.setValueAtTime(L.up[0], t); l.upY.setValueAtTime(L.up[1], t); l.upZ.setValueAtTime(L.up[2], t);
    } else l.setPosition(...L.pos);
    if (!n) return;
    const p = this.space?.where(n.who), d = this.distance(n.who);
    if (p && !p.every(Number.isFinite)) { this.stats.unplaced++; this.bad = { who: n.who, at: p }; }
    if (p && p.every(Number.isFinite)) { n.pan.positionX.setValueAtTime(p[0], t); n.pan.positionY.setValueAtTime(p[1] + 1.5, t); n.pan.positionZ.setValueAtTime(p[2], t); }
    if (d !== undefined) n.low.frequency.setTargetAtTime(muffle(d), t, 0.1);
  }

  /** Who in a talk is speaking now, and who is answering with a nod, a shake of the head or a pause to think. */
  part(id: number): { speaking: boolean; react?: 'nod' | 'shake' | 'think'; reactT?: number } | undefined {
    if (this.speaker === id) return { speaking: true };
    const r = this.reacting;
    if (r && r.who === id) { const s = (performance.now() - r.at) / 1000; if (s < 3) return { speaking: false, react: r.k, reactT: s }; }
    return undefined;
  }

  private play(it: Item, buf: AudioBuffer) {
    const ctx = this.audio();
    if (ctx.state === 'suspended') void ctx.resume();
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; g.gain.value = Math.max(0, Math.min(1, this.gainFor?.(it.who) ?? 1));
    const p = it.heard ? undefined : this.space?.where(it.who);
    if (p && p.every(Number.isFinite)) {
      // placed at the speaker: quieter with distance (the inverse law from 2 m) and muffled further off
      const pan = new PannerNode(ctx, { panningModel: this.surround ? 'HRTF' : 'equalpower', distanceModel: 'inverse', refDistance: 2, maxDistance: 200, rolloffFactor: 1.2, positionX: p[0], positionY: p[1] + 1.5, positionZ: p[2] });
      const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: muffle(this.distance(it.who) ?? 0), Q: 0.5 });
      src.connect(g).connect(low).connect(pan).connect(ctx.destination);
      this.node = { pan, low, who: it.who };
      this.tick();
    } else { src.connect(g).connect(ctx.destination); this.node = undefined; }
    this.now = src;
    this.speaker = it.who;
    this.subtitle(it);
    this.log.push({ who: it.who, txt: it.txt, at: performance.now(), dur: buf.duration * 1000, pause: it.d.pauseMs, m: it.heard ? undefined : this.distance(it.who), sub: this.sub && !this.sub.hidden ? this.sub.textContent ?? '' : '' });
    if (this.log.length > 100) this.log.shift();
    return new Promise<void>((res) => { src.onended = () => { this.now = undefined; this.speaker = undefined; this.node = undefined; res(); }; src.start(); });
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
    this.stops++;
    this.once = false; this.speaker = undefined; this.reacting = undefined; this.node = undefined;
    for (const ac of this.asking.values()) { this.stats.given++; ac.abort(); }
    this.queue = []; this.said.clear();
    try { this.now?.stop(); } catch { /* already ended */ }
    this.browser.stop(); this.subtitle();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Close by, every sound; further off the higher sounds go first, as through air and past people (Hz). */
export const muffle = (m: number) => Math.round(Math.max(1200, Math.min(20000, 20000 / (1 + Math.max(0, m - 4) / 6))));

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
