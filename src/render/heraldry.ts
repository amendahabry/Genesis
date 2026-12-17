// Procedural heraldry: a coat of arms for every realm, read from the realm itself (the map and the interface).
// - The field takes the realm's colour; the metal, the division and the charge come from its id,
//   so the arms never change while the realm lives.
// - A realm that broke away from another (Faction.parent) bears its parent's charge on a field
//   divided differently: the arms show where it came from.
// - The shape follows the era (a round hide shield, then a kite, then a heater), and the crest
//   above it follows the government and rank as they are now: a feather for a tribe or chiefdom,
//   a coronet, a crown or an imperial crown for a monarchy, a laurel for a republic and a radiant
//   star for a theocracy. A fallen realm's arms are drawn grey.
import type { Faction } from '../sim/types';
import type { World } from '../sim/world';
import { govForm } from '../sim/politics';
import { eraOf } from '../sim/tech';

function hash(id: number, k: number) {
  let x = (id * 2246822519 + k * 3266489917 + 374761393) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 668265263) >>> 0; x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

const METALS = ['#e2b45a', '#e9e5da'];
const DIVISIONS = ['plain', 'pale', 'fess', 'bend', 'quarterly', 'chevron', 'chief', 'saltire'] as const;
type Division = (typeof DIVISIONS)[number];
export const CHARGES = ['sun', 'star', 'moon', 'tree', 'tower', 'mountain', 'waves', 'wheat', 'key', 'eye', 'boar', 'bird'] as const;
type Charge = (typeof CHARGES)[number];

export interface Arms {
  field: string; dark: string; metal: string; division: Division; charge: Charge;
  shape: 'round' | 'kite' | 'heater'; crest: 'feather' | 'coronet' | 'crown' | 'imperial' | 'laurel' | 'star'; fallen: boolean;
}

function rankOf(w: World, f: Faction) {
  let n = 0;
  for (const s of w.settlements) if (s.faction === f.id) n++;
  return n >= 8 ? 3 : n >= 4 ? 2 : n >= 2 ? 1 : 0;
}

function chargeOf(id: number) { return CHARGES[Math.floor(hash(id, 3) * CHARGES.length)]; }
function divisionOf(id: number) { return DIVISIONS[Math.floor(hash(id, 2) * DIVISIONS.length)]; }

/** The arms of a realm, as they stand now. */
export function armsOf(w: World, f: Faction): Arms {
  const parent = f.parent !== undefined ? w.fById.get(f.parent) : undefined;
  let division = divisionOf(f.id);
  let charge = chargeOf(f.id);
  if (parent) {
    // a cadet realm keeps its parent's charge and differs in the division
    charge = chargeOf(parent.id);
    const pd = divisionOf(parent.id);
    if (division === pd) division = DIVISIONS[(DIVISIONS.indexOf(pd) + 1 + Math.floor(hash(f.id, 4) * (DIVISIONS.length - 1))) % DIVISIONS.length];
  }
  const era = eraOf(f.techs);
  const form = govForm(f);
  const rank = rankOf(w, f);
  const crest = form === 'republic' ? 'laurel' : form === 'theocracy' ? 'star' : (['feather', 'coronet', 'crown', 'imperial'] as const)[rank];
  const fallen = !!f.dead;
  const sat = fallen ? 8 : 58;
  return {
    field: `hsl(${f.hue} ${sat}% 38%)`, dark: `hsl(${f.hue} ${sat}% 22%)`, metal: fallen ? '#9a9890' : METALS[hash(f.id, 1) < 0.5 ? 0 : 1],
    division, charge, shape: era <= 0 ? 'round' : era <= 2 ? 'kite' : 'heater', crest, fallen,
  };
}

// shield outlines in a 100 × 120 box (the crest sits above y = 22)
const SHAPES = {
  round: 'M50 26a42 42 0 1 1 0 84a42 42 0 1 1 0-84z',
  kite: 'M14 30q36-10 72 0q2 44-36 88q-38-44-36-88z',
  heater: 'M12 28h76v34q0 40-38 56q-38-16-38-56z',
};

