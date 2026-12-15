import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run } from './helpers';
import { townPlan, householdsOf } from '../src/sim/townplan';
import { DAYS_PER_YEAR } from '../src/sim/types';

const world = (seed: number, years = 30) => run(smallWorld(seed), DAYS_PER_YEAR * years);
const towns = (w: ReturnType<typeof world>) => w.settlements.filter((s) => (s._pop ?? 0) > 0);

test('every resident is in exactly one household, and every home lot belongs to one', () => {
  const w = world(501);
  for (const s of towns(w)) {
    const hh = householdsOf(w, s);
    const all = hh.flatMap((h) => h.members);
    assert.equal(new Set(all).size, all.length, 'someone is in two households');
    const res = (s._res ?? []).filter((c) => w.cById.has(c.id) && c.home === s.id).map((c) => c.id).sort((a, b) => a - b);
    assert.deepEqual(all.slice().sort((a, b) => a - b), res);
    for (const h of hh) {
      const adults = h.members.map((id) => w.cById.get(id)!).filter((c) => c.prof !== 'child');
      if (adults.length === 2) assert.equal(adults[0].spouse, adults[1].id, 'two adults who are not married share a household');
      assert.ok(adults.length <= 2);
    }
  }
});

test('the plan places every resident: housed once, and present somewhere or listed as away', () => {
  const w = world(502);
  for (const s of towns(w)) {
    const p = townPlan(w, s);
    const housed = p.lots.flatMap((l) => l.residents);
    assert.equal(new Set(housed).size, housed.length, `${s.name}: someone sleeps in two places`);
    assert.equal(housed.length, p.housing.people, `${s.name}: ${p.housing.people - housed.length} residents have no bed`);
    const shown = new Set([...p.people.map((x) => x.id), ...p.away.map((x) => x.id)]);
    assert.equal(shown.size, p.housing.people);
    // lots never overlap and stand on land
    const cells = new Set<string>();
    for (const l of p.lots) for (let y = 0; y < l.size; y++) for (let x = 0; x < l.size; x++) {
      const k = `${l.gx + x},${l.gy + y}`;
      assert.ok(!cells.has(k), `${s.name}: overlapping lots at ${k}`);
      cells.add(k);
    }
    // communal houses respect their capacity
    for (const l of p.lots) if (l.cap) assert.ok(l.residents.length <= l.cap);
  }
});

test('lots match the world: one per public building, the site while building, homes by estate', () => {
  const w = world(503, 40);
  for (const s of towns(w)) {
    const p = townPlan(w, s);
    const pub = s.buildings.filter((b) => b.type !== 'walls').length;
    const lotsPub = p.lots.filter((l) => l.kind === 'building' || l.kind === 'house').length;
    assert.equal(lotsPub, pub, `${s.name}: ${pub} buildings but ${lotsPub} lots`);
    assert.equal(p.lots.some((l) => l.kind === 'site'), !!s.building);
    for (const l of p.lots.filter((x) => x.kind === 'dwelling')) assert.ok((l.estate ?? 0) >= 1 && l.size === ((l.estate ?? 0) >= 3 ? 2 : 1));
    const workers = (s._res ?? []).filter((c) => w.cById.has(c.id) && c.home === s.id && c.workTile >= 0 && ['farmer', 'fisher', 'hunter', 'woodcutter', 'miner'].includes(c.prof) && c.army === undefined && !c.trip && c.migration === undefined && c.jailUntil <= w.tick && !c.disease);
    assert.equal(p.fields.reduce((a, f) => a + f.workers.length, 0), workers.length, `${s.name}: field workers`);
  }
});

test('the plan is deterministic and mostly stable from one day to the next', () => {
  const w = world(504);
  const s = towns(w).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
  const a = townPlan(w, s), b = townPlan(w, s);
  assert.deepEqual(JSON.stringify(a.lots), JSON.stringify(b.lots));
  w.step();
  const c = townPlan(w, s);
  const pos = (p: typeof a) => new Map(p.lots.filter((l) => l.kind === 'dwelling' || l.kind === 'building').map((l) => [l.id, `${l.gx},${l.gy}`]));
  const before = pos(a), after = pos(c);
  let same = 0, both = 0;
  for (const [id, at] of before) if (after.has(id)) { both++; if (after.get(id) === at) same++; }
  assert.ok(both === 0 || same / both > 0.9, `only ${same}/${both} lots kept their place after a day`);
});

// ─── Town view depth: a layout that follows the land, streets and the day's walks ───
import { CELLS, tileSlope, linksOf, type TownPlan } from '../src/sim/townplan';
import { TownView } from '../src/render/townview';
import { stateHash } from './helpers';

