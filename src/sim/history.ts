// ─── History: war records, realm histories, turning points, legends ───────
// Everything here is assembled from what the simulation recorded. Wars are
// tracked as they happen (declaration, battles, conquests, peace); realm
// histories and turning points read the statistics and the chronicle; epithets
// are earned by deeds in a person's own record. Co-occurring events are told
// as "in the same years", never as invented causes.

import type { World } from './world';
import { type ArchivedCitizen, type Citizen, type Faction, type WorldEvent, type WarRecord, DAYS_PER_YEAR } from './types';
export type { WarRecord, WarBattle } from './types';

const year = (t: number) => Math.floor(t / DAYS_PER_YEAR) + 1;
const ORD = ['', 'Second ', 'Third ', 'Fourth ', 'Fifth ', 'Sixth ', 'Seventh ', 'Eighth ', 'Ninth ', 'Tenth '];
function wars(w: World): WarRecord[] { return w.ext.wars; }

export function openWarRecord(w: World, a: Faction, b: Faction, reason: string, ev: WorldEvent, causes: number[] = []) {
  const prior = wars(w).filter((x) => (x.a === a.id && x.b === b.id) || (x.a === b.id && x.b === a.id)).length;
  let kind: WarRecord['kind'] = 'war';
  let name: string;
  if (/civil war/.test(reason)) { kind = 'civil'; name = `The ${a.adjective} Civil War`; }
  else if (/press the claim/.test(reason)) { kind = 'claim'; name = `The War of the ${b.adjective} Succession`; }
  else if (/rebellion|restore the realm/.test(reason)) { kind = 'independence'; name = `The ${b.adjective} War of Independence`; }
  else if (/alliance/.test(reason)) { kind = 'ally'; name = `The ${ORD[Math.min(prior, 9)]}${a.adjective}–${b.adjective} War`; }
  else name = `The ${ORD[Math.min(prior, 9)]}${a.adjective}–${b.adjective} War`;
  if (kind !== 'war' && kind !== 'ally' && wars(w).some((x) => x.name === name)) name = name.replace(/^The /, `The ${ORD[Math.min(prior, 9)] || 'Second '}`);
  const rec: WarRecord = {
    id: ev.id, name, a: a.id, b: b.id, aName: a.name, bName: b.name, aAdj: a.adjective, bAdj: b.adjective, start: w.tick, reason, declared: ev.id,
    causes, battles: [], conquests: [], dead: [0, 0], kind,
  };
  wars(w).push(rec);
  if (wars(w).length > 600) wars(w).splice(0, 100);
  w.pin(ev.id);
  return rec;
}

export function openWarOf(w: World, x: number, y: number): WarRecord | undefined {
  const L = wars(w);
  for (let i = L.length - 1; i >= 0; i--) {
    const r = L[i];
    if (r.end === undefined && ((r.a === x && r.b === y) || (r.a === y && r.b === x))) return r;
  }
  return undefined;
}

export function recordBattle(w: World, att: Faction, def: Faction, setId: number, setName: string, attackerWins: boolean, lossA: number, lossD: number) {
  const r = openWarOf(w, att.id, def.id);
  if (!r) return;
  r.battles.push({ t: w.tick, set: setId, setName, att: att.id, winner: attackerWins ? att.id : def.id, lossA, lossD });
  if (r.battles.length > 80) r.battles.splice(0, r.battles.length - 80);
  if (att.id === r.a) { r.dead[0] += lossA; r.dead[1] += lossD; } else { r.dead[1] += lossA; r.dead[0] += lossD; }
}

export function recordConquest(w: World, by: Faction, from: Faction, setId: number, setName: string) {
  const r = openWarOf(w, by.id, from.id);
  if (!r) return;
  r.conquests.push({ t: w.tick, set: setId, setName, by: by.id });
}

