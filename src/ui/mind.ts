// ─── The Living Mind on screen ───────────────────────────────────────────────
// The Mind Inspector (what one person thinks, feels, knows and means to do), the
// feed of thoughts and talk, the transcript of a conversation, talking with someone,
// the record of ideas in the History dialog, and speech above the map. All of it
// reads the minds; only a player's own words change anything, through `submit`.

import type { World } from '../sim/world';
import { DAYS_PER_YEAR, type Citizen, type Settlement } from '../sim/types';
import { ELDERS, EMOTIONS, TOPICS, TRAVELLER, VALUES, VOICE, type Belief, type Conversation, type Emotion, type How, type IntentKind, type Intention, type Lore, type Mind, type MindState, type Thought, type Topic, type ValueKey } from '../sim/mind/types';
import { HYP, TOPIC } from '../sim/mind/topics';
import { FEELING, baseline, loreOf, mindOf, moodOf, nameOf, standsOut, trustOf } from '../sim/mind/mind';
import { holders, lineage } from '../sim/mind/culture';
import { capital, plain } from '../sim/mind/words';
import { parseSay, speakerFor, unreachable, type Say, type SayAct } from '../sim/mind/player';
import type { Applied } from '../sim/mind/record';
import type { Renderer } from '../render/renderer';
import { openModal } from './modals';
import { STANCE, basisList, dayPart, digestHtml, humanPart, liveStrip, networkSvg, ownIdeas, ownPart, societyReport, traceOf } from './lives';
import { citLink, el, esc, portrait } from './dom';

const MOOD_ICON: Record<Emotion, string> = { joy: '🙂', sorrow: '😢', fear: '😨', anger: '😠', wonder: '✨', shame: '😳' };
const EMO_LABEL: Record<Emotion, string> = { joy: 'Joy', sorrow: 'Sorrow', fear: 'Fear', anger: 'Anger', wonder: 'Wonder', shame: 'Shame' };
const VAL_LABEL: Record<ValueKey, string> = { family: 'Family', freedom: 'Freedom', order: 'Order', faith: 'Faith', knowledge: 'Knowledge', wealth: 'Wealth', honour: 'Honour', fairness: 'Fairness' };
const KIND: Record<Conversation['kind'], [string, string]> = {
  question: ['❓', 'A question'], news: ['📣', 'News'], gossip: ['🤫', 'Gossip'], idea: ['💡', 'An idea'], dispute: ['⚡', 'A disagreement'], teaching: ['🛠️', 'A lesson'], worry: ['🌧️', 'A worry shared'],
  dream: ['🌠', 'A hope shared'], deal: ['🤝', 'Something asked'], report: ['🔎', 'What they found'], mending: ['🕊️', 'Making peace'], tale: ['🔥', 'An old story'], marvel: ['✨', 'Something seen'], smalltalk: ['💬', 'Passing the time'], player: ['🗣️', 'Talk with you'], own: ['🌱', 'A talk of their own'],
};
const THOUGHT: Record<Thought['k'], string> = { thought: '💭', question: '❓', reflection: '🌙', intent: '🎯', result: '🔎', idea: '💡', interest: '🌱' };

const when = (w: World, t: number) => { const d = w.tick - t; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 45 ? `${d} days ago` : d < DAYS_PER_YEAR ? `${Math.round(d / 30)} seasons ago`.replace(/^1 seasons/, 'a season') : `${Math.floor(d / DAYS_PER_YEAR)} years ago`.replace(/^1 years/, 'a year'); };
const who = (w: World, id: number) => (id === VOICE ? '<b>the Voice</b>' : id === TRAVELLER ? '<b>the traveller</b>' : id === ELDERS ? 'the old people' : id > 0 && (w.cById.has(id) || w.archive.has(id)) ? citLink(w, id, nameOf(w, id)) : esc(nameOf(w, id)));
const sec = (title: string, body: string, n?: number) => `<section class="sec"><h3>${title}${n !== undefined ? ` <span class="muted">${n}</span>` : ''}</h3>${body}</section>`;
/** A reason, as the second half of a sentence. */
const because = (s: string) => s.replace(/[.]$/, '').replace(/^(The|A|An|Food|People|My|Someone|There|Half|Many|So many|We|It|Our|No|Every) /, (x) => x.toLowerCase());
const BY = '<span class="by-model" title="Worded by the language model; what happened was decided by the simulation">✒</span>';

// Which folded parts are open: kept while the panel is rebuilt around them.
const open = new Set<string>();
document.addEventListener('toggle', (e) => { const d = e.target as HTMLElement; const k = d.dataset?.k; if (k) { if ((d as HTMLDetailsElement).open) open.add(k); else open.delete(k); if (open.size > 200) open.clear(); } }, true);
const fold = (k: string, head: string, body: string, cls = '') => `<details class="${cls}" data-k="${k}" ${open.has(k) ? 'open' : ''}><summary>${head}</summary>${body}</details>`;