const cellOf = (p: TownPlan, k: number) => ({ gx: (k % p.grid.span) - p.grid.off, gy: ((k / p.grid.span) | 0) - p.grid.off });
const big = (w: ReturnType<typeof world>, n = 4) => towns(w).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0)).slice(0, n);

test('lots keep off roads and rivers; every lot has a door on a street that leads to the square', () => {
  for (const seed of [501, 504, 11]) {
    const w = world(seed, 40);
    for (const s of big(w)) {
      const p = townPlan(w, s), g = p.grid;
      for (const l of p.lots) {
        if (l.kind !== 'plaza') for (let y = 0; y < l.size; y++) for (let x = 0; x < l.size; x++) {
          const v = g.line[(l.gy + y + g.off) * g.span + (l.gx + x + g.off)];
          assert.equal(v, 0, `${s.name}: ${l.id} is built on ${v === 1 ? 'a road' : v === 2 ? 'a river' : 'water'}`);
        }
        if (l.kind === 'plaza') continue;
        assert.ok(l.door !== undefined, `${s.name}: ${l.id} has no door`);
        const d = cellOf(p, l.door!);
        { const o = p.byCell.get(`${d.gx},${d.gy}`); assert.ok(!o || o === 'plaza', `${s.name}: ${l.id}'s door is inside ${o}`); }
        const beside = d.gx >= l.gx - 1 && d.gx <= l.gx + l.size && d.gy >= l.gy - 1 && d.gy <= l.gy + l.size;
        assert.ok(beside, `${s.name}: ${l.id}'s door is not beside it`);
        assert.ok(Number.isFinite(g.dist[l.door!]) && g.street[l.door!] === 1);
        // follow the street to the square
        let k = l.door!, n = 0;
        while (g.prev[k] >= 0 && n++ < 5000) { assert.equal(g.street[k], 1); k = g.prev[k]; }
        const sq = p.lots.find((x) => x.kind === 'plaza')!, end = cellOf(p, k);
        assert.ok(end.gx >= sq.gx && end.gx < sq.gx + 2 && end.gy >= sq.gy && end.gy < sq.gy + 2, `${s.name}: ${l.id}'s street does not reach the square`);
      }
    }
  }
});

test('walks follow the streets step by step, from the home door to the day\'s door or land', () => {
  let walks = 0;
  for (const seed of [501, 504]) {
    const w = world(seed, 40);
    for (const s of big(w)) {
      const p = townPlan(w, s), g = p.grid;
      const lot = new Map(p.lots.map((l) => [l.id, l]));
      for (const f of p.people) {
        if (!f.walk) continue;
        walks++;
        assert.equal(f.walk[0], lot.get(f.home!)!.door, 'a walk starts at the home door');
        const last = cellOf(p, f.walk[f.walk.length - 1]);
        if (f.tile !== undefined) {
          const tx = (f.tile % w.T.W) - p.cx, ty = ((f.tile / w.T.W) | 0) - p.cy;
          assert.ok(Math.floor(last.gx / CELLS) === tx && Math.floor(last.gy / CELLS) === ty, 'a field walk ends on the field');
        } else {
          const to = lot.get(f.lot!)!;
          assert.equal(f.walk[f.walk.length - 1], to.kind === 'plaza' ? (to.gy + 1 + g.off) * g.span + to.gx + 1 + g.off : to.door, 'a walk ends at the door of the day\'s place');
        }
        for (let i = 0; i < f.walk.length; i++) {
          const c = cellOf(p, f.walk[i]);
          const owner = p.byCell.get(`${c.gx},${c.gy}`);
          assert.ok(!owner || owner === 'plaza', `walk passes through ${owner}`);
          assert.equal(g.street[f.walk[i]], 1);
          if (i) { const b = cellOf(p, f.walk[i - 1]); assert.equal(Math.abs(c.gx - b.gx) + Math.abs(c.gy - b.gy), 1, 'a walk jumps'); }
        }
      }
    }
  }
  assert.ok(walks > 100, `only ${walks} walks`);
});

