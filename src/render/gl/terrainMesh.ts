// ─── The terrain mesh: chunks with levels of detail ─────────────────────────
// The land is cut into square chunks. Each chunk can be built at several resolutions (1 to 8
// vertices per tile edge). Every frame, each chunk in view shows the resolution its distance from
// the camera calls for. Chunks outside the view are culled by three.js against their bounding
// spheres. A skirt hangs from each chunk's edges, so neighbours at different resolutions never
// show a crack. Ambient occlusion is baked per vertex: a valley is darker than the ridge above it.

import * as THREE from 'three';
import type { Elevation } from './elevation';

export const CHUNK = 32;
/**
 * The resolutions a chunk can take, in vertices per tile edge. Below one, a vertex every two tiles: seen from afar a
 * tile is a pixel or two, and triangles that small make the GPU shade each pixel several times over (it shades in
 * blocks of 2×2 pixels per triangle), which costs more than the land's whole shader.
 */
export const LODS = [0.5, 1, 2, 4, 8] as const;

interface Chunk {
  cx: number; cy: number;
  /** Built meshes, by resolution. */
  meshes: Map<number, THREE.Mesh>;
  shown: number;
  center: THREE.Vector3;
  radius: number;
}

export class TerrainMesh {
  group = new THREE.Group();
  private chunks: Chunk[] = [];
  /** Chunk builds waiting for their turn: the most needed first. */
  private queue: { c: Chunk; r: number }[] = [];
  /** The finest resolution allowed (from the graphics settings). */
  maxLod = 8;
  builtVertices = 0;

