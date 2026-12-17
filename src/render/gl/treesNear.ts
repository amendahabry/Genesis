// ─── Trees up close ─────────────────────────────────────────────────────────
// The forest's near level of detail (trees.ts chooses which trees are near): a trunk and limbs of bark
// (textured, CC0 scans), and a crown of leaf-cluster cards from the vegetation atlas (assets.ts: leaves
// cut from ambientCG's scanned leaf sets, composed into clusters by tools/assets/textures.py).
// - Broadleaves: a trunk that forks into a few limbs; around 70 cards in a lumpy crown, each lit as part of
//   the crown's volume (its normal points out from the crown's centre), so the tree reads as a mass of
//   leaves with a lit side and a shaded side, not as flat cards.
// - Conifers: a straight trunk and whorls of drooping branch cards, longer at the bottom.
// The same size, sway and seasons as the far trees (trees.ts): autumn turns a broadleaf tree by tree (the
// atlas's autumn cell), a cold winter strips it to its limbs, and conifers carry snow.
// Sizes are in tiles, matching the far trees (a broadleaf about 0.36 tall: 13 m).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { vegRect, METRE } from './assets';

const rnd = (seed: number) => { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** A tapered limb of bark from a to b (tiles), radius r0 to r1, UVs in bark repeats (1.6 m). */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, seg = 7) {
  const L = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, L, seg, 1, false);
  // UVs: around in metres of circumference, along in metres, over the bark's repeat
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const circ = 2 * Math.PI * ((r0 + r1) / 2) / METRE / 1.6, len = L / METRE / 1.6;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(0.5, circ), uv.getY(i) * len);
  g.translate(0, L / 2, 0);
  const dir = new THREE.Vector3().subVectors(b, a).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  g.translate(a.x, a.y, a.z);
  return g;
}

/** Tags a geometry's vertices: aPart 0 bark, 1 leaves; aCard the card's random (picks its atlas cell). */
function tag(g: THREE.BufferGeometry, part: number, card = 0) {
  const ng = g.index ? g.toNonIndexed() : g;
  const n = ng.attributes.position.count;
  ng.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  ng.setAttribute('aCard', new THREE.BufferAttribute(new Float32Array(n).fill(card), 1));
  ng.setAttribute('aAO', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  return ng;
}

/**
 * Bakes the crown's own shade into its leaves: darker deep inside the crown and on its underside, where little sky
 * reaches (the leaves' occlusion; the sun's shadows come on top).
 */
function shade(g: THREE.BufferGeometry, centre: THREE.Vector3, R: number, RY: number) {
  const pos = g.attributes.position as THREE.BufferAttribute, ao = g.attributes.aAO as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const dx = (pos.getX(i) - centre.x) / R, dy = (pos.getY(i) - centre.y) / RY, dz = (pos.getZ(i) - centre.z) / R;
    const out = Math.min(1, Math.hypot(dx, dy, dz));
    const up = Math.max(0, Math.min(1, dy * 0.5 + 0.5));
    ao.setX(i, 0.35 + 0.65 * Math.pow(out, 1.3) * (0.55 + 0.45 * up));
  }
}

/**
 * A leaf card: a quad of size w × h centred at c, facing `n` (roughly), turned by `roll`; its normals point out
 * from the crown's centre (lit as part of the crown); UVs 0..1 in its atlas cell.
 */
function card(c: THREE.Vector3, n: THREE.Vector3, w: number, h: number, roll: number, crown: THREE.Vector3, cardR: number, anchor: 'centre' | 'left' = 'centre') {
  const g = new THREE.PlaneGeometry(w, h);
  if (anchor === 'left') g.translate(w / 2, 0, 0);
  g.rotateZ(roll);
  g.lookAt(n); // turns +z to n (PlaneGeometry faces +z)
  g.translate(c.x, c.y, c.z);
  const pos = g.attributes.position as THREE.BufferAttribute, nor = g.attributes.normal as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(crown);
    v.y *= 0.7;
    v.normalize().lerp(new THREE.Vector3(0, 1, 0), 0.25).normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
  return tag(g, 1, cardR);
}