// ─── a conversation, as a transcript ─────────────────────────────────────────
function transcript(w: World, v: Conversation): string {
  return `<div class="talk">${v.lines.map((l) => `<div class="tl ${l.who === v.a ? 'a' : l.who === v.c ? 'c' : 'b'}"><span class="tw">${who(w, l.who)}${STANCE[l.act] ? ` <span class="stance st-${l.act}">${STANCE[l.act]}</span>` : ''}</span><p${l.basis?.length ? ` title="Drawing on: ${esc(l.basis.map((b) => b.txt).join('; '))}"` : ''}>${esc(l.txt)}</p></div>`).join('')}${v.live ? `<p class="muted small waiting">${v.lines.length ? '…' : 'They are about to speak…'}</p>` : v.fin ? `<p class="muted small fin">${esc(capital(v.fin))}.</p>` : ''}</div>
    ${v.out.length ? `<ul class="list outc">${v.out.map((o) => `<li class="o-${o.k}">${esc(capital(o.txt))}</li>`).join('')}</ul>` : ''}`;
}
const convHead = (w: World, v: Conversation, self?: number) => {
  const [ic, label] = KIND[v.kind];
  const names = self === undefined ? `${who(w, v.a)} and ${who(w, v.b)}` : `with ${who(w, v.a === self ? v.b : v.a)}`;
  return `<span title="${label}">${ic}</span> ${names} <span class="muted">· ${esc(v.subj ?? TOPIC[v.topic].noun)} · ${v.live ? 'now' : when(w, v.t)}</span>${v.by === 'model' ? ` ${BY}` : ''}`;
};
export function convDialog(w: World, id: number) {
  const v = w.ext.mind?.convs.find((c) => c.id === id);
  if (!v) return;
  openModal(`${KIND[v.kind][0]} ${KIND[v.kind][1]}`, `<p class="muted">${w.dateStr(v.t)}${w.sById.has(v.set) ? `, ${esc(w.sById.get(v.set)!.name)}` : ''} · about ${esc(v.subj ?? TOPIC[v.topic].noun)}${v.kind === 'own' ? ` · ${BY} thought and spoken through the language model, each from their own mind alone` : v.by === 'model' ? ` · ${BY} worded by the language model` : ''}</p>
    ${v.kind === 'player' ? '' : `<p class="why-line">${who(w, v.a)} began it: <i>${esc(v.why.replace(/[.]$/, ''))}</i>.</p>${basisList(v.basis)}`}<div data-turn="${v.id}">${transcript(w, v)}</div>`, 'talkbox');
}

// ─── the Mind Inspector ──────────────────────────────────────────────────────
const HOW: Record<How, string> = { lived: 'lived through it', saw: 'saw it', tested: 'put it to the test', told: 'was told by', taught: 'was taught by', raised: 'was raised on it', read: 'read it in the writing of', guessed: 'worked it out alone' };
const source = (w: World, b: Belief) => `${HOW[b.how]}${b.from !== undefined && (b.how === 'told' || b.how === 'taught' || b.how === 'read') ? ` ${who(w, b.from)}` : b.how === 'raised' && b.from !== undefined ? ` by ${who(w, b.from)}` : ''}`;
const sure = (c: number) => (c > 0.85 ? 'certain' : c > 0.65 ? 'sure' : c > 0.5 ? 'believes it' : c > 0.35 ? 'unsure' : 'does not believe it');
const meter = (v: number, mark?: number) => `<span class="mt"><i style="width:${Math.round(v * 100)}%"></i>${mark !== undefined ? `<u style="left:${Math.round(mark * 100)}%"></u>` : ''}</span>`;

function planLine(w: World, p: Intention): string {
  const st = { waiting: 'means to', doing: 'under way', done: 'done', failed: 'came to nothing', dropped: 'let go' }[p.st];
  const started = p.began ?? p.t, pct = p.st === 'doing' ? Math.min(1, (w.tick - started) / Math.max(1, (p.k === 'rest' || p.k === 'spare' ? 50 : p.due - started))) : 0;
  return `<li class="plan ${p.st}"><b>${esc(capital(p.txt))}</b> <span class="chip">${st}</span><div class="small muted">because ${esc(because(p.why))} · ${when(w, p.t)}${p.conv !== undefined && w.ext.mind?.convs.some((c) => c.id === p.conv) ? ` · <a class="lnk" data-conv="${p.conv}">after this talk</a>` : ''}</div>${p.st === 'doing' ? meter(pct) : ''}${p.out && p.st !== 'dropped' ? `<div class="small out">${esc(p.out)}</div>` : ''}</li>`;
}

/** The two faces of a person in the inspector. Nothing when their mind is not awake. */
export function mindTabs(w: World, id: number, tab: 'life' | 'mind'): string {
  if (!mindOf(w, id)) return '';
  return `<div class="mtabs" role="tablist"><button role="tab" data-mtab="life" aria-selected="${tab === 'life'}" class="${tab === 'life' ? 'on' : ''}">Life</button><button role="tab" data-mtab="mind" aria-selected="${tab === 'mind'}" class="${tab === 'mind' ? 'on' : ''}">💭 Mind</button></div>`;
}

