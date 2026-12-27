import { talkers, VOICE, type Conversation } from '../sim/mind/types';
import { archiveDialog, type ArchiveTab } from './archive';
import { World, createWorld } from '../sim/world';
import { stories } from '../sim/mind/society';
import { DAYS_PER_YEAR, BIOME_NAMES, isWater, type Settlement, type WorldEvent, type WorldSettings, type EventCat } from '../sim/types';
import { serializeWorld, serializeWorldAsync, deserializeWorld } from '../sim/serialize';
import { applyPower, POWERS, BRUSH_POWERS, type PowerId } from '../sim/powers';
import { encodeWorldCode } from '../sim/worldcode';
import { momentsDialog, recordMoment, MOMENT_EVERY_YEARS } from './moments';
import { possess, release, act, playerCitizen, type Act } from '../sim/mortal';
import { lifeHud, lifeDialog, chooseLifeDialog, deathDialog, type LifeTab } from './mortal';
import { TownOverlay } from './townview';
import { Director, directorHud, storyDialog } from './director';
import { Guide, GUIDE_MODES, guideReady, type GuideMode } from './firststeps';
import { loadSettings, storeSettings, type Settings } from './settings';
import { Sound } from './audio';
import { welcomeDialog, menuDialog, settingsDialog, Tour, TOUR, type MenuItem } from './onboard';
import { realmHud, realmDialog, chooseRealmDialog, fallDialog, REALM_KEYS, type RealmTab } from './ruler';
import { rule, takeThrone, enterRule, throneOf, type RulerAct } from '../sim/ruler';
import type { GameMode } from '../sim/types';
import { TitleScene, Flight, titleCaption } from './titlescene';
import { loading, hideLoading } from './loading';

/** The ways to play one shared world. Ruler and Director arrive with their own phases. */
const GAME_MODES: { id: GameMode; icon: string; label: string; key: string; desc: string }[] = [
  { id: 'god', icon: '✨', label: 'God', key: 'Shift+G', desc: 'Shape the world with divine powers' },
  { id: 'observer', icon: '👁', label: 'Observer', key: 'Shift+O', desc: 'Watch and study history; no powers' },
  { id: 'mortal', icon: '🧑', label: 'Mortal', key: 'Shift+M', desc: 'Live one life inside the world' },
  { id: 'ruler', icon: '👑', label: 'Ruler', key: 'Shift+R', desc: 'Govern a realm from its throne' },
  { id: 'director', icon: '🎬', label: 'Director', key: 'Shift+D', desc: 'An automatic camera films the story; export it for video' },
];

const POWER_GROUPS = ['Observe', 'Nature', 'Terrain', 'Climate', 'Grace', 'Wrath'];
const UNDO_DEPTH = 4;
import { ERAS, eraOf } from '../sim/tech';
import { Renderer, type MapMode, factionColor, PROF_COLOR } from '../render/renderer';
import { GlRenderer, hideGlCanvas } from '../render/gl/glRenderer';
import { behind, clearHeading, eyes, watchTalk, faceToFace, headingOfFace, turnToward, forward, EYE_ZOOM, type Shot } from '../render/gl/observer';
import { chooseEngine, loadGfx, saveGfx, PRESETS, type Gfx } from '../render/gl/quality';
import { $, esc, toast } from './dom';
import { graphicsDialog, PhotoMode, SkyClock, savePicture } from './graphics';
import { worldPanel, settlementPanel, citizenPanel, factionPanel, deadPanel } from './panels';
import { historyDialog } from './history';
import { newWorldDialog, saveLoadDialog, chartsDialog, techDialog, diplomacyDialog, peopleDialog, familyTreeDialog, dynastyDialog, helpDialog, modalOpen, closeModal } from './modals';
import { saveSlot, loadSlot, listSlots, exportFile, gunzip } from './storage';
import { fmt } from '../core/util';
import { Speech, convDialog, mindFeed, mindFilters, mindPanel, mindTabs, mindTown, noFilter, refreshTurn, talkDialog, thoughtLine, type MindFilter } from './mind';
import { awakenWorld } from '../sim/mind/tick';
import { mindOf } from '../sim/mind/mind';
import { submit, type Applied } from '../sim/mind/record';
import { Muse } from '../ai/muse';
import { BUDGET, MindService } from '../ai/service';
import { Cognition, LIVE_BUDGET } from '../ai/cognition';
import { hourOf } from './lives';
import { Voices } from './voices';
import { Ambience } from './ambience';
import { VIEWS, lifeNow, lifeSheet, townNow, townSheet, type View } from './observe';
import { GATHER_HOURS, gatherLineHours, ruleTalks } from '../sim/presence';
import { slotAt } from '../sim/mind/life';
import { speakerFor } from '../sim/mind/player';
import { OpenAICompatible, cleanUrl, isLocal } from '../ai/provider';
import { PROF_LABEL } from '../sim/world';
const SIGN = { gaze: '✨', pursue: '🧭', teach: '📖' } as const;

const SPEEDS = [0, 4, 12, 30, 80, 400]; // ticks (days) per second
const LIVE = 6; // a day played through by the hour: its length is a setting
const SEASON_ICO = ['🌱', '☀️', '🍂', '❄️'];
type Sel = { kind: 'world' } | { kind: 'settlement'; id: number } | { kind: 'citizen'; id: number } | { kind: 'faction'; id: number };

const MODES: { id: MapMode; label: string; icon: string; legend: string }[] = [
  { id: 'terrain', label: 'Terrain', icon: '🗺️', legend: 'Terrain with borders. Roads and fields appear where people work and travel.' },
  { id: 'political', label: 'Political', icon: '⚑', legend: 'Territory by people.' },
  { id: 'religion', label: 'Faith', icon: '🔆', legend: 'Majority faith of each town. Grey: no faith.' },
  { id: 'mood', label: 'Mood', icon: '🙂', legend: '<span class="lg" style="background:#eb6a6a"></span>unhappy <span class="lg" style="background:#8c8c8c"></span>neutral <span class="lg" style="background:#5aa0f0"></span>content' },
  { id: 'fertility', label: 'Fertility', icon: '🌾', legend: 'Current soil fertility: pale is barren, dark green is rich. Overworked fields fade.' },
  { id: 'resources', label: 'Resources', icon: '⛏️', legend: '<span class="lg" style="background:#eb8c32"></span>ore <span class="lg" style="background:#aaaaaf"></span>stone <span class="lg" style="background:#287828"></span>timber <span class="lg" style="background:#50aae6"></span>fish' },
  { id: 'trade', label: 'Trade', icon: '🐪', legend: 'Trade routes; thicker lines carry more coin.' },
];

const FEED_FILTERS: { id: string; label: string; cats: EventCat[] }[] = [
  { id: 'all', label: 'All', cats: [] },
  { id: 'pol', label: '👑 Politics', cats: ['politics'] },
  { id: 'war', label: '⚔️ War', cats: ['war'] },
  { id: 'soc', label: '💬 Society', cats: ['social', 'birth', 'death', 'settlement', 'economy'] },
  { id: 'dis', label: '🌪️ Disasters', cats: ['disaster', 'divine'] },
  { id: 'know', label: '💡 Knowledge', cats: ['discovery', 'religion'] },
];
const CAT_ICON: Record<EventCat, string> = { birth: '👶', death: '⚰️', social: '💬', economy: '💰', politics: '👑', war: '⚔️', disaster: '🌪️', discovery: '💡', religion: '🔆', settlement: '🏘️', divine: '✨' };

export class App {
  w!: World;
  r!: Renderer;
  /** Graphics settings: read them, or change them (live where the renderer can; `save` keeps them for next time). */
  gfx = {
    get: (): Gfx => (this.r instanceof GlRenderer ? { ...this.r.gfx } : loadGfx()),
    apply: (p: Partial<Gfx>, save = false) => {
      const next: Gfx = { ...this.gfx.get(), ...(p.preset ? PRESETS[p.preset] : {}), ...p };
      if (this.r instanceof GlRenderer) this.r.applyGfx(next);
      if (save) saveGfx(next);
      return next;
    },
  };
  speed = 2;
  prevSpeed = 2;
  acc = 0;
  last = performance.now();
  sel: Sel = { kind: 'world' };
  back: Sel[] = [];
  power: PowerId = 'inspect';
  follow = false;
  /** How someone followed is seen in the 3D map (F again and again): from above, from behind them, through their eyes. */
  followView: 'map' | 'behind' | 'eyes' = 'map';
  /** A talk watched from beside it (X), until it ends or the camera is taken elsewhere. */
  private watching: { key: string; ids: number[]; from: { x: number; y: number }; t0: number; lost: number } | null = null;
  /** The map's marks (names, borders, markers) as they were before a shot took them away; null outside a shot. */
  private shotMarks: boolean | null = null;
  /** How the world is being watched (Phase 9): the map, a settlement's streets, or one life followed. */
  view: View = 'world';
  /** The settlement watched, in the settlement view. */
  obsSid?: number;
  /** Whether the life view was chosen (its button, ` or , .): F then goes round its cameras without leaving it. */
  private lifeChosen = false;
  /** Someone the camera is gliding down to, to follow their life once there. */
  private lifeArrive?: number;
  private obsT = 0;
  private obsHtml = '';
  /** The map's marks as they were before the interface was hidden (Z, the third time). */
  private marksBeforeHidden: boolean | null = null;
  feedFilter = 'all';
  feedDirty = true;
  insDirty = true;
  lastIns = 0;
  lastTop = 0;
  lastAuto = performance.now();
  tpsCount = 0;
  tpsTime = performance.now();
  tps = 0;
  drag: { x: number; y: number; cx: number; cy: number; moved: boolean; button: number; h: number } | null = null;
  mouse = { x: 0, y: 0, in: false };
  keys = new Set<string>();
  insHover = false;
  /** When the pointer last moved over the inspector: it is not rebuilt under a pointer about to click. */
  insMoved = 0;
  insPress = false;
  /** A button of the life or realm card is held down: redrawing the card now would lose the click. */
  private hudPress = false;
  running = false;
  gameMode: GameMode = 'god';
  lastHud = 0;
  private mindSeen = -1;
  hudHtml = '';
  /** Id of the ended life whose death dialog was already shown. */
  mourned = -1;
  fallSeen = -1;
  town?: TownOverlay;
  director?: Director;
  settings: Settings = loadSettings();
  sound = new Sound(this.settings, () => this.w);
  tour?: Tour;
  guide?: Guide;
  /** The inspector's face for people whose minds are awake. */
  citTab: 'life' | 'mind' = 'life';
  feedTab: 'history' | 'minds' = 'history';
  mindFilter: MindFilter = noFilter();
  speech?: Speech;
  /** The language model at work, when one is switched on and this world has minds. */
  muse?: Muse;
  private museKey = '';
  /** People thinking for themselves through the model, in worlds lived day by day. */
  cog?: Cognition;
  aloud = new Voices();
  /** The sound of the place about the observer in the 3D town (Phase 8, src/ui/ambience.ts). */
  amb = new Ambience();
  /** Where the observer's ear is, between the middle of the view (0) and the camera (1). */
  static readonly EAR_AT = 0.2;
  /** When each person last said a line, and about how long it takes to say: who is speaking when no voice is heard. */
  private spoke = new Map<number, { at: number; dur: number }>();
  /** Talks in the 3D town: voices placed at the speakers and heard from the camera, and the figures' turns. */
  private spatial() {
    const r = this.r;
    if (!(r instanceof GlRenderer)) { this.aloud.space = undefined; return; }
    const L = r.life, MPT = 36; // metres in a tile
    this.aloud.space ??= {
      // the observer is in the town only while people are drawn as figures. They listen from near what they look at:
      // a fifth of the way from the middle of the view to the camera (about 6 m away, close in among the houses),
      // so a talk brought to the middle of the view is heard close, and pulling back takes the ear up and away.
      listener: () => {
        if (!(this.r instanceof GlRenderer) || !this.r.showCitizens || this.r.cam.zoom < 12) return undefined;
        // in a shot (behind someone, through their eyes, beside a talk) the camera is where one stands: the ear is there
        const c = this.r.camera, e = c.matrixWorld.elements, t = this.r.looking, shot = !!this.r.shot, k = shot ? 1 : App.EAR_AT; // the camera looks down its -z, +y up
        const at = (a: number, b: number) => (a + (b - a) * k) * MPT;
        return { pos: [at(t.x, c.position.x), at(t.y, c.position.y) + (shot ? 0 : 1.6), at(t.z, c.position.z)], fwd: [-e[8], -e[9], -e[10]], up: [e[4], e[5], e[6]] };
      },
      where: (id) => { const p = (this.r as GlRenderer).life?.where.get(id); return p && [p[0] * MPT, p[1] * MPT, p[2] * MPT]; },
    };
    L.talkPart ??= (id) => {
      const p = this.aloud.part(id);
      if (p || (this.aloud.enabled && this.aloud.speaker !== undefined)) return p;
      const s = this.spoke.get(id); // no voice: the one who last said a line speaks for as long as it takes to say
      return s && performance.now() - s.at < s.dur ? { speaking: true } : undefined;
    };
    this.aloud.tick();
  }
  /**
   * The words of the day said at their hours (Phase 10): the talks the rules held (presence ruleTalks gives each line
   * its hour) and what was said at a gathering, line by line as the live day reaches them, by those saying them:
   * their figures speak, and with voices on they are heard where they stand, within earshot. Only at the live pace,
   * and only going forward: hours skipped (a faster speed, the clock set by hand) are passed over in silence. Nothing
   * is changed in the world; the words are those it recorded.
   */
  private aloudDay = { tick: -1, h: -1, said: new Set<string>() };
  /** Today's talks held by the rules in the thinking town, with their hours (presence ruleTalks): for tests and views. */
  talksToday() { const M = this.w?.ext.mind; return M?.life ? [...ruleTalks(this.w, M.set)].map(([conv, r]) => ({ conv, ...r })) : []; }
  /** The lines said aloud today, for tests: conversation or gathering, line, who. */
  dayLines: { key: string; i: number; who: number; h: number }[] = [];
  private dayAloud(hour: number | undefined) {
    const M = this.w.ext.mind, A = this.aloudDay, gl = this.r instanceof GlRenderer ? this.r : null;
    if (!M?.life || hour === undefined || !gl || this.speed !== LIVE || this.town?.isOpen) { A.h = -1; return; }
    if (A.tick !== this.w.tick) { A.tick = this.w.tick; A.said.clear(); this.dayLines = []; A.h = hour; return; }
    const from = A.h;
    A.h = hour;
    if (from < 0 || hour < from || hour - from > 0.75) return;
    const say = (key: string, i: number, who: number, txt: string, act: string, prev: string | undefined, conv?: number) => {
      const k = `${key}:${i}`;
      if (A.said.has(k)) return;
      A.said.add(k);
      this.dayLines.push({ key, i, who, h: hour });
      if (this.dayLines.length > 400) this.dayLines.shift();
      this.spoke.set(who, { at: performance.now(), dur: Math.max(1500, txt.split(/\s+/).length * 380) });
      if (this.aloud.enabled && this.aloud.space?.listener()) this.aloud.say(this.w, who, txt, act, prev, false, conv, false);
    };
    for (const [id, r] of ruleTalks(this.w, M.set)) {
      if (r.hs[0] > hour || r.h1 < from) continue;
      const v = M.convs.find((x) => x.id === id);
      if (v) r.hs.forEach((t, i) => { if (t > from && t <= hour && v.lines[i]) say(`c${id}`, i, v.lines[i].who, v.lines[i].txt, v.lines[i].act, v.lines[i - 1]?.txt, id); });
    }
    const FORM: Record<string, string> = { meal: 'meal', assembly: 'meeting', funeral: 'funeral', wedding: 'wedding' };
    for (const g of M.gatherings ?? []) {
      const at = GATHER_HOURS[g.k];
      if (g.t !== this.w.tick || !at || hour < at[0] || hour > at[1]) continue;
      // in order, each once its hour has come and the one saying it is there (someone late from the fields speaks when
      // they sit down); only where the gathering is drawn: a meal indoors on a wet evening is not heard from the street
      const hs = gatherLineHours(g), i = g.lines.findIndex((_, j) => !A.said.has(`g${g.id}:${j}`)), l = g.lines[i];
      if (l && hs[i] <= hour && gl.posesNow.get(l.who)?.form === FORM[g.k]) say(`g${g.id}`, i, l.who, l.txt, l.act ?? 'say', g.lines[i - 1]?.txt);
    }
  }
  /** The sound of the place, heard from the same ear as the voices: only in the 3D town, people drawn, the 2D town view shut. */
  private ambient() {
    if (this.sound.ctx && this.sound.master) this.amb.attach(this.sound.ctx, this.sound.master);
    const r = this.r, L = r instanceof GlRenderer && !this.town?.isOpen ? this.aloud.space?.listener() : undefined;
    this.amb.update(L && r instanceof GlRenderer ? r.heard(L.pos, L.fwd, L.up) : undefined);
  }
  // ─── the observer: following someone, from behind or through their eyes, and watching a talk ───────────────
  /** F: following someone from above (the map), then (3D) from behind them, then through their eyes, then not. */
  cycleFollow() {
    if (this.sel.kind !== 'citizen') return;
    const c = this.w.cById.get(this.sel.id), name = c ? esc(c.name) : 'them', gl = this.r instanceof GlRenderer;
    this.watching = null;
    if (!this.follow) { this.follow = true; this.followView = 'map'; toast(`Following ${name}${gl ? ' · F again: walk behind them' : ''}`); }
    else if (gl && this.followView === 'map') { this.followView = 'behind'; toast(`Walking behind ${name} · F again: through their eyes`); }
    else if (gl && this.followView === 'behind') { this.followView = 'eyes'; toast(`Through ${name}'s eyes · F again: ${this.lifeChosen ? 'from above' : 'stop'}`); }
    else if (gl && this.lifeChosen) { this.followView = 'map'; toast(`${name}, from above · F again: walk behind them`); } // a life chosen is left by Esc or another view
    else { this.follow = false; this.followView = 'map'; toast('Stopped following'); }
  }

