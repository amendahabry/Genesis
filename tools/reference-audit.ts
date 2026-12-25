// The Embodied World, Phase 10: the reference settlement, measured. A lived town of thinking people, run by the rules
// alone (no language model, no player), day after day; each of the qualities the spec asks of its inhabitants is
// measured from the real simulation and from presence (what the 3D town draws), not from anything made for the test.
//   npx tsx tools/reference-audit.ts [minds] [days] [seeds, comma-separated] [--json out.json]
import { createWorld, type World } from '../src/sim/world';
import { appearanceOf } from '../src/sim/appearance';
import { voiceOf } from '../src/sim/voice';
import { townPlan } from '../src/sim/townplan';
import { posesAt, presenceDay, ruleTalks, talksAt, type Stay } from '../src/sim/presence';
import { heldBents, weatherOf } from '../src/sim/mind/awaken';
import { talkers } from '../src/sim/mind/types';
import { writeFileSync } from 'node:fs';
import { PRESETS } from '../src/sim/worldcode';

const args = process.argv.slice(2), jsonAt = args.indexOf('--json'), json = jsonAt >= 0 ? args.splice(jsonAt, 2)[1] : undefined;
const minds = +(args[0] ?? 0) || 26, days = +(args[1] ?? 30), seeds = (args[2] ?? '42,7,1234').split(',').map(Number);
const TOWN = PRESETS.find((p) => p.id === 'town')!, WARM = +(process.env.WARM ?? TOWN.lived ?? 360);

export interface Audit {
  seed: number; town: string; pop: number; awake: number;
  looks: { distinct: number; of: number; nearTwins: number };
  voices: { distinct: number; of: number; sameBlend: number };
  places: { perPersonDay: number; threePlus: number; kinds: number };
  doing: { actsPerDay: number; wordsPerDay: number };
  talks: { perDay: number; placedPerDay: number; initiators: number; kinds: Record<string, number> };
  gatherings: { n: number; kinds: Record<string, number>; meanSize: number; inPlacePerDay: number; eveningGroups: number; biggest: number };
  interests: { withBent: number; bentSlotsPerDay: number; circles: number };
  reacts: { outWet: number; outDry: number; wetDays: number; mourners: number; deaths: number; turns: number; trials: number };
  alone: { firstTalks: number; lastTalks: number; player: boolean };
}

