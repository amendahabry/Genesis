import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world';
import { PRESETS } from '../src/sim/worldcode';
import { TownPresence } from '../src/sim/presence';
import { CELLS } from '../src/sim/townplan';
import { Elevation } from '../src/render/gl/elevation';

// Presence knows the land by its tiles; the picture draws winding rivers and a smooth coast over them. Those out of
// doors must stand on ground that is dry as drawn. (Seeds where people once stood in the river: fishers and farmers at
// a river's mouth, in its meanders, between it and the sea, and on the bank past the last houses.)
for (const seed of [42, 11, 3, 15]) test(`no one stands in the water as it is drawn (seed ${seed})`, () => {
  const w = createWorld({ name: 'Dry', seed, width: 176, height: 110, seaLevel: 0, plagueRate: 1, tribes: 5, fertility: 1, disasterRate: 1, ...PRESETS.find((p) => p.id === 'town')!.s, minds: 26 } as never);
  for (let i = 0; i < 355; i++) w.step();
  const el = new Elevation(w), P = new TownPresence(), wet = new Set<string>();
  let n = 0, river = 0;
  for (let d = 0; d < 20; d++) {
    w.step();
    const s = w.sById.get(w.ext.mind!.set)!;
    if (el.version !== w.terrainVersion) el.refresh();
    for (let h = 6; h < 22; h += 1) for (const p of P.poses(w, s, h).values()) {
      if (p.inside || p.act === 'walk') continue; // (walking, they may ford a stream)
      const x = P.plan!.cx + p.x / CELLS, y = P.plan!.cy + p.y / CELLS, i = w.T.idx(Math.floor(x), Math.floor(y));
      const r = el.riverGrid.sample(x, y, { s: 9, L: 0 }), lake = el.lakeLevel[i], sea = Number.isNaN(lake) ? 0 : lake;
      n++; if (w.T.river[i]) river++;
      if (el.at(x, y) < Math.max(sea, r.s < 0.02 ? r.L : -1)) wet.add(`${w.cById.get(p.id)!.name} ${p.doing}, ${p.place}`);
    }
  }
  assert.ok(n > 1000);
  assert.deepEqual([...wet], []);
});