  /** A talk named by its key (from the settlement's panel), watched and heard from beside it, as X does. */
  listenTo(key: string) { this.watchNextTalk(key); }

  /** X: a talk being held in the thinking town, watched and heard from beside it; X again, the next one. */
  watchNextTalk(key?: string) {
    const r = this.r;
    if (!(r instanceof GlRenderer)) { toast('Talks are watched in the 3D map'); return; }
    const M = this.w.ext.mind;
    const talks = r.talksNow();
    if (!M?.life || !talks.length) { toast('No one is talking in the town just now'); return; }
    // where each is: as drawn, else where the simulation has them
    const at = (id: number) => { const p = r.life.where.get(id); if (p) return { x: p[0], y: p[2] }; const c = this.w.cById.get(id); return c ? { x: c._rx ?? c.x, y: c._ry ?? c.y } : undefined; };
    const mid = (ids: number[]) => { const P = ids.map(at).filter((p): p is { x: number; y: number } => !!p); return P.length ? { x: P.reduce((a, p) => a + p.x, 0) / P.length, y: P.reduce((a, p) => a + p.y, 0) / P.length } : undefined; };
    const near = talks.map((t) => ({ t, m: mid(t.ids) })).filter((x) => x.m).sort((a, b) => Math.hypot(a.m!.x - r.cam.x, a.m!.y - r.cam.y) - Math.hypot(b.m!.x - r.cam.x, b.m!.y - r.cam.y));
    if (!near.length) { toast('No one is talking in the town just now'); return; }
    // the nearest first; X again, the next
    const i = key !== undefined ? near.findIndex((x) => x.t.key === key) : this.watching ? (near.findIndex((x) => x.t.key === this.watching!.key) + 1) % near.length : 0;
    if (i < 0) { toast('That talk is over', 'dim'); return; }
    const { t, m } = near[i];
    this.follow = false;
    this.watching = { key: t.key, ids: t.ids, from: { x: r.camera.position.x, y: r.camera.position.z }, t0: performance.now(), lost: 0 };
    // from afar the camera glides down to them first; the shot takes over when they are drawn
    if (!t.ids.some((id) => r.life.where.has(id))) r.flyTo(m!.x, m!.y, 2400);
    const names = t.ids.map((id) => this.w.cById.get(id)?.name.split(' ')[0]).filter(Boolean);
    toast(`Listening to ${esc(names.slice(0, 4).join(', '))}${names.length > 4 ? ` and ${names.length - 4} more` : ''} · X: the next talk · Esc: leave`);
  }

  /** Each frame: the camera of someone followed, or of a talk watched; the shot, and who is not drawn. */
  private observe(dt: number) {
    const r = this.r, gl = r instanceof GlRenderer ? r : null;
    if (!this.follow) this.followView = 'map';
    let shot: Shot | null = null, key = '', hide = -1;
    const c = this.follow && this.sel.kind === 'citizen' ? this.w.cById.get(this.sel.id) : undefined;
    let face: { id: number; x: number; y: number } | null = null;
    const met = this.meeting && gl ? this.w.cById.get(this.meeting.id) : undefined;
    if (this.meeting && (!met || !document.querySelector('.modal.meet'))) this.meeting = null; // walked on, or they are gone
    if (this.meeting && met && gl) {
      // face to face: they turn to whoever speaks with them, and the camera stands before them, aside of the panel
      const at = gl.life.where.get(met.id), P = gl.life.posed.get(met.id);
      if (at) {
        const small = met.prof === 'child' ? 0.68 : 1, low = P?.seated || P?.act === 'sit' || P?.act === 'eat' ? 1.0 : 1.55;
        const aside = window.innerWidth > 900 ? 0.34 : 0;
        shot = faceToFace({ x: at[0], y: at[2] }, this.meeting.from, low * small, r.viewW / Math.max(1, r.viewH), 30, 2.2, aside); key = `meet:${met.id}`;
        r.cam.x = at[0]; r.cam.y = at[2]; r.cam.zoom = EYE_ZOOM; gl.heading = Math.atan2(at[0] - shot.x, -(at[2] - shot.y)); gl.headingTo = null;
        // a voice has no body to turn to; one of the town is turned to where they stand, if they are drawn
        const from = speakerFor(this.w, this.gameMode), body = from >= 0 ? gl.life.where.get(from) : undefined;
        if (from !== VOICE) face = body ? { id: met.id, x: body[0], y: body[2] } : { id: met.id, x: shot.x, y: shot.y };
      }
    } else if (c) {
      // the body as drawn (where presence put them), not where the simulation has them: close up the two differ
      const at = gl?.life.where.get(c.id), P = gl?.life.posed.get(c.id);
      const px = at ? at[0] : P ? P.x : gl ? c._rx ?? c.x : c.x, py = at ? at[2] : P ? P.z : gl ? c._ry ?? c.y : c.y;
      if (!gl || this.followView === 'map') { r.cam.x += (px - r.cam.x) * 0.12; r.cam.y += (py - r.cam.y) * 0.12; }
      else {
        r.cam.x = px; r.cam.y = py; r.cam.zoom = EYE_ZOOM; r.flyTarget = null; r.zoomTarget = null;
        const a = gl.life.facing.get(c.id), want = a === undefined ? gl.heading : headingOfFace(a);
        gl.headingTo = null;
        if (this.followView === 'behind') {
          // the camera comes round behind them slowly, as one walking after them would, not at each turn of their head
          const way = clearHeading({ x: px, y: py }, want, (x, y) => gl.village?.blocked(x, y) ?? false);
          gl.heading = turnToward(gl.heading, way, 1 - Math.exp(-dt * 1.5));
          shot = behind({ x: px, y: py }, gl.heading); key = `behind:${c.id}`;
        } else {
          gl.heading = turnToward(gl.heading, want, 1 - Math.exp(-dt * 5));
          const small = c.prof === 'child' ? 0.68 : 1, act = P?.act;
          const low = act === 'sit' || act === 'eat' || act === 'gaze' || P?.seated ? 1.05 : act === 'kneel' ? 1.15 : 1.62;
          // a bowed head looks down a little, not at the ground alone: the horizon stays at the top of the picture
          const pitch = P?.look === 'down' ? -0.2 : P?.look === 'up' ? 0.3 : low < 1.5 ? -0.12 : -0.05;
          shot = eyes({ x: px, y: py }, gl.heading, low * small, pitch); key = `eyes:${c.id}`; hide = c.id;
        }
      }
    } else if (this.watching && gl) {
      const W = this.watching, now = performance.now();
      const talk = gl.talksNow().find((t) => t.key === W.key);
      if (talk) { W.ids = talk.ids; W.lost = 0; } else if (!W.lost) W.lost = now;
      const pts = W.ids.map((id) => gl.life.where.get(id)).filter((p): p is [number, number, number] => !!p).map((p) => ({ x: p[0], y: p[2] }));
      if ((W.lost && now - W.lost > 2500) || (!pts.length && !gl.gliding && now - W.t0 > 6000)) this.watching = null; // over, a little after its last words
      else if (pts.length && !gl.gliding) {
        // beside them, drifting slowly about them as a camera on a long take would
        const drift = Math.sin(((now - W.t0) / 1000) * 0.11) * 0.45;
        shot = watchTalk(pts, W.from, r.viewW / Math.max(1, r.viewH), 30, drift); key = `talk:${W.key}`;
        if (shot) { r.cam.x = shot.tx; r.cam.y = shot.ty; r.cam.zoom = EYE_ZOOM; gl.heading = Math.atan2(shot.tx - shot.x, -(shot.ty - shot.y)); gl.headingTo = null; }
      }
    }
    if (!gl) return;
    gl.setShot(shot, key);
    gl.life.hide = hide;
    gl.life.faceTo = face;
    // in a shot the map's own marks (names, borders, markers) are put away: the town alone, as one standing in it sees it
    if (shot && this.shotMarks === null && !this.photo?.open) { this.shotMarks = r.drawOverlay; r.drawOverlay = false; }
    else if (!shot && this.shotMarks !== null) {
      if (document.body.classList.contains('ui-none')) this.marksBeforeHidden = this.shotMarks; // kept hidden till the interface is back
      else if (!this.photo?.open) r.drawOverlay = this.shotMarks;
      this.shotMarks = null;
    }
  }

