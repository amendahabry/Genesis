// ─── The Embodied World: a person's body ────────────────────────────────────────
// One person, built from how they look (src/sim/appearance.ts) as one skinned mesh: a skeleton of 21 bones, and
// every part of them merged into a single geometry with vertex colours (one draw call a person). The style is our
// own: smooth, softly lit folk figures with readable faces at street distance, not boxes and not a photo. Nothing
// here comes from a downloaded model.
//
// - Face: a skull shaped from a sphere by the person's genes (jaw, cheekbones, chin, forehead), a nose of their own
//   length and bridge, eyes with whites, irises of their colour and lids that droop with age, brows, lips on a jaw
//   that opens to speak, ears; hair in their cut, a beard, headwear.
// - Body: height, shoulders and hips by sex, build and age (a child's large head and short legs; an old person's bend),
//   and weight.
// - Clothes: the garment of their era and trade in their colours (tunic and hose, dress, robe, smock, hide wrap),
//   sleeves, belt, apron, cloak, trims and patches; shoes; the tool of their trade in hand.
//
// Animation (`animate`) is worked out each frame from what presence says they are doing (src/sim/presence.ts):
// walking (the stride follows the distance moved, so feet never slide), standing (breathing, shifting weight, looking
// about), working with their tool, sitting, kneeling, gazing up, eating, and talking (gestures and nods while they
// speak, stillness and a tilt of the head while they listen).

import * as THREE from 'three';
import type { Appearance, Tool } from '../../sim/appearance';
import type { Act } from '../../sim/presence';

// ─── bones ─────────────────────────────────────────────────────────────────────
export const B = { root: 0, hips: 1, spine: 2, chest: 3, neck: 4, head: 5, jaw: 6, lUp: 7, lFore: 8, lHand: 9, rUp: 10, rFore: 11, rHand: 12, lThigh: 13, lShin: 14, lFoot: 15, rThigh: 16, rShin: 17, rFoot: 18, cloak: 19, tool: 20 } as const;
const PARENT = [-1, 0, 1, 2, 3, 4, 5, 3, 7, 8, 3, 10, 11, 1, 13, 14, 1, 16, 17, 3, 12];

/** Where the body's joints are, for a person (metres, standing, facing +z). */
interface Dims {
  H: number; hh: number; chin: number; neck: number; shoulderY: number; shoulderX: number; chestY: number; waistY: number;
  hipY: number; hipX: number; kneeY: number; ankleY: number; upper: number; fore: number; hand: number;
  torsoW: number; torsoD: number; waistW: number; hipW: number; limbR: number; legR: number; girth: number;
}
function dimsOf(a: Appearance): Dims {
  const H = a.stature, grown = Math.min(1, Math.max(0, a.age) / 18), k = H / 1.7;
  const ratio = 4.3 + grown * 3.0; // heads to the body: a toddler's 4.3, a grown person's 7.3
  const hh = H / ratio;
  const legFrac = 0.44 + grown * 0.09;
  const hipY = H * legFrac, chin = H - hh, neck = chin - hh * 0.22;
  const male = a.sex === 1, b = a.build - 0.5, wt = a.weight - 0.5;
  const sx = (male ? 0.205 : 0.178) * k * (1 + b * 0.22) * (0.75 + grown * 0.25);
  return {
    H, hh, chin, neck, hipY,
    shoulderY: neck - hh * 0.06, shoulderX: sx,
    chestY: hipY + (neck - hipY) * 0.62, waistY: hipY + (neck - hipY) * 0.3,
    hipX: (male ? 0.09 : 0.1) * k * (0.8 + grown * 0.2),
    kneeY: hipY * 0.52, ankleY: H * 0.04,
    upper: (neck - hipY) * 0.62 + hh * 0.1, fore: (neck - hipY) * 0.55, hand: hh * 0.75,
    torsoW: sx * 0.92, torsoD: sx * (0.62 + wt * 0.25), waistW: sx * (male ? 0.78 : 0.68) * (1 + wt * 0.35), hipW: (male ? 0.16 : 0.185) * k * (1 + wt * 0.2) * (0.8 + grown * 0.2),
    limbR: 0.042 * k * (1 + b * 0.3 + wt * 0.15), legR: 0.062 * k * (1 + b * 0.2 + wt * 0.2), girth: 1 + wt * 0.4,
  };
}

// ─── building geometry ─────────────────────────────────────────────────────────
type V3 = [number, number, number];
type BoneOf = (p: V3) => [number, number, number, number]; // bone a, bone b, weight of a (b gets the rest), unused
const fixed = (b: number): BoneOf => () => [b, b, 1, 0];

class Build {
  pos: number[] = []; nor: number[] = []; col: number[] = []; si: number[] = []; sw: number[] = []; idx: number[] = [];
  private c = new THREE.Color();
  /** Add a three geometry (already placed in the body's space) in one colour, skinned by `bone`. */
  add(g: THREE.BufferGeometry, hex: string, bone: BoneOf, shadeFn?: (p: V3, n: V3) => number) {
    const P = g.attributes.position, N = g.attributes.normal, base = this.pos.length / 3;
    this.c.set(hex); // three converts the sRGB hex to its linear working space
    for (let i = 0; i < P.count; i++) {
      const p: V3 = [P.getX(i), P.getY(i), P.getZ(i)], n: V3 = [N.getX(i), N.getY(i), N.getZ(i)];
      this.pos.push(...p); this.nor.push(...n);
      const s = shadeFn ? shadeFn(p, n) : 1;
      this.col.push(this.c.r * s, this.c.g * s, this.c.b * s);
      const [ba, bb, wa] = bone(p);
      this.si.push(ba, bb, 0, 0); this.sw.push(wa, 1 - wa, 0, 0);
    }
    const I = g.index;
    if (I) for (let i = 0; i < I.count; i++) this.idx.push(base + I.getX(i));
    else for (let i = 0; i < P.count; i++) this.idx.push(base + i);
    g.dispose();
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
const ell = (c: V3, r: V3, seg = 14, rings = 10) => { const g = new THREE.SphereGeometry(1, seg, rings); g.scale(r[0], r[1], r[2]); g.translate(c[0], c[1], c[2]); return g; };
/** A tapered limb from a to b, rounded at both ends. */
function limb(a: V3, b: V3, ra: number, rb: number, seg = 10) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = 4, pts: THREE.Vector2[] = [];
  for (let i = 0; i <= n; i++) { const ang = -Math.PI / 2 + (i / n) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.max(1e-4, ra * Math.cos(ang)), ra * Math.sin(ang) * 0.8)); }
  for (let i = 0; i <= n; i++) { const ang = (i / n) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.max(1e-4, rb * Math.cos(ang)), len + rb * Math.sin(ang) * 0.8)); }
  const g = new THREE.LatheGeometry(pts, seg);
  // the lathe runs up +y from a: turn it to point at b
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  g.translate(a[0], a[1], a[2]);
  return g;
}
/** A shell of revolution with an elliptical section: [half-width, y] from bottom to top, depth = width × d. */
function shell(profile: [number, number][], d: number, seg = 20, z0 = 0, open = false) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(1e-4, r), y)), seg);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) P.setZ(i, P.getZ(i) * d + z0);
  if (open) g.computeVertexNormals();
  g.computeVertexNormals();
  return g;
}
const between = (b0: number, b1: number, y0: number, y1: number): BoneOf => (p) => { const t = Math.min(1, Math.max(0, (p[1] - y0) / (y1 - y0))); return [b0, b1, 1 - t, 0]; };

// ─── a person ──────────────────────────────────────────────────────────────────
export interface Figure {
  root: THREE.Group; mesh: THREE.SkinnedMesh; bones: THREE.Bone[]; d: Dims; a: Appearance;
  seat: THREE.Mesh; // a stool, shown when sitting where there is nothing to sit on
  phase: number; last?: THREE.Vector3; // the stride: distance walked
  look: number; // where the head turns while idle
}

let MAT: THREE.MeshStandardMaterial | null = null;
const material = () => (MAT ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, envMapIntensity: 0.6 }));
let SEAT: THREE.BufferGeometry | null = null;

