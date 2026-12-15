import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run } from './helpers';
import { sanitize, defaults } from '../src/ui/settings';
import { musicMood, sfxFor } from '../src/ui/audio';
import { DAYS_PER_YEAR, type WorldEvent } from '../src/sim/types';

test('stored settings are made safe: bad values fall back, unknown keys are dropped', () => {
  const d = defaults();
  assert.deepEqual(sanitize(null), d);
  assert.deepEqual(sanitize('nonsense'), d);
  const s = sanitize({ volume: 3, musicVol: -1, sfxVol: 0.25, music: 'yes', autosaveMin: 7, startSpeed: 3, toured: true, evil: '<script>' });
  assert.equal(s.volume, 1);
  assert.equal(s.musicVol, 0);
  assert.equal(s.sfxVol, 0.25);
  assert.equal(s.music, d.music);
  assert.equal(s.autosaveMin, d.autosaveMin);
  assert.equal(s.startSpeed, 3);
  assert.equal(s.toured, true);
  assert.ok(!('evil' in s));
  assert.equal(sanitize({ volume: Number.NaN }).volume, d.volume);
});

test('the music follows the world: war darkens it and adds a drum, winter slows it, ages raise it', () => {
  assert.equal(musicMood(undefined).label, 'title');
  const w = run(smallWorld(11), DAYS_PER_YEAR * 20);
  const live = w.factions.filter((f) => !f.dead);
  for (const f of live) for (const k in f.relations) f.relations[k].state = 'peace';
  for (const s of w.settlements) s.famine = 0;
  w.tick = Math.floor(w.tick / DAYS_PER_YEAR) * DAYS_PER_YEAR + 40; // summer
  const calm = musicMood(w);
  assert.ok(calm.label === 'peace' || calm.label === 'unease', calm.label);
  assert.ok(!calm.drum);
  w.tick += 60; // winter
  const winter = musicMood(w);
  assert.equal(winter.label, 'winter');
  assert.ok(winter.beat > calm.beat && winter.density < calm.density);
  // a war between two living peoples
  const [a, b] = live;
  a.relations[b.id] = { ...(a.relations[b.id] ?? {}), state: 'war' } as never;
  const war = musicMood(w);
  assert.equal(war.label, 'war');
  assert.equal(war.mode, 'minor');
  assert.ok(war.drum && war.beat < calm.beat);
  a.relations[b.id].state = 'peace';
  // famine in most towns
  w.tick -= 60;
  for (const s of w.settlements) s.famine = 20;
  assert.equal(musicMood(w).label, 'famine');
  for (const s of w.settlements) s.famine = 0;
  // a later age is pitched higher
  const before = musicMood(w).root;
  assert.ok(before < 48 + 2 * 2, 'precondition: no people has reached the Iron Age yet');
  a.techs.push('iron');
  assert.equal(musicMood(w).root, 48 + 2 * 2);
  assert.ok(musicMood(w).root > before);
});

test('great events have sounds; lesser ones only for people you follow', () => {
  const ev = (cat: WorldEvent['cat'], imp: number, txt: string, cit?: number): WorldEvent => ({ id: 1, t: 0, cat, imp, txt, cit });
  assert.equal(sfxFor(ev('war', 5, 'The A declared war on the B.')), 'war');
  assert.equal(sfxFor(ev('war', 4, 'Battle of X: the A routed the defenders.')), 'battle');
  assert.equal(sfxFor(ev('death', 4, 'Chief of A died at 60: old age.')), 'toll');
  assert.equal(sfxFor(ev('discovery', 5, 'The A discovered Writing.')), 'discovery');
  assert.equal(sfxFor(ev('politics', 4, 'Conspirators moved… Coup in the A!')), 'uprising');
  assert.equal(sfxFor(ev('politics', 4, 'B becomes Chief of the A, succeeding C.')), 'crown');
  assert.equal(sfxFor(ev('politics', 4, 'The A held an election: B won.')), null);
  assert.equal(sfxFor(ev('death', 3, 'Someone died.')), null);
  assert.equal(sfxFor(ev('death', 2, 'Your friend died.', 7), new Set([7])), 'toll');
  assert.equal(sfxFor(ev('birth', 2, 'A child was born.', 7), new Set([7])), 'birth');
  assert.equal(sfxFor(ev('birth', 4, 'A prince was born.', 8), new Set([7])), null);
});