  // ─── Phase 9: seamless observation (src/ui/observe.ts) ──────────────────────────────────────────────────────
  renderViews() {
    const el = document.getElementById('views');
    if (el) el.innerHTML = VIEWS.map((v) => `<button data-view="${v.id}" class="${v.id === this.view ? 'on' : ''}" title="${v.label}: ${v.desc} (\` cycles)"><span>${v.icon}</span><em>${v.label}</em></button>`).join('');
  }
  /** The settlement to go down into: the one selected, the home of the one selected, one's own, the thinking town, the nearest. */
  private settlementFor(): number | undefined {
    const w = this.w, s = this.sel, ok = (id?: number) => id !== undefined && id >= 0 && w.sById.has(id);
    const tries = [s.kind === 'settlement' ? s.id : undefined, s.kind === 'citizen' ? w.cById.get(s.id)?.home : undefined, this.obsSid, playerCitizen(w)?.home, w.ext.mind?.life ? w.ext.mind.set : undefined];
    for (const t of tries) if (ok(t)) return t;
    return w.nearestSettlement(this.r.cam.x, this.r.cam.y, (x) => (x._pop ?? 0) > 0)?.id;
  }
  /** The person whose life to follow: the one selected, one's own, someone met about the camera, a thinking person of the town. */
  private lifeFor(): number | undefined {
    const w = this.w;
    if (this.sel.kind === 'citizen' && w.cById.has(this.sel.id)) return this.sel.id;
    const p = playerCitizen(w);
    if (p) return p.id;
    if (this.nearby !== undefined && w.cById.has(this.nearby)) return this.nearby;
    const sid = this.view === 'settlement' ? this.obsSid : undefined, M = w.ext.mind;
    const m = M?.minds.find((x) => x.awake && w.cById.get(x.id)?.home === (sid ?? M.set) && w.cById.get(x.id)?.prof !== 'child');
    return m?.id ?? (sid !== undefined ? w.sById.get(sid)?._res?.[0]?.id : undefined);
  }
  /** Switches how the world is watched: the same world, running on, the selection kept where it fits. */
  setView(v: View) {
    if (!this.w || this.gameMode === 'director') return;
    const gl = this.r instanceof GlRenderer ? this.r : null;
    if (this.meeting) { closeModal(); this.meeting = null; }
    this.lifeArrive = undefined;
    if (v === 'world') {
      this.follow = false; this.watching = null;
      if (this.town?.isOpen) this.closeTown();
      if (gl && this.r.cam.zoom > 60) this.r.flyTo(this.r.cam.x, this.r.cam.y, 24);
    } else if (v === 'settlement') {
      const sid = this.settlementFor(), s = sid !== undefined ? this.w.sById.get(sid) : undefined;
      if (!s) { toast('There is no town to go down into', 'dim'); return; }
      this.follow = false; this.watching = null; this.obsSid = s.id;
      if (gl) {
        if (this.town?.isOpen) this.closeTown();
        // down among its people (the middle of where they are), not on the town's mark, which may lie on its river
        const xs = (s._res ?? []).map((c) => c._rx ?? c.x).sort((a, b) => a - b), ys = (s._res ?? []).map((c) => c._ry ?? c.y).sort((a, b) => a - b);
        const mid = (v: number[], d: number) => (v.length ? v[v.length >> 1] : d), cx = mid(xs, s.x), cy = mid(ys, s.y);
        gl.flyTo(cx, cy, 2600); // just above the street, the town in view: W and the wheel go on down
        gl.headingTo = this.streetHeading(s, cx, cy);
      }
      else this.openTown(s.id);
      toast(`${esc(s.name)} · W A S D to walk, click someone to see them · \` for a life`, 'dim');
    } else {
      const id = this.lifeFor(), c = id !== undefined ? this.w.cById.get(id) : undefined;
      if (!c) { toast('Click someone first, then follow their life', 'dim'); return; }
      if (this.town?.isOpen) this.closeTown();
      this.select({ kind: 'citizen', id: c.id }, true);
      this.followLife(c.id);
    }
    this.view = v; this.obsT = 0; this.lifeChosen = v === 'life'; this.renderViews();
  }
  /** The way to look on coming down into a town: standing on dry ground (not over its river), most of its people ahead. */
  private streetHeading(s: Settlement, cx: number, cy: number): number {
    const T = this.w.T, wet = (x: number, y: number) => { const i = Math.floor(y) * T.W + Math.floor(x); return i < 0 || i >= T.W * T.H || isWater(T.biome[i]) || !!T.river[i]; };
    let best = 0, top = -Infinity;
    for (let k = 0; k < 16; k++) {
      const h = (k / 16) * Math.PI * 2, f = { x: Math.sin(h), y: -Math.cos(h) };
      let score = 0;
      for (const d of [0.25, 0.5, 0.8]) if (wet(cx - f.x * d, cy - f.y * d)) score -= 50;
      for (const c of s._res ?? []) {
        const dx = (c._rx ?? c.x) - cx, dy = (c._ry ?? c.y) - cy, r = Math.hypot(dx, dy);
        if (r > 0.05 && r < 2.5 && (dx * f.x + dy * f.y) / r > 0.5) score++;
      }
      if (score > top) { top = score; best = h; }
    }
    return best;
  }
  /** Follows someone's life: from behind them in the 3D town (gliding down to them first if they are far), else from above. */
  private followLife(id: number) {
    const gl = this.r instanceof GlRenderer ? this.r : null, c = this.w.cById.get(id);
    this.watching = null;
    if (gl && c && !gl.life.where.has(id)) { this.follow = false; this.lifeArrive = id; gl.flyTo(c._rx ?? c.x, c._ry ?? c.y, 2400); return; }
    this.follow = true; this.followView = gl ? 'behind' : 'map';
  }
  /** , and . in the life view: the previous or next person of their town. */
  nextLife(dir: number) {
    const cur = this.sel.kind === 'citizen' ? this.w.cById.get(this.sel.id) : undefined, s = cur && this.w.sById.get(cur.home);
    if (!cur || !s) return;
    const M = this.w.ext.mind, think = new Set((M?.minds ?? []).filter((m) => m.awake).map((m) => m.id));
    const list = (s._res ?? []).filter((c) => c.prof !== 'child').sort((a, b) => Number(think.has(b.id)) - Number(think.has(a.id)) || a.id - b.id);
    if (list.length < 2) return;
    const i = list.findIndex((c) => c.id === cur.id), nx = list[(i + dir + list.length) % list.length];
    this.select({ kind: 'citizen', id: nx.id }, true);
    this.followLife(nx.id);
    toast(`Following ${esc(nx.name)}`, 'dim');
  }
  /**
   * Each frame: the view follows what the camera does (down in a town's street, the settlement; back up over the map,
   * the world; following someone, their life), and its panel is kept up to date (a few times a second).
   */
  private viewFrame(t: number) {
    if (!this.w) return;
    const gl = this.r instanceof GlRenderer ? this.r : null, was = this.view;
    if (this.lifeArrive !== undefined && gl && !gl.gliding) { const id = this.lifeArrive; this.lifeArrive = undefined; if (this.sel.kind === 'citizen' && this.sel.id === id) { this.follow = true; this.followView = 'behind'; } }
    if (this.gameMode === 'director') this.view = 'world';
    else if ((this.follow && this.sel.kind === 'citizen') || this.lifeArrive !== undefined) this.view = 'life';
    else if (this.town?.isOpen) { this.view = 'settlement'; this.obsSid = this.town.sid; } // the flat town view is a settlement watched
    else if (gl) {
      const z = this.r.cam.zoom, s = this.w.nearestSettlement(this.r.cam.x, this.r.cam.y, (x) => (x._pop ?? 0) > 0);
      const d = s ? Math.hypot(s.x - this.r.cam.x, s.y - this.r.cam.y) : Infinity;
      if (!gl.gliding) {
        if (s && z >= 1500 && d < 3) { this.view = 'settlement'; this.obsSid = s.id; }
        else if (this.view !== 'world' && (z < 700 || d > 4.5)) this.view = 'world';
      }
    } else this.view = 'world';
    if (this.view !== was) { this.renderViews(); this.obsT = 0; if (this.view !== 'life') this.lifeChosen = false; }
    // the panel
    const el = document.getElementById('obs');
    if (!el) return;
    const show = this.view !== 'world' && !this.town?.isOpen && !document.querySelector('.modal.meet') && !modalOpen();
    el.classList.toggle('on', show);
    if (!show || t - this.obsT < 400) return;
    this.obsT = t;
    let html = '';
    const hour = gl ? gl.hour : this.hour;
    if (this.view === 'settlement' && this.obsSid !== undefined) {
      const at = gl ? { x: gl.looking.x, y: gl.looking.z } : undefined;
      const n = townNow(this.w, this.obsSid, {
        hour: this.w.ext.mind?.life ? hour : undefined, at, poses: gl?.posesNow, talks: gl?.talksNow(),
        pos: (id) => { const p = gl?.life.where.get(id); return p && { x: p[0], y: p[2] }; },
        weather: gl?.weatherHere.town === this.obsSid ? gl.weatherHere.words : undefined,
      });
      if (n) html = townSheet(n, this.sel.kind === 'citizen' ? this.sel.id : undefined);
    } else if (this.view === 'life' && this.sel.kind === 'citizen') {
      const n = lifeNow(this.w, this.sel.id, this.w.ext.mind?.life ? hour : undefined, gl?.posesNow.get(this.sel.id));
      const how = this.lifeArrive !== undefined ? 'Going to them' : this.followView === 'behind' ? 'From behind' : this.followView === 'eyes' ? 'Through their eyes' : 'From above';
      if (n) html = lifeSheet(n, how);
    }
    if (html !== this.obsHtml) { el.innerHTML = html; this.obsHtml = html; }
  }

  private liveDirty = 0;
  /** The talk the player is holding in their own words. */
  private free?: { id: number; from: number; to: number };

  async boot() {
    this.buildStatic();
    this.bindInput();
    // sound may only start after the player does something
    const unlock = () => this.sound.unlock();
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    this.applySettings(this.settings, false);
    await this.showTitle();
  }

  /** The title screen: continue, a new world, quick start, saves, settings, how to play. */
  async showTitle() {
    const slots = await listSlots().catch(() => []);
    const auto = slots.find((s) => s.id === 'autosave');
    const live = this.w ? `${esc(this.w.settings.name)}, Year ${this.w.year}` : '';
    const btns = $('#title-btns');
    const cont = live || auto ? `<button class="primary" id="t-cont">Continue · ${live || `${esc(auto!.world)}, Year ${auto!.year}`}</button>` : '';
    btns.innerHTML = `${cont}<button class="${cont ? '' : 'primary'}" id="t-new">✦ Create a new world</button><button id="t-quick">Quick start</button>${slots.length ? '<button id="t-load">Load a saved world</button>' : ''}<div class="t-row"><button id="t-set">⚙ Settings</button><button id="t-help">❔ How to play</button></div>`;
    $('#t-new').addEventListener('click', () => newWorldDialog((s, o) => this.start(s, o), true));
    $('#t-quick').addEventListener('click', () => this.start({ name: 'Aurelia', seed: Math.floor(Math.random() * 1e9), width: 176, height: 110, tribes: 7, seaLevel: 0, fertility: 1, disasterRate: 1, plagueRate: 1 }));
    $('#t-cont')?.addEventListener('click', () => { if (live) { this.hideTitle(); this.setSpeed(this.titleSpeed); } else this.loadId('autosave'); });
    $('#t-load')?.addEventListener('click', () => this.openSaves());
    $('#t-set').addEventListener('click', () => this.openSettings());
    $('#t-help').addEventListener('click', () => helpDialog());
    $('#title-screen').classList.remove('gone');
    $('#title-screen').classList.toggle('live', !!this.w);
    document.body.classList.add('title-open');
    // the moving picture behind the menu: the game's world if there is one, else a backdrop world of its own
    if (this.w) {
      if (!this.titleFlight) {
        this.titleKeep = { cam: { ...this.r.cam }, hour: this.r instanceof GlRenderer ? this.r.hour : 13, held: this.r instanceof GlRenderer && this.r.hourHeld, overlay: this.r.drawOverlay };
        this.titleFlight = new Flight(this.w);
        this.r.drawOverlay = false;
        window.dispatchEvent(new Event('resize'));
      }
    } else if (!this.titleScene) {
      this.titleScene = new TitleScene($('#title-screen'), () => this.settings.reduceMotion);
      this.titleScene.start();
    }
  }

  /** The title's backdrop with no world loaded, and the camera path over the game's world when there is one. */
  titleScene?: TitleScene;
  titleFlight?: Flight;
  titleKeep?: { cam: { x: number; y: number; zoom: number }; hour: number; held: boolean; overlay: boolean };

  hideTitle() {
    $('#title-screen').classList.add('gone');
    document.body.classList.remove('title-open');
    this.titleScene?.stop();
    this.titleScene = undefined;
    if (this.titleFlight && this.titleKeep && this.r) {
      Object.assign(this.r.cam, this.titleKeep.cam);
      if (this.r instanceof GlRenderer) { this.r.hour = this.titleKeep.hour; this.r.hourHeld = this.titleKeep.held; }
      this.r.drawOverlay = this.titleKeep.overlay;
      window.dispatchEvent(new Event('resize'));
    }
    this.titleFlight = undefined;
    this.titleKeep = undefined;
    titleCaption(undefined, -1);
  }

  /** Each new or loaded world takes a number; a slower load that is overtaken by another gives way. */
  loadSeq = 0;

  async start(s: WorldSettings, o?: { lived?: number }) {
    const seq = ++this.loadSeq;
    const t0 = performance.now();
    let w: World | undefined;
    let speed = 0;
    const ok = await loading(s.name, `seed ${s.seed} · ${s.width} × ${s.height}`, [
      ['Shaping the land, the seas and the first peoples', () => { w = createWorld(s); }],
      // a world met after its people have lived a while (A Town Alive: their first year), lived here in a few steps
      ...(o?.lived ? [0, 1, 2, 3].map((q): [string, () => void] => [q === 0 ? 'The first spring in the town' : q === 1 ? 'Summer: work, and what draws each of them' : q === 2 ? 'Autumn: friendships, quarrels, circles' : 'Their first winter together', () => { for (let i = 0; i < Math.ceil(o.lived! / 4); i++) w!.step(); }]) : []),
      // the world waits behind the loading screen: no day passes before it can be seen
      ['Building the landscape', () => { this.hideTitle(); this.setWorld(w!); speed = this.speed; this.setSpeed(0); }],
      ['Preparing the picture', () => this.r.draw(performance.now())],
    ], () => seq === this.loadSeq);
    if (!ok) return;
    this.setSpeed(speed);
    toast(`✦ ${esc(s.name)} was born (seed ${s.seed}) in ${Math.round(performance.now() - t0)} ms`);
    if (this.settings.askMode) welcomeDialog(this.w, !this.settings.toured, (m, tour) => { this.setGameMode(m); if (tour) this.startTour(); });
    else if (!this.settings.toured) this.startTour();
  }

  // ─── settings, menu, tour ───────────────────────────────────────────────
  applySettings(s: Settings, store = true) {
    this.settings = s;
    if (store) storeSettings(s);
    this.sound.apply(s);
    this.amb.enabled = s.ambience; this.amb.vol = s.ambVol;
    document.body.classList.toggle('reduce-motion', s.reduceMotion);
    if (this.r) this.r.instant = s.reduceMotion;
    if (this.speech) { this.speech.enabled = s.minds; }
    this.aloud.enabled = s.speak;
    this.aloud.local = s.localVoices; this.aloud.subtitles = s.subtitles; this.aloud.surround = s.surround;
    if (this.aloud.url !== s.voiceUrl) { this.aloud.url = s.voiceUrl; this.aloud.up = undefined; }
    if (s.speak && s.localVoices) void this.aloud.check(true);
    if (!s.speak) this.aloud.stop();
    this.wakeMuse();
    const lp = document.getElementById('ly-pause') as HTMLInputElement | null;
    if (lp) lp.checked = s.pauseOnWar;
  }
  openSettings() {
    settingsDialog(this.settings, (s) => this.applySettings(s), { testSound: () => { this.sound.unlock(); this.sound.sfx('crown'); }, tour: this.w ? () => this.startTour() : undefined, testModel: (u, m) => this.testModel(u, m), modelState: () => this.modelState() });
  }