export function buildFigure(a: Appearance): Figure {
  const d = dimsOf(a), b = new Build(), C = a.clothes, male = a.sex === 1;
  const g = a.genes, grown = Math.min(1, a.age / 18);
  const skinShade = (p: V3, n: V3) => 0.92 + n[1] * 0.08; // a little lighter where light falls from above
  const cloth = (p: V3, n: V3) => 0.9 + n[1] * 0.1 + Math.sin(p[1] * 90 + p[0] * 40) * 0.025; // the weave catches the light

  // ── head (in the body's space; the head bone sits at the top of the neck)
  const hh = d.hh, headC: V3 = [0, d.chin + hh * 0.52, hh * 0.02];
  const hw = hh * (0.36 + g.cheek * 0.04), hd = hh * 0.46;
  const skull = new THREE.SphereGeometry(1, 44, 34), SP = skull.attributes.position;
  const sm = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const jawW = 0.7 + g.jaw * 0.2 + (male ? 0.05 : 0) + a.wrinkles * 0.04;
  for (let i = 0; i < SP.count; i++) {
    let x = SP.getX(i), y = SP.getY(i), z = SP.getZ(i);
    const low = sm(0, -0.9, y), fwd = sm(0.1, 0.7, z);
    x *= 1 + (jawW - 1) * low; // the jaw narrows to the chin
    z *= 1 - sm(-0.45, -1, y) * 0.22 * (1 - fwd * 0.5);
    z += (g.chin - 0.4) * 0.1 * sm(-0.5, -0.95, y) * fwd; // the chin
    x *= 1 + g.cheek * 0.05 * Math.exp(-(((y + 0.05) / 0.22) ** 2)) * fwd; // cheekbones
    z -= (0.5 - g.forehead) * 0.08 * sm(0.2, 0.9, y) * fwd; // the brow slopes or stands
    z -= 0.06 * fwd * Math.exp(-((x / 0.45) ** 2)) * Math.exp(-(((y + 0.05) / 0.35) ** 2)) * 0.6; // the face is flatter than the skull
    y *= 1 + 0.06 * sm(0.3, 1, y); // a little more crown
    SP.setXYZ(i, x * hw, y * hh * 0.5, z * hd);
  }
  skull.computeVertexNormals();
  // the face's surface, for setting features on it: depth at (x, y) from the nearest front vertices
  const FV: V3[] = []; for (let i = 0; i < SP.count; i++) if (SP.getZ(i) > 0) FV.push([SP.getX(i), SP.getY(i), SP.getZ(i)]);
  const surf = (x: number, y: number) => {
    const ly = y - headC[1];
    let W = 0, Z = 0;
    for (const v of FV) { const dd = (v[0] - x) ** 2 + (v[1] - ly) ** 2, k = 1 / (dd + 1e-6) ** 2; W += k; Z += v[2] * k; }
    return headC[2] + Z / W;
  };
  const bare = skull.clone(); // the head's own shape, for a beard to grow on
  skull.translate(...headC);
  const headBone: BoneOf = (p) => (p[1] < d.chin + hh * 0.3 && p[2] > hh * 0.05 && Math.abs(p[0]) < hw * 0.75 ? [B.jaw, B.head, Math.min(1, (d.chin + hh * 0.3 - p[1]) / (hh * 0.2)), 0] : [B.head, B.head, 1, 0]);
  b.add(skull, a.skin, headBone, skinShade);
  const eyeY = d.chin + hh * (0.53 + (1 - grown) * 0.03), gap = hh * (0.1 + g.eyeGap * 0.025), er = hh * (0.036 + g.eyeSize * 0.009) * (1.15 - grown * 0.15);
  // ears, at the sides
  for (const s of [-1, 1]) b.add(ell([s * hw * 0.96, eyeY - hh * 0.07, headC[2] - hd * 0.08], [hh * 0.028, hh * (0.075 + g.ears * 0.03), hh * 0.05], 10, 8), a.skin, fixed(B.head), (p, n) => skinShade(p, n) * 0.95);
  // eyes set into the face: whites, irises of their colour, pupils; lids that close a little more with age; brows
  for (const s of [-1, 1]) {
    const ex = s * gap, ez = surf(ex, eyeY) - er * 0.55;
    b.add(ell([ex, eyeY, ez], [er, er * 0.7, er * 0.7], 12, 8), '#e9e1d2', fixed(B.head));
    b.add(ell([ex, eyeY - er * 0.05, ez + er * 0.55], [er * 0.5, er * 0.5, er * 0.18], 10, 8), a.eyes, fixed(B.head));
    b.add(ell([ex, eyeY - er * 0.05, ez + er * 0.66], [er * 0.22, er * 0.22, er * 0.08], 8, 6), '#120c08', fixed(B.head));
    const droop = 0.2 + a.wrinkles * 0.25;
    b.add(ell([ex, eyeY + er * (0.62 - droop * 0.45), ez + er * 0.2], [er * 1.08, er * (0.36 + droop * 0.15), er * 0.62], 12, 8), a.skin, fixed(B.head), skinShade);
    const bw = hh * (0.009 + g.brow * 0.007 + (male ? 0.005 : 0)), by = eyeY + er * 1.55;
    b.add(ell([ex + s * er * 0.12, by, surf(ex, by) + bw * 0.3], [er * 1.2, bw, er * 0.3], 10, 6), a.brows, fixed(B.head));
  }
  // the nose: a bridge from between the eyes down to its tip, and the wings either side
  const nl = hh * (0.19 + g.noseLen * 0.06), np = hh * (0.05 + g.nose * 0.035), nw = hh * (0.075 + g.nose * 0.03);
  const tipY = eyeY - nl, tipZ = surf(0, tipY) + np;
  {
    // the nose as one smooth wedge: a bridge between the eyes that widens and comes forward to the tip
    const nose = new THREE.SphereGeometry(1, 16, 14), NP = nose.attributes.position;
    for (let i = 0; i < NP.count; i++) {
      const x = NP.getX(i), y = NP.getY(i), z = NP.getZ(i), u = (1 - y) / 2; // 0 at the bridge, 1 at the tip
      const wide = nw * (0.18 + g.noseBridge * 0.08 + u * u * 0.32), out = np * (0.25 + u * 0.75);
      const yy = eyeY - er * 0.3 - u * (nl - nw * 0.1);
      NP.setXYZ(i, x * wide, yy + (y < -0.85 ? (y + 0.85) * nw * 0.6 : 0), surf(0, yy) - hh * 0.006 + Math.max(0, z) * out + Math.min(0, z) * hh * 0.01);
    }
    nose.computeVertexNormals();
    b.add(nose, a.skin, fixed(B.head), skinShade);
    for (const s of [-1, 1]) b.add(ell([s * nw * 0.34, tipY + nw * 0.12, surf(s * nw * 0.34, tipY) + np * 0.25], [nw * 0.22, nw * 0.17, np * 0.3], 10, 8), a.skin, fixed(B.head), (p, n) => skinShade(p, n) * 0.95);
  }
  // lips on the face; the lower one on the jaw, so the mouth opens to speak
  const mouthY = d.chin + hh * 0.2, mw = hh * (0.15 + g.lips * 0.04) * (male ? 1 : 0.95), mz = surf(0, mouthY);
  const front = mz;
  b.add(ell([0, mouthY + hh * 0.011, mz - hh * 0.006], [mw * 0.5, hh * (0.012 + g.lips * 0.006), hh * 0.016], 12, 6), a.lips, fixed(B.head));
  b.add(ell([0, mouthY - hh * 0.014, mz - hh * 0.008], [mw * 0.45, hh * (0.014 + g.lips * 0.007), hh * 0.016], 12, 6), a.lips, fixed(B.jaw));
  b.add(ell([0, mouthY - hh * 0.001, mz - hh * 0.012], [mw * 0.47, hh * 0.004, hh * 0.012], 10, 4), '#3a1c18', fixed(B.jaw));
  // lines of age
  if (a.wrinkles > 0.3) for (const s of [-1, 1]) { const x = s * mw * 0.62, y = mouthY + hh * 0.05; b.add(ell([x, y, surf(x, y) - hh * 0.002], [hh * 0.005, hh * 0.045 * a.wrinkles, hh * 0.006], 6, 6), '#000000', fixed(B.head), () => 0.3); }
  if (a.wrinkles > 0.5) for (let i = 0; i < 2; i++) { const y = eyeY + er * 2.4 + i * hh * 0.03; b.add(ell([0, y, surf(0, y) - hh * 0.004], [hw * 0.26, hh * 0.0025, hh * 0.006], 10, 4), '#000000', fixed(B.head), () => 0.3); }
  // hair
  addHair(b, a, d, headC, hw, hd);
  // beard
  if (a.beard !== 'none') {
    const full = a.beard === 'full', bs = full ? 1.09 : 1.035;
    // grown on the face itself: over the jaw, chin and cheeks below the cheekbones, leaving the mouth;
    // outside the beard the shell sinks under the skin, so its edge is where two smooth surfaces meet
    const beard = bare.clone(), BP = beard.attributes.position, my = (mouthY - headC[1]) / (hh * 0.5), thick = full ? 0.1 : 0.035;
    const sm = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    for (let i = 0; i < BP.count; i++) {
      const x = BP.getX(i), y = BP.getY(i), z = BP.getZ(i), ux = x / hw, uy = y / (hh * 0.5), uz = z / hd;
      const side = sm(0.35, 0.75, Math.abs(ux)), top = -0.1 * side + (my + 0.16) * (1 - side); // up the sides to the ears; at the front, from just above the lips
      let k = sm(top + 0.04, top - 0.1, uy) * sm(-0.55, -0.25, uz + (uy < -0.7 ? 0.5 : 0)); // not round the back of the neck
      const m = (ux / 0.3) ** 2 + ((uy - my) / 0.09) ** 2;
      if (uz > 0.3) k *= sm(0.8, 1.3, m); // the mouth stays bare
      const r = k > 0 ? 1 + thick * k : 0.92;
      let yy = y * r; if (full && uy < -0.55 && uz > -0.2) yy -= (uz + 0.2) * hh * 0.06 * k; // a full beard hangs below the chin
      BP.setXYZ(i, x * r, yy, z * r);
    }
    beard.computeVertexNormals(); beard.translate(...headC);
    b.add(beard, a.hair, (p) => [B.jaw, B.head, p[2] > hd * 0.2 ? 0.7 : 0.2, 0], (p, n) => 0.85 + n[1] * 0.1);
    b.add(ell([0, mouthY + hh * 0.042, front + hh * 0.002], [mw * 0.6, hh * 0.018, hh * 0.022], 12, 6), a.hair, fixed(B.head)); // the moustache
  }
  addHeadwear(b, a, d, headC, hw, hd);

  // ── neck and body
  b.add(limb([0, d.shoulderY - hh * 0.1, -hh * 0.05], [0, d.chin + hh * 0.22, -hh * 0.04], d.limbR * (male ? 1.55 : 1.35) * d.girth, d.limbR * (male ? 1.4 : 1.2) * d.girth), a.skin, between(B.chest, B.head, d.shoulderY, d.chin + hh * 0.2), skinShade);
  const bust = male ? 0 : Math.min(1, Math.max(0, (a.age - 12) / 5)) * 0.1;
  const torso: [number, number][] = [
    [d.hipW * 0.95, d.hipY - hh * 0.15], [d.hipW, d.hipY], [d.waistW, d.waistY], [d.torsoW * (0.94 + bust * 0.4), d.chestY - hh * 0.2],
    [d.torsoW * (1 + bust * 0.3), d.chestY], [d.shoulderX * 1.02, d.shoulderY - hh * 0.08], [d.shoulderX * 0.92, d.shoulderY + hh * 0.02], [d.shoulderX * 0.55, d.shoulderY + hh * 0.1], [d.limbR * 1.5, d.shoulderY + hh * 0.15],
  ];
  const torsoBone: BoneOf = (p) => (p[1] < d.waistY ? [B.hips, B.spine, Math.min(1, Math.max(0, (d.waistY - p[1]) / (d.waistY - d.hipY))), 0] : [B.spine, B.chest, Math.min(1, Math.max(0, (d.chestY - p[1]) / (d.chestY - d.waistY))), 0]);
  b.add(shell(torso, (d.torsoD / d.torsoW) * (1 + (a.weight - 0.5) * 0.25), 22, -hh * 0.03), C.top, torsoBone, cloth);
  // the neckline: the undergarment shows
  b.add(ell([0, d.shoulderY + hh * 0.04, d.torsoD * 0.35], [d.limbR * 1.5, hh * 0.08, d.limbR * 0.7], 10, 6), C.under, fixed(B.chest), cloth);
  if (C.trim) b.add(new THREE.TorusGeometry(d.limbR * 1.6, hh * 0.014, 6, 18).rotateX(Math.PI / 2).translate(0, d.shoulderY + hh * 0.13, -hh * 0.03), C.trim, fixed(B.chest));
  // the skirt of the garment: to the thigh, the knee or the ankle; it follows the legs a little as they move
  const hemY = d.hipY - (d.hipY - d.ankleY) * C.length, flare = C.garment === 'dress' || C.garment === 'robe' ? 1.35 : C.garment === 'wrap' ? 1.1 : 1.2;
  if (C.length > 0.02) {
    const skirt: [number, number][] = [[d.hipW * (1 + (flare - 1) * 1.1) * 1.06, hemY], [d.hipW * (1 + (flare - 1) * 0.6) * 1.05, hemY + (d.hipY - hemY) * 0.4], [d.hipW * 1.06, d.hipY], [d.waistW * 1.02, d.waistY]];
    const legBone: BoneOf = (p) => { const t = Math.min(1, Math.max(0, (d.hipY - p[1]) / (d.hipY - d.kneeY))) * (C.length > 0.6 ? 0.45 : 0.7); return [p[0] < 0 ? B.lThigh : B.rThigh, B.hips, t, 0]; };
    b.add(shell(skirt, (d.torsoD / d.torsoW) * 1.05, 24, -hh * 0.03), C.top, legBone, cloth);
    if (C.trim) b.add(new THREE.TorusGeometry(skirt[0][0], 0.012, 5, 28).rotateX(Math.PI / 2).scale(1, 1, (d.torsoD / d.torsoW) * 1.05).translate(0, hemY + 0.01, -hh * 0.03), C.trim, legBone);
    if (C.patched) for (const [x, y] of [[0.4, 0.3], [-0.5, 0.6]]) b.add(new THREE.BoxGeometry(0.06, 0.05, 0.005).translate(x * d.hipW, hemY + (d.hipY - hemY) * y, d.hipW * 1.12 * (d.torsoD / d.torsoW) + 0.004 - hh * 0.03), '#5a4a38', legBone);
  }
  // belt
  b.add(new THREE.TorusGeometry(d.waistW * 1.04, 0.012, 6, 24).rotateX(Math.PI / 2).scale(1, 1.8, (d.torsoD / d.torsoW) * 1.08).translate(0, d.waistY - hh * 0.05, -hh * 0.03), C.belt, fixed(B.spine));
  if (C.apron) b.add(shell([[d.hipW * 0.75, Math.max(d.kneeY - hh * 0.2, hemY - hh * 0.3)], [d.hipW * 0.7, d.hipY], [d.waistW * 0.7, d.waistY], [d.torsoW * 0.55, d.chestY]], 0.25, 10, d.torsoD * 0.78), C.apron, (p) => (p[1] < d.hipY ? [B.hips, B.hips, 1, 0] : [B.chest, B.spine, 0.5, 0]), cloth);
  // the cloak hangs from the shoulders down the back
  if (C.cloak) {
    const cloakLen = d.shoulderY - Math.max(d.ankleY + 0.15, d.kneeY - hh * 0.6);
    const cl = shell([[d.torsoW * 1.5, d.shoulderY - cloakLen], [d.torsoW * 1.25, d.shoulderY - cloakLen * 0.5], [d.shoulderX * 1.1, d.shoulderY], [d.limbR * 2.2, d.shoulderY + hh * 0.12]], 0.9, 22, -hh * 0.06);
    // only the back half, and a little over the shoulders
    const P = cl.attributes.position; for (let i = 0; i < P.count; i++) if (P.getZ(i) > -hh * 0.06 + d.torsoD * 0.25 && P.getY(i) < d.shoulderY - hh * 0.1) P.setZ(i, -hh * 0.06 + d.torsoD * 0.25 + (P.getZ(i) - d.torsoD * 0.25) * 0.05);
    cl.computeVertexNormals();
    b.add(cl, C.cloak, (p) => (p[1] > d.chestY ? [B.chest, B.chest, 1, 0] : [B.cloak, B.chest, 0.8, 0]), cloth);
    b.add(ell([0, d.shoulderY + hh * 0.02, d.torsoD * 0.55], [hh * 0.04, hh * 0.04, hh * 0.02]), '#b8964a', fixed(B.chest));
  }

  // ── arms: sleeves of the garment to their length, then skin; hands
  for (const s of [-1, 1] as const) {
    const up = s < 0 ? B.lUp : B.rUp, fo = s < 0 ? B.lFore : B.rFore, ha = s < 0 ? B.lHand : B.rHand;
    const sh: V3 = [s * d.shoulderX, d.shoulderY, -hh * 0.03], el: V3 = [s * (d.shoulderX + d.limbR * 0.4), d.shoulderY - d.upper, -hh * 0.03], wr: V3 = [s * (d.shoulderX + d.limbR * 0.6), d.shoulderY - d.upper - d.fore, -hh * 0.01];
    const r = d.limbR * d.girth;
    b.add(ell([sh[0] * 0.86, sh[1] - r * 0.4, sh[2]], [r * 1.02, r * 0.95, r * 1.0], 14, 10), C.top, between(B.chest, up, sh[1] + r, sh[1] - r * 1.5), cloth); // the shoulder, rounding into the body
    b.add(limb(sh, el, r * 1.25, r * 1.05), C.sleeves > 0.3 ? C.top : a.skin, fixed(up), C.sleeves > 0.3 ? cloth : skinShade);
    const cuff: V3 = [el[0] + (wr[0] - el[0]) * Math.min(1, C.sleeves), el[1] + (wr[1] - el[1]) * Math.min(1, C.sleeves), el[2]];
    if (C.sleeves > 0.55) { b.add(limb(el, cuff, r * 1.05, r * 0.95), C.top, fixed(fo), cloth); if (C.sleeves < 0.98) b.add(limb(cuff, wr, r * 0.82, r * 0.72), a.skin, fixed(fo), skinShade); }
    else b.add(limb(el, wr, r * 0.95, r * 0.72), a.skin, fixed(fo), skinShade);
    if (C.trim && C.sleeves > 0.9) b.add(new THREE.TorusGeometry(r * 0.95, r * 0.2, 5, 12).rotateX(Math.PI / 2).translate(wr[0], wr[1] + d.fore * 0.06, wr[2]), C.trim, fixed(fo));
    // the hand: palm, fingers together, a thumb
    const hl = d.hand;
    b.add(ell([wr[0], wr[1] - hl * 0.35, wr[2] + hl * 0.05], [r * 0.95, hl * 0.42, r * 0.55]), a.skin, fixed(ha), skinShade);
    b.add(ell([wr[0] - s * r * 0.5, wr[1] - hl * 0.28, wr[2] + hl * 0.25], [r * 0.32, hl * 0.25, r * 0.32]), a.skin, fixed(ha), skinShade);
  }
  // ── legs: hose or bare skin, shoes
  for (const s of [-1, 1] as const) {
    const th = s < 0 ? B.lThigh : B.rThigh, sn = s < 0 ? B.lShin : B.rShin, ft = s < 0 ? B.lFoot : B.rFoot;
    const hip: V3 = [s * d.hipX, d.hipY, -hh * 0.03], kn: V3 = [s * d.hipX * 0.95, d.kneeY, -hh * 0.01], an: V3 = [s * d.hipX * 0.9, d.ankleY + 0.04, -hh * 0.03];
    const r = d.legR * d.girth, legC = C.stuff === 'hide' && male ? a.skin : C.legs;
    b.add(limb(hip, kn, r * 1.25, r * 0.92), C.legs, fixed(th), cloth);
    b.add(limb(kn, an, r * 0.9, r * 0.6), legC, fixed(sn), legC === a.skin ? skinShade : cloth);
    if (C.stuff === 'hide') b.add(limb([kn[0], kn[1] - 0.05, kn[2]], [an[0], an[1] + 0.02, an[2]], r * 0.98, r * 0.75), '#6a5038', fixed(sn), cloth); // leg wraps
    const fl = d.H * 0.15;
    b.add(ell([an[0], d.ankleY * 0.7, an[2] + fl * 0.28], [r * 0.85, d.ankleY * 1.1 + 0.02, fl * 0.55]), C.shoes, fixed(ft), (p, n) => 0.85 + n[1] * 0.15);
  }
  addTool(b, a.tool, d);

  // ── skeleton
  const bones: THREE.Bone[] = [];
  const at: V3[] = [
    [0, 0, 0], [0, d.hipY, -hh * 0.03], [0, d.waistY, -hh * 0.03], [0, d.chestY, -hh * 0.03], [0, d.shoulderY + hh * 0.08, -hh * 0.03], [0, d.chin + hh * 0.2, -hh * 0.02], [0, d.chin + hh * 0.33, hh * 0.05],
    [-d.shoulderX, d.shoulderY, -hh * 0.03], [-(d.shoulderX + d.limbR * 0.4), d.shoulderY - d.upper, -hh * 0.03], [-(d.shoulderX + d.limbR * 0.6), d.shoulderY - d.upper - d.fore, -hh * 0.01],
    [d.shoulderX, d.shoulderY, -hh * 0.03], [d.shoulderX + d.limbR * 0.4, d.shoulderY - d.upper, -hh * 0.03], [d.shoulderX + d.limbR * 0.6, d.shoulderY - d.upper - d.fore, -hh * 0.01],
    [-d.hipX, d.hipY, -hh * 0.03], [-d.hipX * 0.95, d.kneeY, -hh * 0.01], [-d.hipX * 0.9, d.ankleY + 0.04, -hh * 0.03],
    [d.hipX, d.hipY, -hh * 0.03], [d.hipX * 0.95, d.kneeY, -hh * 0.01], [d.hipX * 0.9, d.ankleY + 0.04, -hh * 0.03],
    [0, d.chestY, -hh * 0.1],
    gripOf(d),
  ];
  at.forEach((p, i) => { const bn = new THREE.Bone(); const q = PARENT[i] >= 0 ? at[PARENT[i]] : [0, 0, 0]; bn.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); bones.push(bn); if (PARENT[i] >= 0) bones[PARENT[i]].add(bn); });
  const mesh = new THREE.SkinnedMesh(b.geometry(), material());
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  mesh.add(bones[0]);
  mesh.bind(new THREE.Skeleton(bones));
  const root = new THREE.Group();
  root.add(mesh);
  SEAT ??= (() => { const s = new THREE.CylinderGeometry(0.17, 0.19, 0.42, 10); s.translate(0, 0.21, 0); return s; })();
  const seat = new THREE.Mesh(SEAT, new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9 }));
  seat.castShadow = true; seat.visible = false;
  root.add(seat);
  return { root, mesh, bones, d, a, seat, phase: (a.id % 97) * 0.3, look: 0 };
}