function divisionSvg(d: Division, metal: string) {
  switch (d) {
    case 'pale': return `<rect x="50" y="20" width="50" height="100" fill="${metal}"/>`;
    case 'fess': return `<rect x="0" y="68" width="100" height="60" fill="${metal}"/>`;
    case 'bend': return `<path d="M0 20h22l78 78v22h-22l-78-78z" fill="${metal}"/>`;
    case 'quarterly': return `<rect x="50" y="20" width="50" height="48" fill="${metal}"/><rect x="0" y="68" width="50" height="60" fill="${metal}"/>`;
    case 'chevron': return `<path d="M0 108l50-46 50 46v-18l-50-46-50 46z" fill="${metal}"/>`;
    case 'chief': return `<rect x="0" y="20" width="100" height="26" fill="${metal}"/>`;
    case 'saltire': return `<path d="M0 30l10-10 90 90-10 10zM100 30l-10-10-90 90 10 10z" fill="${metal}"/>`;
    default: return '';
  }
}

/** The charge, drawn around (0, 0) in a box about 36 wide. */
function chargeSvg(c: Charge, ink: string, line: string) {
  const s = `fill="${ink}" stroke="${line}" stroke-width="1.6" stroke-linejoin="round"`;
  switch (c) {
    case 'sun': return `<g ${s}>${Array.from({ length: 12 }, (_, i) => `<path d="M0-19l3.2 7h-6.4z" transform="rotate(${i * 30})"/>`).join('')}<circle r="10"/></g>`;
    case 'star': return `<path ${s} d="M0-18l5.3 10.8 11.8 1.7-8.6 8.4 2 11.8L0 9.1l-10.5 5.6 2-11.8-8.6-8.4 11.8-1.7z"/>`;
    case 'moon': return `<path ${s} d="M5-17a17 17 0 1 0 0 34a21 21 0 0 1 0-34z"/>`;
    case 'tree': return `<g ${s}><path d="M-3 18v-14h6v14z"/><path d="M0-19l13 15h-7l9 10h-30l9-10h-7z"/></g>`;
    case 'tower': return `<path ${s} d="M-12 18v-24h-3v-12h6v5h5v-5h8v5h5v-5h6v12h-3v24zM-4 18v-9a4 4 0 0 1 8 0v9z"/>`;
    case 'mountain': return `<path ${s} d="M-19 15l13-24 7 11 5-8 13 21z"/>`;
    case 'waves': return `<g fill="none" stroke="${ink}" stroke-width="4.5" stroke-linecap="round">${[-9, 0, 9].map((y) => `<path d="M-17 ${y}q4.25-6 8.5 0t8.5 0t8.5 0t8.5 0"/>`).join('')}</g>`;
    case 'wheat': return `<g ${s}><path d="M-1 18h2v-30h-2z"/>${[-12, -5, 2].map((y) => `<ellipse cx="-4.5" cy="${y}" rx="3" ry="5.5" transform="rotate(-28 -4.5 ${y})"/><ellipse cx="4.5" cy="${y}" rx="3" ry="5.5" transform="rotate(28 4.5 ${y})"/>`).join('')}<ellipse cy="-18" rx="2.6" ry="5"/></g>`;
    case 'key': return `<g ${s}><path d="M-2.5-6h5v24h-5zM2.5 8h6v4h-6zM2.5 14h4v4h-4z"/><circle cy="-11" r="8"/><circle cy="-11" r="3.2" fill="${line}" stroke="none"/></g>`;
    case 'eye': return `<g ${s}><path d="M-18 0q18-17 36 0q-18 17-36 0z"/><circle r="6.5" fill="${line}" stroke="none"/></g>`;
    case 'boar': return `<path ${s} d="M-18 4q0-12 14-13q10-1 16 5l6 1-2 5-4-1q-1 8-8 10v6h-4v-5h-10v5h-4v-7q-4-2-4-6zM10 0l5-4"/>`;
    case 'bird': return `<path ${s} d="M-18-6q10-2 14 4l4-12 6 12q6-6 12-4q-6 4-8 10l-6 2-2 8h-4l-2-8-6-2q-2-6-8-10z"/>`;
  }
}

