// ─── Independent minds on screen ─────────────────────────────────────────────
// A person's day by the hour, what a thought came from, how far they hold each view
// and what moved them, the trials they run, talks as they unfold, and each day's most
// telling conversations. It only reads: nothing here changes the world.

import { BENT, heldBents } from '../sim/mind/awaken';
import type { World } from '../sim/world';
import type { Citizen } from '../sim/types';
import { DAYS_PER_YEAR } from '../sim/types';
import { ACT_TEXT, GAUGE_TEXT, slotAt, trialText } from '../sim/mind/life';
import { ownOf } from '../sim/mind/own';
import { loreOf, nameOf } from '../sim/mind/mind';
import { capital } from '../sim/mind/words';
import type { Activity, Basis, Conversation, Mind, MindState, Slot, Trial } from '../sim/mind/types';
import { citLink, esc } from './dom';
import { bondsOf } from '../sim/mind/bonds';
import { psyOf, psyText, shiftsText } from '../sim/mind/psyche';
import { AIM_TEXT, stepOf } from '../sim/mind/ambitions';
import { pledgesOf, secretsKnown, secretsOf } from '../sim/mind/pledges';
import { network, stories } from '../sim/mind/society';

/**
 * At the live pace a day is played through. Most of it is spent on the waking hours:
 * nine tenths of the time runs from five in the morning to half past ten at night.
 */
export const hourOf = (part: number): number => { const p = Math.max(0, Math.min(1, part)); return p < 0.9 ? 5 + (p / 0.9) * 17.5 : (22.5 + ((p - 0.9) / 0.1) * 6.5) % 24; };
export const clockText = (h: number) => { const m = Math.floor((h % 1) * 6) * 10; return `${String(Math.floor(h)).padStart(2, '0')}:${String(m).padStart(2, '0')}`; };

