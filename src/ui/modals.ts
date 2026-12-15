import type { World } from '../sim/world';
import { DAYS_PER_YEAR, type WorldSettings, type EventCat } from '../sim/types';
import { TECHS, ERAS, TECH_BY_ID } from '../sim/tech';
import { factionColor } from '../render/renderer';
import { drawChart, legend, SERIES, type Series } from './charts';
import { esc, facLink, el, citLink as _citLink } from './dom';
import { familyTree, type TreeNode } from '../sim/biography';
import { listSlots, deleteSlot, type SaveMeta } from './storage';
import { fmt } from '../core/util';

export function openModal(title: string, body: string, cls = ''): HTMLElement {
  closeModal();
  const m = el('div', 'modal-bg');
  m.innerHTML = `<div class="modal ${cls}" role="dialog" aria-label="${esc(title)}"><header><h2>${title}</h2><button class="x" data-close aria-label="Close">✕</button></header><div class="mbody">${body}</div></div>`;
  m.addEventListener('mousedown', (e) => { if (e.target === m) closeModal(); });
  m.querySelector('[data-close]')!.addEventListener('click', closeModal);
  document.body.appendChild(m);
  return m;
}
export function closeModal() { document.querySelector('.modal-bg')?.remove(); }
export function modalOpen() { return !!document.querySelector('.modal-bg'); }

// ─── new world ──────────────────────────────────────────────────────────────
const WORLD_NAMES = ['Aurelia', 'Terravast', 'Elyndor', 'Hespera', 'Ostrava', 'Valdren', 'Morwen', 'Caladh', 'Ishkara', 'Thessaly', 'Nymira', 'Corvane'];

export function newWorldDialog(onCreate: (s: WorldSettings) => void, canCancel: boolean) {
  const seed = Math.floor(Math.random() * 1e9);
  const name = WORLD_NAMES[seed % WORLD_NAMES.length];
  const m = openModal('Create a World', `
    <div class="form">
      <label>World name<input id="nw-name" value="${name}" maxlength="24"></label>
      <label>Seed<div class="row"><input id="nw-seed" value="${seed}"><button id="nw-rand" title="Random seed">🎲</button></div></label>
      <label>Size<select id="nw-size"><option value="128x80">Small · 128×80</option><option value="176x110" selected>Medium · 176×110</option><option value="240x150">Large · 240×150</option></select></label>
      <label>Peoples<input id="nw-tribes" type="range" min="3" max="14" value="7"><output>7</output></label>
      <label>Oceans<input id="nw-sea" type="range" min="-0.15" max="0.15" step="0.01" value="0"><output>normal</output></label>
      <label>Soil fertility<input id="nw-fert" type="range" min="0.6" max="1.4" step="0.05" value="1"><output>1.00</output></label>
      <label>Natural disasters<input id="nw-dis" type="range" min="0" max="3" step="0.25" value="1"><output>1.00</output></label>
      <label>Plague frequency<input id="nw-plague" type="range" min="0" max="3" step="0.25" value="1"><output>1.00</output></label>
    </div>
    <p class="muted small">Every world is generated from its seed. Peoples, names, languages, faiths and history emerge from simulation; nothing is scripted.</p>
    <div class="mfoot">${canCancel ? '<button data-close2>Cancel</button>' : ''}<button class="primary" id="nw-go">✦ Begin Genesis</button></div>`, 'narrow');
  m.querySelectorAll('input[type=range]').forEach((inp) => {
    const i = inp as HTMLInputElement;
    const out = i.nextElementSibling as HTMLOutputElement;
    const upd = () => { out.textContent = i.id === 'nw-sea' ? (+i.value < -0.05 ? 'continents' : +i.value > 0.05 ? 'archipelago' : 'normal') : i.id === 'nw-tribes' ? i.value : (+i.value).toFixed(2); };
    i.addEventListener('input', upd); upd();
  });
  m.querySelector('#nw-rand')!.addEventListener('click', () => { (m.querySelector('#nw-seed') as HTMLInputElement).value = String(Math.floor(Math.random() * 1e9)); });
  m.querySelector('[data-close2]')?.addEventListener('click', closeModal);
  m.querySelector('#nw-go')!.addEventListener('click', () => {
    const v = (id: string) => (m.querySelector('#' + id) as HTMLInputElement).value;
    const [W, H] = v('nw-size').split('x').map(Number);
    const seedStr = v('nw-seed').trim();
    const seedNum = /^\d+$/.test(seedStr) ? +seedStr : Array.from(seedStr).reduce((a, ch) => (Math.imul(a, 31) + ch.charCodeAt(0)) >>> 0, 7);
    closeModal();
    onCreate({ name: v('nw-name').trim() || 'Genesis', seed: seedNum >>> 0, width: W, height: H, tribes: +v('nw-tribes'), seaLevel: +v('nw-sea'), fertility: +v('nw-fert'), disasterRate: +v('nw-dis'), plagueRate: +v('nw-plague') });
  });
}