export function mindPanel(w: World, id: number, hour?: number): string {
  const M = w.ext.mind!, m = mindOf(w, id)!, c = w.cById.get(id), a = c ?? w.archive.get(id);
  if (!a) return '<p class="muted">Forgotten by history.</p>';
  const ideas = m.know.map((b) => ({ b, l: loreOf(M, b.i)! })).filter((x) => x.l?.k === 'idea').sort((x, y) => y.b.c - x.b.c);
  const news = m.know.map((b) => ({ b, l: loreOf(M, b.i)! })).filter((x) => x.l?.k === 'event').sort((x, y) => y.b.t - x.b.t || y.l.id - x.l.id);
  const now = m.plans.filter((p) => p.st === 'waiting' || p.st === 'doing'), past = m.plans.filter((p) => p.st !== 'waiting' && p.st !== 'doing').reverse();
  const qs = m.qs.filter((q) => q.st === 'open'), answered = m.qs.filter((q) => q.st === 'settled');
  const talks = M.convs.filter((v) => v.a === id || v.b === id || v.c === id).slice(-8).reverse();
  const people = Object.entries(m.soc).map(([k, s]) => ({ id: +k, s })).filter((x) => x.s.n > 0).sort((x, y) => y.s.n * 0.1 + Math.abs(y.s.trust - 0.45) * 3 - x.s.n * 0.1 - Math.abs(x.s.trust - 0.45) * 3).slice(0, 8);
  const loves = Object.entries(m.love).sort((x, y) => y[1] - x[1]).slice(0, 4);
  const base = c ? baseline(c) : undefined, out = c ? standsOut(c, m) : undefined, mood = out && out.x > 0.12 ? out.e : moodOf(m);
  const ep = m.ep.slice().sort((x, y) => y.t - x.t || y.id - x.id);
  const strong = m.ep.slice().sort((x, y) => y.w * (0.5 + Math.abs(y.v)) - x.w * (0.5 + Math.abs(x.v))).slice(0, 6);
  const epLine = (e: Mind['ep'][number]) => `<li class="${e.v >= 0 ? 'pos' : 'neg'}"><span class="mw" style="opacity:${Math.min(1, 0.3 + e.w * 0.8)}">${e.v >= 0 ? '◆' : '◇'}</span> ${e.conv !== undefined && M.convs.some((v) => v.id === e.conv) ? `<a class="lnk" data-conv="${e.conv}">${esc(e.txt)}</a>` : esc(e.txt)} <span class="muted">· ${when(w, e.t)}</span></li>`;
  const asleep = !c ? 'They have died. This is their mind as it was.' : !m.awake ? 'They have moved away, and their mind rests until they return.' : '';
  return `
  <div class="ph">${portrait(w, a, 56)}<div><h2>${esc(a.name)} ${esc(a.surname)}${c ? '' : ' †'}</h2><div class="muted">${MOOD_ICON[mood]} ${capital(FEELING[mood])}${c?.ambition && !c.ambition.done ? ' · ' : ''}${loves.length ? `drawn to ${esc(TOPIC[loves[0][0] as Topic].noun)}` : ''}</div></div></div>
  ${asleep ? `<div class="doing">${asleep}</div>` : ''}
  <blockquote class="thought"><p>${esc(m.now.txt || '…')}</p><footer class="muted small">${when(w, m.now.t)}${m.now.by === 'model' ? ` ${BY}` : ''}</footer></blockquote>
  ${basisList(m.now.basis)}
  <div class="actions">${c && m.awake ? '<button data-act="talk" class="talk-btn">💬 Talk</button>' : ''}${c ? `<button data-act="follow">👁 Follow</button><button data-act="mark" class="${w.ext.bookmarks.includes(id) ? 'on' : ''}" title="People you bookmark can be picked out in the feed of minds">${w.ext.bookmarks.includes(id) ? '★ Bookmarked' : '☆ Bookmark'}</button>` : ''}<button data-mfeed="${id}">💭 Their feed</button></div>
  ${c && m.awake ? dayPart(w, m, c, hour) : ''}
  ${m.life ? humanPart(w, M, m, c) : ''}
  ${m.life ? ownPart(w, M, m) : ''}
  ${now.length ? sec('Means to', `<ul class="list plans">${now.map((p) => planLine(w, p)).join('')}</ul>`) : ''}
  ${qs.length ? sec('Wonders', `<ul class="list qs">${qs.map((q) => `<li>${TOPIC[q.topic].icon} <i>${esc(q.txt)}</i><div class="small muted">${when(w, q.t)}${q.why ? `, because ${esc(because(q.why))}` : ''}${q.asked.length ? ` · asked ${q.asked.slice(-4).map((x) => who(w, x)).join(', ')}` : ' · has asked no one yet'}</div></li>`).join('')}</ul>`) : ''}
  ${sec('Feels', `<div class="emos">${EMOTIONS.map((e) => `<div><span>${EMO_LABEL[e]}</span>${meter(m.emo[e], base?.[e])}</div>`).join('')}</div><p class="small muted">The line marks how they usually are.</p>`)}
  ${sec('Believes', ideas.length ? `<ul class="list beliefs">${ideas.slice(0, 9).map(({ b, l }) => `<li class="${b.c < 0.35 ? 'no' : ''}"><div>${TOPIC[l.topic].icon} ${esc(capital(l.txt))}</div>${meter(b.c)}${m.trace ? traceOf(w, m, b.i) : ''}<div class="small muted">${sure(b.c)} · ${source(w, b)}${b.told.length ? ` · has told ${b.told.length}` : ''} · <a class="lnk" data-idea="${esc(l.key)}">history</a></div>${b.note && b.how === 'tested' ? `<div class="small out">${esc(b.note)}</div>` : ''}</li>`).join('')}</ul>` : '<p class="muted">They have settled nothing for themselves.</p>', ideas.length)}
  ${sec('Remembers', `<ul class="list mem">${strong.map(epLine).join('') || '<li class="muted">Nothing that stayed.</li>'}</ul>${fold(`ep${id}`, 'Lately', `<ul class="list mem">${ep.slice(0, 14).map(epLine).join('')}</ul>`)}`, m.ep.length)}
  ${talks.length ? sec('Conversations', `<div class="convs">${talks.map((v) => fold(`cv${v.id}`, convHead(w, v, id), transcript(w, v), 'conv')).join('')}</div>`) : ''}
  ${people.length ? sec('Trusts', `<ul class="list trust">${people.map((x) => `<li><span>${who(w, x.id)}</span>${meter(x.s.trust)}<span class="muted small">${x.s.n} talk${x.s.n === 1 ? '' : 's'}</span></li>`).join('')}</ul>`) : ''}
  ${sec('Knows of', news.length ? `<ul class="list">${news.slice(0, 6).map(({ b, l }) => `<li>${esc(capital(plain(l)))} <span class="muted small">· ${source(w, b)}, ${when(w, b.t)}${b.c < 0.45 ? ', and doubts it' : ''}</span></li>`).join('')}</ul>${news.length > 6 ? fold(`kn${id}`, `${news.length - 6} more`, `<ul class="list">${news.slice(6, 40).map(({ b, l }) => `<li>${esc(capital(plain(l)))} <span class="muted small">· ${source(w, b)}</span></li>`).join('')}</ul>`) : ''}` : '<p class="muted">No news has reached them.</p>', news.length)}
  ${m.refl.length ? sec('Has thought', `<ul class="list refl">${m.refl.slice(-4).reverse().map((r) => `<li>${esc(r.txt)} <span class="muted small">· ${when(w, r.t)}</span>${r.by === 'model' ? ` ${BY}` : ''}</li>`).join('')}</ul>`) : ''}
  ${past.length ? sec('Has done about it', `<ul class="list plans">${past.slice(0, 3).map((p) => planLine(w, p)).join('')}</ul>${past.length > 3 ? fold(`pl${id}`, `${past.length - 3} more`, `<ul class="list plans">${past.slice(3).map((p) => planLine(w, p)).join('')}</ul>`) : ''}`) : ''}
  ${sec('Holds dear', `<div class="emos">${VALUES.slice().sort((x, y) => m.val[y] - m.val[x]).map((v) => `<div><span>${VAL_LABEL[v]}</span>${meter(m.val[v])}</div>`).join('')}</div>${loves.length ? `<div class="chips">${loves.map(([t]) => `<span class="chip">${TOPIC[t as Topic].icon} ${esc(TOPIC[t as Topic].noun)}</span>`).join('')}</div>` : ''}`)}
  ${answered.length ? fold(`an${id}`, `${answered.length} question${answered.length > 1 ? 's' : ''} they have settled`, `<ul class="list">${answered.map((q) => { const l = q.ans !== undefined ? loreOf(M, q.ans) : undefined; return `<li><i>${esc(q.txt)}</i>${l ? ` <span class="muted">${esc(capital(l.txt))}.</span>` : ''}</li>`; }).join('')}</ul>`) : ''}
  <p class="small muted mind-note">A model of a mind, made of rules, memory and chance. It shows what drives this person in the simulation; it is not a claim that anyone is feeling it.</p>`;
}