function addHair(b: Build, a: Appearance, d: Dims, headC: V3, hw: number, hd: number) {
  if (a.headwear === 'hood' || a.headwear === 'helm' || a.headwear === 'veil' || a.headwear === 'fur') return; // covered
  const hh = d.hh, st = a.hairStyle, col = a.hair, sh = (p: V3, n: V3) => 0.8 + n[1] * 0.2 + Math.sin(p[0] * 300 + p[1] * 120) * 0.04;
  if (st === 'bald') { b.add(cap(headC, hw * 1.03, hd * 1.03, hh, -0.15, -0.55, true), col, fixed(B.head), sh); return; }
  const thick = st === 'cropped' ? 1.03 : st === 'thinning' ? 1.025 : st === 'swept' || st === 'short' ? 1.07 : 1.08;
  // the cap of hair: down to the brow in front and the nape behind; thinning hair leaves the crown bare
  const g = cap(headC, hw * thick, hd * thick, hh * thick, st === 'thinning' ? 0.15 : 0.38, st === 'long' || st === 'shoulder' || st === 'bun' ? -0.45 : -0.3, st === 'thinning');
  b.add(g, col, fixed(B.head), sh);
  if (st === 'swept') b.add(ell([hw * 0.15, headC[1] + hh * 0.42, headC[2] + hd * 0.45], [hw * 0.6, hh * 0.12, hd * 0.4]), col, fixed(B.head), sh);
  if (st === 'bun') b.add(ell([0, headC[1] + hh * 0.3, headC[2] - hd * 1.0], [hh * 0.17, hh * 0.17, hh * 0.15]), col, fixed(B.head), sh);
  if (st === 'long' || st === 'shoulder') {
    const end = st === 'long' ? d.shoulderY - hh * 0.9 : d.shoulderY - hh * 0.05;
    const fall = shell([[hw * 0.75, end], [hw * 0.98, end + (headC[1] - end) * 0.5], [hw * 1.06, headC[1]]], 0.75, 18, headC[2] - hd * 0.32);
    const P = fall.attributes.position; for (let i = 0; i < P.count; i++) if (P.getZ(i) > headC[2] - hd * 0.1) P.setZ(i, headC[2] - hd * 0.1 + (P.getZ(i) - headC[2] + hd * 0.1) * 0.15);
    fall.computeVertexNormals();
    b.add(fall, col, (p) => (p[1] > d.chin ? [B.head, B.head, 1, 0] : [B.neck, B.chest, 0.5, 0]), sh);
  }
}
/** A cap over the top of the head: from the hairline `front` (y on the unit sphere, at the face) to `back` behind.
 *  Outside the line the shell sinks under the skin, so the hairline is where two smooth surfaces meet. */
