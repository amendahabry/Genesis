// ─── Ruler Mode interface: the throne card and the council chamber ──────────
import type { World } from '../sim/world';
import { PROF_LABEL } from '../sim/world';
import { DAYS_PER_YEAR, SEASONS, type BuildingType, type Citizen, type Faction, type PlayerLife } from '../sim/types';
import {
  rule, throneOf, realmReport, governorCandidates, heirCandidates, allowedLaws, realmFaiths, foreignViews, LEVELS, type RulerAct,
  campaignTargets, townPrice, spymasterOf, spymasterCandidates, spySkill, generalCandidates, armyReaches, MERGE_DIST,
  NETWORKS_MAX, NETWORK_COST, NETWORK_UPKEEP, learnChance, caughtChance,
} from '../sim/ruler';
import { commandOf, commandFactor, generalsOf, armyGeneral, GENERALS_MAX } from '../sim/politics';
import { BACKING_COINS, BACKING_MAX } from '../sim/statecraft';
import type { Result } from '../sim/mortal';
import { BUDGET_LINES, BUDGET_TEXT, governorBudget } from '../sim/budget';
import { BUILDINGS, buildBlocked } from '../sim/economy';
import { LAW_TEXT, FORM_TEXT, lawOf } from '../sim/statecraft';
import { esc, citLink, setLink, facLink, portrait, bar } from './dom';
import { emblem } from '../render/heraldry';
import { openModal, closeModal } from './modals';
import { fmt } from '../core/util';

export type RealmTab = 'treasury' | 'posts' | 'towns' | 'war' | 'foreign' | 'court' | 'law' | 'chronicle';
export const REALM_TABS: { id: RealmTab; icon: string; label: string; key: string }[] = [
  { id: 'treasury', icon: '💰', label: 'Treasury', key: 'J' },
  { id: 'posts', icon: '🛡️', label: 'Posts', key: 'B' },
  { id: 'towns', icon: '🏘️', label: 'Towns', key: 'U' },
  { id: 'war', icon: '⚔️', label: 'War', key: 'O' },
  { id: 'foreign', icon: '🌐', label: 'Foreign', key: 'N' },
  { id: 'court', icon: '🗝️', label: 'Court', key: 'I' },
  { id: 'law', icon: '⚖️', label: 'Law & faith', key: '' },
  { id: 'chronicle', icon: '📜', label: 'Reign', key: 'L' },
];
export const REALM_KEYS: Record<string, RealmTab> = { j: 'treasury', b: 'posts', u: 'towns', o: 'war', n: 'foreign', i: 'court', l: 'chronicle' };