test('the layout follows the land: lots take gentler ground than placing by distance alone', () => {
  // the old layout took the nearest free land cells; compare the cells the plan uses with as many nearest cells
  let planSlope = 0, nearSlope = 0, planRoad = 0, nearRoad = 0, n = 0;
  for (const seed of [501, 504, 11, 777]) {
    const w = world(seed, 40);
    for (const s of big(w, 6)) {
      const p = townPlan(w, s), g = p.grid;
      const at = (gx: number, gy: number) => (gy + g.off) * g.span + gx + g.off;
      const roadside = (gx: number, gy: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const x = gx + dx, y = gy + dy; return x >= -g.off && y >= -g.off && x < g.span - g.off && y < g.span - g.off && (g.line[at(x, y)] & 1) === 1 && g.line[at(x, y)] !== 255; });
      const used = [...p.byCell.keys()].map((k) => k.split(',').map(Number));
      const open: [number, number, number][] = [];
      for (let gy = -g.off; gy < g.span - g.off; gy++) for (let gx = -g.off; gx < g.span - g.off; gx++) if (g.line[at(gx, gy)] === 0) open.push([gx, gy, Math.hypot(gx + 0.5 - 1.5, gy + 0.5 - 1.5)]);
      open.sort((a, b) => a[2] - b[2]);
      const near = open.slice(0, used.length);
      for (const [gx, gy] of used) { planSlope += g.slope[at(gx, gy)]; planRoad += roadside(gx, gy) ? 1 : 0; }
      for (const [gx, gy] of near) { nearSlope += g.slope[at(gx, gy)]; nearRoad += roadside(gx, gy) ? 1 : 0; }
      n += used.length;
    }
  }
  console.log(`  lot cells: mean slope ${(planSlope / n).toFixed(4)} against ${(nearSlope / n).toFixed(4)} by distance (roadside ${((planRoad / n) * 100).toFixed(0)}% against ${((nearRoad / n) * 100).toFixed(0)}%)`);
  assert.ok(planSlope < nearSlope * 0.85, 'lots are not markedly gentler than the nearest cells');
});

test('the roads and rivers the view draws are the world\'s own', () => {
  const w = world(504, 40);
  for (const s of big(w)) {
    const p = townPlan(w, s);
    for (let ty = -p.R; ty <= p.R; ty++) for (let tx = -p.R; tx <= p.R; tx++) {
      const x = p.cx + tx, y = p.cy + ty;
      if (!w.T.inb(x, y)) continue;
      const i = w.T.idx(x, y), L = linksOf(w, x, y, p.cx, p.cy);
      assert.equal(L.isRiver, !!w.T.river[i] && w.T.biome[i] > 1);
      assert.ok(tileSlope(w, x, y) >= 0);
    }
  }
});

test('a day in the town: out at work by midday, home and indoors by night, never a jump along the way', () => {
  const w = world(504, 40);
  const before = stateHash(w);
  const v = new TownView({ getContext: () => ({}) } as unknown as HTMLCanvasElement, w);
  let walkers = 0;
  for (const s of big(w)) {
    const p = townPlan(w, s);
    const lot = new Map(p.lots.map((l) => [l.id, l]));
    for (const f of p.people) {
      const noon = v.placeAt(p, f, 12, lot)!, night = v.placeAt(p, f, 2, lot)!;
      if (f.doing === 'sick at home') { assert.ok(!noon.out && !night.out); continue; }
      if (f.doing === 'in the stocks' || !f.home) { assert.ok(noon.out && night.out); continue; }
      assert.ok(noon.out && !noon.walking, `${f.id} (${f.doing}) is not out at midday`);
      assert.ok(!night.out, `${f.id} is out at night`);
      const day = v.daySpot(p, f, lot)!;
      assert.ok(Math.hypot(noon.gx - day.gx, noon.gy - day.gy) < 1e-9, 'at midday they are where the plan puts them');
      if (!f.walk) continue;
      walkers++;
      // through the whole day, in small steps: nobody moves faster than walking pace
      let prev = v.placeAt(p, f, 0, lot)!, moved = false;
      for (let h = 0.01; h <= 24.0001; h += 0.01) {
        const at = v.placeAt(p, f, h, lot)!;
        const d = Math.hypot(at.gx - prev.gx, at.gy - prev.gy);
        assert.ok(d <= 9 * 0.01 * 1.01 + 1e-9, `${f.id} jumps ${d.toFixed(2)} cells at ${h.toFixed(2)}h`);
        if (at.walking) moved = true;
        if (at.walking) { // on the way they are on one of their walk's cells, or stepping between their door and their spot
          const onWalk: boolean = f.walk.some((k) => { const c = v.cellXY(p, k); return Math.abs(c.gx - at.gx) <= 0.5 + 1e-9 && Math.abs(c.gy - at.gy) <= 0.5 + 1e-9; });
          const ends: { gx: number; gy: number }[] = [v.spotAt(lot.get(f.home!)!, f.id), day, v.cellXY(p, f.walk[0]), v.cellXY(p, f.walk[f.walk.length - 1])];
          assert.ok(onWalk || ends.some((e: { gx: number; gy: number }) => Math.hypot(e.gx - at.gx, e.gy - at.gy) < 2.2), `${f.id} strays from the streets at ${h.toFixed(2)}h`);
        }
        prev = at;
      }
      assert.ok(moved);
    }
  }
  assert.ok(walkers > 30, `only ${walkers} walkers`);
  assert.equal(stateHash(w), before, 'drawing the town changed the world');
});