// ─── save / load ────────────────────────────────────────────────────────────
export async function saveLoadDialog(h: { save: (name: string) => Promise<void>; load: (id: string) => Promise<void>; exportFile: () => void; importFile: (f: File) => void; worldName: string }) {
  const render = async () => {
    const slots = await listSlots();
    const rows = slots.map((s: SaveMeta) => `<tr><td><b>${esc(s.name)}</b>${s.auto ? ' <span class="chip">auto</span>' : ''}<div class="muted small">${esc(s.world)} · Year ${s.year} · ${fmt(s.pop)} people</div></td>
      <td class="muted small">${new Date(s.savedAt).toLocaleString()}<br>${(s.size / 1024).toFixed(0)} KB</td>
      <td class="right"><button data-load="${s.id}">Load</button> <button class="danger" data-del="${s.id}" aria-label="Delete">🗑</button></td></tr>`).join('');
    const body = m.querySelector('.mbody')!;
    body.innerHTML = `
      <div class="row gap"><input id="sv-name" value="${esc(h.worldName)} – ${new Date().toLocaleDateString()}" style="flex:1"><button class="primary" id="sv-go">💾 Save</button></div>
      <table class="tbl saves">${rows || '<tr><td class="muted">No saved worlds yet.</td></tr>'}</table>
      <div class="mfoot"><button id="sv-exp">⬇ Export file</button><label class="btn">⬆ Import file<input type="file" id="sv-imp" accept=".genesis,.json,.gz" hidden></label></div>`;
    body.querySelector('#sv-go')!.addEventListener('click', async () => { await h.save((body.querySelector('#sv-name') as HTMLInputElement).value); render(); });
    body.querySelectorAll('[data-load]').forEach((b) => b.addEventListener('click', () => { closeModal(); h.load((b as HTMLElement).dataset.load!); }));
    body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const el = b as HTMLElement;
      if (el.dataset.armed) { await deleteSlot(el.dataset.del!); render(); return; }
      el.dataset.armed = '1'; el.textContent = 'Confirm delete';
      setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; el.textContent = '🗑'; } }, 3000);
    }));
    body.querySelector('#sv-exp')!.addEventListener('click', h.exportFile);
    body.querySelector('#sv-imp')!.addEventListener('change', (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) { closeModal(); h.importFile(f); } });
  };
  const m = openModal('Save & Load', '<p class="muted">Loading…</p>', 'narrow');
  await render();
}

// ─── chronicle ──────────────────────────────────────────────────────────────
const CAT_ICON: Record<EventCat, string> = { birth: '👶', death: '⚰️', social: '💬', economy: '💰', politics: '👑', war: '⚔️', disaster: '🌪️', discovery: '💡', religion: '🔆', settlement: '🏘️', divine: '✨' };
export function chronicleDialog(w: World) {
  const years = new Map<number, typeof w.chronicle>();
  for (const e of w.chronicle) {
    const y = Math.floor(e.t / DAYS_PER_YEAR) + 1;
    if (!years.has(y)) years.set(y, []);
    years.get(y)!.push(e);
  }
  const ys = Array.from(years.keys()).sort((a, b) => b - a);
  const body = `<div class="chron-tools"><input id="ch-q" placeholder="Search the chronicle…"><select id="ch-imp"><option value="3">Notable</option><option value="4">Major</option><option value="5">Epochal</option></select></div>
  <div class="chron">${ys.map((y) => `<div class="cy" data-y="${y}"><h4>Year ${y}</h4>${years.get(y)!.map((e) => `<p class="ce imp${e.imp}" data-imp="${e.imp}" data-ev="${e.id}">${CAT_ICON[e.cat]} ${esc(e.txt)}</p>`).join('')}</div>`).join('') || '<p class="muted">Nothing of note has happened yet.</p>'}</div>`;
  const m = openModal(`Chronicle of ${esc(w.settings.name)}`, body, 'wide');
  const filter = () => {
    const q = (m.querySelector('#ch-q') as HTMLInputElement).value.toLowerCase();
    const imp = +(m.querySelector('#ch-imp') as HTMLSelectElement).value;
    m.querySelectorAll('.cy').forEach((y) => {
      let any = false;
      y.querySelectorAll('.ce').forEach((p) => {
        const show = +(p as HTMLElement).dataset.imp! >= imp && (!q || p.textContent!.toLowerCase().includes(q));
        (p as HTMLElement).style.display = show ? '' : 'none';
        any ||= show;
      });
      (y as HTMLElement).style.display = any ? '' : 'none';
    });
  };
  m.querySelector('#ch-q')!.addEventListener('input', filter);
  m.querySelector('#ch-imp')!.addEventListener('change', filter);
  return m;
}