export function closeWarRecord(w: World, a: Faction, b: Faction, winner: Faction | undefined, tribute: number, ev: WorldEvent | undefined, ending: string) {
  const r = openWarOf(w, a.id, b.id);
  if (!r) return;
  r.end = w.tick;
  r.winner = winner?.id;
  r.tribute = tribute > 1 ? Math.round(tribute) : undefined;
  r.ending = ending;
  if (ev) { r.peace = ev.id; w.pin(ev.id); }
}

/** A faction is gone: its open wars end with it. */
export function closeWarsOf(w: World, f: Faction) {
  for (const r of wars(w)) {
    if (r.end !== undefined || (r.a !== f.id && r.b !== f.id)) continue;
    r.end = w.tick;
    r.winner = r.a === f.id ? r.b : r.a;
    r.ending = `the ${f.name} fell`;
  }
}

/** A war told in a paragraph, from its record. */
export function warSummary(w: World, r: WarRecord): string {
  const yrs = Math.max(1, Math.round(((r.end ?? w.tick) - r.start) / DAYS_PER_YEAR));
  const out: string[] = [];
  const why = !r.reason ? '' : /^to /.test(r.reason) ? `, seeking ${r.reason.slice(3)}` : /^honouring/.test(r.reason) ? `, ${r.reason}` : r.reason === 'civil war' ? '' : r.reason === 'ambition' ? ', out of ambition' : `, over ${r.reason}`;
  const verb = r.kind === 'ally' ? 'joined a war against' : 'declared war on';
  out.push(`${r.name} (Y${year(r.start)}–${r.end !== undefined ? `Y${year(r.end)}` : 'ongoing'}) began when the ${r.aName} ${verb} the ${r.bName}${why}.`);
  if (r.battles.length) {
    const places = Array.from(new Set(r.battles.map((x) => x.setName)));
    const aWins = r.battles.filter((x) => x.winner === r.a).length;
    out.push(`Over ${yrs === 1 ? 'a year' : `${yrs} years`}, ${r.battles.length === 1 ? 'one battle was' : `${r.battles.length} battles were`} fought, at ${places.slice(0, 4).join(', ')}${places.length > 4 ? ' and elsewhere' : ''}; the ${r.aAdj} won ${aWins} and the ${r.bAdj} ${r.battles.length - aWins}.`);
    out.push(`${r.dead[0]} ${r.aAdj} and ${r.dead[1]} ${r.bAdj} fighters died.`);
  } else out.push('No pitched battle was fought.');
  if (r.conquests.length) out.push(`${r.conquests.map((c) => c.setName).join(', ')} ${r.conquests.length === 1 ? 'fell' : 'were taken'} in the fighting.`);
  if (r.end !== undefined) {
    const win = r.winner === r.a ? r.aAdj : r.winner === r.b ? r.bAdj : undefined;
    out.push(`It ended in Y${year(r.end)}${r.ending ? ` when ${r.ending}` : ''}${win && !/fell/.test(r.ending ?? '') ? `, a ${win} victory` : ''}${r.tribute ? `, with ${r.tribute} coins paid in tribute` : ''}.`);
  }
  return out.join(' ');
}

// ─── realms ─────────────────────────────────────────────────────────────────
export function snapshotCulture(w: World) {
  for (const f of w.factions) {
    if (f.dead) continue;
    const c = f.culture;
    const h = (f.cultureHist ??= []);
    h.push([w.tick, c.collectivism, c.militarism, c.tradition, c.piety, c.openness].map((x, i) => (i ? Math.round(x * 100) / 100 : x)));
    if (h.length > 80) h.splice(0, h.length - 80);
  }
}

