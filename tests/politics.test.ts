import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, checkInvariants } from './helpers';
import { createWorld } from '../src/sim/world';
import { DAYS_PER_YEAR, type WorldEvent } from '../src/sim/types';
import { govForm } from '../src/sim/politics';
import { holdElection, lawOf, dynastyOf, measureBlocs } from '../src/sim/statecraft';

const events: WorldEvent[] = [];
const w = createWorld({ name: 'Pol', seed: 33, width: 150, height: 96, tribes: 8, seaLevel: 0, disasterRate: 1, plagueRate: 1, fertility: 1 });
const log = w.log.bind(w);
(w as any).log = (...a: Parameters<typeof w.log>) => { const e = log(...a); events.push(e); return e; };
run(w, DAYS_PER_YEAR * 120);
const live = w.factions.filter((f) => !f.dead && (f._settlements?.length ?? 0) > 0);

test('every hereditary ruler has an open reign in their house', () => {
  let checked = 0;
  for (const f of live) {
    const r = w.cById.get(f.ruler);
    if (!r || govForm(f) === 'republic' || f.reignOf !== f.ruler) continue;
    const d = dynastyOf(w, r.dynasty);
    assert.ok(d, `ruler of ${f.name} has no house`);
    assert.ok(d.reigns.some((x) => x.ruler === r.id && x.faction === f.id && x.to === undefined), `no open reign for ${f.name}`);
    checked++;
  }
  assert.ok(checked > 0);
  // a house's reigns are in order and closed reigns end after they start
  for (const d of w.ext.dynasties) for (const r of d.reigns) if (r.to !== undefined) assert.ok(r.to >= r.from);
});

test('laws of succession fit the form of government', () => {
  for (const f of live) {
    const form = govForm(f), law = lawOf(f);
    if (form === 'republic') assert.equal(law, 'election', f.name);
    if (law === 'election') assert.equal(form, 'republic', f.name);
  }
});

test('power blocs are measured and add up', () => {
  measureBlocs(w);
  for (const f of live) {
    if (!f.blocs?.length) continue;
    const total = f.blocs.reduce((a, b) => a + b.power, 0);
    assert.ok(Math.abs(total - 1) < 1e-6, `${f.name} bloc power sums to ${total}`);
    for (const b of f.blocs) assert.ok(b.mood >= 0 && b.mood <= 1);
  }
});

test('politics emerges: wars, successions and intrigue happen, and big changes cite their causes', () => {
  const has = (re: RegExp) => events.filter((e) => re.test(e.txt));
  assert.ok(has(/declared war/).length > 0, 'no wars in 120 years');
  assert.ok(has(/becomes .* of the/).length > 0, 'no successions');
  // every cause cited anywhere points to a real event that came before it
  for (const e of events) for (const id of e.causes ?? []) {
    const c = w.eventById(id) ?? events.find((x) => x.id === id);
    assert.ok(c, `event ${e.id} cites missing cause ${id}`);
    assert.ok(c.t <= e.t, `cause after effect in "${e.txt}"`);
  }
  for (const e of has(/Coup in the|Civil war!/)) assert.ok((e.causes ?? []).length > 0, `uncaused: ${e.txt}`);
  assert.deepEqual(checkInvariants(w), []);
});

test('an election picks one of its candidates with a real vote count', () => {
  const f = live[0];
  const pool = w.citizens.filter((c) => c.faction === f.id && c.prof !== 'child' && c.home >= 0);
  const res = holdElection(w, f, pool, (c) => c.renown, false)!;
  assert.ok(res && pool.includes(res.winner));
  const pct = +res.how.match(/(\d+)%/)![1];
  assert.ok(pct > 0 && pct <= 100);
});
