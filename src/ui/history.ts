// ─── The History dialog: chronicle with causes, timeline, wars, realms,
// legends and a searchable archive. Reads the world; never changes it.

import type { World } from '../sim/world';
import { DAYS_PER_YEAR, type EventCat, type Faction, type WorldEvent } from '../sim/types';
import { causeChain, realmHistory, turningPoints, warSummary, legendName, epithetOf } from '../sim/history';
import { factionColor } from '../render/renderer';
import { openModal } from './modals';
import { esc, facLink, citLink, setLink } from './dom';
import { emblem } from '../render/heraldry';
import { ideasTab } from './mind';

const CAT_ICON: Record<EventCat, string> = { birth: '👶', death: '⚰️', social: '💬', economy: '💰', politics: '👑', war: '⚔️', disaster: '🌪️', discovery: '💡', religion: '🔆', settlement: '🏘️', divine: '✨' };
const yr = (t: number) => Math.floor(t / DAYS_PER_YEAR) + 1;
type Tab = 'chronicle' | 'timeline' | 'wars' | 'realms' | 'legends' | 'ideas' | 'search';
const TABS: [Tab, string][] = [['chronicle', '📜 Chronicle'], ['timeline', '🕰️ Timeline'], ['wars', '⚔️ Wars'], ['realms', '👑 Realms'], ['legends', '🌟 Legends'], ['ideas', '💭 Ideas'], ['search', '🔎 Archive']];

function evLine(e: WorldEvent, why = true) {
  return `<p class="ce imp${e.imp}" data-imp="${e.imp}" data-ev="${e.id}">${CAT_ICON[e.cat]} ${esc(e.txt)}${why && e.causes?.length ? ` <button class="why" data-why="${e.id}" title="Show the recorded causes">why?</button>` : ''}</p>`;
}

function whyHtml(w: World, id: number): string {
  const e = w.eventById(id);
  if (!e) return '';
  const chain = causeChain(w, e, 4);
  if (!chain.length) return '<div class="whybox muted small">The recorded causes have been forgotten.</div>';
  return `<div class="whybox">${chain.map(({ e: c, depth }) => `<div class="wc" style="margin-left:${(depth - 1) * 16}px"><span class="muted">${'↳'} Y${yr(c.t)}</span> <a class="lnk" data-ev="${c.id}">${CAT_ICON[c.cat]} ${esc(c.txt)}</a></div>`).join('')}</div>`;
}

// ─── chronicle ──────────────────────────────────────────────────────────────
function chronicleTab(w: World) {
  const years = new Map<number, WorldEvent[]>();
  for (const e of w.chronicle) {
    const y = yr(e.t);
    if (!years.has(y)) years.set(y, []);
    years.get(y)!.push(e);
  }
  const ys = Array.from(years.keys()).sort((a, b) => b - a);
  return `<div class="chron-tools"><input id="ch-q" placeholder="Filter the chronicle…"><select id="ch-imp"><option value="3">Notable</option><option value="4">Major</option><option value="5">Epochal</option></select>
    <label class="small muted"><input type="checkbox" id="ch-caused"> only events with known causes</label></div>
  <div class="chron">${ys.map((y) => `<div class="cy" data-y="${y}"><h4>Year ${y}</h4>${years.get(y)!.map((e) => evLine(e)).join('')}</div>`).join('') || '<p class="muted">Nothing of note has happened yet.</p>'}</div>`;
}
function wireChronicle(m: HTMLElement) {
  const filter = () => {
    const q = (m.querySelector('#ch-q') as HTMLInputElement).value.toLowerCase();
    const imp = +(m.querySelector('#ch-imp') as HTMLSelectElement).value;
    const caused = (m.querySelector('#ch-caused') as HTMLInputElement).checked;
    m.querySelectorAll('.cy').forEach((y) => {
      let any = false;
      y.querySelectorAll('.ce').forEach((p) => {
        const el = p as HTMLElement;
        const show = +el.dataset.imp! >= imp && (!q || el.textContent!.toLowerCase().includes(q)) && (!caused || !!el.querySelector('.why'));
        el.style.display = show ? '' : 'none';
        any ||= show;
      });
      (y as HTMLElement).style.display = any ? '' : 'none';
    });
  };
  m.querySelector('#ch-q')?.addEventListener('input', filter);
  m.querySelector('#ch-imp')?.addEventListener('change', filter);
  m.querySelector('#ch-caused')?.addEventListener('change', filter);
}

