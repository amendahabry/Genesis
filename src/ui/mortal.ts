// ─── Mortal Mode interface: the life card on the map and the life dialogs ────
import type { World } from '../sim/world';
import { PROF_LABEL } from '../sim/world';
import { DAYS_PER_YEAR, SEASONS, type Citizen, type PlayerLife } from '../sim/types';
import {
  act, blocked, jobOptions, marketOffer, acquaintances, canMarry, politicalStanding, destinations, teacherOf, tuitionOf,
  playerCitizen, suggestLives, ADULT, type Act, type Result,
} from '../sim/mortal';
import { ESTATES } from '../sim/persona';
import { esc, citLink, setLink, facLink, portrait, bar } from './dom';
import { openModal, closeModal } from './modals';
import { fmt } from '../core/util';

export type LifeTab = 'work' | 'learn' | 'market' | 'people' | 'politics' | 'journey' | 'story';
export const LIFE_TABS: { id: LifeTab; icon: string; label: string; key: string }[] = [
  { id: 'work', icon: '💼', label: 'Work', key: 'J' },
  { id: 'learn', icon: '📚', label: 'Learn', key: '' },
  { id: 'market', icon: '🛒', label: 'Market', key: 'B' },
  { id: 'people', icon: '💬', label: 'People', key: 'N' },
  { id: 'politics', icon: '🏛️', label: 'Politics', key: '' },
  { id: 'journey', icon: '🧭', label: 'Journey', key: 'U' },
  { id: 'story', icon: '📖', label: 'Story', key: 'L' },
];

const name = (c: { name: string; surname: string }) => `${c.name} ${c.surname}`;
const age = (w: World, c: Citizen) => Math.floor(w.ageOf(c));
const when = (w: World, t: number) => `Y${Math.floor(t / DAYS_PER_YEAR) + 1} ${SEASONS[Math.floor((t % DAYS_PER_YEAR) / 30)]}`;

/** The card in the corner of the map. */
export function lifeHud(w: World, P: PlayerLife | undefined): string {
  const c = playerCitizen(w);
  if (!P || !c) return '';
  const s = c._s;
  const studying = P.studyUntil > w.tick;
  const chips: string[] = [];
  if (w.ageOf(c) < ADULT) chips.push(`<i class="chip">child · grows up in ${Math.ceil(ADULT - w.ageOf(c))} yr</i>`);
  if (studying) chips.push(`<i class="chip good">📚 studying · ${P.studyUntil - w.tick} days</i>`);
  if (c.jailUntil > w.tick) chips.push(`<i class="chip bad">⛓ in jail</i>`);
  if (c.army !== undefined) chips.push(`<i class="chip bad">⚔ with the army</i>`);
  if (c.trip) chips.push(`<i class="chip">🐪 on a trade journey</i>`);
  if (c.migration !== undefined) chips.push(`<i class="chip">🧭 settling new land</i>`);
  if (c.disease) chips.push(`<i class="chip bad">🤒 sick</i>`);
  if (P.candidate >= 0) chips.push(`<i class="chip good">🗳 candidate</i>`);
  if (!P.autoWork) chips.push(`<i class="chip">💼 chosen work</i>`);
  if (w.fById.get(c.faction)?._atWar) chips.push(`<i class="chip bad">realm at war</i>`);
  const days = c.food;
  const last = P.deeds[P.deeds.length - 1];
  const home = c.estate > 0 ? ESTATES[c.estate] : 'shared roof';
  return `<div class="lh-top">
      ${portrait(w, c, 52)}
      <div class="lh-id"><b>${citLink(w, c.id)}</b><span>${PROF_LABEL[c.prof]}, ${age(w, c)}${s ? ` · ${setLink(w, s.id)}` : ''}</span><span class="muted small">${fmt(Math.floor(c.wealth))} coins · ${home}${c.spouse >= 0 ? ` · ♥ ${citLink(w, c.spouse, w.cById.get(c.spouse)?.name)}` : ''}</span></div>
    </div>
    <div class="lh-bars">
      ${bar(1 - c.hunger, 'Fed', c.hunger > 0.4 ? 'bad' : '', c.hunger > 0.4 ? 'hungry' : `${Math.floor(days)}d food`)}
      ${bar(c.health, 'Health', c.health < 0.5 ? 'bad' : '')}
      ${bar(c.happy, 'Mood', c.happy < 0.35 ? 'bad' : '')}
    </div>
    ${chips.length ? `<div class="lh-chips">${chips.join('')}</div>` : ''}
    <div class="lh-acts">${LIFE_TABS.map((t) => `<button data-life="${t.id}" title="${t.label}${t.key ? ` (${t.key})` : ''}"><span>${t.icon}</span><em>${t.label}</em></button>`).join('')}</div>
    ${last ? `<div class="lh-last small"><span class="muted">${when(w, last.t)}</span> ${esc(last.txt)}</div>` : ''}`;
}

