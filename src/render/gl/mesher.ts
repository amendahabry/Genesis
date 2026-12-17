// ─── Mesher: textured building geometry in metres ───────────────────────────
// Collects triangles per material, with UVs in metres (so every texture keeps its real-world scale on every
// surface), a colour per vertex (a tint over the texture) and a night-light flag. Shapes are written in a local
// frame (metres; y up), placed in the world by the current transform (a turn about the vertical, the scale from
// metres to tiles, and the building's origin).

import * as THREE from 'three';

export type V3 = [number, number, number];
export type RGB = [number, number, number];

/** How many metres one repeat of each material's texture covers. */
export const REPEAT: Record<string, number> = { thatch: 2.2, daub: 2.6, lime: 2.6, timber: 1.6, planks: 1.8, stone: 2.4, dark: 1, cloth: 1, bark: 1.6 };

class Buf {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; lit: number[] = [];
}

export class Mesher {
  bufs = new Map<string, Buf>();
  /** The local-to-world transform and its rotation alone (for normals). */
  m = new THREE.Matrix4();
  private nm = new THREE.Matrix3();
  private v = new THREE.Vector3();
  /** Whether the walls written now have lit windows at night. */
  lit = 0;

  /** Places the local frame: origin (world, tiles), turn about the vertical (radians), metres to tiles. */
  frame(x: number, y: number, z: number, yaw: number, scale: number) {
    this.m.makeRotationY(yaw).scale(new THREE.Vector3(scale, scale, scale)).setPosition(x, y, z);
    this.nm.setFromMatrix4(new THREE.Matrix4().makeRotationY(yaw));
  }

  private buf(mat: string) { let b = this.bufs.get(mat); if (!b) this.bufs.set(mat, b = new Buf()); return b; }

  /** A triangle (local metres) with its UVs (metres; divided by the material's repeat). */
  tri(mat: string, a: V3, b: V3, c: V3, ua: [number, number], ub: [number, number], uc: [number, number], col: RGB, n?: V3) {
    const B = this.buf(mat);
    let nx: number, ny: number, nz: number;
    if (n) { [nx, ny, nz] = n; } else {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
    }
    this.v.set(nx, ny, nz).applyMatrix3(this.nm).normalize();
    const N = [this.v.x, this.v.y, this.v.z];
    const rep = REPEAT[mat] ?? 2;
    for (const [p, u] of [[a, ua], [b, ub], [c, uc]] as [V3, [number, number]][]) {
      this.v.set(p[0], p[1], p[2]).applyMatrix4(this.m);
      B.pos.push(this.v.x, this.v.y, this.v.z);
      B.nor.push(N[0], N[1], N[2]);
      B.uv.push(u[0] / rep, u[1] / rep);
      B.col.push(col[0], col[1], col[2]);
      B.lit.push(this.lit);
    }
  }

