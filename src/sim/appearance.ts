// ─── The Embodied World: how a person looks ─────────────────────────────────────
// What anyone could see of a person: their face and body, how age has changed them, and what they wear and carry.
// It is derived, never stored. The same person always looks the same, children take after their parents, and
// people change as they age: a child grows, hair greys and thins, faces line, backs bend.
//
// It agrees with the portrait on the life card (src/ui/dom.ts, portrait): the same skin from the family, the same
// hair, the same cut, the same beard, the same colours for a trade. On top of that it adds what a portrait does not
// show: the shape of the face (jaw, cheekbones, nose, brow, eyes, lips, ears, chin), height and build, inherited
// from both parents with something of their own; and clothes by era, trade, wealth and season, and the tools of a
// trade.
//
// Nothing here draws random numbers or writes to the world. Faces and builds come from fixed hashes of who a person is
// and who their parents were, so they survive saves and replays as they are.

import type { World } from './world';
import type { ArchivedCitizen, Citizen, Profession } from './types';
import { eraOf } from './tech';

/** The portrait's hashes (src/ui/dom.ts), kept identical so a person looks the same in both. */
export function hid(id: number, k: number) {
  let x = (id * 2654435761 + k * 40503) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}
export function hstr(str: string, k: number) {
  let x = 2166136261 ^ k;
  for (let i = 0; i < str.length; i++) x = Math.imul(x ^ str.charCodeAt(i), 16777619);
  return hid(x >>> 0, k);
}

export const SKINS = ['#f1d3b5', '#e6bb95', '#d3a079', '#b67f57', '#8c5c3b', '#64402a'];
export const HAIRS = ['#2b1d14', '#4a3020', '#7a4b26', '#b0703a', '#d9b26a', '#1a1a1a', '#6b2b1a'];
const EYES = ['#3b2a1e', '#5a3d22', '#6b5a3a', '#4b5d3a', '#47617a', '#2e2620'];

/** What a person is born with. Each value is 0..1; faces and builds are inherited, skin and hair as the portrait has them. */
export interface Genes {
  jaw: number; cheek: number; chin: number; nose: number; noseLen: number; noseBridge: number;
  brow: number; eyeSize: number; eyeGap: number; lips: number; ears: number; forehead: number;
  height: number; build: number; eye: number; grey: number; bald: number; freckles: number;
}
const GENE_KEYS: (keyof Genes)[] = ['jaw', 'cheek', 'chin', 'nose', 'noseLen', 'noseBridge', 'brow', 'eyeSize', 'eyeGap', 'lips', 'ears', 'forehead', 'height', 'build', 'eye', 'grey', 'bald', 'freckles'];

type Person = Citizen | ArchivedCitizen;
const cache = new WeakMap<World, Map<number, Genes>>();

/** A person's genes: their parents' (when known), mixed, with something of their own. Founders have their own alone. */
export function genesOf(w: World, id: number, depth = 0): Genes {
  let C = cache.get(w);
  if (!C) cache.set(w, (C = new Map()));
  const known = C.get(id);
  if (known) return known;
  const p: Person | undefined = w.cById.get(id) ?? w.archive.get(id);
  const parents = depth < 40 ? (p?.parents ?? []).filter((x) => x !== id && (w.cById.has(x) || w.archive.has(x))) : [];
  const g = {} as Genes;
  GENE_KEYS.forEach((k, i) => {
    const own = hid(id, 100 + i);
    if (!parents.length) { g[k] = own; return; }
    const mean = parents.reduce((s, x) => s + genesOf(w, x, depth + 1)[k], 0) / parents.length;
    // a child is mostly their parents, and a little their own: siblings differ, families show
    g[k] = Math.min(1, Math.max(0, mean * 0.72 + own * 0.28 + (hid(id, 200 + i) - 0.5) * 0.12));
  });
  C.set(id, g);
  if (C.size > 6000) C.clear();
  return g;
}

