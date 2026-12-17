// ─── Language models: one shared service ─────────────────────────────────────
// Every request in the game goes through here, one at a time, the most important
// first. It never blocks a frame or a simulated day. When the model is slow, absent
// or wrong, requests lapse quietly and the simulation's own words stand.

import type { ChatRequest, Provider } from './provider';

/** Lower numbers go first. */
export const PRIORITY = { player: 0, followed: 1, talk: 2, after: 2.5, muse: 3, reflect: 3, writing: 4 } as const;

export interface Job<T> {
  kind: keyof typeof PRIORITY;
  /** Built only when its turn comes, so the prompt describes the present. Undefined: no longer worth asking. */
  build: () => ChatRequest | undefined;
  /** Turn the answer into something usable, or say why it is refused. */
  read: (json: unknown) => { ok: T } | { no: string };
  done: (v: T) => void;
  /** Called if it will never be done. */
  lapse?: (why: string) => void;
  /** Lapses if it has not begun within this many ms. */
  patience?: number;
  /** Asked anew every time, even in the same words: a thought is not looked up. */
  fresh?: boolean;
}
export interface Budget {
  perMinute: number; // requests begun in any minute (the player's own are always let through)
  tokensPerHour: number; // prompt and answer together
  queue: number; // how many may wait
  timeout: number; // ms for one answer
  context: number; // characters a prompt may hold (about 4 to a token)
}
export const BUDGET: Budget = { perMinute: 8, tokensPerHour: 150_000, queue: 12, timeout: 60_000, context: 6_000 };

interface Waiting { job: Job<unknown>; at: number; n: number }
export interface Stats {
  state: 'ready' | 'busy' | 'resting'; waiting: number; calls: number; ok: number; cached: number; refused: number; failed: number; lapsed: number;
  inTokens: number; outTokens: number; lastMs: number; meanMs: number; perSecond: number; lastError: string; lastRefusal: string;
}

export class MindService {
  private line: Waiting[] = [];
  private busy = false;
  private n = 0;
  private begun: number[] = [];
  private spent: { at: number; tokens: number }[] = [];
  private cache = new Map<string, unknown>();
  private fails = 0;
  private restUntil = 0;
  private abort?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private closed = false;
  private total = 0;
  private s = { calls: 0, ok: 0, cached: 0, refused: 0, failed: 0, lapsed: 0, inTokens: 0, outTokens: 0, lastMs: 0, lastError: '', lastRefusal: '' };

  constructor(private provider: Provider, readonly budget: Budget = BUDGET, private now: () => number = () => Date.now()) {}

  get stats(): Stats {
    return { ...this.s, state: this.busy ? 'busy' : this.now() < this.restUntil ? 'resting' : 'ready', waiting: this.line.length, meanMs: this.s.calls ? this.total / this.s.calls : 0, perSecond: this.total ? this.s.outTokens / (this.total / 1000) : 0 };
  }
  /** Is there room for something that can wait? */
  get idle() { return !this.closed && !this.busy && !this.line.length && this.now() >= this.restUntil && this.affordable(); }

  ask<T>(job: Job<T>) {
    if (this.closed) { job.lapse?.('closed'); return; }
    this.line.push({ job: job as Job<unknown>, at: this.now(), n: this.n++ });
    this.line.sort((a, b) => PRIORITY[a.job.kind] - PRIORITY[b.job.kind] || a.n - b.n);
    while (this.line.length > this.budget.queue) this.drop(this.line.pop()!, 'too many waiting');
    void this.pump();
  }
  /** Forget everything waiting or under way (another world was opened, or the model switched off). */
  clear() { for (const x of this.line.splice(0)) this.drop(x, 'cleared'); this.abort?.abort(new Error('cleared')); }
  close() { this.closed = true; this.clear(); clearTimeout(this.timer); }

  private drop(x: Waiting, why: string) { this.s.lapsed++; x.job.lapse?.(why); }
  private affordable() {
    const t = this.now();
    this.begun = this.begun.filter((x) => t - x < 60_000);
    this.spent = this.spent.filter((x) => t - x.at < 3_600_000);
    return this.begun.length < this.budget.perMinute && this.spent.reduce((a, x) => a + x.tokens, 0) < this.budget.tokensPerHour;
  }
  private later(ms: number) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.pump(), ms); (this.timer as { unref?: () => void }).unref?.(); }

  private async pump() {
    if (this.busy || this.closed) return;
    const t = this.now();
    this.line = this.line.filter((x) => { if (x.job.patience !== undefined && t - x.at > x.job.patience) { this.drop(x, 'too late'); return false; } return true; });
    const next = this.line[0];
    if (!next) return;
    const own = next.job.kind === 'player';
    if (t < this.restUntil && !own) { this.later(Math.min(this.restUntil - t, 5_000)); return; }
    if (!own && !this.affordable()) { this.later(2_000); return; }
    this.line.shift();
    this.busy = true;
    try { await this.run(next); } finally { this.busy = false; }
    void this.pump();
  }

  private async run(x: Waiting) {
    let req: ChatRequest | undefined;
    try { req = x.job.build(); } catch (e) { this.s.failed++; this.s.lastError = e instanceof Error ? e.message : String(e); x.job.lapse?.('the prompt could not be made'); return; }
    if (!req) { this.drop(x, 'no longer needed'); return; }
    if (req.system.length + req.user.length > this.budget.context) { this.drop(x, 'the prompt is too long'); return; }
    const key = `${req.system}\u0001${req.user}`;
    if (!x.job.fresh && this.cache.has(key)) { this.s.cached++; x.job.done(this.cache.get(key)); return; }
    const t0 = this.now();
    this.begun.push(t0);
    const ac = (this.abort = new AbortController());
    const limit = setTimeout(() => ac.abort(new Error('It took too long')), this.budget.timeout);
    let text: string;
    try {
      this.s.calls++;
      const r = await this.provider.complete(req, ac.signal);
      text = r.text;
      this.s.inTokens += r.inTokens; this.s.outTokens += r.outTokens;
      this.spent.push({ at: this.now(), tokens: r.inTokens + r.outTokens });
      this.fails = 0; this.restUntil = 0;
    } catch (e) {
      this.s.failed++;
      this.s.lastError = ac.signal.aborted && ac.signal.reason instanceof Error ? ac.signal.reason.message : e instanceof Error ? e.message : String(e);
      if (this.s.lastError !== 'cleared' && ++this.fails >= 2) this.restUntil = this.now() + Math.min(300_000, 5_000 * 2 ** (this.fails - 2)); // a server that does not answer is left alone for longer each time
      x.job.lapse?.(this.s.lastError);
      return;
    } finally { clearTimeout(limit); this.s.lastMs = this.now() - t0; this.total += this.s.lastMs; }
    if (ac.signal.aborted) { x.job.lapse?.('cleared'); return; }
    const v = this.read(x.job, text);
    if ('no' in v) { this.s.refused++; this.s.lastRefusal = v.no; x.job.lapse?.(v.no); return; }
    this.s.ok++;
    if (!x.job.fresh) this.cache.set(key, v.ok);
    if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value!);
    x.job.done(v.ok);
  }

  private read(job: Job<unknown>, text: string): { ok: unknown } | { no: string } {
    let json: unknown;
    try { json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { return { no: 'the answer was not JSON' }; }
    try { return job.read(json); } catch { return { no: 'the answer had the wrong shape' }; }
  }
}
