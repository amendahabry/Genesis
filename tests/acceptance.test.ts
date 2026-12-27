import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { replay, submit } from '../src/sim/mind/record';
import { mindOf } from '../src/sim/mind/mind';
import { TRAVELLER } from '../src/sim/mind/types';
import { talkers } from '../src/sim/mind/types';
import { TownPresence, GATHER_HOURS, CELL_M } from '../src/sim/presence';
import { appearanceOf } from '../src/sim/appearance';
import { voiceOf } from '../src/sim/voice';
import { MindService } from '../src/ai/service';
import { Cognition, LIVE_BUDGET, type Note } from '../src/ai/cognition';
import type { ChatReply, ChatRequest, Provider } from '../src/ai/provider';
import { checkInvariants, run, stateHash } from './helpers';

// The Embodied World, Phase 12: one autonomous session, everything together. A town lives through eight days with a
// stand-in for the language model (answers in the shape asked, words of no meaning), nobody guiding it; what is seen
// of it hour by hour is held against what its people do, and a traveller speaks with one of them on the way.

const town = () => createWorld({ name: 'Here', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true });
const soon = () => new Promise((r) => setImmediate(r));
const seeded = () => { let x = 7; return () => ((x = (x * 48271) % 2147483647) - 1) / 2147483646; };
class StandIn implements Provider {
  name = 'stand-in'; n = 0;
  async probe() { return 'stand-in'; }
  async complete(q: ChatRequest): Promise<ChatReply> {
    const n = ++this.n; await soon();
    const P = (q.schema as { properties: Record<string, { enum?: string[] }> }).properties, w = ['otter', 'ladder', 'smoke', 'basket', 'echo', 'shadow', 'pebble', 'feather', 'kettle', 'thistle', 'candle', 'hollow'], x = w[n % 12], y = w[(n * 5 + (n / 12 | 0)) % 12];
    const r: Record<string, unknown> = {};
    for (const k in P) r[k] = k === 'from' ? [1] : k === 'question' ? `Why does the ${x} never stand beside the ${y}?` : k === 'idea' ? `The ${x} belongs with the ${y}.` : k === 'subject' ? `${x} and ${y}` : k === 'warmth' ? 1 : k === 'leave' ? n % 5 === 0 : P[k].enum ? P[k].enum![n % P[k].enum!.length] : `I keep turning over the ${x} and the ${y} in my head.`;
    return { text: JSON.stringify(r), inTokens: 100, outTokens: 30 };
  }
}
const looks = (w: World) => new Map(w.ext.mind!.minds.filter((m) => w.cById.has(m.id)).map((m) => { const c = w.cById.get(m.id)!; return [m.id, { sex: c.sex, blend: JSON.stringify(voiceOf(w, c).blend), accent: voiceOf(w, c).accent, voice: voiceOf(w, c).key, look: appearanceOf(w, c).key }] as const; }));