export type HairStyle = 'cropped' | 'swept' | 'short' | 'long' | 'bun' | 'shoulder' | 'thinning' | 'bald';
export type Beard = 'none' | 'short' | 'full';
export type Garment = 'tunic' | 'dress' | 'robe' | 'smock' | 'wrap';
export type Headwear = 'none' | 'straw' | 'cap' | 'hood' | 'helm' | 'crown' | 'circlet' | 'veil' | 'scholar' | 'fur';
export type Tool = 'none' | 'hoe' | 'axe' | 'hammer' | 'pick' | 'spear' | 'staff' | 'scroll' | 'net' | 'bow' | 'basket' | 'shield';
export type Stuff = 'hide' | 'wool' | 'linen' | 'fine';

export interface Clothes {
  garment: Garment; stuff: Stuff;
  length: number; // where the main garment ends: 0 at the hip, 1 at the ankle
  top: string; under: string; legs: string; belt: string; shoes: string; accent: string;
  apron?: string; cloak?: string; trim?: string; patched: boolean; sleeves: number; // 0 sleeveless, 1 to the wrist
}

/** A person as anyone could see them now. Lengths in metres; colours as hex. `key`: one shape, one key (for caching a built body). */
export interface Appearance {
  id: number; sex: 0 | 1; age: number;
  stature: number; build: number; weight: number; stoop: number; frail: number;
  genes: Genes;
  skin: string; hair: string; brows: string; eyes: string; lips: string;
  hairStyle: HairStyle; beard: Beard; wrinkles: number; freckles: number;
  clothes: Clothes; headwear: Headwear; tool: Tool; era: number;
  key: string;
}

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
/** A colour moved towards another by t. */
export const mixHex = (a: string, b: string, t: number) => { const A = rgb(a), B = rgb(b); return hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); };
const shade = (a: string, k: number) => { const A = rgb(a); return hex(A[0] * k, A[1] * k, A[2] * k); };
/** A hue (degrees) at a lightness, as hex: a realm's colour in its dyes. */
const hsl = (hue: number, s: number, l: number) => {
  const a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + hue / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return hex(f(0) * 255, f(8) * 255, f(4) * 255);
};

/** The portrait's cloth colour for a trade (src/ui/dom.ts), from which a person's clothes are dyed. */
function tradeCloth(prof: Profession | string, ruler: boolean, hue: number | undefined): string {
  if (ruler) return hue !== undefined ? hsl(hue, 0.62, 0.32) : '#442233';
  const kin = hue !== undefined ? hsl(hue, 0.62, 0.4) : '#555566';
  return ({ soldier: '#7d8590', priest: '#d8d0bd', scholar: '#2e3a5c', merchant: hue !== undefined ? hsl(hue, 0.62, 0.46) : '#555566', farmer: '#7a6a45', fisher: '#4d6270', hunter: '#55603a', woodcutter: '#6b4a2e', miner: '#5a5650', craftsman: '#8a6a4c' } as Record<string, string>)[prof] ?? kin;
}
const TOOL: Partial<Record<Profession, Tool>> = { farmer: 'hoe', woodcutter: 'axe', craftsman: 'hammer', miner: 'pick', soldier: 'spear', priest: 'staff', scholar: 'scroll', fisher: 'net', hunter: 'bow', merchant: 'basket', elder: 'staff' };

/** How far grown a child is at an age: the share of the way from a newborn's length to their grown height. */
const GROW: [number, number][] = [[0, 0], [2, 0.31], [5, 0.5], [10, 0.75], [14, 0.9], [18, 1]];
export function grownBy(age: number) {
  if (age >= 18) return 1;
  for (let i = 1; i < GROW.length; i++) if (age < GROW[i][0]) { const [a0, f0] = GROW[i - 1], [a1, f1] = GROW[i]; return f0 + ((Math.max(0, age) - a0) / (a1 - a0)) * (f1 - f0); }
  return 1;
}

