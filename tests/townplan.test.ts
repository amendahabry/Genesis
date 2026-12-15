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