export interface TurningPoint { t: number; change: number; pop0: number; pop1: number; events: WorldEvent[] }
/** Decades in which a people grew or shrank sharply, with what the chronicle recorded in those years. */
export function turningPoints(w: World, f: Faction): TurningPoint[] {
  const pts = w.stats.filter((p) => p.facPop[f.id] !== undefined);
  const out: TurningPoint[] = [];
  const span = DAYS_PER_YEAR * 10;
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[i];
    let j = i;
    while (j + 1 < pts.length && pts[j + 1].t - p0.t <= span) j++;
    const p1 = pts[j];
    const a = p0.facPop[f.id] ?? 0, b = p1.facPop[f.id] ?? 0;
    if (p1.t - p0.t < span * 0.7 || Math.max(a, b) < 25) continue;
    const change = (b - a) / Math.max(1, a);
    if (Math.abs(change) < 0.4) continue;
    if (out.length && p0.t - out[out.length - 1].t < span) {
      if (Math.abs(change) > Math.abs(out[out.length - 1].change)) out.pop(); else continue;
    }
    const events = w.chronicle.filter((e) => e.t >= p0.t && e.t <= p1.t && e.imp >= 4 && (e.fac === f.id || (e.set !== undefined && w.sById.get(e.set)?.faction === f.id))).slice(0, 4);
    out.push({ t: p0.t, change, pop0: a, pop1: b, events });
  }
  return out;
}

/** The rise (and fall) of a people, in paragraphs. */
export function realmHistory(w: World, f: Faction): string[] {
  const out: string[] = [];
  const parent = f.parent !== undefined ? w.fById.get(f.parent) : undefined;
  const firstReign = w.ext.dynasties.flatMap((d) => d.reigns).filter((r) => r.faction === f.id).sort((a, b) => a.from - b.from)[0];
  const founder = firstReign ? (w.cById.get(firstReign.ruler) ?? w.archive.get(firstReign.ruler)) : undefined;
  out.push(`The ${f.adjective} people ${parent ? `broke away from the ${parent.name}` : 'emerged'} in Y${year(f.founded)}${founder ? `, first led by ${founder.name} ${founder.surname}` : ''}.`);
  // growth and names
  let peak = 0, peakT = f.founded;
  for (const p of w.stats) { const v = p.facPop[f.id] ?? 0; if (v > peak) { peak = v; peakT = p.t; } }
  const names = f.hist.filter((h) => h.txt.startsWith('Became the ')).map((h) => `the ${h.txt.slice(11)} in Y${year(h.t)}`);
  if (peak) out.push(`At its height in Y${year(peakT)} it numbered ${peak} people.${names.length ? ` It became ${names.slice(-3).join(', then ')}.` : ''}`);
  const gov = f.hist.filter((h) => /^Reformed|^Law of succession|^Revolution|^Coup/.test(h.txt)).map((h) => `${h.txt.charAt(0).toLowerCase() + h.txt.slice(1)} (Y${year(h.t)})`);
  if (gov.length) out.push(`Its government changed over time: ${gov.slice(-4).join('; ')}.`);
  // rulers and houses
  const reigns = w.ext.dynasties.flatMap((d) => d.reigns.map((r) => ({ ...r, house: d.name }))).filter((r) => r.faction === f.id);
  if (reigns.length) {
    const houses = Array.from(new Set(reigns.map((r) => r.house)));
    out.push(`${reigns.length} ruler${reigns.length === 1 ? '' : 's'} of ${houses.length === 1 ? `the House of ${houses[0]}` : `${houses.length} houses (${houses.slice(0, 4).join(', ')})`} sat on its throne.`);
  }
  // wars
  const ws = wars(w).filter((x) => x.a === f.id || x.b === f.id);
  if (ws.length) {
    const won = ws.filter((x) => x.winner === f.id).length, lost = ws.filter((x) => x.winner !== undefined && x.winner !== f.id).length;
    const worst = ws.slice().sort((a, b) => b.dead[0] + b.dead[1] - (a.dead[0] + a.dead[1]))[0];
    out.push(`It fought ${ws.length} war${ws.length === 1 ? '' : 's'}, winning ${won} and losing ${lost}. The bloodiest was ${worst.name}, with ${worst.dead[0] + worst.dead[1]} dead.`);
  }
  const golden = f.hist.filter((h) => h.txt === 'Entered a golden age').map((h) => `Y${year(h.t)}`);
  if (golden.length) out.push(`It knew ${golden.length === 1 ? 'a golden age' : `${golden.length} golden ages`} (${golden.join(', ')}).`);
  const faith = f.hist.filter((h) => h.txt.startsWith('Adopted ')).map((h) => `${h.txt.slice(8)} (Y${year(h.t)})`);
  if (faith.length) out.push(`Its faith: ${faith.slice(-3).join(', then ')}.`);
  // culture drift
  const ch = f.cultureHist;
  if (ch && ch.length >= 3) {
    const a = ch[0], b = ch[ch.length - 1];
    const labels = ['collectivism', 'militarism', 'tradition', 'piety', 'openness'];
    const shifts = labels.map((l, i) => [l, b[i + 1] - a[i + 1]] as const).filter(([, d]) => Math.abs(d) >= 0.12).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
    if (shifts.length) out.push(`Between Y${year(a[0])} and Y${year(b[0])} its culture grew ${shifts.slice(0, 3).map(([l, d]) => `${d > 0 ? 'more' : 'less'} ${l === 'piety' ? 'pious' : l === 'openness' ? 'open' : l === 'tradition' ? 'traditional' : l === 'militarism' ? 'warlike' : 'collectivist'}`).join(', ')}.`);
  }
  if (f.dead) {
    const fatal = ws.filter((x) => x.end !== undefined && x.winner !== f.id).sort((a, b) => b.end! - a.end!)[0];
    out.push(`It fell in Y${year(f.dead)}${fatal ? `, after ${fatal.name}` : ''}.`);
  }
  return out;
}