/** For the Life page: what they are thinking, one line. */
export function thoughtLine(w: World, c: Citizen): string {
  const m = mindOf(w, c.id);
  return m?.now.txt ? `<button class="thought-line" data-mtab="mind" title="Open their mind">💭 <i>${esc(m.now.txt)}</i></button>` : '';
}

/** For a settlement: its thinking community, or the offer to wake one. */
export function mindTown(w: World, s: Settlement): string {
  const M = w.ext.mind;
  if (!M) return sec('Minds', `<p class="muted small">The people here follow their needs and habits. They can also be given minds: to wonder, talk, learn, argue and change each other. One community in a world can think.</p><div class="actions"><button data-sact="awaken">💭 Wake the minds of ${esc(s.name)}</button></div>`);
  if (M.set !== s.id) return '';
  const awake = M.minds.filter((m) => m.awake && w.cById.has(m.id));
  const held = M.lore.filter((l) => l.k === 'idea' && l.parent === undefined).map((l) => ({ l, n: holders(M, l.key).length })).filter((x) => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 5);
  const talk = M.convs.filter((v) => v.kind !== 'smalltalk').slice(-4).reverse();
  return sec('Minds', `<div class="muted small">${awake.length} people here think for themselves · ${M.n.convs} conversations · ${M.n.learned} things learned · ${M.n.changed} beliefs changed</div>
    ${M.life ? '<div class="actions"><button class="primary" data-archive="thoughts">🕯 The archive of minds</button></div>' : ''}
    ${M.life ? societyReport(w, M) : ''}
    ${digestHtml(w)}
    ${M.life ? networkSvg(w, M) : ''}
    ${held.length ? `<ul class="list beliefs">${held.map(({ l, n }) => `<li><div>${TOPIC[l.topic].icon} ${esc(capital(l.txt))}</div>${meter(n / Math.max(1, awake.length))}<div class="small muted">${n} of ${awake.length}${l.school && l.rose !== undefined ? ` · ${esc(l.school)}` : ''} · <a class="lnk" data-idea="${esc(l.key)}">history</a></div></li>`).join('')}</ul>` : ''}
    <div class="convs">${talk.map((v) => fold(`cv${v.id}`, convHead(w, v), transcript(w, v), 'conv')).join('')}</div>
    ${fold('mindfolk', 'Everyone whose mind is awake', `<div class="chips">${awake.map((m) => `<span class="chip">${MOOD_ICON[moodOf(m)]} ${citLink(w, m.id, nameOf(w, m.id))}</span>`).join('')}</div>`)}`);
}

// ─── the feed of thoughts and talk ───────────────────────────────────────────
export interface MindFilter { kind: 'all' | 'talk' | 'thought' | 'question' | 'intent' | 'idea'; who: string; house: string; topic: string; place: string; q: string }
export const noFilter = (): MindFilter => ({ kind: 'all', who: '', house: '', topic: '', place: '', q: '' });
const KINDS: [MindFilter['kind'], string][] = [['all', 'All'], ['talk', '💬 Talk'], ['thought', '💭 Thoughts'], ['question', '❓ Questions'], ['intent', '🎯 Intentions'], ['idea', '💡 Ideas']];
const KIND_OF: Record<Thought['k'], MindFilter['kind']> = { thought: 'thought', reflection: 'thought', question: 'question', intent: 'intent', result: 'intent', idea: 'idea', interest: 'thought' };
const person = (w: World, id: number) => w.cById.get(id) ?? w.archive.get(id);

