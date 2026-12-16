// ─── Graphics settings ──────────────────────────────────────────────────────
// Kept apart from the game's settings (their own storage key): a renderer choice and quality
// values, from presets or set one by one.

export type Engine = 'auto' | 'webgl' | 'classic';
export type Preset = 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';

export interface Gfx {
  engine: Engine;
  preset: Preset;
  /** The resolution rendered, as a share of the screen's (0.5 to 2). */
  renderScale: number;
  /** The highest device pixel ratio honoured (high-DPI screens). */
  maxDpr: number;
  shadows: boolean;
  shadowSize: number;
  /** The finest terrain mesh, in vertices per tile edge (1 to 8). */
  terrainLod: number;
  anisotropy: number;
  antialias: boolean;
  /** Physically based terrain lighting (sky reflections on wet ground); costlier. */
  pbrTerrain: boolean;
  /** Lowers the render scale while frames run slower than the target, and raises it again when they don't. */
  dynamicRes: boolean;
  /** The lowest render scale dynamic resolution goes to. */
  minScale: number;
  /** The frame rate dynamic resolution aims for. */
  targetFps: number;
  /** The most trees drawn close up (0: the painted canopy only). */
  trees: number;
  /**
   * The time of day's cycle, in real seconds per day (0: always early afternoon). The clock is only the picture's:
   * one step of the simulation is a whole day, and the clock runs only while the simulation does.
   */
  dayLength: number;
  /** Bloom and colour grading: never, at dusk and night (when lit windows glow), or always. */
  post: 'off' | 'night' | 'always';
  /** The most raindrops or snowflakes drawn where it rains or snows (0: none). */
  precip: number;
}

export const PRESETS: Record<Preset, Omit<Gfx, 'engine' | 'preset'>> = {
  low: { renderScale: 0.75, maxDpr: 1, shadows: false, shadowSize: 1024, terrainLod: 2, anisotropy: 1, antialias: false, pbrTerrain: false, dynamicRes: true, minScale: 0.5, targetFps: 60, trees: 6000, dayLength: 720, post: 'off', precip: 800 },
  medium: { renderScale: 1, maxDpr: 1.5, shadows: true, shadowSize: 1024, terrainLod: 4, anisotropy: 4, antialias: true, pbrTerrain: false, dynamicRes: true, minScale: 0.6, targetFps: 60, trees: 15000, dayLength: 720, post: 'off', precip: 1500 },
  high: { renderScale: 1, maxDpr: 2, shadows: true, shadowSize: 2048, terrainLod: 8, anisotropy: 8, antialias: true, pbrTerrain: false, dynamicRes: true, minScale: 0.6, targetFps: 60, trees: 30000, dayLength: 720, post: 'night', precip: 2500 },
  ultra: { renderScale: 1, maxDpr: 2, shadows: true, shadowSize: 4096, terrainLod: 8, anisotropy: 16, antialias: true, pbrTerrain: true, dynamicRes: true, minScale: 0.7, targetFps: 60, trees: 50000, dayLength: 720, post: 'night', precip: 4000 },
  cinematic: { renderScale: 1.5, maxDpr: 2, shadows: true, shadowSize: 4096, terrainLod: 8, anisotropy: 16, antialias: true, pbrTerrain: true, dynamicRes: false, minScale: 1, targetFps: 30, trees: 80000, dayLength: 720, post: 'always', precip: 6000 },
};

const KEY = 'genesis.gfx.v1';

export function loadGfx(): Gfx {
  const base: Gfx = { engine: 'auto', preset: 'high', ...PRESETS.high };
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Gfx>;
    const p = r.preset && r.preset in PRESETS ? r.preset : base.preset;
    const out: Gfx = { ...base, preset: p, ...PRESETS[p] };
    if (r.engine === 'auto' || r.engine === 'webgl' || r.engine === 'classic') out.engine = r.engine;
    for (const k of ['renderScale', 'maxDpr', 'shadowSize', 'terrainLod', 'anisotropy', 'minScale', 'targetFps', 'trees', 'dayLength', 'precip'] as const) if (typeof r[k] === 'number' && isFinite(r[k]!)) out[k] = r[k]!;
    for (const k of ['shadows', 'antialias', 'pbrTerrain', 'dynamicRes'] as const) if (typeof r[k] === 'boolean') out[k] = r[k]!;
    if (r.post === 'off' || r.post === 'night' || r.post === 'always') out.post = r.post;
    return out;
  } catch { return base; }
}

export function saveGfx(g: Gfx) { try { localStorage.setItem(KEY, JSON.stringify(g)); } catch { /* storage full or blocked */ } }

/** Whether this browser can run the WebGL renderer. */
export function webgl2Available(): boolean {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

/** The renderer to use: the URL (?renderer=classic|webgl) wins over the settings. */
export function chooseEngine(g: Gfx): 'webgl' | 'classic' {
  const q = new URLSearchParams(location.search).get('renderer');
  const want = q === 'classic' || q === 'webgl' ? q : g.engine;
  if (want === 'classic') return 'classic';
  return webgl2Available() ? 'webgl' : 'classic';
}