// ─── charts ─────────────────────────────────────────────────────────────────
export function chartsDialog(w: World) {
  const m = openModal('History in Numbers', `
    <div class="charts-grid">
      <div class="cbox"><h4>Population by people</h4><div class="cwrap"><canvas id="c-fac"></canvas></div><div id="l-fac"></div></div>
      <div class="cbox"><h4>Births & deaths per season</h4><div class="cwrap"><canvas id="c-bd"></canvas></div><div id="l-bd"></div></div>
      <div class="cbox"><h4>Average happiness</h4><div class="cwrap"><canvas id="c-hap"></canvas></div></div>
      <div class="cbox"><h4>Food in storage</h4><div class="cwrap"><canvas id="c-food"></canvas></div></div>
      <div class="cbox"><h4>Followers by faith</h4><div class="cwrap"><canvas id="c-rel"></canvas></div><div id="l-rel"></div></div>
      <div class="cbox"><h4>Trade volume per season</h4><div class="cwrap"><canvas id="c-trade"></canvas></div></div>
      <div class="cbox"><h4>Soldiers under arms</h4><div class="cwrap"><canvas id="c-sol"></canvas></div></div>
      <div class="cbox"><h4>Settlements & peoples</h4><div class="cwrap"><canvas id="c-set"></canvas></div><div id="l-set"></div></div>
    </div>`, 'wide');
  const st = w.stats;
  const xs = st.map((p) => p.t / DAYS_PER_YEAR + 1);
  // top factions by peak population, rest folded into "Other"
  const peak = new Map<number, number>();
  for (const p of st) for (const k in p.facPop) peak.set(+k, Math.max(peak.get(+k) ?? 0, p.facPop[k]));
  const top = Array.from(peak.entries()).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([id]) => id);
  const facSeries: Series[] = top.map((id) => {
    const f = w.fById.get(id);
    return { name: f ? f.name : `#${id}`, color: f ? factionColor(f.hue, 55) : '#777', values: st.map((p) => p.facPop[id] ?? 0) };
  });
  facSeries.push({ name: 'Other', color: '#5b6272', values: st.map((p) => Object.entries(p.facPop).reduce((a, [k, v]) => a + (top.includes(+k) ? 0 : v), 0)) });
  const relIds = Array.from(new Set(st.flatMap((p) => Object.keys(p.relPop).map(Number)))).slice(0, 7);
  const relSeries: Series[] = relIds.map((id) => {
    const r = w.religions.find((x) => x.id === id);
    return { name: r ? r.name : 'faith', color: r ? `hsl(${r.hue} 60% 58%)` : '#888', values: st.map((p) => p.relPop[id] ?? 0) };
  });
  const draw = () => {
    const q = (id: string) => m.querySelector('#' + id) as HTMLCanvasElement;
    drawChart(q('c-fac'), { xs, series: facSeries, stacked: true });
    m.querySelector('#l-fac')!.innerHTML = legend(facSeries);
    const bd: Series[] = [{ name: 'Births', color: SERIES[0], values: st.map((p) => p.births) }, { name: 'Deaths', color: SERIES[1], values: st.map((p) => p.deaths) }];
    drawChart(q('c-bd'), { xs, series: bd });
    m.querySelector('#l-bd')!.innerHTML = legend(bd);
    drawChart(q('c-hap'), { xs, series: [{ name: 'Happiness', color: SERIES[3], values: st.map((p) => p.happy * 100) }], yFmt: (v) => `${Math.round(v)}%`, minY: 100 });
    drawChart(q('c-food'), { xs, series: [{ name: 'Food', color: SERIES[5], values: st.map((p) => p.food) }] });
    drawChart(q('c-rel'), { xs, series: relSeries, stacked: true });
    m.querySelector('#l-rel')!.innerHTML = relSeries.length ? legend(relSeries) : '<p class="muted small">No faith has arisen yet.</p>';
    drawChart(q('c-trade'), { xs, series: [{ name: 'Trade', color: SERIES[4], values: st.map((p) => p.trade) }] });
    drawChart(q('c-sol'), { xs, series: [{ name: 'Soldiers', color: SERIES[7], values: st.map((p) => p.soldiers) }] });
    const ss: Series[] = [{ name: 'Settlements', color: SERIES[2], values: st.map((p) => p.settlements) }, { name: 'Peoples', color: SERIES[6], values: st.map((p) => p.factions) }];
    drawChart(q('c-set'), { xs, series: ss });
    m.querySelector('#l-set')!.innerHTML = legend(ss);
  };
  requestAnimationFrame(draw);
}

