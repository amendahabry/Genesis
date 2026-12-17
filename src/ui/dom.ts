import type { World } from '../sim/world';
import type { Citizen, ArchivedCitizen } from '../sim/types';
import { escapeHtml } from '../core/util';
import { factionColor } from '../render/renderer';
import { eraOf } from '../sim/tech';

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const esc = escapeHtml;

export function el(tag: string, cls?: string, html?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

// Clickable entity links (handled by a delegated listener in the app).
export function citLink(w: World, id: number, label?: string): string {
  const c = w.cById.get(id);
  const a = c ?? w.archive.get(id);
  if (!a) return '<span class="muted">unknown</span>';
  const name = label ?? `${a.name} ${a.surname}`;
  return c ? `<a class="lnk cit" data-cit="${id}">${esc(name)}</a>` : `<a class="lnk dead" data-cit="${id}" title="deceased">${esc(name)} †</a>`;
}
export function setLink(w: World, id: number): string {
  const s = w.sById.get(id) ?? w.ruins.find((r) => r.id === id);
  if (!s) return '<span class="muted">—</span>';
  return w.sById.has(id) ? `<a class="lnk set" data-set="${id}">${esc(s.name)}</a>` : `<span class="muted">${esc(s.name)} (ruins)</span>`;
}
export function facLink(w: World, id: number): string {
  const f = w.fById.get(id);
  if (!f) return '<span class="muted">—</span>';
  return `<a class="lnk fac" data-fac="${id}"><i class="sw" style="background:${factionColor(f.hue)}"></i>${esc(f.name)}</a>${f.dead ? ' <span class="muted">(fallen)</span>' : ''}`;
}
export function relName(w: World, id: number): string {
  if (id < 0) return '<span class="muted">none</span>';
  const r = w.religions.find((x) => x.id === id);
  return r ? `<span class="relig" style="--h:${r.hue}">${esc(r.name)}</span>` : '<span class="muted">—</span>';
}

export function bar(v: number, label: string, cls = '', text?: string): string {
  const pct = Math.max(0, Math.min(1, v)) * 100;
  // a long reading (such as "1506 / 1410 · 33 days") takes the room it needs instead of wrapping
  if ((text ?? '').length > 5) cls += ' wide';
  return `<div class="bar ${cls}"><span class="bl">${label}</span><span class="bt"><i style="width:${pct.toFixed(0)}%"></i></span><span class="bv">${text ?? Math.round(pct)}</span></div>`;
}

export function stat(label: string, value: string, sub = ''): string {
  return `<div class="stat"><div class="sv">${value}</div><div class="sl">${label}</div>${sub ? `<div class="ss">${sub}</div>` : ''}</div>`;
}

function h(id: number, k: number) {
  let x = (id * 2654435761 + k * 40503) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

/** A string's hash in [0, 1), for traits shared by a family (the surname). */
function hs(str: string, k: number) {
  let x = 2166136261 ^ k;
  for (let i = 0; i < str.length; i++) x = Math.imul(x ^ str.charCodeAt(i), 16777619);
  return h(x >>> 0, k);
}
let pid = 0;

/**
 * Procedural portrait, from what the simulation knows of the person: sex and age (a child is smaller,
 * hair greys, lines come), the family (skin and hair colour follow the surname, with a little of the
 * person's own), the work they do (a soldier's helmet and mail, a priest's hood, a scholar's cap, a
 * farmer's straw hat, a craftsman's apron…), their wealth (fine cloth and a gold collar, or patched
 * homespun), a ruler's crown and cloak, and the era of their people (the helmet's make). The rest of
 * the face (hair style, beard, eyes) is drawn from the person's id, so it never changes.
 */
export function portrait(w: World, c: Citizen | ArchivedCitizen, size = 64): string {
  const dead = 'died' in c;
  const age = dead ? (c.died - c.born) / 120 : w.ageOf(c);
  const skins = ['#f1d3b5', '#e6bb95', '#d3a079', '#b67f57', '#8c5c3b', '#64402a'];
  const hairs = ['#2b1d14', '#4a3020', '#7a4b26', '#b0703a', '#d9b26a', '#1a1a1a', '#6b2b1a'];
  const fam = c.surname || String(c.id);
  const si = Math.max(0, Math.min(skins.length - 1, Math.floor(hs(fam, 1) * skins.length) + (h(c.id, 1) < 0.2 ? -1 : h(c.id, 1) > 0.8 ? 1 : 0)));
  const skin = skins[si];
  let hair = hairs[h(c.id, 2) < 0.75 ? Math.floor(hs(fam, 2) * hairs.length) : Math.floor(h(c.id, 2) * hairs.length)];
  if (age > 55) hair = age > 68 ? '#e8e6e1' : '#a9a49c';
  const f = w.fById.get(c.faction);
  const era = f ? eraOf(f.techs) : 0;
  const prof = (c as Citizen).prof ?? (c as ArchivedCitizen).prof ?? 'idle';
  const wealth = (c as Citizen).wealth ?? 0;
  const ruler = !!c.title && !!f && f.ruler === c.id;
  const titled = !!c.title;
  const rich = titled || wealth > 1200, poor = !titled && !dead && wealth < 15 && prof !== 'child';
  const male = c.sex === 1;
  const id = `p${++pid}`;
  const eyeY = 30 + h(c.id, 3) * 2;
  const style = Math.floor(h(c.id, 4) * 3);
  const beard = male && age > 18 && h(c.id, 5) > 0.45;
  const scale = age < 14 ? 0.78 : 1;
  const kin = f ? factionColor(f.hue, 40) : '#556';
  // clothes: the work first, then rank and wealth
  const cloth = ruler ? (f ? factionColor(f.hue, 32) : '#423') : prof === 'soldier' ? '#7d8590' : prof === 'priest' ? '#d8d0bd' : prof === 'scholar' ? '#2e3a5c'
    : prof === 'merchant' ? (f ? factionColor(f.hue, 46) : '#556') : prof === 'farmer' ? '#7a6a45' : prof === 'fisher' ? '#4d6270' : prof === 'hunter' ? '#55603a'
    : prof === 'woodcutter' ? '#6b4a2e' : prof === 'miner' ? '#5a5650' : prof === 'craftsman' ? '#8a6a4c' : kin;
  let clothes = `<path d="M8 64q2-17 24-17t24 17z" fill="${cloth}"/>`;
  if (prof === 'soldier') clothes += `<path d="M8 64q2-17 24-17t24 17z" fill="url(#${id}m)"/><path d="M26 64v-15h12v15z" fill="${kin}"/>`;
  if (prof === 'craftsman') clothes += '<path d="M22 64v-13q10-3 20 0v13z" fill="#5b3a20"/>';
  if (prof === 'priest') clothes += `<path d="M27 49l5 15 5-15" stroke="${f ? factionColor(f.hue, 35) : '#334'}" stroke-width="3" fill="none"/>`;
  if (ruler) clothes += '<path d="M10 64q3-13 13-16q9 6 18 0q10 3 13 16" fill="none" stroke="#f1ece0" stroke-width="4"/><g fill="#222">' + [16, 24, 40, 48].map((x) => `<circle cx="${x}" cy="${x < 32 ? 54 - (x - 16) * 0.4 : 54 - (48 - x) * 0.4}" r=".9"/>`).join('') + '</g>';
  else if (rich) clothes += '<path d="M23 48q9 7 18 0" stroke="#e2b45a" stroke-width="2" fill="none"/><circle cx="32" cy="55" r="1.8" fill="#e2b45a"/>';
  if (poor) clothes += '<path d="M15 58h6v5h-6zM42 56h5v5h-5z" fill="#0003" stroke="#0004" stroke-width=".6"/>';
  const wrinkles = age > 50 ? `<path d="M21.5 ${eyeY + 5}q2 2 4 0M38.5 ${eyeY + 5}q2 2 4 0M26 22q6-2 12 0" stroke="#0003" fill="none"/>` : '';
  const hairPath = male
    ? style === 0 ? `<path d="M17 28q0-15 15-15t15 15q-4-7-15-7t-15 7z" fill="${hair}"/>` : style === 1 ? `<path d="M16 30q-1-18 16-18t16 18l-3-6q-13-6-26 0z" fill="${hair}"/>` : `<path d="M18 24q14-14 28 0q-14-5-28 0z" fill="${hair}"/>`
    : style === 0 ? `<path d="M14 46q-4-34 18-34t18 34q-4-14-6-20q-12-4-24 0q-2 6-6 20z" fill="${hair}"/>` : style === 1 ? `<path d="M16 32q0-20 16-20t16 20q-3-10-16-10t-16 10z" fill="${hair}"/><circle cx="32" cy="11" r="6" fill="${hair}"/>` : `<path d="M15 40q-2-28 17-28t17 28l-4-14q-13-6-26 0z" fill="${hair}"/>`;
  // what they wear on their head
  let head = '';
  // a helmet or a hood covers the hair
  const covers = age >= 16 && (prof === 'soldier' || (prof === 'priest' && !titled));
  if (ruler) head = '<path d="M21 17l3-9 5 5 3-7 3 7 5-5 3 9z" fill="#e2b45a" stroke="#7a5a1a" stroke-width=".8"/><circle cx="32" cy="12" r="1.3" fill="#c33"/>';
  else if (titled) head = '<path d="M23 16l3-5 6 4 6-4 3 5z" fill="#e2b45a" stroke="#7a5a1a" stroke-width=".8"/>';
  else if (prof === 'soldier' && age >= 16) head = era <= 1 ? '<path d="M16 27q0-16 16-16t16 16q-16-5-32 0z" fill="#7a5634"/>'
    : era <= 3 ? '<path d="M16 28q0-17 16-17t16 17q-16-5-32 0z" fill="#9aa1aa" stroke="#5d636b" stroke-width=".8"/><path d="M30.5 24h3v10h-3z" fill="#8a9099"/>'
    : '<path d="M11 25q21-8 42 0l-4 3q-17-5-34 0z" fill="#8f969f"/><path d="M17 24q0-13 15-13t15 13z" fill="#a3aab3" stroke="#5d636b" stroke-width=".8"/>';
  else if (prof === 'priest' && age >= 16) head = `<path d="M12 50q-2-38 20-38t20 38q-4-16-6-22q-14-6-28 0q-2 6-6 22z" fill="#cfc6b0"/>`;
  else if (prof === 'scholar' && age >= 16) head = '<path d="M17 21q15-9 30 0v-4q-15-8-30 0z" fill="#1f2840"/><path d="M19 18q13-10 26 0" fill="#1f2840"/>';
  else if (prof === 'farmer' && h(c.id, 6) > 0.4) head = '<ellipse cx="32" cy="20" rx="20" ry="4.5" fill="#d9bd6e" stroke="#a88b3e" stroke-width=".8"/><path d="M22 20q2-10 10-10t10 10z" fill="#d9bd6e" stroke="#a88b3e" stroke-width=".8"/>';
  else if (prof === 'fisher' && h(c.id, 6) > 0.3) head = '<path d="M18 23q0-12 14-12t14 12z" fill="#7a3b36"/><path d="M18 23h28v3h-28z" fill="#5e2c28"/>';
  else if (prof === 'miner' && h(c.id, 6) > 0.3) head = '<path d="M18 23q0-11 14-11t14 11z" fill="#5a4a3a"/>';
  return `<svg class="portrait" width="${size}" height="${size}" viewBox="0 0 64 64">
    <defs><radialGradient id="${id}b" cx=".5" cy=".35" r=".8"><stop offset="0" stop-color="${f ? factionColor(f.hue, 26) : '#2a3044'}"/><stop offset="1" stop-color="${f ? factionColor(f.hue, 12) : '#151a26'}"/></radialGradient>
    <pattern id="${id}m" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="none" stroke="#0004" stroke-width=".6"/></pattern></defs>
    <rect width="64" height="64" rx="10" fill="url(#${id}b)"/>
    <g transform="translate(32 40) scale(${scale}) translate(-32 -40)">
    ${clothes}
    <rect x="27" y="40" width="10" height="9" fill="${skin}"/><rect x="27" y="40" width="10" height="4" fill="#0002"/>
    <ellipse cx="19" cy="${eyeY + 2}" rx="2.4" ry="3.6" fill="${skin}"/><ellipse cx="45" cy="${eyeY + 2}" rx="2.4" ry="3.6" fill="${skin}"/>
    <ellipse cx="32" cy="31" rx="13" ry="15" fill="${skin}"/>
    <ellipse cx="32" cy="37" rx="11" ry="8" fill="#000" opacity=".06"/>
    ${covers && !titled ? '' : hairPath}
    <path d="M23.5 ${eyeY - 3.2}q3-1.6 6 0M34.5 ${eyeY - 3.2}q3-1.6 6 0" stroke="${age > 68 ? '#9a958c' : hair}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
    ${dead ? `<path d="M24.5 ${eyeY}h4M35.5 ${eyeY}h4" stroke="#1b1410" stroke-width="1.3"/>` : `<circle cx="26.5" cy="${eyeY}" r="1.6" fill="#1b1410"/><circle cx="37.5" cy="${eyeY}" r="1.6" fill="#1b1410"/><circle cx="27" cy="${eyeY - 0.5}" r=".45" fill="#fff8"/><circle cx="38" cy="${eyeY - 0.5}" r=".45" fill="#fff8"/>`}
    <path d="M32 ${eyeY + 1.5}q-1.8 4.5-0.2 5.4q1 .4 2-.2" stroke="#0003" stroke-width="1.1" fill="none" stroke-linecap="round"/>
    <path d="M28 ${eyeY + 10}q4 ${dead ? -1 : 2} 8 0" stroke="#7a3b2c" stroke-width="1.4" fill="none" stroke-linecap="round"/>
    ${!male && age > 14 && age < 60 ? `<ellipse cx="24" cy="${eyeY + 6}" rx="2.6" ry="1.6" fill="#d06a5a" opacity=".18"/><ellipse cx="40" cy="${eyeY + 6}" rx="2.6" ry="1.6" fill="#d06a5a" opacity=".18"/>` : ''}
    ${beard ? `<path d="M20 34q12 22 24 0q-2 10-12 11q-10-1-12-11z" fill="${hair}"/>` : ''}
    ${wrinkles}
    ${head}
    </g></svg>`;
}

export function ago(w: World, t: number) {
  const y = (w.tick - t) / 120;
  if (y < 1) return `${Math.max(1, Math.round((w.tick - t) / 30))} season${Math.round((w.tick - t) / 30) === 1 ? '' : 's'} ago`;
  return `${Math.floor(y)} yr${Math.floor(y) === 1 ? '' : 's'} ago`;
}

export function toast(msg: string, kind = '') {
  const box = document.getElementById('toasts');
  if (!box) return;
  if (Array.from(box.children).some((c) => c.innerHTML === msg && !c.classList.contains('out'))) return;
  const t = el('div', `toast ${kind}`, msg);
  box.appendChild(t);
  setTimeout(() => t.classList.add('out'), 5200);
  setTimeout(() => t.remove(), 6000);
  while (box.children.length > 4) box.firstChild?.remove();
}