const people = (n: number) => `${fmt(n)} ${n === 1 ? 'person' : 'people'}`;
const name = (c: { name: string; surname: string }) => `${c.name} ${c.surname}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const when = (w: World, t: number) => `Y${Math.floor(t / DAYS_PER_YEAR) + 1} ${SEASONS[Math.floor((t % DAYS_PER_YEAR) / 30)]}`;
const R = (a: RulerAct, label: string, disabled = false, cls = '', from = '') => `<button data-ra='${esc(JSON.stringify(a))}'${from ? ` data-from="${from}"` : ''} class="${cls}" ${disabled ? 'disabled' : ''}>${label}</button>`;

/** The throne card in the corner of the map. */
export function realmHud(w: World): string {
  const f = throneOf(w);
  const rep = f && realmReport(w, f);
  if (!f || !rep) return '';
  const c = rep.ruler;
  const chips: string[] = [];
  for (const o of rep.wars) chips.push(`<i class="chip bad">⚔ ${esc(o.adjective)} war</i>`);
  const offers = f.decree?.offers ?? [];
  if (offers.length) chips.push(`<button class="chip good" data-realm="foreign">✉ ${offers.length} proposal${offers.length > 1 ? 's' : ''}</button>`);
  const intel = f.decree?.intel?.length ?? 0;
  if (intel) chips.push(`<button class="chip bad" data-realm="court">🗝 ${intel} plot${intel > 1 ? 's' : ''} uncovered</button>`);
  if (f.decree?.target !== undefined) { const t = w.sById.get(f.decree.target); if (t) chips.push(`<button class="chip" data-realm="war">⚔ on ${esc(t.name)}</button>`); }
  else if (f.decree?.stance === 'defend' && rep.wars.length) chips.push(`<button class="chip" data-realm="war">🛡 holding</button>`);
  const famine = rep.towns.filter((s) => s.famine > 0.2).length;
  if (famine) chips.push(`<i class="chip bad">🌾 famine in ${famine}</i>`);
  const restless = rep.towns.filter((s) => s.unrest > 0.4).length;
  if (restless) chips.push(`<i class="chip bad">🔥 unrest in ${restless}</i>`);
  const sep = rep.towns.filter((s) => s.separatism > 0.45).length;
  if (sep) chips.push(`<i class="chip bad">🏳 ${sep} town${sep > 1 ? 's' : ''} restive</i>`);
  if (rep.form === 'republic' && f.nextElection !== undefined) chips.push(`<i class="chip">🗳 vote in ${Math.max(0, Math.ceil((f.nextElection - w.tick) / DAYS_PER_YEAR))} yr</i>`);
  const last = w.ext.player?.deeds[w.ext.player.deeds.length - 1];
  return `<div class="lh-top">
      ${portrait(w, c, 52)}
      <div class="lh-id"><b>${citLink(w, c.id)}</b><span>${esc(f.rulerTitle)} of ${facLink(w, f.id)}, ${Math.floor(w.ageOf(c))}</span><span class="muted small">${rep.towns.length} town${rep.towns.length === 1 ? '' : 's'} · ${people(rep.pop)} · ${rep.capital ? `${esc(rep.capital.name)} treasury ${fmt(Math.round(rep.capTreasury))}` : 'no capital'}</span></div>
      <span class="lh-arms">${emblem(w, f, 34)}</span>
    </div>
    <div class="lh-bars">
      ${bar(rep.support, 'Support', rep.support < 0.45 ? 'bad' : '', pct(rep.support))}
      ${bar(rep.loyalty, 'Loyalty', rep.loyalty < 0.45 ? 'bad' : '', pct(rep.loyalty))}
      ${bar(rep.happiness, 'Mood', rep.happiness < 0.4 ? 'bad' : '', pct(rep.happiness))}
    </div>
    ${chips.length ? `<div class="lh-chips">${chips.join('')}</div>` : ''}
    <div class="lh-acts">${REALM_TABS.map((t) => `<button data-realm="${t.id}" title="${t.label}${t.key ? ` (${t.key})` : ''}"><span>${t.icon}</span><em>${t.label}</em></button>`).join('')}<button data-life="work" title="Your own life as ${esc(c.name)}"><span>🧑</span><em>Life</em></button></div>
    ${last ? `<div class="lh-last small"><span class="muted">${when(w, last.t)}</span> ${esc(last.txt)}</div>` : ''}`;
}

/** The council chamber, on one tab; decrees re-render it in place with their result. */
export function realmDialog(w: World, tab: RealmTab, onAct: (a: RulerAct) => Result, onClose: () => void, note?: Result) {
  const f = throneOf(w);
  const P = w.ext.player;
  if (!f || !P) return;
  const rep = realmReport(w, f)!;
  const tabs = `<div class="ltabs">${REALM_TABS.map((t) => `<button data-rtab="${t.id}" class="${t.id === tab ? 'on' : ''}">${t.icon} ${t.label}</button>`).join('')}</div>`;
  const msg = note ? `<div class="lnote ${note.ok ? 'ok' : 'no'}">${note.ok ? '✓' : '✕'} ${esc(note.msg)}</div>` : '';
  const m = openModal(`${portrait(w, rep.ruler, 28)} ${esc(f.rulerTitle)} ${esc(name(rep.ruler))} <span class="muted small">· ${esc(f.name)} · ${FORM_TEXT[rep.form]} · ${people(rep.pop)}</span>`,
    `${tabs}${msg}<div class="lbody">${TAB[tab](w, f, P)}</div><p class="muted small lfoot">Time stands still while the council sits. Towns carry out decrees as they next govern (every season), as far as they are loyal; the realm's own politics decide how long you keep the throne.</p>`, 'life realm pausing');
  m.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('[data-rtab]') as HTMLElement | null;
    if (t) { realmDialog(w, t.dataset.rtab as RealmTab, onAct, onClose); return; }
    const b = (e.target as HTMLElement).closest('[data-ra]') as HTMLElement | null;
    if (!b || b.hasAttribute('disabled')) return;
    const a = JSON.parse(b.dataset.ra!) as RulerAct & Record<string, unknown>;
    // values from the form controls named by data-from
    const from = b.dataset.from;
    if (from?.startsWith('terms')) {
      const oid = from.slice(5);
      const ids = (sel: string) => [...m.querySelectorAll<HTMLInputElement>(`${sel}[data-of="${oid}"]:checked`)].map((i) => +i.value);
      const t = a as { cede?: number[]; give?: number[]; tribute: boolean };
      t.cede = ids('[data-cede]'); t.give = ids('[data-give]');
      t.tribute = !!m.querySelector<HTMLInputElement>(`[data-coin][data-of="${oid}"]:checked`);
    } else if (from === 'budget') {
      const bud: Record<string, number> = {};
      m.querySelectorAll<HTMLInputElement>('[data-bud]').forEach((i) => { bud[i.dataset.bud!] = +i.value; });
      (a as { b: unknown }).b = bud;
    } else if (from?.startsWith('spl')) {
      const id = from.slice(3);
      const s = a as { n: number; set: number | null; gen?: boolean };
      s.n = +(m.querySelector<HTMLInputElement>(`[data-in="spn${id}"]`)?.value ?? 0);
      const v = m.querySelector<HTMLSelectElement>(`[data-in="spt${id}"]`)?.value ?? '';
      s.set = v === '' ? null : +v;
      s.gen = !!m.querySelector<HTMLInputElement>(`[data-in="spg${id}"]:checked`);
    } else if (from) {
      const el = m.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-in="${from}"]`);
      if (!el) return;
      const v = el.value;
      if (a.k === 'appoint') (a as { cit: number }).cit = +v;
      else if (a.k === 'build') (a as { type: BuildingType | null }).type = (v || null) as BuildingType | null;
      else if (a.k === 'heir') (a as { cit: number | null }).cit = v === '' ? null : +v;
      else if (a.k === 'faith') (a as { rel: number }).rel = +v;
      else if (a.k === 'law') (a as { law: string }).law = v;
      else if (a.k === 'gift') (a as { amt: number }).amt = +v;
      else if (a.k === 'spymaster' || a.k === 'general') (a as { cit: number | null }).cit = +v;
      else if (a.k === 'order') (a as { set: number | null }).set = v === '' ? null : +v;
      else if (a.k === 'network') (a as { fac: number }).fac = +v;
      else if (a.k === 'abet') (a as { amt: number }).amt = +v;
      else (a as { v: number }).v = +v / 100;
    }
    // giving up the throne asks twice, on the button itself (the browser's confirm() is refused in sandboxed pages)
    if (a.k === 'abdicate' && !b.dataset.armed) {
      b.dataset.armed = '1';
      b.textContent = '👑 Click again to give up the throne: the realm chooses a successor by its law, and you live on as an ordinary person';
      return;
    }
    const res = onAct(a);
    if (!throneOf(w)) { closeModal(); onClose(); return; } // the throne was given up
    realmDialog(w, tab, onAct, onClose, res);
  });
  // live labels for sliders
  m.querySelectorAll<HTMLInputElement>('input[type=range][data-in],input[type=range][data-bud]').forEach((i) => {
    const out = i.parentElement?.querySelector('output');
    const upd = () => { if (out) out.textContent = i.dataset.bud ? i.value : `${i.value}%`; };
    i.addEventListener('input', upd);
  });
  m.querySelector('[data-close]')?.addEventListener('click', onClose);
}

const slider = (id: string, label: string, v: number, lo: number, hi: number, step = 1) =>
  `<label class="rslider"><span>${label}</span><input type="range" data-in="${id}" min="${Math.round(lo * 100)}" max="${Math.round(hi * 100)}" step="${step}" value="${Math.round(v * 100)}"><output>${Math.round(v * 100)}%</output></label>`;

/** The realm's generals and who could be named. */
function generalsHtml(w: World, f: Faction): string {
  const gens = generalsOf(w, f);
  const rows = gens.map((g) => {
    const cmd = commandOf(g), fac = commandFactor(cmd);
    const army = g.army !== undefined ? w.armies.find((a) => a.id === g.army) : undefined;
    const leads = army && armyGeneral(w, army)?.id === g.id;
    const where = army ? `${leads ? 'leads' : 'marches with'} ${army.soldiers.length} soldiers ${army.state === 'march' ? `on ${esc(w.sById.get(army.target)?.name ?? '?')}` : 'home'}` : g.home >= 0 ? `at home in ${setLink(w, g.home)}` : 'without a home';
    return `<tr><td>${portrait(w, g, 24)} ${citLink(w, g.id)}<div class="muted small">${Math.floor(w.ageOf(g))} · renown ${Math.round(g.renown)} · war ${Math.round(g.skills.war)}, leadership ${Math.round(g.skills.lead)}</div></td>
      <td class="right">${Math.round(cmd * 100)}%</td><td class="right ${fac >= 1 ? 'pos' : 'neg'}">${Math.round(fac * 100)}%</td><td>${where}</td><td class="right">${R({ k: 'general', cit: g.id, on: false }, 'Relieve', false, 'danger')}</td></tr>`;
  }).join('');
  const cands = generalCandidates(w, f, 10);
  const full = gens.length >= GENERALS_MAX;
  return `<h4>Generals <span class="muted small">· ${gens.length} of ${GENERALS_MAX}</span></h4>
    ${rows ? `<table class="tbl life"><tr><th>General</th><th class="right">Command</th><th class="right">In battle</th><th>Now</th><th></th></tr>${rows}</table>` : '<p class="muted small">No generals are named: armies march under their soldiers alone, as other realms\' do.</p>'}
    <div class="rrow"><select data-in="gen">${cands.map((c) => `<option value="${c.id}">${esc(name(c))} · ${PROF_LABEL[c.prof]}, ${Math.floor(w.ageOf(c))}${c._s ? ` · ${esc(c._s.name)}` : ''} · command ${Math.round(commandOf(c) * 100)}% (${Math.round(commandFactor(commandOf(c)) * 100)}%)</option>`).join('')}</select>${R({ k: 'general', cit: -1, on: true }, 'Name general', full || !cands.length, '', 'gen')}</div>
    <p class="muted small">Command comes from skill at war, leadership, wits and renown. "In battle" is the strength the side fights at while the general leads it: a gifted general is worth up to 130%, a poor one costs down to 88%. A general leads the next army to march from their town or a town they can ride to, and the defence of their town while at home. Generals command from behind the line, but can still fall; victories bring renown and skill. Someone named general leaves their work to take up arms.</p>`;
}

/** The spymaster's agents in foreign courts: what each last reported, dated, and what can be done with it. */
function abroadHtml(w: World, f: Faction): string {
  const d = f.decree ?? {};
  const sm = spymasterOf(w, f);
  const nets = d.networks ?? [];
  const cap = w.sById.get(f.capital);
  const asOf = (t: number) => `<span class="muted small">(${when(w, t)})</span>`;
  const unknown = '<span class="muted">not yet learned</span>';
  const cards = nets.map((n) => {
    const o = w.fById.get(n.fac);
    if (!o) return '';
    const armies = n.armies ? (n.armies.list.length ? `<ul class="small rabroad">${n.armies.list.map((a) => {
      const to = w.sById.get(a.target), from = w.sById.get(a.from);
      const onUs = a.state === 'march' && to?.faction === f.id;
      return `<li class="${onUs ? 'neg' : ''}">${a.state === 'march' ? '⚔' : '↩'} ${a.soldiers} from ${from ? esc(from.name) : '?'} ${a.state === 'march' ? `on ${to ? esc(to.name) : '?'}${onUs ? ' <b>(ours)</b>' : ''}` : 'going home'}</li>`;
    }).join('')}</ul>` : 'none in the field') + ' ' + asOf(n.armies.t) : unknown;
    const rl = n.ruler && w.cById.get(n.ruler.id);
    const heir = n.ruler?.heir !== undefined ? w.cById.get(n.ruler.heir) : undefined;
    const plots = n.plots.map((x) => {
      const lead = w.cById.get(x.leader);
      const p = w.ext.plots.find((q) => q.id === x.plot);
      const ours = (p?.backers ?? []).filter((b) => b.fac === f.id).reduce((a, b) => a + b.coins, 0);
      const ratio = x.loyal > 0 ? x.strength / x.loyal : 0;
      const amts = [50, 100, 200, 400].filter((v) => (cap?.treasury ?? 0) >= v);
      return `<div class="rplot"><h5>🗡 ${x.aim === 'throne' ? 'For the throne' : 'To break away'}, led by ${lead ? citLink(w, lead.id) : 'someone'} <span class="muted small">found ${when(w, x.found)}, last seen ${when(w, x.seen)}</span></h5>
        <div class="small">Known: ${x.known.map((id) => citLink(w, id)).join(', ')}.${ours ? ` You have sent them <b>${fmt(ours)} coins</b>.` : ''}</div>
        <div class="small">Their strength ${x.strength} against ${x.loyal} loyal ${bar(Math.min(1, ratio / 0.9), '', ratio > 0.6 ? 'good' : '', `${Math.round(ratio * 100)}%`)}<span class="muted">Plots strike near 90%.</span></div>
        <div class="rrow small"><select data-in="abet${x.plot}">${amts.map((v) => `<option value="${v}">${v} coins</option>`).join('')}</select>${R({ k: 'abet', fac: o.id, plot: x.plot, amt: 0 }, '💰 Send coins', !amts.length || !sm, '', `abet${x.plot}`)}</div></div>`;
    }).join('');
    return `<div class="rterms" data-net="${o.id}"><h5>${facLink(w, o.id)} <span class="muted small">agents since ${when(w, n.since)} · found out ${Math.round(caughtChance(w, o, sm ? spySkill(sm) : 0) * 100)}% a season</span> ${R({ k: 'network', fac: o.id, on: false }, 'Call home', false, 'danger')}</h5>
      <table class="tbl life small"><tr><td>Armies</td><td>${armies}</td></tr>
        <tr><td>Soldiers at home</td><td>${n.soldiers ? `${n.soldiers.n} ${asOf(n.soldiers.t)}` : unknown}</td></tr>
        <tr><td>Treasury</td><td>${n.treasury ? `capital ${fmt(n.treasury.capital)}, all towns ${fmt(n.treasury.total)} ${asOf(n.treasury.t)}` : unknown}</td></tr>
        <tr><td>Their court thinks of ours</td><td>${n.opinion ? `<b class="${n.opinion.v >= 0 ? 'pos' : 'neg'}">${n.opinion.v >= 0 ? '+' : ''}${n.opinion.v}</b> ${asOf(n.opinion.t)}` : unknown}</td></tr>
        <tr><td>Their ruler</td><td>${n.ruler ? `${rl ? citLink(w, rl.id) : 'since dead'}, ${n.ruler.age}, health ${Math.round(n.ruler.health * 100)}%${n.ruler.health < 0.5 ? ' <b class="neg">ailing</b>' : ''}${heir ? ` · heir ${citLink(w, heir.id)}` : ''} ${asOf(n.ruler.t)}` : unknown}</td></tr></table>
      ${plots || '<p class="muted small">No conspiracy against their ruler found.</p>'}</div>`;
  }).join('');
  const others = w.factions.filter((o) => o !== f && !o.dead && (o._pop ?? 0) > 0 && !nets.some((n) => n.fac === o.id)).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0));
  const full = nets.length >= NETWORKS_MAX;
  const why = !sm ? 'Name a spymaster first.' : full ? `Your spymaster runs agents in ${NETWORKS_MAX} courts already.` : (cap?.treasury ?? 0) < NETWORK_COST ? `The capital needs ${NETWORK_COST} coins.` : '';
  return `<h4>Agents abroad <span class="muted small">· ${nets.length} of ${NETWORKS_MAX}</span></h4>
    ${cards || '<p class="muted small">No agents in any foreign court.</p>'}
    <div class="rrow"><select data-in="net">${others.map((o) => `<option value="${o.id}">${esc(o.name)} · ${people(o._pop ?? 0)}${f.relations[o.id]?.state === 'war' ? ' · at war with us' : ''}</option>`).join('')}</select>${R({ k: 'network', fac: -1, on: true }, `🗝 Set agents (${NETWORK_COST} coins)`, !!why || !others.length, '', 'net')}${why ? `<span class="muted small">${why}</span>` : ''}</div>
    <p class="muted small">Agents cost ${NETWORK_UPKEEP} coins a season from the capital. Each season they report what they could learn ${sm ? `(each thing with ${Math.round(learnChance(spySkill(sm)) * 100)}% chance, by your spymaster's skill)` : ''}; what they did not learn keeps its older date. They never invent: every figure was true on the day shown. They warn of armies marching on your towns, and look for conspiracies against the foreign ruler. Coins sent to plotters add to their strength (1 for every ${BACKING_COINS} coins, at most ${BACKING_MAX}); a courier may be taken, and if the plot fails the coins may be traced to you. If it wins, its leader remembers who helped. A court that finds your agents is angered. With agents in place, spies sent under 🌐 Foreign are harder to catch.</p>`;
}

/** One army in the field, with its orders. */
function armyHtml(w: World, f: Faction, a: import('../sim/types').Army, armies: import('../sim/types').Army[], targets: ReturnType<typeof campaignTargets>): string {
  const from = w.sById.get(a.from), to = w.sById.get(a.target);
  const g = armyGeneral(w, a);
  const reach = targets.filter((t) => armyReaches(w, f, a, t.s));
  const opts = (sel?: number) => reach.map((t) => `<option value="${t.s.id}" ${t.s.id === sel ? 'selected' : ''}>${esc(t.s.name)} · ${esc(t.o.adjective)} · defence ${t.defense.toFixed(1)}</option>`).join('');
  const near = armies.filter((b) => b !== a && Math.hypot(b.x - a.x, b.y - a.y) <= MERGE_DIST);
  const n = a.soldiers.length;
  return `<div class="rarmy" data-army="${a.id}"><div><b>${a.state === 'march' ? '⚔' : '↩'} ${n} soldiers</b> from ${from ? setLink(w, from.id) : '?'} ${a.state === 'march' ? `marching on ${to ? setLink(w, to.id) : '?'}` : 'going home'}${g ? ` · under General ${citLink(w, g.id)} <span class="muted small">(${Math.round(commandFactor(commandOf(g)) * 100)}%)</span>` : ''} <span class="muted small">· since ${when(w, a.started)}</span></div>
    <div class="rrow small"><select data-in="ord${a.id}">${opts(a.state === 'march' ? a.target : undefined)}<option value="">home to ${esc(from?.name ?? 'its town')}</option></select>${R({ k: 'order', army: a.id, set: null }, 'Send', false, '', `ord${a.id}`)}
      ${n >= 6 ? `<span class="rsplit">Split off <input type="number" data-in="spn${a.id}" min="3" max="${n - 3}" value="${Math.floor(n / 2)}"> soldiers to <select data-in="spt${a.id}">${opts()}<option value="" selected>home</option></select>${g ? `<label><input type="checkbox" data-in="spg${a.id}"> with the general</label>` : ''}${R({ k: 'split', army: a.id, n: 0, set: null }, 'Split', false, '', `spl${a.id}`)}</span>` : ''}
      ${near.map((b) => R({ k: 'merge', army: a.id, into: b.id }, `Join the ${b.soldiers.length} beside it`)).join('')}</div></div>`;
}

const TAB: Record<RealmTab, (w: World, f: Faction, P: PlayerLife) => string> = {
  treasury(w, f) {
    const rep = realmReport(w, f)!;
    const d = f.decree ?? {};
    const cap = rep.capital;
    const own = cap ? governorBudget(w, cap, f, w.cById.get(cap.leader)) : undefined;
    const bud = d.budget;
    const bsum = bud ? BUDGET_LINES.reduce((a, k) => a + (bud[k] ?? 0), 0) || 1 : 1;
    const rows = rep.towns.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0)).map((s) => {
      const L = s.lastLedger ?? {};
      const net = Object.values(L).reduce((a, b) => a + b, 0);
      return `<tr><td>${setLink(w, s.id)}${s.id === f.capital ? ' <span class="muted small">capital</span>' : ''}</td><td class="right">${s._pop ?? 0}</td><td class="right">${pct(s.taxRate)}</td><td class="right">${fmt(Math.round(s.treasury))}</td><td class="right ${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : '−'}${fmt(Math.abs(Math.round(net)))}</td><td class="right ${s.loyalty < 0.45 ? 'neg' : ''}">${pct(s.loyalty)}</td><td class="right ${s.happiness < 0.4 ? 'neg' : ''}">${pct(s.happiness)}</td></tr>`;
    }).join('');
    return `<p>Treasuries across the realm hold <b>${fmt(Math.round(rep.treasury))} coins</b>; ${cap ? `the capital ${setLink(w, cap.id)} holds ${fmt(Math.round(cap.treasury))}, the purse for gifts and tribute` : 'there is no capital'}. Average tax ${pct(rep.tax)}.</p>
      <table class="tbl life"><tr><th>Town</th><th class="right">People</th><th class="right">Tax</th><th class="right">Treasury</th><th class="right">Last season</th><th class="right">Loyalty</th><th class="right">Mood</th></tr>${rows}</table>
      <h4>Taxes</h4>
      <div class="rrow">${slider('tax', 'Tax on trade', d.tax ?? rep.tax, LEVELS.tax[0], LEVELS.tax[1])}${R({ k: 'tax', v: 0 }, 'Decree', false, '', 'tax')}</div>
      <div class="rrow">${slider('tithe', 'Tithe to the capital', d.tithe ?? 0, LEVELS.tithe[0], LEVELS.tithe[1])}${R({ k: 'tithe', v: 0 }, 'Decree', false, '', 'tithe')}</div>
      <p class="muted small">Taxes fill town treasuries and pay their soldiers, scholars and priests, but every point weighs on happiness and loyalty, and high taxes feed separatism. A tithe sends part of each town's taxes to the capital; the towns resent it.</p>
      <h4>Spending of each town's surplus ${bud ? '<span class="chip">by decree</span>' : '<span class="chip">left to governors</span>'}</h4>
      <div class="rbudget">${BUDGET_LINES.map((k) => `<label class="rslider"><span>${BUDGET_TEXT[k].icon} ${BUDGET_TEXT[k].name}</span><input type="range" data-bud="${k}" min="0" max="100" value="${Math.round(((bud ? (bud[k] ?? 0) / bsum : own?.[k] ?? 0)) * 100)}"><output>${Math.round(((bud ? (bud[k] ?? 0) / bsum : own?.[k] ?? 0)) * 100)}</output></label>`).join('')}</div>
      <div class="actions">${R({ k: 'budget', b: {} }, 'Decree these shares', false, '', 'budget')}${R({ k: 'budget', b: null }, 'Leave spending to the governors', !bud)}</div>
      <p class="muted small">${BUDGET_LINES.map((k) => `${BUDGET_TEXT[k].icon} ${BUDGET_TEXT[k].what}`).join(' · ')}. Shares are weights; they are scaled to the whole.</p>`;
  },
  posts(w, f) {
    const rep = realmReport(w, f)!;
    const d = f.decree ?? {};
    let soldiers = 0, scholars = 0, priests = 0, posts = 0;
    for (const s of rep.towns) { const n = s._counts; soldiers += n?.soldier ?? 0; scholars += n?.scholar ?? 0; priests += n?.priest ?? 0; posts += s.desiredSoldiers; }
    const armies = w.armies.filter((a) => a.faction === f.id);
    const wars = rep.wars.map((o) => { const r = f.relations[o.id], t = o.relations[f.id]; const sc = (r?.warScore ?? 0) - (t?.warScore ?? 0); return `<li>${facLink(w, o.id)} <span class="muted small">since ${when(w, r.since)} · war score <b class="${sc >= 0 ? 'pos' : 'neg'}">${sc >= 0 ? '+' : ''}${Math.round(sc)}</b> · our dead ${r.casualties}, theirs ${t?.casualties ?? 0}</span></li>`; }).join('');
    return `<p>The realm keeps <b>${soldiers} soldiers</b> (posts for ${posts}), ${scholars} scholars and ${priests} priests. ${armies.length ? `${armies.length} arm${armies.length > 1 ? 'ies are' : 'y is'} in the field with ${armies.reduce((a, x) => a + x.soldiers.length, 0)} soldiers.` : 'No army is in the field.'}</p>
      ${wars ? `<h4>Wars</h4><ul class="loglist">${wars}</ul>` : ''}
      <div class="rrow">${slider('levy', '⚔ Standing army', d.levy ?? 1, LEVELS.levy[0], LEVELS.levy[1], 5)}${R({ k: 'levy', v: 1 }, 'Decree', false, '', 'levy')}</div>
      <div class="rrow">${slider('scholars', '📚 Scholars', d.scholars ?? 1, LEVELS.scholars[0], LEVELS.scholars[1], 5)}${R({ k: 'scholars', v: 1 }, 'Decree', false, '', 'scholars')}</div>
      <div class="rrow">${slider('priests', '🛐 Priests', d.priests ?? 1, LEVELS.priests[0], LEVELS.priests[1], 5)}${R({ k: 'priests', v: 1 }, 'Decree', false, '', 'priests')}</div>
      <p class="muted small">100% is the realm's custom. Posts are only filled while a town's treasury can pay the wage, and every soldier, scholar or priest is a worker taken from the fields. Soldiers defend towns and march to war; scholars speed discovery and teach; priests tend the faith. Where the armies march is decided under ⚔ War.</p>`;
  },
  war(w, f) {
    const rep = realmReport(w, f)!;
    const d = f.decree ?? {};
    if (!rep.wars.length) return `<p>The realm is at peace. War is declared under 🌐 Foreign; here you will choose where the armies march and on what terms the fighting ends.</p>${generalsHtml(w, f)}`;
    const cap = w.sById.get(f.capital);
    const coins = Math.round((cap?.treasury ?? 0) * 0.3);
    const armies = w.armies.filter((a) => a.faction === f.id);
    const order = d.target !== undefined ? w.sById.get(d.target) : undefined;
    const targets = campaignTargets(w, f);
    const trows = targets.map((t) => `<tr class="${t.s.id === d.target ? 'on' : ''}"><td>${setLink(w, t.s.id)}${t.s.id === t.o.capital ? ' <span class="muted small">capital</span>' : ''}<div class="muted small">${facLink(w, t.o.id)} · ${people(t.s._pop ?? 0)}${t.s.buildings.some((b) => b.type === 'walls') ? ' · walled' : ''}</div></td>
      <td class="right">${Math.round(t.dist)}</td><td class="right">${t.defense.toFixed(1)}</td><td class="right">${t.reach ? `<span class="${t.strength >= t.defense * 0.35 ? 'pos' : 'neg'}">${t.strength.toFixed(1)}</span>` : '<span class="muted small">out of reach</span>'}</td>
      <td class="right">${t.s.id === d.target ? '<b class="pos">ordered</b>' : R({ k: 'target', set: t.s.id }, '⚔ March on', !t.reach)}</td></tr>`).join('');
    const arows = armies.map((a) => armyHtml(w, f, a, armies, targets)).join('');
    const peace = rep.wars.map((o) => {
      const r = f.relations[o.id], t = o.relations[f.id];
      const lead = (r?.warScore ?? 0) - (t?.warScore ?? 0);
      const theirs = (o._settlements ?? []).filter((s) => s.id !== o.capital);
      const ours = rep.towns.filter((s) => s.id !== f.capital);
      return `<div class="rterms"><h5>${facLink(w, o.id)} <span class="muted small">at war since ${when(w, r.since)} · war score <b class="${lead >= 0 ? 'pos' : 'neg'}">${lead >= 0 ? '+' : ''}${Math.round(lead)}</b></span></h5>
        <div class="cols2"><div><div class="small muted">Demand their towns</div>${theirs.map((s) => `<label class="small"><input type="checkbox" data-cede value="${s.id}" data-of="${o.id}"> ${esc(s.name)} <span class="muted">(${townPrice(s)})</span></label>`).join('') || '<span class="muted small">only their capital</span>'}</div>
        <div><div class="small muted">Offer your towns</div>${ours.map((s) => `<label class="small"><input type="checkbox" data-give value="${s.id}" data-of="${o.id}"> ${esc(s.name)} <span class="muted">(${townPrice(s)})</span></label>`).join('') || '<span class="muted small">only your capital</span>'}
        <label class="small"><input type="checkbox" data-coin data-of="${o.id}" ${!cap || cap.treasury < 20 ? 'disabled' : ''}> and ${fmt(coins)} coins</label></div></div>
        <div class="actions">${R({ k: 'peace', fac: o.id, tribute: false }, '🕊 Propose these terms', false, '', `terms${o.id}`)}</div></div>`;
    }).join('');
    return `<p>${order ? `The army is ordered to march on <b>${setLink(w, order.id)}</b>. ${R({ k: 'target', set: null }, 'Let the generals choose')}` : d.stance === 'defend' ? '<b>The army holds the towns</b> and marches nowhere.' : 'The generals choose their own targets: the nearest enemy town each can reach.'}
      ${d.stance === 'defend' ? R({ k: 'stance', v: 'attack' }, '⚔ Take the field') : R({ k: 'stance', v: 'defend' }, '🛡 Hold the towns')}
      ${armies.some((a) => a.state === 'march') ? R({ k: 'recall' }, '↩ Recall the armies', false, 'danger') : ''}</p>
      ${arows ? `<div class="rarmies">${arows}</div>` : '<p class="muted small">No army is in the field.</p>'}
      ${generalsHtml(w, f)}
      <h4>Enemy towns</h4>
      <table class="tbl life"><tr><th>Town</th><th class="right">Distance</th><th class="right">Defence</th><th class="right">Our best army</th><th></th></tr>${trows}</table>
      <p class="muted small">"Our best army" is the strongest force one of our towns within reach would send (its best 70% of soldiers at home, measured like defence); green means enough to march under an order, though a town short of soldiers also raises a levy first. Towns that can reach the ordered town raise their levies and march on it as soon as their soldiers are at least a third of its defence; the others fight as their generals see fit. An order lapses when the town is taken or the war ends. You stay at court: the armies march without you, though war may still come to your gates.</p>
      <h4>Terms of peace</h4>${peace}
      <p class="muted small">A court weighs terms in points of war score: what you give (towns at the price shown, coins at a third of their value above 20) and how far you lead, against how far they lead and the price of the towns you demand. Capitals are never ceded. Ceded towns change allegiance and remember it; the court that cedes them resents it.</p>`;
  },
  court(w, f) {
    const d = f.decree ?? {};
    const sm = spymasterOf(w, f);
    const cands = spymasterCandidates(w, f, 10).filter((c) => c.id !== sm?.id);
    const intel = (d.intel ?? []).map((x) => {
      const lead = w.cById.get(x.leader);
      const ratio = x.loyal > 0 ? x.strength / x.loyal : 0;
      return `<div class="rplot"><h5>🗡 A conspiracy ${x.aim === 'throne' ? 'for your throne' : 'to break away'}, led by ${lead ? citLink(w, lead.id) : 'someone unknown'} <span class="muted small">found ${when(w, x.found)}</span></h5>
        <div class="small">Known to be in it: ${x.known.map((id) => citLink(w, id)).join(', ')}.</div>
        <div class="small">Their strength ${x.strength} against ${x.loyal} of loyal arms ${bar(Math.min(1, ratio / 0.9), '', ratio > 0.6 ? 'bad' : '', `${Math.round(ratio * 100)}%`)}<span class="muted">Plots strike when they reach about 90%.</span></div>
        <div class="actions">${R({ k: 'plot', plot: x.plot, how: 'arrest' }, '⛓ Arrest them')}${R({ k: 'plot', plot: x.plot, how: 'execute' }, '🪓 Execute them', false, 'danger')}${R({ k: 'plot', plot: x.plot, how: 'pardon' }, '🤝 Pardon them')}</div></div>`;
    }).join('');
    return `<h4>Spymaster</h4>
      ${sm ? `<p>${portrait(w, sm, 28)} ${citLink(w, sm.id)} keeps watch over the court <span class="muted small">(skill ${Math.round(spySkill(sm) * 100)}%: a plot is found each season with about ${Math.round(spySkill(sm) * 38)}% chance, more for larger ones)</span> ${R({ k: 'spymaster', cit: null }, 'Dismiss', false, 'danger')}</p>` : '<p>Nobody watches the court for you. Without a spymaster, plots show only as lower support until they strike.</p>'}
      <div class="rrow"><select data-in="spym">${cands.map((c) => `<option value="${c.id}">${esc(name(c))} · ${PROF_LABEL[c.prof]}, ${Math.floor(w.ageOf(c))} · skill ${Math.round(spySkill(c) * 100)}%</option>`).join('')}</select>${R({ k: 'spymaster', cit: -1 }, sm ? 'Name instead' : 'Name spymaster', !cands.length, '', 'spym')}</div>
      <p class="muted small">Skill comes from wits, learning, leadership and renown. A spymaster reports only what is true, but not always everything: more conspirators come to light with time. A spymaster also makes your spies abroad harder to catch.</p>
      <h4>Plots uncovered</h4>
      ${intel || `<p class="muted">${sm ? 'Your spymaster has found nothing. That may mean there is nothing to find.' : 'None known.'}</p>`}
      <p class="muted small">Arrest banishes the leader and jails the others known for a year. Execution ends them, and their kin and their faction never forget. A pardon wins favour, and ends the plot only if it wins over its leader. Those not yet known stay free; a plot goes on while its leader does.</p>
      ${abroadHtml(w, f)}`;
  },
  towns(w, f) {
    const rep = realmReport(w, f)!;
    const order = f.decree?.orders ?? {};
    const types = Object.keys(BUILDINGS) as BuildingType[];
    const rows = rep.towns.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0)).map((s) => {
      const gov = w.cById.get(s.leader);
      const cands = s.id === f.capital ? [] : governorCandidates(w, s, 6);
      const opts = types.map((t) => { const why = buildBlocked(w, s, f, t, true); return `<option value="${t}" ${why ? 'disabled' : ''}>${BUILDINGS[t].icon} ${BUILDINGS[t].name}${why ? ` (${esc(why)})` : ''}</option>`; }).join('');
      return `<tr><td>${setLink(w, s.id)}<div class="muted small">${people(s._pop ?? 0)} · ${s.buildings.length} buildings${s.building ? ` · building ${BUILDINGS[s.building.type].name.toLowerCase()} ${Math.round((s.building.progress / s.building.need) * 100)}%` : ''}${order[s.id] ? ` · <b>ordered: ${BUILDINGS[order[s.id]].name.toLowerCase()}</b>` : ''}</div></td>
        <td>${gov ? `${citLink(w, gov.id)}<div class="muted small">renown ${Math.round(gov.renown)} · thinks ${Math.round(gov.rel.get(f.ruler) ?? 0)} of you</div>` : '<span class="muted">none</span>'}</td>
        <td class="nowrap">${s.id === f.capital ? '<span class="muted small">you govern the capital</span>' : cands.length ? `<select data-in="gov${s.id}">${cands.map((c) => `<option value="${c.id}">${esc(name(c))} · ${PROF_LABEL[c.prof]}, renown ${Math.round(c.renown)}</option>`).join('')}</select>${R({ k: 'appoint', set: s.id, cit: -1 }, 'Appoint', false, '', `gov${s.id}`)}` : '<span class="muted small">nobody to appoint</span>'}</td>
        <td class="nowrap"><select data-in="bld${s.id}">${opts}</select>${R({ k: 'build', set: s.id, type: null }, 'Order', false, '', `bld${s.id}`)}</td></tr>`;
    }).join('');
    return `<table class="tbl life"><tr><th>Town</th><th>Governor</th><th>Appoint</th><th>Order a building</th></tr>${rows}</table>
      <p class="muted small">A governor you appoint is grateful; the one dismissed resents it, and a town may grumble if he was better known. Each town accepts one new governor a year. A building order is begun as soon as the town finishes its current work; it still needs wood, stone and labour.</p>`;
  },
  foreign(w, f) {
    const views = foreignViews(w, f);
    const offers = f.decree?.offers ?? [];
    const cap = w.sById.get(f.capital);
    const gift = Math.max(10, Math.round((cap?.treasury ?? 0) * 0.15));
    const offerRows = offers.map((o) => { const x = w.fById.get(o.from); return x ? `<div class="roffer">${o.kind === 'peace' ? '🕊️' : '🤝'} The ${facLink(w, x.id)} ${o.kind === 'peace' ? 'sue for peace' : 'propose an alliance'} <span class="muted small">(${when(w, o.t)})</span> ${R({ k: 'answer', fac: x.id, kind: o.kind, yes: true }, 'Accept')}${R({ k: 'answer', fac: x.id, kind: o.kind, yes: false }, 'Refuse', false, 'danger')}</div>` : ''; }).join('');
    const rows = views.map((v) => {
      const o = v.o;
      const st = v.rel === 'war' ? '<b class="neg">war</b>' : v.rel === 'alliance' ? '<b class="pos">alliance</b>' : v.rel;
      const acts = v.rel === 'war'
        ? R({ k: 'peace', fac: o.id, tribute: false }, '🕊 Sue for peace') + R({ k: 'peace', fac: o.id, tribute: true }, `💰 Offer ${fmt(Math.round((cap?.treasury ?? 0) * 0.3))} for peace`, !cap || cap.treasury < 20)
        : (v.rel === 'alliance' ? R({ k: 'unally', fac: o.id }, 'Dissolve alliance', false, 'danger') : R({ k: 'alliance', fac: o.id }, '🤝 Ally', v.rel !== 'peace'))
          + R({ k: 'pact', fac: o.id }, '📜 Pact', v.pact) + R({ k: 'embargo', fac: o.id, on: !v.embargo }, v.embargo ? 'Lift embargo' : '🚫 Embargo')
          + R({ k: 'gift', fac: o.id, amt: gift }, `🎁 ${fmt(gift)}`, !cap || cap.treasury < gift)
          + R({ k: 'war', fac: o.id }, '⚔ War', v.rel === 'alliance', 'danger');
      return `<tr><td>${facLink(w, o.id)}${f.decree?.networks?.some((n) => n.fac === o.id) ? ' <span class="chip" title="Your agents are in this court: see 🗝 Court">🗝 agents</span>' : ''}<div class="muted small">${people(o._pop ?? 0)} · ${o._settlements?.length ?? 0} towns${v.near ? ' · borders ours' : ''}</div></td><td>${st}${v.pact ? ' · pact' : ''}${v.embargo ? ' · <span class="neg">embargo</span>' : ''}${v.rel === 'war' ? `<div class="small">score ${v.warScore >= 0 ? '+' : ''}${Math.round(v.warScore)}</div>` : ''}</td>
        <td class="right ${v.theirs > 30 ? 'pos' : v.theirs < -20 ? 'neg' : ''}">${Math.round(v.theirs)}</td><td class="right muted">${Math.round(v.ours)}</td><td class="right">${fmt(Math.round(v.trade))}</td>
        <td class="right">${acts}${R({ k: 'spy', fac: o.id }, '🕵 Spies')}</td></tr>`;
    }).join('');
    return `${offerRows ? `<h4>Envoys waiting</h4>${offerRows}` : ''}
      <table class="tbl life"><tr><th>Realm</th><th>Relation</th><th class="right">Of us</th><th class="right">Us</th><th class="right">Trade</th><th></th></tr>${rows || '<tr><td class="muted">No other realm is known.</td></tr>'}</table>
      <p class="muted small">Other courts answer by their opinion of you: an alliance needs at least 30, a trade pact at least 0. A winning enemy refuses peace unless paid. Breaking a truce angers every court. Spies may steal knowledge or sabotage a treasury, and may be caught. An embargo stops all trade both ways.</p>`;
  },
  law(w, f) {
    const rep = realmReport(w, f)!;
    const laws = allowedLaws(f);
    const faiths = realmFaiths(w, f);
    const heirs = heirCandidates(w, f);
    const state = w.religions.find((r) => r.id === f.religion);
    const blocs = (f.blocs ?? []).map((b) => `<tr><td>${b.k}</td><td class="right">${pct(b.power)}</td><td>${bar(b.mood, '', b.mood < 0.45 ? 'bad' : '')}</td><td class="small ${b.grievance ? 'neg' : 'muted'}">${esc(b.grievance ?? '')}</td></tr>`).join('');
    return `<p>The ${facLink(w, f.id)} is a <b>${FORM_TEXT[rep.form].toLowerCase()}</b>. Succession: <b>${LAW_TEXT[rep.law]}</b>.${rep.heir ? ` Named heir: ${citLink(w, rep.heir.id)}.` : ''} State faith: <b>${esc(state?.name ?? 'none')}</b>.</p>
      <h4>Who holds power <span class="muted small">(measured yearly)</span></h4>
      <table class="tbl life"><tr><th>Bloc</th><th class="right">Power</th><th>Content</th><th>Grievance</th></tr>${blocs || '<tr><td class="muted">Not yet measured.</td></tr>'}</table>
      <p class="small">Support for your rule: <b>${pct(rep.support)}</b>. Below about 60% conspiracies take root; a plot that grows stronger than the loyal soldiers strikes.</p>
      <h4>Law of succession</h4>
      <div class="rrow"><select data-in="law">${laws.map((l) => `<option value="${l}" ${l === rep.law ? 'selected' : ''}>${LAW_TEXT[l]}</option>`).join('')}</select>${R({ k: 'law', law: rep.law }, 'Proclaim', laws.length < 2, '', 'law')}</div>
      ${rep.form !== 'republic' ? `<h4>Heir</h4><div class="rrow"><select data-in="heir"><option value="">— by law —</option>${heirs.map((h) => `<option value="${h.c.id}" ${rep.heir?.id === h.c.id ? 'selected' : ''}>${esc(name(h.c))} · ${h.kin}, ${Math.floor(w.ageOf(h.c))}, renown ${Math.round(h.c.renown)}</option>`).join('')}</select>${R({ k: 'heir', cit: null }, 'Name', false, '', 'heir')}</div>` : ''}
      <h4>State faith</h4>
      <div class="rrow"><select data-in="faith">${faiths.map((x) => `<option value="${x.id}" ${x.id === f.religion ? 'selected' : ''}>${esc(x.name)} · ${x.n} adults</option>`).join('')}</select>${R({ k: 'faith', rel: f.religion }, 'Proclaim', !faiths.length, '', 'faith')}</div>
      <p class="muted small">Changing the law or the faith sets aside custom: the nobility and clergy resent it for three years, those of other faiths take it badly, and towns of another faith grow less loyal. A powerful rival may contest a named heir.</p>
      <div class="actions">${R({ k: 'abdicate' }, '👑 Give up the throne', false, 'danger')}</div>`;
  },
  chronicle(w, f, P) {
    const deeds = P.deeds.slice().reverse().slice(0, 60).map((d) => `<li><span class="muted small">${when(w, d.t)}</span> ${esc(d.txt)}</li>`).join('');
    const hist = f.hist.slice().reverse().slice(0, 30).map((h) => `<li><span class="muted small">${when(w, h.t)}</span> ${esc(h.txt)}</li>`).join('');
    return `<div class="cols2"><div><h4>Your decrees</h4><ul class="loglist">${deeds || '<li class="muted">Nothing decreed yet.</li>'}</ul></div><div><h4>The ${esc(f.name)}</h4><ul class="loglist">${hist}</ul></div></div>`;
  },
};