function cap(c: V3, rx: number, rz: number, hh: number, front: number, back: number, crownBare: boolean) {
  const g = new THREE.SphereGeometry(1, 48, 36), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const line = front + ((back - front) * (1 - z)) / 2 - 0.12 * Math.max(0, Math.abs(x) - 0.6) / 0.4;
    let k = Math.min(1, Math.max(0, (y - line + 0.07) / 0.14));
    if (crownBare) k *= 1 - Math.min(1, Math.max(0, (y - 0.45) / 0.2)) * Math.min(1, Math.max(0, (z + 0.4) / 0.25));
    const r = 0.86 + 0.14 * k * k * (3 - 2 * k);
    P.setXYZ(i, x * rx * r, y * hh * 0.5 * 1.04 * r, z * rz * r);
  }
  g.computeVertexNormals(); g.translate(c[0], c[1], c[2]);
  return g;
}
function addHeadwear(b: Build, a: Appearance, d: Dims, headC: V3, hw: number, hd: number) {
  const hh = d.hh, top = headC[1] + hh * 0.5, C = a.clothes;
  const cloth = (p: V3, n: V3) => 0.88 + n[1] * 0.12;
  switch (a.headwear) {
    case 'straw':
      b.add(new THREE.CylinderGeometry(hw * 2.3, hw * 2.4, hh * 0.03, 22).translate(0, top - hh * 0.16, headC[2]), '#d2b46a', fixed(B.head), (p, n) => 0.85 + n[1] * 0.15 + Math.sin(Math.atan2(p[2], p[0]) * 40) * 0.05);
      b.add(new THREE.CylinderGeometry(hw * 0.6, hw * 1.05, hh * 0.32, 18).translate(0, top - hh * 0.02, headC[2]), '#d9bd6e', fixed(B.head), cloth);
      break;
    case 'cap': b.add(cap(headC, hw * 1.09, hd * 1.09, hh * 1.09, 0.42, -0.1, false), a.era <= 1 && C.stuff !== 'fine' ? '#7a5634' : '#6b3b36', fixed(B.head), cloth); break;
    case 'scholar': b.add(new THREE.CylinderGeometry(hw * 0.95, hw * 1.02, hh * 0.18, 18).translate(0, top - hh * 0.02, headC[2]), '#1f2840', fixed(B.head), cloth); break;
    case 'helm':
      b.add(cap(headC, hw * 1.12, hd * 1.12, hh * 1.12, 0.35, -0.2, false), '#9aa1aa', fixed(B.head), (p, n) => 0.75 + n[1] * 0.35);
      b.add(new THREE.BoxGeometry(hh * 0.04, hh * 0.25, hh * 0.03).translate(0, headC[1] + hh * 0.1, headC[2] + hd * 1.1), '#8a9099', fixed(B.head));
      break;
    case 'crown': case 'circlet': {
      const ring = new THREE.TorusGeometry(hw * 1.04, a.headwear === 'crown' ? hh * 0.035 : hh * 0.018, 6, 26).rotateX(Math.PI / 2).scale(1, a.headwear === 'crown' ? 1.6 : 1, hd / hw).translate(0, headC[1] + hh * 0.28, headC[2]);
      b.add(ring, '#d8b04a', fixed(B.head), (p, n) => 0.7 + n[1] * 0.4);
      if (a.headwear === 'crown') for (let k = 0; k < 7; k++) { const ang = (k / 7) * Math.PI * 2; b.add(new THREE.ConeGeometry(hh * 0.03, hh * 0.1, 5).translate(Math.cos(ang) * hw * 1.04, headC[1] + hh * 0.36, headC[2] + Math.sin(ang) * hd * 1.04), '#d8b04a', fixed(B.head)); }
      break;
    }
    case 'hood': case 'veil': case 'fur': {
      const col = a.headwear === 'fur' ? '#8a6a4a' : a.headwear === 'veil' ? (C.stuff === 'fine' ? '#e8e0d0' : '#cfc6b0') : (C.cloak ?? (a.clothes.garment === 'robe' ? '#cfc6b0' : mixLight(C.top)));
      const s = a.headwear === 'fur' ? 1.2 : 1.1;
      // over the head and the sides of the face, falling to the shoulders behind
      const g = cap(headC, hw * s, hd * s, hh * s, a.headwear === 'veil' ? 0.3 : 0.5, -0.9, false), P = g.attributes.position;
      for (let i = 0; i < P.count; i++) if (P.getZ(i) > headC[2] + hd * 0.6 && P.getY(i) < headC[1] + hh * 0.3 && Math.abs(P.getX(i)) < hw * 0.75) P.setZ(i, headC[2] + hd * 0.6);
      g.computeVertexNormals();
      b.add(g, col, fixed(B.head), (p, n) => 0.85 + n[1] * 0.15 + (a.headwear === 'fur' ? Math.sin(p[0] * 400 + p[1] * 300) * 0.06 : 0));
      if (a.headwear !== 'fur') b.add(shell([[d.shoulderX * 1.05, d.shoulderY - hh * 0.15], [hw * 1.2, d.chin], [hw * 1.1, headC[1]]], 0.85, 18, headC[2] - hd * 0.2), col, (p) => (p[1] > d.chin ? [B.head, B.head, 1, 0] : [B.chest, B.neck, 0.6, 0]), cloth);
      break;
    }
  }
}
const mixLight = (h: string) => { const c = new THREE.Color(h); c.lerp(new THREE.Color('#d8ccb0'), 0.35); return '#' + c.getHexString(); };