export function mindFilters(w: World, f: MindFilter): string {
  const M = w.ext.mind;
  if (!M) return '';
  const ps = M.minds.map((m) => person(w, m.id)).filter((c): c is Citizen => !!c).sort((a, b) => a.name.localeCompare(b.name));
  const houses = [...new Set(ps.map((c) => c.surname))].sort();
  const towns = [...new Set(ps.map((c) => c.home))].filter((id) => w.sById.has(id)), realms = [...new Set(ps.map((c) => c.faction))].filter((id) => w.fById.has(id));
  const opt = (v: string, l: string, cur: string) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
  return `${KINDS.map(([k, l]) => `<button data-mk="${k}" class="${f.kind === k ? 'on' : ''}">${l}</button>`).join('')}
    <select data-mf="who" aria-label="Person">${opt('', 'Anyone', f.who)}${opt('marked', '★ Bookmarked', f.who)}${ps.map((c) => opt(String(c.id), `${c.name} ${c.surname}`, f.who)).join('')}</select>
    <select data-mf="house" aria-label="Family">${opt('', 'Any family', f.house)}${houses.map((h) => opt(h, h, f.house)).join('')}</select>
    <select data-mf="topic" aria-label="Subject">${opt('', 'Any subject', f.topic)}${TOPICS.map((t) => opt(t, TOPIC[t].noun, f.topic)).join('')}</select>
    <select data-mf="place" aria-label="Settlement or people">${opt('', 'Anywhere', f.place)}${towns.map((id) => opt(`s${id}`, w.sById.get(id)!.name, f.place)).join('')}${realms.map((id) => opt(`f${id}`, w.fById.get(id)!.name, f.place)).join('')}</select>
    <input type="search" data-mf="q" value="${esc(f.q)}" placeholder="Search talks and thoughts…" aria-label="Search talks and thoughts">`;
}

export function mindFeed(w: World, f: MindFilter, max = 120): string {
  const M = w.ext.mind;
  if (!M) return '<li class="muted quiet">No one in this world thinks for themselves yet. Select a settlement and wake its minds, or begin a new world with “The Living Mind”.</li>';
  const marked = new Set(w.ext.bookmarks);
  const fits = (id: number) => {
    if (f.who === 'marked' ? !marked.has(id) : f.who && +f.who !== id) return false;
    const c = person(w, id);
    if (f.house && c?.surname !== f.house) return false;
    if (f.place && (!c || (f.place[0] === 's' ? c.home : c.faction) !== +f.place.slice(1))) return false;
    return true;
  };
  const q = f.q.trim().toLowerCase(), has = (...s: (string | undefined)[]) => !q || s.some((x) => x?.toLowerCase().includes(q));
  const strip = f.kind === 'all' || f.kind === 'talk' ? liveStrip(w) : '';
  const rows: string[] = strip ? [`<li class="live-row">${strip}</li>`] : [];
  let i = M.convs.length - 1, j = M.feed.length - 1;
  const y = (t: number) => `Y${Math.floor(t / DAYS_PER_YEAR) + 1}`;
  // two records, newest first, read together
  while (rows.length < max && (i >= 0 || j >= 0)) {
    if (j < 0 || (i >= 0 && M.convs[i].id > M.feed[j].id)) {
      const v = M.convs[i--];
      if ((f.kind !== 'all' && f.kind !== 'talk') || (f.topic && v.topic !== f.topic) || !(fits(v.a) || fits(v.b)) || v.live || !has(v.subj, v.why, nameOf(w, v.a), nameOf(w, v.b), ...v.lines.map((l) => l.txt))) continue;
      const said = (q ? v.lines.find((l) => l.txt.toLowerCase().includes(q)) : undefined) ?? v.lines.find((l) => l.act !== 'greet') ?? v.lines[0];
      rows.push(`<li class="mf said ${v.sig > 0.55 ? 'imp4' : 'imp3'}" data-conv="${v.id}"><span class="fd">${y(v.t)}</span><span class="fi">${KIND[v.kind][0]}</span><span class="ft"><b>${esc(nameOf(w, v.a))}</b> <span class="muted">to</span> <b>${esc(nameOf(w, v.b))}</b>: ${esc(said?.txt ?? '')}</span></li>`);
    } else {
      const t = M.feed[j--];
      if ((f.kind !== 'all' && f.kind !== KIND_OF[t.k]) || (f.topic && t.topic !== f.topic) || !fits(t.who) || !has(t.txt, nameOf(w, t.who))) continue;
      rows.push(`<li class="mf" data-mcit="${t.who}"><span class="fd">${y(t.t)}</span><span class="fi">${THOUGHT[t.k]}</span><span class="ft"><b>${esc(nameOf(w, t.who))}</b> <i>${esc(t.txt)}</i>${t.basis?.length ? `<span class="ff small">from: ${esc(t.basis[0].txt)}</span>` : ''}</span></li>`);
    }
  }
  return rows.join('') || '<li class="muted quiet">Nothing said or thought yet that fits these filters.</li>';
}

// ─── talking with someone ────────────────────────────────────────────────────
export interface TalkHost {
  w: World; mode: string;
  say: (s: Say) => Applied;
  /** The model's reading of a sentence, when one is in use. */
  understand?: (from: number, to: number, txt: string) => Promise<Say>;
  /** With independent minds: say anything, in your own words, and be answered from their own mind. */
  free?: (txt: string) => Applied;
  /** Told when an exchange is over, so that its words can be improved. */
  after?: (v: Conversation) => void;
  /** Met in the street (the 3D town): the panel stands aside so they are seen, and the town waits while they talk. */
  meet?: boolean;
}
const PLANS: [IntentKind, string][] = [['rest', 'rest their field for a season'], ['spare', 'hunt elsewhere for a season'], ['tally', 'count the sick'], ['watch', 'count the days to winter'], ['store', 'put food by'], ['petition', 'ask for a granary'], ['pray', 'make an offering'], ['write', 'write down what they know'], ['leave', 'leave this town']];
export const speakerLabel = (w: World, from: number) => (from === VOICE ? 'They hear you as a voice with no body.' : from === TRAVELLER ? 'They see you as a traveller passing through.' : `You speak as ${esc(nameOf(w, from))}.`);