const ICON: Record<Slot['k'], string> = { wake: '🌅', eat: '🍲', sleep: '🌙', work: '🛠️', family: '🏠', visit: '🚪', practice: '🎯', wander: '🥾', pray: '🙏', rest: '🪵', reflect: '💭', gaze: '✨', pursue: '🧭', teach: '🧒' };
const sec = (title: string, body: string) => `<section class="sec"><h3>${title}</h3>${body}</section>`;
const name = (w: World, id: number) => (w.cById.has(id) || w.archive.has(id) ? citLink(w, id, nameOf(w, id)) : esc(nameOf(w, id)));
const ago = (w: World, t: number) => { const d = w.tick - t; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} seasons ago`; };

/** Today, by the hour. `hour` is given only while days are being played through. */
export function dayPart(w: World, m: Mind, c: Citizen, hour?: number): string {
  const L = m.life;
  if (!L) return '';
  const S = L.day.slots;
  if (!S.length) return sec('Today', '<p class="muted small">They are away from home, and their day is not their own.</p>');
  const now = hour === undefined ? undefined : hour < S[0].h ? S[S.length - 1] : slotAt(S, hour), span = (h: number) => ((h - 5) / 19) * 100;
  const bar = S.filter((s) => s.k !== 'sleep').map((s, i) => { const end = S[i + 1]?.h ?? 22; return `<i class="dk-${s.k}" style="left:${span(s.h).toFixed(1)}%;width:${Math.max(1, span(end) - span(s.h)).toFixed(1)}%" title="${clockText(s.h)} ${esc(s.txt)}"></i>`; }).join('');
  const turns = L.turns.slice(-4).reverse();
  return sec(`Today${hour === undefined ? '' : ` <span class="muted">${clockText(hour)}</span>`}`, `${now ? `<p class="now-does">${ICON[now.k]} ${esc(c.name)} ${esc(now.txt)}.</p>` : ''}
    <div class="daybar">${bar}${hour === undefined || hour < 5 ? '' : `<u style="left:${span(hour).toFixed(1)}%"></u>`}</div>
    <ol class="daylist">${S.map((s) => `<li class="${s === now ? 'on' : ''}"><span class="muted">${clockText(s.h)}</span> ${ICON[s.k]} ${esc(capital(s.txt))}</li>`).join('')}</ol>
    ${turns.length ? `<p class="small muted">How their days have changed</p><ul class="list">${turns.map((x) => `<li>${x.more ? '▲' : '▽'} ${x.more ? 'More' : 'Less'} time for ${x.k === 'visit' && x.who !== undefined ? `seeing ${name(w, x.who)}` : esc(ACT_TEXT[x.k as Activity])}<div class="small muted">${ago(w, x.t)}, after: “${esc(x.why)}”${x.conv !== undefined ? ` · <a class="lnk" data-conv="${x.conv}">the talk</a>` : ''}</div></li>`).join('')}</ul>` : ''}`);
}

/** What a thought came from. */
export const basisList = (b?: Basis[]) => (b?.length ? `<details class="from" open><summary class="small muted">What brought this on</summary><ul class="list small">${b.map((x) => `<li>${{ e: '🕯️', b: '📜', v: '💡', n: '👁️', s: '💬' }[x.ref[0]] ?? '·'} ${esc(capital(x.txt))}</li>`).join('')}</ul></details>` : '');

/** A small line of how far something has been held over time. */
export function spark(pts: { t: number; c: number }[], now: number): string {
  if (pts.length < 2) return '';
  const t0 = pts[0].t, W = 120, H = 22, x = (t: number) => ((t - t0) / Math.max(1, now - t0)) * (W - 4) + 2, y = (c: number) => H - 2 - c * (H - 4);
  let d = `M${x(pts[0].t).toFixed(1)} ${y(pts[0].c).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) d += `H${x(pts[i].t).toFixed(1)}V${y(pts[i].c).toFixed(1)}`;
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="from ${Math.round(pts[0].c * 100)} to ${Math.round(pts[pts.length - 1].c * 100)} in a hundred"><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}"/><path d="${d}H${W - 2}"/></svg>`;
}
/** How far a common belief has been held, from what was noted day by day. */
export const traceOf = (w: World, m: Mind, lore: number) => spark((m.trace ?? []).filter((x) => x[0] === lore).map((x) => ({ t: x[1], c: x[2] })), w.tick);

