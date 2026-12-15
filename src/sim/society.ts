import { clamp } from '../core/util';
import type { World } from './world';
import { type Citizen, type Migration, type Religion, type Settlement, DAYS_PER_SEASON, DAYS_PER_YEAR } from './types';
import { deityName, plagueName } from './names';
import { housingOf, hasB, setWorkTile } from './economy';
import { splinterFaction } from './politics';

// ─── moving between settlements ────────────────────────────────────────────
export function relocate(w: World, c: Citizen, dest: Settlement, walk: boolean) {
  setWorkTile(w, c, -1);
  // a home cannot be carried: it is sold for half its worth
  if (c.estate > 0 && dest.id !== c.home) { c.wealth += [0, 12, 45, 200][c.estate]; c.estate = c.estate >= 2 ? 1 : 0; }
  const changedFaction = c.faction !== dest.faction;
  c.home = dest.id;
  c.faction = dest.faction;
  c._s = dest;
  if (c.prof === 'soldier' || c.prof === 'scholar' || c.prof === 'priest' || c.prof === 'merchant') { c.prof = 'idle'; c.profSince = w.tick; }
  c.tx = dest.x + w.rng.range(-1, 1);
  c.ty = dest.y + w.rng.range(-1, 1);
  if (!walk) { /* still walks: positions update over the next days */ }
  if (changedFaction) w.hist(c, `Became a subject of the ${w.fById.get(dest.faction)?.name ?? 'unknown'}`);
}

// ─── settler expeditions ─────────────────────────────────────────────────────
export function findSite(w: World, ox: number, oy: number, faction: number, minR = 7, maxR = 32): { x: number; y: number; score: number } | undefined {
  const T = w.T;
  const r = w.rng;
  let best: { x: number; y: number; score: number } | undefined;
  for (let k = 0; k < 220; k++) {
    const ang = r.range(0, Math.PI * 2), d = r.range(minR, maxR);
    const x = Math.floor(ox + Math.cos(ang) * d), y = Math.floor(oy + Math.sin(ang) * d);
    if (x < 3 || y < 3 || x >= T.W - 3 || y >= T.H - 3) continue;
    const i = T.idx(x, y);
    if (!T.land(i) || T.owner[i] >= 0 || T.biome[i] === 13 || T.biome[i] === 11) continue;
    if (!w.reachable(faction, ox, oy, x + 0.5, y + 0.5)) continue;
    const near = w.nearestSettlement(x, y);
    if (near && Math.hypot(near.x - x, near.y - y) < 7) continue;
    let sc = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      if (!T.inb(x + dx, y + dy)) continue;
      const j = T.idx(x + dx, y + dy);
      if (T.owner[j] >= 0) sc -= 0.5;
      sc += T.fertMax[j] + T.fishAcc[j] * 0.6 + T.woodMax[j] * 0.2 + T.stone[j] * 0.1;
    }
    if (T.river[i]) sc += 3;
    sc -= d * 0.08;
    if (!best || sc > best.score) best = { x: x + 0.5, y: y + 0.5, score: sc };
  }
  return best && best.score > 12 ? best : undefined;
}

