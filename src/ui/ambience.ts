// ─── The Embodied World, Phase 8: the sound of the place ─────────────────────────
// What one hears standing in the 3D town, made in the browser (WebAudio, from noise and oscillators: no recordings,
// no files, nothing to license, nothing fetched). Every sound stands for something the simulation holds or the
// picture draws, and is heard from where the observer listens (the same ear as the voices, app.ts):
// - footsteps: a step each time a drawn figure's foot comes down (the stride's phase as drawn, life.ts), on earth,
//   on wet ground or in snow as the ground is drawn; children's lighter;
// - working tools: someone whose day has them at work there (presence's 'work') is heard at it by their trade: a
//   farmer's hoe, a woodcutter's axe, a miner's pick, a craftsman's hammer. Other trades work quietly;
// - a murmur of voices where people actually stand together (two or more, talking, eating, sitting, standing about
//   within earshot of each other): the market square by day, a circle round its fire at night. No crowd, no murmur;
// - a fire's crackle where a gathering has its fire (presence's props), a forge's roar in the smith's working hours
//   where the town has a workshop (the hours its smoke keeps), carts creaking where merchants' carts are drawn;
// - a river where the drawn river runs, louder for a wider one, brighter where it falls steeply; the sea's surf
//   near its shore;
// - wind, rain and storm from the weather where one stands (src/sim/weather.ts: the day the town's people live by),
//   thunder after each flash of the drawn lightning, the hush of fresh snow, leaves in the wind where trees are;
// - birds by day (a dawn chorus, quieter at noon, a little again at dusk), more in spring, few in winter, more where
//   the land has woods and game (the tiles' wood and game), silenced by rain and a strong wind; crickets on warm
//   nights out of winter, an owl now and then near woods at night.
// Birds, crickets and owls are not simulated one by one: they are the land's life in general, placed at random
// about the listener, and never stand for anything that happened. Nothing here touches the simulation.

import type { Act } from '../sim/presence';
import type { Profession } from '../sim/types';
import type { Weather } from '../sim/weather';
import { FORGE } from '../sim/routine';

export type V3 = [number, number, number];
/** Someone drawn in the town: where (metres), what they are doing, how much they walk, and their stride's phase. */
export interface Body { id: number; at: V3; act: Act; amt: number; ph: number; prof: Profession; child: boolean }
/** What there is to hear about the listener this frame (positions in metres, y up). */
export interface Heard {
  ear: V3; fwd: V3; up: V3;
  /** Metres from the ear down to the ground under it. */
  above: number;
  hour: number; season: number;
  /** How dark it is, 0 (day) to 1 (night): the sky's. */
  night: number;
  weather: Weather;
  /** The drawn lightning's flash now (0 when none). */
  flash: number;
  /** The ground's snow and wetness as drawn, 0..1. */
  snowCover: number; wet: number;
  /** The tile's warmth, 0..1 (the climate's temperature where one stands). */
  temp: number;
  people: Body[];
  fires: V3[]; forges: V3[]; carts: V3[];
  river?: { at: V3; hw: number; steep: number };
  sea?: { at: V3 };
  /** The land's woods and game about the listener, 0..1 (the tiles' wood and game). */
  wood: number; game: number;
}

export type Tool = 'hoe' | 'axe' | 'pick' | 'hammer';
export type Surface = 'earth' | 'wet' | 'snow';
/** A sound placed in space: how loud (0..1, distance included), to which side (−1 left .. 1 right), how muffled (Hz). */
export interface Point { at: V3; d: number; level: number; pan: number; lp: number }
export interface Mix {
  /** How much of the ground's sound reaches the ear at its height (1 in the street, 0 high above the land). */
  gate: number;
  wind: number; leaves: number; rain: number; heavy: number; storm: number;
  /** The low-pass over everything (Hz): fresh snow hushes the town. */
  hush: number;
  birds: number; insects: number; owl: number;
  river?: Point & { bright: number }; sea?: Point;
  fire?: Point; forge?: Point; cart?: Point & { n: number }; murmur?: Point & { n: number };
  tools: (Point & { id: number; tool: Tool })[];
  steps: (Point & { id: number; ph: number; surface: Surface })[];
}

