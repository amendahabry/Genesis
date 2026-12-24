// ─── The Awakening: the archive of a town's inner life ───────────────────────
// One place to look at what the thinking people of a town think, ask, hold, make and
// say: live thoughts and what set them off, talks under way (which can be read aloud by
// the browser's own voices), the questions they carry, how ideas began and spread, the
// works they made, the circles they formed, and each person's life of the mind, with a
// way to speak to them. It only reads; speaking goes through the talk dialog.
//
// What is shown are words made by a language model or by the simulation's rules from the
// simulation's records. They are not evidence that anyone is conscious.

import { talkers } from '../sim/mind/types';
import type { World } from '../sim/world';
import { DAYS_PER_YEAR, type Citizen } from '../sim/types';
import type { Conversation, Mind, MindState, Own } from '../sim/mind/types';
import { mindOf, nameOf } from '../sim/mind/mind';
import { BENT } from '../sim/mind/awaken';
import { SORT_TEXT, sortOf } from '../sim/mind/ponder';
import { WORK_TEXT, type Work } from '../sim/mind/works';
import { circlesOf } from '../sim/mind/circles';
import { psyText, shiftsText } from '../sim/mind/psyche';
import { aimsText } from '../sim/mind/ambitions';
import { tieText } from '../sim/mind/bonds';
import { openModal } from './modals';
import { citLink, esc, portrait } from './dom';

export type ArchiveTab = 'thoughts' | 'talks' | 'questions' | 'ideas' | 'library' | 'circles' | 'people';
const TABS: [ArchiveTab, string][] = [['thoughts', '💭 Thoughts'], ['talks', '💬 Talks'], ['questions', '❓ Questions'], ['ideas', '💡 Ideas'], ['library', '📜 Works'], ['circles', '⭕ Circles'], ['people', '🧑 People']];
export interface ArchiveHost { w: World; ask: (id: number) => void; /** each person's own voice, when the local voice server runs */ voices?: { replay(w: World, v: Conversation): void; usable(): Promise<boolean>; stop(): void } }

const when = (w: World, t: number) => { const d = w.tick - t; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 30 ? `${d} days ago` : `Year ${Math.floor(t / DAYS_PER_YEAR) + 1}, ${['spring', 'summer', 'autumn', 'winter'][Math.floor((t % DAYS_PER_YEAR) / 30)]}`; };
const who = (w: World, id: number) => (w.cById.has(id) || w.archive.has(id) ? citLink(w, id, nameOf(w, id)) : esc(nameOf(w, id)));
const face = (w: World, id: number, n = 26) => { const c = w.cById.get(id) ?? w.archive.get(id); return c ? portrait(w, c as Citizen, n) : ''; };
const by = (x: { by: 'rules' | 'model' }) => `<span class="src-badge ${x.by}" title="${x.by === 'model' ? 'Put into words by the language model, from this person’s records' : 'Made by the simulation’s rules, from this person’s records'}">${x.by === 'model' ? 'model' : 'rules'}</span>`;
const match = (q: string, ...s: (string | undefined)[]) => !q || s.some((x) => x?.toLowerCase().includes(q.toLowerCase()));

function thoughts(w: World, M: MindState, q: string): string {
  const F = M.feed.filter((f) => f.k !== 'intent' && f.k !== 'result' && match(q, f.txt, nameOf(w, f.who))).slice(-80).reverse();
  return F.length ? `<ul class="arch-list">${F.map((f) => `<li>${face(w, f.who)}<div><div>${who(w, f.who)} <span class="muted small">${when(w, f.t)} · ${f.k}</span> ${by(f)}</div><div>${esc(f.txt)}</div>${f.basis?.length ? `<div class="small muted">from: ${f.basis.map((b) => esc(b.txt)).join(' · ')}</div>` : ''}</div></li>`).join('')}</ul>` : '<p class="muted">Nothing yet.</p>';
}

