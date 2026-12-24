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
  /** The most people close to the camera drawn as themselves, with their own face, build and clothes (0: none). */
  figures: number;
  /**
   * The asset textures' size (public/assets, see assets.ts): 0 draws the land, buildings and trees from procedural
   * colours alone (the lightest); 512 or 1024 px textures, physically based materials and the detailed village.
   */
  assets: 0 | 512 | 1024;
  /** How dense the ground cover is near the view (grass, crops, flowers, stones, shrubs): 0 none, 1 full, up to 1.5. */
  detail: number;
  /** Ambient occlusion in screen space (contact shadows in corners, under eaves and between stones). */
  ao: boolean;
  /** Soft-edged shadows (percentage-closer filtering with a wider kernel). */
  softShadows: boolean;
  /**
   * The resolution rendered, as a picture height: 'auto' follows the window and its pixel ratio (times the render
   * scale); 1080, 1440 or 2160 render that many rows whatever the window's size (and keep the window's shape).
   */
  resolution: 'auto' | 1080 | 1440 | 2160;
}

export const PRESETS: Record<Preset, Omit<Gfx, 'engine' | 'preset'>> = {
  low: { renderScale: 0.75, maxDpr: 1, shadows: false, shadowSize: 1024, terrainLod: 2, anisotropy: 1, antialias: false, pbrTerrain: false, dynamicRes: true, minScale: 0.5, targetFps: 60, trees: 6000, dayLength: 720, post: 'off', precip: 800, figures: 8, assets: 0, detail: 0, ao: false, softShadows: false, resolution: 'auto' },
  medium: { renderScale: 1, maxDpr: 1.5, shadows: true, shadowSize: 1024, terrainLod: 4, anisotropy: 4, antialias: true, pbrTerrain: false, dynamicRes: true, minScale: 0.6, targetFps: 60, trees: 15000, dayLength: 720, post: 'off', precip: 1500, figures: 16, assets: 512, detail: 0.35, ao: false, softShadows: false, resolution: 'auto' },
  high: { renderScale: 1, maxDpr: 2, shadows: true, shadowSize: 2048, terrainLod: 8, anisotropy: 8, antialias: true, pbrTerrain: true, dynamicRes: true, minScale: 0.6, targetFps: 60, trees: 30000, dayLength: 720, post: 'night', precip: 2500, figures: 32, assets: 1024, detail: 0.7, ao: false, softShadows: true, resolution: 'auto' },
  ultra: { renderScale: 1, maxDpr: 2, shadows: true, shadowSize: 4096, terrainLod: 8, anisotropy: 16, antialias: true, pbrTerrain: true, dynamicRes: true, minScale: 0.7, targetFps: 60, trees: 50000, dayLength: 720, post: 'always', precip: 4000, figures: 48, assets: 1024, detail: 1, ao: true, softShadows: true, resolution: 'auto' },
  // native resolution, never lowered: every device pixel drawn once (no supersampling, no dynamic resolution)
  cinematic: { renderScale: 1, maxDpr: 4, shadows: true, shadowSize: 4096, terrainLod: 8, anisotropy: 16, antialias: true, pbrTerrain: true, dynamicRes: false, minScale: 1, targetFps: 30, trees: 80000, dayLength: 720, post: 'always', precip: 6000, figures: 64, assets: 1024, detail: 1.3, ao: true, softShadows: true, resolution: 'auto' },
};

const KEY = 'genesis.gfx.v1';

/**
 * The preset a first start uses, from the graphics chip the browser reports: Medium on integrated and mobile chips
 * (Intel UHD and Iris, Mali, Adreno, software renderers), High otherwise. Only the starting point: every preset,
 * Cinematic included, can be chosen on any chip.
 */
export function defaultPreset(): Preset {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'medium';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /intel|uhd|iris|hd graphics|mali|adreno|powervr|swiftshader|llvmpipe|microsoft basic/i.test(name) ? 'medium' : 'high';
  } catch { return 'high'; }
}

export function loadGfx(): Gfx {
  const stored = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
  const first = stored ? 'high' : defaultPreset();
  const base: Gfx = { engine: 'auto', preset: first, ...PRESETS[first] };
  try {
    const r = JSON.parse(stored ?? '{}') as Partial<Gfx>;
    const p = r.preset && r.preset in PRESETS ? r.preset : base.preset;
    const out: Gfx = { ...base, preset: p, ...PRESETS[p] };
    if (r.engine === 'auto' || r.engine === 'webgl' || r.engine === 'classic') out.engine = r.engine;
    for (const k of ['renderScale', 'maxDpr', 'shadowSize', 'terrainLod', 'anisotropy', 'minScale', 'targetFps', 'trees', 'dayLength', 'precip', 'figures', 'detail'] as const) if (typeof r[k] === 'number' && isFinite(r[k]!)) out[k] = r[k]!;
    for (const k of ['shadows', 'antialias', 'pbrTerrain', 'dynamicRes', 'ao', 'softShadows'] as const) if (typeof r[k] === 'boolean') out[k] = r[k]!;
    if (r.post === 'off' || r.post === 'night' || r.post === 'always') out.post = r.post;
    if (r.assets === 0 || r.assets === 512 || r.assets === 1024) out.assets = r.assets;
    if (r.resolution === 'auto' || r.resolution === 1080 || r.resolution === 1440 || r.resolution === 2160) out.resolution = r.resolution;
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