// ─── legends ────────────────────────────────────────────────────────────────
/** An epithet earned by deeds in the person's own record (or none). */
export function epithetOf(p: Citizen | ArchivedCitizen): string | undefined {
  const h = p.hist ?? [];
  const n = (re: RegExp) => h.filter((e) => re.test(e.txt)).length;
  if (n(/^Seized the throne|seized in a coup/) > 0) return 'the Usurper';
  if (n(/^Led the conquest/) >= 2) return 'the Conqueror';
  if (n(/founded .* faith|Received a revelation/) > 0) return 'the Prophet';
  if (n(/^Founded /) >= 2) return 'the Founder';
  if (n(/^Invented /) >= 2) return 'the Wise';
  if (n(/^Presided over a golden age/) > 0) return 'the Great';
  if (n(/^Led .* to independence|^Led the revolution/) > 0) return 'the Liberator';
  if (n(/^Killed .* in a (duel|brawl)/) >= 3) return 'the Bloody';
  if ((p.crimes ?? 0) >= 4) return 'the Outlaw';
  if (n(/grandmaster/) > 0) return 'the Master';
  if (n(/^Fought at the battle/) >= 6) return 'the Veteran';
  const reign = h.find((e) => e.k === 'reign' && /^Became /.test(e.txt));
  const death = 'died' in p ? p.died : undefined;
  if (reign && death !== undefined && death - reign.t > DAYS_PER_YEAR * 35) return 'the Old';
  if (reign && death !== undefined && death - reign.t < DAYS_PER_YEAR * 0.75) return 'the Brief';
  return undefined;
}

export function legendName(p: Citizen | ArchivedCitizen) {
  const e = (p as ArchivedCitizen).epithet ?? epithetOf(p);
  return `${p.name} ${p.surname}${e ? ` ${e}` : ''}`;
}

/** Why did this happen? The chain of recorded causes, breadth-first, without repeats. */
export function causeChain(w: World, e: WorldEvent, depth = 3): { e: WorldEvent; depth: number }[] {
  const out: { e: WorldEvent; depth: number }[] = [];
  const seen = new Set<number>([e.id]);
  let frontier = [e];
  for (let d = 1; d <= depth && frontier.length; d++) {
    const next: WorldEvent[] = [];
    for (const x of frontier) for (const id of x.causes ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const c = w.eventById(id);
      if (!c) continue;
      out.push({ e: c, depth: d });
      next.push(c);
    }
    frontier = next;
  }
  return out;
}
