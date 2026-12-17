import type { World } from '../sim/world';
import { BUDGET_LINES, BUDGET_TEXT, reserveOf } from '../sim/budget';
import { encodeWorldCode } from '../sim/worldcode';
import { PROF_LABEL } from '../sim/world';
import { type Citizen, type Settlement, type Faction, type ArchivedCitizen, GOODS, BIOME_NAMES, DAYS_PER_YEAR, type Profession } from '../sim/types';
import { BUILDINGS, housingOf } from '../sim/economy';
import { professionCounts } from '../sim/citizens';
import { ERAS, eraOf, TECH_BY_ID } from '../sim/tech';
import { landHunger } from '../sim/politics';
import { factionColor, PROF_COLOR } from '../render/renderer';
import { emblem } from '../render/heraldry';
import { bar, citLink, setLink, facLink, relName, esc, portrait, stat, ago } from './dom';
import { sparkline, SERIES } from './charts';
import { fmt } from '../core/util';
import { storageCap, LEDGER_LABEL, type LedgerKey } from '../sim/finance';
import { temperament, archetype, careerTitle, socialClass, CLASSES, ESTATES, AMBITION_TEXT, type AmbitionKind } from '../sim/persona';
import { biography, countDescendants } from '../sim/biography';
import { inJail } from '../sim/crime';
import { lawOf, LAW_TEXT, FORM_TEXT, dynastyOf, regimeSupport } from '../sim/statecraft';
import { govForm } from '../sim/politics';

const GOAL_TEXT: Record<string, string> = {
  survive: 'Survive the hunger', wealth: 'Grow rich', family: 'Find love and start a family', mastery: 'Master their craft',
  power: 'Gain power and renown', found: 'Found a settlement of their own', revenge: 'Take revenge', faith: 'Serve the faith',
  explore: 'See distant lands', content: 'Live a quiet, contented life',
};
const GOOD_ICON: Record<string, string> = { food: '🌾', wood: '🪵', stone: '🪨', ore: '⛓️', tools: '🔨', luxury: '💎' };

function section(title: string, body: string, extra = ''): string {
  return `<section class="sec"><h3>${title}${extra}</h3>${body}</section>`;
}