// ─── timeline ───────────────────────────────────────────────────────────────
function timelineTab(w: World) {
  const now = Math.max(1, w.tick);
  const facs = w.factions.filter((f) => (w.stats.some((p) => (p.facPop[f.id] ?? 0) >= 8)) || !f.dead).sort((a, b) => a.founded - b.founded);
  const W = 920, left = 170, rowH = 17, top = 34;
  const x = (t: number) => left + (Math.max(0, t) / now) * (W - left - 10);
  const H = top + facs.length * rowH + 10;
  const years = yr(now);
  const step = years > 400 ? 100 : years > 160 ? 50 : years > 60 ? 20 : 10;
  let svg = '';
  for (let y = 0; y <= years; y += step) svg += `<line x1="${x(y * DAYS_PER_YEAR)}" y1="${top - 6}" x2="${x(y * DAYS_PER_YEAR)}" y2="${H}" class="tl-grid"/><text x="${x(y * DAYS_PER_YEAR)}" y="${top - 10}" class="tl-year">Y${y + 1}</text>`;
  // epochal events on the top rail
  for (const e of w.chronicle) if (e.imp >= 5) svg += `<circle cx="${x(e.t)}" cy="${top - 22}" r="3.2" class="tl-ev tl-${e.cat}" data-ev="${e.id}"><title>Y${yr(e.t)}: ${esc(e.txt)}</title></circle>`;
  facs.forEach((f, i) => {
    const y = top + i * rowH;
    const end = f.dead ?? now;
    svg += `<text x="${left - 6}" y="${y + 11}" class="tl-name" data-fac="${f.id}">${esc(f.name.length > 24 ? f.name.slice(0, 23) + '…' : f.name)}</text>`;
    svg += `<rect x="${x(f.founded)}" y="${y + 3}" width="${Math.max(2, x(end) - x(f.founded))}" height="${rowH - 6}" rx="3" fill="${factionColor(f.hue, 48, f.dead ? 0.45 : 0.9)}" data-fac="${f.id}"><title>${esc(f.name)}: Y${yr(f.founded)}–${f.dead ? 'Y' + yr(f.dead) : 'now'}</title></rect>`;
    for (const h of f.hist) {
      const g = h.txt === 'Entered a golden age' ? '★' : /^Reformed|^Revolution|^Coup/.test(h.txt) ? '⚖' : /^Conquered /.test(h.txt) ? '▲' : '';
      if (g) svg += `<text x="${x(h.t)}" y="${y + 12}" class="tl-mark">${g}<title>Y${yr(h.t)}: ${esc(h.txt)}</title></text>`;
    }
  });
  for (const r of w.ext.wars) {
    const ia = facs.findIndex((f) => f.id === r.a), ib = facs.findIndex((f) => f.id === r.b);
    if (ia < 0 || ib < 0) continue;
    const xs = x(r.start), xe = x(r.end ?? now);
    for (const i of [ia, ib]) svg += `<rect x="${xs}" y="${top + i * rowH + rowH - 4}" width="${Math.max(1.5, xe - xs)}" height="2.5" class="tl-war"><title>${esc(r.name)}</title></rect>`;
    svg += `<line x1="${xs}" y1="${top + ia * rowH + rowH / 2}" x2="${xs}" y2="${top + ib * rowH + rowH / 2}" class="tl-warline" data-war="${r.id}"><title>${esc(r.name)}</title></line>`;
  }
  return `<p class="muted small">Each bar is a people, from its birth to its fall. Red lines are wars (hover for names), ★ golden ages, ▲ conquests, ⚖ changes of government. Dots on the top rail are epochal events: hover to read, click to see them on the map.</p>
    <div class="tl-wrap"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="timeline">${svg}</svg></div>`;
}