const held = (c: number) => (c > 0.8 ? 'sure of it' : c > 0.55 ? 'believes it' : c > 0.35 ? 'half believes it' : c > 0.15 ? 'doubts it' : 'has let it go');
/** Views, questions and trials that are in no catalogue. */
export function ownPart(w: World, M: MindState, m: Mind): string {
  const V = (m.views ?? []).map((v) => ({ v, o: ownOf(M, v.i) })).filter((x) => x.o).sort((a, b) => b.v.c - a.v.c), A = (m.asks ?? []).map((i) => ownOf(M, i)).filter((x) => !!x).reverse(), T = (m.trials ?? []).slice().reverse();
  const mine = (by: number) => (by === m.id ? 'their own thought' : `first said by ${name(w, by)}`);
  return `${V.length ? sec('Thinks for themselves', `<ul class="list beliefs own">${V.slice(0, 8).map(({ v, o }) => `<li class="${v.c < 0.35 ? 'no' : ''}"><div>🌱 ${esc(capital(o!.txt))}</div><div class="small muted">${held(v.c)} · ${mine(o!.by)}, ${ago(w, o!.t)}</div>${spark(v.log, w.tick)}<details><summary class="small muted">what moved them</summary><ul class="list small">${v.log.map((x, i) => `<li>${i === 0 ? '●' : x.c >= v.log[i - 1].c ? '▲' : '▽'} ${esc(capital(x.why))} <span class="muted">· ${ago(w, x.t)}</span>${x.conv !== undefined ? ` · <a class="lnk" data-conv="${x.conv}">the talk</a>` : ''}</li>`).join('')}</ul>${basisList(o!.basis)}</details></li>`).join('')}</ul>`) : ''}
  ${A.length ? sec('Has asked what no one asked', `<ul class="list qs">${A.slice(0, 5).map((o) => `<li>🌱 <i>${esc(o!.txt)}</i><div class="small muted">${mine(o!.by)}, ${ago(w, o!.t)}${o!.basis[0] ? `, from: ${esc(o!.basis[0].txt)}` : ''}</div></li>`).join('')}</ul>`) : ''}
  ${T.length ? sec('Finding out', `<ul class="list plans">${T.slice(0, 4).map((x) => trialLine(w, M, x)).join('')}</ul>`) : ''}`;
}
function trialLine(w: World, M: MindState, x: Trial): string {
  const o = ownOf(M, x.own), st = x.st === 'doing' ? 'under way' : x.st === 'dropped' ? 'given up' : x.got === x.expect ? 'as they thought' : 'not as they thought';
  return `<li class="plan ${x.st}"><b>${esc(trialText(w, x))}</b> <span class="chip">${st}</span><div class="small muted">to learn whether ${esc(o ? o.txt : 'it is so')}</div>${x.st === 'doing' ? `<span class="mt"><i style="width:${Math.min(100, Math.round(((w.tick - x.t) / x.days) * 100))}%"></i></span><div class="small muted">they expect ${x.expect === 'same' ? 'no change in' : `${x.expect} of`} ${esc(GAUGE_TEXT[x.gauge])}</div>` : ''}${x.out ? `<div class="small out">${esc(x.out)}</div>` : ''}</li>`;
}

// ─── talks under way ─────────────────────────────────────────────────────────
export const STANCE: Record<string, string> = { agree: 'agrees', unsure: 'is not sure', doubt: 'doubts it', disagree: 'disagrees' };
/** Talks going on now, above the feed. */
export function liveStrip(w: World): string {
  const L = (w.ext.mind?.convs ?? []).slice(-30).filter((v) => v.live);
  return L.map((v) => { const l = v.lines[v.lines.length - 1]; return `<button class="live-talk" data-conv="${v.id}"><span class="dot"></span><b>${esc(nameOf(w, v.a))}</b> and <b>${esc(nameOf(w, v.b))}</b>${v.c !== undefined ? ` and <b>${esc(nameOf(w, v.c))}</b>` : ''} <span class="muted">on ${esc(v.subj ?? '')}</span><i>${l ? `${esc(nameOf(w, l.who))}: ${esc(l.txt)}` : 'are about to speak…'}</i></button>`; }).join('');
}

// ─── the day's talk ──────────────────────────────────────────────────────────
/** How much there is in a conversation: what it changed, whether they differed, and whether it was about something new. */
export function worth(v: Conversation): number {
  if (v.kind === 'smalltalk' || v.lines.length < 2) return 0;
  const n = (k: string) => v.out.filter((o) => o.k === k).length;
  const odds = v.lines.filter((l) => l.act === 'disagree' || l.act === 'doubt' || l.act === 'oppose').length;
  return v.sig + Math.min(3, odds) * 0.12 + n('intent') * 0.3 + n('belief') * 0.12 + n('question') * 0.1 + (v.kind === 'own' ? 0.25 : 0) + (v.c !== undefined ? 0.1 : 0);
}
/** The most telling talks of each of the last days, newest first. */
export function digest(w: World, days = 6, each = 3): { t: number; n: number; best: Conversation[] }[] {
  const by = new Map<number, Conversation[]>();
  for (const v of w.ext.mind?.convs ?? []) if (w.tick - v.t < 40 && !v.live) { const L = by.get(v.t); if (L) L.push(v); else by.set(v.t, [v]); }
  return [...by].sort((a, b) => b[0] - a[0]).map(([t, L]) => ({ t, n: L.length, best: L.filter((v) => worth(v) > 0.3).sort((a, b) => worth(b) - worth(a)).slice(0, each) })).filter((x) => x.best.length).slice(0, days);
}
export function digestHtml(w: World): string {
  const D = digest(w);
  if (!D.length) return '';
  return sec('What people talked about', D.map(({ t, n, best }) => `<div class="digest"><div class="small muted">${w.dateStr(t)}, day ${(t % DAYS_PER_YEAR) + 1} · ${n} talk${n === 1 ? '' : 's'}</div>${best.map((v) => {
    const turn = v.lines.find((l) => l.act === 'disagree' || l.act === 'doubt') ?? v.lines.find((l) => l.txt.endsWith('?')) ?? v.lines[0], out = v.out.filter((o) => o.k === 'intent' || o.k === 'belief' || o.k === 'question').slice(-2);
    return `<a class="dg" data-conv="${v.id}"><b>${esc(nameOf(w, v.a))} and ${esc(nameOf(w, v.b))}${v.subj ? `, on ${esc(v.subj)}` : ''}</b><i>“${esc(turn.txt)}”</i>${out.map((o) => `<span class="small">→ ${esc(capital(o.txt))}</span>`).join('')}</a>`;
  }).join('')}</div>`).join(''));
}