/** The trades heard at their work, and with what. */
export const TOOL: Partial<Record<Profession, Tool>> = { farmer: 'hoe', woodcutter: 'axe', miner: 'pick', craftsman: 'hammer' };
/** What people do when, standing together, they make a murmur. */
const TALKING: Act[] = ['talk', 'stand', 'sit', 'eat'];
/** How far each is heard, in metres. */
export const EARSHOT = { step: 20, tool: 45, murmur: 35, fire: 40, forge: 50, cart: 60, river: 150, sea: 400 };

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const gauss = (x: number, m: number, s: number) => Math.exp(-(((x - m) / s) ** 2));
const muffle = (m: number) => Math.round(Math.max(1200, Math.min(20000, 20000 / (1 + Math.max(0, m - 4) / 6))));
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A sound at `at`, heard from the ear: the inverse law from `ref` metres, fading out towards `max`. */
export function place(h: Heard, at: V3, ref: number, max: number): Point {
  const v = sub(at, h.ear), d = len(v);
  const level = d >= max ? 0 : Math.min(1, ref / Math.max(0.1, d)) * (1 - smooth(max * 0.75, max, d));
  const r = cross(h.fwd, h.up), rl = len(r) || 1;
  const pan = d < 0.5 ? 0 : Math.max(-1, Math.min(1, (v[0] * r[0] + v[1] * r[1] + v[2] * r[2]) / (rl * d)));
  return { at, d, level, pan, lp: muffle(d) };
}

/** Birds' singing by the hour: a dawn chorus, quieter through the day, a little again at dusk, none at night. */
export function birdHour(hour: number) {
  return Math.max(gauss(hour, 5.9, 0.9), 0.35 * smooth(6.5, 7.5, hour) * (1 - smooth(18, 19, hour)), 0.5 * gauss(hour, 19.2, 0.7));
}
const BIRD_SEASON = [1, 0.75, 0.4, 0.12], INSECT_SEASON = [0.5, 1, 0.45, 0];

