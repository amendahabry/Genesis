// ─── Language models: what is worth their time ───────────────────────────────
// Nobody's mind runs on a model. The simulation thinks for everyone, every day; this
// picks the few moments worth better words, nearest to what the player is following,
// and hands each finished piece to the engine between two days, where it is checked
// again and written into the record.

import type { World } from '../sim/world';
import { submit, type Applied, type Incoming } from '../sim/mind/record';
import { parseSay, type Say } from '../sim/mind/player';
import type { Conversation } from '../sim/mind/types';
import { MindService } from './service';
import { docTask, reflectTask, sayTask, wordsTask } from './tasks';

export class Muse {
  /** People the player is following, or looking at now. */
  watch = new Set<number>();
  /** Independent minds are at work: leave the model to them, and only give writings their author's hand. */
  quiet = false;
  private seen = 0;
  private docs = 0;
  private ready: Incoming[] = [];
  private lastMind = new Map<number, number>();
  constructor(private w: World, readonly service: MindService, private onApplied?: (r: Incoming, a: Applied) => void) {
    // what was said before the model was switched on is left as it was
    const M = w.ext.mind;
    if (M) { this.seen = M.convs[M.convs.length - 1]?.id ?? 0; this.docs = M.docs[M.docs.length - 1]?.id ?? 0; }
  }

  /** Between frames: apply what has come back, and ask for what is worth asking. */
  update() {
    const w = this.w, M = w.ext.mind;
    if (!M || w.midTick) return; // only ever between two days
    for (const r of this.ready.splice(0)) this.onApplied?.(r, submit(w, r));
    for (let i = M.convs.length - 1; i >= 0 && M.convs[i].id > this.seen; i--) {
      const v = M.convs[i], near = this.watch.has(v.a) || this.watch.has(v.b);
      if (!this.quiet && v.kind !== 'player' && v.kind !== 'own' && v.sig >= (near ? 0.15 : 0.55)) this.reword(v, near ? 'followed' : 'talk');
    }
    this.seen = Math.max(this.seen, M.convs[M.convs.length - 1]?.id ?? 0);
    for (const d of M.docs) if (d.id > this.docs) { this.docs = d.id; const t = docTask(w, d); this.service.ask({ kind: 'writing', ...t, done: (r) => this.ready.push(r), patience: 240_000 }); }
    if (!this.quiet && this.service.idle) this.ponder();
  }

  reword(v: Conversation, kind: 'player' | 'followed' | 'talk') {
    const t = v.kind === 'own' ? undefined : wordsTask(this.w, v);
    if (t) this.service.ask({ kind, ...t, done: (r) => this.ready.push(r), patience: kind === 'player' ? 60_000 : 45_000 });
  }

  /** With nothing more pressing: one person's thoughts, those being followed first, then whoever has waited longest. */
  private ponder() {
    const w = this.w, M = w.ext.mind!;
    let best: number | undefined, bv = 30;
    for (const m of M.minds) {
      if (!m.awake || !w.cById.has(m.id) || w.ext.player?.cit === m.id) continue;
      const v = (w.tick - (this.lastMind.get(m.id) ?? w.tick - 60)) * (this.watch.has(m.id) ? 4 : 1);
      if (v > bv) { bv = v; best = m.id; }
    }
    const m = best !== undefined ? M.minds.find((x) => x.id === best) : undefined;
    if (!m) return;
    this.lastMind.set(m.id, w.tick);
    const t = reflectTask(w, m);
    if (t) this.service.ask({ kind: 'reflect', ...t, done: (r) => this.ready.push(r), patience: 30_000 });
  }

  /** What a typed sentence means: the model's reading if it comes in time, the rules' otherwise. */
  understand(from: number, to: number, txt: string, wait = 8_000): Promise<Say> {
    const plain = () => parseSay(this.w, from, to, txt);
    return new Promise((res) => {
      const t = setTimeout(() => res(plain()), wait);
      const end = (s: Say) => { clearTimeout(t); res(s); };
      this.service.ask({ kind: 'player', ...sayTask(this.w, from, to, txt), done: end, lapse: () => end(plain()), patience: wait });
    });
  }
  close() { this.service.close(); this.ready = []; }
}