export function audit(seed: number, nMinds = minds, nDays = days): Audit {
  // the preset as the new-world dialog makes it (its default land size), met after its first year
  const w: World = createWorld({ name: 'Reference', seed, width: 176, height: 110, seaLevel: 0, plagueRate: 1, tribes: 5, fertility: 1, disasterRate: 1, ...TOWN.s, minds: nMinds } as never);
  for (let i = 0; i < WARM; i++) w.step();
  const M = w.ext.mind!, sid0 = M.set;
  const placesPP: number[] = [], three: number[] = [], kinds = new Set<string>(), actsDay: number[] = [], wordsDay: number[] = [];
  const talkDay: number[] = [], placedDay: number[] = [], inPlaceDay: number[] = [], bentDay: number[] = [], groupsDay: number[] = [];
  let biggest = 0;
  const trials0 = M.minds.reduce((a, m) => a + (m.trials?.length ?? 0), 0);
  const outWet: number[] = [], outDry: number[] = [];
  const initiators = new Set<number>(), convKinds: Record<string, number> = {};
  const convStart = M.convs.length ? M.convs[M.convs.length - 1].id : 0, gStart = (M.gatherings ?? []).length ? M.gatherings![M.gatherings!.length - 1].id : 0;
  const deaths0 = new Set(M.minds.filter((m) => w.cById.has(m.id)).map((m) => m.id));
  const turns0 = M.minds.reduce((a, m) => a + (m.life?.turns.length ?? 0), 0);
  let mourners = 0;
  for (let d = 0; d < nDays; d++) {
    w.step();
    const s = w.sById.get(M.set);
    if (!s) break;
    const awake = M.minds.filter((m) => m.awake && w.cById.get(m.id)?.home === M.set);
    const plan = townPlan(w, s), talks = talksAt(w, s.id, 12), day = presenceDay(w, plan, talks);
    const acts = new Set<string>(), words = new Set<string>();
    let outLeisure = 0, leisure = 0;
    for (const m of awake) {
      const it = day.who.get(m.id);
      if (!it) continue;
      const stays = it.legs.filter((l): l is Stay => l.k === 'stay');
      const keys = new Set(stays.map((l) => l.at.key));
      placesPP.push(keys.size); three.push(keys.size >= 3 ? 1 : 0);
      for (const l of stays) { kinds.add(l.at.name.replace(/^.*’s /, '’s ').replace(/^[A-Z]\w+ /, '')); acts.add(l.act); words.add(l.doing); }
      for (const l of stays) if (l.cause !== 'work' && l.cause !== 'sleep' && l.h1 - l.h0 > 0.2) { leisure += l.h1 - l.h0; if (!l.at.inside) outLeisure += l.h1 - l.h0; }
    }
    actsDay.push(acts.size); wordsDay.push(words.size);
    const wet = /rain|snow/.test(weatherOf(w, s).sky ?? '');
    (wet ? outWet : outDry).push(leisure ? outLeisure / leisure : 0);
    const today = M.convs.filter((v) => v.t === w.tick && v.set === M.set && v.kind !== 'player');
    talkDay.push(today.length); placedDay.push(ruleTalks(w, s.id).size + today.filter((v) => v.kind === 'own').length); inPlaceDay.push(day.inPlace?.length ?? 0);
    // people together out of doors in the evening, by the place they share (a doorstep meal, visitors, a circle, a talk)
    const groups = new Set<string>();
    for (let h = 17; h <= 21.5; h += 0.5) {
      const at = new Map<string, number>();
      for (const p of posesAt(day, h).values()) if (!p.inside && p.act !== 'walk' && p.act !== 'work' && p.with.length) at.set(p.place, (at.get(p.place) ?? 0) + 1);
      for (const [k, n] of at) if (n >= 3) { groups.add(k); biggest = Math.max(biggest, n); }
    }
    groupsDay.push(groups.size);
    for (const v of today) { initiators.add(v.a); convKinds[v.kind] = (convKinds[v.kind] ?? 0) + 1; }
    bentDay.push(awake.reduce((a, m) => a + (m.life?.day.t === w.tick ? m.life.day.slots.filter((x) => x.bent).length : 0), 0));
    mourners = Math.max(mourners, awake.filter((m) => m.mourn && m.mourn.until > w.tick).length);
  }
  const s = w.sById.get(M.set) ?? w.sById.get(sid0)!;
  const awake = M.minds.filter((m) => m.awake && w.cById.has(m.id)), people = awake.map((m) => w.cById.get(m.id)!);
  const looks = people.map((c) => appearanceOf(w, c)), voices = people.map((c) => voiceOf(w, c));
  // near twins: two who share their hair, its style, the cut and colour of their clothes and their headwear
  const sig = (a: ReturnType<typeof appearanceOf>) => `${a.sex}|${a.hair}|${a.hairStyle}|${JSON.stringify(a.clothes)}|${a.headwear}|${a.beard}`;
  const sigs = looks.map(sig), twins = sigs.filter((x, i) => sigs.indexOf(x) !== i).length;
  const blends = voices.map((v) => `${v.accent}|${v.blend.map(([n, k]) => `${n}:${k.toFixed(1)}`).join('+')}`), sameBlend = blends.filter((x, i) => blends.indexOf(x) !== i).length;
  const gs = (M.gatherings ?? []).filter((g) => g.id > gStart), gk: Record<string, number> = {};
  for (const g of gs) gk[g.k] = (gk[g.k] ?? 0) + 1;
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const convs = M.convs.filter((v) => v.id > convStart && v.set === M.set && v.kind !== 'player');
  const half = w.tick - Math.floor(nDays / 2);
  return {
    seed, town: s.name, pop: s._res?.length ?? 0, awake: awake.length,
    looks: { distinct: new Set(looks.map((a) => a.key)).size, of: looks.length, nearTwins: twins },
    voices: { distinct: new Set(voices.map((v) => v.key)).size, of: voices.length, sameBlend },
    places: { perPersonDay: mean(placesPP), threePlus: mean(three), kinds: kinds.size },
    doing: { actsPerDay: mean(actsDay), wordsPerDay: mean(wordsDay) },
    talks: { perDay: mean(talkDay), placedPerDay: mean(placedDay), initiators: initiators.size, kinds: convKinds },
    gatherings: { n: gs.length, kinds: gk, meanSize: mean(gs.map((g) => g.who.length)), inPlacePerDay: mean(inPlaceDay), eveningGroups: mean(groupsDay), biggest },
    interests: { withBent: awake.filter((m) => heldBents(m).length).length, bentSlotsPerDay: mean(bentDay), circles: (M.circles ?? []).length },
    reacts: { outWet: mean(outWet), outDry: mean(outDry), wetDays: outWet.length, mourners, deaths: [...deaths0].filter((id) => !w.cById.has(id)).length, turns: M.minds.reduce((a, m) => a + (m.life?.turns.length ?? 0), 0) - turns0, trials: M.minds.reduce((a, m) => a + (m.trials?.length ?? 0), 0) - trials0 },
    alone: { firstTalks: convs.filter((v) => v.t < half).length, lastTalks: convs.filter((v) => v.t >= half).length, player: !!w.ext.player || convs.some((v) => talkers(v).some((x) => x < 0)) },
  };
}