// ─── wars ───────────────────────────────────────────────────────────────────
function warsTab(w: World) {
  const ws = w.ext.wars.slice().reverse();
  if (!ws.length) return '<p class="muted">No wars have been fought. Yet.</p>';
  const side = (id: number, name: string) => (w.fById.has(id) ? facLink(w, id) : esc(name));
  return `<ul class="list wars">${ws.map((r) => {
    const causes = r.causes.map((id) => w.eventById(id)).filter((e): e is WorldEvent => !!e);
    return `<li class="war"><details><summary><b>${esc(r.name)}</b> <span class="muted">Y${yr(r.start)}–${r.end !== undefined ? 'Y' + yr(r.end) : 'now'} · ${r.battles.length} battle${r.battles.length === 1 ? '' : 's'} · ${r.dead[0] + r.dead[1]} dead${r.end === undefined ? ' · <span class="warn">ongoing</span>' : r.winner !== undefined ? ` · ${r.winner === r.a ? esc(r.aAdj) : esc(r.bAdj)} victory` : ' · no victor'}</span></summary>
      <div class="wbody"><div>${side(r.a, r.aName)} <span class="vs">⚔</span> ${side(r.b, r.bName)}</div><p>${esc(warSummary(w, r))}</p>
      ${causes.length ? `<div class="small muted">Recorded causes:</div>${causes.map((e) => `<div class="wc">↳ <a class="lnk" data-ev="${e.id}">Y${yr(e.t)} ${esc(e.txt)}</a></div>`).join('')}` : ''}
      ${r.battles.length ? `<table class="tbl"><tr><th>Year</th><th>Battle</th><th>Victor</th><th>Losses</th></tr>${r.battles.map((b) => `<tr><td>Y${yr(b.t)}</td><td>${setLink(w, b.set) === '<span class="muted">—</span>' ? esc(b.setName) : setLink(w, b.set)}</td><td>${b.winner === r.a ? esc(r.aAdj) : esc(r.bAdj)}</td><td class="muted">${b.lossA} attackers, ${b.lossD} defenders</td></tr>`).join('')}</table>` : ''}</div></details></li>`;
  }).join('')}</ul>`;
}

// ─── realms ─────────────────────────────────────────────────────────────────
function cultureChart(f: Faction) {
  const h = f.cultureHist;
  if (!h || h.length < 2) return '';
  const W = 420, H = 110, t0 = h[0][0], t1 = h[h.length - 1][0];
  const col = ['#a58bff', '#f07b6b', '#e0b85a', '#7fc7ff', '#7ee0a6'];
  const names = ['collectivism', 'militarism', 'tradition', 'piety', 'openness'];
  let svg = '';
  for (let k = 1; k <= 5; k++) svg += `<polyline fill="none" stroke="${col[k - 1]}" stroke-width="1.6" points="${h.map((p) => `${((p[0] - t0) / Math.max(1, t1 - t0)) * (W - 10) + 5},${H - 5 - p[k] * (H - 10)}`).join(' ')}"/>`;
  return `<div class="cbox"><h4>Culture over time (Y${yr(t0)}–Y${yr(t1)})</h4><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${svg}</svg><div class="legend small">${names.map((n, i) => `<span><i style="background:${col[i]}"></i>${n}</span>`).join('')}</div></div>`;
}
function realmBody(w: World, f: Faction) {
  const tps = turningPoints(w, f);
  return `<div class="realm-head">${emblem(w, f, 54)}<h3>${esc(f.name)} ${f.dead ? '<span class="muted">(fallen)</span>' : ''}</h3></div>
    <div class="bio">${realmHistory(w, f).map((p) => `<p>${esc(p)}</p>`).join('')}</div>
    ${tps.length ? `<section class="sec"><h3>Turning points</h3><ul class="list">${tps.map((tp) => `<li><b>Y${yr(tp.t)}–Y${yr(tp.t) + 10}</b>: ${tp.change > 0 ? 'grew' : 'shrank'} from ${tp.pop0} to ${tp.pop1} people (${tp.change > 0 ? '+' : ''}${Math.round(tp.change * 100)}%)${tp.events.length ? `<div class="small muted">In the same years:</div>${tp.events.map((e) => `<div class="wc">· <a class="lnk" data-ev="${e.id}">Y${yr(e.t)} ${esc(e.txt)}</a></div>`).join('')}` : ''}</li>`).join('')}</ul></section>` : ''}
    ${cultureChart(f)}
    <p><a class="lnk" data-fac="${f.id}">Open in the inspector →</a></p>`;
}
function realmsTab(w: World) {
  const fs = w.factions.filter((f) => !f.dead || w.stats.some((p) => (p.facPop[f.id] ?? 0) >= 8)).sort((a, b) => (a.dead ? 1 : 0) - (b.dead ? 1 : 0) || (b._pop ?? 0) - (a._pop ?? 0));
  return `<div class="realms"><ul class="list realm-list">${fs.map((f) => `<li><a class="rpick" data-realm="${f.id}">${emblem(w, f, 20)}${esc(f.name)}${f.dead ? ' †' : ''}</a></li>`).join('')}</ul>
    <div class="realm-body" id="realm-body">${fs[0] ? realmBody(w, fs[0]) : ''}</div></div>`;
}

