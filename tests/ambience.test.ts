// The Embodied World, Phase 8: one weather, a household's hours, and the sound of the place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { weatherOf } from '../src/sim/mind/awaken';
import { FAR, NEAR, fieldWeather, townWeather, weatherHere } from '../src/sim/weather';
import { USUAL, decodeHours, householdHours, hoursCode, personHours, upAt } from '../src/sim/routine';
import { birdHour, place, soundscape, type Body, type Heard, type V3 } from '../src/ui/ambience';
import { townPlan } from '../src/sim/townplan';
import { serializeWorld } from '../src/sim/serialize';
import { run, stateHash } from './helpers';

const town = (): World => createWorld({ name: 'Here', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true });
let shared: World | undefined;
const lived = () => (shared ??= run(town(), 40));

test('one weather: in a town the 3D view shows the very day its people live by (weatherOf), every day', () => {
  const w = lived(), before = stateHash(w), txt = serializeWorld(w);
  const s = w.sById.get(w.ext.mind!.set)!;
  let wet = 0, dry = 0, storms = 0;
  for (let day = w.tick; day < w.tick + 120; day++) {
    const W = weatherOf(w, s, day), T = townWeather(w, s, day);
    assert.equal(T.fall > 0, W.fall, `day ${day}: rain shown exactly when they say it rains (${W.sky})`);
    assert.equal(T.snow, /snow/.test(W.sky), 'snow when they say snow is falling');
    assert.equal(T.storm > 0, /thunder/.test(W.sky), 'a storm when they speak of thunder');
    assert.equal(T.wind, /still/.test(W.wind) ? 0.1 : /breeze/.test(W.wind) ? 0.5 : 1, 'the wind they say blows');
    if (W.fall) wet++; else dry++;
    if (T.storm) storms++;
  }
  assert.ok(wet > 5 && dry > 30, `both rainy and dry days come (${wet} wet, ${dry} dry, ${storms} with thunder)`);
  // today, at the town and about it: its day; far away, the rain field's
  const today = townWeather(w, s), here = weatherHere(w, s.x, s.y, false);
  assert.equal(here.town, s.id);
  assert.equal(here.fall, today.fall);
  assert.match(here.words!, /sky|rain|snow|clouds/);
  const away = weatherHere(w, s.x + FAR + 40, s.y, false);
  if (!away.town) assert.deepEqual({ ...away }, fieldWeather(w.rainAt(s.x + FAR + 40, s.y), false));
  const edge = weatherHere(w, s.x + (NEAR + FAR) / 2, s.y, false);
  assert.ok(edge.fall >= Math.min(today.fall, fieldWeather(w.rainAt(s.x + (NEAR + FAR) / 2, s.y), false).fall) - 1e-9, 'between, a mix');
  assert.equal(stateHash(w), before, 'reading the weather changes nothing');
  assert.equal(serializeWorld(w), txt);
});

test('the rain field alone (away from towns): ordinary weather is dry, a wet spell rains, a storm thunders', () => {
  assert.equal(fieldWeather(1.0, false).fall, 0);
  assert.ok(fieldWeather(1.3, false).fall > 0.5 && fieldWeather(1.3, false).storm < 0.1);
  assert.ok(fieldWeather(1.5, false).storm > 0.8);
  assert.equal(fieldWeather(1.5, true).snow, true);
});

test('a household’s hours: its members’ own day (wake and sleep), the first up and the last to bed; dark when all are away', () => {
  const w = lived(), M = w.ext.mind!;
  const m = M.minds.find((x) => x.life && x.life.day.t === w.tick && x.life.day.slots.length)!;
  assert.ok(m, 'someone lives today');
  const c = w.cById.get(m.id)!, slots = m.life!.day.slots;
  const h = personHours(w, c);
  assert.equal(h.rise, slots.find((s) => s.k === 'wake')!.h);
  assert.equal(h.bed, slots.find((s) => s.k === 'sleep')!.h);
  // someone with no lived day keeps layDay's ranges
  const other = w.citizens.find((x) => !M.minds.some((y) => y.id === x.id) && x.prof !== 'child')!;
  const o = personHours(w, other);
  assert.ok(o.rise >= 5.5 && o.rise <= 8.8 && o.bed >= 21 && o.bed <= 21.8, JSON.stringify(o));
  // a household: earliest up, latest down
  const pair = [c.id, other.id], hh = householdHours(w, pair)!;
  assert.equal(hh.rise, Math.min(h.rise, o.rise));
  assert.equal(hh.bed, Math.max(h.bed, o.bed));
  assert.equal(householdHours(w, []), undefined);
  // the code the shaders read keeps the hours to a quarter
  for (const x of [USUAL, hh, { rise: 5.25, bed: 23.75 }, { rise: 7, bed: 25.5 }]) {
    const d = decodeHours(hoursCode(x))!;
    assert.ok(Math.abs(d.rise - x.rise) <= 0.125 && Math.abs(d.bed - x.bed) <= 0.125, `${JSON.stringify(x)} → ${JSON.stringify(d)}`);
  }
  assert.equal(hoursCode(undefined), 0);
  assert.equal(decodeHours(0), undefined);
  assert.ok(upAt(USUAL, 20) && !upAt(USUAL, 23) && !upAt(USUAL, 3) && upAt(USUAL, 7));
  assert.ok(upAt({ rise: 6, bed: 25 }, 0.5), 'past midnight for a late household');
  // every lot of the town has its hours, or none if no one of it sleeps at home
  const plan = townPlan(w, w.sById.get(M.set)!);
  const homes = plan.lots.filter((l) => l.residents.length);
  assert.ok(homes.length > 3 && homes.every((l) => householdHours(w, l.residents) !== undefined || l.residents.every((id) => { const x = w.cById.get(id); return !x || x.army !== undefined || x.migration !== undefined || !!x.trip; })));
});