export function startMigration(w: World, leader: Citizen, s: Settlement) {
  const pop = s._pop ?? 0;
  if (pop < 18 && s.famine < 0.3) return;
  if (w.migrations.some((m) => m.from === s.id && w.tick - m.started < DAYS_PER_YEAR)) return;
  const f = w.fById.get(s.faction);
  if (!f || f.ruler === leader.id) return;
  const site = findSite(w, s.x, s.y, leader.faction);
  s.noSite = !site;
  if (!site) return;
  const r = w.rng;
  const maxAdults = r.int(4, Math.max(5, Math.min(16, Math.floor(pop * 0.25))));
  const adults = (s._res ?? []).filter((c) =>
    c !== leader && c.prof !== 'child' && c.prof !== 'elder' && c.army === undefined && !c.trip && c.migration === undefined && c.id !== f.ruler && c.id !== s.leader && c.id !== w.ext.player?.cit &&
    ((c.rel.get(leader.id) ?? 0) > 15 || (c.happy < 0.42 && c.traits.cur > 0.45) || c.id === leader.spouse));
  r.shuffle(adults);
  const chosen = new Set<Citizen>([leader]);
  for (const a of adults) {
    if (chosen.size >= maxAdults) break;
    chosen.add(a);
  }
  // families come along
  for (const a of Array.from(chosen)) {
    const sp = w.cById.get(a.spouse);
    if (sp && sp.home === s.id && sp.army === undefined && !sp.trip && sp.id !== f.ruler) chosen.add(sp);
    for (const kid of a.children) {
      const k = w.cById.get(kid);
      if (k && k.prof === 'child' && k.home === s.id) chosen.add(k);
    }
  }
  const adultsN = Array.from(chosen).filter((c) => c.prof !== 'child').length;
  if (adultsN < 4) return;
  let grudge = 0;
  for (const m of leader.mem) if (m.fac === f.id && m.v < 0) grudge += m.w;
  const dist = Math.hypot(site.x - s.x, site.y - s.y);
  const independent = (leader.traits.amb > 0.72 && r.chance(0.5)) || s.loyalty < 0.4 || grudge > 0.8 || (dist > 24 && r.chance(0.25 + f.culture.openness * 0.2)) || (leader.religion >= 0 && leader.religion !== f.religion && r.chance(0.6));
  let food = 0;
  for (const c of chosen) { food += c.food; c.food = 0; }
  const bought = Math.min(s.stock.food * 0.12, chosen.size * 12);
  s.stock.food -= bought;
  food += bought;
  const m: Migration = {
    id: w.id(), leader: leader.id, members: Array.from(chosen).map((c) => c.id), from: s.id, faction: s.faction,
    x: s.x, y: s.y, tx: site.x, ty: site.y, started: w.tick, food, reason: s.famine > 0.3 ? 'famine' : (s._pop ?? 0) > housingOf(w, s) ? 'overcrowding' : 'ambition', independent,
  };
  for (const c of chosen) {
    setWorkTile(w, c, -1);
    c.migration = m.id;
    c.home = -1;
    c._s = undefined;
    if (c.prof !== 'child' && c.prof !== 'elder') c.prof = 'idle';
  }
  w.migrations.push(m);
  w.hist(leader, `Led ${chosen.size} settlers out of ${s.name}`, 'moved');
  w.log('settlement', 3, `${leader.name} ${leader.surname} leads ${chosen.size} settlers out of ${s.name} (${m.reason}) to seek new land${independent ? ', swearing allegiance to no one' : ''}.`, { cit: leader.id, set: s.id, fac: s.faction });
}

function migrationTick(w: World) {
  for (let i = w.migrations.length - 1; i >= 0; i--) {
    const m = w.migrations[i];
    m.members = m.members.filter((id) => w.cById.has(id));
    if (!m.members.length) { w.migrations.splice(i, 1); continue; }
    if (!w.cById.has(m.leader)) {
      const adult = m.members.map((id) => w.cById.get(id)!).find((c) => c.prof !== 'child');
      m.leader = (adult ?? w.cById.get(m.members[0])!).id;
    }
    // travel
    const dx = m.tx - m.x, dy = m.ty - m.y, d = Math.hypot(dx, dy);
    const speed = 0.4;
    if (d > 0.6) { m.x += (dx / d) * Math.min(speed, d); m.y += (dy / d) * Math.min(speed, d); }
    // eat from the wagon
    for (let k = 0; k < m.members.length; k++) {
      const c = w.cById.get(m.members[k])!;
      const need = c.prof === 'child' ? 0.55 : 1;
      if (m.food >= need) { m.food -= need; c.hunger = Math.max(0, c.hunger - 0.05); }
      else {
        // forage on the road
        const T = w.T;
        const ti = T.idx(clamp(m.x | 0, 0, T.W - 1), clamp(m.y | 0, 0, T.H - 1));
        const forage = 0.6 * (0.3 + T.game[ti] * 0.6 + T.fishAcc[ti] * 0.4);
        c.hunger = clamp(c.hunger + (need - forage) * 0.09, 0, 1);
      }
      const ang = k * 2.4, rr = 0.3 + Math.sqrt(k) * 0.15;
      c.tx = m.x + Math.cos(ang) * rr;
      c.ty = m.y + Math.sin(ang) * rr;
    }
    if (d <= 0.6) settle(w, m, i);
    else if (w.tick - m.started > DAYS_PER_YEAR) settle(w, m, i, true);
  }
}