/** The life dialog, on one tab; actions re-render it in place with their result. */
export function lifeDialog(w: World, tab: LifeTab, onAct: (a: Act) => Result, onClose: () => void, note?: Result) {
  const c = playerCitizen(w);
  const P = w.ext.player;
  if (!c || !P) return;
  const tabs = `<div class="ltabs">${LIFE_TABS.map((t) => `<button data-ltab="${t.id}" class="${t.id === tab ? 'on' : ''}">${t.icon} ${t.label}</button>`).join('')}</div>`;
  const why = tab !== 'story' ? blocked(w, c) : undefined;
  const msg = note ? `<div class="lnote ${note.ok ? 'ok' : 'no'}">${note.ok ? '✓' : '✕'} ${esc(note.msg)}</div>` : '';
  const body = why ? `<p class="lblock">${esc(why)}</p>${tab === 'people' || tab === 'politics' ? '' : ''}` : TAB[tab](w, c, P);
  const m = openModal(`${portrait(w, c, 28)} ${esc(name(c))} <span class="muted small">· ${PROF_LABEL[c.prof]}, ${age(w, c)} · ${fmt(Math.floor(c.wealth))} coins</span>`, `${tabs}${msg}<div class="lbody">${body}</div><p class="muted small lfoot">Time stands still while this is open. Every choice follows the rules of the world: prices, posts, laws and other people's opinions.</p>`, 'life pausing');
  m.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('[data-ltab]') as HTMLElement | null;
    if (t) { lifeDialog(w, t.dataset.ltab as LifeTab, onAct, onClose); return; }
    const b = (e.target as HTMLElement).closest('[data-la]') as HTMLElement | null;
    if (!b || b.hasAttribute('disabled')) return;
    const a = JSON.parse(b.dataset.la!) as Act;
    const res = onAct(a);
    if (!playerCitizen(w)) { closeModal(); onClose(); return; } // the life ended (a duel)
    lifeDialog(w, tab, onAct, onClose, res);
  });
  m.querySelector('[data-close]')?.addEventListener('click', onClose);
}

const A = (a: Act, label: string, disabled = false, cls = '') => `<button data-la='${esc(JSON.stringify(a))}' class="${cls}" ${disabled ? 'disabled' : ''}>${label}</button>`;