function talks(w: World, M: MindState, q: string): string {
  const live = M.convs.filter((v) => v.live), done = M.convs.filter((v) => !v.live && v.lines.length > 1 && v.kind !== 'smalltalk' && match(q, v.subj, v.why, ...v.lines.map((l) => l.txt), nameOf(w, v.a), nameOf(w, v.b))).slice(-25).reverse();
  const one = (v: Conversation) => {
    const place = w.sById.get(w.cById.get(v.a)?.home ?? w.cById.get(v.b)?.home ?? -1)?.name ?? '';
    return `<div class="arch-talk${v.live ? ' live' : ''}"><div class="row gap">${talkers(v).filter((x) => x > 0).map((x) => face(w, x, 30)).join('')}<div><b>${talkers(v).map((x) => (x > 0 ? who(w, x) : esc(nameOf(w, x)))).join(' and ')}</b>${v.subj ? `, on ${esc(v.subj)}` : ''}<div class="small muted">${v.live ? '● now' : when(w, v.t)}${place ? ` · ${esc(place)}` : ''}${v.fin ? ` · ${esc(v.fin)}` : ''}</div></div><button class="ghost small" data-speak="${v.id}" title="Read it aloud with the browser’s own voices">🔊</button></div>
      <div class="small muted">${esc(v.why.slice(0, 200))}</div>${v.lines.map((l) => `<p><b>${esc(nameOf(w, l.who).split(' ')[0])}</b>: ${esc(l.txt)}</p>`).join('')}</div>`;
  };
  return `${live.length ? `<h4>Under way</h4>${live.map(one).join('')}` : '<p class="muted small">No one is talking just now.</p>'}<h4>Lately</h4>${done.map(one).join('') || '<p class="muted">None yet.</p>'}`;
}

/** Everyone who holds an answer to a question, by its subject. */
const answers = (w: World, M: MindState, subj: string) => (M.own ?? []).filter((o) => o.k === 'view' && o.subj === subj).map((o) => ({ o, holders: M.minds.filter((m) => m.views?.some((v) => v.i === o.id && v.c > 0.5)).map((m) => m.id) }));

function questions(w: World, M: MindState, q: string): string {
  const Q = (M.own ?? []).filter((o) => o.k === 'ask' && match(q, o.txt, o.subj, nameOf(w, o.by))).slice().reverse();
  if (!Q.length) return '<p class="muted">No one has asked anything of their own yet.</p>';
  return `<p class="small muted">${Q.length} questions people came to themselves. The simulation does not hold the answers; most have none that anyone here could find.</p><ul class="arch-list">${Q.slice(0, 80).map((o) => {
    const A = answers(w, M, o.subj).filter((a) => a.holders.length);
    const askers = M.minds.filter((m) => m.asks?.includes(o.id)).map((m) => m.id);
    return `<li>${face(w, o.by)}<div><div><b>${esc(o.txt)}</b></div><div class="small muted">${who(w, o.by)} · ${when(w, o.t)}${o.basis[0] ? ` · from: ${esc(o.basis[0].txt.slice(0, 120))}` : ''}${askers.length > 1 ? ` · carried by ${askers.length}` : ''}</div>${A.length ? `<div class="small">${A.map((a) => `<div>• ${esc(a.o.txt)} <span class="muted">(${esc(SORT_TEXT[sortOf(a.o.txt)])}; held by ${a.holders.map((h) => who(w, h)).join(', ')})</span></div>`).join('')}</div>` : '<div class="small muted">No one holds an answer.</div>'}</div></li>`;
  }).join('')}</ul>`;
}