// ─── the sound ─────────────────────────────────────────────────────────────
const still = { fall: 0, storm: 0, snow: false, wind: 0.1, cloud: 0.1 };
/** A listener at the origin facing −z (north), up +y: +x is to the right. */
const ear = (o: Partial<Heard> = {}): Heard => ({
  ear: [0, 1.6, 0], fwd: [0, 0, -1], up: [0, 1, 0], above: 1.6, hour: 10, season: 0, night: 0, weather: still, flash: 0, snowCover: 0, wet: 0, temp: 0.55,
  people: [], fires: [], forges: [], carts: [], wood: 0.5, game: 0.4, ...o,
});
const body = (id: number, at: V3, o: Partial<Body> = {}): Body => ({ id, at, act: 'stand', amt: 0, ph: 0, prof: 'farmer', child: false, ...o });

test('placed sounds: quieter with distance, to the side they are on, muffled further off', () => {
  const H = ear(), near = place(H, [2, 1.6, 0], 2, 40), far = place(H, [20, 1.6, 0], 2, 40), left = place(H, [-5, 1.6, 0], 2, 40), front = place(H, [0, 1.6, -5], 2, 40);
  assert.equal(near.level, 1);
  assert.ok(Math.abs(far.level - 0.1) < 0.01);
  assert.ok(near.pan > 0.9 && left.pan < -0.9 && Math.abs(front.pan) < 0.01);
  assert.ok(far.lp < near.lp);
  assert.equal(place(H, [50, 0, 0], 2, 40).level, 0, 'out of earshot');
});

test('footsteps from those walking (a step for each foot coming down, as drawn), tools from those at work by their trade', () => {
  const people = [
    body(1, [3, 0, 0], { act: 'walk', amt: 0.9, ph: 2 }),
    body(2, [0, 0, 30], { act: 'walk', amt: 0.9 }), // too far to hear a step
    body(3, [-4, 0, 2], { act: 'work', prof: 'woodcutter' }),
    body(4, [6, 0, 0], { act: 'work', prof: 'scholar' }), // works quietly
    body(5, [5, 0, 5], { act: 'work', prof: 'craftsman' }),
    body(6, [2, 0, 1], { act: 'walk', amt: 0.8, child: true, prof: 'child' }),
    body(7, [1, 0, 1], { act: 'sit' }), // sitting: no steps
  ];
  const m = soundscape(ear({ people }));
  assert.deepEqual(m.steps.map((s) => s.id).sort(), [1, 6]);
  assert.equal(m.steps.find((s) => s.id === 1)!.ph, 2, 'the stride’s phase passes through');
  assert.ok(m.steps.find((s) => s.id === 6)!.level < m.steps.find((s) => s.id === 1)!.level * 1.5, 'a child steps lightly');
  assert.deepEqual(m.tools.map((t) => [t.id, t.tool]).sort(), [[3, 'axe'], [5, 'hammer']]);
  assert.ok(m.tools.find((t) => t.id === 3)!.pan < 0, 'the woodcutter on the left is heard on the left');
  // the ground as drawn
  assert.equal(soundscape(ear({ people, snowCover: 0.8 })).steps[0].surface, 'snow');
  assert.equal(soundscape(ear({ people, wet: 0.7 })).steps[0].surface, 'wet');
  assert.equal(soundscape(ear({ people })).steps[0].surface, 'earth');
});

