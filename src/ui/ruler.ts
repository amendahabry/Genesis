// ─── Ruler Mode interface: the throne card and the council chamber ──────────
import type { World } from '../sim/world';
import { PROF_LABEL } from '../sim/world';
import { DAYS_PER_YEAR, SEASONS, type BuildingType, type Citizen, type Faction, type PlayerLife } from '../sim/types';
import {
  rule, throneOf, realmReport, governorCandidates, heirCandidates, allowedLaws, realmFaiths, foreignViews, LEVELS, type RulerAct,
} from '../sim/ruler';
import type { Result } from '../sim/mortal';
import { BUDGET_LINES, BUDGET_TEXT, governorBudget } from '../sim/budget';
import { BUILDINGS, buildBlocked } from '../sim/economy';
import { LAW_TEXT, FORM_TEXT, lawOf } from '../sim/statecraft';
import { esc, citLink, setLink, facLink, portrait, bar } from './dom';
import { openModal, closeModal } from './modals';
import { fmt } from '../core/util';

export type RealmTab = 'treasury' | 'posts' | 'towns' | 'foreign' | 'law' | 'chronicle';
export const REALM_TABS: { id: RealmTab; icon: string; label: string; key: string }[] = [
  { id: 'treasury', icon: '💰', label: 'Treasury', key: 'J' },
  { id: 'posts', icon: '⚔️', label: 'Army & posts', key: 'B' },
  { id: 'towns', icon: '🏘️', label: 'Towns', key: 'U' },
  { id: 'foreign', icon: '🌐', label: 'Foreign', key: 'N' },
  { id: 'law', icon: '⚖️', label: 'Law & faith', key: '' },
  { id: 'chronicle', icon: '📜', label: 'Reign', key: 'L' },
];
export const REALM_KEYS: Record<string, RealmTab> = { j: 'treasury', b: 'posts', u: 'towns', n: 'foreign', l: 'chronicle' };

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
      <div class="lh-id"><b>${citLink(w, c.id)}</b><span>${esc(f.rulerTitle)} of ${facLink(w, f.id)}, ${Math.floor(w.ageOf(c))}</span><span class="muted small">${rep.towns.length} town${rep.towns.length === 1 ? '' : 's'} · ${fmt(rep.pop)} people · ${rep.capital ? `${esc(rep.capital.name)} treasury ${fmt(Math.round(rep.capTreasury))}` : 'no capital'}</span></div>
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
  const m = openModal(`${portrait(w, rep.ruler, 28)} ${esc(f.rulerTitle)} ${esc(name(rep.ruler))} <span class="muted small">· ${esc(f.name)} · ${FORM_TEXT[rep.form]} · ${fmt(rep.pop)} people</span>`,
    `${tabs}${msg}<div class="lbody">${TAB[tab](w, f, P)}</div><p class="muted small lfoot">Time stands still while the council sits. Towns carry out decrees as they next govern (every season), as far as they are loyal; the realm's own politics decide how long you keep the throne.</p>`, 'life realm pausing');
  m.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('[data-rtab]') as HTMLElement | null;
    if (t) { realmDialog(w, t.dataset.rtab as RealmTab, onAct, onClose); return; }
    const b = (e.target as HTMLElement).closest('[data-ra]') as HTMLElement | null;
    if (!b || b.hasAttribute('disabled')) return;
    const a = JSON.parse(b.dataset.ra!) as RulerAct & Record<string, unknown>;
    // values from the form controls named by data-from
    const from = b.dataset.from;
    if (from === 'budget') {
      const bud: Record<string, number> = {};
      m.querySelectorAll<HTMLInputElement>('[data-bud]').forEach((i) => { bud[i.dataset.bud!] = +i.value; });
      (a as { b: unknown }).b = bud;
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
      else (a as { v: number }).v = +v / 100;
    }
    if (a.k === 'abdicate' && !confirm('Give up the throne? The realm will choose a successor by its law, and you will live on as an ordinary person.')) return;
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
      <p class="muted small">100% is the realm's custom. Posts are only filled while a town's treasury can pay the wage, and every soldier, scholar or priest is a worker taken from the fields. Soldiers defend towns and march to war; scholars speed discovery and teach; priests tend the faith. Armies march by themselves once war is declared.</p>`;
  },
  towns(w, f) {
    const rep = realmReport(w, f)!;
    const order = f.decree?.orders ?? {};
    const types = Object.keys(BUILDINGS) as BuildingType[];
    const rows = rep.towns.slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0)).map((s) => {
      const gov = w.cById.get(s.leader);
      const cands = s.id === f.capital ? [] : governorCandidates(w, s, 6);
      const opts = types.map((t) => { const why = buildBlocked(w, s, f, t, true); return `<option value="${t}" ${why ? 'disabled' : ''}>${BUILDINGS[t].icon} ${BUILDINGS[t].name}${why ? ` (${esc(why)})` : ''}</option>`; }).join('');
      return `<tr><td>${setLink(w, s.id)}<div class="muted small">${s._pop ?? 0} people · ${s.buildings.length} buildings${s.building ? ` · building ${BUILDINGS[s.building.type].name.toLowerCase()} ${Math.round((s.building.progress / s.building.need) * 100)}%` : ''}${order[s.id] ? ` · <b>ordered: ${BUILDINGS[order[s.id]].name.toLowerCase()}</b>` : ''}</div></td>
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
      return `<tr><td>${facLink(w, o.id)}<div class="muted small">${o._pop ?? 0} people · ${o._settlements?.length ?? 0} towns${v.near ? ' · borders ours' : ''}</div></td><td>${st}${v.pact ? ' · pact' : ''}${v.embargo ? ' · <span class="neg">embargo</span>' : ''}${v.rel === 'war' ? `<div class="small">score ${v.warScore >= 0 ? '+' : ''}${Math.round(v.warScore)}</div>` : ''}</td>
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
    return `<button class="lifepick" data-realm-pick="${f.id}">${portrait(w, r, 44)}<span><b>${esc(f.name)}</b><br><span class="small">${esc(f.rulerTitle)} ${esc(name(r))}, ${Math.floor(w.ageOf(r))}</span><br><span class="muted small">${FORM_TEXT[rep.form]} · ${rep.towns.length} towns · ${fmt(rep.pop)} people${rep.wars.length ? ' · at war' : ''} · support ${pct(rep.support)}</span></span></button>`;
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