export function talkDialog(h: TalkHost, id: number) {
  const w = h.w, c = w.cById.get(id), M = w.ext.mind;
  if (!c || !M) return;
  const from = speakerFor(w, h.mode);
  const subj = TOPICS.filter((t) => TOPIC[t].hyps.length);
  const past = M.convs.filter((v) => (v.kind === 'player' || v.kind === 'own') && v.a === from && v.b === id).slice(-3);
  const bubble = (v: Conversation) => `<div class="turn" data-turn="${v.id}">${transcript(w, v)}</div>`;
  // those they know first, then anyone else of the town: one may ask about anyone, and hear that they do not know them
  const knownTo = [...c.rel.keys()].filter((x) => w.cById.has(x) && x !== from).sort((a, b) => Math.abs(c.rel.get(b)!) - Math.abs(c.rel.get(a)!)).slice(0, 14);
  const others = (w.sById.get(c.home)?._res ?? []).filter((x) => x.id !== id && x.id !== from && !knownTo.includes(x.id)).map((x) => x.id).slice(0, 30);
  const people = [...knownTo, ...others];
  const me = from >= 0 ? w.cById.get(from) : undefined;
  const far = unreachable(w, from, id);
  const m = openModal(`${portrait(w, c, 34)} ${esc(c.name)} ${esc(c.surname)}`, `
    <p class="muted small"><span>${speakerLabel(w, from)}</span> <span id="tk-trust"></span></p>
    <div class="tk-log" id="tk-log" aria-live="polite">${past.map(bubble).join('') || `<p class="muted">${esc(c.name)} looks up.</p>`}</div>
    ${far ? `<p class="warn">${esc(far)}</p>` : `<form id="tk-form" class="row gap"><input id="tk-txt" maxlength="280" autocomplete="off" placeholder="Say something to ${esc(c.name)}…" aria-label="What you say"><button class="primary" type="submit">Say</button></form>
    <div class="tk-quick">
      <button data-say="greet">👋 Greet</button><button data-say="name">🙋 Your name?</button><button data-say="introduce" title="${me ? `Tell them you are ${esc(me.name)}` : 'Tell them your name: type it'}">🤝 Give your name</button><button data-say="doing">🔨 What are you doing?</button><button data-say="family">👪 Your family?</button><button data-say="worries">😟 What troubles you?</button>
      <button data-say="ask">💭 What is on your mind?</button><button data-say="recall">🕯️ What do you remember?</button><button data-say="dream">🌠 What do you want?</button>
    </div>
    <div class="tk-rows">
      <label>Ask about <select id="tk-topic">${subj.map((t) => `<option value="${t}">${esc(TOPIC[t].noun)}</option>`).join('')}</select><button data-say="ask-topic">Ask</button><button data-say="experience" title="Tell them you have been through it too">Share your own</button></label>
      <label>Tell them that <select id="tk-idea">${subj.map((t) => `<optgroup label="${esc(capital(TOPIC[t].noun))}">${TOPIC[t].hyps.map((x) => `<option value="${t}.${x.id}">${esc(x.txt)}</option>`).join('')}</optgroup>`).join('')}</select><button data-say="advise">Advise</button><button data-say="teach">Teach</button><button data-say="debate">Argue</button></label>
      <label>Ask them to <select id="tk-plan">${PLANS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><button data-say="request">Ask it</button></label>
      ${people.length ? `<label>Ask about <select id="tk-who">${knownTo.length ? `<optgroup label="People they know">${knownTo.map((x) => `<option value="${x}">${esc(nameOf(w, x))}</option>`).join('')}</optgroup>` : ''}${others.length ? `<optgroup label="Others of the town">${others.map((x) => `<option value="${x}">${esc(nameOf(w, x))}</option>`).join('')}</optgroup>` : ''}</select><button data-say="opinion">Ask</button></label>` : ''}
    </div>`}
    <p class="muted small">They answer from what they know and believe, and may refuse, doubt or mishear you. They will remember what you said.${h.meet ? ' The town waits while you talk. Esc: walk on.' : ''}</p>`, `talkbox keep player${h.meet ? ' meet pausing' : ''}`);
  const log = m.querySelector('#tk-log') as HTMLElement;
  const trust = () => { const t = trustOf(w, mindOf(w, id)!, from); (m.querySelector('#tk-trust') as HTMLElement).textContent = t > 0.65 ? 'They trust you.' : t > 0.42 ? 'They are open to you.' : t > 0.22 ? 'They are wary of you.' : 'They do not trust you.'; };
  trust();
  let waiting = false, last = '';
  // an answer has come to something said freely, or will not come: then the rules answer instead
  const heard = (e: Event) => {
    if (!m.isConnected) { document.removeEventListener('mind-turn', heard); return; }
    const { conv, failed } = (e as CustomEvent<{ conv: Conversation; failed: boolean }>).detail;
    if (conv.b !== id || conv.a !== from || !waiting) return;
    waiting = false; m.classList.remove('thinking');
    if (failed) put(parseSay(w, from, id, last)); else { refreshTurn(w, conv); trust(); }
    log.scrollTop = log.scrollHeight;
  };
  document.addEventListener('mind-turn', heard);
  const put = (s: Say) => {
    const r = h.say(s);
    if (!m.isConnected) return;
    log.querySelector(':scope > p.muted')?.remove();
    log.insertAdjacentHTML('beforeend', r.conv ? bubble(r.conv) : `<p class="warn">${esc(r.why ?? 'Nothing came of it.')}</p>`);
    while (log.children.length > 14) log.firstElementChild!.remove();
    log.scrollTop = log.scrollHeight;
    trust();
    if (r.conv) h.after?.(r.conv);
  };
  m.querySelector('#tk-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = m.querySelector('#tk-txt') as HTMLInputElement, txt = inp.value.trim();
    if (!txt || waiting) return;
    inp.value = '';
    // a name given is a fact to keep, not words to answer freely: the rules take it in every case
    const told = parseSay(w, from, id, txt);
    if (told.act === 'introduce') { put(told); return; }
    if (h.free) {
      const r = h.free(txt);
      if (!r.ok || !r.conv) { log.insertAdjacentHTML('beforeend', `<p class="warn">${esc(r.why ?? 'Nothing came of it.')}</p>`); log.scrollTop = log.scrollHeight; return; }
      log.querySelector(':scope > p.muted')?.remove();
      if (!log.querySelector(`[data-turn="${r.conv.id}"]`)) log.insertAdjacentHTML('beforeend', bubble(r.conv)); else refreshTurn(w, r.conv);
      log.scrollTop = log.scrollHeight;
      waiting = true; m.classList.add('thinking'); last = txt;
      return;
    }
    if (!h.understand) { put(parseSay(w, from, id, txt)); return; }
    waiting = true; m.classList.add('thinking');
    try { put(await h.understand(from, id, txt)); } finally { waiting = false; m.classList.remove('thinking'); }
  });
  const val = (q: string) => (m.querySelector(q) as HTMLSelectElement).value;
  m.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-say]') as HTMLElement | null;
    if (!b || waiting) return;
    e.preventDefault();
    const k = b.dataset.say!;
    if (k === 'ask-topic') put({ from, to: id, act: 'ask', topic: val('#tk-topic') as Topic });
    else if (k === 'experience') put({ from, to: id, act: 'experience', topic: val('#tk-topic') as Topic });
    else if (k === 'advise' || k === 'teach' || k === 'debate') put({ from, to: id, act: k, idea: val('#tk-idea') });
    else if (k === 'request') put({ from, to: id, act: 'request', plan: val('#tk-plan') as IntentKind });
    else if (k === 'opinion') put({ from, to: id, act: 'opinion', who: +val('#tk-who') });
    else if (k === 'introduce') {
      // one living in the world gives their own name; a traveller or a voice types the one they choose
      if (me) put({ from, to: id, act: 'introduce', name: me.name });
      else { const inp = m.querySelector('#tk-txt') as HTMLInputElement; inp.value = 'My name is '; inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    }
    else put({ from, to: id, act: k as SayAct });
  });
  setTimeout(() => (m.querySelector('#tk-txt') as HTMLInputElement | null)?.focus(), 0);
}
/** Better words have come for an exchange still on screen. */
export function refreshTurn(w: World, v: Conversation) { const t = document.querySelector(`[data-turn="${v.id}"]`); if (t) t.innerHTML = transcript(w, v); }

