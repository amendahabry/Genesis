import type { World } from '../sim/world';
import { DAYS_PER_YEAR, type WorldSettings, type EventCat } from '../sim/types';
import { TECHS, ERAS, TECH_BY_ID } from '../sim/tech';
import { factionColor } from '../render/renderer';
import { drawChart, legend, SERIES, type Series } from './charts';
import { esc, facLink, el, citLink as _citLink, toast } from './dom';
import { emblem } from '../render/heraldry';
import { familyTree, type TreeNode } from '../sim/biography';
import { listSlots, deleteSlot, type SaveMeta } from './storage';
import { fmt } from '../core/util';
import { PRESETS, decodeWorldCode } from '../sim/worldcode';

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

export function newWorldDialog(onCreate: (s: WorldSettings, o?: { lived?: number }) => void, canCancel: boolean) {
  let chosen: { p: (typeof PRESETS)[number] } | undefined; // a preset with days lived before the world is seen, while its settings stand
  const seed = Math.floor(Math.random() * 1e9);
  const name = WORLD_NAMES[seed % WORLD_NAMES.length];
  const m = openModal('Create a World', `
    <div class="presets">${PRESETS.map((p) => `<button data-preset="${p.id}" class="${p.id === 'classic' ? 'on' : ''}" title="${esc(p.desc)}"><span>${p.icon}</span>${esc(p.name)}</button>`).join('')}</div>
    <p class="muted small" id="nw-pdesc">${esc(PRESETS[0].desc)}</p>
    <div class="form two">
      <label>World name<input id="nw-name" value="${name}" maxlength="24"></label>
      <label>Seed<div class="row"><input id="nw-seed" value="${seed}"><button id="nw-rand" title="Random seed">🎲</button></div></label>
      <label>Size<select id="nw-size"><option value="128x80">Small · 128×80</option><option value="176x110" selected>Medium · 176×110</option><option value="240x150">Large · 240×150</option></select></label>
      <label>Peoples<input id="nw-tribes" type="range" min="3" max="14" value="7"><output></output></label>
      <label>Oceans<input id="nw-sea" type="range" min="-0.15" max="0.15" step="0.01" value="0"><output></output></label>
      <label>Climate<input id="nw-clim" type="range" min="-1" max="1" step="0.05" value="0"><output></output></label>
      <label>Soil fertility<input id="nw-fert" type="range" min="0.6" max="1.4" step="0.05" value="1"><output></output></label>
      <label>Rulers' temper<input id="nw-aggr" type="range" min="0" max="2" step="0.05" value="1"><output></output></label>
      <label>Natural disasters<input id="nw-dis" type="range" min="0" max="3" step="0.25" value="1"><output></output></label>
      <label>Plague frequency<input id="nw-plague" type="range" min="0" max="3" step="0.25" value="1"><output></output></label>
      <label>Starting age<select id="nw-era"><option value="0">Stone Age</option><option value="1">Bronze Age</option><option value="2">Iron Age</option></select></label>
      <label>First peoples' size<input id="nw-pop" type="range" min="0.5" max="2" step="0.1" value="1"><output></output></label>
      <label title="The people of the largest first town who remember, wonder, talk and change each other's minds">Thinking minds<input id="nw-minds" type="range" min="0" max="30" step="2" value="0"><output></output></label>
      <label title="Each day by the hour, habits that change, and thoughts, questions and trials of their own. Richest with a local language model."><span><input id="nw-lives" type="checkbox"> They live day by day</span></label>
    </div>
    <label class="code-in">World code <span class="muted small">paste one to recreate a shared world exactly</span><div class="row"><input id="nw-code" placeholder="G1.…" spellcheck="false"><button id="nw-usecode">Use</button></div></label>
    <p class="muted small">Every world is generated from its seed. Peoples, names, languages, faiths and history emerge from simulation; nothing is scripted. The same code and the same choices give the same history.</p>
    <div class="mfoot">${canCancel ? '<button data-close2>Cancel</button>' : ''}<button class="primary" id="nw-go">✦ Begin Genesis</button></div>`, 'narrow wide-form');
  const el = (id: string) => m.querySelector('#' + id) as HTMLInputElement;
  const label: Record<string, (v: number) => string> = {
    'nw-tribes': (v) => String(v),
    'nw-sea': (v) => (v < -0.05 ? 'continents' : v > 0.05 ? 'archipelago' : 'normal'),
    'nw-clim': (v) => (v <= -0.5 ? 'ice age' : v < -0.15 ? 'cold' : v >= 0.5 ? 'hothouse' : v > 0.15 ? 'warm' : 'temperate'),
    'nw-aggr': (v) => (v <= 0.4 ? 'peaceful' : v < 0.85 ? 'calm' : v <= 1.15 ? 'ordinary' : v < 1.6 ? 'quarrelsome' : 'warlike'),
    'nw-pop': (v) => `×${v.toFixed(1)}`,
    'nw-minds': (v) => (v ? `up to ${v} people` : 'none'),
  };
  const refresh = () => m.querySelectorAll('input[type=range]').forEach((inp) => {
    const i = inp as HTMLInputElement;
    (i.nextElementSibling as HTMLOutputElement).textContent = (label[i.id] ?? ((v: number) => v.toFixed(2)))(+i.value);
  });
  m.querySelectorAll('input[type=range]').forEach((i) => i.addEventListener('input', refresh));
  refresh();
  const fill = (s: Partial<WorldSettings>) => {
    if (s.name !== undefined) el('nw-name').value = s.name;
    if (s.seed !== undefined) el('nw-seed').value = String(s.seed);
    if (s.width !== undefined) {
      const v = `${s.width}x${s.height}`;
      const sel = el('nw-size') as unknown as HTMLSelectElement;
      if (![...sel.options].some((o) => o.value === v)) sel.add(new Option(`Custom · ${s.width}×${s.height}`, v));
      sel.value = v;
    }
    const set = (id: string, v: number | undefined) => { if (v !== undefined) el(id).value = String(v); };
    set('nw-tribes', s.tribes); set('nw-sea', s.seaLevel); set('nw-fert', s.fertility); set('nw-dis', s.disasterRate); set('nw-plague', s.plagueRate);
    set('nw-aggr', s.aggression); set('nw-clim', s.climate); set('nw-era', s.startEra); set('nw-pop', s.startPop); set('nw-minds', s.minds);
    if (s.lives !== undefined || s.minds !== undefined) el('nw-lives').checked = !!s.lives;
    refresh();
  };
  m.querySelector('.presets')!.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-preset]') as HTMLElement | null;
    if (!b) return;
    const p = PRESETS.find((o) => o.id === b.dataset.preset)!;
    fill({ ...PRESETS[0].s, width: 176, height: 110, minds: 0, ...p.s });
    m.querySelectorAll('[data-preset]').forEach((o) => o.classList.toggle('on', o === b));
    m.querySelector('#nw-pdesc')!.textContent = p.desc;
    chosen = p.lived ? { p } : undefined;
  });
  m.querySelector('#nw-usecode')!.addEventListener('click', () => {
    const s = decodeWorldCode(el('nw-code').value);
    if (!s) { toast('That is not a valid world code.', 'dim'); return; }
    fill({ aggression: 1, climate: 0, startEra: 0, startPop: 1, minds: 0, ...s });
    m.querySelectorAll('[data-preset]').forEach((o) => o.classList.remove('on'));
    m.querySelector('#nw-pdesc')!.textContent = `Recreating ${s.name} from its world code.`;
    chosen = undefined;
  });
  el('nw-rand').addEventListener('click', () => { el('nw-seed').value = String(Math.floor(Math.random() * 1e9)); });
  m.querySelector('[data-close2]')?.addEventListener('click', closeModal);
  m.querySelector('#nw-go')!.addEventListener('click', () => {
    const v = (id: string) => el(id).value;
    const [W, H] = v('nw-size').split('x').map(Number);
    const seedStr = v('nw-seed').trim();
    const seedNum = /^\d+$/.test(seedStr) ? +seedStr : Array.from(seedStr).reduce((a, ch) => (Math.imul(a, 31) + ch.charCodeAt(0)) >>> 0, 7);
    const s: WorldSettings = { name: v('nw-name').trim() || 'Genesis', seed: seedNum >>> 0, width: W, height: H, tribes: +v('nw-tribes'), seaLevel: +v('nw-sea'), fertility: +v('nw-fert'), disasterRate: +v('nw-dis'), plagueRate: +v('nw-plague') };
    // classic values stay absent so the world matches older versions exactly
    if (+v('nw-aggr') !== 1) s.aggression = +v('nw-aggr');
    if (+v('nw-clim') !== 0) s.climate = +v('nw-clim');
    if (+v('nw-era') !== 0) s.startEra = +v('nw-era');
    if (+v('nw-pop') !== 1) s.startPop = +v('nw-pop');
    if (+v('nw-minds') >= 2) { s.minds = +v('nw-minds'); if (el('nw-lives').checked) s.lives = true; }
    closeModal();
    // a preset's first days, if its people and their town are as it made them (the land, name and seed are anyone's)
    const P = chosen?.p.s, same = !!P && (Object.keys(P) as (keyof WorldSettings)[]).every((k) => (s[k] ?? undefined) === P[k]);
    onCreate(s, same && chosen ? { lived: chosen.p.lived } : undefined);
  });
}

