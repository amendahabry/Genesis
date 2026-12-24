// ─── Town view: an isometric drawing of one settlement's plan ──────────────
// Draws exactly what `townPlan` derives from the world: the land around the town
// (biome, rivers, roads, the tiles being worked), every lot (homes, communal
// houses, public buildings, the construction site, tents) and every resident at
// their place. Clicking anything returns what it stands for.
//
// The ground rises and falls with the land's height. The view keeps its own
// clock of hours (the world counts whole days): through each day people leave
// home, walk the streets to where the plan puts them, come back in the evening
// and go indoors at night. Only today's plan decides who goes where.

import type { World } from '../sim/world';
import { CELLS, linksOf, type Figure, type Lot, type TownPlan } from '../sim/townplan';
import type { Act, Pose, Prop } from '../sim/presence';
import { isWater, Biome, type Profession } from '../sim/types';
import { eraOf } from '../sim/tech';
import { BIOME_RGB } from './terrain';
import { PROF_COLOR, factionColor } from './renderer';
import { clamp } from '../core/util';

export type TownHit = { kind: 'lot'; id: string } | { kind: 'cit'; id: number } | { kind: 'field'; tile: number } | { kind: 'none' };
/** Where a person is at an hour of the view's day, and whether they are out of doors. */
export interface Placed { gx: number; gy: number; out: boolean; walking: boolean; act?: Act }

const WALK_SPEED = 9; // cells an hour
/** How dark it is at an hour: 0 by day, about 0.55 at night. */
export function darkness(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 7 && h <= 19) return 0;
  if (h > 19 && h < 21.5) return ((h - 19) / 2.5) * 0.55;
  if (h > 4.5 && h < 7) return ((7 - h) / 2.5) * 0.55;
  return 0.55;
}
export function hourName(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  return h < 5 ? 'Night' : h < 7 ? 'Dawn' : h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 18 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night';
}

