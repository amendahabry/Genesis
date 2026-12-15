import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, checkInvariants } from './helpers';
import { spendBudget, townBudget, governorBudget, BUDGET_LINES, reserveOf } from '../src/sim/budget';
import { DAYS_PER_YEAR } from '../src/sim/types';
import type { World } from '../src/sim/world';

const biggest = (w: World) => w.settlements.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0))[0];
const coins = (w: World) => w.citizens.reduce((a, c) => a + c.wealth, 0) + w.settlements.reduce((a, s) => a + s.treasury, 0);

test('spending moves coins to people and towns; none are created', () => {
  const w = run(smallWorld(101), DAYS_PER_YEAR * 20);
  const s = biggest(w);
  const f = w.fById.get(s.faction)!;
  s.treasury = reserveOf(w, s) + 2000;
  const before = coins(w);
  const spent = spendBudget(w, s, f, w.cById.get(s.leader));
  const total = BUDGET_LINES.reduce((a, k) => a + spent[k], 0);
  assert.ok(total > 0, 'nothing was spent from a large surplus');
  assert.ok(Math.abs(coins(w) - before) < 1e-6, `coins changed by ${coins(w) - before}`);
  assert.deepEqual(checkInvariants(w), []);
});

test('shares sum to one and respond to conditions', () => {
  const w = run(smallWorld(102), DAYS_PER_YEAR * 10);
  const s = biggest(w);
  const f = w.fById.get(s.faction)!;
  const calm = governorBudget(w, s, f, undefined);
  assert.ok(Math.abs(BUDGET_LINES.reduce((a, k) => a + calm[k], 0) - 1) < 1e-9);
  s.famine = 0.8;
  const hungry = governorBudget(w, s, f, undefined);
  assert.ok(hungry.relief > calm.relief + 0.2, 'famine did not raise relief');
});

test('a decree from the throne is followed as far as the town is loyal', async () => {
  const w = run(smallWorld(103), DAYS_PER_YEAR * 10);
  const s = biggest(w);
  const f = w.fById.get(s.faction)!;
  f.decree = { budget: { schools: 1 } };
  // a decree binds only while the player governs the realm (Ruler Mode)
  assert.ok(townBudget(w, s, f, undefined).schools < 0.95, 'a dormant decree was obeyed');
  const { takeThrone } = await import('../src/sim/ruler');
  w.ext.mode = 'ruler';
  assert.ok(takeThrone(w, f).ok);
  s.loyalty = 1;
  assert.ok(townBudget(w, s, f, undefined).schools > 0.95);
  s.loyalty = 0;
  const half = townBudget(w, s, f, undefined).schools;
  assert.ok(half > 0.3 && half < 0.8, `disloyal town followed ${half}`);
});

test('a funded school teaches more children', async () => {
  const { schooling } = await import('../src/sim/persona');
  const w = run(smallWorld(104), DAYS_PER_YEAR * 12);
  const s = biggest(w);
  const kid = w.citizens.find((c) => c.home === s.id && w.ageOf(c) >= 7)!;
  const trials = (fund: number) => {
    let n = 0;
    for (let k = 0; k < 4000; k++) { kid.edu = 0; s.schoolFund = fund; schooling(w, kid, s, 8); if (kid.edu > 0) n++; }
    return n;
  };
  const none = trials(0), funded = trials(1e6);
  assert.ok(funded > none * 1.2, `funded ${funded} vs unfunded ${none} advances in 4000 trials`);
});

test('festivals are spaced out, not thrown every season', () => {
  const w = run(smallWorld(105), DAYS_PER_YEAR * 40);
  const s = biggest(w);
  const f = w.fById.get(s.faction)!;
  f.decree = { budget: { festivals: 1 } }; // a ruler who wants nothing but feasts
  const held: number[] = [];
  let last = s.lastFestival;
  for (let day = 0; day < DAYS_PER_YEAR * 4; day++) {
    if (day % 30 === 0) s.treasury = reserveOf(w, s) + 5000;
    run(w, 1);
    if (s.lastFestival !== last) { held.push(s.lastFestival); last = s.lastFestival; }
  }
  assert.ok(held.length >= 1, 'no festival at all with a lavish budget');
  for (let i = 1; i < held.length; i++) assert.ok(held[i] - held[i - 1] >= DAYS_PER_YEAR, `festivals ${held[i] - held[i - 1]} days apart`);
  assert.ok(s.festivalFund <= Math.max(30, (s._res?.length ?? 0) * 3) * 2 + 1e-6, 'the festival earmark grew into a hoard');
});
