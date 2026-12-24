// ─── How a person sounds ─────────────────────────────────────────────────────
// A voice for each person, read from the world and never written to it, like their look (appearance.ts):
// - its timbre is a blend of two of the speech engine's voices of their sex, by weights of their own (so a town
//   of thirty does not share a handful of voices), kept for life;
// - their people's way of speaking (one of the engine's two accents) follows the culture of their realm;
// - age: a child's voice is higher and quicker; a boy's breaks in his teens; the old speak lower and slower;
// - pace from temperament: the hot-tempered and charming quicker, the gentle, the simple and the devout slower;
// - the line itself: how it is meant (agreeing, doubting, disagreeing, asking) and how they feel (grief, joy,
//   fear, anger) change pace, pitch and the pause before it; the engine reads its punctuation as rhythm.
// The engine itself is outside the game (tools/voice/server.py); this only says what to ask of it, so the same
// person sounds the same in every session and after a save and load, and a world without voices is unchanged.
import type { World } from './world';
import type { Citizen } from './types';
import { genesOf, hid } from './appearance';

type Person = Pick<Citizen, 'id' | 'sex' | 'born' | 'faction'> & Partial<Pick<Citizen, 'parents' | 'traits' | 'disease' | 'name' | 'surname'>>;
const EVEN = { str: 0.5, int: 0.5, cha: 0.5, amb: 0.5, soc: 0.5, agg: 0.5, kind: 0.5, pie: 0.5, cur: 0.5 };

/**
 * The engine's voices a blend is made from: Kokoro-82M's English voices of grade C and above (its own VOICES.md),
 * best first. Grade D voices are left out. There are fewer good men's voices, so blends matter more for men.
 */
export const VOICES = {
  female: ['af_heart', 'af_bella', 'af_nicole', 'bf_emma', 'af_aoede', 'af_kore', 'af_sarah', 'bf_isabella', 'af_nova', 'af_alloy'],
  male: ['am_fenrir', 'am_michael', 'am_puck', 'bm_george', 'bm_fable'],
} as const;

export interface VoiceProfile {
  /** Two voices and their weights (summing to 1). */
  blend: [string, number][];
  /** The accent the words are read in: 'a' American, 'b' British English (the engine's two). */
  accent: 'a' | 'b';
  /** Speaking pace, 1 = the engine's own. */
  speed: number;
  /** Pitch in semitones from the blend's own (children up, the old a little down). */
  pitch: number;
  /** Fixed for a person at an age: changes only as they grow up or grow old. */
  key: string;
}

/** How one line is said: the profile with the line's own pace, pitch and the pause before it. */
export interface Delivery { profile: VoiceProfile; speed: number; pitch: number; pauseMs: number; text: string }

const r2 = (x: number) => Math.round(x * 100) / 100;

export function voiceOf(w: World, c: Person, atAge?: number): VoiceProfile {
  const age = atAge ?? w.ageOf(c), g = genesOf(w, c.id), her = c.sex === 0;
  const L = her ? VOICES.female : VOICES.male;
  // two voices, the better ones more often; the second never the first
  const pick = (u: number) => L[Math.min(L.length - 1, Math.floor(u * u * L.length))];
  const a = pick(hid(c.id, 701)), others = L.filter((v) => v !== a), b = others[Math.floor(hid(c.id, 702) * others.length)];
  const wa = r2(0.55 + hid(c.id, 703) * 0.4);
  // the accent of their people: the realm's culture, the same for everyone born to it
  const f = w.fById.get(c.faction), accent: 'a' | 'b' = f ? (hid(f.id * 7919 + (f.culture?.lang?.vowels?.join('').length ?? 0), 704) < 0.5 ? 'a' : 'b') : 'a';
  // pace: temperament and age
  const t = c.traits ?? EVEN; // the archived dead keep no traits: an even temper
  let speed = 1 + (t.agg - 0.5) * 0.12 + (t.cha - 0.5) * 0.08 - (t.pie - 0.5) * 0.06 - (t.int < 0.25 ? 0.04 : 0) + (hid(c.id, 705) - 0.5) * 0.08;
  if (age < 10) speed += 0.06; else if (age > 60) speed -= Math.min(0.14, (age - 60) * 0.006);
  if ((c.disease ?? 0) > 0) speed -= 0.05;
  // pitch: a child's is high; a boy's falls through his teens; the old a little lower; and a little of their own
  let pitch = (hid(c.id, 706) - 0.5) * 1.6 + (g.height - 0.5) * -1.2;
  if (age < 13) pitch += her ? 3.5 - age * 0.15 : 4.5 - age * 0.2;
  else if (!her && age < 17) pitch += (17 - age) * 0.6;
  if (age > 65) pitch -= her ? 1 : 0.6;
  speed = r2(Math.max(0.78, Math.min(1.2, speed)));
  pitch = r2(Math.max(-3, Math.min(5.5, pitch)));
  const blend: [string, number][] = [[a, wa], [b, r2(1 - wa)]];
  return { blend, accent, speed, pitch, key: `${blend.map(([v, x]) => `${v}:${x}`).join('+')}|${accent}|${speed}|${pitch}` };
}

/** How a line is meant (its act in the talk), as pace, pitch and the pause before it. */
const ACT: Record<string, [number, number, number]> = {
  agree: [1.02, 0.2, 250], disagree: [1.05, 0.3, 450], doubt: [0.95, -0.2, 650], unsure: [0.93, -0.1, 700],
  ask: [1, 0.4, 350], say: [1, 0, 350], neither: [0.98, 0, 500], share: [0.97, 0, 400], tease: [1.06, 0.5, 300], greet: [1.03, 0.4, 200],
};
/** Feelings strong enough to hear. */
const FEEL: Record<string, [number, number]> = { sorrow: [0.9, -0.6], joy: [1.05, 0.5], fear: [1.07, 0.6], anger: [1.06, -0.2], wonder: [0.96, 0.3], shame: [0.92, -0.4] };

/**
 * One line's delivery. `prev` is the line before it in the talk (a question gets a longer pause before its answer);
 * `feel` the speaker's strongest feeling now, if any is strong.
 */
export function deliver(w: World, c: Person, txt: string, act = 'say', prev?: string, feel?: string): Delivery {
  const profile = voiceOf(w, c);
  const [as, ap, pause] = ACT[act] ?? ACT.say, [fs, fp] = (feel && FEEL[feel]) || [1, 0];
  let pauseMs = pause + (prev?.trim().endsWith('?') ? 250 : 0) + Math.round(hid(c.id + txt.length, 707) * 200);
  if (act === 'doubt' || act === 'unsure') pauseMs += Math.min(400, txt.length * 2); // a thinking pause, longer before a long doubt
  return { profile, text: speakable(txt), speed: r2(profile.speed * as * fs), pitch: r2(profile.pitch + ap + fp), pauseMs };
}

/** The words as the engine should read them: quotes and marks it would read badly dropped, dashes as pauses. */
export function speakable(txt: string) {
  return txt.replace(/[“”"«»]/g, '').replace(/\s*[—–]\s*/g, ', ').replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
}