const TAB: Record<LifeTab, (w: World, c: Citizen, P: PlayerLife) => string> = {
  work(w, c, P) {
    const opts = jobOptions(w, c);
    const best = Math.max(0.01, ...opts.map((o) => o.prospect));
    const rows = opts.map((o) => `<tr class="${o.prof === c.prof ? 'cur' : ''}"><td>${PROF_LABEL[o.prof]}${o.prof === c.prof ? ' <span class="muted small">(now)</span>' : ''}</td>
      <td>${o.open ? `<span class="bt inline"><i style="width:${Math.round((o.prospect / best) * 100)}%"></i></span>` : `<span class="muted small">${esc(o.why)}</span>`}</td>
      <td class="right">${o.prof === c.prof ? '' : A({ k: 'job', prof: o.prof }, 'Take up', !o.open)}</td></tr>`).join('');
    const s = c._s!;
    return `<p>${esc(c.name)} has worked as a ${PROF_LABEL[c.prof].toLowerCase()} for ${Math.max(0, Math.floor((w.tick - c.profSince) / 30))} seasons. ${P.autoWork ? 'At the moment they choose their own work.' : 'They keep the work you chose.'}</p>
      <table class="tbl life"><tr><th>Work</th><th>Prospects in ${esc(s.name)} now</th><th></th></tr>${rows}</table>
      <div class="actions">${A({ k: 'job', prof: 'auto' }, '🎲 Let them choose their own work', P.autoWork)}${c.prof === 'merchant' ? A({ k: 'caravan' }, '🐪 Lead a caravan now', !!c.trip) : ''}</div>
      <p class="muted small">Prospects are what the world itself weighs: yield of the nearby land, market prices, tax (${Math.round(s.taxRate * 100)}%), skill, and open salaried posts. Soldiers, scholars and priests are paid from the town treasury (${fmt(Math.round(s.treasury))} coins) and only when there is a post.</p>`;
  },
  learn(w, c, P) {
    const s = c._s!;
    const teacher = teacherOf(w, c);
    const fee = tuitionOf(w, s);
    const lvl = ['unschooled', 'lettered', 'schooled', 'learned'][c.edu];
    const studying = P.studyUntil > w.tick;
    const can = c.edu < 3 && !studying && (!!teacher || s.buildings.some((b) => b.type === 'library'));
    return `<p>${esc(c.name)} is <b>${lvl}</b>. Lore ${Math.round(c.skills.lore)}, farming ${Math.round(c.skills.farm)}, craft ${Math.round(c.skills.craft)}, trade ${Math.round(c.skills.trade)}, war ${Math.round(c.skills.war)}, leadership ${Math.round(c.skills.lead)}.</p>
      <p>${teacher ? `${citLink(w, teacher.id)} teaches in ${esc(s.name)} (lore ${Math.round(teacher.skills.lore)}).` : s.buildings.some((b) => b.type === 'library') ? `The library of ${esc(s.name)} is open to those who pay.` : `${esc(s.name)} has neither a scholar nor a library.`}</p>
      <div class="actions">${A({ k: 'study' }, studying ? `📚 Studying: ${P.studyUntil - w.tick} days left` : `📚 Study for a season (${fee} coins)`, !can || c.wealth < fee)}</div>
      <p class="muted small">A season of study pays no wages. It raises lore every day, and at the end may raise schooling (likelier with a quick mind and a library). Schooling opens the scholar's post and helps in office.</p>`;
  },
  market(w, c) {
    const s = c._s!;
    const m = marketOffer(w, c);
    return `<p>${esc(c.name)} has <b>${Math.floor(c.food)} days of food</b> and <b>${fmt(Math.floor(c.wealth))} coins</b>. Market of ${esc(s.name)}: food ${s.price.food.toFixed(2)}, fine goods ${s.price.luxury.toFixed(1)}; granary ${fmt(Math.round(s.stock.food))}.</p>
      <table class="tbl life">
        <tr><td>🌾 Buy food for the month</td><td class="muted">${Math.floor(m.food.qty)} days for ${Math.round(Math.floor(m.food.qty) * m.food.price)} coins</td><td class="right">${A({ k: 'buy', item: 'food' }, 'Buy', m.food.qty < 1)}</td></tr>
        <tr><td>🧺 Sell spare food</td><td class="muted">${Math.floor(m.sellFood.qty)} days at ${m.sellFood.price.toFixed(2)} each after tax</td><td class="right">${A({ k: 'sell' }, 'Sell', m.sellFood.qty < 1)}</td></tr>
        <tr><td>💎 Fine goods</td><td class="muted">${m.luxury.ok ? `a small pleasure, ${m.luxury.price.toFixed(1)} coins` : 'none for sale'}</td><td class="right">${A({ k: 'buy', item: 'luxury' }, 'Buy', !m.luxury.ok || c.wealth < m.luxury.price)}</td></tr>
        <tr><td>🏠 Property</td><td class="muted">${c.estate >= 3 ? 'already a manor' : `${m.home.next} for ${fmt(m.home.cost)} coins (now: ${ESTATES[c.estate]})`}</td><td class="right">${c.estate < 3 ? A({ k: 'buy', item: 'home' }, 'Buy', c.wealth < m.home.cost) : ''}</td></tr>
      </table>
      <p class="muted small">People eat every day from their own store, then buy from the granary, then rely on welfare or foraging. A better home makes life more comfortable and raises standing; moving away sells it for half its worth.</p>`;
  },
  people(w, c, P) {
    const list = acquaintances(w, c, 6);
    const rows = list.map(({ c: o, mine, theirs, kin }) => {
      const bar = canMarry(w, c, o);
      const talked = (P.lastTalk[o.id] ?? -1e9) >= w.tick;
      // family elsewhere and townsfolk setting out as settlers are listed, but cannot be met today
      const away = o.home !== c.home || o.migration !== undefined;
      const where = o.migration !== undefined ? 'on the road with settlers' : `lives in ${esc(w.sById.get(o.home)?.name ?? 'the wilds')}`;
      return `<tr class="${away ? 'away' : ''}"><td>${portrait(w, o, 24)} ${citLink(w, o.id)}<div class="muted small">${kin ? `<b>${kin}</b> · ` : ''}${PROF_LABEL[o.prof]}, ${age(w, o)}${o.spouse >= 0 ? ' · married' : ''}${away ? ` · ${where}` : ''}</div></td>
        <td class="right ${theirs > 30 ? 'pos' : theirs < -30 ? 'neg' : ''}" title="What they think of ${esc(c.name)}">${Math.round(theirs)}</td>
        <td class="right muted" title="What ${esc(c.name)} thinks of them">${Math.round(mine)}</td>
        <td class="right nowrap">${A({ k: 'talk', who: o.id }, '💬', talked || away)}${o.prof !== 'child' ? A({ k: 'gift', who: o.id }, '🎁', away) : ''}${!bar ? A({ k: 'propose', who: o.id }, '💍', away) : ''}${o.prof !== 'child' && !kin ? A({ k: 'duel', who: o.id }, '⚔', away, 'danger') : ''}</td></tr>`;
    }).join('');
    return `<table class="tbl life people"><tr><th>Person</th><th class="right">Of you</th><th class="right">You</th><th class="right">💬 visit · 🎁 gift · 💍 propose · ⚔ duel</th></tr>${rows}</table>
      <p class="muted small">One visit a day per person; only those in town can be met. Opinions move with temperament, faith, class and shared history; a proposal is accepted only by someone who thinks well of you. A duel can kill either side, and outside honour cultures it is murder before the law.</p>`;
  },
  politics(w, c) {
    const p = politicalStanding(w, c);
    const f = p.faction;
    if (!f) return '<p class="muted">Not part of any people.</p>';
    const next = p.nextElection !== undefined ? Math.max(0, (p.nextElection - w.tick) / DAYS_PER_YEAR) : undefined;
    return `<p>${esc(c.name)} is of the ${facLink(w, f.id)}, a ${p.republic ? 'republic' : f.form ?? 'chiefdom'} ruled by ${p.ruler ? citLink(w, p.ruler.id) : 'nobody'}${p.governor && p.governor !== p.ruler ? `; ${setLink(w, c.home)} is governed by ${citLink(w, p.governor.id)}` : ''}.</p>
      <p>Standing: <b>${p.cls}</b> · renown ${Math.round(c.renown)} · leadership ${Math.round(c.skills.lead)}${c.notoriety > 5 ? ` · notoriety ${Math.round(c.notoriety)}` : ''}.</p>
      ${p.republic ? `<p>The ${esc(f.rulerTitle)} is chosen by vote${next !== undefined ? `; the next vote is ${next < 1 ? 'this year' : `in about ${Math.ceil(next)} years`}` : ''}. ${p.candidate ? '<b>You are a declared candidate.</b>' : ''}</p>` : `<p class="muted">There are no elections here: the ${esc(f.rulerTitle)} rules by ${f.law === 'clergy' ? 'the choice of the priesthood' : 'succession or force'}. Renown and friendships still decide who is chosen to govern a town when its governor dies.</p>`}
      <div class="actions">${p.republic ? A({ k: 'stand' }, '🗳 Stand for election', p.candidate || f.ruler === c.id) : ''}${A({ k: 'campaign' }, `📣 Hold a gathering (${p.campaignCost} coins)`, c.wealth < p.campaignCost)}</div>
      <p class="muted small">Voters weigh friendship, renown, faith, social class and home town, and judge the sitting ruler by famine, recession and war. A gathering buys food and drink from local sellers and warms a crowd to you.</p>`;
  },
  journey(w, c) {
    const list = destinations(w, c).slice(0, 14);
    const rows = list.map((d) => `<tr><td>${setLink(w, d.s.id)}<div class="muted small">${d.f ? facLink(w, d.f.id) : ''}</div></td><td class="right">${Math.round(d.dist)}</td><td class="right">${d.s._pop ?? 0}</td><td class="right">${Math.round(d.s.happiness * 100)}%</td><td class="small ${d.s.famine > 0.2 ? 'neg' : 'muted'}">${d.s.famine > 0.2 ? 'famine' : d.ok ? '' : esc(d.why)}</td><td class="right">${A({ k: 'move', to: d.s.id }, 'Move', !d.ok)}</td></tr>`).join('');
    return `<table class="tbl life"><tr><th>Town</th><th class="right">Distance</th><th class="right">People</th><th class="right">Mood</th><th></th><th></th></tr>${rows}</table>
      <div class="actions">${A({ k: 'found' }, '🏕 Lead settlers to found a new town')}</div>
      <p class="muted small">Moving takes the household along (spouse and young children) and sells the home for half its worth. Salaried posts are left behind. Moving to another people's town makes ${esc(c.name)} one of them.</p>`;
  },
  story(w, c, P) {
    const deeds = P.deeds.slice().reverse().slice(0, 60).map((d) => `<li><span class="muted small">${when(w, d.t)}</span> ${d.cit !== c.id ? `<span class="muted">(${esc(w.cById.get(d.cit)?.name ?? w.archive.get(d.cit)?.name ?? '')})</span> ` : ''}${esc(d.txt)}</li>`).join('');
    const life = c.hist.slice().reverse().slice(0, 40).map((h) => `<li><span class="muted small">${when(w, h.t)}</span> ${esc(h.txt)}</li>`).join('');
    const lives = P.lives.map((l) => `<li>${citLink(w, l.id, l.name)} <span class="muted small">${when(w, l.from)} – ${l.to !== undefined ? `${when(w, l.to)}${l.cause ? `, ${esc(l.cause)}` : ''}` : 'now'}</span></li>`).join('');
    return `<div class="cols2"><div><h4>Your choices</h4><ul class="loglist">${deeds || '<li class="muted">Nothing chosen yet.</li>'}</ul></div><div><h4>The life of ${esc(c.name)}</h4><ul class="loglist">${life}</ul>${P.lives.length > 1 ? `<h4>Lives lived</h4><ul class="loglist">${lives}</ul>` : ''}</div></div>`;
  },
};