// ─── technology ─────────────────────────────────────────────────────────────
export function techDialog(w: World, focusFaction?: number) {
  const live = w.factions.filter((f) => !f.dead).sort((a, b) => b.techs.length - a.techs.length);
  const cols = ERAS.map((e, i) => `<div class="tcol"><h4>${e}</h4>${TECHS.filter((t) => t.era === i).map((t) => {
    const knowers = live.filter((f) => f.techs.includes(t.id));
    return `<div class="tech ${knowers.length ? 'known' : ''}" title="${esc(t.desc)}"><div class="tn">${t.icon} ${t.name}</div><div class="td">${esc(t.desc)}</div>
      ${t.req.length ? `<div class="tr">needs ${t.req.map((r) => TECH_BY_ID[r].name).join(', ')}</div>` : ''}
      <div class="tk">${knowers.map((f) => `<i class="sw" title="${esc(f.name)}" style="background:${factionColor(f.hue)}"></i>`).join('')}</div></div>`;
  }).join('')}</div>`).join('');
  openModal('Tree of Knowledge', `<div class="ttree">${cols}</div>
    <h4>Current research</h4><ul class="list">${live.map((f) => `<li>${facLink(w, f.id)} · ${f.techs.length} known${f.research.tech ? ` · studying ${TECH_BY_ID[f.research.tech].icon} ${TECH_BY_ID[f.research.tech].name} (${Math.round((f.research.progress / TECH_BY_ID[f.research.tech].cost) * 100)}%)` : ''}</li>`).join('')}</ul>`, 'wide');
  void focusFaction;
}

// ─── diplomacy ──────────────────────────────────────────────────────────────
export function diplomacyDialog(w: World) {
  const live = w.factions.filter((f) => !f.dead).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0)).slice(0, 14);
  const head = `<tr><th></th>${live.map((f) => `<th><i class="sw" style="background:${factionColor(f.hue)}" title="${esc(f.name)}"></i></th>`).join('')}</tr>`;
  const rows = live.map((a) => `<tr><th class="rowh">${facLink(w, a.id)}</th>${live.map((b) => {
    if (a === b) return '<td class="self"></td>';
    const r = a.relations[b.id];
    if (!r) return '<td></td>';
    const v = r.opinion;
    const bg = r.state === 'war' ? 'rgba(229,72,77,.8)' : r.state === 'alliance' ? 'rgba(51,140,237,.8)' : v >= 0 ? `rgba(51,140,237,${Math.min(0.55, v / 120)})` : `rgba(235,98,99,${Math.min(0.55, -v / 120)})`;
    const sym = r.state === 'war' ? '⚔' : r.state === 'alliance' ? '🤝' : r.state === 'truce' ? '🕊' : Math.round(v);
    return `<td style="background:${bg}" title="${esc(a.name)} → ${esc(b.name)}: ${r.state}, opinion ${Math.round(v)}">${sym}</td>`;
  }).join('')}</tr>`).join('');
  openModal('Relations between Peoples', `<p class="muted small">How each row's people regards each column's people. Blue is warmth, red is hostility; ⚔ war, 🤝 alliance, 🕊 truce.</p><div class="dipwrap"><table class="dip">${head}${rows}</table></div>`, 'wide');
}