// ─── world overview ─────────────────────────────────────────────────────────
export function worldPanel(w: World): string {
  const live = w.factions.filter((f) => !f.dead).sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0));
  const st = w.stats;
  const series = (k: 'pop' | 'happy' | 'wealth' | 'settlements') => st.slice(-80).map((p) => p[k]);
  const era = Math.max(0, ...live.map((f) => eraOf(f.techs)));
  const wars: string[] = [];
  for (const f of live) for (const k in f.relations) {
    const r = f.relations[k];
    if (r.state === 'war' && f.id < +k && w.fById.get(+k) && !w.fById.get(+k)!.dead) wars.push(`<li>${facLink(w, f.id)} <span class="vs">⚔</span> ${facLink(w, +k)} <span class="muted">· ${Math.floor((w.tick - r.since) / DAYS_PER_YEAR)}y · ${r.casualties + (w.fById.get(+k)!.relations[f.id]?.casualties ?? 0)} dead</span></li>`);
  }
  const notable = w.citizens.slice().sort((a, b) => b.renown - a.renown).slice(0, 8);
  const rels = w.religions.filter((r) => (r.followers ?? 0) > 0).sort((a, b) => (b.followers ?? 0) - (a.followers ?? 0));
  const plagues = w.plagues.filter((p) => !p.ended);
  const temp = w.climate.temp;
  return `
  <div class="ph"><div><h2>${esc(w.settings.name)}</h2><div class="muted">${ERAS[era]} · ${w.dateStr()}</div></div></div>
  <div class="stats4">
    ${stat('People', fmt(w.citizens.length), sparkline(series('pop'), SERIES[0]))}
    ${stat('Settlements', String(w.settlements.length), sparkline(series('settlements'), SERIES[2]))}
    ${stat('Mood', `${Math.round((st[st.length - 1]?.happy ?? 0) * 100)}%`, sparkline(series('happy'), SERIES[3]))}
    ${stat('Wealth', fmt(st[st.length - 1]?.wealth ?? 0), sparkline(series('wealth'), SERIES[6]))}
  </div>
  <div class="kv"><span>Climate</span><b>${temp > 0.08 ? 'Warming' : temp < -0.08 ? 'Cooling' : 'Stable'} (${temp >= 0 ? '+' : ''}${(temp * 10).toFixed(1)}°)</b>
  <span>Births / deaths</span><b>${fmt(w.totals.births)} / ${fmt(w.totals.deaths)}</b>
  <span>Battles fought</span><b>${w.totals.battles}</b><span>Wars declared</span><b>${w.totals.wars}</b></div>
  ${section('Peoples', `<table class="tbl"><tr><th>Faction</th><th>Pop</th><th>Towns</th><th>Era</th></tr>${live.map((f) => `<tr><td>${facLink(w, f.id)}</td><td>${f._pop}</td><td>${f._settlements?.length ?? 0}</td><td class="muted">${ERAS[eraOf(f.techs)].replace(' Age', '')}</td></tr>`).join('')}</table>`)}
  ${wars.length ? section('Wars', `<ul class="list">${wars.join('')}</ul>`) : ''}
  ${plagues.length ? section('Epidemics', `<ul class="list">${plagues.map((p) => `<li>☠️ ${esc(p.name)} <span class="muted">· ${p.deaths} dead</span></li>`).join('')}</ul>`) : ''}
  ${rels.length ? section('Faiths', `<ul class="list">${rels.map((r) => `<li>${relName(w, r.id)} <span class="muted">· ${r.followers} followers · founded by ${citLink(w, r.founder)}</span></li>`).join('')}</ul>`) : ''}
  ${section('Notable people', `<ul class="list people">${notable.map((c) => `<li>${citLink(w, c.id)} <span class="muted">${esc(c.title ?? PROF_LABEL[c.prof])} · ${Math.floor(w.ageOf(c))}y</span></li>`).join('')}</ul>`)}
  ${section('World code', `<code class="codebox" title="Share this code: anyone can recreate this world exactly">${esc(encodeWorldCode(w.settings))}</code><div class="actions"><button data-wact="copycode">📋 Copy code</button><button data-wact="moments">🕰️ Moments</button></div><p class="muted small">The same code and the same divine acts give the same history.</p>`)}
  <p class="hint">Click a settlement, a citizen or a faction to inspect it. Zoom in to see citizens at work.</p>`;
}