function h32(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const rgb = (c: number[], k = 1) => `rgb(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)})`;

interface Style { wall: string; wallD: string; roof: string; roofD: string; h: number; label?: string }

export class TownView {
  ctx: CanvasRenderingContext2D;
  zoom = 1;
  panX = 0; panY = 0;
  hover: TownHit = { kind: 'none' };
  selected: TownHit = { kind: 'none' };
  marked = new Set<number>(); // citizens to point out (the player, the selected person)
  hour = 8; // the view's own clock: 0–24
  /** People who have gone to someone (a visit, a talk): they stand where that person is. */
  beside = new Map<number, number>();
  /** What some are doing now that can be shown: a sign above them. */
  sign = new Map<number, string>();
  /** Those out of doors at an hour they would be in: looking at the sky at night, say. */
  outdoors = new Set<number>();
  /** Where the thinking people are now and what they are doing (src/sim/presence.ts): it takes the place of the rest for them. */
  poses = new Map<number, Pose>();
  /** What the town's gatherings bring to their places now: a grave, a fire (presence's propsAt). */
  props: Prop[] = [];
  private zFix: number | null = null; // a lot stands level at one height
  private h0 = 0; // ground height at the square
  private glows: { x: number; y: number }[] = [];
  private plan: TownPlan | null = null;
  private litLots = new Set<string>(); // homes with someone indoors at this hour
  private hitFigs: { id: number; x: number; y: number; r: number }[] = [];
  private hitLots: { id: string; poly: number[]; depth: number }[] = [];
  private hitTiles: { tile: number; poly: number[] }[] = [];
  private W = 0; private H = 0;

  constructor(public canvas: HTMLCanvasElement, public w: World) {
    this.ctx = canvas.getContext('2d')!;
  }

  get cell() { return 34 * this.zoom; }
  /** Screen position of a cell-grid point (gx, gy can be fractional), lifted to the ground's height there. */
  /** A grave (a mound of earth, a stone at its head) or a fire (stones round a flame), at a gathering's place. */
  private drawProp(pr: Prop, time: number) {
    // a metre on screen, made larger as the people are (a figure here is about three times life size)
    const ctx = this.ctx, p = this.iso(pr.x, pr.y), k = (this.cell / 12) * 2.5;
    ctx.save();
    if (pr.k === 'grave') {
      ctx.fillStyle = '#5a4130'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 1.1 * k, 0.55 * k, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8b8680'; ctx.fillRect(p.x - 1.3 * k, p.y - 0.9 * k, 0.4 * k, 0.8 * k);
    } else {
      ctx.fillStyle = '#7d7770';
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * 0.5 * k, p.y + Math.sin(a) * 0.25 * k, 0.12 * k, 0, Math.PI * 2); ctx.fill(); }
      const f = 1 + Math.sin(time / 90 + pr.x) * 0.15, g = ctx.createRadialGradient(p.x, p.y - 0.3 * k, 0, p.x, p.y - 0.3 * k, 1.6 * k * f);
      g.addColorStop(0, 'rgba(255,230,150,0.95)'); g.addColorStop(0.35, 'rgba(255,150,50,0.6)'); g.addColorStop(1, 'rgba(255,120,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y - 0.3 * k, 1.6 * k * f, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  iso(gx: number, gy: number) {
    const hw = this.cell / 2, hh = this.cell / 4;
    const z = this.zFix ?? this.ground(gx, gy);
    return { x: this.W / 2 + this.panX + (gx - gy) * hw, y: this.H / 2 + this.panY + (gx + gy - CELLS) * hh - z };
  }
  /** Height of the ground above the square at a cell-grid point, in screen pixels (water lies at sea level). */
  ground(gx: number, gy: number) {
    const p = this.plan;
    if (!p) return 0;
    const T = this.w.T;
    const u = (gx - CELLS / 2) / CELLS, v = (gy - CELLS / 2) / CELLS;
    const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
    const h = (dx: number, dy: number) => { const x = Math.min(T.W - 1, Math.max(0, p.cx + dx)), y = Math.min(T.H - 1, Math.max(0, p.cy + dy)); return Math.max(0, T.height[T.idx(x, y)]); };
    const hv = h(x0, y0) * (1 - fx) * (1 - fy) + h(x0 + 1, y0) * fx * (1 - fy) + h(x0, y0 + 1) * (1 - fx) * fy + h(x0 + 1, y0 + 1) * fx * fy;
    return (hv - this.h0) * this.cell * 2.4;
  }
  /** Centre of a grid cell given by its index in the plan's grid. */
  cellXY(plan: TownPlan, k: number) { const g = plan.grid; return { gx: (k % g.span) - g.off + 0.5, gy: ((k / g.span) | 0) - g.off + 0.5 }; }
  /** Where a person stands outside a lot (along its two front edges), or in the square or site. */
  spotAt(l: Lot, id: number) {
    const j1 = h32(id, 1), j2 = h32(id, 2);
    if (l.kind === 'plaza' || l.kind === 'site') return { gx: l.gx + 0.2 + j1 * (l.size - 0.4), gy: l.gy + 0.2 + j2 * (l.size - 0.4) };
    const side = j1 < 0.5;
    return { gx: l.gx + (side ? l.size + 0.15 : j2 * l.size), gy: l.gy + (side ? j2 * l.size : l.size + 0.15) };
  }
  /** Where a person spends the working day: on their land, or at the lot the plan gives them. */
  daySpot(plan: TownPlan, p: Figure, lotById: Map<string, Lot>) {
    if (p.tile !== undefined) {
      const T = this.w.T;
      return { gx: ((p.tile % T.W) - plan.cx) * CELLS + 0.4 + h32(p.id, 1) * 2.2, gy: (((p.tile / T.W) | 0) - plan.cy) * CELLS + 0.4 + h32(p.id, 2) * 2.2 };
    }
    const l = lotById.get(p.lot ?? '');
    return l ? this.spotAt(l, p.id) : undefined;
  }
  /**
   * A person's place at an hour of the view's day. Those with a walk leave home between 6 and 8,
   * walk the streets at a steady pace, spend the day there, start back between 16:30 and 18:30
   * and go in between 20 and 21:30. Those who stay at home are out of doors from 7–8 until evening.
   * The sick stay in; the jailed stay in the stocks; those with no bed in town stay where they are.
   */
  placeAt(plan: TownPlan, p: Figure, hour: number, lotById: Map<string, Lot>): Placed | undefined {
    const day = this.daySpot(plan, p, lotById);
    if (!day) return undefined;
    const homeLot = lotById.get(p.home ?? '');
    const j1 = h32(p.id, 3), j2 = h32(p.id, 4);
    const h = ((hour % 24) + 24) % 24;
    if (p.doing === 'in the stocks' || !homeLot) return { ...day, out: true, walking: false };
    if (p.doing === 'sick at home') return { ...day, out: false, walking: false };
    const home = this.spotAt(homeLot, p.id);
    const inAt = 20 + j2 * 1.5;
    if (!p.walk) return { ...day, out: h >= 7 + j1 && h < inAt, walking: false };
    const pts = [home, ...p.walk.map((k) => this.cellXY(plan, k)), day];
    const seg: number[] = [0];
    for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i].gx - pts[i - 1].gx, pts[i].gy - pts[i - 1].gy));
    const len = seg[seg.length - 1], dur = len / WALK_SPEED;
    const leave = 6 + j1 * 2, back = 16.5 + j2 * 2;
    const along = (d: number) => {
      let i = 1;
      while (i < seg.length - 1 && seg[i] < d) i++;
      const t = seg[i] > seg[i - 1] ? (d - seg[i - 1]) / (seg[i] - seg[i - 1]) : 0;
      return { gx: pts[i - 1].gx + (pts[i].gx - pts[i - 1].gx) * t, gy: pts[i - 1].gy + (pts[i].gy - pts[i - 1].gy) * t };
    };
    if (h < leave) return { ...home, out: false, walking: false };
    if (h < leave + dur) return { ...along((h - leave) * WALK_SPEED), out: true, walking: true };
    if (h < back) return { ...day, out: true, walking: false };
    if (h < back + dur) return { ...along(len - (h - back) * WALK_SPEED), out: true, walking: true };
    return { ...home, out: h < Math.max(inAt, back + dur + 0.2), walking: false };
  }
  /** Where they are now, counting those who have gone to see someone. */
  placeNow(plan: TownPlan, p: Figure, lotById: Map<string, Lot>): Placed | undefined {
    const q = this.poses.get(p.id);
    if (q) return { gx: q.x, gy: q.y, out: !q.inside, walking: q.act === 'walk', act: q.act };
    const o = this.beside.get(p.id), host = o === undefined ? undefined : plan.people.find((x) => x.id === o);
    const at = host && p.doing !== 'in the stocks' ? this.placeAt(plan, host, this.hour, lotById) : undefined;
    // several who have gone to one person stand around them, each in their own place
    const a = (p.id * 2.39996) % (Math.PI * 2);
    if (at && host) return { ...at, gx: at.gx + Math.cos(a) * 0.5, gy: at.gy + Math.sin(a) * 0.5 };
    const own = this.placeAt(plan, p, this.hour, lotById);
    return own && !own.out && this.outdoors.has(p.id) ? { ...own, out: true, walking: false, gx: own.gx + 0.7 + Math.cos(a) * 0.2, gy: own.gy + 0.7 } : own;
  }
  /** Frame the built-up town (lots), leaving the fields around it in view. */
  fit(plan: TownPlan) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const l of plan.lots) for (const [gx, gy] of [[l.gx, l.gy], [l.gx + l.size, l.gy], [l.gx, l.gy + l.size], [l.gx + l.size, l.gy + l.size]]) {
      const u = (gx - gy) * 17, v = (gx + gy - CELLS) * 8.5; // screen units at zoom 1
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
    }
    if (!Number.isFinite(x0)) { x0 = -60; x1 = 60; y0 = -30; y1 = 30; }
    const wdt = Math.max(160, x1 - x0), hgt = Math.max(90, y1 - y0 + 40);
    this.zoom = clamp(Math.min((this.W * 0.62) / wdt, (this.H * 0.6) / hgt), 0.35, 3.2);
    this.panX = -((x0 + x1) / 2) * this.zoom; this.panY = -((y0 + y1) / 2 - 15) * this.zoom;
  }
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.W = r.width; this.H = r.height;
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw(plan: TownPlan, time: number) {
    const { ctx, w } = this;
    const T = w.T;
    const s = w.sById.get(plan.sid);
    if (!s) return;
    const f = w.fById.get(s.faction);
    const era = f ? eraOf(f.techs) : 0;
    const winter = w.seasonIdx === 3;
    ctx.fillStyle = '#0b111d';
    ctx.fillRect(0, 0, this.W, this.H);
    this.hitFigs = []; this.hitLots = []; this.hitTiles = []; this.glows = [];
    const { cx, cy, R } = plan;
    this.plan = plan;
    this.zFix = null;
    this.h0 = Math.max(0, T.height[T.idx(cx, cy)]);
    const fieldAt = new Map(plan.fields.map((fd) => [fd.tile, fd]));
    // ─ ground, back to front
    const tiles: [number, number][] = [];
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= (R + 0.5) ** 2 && T.inb(cx + dx, cy + dy)) tiles.push([dx, dy]);
    tiles.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
    for (const [dx, dy] of tiles) {
      const tx = cx + dx, ty = cy + dy, ti = T.idx(tx, ty);
      const g0x = dx * CELLS, g0y = dy * CELLS;
      const P = [this.iso(g0x, g0y), this.iso(g0x + CELLS, g0y), this.iso(g0x + CELLS, g0y + CELLS), this.iso(g0x, g0y + CELLS)];
      const tp = P.flatMap((p) => [p.x, p.y]);
      const b = T.biome[ti];
      const water = isWater(b);
      const edge = Math.hypot(dx, dy) / (R + 0.5);
      // light from the upper left: slopes facing it are brighter
      const lit = water ? 1 : clamp(1 + (this.ground(g0x + CELLS, g0y) - this.ground(g0x, g0y + CELLS)) / (this.cell * 1.2), 0.75, 1.25);
      const fade = (1 - Math.max(0, edge - 0.75) * 2.2) * lit;
      let col = BIOME_RGB[b];
      if (winter && !water && T.temp[ti] < 0.45) col = [col[0] * 0.6 + 230 * 0.4, col[1] * 0.6 + 235 * 0.4, col[2] * 0.6 + 240 * 0.4];
      ctx.fillStyle = rgb(col, (water ? 0.9 + 0.06 * Math.sin(time / 700 + tx + ty) : 0.92 + h32(tx, ty) * 0.08) * fade);
      ctx.beginPath(); ctx.moveTo(tp[0], tp[1]); for (let k = 2; k < 8; k += 2) ctx.lineTo(tp[k], tp[k + 1]); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.08)'; ctx.lineWidth = 1; ctx.stroke();
      this.hitTiles.push({ tile: ti, poly: tp });
      const fd = fieldAt.get(ti);
      if (fd) this.drawField(fd.use, g0x, g0y, tx, ty, time, fd.workers.length);
      else if (!water && T.woodMax[ti] > 0.3 && b !== Biome.Desert) {
        // standing forest, as thick as the tile's timber
        const dens = T.wood[ti] / Math.max(0.01, T.woodMax[ti]);
        for (let k = 0; k < 6; k++) {
          if (h32(ti, k) > dens * 0.85) continue;
          const gx = g0x + 0.3 + h32(ti, k + 9) * 2.4, gy = g0y + 0.3 + h32(ti, k + 19) * 2.4;
          if (plan.byCell.has(`${Math.floor(gx)},${Math.floor(gy)}`)) continue;
          this.drawTree(gx, gy, b, winter);
        }
      }
      // the streets people walk, the river, then the road, each along the cells the plan keeps for it
      if (!water) {
        const L = linksOf(w, tx, ty, cx, cy);
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const c = this.iso(g0x + 1.5, g0y + 1.5);
        if (L.isRiver) {
          ctx.strokeStyle = 'rgba(70,140,200,0.85)'; ctx.lineWidth = Math.max(2, this.cell * 0.2); ctx.lineCap = 'round';
          if (!L.river.length) { ctx.beginPath(); ctx.arc(c.x, c.y, this.cell * 0.12, 0, Math.PI * 2); ctx.stroke(); }
          for (const d of L.river) { const n = this.iso(g0x + 1.5 + dirs[d][0] * 1.5, g0y + 1.5 + dirs[d][1] * 1.5); ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(n.x, n.y); ctx.stroke(); }
        }
        if (L.isRoad) {
          ctx.strokeStyle = `rgba(168,135,90,${clamp(T.road[ti], 0.3, 0.8)})`; ctx.lineWidth = Math.max(2, this.cell * 0.22); ctx.lineCap = 'round';
          for (const d of L.road) { const n = this.iso(g0x + 1.5 + dirs[d][0] * 1.5, g0y + 1.5 + dirs[d][1] * 1.5); ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(n.x, n.y); ctx.stroke(); }
        }
        ctx.lineCap = 'butt';
        // streets in use; where one fords the river, a plank bridge
        const g = plan.grid;
        for (let ly = 0; ly < CELLS; ly++) for (let lx = 0; lx < CELLS; lx++) {
          const gx = g0x + lx, gy = g0y + ly;
          if (gx < -g.off || gy < -g.off || gx >= g.span - g.off || gy >= g.span - g.off) continue;
          const k = (gy + g.off) * g.span + (gx + g.off);
          if (!g.street[k] || (g.line[k] & 1) || plan.byCell.has(`${gx},${gy}`)) continue;
          const ford = (g.line[k] & 2) !== 0;
          const m = ford ? 0.18 : 0.08;
          const q = [this.iso(gx + m, gy + m), this.iso(gx + 1 - m, gy + m), this.iso(gx + 1 - m, gy + 1 - m), this.iso(gx + m, gy + 1 - m)];
          ctx.fillStyle = ford ? '#7a5a38' : winter ? 'rgba(150,140,128,0.55)' : 'rgba(176,150,108,0.55)'; fillQuad(ctx, q);
          if (ford) { ctx.strokeStyle = 'rgba(40,26,14,0.6)'; ctx.lineWidth = 1; poly(ctx, q); ctx.stroke(); }
        }
      }
    }
    // ─ walls ring the built quarter
    const walls = s.buildings.filter((b) => b.type === 'walls').length;
    let maxD = 0;
    for (const l of plan.lots) maxD = Math.max(maxD, Math.hypot(l.gx + l.size / 2 - 1.5, l.gy + l.size / 2 - 1.5));
    // ─ lots and people, sorted by depth
    type Item = { d: number; draw: () => void };
    const items: Item[] = [];
    const lotById = new Map(plan.lots.map((l) => [l.id, l]));
    for (const l of plan.lots) items.push({ d: l.gx + l.gy + l.size * 2 - 0.5, draw: () => { this.zFix = this.ground(l.gx + l.size / 2, l.gy + l.size / 2); this.drawLot(l, era, f?.hue ?? 0, time); this.zFix = null; } });
    this.litLots.clear();
    for (const p of plan.people) {
      const at = this.placeNow(plan, p, lotById), q = this.poses.get(p.id);
      if (q?.inside) this.litLots.add(q.inside);
      else if (!q && at && !at.out && p.home && (p.doing === 'sick at home' || !p.walk || Math.hypot(at.gx - this.spotAt(lotById.get(p.home)!, p.id).gx, at.gy - this.spotAt(lotById.get(p.home)!, p.id).gy) < 0.01)) this.litLots.add(p.home);
      if (!at || !at.out) continue; // indoors
      const wob = at.walking || q ? 0 : Math.sin(time / 900 + p.id) * 0.12;
      const gx = at.gx + wob * (p.tile !== undefined ? 1 : 0.5), gy = at.gy;
      const c = w.cById.get(p.id);
      if (!c) continue;
      items.push({ d: gx + gy, draw: () => this.drawPerson(gx, gy, c.prof, p.id, c.sex, w.ageOf(c), time, at.walking, at.act) });
    }
    for (const pr of this.props) items.push({ d: pr.x + pr.y - 0.05, draw: () => this.drawProp(pr, time) });
    items.sort((a, b) => a.d - b.d);
    // name a building when it is pointed at (or always, close up)
    const pointed = this.hover.kind === 'lot' ? this.hover.id : this.selected.kind === 'lot' ? this.selected.id : '';
    const pl = lotById.get(pointed);
    this.labelFor = pl ? (this.style(pl, era).label ?? '') : '';
    for (const it of items) it.draw();
    if (walls) {
      const r = maxD + 1.2;
      ctx.strokeStyle = era >= 2 ? 'rgba(205,196,178,0.85)' : 'rgba(140,105,66,0.85)'; ctx.lineWidth = Math.max(2, this.cell * (walls > 1 ? 0.2 : 0.13));
      ctx.beginPath();
      for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2; const p = this.iso(1.5 + Math.cos(a) * r, 1.5 + Math.sin(a) * r); if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
      ctx.stroke();
    }
    // ─ night falls: the town darkens and lit windows show who is at home
    const dark = darkness(this.hour);
    if (dark > 0) {
      ctx.fillStyle = `rgba(8,14,40,${dark})`; ctx.fillRect(0, 0, this.W, this.H);
      const glowA = Math.min(1, dark * 1.8);
      for (const g of this.glows) {
        const r = Math.max(3, this.cell * 0.22);
        const grd = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, r);
        grd.addColorStop(0, `rgba(255,205,120,${0.55 * glowA})`); grd.addColorStop(1, 'rgba(255,205,120,0)');
        ctx.fillStyle = grd; ctx.fillRect(g.x - r, g.y - r, r * 2, r * 2);
        ctx.fillStyle = `rgba(255,220,150,${0.9 * glowA})`; ctx.fillRect(g.x - this.cell * 0.04, g.y - this.cell * 0.05, this.cell * 0.08, this.cell * 0.1);
      }
    }
    // ─ highlights: hovered and selected lot or tile, the homes of marked people
    const outline = (poly: number[], color: string, wdt: number) => { ctx.strokeStyle = color; ctx.lineWidth = wdt; ctx.beginPath(); ctx.moveTo(poly[0], poly[1]); for (let k = 2; k < poly.length; k += 2) ctx.lineTo(poly[k], poly[k + 1]); ctx.closePath(); ctx.stroke(); };
    for (const hl of [this.hover, this.selected]) {
      if (hl.kind === 'lot') { const h = this.hitLots.find((x) => x.id === hl.id); if (h) outline(h.poly, hl === this.selected ? '#f1cf7d' : 'rgba(255,255,255,0.7)', 2); }
      if (hl.kind === 'field') { const h = this.hitTiles.find((x) => x.tile === hl.tile); if (h) outline(h.poly, hl === this.selected ? '#f1cf7d' : 'rgba(255,255,255,0.6)', 2); }
    }
    for (const id of this.marked) {
      const p = plan.people.find((x) => x.id === id);
      const home = p?.home ?? plan.lots.find((l) => l.residents.includes(id))?.id;
      const h = home && this.hitLots.find((x) => x.id === home);
      if (h) { ctx.setLineDash([4, 3]); outline(h.poly, '#f1cf7d', 1.5); ctx.setLineDash([]); }
      const fig = this.hitFigs.find((x) => x.id === id);
      if (fig) { // a gold diamond over the person
        const y = fig.y - fig.r * 3.2 - Math.abs(Math.sin(time / 300)) * 3;
        ctx.fillStyle = '#f1cf7d'; ctx.strokeStyle = '#3a2a10'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(fig.x, y - 5); ctx.lineTo(fig.x + 4, y); ctx.lineTo(fig.x, y + 5); ctx.lineTo(fig.x - 4, y); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
    if (this.hover.kind === 'cit' || this.selected.kind === 'cit') {
      for (const hl of [this.hover, this.selected]) if (hl.kind === 'cit') { const fig = this.hitFigs.find((x) => x.id === hl.id); if (fig) { ctx.strokeStyle = hl === this.selected ? '#f1cf7d' : '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(fig.x, fig.y - fig.r, fig.r * 2.2, 0, Math.PI * 2); ctx.stroke(); } }
    }
  }

  /** What is under a screen point: a person first, then a lot (front-most), then a tile. */
  hit(x: number, y: number): TownHit {
    for (let i = this.hitFigs.length - 1; i >= 0; i--) { const f = this.hitFigs[i]; if (Math.hypot(x - f.x, y - (f.y - f.r)) < Math.max(5, f.r * 1.8)) return { kind: 'cit', id: f.id }; }
    let best: { id: string; depth: number } | undefined;
    for (const l of this.hitLots) if (inPoly(x, y, l.poly) && (!best || l.depth > best.depth)) best = l;
    if (best) return { kind: 'lot', id: best.id };
    for (const t of this.hitTiles) if (inPoly(x, y, t.poly)) return { kind: 'field', tile: t.tile };
    return { kind: 'none' };
  }

  // ─── pieces ─────────────────────────────────────────────────────────────
  private style(l: Lot, era: number): Style {
    const stone = era >= 2;
    const wood = ['#8a6440', '#6b4c30'], stoneW = ['#c9bfa9', '#a39882'];
    const [wall, wallD] = stone ? stoneW : wood;
    switch (l.kind) {
      case 'keep': return { wall: '#bdb3a0', wallD: '#968b76', roof: '#5b6170', roofD: '#454a57', h: 1.9 };
      case 'longhouse': return { wall: '#7d5a3a', wallD: '#5e4229', roof: '#c4a55a', roofD: '#a08546', h: 0.75 };
      case 'house': return { wall, wallD, roof: '#b9964f', roofD: '#957938', h: 0.7 };
      case 'dwelling': return l.estate! >= 3 ? { wall: stone ? '#ddd3bf' : '#a07a50', wallD: stone ? '#b5aa94' : '#7c5c3a', roof: '#4f5f7a', roofD: '#3e4b61', h: 1.15 } : l.estate === 2 ? { wall, wallD, roof: '#b4553f', roofD: '#8f4232', h: 0.85 } : { wall: '#8c6c48', wallD: '#6c5236', roof: '#c9ab62', roofD: '#a68b4c', h: 0.55 };
      case 'tents': return { wall: '#cbbfa5', wallD: '#a89c84', roof: '#cbbfa5', roofD: '#a89c84', h: 0.45 };
      default: break;
    }
    switch (l.type) {
      case 'temple': return { wall: '#efe6cc', wallD: '#cfc4a5', roof: '#c9a24a', roofD: '#a5832f', h: 1.5, label: 'Temple' };
      case 'library': return { wall: '#e6e0d0', wallD: '#c3bca9', roof: '#7a8fb0', roofD: '#5f7291', h: 1.1, label: 'Library' };
      case 'market': return { wall: '#b98d5a', wallD: '#8f6b43', roof: '#d36c5a', roofD: '#a9503f', h: 0.5, label: 'Market' };
      case 'granary': return { wall: '#c9a870', wallD: '#a68a55', roof: '#8a6a3a', roofD: '#6c522b', h: 0.95, label: 'Granary' };
      case 'workshop': return { wall, wallD, roof: '#6b5446', roofD: '#544036', h: 0.8, label: 'Workshop' };
      case 'barracks': return { wall: stone ? '#b7ab95' : '#7a5636', wallD: stone ? '#968b76' : '#5c4027', roof: '#7d2f2b', roofD: '#622421', h: 0.9, label: 'Barracks' };
      case 'aqueduct': return { wall: '#d5ccb8', wallD: '#b1a791', roof: '#d5ccb8', roofD: '#b1a791', h: 1.2, label: 'Aqueduct' };
      default: return { wall, wallD, roof: '#9c7b4a', roofD: '#7b5f37', h: 0.8 };
    }
  }

  private drawLot(l: Lot, era: number, hue: number, time: number) {
    const ctx = this.ctx;
    const n = l.size, m = 0.12; // margin inside the lot
    const a = this.iso(l.gx + m, l.gy + m), b = this.iso(l.gx + n - m, l.gy + m), c = this.iso(l.gx + n - m, l.gy + n - m), d = this.iso(l.gx + m, l.gy + n - m);
    if (l.kind === 'plaza') {
      ctx.fillStyle = '#b8a888'; ctx.strokeStyle = '#8f8168'; ctx.lineWidth = 1;
      poly(ctx, [a, b, c, d]); ctx.fill(); ctx.stroke();
      const mid = this.iso(l.gx + n / 2, l.gy + n / 2); // the well
      ctx.fillStyle = '#6f675a'; ctx.beginPath(); ctx.ellipse(mid.x, mid.y, this.cell * 0.22, this.cell * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3d6e98'; ctx.beginPath(); ctx.ellipse(mid.x, mid.y, this.cell * 0.13, this.cell * 0.065, 0, 0, Math.PI * 2); ctx.fill();
      this.hitLots.push({ id: l.id, poly: [a, b, c, d].flatMap((p) => [p.x, p.y]), depth: l.gx + l.gy });
      return;
    }
    const st = this.style(l, era);
    const H = st.h * this.cell * 0.55 * (l.kind === 'site' ? 0.2 + 0.8 * (l.progress ?? 0) : 1);
    const up = (p: { x: number; y: number }, k = 1) => ({ x: p.x, y: p.y - H * k });
    if (l.kind === 'site') {
      // foundations, rising walls as far as the work has gone, and scaffolding
      ctx.fillStyle = 'rgba(120,100,70,0.6)'; poly(ctx, [a, b, c, d]); ctx.fill();
      ctx.fillStyle = st.wallD; poly(ctx, [d, c, up(c), up(d)]); ctx.fill();
      ctx.fillStyle = st.wall; poly(ctx, [c, b, up(b), up(c)]); ctx.fill();
      ctx.strokeStyle = '#d8b377'; ctx.lineWidth = Math.max(1, this.cell * 0.04);
      const top = this.cell * 0.55 * st.h;
      for (const p of [a, b, c, d]) { ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - top); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(d.x, d.y - top * 0.6); ctx.lineTo(c.x, c.y - top * 0.6); ctx.lineTo(b.x, b.y - top * 0.6); ctx.stroke();
      const mid = this.iso(l.gx + n / 2, l.gy + n / 2);
      const bw = this.cell * 0.9 * n;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(mid.x - bw / 2, mid.y - top - 12, bw, 5);
      ctx.fillStyle = '#f1cf7d'; ctx.fillRect(mid.x - bw / 2, mid.y - top - 12, bw * (l.progress ?? 0), 5);
      this.hitLots.push({ id: l.id, poly: [a, b, c, up(c, 3), up(b, 3), up(a, 3)].flatMap((p) => [p.x, p.y]), depth: l.gx + l.gy + n });
      return;
    }
    if (l.kind === 'tents') {
      for (let k = 0; k < Math.max(1, Math.ceil(l.residents.length / 2)); k++) {
        const p = this.iso(l.gx + 0.3 + k * 0.4, l.gy + 0.35 + (k % 2) * 0.35);
        const s2 = this.cell * 0.22;
        ctx.fillStyle = k % 2 ? '#b8aa8c' : '#cbbfa5';
        ctx.beginPath(); ctx.moveTo(p.x - s2, p.y); ctx.lineTo(p.x, p.y - s2 * 1.3); ctx.lineTo(p.x + s2, p.y); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#4a3f30'; ctx.beginPath(); ctx.moveTo(p.x - s2 * 0.2, p.y); ctx.lineTo(p.x, p.y - s2 * 0.6); ctx.lineTo(p.x + s2 * 0.2, p.y); ctx.fill();
      }
      this.hitLots.push({ id: l.id, poly: [a, b, c, up(c, 1.5), up(a, 1.5)].flatMap((p) => [p.x, p.y]), depth: l.gx + l.gy + n });
      return;
    }
    if (l.type === 'market') {
      ctx.fillStyle = '#a99777'; poly(ctx, [a, b, c, d]); ctx.fill();
      const cols = ['#d36c5a', '#e8c34a', '#5aa0d3', '#7cc47a'];
      for (let k = 0; k < 4; k++) {
        const p = this.iso(l.gx + 0.55 + (k % 2) * 0.95, l.gy + 0.55 + Math.floor(k / 2) * 0.95);
        const s2 = this.cell * 0.3;
        ctx.fillStyle = '#6b4c30'; ctx.fillRect(p.x - s2 * 0.8, p.y - s2 * 0.5, s2 * 1.6, s2 * 0.5);
        ctx.fillStyle = cols[k]; ctx.beginPath(); ctx.moveTo(p.x - s2, p.y - s2 * 0.5); ctx.lineTo(p.x, p.y - s2 * 1.1); ctx.lineTo(p.x + s2, p.y - s2 * 0.5); ctx.closePath(); ctx.fill();
      }
      this.hitLots.push({ id: l.id, poly: [a, b, c, d].flatMap((p) => [p.x, p.y]), depth: l.gx + l.gy + n });
      this.label(st.label!, this.iso(l.gx + n / 2, l.gy + n / 2), this.cell * 0.6);
      return;
    }
    // walls: the two visible faces
    ctx.fillStyle = st.wallD; poly(ctx, [d, c, up(c), up(d)]); ctx.fill();
    ctx.fillStyle = st.wall; poly(ctx, [c, b, up(b), up(c)]); ctx.fill();
    // windows and a door on the front faces
    if (this.cell > 18) {
      ctx.fillStyle = 'rgba(40,28,18,0.6)';
      const dm = mix(d, c, 0.5); ctx.fillRect(dm.x - this.cell * 0.05, dm.y - H * 0.55, this.cell * 0.1, H * 0.55);
      if (H > this.cell * 0.3) { const wn = mix(c, b, 0.5); ctx.fillStyle = 'rgba(255,214,140,0.55)'; ctx.fillRect(wn.x - this.cell * 0.05, wn.y - H * 0.7, this.cell * 0.08, H * 0.22); }
    }
    if (this.litLots.has(l.id) && (l.kind === 'keep' || l.kind === 'dwelling' || l.kind === 'house' || l.kind === 'longhouse')) { const wn = mix(c, b, 0.5); this.glows.push({ x: wn.x, y: wn.y - H * 0.6 }); }
    // roof
    const ra = up(a), rb = up(b), rc = up(c), rd = up(d);
    const peak = this.cell * 0.32 * n;
    if (l.type === 'library' || l.type === 'temple' && era >= 2) {
      const mid = this.iso(l.gx + n / 2, l.gy + n / 2);
      ctx.fillStyle = st.roof; poly(ctx, [ra, rb, rc, rd]); ctx.fill();
      ctx.beginPath(); ctx.ellipse(mid.x, mid.y - H, this.cell * 0.32 * n, this.cell * 0.3 * n, 0, Math.PI, 0); ctx.fill();
    } else if (l.type === 'aqueduct') {
      ctx.fillStyle = st.roofD; poly(ctx, [ra, rb, rc, rd]); ctx.fill();
      ctx.fillStyle = '#0b111d55';
      for (let k = 0; k < 3; k++) { const p = mix(d, c, (k + 0.5) / 3); ctx.beginPath(); ctx.ellipse(p.x, p.y - H * 0.35, this.cell * 0.12, H * 0.3, 0, Math.PI, 0); ctx.fill(); }
    } else {
      // a hipped roof: two lit and two shaded slopes up to a ridge
      const ridge1 = up(mix(a, b, 0.5), 1), ridge2 = up(mix(d, c, 0.5), 1);
      const r1 = { x: (ridge1.x + ridge2.x) / 2 - (ridge2.x - ridge1.x) * 0.25, y: (ridge1.y + ridge2.y) / 2 - (ridge2.y - ridge1.y) * 0.25 - peak };
      const r2 = { x: (ridge1.x + ridge2.x) / 2 + (ridge2.x - ridge1.x) * 0.25, y: (ridge1.y + ridge2.y) / 2 + (ridge2.y - ridge1.y) * 0.25 - peak };
      ctx.fillStyle = st.roofD; poly(ctx, [rd, rc, r2]); ctx.fill(); poly(ctx, [ra, rd, r2, r1]); ctx.fill();
      ctx.fillStyle = st.roof; poly(ctx, [rc, rb, r1, r2]); ctx.fill(); poly(ctx, [rb, ra, r1]); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(r1.x, r1.y); ctx.lineTo(r2.x, r2.y); ctx.stroke();
    }
    // the realm's banner over the keep and manors
    if (l.kind === 'keep' || (l.kind === 'dwelling' && (l.estate ?? 0) >= 3)) {
      const top = { x: rb.x, y: rb.y - peak * 0.4 };
      ctx.strokeStyle = '#2a2018'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(top.x, top.y - this.cell * 0.7); ctx.stroke();
      ctx.fillStyle = factionColor(hue, 50);
      const fl = this.cell * 0.4;
      ctx.beginPath(); ctx.moveTo(top.x, top.y - this.cell * 0.7); ctx.lineTo(top.x + fl, top.y - this.cell * 0.6 + Math.sin(time / 260) * 1.5); ctx.lineTo(top.x, top.y - this.cell * 0.48); ctx.fill();
    }
    // smoke over a workshop at work
    if (l.type === 'workshop' && l.present.length) {
      for (let t = 0; t < 3; t++) {
        const ph = (time / 2400 + t / 3) % 1;
        ctx.fillStyle = `rgba(215,215,215,${0.4 * (1 - ph)})`;
        ctx.beginPath(); ctx.arc(rc.x + ph * 8, rc.y - peak - ph * this.cell, 2 + ph * this.cell * 0.15, 0, Math.PI * 2); ctx.fill();
      }
    }
    // silhouette: the bottom corners, then up over the roof
    this.hitLots.push({ id: l.id, poly: [d, c, b, rb, { x: ra.x, y: ra.y - peak }, rd].flatMap((p) => [p.x, p.y]), depth: l.gx + l.gy + n });
    if (st.label) this.label(st.label, { x: (ra.x + rc.x) / 2, y: (ra.y + rc.y) / 2 - peak }, this.cell * 0.5);
  }

  private labelFor = '';
  private label(txt: string, p: { x: number; y: number }, off: number) {
    if (this.cell < 46 && this.labelFor !== txt) return;
    const ctx = this.ctx;
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    const wdt = ctx.measureText(txt).width + 10;
    ctx.fillStyle = 'rgba(12,17,28,0.72)'; ctx.fillRect(p.x - wdt / 2, p.y - off - 15, wdt, 15);
    ctx.fillStyle = '#efe3c4'; ctx.fillText(txt, p.x, p.y - off - 4);
  }

  private drawTree(gx: number, gy: number, b: number, winter: boolean) {
    const ctx = this.ctx;
    const p = this.iso(gx, gy);
    const s = this.cell * 0.22;
    ctx.fillStyle = '#4a3726'; ctx.fillRect(p.x - s * 0.1, p.y - s * 0.5, s * 0.2, s * 0.5);
    const conifer = b === Biome.Taiga || b === Biome.Tundra || b === Biome.Snow;
    ctx.fillStyle = winter && conifer ? '#d8e2e6' : b === Biome.Rainforest ? '#1f5426' : conifer ? '#2c4a35' : '#36652c';
    if (conifer) { ctx.beginPath(); ctx.moveTo(p.x - s * 0.6, p.y - s * 0.4); ctx.lineTo(p.x, p.y - s * 2); ctx.lineTo(p.x + s * 0.6, p.y - s * 0.4); ctx.fill(); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y - s * 1.05, s * 0.65, 0, Math.PI * 2); ctx.fill(); }
  }

  private drawField(use: string, g0x: number, g0y: number, tx: number, ty: number, time: number, n: number) {
    const ctx = this.ctx;
    const ti = this.w.T.idx(tx, ty);
    if (use === 'farm') {
      // furrows across the tile; riper in summer and autumn
      const ripe = this.w.seasonIdx === 1 || this.w.seasonIdx === 2;
      ctx.strokeStyle = this.w.seasonIdx === 3 ? 'rgba(120,100,70,0.6)' : ripe ? 'rgba(214,186,84,0.9)' : 'rgba(140,170,70,0.9)';
      ctx.lineWidth = Math.max(1, this.cell * 0.12);
      for (let k = 1; k < 6; k++) { const p = this.iso(g0x + 0.2, g0y + k * 0.5), q = this.iso(g0x + CELLS - 0.2, g0y + k * 0.5); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
    } else if (use === 'wood') {
      for (let k = 0; k < 5; k++) this.drawTree(g0x + 0.4 + h32(ti, k) * 2.2, g0y + 0.4 + h32(ti, k + 5) * 2.2, this.w.T.biome[ti], this.w.seasonIdx === 3);
      for (let k = 0; k < 3; k++) { const p = this.iso(g0x + 0.5 + k * 0.8, g0y + 2.2); ctx.fillStyle = '#9a7650'; ctx.beginPath(); ctx.ellipse(p.x, p.y, this.cell * 0.08, this.cell * 0.04, 0, 0, Math.PI * 2); ctx.fill(); }
    } else if (use === 'mine') {
      for (let k = 0; k < 4; k++) { const p = this.iso(g0x + 0.5 + h32(ti, k) * 2, g0y + 0.5 + h32(ti, k + 3) * 2); const s = this.cell * 0.22; ctx.fillStyle = k % 2 ? '#8e8a84' : '#a8a39b'; ctx.beginPath(); ctx.moveTo(p.x - s, p.y); ctx.lineTo(p.x - s * 0.3, p.y - s); ctx.lineTo(p.x + s * 0.6, p.y - s * 0.7); ctx.lineTo(p.x + s, p.y); ctx.closePath(); ctx.fill(); }
      const m = this.iso(g0x + 1.5, g0y + 1.5); ctx.fillStyle = '#2b2520'; ctx.beginPath(); ctx.ellipse(m.x, m.y, this.cell * 0.18, this.cell * 0.09, 0, 0, Math.PI * 2); ctx.fill();
    } else if (use === 'fish') {
      for (let k = 0; k < Math.min(3, n); k++) {
        const p = this.iso(g0x + 0.8 + k * 0.7 + Math.sin(time / 1100 + k) * 0.15, g0y + 1 + k * 0.5);
        const s = this.cell * 0.22;
        ctx.fillStyle = '#6b4c30'; ctx.beginPath(); ctx.moveTo(p.x - s, p.y); ctx.quadraticCurveTo(p.x, p.y + s * 0.6, p.x + s, p.y); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - s * 1.2); ctx.stroke();
      }
    } else if (use === 'hunt') {
      const p = this.iso(g0x + 1.6, g0y + 1.3); const s = this.cell * 0.16;
      ctx.fillStyle = '#8b5e3c'; ctx.beginPath(); ctx.ellipse(p.x, p.y - s, s, s * 0.55, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(p.x + s * 0.6, p.y - s * 1.9, s * 0.25, s * 0.9);
    }
  }

  private drawPerson(gx: number, gy: number, prof: Profession, id: number, sex: 0 | 1, age: number, time: number, walking = false, act?: Act) {
    const ctx = this.ctx;
    const p = this.iso(gx, gy);
    // seated, kneeling or eating: lower to the ground
    const k = clamp(age / 16, 0.55, 1) * (act === 'sit' || act === 'kneel' || act === 'eat' || act === 'gaze' ? 0.72 : 1);
    const r = Math.max(2, this.cell * 0.075) * k;
    const bob = Math.abs(Math.sin(time / (walking ? 120 : 260) + id)) * r * (walking ? 0.45 : 0.25);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, r * 1.1, r * 0.45, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PROF_COLOR[prof];
    ctx.beginPath(); ctx.ellipse(p.x, p.y - r * 1.5 - bob, r * (sex ? 0.85 : 1), r * 1.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = age > 60 ? '#e6d8c4' : '#e2b48a';
    ctx.beginPath(); ctx.arc(p.x, p.y - r * 3.3 - bob, r * 0.75, 0, Math.PI * 2); ctx.fill();
    const sg = this.sign.get(id);
    if (sg && this.cell > 6) { ctx.font = `${Math.max(9, r * 3.2)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(sg, p.x, p.y - r * 4.3 - bob); }
    this.hitFigs.push({ id, x: p.x, y: p.y - r * 1.5, r: r * 1.5 });
  }
}

function poly(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[]) {
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.closePath();
}
function fillQuad(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[]) { poly(ctx, pts); ctx.fill(); }
function mix(a: { x: number; y: number }, b: { x: number; y: number }, t: number) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
function inPoly(x: number, y: number, p: number[]) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