// ─── legends ────────────────────────────────────────────────────────────────
function legendsTab(w: World) {
  const dead = Array.from(w.archive.values()).filter((a) => a.renown > 45).sort((a, b) => b.renown - a.renown).slice(0, 40);
  const living = w.citizens.filter((c) => c.renown > 45).sort((a, b) => b.renown - a.renown).slice(0, 20);
  const houses = w.ext.dynasties.slice().sort((a, b) => b.prestige - a.prestige).slice(0, 12);
  const row = (p: { id: number; title?: string; renown: number }, extra: string) => `<li>${citLink(w, p.id, legendName(p as never))} <span class="muted">${p.title ? esc(p.title) + ' · ' : ''}${extra} · renown ${Math.round(p.renown)}</span></li>`;
  return `<div class="cols2"><section class="sec"><h3>Legends of the past</h3><ul class="list people">${dead.map((a) => row(a, `Y${a.born < 0 ? '?' : yr(a.born)}–Y${yr(a.died)}, ${esc(a.cause)}`)).join('') || '<li class="muted">None yet.</li>'}</ul></section>
    <section class="sec"><h3>Living legends</h3><ul class="list people">${living.map((c) => row(c, `${Math.floor(w.ageOf(c))}y${epithetOf(c) ? '' : ''}`)).join('') || '<li class="muted">None yet.</li>'}</ul>
    <h3 style="margin-top:14px">Great houses</h3><ul class="list">${houses.map((d) => `<li><a class="lnk" data-dyn="${d.id}">House of ${esc(d.name)}</a> <span class="muted">· prestige ${Math.round(d.prestige)} · ${d.reigns.length} reign${d.reigns.length === 1 ? '' : 's'}</span></li>`).join('') || '<li class="muted">No ruling houses yet.</li>'}</ul></section></div>`;
}