/** Choose a life to live: suggestions spread over the world, or anyone clicked on the map. */
export function chooseLifeDialog(w: World, selected: Citizen | undefined, onPick: (c: Citizen) => void, onCancel: () => void) {
  const sug = suggestLives(w, 9).filter((c) => c !== selected);
  const card = (c: Citizen) => `<button class="lifepick" data-pick="${c.id}">${portrait(w, c, 44)}<span><b>${esc(name(c))}</b><br><span class="small">${PROF_LABEL[c.prof]}, ${age(w, c)}</span><br><span class="muted small">${esc(w.sById.get(c.home)?.name ?? '')} · ${fmt(Math.floor(c.wealth))} coins${c.title ? ` · ${esc(c.title)}` : ''}</span></span></button>`;
  const m = openModal('Live a Life', `<p>Choose a person to live as. They keep their family, friends, debts and reputation; you decide their work, home, learning, love, politics and journeys. Everyone else lives on as before.</p>
    ${selected ? `<h4>Selected on the map</h4><div class="lifepicks">${card(selected)}</div>` : ''}
    <h4>People of this world</h4><div class="lifepicks">${sug.map(card).join('')}</div>
    <p class="muted small">Or close this, click anyone on the map and press <b>🧑 Live this life</b> in their panel.</p>`, 'life pausing');
  m.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-pick]') as HTMLElement | null;
    if (!b) return;
    const c = w.cById.get(+b.dataset.pick!);
    if (c) { closeModal(); onPick(c); }
  });
  m.querySelector('[data-close]')?.addEventListener('click', onCancel);
}

