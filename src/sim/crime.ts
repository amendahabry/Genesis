// ─── Crime and justice ──────────────────────────────────────────────────────
// Crime comes from motive (poverty, hunger, envy, a criminal past) meeting
// opportunity (wealthy neighbours, caravans) and failing to be deterred
// (guards, written law, a harsh governor). Sentences depend on who judges:
// the governor's temperament and the culture's traditions. Consequences
// follow the offender: notoriety, prison, exile, the gallows, a family's shame.

import { clamp } from '../core/util';
import type { World } from './world';
import type { Citizen, Settlement } from './types';
import { adjustRel } from './citizens';
import { book } from './finance';
import { relocate } from './society';

export type Crime = 'theft' | 'assault' | 'murder' | 'robbery';
const SEVERITY: Record<Crime, number> = { theft: 1, robbery: 1.6, assault: 1.8, murder: 4 };

export function inJail(w: World, c: Citizen) { return c.jailUntil > w.tick; }

/** Guards and laws: the share of crimes that end in an arrest here. */
export function policing(w: World, s: Settlement): number {
  const pop = Math.max(1, s._pop ?? 1);
  const guards = (s._soldiers ?? 0) / pop;
  const law = w.fxOf(s.faction).stability;
  return clamp(0.2 + guards * 4 + law * 0.8, 0.15, 0.85);
}

/** Would this person steal today? Called while thinking (every couple of weeks). */
export function considerCrime(w: World, c: Citizen, s: Settlement) {
  if (inJail(w, c) || c.prof === 'child') return;
  const t = c.traits;
  const avg = s.avgWealth ?? 20;
  const poverty = clamp(1 - c.wealth / (avg * 0.6 + 5), 0, 1);
  const envy = t.amb * clamp((avg - c.wealth) / (avg + 10), 0, 1);
  const motive = poverty * 0.5 + c.hunger * 0.8 + envy * 0.4 + Math.min(1, c.notoriety / 40) * 0.5 + (c.prof === 'idle' ? 0.15 : 0);
  const conscience = t.kind * 0.9 + t.pie * c.faith * 0.3;
  const drive = motive - conscience - policing(w, s) * 0.4;
  if (drive <= 0 || !w.rng.chance(drive * 0.25)) return;
  // pick a mark: someone visibly better off
  const res = s._res ?? [];
  let mark: Citizen | undefined;
  for (let k = 0; k < 6 && res.length; k++) {
    const o = res[Math.floor(w.rng.next() * res.length)];
    if (o !== c && o.prof !== 'child' && o.wealth > c.wealth * 2 + 10 && o.spouse !== c.id) { mark = o; break; }
  }
  if (mark) commitTheft(w, c, mark, s);
}

export function commitTheft(w: World, thief: Citizen, victim: Citizen, s: Settlement) {
  const taken = victim.wealth * w.rng.range(0.15, 0.35);
  victim.wealth -= taken;
  thief.wealth += taken;
  thief.crimes++;
  thief.notoriety = Math.min(100, thief.notoriety + 6);
  if (w.rng.chance(policing(w, s))) {
    adjustRel(victim, thief.id, -45);
    w.remember(victim, { k: 'robbed', v: -0.6, w: 0.7, who: thief.id, txt: `Robbed by ${thief.name} ${thief.surname}` });
    // stolen goods are returned when the thief is caught
    const back = Math.min(taken, thief.wealth);
    thief.wealth -= back; victim.wealth += back;
    judge(w, thief, s, 'theft', victim);
  }
}

/** Highway robbery of a caravan by a notorious local. */
export function caravanRobbery(w: World, merchant: Citizen, at: Settlement): boolean {
  const res = at._res ?? [];
  let bandit: Citizen | undefined;
  for (let k = 0; k < 5 && res.length; k++) {
    const o = res[Math.floor(w.rng.next() * res.length)];
    if (o.notoriety > 25 && !inJail(w, o) && o.prof !== 'child' && o.home === at.id) { bandit = o; break; }
  }
  if (!bandit || !w.rng.chance(0.35 * (1 - policing(w, at) * 0.6))) return false;
  const t = merchant.trip!;
  const value = t.qty * at.price[t.good];
  bandit.wealth += value * 0.6;
  bandit.crimes++;
  bandit.notoriety = Math.min(100, bandit.notoriety + 10);
  bandit.renown += 1;
  t.qty = 0;
  adjustRel(merchant, bandit.id, -60);
  w.remember(merchant, { k: 'robbed', v: -0.7, w: 0.8, who: bandit.id, set: at.id, txt: `Caravan robbed near ${at.name} by ${bandit.name} ${bandit.surname}` });
  const e = w.log('social', 2, `Bandits led by ${bandit.name} ${bandit.surname} robbed the caravan of ${merchant.name} ${merchant.surname} near ${at.name}.`, { cit: bandit.id, set: at.id });
  w.note(`set:${at.id}:banditry`, e);
  if (w.rng.chance(policing(w, at) * 0.7)) judge(w, bandit, at, 'robbery', merchant);
  return true;
}