// ─── settlement ─────────────────────────────────────────────────────────────
export function settlementPanel(w: World, s: Settlement): string {
  const f = w.fById.get(s.faction)!;
  const pop = s._pop ?? 0;
  const housing = housingOf(w, s);
  const counts = professionCounts(s);
  const leader = w.cById.get(s.leader);
  const profs = (Object.entries(counts) as [Profession, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const profBar = `<div class="stack">${profs.map(([p, n]) => `<i style="flex:${n};background:${PROF_COLOR[p]}" title="${PROF_LABEL[p]}: ${n}"></i>`).join('')}</div>
    <div class="legend small">${profs.map(([p, n]) => `<span><i style="background:${PROF_COLOR[p]}"></i>${PROF_LABEL[p]} ${n}</span>`).join('')}</div>`;
  const goods = `<table class="tbl goods"><tr><th></th><th>Stock</th><th>Price</th><th>Made/season</th></tr>${GOODS.map((g) => `<tr><td>${GOOD_ICON[g]} ${g}</td><td>${fmt(s.stock[g])}</td><td>${s.price[g].toFixed(2)}</td><td>${fmt(s.lastProduction[g])}</td></tr>`).join('')}</table>`;
  const bcount = new Map<string, number>();
  for (const b of s.buildings) bcount.set(b.type, (bcount.get(b.type) ?? 0) + 1);
  const builds = Array.from(bcount.entries()).map(([t, n]) => `<span class="chip" title="${BUILDINGS[t as keyof typeof BUILDINGS].desc}">${BUILDINGS[t as keyof typeof BUILDINGS].icon} ${BUILDINGS[t as keyof typeof BUILDINGS].name}${n > 1 ? ' ×' + n : ''}</span>`).join('') || '<span class="muted">Tents and huts</span>';
  const con = s.building ? `<div class="con">Building ${BUILDINGS[s.building.type].icon} ${BUILDINGS[s.building.type].name.toLowerCase()} · ${s.building.wood > 0.01 || s.building.stone > 0.01 ? `<span class="warn">waiting for ${s.building.wood > 0.01 ? Math.ceil(s.building.wood) + ' wood ' : ''}${s.building.stone > 0.01 ? Math.ceil(s.building.stone) + ' stone' : ''}</span>` : `${Math.round((s.building.progress / s.building.need) * 100)}%`}</div>` : '';
  const trade = Object.entries(s.tradeWith).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, v]) => `<li>${setLink(w, +id)} <span class="muted">· ${fmt(v)} coins</span></li>`).join('');
  const res = (s._res ?? []).slice().sort((a, b) => b.renown - a.renown).slice(0, 14);
  const evs = w.events.filter((e) => e.set === s.id).slice(-12).reverse();
  const T = w.T;
  return `
  <div class="ph"><div class="ph-arms" title="${f.capital === s.id ? 'Capital' : 'Town'} of the ${esc(f.name)}">${emblem(w, f, 46)}${f.capital === s.id ? '<span class="cap">capital</span>' : ''}</div><div><h2>${esc(s.name)}</h2>
  <div class="muted">${f.capital === s.id ? 'Capital of ' : ''}${facLink(w, f.id)}</div>
  <div class="muted">${BIOME_NAMES[T.biome[s.tile]]}${T.river[s.tile] ? ' · river' : ''} · founded ${w.dateStr(s.founded)}${s.founder >= 0 ? ' by ' + citLink(w, s.founder) : ''}</div></div></div>
  <div class="actions"><button data-sact="town" class="live-btn" title="See the town's homes, buildings, fields and people (V)">🏘 Walk the streets</button></div>
  <div class="stats4">
    ${stat('Population', String(pop), `housing ${housing}`)}
    ${stat('Treasury', fmt(s.treasury), `tax ${Math.round(s.taxRate * 100)}%`)}
    ${stat('Leader', leader ? citLink(w, leader.id, leader.name) : '<span class="muted">none</span>')}
    ${stat('Faith', s.religion >= 0 ? relName(w, s.religion) : '<span class="muted">none</span>')}
  </div>
  ${bar(s.happiness, 'Happiness', 'good')}
  ${bar(s.loyalty, 'Loyalty', 'blue')}
  ${bar(s.unrest, 'Unrest', 'bad')}
  ${bar(s.famine, 'Famine', 'bad')}
  ${s.separatism > 0.05 && f.capital !== s.id ? bar(s.separatism, 'Separatism', 'bad') : ''}
  ${s.plagues.length ? `<div class="alert">☠️ ${s.plagues.map((id) => esc(w.plagues.find((p) => p.id === id)?.name ?? 'plague')).join(', ')}</div>` : ''}
  ${section('Livelihoods', profBar)}
  ${section('Market', goods + storageBar(w, s))}
  ${section('Treasury last season', ledgerTable(s.lastLedger ?? {}))}
  ${section('Budget', budgetTable(w, s))}
  ${section('Buildings', `<div class="chips">${builds}</div>${con}`)}
  ${trade ? section('Trade partners', `<ul class="list">${trade}</ul>`) : ''}
  ${section('Prominent residents', `<ul class="list people">${res.map((c) => `<li>${citLink(w, c.id)} <span class="muted">${esc(c.title ?? PROF_LABEL[c.prof])} · ${Math.floor(w.ageOf(c))}y</span></li>`).join('')}</ul>`)}
  ${section('Recent events', `<ul class="list evs">${evs.map((e) => `<li><span class="muted">${w.dateStr(e.t)}</span> ${esc(e.txt)}</li>`).join('') || '<li class="muted">Quiet times.</li>'}</ul>`)}
  ${section('Chronicle', `<ul class="list hist">${s.hist.slice().reverse().map((h) => `<li><span class="muted">Y${Math.floor(h.t / DAYS_PER_YEAR) + 1}</span> ${esc(h.txt)}</li>`).join('')}</ul>`)}`;
}

