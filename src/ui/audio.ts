// ─── Sound: music and effects made in the browser (WebAudio), no files ──────
// The music follows the world: its key rises with the age, its mode darkens in war
// and famine, winter slows and thins it, war adds a drum. Great events have their
// own sounds. Nothing here touches the simulation.
import type { World } from '../sim/world';
import type { WorldEvent } from '../sim/types';
import { eraOf } from '../sim/tech';
import type { Settings } from './settings';

export type ModeName = 'major' | 'minor' | 'dorian';
export interface Mood {
  label: 'title' | 'peace' | 'unease' | 'war' | 'famine' | 'winter';
  root: number; // MIDI note of the key
  mode: ModeName;
  beat: number; // seconds per chord
  density: number; // 0..1, how often a melody note sounds
  drum: boolean;
}
const SCALES: Record<ModeName, number[]> = { major: [0, 2, 4, 7, 9], minor: [0, 3, 5, 7, 10], dorian: [0, 2, 3, 7, 9] };
const PROGRESSION = [0, 3, 1, 4, 0, 2, 3, 1];
const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** What the music should sound like for this world now. Pure: reads the world only. */
export function musicMood(w: World | undefined): Mood {
  if (!w) return { label: 'title', root: 50, mode: 'dorian', beat: 4.4, density: 0.35, drum: false };
  const live = w.factions.filter((f) => !f.dead);
  let wars = 0;
  for (const f of live) for (const k in f.relations) if (f.relations[k].state === 'war') wars++;
  const towns = w.settlements.filter((s) => (s._pop ?? 0) > 0);
  const hungry = towns.length ? towns.filter((s) => s.famine > 5).length / towns.length : 0;
  const happy = w.stats.length ? w.stats[w.stats.length - 1].happy : 0.6;
  const era = live.reduce((a, f) => Math.max(a, eraOf(f.techs)), 0);
  const winter = w.seasonIdx === 3;
  const root = 48 + era * 2;
  if (wars > 0) return { label: 'war', root: root - 2, mode: 'minor', beat: 2.8, density: 0.55, drum: true };
  if (hungry > 0.25) return { label: 'famine', root: root - 3, mode: 'minor', beat: 4.2, density: 0.3, drum: false };
  if (winter) return { label: 'winter', root: root - 5, mode: happy > 0.5 ? 'dorian' : 'minor', beat: 5, density: 0.3, drum: false };
  if (happy < 0.5) return { label: 'unease', root, mode: 'dorian', beat: 3.8, density: 0.5, drum: false };
  return { label: 'peace', root, mode: 'major', beat: 3.6, density: [0.7, 0.85, 0.6][w.seasonIdx] ?? 0.6, drum: false };
}

export type SfxKind = 'war' | 'battle' | 'peace' | 'toll' | 'crown' | 'discovery' | 'disaster' | 'faith' | 'founding' | 'uprising' | 'divine' | 'birth' | 'click';

/** Which sound a recorded event deserves, if any. Great events always; lesser ones of people you follow. */
export function sfxFor(e: WorldEvent, follows?: Set<number>): SfxKind | null {
  const mine = e.cit !== undefined && !!follows?.has(e.cit);
  if (e.imp < 4 && !(mine && e.imp >= 2)) return null;
  const t = e.txt;
  switch (e.cat) {
    case 'war': return /declared war/i.test(t) ? 'war' : /peace/i.test(t) ? 'peace' : 'battle';
    case 'death': return 'toll';
    case 'discovery': return 'discovery';
    case 'disaster': return 'disaster';
    case 'religion': return 'faith';
    case 'settlement': return /founded/i.test(t) ? 'founding' : null;
    case 'politics': return /coup|revolt|civil war|rebel/i.test(t) ? 'uprising' : /becomes|crowned|seized power/i.test(t) ? 'crown' : null;
    case 'divine': return 'divine';
    case 'birth': return mine ? 'birth' : null;
    default: return null;
  }
}

export class Sound {
  ctx?: AudioContext;
  master?: GainNode;
  musicBus?: GainNode;
  sfxBus?: GainNode;
  private noise?: AudioBuffer;
  private nextChord = 0;
  private step = 0;
  private timer = 0;
  private lastKind: Record<string, number> = {};
  private lastAny = 0;
  mood: Mood = musicMood(undefined);
  /** Counters, for the curious and for tests. */
  notes = 0;
  played: Record<string, number> = {};

  constructor(public settings: Settings, private world: () => World | undefined) {}