/** The mix: how loud each layer is, and where each placed sound is. Pure: the same `Heard`, the same mix. */
export function soundscape(h: Heard): Mix {
  const W = h.weather, gate = 1 - smooth(60, 500, h.above), light = 1 - h.night, s = h.season;
  const fall = W.snow ? 0 : W.fall;
  const mix: Mix = {
    gate,
    // the wind is heard high up too (more, if anything); the rest belongs to the ground
    wind: Math.max(gate, 0.6) * (0.05 + 0.5 * W.wind ** 1.5 + 0.25 * W.storm),
    leaves: gate * W.wind * Math.min(1, h.wood * 1.5) * (s === 3 ? 0.3 : 1),
    rain: gate * fall,
    heavy: gate * fall * W.storm,
    storm: W.snow ? 0 : W.storm,
    hush: Math.round(18000 - 13000 * clamp01(h.snowCover)),
    birds: gate * birdHour(h.hour) * smooth(0, 0.5, light + 0.25) * BIRD_SEASON[s] * (0.3 + 0.7 * Math.min(1, h.wood * 1.2 + h.game * 0.8)) * (1 - smooth(0, 0.5, W.fall)) * (1 - 0.7 * smooth(0.6, 1, W.wind)),
    insects: gate * smooth(0.3, 0.8, h.night) * INSECT_SEASON[s] * smooth(0.35, 0.6, h.temp) * (1 - W.fall) * (1 - 0.6 * W.wind) * (0.6 + 0.4 * (1 - h.wood)),
    owl: gate * smooth(0.6, 0.9, h.night) * Math.min(1, h.wood * 2) * (s === 3 ? 0.5 : 1) * (1 - W.fall),
    tools: [], steps: [],
  };
  if (h.river) { const p = place(h, h.river.at, 6 + h.river.hw * 2, EARSHOT.river), level = p.level * (0.55 + 0.45 * Math.min(1, h.river.hw / 4)) * gate; if (level > 0.005) mix.river = { ...p, level, bright: smooth(0.4, 1.5, h.river.steep) }; }
  if (h.sea) { const p = place(h, h.sea.at, 40, EARSHOT.sea), level = p.level * (0.6 + 0.4 * W.wind) * gate; if (level > 0.005) mix.sea = { ...p, level }; }
  // the nearest of each (the others add to it), so a square of three fires is louder than one
  const nearest = (pts: V3[], ref: number, max: number, k = 1): (Point & { n: number }) | undefined => {
    let best: Point | undefined, sum = 0, n = 0;
    for (const at of pts) { const p = place(h, at, ref, max); if (p.level <= 0.005) continue; n++; sum += p.level; if (!best || p.level > best.level) best = p; }
    const level = best ? Math.min(1, best.level + (sum - best.level) * 0.5) * k * gate : 0;
    return best && level > 0.005 ? { ...best, level, n } : undefined;
  };
  mix.fire = nearest(h.fires, 3, EARSHOT.fire, 0.8);
  const forging = smooth(FORGE[0] - 0.5, FORGE[0], h.hour) * (1 - smooth(FORGE[1], FORGE[1] + 0.5, h.hour));
  if (forging > 0.01) mix.forge = nearest(h.forges, 4, EARSHOT.forge, 0.6 * forging);
  mix.cart = nearest(h.carts, 8, EARSHOT.cart, 0.6);
  // a murmur where two or more stand together within earshot: its middle where they are, louder the more they are
  let n = 0, wsum = 0; const c: V3 = [0, 0, 0];
  for (const b of h.people) {
    if (!TALKING.includes(b.act) || b.amt > 0.3) continue;
    const p = place(h, b.at, 6, EARSHOT.murmur);
    if (p.level <= 0.02) continue;
    n++; wsum += p.level; for (let i = 0; i < 3; i++) c[i] += b.at[i] * p.level;
  }
  if (n >= 2) {
    const at: V3 = [c[0] / wsum, c[1] / wsum, c[2] / wsum], p = place(h, at, 6, EARSHOT.murmur * 1.2);
    const level = Math.min(0.9, 0.22 * Math.sqrt(n) * Math.max(p.level, wsum / n)) * gate;
    if (level > 0.005) mix.murmur = { ...p, level, n };
  }
  for (const b of h.people) {
    const tool = b.act === 'work' ? TOOL[b.prof] : undefined;
    if (tool) { const p = place(h, b.at, 4, EARSHOT.tool), level = p.level * 0.7 * gate; if (level > 0.01) mix.tools.push({ ...p, level, id: b.id, tool }); }
    if (b.amt > 0.3) {
      const p = place(h, b.at, 2, EARSHOT.step), level = p.level * (b.child ? 0.55 : 0.8) * gate;
      if (level > 0.01) mix.steps.push({ ...p, level, id: b.id, ph: b.ph, surface: h.snowCover > 0.3 ? 'snow' : h.wet > 0.4 ? 'wet' : 'earth' });
    }
  }
  // only the nearest few of each are heard as themselves (a crowd's footsteps are its murmur)
  mix.steps.sort((a, b) => b.level - a.level).splice(8);
  mix.tools.sort((a, b) => b.level - a.level).splice(6);
  return mix;
}

// ─── the engine ──────────────────────────────────────────────────────────────
type Chan = { in: GainNode; lp: BiquadFilterNode; pan: StereoPannerNode; out: GainNode };
const CHANS = ['river', 'sea', 'fire', 'forge', 'cart', 'murmur'] as const;
type ChanName = typeof CHANS[number];
const hash01 = (n: number) => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Seconds between blows, by tool (each worker a little faster or slower than the next). */
const BEAT: Record<Tool, number> = { hoe: 2.1, axe: 1.7, pick: 1.4, hammer: 0.75 };

