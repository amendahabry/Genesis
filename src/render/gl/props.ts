// The Embodied World, Phase 5: what a gathering brings to its place, in the 3D town. A burial has its grave (a mound
// of fresh earth and a standing stone at its head); a circle meeting in the evening sits round a fire (a ring of
// stones, crossed logs, a flame). They are there only while the gathering is (presence's propsAt), built when first
// needed and kept for the next time. Original procedural shapes; no assets.
import * as THREE from 'three';
import type { Prop } from '../../sim/presence';

const M = 1 / 36; // a metre, in tiles

/** A prop placed in the 3D town: the shape from presence, where (tiles) and the ground's height there. */
export interface Placed3 { k: Prop['k']; key: string; x: number; y: number; z: number }

export class Props {
  readonly group = new THREE.Group();
  private shown = new Map<string, THREE.Object3D>();
  private spare: Record<Prop['k'], THREE.Object3D[]> = { grave: [], fire: [] };
  private flames: THREE.Mesh[] = [];
  /** How many of each are in the town now (for tests and stats). */
  counts = { grave: 0, fire: 0 };
  /**
   * The light of the fire nearest the camera, after dark (Phase 8): warm, flickering, reaching some 15 m. One light
   * only, always in the scene (dark by day) so the materials are not rebuilt when a fire is lit.
   */
  readonly light = new THREE.PointLight(0xff9a48, 0, 15 * M, 2);
  /** How bright the fire's light is now (0 by day or with no fire), for tests. */
  glowNow = 0;

  constructor(private shadows: boolean) { this.group.name = 'gathering-props'; this.group.add(this.light); }

  /** Where the fires are now (tiles: x, height, z). */
  fires(): [number, number, number][] { return [...this.shown.values()].filter((o) => o.userData.k === 'fire').map((o) => [o.position.x, o.position.y, o.position.z]); }

  /** Lights the fire nearest `cam` (tiles) by how dark it is (`night` 0..1), flickering at time `t` (s). */
  glow(cam: THREE.Vector3, night: number, t: number) {
    let best: THREE.Object3D | undefined, bd = Infinity;
    for (const o of this.shown.values()) if (o.userData.k === 'fire') { const d = o.position.distanceToSquared(cam); if (d < bd) { bd = d; best = o; } }
    const k = best ? Math.min(1, night * 1.4) : 0;
    if (best) this.light.position.set(best.position.x, best.position.y + 0.7 * M, best.position.z);
    const flick = 1 + Math.sin(t * 11) * 0.08 + Math.sin(t * 27.3) * 0.05;
    this.glowNow = k;
    // (a light's intensity in three's units, a candela, over distances in tiles: about 1 lux at 3 m)
    this.light.intensity = k * flick * 0.006;
  }

  /** This frame's props: new ones put down, gone ones taken away; the fires flicker. */
  update(list: Placed3[], t: number) {
    const keep = new Set<string>();
    for (const p of list) {
      keep.add(p.key);
      let o = this.shown.get(p.key);
      if (!o) { o = this.spare[p.k].pop() ?? this.make(p.k); o.userData.k = p.k; this.shown.set(p.key, o); this.group.add(o); }
      o.position.set(p.x, p.y, p.z);
      // which way a grave lies: the same each time for one place
      if (p.k === 'grave') o.rotation.y = (hash(p.key) * Math.PI) % Math.PI;
    }
    for (const [key, o] of this.shown) if (!keep.has(key)) { this.group.remove(o); this.shown.delete(key); this.spare[o.userData.k as Prop['k']].push(o); }
    for (const f of this.flames) if (f.parent?.parent) { const k = 1 + Math.sin(t * 9 + f.id) * 0.12 + Math.sin(t * 23 + f.id * 3) * 0.06; f.scale.set(1 / k, k, 1 / k); }
    this.counts.grave = [...this.shown.values()].filter((o) => o.userData.k === 'grave').length;
    this.counts.fire = this.shown.size - this.counts.grave;
  }

  private make(k: Prop['k']): THREE.Object3D {
    const g = new THREE.Group();
    const mat = (c: string, rough = 0.95) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: 0 });
    if (k === 'grave') {
      // a mound of fresh earth, 2 m by 0.9 m, and a stone at its head
      const mound = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat('#5a4130'));
      mound.scale.set(2.0 * M, 0.4 * M, 0.9 * M);
      const stone = new THREE.Mesh(new THREE.BoxGeometry(0.45 * M, 0.75 * M, 0.14 * M), mat('#8b8680', 0.9));
      stone.position.set(-1.15 * M, 0.37 * M, 0);
      for (const m of [mound, stone]) { m.castShadow = this.shadows; m.receiveShadow = true; g.add(m); }
    } else {
      // a ring of stones, crossed logs, and a flame
      const stoneG = new THREE.DodecahedronGeometry(0.12 * M, 0), sm = mat('#7d7770');
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2, s = new THREE.Mesh(stoneG, sm);
        s.position.set(Math.cos(a) * 0.45 * M, 0.06 * M, Math.sin(a) * 0.45 * M); s.rotation.set(i, i * 2, 0);
        s.castShadow = this.shadows; g.add(s);
      }
      const logG = new THREE.CylinderGeometry(0.045 * M, 0.05 * M, 0.7 * M, 6), lm = mat('#4a3424');
      for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(logG, lm); l.rotation.set(Math.PI / 2 - 0.35, (i / 3) * Math.PI * 2, 0); l.position.y = 0.12 * M; g.add(l); }
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.2 * M, 0.6 * M, 10), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      flame.position.y = 0.38 * M; g.add(flame); this.flames.push(flame);
      const core = new THREE.Mesh(new THREE.ConeGeometry(0.11 * M, 0.36 * M, 8), new THREE.MeshBasicMaterial({ color: '#fff1b0', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
      core.position.y = 0.26 * M; g.add(core); this.flames.push(core);
    }
    return g;
  }
}

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