// ─── ideas, stories and writings, in the History dialog ──────────────────────
const lineHtml = (w: World, M: MindState, l: Lore) => { const L = lineage(w, M, l); const cut = L.length > 26 ? [...L.slice(0, 10), { t: -1, txt: `… ${L.length - 24} more tellings …` }, ...L.slice(-14)] : L; return `<ol class="lineage">${cut.map((x) => `<li>${x.t < 0 ? '' : `<span class="muted">${w.dateStr(x.t)}</span> `}${esc(x.txt)}</li>`).join('')}</ol>`; };

export function ideasTab(w: World, focus?: string): string {
  const M = w.ext.mind;
  if (!M) return '<p class="muted">No community in this world thinks for itself. Select a settlement and wake its minds, or begin a new world with “The Living Mind”.</p>';
  const ideas = M.lore.filter((l) => l.k === 'idea' && l.parent === undefined).map((l) => ({ l, H: holders(M, l.key) })).sort((a, b) => b.H.length - a.H.length || b.l.told - a.l.told);
  const kinds: [string, string][] = [['nature', 'How the world works'], ['faith', 'Faith'], ['politics', 'How to live together'], ['thought', 'Wisdom and custom']];
  const row = ({ l, H }: { l: Lore; H: Mind[] }) => {
    const h = HYP.get(l.key)!.h, vs = M.lore.filter((x) => x.parent === l.id);
    if (focus === l.key) open.add(`id${l.id}`);
    const state = l.faded !== undefined ? '<span class="chip">passed away</span>' : l.rose !== undefined ? `<span class="chip good">${esc(capital(l.school!))}</span>` : H.length ? '' : '<span class="chip">held by no one now</span>';
    return `<li id="idea-${esc(l.key.replace('.', '-'))}">${fold(`id${l.id}`, `${TOPIC[l.topic].icon} <b>${esc(capital(l.txt))}</b> ${state}<div class="small muted">${H.length} hold it · told ${l.told} time${l.told === 1 ? '' : 's'} · ${l.by === ELDERS ? 'handed down from before memory' : `begun by ${esc(nameOf(w, l.by))}, ${w.dateStr(l.t)}`}${l.proof ? ` · borne out ${l.proof}×` : ''}${l.against ? ` · failed ${l.against}×` : ''}</div>`,
      `<div class="idea-body">${H.length ? `<p>Held by ${H.map((m) => who(w, m.id)).join(', ')}.</p>` : ''}${l.also?.length ? `<p>${l.also.slice(0, 8).map((x) => who(w, x)).join(', ')} came to it on their own.</p>` : ''}${vs.length ? `<p>As some understood it: ${vs.map((v) => `“${esc(v.txt)}” (${who(w, v.by)})`).join('; ')}.</p>` : ''}${h.tech && l.proof ? `<p class="muted small">Tested knowledge like this can shorten the road to a discovery the people are already seeking. It is never the discovery itself.</p>` : ''}${lineHtml(w, M, l)}</div>`)}</li>`;
  };
  const own = ownIdeas(w);
  const tales = M.lore.filter((l) => l.k === 'event' && l.parent !== undefined).slice(-40).reverse();
  const spread = M.lore.filter((l) => l.k === 'event' && l.told >= 3 && l.parent === undefined).sort((a, b) => b.told - a.told).slice(0, 12);
  const docs = M.docs.slice().reverse();
  const quarrels = w.chronicle.filter((e) => e.mind && /is divided over/.test(e.txt)).slice(-8).reverse();
  return `<p class="muted small">What the people of ${esc(w.sById.get(M.set)?.name ?? 'the town')} have thought, told and written: where each thing began, who carried it, and how it changed on the way.${M.cut ? ' The earliest outside words have dropped out of the record.' : ''}</p>
    <div class="cols2"><div>${own}${kinds.map(([k, t]) => { const L = ideas.filter((x) => HYP.get(x.l.key)!.h.kind === k); return L.length ? sec(t, `<ul class="list ideas">${L.map(row).join('')}</ul>`, L.length) : ''; }).join('')}</div>
    <div>${quarrels.length ? sec('Quarrels of belief', `<ul class="list">${quarrels.map((e) => `<li><span class="muted">Y${Math.floor(e.t / DAYS_PER_YEAR) + 1}</span> ${esc(e.txt)}</li>`).join('')}</ul>`) : ''}
    ${sec('Writings', docs.length ? `<ul class="list docs">${docs.map((d) => `<li>${fold(`dc${d.id}`, `${d.k === 'journal' ? '📓' : '📜'} <b>${esc(d.title)}</b> <span class="muted">${esc(d.nm)}, ${w.dateStr(d.t)}</span>${d.voice === 'model' ? ` ${BY}` : ''}`, `<blockquote class="page">${esc(d.txt)}</blockquote><p class="small muted">${d.read.length ? `Read by ${d.read.map((x) => who(w, x)).join(', ')}.` : 'No one has read it yet.'}</p>`)}</li>`).join('')}</ul>` : '<p class="muted">Nothing yet. People write once their people have discovered writing, which can take generations; a world begun in the Iron Age already knows it.</p>', docs.length)}
    ${sec('Stories that changed in the telling', tales.length ? `<ul class="list">${tales.map((l) => { const p = loreOf(M, l.parent!); return `<li>“${esc(capital(plain(l)))}”<div class="small muted">${p ? `At first: “${esc(capital(plain(p)))}”. ` : ''}${{ blame: 'Blame was added', omen: 'An omen was added', swell: 'It grew', gloss: 'It was understood anew' }[l.twist ?? 'swell']} by ${who(w, l.by)}; told ${l.told}×.</div></li>`; }).join('')}</ul>` : '<p class="muted">No story has bent yet.</p>', tales.length)}
    ${spread.length ? sec('News that went furthest', `<ul class="list ideas">${spread.map((l) => `<li>${fold(`nw${l.id}`, `${esc(capital(plain(l)))} <span class="muted small">told ${l.told}×</span>`, lineHtml(w, M, l))}</li>`).join('')}</ul>`) : ''}</div></div>`;
}