// ─── archive search ─────────────────────────────────────────────────────────
function searchTab() {
  return `<div class="form"><label>Search everything<input id="hs-q" placeholder="a name, a place, a faith, a war, 'plague', 'coup'…" autocomplete="off"></label></div><div id="hs-res" class="hs-res"><p class="muted">Type at least two letters. Searches events, people living and dead, settlements and ruins, peoples and wars.</p></div>`;
}
function runSearch(w: World, q: string): string {
  const s = q.trim().toLowerCase();
  if (s.length < 2) return '<p class="muted">Type at least two letters.</p>';
  const seen = new Set<number>();
  const evs: WorldEvent[] = [];
  for (const L of [w.chronicle, w.events, w.ext.pinned]) for (let i = L.length - 1; i >= 0 && evs.length < 60; i--) {
    const e = L[i];
    if (!seen.has(e.id) && e.txt.toLowerCase().includes(s)) { seen.add(e.id); evs.push(e); }
  }
  evs.sort((a, b) => b.t - a.t);
  const people: number[] = [];
  for (const c of w.citizens) if (`${c.name} ${c.surname}`.toLowerCase().includes(s)) { people.push(c.id); if (people.length >= 20) break; }
  for (const a of w.archive.values()) { if (people.length >= 40) break; if (`${a.name} ${a.surname} ${a.epithet ?? ''}`.toLowerCase().includes(s)) people.push(a.id); }
  const sets = [...w.settlements, ...w.ruins].filter((x) => x.name.toLowerCase().includes(s)).slice(0, 20);
  const facs = w.factions.filter((f) => `${f.name} ${f.adjective}`.toLowerCase().includes(s)).slice(0, 20);
  const wars = w.ext.wars.filter((r) => `${r.name} ${r.aName} ${r.bName}`.toLowerCase().includes(s)).slice(0, 20);
  const block = (title: string, html: string, n: number) => (n ? `<section class="sec"><h3>${title} <span class="muted">(${n})</span></h3>${html}</section>` : '');
  const out = block('Peoples', `<ul class="list">${facs.map((f) => `<li>${facLink(w, f.id)} <span class="muted">Y${yr(f.founded)}–${f.dead ? 'Y' + yr(f.dead) : 'now'}</span></li>`).join('')}</ul>`, facs.length)
    + block('Wars', `<ul class="list">${wars.map((r) => `<li><b>${esc(r.name)}</b> <span class="muted">Y${yr(r.start)}–${r.end !== undefined ? 'Y' + yr(r.end) : 'now'}</span><div class="small">${esc(warSummary(w, r))}</div></li>`).join('')}</ul>`, wars.length)
    + block('People', `<ul class="list people">${people.map((id) => { const p = w.cById.get(id) ?? w.archive.get(id)!; return `<li>${citLink(w, id, legendName(p))} <span class="muted">${p.title ? esc(p.title) : ''}</span></li>`; }).join('')}</ul>`, people.length)
    + block('Places', `<ul class="list">${sets.map((x) => `<li>${setLink(w, x.id)} <span class="muted">founded Y${yr(x.founded)}</span></li>`).join('')}</ul>`, sets.length)
    + block('Events', evs.map((e) => `<div class="hs-ev"><span class="muted">Y${yr(e.t)}</span> ${evLine(e)}</div>`).join(''), evs.length);
  return out || '<p class="muted">Nothing in the records matches.</p>';
}

// ─── dialog ─────────────────────────────────────────────────────────────────
export function historyDialog(w: World, tab: Tab = 'chronicle', idea?: string) {
  const render = (t: Tab) => (t === 'chronicle' ? chronicleTab(w) : t === 'timeline' ? timelineTab(w) : t === 'wars' ? warsTab(w) : t === 'realms' ? realmsTab(w) : t === 'legends' ? legendsTab(w) : t === 'ideas' ? ideasTab(w, idea) : searchTab());
  const m = openModal(`History of ${esc(w.settings.name)}`, `<div class="htabs">${TABS.map(([k, l]) => `<button data-htab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div id="hbody">${render(tab)}</div>`, 'wide history');
  const body = m.querySelector('#hbody') as HTMLElement;
  const wire = (t: Tab) => {
    if (t === 'chronicle') wireChronicle(m);
    if (t === 'search') {
      const q = m.querySelector('#hs-q') as HTMLInputElement;
      let timer = 0;
      q.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(() => { (m.querySelector('#hs-res') as HTMLElement).innerHTML = runSearch(w, q.value); }, 150); });
      setTimeout(() => q.focus(), 0);
    }
  };
  wire(tab);
  if (idea) m.querySelector(`#idea-${idea.replace('.', '-')}`)?.scrollIntoView({ block: 'center' });
  m.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const tb = el.closest('[data-htab]') as HTMLElement | null;
    if (tb) {
      m.querySelectorAll('[data-htab]').forEach((b) => b.classList.toggle('on', b === tb));
      const t = tb.dataset.htab as Tab;
      body.innerHTML = render(t);
      wire(t);
      return;
    }
    const why = el.closest('[data-why]') as HTMLElement | null;
    if (why) {
      e.stopPropagation();
      const p = why.closest('.ce') as HTMLElement;
      const open = p.nextElementSibling?.classList.contains('whybox');
      if (open) p.nextElementSibling!.remove(); else p.insertAdjacentHTML('afterend', whyHtml(w, +why.dataset.why!));
      return;
    }
    const rp = el.closest('[data-realm]') as HTMLElement | null;
    if (rp) {
      const f = w.fById.get(+rp.dataset.realm!);
      if (f) (m.querySelector('#realm-body') as HTMLElement).innerHTML = realmBody(w, f);
      e.stopPropagation();
    }
  });
  return m;
}