function settle(w: World, m: Migration, idx: number, giveUp = false) {
  const T = w.T;
  const x = Math.floor(m.x), y = Math.floor(m.y);
  const i = T.idx(clamp(x, 0, T.W - 1), clamp(y, 0, T.H - 1));
  const near = w.nearestSettlement(m.x, m.y);
  const ok = T.land(i) && (!near || Math.hypot(near.x - m.x, near.y - m.y) >= 5);
  const leader = w.cById.get(m.leader)!;
  const members = m.members.map((id) => w.cById.get(id)!).filter(Boolean);
  if (!ok) {
    const site = !giveUp ? findSite(w, m.x, m.y, m.faction, 3, 16) : undefined;
    if (site) { m.tx = site.x; m.ty = site.y; return; }
    // join the nearest town instead
    w.migrations.splice(idx, 1);
    const dest = near ?? w.nearestSettlement(m.x, m.y);
    for (const c of members) { c.migration = undefined; if (dest) relocate(w, c, dest, true); }
    if (dest) w.log('settlement', 2, `${leader.name}'s settlers gave up their search and joined ${dest.name}.`, { cit: leader.id, set: dest.id });
    return;
  }
  w.migrations.splice(idx, 1);
  let f = w.fById.get(m.faction);
  if (!f || f.dead) f = undefined;
  let parent = f ?? w.fById.get(leader.faction)!;
  if (m.independent || !f) f = splinterFaction(w, parent, leader, null);
  const s = w.foundSettlement(m.x, m.y, f, leader);
  s.stock.food = m.food + members.length * 15;
  s.stock.wood += 15;
  s.treasury = 25;
  s.religion = leader.religion;
  for (const c of members) {
    c.migration = undefined;
    c.home = s.id;
    c.faction = f.id;
    c._s = s;
    c.nextThink = w.tick + w.rng.int(1, 5);
    w.remember(c, { k: 'founded', v: 0.6, w: 0.9, set: s.id, txt: `Helped found ${s.name}` });
  }
  if (f.capital < 0 || !w.sById.has(f.capital)) f.capital = s.id;
  s.leader = leader.id;
  leader.renown += 25;
  w.hist(leader, `Founded ${s.name}`, 'found');
  if (m.independent || f.ruler === leader.id) {
    f.capital = s.id;
    if (f.ruler !== leader.id) f.reignHow = 'founder of the realm';
    f.ruler = leader.id;
    w.log('settlement', 4, `🏕️ ${leader.name} ${leader.surname} founded ${s.name}, birthplace of the ${f.name}.`, { cit: leader.id, set: s.id, fac: f.id });
  } else {
    leader.title = `Governor of ${s.name}`;
    w.log('settlement', 3, `🏕️ ${leader.name} ${leader.surname} founded ${s.name}, a new colony of the ${f.name}.`, { cit: leader.id, set: s.id, fac: f.id });
  }
  w.hist(f, `Founded ${s.name}`);
}