/** Choose a realm to rule: every living realm with a ruler. */
export function chooseRealmDialog(w: World, onPick: (f: Faction) => void, onCancel: () => void) {
  const realms = w.factions.filter((f) => !f.dead && w.cById.has(f.ruler)).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0));
  const card = (f: Faction) => {
    const r = w.cById.get(f.ruler)!;
    const rep = realmReport(w, f)!;
    return `<button class="lifepick" data-realm-pick="${f.id}">${emblem(w, f, 36)}${portrait(w, r, 44)}<span><b>${esc(f.name)}</b><br><span class="small">${esc(f.rulerTitle)} ${esc(name(r))}, ${Math.floor(w.ageOf(r))}</span><br><span class="muted small">${FORM_TEXT[rep.form]} · ${rep.towns.length} towns · ${people(rep.pop)}${rep.wars.length ? ' · at war' : ''} · support ${pct(rep.support)}</span></span></button>`;
  };
  const m = openModal('Take a Throne', `<p>Choose a realm to govern. You live its ruler's life and issue the decrees: taxes, spending, posts, buildings, governors, laws, faith, war and peace. The towns, the court and the people respond by the world's own rules, and the realm's politics decide how long you keep the throne.</p>
    <div class="lifepicks">${realms.map(card).join('') || '<p class="muted">No realm has a ruler right now.</p>'}</div>`, 'life pausing');
  m.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-realm-pick]') as HTMLElement | null;
    if (!b) return;
    const f = w.fById.get(+b.dataset.realmPick!);
    if (f) { closeModal(); onPick(f); }
  });
  m.querySelector('[data-close]')?.addEventListener('click', onCancel);
}