function budgetTable(w: World, s: Settlement): string {
  const f = w.fById.get(s.faction);
  const rows = BUDGET_LINES.map((k) => {
    const t = BUDGET_TEXT[k];
    const share = s.budget?.[k] ?? 0;
    const spent = s.lastSpent?.[k] ?? 0;
    return `<tr title="${esc(t.what)}"><td>${t.icon} ${t.name}</td><td class="right"><span class="bt inline"><i style="width:${Math.round(share * 100)}%"></i></span> ${Math.round(share * 100)}%</td><td class="right muted">${spent >= 1 ? fmt(Math.round(spent)) : '–'}</td></tr>`;
  }).join('');
  const reserve = Math.round(reserveOf(w, s));
  return `<table class="tbl ledger"><tr><th>Line</th><th class="right">Share</th><th class="right">Spent</th></tr>${rows}</table>
    <p class="muted small">Only the surplus above a reserve of ${fmt(reserve)} coins is spent. ${f?.decree?.budget ? 'Shares follow the decree of the throne, as far as this town is loyal.' : 'Shares are the governor\'s choice, from temperament, culture and conditions.'}</p>`;
}

function storageBar(w: World, s: Settlement): string {
  const cap = storageCap(w, s);
  const pop = Math.max(1, s._pop ?? 1);
  return bar(Math.min(1, s.stock.food / cap), 'Granaries', s.stock.food > cap ? 'bad' : 'gold', `${fmt(s.stock.food)} / ${fmt(cap)} · ${(s.stock.food / pop).toFixed(0)} days`);
}

function ledgerTable(L: Record<string, number>): string {
  const rows = Object.entries(L).filter(([, v]) => Math.abs(v) >= 0.5).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return '<p class="muted small">No books kept yet.</p>';
  const net = rows.reduce((a, [, v]) => a + v, 0);
  return `<table class="tbl ledger">${rows.map(([k, v]) => `<tr><td>${esc(LEDGER_LABEL[k as LedgerKey] ?? k)}</td><td class="${v >= 0 ? 'pos' : 'neg'}">${v >= 0 ? '+' : '−'}${fmt(Math.abs(v))}</td></tr>`).join('')}
    <tr class="net"><td>Balance</td><td class="${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))}</td></tr></table>`;
}

// ─── citizen ────────────────────────────────────────────────────────────────
const TRAIT_LABEL: [keyof Citizen['traits'], string][] = [['str', 'Strength'], ['int', 'Intellect'], ['cha', 'Charisma'], ['amb', 'Ambition'], ['soc', 'Sociability'], ['agg', 'Aggression'], ['kind', 'Kindness'], ['pie', 'Piety'], ['cur', 'Curiosity']];
const SKILL_LABEL: [keyof Citizen['skills'], string][] = [['farm', 'Labour'], ['craft', 'Craft'], ['war', 'Warfare'], ['lore', 'Lore'], ['trade', 'Trade'], ['lead', 'Leadership']];

const EDU = ['unschooled', 'lettered', 'schooled', 'learned'];
function bioSection(w: World, id: number) {
  return section('Biography', `<div class="bio">${biography(w, id).map((p) => `<p>${esc(p)}</p>`).join('')}</div>`);
}
function dreamLine(a?: { k: string; done?: number; failed?: number }) {
  if (!a) return '';
  const txt = AMBITION_TEXT[a.k as AmbitionKind] ?? a.k;
  return a.done ? `<span class="pos">✓ fulfilled the dream ${txt}</span>` : a.failed ? `<span class="muted">gave up ${txt}</span>` : `dreams ${txt}`;
}

