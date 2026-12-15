import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run } from './helpers';
import { storageCap } from '../src/sim/finance';
import { DAYS_PER_SEASON } from '../src/sim/types';

test('food stores stay within storage capacity (no endless hoarding)', () => {
  const w = run(smallWorld(808), 120 * 40);
  for (const s of w.settlements) {
    const cap = storageCap(w, s);
    assert.ok(s.stock.food <= cap * 1.25 + 30, `${s.name}: food ${s.stock.food.toFixed(0)} > cap ${cap.toFixed(0)}`);
  }
  let food = 0;
  for (const s of w.settlements) food += s.stock.food;
  assert.ok(food / Math.max(1, w.citizens.length) < 40, `food per person ${(food / w.citizens.length).toFixed(1)}`);
});

test('happiness is not permanently saturated', () => {
  const w = run(smallWorld(909), 120 * 40);
  const avg = w.citizens.reduce((a, c) => a + c.happy, 0) / w.citizens.length;
  assert.ok(avg > 0.3 && avg < 0.72, `average happiness ${avg.toFixed(2)}`);
});

test('the treasury ledger accounts for every coin', () => {
  const w = run(smallWorld(1212), 120 * 10);
  // stop on the last day of a season, then compare a full season of books with treasury changes
  while (w.tick % DAYS_PER_SEASON !== DAYS_PER_SEASON - 1) w.step();
  const before = new Map(w.settlements.map((s) => [s.id, s.treasury]));
  for (let i = 0; i < DAYS_PER_SEASON; i++) w.step();
  let checked = 0;
  for (const s of w.settlements) {
    const t0 = before.get(s.id);
    if (t0 === undefined || w.tick - s.founded < DAYS_PER_SEASON) continue;
    const booked = Object.values(s.ledger ?? {}).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(s.treasury - t0 - booked) < 1e-6 * Math.max(1, Math.abs(booked)) + 1e-6, `${s.name}: treasury moved ${(s.treasury - t0).toFixed(3)} but ledger says ${booked.toFixed(3)}`);
    checked++;
  }
  assert.ok(checked > 0);
});