/** A broadleaf: trunk, limbs and a crown of leaf clusters (two groups: bark, then leaves). */
export function nearBroadleaf(seed: number) {
  const r = rnd(seed);
  const bark: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = [];
  const base = new THREE.Vector3(0, -0.01, 0), fork = new THREE.Vector3((r() - 0.5) * 0.02, 0.13 + r() * 0.03, (r() - 0.5) * 0.02);
  bark.push(tag(limb(base, fork, 0.011, 0.008), 0));
  // the root flare
  bark.push(tag(limb(new THREE.Vector3(0, -0.012, 0), new THREE.Vector3(0, 0.012, 0), 0.016, 0.011), 0));
  const crown = new THREE.Vector3(0, 0.255, 0);
  const R = 0.12, RY = 0.105;
  const ends: THREE.Vector3[] = [];
  const nl = 4 + Math.floor(r() * 2);
  for (let k = 0; k < nl; k++) {
    const a = (k / nl) * Math.PI * 2 + r() * 0.8;
    const end = new THREE.Vector3(Math.cos(a) * R * (0.45 + r() * 0.3), crown.y + (r() - 0.3) * RY * 0.8, Math.sin(a) * R * (0.45 + r() * 0.3));
    bark.push(tag(limb(fork, end, 0.0065, 0.0025, 5), 0));
    // a twig onward
    const tip = end.clone().add(new THREE.Vector3(Math.cos(a + 0.6) * 0.03, 0.03 + r() * 0.03, Math.sin(a + 0.6) * 0.03));
    bark.push(tag(limb(end, tip, 0.0025, 0.0011, 4), 0));
    ends.push(end, tip);
  }
  bark.push(tag(limb(fork, new THREE.Vector3(fork.x, crown.y + RY * 0.7, fork.z), 0.006, 0.0018, 5), 0));
  // the crown: clusters about the limbs' ends, filling an irregular ellipsoid (a few lobes), denser outside
  const lobes = Array.from({ length: 3 + Math.floor(r() * 3) }, () => new THREE.Vector3((r() - 0.5) * R * 1.1, crown.y + (r() - 0.4) * RY * 0.9, (r() - 0.5) * R * 1.1));
  const N = 74;
  for (let k = 0; k < N; k++) {
    const lobe = lobes[k % lobes.length];
    const d = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
    if (d.lengthSq() > 1) d.normalize();
    const shell = 0.55 + 0.45 * Math.sqrt(r());
    const c = new THREE.Vector3(lobe.x * 0.5 + d.x * R * shell, lobe.y * 0.5 + crown.y * 0.5 + d.y * RY * shell, lobe.z * 0.5 + d.z * R * shell);
    const out = c.clone().sub(crown); out.y *= 0.6;
    const n = out.normalize().add(new THREE.Vector3((r() - 0.5) * 0.9, 0.35 + r() * 0.4, (r() - 0.5) * 0.9)).normalize();
    const s = 0.065 + r() * 0.035;
    const cg = card(c, n, s, s, r() * Math.PI * 2, crown, r());
    shade(cg, crown, R * 1.1, RY * 1.1);
    leaves.push(cg);
  }
  return group(bark, leaves);
}

/** A conifer: a straight trunk and whorls of drooping branch cards, longest at the bottom. */
export function nearConifer(seed: number) {
  const r = rnd(seed);
  const bark: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = [];
  const H = 0.37;
  bark.push(tag(limb(new THREE.Vector3(0, -0.01, 0), new THREE.Vector3(0, H, 0), 0.0085, 0.0012, 7), 0));
  const crown = new THREE.Vector3(0, H * 0.45, 0);
  const whorls = 17;
  for (let k = 0; k < whorls; k++) {
    const t = k / (whorls - 1);
    const y = 0.06 + t * (H - 0.07);
    const L = 0.115 * (1 - t) ** 0.9 + 0.022;
    const per = 9 + Math.floor((1 - t) * 4);
    for (let j = 0; j < per; j++) {
      const a = (j / per) * Math.PI * 2 + k * 0.7 + r() * 0.4;
      const droop = -0.1 - r() * 0.14 - (1 - t) * 0.12;
      const dir = new THREE.Vector3(Math.cos(a), droop, Math.sin(a)).normalize();
      // the card lies along its branch (its left edge at the trunk), turned to face mostly up and out
      // the spray fills the middle band of its atlas cell (v 0.22 to 0.78), sprig tips one way: the card is cut to
      // that band, and every other card is mirrored, so the tips do not all swirl the same way round the trunk
      const g = new THREE.PlaneGeometry(L, L * 0.5);
      const guv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < guv.count; i++) { const v = guv.getY(i); guv.setY(i, 0.22 + 0.56 * ((j + k) % 2 ? 1 - v : v)); }
      g.translate(L / 2, 0, 0);
      g.rotateX(-Math.PI / 2 + ((j + k) % 2 ? -0.35 : 0.35) + (r() - 0.5) * 0.3); // nearly flat, tipped a little (alternately, with the mirrored cards: no twist)
      g.rotateZ(Math.atan2(dir.y, Math.hypot(dir.x, dir.z)));
      g.rotateY(-a);
      g.translate(0, y, 0);
      const pos = g.attributes.position as THREE.BufferAttribute, nor = g.attributes.normal as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.set(pos.getX(i), (pos.getY(i) - crown.y) * 0.5, pos.getZ(i)).normalize().lerp(new THREE.Vector3(0, 1, 0), 0.35).normalize();
        nor.setXYZ(i, v.x, v.y, v.z);
      }
      const tg = tag(g, 1, r());
      // a conifer's shade: deeper towards the trunk and down the tree
      const tp = tg.attributes.position as THREE.BufferAttribute, ao = tg.attributes.aAO as THREE.BufferAttribute;
      for (let i = 0; i < tp.count; i++) {
        const out = Math.min(1, Math.hypot(tp.getX(i), tp.getZ(i)) / Math.max(0.02, L));
        ao.setX(i, (0.38 + 0.62 * out) * (0.7 + 0.3 * t));
      }
      leaves.push(tg);
    }
  }
  // (no separate leader card: drawn flat it read as a little flag on every top; the last whorls make the tip)
  return group(bark, leaves);
}

function group(bark: THREE.BufferGeometry[], leaves: THREE.BufferGeometry[]) {
  for (const g of [...bark, ...leaves]) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'aPart', 'aCard', 'aAO'].includes(k)) g.deleteAttribute(k);
  const b = mergeGeometries(bark)!, l = mergeGeometries(leaves)!;
  const g = mergeGeometries([b, l], true)!;
  return g;
}

/** The atlas cells a tree's cards may use (as vec4 u0, v0, u1, v1). */
export const LEAF_CELLS = {
  broad: vegRect('broad'), broad2: vegRect('broad2'), beech: vegRect('beech'), autumn: vegRect('autumn'), conifer: vegRect('conifer'),
};