export function citizenPanel(w: World, c: Citizen): string {
  const age = w.ageOf(c);
  const s = w.sById.get(c.home);
  const fam: string[] = [];
  if (c.parents.length) fam.push(`<div><span class="muted">Parents</span> ${c.parents.map((id) => citLink(w, id)).join(', ')}</div>`);
  if (c.spouse >= 0) fam.push(`<div><span class="muted">Spouse</span> ${citLink(w, c.spouse)}</div>`);
  if (c.children.length) fam.push(`<div><span class="muted">Children</span> ${c.children.map((id) => citLink(w, id, w.cById.get(id)?.name ?? w.archive.get(id)?.name)).join(', ')}</div>`);
  const rels = Array.from(c.rel.entries()).filter(([id]) => w.cById.has(id) || w.archive.has(id))
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 8);
  const relHtml = rels.map(([id, v]) => {
    const kind = id === c.spouse ? 'spouse' : c.parents.includes(id) ? 'parent' : c.children.includes(id) ? 'child' : v > 60 ? 'close friend' : v > 25 ? 'friend' : v < -55 ? 'enemy' : v < -20 ? 'rival' : 'acquaintance';
    return `<li>${citLink(w, id)} <span class="muted">${kind}</span><span class="op ${v >= 0 ? 'pos' : 'neg'}">${v > 0 ? '+' : ''}${Math.round(v)}</span></li>`;
  }).join('');
  const mem = c.mem.slice().sort((a, b) => b.t - a.t).map((m) => `<li class="${m.v >= 0 ? 'pos' : 'neg'}"><span class="mw" style="opacity:${Math.min(1, 0.35 + m.w * 0.6)}">${m.v >= 0 ? '◆' : '◇'}</span> ${esc(m.txt)} <span class="muted">· ${ago(w, m.t)}</span></li>`).join('');
  const goalTarget = c.goal.k === 'revenge' && c.goal.target !== undefined ? ` against ${citLink(w, c.goal.target)}` : '';
  const doing = inJail(w, c) ? `In prison for another ${c.jailUntil - w.tick} days` : c.army !== undefined ? 'Marching with an army' : c.migration !== undefined ? 'Travelling with settlers to new land' : c.trip ? `Trading ${c.trip.good} ${c.trip.phase === 'out' ? 'to' : 'back from'} ${setLink(w, c.trip.to)}` : c.disease ? 'Lying sick' : c.hunger > 0.5 ? 'Starving' : '';
  return `
  <div class="ph">${portrait(w, c, 72)}<div><h2>${esc(c.name)} ${esc(c.surname)}</h2>
    ${c.title ? `<div class="title">${esc(c.title)}</div>` : ''}
    <div class="muted">${c.sex ? 'Man' : 'Woman'}, ${Math.floor(age)} · ${esc(careerTitle(c) ?? PROF_LABEL[c.prof])} · ${CLASSES[socialClass(w, c)]}</div>
    <div class="muted">${s ? setLink(w, s.id) : 'on the road'} · ${facLink(w, c.faction)}</div></div></div>
  <div class="actions"><button data-act="follow">👁 Follow</button><button data-act="mark" class="${w.ext.bookmarks.includes(c.id) ? 'on' : ''}">${w.ext.bookmarks.includes(c.id) ? '★ Bookmarked' : '☆ Bookmark'}</button><button data-act="tree">🌳 Family</button>${w.ext.player?.cit === c.id ? '<button data-act="release" class="mortal-only">🕊 Let go of this life</button>' : '<button data-act="live" class="live-btn">🧑 Live this life</button>'}<span class="god-only"><button data-act="bless">✨ Bless</button><button data-act="curse">🌑 Curse</button><button data-act="smite" class="danger">⚡ Smite</button></span></div>
  ${doing ? `<div class="doing">${doing}</div>` : ''}
  <div class="goal">🎯 ${GOAL_TEXT[c.goal.k]}${goalTarget}${c.ambition ? `<div class="small muted">Lifelong: ${dreamLine(c.ambition)}</div>` : ''}</div>
  <div class="kv"><span>Character</span><b>${archetype(c)}: ${temperament(c)}</b>
  ${c.fear ? `<span>Fears · loves</span><b>${esc(c.fear)} · ${esc(c.likes)}</b>` : ''}
  ${c.dynasty !== undefined ? `<span>House</span><b><a class="lnk" data-dyn="${c.dynasty}">House of ${esc(dynastyOf(w, c.dynasty)?.name ?? '?')}</a></b>` : ''}
  <span>Education</span><b>${EDU[c.edu] ?? 'unschooled'}${c.mentor !== undefined ? ` · taught by ${citLink(w, c.mentor)}` : ''}</b>
  <span>Wealth</span><b>${fmt(c.wealth)} coins · ${ESTATES[c.estate]}</b><span>Renown</span><b>${Math.round(c.renown)}</b>
  ${c.crimes || c.notoriety > 5 ? `<span>Record</span><b class="${c.notoriety > 30 ? 'warn' : ''}">${c.crimes} crime${c.crimes === 1 ? '' : 's'} · notoriety ${Math.round(c.notoriety)}</b>` : ''}
  <span>Faith</span><b>${relName(w, c.religion)}${c.religion >= 0 ? ` (${Math.round(c.faith * 100)}%)` : ''}</b></div>
  ${bar(c.health, 'Health', 'good')}${bar(1 - c.hunger, 'Fed', 'gold')}${bar(c.happy, 'Happiness', 'blue')}
  ${section('Traits', TRAIT_LABEL.map(([k, l]) => bar(c.traits[k], l, 'trait')).join(''))}
  ${section('Skills', SKILL_LABEL.map(([k, l]) => bar(c.skills[k] / 100, l, 'skill', String(Math.round(c.skills[k])))).join(''))}
  ${fam.length ? section('Family', `<div class="fam">${fam.join('')}</div>`) : ''}
  ${rels.length ? section('Relationships', `<ul class="list rels">${relHtml}</ul>`) : ''}
  ${mem ? section('Memories', `<ul class="list mem">${mem}</ul>`) : ''}
  ${bioSection(w, c.id)}
  ${section('Life', `<ul class="list hist">${c.hist.slice().reverse().map((h) => `<li><span class="muted">Y${Math.floor(h.t / DAYS_PER_YEAR) + 1}</span> ${esc(h.txt)}</li>`).join('')}</ul>`)}`;
}