  /** Browsers allow sound only after the player does something; call on the first click or key. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    comp.connect(ctx.destination);
    this.master = ctx.createGain(); this.master.connect(comp);
    this.musicBus = ctx.createGain(); this.musicBus.connect(this.master);
    this.sfxBus = ctx.createGain(); this.sfxBus.connect(this.master);
    // a short echo on the music
    const delay = ctx.createDelay(); delay.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    this.musicBus.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(this.master);
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.apply(this.settings, true);
    this.nextChord = ctx.currentTime + 0.3;
    this.timer = window.setInterval(() => this.tick(), 200);
    if (ctx.state === 'suspended') void ctx.resume();
  }

  apply(s: Settings, instant = false) {
    this.settings = s;
    if (!this.ctx) return;
    const now = this.ctx.currentTime, tc = instant ? 0.001 : 0.05;
    this.master!.gain.setTargetAtTime(s.volume, now, tc);
    this.musicBus!.gain.setTargetAtTime(s.music ? s.musicVol * 0.45 : 0, now, tc);
    this.sfxBus!.gain.setTargetAtTime(s.sfx ? s.sfxVol : 0, now, tc);
  }

  get running() { return this.ctx?.state === 'running'; }

  /** Schedules the next chord a little ahead of time. */
  private tick() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (this.nextChord < now) this.nextChord = now + 0.05;
    if (this.nextChord > now + 0.5) return;
    this.mood = musicMood(this.world());
    const m = this.mood, t = this.nextChord;
    this.nextChord += m.beat;
    this.step++;
    if (!this.settings.music || this.settings.volume <= 0 || this.settings.musicVol <= 0) return;
    const sc = SCALES[m.mode];
    const deg = PROGRESSION[this.step % PROGRESSION.length];
    const note = (d: number, oct = 0) => m.root + sc[((d % sc.length) + sc.length) % sc.length] + 12 * (Math.floor(d / sc.length) + oct);
    for (const d of [deg, deg + 2, deg + 4]) this.pad(hz(note(d)), t, m.beat * 1.7, 0.05);
    this.pad(hz(note(deg, -1)), t, m.beat * 1.8, 0.06);
    if (Math.random() < m.density) this.bell(hz(note(deg + [2, 4, 5, 7][this.step % 4], 1)), t + m.beat * (Math.random() < 0.5 ? 0.25 : 0.5), 2.2, 0.05, this.musicBus!);
    if (m.drum) { this.drum(t, 0.35, this.musicBus!); this.drum(t + m.beat / 2, 0.2, this.musicBus!); }
    this.notes++;
  }

  private env(g: GainNode, t: number, peak: number, attack: number, dur: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  private pad(f: number, t: number, dur: number, peak: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + dur + 0.1);
    }
    lp.connect(g); g.connect(this.musicBus!);
    this.env(g, t, peak, Math.min(1.2, dur * 0.35), dur);
  }
  private bell(f: number, t: number, dur: number, peak: number, bus: GainNode) {
    const ctx = this.ctx!;
    for (const [mul, p] of [[1, 1], [2.76, 0.35], [5.4, 0.12]] as const) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * mul;
      const g = ctx.createGain(); this.env(g, t, peak * p, 0.01, dur / mul ** 0.3);
      o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.1);
    }
  }
  private drum(t: number, peak: number, bus: GainNode) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.35);
    const g = ctx.createGain(); this.env(g, t, peak, 0.005, 0.5);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + 0.6);
  }
  private hiss(t: number, dur: number, peak: number, freq: number, type: BiquadFilterType, bus: GainNode) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise!; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); this.env(g, t, peak, Math.min(0.3, dur * 0.2), dur);
    src.connect(f); f.connect(g); g.connect(bus); src.start(t); src.stop(t + dur + 0.1);
  }

  /** Play the sound of a recorded event, if it deserves one. Returns the sound played. */
  onEvent(e: WorldEvent, follows?: Set<number>): SfxKind | null {
    const k = sfxFor(e, follows);
    return k ? this.sfx(k) : null;
  }

  sfx(kind: SfxKind): SfxKind | null {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return null;
    const now = ctx.currentTime;
    if (kind !== 'click' && (now - this.lastAny < 0.35 || now - (this.lastKind[kind] ?? -9) < 1.5)) return null;
    if (kind !== 'click') this.lastAny = now;
    this.lastKind[kind] = now;
    this.played[kind] = (this.played[kind] ?? 0) + 1;
    if (!this.settings.sfx || this.settings.volume <= 0) return kind;
    const b = this.sfxBus!, t = now + 0.02, r = this.mood.root;
    switch (kind) {
      case 'war': for (let i = 0; i < 3; i++) this.drum(t + i * 0.32, 0.6, b); break;
      case 'battle': this.hiss(t, 0.5, 0.25, 2500, 'bandpass', b); this.drum(t, 0.5, b); this.hiss(t + 0.25, 0.35, 0.15, 3200, 'bandpass', b); break;
      case 'peace': this.bell(hz(r + 24), t, 2.4, 0.12, b); this.bell(hz(r + 31), t + 0.3, 2.6, 0.1, b); break;
      case 'toll': this.bell(hz(r + 7), t, 4, 0.16, b); break;
      case 'crown': this.bell(hz(r + 19), t, 2.5, 0.1, b); this.bell(hz(r + 24), t + 0.18, 2.5, 0.1, b); this.bell(hz(r + 31), t + 0.36, 3, 0.1, b); break;
      case 'discovery': [0, 4, 7, 12].forEach((n, i) => this.bell(hz(r + 24 + n), t + i * 0.11, 1.6, 0.08, b)); break;
      case 'disaster': this.hiss(t, 2.2, 0.35, 180, 'lowpass', b); this.drum(t, 0.4, b); break;
      case 'faith': for (const n of [12, 19, 24]) this.pad(hz(r + n), t, 2.6, 0.06); break;
      case 'founding': this.bell(hz(r + 19), t, 1.4, 0.1, b); this.bell(hz(r + 26), t + 0.22, 1.8, 0.1, b); break;
      case 'uprising': this.drum(t, 0.55, b); this.drum(t + 0.18, 0.45, b); this.hiss(t + 0.1, 0.6, 0.12, 900, 'bandpass', b); break;
      case 'divine': this.hiss(t, 1.4, 0.12, 6000, 'highpass', b); [0, 7, 12, 19].forEach((n, i) => this.bell(hz(r + 36 + n), t + i * 0.07, 1.2, 0.04, b)); break;
      case 'birth': this.bell(hz(r + 31), t, 1.2, 0.07, b); break;
      case 'click': this.bell(hz(r + 36), t, 0.12, 0.03, b); break;
    }
    return kind;
  }

  stop() { if (this.timer) clearInterval(this.timer); void this.ctx?.close(); this.ctx = undefined; }
}
