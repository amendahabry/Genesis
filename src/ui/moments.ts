// ─── Moments: snapshots along a world's timeline ───────────────────────────
// Every ten years the world is quietly kept (the last twelve such moments per
// world), and the player can mark moments of their own. Returning to one loads
// that exact state: the simulation is deterministic, so the same history
// unfolds again unless the player intervenes, and then it branches.

import type { World } from '../sim/world';
import { serializeWorld } from '../sim/serialize';

/** Produces save JSON; the app passes one that writes in slices without freezing the page. */
export type Snapshotter = (w: World) => Promise<string>;
import { listSlots, saveSlot, deleteSlot, type SaveMeta } from './storage';
import { openModal, closeModal } from './modals';
import { esc } from './dom';
import { fmt } from '../core/util';
import { DAYS_PER_YEAR } from '../sim/types';

export const MOMENT_EVERY_YEARS = 10;
const KEEP_AUTO = 12;

export const worldKey = (w: World) => `${w.settings.seed}:${w.settings.name}`;

/** The weightiest recorded event of the last decade: a moment is labelled by what really happened. */
function decadeHeadline(w: World): string | undefined {
  const since = w.tick - DAYS_PER_YEAR * MOMENT_EVERY_YEARS;
  let best: (typeof w.events)[number] | undefined;
  for (let k = w.events.length - 1; k >= 0; k--) {
    const e = w.events[k];
    if (e.t < since) break;
    if (e.imp >= 4 && (!best || e.imp > best.imp)) best = e;
  }
  return best?.txt;
}

export async function recordMoment(w: World, kind: 'auto' | 'marked', name?: string, snap: Snapshotter = async (x) => serializeWorld(x)): Promise<SaveMeta> {
  const key = worldKey(w);
  const id = kind === 'auto' ? `m:${key}:${w.tick}` : `m:${key}:${w.tick}:${Date.now()}`;
  const meta = { id, name: name ?? `Year ${w.year}`, world: w.settings.name, year: w.year, pop: w.citizens.length, moment: kind, worldKey: key, tick: w.tick, label: decadeHeadline(w) };
  const m = await saveSlot(meta, await snap(w));
  if (kind === 'auto') {
    const autos = (await listSlots()).filter((s) => s.moment === 'auto' && s.worldKey === key).sort((a, b) => (b.tick ?? 0) - (a.tick ?? 0));
    for (const old of autos.slice(KEEP_AUTO)) await deleteSlot(old.id);
  }
  return m;
}

export async function momentsDialog(w: World, h: { mark: (name: string) => Promise<void>; restore: (id: string) => Promise<void> }) {
  const key = worldKey(w);
  const m = openModal('Moments in Time', '<p class="muted">Loading…</p>', 'narrow');
  const render = async () => {
    const all = (await listSlots()).filter((s) => s.moment && s.worldKey === key).sort((a, b) => (b.tick ?? 0) - (a.tick ?? 0));
    const rows = all.map((s) => `<tr><td><b>${s.moment === 'marked' ? '📌 ' : ''}${esc(s.name)}</b> <span class="muted small">Year ${s.year} · ${fmt(s.pop)} people</span>
        ${s.label ? `<div class="muted small">${esc(s.label)}</div>` : ''}</td>
      <td class="right nowrap"><button data-go="${esc(s.id)}">Return</button> <button class="danger" data-del="${esc(s.id)}" aria-label="Delete">🗑</button></td></tr>`).join('');
    m.querySelector('.mbody')!.innerHTML = `
      <p class="muted small">The world is kept every ${MOMENT_EVERY_YEARS} years (the last ${KEEP_AUTO} are held). Returning to a moment replays the same history, for this world is deterministic, until you intervene; then history branches.</p>
      <div class="row gap"><input id="mo-name" value="Year ${w.year}" style="flex:1"><button class="primary" id="mo-mark">📌 Mark this moment</button></div>
      <table class="tbl saves">${rows || '<tr><td class="muted">No moments yet. The first is kept in year ' + MOMENT_EVERY_YEARS + '.</td></tr>'}</table>`;
    m.querySelector('#mo-mark')!.addEventListener('click', async () => { await h.mark((m.querySelector('#mo-name') as HTMLInputElement).value.trim() || `Year ${w.year}`); render(); });
    m.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', async () => { closeModal(); await h.restore((b as HTMLElement).dataset.go!); }));
    m.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => { await deleteSlot((b as HTMLElement).dataset.del!); render(); }));
  };
  render();
}