/** Where the right hand holds a tool, the arm hanging. */
const gripOf = (d: Dims): V3 => [d.shoulderX + d.limbR * 0.6, d.shoulderY - d.upper - d.fore - d.hand * 0.35, d.hh * 0.05];

/** The tool of their trade, in the right hand, on a bone of its own (so it can be pointed, or laid by). */
function addTool(b: Build, tool: Tool, d: Dims) {
  if (tool === 'none') return;
  const hand = gripOf(d);
  const wood = '#7a5a3a', iron = '#7d848c', grip = fixed(B.tool);
  const pole = (len: number, r: number, down: number) => limb([hand[0], hand[1] - down, hand[2]], [hand[0], hand[1] - down + len, hand[2]], r, r);
  switch (tool) {
    case 'hoe': b.add(pole(1.35, 0.015, 0.35), wood, grip); b.add(new THREE.BoxGeometry(0.03, 0.04, 0.2).translate(hand[0], hand[1] + 0.98, hand[2] + 0.09), iron, grip); break;
    case 'staff': b.add(pole(Math.min(1.6, d.H * 0.95), 0.018, d.hand * 0.4 + hand[1] - 0.02), wood, grip); break;
    case 'spear': b.add(pole(2.0, 0.016, hand[1] - 0.02), wood, grip); b.add(new THREE.ConeGeometry(0.03, 0.2, 6).translate(hand[0], 2.08, hand[2]), iron, grip); break;
    case 'axe': b.add(pole(0.75, 0.017, 0.12), wood, grip); b.add(new THREE.BoxGeometry(0.02, 0.12, 0.13).translate(hand[0], hand[1] + 0.58, hand[2] + 0.07), iron, grip); break;
    case 'pick': b.add(pole(0.8, 0.017, 0.12), wood, grip); b.add(new THREE.BoxGeometry(0.025, 0.035, 0.4).translate(hand[0], hand[1] + 0.66, hand[2]), iron, grip); break;
    case 'hammer': b.add(pole(0.32, 0.013, 0.04), wood, grip); b.add(new THREE.BoxGeometry(0.05, 0.05, 0.11).translate(hand[0], hand[1] + 0.27, hand[2]), iron, grip); break;
    case 'scroll': b.add(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 8).rotateZ(Math.PI / 2).translate(hand[0] - 0.05, hand[1], hand[2] + 0.04), '#e2d6b4', grip); break;
    case 'basket': b.add(new THREE.CylinderGeometry(0.15, 0.11, 0.18, 14, 1, true).translate(hand[0] + 0.05, hand[1] - 0.15, hand[2]), '#a07a48', grip); b.add(new THREE.TorusGeometry(0.12, 0.01, 4, 12, Math.PI).translate(hand[0] + 0.05, hand[1] - 0.06, hand[2]), '#8a6a3a', grip); break;
    case 'net': b.add(ell([hand[0] - d.shoulderX * 0.7, d.shoulderY - 0.02, -d.hh * 0.18], [0.16, 0.09, 0.12], 10, 8), '#b8a888', fixed(B.chest), (p, n) => 0.8 + Math.sin(p[0] * 300) * 0.1 + Math.sin(p[1] * 300) * 0.1); break;
    case 'bow': { const bow = new THREE.TorusGeometry(0.55, 0.012, 5, 20, Math.PI * 0.9); bow.rotateZ(-Math.PI * 0.45).rotateY(Math.PI / 2).translate(0.02, d.shoulderY - 0.25, -d.hh * 0.32); b.add(bow, '#6a4a2a', fixed(B.chest)); break; }
    case 'shield': break;
  }
}