  /** A planar quad a-b-c-d (counter-clockwise seen from its front); u runs a→b, v runs a→d (metres). */
  quad(mat: string, a: V3, b: V3, c: V3, d: V3, col: RGB, u0 = 0, v0 = 0) {
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const ad = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const dc = Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]);
    this.tri(mat, a, b, c, [u0, v0], [u0 + ab, v0], [u0 + dc, v0 + ad], col);
    this.tri(mat, a, c, d, [u0, v0], [u0 + dc, v0 + ad], [u0, v0 + ad], col);
  }

  /**
   * A box centred at (cx, cy, cz) with full sizes (sx, sy, sz), turned by `yaw` about its own centre. The texture's
   * v runs along `grain` (the wood's grain along a beam's length; 'y' for walls). No bottom face.
   */
  box(mat: string, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: RGB, grain: 'x' | 'y' | 'z' = 'y', yaw = 0, bottom = false) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (x: number, y: number, z: number): V3 => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    // each face: its four corners (counter-clockwise from outside) and which local axes run along u and v
    const faces: [V3[], 'x' | 'y' | 'z', 'x' | 'y' | 'z'][] = [
      [[P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz)], 'x', 'z'], // top
      [[P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)], 'x', 'y'], // +z
      [[P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz)], 'x', 'y'], // -z
      [[P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz)], 'z', 'y'], // +x
      [[P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz)], 'z', 'y'], // -x
    ];
    if (bottom) faces.push([[P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, -hy, hz), P(-hx, -hy, hz)], 'x', 'z']);
    const size = { x: sx, y: sy, z: sz };
    // offsets so neighbouring boxes do not repeat the same patch of texture
    const o = (cx * 0.37 + cz * 0.61 + cy * 0.23) % 7;
    for (const [q, ua, va] of faces) {
      let su = size[ua], sv = size[va];
      // turn the texture so v runs along the grain when the grain lies in this face
      const swap = grain !== va && grain === ua;
      if (swap) [su, sv] = [sv, su];
      const uv = swap
        ? [[o, o + sv], [o, o], [o + su, o], [o + su, o + sv]] as [number, number][]
        : [[o, o], [o + su, o], [o + su, o + sv], [o, o + sv]] as [number, number][];
      const sh = q === faces[0][0] ? 1 : 0.96;
      const cc: RGB = [col[0] * sh, col[1] * sh, col[2] * sh];
      this.tri(mat, q[0], q[1], q[2], uv[0], uv[1], uv[2], cc);
      this.tri(mat, q[0], q[2], q[3], uv[0], uv[2], uv[3], cc);
    }
  }

  /** A round log or post from a to b, radius r (bark-like wood along its length). */
  log(mat: string, a: V3, b: V3, r: number, col: RGB, seg = 6, caps = true) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const L = d.length(); d.normalize();
    const up = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const e1 = new THREE.Vector3().crossVectors(d, up).normalize(), e2 = new THREE.Vector3().crossVectors(e1, d).normalize();
    const ring = (p: V3, k: number): V3 => { const t = (k / seg) * Math.PI * 2; return [p[0] + (e1.x * Math.cos(t) + e2.x * Math.sin(t)) * r, p[1] + (e1.y * Math.cos(t) + e2.y * Math.sin(t)) * r, p[2] + (e1.z * Math.cos(t) + e2.z * Math.sin(t)) * r]; };
    const circ = 2 * Math.PI * r;
    for (let k = 0; k < seg; k++) {
      const a0 = ring(a, k), a1 = ring(a, k + 1), b0 = ring(b, k), b1 = ring(b, k + 1);
      const t = ((k + 0.5) / seg) * Math.PI * 2;
      const n: V3 = [e1.x * Math.cos(t) + e2.x * Math.sin(t), e1.y * Math.cos(t) + e2.y * Math.sin(t), e1.z * Math.cos(t) + e2.z * Math.sin(t)];
      const u0 = (k / seg) * circ, u1 = ((k + 1) / seg) * circ;
      this.tri(mat, a0, b1, a1, [u0, 0], [u1, L], [u1, 0], col, n);
      this.tri(mat, a0, b0, b1, [u0, 0], [u0, L], [u1, L], col, n);
    }
    if (caps) for (const [p, s] of [[a, -1], [b, 1]] as [V3, number][]) {
      const n: V3 = [d.x * s, d.y * s, d.z * s];
      for (let k = 0; k < seg; k++) {
        const p0 = ring(p, k), p1 = ring(p, k + 1);
        const cc: RGB = [col[0] * 1.25, col[1] * 1.15, col[2] * 1.0]; // the cut end is paler
        if (s > 0) this.tri(mat, p, p1, p0, [0, 0], [r, 0], [0, r], cc, n); else this.tri(mat, p, p0, p1, [0, 0], [r, 0], [0, r], cc, n);
      }
    }
  }

  /** A sloped slab (a roof's pitch) with thickness: top a-b-c-d, the underside `t` below along its normal, and its edges. */
  slab(mat: string, a: V3, b: V3, c: V3, d: V3, t: number, col: RGB, under: RGB, edges = [true, true, true, true]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz); nx /= L; ny /= L; nz /= L;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const dn = (p: V3): V3 => [p[0] - nx * t, p[1] - ny * t, p[2] - nz * t];
    const top = [a, b, c, d], bot = top.map(dn);
    // the top: wound to face up (u along a→b, v along a→d)
    const up = (ux * vy - 0) !== 0;
    void up;
    this.orientQuad(mat, a, b, c, d, [nx, ny, nz], col);
    this.orientQuad(mat, bot[0], bot[1], bot[2], bot[3], [-nx, -ny, -nz], under);
    for (let k = 0; k < 4; k++) {
      if (!edges[k]) continue;
      const p = top[k], q = top[(k + 1) % 4], pb = bot[k], qb = bot[(k + 1) % 4];
      const mx = (p[0] + q[0]) / 2 - (a[0] + b[0] + c[0] + d[0]) / 4, mz = (p[2] + q[2]) / 2 - (a[2] + b[2] + c[2] + d[2]) / 4, my = (p[1] + q[1]) / 2 - (a[1] + b[1] + c[1] + d[1]) / 4;
      this.orientQuad(mat, p, q, qb, pb, [mx, my, mz], [col[0] * 0.8, col[1] * 0.78, col[2] * 0.75]);
    }
  }

  /** A quad wound so that it faces `out`. */
  orientQuad(mat: string, a: V3, b: V3, c: V3, d: V3, out: V3, col: RGB) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * out[0] + ny * out[1] + nz * out[2] < 0) this.quad(mat, a, d, c, b, col);
    else this.quad(mat, a, b, c, d, col);
  }

  /** A triangle wound to face `out`, UVs from its own plane (metres). */
  orientTri(mat: string, a: V3, b: V3, c: V3, out: V3, col: RGB) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    // planar UVs: u along a→b, v up the triangle
    const ab = Math.hypot(ux, uy, uz);
    const ex = ux / ab, ey = uy / ab, ez = uz / ab;
    const proj = (p: V3): [number, number] => { const px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2]; const u = px * ex + py * ey + pz * ez; return [u, Math.hypot(px - u * ex, py - u * ey, pz - u * ez)]; };
    if (nx * out[0] + ny * out[1] + nz * out[2] < 0) this.tri(mat, a, c, b, proj(a), proj(c), proj(b), col);
    else this.tri(mat, a, b, c, proj(a), proj(b), proj(c), col);
  }

  /** An upright cylinder wall (a round house), open at top and bottom, with u around it. */
  ring(mat: string, cx: number, cz: number, r: number, y0: number, y1: number, col: RGB, seg = 16) {
    const circ = 2 * Math.PI * r;
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
      const p = (a: number, y: number): V3 => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
      const n: V3 = [Math.cos(am), 0, Math.sin(am)];
      const u0 = (k / seg) * circ, u1 = ((k + 1) / seg) * circ;
      this.tri(mat, p(a0, y0), p(a1, y1), p(a1, y0), [u0, y0], [u1, y1], [u1, y0], col, n);
      this.tri(mat, p(a0, y0), p(a0, y1), p(a1, y1), [u0, y0], [u0, y1], [u1, y1], col, n);
    }
  }

  /** A cone roof with thickness: from radius r at height y up to the apex at y + h; u around, v down the slope. */
  cone(mat: string, cx: number, cz: number, r: number, y: number, h: number, t: number, col: RGB, under: RGB, seg = 18) {
    const slant = Math.hypot(r, h);
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
      const p = (a: number, rr: number, yy: number): V3 => [cx + Math.cos(a) * rr, yy, cz + Math.sin(a) * rr];
      const n: V3 = [Math.cos(am) * h / slant, r / slant, Math.sin(am) * h / slant];
      const apex: V3 = [cx, y + h, cz];
      const u0 = (k / seg) * 2 * Math.PI * r, u1 = ((k + 1) / seg) * 2 * Math.PI * r;
      this.tri(mat, p(a0, r, y), apex, p(a1, r, y), [u0, slant], [(u0 + u1) / 2, 0], [u1, slant], col, n);
      // the thick eave: a band below the rim, and the underside
      this.tri(mat, p(a0, r, y), p(a1, r, y), p(a1, r - t * 0.2, y - t), [u0, 0], [u1, 0], [u1, t], [col[0] * 0.8, col[1] * 0.78, col[2] * 0.75], [n[0], -0.3, n[2]]);
      this.tri(mat, p(a0, r, y), p(a1, r - t * 0.2, y - t), p(a0, r - t * 0.2, y - t), [u0, 0], [u1, t], [u0, t], [col[0] * 0.8, col[1] * 0.78, col[2] * 0.75], [n[0], -0.3, n[2]]);
      const apexU: V3 = [cx, y + h - t * 1.4, cz];
      this.tri(mat, p(a1, r - t * 0.2, y - t), apexU, p(a0, r - t * 0.2, y - t), [u1, 0], [(u0 + u1) / 2, slant], [u0, 0], under, [-n[0], -n[1], -n[2]]);
    }
  }

  /** The geometry of one material (null if nothing was written in it). */
  geometry(mat: string): THREE.BufferGeometry | null {
    const B = this.bufs.get(mat);
    if (!B || !B.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3));
    g.setAttribute('aLit', new THREE.Float32BufferAttribute(B.lit, 1));
    g.computeBoundingSphere();
    return g;
  }

  get triangles() { let n = 0; for (const b of this.bufs.values()) n += b.pos.length / 9; return n; }
}