export function deadPanel(w: World, a: ArchivedCitizen): string {
  return `
  <div class="ph">${portrait(w, a, 72)}<div><h2>${esc(a.name)} ${esc(a.surname)} †</h2>
  ${a.title ? `<div class="title">${esc(a.title)}</div>` : ''}
  <div class="muted">${w.dateStr(a.born)} – ${w.dateStr(a.died)} (${Math.floor((a.died - a.born) / DAYS_PER_YEAR)} years)</div>
  <div class="muted">Died of ${esc(a.cause)} · ${facLink(w, a.faction)}</div></div></div>
  <div class="actions"><button data-act="mark" class="${w.ext.bookmarks.includes(a.id) ? 'on' : ''}">${w.ext.bookmarks.includes(a.id) ? '★ Bookmarked' : '☆ Bookmark'}</button><button data-act="tree">🌳 Family</button></div>
  ${a.ambition ? `<div class="goal small">${dreamLine(a.ambition)}</div>` : ''}
  <div class="kv"><span>Renown</span><b>${Math.round(a.renown)}</b><span>Living descendants</span><b>${countDescendants(w, a.id)}</b></div>
  ${a.parents?.length ? `<div class="fam"><div><span class="muted">Parents</span> ${a.parents.map((id) => citLink(w, id)).join(', ')}</div>` : '<div class="fam">'}
  ${a.spouse !== undefined && a.spouse >= 0 ? `<div><span class="muted">Spouse</span> ${citLink(w, a.spouse)}</div>` : ''}
  ${a.children?.length ? `<div><span class="muted">Children</span> ${a.children.map((id) => citLink(w, id)).join(', ')}</div>` : ''}</div>
  ${bioSection(w, a.id)}
  ${section('Life', `<ul class="list hist">${(a.hist ?? []).slice().reverse().map((h) => `<li><span class="muted">Y${Math.floor(h.t / DAYS_PER_YEAR) + 1}</span> ${esc(h.txt)}</li>`).join('')}</ul>`)}`;
}