// ─── moving ────────────────────────────────────────────────────────────────────
/** What the body is doing this frame. `speaking`: their line is being said; `facing`: radians about y. */
export interface Motion {
  own?: boolean; // at something of their own, not their trade: the trade's tool is laid by
  act: Act; t: number; speaking?: boolean; look?: 'up' | 'down'; seated?: 'stool' | 'ground';
  /** Metres walked since the last frame, when the figure is placed in a world not measured in metres. */
  moved?: number;
  /** A listener's answer to what was just said, and how long ago it began (s): a nod, a shake of the head, or a
   *  pause to think (a hand to the chin). Each lasts a moment and fades. */
  react?: 'nod' | 'shake' | 'think'; reactT?: number;
}
/** Tools worn on the back or shoulder, not held: these stay where they are. */
const WORN = new Set<Tool>(['net', 'bow', 'shield', 'none']);

/** Whether the tool of their trade is in hand: at their work, on their way and standing about; laid by to eat, sit, pray or talk. */
export function inHand(tool: Tool, act: Act, own = false) {
  if (WORN.has(tool)) return true;
  if (act === 'walk' || act === 'stand') return true;
  if (act === 'work') return !own;
  return act === 'talk' && (tool === 'staff' || tool === 'spear'); // leant on, upright
}

/** Pose the skeleton for this frame. Call after moving `fig.root` to where they are now. */
export function animate(fig: Figure, m: Motion) {
  const { bones: K, d, a } = fig, t = m.t, id = a.id;
  for (const bn of K) bn.rotation.set(0, 0, 0);
  const held = inHand(a.tool, m.act, m.own);
  K[B.tool].scale.setScalar(held ? 1 : 1e-4);
  K[B.root].position.set(0, 0, 0);
  const old = a.stoop, sway = (f: number, ph = 0) => Math.sin(t * f + id * 1.7 + ph);
  // the stride: as far as they moved since last frame
  const here = new THREE.Vector3(); fig.root.getWorldPosition(here);
  const moved = m.moved ?? (fig.last ? Math.hypot(here.x - fig.last.x, here.z - fig.last.z) : 0);
  fig.last = here.clone();
  fig.seat.visible = false;
  // the bend of age, always
  K[B.spine].rotation.x += old * 0.5; K[B.neck].rotation.x -= old * 0.3;
  const breathe = sway(1.6) * 0.012;
  K[B.chest].rotation.x += breathe;
  switch (m.act) {
    case 'walk': {
      const stride = Math.max(0.5, d.H * 0.42) * (1 - old * 0.4);
      fig.phase += (moved / stride) * Math.PI;
      const p = fig.phase, swing = 0.42 * (1 - old * 0.4);
      K[B.lThigh].rotation.x = Math.sin(p) * swing; K[B.rThigh].rotation.x = -Math.sin(p) * swing;
      K[B.lShin].rotation.x = Math.max(0, Math.cos(p)) * 0.65; K[B.rShin].rotation.x = Math.max(0, -Math.cos(p)) * 0.65;
      K[B.lFoot].rotation.x = -Math.sin(p) * 0.2; K[B.rFoot].rotation.x = Math.sin(p) * 0.2;
      K[B.lUp].rotation.x = -Math.sin(p) * swing * 0.75; K[B.rUp].rotation.x = Math.sin(p) * swing * 0.75;
      K[B.lFore].rotation.x = -0.25; K[B.rFore].rotation.x = -0.25;
      K[B.hips].rotation.y = Math.sin(p) * 0.08; K[B.chest].rotation.y = -Math.sin(p) * 0.1;
      K[B.root].position.y = -Math.abs(Math.cos(p)) * 0.025 + 0.012;
      K[B.cloak].rotation.x = 0.12 + Math.abs(Math.sin(p)) * 0.05;
      if (a.tool === 'staff' || a.tool === 'spear') { K[B.rUp].rotation.x = -0.35; K[B.rFore].rotation.x = -0.6; }
      break;
    }
    case 'work': if (m.own && !WORN.has(a.tool)) making(fig, t); else work(fig, t); break;
    case 'sit': case 'eat': case 'gaze': {
      // on a stool, or on the ground for those out under the sky
      const ground = m.seated === 'ground' || m.act === 'gaze';
      const seatH = ground ? 0.12 : Math.min(0.42, d.kneeY * 0.95);
      fig.seat.visible = !ground; fig.seat.scale.set(1, seatH / 0.42, 1); fig.seat.position.set(0, 0, -0.05);
      K[B.root].position.y = seatH - d.hipY + 0.04;
      K[B.lThigh].rotation.x = K[B.rThigh].rotation.x = -Math.PI / 2 + (ground ? 0.5 : 0.05);
      K[B.lShin].rotation.x = K[B.rShin].rotation.x = ground ? 2.0 : Math.PI / 2 - 0.05;
      K[B.lThigh].rotation.z = 0.12; K[B.rThigh].rotation.z = -0.12;
      // hands on the knees, or about the knees on the ground
      K[B.lUp].rotation.x = K[B.rUp].rotation.x = -0.55; K[B.lFore].rotation.x = K[B.rFore].rotation.x = -0.6;
      if (m.act === 'gaze') { K[B.spine].rotation.x = -0.25; K[B.neck].rotation.x = -0.35; K[B.head].rotation.x = -0.45 + sway(0.3) * 0.05; K[B.head].rotation.y = sway(0.17) * 0.4; K[B.lUp].rotation.x = K[B.rUp].rotation.x = 0.35; K[B.lUp].rotation.z = -0.25; K[B.rUp].rotation.z = 0.25; }
      else if (m.act === 'eat') { const c = (Math.sin(t * 0.9 + id) + 1) / 2; K[B.rUp].rotation.x = -0.6 - c * 0.5; K[B.rFore].rotation.x = -1.2 - c * 0.9; K[B.head].rotation.x = 0.15 * c; K[B.jaw].rotation.x = Math.max(0, Math.sin(t * 6)) * 0.08 * c; }
      else idle(fig, t, 0.5);
      if (m.speaking) speakLow(fig, t);
      break;
    }
    case 'kneel': {
      K[B.root].position.y = -(d.kneeY - d.ankleY) * 0.98;
      K[B.lThigh].rotation.x = K[B.rThigh].rotation.x = -0.1;
      K[B.lShin].rotation.x = K[B.rShin].rotation.x = Math.PI / 2 + 0.05;
      K[B.lFoot].rotation.x = K[B.rFoot].rotation.x = 0.6;
      K[B.lUp].rotation.x = K[B.rUp].rotation.x = -0.7; K[B.lFore].rotation.x = K[B.rFore].rotation.x = -1.2;
      K[B.lUp].rotation.z = 0.3; K[B.rUp].rotation.z = -0.3;
      K[B.neck].rotation.x = 0.35; K[B.head].rotation.x = 0.25 + sway(0.4) * 0.03;
      if (m.speaking) speakLow(fig, t);
      break;
    }
    case 'talk': case 'stand': {
      idle(fig, t, 1);
      if (m.act === 'talk') talk(fig, t, !!m.speaking);
      if (m.react && !m.speaking) react(fig, m.react, m.reactT ?? 0);
      if (m.look === 'up') { K[B.neck].rotation.x = -0.3; K[B.head].rotation.x = -0.45; }
      if (m.look === 'down' && !m.speaking) { K[B.neck].rotation.x = 0.3; K[B.head].rotation.x = 0.3; K[B.head].rotation.y *= 0.3; } // heads bowed
      break;
    }
    case 'sleep': break;
  }
  if (a.tool === 'staff' && held && m.act !== 'walk' && m.act !== 'work' && m.act !== 'talk' && m.act !== 'kneel') { K[B.rUp].rotation.x = -0.3; K[B.rFore].rotation.x = -0.55; }
  // a staff or spear stands upright whatever the arm does
  if (held && (a.tool === 'staff' || a.tool === 'spear')) point(fig, 0);
}