// ─── religion ────────────────────────────────────────────────────────────────
const GERUND: Record<string, string> = {
  Lived: 'living', Endured: 'enduring', Survived: 'surviving', Fell: 'falling', Fled: 'fleeing', Saw: 'seeing',
  Suffered: 'suffering', Began: 'beginning', Mourned: 'mourning', Witnessed: 'witnessing', Felt: 'feeling',
  Was: 'being', Beaten: 'being beaten', Robbed: 'being robbed', Exiled: 'being exiled', Imprisoned: 'being imprisoned',
  Dismissed: 'being dismissed', Called: 'being called', Converted: 'being converted', Never: 'never',
};
/**
 * Turns a remembered line, written in a person's own voice ("Lived through the famine in Ashford"),
 * into a clause that can follow "after" in a chronicle ("living through the famine in Ashford").
 * Only the wording changes: the remembered event is kept as it was recorded.
 */
export function afterClause(txt: string): string {
  let s = txt.replace(/ \([^)]*\)$/, '').replace(/\bour\b/g, 'their').replace(/^Our\b/, 'Their');
  if (s.startsWith('Never managed ')) return 'never managing ' + s.slice(14);
  if (s.startsWith('Caravan robbed ')) return 'their caravan was robbed ' + s.slice(15);
  if (s.startsWith('Defeat at ')) return 'the defeat at ' + s.slice(10);
  const sp = s.indexOf(' ');
  const first = sp < 0 ? s : s.slice(0, sp);
  if (GERUND[first]) return GERUND[first] + s.slice(first.length);
  if (/^(The|Their|A|An)\b/.test(first)) return first.toLowerCase() + s.slice(first.length);
  return s; // begins with a name: "Aria was killed by …"
}

export function maybeFoundReligion(w: World, c: Citizen, s: Settlement) {
  const t = c.traits;
  if (t.pie < 0.62 || t.cha < 0.45 || w.ageOf(c) < 20) return;
  if (c.religion >= 0 && c.faith > 0.4) return;
  let hardship = 0;
  for (const m of c.mem) if ((m.k === 'famine' || m.k === 'plague' || m.k === 'lost_kin' || m.k === 'war' || m.k === 'disaster' || m.k === 'conquered' || m.k === 'blessed') && m.w > 0.3) hardship += m.w;
  if (hardship < 0.6) return;
  const living = w.religions.filter((r) => (r.followers ?? 1) > 0).length;
  if (!w.rng.chance(0.08 / (1 + living * 0.5))) return;
  const r = w.rng;
  const f = w.fById.get(c.faction)!;
  const deity = deityName(r, f.culture.lang);
  const forms = [`the Way of ${deity}`, `the Cult of ${deity}`, `${deity}ism`, `the Children of ${deity}`, `the Faith of ${deity}`, `the ${deity} Mysteries`, `the Light of ${deity}`];
  const rel: Religion = {
    id: w.id(), name: r.pick(forms), founder: c.id, founded: w.tick, hue: r.range(0, 360),
    tenets: {
      zeal: clamp(t.agg * 0.6 + r.range(0, 0.4), 0, 1), pacifism: clamp(t.kind * 0.6 + r.range(0, 0.4) - t.agg * 0.3, 0, 1),
      charity: clamp(t.kind * 0.7 + r.range(0, 0.3), 0, 1), asceticism: r.next(),
    },
    origin: s.id, deity, followers: 1,
  };
  w.religions.push(rel);
  const old = c.religion;
  c.religion = rel.id;
  c.faith = 1;
  c.renown += 25;
  c.goal = { k: 'faith', since: w.tick, progress: 0 };
  const why = c.mem.filter((m) => m.v < 0).sort((a, b) => b.w - a.w)[0];
  w.hist(c, `Received a revelation and founded ${rel.name}`, 'faith');
  w.log('religion', 4, `🔆 ${c.name} ${c.surname} of ${s.name} proclaimed ${rel.name}${why ? `, after ${afterClause(why.txt)}` : ''}.${old >= 0 ? ' A schism!' : ''}`, { cit: c.id, set: s.id, fac: c.faction });
  for (const id of [c.spouse, ...c.children]) {
    const k = w.cById.get(id);
    if (k && k.home === c.home) { k.religion = rel.id; k.faith = 0.6; }
  }
}

