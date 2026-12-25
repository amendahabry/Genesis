// The Embodied World, Phase 9: seamless observation. What a settlement's and a life's panels say is read from the
// world as it is, and reading it changes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { TownPresence } from '../src/sim/presence';
import { lifeNow, lifeSheet, townNow, townSheet, when } from '../src/ui/observe';
import { run, stateHash } from './helpers';

const town = (): World => createWorld({ name: 'Here', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true });
let shared: World | undefined;
const lived = () => (shared ??= run(town(), 40));

test('a settlement now: who is about, what they do, the talks and the hour', () => {
  const w = lived(), M = w.ext.mind!, s = w.sById.get(M.set)!, before = stateHash(w);
  const P = new TownPresence(), poses = P.poses(w, s, 10);
  assert.ok(poses.size > 5, 'the thinking town has its people placed');
  // as the 3D town draws them: here, a pose's cell taken as tiles about the town (the panel needs only distances)
  const pos = (id: number) => { const p = poses.get(id); return p && { x: p.x / 3, y: p.y / 3 }; };
  const someone = [...poses.values()].find((p) => !p.inside)!;
  const talks = [{ key: 'c999999', ids: [someone.id] }];
  const n = townNow(w, s.id, { hour: 10, poses, pos, talks, weather: 'the sky is clear', within: 1e6 })!;
  assert.equal(n.name, s.name);
  assert.ok(n.thinking);
  assert.equal(n.people.length + n.inside, [...poses.values()].filter((p) => p.inside || w.cById.has(p.id)).length, 'everyone the day covers is about or indoors');
  for (let i = 1; i < n.people.length; i++) assert.ok(n.people[i].d >= n.people[i - 1].d, 'the nearest first');
  assert.ok(n.people.every((p) => p.doing.length > 0), 'each is doing something');
  assert.ok(n.people.find((p) => p.id === someone.id)?.talking, 'those in a talk are marked');
  const html = townSheet(townNow(w, s.id, { hour: 10, at: pos(someone.id), poses, pos, talks, weather: 'the sky is clear' })!, someone.id);
  assert.match(html, new RegExp(s.name));
  assert.match(html, /10:00/);
  assert.match(html, /The sky is clear\./);
  assert.match(html, /data-listen="c999999"/);
  assert.match(html, new RegExp(`data-cit="${someone.id}" class="on"`));
  // within a radius: only those near
  const near = townNow(w, s.id, { hour: 10, at: pos(someone.id)!, poses, pos, within: 30 })!;
  assert.ok(near.people.length < n.people.length && near.people.every((p) => p.d <= 30) && near.people[0].d < 1);
  // a town no one thinks in: told from the simulation
  const other = w.settlements.find((x) => x.id !== s.id && (x._res?.length ?? 0) > 0)!;
  const o = townNow(w, other.id, { within: 1e6 })!;
  assert.ok(!o.thinking && o.people.length === other._res!.length && o.hour === undefined);
  assert.doesNotMatch(townSheet(o), /Talks under way|T speak/);
  assert.equal(townNow(w, -5, {}), undefined);
  assert.equal(stateHash(w), before, 'looking changes nothing');
});

test('a life now: their day, their talks, their people and what happened to them', () => {
  const w = lived(), M = w.ext.mind!, before = stateHash(w);
  // someone who has talked and has a day laid
  const m = M.minds.find((x) => x.life?.day.t === w.tick && M.convs.some((v) => v.a === x.id || v.b === x.id) && w.cById.has(x.id))!;
  assert.ok(m, 'a thinking person with a day and a talk');
  const c = w.cById.get(m.id)!;
  const n = lifeNow(w, m.id, 10)!;
  assert.equal(n.name, c.name);
  assert.ok(n.day.length > 2 && n.day.filter((d) => d.cur).length === 1, 'their day, with the hour now marked');
  const cur = n.day.find((d) => d.cur)!;
  assert.ok(cur.h <= 10 && n.day.every((d) => !(d.h > cur.h && d.h <= 10)), 'the slot now is the last begun');
  assert.equal(n.now, cur.txt, 'without a pose, what they do now is their day’s');
  assert.ok(n.talks.length > 0 && n.talks.length <= 4);
  const conv = M.convs.find((v) => v.id === n.talks[0].id)!;
  assert.ok(conv.a === m.id || conv.b === m.id || conv.more?.includes(m.id));
  for (let i = 1; i < n.talks.length; i++) assert.ok(n.talks[i].id < n.talks[i - 1].id, 'the latest first');
  assert.ok(n.people.length > 0 && n.people.every((p) => w.cById.has(p.id) && p.id !== m.id));
  const kin = [c.spouse, ...c.parents, ...c.children].filter((x) => x !== undefined && x >= 0 && w.cById.has(x));
  if (kin.length) assert.ok(kin.includes(n.people[0].id), 'family first');
  assert.ok(n.lately.length > 0, 'something has happened to them');
  // with a pose: what presence has them doing
  const s = w.sById.get(M.set)!, poses = new TownPresence().poses(w, s, 10), p = poses.get(m.id);
  if (p) { const q = lifeNow(w, m.id, 10, p)!; assert.ok(q.now === p.doing || q.now?.startsWith('walking to')); }
  const html = lifeSheet(n, 'From behind');
  assert.match(html, /<ol class="obs-day">/);
  assert.match(html, /class="cur"/);
  assert.match(html, new RegExp(`data-conv="${n.talks[0].id}"`));
  assert.match(html, /F: through their eyes/);
  assert.equal(lifeNow(w, -1), undefined);
  assert.equal(stateHash(w), before, 'looking changes nothing');
});

test('when things happened, in words', () => {
  const w = { tick: 1000 } as World;
  assert.equal(when(w, 1000), 'today');
  assert.equal(when(w, 999), 'yesterday');
  assert.equal(when(w, 990), '10 days ago');
  assert.match(when(w, 10), /^in year 1$/);
});