// ─── faction ────────────────────────────────────────────────────────────────
const BLOC_LABEL: Record<string, string> = { nobility: '👑 Nobility', clergy: '🕯️ Clergy', military: '🛡️ Military', merchants: '⚖️ Merchants & artisans', commoners: '🌾 Commoners' };
function governmentSection(w: World, f: Faction): string {
  const form = govForm(f);
  const ruler = w.cById.get(f.ruler);
  const house = ruler && form !== 'republic' ? dynastyOf(w, ruler.dynasty) : undefined;
  const reign = house?.reigns.slice().reverse().find((r) => r.ruler === f.ruler && r.faction === f.id && r.to === undefined);
  const kv = `<div class="kv"><span>Government</span><b>${FORM_TEXT[form]}</b><span>Succession</span><b>${LAW_TEXT[lawOf(f)]}</b>
    ${house ? `<span>Ruling house</span><b><a class="lnk" data-dyn="${house.id}">House of ${esc(house.name)}</a> <span class="muted">· ${house.reigns.length} reign${house.reigns.length === 1 ? '' : 's'}</span></b>` : ''}
    ${reign ? `<span>Came to power</span><b>${esc(reign.how)}, ${w.dateStr(reign.from)}</b>` : ''}
    ${form === 'republic' && f.nextElection !== undefined ? `<span>Next election</span><b>${w.dateStr(f.nextElection)}</b>` : ''}
    ${f.blocs?.length ? `<span>Support for the regime</span><b>${Math.round(regimeSupport(f) * 100)}%</b>` : ''}</div>`;
  const blocs = (f.blocs ?? []).map((b) => `<div class="bloc"><span class="bk">${BLOC_LABEL[b.k] ?? b.k}</span><span class="bt"><i style="width:${Math.round(b.power * 100)}%"></i></span><span class="bm ${b.mood < 0.45 ? 'neg' : b.mood > 0.62 ? 'pos' : ''}" title="contentment">${Math.round(b.mood * 100)}%</span>${b.grievance ? `<div class="small warn">aggrieved: ${esc(b.grievance)}</div>` : ''}</div>`).join('');
  const plots = w.ext.plots.filter((p) => p.faction === f.id).map((p) => `<li>🗡️ ${citLink(w, p.leader)} <span class="muted">plots for the throne with ${p.members.length - 1} others, since ${w.dateStr(p.since)}</span></li>`);
  const claims = w.ext.claims.filter((c) => c.on === f.id && w.cById.has(c.claimant)).map((c) => `<li>👑 ${citLink(w, c.claimant)} <span class="muted">claims this throne${c.pressed !== undefined ? ' and is pressing it by war' : ''}</span></li>`);
  const intrigue = plots.length || claims.length ? `<div class="small muted" style="margin-top:6px">Seen only by the gods:</div><ul class="list">${plots.join('')}${claims.join('')}</ul>` : '';
  return section('Government', kv + (blocs ? `<div class="blocs"><div class="small muted">Power blocs: share of power, contentment</div>${blocs}</div>` : '') + intrigue);
}


