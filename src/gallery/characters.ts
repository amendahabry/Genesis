// A gallery of the people of one town, to judge the characters by eye (tools/characters-gallery.mjs takes the
// pictures). Not part of the game: served by the dev server at /characters.html.
// Everyone shown is a real person of a real world made here: the town's thinking people in a line, each doing
// something their day could have them do; one family, parents and children; one person at seven ages; faces close up.
import * as THREE from 'three';
import { createWorld, PROF_LABEL } from '../sim/world';
import { appearanceOf } from '../sim/appearance';
import { animate, buildFigure, type Figure, type Motion } from '../render/gl/figure';
import type { Act } from '../sim/presence';
import type { Citizen } from '../sim/types';

const q = new URLSearchParams(location.search);
const seed = +(q.get('seed') ?? 42), days = +(q.get('days') ?? 900);
const w = createWorld({ name: 'Gallery', seed, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true });
for (let i = 0; i < days; i++) w.step();
const M = w.ext.mind!, town = w.sById.get(M.set)!;
document.getElementById('title')!.textContent = `${town.name}, year ${Math.floor(w.tick / 120) + 1}: its people as they are`;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#9fb4c8');
scene.fog = new THREE.Fog('#9fb4c8', 30, 90);
const hemi = new THREE.HemisphereLight(0xdfe8f0, 0x5a5040, 0.9); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.set(6, 10, 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 10, bottom: -10, near: 1, far: 40 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
scene.add(sun); scene.add(sun.target);
const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshStandardMaterial({ color: '#6f7a4a', roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const path = new THREE.Mesh(new THREE.PlaneGeometry(40, 3.2), new THREE.MeshStandardMaterial({ color: '#8a7656', roughness: 1 }));
path.rotation.x = -Math.PI / 2; path.position.set(0, 0.005, 0); path.receiveShadow = true; scene.add(path);
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.05, 200);

interface Shown { group: string; f: Figure; c: Citizen; act: Act; x: number; z: number; face: number; speaking?: boolean; walk?: boolean; tag: HTMLDivElement; label: string }
const shown: Shown[] = [];
const age = (c: Citizen) => Math.floor(w.ageOf(c));
let group = 'line';
function show(c: Citizen, act: Act, x: number, z: number, face = 0, extra: Partial<Shown> = {}, atAge?: number) {
  const a = appearanceOf(w, c, atAge), f = buildFigure(a);
  f.root.position.set(x, 0, z); f.root.rotation.y = face;
  scene.add(f.root);
  const tag = document.createElement('div'); tag.className = 'tag';
  const label = extra.label ?? `<b>${c.name} ${c.surname}</b><i>${atAge !== undefined ? `at ${atAge}` : `${age(c)}, ${PROF_LABEL[c.prof] ?? c.prof}`}${extra.label === undefined ? ` · ${act}` : ''}</i>`;
  tag.innerHTML = label; document.body.appendChild(tag);
  shown.push({ group, f, c, act, x, z, face, tag, label, ...extra });
}

// 1. the town's thinking people, each at something their days hold
const ACTS: Act[] = ['stand', 'talk', 'work', 'walk', 'sit', 'kneel', 'gaze', 'eat', 'talk', 'work'];
const thinkers = M.minds.map((m) => w.cById.get(m.id)).filter((c): c is Citizen => !!c && c.home === town.id).slice(0, 10);
thinkers.forEach((c, i) => show(c, ACTS[i % ACTS.length], (i - (thinkers.length - 1) / 2) * 1.55, 0, 0, ACTS[i % ACTS.length] === 'talk' ? { speaking: i % 2 === 1 } : ACTS[i % ACTS.length] === 'walk' ? { walk: true } : {}));
// 2. one family: two parents and the children who live with them
const res = (town._res ?? []).filter((c) => w.cById.has(c.id));
const fam = res.map((c) => ({ c, kids: c.children.map((k) => w.cById.get(k)).filter((k): k is Citizen => !!k && k.home === town.id) })).filter((x) => x.c.sex === 1 && w.cById.get(x.c.spouse) && x.kids.length >= 2).sort((a, b) => b.kids.length - a.kids.length)[0];
const FZ = -7;
group = 'family';
if (fam) {
  const all = [fam.c, w.cById.get(fam.c.spouse)!, ...fam.kids.slice(0, 4)];
  all.forEach((c, i) => show(c, 'stand', (i - (all.length - 1) / 2) * 1.2, FZ, 0));
}
// 3. one person at seven ages
group = 'aging';
const AZ = -14, one = thinkers.find((c) => c.sex === 1) ?? thinkers[0], AGES = [4, 10, 16, 28, 45, 64, 82];
AGES.forEach((y, i) => show(one, 'stand', (i - 3) * 1.2, AZ, 0, {}, y));

// the views the pictures are taken from
const VIEWS: Record<string, { pos: [number, number, number]; at: [number, number, number]; fov?: number }> = {
  lineup: { pos: [0, 2.4, 13], at: [0, 1.0, 0], fov: 34 },
  left: { pos: [-4.6, 1.6, 5.2], at: [-4.6, 1.05, 0], fov: 30 },
  right: { pos: [4.6, 1.6, 5.2], at: [4.6, 1.05, 0], fov: 30 },
  family: { pos: [0, 1.8, FZ + 7.5], at: [0, 1.0, FZ], fov: 34 },
  aging: { pos: [0, 1.7, AZ + 9], at: [0, 0.95, AZ], fov: 36 },
  faces: { pos: [0, 1.62, 3.2], at: [0, 1.5, 0], fov: 30 },
};
let view = q.get('view') ?? 'lineup', focus = +(q.get('focus') ?? -1);
const GROUP: Record<string, string> = { lineup: 'line', left: 'line', right: 'line', faces: 'line', face: 'line', family: 'family', aging: 'aging' };
function frameView() {
  const v = VIEWS[view] ?? VIEWS.lineup;
  for (const s of shown) { s.f.root.visible = s.group === (GROUP[view] ?? 'line'); }
  if (view === 'face' && focus >= 0 && shown[focus]) {
    // one face, close
    const s = shown[focus], h = s.f.d.H, x = s.f.root.position.x;
    for (const o of shown) o.f.root.visible = o.group === s.group;
    camera.position.set(x + 0.25, h * 0.94, s.z + 0.95); camera.fov = 26; camera.lookAt(x, h * 0.9, s.z);
  } else { camera.position.set(...v.pos); camera.fov = v.fov ?? 34; camera.lookAt(...v.at); }
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
frameView();
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); frameView(); });