export class Ambience {
  enabled = true;
  vol = 0.7;
  ctx?: AudioContext;
  private bus?: GainNode;
  private hushF?: BiquadFilterNode;
  private analyser?: AnalyserNode;
  private white?: AudioBuffer;
  private brown?: AudioBuffer;
  private bed: Record<'wind' | 'whistle' | 'leaves' | 'rain' | 'heavy' | 'insects', { g: GainNode; f?: BiquadFilterNode }> = {} as never;
  private ch = {} as Record<ChanName, Chan>;
  private formants: GainNode[] = [];
  /** The river's higher, splashing part: up where it falls steeply. */
  private riverBright?: GainNode;
  private lastPh = new Map<number, number>();
  private nextTool = new Map<number, number>();
  private next = { bird: 0, owl: 0, crackle: 0, syllable: 0, creak: 0, gust: 0 };
  private gust = 0.5;
  private flashWas = 0;
  /** The last mix, and how many of each sound were made (for tests and the curious). */
  stats: { mix?: Mix; played: Record<string, number>; frames: number } = { played: {}, frames: 0 };

  /** Joins the game's sound (its context and master volume). */
  attach(ctx: AudioContext, dest: AudioNode) {
    if (this.ctx) return;
    this.ctx = ctx;
    const n = ctx.sampleRate * 2;
    this.white = ctx.createBuffer(1, n, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, n, ctx.sampleRate);
    const wd = this.white.getChannelData(0), bd = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1; wd[i] = x; last = (last + 0.02 * x) / 1.02; bd[i] = last * 3.5; }
    this.bus = ctx.createGain(); this.bus.gain.value = 0;
    this.hushF = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 18000, Q: 0.4 });
    this.analyser = new AnalyserNode(ctx, { fftSize: 2048 });
    this.bus.connect(this.hushF).connect(dest);
    this.hushF.connect(this.analyser);
    const loop = (buf: AudioBuffer, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.loopStart = Math.random(); s.start(0, Math.random() * 1.5); return s; };
    const g0 = () => { const g = ctx.createGain(); g.gain.value = 0; return g; };
    // beds
    const wind = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 420, Q: 0.7 }), wg = g0();
    loop(this.brown).connect(wind).connect(wg).connect(this.bus);
    const whistle = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 1300, Q: 7 }), whg = g0();
    loop(this.white, 0.7).connect(whistle).connect(whg).connect(this.bus);
    const leaves = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 2600, Q: 0.5 }), lg = g0();
    loop(this.white, 1.1).connect(leaves).connect(lg).connect(this.bus);
    const rhp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 900 }), rlp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 7500 }), rg = g0();
    loop(this.white, 0.9).connect(rhp).connect(rlp).connect(rg).connect(this.bus);
    const heavy = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 380 }), hg = g0();
    loop(this.brown, 1.3).connect(heavy).connect(hg).connect(this.bus);
    // crickets: a high tone pulsed thirty times a second, in bursts about twice a second
    const tone = new OscillatorNode(ctx, { type: 'sine', frequency: 4400 }), p1 = ctx.createGain(), p2 = ctx.createGain(), ig = g0();
    p1.gain.value = 0.5; p2.gain.value = 0.5;
    const l1 = new OscillatorNode(ctx, { type: 'square', frequency: 29 }), l1g = ctx.createGain(); l1g.gain.value = 0.5; l1.connect(l1g).connect(p1.gain);
    const l2 = new OscillatorNode(ctx, { type: 'square', frequency: 2.3 }), l2g = ctx.createGain(); l2g.gain.value = 0.5; l2.connect(l2g).connect(p2.gain);
    tone.connect(p1).connect(p2).connect(ig).connect(this.bus);
    tone.start(); l1.start(); l2.start();
    this.bed = { wind: { g: wg, f: wind }, whistle: { g: whg, f: whistle }, leaves: { g: lg }, rain: { g: rg }, heavy: { g: hg }, insects: { g: ig } };
    // placed channels: each a source into a muffle, a side and a level
    for (const k of CHANS) {
      const c: Chan = { in: ctx.createGain(), lp: new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000 }), pan: new StereoPannerNode(ctx), out: g0() };
      c.in.connect(c.lp).connect(c.pan).connect(c.out).connect(this.bus);
      this.ch[k] = c;
    }
    const into = (k: ChanName, ...nodes: AudioNode[]) => { let a: AudioNode = nodes[0]; for (const b of nodes.slice(1)) a = a.connect(b); a.connect(this.ch[k].in); };
    into('river', loop(this.brown, 1.4), new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 650, Q: 0.6 }));
    const bright = this.riverBright = ctx.createGain(); bright.gain.value = 0;
    into('river', loop(this.white, 0.8), new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2200, Q: 0.8 }), bright);
    const swell = ctx.createGain(); swell.gain.value = 0.6;
    const sl = new OscillatorNode(ctx, { type: 'sine', frequency: 0.09 }), slg = ctx.createGain(); slg.gain.value = 0.4; sl.connect(slg).connect(swell.gain); sl.start();
    into('sea', loop(this.brown, 0.8), new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 650 }), swell);
    into('fire', loop(this.brown, 0.6), new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 260 }));
    const bellows = ctx.createGain(); bellows.gain.value = 0.6;
    const bl = new OscillatorNode(ctx, { type: 'sine', frequency: 0.35 }), blg = ctx.createGain(); blg.gain.value = 0.4; bl.connect(blg).connect(bellows.gain); bl.start();
    into('forge', loop(this.brown, 0.9), new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 220, Q: 0.9 }), bellows);
    into('cart', loop(this.brown, 0.5), new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 110, Q: 1.5 }));
    // a murmur: noise through the formants of voiced speech, each swelling and falling like syllables
    for (const f of [320, 900, 1500, 2600]) {
      const g = ctx.createGain(); g.gain.value = 0;
      into('murmur', loop(this.white, 0.6 + Math.random() * 0.3), new BiquadFilterNode(ctx, { type: 'bandpass', frequency: f, Q: 4 }), g);
      this.formants.push(g);
    }
  }

  /** How loud the ambience is now (root mean square of what it sends out), for tests. */
  rms() {
    if (!this.analyser) return 0;
    const a = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(a);
    let s = 0; for (const x of a) s += x * x;
    return Math.sqrt(s / a.length);
  }

  /** Each frame: what there is to hear (none: away from the town, or the 3D town not shown). */
  update(h: Heard | undefined) {
    const ctx = this.ctx;
    if (!ctx || !this.bus) return;
    const now = ctx.currentTime, tc = 0.25;
    const on = this.enabled && !!h && ctx.state === 'running';
    this.bus.gain.setTargetAtTime(on ? this.vol : 0, now, 0.4);
    if (!h || !on) { this.stats.mix = undefined; return; }
    const m = soundscape(h);
    this.stats.mix = m; this.stats.frames++;
    this.hushF!.frequency.setTargetAtTime(m.hush, now, 1);
    // the wind gusts: a slow wander, wider in a strong wind
    if (now > this.next.gust) { this.next.gust = now + 0.4; this.gust = Math.max(0, Math.min(1, this.gust + (Math.random() - 0.5) * 0.35 * (0.4 + h.weather.wind))); }
    const B = this.bed;
    B.wind.g.gain.setTargetAtTime(m.wind * (0.55 + 0.45 * this.gust) * 0.5, now, 0.6);
    B.wind.f!.frequency.setTargetAtTime(280 + 520 * this.gust * (0.5 + h.weather.wind), now, 0.8);
    B.whistle.g.gain.setTargetAtTime(m.wind * smooth(0.6, 1, h.weather.wind) * this.gust * 0.06, now, 0.8);
    B.leaves.g.gain.setTargetAtTime(m.leaves * (0.4 + 0.6 * this.gust) * 0.12, now, 0.5);
    B.rain.g.gain.setTargetAtTime(m.rain * 0.22, now, 1);
    B.heavy.g.gain.setTargetAtTime(m.heavy * 0.5, now, 1);
    B.insects.g.gain.setTargetAtTime(m.insects * 0.012, now, 1.5);
    const set = (k: ChanName, p: Point | undefined, k2 = 1) => {
      const c = this.ch[k];
      c.out.gain.setTargetAtTime((p?.level ?? 0) * k2, now, tc);
      if (p) { c.pan.pan.setTargetAtTime(p.pan, now, tc); c.lp.frequency.setTargetAtTime(p.lp, now, tc); }
    };
    set('river', m.river, 0.5);
    this.riverBright!.gain.setTargetAtTime(m.river?.bright ?? 0, now, 0.5);
    set('sea', m.sea, 0.5); set('fire', m.fire, 0.6); set('forge', m.forge, 0.5); set('cart', m.cart, 0.5); set('murmur', m.murmur, 0.9);
    // syllables of the murmur
    if (m.murmur && now > this.next.syllable) {
      this.next.syllable = now + 0.08 + Math.random() * 0.12;
      for (const g of this.formants) g.gain.setTargetAtTime(Math.random() < 0.55 ? 0.05 + Math.random() * 0.12 : 0.01, now, 0.05);
    }
    // the fire's crackle, the carts' creak
    if (m.fire && now > this.next.crackle) { this.next.crackle = now + 0.03 + Math.random() * 0.25 / (0.2 + m.fire.level); this.crackle(m.fire); }
    if (m.cart && now > this.next.creak) { this.next.creak = now + 0.8 + Math.random() * 2; this.creak(m.cart); }
    // footsteps: one each time a foot comes down as drawn (the stride's phase passes a half turn)
    const seen = new Set<number>();
    for (const s of m.steps) {
      seen.add(s.id);
      const was = this.lastPh.get(s.id);
      this.lastPh.set(s.id, s.ph);
      if (was !== undefined && Math.floor(s.ph / Math.PI) > Math.floor(was / Math.PI)) this.step(s);
    }
    for (const id of [...this.lastPh.keys()]) if (!seen.has(id)) this.lastPh.delete(id);
    // tools, each worker at their own beat
    const working = new Set<number>();
    for (const t of m.tools) {
      working.add(t.id);
      const nx = this.nextTool.get(t.id);
      if (nx === undefined) { this.nextTool.set(t.id, now + Math.random() * BEAT[t.tool]); continue; }
      if (now >= nx) { this.nextTool.set(t.id, now + BEAT[t.tool] * (0.85 + 0.3 * hash01(t.id))); this.blow(t); }
    }
    for (const id of [...this.nextTool.keys()]) if (!working.has(id)) this.nextTool.delete(id);
    // the land's life: birds, an owl
    if (m.birds > 0.02 && now > this.next.bird) { this.next.bird = now + (-Math.log(1 - Math.random()) / (0.4 + 4 * m.birds)); this.bird(m.birds); }
    if (m.owl > 0.05 && now > this.next.owl) { this.next.owl = now + 8 + Math.random() * 25 / m.owl; if (this.next.owl - now < 40) this.owl(m.owl); }
    // thunder after each flash, as far off as the storm happens to be
    if (h.flash > 0 && this.flashWas <= 0 && m.storm > 0.2) this.thunder(m.storm, now + 0.4 + Math.random() * 2.4);
    this.flashWas = h.flash;
  }

  // ─── one-shots ─────────────────────────────────────────────────────────────
  private count(k: string) { this.stats.played[k] = (this.stats.played[k] ?? 0) + 1; }
  /** A short sound, placed: a noise burst through a filter, and a tone if any, each with its own decay. */
  private shot(p: { level: number; pan: number; lp: number }, t: number, noise?: { type: BiquadFilterType; f: number; q?: number; dur: number; peak: number; buf?: AudioBuffer }, tone?: { f: number; f1?: number; dur: number; peak: number; type?: OscillatorType }) {
    const ctx = this.ctx!, pan = new StereoPannerNode(ctx, { pan: p.pan }), lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: p.lp });
    lp.connect(pan).connect(this.bus!);
    const env = (g: GainNode, peak: number, dur: number) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * p.level), t + Math.min(0.01, dur * 0.2)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); };
    if (noise) {
      const s = ctx.createBufferSource(); s.buffer = noise.buf ?? this.white!;
      const f = new BiquadFilterNode(ctx, { type: noise.type, frequency: noise.f, Q: noise.q ?? 0.8 }), g = ctx.createGain(); env(g, noise.peak, noise.dur);
      s.connect(f).connect(g).connect(lp); s.start(t, Math.random() * 1.5); s.stop(t + noise.dur + 0.05);
    }
    if (tone) {
      const o = new OscillatorNode(ctx, { type: tone.type ?? 'sine', frequency: tone.f }), g = ctx.createGain(); env(g, tone.peak, tone.dur);
      if (tone.f1) o.frequency.exponentialRampToValueAtTime(tone.f1, t + tone.dur);
      o.connect(g).connect(lp); o.start(t); o.stop(t + tone.dur + 0.05);
    }
  }
  private step(s: Mix['steps'][number]) {
    const t = this.ctx!.currentTime + 0.005;
    this.count('step');
    if (s.surface === 'snow') this.shot(s, t, { type: 'bandpass', f: 2400, q: 1.2, dur: 0.14, peak: 0.35 });
    else if (s.surface === 'wet') this.shot(s, t, { type: 'bandpass', f: 1300, q: 1, dur: 0.11, peak: 0.3 }, { f: 90, f1: 60, dur: 0.07, peak: 0.25 });
    else this.shot(s, t, { type: 'lowpass', f: 900, dur: 0.07, peak: 0.35 }, { f: 85, f1: 55, dur: 0.06, peak: 0.3 });
  }
  private blow(b: Mix['tools'][number]) {
    const t = this.ctx!.currentTime + 0.01;
    this.count(b.tool);
    switch (b.tool) {
      case 'hammer': this.shot(b, t, { type: 'highpass', f: 1800, dur: 0.05, peak: 0.25 }, { f: 1150 + 200 * hash01(b.id), dur: 0.35, peak: 0.12, type: 'triangle' }); break;
      case 'axe': this.shot(b, t, { type: 'bandpass', f: 520, q: 1.4, dur: 0.09, peak: 0.45 }, { f: 190, f1: 130, dur: 0.1, peak: 0.3 }); break;
      case 'pick': this.shot(b, t, { type: 'highpass', f: 2500, dur: 0.04, peak: 0.25 }, { f: 2350, dur: 0.09, peak: 0.1, type: 'triangle' }); break;
      case 'hoe': this.shot(b, t, { type: 'lowpass', f: 380, dur: 0.15, peak: 0.4, buf: this.brown }); break;
    }
  }
  private crackle(p: Point) {
    const t = this.ctx!.currentTime + 0.01;
    this.count('crackle');
    this.shot({ ...p, level: p.level * (0.3 + Math.random() * 0.7) }, t, { type: 'highpass', f: 1800 + Math.random() * 2500, dur: 0.015 + Math.random() * 0.03, peak: 0.35 });
  }
  private creak(p: Point) {
    const t = this.ctx!.currentTime + 0.01, f = 520 + Math.random() * 300;
    this.count('creak');
    this.shot(p, t, undefined, { f, f1: f * 0.8, dur: 0.35, peak: 0.05, type: 'sawtooth' });
  }
  private bird(level: number) {
    const t0 = this.ctx!.currentTime + 0.02, kind = Math.floor(Math.random() * 3), notes = 2 + Math.floor(Math.random() * 4);
    const p = { level: level * (0.3 + Math.random() * 0.7), pan: Math.random() * 1.6 - 0.8, lp: 6000 + Math.random() * 12000 };
    this.count('bird');
    for (let i = 0; i < notes; i++) {
      const t = t0 + i * (kind === 0 ? 0.11 : kind === 1 ? 0.2 : 0.08), f = kind === 0 ? 3800 + Math.random() * 900 : kind === 1 ? 2600 - i * 120 : 4800 + (i % 2) * 700;
      this.shot(p, t, undefined, { f, f1: kind === 1 ? f * 1.25 : f * 0.82, dur: kind === 1 ? 0.16 : 0.07, peak: 0.05 });
    }
  }
  private owl(level: number) {
    const t = this.ctx!.currentTime + 0.05, p = { level, pan: Math.random() * 1.4 - 0.7, lp: 3000 };
    this.count('owl');
    this.shot(p, t, undefined, { f: 390, f1: 360, dur: 0.45, peak: 0.08 });
    this.shot(p, t + 0.75, undefined, { f: 380, f1: 330, dur: 0.6, peak: 0.07 });
  }
  private thunder(level: number, t: number) {
    this.count('thunder');
    this.shot({ level, pan: Math.random() * 1.2 - 0.6, lp: 1500 }, t, { type: 'lowpass', f: 140, dur: 4.5, peak: 0.9, buf: this.brown });
  }
}