function ideas(w: World, M: MindState, q: string): string {
  const V = (M.own ?? []).filter((o) => o.k === 'view' && match(q, o.txt, o.subj, nameOf(w, o.by)));
  const subj = new Map<string, Own[]>();
  for (const o of V) { const L = subj.get(o.subj) ?? []; L.push(o); subj.set(o.subj, L); }
  const rows = [...subj].map(([s, L]) => ({ s, L, n: L.reduce((a, o) => a + M.minds.filter((m) => m.views?.some((v) => v.i === o.id)).length, 0) })).sort((a, b) => b.n - a.n || b.L.length - a.L.length).slice(0, 40);
  if (!rows.length) return '<p class="muted">No ideas of their own yet.</p>';
  return `<p class="small muted">Ideas people came to themselves, by what they are about: where each began, who holds it now, and how it travelled. ${Object.entries(SORT_TEXT).map(([, t]) => esc(t)).join(' · ')}.</p>${rows.map(({ s, L }) => `<div class="arch-idea"><h4>${esc(s)}</h4>${L.map((o) => {
    const hold = M.minds.filter((m) => m.views?.some((v) => v.i === o.id && v.c > 0.5)).map((m) => m.id), doubt = M.minds.filter((m) => m.views?.some((v) => v.i === o.id && v.c < 0.35)).map((m) => m.id);
    return `<div class="arch-row"><div>${esc(o.txt)} <span class="tag">${esc(SORT_TEXT[sortOf(o.txt)])}</span></div><div class="small muted">first thought by ${who(w, o.by)}, ${when(w, o.t)}${o.pass.length ? `; passed on ${o.pass.length} times` : ''}${hold.length ? `; held by ${hold.map((h) => who(w, h)).join(', ')}` : ''}${doubt.length ? `; doubted by ${doubt.map((h) => who(w, h)).join(', ')}` : ''}</div></div>`;
  }).join('')}</div>`).join('')}`;
}

function library(w: World, M: MindState, q: string, kind: string): string {
  const W = (M.works ?? []).filter((x) => (!kind || x.k === kind) && match(q, x.title, x.txt, x.nm)).slice().reverse();
  const kinds = [...new Set((M.works ?? []).map((x) => x.k))];
  const one = (x: Work) => `<div class="arch-work${x.lost !== undefined ? ' lost' : ''}"><div><b>“${esc(x.title)}”</b> <span class="muted small">${esc(WORK_TEXT[x.k])} by ${who(w, x.by)}${w.cById.has(x.by) ? '' : ' (dead)'}, ${when(w, x.t)}</span> ${by({ by: x.voice })}</div>
    <div class="work-txt">${esc(x.txt).replace(/ \/ |\n/g, '<br>')}</div>
    <div class="small muted">${x.lost !== undefined ? `Lost ${when(w, x.lost)}: no one is left who knew it.` : x.written ? 'Written down.' : `Carried by ${x.knows.length}: ${x.knows.slice(0, 8).map(([k]) => who(w, k)).join(', ')}.`}${x.heard ? ` ${x.k === 'song' ? 'Sung' : 'Told'} ${x.heard} times.` : ''}</div>
    ${x.takes.length ? `<div class="small">${x.takes.slice(0, 4).map(([o, t]) => `${who(w, o)}: ${esc(t)}`).join('<br>')}</div>` : ''}</div>`;
  return `<div class="row gap small"><span class="muted">Kind:</span> <button class="chip${kind ? '' : ' on'}" data-akind="">all</button>${kinds.map((k) => `<button class="chip${kind === k ? ' on' : ''}" data-akind="${k}">${esc(WORK_TEXT[k])}</button>`).join('')}</div>${W.slice(0, 60).map(one).join('') || '<p class="muted">Nothing made yet.</p>'}`;
}

function circles(w: World, M: MindState): string {
  const C = circlesOf(M).slice().reverse();
  return C.length ? C.map((x) => `<div class="arch-work${x.ended !== undefined ? ' lost' : ''}"><b>${esc(x.name)}</b> <span class="muted small">${esc(BENT[x.k].name)} · since ${when(w, x.t)}${x.from !== undefined ? ' · broke away from an older circle' : ''}${x.ended !== undefined ? ` · ended ${when(w, x.ended)}: ${esc(x.endWhy ?? '')}` : ''}</span>
    <div>${x.members.map((id) => `${face(w, id, 22)} ${who(w, id)}${id === x.lead ? ' <span class="muted small">(at its heart)</span>' : ''}`).join(' · ')}</div>
    <div class="small muted">Met ${x.met.length} times lately.${x.held ? ` They hold that ${esc(x.held.replace(/^[A-Z]/, (s) => s.toLowerCase()))}` : ''}</div>
    ${x.left.length ? `<div class="small muted">Left: ${x.left.map(([id, t, y]) => `${who(w, id)} (${esc(y)}, ${when(w, t)})`).join('; ')}</div>` : ''}</div>`).join('') : '<p class="muted">No circles have formed. They form when the same people keep pursuing what draws them together.</p>';
}