/** The throne is lost: say how (from the record) and offer what comes next. */
export function fallDialog(w: World, P: PlayerLife, on: { liveOn: () => void; rule: (f: Faction) => void; heir: (c: Citizen, f: Faction) => void; choose: () => void; mode: (m: 'observer' | 'god') => void }) {
  const fell = P.fell!;
  const f = w.fById.get(fell.realm);
  const me = P.cit >= 0 ? w.cById.get(P.cit) : undefined;
  const successor = f && !f.dead ? w.cById.get(f.ruler) : undefined;
  // a successor of the player's own blood may carry the reign on
  const dead = P.ended && P.ended.t >= fell.t - 2 ? P.ended : undefined;
  const kin = successor && dead?.heirs.includes(successor.id);
  const m = openModal(`👑 The reign has ended`, `
    <p><b>${esc(fell.how[0].toUpperCase() + fell.how.slice(1))}</b></p>
    <p class="muted">${when(w, fell.t)} · ${P.deeds.filter((d) => d.t >= (P.lives.at(-1)?.from ?? 0)).length} decrees and choices in this life.</p>
    ${successor && f ? `<p>The ${facLink(w, f.id)} is now ruled by ${citLink(w, successor.id)}${kin ? ', of your own blood' : ''}.</p>` : f?.dead ? `<p>The ${esc(f.name)} is no more.</p>` : f ? `<p>The ${facLink(w, f.id)} will choose a successor by its law: ${LAW_TEXT[lawOf(f)]}${f.decree?.heir !== undefined && w.cById.get(f.decree.heir) ? `, unless your named heir ${citLink(w, f.decree.heir)} takes the throne` : ''}.</p>` : ''}
    <div class="actions">
      ${successor && f && kin ? `<button data-f="heir">👑 Reign on as ${esc(name(successor))}</button>` : ''}
      ${me ? `<button data-f="live">🧑 Live on as ${esc(name(me))}</button>` : ''}
      <button data-f="rule">👑 Take another throne</button>
      <button data-f="choose">🧑 Live another life</button>
      <button data-f="observer">👁 Watch as an observer</button>
    </div>`, 'life pausing narrow');
  m.addEventListener('click', (ev) => {
    const d = (ev.target as HTMLElement).closest('[data-f]') as HTMLElement | null;
    if (!d) return;
    closeModal();
    const k = d.dataset.f;
    if (k === 'heir' && successor && f) on.heir(successor, f);
    else if (k === 'live') on.liveOn();
    else if (k === 'rule') chooseRealmDialog(w, on.rule, () => on.mode('observer'));
    else if (k === 'choose') on.choose();
    else on.mode('observer');
  });
}
