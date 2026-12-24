import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { deliver, speakable, voiceOf, VOICES } from '../src/sim/voice';
import { run, stateHash } from './helpers';

const town = (): World => createWorld({ name: 'Voices', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true });
let shared: World | undefined;
const aged = () => (shared ??= run(town(), 600));

test('a voice is the same each time it is asked, after a save and load, and asking changes nothing', () => {
  const w = aged(), before = stateHash(w), people = w.citizens.slice(0, 80);
  const A = people.map((c) => voiceOf(w, c));
  assert.deepEqual(people.map((c) => voiceOf(w, c)), A);
  assert.equal(stateHash(w), before);
  const v = deserializeWorld(serializeWorld(w));
  assert.deepEqual(people.map((c) => voiceOf(v, v.cById.get(c.id)!).key), A.map((a) => a.key));
});

test('voices differ from person to person, and use only the engine voices of their sex', () => {
  const w = aged(), people = w.citizens.filter((c) => w.ageOf(c) >= 18).slice(0, 200);
  const keys = new Set(people.map((c) => voiceOf(w, c).key));
  assert.ok(keys.size >= people.length * 0.97, `${keys.size} voices for ${people.length} people`);
  // blends alone (timbre, before pace and pitch): still far more than the engine's stock voices
  const blends = new Set(people.map((c) => JSON.stringify(voiceOf(w, c).blend)));
  assert.ok(blends.size > 60, `${blends.size} blends`);
  for (const c of people) {
    const p = voiceOf(w, c), L: readonly string[] = c.sex === 0 ? VOICES.female : VOICES.male;
    assert.ok(p.blend.every(([v]) => L.includes(v)), `${c.name}: ${p.key}`);
    assert.notEqual(p.blend[0][0], p.blend[1][0]);
    assert.ok(Math.abs(p.blend[0][1] + p.blend[1][1] - 1) < 0.011);
  }
  console.log(`  ${keys.size} voices among ${people.length} adults, ${blends.size} blends of timbre`);
});

test('the people of one realm share an accent; the timbre stays a person’s own for life', () => {
  const w = aged(), by = new Map<number, Set<string>>();
  for (const c of w.citizens) { const s = by.get(c.faction) ?? new Set(); s.add(voiceOf(w, c).accent); by.set(c.faction, s); }
  for (const [, s] of by) assert.equal(s.size, 1);
  const c = w.citizens[0];
  assert.deepEqual(voiceOf(w, c, 6).blend, voiceOf(w, c, 70).blend, 'the same timbre at six and at seventy');
});

test('age is heard: children high and quick, a boy’s voice breaks, the old lower and slower', () => {
  const w = aged();
  const men = w.citizens.filter((c) => c.sex === 1).slice(0, 40), women = w.citizens.filter((c) => c.sex === 0).slice(0, 40);
  for (const c of [...men, ...women]) {
    const kid = voiceOf(w, c, 6), adult = voiceOf(w, c, 30), old = voiceOf(w, c, 78);
    assert.ok(kid.pitch > adult.pitch + 1.5, `${c.name}: child ${kid.pitch}, adult ${adult.pitch}`);
    assert.ok(kid.speed >= adult.speed, `${c.name}: child pace`);
    assert.ok(old.speed < adult.speed, `${c.name}: old pace ${old.speed} vs ${adult.speed}`);
    assert.ok(old.pitch < adult.pitch, `${c.name}: old pitch`);
  }
  for (const c of men) assert.ok(voiceOf(w, c, 14).pitch > voiceOf(w, c, 18).pitch, `${c.name}: the voice falls through the teens`);
});

test('how a line is meant changes its delivery; marks the engine reads badly are taken out', () => {
  const w = aged(), c = w.citizens[3];
  const agree = deliver(w, c, 'Yes, the rain will come.', 'agree'), doubt = deliver(w, c, 'Yes, the rain will come.', 'doubt');
  assert.ok(doubt.pauseMs > agree.pauseMs, 'a doubt is thought over first');
  assert.ok(doubt.speed < agree.speed, 'and said more slowly');
  const answer = deliver(w, c, 'The river.', 'say', 'Where did you go?'), plain = deliver(w, c, 'The river.', 'say', 'I went out.');
  assert.ok(answer.pauseMs > plain.pauseMs, 'an answer to a question waits a little longer');
  const grief = deliver(w, c, 'He is gone.', 'say', undefined, 'sorrow'), calm = deliver(w, c, 'He is gone.', 'say');
  assert.ok(grief.speed < calm.speed && grief.pitch < calm.pitch, 'grief is slower and lower');
  assert.equal(speakable('“The sky — it is tired,” she said. *sighs*'), 'The sky, it is tired, she said. sighs');
});

test('voices heard from further off are muffled more, and never below what speech needs', async () => {
  const { muffle, EARSHOT } = await import('../src/ui/voices');
  let prev = Infinity;
  for (const m of [0, 4, 8, 15, 25, EARSHOT, 100]) { const f = muffle(m); assert.ok(f <= prev && f >= 1200, `${m} m: ${f} Hz`); prev = f; }
  assert.equal(muffle(2), 20000, 'close by, every sound');
});