/** A life has ended: who carries the story on? */
export function deathDialog(w: World, P: PlayerLife, onHeir: (c: Citizen) => void, onChoose: () => void, onMode: (m: 'observer' | 'god') => void) {
  const e = P.ended!;
  const a = w.archive.get(e.id);
  const heirs = e.heirs.map((id) => w.cById.get(id)).filter((c): c is Citizen => !!c).slice(0, 8);
  const lived = a ? Math.floor((a.died - a.born) / DAYS_PER_YEAR) : 0;
  const mine = P.deeds.filter((d) => d.cit === e.id);
  const kin = (c: Citizen) => (a && a.children?.includes(c.id) ? 'child' : a && c.parents.some((p) => a.children?.includes(p)) ? 'grandchild' : a && a.spouse === c.id ? 'widow' + (c.sex ? 'er' : '') : 'sibling');
  const m = openModal(`⚰ ${esc(a ? `${a.name} ${a.surname}` : 'A life')} has died`, `
    <div class="epitaph">${a ? portrait(w, a, 64) : ''}<div><p><b>${esc(e.cause[0].toUpperCase() + e.cause.slice(1))}</b>, at ${lived}, in ${when(w, e.t)}.</p>
    <p class="muted">${mine.length} choices made in this life.</p></div></div>
    ${heirs.length ? `<h4>Carry the story on as…</h4><div class="lifepicks">${heirs.map((c) => `<button class="lifepick" data-heir="${c.id}">${portrait(w, c, 44)}<span><b>${esc(name(c))}</b><br><span class="small">${kin(c)} · ${c.prof === 'child' ? `age ${age(w, c)}` : `${PROF_LABEL[c.prof]}, ${age(w, c)}`}</span><br><span class="muted small">${esc(w.sById.get(c.home)?.name ?? 'on the road')}</span></span></button>`).join('')}</div>` : '<p class="muted">No living family remains to carry the name.</p>'}
    <div class="actions"><button data-d="choose">🧑 Live another life</button><button data-d="observer">👁 Watch as an observer</button><button data-d="god">✨ Return as a god</button></div>`, 'life pausing narrow');
  m.addEventListener('click', (ev) => {
    const h = (ev.target as HTMLElement).closest('[data-heir]') as HTMLElement | null;
    if (h) { const c = w.cById.get(+h.dataset.heir!); if (c) { closeModal(); onHeir(c); } return; }
    const d = (ev.target as HTMLElement).closest('[data-d]') as HTMLElement | null;
    if (!d) return;
    closeModal();
    if (d.dataset.d === 'choose') onChoose(); else onMode(d.dataset.d as 'observer' | 'god');
  });
}
