import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type World } from '../src/sim/world';
import { deserializeWorld, serializeWorld } from '../src/sim/serialize';
import { appearanceOf, genesOf, type Genes } from '../src/sim/appearance';
import { portrait } from '../src/ui/dom';
import { run, stateHash } from './helpers';

const town = (): World => createWorld({ name: 'Faces', seed: 42, width: 120, height: 80, tribes: 5, seaLevel: 0, disasterRate: 0.6, plagueRate: 1, fertility: 1.25, startPop: 1.6, aggression: 0.5, minds: 16, lives: true });
let shared: World | undefined;
// long enough for children to be born to people of the world
const aged = () => (shared ??= run(town(), 900));
const FACE: (keyof Genes)[] = ['jaw', 'cheek', 'chin', 'nose', 'noseLen', 'noseBridge', 'brow', 'eyeSize', 'eyeGap', 'lips', 'ears', 'forehead'];
const apart = (a: Genes, b: Genes) => Math.sqrt(FACE.reduce((s, k) => s + (a[k] - b[k]) ** 2, 0) / FACE.length);

test('a person looks as their portrait shows them: the same skin and the same hair', () => {
  const w = aged();
  let n = 0;
  for (const c of w.citizens.slice(0, 200)) {
    if (c.health < 0.45) continue; // the unwell look paler in person
    const a = appearanceOf(w, c), svg = portrait(w, c);
    assert.ok(svg.includes(`rx="13" ry="15" fill="${a.skin}"`), `${c.name}: skin ${a.skin}`);
    if (w.ageOf(c) <= 68) assert.ok(svg.includes(`stroke="${a.hair}" stroke-width="1.3"`), `${c.name}: hair ${a.hair}`);
    n++;
  }
  assert.ok(n > 100);
});

test('the same person looks the same: asked again, and after a save and load; and looking changes nothing', () => {
  const w = aged(), before = stateHash(w);
  const people = w.citizens.slice(0, 60);
  const A = people.map((c) => appearanceOf(w, c));
  assert.deepEqual(people.map((c) => appearanceOf(w, c)), A);
  assert.equal(stateHash(w), before);
  const v = deserializeWorld(serializeWorld(w));
  assert.deepEqual(people.map((c) => appearanceOf(v, v.cById.get(c.id)!).key), A.map((a) => a.key), 'the same after loading');
  assert.equal(new Set(A.map((a) => a.key)).size, A.length, 'no two people share one look');
});

test('children take after their parents: closer in face to them than to the town at large, and siblings differ', () => {
  const w = aged();
  const kids = w.citizens.filter((c) => c.parents.length === 2 && c.parents.every((p) => w.cById.has(p) || w.archive.has(p)));
  assert.ok(kids.length >= 20, `children of known parents (${kids.length})`);
  const all = w.citizens.slice(0, 300);
  let toParent = 0, toOther = 0;
  for (const k of kids) {
    const g = genesOf(w, k.id), mid = {} as Genes, P = k.parents.map((p) => genesOf(w, p));
    for (const f of FACE) mid[f] = (P[0][f] + P[1][f]) / 2;
    toParent += apart(g, mid);
    toOther += all.reduce((s, o) => s + apart(g, genesOf(w, o.id)), 0) / all.length;
  }
  toParent /= kids.length; toOther /= kids.length;
  assert.ok(toParent < toOther * 0.55, `nearer their parents (${toParent.toFixed(3)}) than to others (${toOther.toFixed(3)})`);
  const sibs = kids.filter((k) => kids.some((o) => o !== k && o.parents.join() === k.parents.join()));
  if (sibs.length >= 2) { const [a, b] = [sibs[0], sibs.find((o) => o !== sibs[0] && o.parents.join() === sibs[0].parents.join())!]; assert.ok(apart(genesOf(w, a.id), genesOf(w, b.id)) > 0.01, 'brothers and sisters are not alike as two drops'); }
});

test('people change with age: children grow, the old grey, line and stoop, and some men lose their hair', () => {
  const w = aged(), c = w.citizens.find((x) => x.sex === 1 && genesOf(w, x.id).bald > 0.8 && x.prof !== 'soldier')!;
  const at = (y: number) => appearanceOf(w, c, y);
  const H = [1, 3, 6, 10, 14, 18, 30].map((y) => at(y).stature);
  for (let i = 1; i < H.length; i++) assert.ok(H[i] >= H[i - 1], `taller each year of childhood (${H.map((x) => x.toFixed(2)).join(' ')})`);
  assert.ok(H[0] < 0.9 && H[6] > 1.5);
  assert.equal(at(25).wrinkles, 0); assert.ok(at(75).wrinkles > 0.8);
  assert.ok(at(80).stoop > 0.3 && at(80).stature < at(40).stature, 'bent with age');
  assert.notEqual(at(30).hair, at(75).hair); assert.equal(at(75).hair, '#e8e6e1');
  assert.ok(['thinning', 'bald'].includes(at(60).hairStyle));
  assert.equal(at(8).clothes.garment, 'smock', 'a child in a smock');
  assert.equal(at(8).tool, 'none');
});

test('what they wear and carry follows their trade, wealth and the season', () => {
  const w = aged();
  const by = (p: string) => w.citizens.filter((c) => c.prof === p && w.ageOf(c) > 18 && w.ageOf(c) < 60);
  for (const [p, tool] of [['farmer', 'hoe'], ['woodcutter', 'axe'], ['soldier', 'spear'], ['priest', 'staff'], ['craftsman', 'hammer']] as const) {
    const c = by(p)[0];
    if (c) assert.equal(appearanceOf(w, c).tool, tool, `a ${p} carries a ${tool}`);
  }
  const s = by('soldier')[0]; if (s) assert.ok(['cap', 'helm'].includes(appearanceOf(w, s).headwear));
  const pr = by('priest')[0]; if (pr) assert.equal(appearanceOf(w, pr).clothes.garment, 'robe');
  const f = by('farmer').find((c) => c.sex === 0); if (f) assert.equal(appearanceOf(w, f).clothes.garment, 'dress');
});
