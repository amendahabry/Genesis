import type { World } from '../sim/world';
import type { Citizen, ArchivedCitizen } from '../sim/types';
import { escapeHtml } from '../core/util';
import { factionColor } from '../render/renderer';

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

/** Procedural portrait: deterministic from id, aged by years, coloured by faction. */
export function portrait(w: World, c: Citizen | ArchivedCitizen, size = 64): string {
  const age = 'died' in c ? (c.died - c.born) / 120 : w.ageOf(c);
  const skins = ['#f1d3b5', '#e3b48f', '#c98e65', '#a46d48', '#7b4e33', '#5b3826'];
  const hairs = ['#2b1d14', '#4a3020', '#7a4b26', '#b0703a', '#d9b26a', '#1a1a1a', '#6b2b1a'];
  const skin = skins[Math.floor(h(c.id, 1) * skins.length)];
  let hair = hairs[Math.floor(h(c.id, 2) * hairs.length)];
  if (age > 55) hair = age > 68 ? '#e8e6e1' : '#a9a49c';
  const f = w.fById.get((c as Citizen).faction ?? (c as ArchivedCitizen).faction);
  const cloth = f ? factionColor(f.hue, 40) : '#556';
  const male = c.sex === 1;
  const eyeY = 30 + h(c.id, 3) * 2;
  const style = Math.floor(h(c.id, 4) * 3);
  const beard = male && age > 18 && h(c.id, 5) > 0.45;
  const scale = age < 14 ? 0.8 : 1;
  const wrinkles = age > 50 ? `<path d="M22 ${eyeY + 6}q2 2 4 0M38 ${eyeY + 6}q2 2 4 0" stroke="#0004" fill="none"/>` : '';
  const hairPath = male
    ? style === 0 ? `<path d="M17 28q0-15 15-15t15 15q-4-7-15-7t-15 7z" fill="${hair}"/>` : style === 1 ? `<path d="M16 30q-1-18 16-18t16 18l-3-6q-13-6-26 0z" fill="${hair}"/>` : `<path d="M18 24q14-14 28 0q-14-5-28 0z" fill="${hair}"/>`
    : style === 0 ? `<path d="M14 46q-4-34 18-34t18 34q-4-14-6-20q-12-4-24 0q-2 6-6 20z" fill="${hair}"/>` : style === 1 ? `<path d="M16 32q0-20 16-20t16 20q-3-10-16-10t-16 10z" fill="${hair}"/><circle cx="32" cy="11" r="6" fill="${hair}"/>` : `<path d="M15 40q-2-28 17-28t17 28l-4-14q-13-6-26 0z" fill="${hair}"/>`;
  return `<svg class="portrait" width="${size}" height="${size}" viewBox="0 0 64 64">
    <rect width="64" height="64" rx="10" fill="${f ? factionColor(f.hue, 18) : '#223'}"/>
    <g transform="translate(32 40) scale(${scale}) translate(-32 -40)">
    <path d="M10 64q2-16 22-16t22 16z" fill="${cloth}"/>
    <rect x="27" y="40" width="10" height="9" fill="${skin}"/>
    <ellipse cx="32" cy="31" rx="13" ry="15" fill="${skin}"/>
    ${hairPath}
    <circle cx="26.5" cy="${eyeY}" r="1.6" fill="#1b1410"/><circle cx="37.5" cy="${eyeY}" r="1.6" fill="#1b1410"/>
    <path d="M28 ${eyeY + 10}q4 ${'died' in c ? -1 : 2} 8 0" stroke="#7a3b2c" stroke-width="1.4" fill="none"/>
    ${beard ? `<path d="M20 34q12 22 24 0q-2 10-12 11q-10-1-12-11z" fill="${hair}"/>` : ''}
    ${wrinkles}
    ${(c as Citizen).title ? '<path d="M22 14l4-6 6 5 6-5 4 6z" fill="#e2b45a" stroke="#7a5a1a" stroke-width=".8"/>' : ''}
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