// ─── speech above the map ────────────────────────────────────────────────────
interface Bubble { v: Conversation; el: HTMLElement; i: number; until: number; live?: boolean }
/** Shows a few talks as they happen, when the camera is close enough to see who is speaking. */
export class Speech {
  private box: HTMLElement;
  private on: Bubble[] = [];
  private seen = 0;
  enabled = true;
  constructor(host: HTMLElement) { this.box = el('div'); this.box.id = 'speech'; this.box.setAttribute('aria-hidden', 'true'); host.appendChild(this.box); }
  reset(w?: World) { this.on = []; this.box.innerHTML = ''; this.seen = w?.ext.mind?.convs.at(-1)?.id ?? 0; }

  frame(w: World, r: Renderer, now: number, follow: ReadonlySet<number>, speed: number) {
    const M = w.ext.mind;
    if (!M) return;
    const close = this.enabled && r.cam.zoom >= 9 && (speed <= 3 || speed === 6);
    if (close) for (const v of M.convs.slice(-20)) if (v.live && v.lines.length && this.on.length < 3 && !this.on.some((o) => o.v === v)) { const b = el('div', 'bubble'); this.box.appendChild(b); this.on.push({ v, el: b, i: v.lines.length - 2, until: 0, live: true }); }
    const last = M.convs.at(-1)?.id ?? 0;
    if (close && last > this.seen) {
      const fresh = M.convs.filter((v) => v.id > this.seen && v.kind !== 'player' && v.kind !== 'own' && v.lines.length > 1).sort((a, b) => Number(follow.has(b.a) || follow.has(b.b)) - Number(follow.has(a.a) || follow.has(a.b)) || b.sig - a.sig);
      for (const v of fresh) {
        if (this.on.length >= 2) break;
        const p = r.toScreen(v.x, v.y);
        if (p.x < 60 || p.y < 90 || p.x > r.viewW - 60 || p.y > r.viewH - 20) continue;
        if (this.on.some((o) => { const q = r.toScreen(o.v.x, o.v.y); return Math.abs(q.x - p.x) < 300 && Math.abs(q.y - p.y) < 170; })) continue;
        const b = el('div', 'bubble');
        this.box.appendChild(b);
        this.on.push({ v, el: b, i: -1, until: 0 });
      }
    }
    this.seen = Math.max(this.seen, last);
    for (const b of this.on.slice()) {
      if (now > b.until) {
        if (b.live && close && b.i === b.v.lines.length - 1 && b.v.live) { b.until = now + 250; b.i--; } // the next line has not been said yet
        b.i++;
        if (b.i >= b.v.lines.length || !close) { b.el.remove(); this.on.splice(this.on.indexOf(b), 1); continue; }
        const l = b.v.lines[b.i];
        if (b.until > now && b.el.dataset.line === String(b.i)) continue;
        b.el.dataset.line = String(b.i);
        b.until = now + 1400 + Math.min(3600, l.txt.length * 32);
        b.el.innerHTML = `<b>${esc(nameOf(w, l.who))}</b> ${esc(l.txt)}`;
        b.el.classList.toggle('other', l.who === b.v.b);
        b.el.dataset.conv = String(b.v.id);
      }
      const c = w.cById.get(b.v.lines[b.i].who), p = r.toScreen(c?._rx ?? b.v.x, c?._ry ?? b.v.y);
      // two people stand close together: each one's words lean to their own side
      const side = b.v.lines[b.i].who === b.v.b ? 14 : -14;
      b.el.style.transform = `translate(${Math.round(Math.max(130, Math.min(r.viewW - 130, p.x + side)))}px, ${Math.round(Math.max(70, p.y - 16))}px) translate(-50%, -100%)`;
    }
  }
}