/** For the record of ideas: what people here thought of by themselves, and how far it went. */
export function ownIdeas(w: World): string {
  const M = w.ext.mind;
  if (!M?.own?.length) return '';
  const now = (i: number) => M.minds.filter((m) => m.views?.some((v) => v.i === i && v.c >= 0.5)).length;
  const L = M.own.map((o) => ({ o, n: o.k === 'view' ? now(o.id) : M.minds.filter((m) => m.asks?.includes(o.id)).length })).sort((a, b) => b.o.pass.length - a.o.pass.length || b.n - a.n || b.o.t - a.o.t).slice(0, 30);
  return sec('Thought of here first', `<p class="small muted">Opinions and questions in no catalogue. The simulation does not say whether any of them is true.</p><ul class="list ideas">${L.map(({ o, n }) => `<li>${o.k === 'ask' ? '❓' : '🌱'} ${o.k === 'ask' ? `<i>${esc(o.txt)}</i>` : esc(capital(o.txt))}<div class="small muted">${name(w, o.by)}, ${w.dateStr(o.t)}${o.k === 'view' ? ` · ${n} hold it now` : ''}${o.pass.length ? ` · heard by ${[...new Set(o.pass.map((p) => p.to))].slice(0, 6).map((x) => name(w, x)).join(', ')}` : ''}${o.conv !== undefined ? ` · <a class="lnk" data-conv="${o.conv}">the talk it came from</a>` : ''}</div></li>`).join('')}</ul>`);
}
export const beliefName = (M: MindState, i: number) => loreOf(M, i)?.txt ?? '';

// ─── speech that can be heard ────────────────────────────────────────────────
/**
 * Reads talks aloud with the voices already on this computer. Voices that would send
 * the words to a service elsewhere are never used; if there are none but those, it is silent.
 */