/**
 * Sentence an offender. The judge is the settlement's governor; harshness comes
 * from their temperament and the people's traditions, mercy from kindness and
 * from written law (which favours fines and prison over the rope).
 */
export function judge(w: World, offender: Citizen, s: Settlement, crime: Crime, victim?: Citizen) {
  const f = w.fById.get(s.faction);
  const judgeC = w.cById.get(s.leader);
  const law = w.fxOf(s.faction).stability;
  const severity = SEVERITY[crime] + Math.min(3, (offender.crimes - 1) * 0.6) + offender.notoriety / 40;
  const harsh = 0.35 + (judgeC ? judgeC.traits.agg * 0.4 - judgeC.traits.kind * 0.35 : 0) + (f?.culture.tradition ?? 0.5) * 0.35 - law * 0.4;
  const score = severity * clamp(harsh, 0.1, 1.2);
  const r = w.rng;
  let sentence: string;
  offender.renown = Math.max(0, offender.renown - 4);
  offender.notoriety = Math.min(100, offender.notoriety + 8 + SEVERITY[crime] * 4);
  const shame = (txt: string) => {
    for (const id of [offender.spouse, ...offender.parents]) {
      const k = w.cById.get(id);
      if (k) { adjustRel(k, offender.id, -15); w.remember(k, { k: 'crime', v: -0.4, w: 0.5, who: offender.id, txt }); }
    }
  };
  const judgeName = judgeC ? `${judgeC.name} ${judgeC.surname}` : 'the elders';
  if (score > 2.6 && crime !== 'theft') {
    sentence = 'executed';
    w.log('social', 3, `${offender.name} ${offender.surname} was hanged in ${s.name} for ${crime}, by order of ${judgeName}.`, { cit: offender.id, set: s.id });
    record(w, offender, crime, sentence, s);
    shame(`${offender.name} was executed for ${crime}`);
    w.kill(offender, `executed for ${crime} in ${s.name}`, { quiet: true, byFaction: s.faction });
    return;
  } else if (score > 1.7) {
    sentence = 'exiled';
    const dest = w.nearestSettlement(s.x, s.y, (x) => x !== s && x.faction !== s.faction && w.reachable(offender.faction, s.x, s.y, x.x, x.y))
      ?? w.nearestSettlement(s.x, s.y, (x) => x !== s && w.reachable(offender.faction, s.x, s.y, x.x, x.y));
    w.remember(offender, { k: 'exile', v: -0.8, w: 1, set: s.id, txt: `Exiled from ${s.name} for ${crime}` });
    w.hist(offender, `Exiled from ${s.name} for ${crime}`, 'crime');
    w.log('social', 2, `${offender.name} ${offender.surname} was exiled from ${s.name} for ${crime}.`, { cit: offender.id, set: s.id });
    record(w, offender, crime, sentence, s);
    if (dest) relocate(w, offender, dest, true);
  } else if (score > 0.9 || offender.wealth < 5) {
    const days = Math.round(20 + severity * 25 * r.range(0.7, 1.3));
    sentence = `${days} days in prison`;
    offender.jailUntil = w.tick + days;
    w.remember(offender, { k: 'jailed', v: -0.7, w: 0.9, set: s.id, txt: `Imprisoned in ${s.name} for ${crime}` });
    w.hist(offender, `Imprisoned for ${days} days for ${crime}`, 'crime');
    if (crime !== 'theft' || offender.crimes > 2) w.log('social', 2, `${offender.name} ${offender.surname} was imprisoned in ${s.name} for ${crime}.`, { cit: offender.id, set: s.id });
    record(w, offender, crime, sentence, s);
  } else {
    const fine = Math.min(offender.wealth, 8 * severity);
    offender.wealth -= fine;
    s.treasury += fine;
    book(s, 'ransom', fine);
    sentence = `fined ${Math.round(fine)} coins`;
    w.hist(offender, `Fined for ${crime}`, 'crime');
    record(w, offender, crime, sentence, s);
  }
  shame(`${offender.name} was punished for ${crime}`);
  if (victim) w.remember(victim, { k: 'helped', v: 0.2, w: 0.3, who: judgeC?.id, txt: `Saw justice done against ${offender.name}` });
}

function record(w: World, c: Citizen, crime: string, sentence: string, s: Settlement) {
  const L = w.ext.crimeLog;
  L.push({ t: w.tick, who: c.id, crime, sentence, set: s.id });
  if (L.length > 600) L.splice(0, 100);
}

/** A killing outside a sanctioned duel is murder, if anyone saw it. */
export function murderTrial(w: World, killer: Citizen, s: Settlement, victimName: string, witnessed: number) {
  killer.crimes++;
  if (!w.rng.chance(witnessed)) return;
  w.hist(killer, `Tried for the killing of ${victimName}`, 'crime');
  judge(w, killer, s, 'murder');
}
