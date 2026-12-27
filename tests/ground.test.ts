import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWorld } from '../src/sim/world';
import { Elevation } from '../src/render/gl/elevation';
import { TerrainMesh } from '../src/render/gl/terrainMesh';
import { drawnHeight } from '../src/render/gl/ground';

test('the ground people stand on is the ground as drawn: the terrain mesh, at each resolution, river banks and all', () => {
  const w = createWorld({ name: 'Ground', seed: 3, width: 64, height: 40, tribes: 3, seaLevel: 0, disasterRate: 0, plagueRate: 0, fertility: 1, startPop: 1, aggression: 0.3 });
  const el = new Elevation(w), at = (x: number, z: number) => el.at(x, z), T = w.T;
  const rivers = [...Array(T.N).keys()].filter((i) => T.river[i]);
  assert.ok(rivers.length > 5);
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  for (const r of [1, 2, 4, 8]) {
    const M = new TerrainMesh(el, new THREE.MeshBasicMaterial()); M.maxLod = r;
    const all = new THREE.Frustum(); all.intersectsSphere = () => true;
    for (let k = 0; k < 8; k++) M.update(() => 1e6, all, 1e9);
    M.group.updateMatrixWorld(true);
    let worst = 0, curve = 0;
    for (let k = 0; k < 60; k++) {
      const i = rivers[(k * 7) % rivers.length], x = (i % T.W) + ((k * 0.618) % 1), z = Math.floor(i / T.W) + ((k * 0.382) % 1);
      assert.equal(M.shownAt(x, z), r);
      ray.set(new THREE.Vector3(x, 30, z), down);
      const hit = ray.intersectObjects(M.group.children.filter((m) => m.visible), false)[0];
      worst = Math.max(worst, Math.abs(hit.point.y - drawnHeight(at, r, x, z)) * 36);
      curve = Math.max(curve, Math.abs(hit.point.y - el.at(x, z)) * 36);
    }
    assert.ok(worst < 0.01, `${r} a tile: ${worst.toFixed(3)} m off the mesh`);
    if (r <= 4) assert.ok(curve > 0.1, `(the land's own height is up to ${curve.toFixed(2)} m off it)`);
    assert.equal(M.shownAt(-1, 5), 0); assert.equal(M.shownAt(5, 40), 0); assert.equal(M.shownAt(NaN, 5), 0);
    M.dispose();
  }
});