export function factionPanel(w: World, f: Faction): string {
  const ruler = w.cById.get(f.ruler);
  const sets = (f._settlements ?? []).slice().sort((a, b) => (b._pop ?? 0) - (a._pop ?? 0));
  const c = f.culture;
  const t = f.research.tech ? TECH_BY_ID[f.research.tech] : null;
  const rels = Object.entries(f.relations).map(([id, r]) => ({ o: w.fById.get(+id)!, r })).filter((x) => x.o && !x.o.dead).sort((a, b) => a.r.opinion - b.r.opinion);
  const relHtml = rels.map(({ o, r }) => {
    const v = r.opinion;
    const pct = Math.abs(v) / 2;
    return `<li><span class="rn">${facLink(w, o.id)}</span><span class="state st-${r.state}">${r.state}</span>
      <span class="div"><i class="${v >= 0 ? 'p' : 'n'}" style="width:${pct}%;${v >= 0 ? 'left:50%' : `left:${50 - pct}%`}"></i></span><span class="op ${v >= 0 ? 'pos' : 'neg'}">${v > 0 ? '+' : ''}${Math.round(v)}</span></li>`;
  }).join('');
  const st = w.stats.slice(-80).map((p) => p.facPop[f.id] ?? 0);
  return `
  <div class="ph"><div class="ph-arms">${emblem(w, f, 58)}</div><div><h2>${esc(f.name)}</h2>
  <div class="muted">The ${esc(f.adjective)} people · ${ERAS[eraOf(f.techs)]}</div>
  <div class="muted">Founded ${w.dateStr(f.founded)}${f.parent !== undefined ? ` · broke from ${facLink(w, f.parent)}` : ''}</div></div></div>
  ${f.dead ? `<div class="alert">This people fell in ${w.dateStr(f.dead)}.</div>` : ''}
  ${!f.dead && ruler ? `<div class="actions">${w.ext.player?.cit === ruler.id && w.ext.player.realm === f.id ? '<button data-fact="council" class="ruler-only">👑 Hold council</button>' : `<button data-fact="throne" class="live-btn">👑 Take this throne</button>`}</div>` : ''}
  <div class="stats4">
    ${stat('Population', String(f._pop ?? 0), sparkline(st, factionColor(f.hue, 60)))}
    ${stat('Settlements', String(sets.length))}
    ${stat(f.rulerTitle || 'Ruler', ruler ? citLink(w, ruler.id, ruler.name) : '<span class="muted">vacant</span>')}
    ${stat('Capital', w.sById.has(f.capital) ? setLink(w, f.capital) : '<span class="muted">—</span>')}
  </div>
  <div class="kv"><span>State faith</span><b>${relName(w, f.religion)}</b><span>Land hunger</span><b>${Math.round(landHunger(w, f) * 100)}%</b>
  <span>Economy</span><b>${f.econ ? (f.econ.state === 'recession' ? '<span class="warn">📉 recession</span>' : f.econ.state === 'boom' ? '📈 booming' : 'steady') : '—'} ${f.econ?.gdp.length ? sparkline(f.econ.gdp, factionColor(f.hue, 60)) : ''}</b></div>
  ${governmentSection(w, f)}
  ${section('Culture', bar(c.collectivism, 'Collectivism', 'trait') + bar(c.militarism, 'Militarism', 'bad') + bar(c.tradition, 'Tradition', 'gold') + bar(c.piety, 'Piety', 'trait') + bar(c.openness, 'Openness', 'blue'))}
  ${section('Knowledge', `${t ? `<div class="research">Researching ${t.icon} <b>${t.name}</b>${bar(f.research.progress / t.cost, '', 'blue', `${Math.round((f.research.progress / t.cost) * 100)}%`)}</div>` : ''}
    <div class="chips">${f.techs.map((id) => `<span class="chip" title="${esc(TECH_BY_ID[id].desc)}">${TECH_BY_ID[id].icon} ${TECH_BY_ID[id].name}</span>`).join('') || '<span class="muted">No discoveries yet</span>'}</div>`)}
  ${section('Settlements', `<ul class="list">${sets.map((s) => `<li>${setLink(w, s.id)} <span class="muted">· ${s._pop} people${s.unrest > 0.4 ? ' · <span class="warn">restless</span>' : ''}</span></li>`).join('')}</ul>`)}
  ${rels.length ? section('Diplomacy', `<ul class="list diplo">${relHtml}</ul>`) : ''}
  ${section('History', `<ul class="list hist">${f.hist.slice().reverse().map((h) => `<li><span class="muted">Y${Math.floor(h.t / DAYS_PER_YEAR) + 1}</span> ${esc(h.txt)}</li>`).join('')}</ul>`)}`;
}