  constructor(private el: Elevation, private material: THREE.Material, private depthMaterial?: THREE.Material) {
    const nx = Math.ceil(el.W / CHUNK), ny = Math.ceil(el.H / CHUNK);
    for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
      const x0 = cx * CHUNK, y0 = cy * CHUNK;
      const w = Math.min(CHUNK, el.W - x0), h = Math.min(CHUNK, el.H - y0);
      this.chunks.push({ cx, cy, meshes: new Map(), shown: 0, center: new THREE.Vector3(x0 + w / 2, 0, y0 + h / 2), radius: Math.hypot(w, h) / 2 + 8 });
    }
    // every chunk starts at the coarsest resolution, so the whole world is there from the first frame
    for (const c of this.chunks) this.show(c, this.build(c, LODS[0]));
  }

  /** The material for meshes built from now on (those built already are switched by the caller). */
  setMaterial(m: THREE.Material) { this.material = m; }

  /** Rebuilds everything after the land changed. */
  rebuild() {
    for (const c of this.chunks) {
      for (const m of c.meshes.values()) { this.group.remove(m); m.geometry.dispose(); }
      c.meshes.clear(); c.shown = 0;
    }
    this.builtVertices = 0;
    this.queue = [];
    for (const c of this.chunks) this.show(c, this.build(c, LODS[0]));
  }

  private show(c: Chunk, r: number) {
    if (c.shown === r) return;
    const old = c.meshes.get(c.shown);
    if (old) old.visible = false;
    const m = c.meshes.get(r);
    if (m) m.visible = true;
    c.shown = r;
  }

  /** Builds a chunk's mesh at a resolution, returns the resolution. */
  private build(c: Chunk, r: number): number {
    if (c.meshes.has(r)) return r;
    const el = this.el;
    const x0 = c.cx * CHUNK, y0 = c.cy * CHUNK;
    const w = Math.min(CHUNK, el.W - x0), h = Math.min(CHUNK, el.H - y0);
    const nx = Math.ceil(w * r) + 1, ny = Math.ceil(h * r) + 1;
    const step = 1 / r;
    // vertex i's offset from the chunk's corner: the last row and column end on the chunk's edge (when the chunk's
    // width is not a whole number of steps, as at the map's edge with half resolution)
    const ox = (i: number) => (i <= 0 ? i * step : i >= nx - 1 ? w + (i - nx + 1) * step : i * step);
    const oy = (j: number) => (j <= 0 ? j * step : j >= ny - 1 ? h + (j - ny + 1) * step : j * step);
    // sample one ring wider than the chunk: normals and occlusion at the edges then match the neighbours
    const SW = nx + 2, SH = ny + 2;
    const E = new Float32Array(SW * SH);
    for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++) E[j * SW + i] = el.at(x0 + ox(i - 1), y0 + oy(j - 1));
    const skirt = 2 * (nx + ny) - 4;
    const nv = nx * ny + skirt;
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), ao = new Float32Array(nv);
    const e = (i: number, j: number) => E[(j + 1) * SW + (i + 1)];
    // a blurred height (about two tiles across) against which concavity is measured
    const rad = Math.max(1, Math.round(r * 1.5));
    const blur = (i: number, j: number) => {
      let s = 0, n = 0;
      for (let dj = -rad; dj <= rad; dj += Math.max(1, rad >> 1)) for (let di = -rad; di <= rad; di += Math.max(1, rad >> 1)) {
        const ii = Math.max(-1, Math.min(nx, i + di)), jj = Math.max(-1, Math.min(ny, j + dj));
        s += e(ii, jj); n++;
      }
      return s / n;
    };
    let k = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
      const y = e(i, j);
      pos[k * 3] = x0 + ox(i); pos[k * 3 + 1] = y; pos[k * 3 + 2] = y0 + oy(j);
      const dx = (e(i + 1, j) - e(i - 1, j)) / (ox(i + 1) - ox(i - 1)), dz = (e(i, j + 1) - e(i, j - 1)) / (oy(j + 1) - oy(j - 1));
      const l = Math.hypot(dx, 1, dz);
      nor[k * 3] = -dx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = -dz / l;
      ao[k] = Math.max(0.45, Math.min(1, 1 - (blur(i, j) - y) * 0.28));
    }
    // the skirt: a copy of the edge ring, dropped a little below the ground
    const edge: number[] = [];
    for (let i = 0; i < nx; i++) edge.push(i);
    for (let j = 1; j < ny; j++) edge.push(j * nx + nx - 1);
    for (let i = nx - 2; i >= 0; i--) edge.push((ny - 1) * nx + i);
    for (let j = ny - 2; j >= 1; j--) edge.push(j * nx);
    const base = k;
    for (const v of edge) {
      pos[k * 3] = pos[v * 3]; pos[k * 3 + 1] = pos[v * 3 + 1] - 1.2; pos[k * 3 + 2] = pos[v * 3 + 2];
      nor[k * 3] = nor[v * 3]; nor[k * 3 + 1] = nor[v * 3 + 1]; nor[k * 3 + 2] = nor[v * 3 + 2];
      ao[k] = ao[v];
      k++;
    }
    const idx: number[] = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c2 = a + nx, d = c2 + 1;
      // split each quad along the diagonal that follows the land, so ridges do not zig-zag
      if (Math.abs(pos[a * 3 + 1] - pos[d * 3 + 1]) < Math.abs(pos[b * 3 + 1] - pos[c2 * 3 + 1])) idx.push(a, c2, d, a, d, b);
      else idx.push(a, c2, b, b, c2, d);
    }
    for (let s = 0; s < edge.length; s++) {
      const a = edge[s], b = edge[(s + 1) % edge.length], a2 = base + s, b2 = base + ((s + 1) % edge.length);
      idx.push(a, b, a2, b, b2, a2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
    g.setIndex(nv > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.material);
    m.castShadow = true; m.receiveShadow = true;
    if (this.depthMaterial) m.customDepthMaterial = this.depthMaterial;
    m.visible = false;
    m.matrixAutoUpdate = false;
    this.group.add(m);
    c.meshes.set(r, m);
    this.builtVertices += nv;
    return r;
  }

  /**
   * Chooses each chunk's resolution for the current view. `pxPerTile(p)` is how many screen pixels one tile
   * covers at a point. Builds what is missing within a time budget, the most needed first.
   */
  /** Chunks still waiting for the resolution the view wants. */
  pending = 0;

  update(pxPerTile: (p: THREE.Vector3) => number, frustum: THREE.Frustum, budgetMs = 6) {
    this.queue.length = 0;
    const sphere = new THREE.Sphere();
    for (const c of this.chunks) {
      sphere.center.copy(c.center); sphere.center.y = 2; sphere.radius = c.radius;
      if (!frustum.intersectsSphere(sphere)) continue;
      const px = pxPerTile(c.center);
      // at least 7 drawn pixels between vertices
      let want: number = LODS[0];
      for (const r of LODS) if (r <= this.maxLod && px / r >= 7) want = r;
      if (c.meshes.has(want)) this.show(c, want);
      else this.queue.push({ c, r: want });
    }
    this.pending = this.queue.length;
    if (!this.queue.length) return;
    this.queue.sort((a, b) => b.r - a.r);
    const t0 = performance.now();
    for (const q of this.queue) {
      // build up through the levels: a chunk never waits on its finest mesh with nothing better shown
      const next = LODS.find((r) => r > q.c.shown && r <= q.r && !q.c.meshes.has(r)) ?? q.r;
      this.show(q.c, this.build(q.c, next));
      if (next === q.r) this.pending--;
      if (performance.now() - t0 > budgetMs) break;
    }
  }

  /** The resolution the ground is drawn at just now at a point (vertices a tile; 0 off the map). */
  shownAt(x: number, z: number) { return !(x >= 0 && z >= 0 && x < this.el.W && z < this.el.H) ? 0 : this.chunks[Math.floor(z / CHUNK) * Math.ceil(this.el.W / CHUNK) + Math.floor(x / CHUNK)].shown; }

  dispose() {
    for (const c of this.chunks) for (const m of c.meshes.values()) m.geometry.dispose();
  }
}
