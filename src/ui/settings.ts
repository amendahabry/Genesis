// ─── Player settings: kept in this browser, applied at once ─────────────────
export interface Settings {
  volume: number; // master, 0..1
  music: boolean; musicVol: number;
  sfx: boolean; sfxVol: number;
  ambience: boolean; ambVol: number; // the sound of the place in the 3D town: wind, rain, footsteps, tools, voices' murmur
  reduceMotion: boolean; // no camera flights or entrance animations
  autosaveMin: number; // 0 = off
  eventToasts: boolean; // pop-ups for great events
  pauseOnWar: boolean;
  startSpeed: number; // 1..3, the speed a new or loaded world starts at
  askMode: boolean; // ask how to enter each new world
  toured: boolean; // the guided tour was taken or skipped
  minds: boolean; // speech above the map
  llm: boolean; // put thoughts and talk into words with a language model
  llmUrl: string; llmModel: string;
  liveDay: number; // seconds one day takes at the live pace
  speak: boolean; // read watched talks aloud, with this computer's own voices
  localVoices: boolean; // each person's own voice from the local voice server (tools/voice/server.py), when it runs
  voiceUrl: string; // where that server is (on this computer only)
  subtitles: boolean; // show the words being spoken
  surround: boolean; // voices in the 3D town placed all around (HRTF), or only left and right (lighter)
  guided: string[]; // modes whose first steps were done or hidden
}

import { DEFAULT_URL, cleanUrl, isLocal } from '../ai/provider';

export const DEFAULT_VOICE_URL = 'http://127.0.0.1:8140';

const KEY = 'genesis.settings.v1';
export const LIVE_DAYS = [60, 120, 240, 480];
export const AUTOSAVE_CHOICES = [0, 1, 3, 10];

export function defaults(): Settings {
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    volume: 0.6, music: true, musicVol: 0.5, sfx: true, sfxVol: 0.7, ambience: true, ambVol: 0.7,
    reduceMotion: reduce, autosaveMin: 3, eventToasts: true, pauseOnWar: false, startSpeed: 2, askMode: true, toured: false, minds: true, llm: false, llmUrl: DEFAULT_URL, llmModel: '', liveDay: 120, speak: false, localVoices: true, voiceUrl: DEFAULT_VOICE_URL, subtitles: true, surround: true, guided: [],
  };
}

/** Anything stored, made safe: unknown keys dropped, wrong types and ranges replaced by defaults. */
export function sanitize(raw: unknown, base: Settings = defaults()): Settings {
  const out = { ...base };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  const num = (k: 'volume' | 'musicVol' | 'sfxVol' | 'ambVol') => { const v = r[k]; if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(1, Math.max(0, v)); };
  num('volume'); num('musicVol'); num('sfxVol'); num('ambVol');
  for (const k of ['music', 'sfx', 'ambience', 'reduceMotion', 'eventToasts', 'pauseOnWar', 'askMode', 'toured', 'minds', 'llm', 'speak', 'localVoices', 'subtitles', 'surround'] as const) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  if (typeof r.autosaveMin === 'number' && AUTOSAVE_CHOICES.includes(r.autosaveMin)) out.autosaveMin = r.autosaveMin;
  if (Array.isArray(r.guided)) out.guided = [...new Set(r.guided.filter((m): m is string => m === 'mortal' || m === 'ruler' || m === 'director'))];
  if (typeof r.llmUrl === 'string') out.llmUrl = cleanUrl(r.llmUrl) ?? base.llmUrl;
  if (typeof r.voiceUrl === 'string') { const u = cleanUrl(r.voiceUrl); out.voiceUrl = u && isLocal(u) ? u : base.voiceUrl; }
  if (typeof r.llmModel === 'string') out.llmModel = r.llmModel.trim().slice(0, 120);
  if (typeof r.liveDay === 'number' && LIVE_DAYS.includes(r.liveDay)) out.liveDay = r.liveDay;
  if (typeof r.startSpeed === 'number' && [1, 2, 3].includes(r.startSpeed)) out.startSpeed = r.startSpeed;
  return out;
}

export function loadSettings(): Settings {
  try { return sanitize(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return defaults(); }
}
export function storeSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: settings last for this visit */ }
}