export class Aloud {
  enabled = false;
  private said = new Map<number, number>();
  static voices(): SpeechSynthesisVoice[] { return typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices().filter((v) => v.localService && /^en/i.test(v.lang)); }
  say(w: World, who: number, txt: string) {
    const V = Aloud.voices();
    if (!V.length || speechSynthesis.pending) return; // never more than one line behind
    const c = w.cById.get(who) ?? w.archive.get(who), her = c ? c.sex === 0 : false;
    const fit = V.filter((v) => /zira|hazel|susan|female|samantha|karen|moira|tessa|fiona/i.test(v.name) === her), L = fit.length ? fit : V;
    const u = new SpeechSynthesisUtterance(txt);
    u.voice = L[Math.abs(who) % L.length];
    u.pitch = Math.max(0.5, Math.min(1.6, (her ? 1.1 : 0.9) + ((Math.abs(who) * 37) % 40) / 100 - 0.2 + (c && w.ageOf(c) < 16 ? 0.3 : 0)));
    u.rate = 0.98 + ((Math.abs(who) * 13) % 14) / 100;
    speechSynthesis.speak(u);
  }
  /** New lines of a talk that is being watched. */
  follow(w: World, v: Conversation) {
    if (!this.enabled) return;
    const n = this.said.get(v.id) ?? Math.max(0, v.lines.length - 1);
    for (let i = n; i < v.lines.length; i++) this.say(w, v.lines[i].who, v.lines[i].txt);
    this.said.set(v.id, v.lines.length);
    if (this.said.size > 60) this.said.delete(this.said.keys().next().value!);
  }
  stop() { this.said.clear(); if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); }
}

