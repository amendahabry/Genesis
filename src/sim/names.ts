import { RNG } from '../core/rng';
import type { Language } from './types';

// Procedural phonologies: each culture gets its own sound inventory so names
// of people and places of one people feel related, and daughter cultures
// drift from their parent.

const ONSETS = ['b', 'br', 'd', 'dr', 'f', 'g', 'gr', 'h', 'k', 'kh', 'kr', 'l', 'm', 'n', 'p', 'r', 's', 'sh', 'st', 't', 'th', 'tr', 'v', 'z', 'zh', 'y', 'w', 'q', 'j', 'ch', 'sk', 'ph', 'ny', 'ts'];
const VOWELS = ['a', 'e', 'i', 'o', 'u', 'a', 'e', 'ai', 'au', 'ei', 'ou', 'ia', 'ae', 'y', 'oa', 'ue'];
const CODAS = ['', '', '', 'n', 'r', 'l', 's', 'th', 'm', 'k', 'nd', 'rn', 'sh', 'x', 'st', 'lt', 'rk', 'ng'];
const ENDINGS = ['a', 'ia', 'on', 'an', 'is', 'us', 'el', 'ar', 'en', 'or', 'ir', 'eth', 'um', 'ai', 'o', 'ya', 'in', 'ec'];
const PLACE = ['heim', 'grad', 'polis', 'dor', 'mar', 'ton', 'via', 'kesh', 'stad', 'abad', 'pur', 'thal', 'garde', 'ora', 'mere', 'holt', 'burg', 'ia', 'an', 'is', 'um', 'ost', 'wick', 'an'];

function sample<T>(rng: RNG, arr: T[], n: number): T[] {
  const copy = arr.slice();
  rng.shuffle(copy);
  return copy.slice(0, n);
}

export function makeLanguage(rng: RNG): Language {
  return {
    onsets: sample(rng, ONSETS, rng.int(7, 13)),
    vowels: sample(rng, VOWELS, rng.int(4, 8)),
    codas: sample(rng, CODAS, rng.int(3, 7)),
    endings: sample(rng, ENDINGS, rng.int(3, 6)),
    placeSuffix: sample(rng, PLACE, rng.int(2, 5)),
    syl: rng.chance(0.5) ? [1, 3] : [2, 3],
  };
}

/** A daughter language: mostly inherited, some sounds swapped. */
export function driftLanguage(rng: RNG, l: Language): Language {
  const mutate = (arr: string[], pool: string[]) => {
    const out = arr.slice();
    const n = rng.int(1, 3);
    for (let i = 0; i < n; i++) out[rng.int(0, out.length)] = rng.pick(pool);
    return Array.from(new Set(out));
  };
  return {
    onsets: mutate(l.onsets, ONSETS),
    vowels: mutate(l.vowels, VOWELS),
    codas: mutate(l.codas, CODAS),
    endings: mutate(l.endings, ENDINGS),
    placeSuffix: mutate(l.placeSuffix, PLACE),
    syl: l.syl,
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function word(rng: RNG, l: Language, minS: number, maxS: number): string {
  const n = rng.int(minS, maxS + 1);
  let w = '';
  for (let i = 0; i < n; i++) {
    w += (i === 0 || rng.chance(0.8) ? rng.pick(l.onsets) : '') + rng.pick(l.vowels);
    if (i < n - 1 && rng.chance(0.3)) w += rng.pick(l.codas);
  }
  return w;
}

export function personName(rng: RNG, l: Language, sex: 0 | 1): string {
  let w = word(rng, l, l.syl[0], Math.min(l.syl[1], 2));
  if (sex === 0) w += rng.pick(['a', 'ia', 'e', 'i', 'ya', 'ine', 'el']);
  else w += rng.pick(l.codas.concat(['', 'o', 'us', 'an']));
  return cap(w.slice(0, 10));
}

export function familyName(rng: RNG, l: Language): string {
  return cap((word(rng, l, 2, 3) + rng.pick(l.endings)).slice(0, 12));
}

export function placeName(rng: RNG, l: Language): string {
  const base = word(rng, l, 1, 2);
  return cap((base + rng.pick(l.placeSuffix)).slice(0, 13));
}

export function peopleName(rng: RNG, l: Language): { name: string; adjective: string; root: string } {
  const root = cap(word(rng, l, 2, 2));
  const adjective = root + rng.pick(['ian', 'ese', 'ic', 'ish', 'an', 'i']);
  return { name: `${root} Tribe`, adjective, root };
}

export function deityName(rng: RNG, l: Language): string {
  return cap(word(rng, l, 2, 3) + rng.pick(['', 'os', 'ael', 'ath', 'un']));
}

export function plagueName(rng: RNG, place: string): string {
  return `${rng.pick(['The', 'The Great', 'The Red', 'The Grey', 'The Black', 'The Weeping', 'The Burning', 'The Pale'])} ${rng.pick(['Pox', 'Fever', 'Cough', 'Blight', 'Plague', 'Flux', 'Sweat', 'Rot'])} of ${place}`;
}