  // ─── minds ──────────────────────────────────────────────────────────────
  /** Start or stop the language model's part, following the settings and the world. */
  wakeMuse(anew = false) {
    const s = this.settings, key = s.llm && this.w?.ext.mind ? `${s.llmUrl} ${s.llmModel}` : '';
    if (key === this.museKey && !anew) return;
    this.museKey = key;
    this.muse?.close(); this.cog?.close();
    this.muse = this.cog = this.free = undefined;
    this.aloud.enabled = s.speak;
    if (!key) return;
    // a model on this computer may be kept busy; anyone else's is asked sparingly
    const lives = !!this.w.ext.mind?.life, service = new MindService(new OpenAICompatible(s.llmUrl, s.llmModel), lives && isLocal(s.llmUrl) ? LIVE_BUDGET : BUDGET);
    if (lives) {
      this.cog = new Cognition(this.w, service, (n) => {
        this.feedDirty = this.insDirty = true;
        const v = n.conv === undefined ? undefined : this.w.ext.mind?.convs.find((x) => x.id === n.conv);
        if (!v) return;
        refreshTurn(this.w, v);
        const watched = !!document.querySelector(`[data-turn="${v.id}"]`) || talkers(v).some((x) => this.cog?.watch.has(x));
        if (n.what === 'turn' && n.ok) {
          const l = v.lines[v.lines.length - 1];
          if (l) this.spoke.set(l.who, { at: performance.now(), dur: Math.max(1500, l.txt.split(/\s+/).length * 380) });
          // a talk followed in a panel is heard wherever the observer is; others only within earshot in the 3D town
          if (watched) this.aloud.follow(this.w, v); else if (this.aloud.space?.listener()) this.aloud.follow(this.w, v, false);
        }
        if (this.free?.id === v.id && ((n.what === 'turn' && n.ok) || n.what === 'close')) document.dispatchEvent(new CustomEvent('mind-turn', { detail: { conv: v, failed: n.what === 'close' } }));
      });
      this.cog.hour = () => this.hour ?? 12;
    }
    this.muse = new Muse(this.w, service, (r, a) => {
      if (!a.ok) return;
      if (a.conv) refreshTurn(this.w, a.conv);
      this.feedDirty = this.insDirty = true;
      void r;
    });
  }
  async testModel(url: string, model: string): Promise<string> {
    const u = cleanUrl(url);
    if (!u) return 'That is not an address.';
    try { return `Connected: ${await new OpenAICompatible(u, model).probe(AbortSignal.timeout(6000))}`; } catch (e) { return `No answer (${e instanceof Error ? e.message : 'unknown'}). The simulation’s own words are used.`; }
  }
  modelState(): string {
    if (!this.settings.llm) return 'Off. The simulation uses its own words.';
    if (!this.muse) return this.w ? 'On, but no one in this world thinks yet.' : 'On.';
    const s = this.muse.service.stats;
    return `${s.ok} pieces accepted, ${s.refused} refused, ${s.failed} failed${s.calls ? `; about ${(s.meanMs / 1000).toFixed(1)} s each` : ''}${s.lastError && s.state === 'resting' ? `. Resting: ${s.lastError}` : ''}`;
  }
  openTalk(id: number, meet = false) {
    if (!mindOf(this.w, id)) return;
    talkDialog({
      w: this.w, mode: this.gameMode,
      meet,
      say: (s) => {
        if (this.hold) return { ok: false, why: 'A moment is being kept… try again in an instant.' };
        // the hour it is said at, when the day is played by the hour: what someone is doing depends on it
        const h = this.hour;
        const r = submit(this.w, { k: 'say', say: h === undefined || s.h !== undefined ? s : { ...s, h: Math.round(h * 100) / 100 } });
        this.feedDirty = this.insDirty = true;
        if (r.conv) this.voiceReply(r.conv);
        return r;
      },
      understand: this.muse ? (from, to, txt) => this.muse!.understand(from, to, txt) : undefined,
      after: (v) => this.muse?.reword(v, 'player'),
      free: this.cog ? (txt) => this.sayFreely(id, txt) : undefined,
    }, id);
  }
  /** What someone answered the player: in their own voice when voices are on (placed where they stand when met in
   *  the street), and their figure speaking for as long as the words take. */
  private voiceReply(v: Conversation) {
    const lines = v.lines.filter((l) => l.who === v.b);
    let at = performance.now();
    for (const l of lines) { const dur = Math.max(1500, l.txt.split(/\s+/).length * 380); this.spoke.set(l.who, { at, dur }); at += dur; }
    if (!this.aloud.enabled) return;
    lines.forEach((l, i) => this.aloud.say(this.w, l.who, l.txt, l.act, i ? lines[i - 1].txt : v.lines[0]?.txt, true, v.id, !this.meeting));
  }
  // ─── meeting someone in the street ─────────────────────────────────────────────────────────────────────────
  /** Someone met face to face in the 3D town, and where the camera stood when it began. */
  meeting: { id: number; from: { x: number; y: number } } | null = null;
  /** The person near enough, and before the camera, to be spoken to in the street (T). */
  nearby?: number;
  private nearT = 0;
  /** T in the street: walk up to the person in front of one and speak with them. */
  meet(id: number) {
    const r = this.r;
    if (!(r instanceof GlRenderer) || !r.life.where.has(id)) { this.openTalk(id); return; }
    this.follow = false; this.watching = null;
    this.meeting = { id, from: { x: r.camera.position.x, y: r.camera.position.z } };
    this.openTalk(id, true);
  }
  /** Who could be spoken to here: at street level, someone awake to the world within a few steps, before the camera. */
  private lookNearby(t: number) {
    if (t - this.nearT < 150) return;
    this.nearT = t;
    const r = this.r, M = this.w.ext.mind;
    let best: number | undefined, bd = Infinity;
    if (r instanceof GlRenderer && M && r.inStreet && !r.shot && !this.meeting && !modalOpen() && !this.town?.isOpen && this.gameMode !== 'director') {
      // the one nearest what the camera looks at (the middle of the view, some 6 m ahead of it in the street), and in front
      const cx = r.camera.position.x, cz = r.camera.position.z, f = { x: Math.sin(r.heading), y: -Math.cos(r.heading) };
      for (const [id, p] of r.life.where) {
        const dx = p[0] - cx, dy = p[2] - cz, d = Math.hypot(p[0] - r.cam.x, p[2] - r.cam.y) * 36, far = Math.hypot(dx, dy) * 36;
        if (d > 6 || d >= bd || far > 14 || far < 0.3) continue;
        if ((dx * f.x + dy * f.y) / Math.hypot(dx, dy) < Math.cos(0.7)) continue; // within 40° of the way one looks
        if (!mindOf(this.w, id)?.awake || this.w.ext.player?.cit === id) continue;
        best = id; bd = d;
      }
    }
    this.nearby = best;
    const el = document.getElementById('meet-hint');
    if (!el) return;
    const c = best !== undefined ? this.w.cById.get(best) : undefined;
    el.classList.toggle('on', !!c);
    if (c) { const txt = `<kbd>T</kbd> Talk with ${esc(c.name)} <span class="muted">${esc(c.prof === 'idle' ? 'labourer' : c.prof)}</span>`; if (el.innerHTML !== txt) el.innerHTML = txt; }
  }

