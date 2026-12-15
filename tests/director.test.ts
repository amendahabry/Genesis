import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallWorld, run } from './helpers';
import { storyOf, storyFile, storyScript, beatsFrom, sceneOf, eventsBetween, statAt, spoken, worldScene, STORY_FORMAT } from '../src/sim/director';
import { serializeWorld } from '../src/sim/serialize';
import { DAYS_PER_YEAR } from '../src/sim/types';

const world = (seed: number, years = 50) => run(smallWorld(seed), DAYS_PER_YEAR * years);

test('every scene is made of recorded events, quoted word for word', () => {
  for (const seed of [11, 4242]) {
    const w = world(seed);
    const scenes = storyOf(w, 0, w.tick, 14);
    const events = scenes.filter((s) => s.kind === 'event');
    assert.ok(events.length >= 8, `only ${events.length} event scenes`);
    for (const s of events) {
      assert.equal(s.lines.length, s.events.length);
      s.events.forEach((id, i) => {
        const e = w.eventById(id);
        assert.ok(e, `scene ${s.id} cites event ${id}, which the world has no record of`);
        assert.equal(s.lines[i], e!.txt);
        assert.ok(s.narration.includes(spoken(e!.txt).replace(/[.!?…]$/, '')), `narration of ${s.id} leaves out or alters: ${e!.txt}`);
      });
      for (const c of s.why) {
        const e = w.eventById(c.id);
        assert.ok(e && e.txt === c.txt && e.t === c.t && e.t <= s.t, 'a cause that is not a recorded earlier event');
      }
      for (const p of s.cast) assert.ok(w.cById.has(p.id) || w.archive.has(p.id));
      // nothing in the narration but the opener, the events, their causes and the sampled context
      let rest = s.narration;
      for (const l of [...s.lines, ...s.why.map((c) => c.txt)]) rest = rest.replace(spoken(l).replace(/[.!?…]$/, ''), '');
      for (const c of s.context) rest = rest.replace(c, '');
      rest = rest.replace(/Earlier, in the \w+ of year \d+:/g, '').replace(/^(\w+ of year \d+\.|Year \d+, \w+\.)/, '');
      assert.match(rest, /^[\s.!?…]*$/, `words in the narration of ${s.id} that were not recorded: "${rest.trim()}"`);
    }
  }
});

test('context and the opening and closing come from statistics sampled at the time', () => {
  const w = world(11);
  const scenes = storyOf(w, DAYS_PER_YEAR * 10, w.tick, 12);
  const open = scenes[0], close = scenes[scenes.length - 1];
  assert.equal(open.kind, 'opening');
  assert.equal(close.kind, 'closing');
  const p0 = statAt(w, DAYS_PER_YEAR * 10)!, p1 = statAt(w, w.tick)!;
  assert.ok(open.lines[0].startsWith(`${p0.pop} people lived in ${p0.settlements} settlements`));
  assert.ok(close.lines.some((l) => l.includes(`from ${p0.pop} to ${p1.pop}`)) || p0.pop === p1.pop);
  for (const s of scenes) for (const c of s.context) {
    const m = c.match(/^The (.+) then counted (\d+) people\.$/);
    assert.ok(m, c);
    const e = w.eventById(s.events[s.events.length - 1])!;
    const lead = s.events.map((id) => w.eventById(id)!).find((x) => x.fac !== undefined && statAt(w, s.t)!.facPop[x.fac] === +m![2]);
    assert.ok(lead || e, c);
    assert.ok(lead, `"${c}" does not match the sampled population of the scene's realm`);
    if (m![1] !== 'realm') assert.ok(s.lines.join(' ').includes(m![1]), `"${m![1]}" is not a name the events use`);
  }
});

test('stories respect their span, stay in order, vary, and are deterministic', () => {
  const w = world(4242);
  const from = DAYS_PER_YEAR * 20, to = DAYS_PER_YEAR * 40;
  const a = storyOf(w, from, to, 10);
  const ev = a.filter((s) => s.kind === 'event');
  assert.ok(ev.length <= 10 && ev.length >= 5);
  for (const s of ev) assert.ok(s.t >= from && s.t <= to);
  for (let i = 1; i < a.length; i++) assert.ok(a[i].t >= a[i - 1].t, 'scenes out of order');
  const cats = new Set(ev.map((s) => s.category));
  assert.ok(cats.size >= 3, `only ${[...cats].join(', ')}`);
  assert.deepEqual(storyOf(w, from, to, 10), a);
  const w2 = world(4242);
  assert.equal(JSON.stringify(storyFile(w2, storyOf(w2, from, to, 10), 'history')), JSON.stringify(storyFile(w, a, 'history')));
});

test('a death and the succession it brings are one beat', () => {
  const w = world(11, 60);
  const beats = beatsFrom(eventsBetween(w, 0, w.tick));
  const succ = beats.filter((b) => b.events.some((e) => /succeeding/.test(e.txt)) && b.events.some((e) => e.cat === 'death'));
  assert.ok(succ.length >= 1, 'no ruler death grouped with its succession');
  for (const b of beats) {
    assert.ok(b.events.includes(b.lead));
    for (const e of b.events) assert.ok(Math.abs(e.t - b.lead.t) <= 8);
  }
  const s = sceneOf(w, succ[0]);
  assert.match(s.title, /Succession|A death/);
});

test('the story file has contiguous frame timings and a valid world code', () => {
  const w = world(11, 30);
  const st = storyFile(w, storyOf(w, 0, w.tick, 8), 'history', { fps: 30 });
  assert.equal(st.format, STORY_FORMAT);
  let at = 0;
  for (const s of st.scenes) {
    assert.equal(s.from, at);
    assert.equal(s.durationInFrames, Math.round(s.seconds * 30));
    assert.ok(s.seconds >= 5 && s.seconds <= 24);
    at += s.durationInFrames;
  }
  assert.equal(st.durationInFrames, at);
  assert.ok(st.world.code.length > 4);
  const script = storyScript(st);
  for (const s of st.scenes) assert.ok(script.includes(s.narration));
  JSON.parse(JSON.stringify(st));
});

test('telling the story changes nothing in the world', () => {
  const w = world(11, 30);
  const before = serializeWorld(w);
  storyFile(w, storyOf(w, 0, w.tick, 12), 'history');
  worldScene(w, w.tick, 'interlude');
  assert.equal(serializeWorld(w), before);
});