if (process.argv[1]?.endsWith('reference-audit.ts')) {
  const out: Audit[] = [];
  for (const seed of seeds) {
    const t0 = Date.now(), a = audit(seed);
    out.push(a);
    console.log(`\n── seed ${seed}: ${a.town}, ${a.pop} people, ${a.awake} thinking (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    console.log(`  looks     ${a.looks.distinct}/${a.looks.of} distinct, ${a.looks.nearTwins} near twins`);
    console.log(`  voices    ${a.voices.distinct}/${a.voices.of} distinct, ${a.voices.sameBlend} sharing a blend`);
    console.log(`  places    ${a.places.perPersonDay.toFixed(1)} a person a day, ${(a.places.threePlus * 100).toFixed(0)}% at 3 or more, ${a.places.kinds} kinds of place`);
    console.log(`  doing     ${a.doing.actsPerDay.toFixed(1)} postures, ${a.doing.wordsPerDay.toFixed(1)} different doings a day`);
    console.log(`  talks     ${a.talks.perDay.toFixed(2)} a day (${a.talks.placedPerDay.toFixed(2)} placed in the town), ${a.talks.initiators} began one;`, a.talks.kinds);
    console.log(`  gather    ${a.gatherings.n} in ${days} days, mean ${a.gatherings.meanSize.toFixed(1)} people;`, a.gatherings.kinds, `; ${a.gatherings.eveningGroups.toFixed(2)} groups of 3+ out of doors an evening (up to ${a.gatherings.biggest})`);
    console.log(`  interests ${a.interests.withBent}/${a.awake} with a bent, ${a.interests.bentSlotsPerDay.toFixed(1)} hours of the day given to one, ${a.interests.circles} circles`);
    console.log(`  reacts    leisure out of doors: ${(a.reacts.outDry * 100).toFixed(0)}% dry, ${(a.reacts.outWet * 100).toFixed(0)}% wet (${a.reacts.wetDays} wet days); ${a.reacts.deaths} deaths, up to ${a.reacts.mourners} mourning; ${a.reacts.turns} changes of habit, ${a.reacts.trials} things tried`);
    console.log(`  alone     talks first half ${a.alone.firstTalks}, second half ${a.alone.lastTalks}; player: ${a.alone.player}`);
  }
  if (json) writeFileSync(json, JSON.stringify(out, null, 1));
}