/** How someone looks at an age (now, unless `atAge` is given: to see the same person young or old). */
export function appearanceOf(w: World, c: Person, atAge?: number): Appearance {
  const dead = 'died' in c;
  const age = atAge ?? (dead ? (c.died - c.born) / 120 : w.ageOf(c as Citizen));
  const g = genesOf(w, c.id);
  const male = c.sex === 1, id = c.id, fam = c.surname || String(id);
  const f = w.fById.get(c.faction), era = f ? eraOf(f.techs) : 0;
  const prof0 = (c as Citizen).prof ?? (c as ArchivedCitizen).prof ?? 'idle';
  const prof = (atAge !== undefined && atAge < 14 ? 'child' : atAge !== undefined && atAge >= 14 && prof0 === 'child' ? 'farmer' : prof0) as Profession;
  const wealth = (c as Citizen).wealth ?? 0, estate = (c as Citizen).estate ?? 1;
  // seen at another age, a person holds no title they hold now unless grown, and does the work of that age
  const then = atAge === undefined || atAge >= 20;
  const ruler = then && !!c.title && !!f && f.ruler === c.id, titled = then && !!c.title;
  const rich = titled || wealth > 1200 || estate >= 3, poor = !titled && wealth < 15 && prof !== 'child';
  const health = (c as Citizen).health ?? 1, food = 1 - ((c as Citizen).hunger ?? 0);

  // the portrait's choices, exactly
  const si = Math.max(0, Math.min(SKINS.length - 1, Math.floor(hstr(fam, 1) * SKINS.length) + (hid(id, 1) < 0.2 ? -1 : hid(id, 1) > 0.8 ? 1 : 0)));
  let hair = HAIRS[hid(id, 2) < 0.75 ? Math.floor(hstr(fam, 2) * HAIRS.length) : Math.floor(hid(id, 2) * HAIRS.length)];
  const youngHair = hair;
  // greying at the portrait's ages: grey past 55, white past 68
  const greyAt = 55;
  if (age > greyAt) hair = age > 68 ? '#e8e6e1' : '#a9a49c';
  const style = Math.floor(hid(id, 4) * 3);
  const beardGene = male && hid(id, 5) > 0.45;

  // growing up and growing old
  const adultH = (male ? 1.7 : 1.59) + (g.height - 0.5) * 0.16 + ((c as Citizen).traits?.str ?? 0.5) * 0.03;
  const stoop = age > 60 ? Math.min(0.45, (age - 60) / 50) : 0;
  const stature = (0.5 + (adultH - 0.5) * grownBy(age)) * (1 - stoop * 0.08);
  const build = Math.min(1, Math.max(0, g.build * 0.6 + ((c as Citizen).traits?.str ?? 0.5) * 0.4 + (male ? 0.08 : -0.05)));
  const weight = Math.min(1, Math.max(0, 0.45 + (rich ? 0.15 : 0) - (poor ? 0.1 : 0) + (food - 0.8) * 0.5 + (age > 40 && age < 70 ? 0.08 : 0) + (g.build - 0.5) * 0.2));
  const wrinkles = Math.max(0, Math.min(1, (age - 38) / 40));

  // hair as it is worn: the portrait's three cuts, then what age does to it
  let hairStyle: HairStyle = male ? (['cropped', 'swept', 'short'] as const)[style] : (['long', 'bun', 'shoulder'] as const)[style];
  if (male && age > 38 && g.bald > 0.55) hairStyle = age > 52 && g.bald > 0.75 ? 'bald' : 'thinning';
  const beard: Beard = beardGene && age > 18 ? (hid(id, 7) > 0.5 || age > 40 ? 'full' : 'short') : 'none';

  // clothes: the trade's colour, the person's own shade of it, the era's stuff, wealth and season
  const base = tradeCloth(prof, ruler, f?.hue);
  const own = mixHex(base, hid(id, 8) > 0.5 ? '#f0e6d0' : '#2a2420', 0.08 + hid(id, 9) * 0.14);
  const stuff: Stuff = rich && era >= 1 ? 'fine' : era === 0 ? (prof === 'hunter' || hid(id, 10) < 0.35 ? 'hide' : 'wool') : hid(id, 10) < 0.5 ? 'linen' : 'wool';
  const dull = (x: string) => (poor ? mixHex(x, '#8a7f70', 0.35) : stuff === 'hide' ? mixHex(x, '#8a6a48', 0.55) : x);
  const garment: Garment = prof === 'priest' || prof === 'scholar' ? 'robe' : prof === 'child' ? 'smock' : !male ? 'dress' : era === 0 && stuff === 'hide' ? 'wrap' : 'tunic';
  const accentHue = f?.hue ?? Math.floor(hid(id, 11) * 360);
  const winter = w.seasonIdx === 3;
  const clothes: Clothes = {
    garment, stuff,
    length: garment === 'dress' || garment === 'robe' ? 0.92 + hid(id, 12) * 0.06 : garment === 'smock' ? 0.45 : garment === 'wrap' ? 0.38 : 0.3 + hid(id, 12) * 0.15,
    top: dull(own), under: dull(mixHex('#d9ccb0', own, 0.25)),
    legs: dull(male ? mixHex('#4a3b2e', own, 0.2) : mixHex(own, '#2a2420', 0.2)),
    belt: stuff === 'fine' ? '#5a3a1e' : '#4a3424', shoes: era === 0 ? '#5a4030' : '#3a2a1e',
    accent: rich ? '#c9a24a' : hsl(accentHue + (hid(id, 13) - 0.5) * 40, 0.45, 0.42),
    apron: prof === 'craftsman' || prof === 'woodcutter' ? '#5b3a20' : prof === 'farmer' && !male ? '#cdbf9e' : undefined,
    cloak: winter || ruler || (prof === 'hunter' && era === 0) ? dull(ruler ? hsl(accentHue, 0.62, 0.28) : prof === 'hunter' ? '#6a5038' : mixHex(own, '#3a3028', 0.45)) : undefined,
    trim: rich ? '#c9a24a' : stuff === 'fine' ? hsl(accentHue, 0.5, 0.5) : undefined,
    patched: poor, sleeves: prof === 'farmer' || prof === 'woodcutter' || prof === 'miner' ? 0.55 : stuff === 'hide' ? 0.4 : 1,
  };

  // what they wear on their head: the portrait's rules, then the cold
  const covers = age >= 16 && (prof === 'soldier' || (prof === 'priest' && !titled));
  let headwear: Headwear = 'none';
  if (ruler) headwear = 'crown';
  else if (titled) headwear = 'circlet';
  else if (prof === 'soldier' && age >= 16) headwear = era <= 1 ? 'cap' : 'helm';
  else if (covers) headwear = 'hood';
  else if (prof === 'scholar' && age >= 16) headwear = 'scholar';
  else if (prof === 'farmer' && hid(id, 6) > 0.4) headwear = 'straw';
  else if ((prof === 'fisher' || prof === 'miner') && hid(id, 6) > 0.3) headwear = 'cap';
  else if (winter && age > 6) headwear = era === 0 ? 'fur' : !male && hid(id, 14) > 0.4 ? 'veil' : 'hood';
  else if (!male && age > 30 && era >= 1 && hid(id, 14) > 0.7) headwear = 'veil';

  const tool: Tool = age < 12 ? 'none' : age > 66 ? 'staff' : TOOL[prof] ?? 'none';
  const eyes = EYES[Math.floor(g.eye * EYES.length)];
  const skin = mixHex(SKINS[si], health < 0.45 ? '#c8c4a8' : SKINS[si], 0.25);
  const lips = mixHex(SKINS[si], '#9a4a44', 0.32);
  const brows = age > 68 ? '#9a958c' : shade(youngHair, 0.9);
  const a: Omit<Appearance, 'key'> = {
    id, sex: c.sex, age, stature, build, weight, stoop, frail: Math.max(0, 1 - health * 1.6), genes: g,
    skin, hair, brows, eyes, lips, hairStyle, beard, wrinkles, freckles: si <= 1 ? g.freckles * 0.6 : 0,
    clothes, headwear, tool, era,
  };
  // one key for one body: ages a year apart look the same, so a body is rebuilt at most yearly
  const key = [id, Math.floor(age), Math.round(stature * 100), Math.round(build * 10), Math.round(weight * 10), hair, hairStyle, beard, headwear, tool, garment, clothes.top, clothes.cloak ?? '', clothes.apron ?? '', skin].join('|');
  return { ...a, key };
}