// ─── save / load ────────────────────────────────────────────────────────────
export async function saveLoadDialog(h: { save: (name: string) => Promise<void>; load: (id: string) => Promise<void>; exportFile: () => void; importFile: (f: File) => void; worldName: string }) {
  const render = async () => {
    const slots = (await listSlots()).filter((s) => !s.moment);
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
  const head = `<tr><th></th>${live.map((f) => `<th title="${esc(f.name)}">${emblem(w, f, 22)}</th>`).join('')}</tr>`;
  const rows = live.map((a) => `<tr><th class="rowh">${emblem(w, a, 18)} ${facLink(w, a.id)}</th>${live.map((b) => {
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
  <tr><td><kbd>Drag</kbd> / <kbd>WASD</kbd></td><td>Pan the map (right-drag always pans)</td></tr><tr><td><kbd>Wheel</kbd> / <kbd>+</kbd> <kbd>-</kbd></td><td>Zoom (in 3D, closest in: down in the street, at a person's height)</td></tr>
  <tr><td><kbd>Q</kbd> <kbd>E</kbd> / <kbd>Alt</kbd>+<kbd>Drag</kbd></td><td>Turn the 3D view (WASD then walks the way it looks; <kbd>Home</kbd> faces north again)</td></tr>
  <tr><td><kbd>Click</kbd></td><td>Inspect a settlement or citizen</td></tr><tr><td><kbd>F</kbd></td><td>Follow selected citizen; in 3D, again to walk behind them, again to see through their eyes, again to stop</td></tr>
  <tr><td><kbd>T</kbd></td><td>In the street (3D), with someone before you: go up to them and speak with them, face to face; the town waits while you talk, <kbd>Esc</kbd> to walk on (otherwise <kbd>T</kbd> opens discoveries)</td></tr>
  <tr><td><kbd>X</kbd></td><td>In a world of lives (3D): go to a talk under way in the town and watch it from beside it; again for the next, <kbd>Esc</kbd> to leave</td></tr>
  <tr><td><kbd>Esc</kbd></td><td>Cancel a power, deselect; with nothing to cancel, the menu (save, settings, tour, title screen)</td></tr><tr><td><kbd>M</kbd></td><td>Cycle map modes</td></tr>
  <tr><td><kbd>C</kbd> <kbd>G</kbd> <kbd>T</kbd> <kbd>R</kbd></td><td>History · Charts · Technology · Relations</td></tr>
  <tr><td><kbd>P</kbd></td><td>People: search, bookmarks, legends</td></tr>
  <tr><td><kbd>Drag</kbd> with a land power</td><td>Paint it across the map (one undo step per stroke)</td></tr>
  <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd></td><td>Undo the last divine act (4 kept)</td></tr>
  <tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>Quick save</td></tr>
  <tr><td><kbd>Shift</kbd>+<kbd>G</kbd> <kbd>O</kbd> <kbd>M</kbd> <kbd>R</kbd> <kbd>D</kbd></td><td>God · Observer · Mortal · Ruler · Director mode</td></tr>
  <tr><td>Mortal: <kbd>J</kbd> <kbd>B</kbd> <kbd>N</kbd> <kbd>U</kbd> <kbd>L</kbd></td><td>Work · Market · People · Journey · Story; <kbd>Enter</kbd> finds you on the map</td></tr>
  <tr><td>Director: <kbd>N</kbd> <kbd>K</kbd> <kbd>E</kbd></td><td>Next shot · hold this shot · the reel and story export (<kbd>Shift+D</kbd> enters Director mode)</td></tr>
  <tr><td><kbd>V</kbd></td><td>Walk the streets of the selected town (or the selected person's, or your own); its own clock runs the town's day, and the ⏸ Hours button holds it; <kbd>Esc</kbd> back to the map</td></tr>
  <tr><td><kbd>O</kbd></td><td>Photo mode: the map alone; set the picture's hour and depth of field, save pictures up to 8K, and record camera paths (the menu's 🖥 Graphics has the presets, every setting and a benchmark). In Ruler mode <kbd>O</kbd> is the War tab: use the clock on the map</td></tr>
  <tr><td><kbd>Z</kbd> · <kbd>Shift</kbd>+<kbd>F</kbd> · <kbd>Shift</kbd>+<kbd>S</kbd></td><td>The interface: minimal (the map and the top bar), then none at all, the world alone (Esc or Z brings it back) · full screen · save a picture of the map as it is, without the interface</td></tr>
  <tr><td><kbd>&#96;</kbd> · <kbd>,</kbd> <kbd>.</kbd></td><td>Watch the world, a settlement (down in its streets: who is about, the talks under way) or a life (one person followed through their day) · in a life, the previous or next person of their town</td></tr>
  <tr><td>Ruler: <kbd>J</kbd> <kbd>B</kbd> <kbd>U</kbd> <kbd>O</kbd> <kbd>N</kbd> <kbd>I</kbd> <kbd>L</kbd></td><td>Treasury · Posts · Towns · War (generals, army orders, splitting armies, peace terms) · Foreign · Court (spymaster, plots, agents abroad) · Reign; <kbd>Enter</kbd> shows the capital</td></tr></table>
  <h4>Ways to play</h4>
  <p>One world, several ways to take part. Switch at any time with the buttons at the top; the world does not restart.</p>
  <ul><li><b>✨ God</b>: you are not a ruler, you are the weather. The powers on the left shape the land: bless or blight soil, bring rain or drought, raise mountains, send plagues or miracles. The people will react, and remember.</li>
  <li><b>👁 Observer</b>: no powers, only watching: follow people, read the chronicle, study the charts.</li>
  <li><b>🧑 Mortal</b>: live as one person. You choose their work, learning, purchases, friendships, marriage, quarrels, politics and journeys; everything else, from hunger to wars, happens to them as to anyone. Each action follows the world's own rules (prices, open posts, laws, other people's opinions). When they die, carry on as a child or kin, or choose another life.</li>
  <li><b>👑 Ruler</b>: take the throne of a realm. You set taxes, the tithe to the capital, the towns' spending, the size of the army and the posts for scholars and priests; order buildings, appoint governors, change the law of succession, name an heir and choose the state faith; you decide war, peace, alliances, trade pacts, embargoes, gifts and spies; you send the armies against the towns you choose, name generals to lead them, split an army in the field and join it again, bargain over towns at the peace table, and name a spymaster to uncover plots against you and deal with the plotters, and to keep agents in foreign courts who report on them and can fund their conspiracies. Towns obey as far as they are loyal. You rule only as long as the realm allows: elections, plots, coups, revolts, conquest and death can all end the reign, and you live on as an ordinary person if you survive it.</li>
  <li><b>🎬 Director</b>: an automatic camera finds the story as it happens, cuts to it on the map or inside a town and captions it with the world's own records. Export what it filmed, or the story of any span of years, as a story file for Remotion or HyperFrames and a narration script.</li></ul>
  <h4>Sound and settings</h4>
  <p>The music is made as you play from the state of the world: brighter in peace and good times, darker in war and famine, slower and sparser in winter, and higher as the ages advance. Wars, the deaths of the great, discoveries, disasters, new faiths and foundings have their own sounds. Down in a town the place itself is heard: the wind and rain of the day, footsteps, people at work and talking together, fires, rivers, birds by day and crickets at night, all from what is really there. Volumes, autosave, motion and pop-ups are under <b>☰ → Settings</b>.</p>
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
  const down = t.down.map((row, i) => `<div class="trow"><div class="tlab">${labelsDown[i]}</div><div class="tcards">${row.map((g) => `<div class="tfam">${g.kids.map((n) => treeCard(w, n)).join('')}</div>`).join('')}</div></div>`).join('');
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
