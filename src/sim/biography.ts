// ─── Biographies and family trees ───────────────────────────────────────────
// Life stories are assembled from what the simulation actually recorded: the
// structured life events, family links, careers, crimes and deaths. Phrasing
// varies by a hash of the person's id (never the world RNG, so reading a
// biography cannot change history), and nothing is invented.

import type { World } from './world';
import { type ArchivedCitizen, type Citizen, type LifeEvent, DAYS_PER_YEAR, SEASONS } from './types';
import { AMBITION_TEXT, archetype, careerTitle, temperament, ESTATES, type AmbitionKind } from './persona';
import { PROF_LABEL } from './world';

type Person = Citizen | ArchivedCitizen;
const isLiving = (p: Person): p is Citizen => (p as Citizen).rel !== undefined;

function h(id: number, salt: number) {
  let x = Math.imul(id ^ (salt * 0x9e3779b1), 0x85ebca6b);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
function pick<T>(id: number, salt: number, arr: T[]): T { return arr[Math.floor(h(id, salt) * arr.length)]; }

export function personOf(w: World, id: number): Person | undefined { return w.cById.get(id) ?? w.archive.get(id); }
export function fullName(p: Person) { return `${p.name} ${p.surname}`; }
const year = (t: number) => Math.floor(t / DAYS_PER_YEAR) + 1;
const when = (t: number) => `${SEASONS[Math.floor((t % DAYS_PER_YEAR) / 30)].toLowerCase()} of Year ${year(t)}`;

function list(names: string[]) {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** A life story in paragraphs (plain text). */
export function biography(w: World, id: number): string[] {
  const p = personOf(w, id);
  if (!p) return ['Nothing is remembered of this person.'];
  const living = isLiving(p);
  const he = p.sex ? 'he' : 'she', He = p.sex ? 'He' : 'She', his = p.sex ? 'his' : 'her', His = p.sex ? 'His' : 'Her';
  const hist: LifeEvent[] = p.hist ?? [];
  const byKind = (k: string) => hist.filter((e) => e.k === k);
  const out: string[] = [];
  const name = fullName(p);
  const dyn = p.dynasty !== undefined ? w.ext.dynasties.find((d) => d.id === p.dynasty) : undefined;

  // ── origins
  const born = byKind('born')[0];
  const parents = (p.parents ?? []).map((pid) => personOf(w, pid)).filter((x): x is Person => !!x);
  let open: string;
  if (born) {
    const place = born.txt.match(/^Born in (.+?) to /)?.[1];
    open = `${name} was born ${place ? `in ${place} ` : ''}in the ${when(p.born)}${parents.length ? `, the child of ${list(parents.map(fullName))}` : ''}.`;
  } else {
    const first = hist[0];
    open = p.born < 0
      ? `${name} was among the first of the ${w.fById.get(p.faction)?.adjective ?? 'early'} people, already grown when the chronicle begins.`
      : `${name} enters the record in Year ${year(first?.t ?? p.born)}${first ? `: ${first.txt.charAt(0).toLowerCase() + first.txt.slice(1)}` : ''}.`;
  }
  if (dyn) open += ` ${He} belonged to the House of ${dyn.name}.`;
  out.push(open);

  // ── character
  const traits = living ? p.traits : (p as ArchivedCitizen).traits;
  if (traits && living) {
    const c = p as Citizen;
    let ch = `${He} grew up to be ${archetype(c)}: ${temperament(c)}.`;
    if (c.fear && c.likes) ch += ` ${pick(id, 1, [`${He} feared ${c.fear} above all and loved ${c.likes}.`, `${His} great fear was ${c.fear}; ${his} great love, ${c.likes}.`])}`;
    if (c.edu >= 2) ch += ` ${pick(id, 2, [`Unusually for ${his} time, ${he} was well schooled.`, `${He} learned letters as a child, a rare gift.`])}`;
    const mentor = c.mentor !== undefined ? personOf(w, c.mentor) : undefined;
    if (mentor) ch += ` ${He} learned a trade at the side of ${fullName(mentor)}.`;
    out.push(ch);
  }

  // ── a life in events
  const story: string[] = [];
  const dream = p.ambition;
  if (dream) story.push(`As a young ${p.sex ? 'man' : 'woman'}, ${he} longed ${AMBITION_TEXT[dream.k as AmbitionKind] ?? 'for better days'}.`);
  let prev = '';
  for (const e of hist) {
    if (e.txt === prev) continue; // the same thing twice in a row is told once
    prev = e.txt;
    const y = year(e.t);
    switch (e.k) {
      case 'married': if (e.txt.startsWith('Married')) story.push(`In Year ${y} ${he} ${e.txt.replace(/^Married/, 'married')}.`); else story.push(`In Year ${y} ${he} was widowed.`); break;
      case 'moved': story.push(`In Year ${y} ${he} ${e.txt.charAt(0).toLowerCase() + e.txt.slice(1)}.`); break;
      case 'title': case 'reign': story.push(`In Year ${y} ${he} ${e.txt.replace(/^Became/, 'became').replace(/^Chosen/, 'was chosen')}.`); break;
      case 'found': story.push(`In Year ${y} ${he} ${e.txt.replace(/^Founded/, 'founded')}${pick(id, 3, ['.', ', a deed long remembered.'])}`); break;
      case 'faith': story.push(`In Year ${y} ${he} ${e.txt.charAt(0).toLowerCase() + e.txt.slice(1)}.`); break;
      case 'career': story.push(`By Year ${y} ${he} was ${e.txt.replace(/^Recognised as /, 'recognised as ')}.`); break;
      case 'child': break; // children are summarised below
      case 'crime': story.push(`In Year ${y} ${he} was ${e.txt.replace(/^Imprisoned/, 'imprisoned').replace(/^Exiled/, 'exiled').replace(/^Fined/, 'fined').replace(/^Tried/, 'tried')}.`); break;
      case 'plot': case 'deed': story.push(`In Year ${y} ${he} ${e.txt.charAt(0).toLowerCase() + e.txt.slice(1)}.`); break;
      case 'home': story.push(`In Year ${y} ${he} ${e.txt.charAt(0).toLowerCase() + e.txt.slice(1)}.`); break;
      case 'ambition': if (/^Fulfilled|^Grew old/.test(e.txt)) story.push(`In Year ${y} ${he} ${e.txt.charAt(0).toLowerCase() + e.txt.slice(1)}.`); break;
      case 'edu': story.push(`${He} ${e.txt.charAt(0).toLowerCase() + e.txt.slice(1)}.`); break;
    }
  }
  // battles are summarised, not listed one by one
  const battles = byKind('war').filter((e) => e.txt.startsWith('Fought'));
  if (battles.length) {
    const places = Array.from(new Set(battles.map((e) => e.txt.match(/battle of (.+?) \(/)?.[1]).filter(Boolean))) as string[];
    const won = battles.filter((e) => e.txt.includes('victory')).length;
    story.push(`${He} fought in ${battles.length === 1 ? 'one battle' : `${battles.length} battles`}${places.length ? `, at ${list(places.slice(0, 4))}` : ''}, ${won === battles.length ? 'and was never beaten' : won === 0 ? 'and never tasted victory' : `winning ${won}`}.`);
  }
  for (const e of byKind('war').filter((x) => x.txt.startsWith('Led the conquest'))) story.push(`In Year ${year(e.t)} ${he} ${e.txt.charAt(0).toLowerCase() + e.txt.slice(1)}.`);
  const kids = (p.children ?? []).map((cid) => personOf(w, cid)).filter((x): x is Person => !!x);
  if (kids.length) story.push(`${He} had ${kids.length === 1 ? 'one child' : `${kids.length} children`}: ${list(kids.map((k) => k.name))}.`);
  if (story.length) out.push(story.join(' '));

  // ── standing
  if (living) {
    const c = p as Citizen;
    const s = w.sById.get(c.home);
    const age = Math.floor(w.ageOf(c));
    const job = c.title ?? careerTitle(c)?.toLowerCase() ?? PROF_LABEL[c.prof].toLowerCase();
    let now = `Today ${he} is ${age}, ${/^[aeiou]/i.test(job) ? 'an' : 'a'} ${job}${s ? ` in ${s.name}` : ', on the road'}, living in ${ESTATES[c.estate]}.`;
    if (c.crimes) now += ` ${He} has ${c.crimes === 1 ? 'one crime' : `${c.crimes} crimes`} to ${his} name.`;
    out.push(now);
  } else {
    const a = p as ArchivedCitizen;
    const age = Math.floor((a.died - a.born) / DAYS_PER_YEAR);
    const desc = Math.round(countDescendants(w, id));
    let end = `${He} died in the ${when(a.died)}, aged ${age}: ${a.cause}.`;
    if (desc > 0) end += ` ${pick(id, 4, [`${His} line lives on in ${desc} descendant${desc === 1 ? '' : 's'}.`, `${desc} living descendant${desc === 1 ? ' carries' : 's carry'} ${his} blood.`])}`;
    if (a.renown > 60) end += ` ${pick(id, 5, [`${His} name is remembered as one of the great of ${his} age.`, `Few of ${his} generation were as renowned.`])}`;
    out.push(end);
  }
  return out;
}

/** Living descendants, following children through the living and the archive. */
export function countDescendants(w: World, id: number, depth = 0, seen = new Set<number>()): number {
  if (depth > 6) return 0;
  const p = personOf(w, id);
  if (!p) return 0;
  let n = 0;
  for (const k of p.children ?? []) {
    if (seen.has(k)) continue;
    seen.add(k);
    if (w.cById.has(k)) n++;
    n += countDescendants(w, k, depth + 1, seen);
  }
  return n;
}

export interface TreeNode { id: number; name: string; living: boolean; born: number; died?: number; title?: string; sex: 0 | 1; }
function node(w: World, id: number): TreeNode | undefined {
  const p = personOf(w, id);
  if (!p) return undefined;
  return { id, name: fullName(p), living: w.cById.has(id), born: p.born, died: (p as ArchivedCitizen).died, title: p.title, sex: p.sex };
}

/** Ancestors (up to great-grandparents) and descendants (up to great-grandchildren). */
export function familyTree(w: World, id: number) {
  const up: TreeNode[][] = [];
  let gen = [id];
  for (let g = 0; g < 3; g++) {
    const next: number[] = [];
    for (const pid of gen) for (const q of personOf(w, pid)?.parents ?? []) if (!next.includes(q)) next.push(q);
    if (!next.length) break;
    up.push(next.map((x) => node(w, x)).filter((x): x is TreeNode => !!x));
    gen = next;
  }
  const down: { parent: number; kids: TreeNode[] }[][] = [];
  gen = [id];
  for (let g = 0; g < 3; g++) {
    const row: { parent: number; kids: TreeNode[] }[] = [];
    const next: number[] = [];
    for (const pid of gen) {
      const kids = (personOf(w, pid)?.children ?? []).map((x) => node(w, x)).filter((x): x is TreeNode => !!x);
      if (kids.length) { row.push({ parent: pid, kids }); next.push(...kids.map((k) => k.id)); }
    }
    if (!row.length) break;
    down.push(row);
    gen = next;
  }
  const p = personOf(w, id);
  const spouse = p && p.spouse !== undefined && p.spouse >= 0 ? node(w, p.spouse) : undefined;
  return { self: node(w, id), spouse, up, down };
}