function crestSvg(c: Arms['crest'], metal: string) {
  const s = `fill="${metal}" stroke="#3a2a10" stroke-width="1.3" stroke-linejoin="round"`;
  switch (c) {
    case 'feather': return `<path ${s} d="M50 3q10 6 2 21h-4q-8-15 2-21z"/>`;
    case 'coronet': return `<path ${s} d="M34 22v-7l6 4 10-8 10 8 6-4v7z"/>`;
    case 'crown': return `<path ${s} d="M30 23l-3-15 10 7 6-11 7 9 7-9 6 11 10-7-3 15z"/>`;
    case 'imperial': return `<g ${s}><path d="M28 23l-3-14 9 5 4-10 12 6 12-6 4 10 9-5-3 14z"/><circle cx="50" cy="3.5" r="3"/></g>`;
    case 'laurel': return `<g fill="none" stroke="${metal}" stroke-width="2.6" stroke-linecap="round"><path d="M50 21q-16-1-20-14M50 21q16-1 20-14"/>${[0, 1, 2].map((i) => `<path d="M${35 - i * 2} ${17 - i * 4}l-5 1M${65 + i * 2} ${17 - i * 4}l5 1"/>`).join('')}</g>`;
    case 'star': return `<g ${s}>${Array.from({ length: 8 }, (_, i) => `<path d="M50 13l2-9h-4z" transform="rotate(${i * 45} 50 13)"/>`).join('')}<circle cx="50" cy="13" r="4.5"/></g>`;
  }
}

let uid = 0;
/** The arms as an SVG element string, `size` pixels wide (the height is 1.2 × the width). */
export function emblemSvg(a: Arms, size = 40, title = ''): string {
  const id = `em${++uid}`;
  const ink = a.metal, line = a.dark;
  // where the charge sits: under a chief it moves down, on a quartered field it sits in the first quarter's colour
  const cy = a.division === 'chief' ? 80 : a.shape === 'round' ? 68 : 64;
  const counter = a.division !== 'plain' && a.division !== 'chief' && a.division !== 'chevron';
  return `<svg class="emblem" width="${size}" height="${Math.round(size * 1.2)}" viewBox="0 0 100 120" role="img"${title ? ` aria-label="${title}"` : ''}>${title ? `<title>${title}</title>` : ''}
    <defs><clipPath id="${id}c"><path d="${SHAPES[a.shape]}"/></clipPath>
    <linearGradient id="${id}g" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient></defs>
    ${crestSvg(a.crest, a.metal)}
    <g clip-path="url(#${id}c)"><rect x="0" y="20" width="100" height="100" fill="${a.field}"/>${divisionSvg(a.division, a.metal)}
    ${counter ? `<g transform="translate(50 ${cy})"><circle r="23" fill="${a.field}" stroke="${a.metal}" stroke-width="2.5"/></g>` : ''}
    <g transform="translate(50 ${cy}) scale(${a.shape === 'round' ? 1.15 : 1.05})">${chargeSvg(a.charge, ink, line)}</g>
    <rect x="0" y="20" width="100" height="100" fill="url(#${id}g)"/></g>
    <path d="${SHAPES[a.shape]}" fill="none" stroke="${a.metal}" stroke-width="3.5"/><path d="${SHAPES[a.shape]}" fill="none" stroke="#000" stroke-opacity=".55" stroke-width="1" transform="translate(0 .5)"/>
  </svg>`;
}

/** A realm's arms as SVG markup for the interface. */
export function emblem(w: World, f: Faction | undefined, size = 40): string {
  if (!f) return '';
  return emblemSvg(armsOf(w, f), size, `Arms of the ${f.name}`.replace(/"/g, ''));
}

const imgCache = new Map<string, HTMLImageElement>();
/** A realm's arms as an image for drawing on a canvas (ready once `complete`), cached by what they show. */
export function emblemImage(w: World, f: Faction): HTMLImageElement {
  const a = armsOf(w, f);
  const key = `${f.id}|${a.field}|${a.metal}|${a.division}|${a.charge}|${a.shape}|${a.crest}`;
  let img = imgCache.get(key);
  if (!img) {
    img = new Image();
    const svg = emblemSvg(a, 100).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    imgCache.set(key, img);
    if (imgCache.size > 400) imgCache.delete(imgCache.keys().next().value!);
  }
  return img;
}