const clock = new THREE.Clock();
let T = +(q.get('t') ?? 0);
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  T += dt;
  for (const s of shown) {
    // walkers walk to and fro along the path, so the stride follows their steps
    if (s.walk && view !== 'face') { const u = Math.sin(T * 0.35 + s.c.id) * 1.2; s.f.root.position.x = s.x + u; s.f.root.rotation.y = Math.cos(T * 0.35 + s.c.id) >= 0 ? Math.PI / 2 : -Math.PI / 2; }
    const m: Motion = { act: s.act, t: T, speaking: s.speaking ?? (s.act === 'talk' && Math.floor(T / 4) % 2 === 0) };
    animate(s.f, m);
    const p = s.f.root.position.clone(); p.y = -0.05;
    const v = p.project(camera);
    s.tag.style.display = s.f.root.visible && v.z < 1 && Math.abs(v.x) < 1.1 && view !== 'face' && view !== 'faces' ? '' : 'none';
    s.tag.style.left = `${((v.x + 1) / 2) * innerWidth}px`; s.tag.style.top = `${((1 - v.y) / 2) * innerHeight + 4}px`;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
// for the picture tool: what is shown, and a way to change the view
(window as unknown as { __gallery: unknown }).__gallery = {
  ready: true, n: shown.length,
  people: shown.map((s) => ({ id: s.c.id, name: s.c.name, age: age(s.c), prof: s.c.prof, act: s.act, tris: (s.f.mesh.geometry.index?.count ?? 0) / 3, key: s.f.a.key })),
  view: (v: string, f = -1) => { view = v; focus = f; frameView(); },
  family: fam ? [fam.c.id, fam.c.spouse, ...fam.kids.map((k) => k.id)] : [],
};