export function tryConvert(w: World, target: Citizen, preacher: Citizen) {
  if (preacher.religion < 0) return;
  const rel = w.religions.find((r) => r.id === preacher.religion);
  if (!rel) return;
  let hardship = 0;
  for (const m of target.mem) if (m.v < -0.3) hardship += m.w * 0.2;
  const p = preacher.faith * (0.3 + preacher.traits.cha) * 0.05 * (1 - target.faith * 0.75) * (preacher.prof === 'priest' ? 2.2 : 1) * (0.6 + rel.tenets.zeal * 0.6) * (0.5 + target.traits.pie) * (1 + hardship);
  if (!w.rng.chance(p)) return;
  const old = target.religion;
  target.religion = rel.id;
  target.faith = 0.35;
  w.remember(target, { k: 'converted', v: 0.3, w: 0.5, who: preacher.id, txt: `Converted to ${rel.name} by ${preacher.name}` });
  if (target.title) w.log('religion', 3, `${target.title} ${target.name} converted to ${rel.name}.`, { cit: target.id, set: target.home });
  else if (old >= 0 && w.rng.chance(0.05)) w.log('religion', 1, `${target.name} ${target.surname} abandoned their old faith for ${rel.name}.`, { cit: target.id, set: target.home });
}

function religionUpkeep(w: World) {
  const counts = new Map<number, number>();
  for (const c of w.citizens) if (c.religion >= 0) counts.set(c.religion, (counts.get(c.religion) ?? 0) + 1);
  for (const r of w.religions) {
    const n = counts.get(r.id) ?? 0;
    if ((r.followers ?? 0) > 0 && n === 0) {
      w.log('religion', 3, `${r.name} has died out. No one remembers the prayers to ${r.deity}.`);
    }
    r.followers = n;
  }
  for (const s of w.settlements) {
    const sc = new Map<number, number>();
    for (const c of s._res ?? []) if (c.religion >= 0) sc.set(c.religion, (sc.get(c.religion) ?? 0) + 1 + (c.prof === 'priest' ? 2 : 0));
    let best = -1, bn = 0;
    for (const [k, v] of sc) if (v > bn) { bn = v; best = k; }
    const pop = s._pop ?? 1;
    const nb = bn > pop * 0.3 ? best : s.religion >= 0 && (sc.get(s.religion) ?? 0) > 0 ? s.religion : -1;
    if (nb !== s.religion && nb >= 0) {
      const rel = w.religions.find((r) => r.id === nb);
      if (rel && pop >= 15) w.log('religion', 2, `${s.name} now follows ${rel.name}.`, { set: s.id });
    }
    s.religion = nb;
  }
  // faith rises in hardship and around priests, fades in comfort
  for (const c of w.citizens) {
    if (c.religion < 0) continue;
    const s = c._s;
    const priests = s ? Math.min(3, s._counts?.priest ?? 0) : 0;
    const temple = s && hasB(s, 'temple') ? 0.01 : 0;
    c.faith = clamp(c.faith + (c.traits.pie - 0.5) * 0.02 + temple + priests * 0.002 - (c.happy > 0.7 ? 0.005 : 0), 0, 1);
    if (c.faith < 0.03 && c.traits.pie < 0.3) c.religion = -1;
  }
}