test('a murmur only where two or more stand together, from where they are; none for one alone or for passers-by', () => {
  assert.equal(soundscape(ear({ people: [body(1, [4, 0, 0], { act: 'talk' })] })).murmur, undefined, 'one alone');
  assert.equal(soundscape(ear({ people: [body(1, [4, 0, 0], { act: 'walk', amt: 1 }), body(2, [5, 0, 0], { act: 'walk', amt: 1 })] })).murmur, undefined, 'walking by');
  assert.equal(soundscape(ear({ people: [body(1, [4, 0, 0], { act: 'kneel' }), body(2, [5, 0, 0], { act: 'kneel' })] })).murmur, undefined, 'at prayer');
  const few = soundscape(ear({ people: [body(1, [8, 0, 0], { act: 'talk' }), body(2, [10, 0, 0], { act: 'eat' })] })).murmur!;
  assert.ok(few && few.n === 2 && few.pan > 0.9 && few.at[0] > 8 && few.at[0] < 10);
  const crowd = soundscape(ear({ people: Array.from({ length: 12 }, (_, i) => body(i, [8 + (i % 4), 0, (i >> 2) - 1], { act: i % 2 ? 'stand' : 'talk' })) })).murmur!;
  assert.ok(crowd.n === 12 && crowd.level > few.level, 'a market crowd is louder than two');
});

test('fire where a gathering has its fire; a forge only in the working day; carts where carts are', () => {
  const H = ear({ fires: [[3, 0, 3]], forges: [[10, 3, 0]], carts: [[0, 0, 20]] });
  const day = soundscape(H), night = soundscape({ ...H, hour: 22 });
  assert.ok(day.fire && day.fire.level > 0.2);
  assert.ok(day.forge && day.forge.level > 0.1);
  assert.equal(night.forge, undefined, 'the forge is cold at night');
  assert.ok(day.cart && day.cart.n === 1);
  assert.equal(soundscape(ear()).fire, undefined, 'no gathering, no fire');
});

test('birds by the hour, the season, the land and the weather; crickets and owls at night', () => {
  assert.ok(birdHour(6) > birdHour(12) && birdHour(12) > 0 && birdHour(2) < 0.01 && birdHour(19.2) > birdHour(15));
  const dawn = soundscape(ear({ hour: 6, night: 0.3 })).birds, noon = soundscape(ear({ hour: 12 })).birds, night = soundscape(ear({ hour: 1, night: 1 }));
  assert.ok(dawn > noon && noon > 0.05 && night.birds < 0.01);
  assert.ok(soundscape(ear({ hour: 12, season: 3 })).birds < noon * 0.2, 'few in winter');
  assert.ok(soundscape(ear({ hour: 12, wood: 0, game: 0 })).birds < noon, 'fewer on bare land');
  assert.ok(soundscape(ear({ hour: 12, weather: { ...still, fall: 1 } })).birds < noon * 0.15, 'silenced by rain');
  assert.ok(night.insects > 0.2 && soundscape(ear()).insects === 0, 'crickets at night, not by day');
  assert.equal(soundscape(ear({ hour: 1, night: 1, season: 3 })).insects, 0, 'none in winter');
  assert.equal(soundscape(ear({ hour: 1, night: 1, temp: 0.2 })).insects, 0, 'none where it is cold');
  assert.ok(night.owl > 0.3 && soundscape(ear({ hour: 1, night: 1, wood: 0 })).owl === 0, 'an owl where there are woods');
});

test('wind, rain, storm and snow from the weather; high above the land only the wind is heard', () => {
  const calm = soundscape(ear()), rain = soundscape(ear({ weather: { ...still, fall: 0.6, wind: 0.5 } })), storm = soundscape(ear({ weather: { fall: 1, storm: 1, snow: false, wind: 1, cloud: 1 } }));
  assert.equal(calm.rain, 0);
  assert.ok(rain.rain > 0.5 && rain.heavy === 0 && rain.wind > calm.wind);
  assert.ok(storm.heavy > 0.9 && storm.storm === 1 && storm.wind > rain.wind);
  const snow = soundscape(ear({ weather: { fall: 0.7, storm: 0, snow: true, wind: 0.3, cloud: 1 }, snowCover: 0.9 }));
  assert.equal(snow.rain, 0, 'snow falls quietly');
  assert.ok(snow.hush < 8000 && calm.hush > 17000, 'fresh snow hushes the town');
  assert.equal(snow.storm, 0, 'no thunder in snow');
  const high = soundscape(ear({ above: 800, people: [body(1, [1, 0, 0], { act: 'walk', amt: 1 })], fires: [[1, 0, 1]], weather: { ...still, fall: 0.8, wind: 0.8 } }));
  assert.equal(high.gate, 0);
  assert.ok(high.wind > 0.2 && high.rain === 0 && !high.fire && high.steps.length === 0 && high.birds === 0);
});

test('a river louder when wider and bright where it falls; the sea near its shore', () => {
  const small = soundscape(ear({ river: { at: [20, 0, 0], hw: 2, steep: 0.1 } })).river!, big = soundscape(ear({ river: { at: [20, 0, 0], hw: 10, steep: 1.6 } })).river!;
  assert.ok(small.level > 0 && big.level > small.level && big.bright > 0.9 && small.bright === 0);
  assert.equal(soundscape(ear({ river: { at: [300, 0, 0], hw: 5, steep: 0 } })).river, undefined);
  assert.ok(soundscape(ear({ sea: { at: [0, 0, -100] } })).sea!.level > 0.1);
});
