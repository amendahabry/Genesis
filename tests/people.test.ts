import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run, stateHash, checkInvariants } from './helpers';
import { biography, familyTree } from '../src/sim/biography';
import { DAYS_PER_YEAR } from '../src/sim/types';
import { serializeWorld, deserializeWorld } from '../src/sim/serialize';

const w = run(smallWorld(9090), DAYS_PER_YEAR * 60);

test('every adult has a temperament-shaped fear, love and lifelong ambition', () => {
  const adults = w.citizens.filter((c) => c.prof !== 'child');
  assert.ok(adults.length > 50);
  for (const c of adults) {
    assert.ok(c.ambition, `citizen ${c.id} has no ambition`);
    assert.ok(c.fear && c.likes, `citizen ${c.id} lacks fear/likes`);
  }
  // ambitions are varied, not one-size-fits-all
  assert.ok(new Set(adults.map((c) => c.ambition!.k)).size >= 6);
  // some dreams come true over a lifetime, and careers are recognised
  assert.ok(adults.some((c) => c.ambition!.done) || Array.from(w.archive.values()).some((a) => a.ambition?.done));
  assert.ok(adults.some((c) => c.rank > 0));
});

test('crimes are recorded against real people and sentences are carried out', () => {
  for (const e of w.ext.crimeLog) {
    assert.ok(w.cById.has(e.who) || w.archive.has(e.who), `unknown offender ${e.who}`);
    assert.ok(e.t <= w.tick);
  }
  for (const c of w.citizens) if (c.jailUntil > w.tick) assert.equal(c.trip, undefined, 'prisoners do not trade');
  assert.deepEqual(checkInvariants(w), []);
});

test('reading biographies and family trees never changes the world', () => {
  const before = stateHash(w);
  const ids = [...w.citizens.slice(0, 40).map((c) => c.id), ...Array.from(w.archive.keys()).slice(0, 40)];
  for (const id of ids) { biography(w, id); familyTree(w, id); }
  assert.equal(stateHash(w), before);
});

test('biographies only tell what was recorded', () => {
  const someone = w.citizens.filter((c) => c.hist.some((h) => h.k === 'married')).sort((a, b) => b.renown - a.renown)[0];
  assert.ok(someone);
  const bio = biography(w, someone.id).join(' ');
  const spouseLine = someone.hist.find((h) => h.k === 'married' && h.txt.startsWith('Married'))!;
  assert.ok(bio.includes(spouseLine.txt.replace(/^Married /, '')), 'the recorded marriage is told');
  // every "In Year N" claim refers to a year in which this person has a recorded event
  const years = new Set(someone.hist.map((h) => Math.floor(h.t / DAYS_PER_YEAR) + 1));
  for (const m of bio.matchAll(/(?:In|By) Year (\d+)/g)) assert.ok(years.has(+m[1]), `year ${m[1]} not in the record`);
});

test('family trees link both ways', () => {
  const child = w.citizens.find((c) => c.parents.length === 2)!;
  const t = familyTree(w, child.parents[0]);
  assert.ok(t.down[0].some((g) => g.kids.some((k) => k.id === child.id)));
  const up = familyTree(w, child.id);
  assert.ok(up.up[0].some((p) => p.id === child.parents[0]));
});

test('individual state survives save and load', () => {
  const w2 = deserializeWorld(serializeWorld(w));
  for (const c of w.citizens.slice(0, 60)) {
    const d = w2.cById.get(c.id)!;
    assert.deepEqual([d.fear, d.likes, d.ambition, d.edu, d.rank, d.estate, d.crimes, d.jailUntil], [c.fear, c.likes, c.ambition, c.edu, c.rank, c.estate, c.crimes, c.jailUntil]);
  }
  assert.deepEqual(w2.ext.crimeLog, w.ext.crimeLog);
});

test('a prophet\'s founding line reads as prose and keeps the remembered event', async () => {
  const { afterClause } = await import('../src/sim/society');
  const cases: [string, string][] = [
    ['Lived through the famine in Ashford', 'living through the famine in Ashford'],
    ['Survived the great flood at Ford', 'surviving the great flood at Ford'],
    ['Fell ill with the Red Cough', 'falling ill with the Red Cough'],
    ['Mourned Aria (fell in battle at Ford)', 'mourning Aria'],
    ['Aria was killed by Bel Dun', 'Aria was killed by Bel Dun'],
    ['The Varish attacked our people', 'the Varish attacked their people'],
    ['Our uprising in Ford was crushed', 'their uprising in Ford was crushed'],
    ['Robbed of the throne by Bel Dun', 'being robbed of the throne by Bel Dun'],
    ['Was turned down by Aria', 'being turned down by Aria'],
    ['Caravan robbed near Ford by Bel Dun', 'their caravan was robbed near Ford by Bel Dun'],
    ['Defeat at Ford', 'the defeat at Ford'],
    ['Never managed to found a town', 'never managing to found a town'],
  ];
  for (const [mem, want] of cases) assert.equal(afterClause(mem), want);
  // In a real run, no founding line uses the remembered sentence's own past-tense verb after "after".
  const lines = [...w.chronicle, ...w.events].filter((e) => /proclaimed/.test(e.txt) && /, after /.test(e.txt));
  for (const e of lines) assert.doesNotMatch(e.txt, /, after (lived|endured|survived|fell|fled|saw|suffered|began|mourned|was |beaten|robbed|exiled|imprisoned)\b/i, e.txt);
});