// ─── the human condition: who they are, what they want, what they are to others ──
const BOND_WORD: Record<string, string> = { friend: 'friend', close: 'close friend', rival: 'rival', estranged: 'not speaking', drawn: 'drawn to them', courting: 'courting', spurned: 'turned away' };
const EV_WORD: Record<string, string> = { warmer: '＋', colder: '－', quarrel: '⚡ quarrel', apology: 'apology', reconciled: '🤝 made up', given: '🎁 was given', gave: 'gave', 'kept-word': '✔ kept their word', 'broke-word': '✘ broke their word', 'let-down': 'let down', 'spilled-secret': '🗝 told my secret', confided: '🗝 confided', 'caught-out': '✘ caught in a falsehood', agreed: 'agreed', disagreed: 'spoke against', drawn: '♡', wed: '💍 wed', envied: 'jealous', helped: 'helped', threatened: 'threatened' };
const bar = (v: number, lo = 0) => `<span class="tbar" title="${Math.round(v * 100)}"><i style="width:${Math.round(((v - lo) / (1 - lo)) * 100)}%"></i></span>`;
export function humanPart(w: World, M: MindState, m: Mind, c: Citizen | undefined): string {
  const P = psyOf(m);
  if (!P) return '';
  const changed = shiftsText(P, 4);
  const who = sec('Who they are', `<p>${esc(capital(P.identity))}.</p>${psyText(P, true) ? `<p class="small">${esc(c?.name ?? 'They')} ${esc(psyText(P, true))}</p>` : ''}
    ${m.mourn ? `<p class="small">🕯️ Grieving for ${name(w, m.mourn.who)} since ${ago(w, m.mourn.t)}.</p>` : ''}
    ${changed.length ? `<p class="small muted">How they have changed</p><ul class="list small">${changed.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${heldBents(m).length ? `<p class="small muted">What draws them</p><ul class="list small">${heldBents(m).slice(0, 3).map((b) => `<li>${esc(capital(BENT[b.k].name))}${b.focus ? ` <span class="muted">· it began with: ${esc(b.focus)}</span>` : ''}</li>`).join('')}</ul>` : ''}`);
  const aims = (m.aims ?? []).slice().sort((a, b) => (a.st === 'held' ? 0 : 1) - (b.st === 'held' ? 0 : 1) || b.t - a.t).slice(0, 5);
  const want = aims.length ? sec('What they want from life', `<ul class="list">${aims.map((a) => `<li class="${a.st === 'held' ? '' : 'no'}"><div>${a.st === 'done' ? '★' : a.st === 'given up' ? '✕' : '◇'} ${esc(capital(AIM_TEXT[a.k]))} ${a.st === 'held' ? bar(a.prog) : ''}</div><div class="small muted">${a.st === 'held' ? `next: ${esc(stepOf(a.k)[0])}; ${a.checks.length ? a.checks[a.checks.length - 1].felt === 'hope' ? 'going well' : 'no nearer lately' : 'just begun'}` : `${a.st}${a.out ? `: ${esc(a.out)}` : ''}, ${ago(w, a.end ?? a.t)}`}</div></li>`).join('')}</ul>`) : '';
  const ties = c ? bondsOf(w, m).slice(0, 8) : [];
  const tie = ties.length ? sec('What others are to them', `<ul class="list ties">${ties.map(({ o, S }) => `<li><div>${name(w, o)}${S.st ? ` · <b>${BOND_WORD[S.st] ?? S.st}</b>` : ''}${S.gone !== undefined ? ' · dead' : ''}</div>
      <div class="small muted">fond ${bar(S.aff ?? 0, -1)} trust ${bar(S.trust)}${(S.resent ?? 0) > 0.2 ? ` resentment ${bar(S.resent ?? 0)}` : ''}${(S.attr ?? 0) > 0.2 ? ` drawn ${bar(S.attr ?? 0)}` : ''}${S.rift ? ` · unresolved quarrel about ${esc(S.rift.about)}` : ''}</div>
      ${(S.log ?? []).length ? `<details class="small"><summary class="muted">why</summary><ul class="list">${S.log!.slice(-5).reverse().map((x) => `<li>${EV_WORD[x.k] ?? x.k} <span class="muted">${ago(w, x.t)}</span> ${esc(x.why)}</li>`).join('')}</ul></details>` : ''}</li>`).join('')}</ul>`) : '';
  const pl = pledgesOf(M, m.id).slice(0, 6);
  const word = pl.length ? sec('Promises', `<ul class="list small">${pl.map((p) => `<li class="${p.st === 'open' ? '' : 'no'}">${p.st === 'open' ? '◇' : p.st === 'kept' ? '✔' : p.st === 'failed' ? '…' : p.st === 'broken' ? '✘' : '–'} ${p.by === m.id ? 'Promised to' : `${name(w, p.by)} promised to`} ${esc(p.txt)}${p.st === 'open' ? ` <span class="muted">due ${p.due - w.tick <= 0 ? 'today' : `in ${p.due - w.tick} days`}</span>` : ` <span class="muted">${esc(p.out ?? p.st)}</span>`}</li>`).join('')}</ul>`) : '';
  const S2 = secretsOf(M, m.id), K = secretsKnown(M, m.id);
  const hid = S2.length || K.length ? sec('Kept to themselves <span class="muted small">(only you can see this)</span>', `<ul class="list small">${S2.map((s) => `<li>🗝 ${esc(s.txt)}${s.knows.length ? ` <span class="muted">· known to ${s.knows.map((k) => name(w, k)).join(', ')}</span>` : ''}${s.found !== undefined ? ' <span class="muted">· they found out it was told</span>' : ''}</li>`).join('')}${K.map((s) => `<li>👂 Knows, from ${name(w, s.by)}: ${esc(s.txt.replace(/\bI\b/g, nameOf(w, s.by)))}</li>`).join('')}</ul>`) : '';
  const SY = (M.sayings ?? []).filter((x) => x.knows.some(([id]) => id === m.id)).slice(-4).reverse();
  const says = SY.length ? sec('Sayings', `<ul class="list small">${SY.map((x) => { const k = x.knows.find(([id]) => id === m.id)!; return `<li>“${esc(x.txt)}” <span class="muted">${k[2] === 'made' ? `their own, since ${esc(x.why)}` : `${k[2] === 'scorn' ? 'heard, and does not hold with it' : 'heard'} from ${name(w, k[3] ?? x.by)}${x.by !== k[3] ? `; first said by ${name(w, x.by)}` : ''}`}</span></li>`; }).join('')}</ul>`) : '';
  return who + want + tie + word + says + hid;
}

// ─── the living society: the days in people's lives, and the web of ties ─────
const STORY_ICON: Record<string, string> = { quarrel: '⚡', reconciled: '🤝', apology: '🙇', 'broke-word': '✘', 'let-down': '…', 'kept-word': '✔', 'spilled-secret': '🗝', confided: '🗝', 'caught-out': '✘', given: '🎁', wed: '💍', envied: '😒', colder: '－', close: '♥', rival: '⚔', estranged: '⛔', courting: '♡', 'aim done': '★', 'aim given up': '✕', grief: '🕯️', changed: '↻', promise: '◇', loan: '🪙', lie: '🎭', assembly: '🏛️', funeral: '⚱️', saying: '❝' };
/** Each of the last days, the stories of people's lives that the record holds: no more than it holds. */
export function societyReport(w: World, M: MindState, days = 3, each = 6): string {
  const parts: string[] = [];
  for (let d = 0; d < days; d++) {
    const t = w.tick - d, S = stories(w, M, t, t).slice(0, each);
    if (!S.length) continue;
    parts.push(`<div class="digest"><div class="small muted">${d === 0 ? 'Today' : d === 1 ? 'Yesterday' : w.dateStr(t)}</div><ul class="list small stories">${S.map((x) => `<li title="from: ${esc(x.ev)}">${STORY_ICON[x.k] ?? '·'} ${esc(x.txt)}${x.conv !== undefined ? ` <span class="muted">·</span> <a class="dg-link" data-conv="${x.conv}">the talk</a>` : ''}</li>`).join('')}</ul></div>`);
  }
  return parts.length ? sec('In people’s lives', parts.join('')) : '';
}
/** The ties among those who think, drawn round a circle; each line can be hovered for what last changed it. */
export function networkSvg(w: World, M: MindState): string {
  const N = network(w, M);
  if (N.nodes.length < 2) return '';
  const R = 120, C = 150, pos = new Map(N.nodes.map((id, i) => { const a = (i / N.nodes.length) * Math.PI * 2 - Math.PI / 2; return [id, [C + Math.cos(a) * R, C + Math.sin(a) * R]] as const; }));
  const col = (e: (typeof N.edges)[number]) => (e.st === 'estranged' || e.st === 'rival' || e.rift ? '#d46a5f' : e.st === 'courting' || e.st === 'drawn' ? '#d88ac9' : e.aff > 0 ? '#7fb47a' : '#b0905a');
  const lines = N.edges.map((e) => { const [x1, y1] = pos.get(e.a)!, [x2, y2] = pos.get(e.b)!, mx = (x1 + x2) / 2 + (y2 - y1) * 0.06, my = (y1 + y2) / 2 - (x2 - x1) * 0.06; return `<path d="M${x1.toFixed(0)} ${y1.toFixed(0)}Q${mx.toFixed(0)} ${my.toFixed(0)} ${x2.toFixed(0)} ${y2.toFixed(0)}" stroke="${col(e)}" stroke-width="${(1 + Math.abs(e.aff) * 2).toFixed(1)}" fill="none" opacity="0.8"><title>${esc(`${nameOf(w, e.a)} → ${nameOf(w, e.b)}: ${e.st ?? (e.aff > 0 ? 'fond' : 'cool')}, trust ${Math.round(e.trust * 100)}${e.rift ? ', an unresolved quarrel' : ''}${e.last ? `\nlast: ${e.last}` : ''}`)}</title></path>`; }).join('');
  const dots = N.nodes.map((id) => { const [x, y] = pos.get(id)!; return `<g class="nnode" data-cit="${id}"><circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="5"/><text x="${(x + (x < C ? -8 : 8)).toFixed(0)}" y="${(y + 3).toFixed(0)}" text-anchor="${x < C ? 'end' : 'start'}">${esc(nameOf(w, id))}</text></g>`; }).join('');
  return sec('The web of ties', `<svg class="ties-net" viewBox="-60 0 420 300">${lines}${dots}</svg><div class="small muted">Green fond, red a quarrel or rivalry, pink drawn or courting; thicker is stronger. Each line runs one way: what one feels for the other. Hover for what last changed it.</div>`);
}