test('eight days lived unguided: they go to one another, talk where they stand, gather, keep their selves; saved, replayed, the same', async () => {
  const w = run(town(), 60), M = w.ext.mind!, notes: Note[] = [], P = new TownPresence();
  const cog = new Cognition(w, new MindService(new StandIn(), { ...LIVE_BUDGET, perMinute: 1e6 }), (n) => notes.push(n), seeded());
  let hour = 6; cog.hour = () => hour;
  const before = looks(w), first = w.tick;
  let lines = 0, together = 0, near = 0, met = 0, came = 0, mid = '', visits = 0, visited = 0;
  const places = new Map<number, Set<string>>(), walkedTo = new Map<number, string>();
  for (let d = 0; d < 8; d++) {
    const s = () => w.sById.get(M.set)!;
    walkedTo.clear();
    for (hour = 6; hour < 22; hour += 0.25) {
      const said = notes.length, live = new Set(M.convs.filter((v) => v.live && v.kind === 'own' && v.lines.length).map((v) => v.id));
      cog.update(); await soon(); await soon(); await soon();
      const hash = hour === 12 ? stateHash(w) : '', p = P.poses(w, s(), hour);
      if (hash) assert.equal(stateHash(w), hash, 'looking at the town changes nothing in it');
      // each line of a talk already begun: those talking are together as it is said
      for (const n of notes.slice(said)) if (n.what === 'turn' && n.ok && live.has(n.conv!)) {
        const v = M.convs.find((x) => x.id === n.conv)!, ids = talkers(v).filter((x) => x > 0 && !v.gone?.includes(x)), at = ids.map((id) => p.get(id));
        if (at.some((x) => !x)) continue;
        lines++;
        if (at.every((x) => x!.act === 'talk' || x!.talking)) together++;
        if (Math.hypot(at[0]!.x - at[1]!.x, at[0]!.y - at[1]!.y) * CELL_M < 12) near++;
      }
      for (const [id, x] of p) {
        // a walk ends where it was bound for
        if (x.act === 'walk' && x.to) walkedTo.set(id, x.to);
        else if (walkedTo.has(id)) { visits++; if (x.place === walkedTo.get(id) || x.act === 'talk' || x.form) visited++; walkedTo.delete(id); }
        if (x.act !== 'walk' && !P.day!.who.get(id)!.partial) { const L = places.get(id) ?? new Set(); L.add(x.place); places.set(id, L); }
      }
    }
    // today's gatherings: those said to have been there are there
    for (const g of M.gatherings ?? []) {
      const at = GATHER_HOURS[g.k];
      if (g.t !== w.tick || !at) continue;
      const p = P.poses(w, s(), (at[0] + at[1]) / 2);
      for (const id of g.who) { const x = p.get(id); if (!x) continue; met++; if (x.form || x.talking || x.act === 'talk' || (g.k === 'meal' && x.act === 'eat')) came++; }
    }
    if (d === 3) {
      // a traveller meets one of them; and the world is saved here, to be gone on with later
      const who = M.minds.find((m) => m.awake && w.cById.get(m.id)?.home === M.set)!.id;
      for (const act of ['name', 'doing', 'family'] as const) assert.ok(submit(w, { k: 'say', say: { from: TRAVELLER, to: who, act, h: 12 } }).ok);
      submit(w, { k: 'say', say: { from: TRAVELLER, to: who, act: 'introduce', txt: 'My name is Wren' } });
      assert.equal(mindOf(w, who)!.soc[String(TRAVELLER)]?.called, 'Wren');
      assert.ok(mindOf(w, who)!.ep.filter((e) => e.k === 'talk' && e.who.includes(TRAVELLER)).length >= 3, 'the meeting is remembered');
      mid = serializeWorld(w);
    }
    w.step();
  }
  cog.close();
  const ok = (k: Note['what']) => notes.filter((n) => n.what === k && n.ok).length;
  console.log(`  ${ok('muse')} thoughts, ${ok('open')} talks begun, ${ok('turn')} lines; ${together}/${lines} said together, ${near} within 12 m; ${visited}/${visits} walks arrived; ${came}/${met} at their gatherings; ${[...places.values()].reduce((a, s) => a + s.size, 0) / places.size} places each`);
  assert.ok(ok('open') >= 5 && lines >= 10, 'they sought each other out and talked, of their own accord');
  assert.ok(together >= lines * 0.95, `the words are said by people standing together (${together} of ${lines})`);
  assert.ok(near >= lines * 0.95, `within a few steps (${near} of ${lines})`);
  assert.ok(visits > 100 && visited >= visits * 0.95, `they arrive where they set out for (${visited} of ${visits})`);
  assert.ok(met > 0 && came >= met * 0.95, `those at a gathering are seen at it (${came} of ${met})`);
  assert.ok([...places.values()].filter((s) => s.size >= 3).length >= places.size * 0.8, 'most are seen in three places or more');
  // who they are: the same after eight days, and after a save
  const after = looks(w), saved = looks(deserializeWorld(serializeWorld(w)));
  assert.deepEqual([...saved], [...after], 'the same looks and voices after a save');
  for (const [id, a] of after) { const b = before.get(id); if (b) assert.deepEqual([a.blend, a.accent, a.sex], [b.blend, b.accent, b.sex], 'the same voice as before'); }
  assert.deepEqual(checkInvariants(w), []);
  // the day in the middle, saved and gone on with from the record of what came after, is the same world
  const c = deserializeWorld(mid), r1 = replay(c, JSON.parse(JSON.stringify(M.log)).slice(c.ext.mind!.log.length), w.tick);
  assert.equal(r1.refused, 0);
  assert.equal(stateHash(c), stateHash(w), 'saved midway and gone on with: the same world');
  // and from the first day, by the record alone, with no model
  const b = town(), r = replay(b, JSON.parse(JSON.stringify(M.log)), w.tick);
  assert.equal(r.refused, 0); assert.ok(w.tick === first + 8);
  assert.equal(stateHash(b), stateHash(w), 'replayed from the start: the same world');
});