// ─── help ───────────────────────────────────────────────────────────────────
export function helpDialog() {
  openModal('How GENESIS works', `
  <div class="help">
  <p><b>GENESIS</b> is an autonomous civilization simulator. Every citizen is an agent with traits, skills, needs, goals, memories, relationships and a life story. Nothing in the history is scripted. Famines, wars, revolutions, religions and golden ages emerge from millions of small decisions.</p>
  <h4>What the people do</h4>
  <ul><li>They pick work by comparing incomes at their local market, where prices follow supply and demand. Shortages pull people into farming; surpluses push them out.</li>
  <li>Merchants carry goods between towns where prices differ. Trade builds roads, warms diplomacy, and spreads ideas and disease.</li>
  <li>They befriend, feud, marry, have children, steal, help, take revenge, convert, migrate and found new towns.</li>
  <li>Hardship is remembered. Pious, charismatic survivors of a famine or plague may found new faiths; rulers remember who killed their kin.</li>
  <li>Leaders tax, build, hire soldiers and scholars. Factions research, trade, ally, declare war, conquer, rebel and split apart.</li></ul>
  <h4>Controls</h4>
  <table class="tbl keys">
  <tr><td><kbd>Space</kbd></td><td>Pause / resume</td></tr><tr><td><kbd>1</kbd>–<kbd>5</kbd></td><td>Simulation speed</td></tr>
  <tr><td><kbd>Drag</kbd> / <kbd>WASD</kbd></td><td>Pan the map (right-drag always pans)</td></tr><tr><td><kbd>Wheel</kbd> / <kbd>+</kbd> <kbd>-</kbd></td><td>Zoom</td></tr>
  <tr><td><kbd>Click</kbd></td><td>Inspect a settlement or citizen</td></tr><tr><td><kbd>F</kbd></td><td>Follow selected citizen</td></tr>
  <tr><td><kbd>Esc</kbd></td><td>Deselect / cancel power</td></tr><tr><td><kbd>M</kbd></td><td>Cycle map modes</td></tr>
  <tr><td><kbd>C</kbd> <kbd>G</kbd> <kbd>T</kbd> <kbd>R</kbd></td><td>History · Charts · Technology · Relations</td></tr>
  <tr><td><kbd>P</kbd></td><td>People: search, bookmarks, legends</td></tr>
  <tr><td><kbd>Drag</kbd> with a land power</td><td>Paint it across the map (one undo step per stroke)</td></tr>
  <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd></td><td>Undo the last divine act (4 kept)</td></tr>
  <tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>Quick save</td></tr></table>
  <h4>Your role</h4>
  <p>You are not a ruler, you are the weather. The powers on the left shape the land: bless or blight soil, bring rain or drought, raise mountains, send plagues or miracles. The people will react, and remember.</p>
  </div>`, 'narrow');
}

// ─── family tree ────────────────────────────────────────────────────────────



function treeCard(w: World, n: TreeNode, self = false) {
  const yr = (t: number) => (t < 0 ? 'before Y1' : `Y${Math.floor(t / DAYS_PER_YEAR) + 1}`);
  const life = `${yr(n.born)} – ${n.died !== undefined ? yr(n.died) : ''}`;
  return `<div class="tnode ${n.living ? 'alive' : 'dead'} ${self ? 'self' : ''} ${n.sex ? 'm' : 'f'}">${_citLink(w, n.id)}<div class="small muted">${n.title ? esc(n.title) + ' · ' : ''}${life}</div></div>`;
}

export function familyTreeDialog(w: World, id: number) {
  const t = familyTree(w, id);
  if (!t.self) return;
  const labelsUp = ['Parents', 'Grandparents', 'Great-grandparents'];
  const labelsDown = ['Children', 'Grandchildren', 'Great-grandchildren'];
  const up = t.up.map((row, i) => `<div class="trow"><div class="tlab">${labelsUp[i]}</div><div class="tcards">${row.map((n) => treeCard(w, n)).join('')}</div></div>`).reverse().join('');
  const mid = `<div class="trow center"><div class="tlab"></div><div class="tcards">${treeCard(w, t.self, true)}${t.spouse ? `<span class="tmarry">⚭</span>${treeCard(w, t.spouse)}` : ''}</div></div>`;
  const down = t.down.map((row, i) => `<div class="trow"><div class="tlab">${labelsDown[i]}</div><div class="tcards">${row.map((g) => `<div class="tgroup">${g.kids.map((n) => treeCard(w, n)).join('')}</div>`).join('')}</div></div>`).join('');
  const m = openModal(`Family of ${esc(t.self.name)}`, `<div class="tree">${up}${mid}${down}</div><p class="muted small">Living relatives are bright; the departed are marked †. Click a name to inspect them.</p>`, 'wide');
  return m;
}