// ─── plague ──────────────────────────────────────────────────────────────────
export function infect(w: World, s: Settlement, pid: number) {
  const res = (s._res ?? []).filter((c) => !c.disease && !c.immune.includes(pid));
  if (!res.length) return;
  const c = w.rng.pick(res);
  c.disease = pid;
  if (!s.plagues.includes(pid)) {
    s.plagues.push(pid);
    const p = w.plagues.find((x) => x.id === pid);
    if (p && (s._pop ?? 0) > 10) {
      w.note(`set:${s.id}:plague`, w.log('disaster', 3, `${p.name} reached ${s.name}.`, { set: s.id, causes: w.causesOf([`plague:${p.id}`], 3600) }));
      w.addFx('plague', s.x, s.y);
    }
  }
}

function plagueTick(w: World) {
  const r = w.rng;
  const infectedBy = new Map<number, number>();
  for (const s of w.settlements) {
    const pop = s._pop ?? 0;
    if (pop === 0) continue;
    const res = s._res!;
    // spread (only towns that had infected residents at the start of the day)
    const inf = new Map<number, number>();
    if (s._inf) for (const c of res) if (c.disease) inf.set(c.disease, (inf.get(c.disease) ?? 0) + 1);
    for (const [pid, n] of inf) {
      const p = w.plagues.find((x) => x.id === pid);
      if (!p || p.ended) continue;
      const fx = w.fxOf(s.faction);
      const pr = p.virulence * (n / pop) * 1.4 * fx.plague * (hasB(s, 'aqueduct') ? 0.6 : 1);
      for (const c of res) {
        if (c.disease || c.immune.includes(pid)) continue;
        if (r.chance(pr)) {
          c.disease = pid;
          p.infected++;
          w.remember(c, { k: 'plague', v: -0.6, w: 0.8, set: s.id, txt: `Fell ill with ${p.name}` });
        }
      }
      infectedBy.set(pid, (infectedBy.get(pid) ?? 0) + n);
    }
    s.plagues = Array.from(inf.keys());
    // emergence: crowding and filth breed disease
    if (pop >= 25) {
      const crowd = pop / housingOf(w, s);
      const pE = w.settings.plagueRate * 0.0001 * (pop / 40) * crowd * crowd * w.fxOf(s.faction).plague * (hasB(s, 'aqueduct') ? 0.5 : 1);
      if (r.chance(pE)) {
        const p = {
          id: w.id(), name: plagueName(r, s.name), origin: s.id, started: w.tick, virulence: r.range(0.12, 0.4), lethality: r.range(0.12, 0.55),
          duration: r.range(10, 30), infected: 0, deaths: 0, peak: 0,
        };
        w.plagues.push(p);
        for (let k = 0; k < 3; k++) infect(w, s, p.id);
        const ev = w.log('disaster', 4, `☠️ ${p.name} broke out in ${s.name}.`, { set: s.id, fac: s.faction });
        w.note(`plague:${p.id}`, ev); w.note(`set:${s.id}:plague`, ev);
        w.hist(s, `${p.name} broke out`);
      }
    }
  }
  // travellers carry disease too
  for (const p of w.plagues) {
    if (p.ended) continue;
    let n = infectedBy.get(p.id) ?? 0;
    if (n === 0) n = w._infected.get(p.id) ?? 0; // carried by travellers and settlers
    p.peak = Math.max(p.peak, n);
    if (n === 0 && w.tick - p.started > 5) {
      p.ended = w.tick;
      w.log('disaster', p.deaths > 20 ? 4 : p.deaths > 0 ? 3 : 1, p.deaths ? `${p.name} has run its course, claiming ${p.deaths} ${p.deaths === 1 ? 'life' : 'lives'}.` : `${p.name} has run its course without a single death.`, { set: p.origin });
    }
  }
  if (w.plagues.length > 60) w.plagues = w.plagues.filter((p) => !p.ended || w.tick - p.ended < DAYS_PER_YEAR * 30);
}

export function societyTick(w: World) {
  migrationTick(w);
  plagueTick(w);
  if (w.tick % DAYS_PER_SEASON === 15) religionUpkeep(w);
}