function people(w: World, M: MindState, sel: number | undefined): string {
  const awake = M.minds.filter((m) => m.awake && w.cById.has(m.id));
  const m = (sel !== undefined && mindOf(w, sel)) || awake[0];
  if (!m) return '<p class="muted">No one here thinks yet.</p>';
  const c = w.cById.get(m.id);
  const views = (m.views ?? []).map((v) => ({ v, o: (M.own ?? []).find((o) => o.id === v.i) })).filter((x) => x.o).sort((a, b) => b.v.c - a.v.c);
  const asks = (m.asks ?? []).map((id) => (M.own ?? []).find((o) => o.id === id)).filter((o): o is Own => !!o);
  const B = (m.bents ?? []).filter((b) => b.since !== undefined).sort((a, b) => (a.lost !== undefined ? 1 : 0) - (b.lost !== undefined ? 1 : 0) || b.v - a.v);
  const W = (M.works ?? []).filter((x) => x.by === m.id), C = circlesOf(M, m.id);
  const ties = Object.entries(m.soc).filter(([, S]) => S.st).slice(0, 8);
  return `<div class="row gap small"><label>Person <select data-aperson>${awake.map((x) => `<option value="${x.id}"${x === m ? ' selected' : ''}>${esc(nameOf(w, x.id))}</option>`).join('')}</select></label>${c ? `<button class="primary small" data-aask="${m.id}">🗣 Speak with ${esc(c.name)}</button>` : ''}</div>
    <div class="row gap">${face(w, m.id, 56)}<div><h3>${who(w, m.id)}</h3><div class="small muted">${c ? `${Math.floor(w.ageOf(c))}, ${esc(c.prof)}` : 'no longer living'}</div>${m.psy ? `<div class="small">${esc(psyText(m.psy, true))}</div>` : ''}</div></div>
    <h4>What draws them</h4>${B.length ? `<ul class="small">${B.map((b) => `<li>${b.lost !== undefined ? '<s>' : ''}${esc(BENT[b.k].name)}${b.lost !== undefined ? '</s>' : ''} <span class="muted">since ${when(w, b.since!)}${b.lost !== undefined ? `, faded ${when(w, b.lost)}` : ''}${b.focus ? `; it began with: ${esc(b.focus)}` : ''}</span></li>`).join('')}</ul>` : '<p class="small muted">Nothing in particular yet.</p>'}
    <h4>What they hold</h4>${views.length ? `<ul class="small">${views.slice(0, 10).map(({ v, o }) => `<li>${v.c > 0.6 ? 'Believes' : v.c > 0.35 ? 'Half believes' : 'Doubts'}: ${esc(o!.txt)} <span class="tag">${esc(SORT_TEXT[sortOf(o!.txt)])}</span></li>`).join('')}</ul>` : '<p class="small muted">No ideas of their own yet.</p>'}
    <h4>What they ask</h4>${asks.length ? `<ul class="small">${asks.map((o) => `<li>${esc(o.txt)} <span class="muted">${when(w, o.t)}</span></li>`).join('')}</ul>` : '<p class="small muted">No questions of their own yet.</p>'}
    ${m.aims ? `<h4>What they want</h4><p class="small">${esc(aimsText(m))}</p>` : ''}
    ${m.psy ? `<h4>How they have changed</h4><ul class="small">${shiftsText(m.psy, 5).map((x) => `<li>${esc(x)}</li>`).join('') || '<li class="muted">Not yet.</li>'}</ul>` : ''}
    ${C.length ? `<h4>Circles</h4><p class="small">${C.map((x) => `${esc(x.name)}${x.members.includes(m.id) ? '' : ' (left)'}`).join(' · ')}</p>` : ''}
    ${W.length ? `<h4>What they made</h4><ul class="small">${W.map((x) => `<li>“${esc(x.title)}”, ${esc(WORK_TEXT[x.k])}, ${when(w, x.t)}${x.lost !== undefined ? ' (lost)' : ''}</li>`).join('')}</ul>` : ''}
    ${c && ties.length ? `<h4>Who they are to them</h4><ul class="small">${ties.map(([o]) => `<li>${who(w, +o)}: ${esc(tieText(w, m, c, +o))}</li>`).join('')}</ul>` : ''}`;
}