// ─── people: bookmarks, the renowned, search ───────────────────────────────
export function peopleDialog(w: World) {
  const row = (id: number) => {
    const c = w.cById.get(id), a = w.archive.get(id);
    const p = c ?? a;
    if (!p) return '';
    const life = c ? `${Math.floor(w.ageOf(c))}y` : a ? `${a.born < 0 ? 'before Y1' : `Y${Math.floor(a.born / DAYS_PER_YEAR) + 1}`} – Y${Math.floor(a.died / DAYS_PER_YEAR) + 1}` : '';
    return `<li>${_citLink(w, id)} <span class="muted">${p.title ? esc(p.title) + ' · ' : ''}${life} · renown ${Math.round(p.renown)}</span></li>`;
  };
  const marks = w.ext.bookmarks.map(row).join('') || '<li class="muted">Bookmark people from their panel (☆) to keep track of them here.</li>';
  const living = w.citizens.slice().sort((a, b) => b.renown - a.renown).slice(0, 15).map((c) => row(c.id)).join('');
  const legends = Array.from(w.archive.values()).filter((a) => a.renown > 40).sort((a, b) => b.renown - a.renown).slice(0, 15).map((a) => row(a.id)).join('') || '<li class="muted">None yet.</li>';
  const m = openModal('People', `
    <div class="form"><label>Find someone<input id="pp-q" placeholder="name or surname…" autocomplete="off"></label></div>
    <ul class="list people" id="pp-res"></ul>
    <div class="cols2"><section class="sec"><h3>★ Bookmarked</h3><ul class="list people">${marks}</ul></section>
    <section class="sec"><h3>Most renowned living</h3><ul class="list people">${living}</ul></section></div>
    <section class="sec"><h3>Legends of the past</h3><ul class="list people">${legends}</ul></section>`, 'wide');
  const q = m.querySelector('#pp-q') as HTMLInputElement;
  const res = m.querySelector('#pp-res')!;
  q.addEventListener('input', () => {
    const s = q.value.trim().toLowerCase();
    if (s.length < 2) { res.innerHTML = ''; return; }
    const hits: number[] = [];
    for (const c of w.citizens) if (`${c.name} ${c.surname}`.toLowerCase().includes(s)) { hits.push(c.id); if (hits.length >= 20) break; }
    if (hits.length < 20) for (const a of w.archive.values()) if (`${a.name} ${a.surname}`.toLowerCase().includes(s)) { hits.push(a.id); if (hits.length >= 30) break; }
    res.innerHTML = hits.map(row).join('') || '<li class="muted">No one by that name.</li>';
  });
  setTimeout(() => q.focus(), 0);
  return m;
}

// ─── a ruling house ─────────────────────────────────────────────────────────
export function dynastyDialog(w: World, id: number) {
  const d = w.ext.dynasties.find((x) => x.id === id);
  if (!d) return;
  const yr = (t: number) => `Y${Math.floor(t / DAYS_PER_YEAR) + 1}`;
  const reigns = d.reigns.slice().reverse().map((r) => `<tr><td>${_citLink(w, r.ruler)}</td><td>${facLink(w, r.faction)}</td><td class="muted">${yr(r.from)} – ${r.to !== undefined ? yr(r.to) : 'now'}</td><td class="muted small">${esc(r.how)}</td></tr>`).join('');
  const living = w.citizens.filter((c) => c.dynasty === d.id).sort((a, b) => b.renown - a.renown);
  const members = living.slice(0, 30).map((c) => `<li>${_citLink(w, c.id)} <span class="muted">${c.title ? esc(c.title) + ' · ' : ''}${Math.floor(w.ageOf(c))}y</span></li>`).join('');
  const realms = Array.from(new Set(d.reigns.map((r) => r.faction)));
  openModal(`House of ${esc(d.name)}`, `
    <div class="kv"><span>Founded</span><b>${w.dateStr(d.founded)} by ${_citLink(w, d.founder)}</b><span>Prestige</span><b>${Math.round(d.prestige)}</b>
    <span>Realms ruled</span><b>${realms.map((f) => facLink(w, f)).join(', ')}</b><span>Living members</span><b>${living.length}</b></div>
    <section class="sec"><h3>Reigns</h3><table class="tbl reigns"><tr><th>Ruler</th><th>Realm</th><th>Reign</th><th>How</th></tr>${reigns}</table></section>
    ${members ? `<section class="sec"><h3>Living members</h3><ul class="list people">${members}</ul></section>` : '<p class="muted">The house has died out.</p>'}`, 'wide');
}