/** Standing or sitting at rest: breathing, a slow shift of weight, a look about now and then. */
function idle(fig: Figure, t: number, body: number) {
  const K = fig.bones, id = fig.a.id, s = (f: number, ph = 0) => Math.sin(t * f + id * 2.3 + ph);
  K[B.hips].rotation.z = s(0.35) * 0.03 * body;
  K[B.root].position.x = s(0.35) * 0.012 * body;
  K[B.lThigh].rotation.z = K[B.lThigh].rotation.z || -s(0.35) * 0.03 * body; K[B.rThigh].rotation.z = K[B.rThigh].rotation.z || -s(0.35) * 0.03 * body;
  // the head turns to something now and then, and holds there
  const target = Math.sin(Math.floor(t / 3.7 + id) * 12.9898) * 0.5;
  fig.look += (target - fig.look) * 0.03;
  K[B.head].rotation.y = fig.look; K[B.neck].rotation.y = fig.look * 0.3;
  K[B.head].rotation.x += s(0.23) * 0.04;
  if (body > 0.8) { K[B.lUp].rotation.z = 0.06; K[B.rUp].rotation.z = -0.06; K[B.lFore].rotation.x = -0.12; K[B.rFore].rotation.x = -0.12; }
}

/** Talking: the one speaking moves their hands and head with the words; the one listening is still, head a little on one side. */
function talk(fig: Figure, t: number, speaking: boolean) {
  const K = fig.bones, id = fig.a.id;
  if (speaking) {
    const beat = Math.sin(t * 5.1 + id) * 0.5 + Math.sin(t * 3.3 + id * 2) * 0.5;
    const hand = Math.floor(t / 2.4 + id) % 3; // which hand gestures, for a while
    if (hand !== 1) { K[B.rUp].rotation.x = -0.45 - beat * 0.12; K[B.rUp].rotation.z = -0.15; K[B.rFore].rotation.x = -1.05 - beat * 0.25; K[B.rHand].rotation.z = -0.4; }
    if (hand !== 0) { K[B.lUp].rotation.x = -0.35 + beat * 0.1; K[B.lUp].rotation.z = 0.15; K[B.lFore].rotation.x = -0.95 + beat * 0.2; K[B.lHand].rotation.z = 0.4; }
    K[B.head].rotation.x = Math.sin(t * 2.7 + id) * 0.07; K[B.head].rotation.y *= 0.3;
    K[B.jaw].rotation.x = Math.max(0, Math.sin(t * 11 + id) * 0.5 + Math.sin(t * 7.3) * 0.5) * 0.12;
    K[B.chest].rotation.x -= 0.04;
  } else {
    K[B.head].rotation.z = 0.12 * Math.sign(Math.sin(id)); K[B.head].rotation.y *= 0.2;
    K[B.head].rotation.x = Math.max(0, Math.sin(t * 0.8 + id)) * 0.1; // a nod now and then
    // hands clasped in front, or arms folded
    if (id % 2) { K[B.lUp].rotation.x = K[B.rUp].rotation.x = -0.3; K[B.lFore].rotation.x = K[B.rFore].rotation.x = -1.2; K[B.lUp].rotation.z = 0.2; K[B.rUp].rotation.z = -0.2; K[B.lFore].rotation.y = 0.6; K[B.rFore].rotation.y = -0.6; }
    else { K[B.lUp].rotation.x = K[B.rUp].rotation.x = -0.15; K[B.lFore].rotation.x = K[B.rFore].rotation.x = -0.5; K[B.lUp].rotation.z = 0.25; K[B.rUp].rotation.z = -0.25; }
  }
}

/** Speaking while seated or kneeling: the head comes up, the jaw moves, one hand goes with the words. */
function speakLow(fig: Figure, t: number) {
  const K = fig.bones, id = fig.a.id, beat = Math.sin(t * 5.1 + id) * 0.5 + Math.sin(t * 3.3 + id * 2) * 0.5;
  K[B.neck].rotation.x = 0; K[B.head].rotation.x = Math.sin(t * 2.7 + id) * 0.06;
  K[B.jaw].rotation.x = Math.max(0, Math.sin(t * 11 + id) * 0.5 + Math.sin(t * 7.3) * 0.5) * 0.12;
  K[B.rUp].rotation.x = -0.5 - beat * 0.1; K[B.rFore].rotation.x = -1.1 - beat * 0.25; K[B.rHand].rotation.z = -0.4;
}

/** A listener's answer: a nod (agreeing), a shake of the head (disagreeing), or a hand to the chin (doubt). */
function react(fig: Figure, k: 'nod' | 'shake' | 'think', since: number) {
  const K = fig.bones, dur = k === 'think' ? 2.6 : 1.3;
  if (since < 0 || since > dur) return;
  const fade = Math.sin((since / dur) * Math.PI); // in and out
  if (k === 'nod') K[B.head].rotation.x = Math.max(0, Math.sin(since * 9)) * 0.28 * fade + 0.04;
  else if (k === 'shake') { K[B.head].rotation.y = Math.sin(since * 11) * 0.32 * fade; K[B.head].rotation.z = 0; }
  else {
    K[B.rUp].rotation.x = -0.9 * fade; K[B.rUp].rotation.z = -0.1; K[B.rFore].rotation.x = -2.1 * fade; K[B.rHand].rotation.z = -0.3;
    K[B.head].rotation.x = 0.1 * fade; K[B.head].rotation.z = -0.08 * fade;
  }
}