  /** The hour of the day being played through, at the live pace (and while it is paused). */
  get hour(): number | undefined { return this.w?.ext.mind?.life && (this.speed === LIVE || (this.speed === 0 && this.prevSpeed === LIVE)) ? hourOf(this.acc) : undefined; }
  /** The player says whatever they like; the one spoken to answers out of their own mind. */
  private sayFreely(to: number, txt: string): Applied {
    if (this.hold) return { ok: false, why: 'A moment is being kept… try again in an instant.' };
    const from = speakerFor(this.w, this.gameMode), M = this.w.ext.mind!;
    let v = M.convs.find((x) => x.id === this.free?.id && x.live && x.a === from && x.b === to);
    if (!v) {
      const o = submit(this.w, { k: 'open', a: from, b: to, why: 'They came to speak with me', subj: 'what brought them', refs: [] });
      if (!o.conv) return o;
      v = o.conv; this.free = { id: v.id, from, to };
    }
    return submit(this.w, { k: 'turn', conv: v.id, who: from, txt, refs: [], h: this.hour });
  }
  awaken(set: number) {
    if (this.hold || this.w.ext.mind) return;
    if (this.w.midTick) this.w.finishTick();
    const M = awakenWorld(this.w, 24, set);
    if (!M) return;
    toast(`💭 ${M.minds.length} minds wake in ${esc(this.w.sById.get(set)!.name)}`);
    this.speech?.reset(this.w);
    this.wakeMuse();
    this.setFeedTab('minds');
    this.insDirty = true;
  }
  setFeedTab(t: 'history' | 'minds') {
    this.feedTab = t;
    document.querySelectorAll('[data-feed]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.feed === t));
    $('#feed').classList.toggle('minds', t === 'minds');
    this.renderFeedFilters();
    $('#feedlist').scrollTop = 0;
    this.feedDirty = true;
  }
  renderFeedFilters() {
    $('#feedfilters').innerHTML = this.feedTab === 'minds' ? (this.w ? mindFilters(this.w, this.mindFilter) : '') : FEED_FILTERS.map((f) => `<button data-ff="${f.id}" class="${f.id === this.feedFilter ? 'on' : ''}">${f.label}</button>`).join('');
  }
  openMenu() {
    if (!this.w) return;
    menuDialog(this.w, (k: MenuItem) => {
      if (k === 'save') this.quickSave();
      else if (k === 'saves') this.openSaves();
      else if (k === 'settings') this.openSettings();
      else if (k === 'graphics') graphicsDialog(this);
      else if (k === 'photo') this.photo?.show();
      else if (k === 'help') helpDialog();
      else if (k === 'tour') this.startTour();
      else if (k === 'new') newWorldDialog((s, o) => this.start(s, o), true);
      else if (k === 'title') void this.toTitle();
    });
  }
  /** The speed the world had when the player went to the title screen, restored on Continue. */
  titleSpeed = 0;
  async toTitle() {
    this.titleSpeed = this.speed;
    this.setSpeed(0);
    this.tour?.end(true);
    if (this.photo?.open) this.photo.close();
    if (this.town?.isOpen) this.closeTown();
    if (this.w) await this.autosave(true);
    await this.showTitle();
  }
  /** The minimal interface (Z): the map with the top bar alone; the side panels and the history feed step aside. */
  toggleHud(on = !document.body.classList.contains('hud-min')) {
    document.body.classList.toggle('hud-min', on);
    window.dispatchEvent(new Event('resize'));
    this.renderViewBtns();
  }
  /** Z: the whole interface, then the map and its top bar alone, then nothing at all but the world; then back. */
  cycleHud() {
    const b = document.body.classList;
    if (b.contains('ui-none')) this.hideUi(false);
    else if (b.contains('hud-min')) this.hideUi(true);
    else this.toggleHud(true);
  }
  /** Hides the interface entirely (the world alone, its names and marks too), or brings it back as it was. */
  hideUi(on: boolean) {
    const b = document.body.classList;
    if (on === b.contains('ui-none')) return;
    b.toggle('ui-none', on);
    if (on) {
      b.add('hud-min');
      this.marksBeforeHidden = this.shotMarks ?? this.r.drawOverlay;
      if (this.r instanceof GlRenderer) this.r.drawOverlay = false; // (in the flat map the marks are the map)
      const tip = document.getElementById('ui-back')!;
      tip.classList.remove('on'); void tip.offsetWidth; tip.classList.add('on');
    } else {
      b.remove('hud-min');
      if (this.marksBeforeHidden !== null) { if (this.shotMarks !== null) this.shotMarks = this.marksBeforeHidden; else this.r.drawOverlay = this.marksBeforeHidden; }
      this.marksBeforeHidden = null;
    }
    window.dispatchEvent(new Event('resize'));
    this.renderViewBtns();
  }
  /** A picture of the map as it is now, names and markers included, without the interface (Shift+S). */
  quickPicture() {
    if (!this.w || this.town?.isOpen) return;
    savePicture(this.r, this.w, Math.round(this.r.viewW * Math.min(2, window.devicePixelRatio || 1)), true);
  }
  /** The view buttons' state (minimal interface, full screen). */
  renderViewBtns() {
    document.querySelector('[data-open="hud"]')?.classList.toggle('on', document.body.classList.contains('hud-min'));
    document.querySelector('[data-open="fullscreen"]')?.classList.toggle('on', !!document.fullscreenElement);
  }

  startTour() {
    this.tour?.end(true);
    const was = this.speed;
    this.setSpeed(0);
    this.tour = new Tour(TOUR, () => {
      this.tour = undefined;
      if (!this.settings.toured) this.applySettings({ ...this.settings, toured: true });
      this.setSpeed(was || this.settings.startSpeed);
    });
  }

  momentDecade = 0;
  /** While > 0 the simulation waits: a snapshot is being written in slices and must see one unchanging world. */
  hold = 0;

  /** Save JSON written in slices between frames, so the map keeps drawing. Identical to serializeWorld. */
  async snapshotJson(w: World): Promise<string> {
    this.hold++;
    try { return await serializeWorldAsync(w, () => new Promise((r) => setTimeout(r, 0))); } finally { this.hold--; }
  }
  /** Smoothed cost of drawing the map and UI each frame (ms), for the simulation budget. */
  renderMs = 8;
  /** Smoothed simulation time per frame (ms). */
  simMs = 0;

  /** Photo mode (O) and the picture's clock on the map. */
  photo?: PhotoMode;
  clock?: SkyClock;

  /** Makes the map's renderer for a world: the WebGL one where the browser can run it (and the settings allow), else the Canvas one. */
  private makeRenderer(w: World) {
    const canvas = $('#map') as HTMLCanvasElement;
    const mode = this.r?.mode ?? 'terrain';
    const layers = this.r ? { showCitizens: this.r.showCitizens, showLabels: this.r.showLabels, showRoutes: this.r.showRoutes, showWeather: this.r.showWeather } : null;
    this.r?.dispose();
    if (chooseEngine(loadGfx()) === 'webgl') {
      try { this.r = new GlRenderer(canvas, w); } catch (e) { console.warn('WebGL renderer unavailable, using the Canvas one', e); hideGlCanvas(); this.r = new Renderer(canvas, w); }
    } else { hideGlCanvas(); this.r = new Renderer(canvas, w); }
    this.r.mode = mode;
    if (layers) Object.assign(this.r, layers);
    this.r.instant = this.settings.reduceMotion;
    this.r.resize();
  }

  /** Remakes the renderer for the same world (a new engine or antialiasing), keeping the camera. */
  rebuildRenderer() {
    if (!this.w) return;
    const cam = { ...this.r.cam };
    this.makeRenderer(this.w);
    Object.assign(this.r.cam, cam);
    this.r.clampCam();
    this.renderModes();
  }

  setWorld(w: World, keepUndo = false) {
    this.w = w;
    this.momentDecade = Math.floor(w.year / MOMENT_EVERY_YEARS);
    if (!keepUndo) { this.undoStack = []; this.renderUndo(); }
    this.makeRenderer(w);
    this.r.fit();
    if (!this.town) this.town = new TownOverlay($('#mapwrap'), w, (id) => this.select({ kind: 'citizen', id }, true));
    else this.town.setWorld(w);
    if (!this.director) this.director = new Director($('#mapwrap'), this);
    if (!this.photo) { this.photo = new PhotoMode(this, $('#mapwrap')); this.clock = new SkyClock($('#mapwrap'), () => this.photo?.show()); }
    else if (this.photo.open) this.photo.close();
    else this.director.setWorld();
    if (!this.guide) this.guide = new Guide($('#mapwrap'), (m, how) => this.guideEnded(m, how));
    else this.guide.stop();
    if (!this.speech) { this.speech = new Speech($('#mapwrap')); this.speech.enabled = this.settings.minds; }
    this.speech.reset(w);
    this.citTab = 'life';
    this.mindFilter = noFilter();
    this.setFeedTab(w.ext.mind ? 'minds' : 'history');
    this.wakeMuse(true);
    this.aloud.stop();
    ($('#sp-live') as HTMLElement).hidden = !w.ext.mind?.life;
    this.mindSeen = -1;
    w.onEvent = (e) => this.onEvent(e);
    this.sel = { kind: 'world' };
    this.back = [];
    this.follow = false;
    this.followView = 'map'; this.watching = null;
    if (this.shotMarks !== null) { this.r.drawOverlay = this.shotMarks; this.shotMarks = null; }
    if (this.r instanceof GlRenderer) this.r.resetObserver();
    this.feedDirty = this.insDirty = true;
    this.renderModes();
    if (!this.running) { this.running = true; requestAnimationFrame((t) => this.frame(t)); }
    this.setSpeed(this.settings.startSpeed);
    this.mourned = w.ext.player?.ended?.id ?? -1;
    this.fallSeen = w.ext.player?.fell?.t ?? -1;
    this.setGameMode(w.ext.mode ?? 'god', true);
  }

  // ─── game modes ─────────────────────────────────────────────────────────
  renderGameModes() {
    $('#gamemodes').innerHTML = GAME_MODES.map((m) => `<button data-gm="${m.id}" class="${m.id === this.gameMode ? 'on' : ''}" title="${m.label}: ${m.desc} (${m.key})"><span>${m.icon}</span><em>${m.label}</em></button>`).join('');
  }

  /** Switch how the player takes part. The world is the same; only the means of acting change. */
  setGameMode(m: GameMode, fromLoad = false) {
    const prev = this.gameMode;
    this.gameMode = m;
    if (this.w) this.w.ext.mode = m;
    document.body.classList.remove('gm-god', 'gm-observer', 'gm-mortal', 'gm-ruler', 'gm-director');
    document.body.classList.add(`gm-${m}`);
    if (m !== 'god') this.setPower('inspect');
    if (m !== 'director') this.director?.stop();
    this.renderGameModes();
    this.renderViews();
    this.insDirty = true;
    this.hudHtml = '';
    this.renderHud();
    if (m === 'mortal') {
      const c = this.w && playerCitizen(this.w);
      if (c) { if (!fromLoad || prev !== m) this.findPlayer(); if (!fromLoad) this.setSpeed(1); }
      else if (this.w?.ext.player?.ended && this.mourned !== this.w.ext.player.ended.id) { /* the death dialog opens from the frame loop */ }
      else if (this.w) this.chooseLife();
    } else if (m === 'ruler') {
      const f = this.w && enterRule(this.w);
      if (f) { if (!fromLoad || prev !== m) this.focusRealm(); if (!fromLoad) this.setSpeed(1); }
      else if (this.w?.ext.player?.fell && this.fallSeen !== this.w.ext.player.fell.t) { /* the fall dialog opens from the frame loop */ }
      else if (this.w) this.chooseRealm();
    } else if (m === 'director') {
      if (this.w) this.director?.start();
      this.renderHud();
    } else if (!fromLoad && prev === 'mortal') {
      const c = this.w && playerCitizen(this.w);
      if (c) toast(`${esc(c.name)} lives on and keeps the work you chose; return to Mortal mode to continue.`, 'dim');
    }
  }

  chooseLife() {
    const sel = this.sel.kind === 'citizen' ? this.w.cById.get(this.sel.id) : undefined;
    chooseLifeDialog(this.w, sel, (c) => this.liveAs(c), () => { if (!playerCitizen(this.w)) this.setGameMode('observer'); });
  }

  liveAs(c: import('../sim/types').Citizen, how: 'chosen' | 'heir' = 'chosen') {
    if (this.hold) { toast('A moment is being kept… try again in an instant.', 'dim'); return; }
    const txt = possess(this.w, c, how);
    this.mourned = -1;
    toast(`🧑 ${esc(txt)}`);
    if (this.gameMode !== 'mortal') this.setGameMode('mortal');
    else { this.findPlayer(); this.setSpeed(1); }
    this.insDirty = true;
  }

  chooseRealm() {
    chooseRealmDialog(this.w, (f) => this.takeRealm(f), () => { if (!throneOf(this.w)) this.setGameMode('observer'); });
  }

  takeRealm(f: import('../sim/types').Faction) {
    if (this.hold) { toast('A moment is being kept… try again in an instant.', 'dim'); return; }
    const res = takeThrone(this.w, f);
    toast(`👑 ${esc(res.msg)}`, res.ok ? undefined : 'dim');
    if (!res.ok) return;
    this.mourned = this.w.ext.player?.ended?.id ?? -1;
    if (this.gameMode !== 'ruler') this.setGameMode('ruler');
    else { this.focusRealm(); this.setSpeed(1); }
    this.insDirty = true;
    this.hudHtml = '';
  }

  focusRealm() {
    const f = throneOf(this.w);
    const cap = f && this.w.sById.get(f.capital);
    if (!f) return;
    this.select({ kind: 'faction', id: f.id }, true);
    this.follow = false;
    if (cap) this.focusOn(cap.x, cap.y, 6);
  }

  realmAct(a: RulerAct) {
    if (this.hold) return { ok: false, msg: 'A moment is being kept… try again in an instant.' };
    const before = this.w.ext.player?.deeds.length ?? 0;
    const cap = throneOf(this.w) && this.w.sById.get(throneOf(this.w)!.capital);
    const res = rule(this.w, a);
    if (res.ok) this.markDeed(a.k === 'build' && !a.type ? 'unbuild' : a.k, before, { treasury: cap?.treasury, ...(a.k === 'build' && a.type ? { set: a.set, type: a.type } : {}) });
    this.insDirty = true;
    this.hudHtml = '';
    this.feedDirty = true;
    return res;
  }

  openRealm(tab: RealmTab) {
    if (!throneOf(this.w)) { this.chooseRealm(); return; }
    realmDialog(this.w, tab, (a) => this.realmAct(a), () => this.renderHud());
  }

  /** Walk the streets of a town: the one given, else the selected town, the selected person's, or the player's. */
  openTown(sid?: number) {
    if (!this.town) return;
    if (sid === undefined) {
      const sel = this.sel;
      if (sel.kind === 'settlement') sid = sel.id;
      else if (sel.kind === 'citizen') sid = this.w.cById.get(sel.id)?.home;
      else if (sel.kind === 'faction') sid = this.w.fById.get(sel.id)?.capital;
      if ((sid === undefined || sid < 0) && playerCitizen(this.w)) sid = playerCitizen(this.w)!.home;
      if ((sid === undefined || sid < 0) && throneOf(this.w)) sid = throneOf(this.w)!.capital;
    }
    if (sid === undefined || sid < 0 || !this.town.open(sid)) { toast('Select a town (or a person) first, then press V to walk its streets.', 'dim'); return; }
    document.body.classList.add('town-open');
  }
  directorAct(k: string) {
    const d = this.director;
    if (!d) return;
    const shots = d.shots;
    if (k === 'next') {
      d.next(performance.now(), true);
      if (d.shots > shots && d.shot) this.guide?.mark({ k, t: this.w.tick, txt: `Cut to “${d.shot.scene.title}” (shot ${d.shots})` });
    } else if (k === 'hold') {
      d.hold();
      if (d.held && d.shot) this.guide?.mark({ k, t: this.w.tick, txt: `Held on “${d.shot.scene.title}”` });
    } else if (k === 'town') { d.townCuts = !d.townCuts; if (!d.townCuts && this.town?.isOpen) this.closeTown(); }
    else if (k === 'reel') storyDialog(this.w, d, (txt) => { this.guide?.mark({ k: 'export', t: this.w.tick, txt }); this.renderHud(); });
    this.renderHud();
  }

  /** A mode's first steps were all done, or hidden: they are not offered again in this browser. */
  guideEnded(m: GuideMode, how: 'done' | 'hidden') {
    if (!this.settings.guided.includes(m)) this.applySettings({ ...this.settings, guided: [...this.settings.guided, m] });
    if (how === 'hidden') toast('First steps hidden. Settings can show them again.', 'dim');
    else this.sound.sfx('click');
  }

  /** Show, refresh or put away the first-steps card for the mode the player is in. */
  renderGuide() {
    const g = this.guide;
    if (!g || !this.w) return;
    const m = (GUIDE_MODES as string[]).includes(this.gameMode) ? this.gameMode as GuideMode : undefined;
    const ready = !!m && guideReady(this.w, m, !!this.director?.on);
    if (g.mode && (g.mode !== m || !ready) && !g.finished) g.stop();
    else if (g.mode && g.finished && g.mode !== m) g.stop();
    if (!g.mode && m && ready && !this.settings.guided.includes(m)) g.start(m);
    if (g.mode) g.update({ w: this.w, marks: g.marks, shots: this.director?.shots ?? 0, reel: this.director?.reel.length ?? 0 }, document.getElementById('lifehud'));
  }

  /** Keep what an action the world accepted recorded, for the first steps. */
  private markDeed(k: string, before: number, extra: Partial<import('./firststeps').Mark> = {}) {
    const P = this.w.ext.player;
    if (!P || !this.guide?.active || P.deeds.length <= before) return;
    const i = P.deeds.length - 1;
    this.guide.mark({ k, t: P.deeds[i].t, deed: i, txt: P.deeds[i].txt, ...extra });
  }
  closeTown() { this.town?.close(); document.body.classList.remove('town-open'); }

  findPlayer() {
    const c = playerCitizen(this.w);
    if (!c) return;
    this.select({ kind: 'citizen', id: c.id }, true);
    this.follow = true;
    this.focusOn(c.x, c.y, 14);
  }

  lifeAct(a: Act) {
    if (this.hold) return { ok: false, msg: 'A moment is being kept… try again in an instant.' };
    const before = this.w.ext.player?.deeds.length ?? 0;
    const res = act(this.w, a);
    if (res.ok) this.markDeed(a.k, before);
    this.insDirty = true;
    this.hudHtml = '';
    this.feedDirty = true;
    return res;
  }

  openLife(tab: LifeTab) {
    if (!playerCitizen(this.w)) { this.chooseLife(); return; }
    lifeDialog(this.w, tab, (a) => this.lifeAct(a), () => this.renderHud());
  }

  renderHud() {
    const box = document.getElementById('lifehud');
    if (!box) return;
    const html = !this.w ? '' : this.gameMode === 'mortal' ? lifeHud(this.w, this.w.ext.player) : this.gameMode === 'ruler' ? realmHud(this.w) : this.gameMode === 'director' && this.director ? directorHud(this.director) : '';
    if (html !== this.hudHtml && !this.hudPress) { box.innerHTML = html; this.hudHtml = html; }
    box.classList.toggle('on', !!html);
    box.classList.toggle('realm', this.gameMode === 'ruler');
    box.classList.toggle('dir', this.gameMode === 'director');
    this.renderGuide();
    this.r && (this.r.playerCitizen = this.gameMode === 'mortal' || this.gameMode === 'ruler' ? playerCitizen(this.w)?.id ?? null : null);
  }

  // ─── static UI ──────────────────────────────────────────────────────────
  buildStatic() {
    const powers = $('#powers');
    let html = `<button class="pw undo" id="undo" disabled title="Undo the last divine act (Ctrl+Z)"><span>↶</span><em>Undo</em><small id="undo-n"></small></button>`;
    for (const group of POWER_GROUPS) {
      html += `<div class="pgl">${group}</div>`;
      for (const p of POWERS.filter((o) => o.group === group)) {
        html += `<button class="pw" data-power="${p.id}" title="${esc(p.name)}: ${esc(p.desc)}${BRUSH_POWERS.has(p.id) ? ' (drag to paint)' : ''}"><span>${p.icon}</span><em>${p.name}</em></button>`;
      }
    }
    powers.innerHTML = html;
    powers.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('#undo')) { this.undo(); return; }
      const b = (e.target as HTMLElement).closest('[data-power]') as HTMLElement | null;
      if (b) this.setPower(b.dataset.power as PowerId);
    });
    $('#layers').innerHTML = `<label><input type="checkbox" id="ly-cit" checked> Citizens</label><label><input type="checkbox" id="ly-lab" checked> Labels</label><label><input type="checkbox" id="ly-rt" checked> Trade routes</label><label><input type="checkbox" id="ly-wx" checked> Weather</label><label><input type="checkbox" id="ly-pause"${this.settings.pauseOnWar ? ' checked' : ''}> Pause on wars</label>`;
    $('#ly-pause').addEventListener('change', (e) => this.applySettings({ ...this.settings, pauseOnWar: (e.target as HTMLInputElement).checked }));
    this.renderFeedFilters();
    document.querySelector('.feedhead h4')!.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('[data-feed]') as HTMLElement | null; if (b) this.setFeedTab(b.dataset.feed as 'history' | 'minds'); });
    $('#feedfilters').addEventListener('change', (e) => { const s = (e.target as HTMLElement).closest('select[data-mf]') as HTMLSelectElement | null; if (s) { this.mindFilter = { ...this.mindFilter, [s.dataset.mf!]: s.value }; $('#feedlist').scrollTop = 0; this.feedDirty = true; } });
    $('#feedfilters').addEventListener('input', (e) => { const s = (e.target as HTMLElement).closest('input[data-mf]') as HTMLInputElement | null; if (s) { this.mindFilter = { ...this.mindFilter, q: s.value }; $('#feedlist').scrollTop = 0; this.feedDirty = true; } });
    $('#feedfilters').addEventListener('click', (e) => {
      const k = (e.target as HTMLElement).closest('[data-mk]') as HTMLElement | null;
      if (k) { this.mindFilter.kind = k.dataset.mk as MindFilter['kind']; this.renderFeedFilters(); $('#feedlist').scrollTop = 0; this.feedDirty = true; return; }
      const b = (e.target as HTMLElement).closest('[data-ff]') as HTMLElement | null;
      if (!b) return;
      this.feedFilter = b.dataset.ff!;
      document.querySelectorAll('#feedfilters button').forEach((x) => x.classList.toggle('on', x === b));
      this.feedDirty = true;
    });
    $('#feed-minor').addEventListener('change', () => (this.feedDirty = true));
    this.setPower('inspect');
  }

  renderModes() {
    $('#modes').innerHTML = MODES.map((m) => `<button data-mode="${m.id}" class="${this.r.mode === m.id ? 'on' : ''}" title="${m.label}"><span>${m.icon}</span><em>${m.label}</em></button>`).join('');
    const m = MODES.find((x) => x.id === this.r.mode)!;
    $('#modelegend').innerHTML = `<b>${m.icon} ${m.label}</b> ${m.legend}`;
  }

  setMode(m: MapMode) { this.r.mode = m; this.renderModes(); }

  // ─── divine painting & undo ─────────────────────────────────────────────
  painting: { x: number; y: number; t: number; n: number } | null = null;
  lastPaint: string | null = null;
  undoStack: { label: string; json: string; year: number }[] = [];

  paintAt(x: number, y: number) {
    if (this.hold) return; // a snapshot is being written: the world must not change under it
    const res = applyPower(this.w, this.power, x, y);
    if (res && this.painting) { this.painting.n++; this.lastPaint = res; }
    this.insDirty = true;
  }

  /** Keep the world as it was before a divine act (a whole save: everything comes back). */
  snapshotForUndo(label: string) {
    this.undoStack.push({ label, json: serializeWorld(this.w), year: this.w.year });
    if (this.undoStack.length > UNDO_DEPTH) this.undoStack.shift();
    this.renderUndo();
  }

  undo() {
    const snap = this.undoStack.pop();
    if (!snap) { toast('Nothing to undo.', 'dim'); return; }
    const cam = { ...this.r.cam };
    const sel = this.sel;
    const speed = this.speed;
    this.setWorld(deserializeWorld(snap.json), true);
    this.r.cam = cam;
    this.r.clampCam();
    const exists = sel.kind === 'world' || (sel.kind === 'citizen' && this.w.cById.has(sel.id)) || (sel.kind === 'settlement' && this.w.sById.has(sel.id)) || (sel.kind === 'faction' && this.w.fById.has(sel.id));
    if (exists) this.select(sel);
    this.setSpeed(speed);
    toast(`↶ Undid: ${esc(snap.label)}`);
    this.renderUndo();
  }

  renderUndo() {
    const b = document.getElementById('undo') as HTMLButtonElement | null;
    if (!b) return;
    const top = this.undoStack[this.undoStack.length - 1];
    b.disabled = !top;
    b.title = top ? `Undo: ${top.label} (Ctrl+Z) · ${this.undoStack.length} step${this.undoStack.length > 1 ? 's' : ''} kept` : 'Nothing to undo';
    $('#undo-n').textContent = this.undoStack.length ? String(this.undoStack.length) : '';
  }

  setPower(p: PowerId) {
    this.power = p;
    document.querySelectorAll('[data-power]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.power === p));
    $('#mapwrap').classList.toggle('casting', p !== 'inspect');
    if (this.r) this.r.brush = null;
  }

  /** In the town: whoever has gone to someone, to visit or to talk, stands with them. */
  private livedTown(hour: number | undefined) {
    const V = this.town!, M = this.w.ext.mind;
    V.lived = hour;
    V.view.beside.clear(); V.view.sign.clear(); V.view.outdoors.clear();
    if (hour === undefined || !V.isOpen || !M) return;
    for (const m of M.minds) {
      const s = m.awake && m.life?.day.slots.length ? slotAt(m.life.day.slots, hour) : undefined;
      if (s?.k === 'visit' && s.who !== undefined) V.view.beside.set(m.id, s.who);
      // what can be seen of their free hours: one out looking at the sky, one at what draws them, one teaching a child
      if (s?.k === 'gaze' || s?.k === 'pursue' || s?.k === 'teach') { V.view.sign.set(m.id, SIGN[s.k]); if (s.k === 'gaze') V.view.outdoors.add(m.id); else if (s.who !== undefined) V.view.beside.set(m.id, s.who); }
    }
    // those talking stand together: a group around the one first spoken to
    for (const v of M.convs.slice(-20)) if (v.live) { V.view.beside.delete(v.b); for (const x of talkers(v)) if (x > 0 && x !== v.b) { V.view.beside.set(x, v.b); V.view.sign.set(x, '💬'); } V.view.sign.set(v.b, '💬'); }
  }

  setSpeed(s: number) {
    if (s === LIVE && !this.w?.ext.mind?.life) s = 1;
    if (s !== this.speed && s !== 0 && (s === LIVE) !== (this.speed === LIVE) && !(this.speed === 0 && this.prevSpeed === s)) this.acc = 0; // days begin at dawn
    if (s > 0) this.prevSpeed = s;
    this.speed = s;
    document.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('on', +(b as HTMLElement).dataset.speed! === s));
  }

  // ─── input ──────────────────────────────────────────────────────────────
  bindInput() {
    const canvas = $('#map') as HTMLCanvasElement;
    window.addEventListener('resize', () => this.r?.resize());
    document.addEventListener('fullscreenchange', () => this.renderViewBtns());
    document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => { this.setSpeed(+(b as HTMLElement).dataset.speed!); this.sound.sfx('click'); }));
    $('#modes').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-mode]') as HTMLElement | null;
      if (b) this.setMode(b.dataset.mode as MapMode);
    });
    $('#layers').addEventListener('change', () => {
      this.r.showCitizens = ($('#ly-cit') as HTMLInputElement).checked;
      this.r.showLabels = ($('#ly-lab') as HTMLInputElement).checked;
      this.r.showRoutes = ($('#ly-rt') as HTMLInputElement).checked;
      this.r.showWeather = ($('#ly-wx') as HTMLInputElement).checked;
    });
    $('#gamemodes').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-gm]') as HTMLElement | null;
      if (b && this.w) { this.setGameMode(b.dataset.gm as GameMode); this.sound.sfx('click'); }
    });
    $('#lifehud').addEventListener('pointerdown', () => (this.hudPress = true));
    for (const k of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(k, () => { if (this.hudPress) setTimeout(() => (this.hudPress = false), 0); }); // once the click itself has been heard
    $('#lifehud').addEventListener('click', (e) => {
      const r = (e.target as HTMLElement).closest('[data-realm]') as HTMLElement | null;
      if (r) { this.openRealm(r.dataset.realm as RealmTab); return; }
      const dv = (e.target as HTMLElement).closest('[data-dir]') as HTMLElement | null;
      if (dv) { this.directorAct(dv.dataset.dir!); return; }
      const b = (e.target as HTMLElement).closest('[data-life]') as HTMLElement | null;
      if (b) this.openLife(b.dataset.life as LifeTab);
    });
    $('#lifehud').addEventListener('dblclick', (e) => { if ((e.target as HTMLElement).closest('.portrait')) this.findPlayer(); });
    document.querySelector('.topnav')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-open]') as HTMLElement | null;
      if (b) this.open(b.dataset.open!);
    });
    // how the world is watched (Phase 9), and what the observation panel offers
    $('#views').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-view]') as HTMLElement | null;
      if (b) { this.setView(b.dataset.view as View); this.sound.sfx('click'); }
    });
    $('#obs').addEventListener('click', (e) => {
      const el = e.target as HTMLElement, cit = el.closest('[data-cit]') as HTMLElement | null, talk = el.closest('[data-listen]') as HTMLElement | null, conv = el.closest('[data-conv]') as HTMLElement | null;
      if (talk) { this.listenTo(talk.dataset.listen!); return; }
      if (conv && this.r instanceof GlRenderer && this.r.talksNow().some((t) => t.key === `c${conv.dataset.conv}`)) { this.listenTo(`c${conv.dataset.conv}`); return; }
      if (cit) {
        const id = +cit.dataset.cit!;
        this.select({ kind: 'citizen', id }, true);
        if (this.view === 'life') this.followLife(id); // in a life, someone of it is followed in turn
      }
    });
    // entity links anywhere
    document.addEventListener('click', (e) => {
      const ar = (e.target as HTMLElement).closest('[data-archive]') as HTMLElement | null;
      if (ar && this.w) { archiveDialog({ w: this.w, ask: (id) => this.openTalk(id), voices: this.aloud }, ar.dataset.archive as ArchiveTab); return; }
      const mt = (e.target as HTMLElement).closest('[data-conv],[data-idea],[data-mcit],[data-mfeed],[data-mtab]') as HTMLElement | null;
      if (mt && this.w && !(e.target as HTMLElement).closest('[data-cit]')) {
        const d = mt.dataset;
        if (d.conv) convDialog(this.w, +d.conv);
        else if (d.idea) historyDialog(this.w, 'ideas', d.idea);
        else if (d.mtab) { this.citTab = d.mtab as 'life' | 'mind'; this.renderInspector(true); }
        else if (d.mcit) { this.citTab = 'mind'; this.select({ kind: 'citizen', id: +d.mcit }, true); }
        else if (d.mfeed) { this.mindFilter = { ...noFilter(), who: d.mfeed }; this.setFeedTab('minds'); $('#feedlist').scrollTop = 0; }
        return;
      }
      const a = (e.target as HTMLElement).closest('[data-cit],[data-set],[data-fac],[data-ev],[data-dyn]') as HTMLElement | null;
      if (!a || !this.w) return;
      if (a.dataset.dyn) { dynastyDialog(this.w, +a.dataset.dyn); return; }
      if (a.closest('.modal') && !a.closest('.modal.keep')) closeModal();
      if (a.dataset.cit) this.select({ kind: 'citizen', id: +a.dataset.cit }, true);
      else if (a.dataset.set) this.select({ kind: 'settlement', id: +a.dataset.set }, true);
      else if (a.dataset.fac) this.select({ kind: 'faction', id: +a.dataset.fac }, true);
      else if (a.dataset.ev) this.gotoEvent(+a.dataset.ev);
    });
    $('#ins-world').addEventListener('click', () => this.select({ kind: 'world' }));
    $('#ins-back').addEventListener('click', () => {
      const prev = this.back.pop();
      if (prev) { this.sel = prev; this.applySelection(); }
    });
    const ins = $('#inspector');
    ins.addEventListener('mouseenter', () => { this.insHover = true; this.insMoved = performance.now(); });
    ins.addEventListener('mousemove', () => { this.insMoved = performance.now(); });
    ins.addEventListener('mouseleave', () => { this.insHover = false; this.insPress = false; });
    ins.addEventListener('mousedown', () => (this.insPress = true));
    ins.addEventListener('mouseup', () => (this.insPress = false));
    ins.addEventListener('click', (e) => {
      const wb = (e.target as HTMLElement).closest('[data-wact]') as HTMLElement | null;
      if (wb?.dataset.wact === 'copycode') {
        const code = encodeWorldCode(this.w.settings);
        navigator.clipboard?.writeText(code).then(() => toast('World code copied'), () => toast('Select the code to copy it', 'dim'));
        return;
      }
      if (wb?.dataset.wact === 'moments') { this.open('moments'); return; }
      const tb = (e.target as HTMLElement).closest('[data-sact]') as HTMLElement | null;
      if (tb && this.sel.kind === 'settlement') { if (tb.dataset.sact === 'town') this.openTown(this.sel.id); else if (tb.dataset.sact === 'awaken') this.awaken(this.sel.id); return; }
      const fb = (e.target as HTMLElement).closest('[data-fact]') as HTMLElement | null;
      if (fb && this.sel.kind === 'faction') {
        const f = this.w.fById.get(this.sel.id);
        if (f && fb.dataset.fact === 'throne') this.takeRealm(f);
        else if (fb.dataset.fact === 'council') this.openRealm('treasury');
        return;
      }
      const b = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!b || this.sel.kind !== 'citizen') return;
      const id = this.sel.id;
      if (b.dataset.act === 'mark') {
        const bm = this.w.ext.bookmarks;
        const i = bm.indexOf(id);
        if (i >= 0) bm.splice(i, 1); else bm.push(id);
        this.insDirty = true;
        return;
      }
      if (b.dataset.act === 'tree') { familyTreeDialog(this.w, id); return; }
      if (b.dataset.act === 'talk') { this.openTalk(id); return; }
      const c = this.w.cById.get(id);
      if (!c) return;
      if (b.dataset.act === 'live') { this.liveAs(c); return; }
      if (b.dataset.act === 'release') { release(this.w); toast(`${esc(c.name)} lives on without you.`, 'dim'); this.setGameMode('observer'); return; }
      if ((b.dataset.act === 'bless' || b.dataset.act === 'curse' || b.dataset.act === 'smite') && this.gameMode !== 'god') return;
      if (b.dataset.act === 'bless' || b.dataset.act === 'curse' || b.dataset.act === 'smite') this.snapshotForUndo(`${b.dataset.act} ${c.name}`);
      if (b.dataset.act === 'follow') { this.follow = !this.follow; toast(this.follow ? `Following ${esc(c.name)}` : 'Stopped following'); }
      if (b.dataset.act === 'bless') {
        c.health = 1; c.hunger = 0; c.disease = 0; c.wealth += 50; c.renown += 10;
        this.w.remember(c, { k: 'blessed', v: 0.9, w: 1.2, txt: 'Touched by the divine' });
        this.w.log('divine', 2, `${c.name} ${c.surname} was blessed by the heavens.`, { cit: c.id });
        this.insDirty = true;
      }
      if (b.dataset.act === 'curse') {
        c.health = Math.min(c.health, 0.45); c.wealth *= 0.4; c.renown = Math.max(0, c.renown - 10);
        if (c.spouse >= 0) { const sp = this.w.cById.get(c.spouse); if (sp) { sp.rel.set(c.id, (sp.rel.get(c.id) ?? 0) - 30); } }
        this.w.remember(c, { k: 'cursed', v: -0.9, w: 1.2, txt: 'Cursed by the heavens' });
        this.w.hist(c, 'Was cursed by the heavens', 'deed');
        this.w.log('divine', 2, `${c.name} ${c.surname} was cursed by the heavens: fortune and health fled.`, { cit: c.id });
        this.insDirty = true;
      }
      if (b.dataset.act === 'smite') {
        this.w.addFx('meteor', c.x, c.y, 1);
        this.w.kill(c, 'struck by lightning from a clear sky');
        this.insDirty = true;
      }
    });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      this.r.stopCamera();
      this.drag = { x: e.clientX, y: e.clientY, cx: this.r.cam.x, cy: this.r.cam.y, moved: false, button: e.button, h: this.r instanceof GlRenderer ? this.r.heading : 0 };
      // brush powers paint while the button is held: one undo step per stroke
      if (e.button === 0 && BRUSH_POWERS.has(this.power)) {
        const rect = canvas.getBoundingClientRect();
        const wp = this.r.toWorld(e.clientX - rect.left, e.clientY - rect.top);
        this.snapshotForUndo(POWERS.find((p) => p.id === this.power)!.name);
        this.painting = { x: wp.x, y: wp.y, t: performance.now(), n: 0 };
        this.paintAt(wp.x, wp.y);
      }
    });
    window.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouse = { x: e.clientX - rect.left, y: e.clientY - rect.top, in: e.target === canvas };
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) this.drag.moved = true;
        const pan = (this.drag.button !== 0 || this.power === 'inspect') && !this.painting;
        if (this.painting) {
          const wp = this.r.toWorld(this.mouse.x, this.mouse.y);
          const P = POWERS.find((p) => p.id === this.power)!;
          const now = performance.now();
          if (Math.hypot(wp.x - this.painting.x, wp.y - this.painting.y) >= Math.max(1, P.radius * 0.7) || now - this.painting.t > 220) {
            this.painting.x = wp.x; this.painting.y = wp.y; this.painting.t = now;
            this.paintAt(wp.x, wp.y);
          }
        }
        const turn = this.r instanceof GlRenderer && this.drag.button === 0 && e.altKey && !this.painting;
        if (this.drag.moved && turn && this.r instanceof GlRenderer) {
          // Alt with the left button: turn the view about the middle of it
          this.r.heading = this.drag.h + dx * 0.006; this.r.headingTo = null;
          this.drag.x = e.clientX; this.drag.h = this.r.heading; this.drag.cx = this.r.cam.x; this.drag.cy = this.r.cam.y; this.drag.y = e.clientY;
          this.watching = null;
        } else if (this.drag.moved && pan) {
          const m = this.r instanceof GlRenderer ? this.r.dragMove(dx, dy) : { x: -dx / this.r.cam.zoom, y: -dy / this.r.cam.zoom };
          this.r.cam.x = this.drag.cx + m.x;
          this.r.cam.y = this.drag.cy + m.y;
          this.r.clampCam();
          this.follow = false; this.watching = null;
        }
      }
      this.updateTip();
    });
    window.addEventListener('mouseup', (e) => {
      const d = this.drag;
      this.drag = null;
      if (this.painting) {
        const n = this.painting.n;
        this.painting = null;
        if (n > 0) toast(`${POWERS.find((p) => p.id === this.power)!.icon} ${esc(this.lastPaint ?? '')}${n > 1 ? ` ×${n}` : ''}`);
        else this.undoStack.pop(), this.renderUndo();
        return;
      }
      if (!d || d.moved || e.target !== canvas) return;
      if (d.button === 0) this.mapClick(this.mouse.x, this.mouse.y);
      else if (d.button === 2 && this.power !== 'inspect') this.setPower('inspect');
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.watching || (this.follow && this.followView !== 'map')) return; // in a shot the wheel does not move the camera out of it
      this.r.smoothZoomAt(this.mouse.x, this.mouse.y, Math.exp(-Math.max(-300, Math.min(300, e.deltaY)) * 0.0018));
    }, { passive: false });
    canvas.addEventListener('mouseleave', () => { $('#maptip').style.display = 'none'; if (this.r) this.r.brush = null; });
    const mm = $('#minimap') as HTMLCanvasElement;
    const mmJump = (e: MouseEvent) => {
      const rect = mm.getBoundingClientRect();
      const T = this.w.T;
      const sc = Math.min(mm.width / T.W, mm.height / T.H);
      this.r.cam.x = ((e.clientX - rect.left) * (mm.width / rect.width)) / sc;
      this.r.cam.y = ((e.clientY - rect.top) * (mm.height / rect.height)) / sc;
      this.r.clampCam();
      this.follow = false;
    };
    let mmDown = false;
    mm.addEventListener('mousedown', (e) => { mmDown = true; mmJump(e); });
    window.addEventListener('mouseup', () => (mmDown = false));
    mm.addEventListener('mousemove', (e) => { if (mmDown) mmJump(e); });

    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).closest('input,select,textarea')) return;
      if (!this.w) return;
      if (!document.getElementById('title-screen')!.classList.contains('gone')) return; // the title screen covers the world
      if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); this.quickSave(); return; }
      if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); if (!modalOpen() && this.gameMode === 'god') this.undo(); return; }
      if (e.shiftKey && !e.ctrlKey && !e.altKey && !modalOpen()) {
        if (e.key.toLowerCase() === 'f') { e.preventDefault(); toggleFullscreen(); return; }
        if (e.key.toLowerCase() === 's') { e.preventDefault(); this.quickPicture(); return; }
        const gm = GAME_MODES.find((m) => m.key === `Shift+${e.key.toUpperCase()}`);
        if (gm) { e.preventDefault(); this.setGameMode(gm.id); return; }
      }
      if (modalOpen()) { if (e.key === 'Escape') closeModal(); return; }
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (k === ' ') { e.preventDefault(); this.setSpeed(this.speed ? 0 : this.prevSpeed); }
      else if (k >= '1' && k <= '6') this.setSpeed(+k);
      else if (k === '0') this.setSpeed(0);
      else if (k === 'escape' && this.photo?.open) this.photo.close();
      else if (k === 'o' && !this.town?.isOpen && this.gameMode !== 'ruler') this.photo?.toggle();
      else if (k === 'z' && !this.photo?.open) this.cycleHud();
      else if (k === 'escape' && document.body.classList.contains('ui-none')) this.hideUi(false);
      else if (k === '`' || e.code === 'Backquote') this.setView(VIEWS[(VIEWS.findIndex((v) => v.id === this.view) + 1) % VIEWS.length].id);
      else if ((k === ',' || k === '.') && this.view === 'life') this.nextLife(k === '.' ? 1 : -1);
      else if (k === 'escape' && this.town?.isOpen) this.closeTown();
      else if (k === 'v') { if (this.town?.isOpen) this.closeTown(); else this.openTown(); }
      else if (k === 'escape') {
        if (this.power !== 'inspect') this.setPower('inspect');
        else if (this.watching) { this.watching = null; return; }
        else if (this.sel.kind !== 'world' || this.follow) this.select({ kind: 'world' });
        else this.openMenu(); // nothing left to cancel: the menu
        this.follow = false;
      }
      else if (k === 'f' && this.sel.kind === 'citizen') this.cycleFollow();
      else if (k === 'x' && this.gameMode !== 'ruler') this.watchNextTalk();
      else if (this.gameMode === 'mortal' && (k === 'j' || k === 'b' || k === 'n' || k === 'u' || k === 'l')) this.openLife(({ j: 'work', b: 'market', n: 'people', u: 'journey', l: 'story' } as const)[k]);
      else if (this.gameMode === 'mortal' && k === 'enter') this.findPlayer();
      else if (this.gameMode === 'ruler' && REALM_KEYS[k]) this.openRealm(REALM_KEYS[k]);
      else if (this.gameMode === 'ruler' && k === 'enter') this.focusRealm();
      else if (this.gameMode === 'director' && (k === 'n' || k === 'k' || k === 'e')) this.directorAct(({ n: 'next', k: 'hold', e: 'reel' } as const)[k]);
      else if (k === 'm') { const i = MODES.findIndex((m) => m.id === this.r.mode); this.setMode(MODES[(i + 1) % MODES.length].id); }
      else if (k === 'c') this.open('chronicle');
      else if (k === 'g') this.open('charts');
      else if (k === 't' && this.nearby !== undefined) this.meet(this.nearby);
      else if (k === 't') this.open('tech');
      else if (k === 'r') this.open('diplo');
      else if (k === 'p') this.open('people');
      else if (k === 'y') this.open('moments');
      else if (k === 'h' || k === '?') this.open('help');
      else if (k === '+' || k === '=') this.r.smoothZoomAt(this.r.viewW / 2, this.r.viewH / 2, 1.35);
      else if (k === '-') this.r.smoothZoomAt(this.r.viewW / 2, this.r.viewH / 2, 0.74);
      else if (k === 'home') { this.r.fit(); this.watching = null; if (this.r instanceof GlRenderer) this.r.headingTo = 0; }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('beforeunload', () => { if (this.w) this.autosave(true); });
  }

  mapClick(sx: number, sy: number) {
    const wp = this.r.toWorld(sx, sy);
    if (this.gameMode !== 'god' && this.power !== 'inspect') this.setPower('inspect');
    if (this.power !== 'inspect' && this.hold) { toast('A moment is being kept… try again in an instant.', 'dim'); return; }
    if (this.power !== 'inspect') {
      this.snapshotForUndo(POWERS.find((p) => p.id === this.power)!.name);
      const res = applyPower(this.w, this.power, wp.x, wp.y);
      if (res) toast(`${POWERS.find((p) => p.id === this.power)!.icon} ${esc(res)}`);
      else { toast('Nothing happens there.', 'dim'); this.undoStack.pop(); this.renderUndo(); }
      this.insDirty = true;
      return;
    }
    const hit = this.r.pick(sx, sy);
    if (hit.citizen) this.select({ kind: 'citizen', id: hit.citizen.id }, true);
    else if (hit.settlement) this.select({ kind: 'settlement', id: hit.settlement.id }, true);
    else this.select({ kind: 'world' }, true);
  }

  updateTip() {
    const tip = $('#maptip');
    if (!this.w || !this.mouse.in) { tip.style.display = 'none'; return; }
    const wp = this.r.toWorld(this.mouse.x, this.mouse.y);
    const P = POWERS.find((p) => p.id === this.power)!;
    this.r.brush = this.power !== 'inspect' ? { x: wp.x, y: wp.y, r: P.radius, icon: P.icon } : null;
    const T = this.w.T;
    const tx = Math.floor(wp.x), ty = Math.floor(wp.y);
    if (!T.inb(tx, ty) || this.drag?.moved) { tip.style.display = 'none'; return; }
    const i = T.idx(tx, ty);
    const hit = this.r.cam.zoom >= 7 ? this.r.pick(this.mouse.x, this.mouse.y) : {};
    let html = '';
    if (hit.citizen) {
      const c = hit.citizen;
      html = `<b>${esc(c.name)} ${esc(c.surname)}</b><br><span style="color:${PROF_COLOR[c.prof]}">●</span> ${PROF_LABEL[c.prof]}, ${Math.floor(this.w.ageOf(c))}${c.title ? `<br><i>${esc(c.title)}</i>` : ''}`;
    } else {
      const o = T.owner[i];
      const s = o >= 0 ? this.w.sById.get(o) : undefined;
      const f = s ? this.w.fById.get(s.faction) : undefined;
      html = `<b>${BIOME_NAMES[T.biome[i]]}</b>${T.river[i] ? ' · river' : ''}${T.ruin[i] ? ' · ruins' : ''}`;
      if (T.land(i)) html += `<br><span class="muted">soil ${Math.round(T.fert[i] * 100)}% · timber ${Math.round(T.wood[i] * 100)}%${T.ore[i] > 0.1 ? ' · ore' : ''}</span>`;
      if (s && f) html += `<br><span style="color:${factionColor(f.hue, 70)}">■</span> ${esc(s.name)} <span class="muted">(${esc(f.name)})</span>`;
    }
    if (this.power !== 'inspect') html = `<b>${P.icon} ${P.name}</b><br><span class="muted">${P.desc}</span><br>` + html;
    tip.innerHTML = html;
    tip.style.display = 'block';
    tip.style.left = `${this.mouse.x + 16}px`;
    tip.style.top = `${this.mouse.y + 14}px`;
  }

  // ─── selection & inspector ───────────────────────────────────────────────
  select(s: Sel, pushHistory = false) {
    if (pushHistory && JSON.stringify(s) !== JSON.stringify(this.sel)) {
      this.back.push(this.sel);
      if (this.back.length > 30) this.back.shift();
    }
    this.sel = s;
    if (s.kind !== 'citizen') this.follow = false;
    this.applySelection();
  }

  applySelection() {
    const s = this.sel;
    this.r.selectedSettlement = s.kind === 'settlement' ? s.id : null;
    this.r.selectedCitizen = s.kind === 'citizen' ? s.id : null;
    this.r.selectedFaction = s.kind === 'faction' ? s.id : null;
    ($('#ins-back') as HTMLButtonElement).disabled = !this.back.length;
    this.insDirty = true;
    this.renderInspector(true);
  }

  focusOn(x: number, y: number, zoom?: number, instant = false) {
    const z = zoom ? Math.max(this.r.cam.zoom, zoom) : undefined;
    if (instant) { this.r.stopCamera(); this.r.cam.x = x; this.r.cam.y = y; if (z) this.r.cam.zoom = z; this.r.clampCam(); return; }
    this.r.flyTo(x, y, z);
  }

  renderInspector(scrollTop = false) {
    const body = $('#ins-body');
    if (scrollTop) { body.classList.remove('enter'); void body.offsetWidth; body.classList.add('enter'); } // animate only on a new selection
    const w = this.w;
    let html = '';
    let crumb = '';
    const s = this.sel;
    if (s.kind === 'settlement') {
      const st = w.sById.get(s.id);
      if (st) { html = settlementPanel(w, st).replace('<section class="sec">', () => `${mindTown(w, st)}<section class="sec">`); crumb = 'Settlement'; }
      else { html = `<p class="muted">This settlement no longer exists.</p>`; }
    } else if (s.kind === 'citizen') {
      const c = w.cById.get(s.id);
      const tabs = mindTabs(w, s.id, this.citTab);
      if (tabs && this.citTab === 'mind') { html = tabs + mindPanel(w, s.id, this.hour); crumb = 'Mind'; }
      else if (c) { html = tabs + thoughtLine(w, c) + citizenPanel(w, c); crumb = 'Citizen'; }
      else {
        const a = w.archive.get(s.id);
        html = a ? tabs + deadPanel(w, a) : '<p class="muted">Forgotten by history.</p>';
        crumb = 'In memoriam';
        this.follow = false;
      }
    } else if (s.kind === 'faction') {
      const f = w.fById.get(s.id);
      html = f ? factionPanel(w, f) : '';
      crumb = 'People';
    } else {
      html = worldPanel(w);
      crumb = 'Overview';
    }
    $('#ins-crumb').textContent = crumb;
    const st = body.scrollTop;
    body.innerHTML = html;
    body.scrollTop = scrollTop ? 0 : st;
    this.insDirty = false;
    this.lastIns = performance.now();
  }

  // ─── events & feed ──────────────────────────────────────────────────────
  onEvent(e: WorldEvent) {
    this.feedDirty = true;
    this.sound.onEvent(e, this.follows());
    if (e.imp >= 5 && this.gameMode !== 'director' && this.settings.eventToasts) { // the director captions what matters itself
      const starts = e.txt.codePointAt(0)! > 0x2000;
      toast(`${starts ? '' : CAT_ICON[e.cat] + ' '}${esc(e.txt)}`, e.cat === 'war' ? 'war' : 'major');
    }
    if (e.cat === 'war' && e.imp >= 5 && ($('#ly-pause') as HTMLInputElement)?.checked && e.txt.includes('declared war')) this.setSpeed(0);
  }

  /** Following someone in a world of lives: the moments that matter in their life are shown as they happen. */
  private highlights(days: number) {
    const M = this.w.ext.mind, sel = this.sel;
    if (!M?.life || !this.follow || sel.kind !== 'citizen') return;
    for (const x of stories(this.w, M, this.w.tick - days + 1, this.w.tick)) if (x.who.includes(sel.id) && x.weight >= 2.5) toast(`${esc(x.txt)}`, 'dim');
  }

  /** People whose lesser moments still deserve a sound: bookmarks and the life you live. */
  private followSet?: { t: number; set: Set<number> };
  follows() {
    if (this.followSet && this.followSet.t === this.w.tick) return this.followSet.set;
    const set = new Set<number>(this.w.ext.bookmarks);
    const p = this.w.ext.player;
    if (p && p.cit >= 0) set.add(p.cit);
    this.followSet = { t: this.w.tick, set };
    return set;
  }

  renderFeed() {
    if (this.feedTab === 'minds') {
      const list = $('#feedlist');
      // a list being read is left where it is
      if (list.scrollTop < 8) list.innerHTML = mindFeed(this.w, this.mindFilter);
      this.feedDirty = false;
      return;
    }
    const minor = ($('#feed-minor') as HTMLInputElement).checked;
    const f = FEED_FILTERS.find((x) => x.id === this.feedFilter)!;
    const out: string[] = [];
    const ev = this.w.events;
    for (let i = ev.length - 1; i >= 0 && out.length < 120; i--) {
      const e = ev[i];
      if (e.imp < (minor ? 1 : 2)) continue;
      if (f.cats.length && !f.cats.includes(e.cat)) continue;
      out.push(`<li class="imp${e.imp} c-${e.cat}" data-ev="${e.id}"><span class="fd">Y${Math.floor(e.t / DAYS_PER_YEAR) + 1}</span><span class="fi">${CAT_ICON[e.cat]}</span><span class="ft">${esc(e.txt)}</span></li>`);
    }
    $('#feedlist').innerHTML = out.join('') || '<li class="muted">The world is quiet…</li>';
    this.feedDirty = false;
  }

  gotoEvent(id: number) {
    const e = this.w.events.find((x) => x.id === id) ?? this.w.chronicle.find((x) => x.id === id);
    if (!e) return;
    if (e.x !== undefined && e.y !== undefined) this.focusOn(e.x, e.y, 8);
    if (e.cit !== undefined && (this.w.cById.has(e.cit) || this.w.archive.has(e.cit))) this.select({ kind: 'citizen', id: e.cit }, true);
    else if (e.set !== undefined && this.w.sById.has(e.set)) this.select({ kind: 'settlement', id: e.set }, true);
    else if (e.fac !== undefined) this.select({ kind: 'faction', id: e.fac }, true);
  }

  renderTop() {
    const w = this.w;
    $('#date-main').textContent = `Year ${w.year}`;
    $('#date-sub').textContent = `${w.season} · day ${(w.tick % 30) + 1}`;
    $('#season-ico').textContent = SEASON_ICO[w.seasonIdx];
    const live = w.factions.filter((f) => !f.dead);
    const era = Math.max(0, ...live.map((f) => eraOf(f.techs)));
    let wars = 0;
    for (const f of live) for (const k in f.relations) if (f.relations[k].state === 'war' && f.id < +k) wars++;
    $('#topstats').innerHTML = `<span title="Population">👥 <b>${fmt(w.citizens.length)}</b></span><span title="Settlements">🏘️ <b>${w.settlements.length}</b></span><span title="Peoples">⚑ <b>${live.length}</b></span><span title="Wars">⚔️ <b class="${wars ? 'warn' : ''}">${wars}</b></span><span class="era" title="Most advanced era">${ERAS[era]}</span>`;
    $('#tps').textContent = this.speed ? `${this.tps} d/s` : 'paused';
  }

  // ─── dialogs ────────────────────────────────────────────────────────────
  open(what: string) {
    if (!this.w && what !== 'new' && what !== 'help') return;
    if (what === 'chronicle') historyDialog(this.w, 'chronicle');
    if (what === 'timeline') historyDialog(this.w, 'timeline');
    if (what === 'charts') chartsDialog(this.w);
    if (what === 'tech') techDialog(this.w);
    if (what === 'diplo') diplomacyDialog(this.w);
    if (what === 'people') peopleDialog(this.w);
    if (what === 'help') helpDialog();
    if (what === 'menu') this.openMenu();
    if (what === 'graphics') graphicsDialog(this);
    if (what === 'hud') this.cycleHud();
    if (what === 'fullscreen') toggleFullscreen();
    if (what === 'picture') this.quickPicture();
    if (what === 'save') this.openSaves();
    if (what === 'moments') momentsDialog(this.w, {
      mark: async (name) => { await recordMoment(this.w, 'marked', name, (w) => this.snapshotJson(w)); toast(`📌 Marked: ${esc(name)}`); },
      restore: async (id) => {
        const json = await loadSlot(id);
        const w = deserializeWorld(json);
        this.setWorld(w);
        this.momentDecade = Math.floor(w.year / MOMENT_EVERY_YEARS);
        this.setSpeed(0); // pause on the moment: the player chooses when history resumes
        toast(`🕰️ Returned to Year ${w.year}. The same history will unfold unless you intervene.`);
      },
    });
    if (what === 'new') newWorldDialog((s, o) => this.start(s, o), true);
  }

  openSaves() {
    saveLoadDialog({
      worldName: this.w?.settings.name ?? 'World',
      save: async (name) => {
        if (!this.w) return;
        const m = await saveSlot({ id: `s${Date.now()}`, name, world: this.w.settings.name, year: this.w.year, pop: this.w.citizens.length }, serializeWorld(this.w));
        toast(`💾 Saved "${esc(m.name)}" (${(m.size / 1024).toFixed(0)} KB)`);
      },
      load: (id) => this.loadId(id),
      exportFile: () => { if (this.w) exportFile(`${this.w.settings.name}-Y${this.w.year}`, serializeWorld(this.w)); },
      importFile: async (file) => {
        try { this.importJson(await gunzip(file)); } catch (err) { toast(`Could not import: ${esc(String((err as Error).message ?? err))}`, 'war'); }
      },
    });
  }

  /** Load a world from save JSON (file import; also used by the browser load test). */
  importJson(json: string) {
    ++this.loadSeq;
    hideLoading();
    const w = deserializeWorld(json);
    this.hideTitle();
    this.setWorld(w);
    toast(`📂 Imported ${esc(this.w.settings.name)}, Year ${this.w.year}`);
  }

  async loadId(id: string) {
    const seq = ++this.loadSeq;
    try {
      let json = '';
      let w: World | undefined;
      let speed = 0;
      const ok = await loading('Saved world', '', [
        ['Reading the saved world', async () => { json = await loadSlot(id); }],
        ['Restoring its history', () => { w = deserializeWorld(json); }],
        ['Building the landscape', () => { this.hideTitle(); this.setWorld(w!); speed = this.speed; this.setSpeed(0); }],
        ['Preparing the picture', () => this.r.draw(performance.now())],
      ], () => seq === this.loadSeq);
      if (!ok) return;
      this.setSpeed(speed);
      toast(`📂 Loaded ${esc(this.w.settings.name)}, Year ${this.w.year}`);
    } catch (err) {
      toast(`Could not load: ${esc(String((err as Error).message ?? err))}`, 'war');
    }
  }

  async quickSave() {
    if (!this.w) return;
    await this.autosave(false);
    toast('💾 Quick-saved');
  }

  async autosave(silent: boolean) {
    if (!this.w) return;
    try {
      const w = this.w;
      const meta = { id: 'autosave', name: 'Autosave', world: w.settings.name, year: w.year, pop: w.citizens.length, auto: true };
      await saveSlot(meta, await this.snapshotJson(w));
    } catch (e) { if (!silent) toast('Autosave failed', 'war'); }
  }

  // ─── main loop ──────────────────────────────────────────────────────────
  frame(t: number) {
    requestAnimationFrame((tt) => this.frame(tt));
    if (!this.w) return;
    const dt = Math.min(0.25, (t - this.last) / 1000);
    this.last = t;
    // simulation with a per-frame time budget
    if (this.speed > 0 && !modalOpenBlocking() && !this.hold) {
      // while the player is talking with someone in their own words, the days wait for them
      const live = this.speed === LIVE || !!this.free;
      this.acc += dt * (live ? 1 / this.settings.liveDay : SPEEDS[this.speed]);
      // Days may be split across frames (World.advance). The simulation gets what is
      // left of a frame target after rendering and UI (measured, smoothed), so the
      // picture stays fluid under load; faster speeds accept a lower frame rate.
      const sp = live ? 1 : this.speed, target = sp >= 5 ? 40 : sp >= 4 ? 30 : 22;
      // When drawing alone fills the frame (a slow GPU, a large world), the faster speeds still keep a share of each
      // frame for the simulation, in proportion to the drawing, so the world keeps moving at a lower frame rate.
      const share = this.renderMs * (sp >= 5 ? 1.2 : sp >= 4 ? 0.8 : sp >= 3 ? 0.5 : 0.15);
      const budget = Math.max(3, Math.min(sp >= 5 ? 32 : 24, Math.max(share, target - this.renderMs - 2)));
      const s0 = performance.now();
      const n = this.w.advance(Math.floor(this.acc), budget);
      this.simMs = this.simMs * 0.9 + (performance.now() - s0) * 0.1;
      this.acc -= n;
      if (this.acc > 4) this.acc = 4; // can't keep up: run slower rather than spiral
      this.tpsCount += n;
      if (n) { this.insDirty = true; if (this.feedTab === 'minds') this.feedDirty = true; this.highlights(n); }
    } else this.simMs *= 0.9; // paused: the simulation costs nothing
    if (t - this.tpsTime > 1000) { this.tps = Math.round((this.tpsCount * 1000) / (t - this.tpsTime)); this.tpsCount = 0; this.tpsTime = t; }
    // camera keys & follow
    // in the street at a brisk walk (some 2.5 m/s, a tile in 15 s) rather than at the map's pace, which would be a gallop
    const gl3 = this.r instanceof GlRenderer ? this.r : null;
    const pan = Math.min(500 / this.r.cam.zoom, gl3?.inStreet ? 2.5 / 36 : Infinity) * dt;
    const f = forward(gl3?.heading ?? 0), rt = { x: -f.y, y: f.x }; // the way the view looks, and its right
    const mv = (k1: string, k2: string) => (this.keys.has(k1) || this.keys.has(k2) ? 1 : 0);
    const ax = mv('d', 'arrowright') - mv('a', 'arrowleft'), ay = mv('w', 'arrowup') - mv('s', 'arrowdown');
    if (ax || ay) {
      this.r.flyTarget = null;
      this.r.cam.x += (rt.x * ax + f.x * ay) * pan; this.r.cam.y += (rt.y * ax + f.y * ay) * pan;
      this.follow = false; this.watching = null;
    }
    // Q and E turn the view (not in the director's mode, where E is the reel)
    const qe = this.gameMode === 'director' ? 0 : mv('e', 'e') - mv('q', 'q');
    if (gl3 && qe) { gl3.headingTo = null; gl3.heading += qe * 1.3 * dt; this.watching = null; }
    this.observe(dt);
    try { this.viewFrame(t); } catch (e) { console.warn('observation:', e); }
    this.lookNearby(t);
    this.r.clampCam();
    const r0 = performance.now();
    const hour = this.hour;
    if (hour !== undefined && this.r instanceof GlRenderer && !this.r.hourHeld) this.r.setHour(hour);
    if (this.town) this.livedTown(hour);
    try { this.spatial(); } catch (e) { console.warn('voices in space:', e); } // sound never stops a frame
    try { this.dayAloud(hour); } catch (e) { console.warn('the day aloud:', e); }
    try { this.ambient(); } catch (e) { console.warn('ambience:', e); }
    this.director?.frame(t);
    if (this.town?.isOpen) {
      const marked = [playerCitizen(this.w)?.id, this.sel.kind === 'citizen' ? this.sel.id : undefined].filter((x): x is number => x !== undefined);
      this.town.frame(t, marked);
      if (!this.town.isOpen) document.body.classList.remove('town-open');
    } else {
      this.photo?.frame(t);
      if (this.titleFlight) { titleCaption(this.w, this.titleFlight.apply(this.r, t, this.settings.reduceMotion)); this.r.clampCam(); }
      this.r.running = this.speed > 0;
      this.r.draw(t);
      this.speech?.frame(this.w, this.r, t, this.follows(), this.speed);
    }
    if (this.muse && !this.hold) {
      const watch = this.muse.watch;
      watch.clear(); for (const id of this.follows()) watch.add(id); if (this.sel.kind === 'citizen') watch.add(this.sel.id);
      const C = this.cog;
      if (C) {
        C.watch = watch; C.on = this.speed === LIVE;
        this.muse.quiet = C.on || !!this.free;
        C.update();
        // walking away ends a talk
        if (this.free && !document.querySelector('.modal.talkbox.player')) { submit(this.w, { k: 'close', conv: this.free.id, why: 'you went your way' }); this.free = undefined; this.insDirty = true; }
      }
      this.muse.update();
    }
    if (hour !== undefined && t - this.liveDirty > 2000) { this.liveDirty = t; this.insDirty = true; }
    if (t - this.lastTop > 200) {
      // who can be chosen in the feed's filters changes as minds wake and die
      const n = this.w.ext.mind?.minds.length ?? 0;
      if (n !== this.mindSeen) { this.mindSeen = n; if (this.feedTab === 'minds' && !$('#feedfilters').contains(document.activeElement)) this.renderFeedFilters(); }
      this.renderTop();
      this.r.drawMinimap($('#minimap') as HTMLCanvasElement);
      this.clock?.update(this.r);
      if (this.feedDirty) this.renderFeed();
      this.lastTop = t;
    }
    if (this.gameMode === 'director' && t - this.lastHud > 250) { this.lastHud = t; this.renderHud(); }
    if (this.gameMode === 'ruler' && t - this.lastHud > 250) {
      this.lastHud = t;
      this.renderHud();
      const P = this.w.ext.player;
      if (P?.fell && this.fallSeen !== P.fell.t && !modalOpen()) {
        this.fallSeen = P.fell.t;
        if (P.ended) this.mourned = P.ended.id;
        this.setSpeed(0);
        this.follow = false;
        fallDialog(this.w, P, {
          liveOn: () => this.setGameMode('mortal'),
          rule: (f) => this.takeRealm(f),
          heir: (c, f) => { possess(this.w, c, 'heir'); this.takeRealm(f); },
          choose: () => this.chooseLife(),
          mode: (m) => this.setGameMode(m),
        });
      }
    }
    if (this.gameMode === 'mortal' && t - this.lastHud > 250) {
      this.lastHud = t;
      this.renderHud();
      const P = this.w.ext.player;
      if (P && P.cit < 0 && P.ended && this.mourned !== P.ended.id && !modalOpen()) {
        this.mourned = P.ended.id;
        this.setSpeed(0);
        this.follow = false;
        deathDialog(this.w, P, (c) => this.liveAs(c, 'heir'), () => this.chooseLife(), (m) => this.setGameMode(m));
      }
    }
    const insPeriod = this.insHover ? 1500 : 500;
    // (and not within a second and a half of the pointer moving over it: a button rebuilt between the pointer's
    // arrival and its press would lose the click, the more so when frames are slow)
    const settled = !this.insHover || performance.now() - this.insMoved > 1500;
    if (this.insDirty && !this.insPress && settled && t - this.lastIns > insPeriod && !window.getSelection()?.toString()) this.renderInspector();
    this.renderMs = this.renderMs * 0.9 + (performance.now() - r0) * 0.1;
    if (this.settings.autosaveMin && t - this.lastAuto > this.settings.autosaveMin * 60000) { this.lastAuto = t; this.autosave(true); }
    // keep a moment every decade of history
    const decade = Math.floor(this.w.year / MOMENT_EVERY_YEARS);
    if (decade > this.momentDecade) {
      this.momentDecade = decade;
      if (decade > 0) recordMoment(this.w, 'auto', undefined, (w) => this.snapshotJson(w)).catch(() => { /* storage full or unavailable: history goes on */ });
    }
  }
}

/** Full screen on and off (Shift+F); the browser may refuse, as it does without a click or key press. */
export function toggleFullscreen() {
  const d = document;
  if (d.fullscreenElement) void d.exitFullscreen().catch(() => { /* nothing to undo */ });
  else void d.documentElement.requestFullscreen?.().catch(() => toast('This browser would not go full screen here.', 'dim'));
}

function modalOpenBlocking() {
  // the world keeps running behind informational dialogs, but not behind creation/save dialogs
  const m = document.querySelector('.modal');
  return !!m && (m.classList.contains('narrow') || m.classList.contains('pausing'));
}