/** Read a talk aloud with the browser's own speech, one voice per speaker. Nothing leaves the machine. */
function speak(w: World, v: Conversation) {
  const S = window.speechSynthesis;
  if (!S) return;
  S.cancel();
  const voices = S.getVoices().filter((x) => /^en/i.test(x.lang));
  const pick = new Map<number, SpeechSynthesisVoice | undefined>();
  talkers(v).forEach((id, i) => { pick.set(id, voices[(i * 3 + Math.abs(id)) % Math.max(1, voices.length)]); });
  for (const l of v.lines) {
    const u = new SpeechSynthesisUtterance(l.txt);
    const vc = pick.get(l.who); if (vc) u.voice = vc;
    const c = w.cById.get(l.who); u.pitch = c ? (c.sex ? 0.85 : 1.15) : 1; u.rate = 0.95;
    S.speak(u);
  }
}

/** Open the archive. It keeps itself up to date while open. */
export function archiveDialog(h: ArchiveHost, tab: ArchiveTab = 'thoughts') {
  const st = { tab, q: '', kind: '', person: undefined as number | undefined };
  const M0 = h.w.ext.mind;
  if (!M0) return;
  const m = openModal('🕯 The archive of minds', `<p class="small muted">What the thinking people here think, ask, hold, make and say. Their words are made by a language model or by the simulation’s rules, from what the simulation records of each person’s life; they are not evidence that anyone is conscious.</p>
    <div class="tabs arch-tabs">${TABS.map(([k, l]) => `<button class="tab" data-atab="${k}">${l}</button>`).join('')}</div>
    <input class="arch-q" type="search" placeholder="Search…" aria-label="Search the archive">
    <div class="arch-body" aria-live="polite"></div>`, 'archive keep wide');
  const body = m.querySelector('.arch-body') as HTMLElement, qi = m.querySelector('.arch-q') as HTMLInputElement;
  const draw = () => {
    const w = h.w, M = w.ext.mind;
    if (!M) return;
    for (const b of m.querySelectorAll<HTMLElement>('[data-atab]')) b.classList.toggle('on', b.dataset.atab === st.tab);
    qi.style.display = st.tab === 'circles' || st.tab === 'people' ? 'none' : '';
    const html = st.tab === 'thoughts' ? thoughts(w, M, st.q) : st.tab === 'talks' ? talks(w, M, st.q) : st.tab === 'questions' ? questions(w, M, st.q) : st.tab === 'ideas' ? ideas(w, M, st.q) : st.tab === 'library' ? library(w, M, st.q, st.kind) : st.tab === 'circles' ? circles(w, M) : people(w, M, st.person);
    if (body.dataset.html !== html) { const y = body.scrollTop; body.innerHTML = html; body.dataset.html = html; body.scrollTop = y; }
  };
  m.addEventListener('click', (e) => {
    const t = e.target as HTMLElement, x = t.closest('[data-atab],[data-akind],[data-aask],[data-speak]') as HTMLElement | null;
    if (!x) return;
    if (x.dataset.atab) { st.tab = x.dataset.atab as ArchiveTab; body.scrollTop = 0; }
    else if (x.dataset.akind !== undefined) st.kind = x.dataset.akind;
    else if (x.dataset.aask) { h.ask(+x.dataset.aask); return; }
    else if (x.dataset.speak) { const v = h.w.ext.mind?.convs.find((y) => y.id === +x.dataset.speak!); if (v) void (async () => { if (h.voices && (await h.voices.usable())) h.voices.replay(h.w, v); else speak(h.w, v); })(); return; }
    draw();
  });
  m.addEventListener('change', (e) => { const s = (e.target as HTMLElement).closest('[data-aperson]') as HTMLSelectElement | null; if (s) { st.person = +s.value; draw(); } });
  qi.addEventListener('input', () => { st.q = qi.value.trim(); draw(); });
  draw();
  const tick = window.setInterval(() => { if (!document.body.contains(m)) { window.clearInterval(tick); window.speechSynthesis?.cancel(); h.voices?.stop(); return; } draw(); }, 2000);
}