/** At work with the tool of their trade. */
function work(fig: Figure, t: number) {
  const K = fig.bones, a = fig.a, id = a.id;
  const period = a.tool === 'hammer' ? 0.9 : a.tool === 'net' || a.tool === 'basket' ? 3.2 : 1.8;
  const c = ((t / period + (id % 7) * 0.13) % 1), up = c < 0.6 ? c / 0.6 : 1 - (c - 0.6) / 0.4; // raise slowly, strike quickly
  const strike = up * up;
  switch (a.tool) {
    case 'hoe': case 'pick': case 'axe': {
      const lift = a.tool === 'hoe' ? 1.6 : 2.2;
      K[B.spine].rotation.x += 0.35 + (1 - strike) * 0.25;
      K[B.rUp].rotation.x = -0.4 - strike * lift; 
      K[B.rUp].rotation.z = -0.22;
      K[B.rFore].rotation.x = -0.4 - strike * 0.3;
      K[B.lThigh].rotation.x = -0.25; K[B.lShin].rotation.x = 0.3; K[B.rThigh].rotation.x = 0.15;
      K[B.head].rotation.x = 0.3;
      // the shaft swings from over the shoulder down to its mark: the ground for a hoe, waist height for a pick or an axe
      const head = a.tool === 'hoe' ? 0.98 : a.tool === 'axe' ? 0.58 : 0.66;
      const y = frame(K, B.rHand).elements[13], mark = a.tool === 'hoe' ? 0.03 : a.tool === 'axe' ? 0.75 : 0.4;
      const down = Math.PI - Math.acos(Math.max(-0.95, Math.min(0.95, (y - mark) / head)));
      point(fig, down + ((a.tool === 'hoe' ? 0.9 : 0.2) - down) * strike);
      reach(fig, a.tool === 'hoe' ? -0.26 : 0.2); // the left hand on the shaft with the right
      break;
    }
    case 'hammer': {
      K[B.spine].rotation.x += 0.3; K[B.head].rotation.x = 0.45;
      K[B.rUp].rotation.x = -0.5 - strike * 0.9; K[B.rFore].rotation.x = -0.9 - strike * 0.6; K[B.rHand].rotation.x = 0.5;
      K[B.lUp].rotation.x = -0.6; K[B.lFore].rotation.x = -0.9; K[B.lUp].rotation.z = 0.2;
      break;
    }
    case 'scroll': {
      K[B.head].rotation.x = 0.45; K[B.neck].rotation.x = 0.15;
      K[B.lUp].rotation.x = K[B.rUp].rotation.x = -0.5; K[B.lFore].rotation.x = K[B.rFore].rotation.x = -1.1; K[B.lUp].rotation.z = 0.25; K[B.rUp].rotation.z = -0.25;
      K[B.head].rotation.y = Math.sin(t * 0.7) * 0.12; // reading along the lines
      break;
    }
    case 'net': case 'basket': {
      // bending to gather or to haul, and straightening
      K[B.spine].rotation.x += 0.2 + up * 0.7; K[B.neck].rotation.x = 0.2;
      K[B.lUp].rotation.x = K[B.rUp].rotation.x = -0.4 - up * 0.6; K[B.lFore].rotation.x = K[B.rFore].rotation.x = -0.3 - (1 - up) * 0.6;
      K[B.lThigh].rotation.x = K[B.rThigh].rotation.x = -up * 0.35; K[B.lShin].rotation.x = K[B.rShin].rotation.x = up * 0.6; K[B.root].position.y = -up * 0.06;
      break;
    }
    default: {
      // standing guard, keeping a shrine, seeing to trade: at ease, looking about
      idle(fig, t, 1);
      if (a.tool === 'spear' || a.tool === 'staff') { K[B.rUp].rotation.x = -0.3; K[B.rFore].rotation.x = -0.55; }
    }
  }
}

/** At something of their own making, with their hands: both before them, turning and working a small thing. */
function making(fig: Figure, t: number) {
  const K = fig.bones, id = fig.a.id, s = (f: number, ph = 0) => Math.sin(t * f + id + ph);
  K[B.spine].rotation.x += 0.12; K[B.neck].rotation.x = 0.2; K[B.head].rotation.x = 0.35 + s(0.6) * 0.04;
  K[B.lUp].rotation.x = -0.45 + s(2.1) * 0.05; K[B.rUp].rotation.x = -0.5 + s(3.4) * 0.09;
  K[B.lUp].rotation.z = 0.28; K[B.rUp].rotation.z = -0.28;
  K[B.lFore].rotation.x = -1.15 + s(2.1, 1) * 0.06; K[B.rFore].rotation.x = -1.15 + s(3.4, 1) * 0.14;
}

/** A bone's place and turn in the body's space, from the pose as it is now. */
function frame(K: THREE.Bone[], i: number): THREE.Matrix4 {
  K[i].updateMatrix();
  return PARENT[i] < 0 ? K[i].matrix.clone() : frame(K, PARENT[i]).multiply(K[i].matrix);
}
const turnOf = (m: THREE.Matrix4) => new THREE.Quaternion().setFromRotationMatrix(m);
const X = new THREE.Vector3(1, 0, 0);

/** Points the tool's shaft: 0 straight up, π/2 level before them, π straight down, whatever the arm does. */
function point(fig: Figure, angle: number) {
  const K = fig.bones;
  K[B.tool].quaternion.copy(turnOf(frame(K, B.rHand)).invert().multiply(new THREE.Quaternion().setFromAxisAngle(X, angle)));
}

/** Bends the left arm so its palm is on the shaft, `along` metres up it from the right hand (as far as the arm goes). */
function reach(fig: Figure, along: number) {
  const K = fig.bones, d = fig.d;
  const T = frame(K, B.tool), chest = frame(K, B.chest), from = K[B.lUp].position.clone().applyMatrix4(chest), q = turnOf(chest);
  const a = K[B.lFore].position.clone(), b = K[B.lHand].position.clone().add(new THREE.Vector3(0, -d.hand * 0.35, d.hh * 0.06));
  const A = a.length(), L = b.length(), way = new THREE.Vector3();
  // out of the arm's length, the hand slides along the shaft towards the other, as one's does on the upswing
  for (let k = 1; k > -0.6; k -= 0.05) if (way.set(0, along * k, 0).applyMatrix4(T).sub(from).length() < (A + L) * 0.99) break;
  const D = Math.max(Math.abs(A - L) + 1e-3, Math.min((A + L) * 0.995, way.length()));
  way.normalize();
  // the elbow: off the straight way to the mark by the triangle's height, down and outward
  const x = (A * A - L * L + D * D) / (2 * D), h = Math.sqrt(Math.max(0, A * A - x * x));
  const out = new THREE.Vector3(-0.7, -0.7, -0.15); out.addScaledVector(way, -out.dot(way)).normalize();
  const elbow = way.clone().multiplyScalar(x).addScaledVector(out, h), fore = way.clone().multiplyScalar(D).sub(elbow).normalize();
  q.invert();
  K[B.lUp].quaternion.setFromUnitVectors(a.normalize(), elbow.normalize().applyQuaternion(q));
  K[B.lFore].quaternion.setFromUnitVectors(b.normalize(), fore.applyQuaternion(q).applyQuaternion(K[B.lUp].quaternion.clone().invert()));
}

/** For tests: how far the left palm is from the shaft's line, and the height of the tool's far end (metres). */
export function gripCheck(fig: Figure, head: number) {
  const K = fig.bones, T = frame(K, B.tool), o = new THREE.Vector3().setFromMatrixPosition(T), up = new THREE.Vector3(0, 1, 0).transformDirection(T);
  const palm = new THREE.Vector3(0, -fig.d.hand * 0.35, fig.d.hh * 0.06).applyMatrix4(frame(K, B.lHand)).sub(o);
  return { off: palm.addScaledVector(up, -palm.dot(up)).length(), end: o.y + up.y * head, shown: K[B.tool].scale.x > 0.5 };
}

/**
 * Lets go of the material every figure shares, when the world they are drawn in goes: a renderer adds its own clouds'
 * shadows to it, and added a second time by the next world's the shader no longer compiles and no one is drawn.
 */
export function dropFigureMaterial() { MAT?.dispose(); MAT = null; }

/** Frees a figure's own buffers (the material is shared by every figure). */
export function disposeFigure(fig: Figure) {
  fig.mesh.geometry.dispose(); fig.mesh.skeleton.dispose();
  fig.root.removeFromParent();
}
