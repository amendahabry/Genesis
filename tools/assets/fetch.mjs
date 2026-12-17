// Downloads the source files of every asset in tools/assets/manifest.json into asset-src/ (not committed).
// Poly Haven (api.polyhaven.com) and ambientCG (ambientcg.com) assets are CC0. Files already present are kept,
// and Poly Haven files are checked against the MD5 the API gives.
//   node tools/assets/fetch.mjs [--res 1k]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../..');
const SRC = path.join(ROOT, 'asset-src');
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/assets/manifest.json'), 'utf8'));
const args = process.argv.slice(2);
const RES = args.includes('--res') ? args[args.indexOf('--res') + 1] : '1k';
const UA = { 'User-Agent': 'genesis-asset-fetch/1.0' };

async function json(url) { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); }
async function download(url, file, md5) {
  if (fs.existsSync(file) && (!md5 || crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex') === md5)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (md5 && crypto.createHash('md5').update(buf).digest('hex') !== md5) throw new Error(`${url}: checksum mismatch`);
  fs.writeFileSync(file, buf);
  return true;
}

/** Poly Haven texture maps: diffuse, OpenGL normal, roughness, ambient occlusion, displacement. */
async function phTexture(id, res) {
  const f = await json(`https://api.polyhaven.com/files/${id}`);
  const info = await json(`https://api.polyhaven.com/info/${id}`);
  const dir = path.join(SRC, 'ph', id);
  const maps = { Diffuse: 'diff', nor_gl: 'nor', Rough: 'rough', AO: 'ao', Displacement: 'disp' };
  for (const [k, short] of Object.entries(maps)) {
    const e = f[k]?.[res]?.jpg ?? f[k]?.[res]?.png;
    if (!e) continue;
    await download(e.url, path.join(dir, `${short}.${e.url.endsWith('.png') ? 'png' : 'jpg'}`), e.md5);
  }
  fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify({ id, source: 'Poly Haven', url: `https://polyhaven.com/a/${id}`, license: 'CC0 1.0', authors: Object.keys(info.authors ?? {}), name: info.name }, null, 1));
}

/** A Poly Haven model as glTF (its .gltf, .bin and textures). */
async function phModel(id, res) {
  const f = await json(`https://api.polyhaven.com/files/${id}`);
  const info = await json(`https://api.polyhaven.com/info/${id}`);
  const g = f.gltf[res].gltf;
  const dir = path.join(SRC, 'ph', id);
  await download(g.url, path.join(dir, `${id}.gltf`), g.md5);
  for (const [rel, e] of Object.entries(g.include ?? {})) await download(e.url, path.join(dir, rel), e.md5);
  fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify({ id, source: 'Poly Haven', url: `https://polyhaven.com/a/${id}`, license: 'CC0 1.0', authors: Object.keys(info.authors ?? {}), name: info.name, polycount: info.polycount }, null, 1));
}

async function phHdri(id) {
  const f = await json(`https://api.polyhaven.com/files/${id}`);
  const info = await json(`https://api.polyhaven.com/info/${id}`);
  const e = f.hdri['1k'].hdr;
  const dir = path.join(SRC, 'ph', id);
  await download(e.url, path.join(dir, `${id}_1k.hdr`), e.md5);
  fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify({ id, source: 'Poly Haven', url: `https://polyhaven.com/a/${id}`, license: 'CC0 1.0', authors: Object.keys(info.authors ?? {}), name: info.name }, null, 1));
}

/** An ambientCG material (a zip of JPG maps), unpacked. */
async function acg(id, kind) {
  const dir = path.join(SRC, 'acg', id);
  const zip = path.join(dir, `${id}_${kind}.zip`);
  const fresh = await download(`https://ambientcg.com/get?file=${id}_${kind}.zip`, zip);
  if (fresh || !fs.readdirSync(dir).some((n) => n.endsWith('.jpg'))) execFileSync('python', ['-I', '-m', 'zipfile', '-e', zip, dir]);
  fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify({ id, source: 'ambientCG', url: `https://ambientcg.com/view?id=${id}`, license: 'CC0 1.0', authors: ['ambientCG (Lennart Demes)'], name: id }, null, 1));
}

const jobs = [];
for (const t of [...man.terrain, ...man.materials]) {
  const [src, id] = t.src.split(':');
  jobs.push([t.src, () => (src === 'ph' ? phTexture(id, RES) : acg(id, `${RES.toUpperCase()}-JPG`))]);
}
for (const t of man.leaves) { const [, id] = t.src.split(':'); jobs.push([t.src, () => acg(id, '2K-JPG')]); }
for (const m of man.models) { const [, id] = m.src.split(':'); jobs.push([m.src, () => phModel(id, '1k')]); }
for (const h of man.hdri) { const [, id] = h.src.split(':'); jobs.push([h.src, () => phHdri(id)]); }

let failed = 0;
for (const [name, job] of jobs) {
  try { await job(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
}
console.log(failed ? `${failed} failed` : 'all sources present');
process.exit(failed ? 1 : 0);
