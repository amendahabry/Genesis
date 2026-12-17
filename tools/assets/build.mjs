// Builds every runtime asset in public/assets/ from the sources fetched into asset-src/:
//   node tools/assets/fetch.mjs     (once: downloads the CC0 sources listed in tools/assets/manifest.json)
//   node tools/assets/build.mjs     (textures, vegetation atlas, models with LODs, sky; then public/assets/index.json)
// The outputs are committed, so the game never needs the network or these tools to run.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../..');
const OUT = path.join(ROOT, 'public/assets');
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/assets/manifest.json'), 'utf8'));
const only = process.argv.slice(2);
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', cwd: ROOT });

if (!only.length || only.includes('textures')) run('python', ['-I', 'tools/assets/textures.py']);
if (!only.length || only.includes('models')) run('node', ['tools/assets/models.mjs']);
fs.mkdirSync(path.join(OUT, 'sky'), { recursive: true });
for (const h of man.hdri) {
  const id = h.src.split(':')[1];
  fs.copyFileSync(path.join(ROOT, 'asset-src/ph', id, `${id}_1k.hdr`), path.join(OUT, 'sky', `${h.id}.hdr`));
}

// the index: every file with its size, and where each asset came from (read by the renderer and the licence check)
const files = [];
const walk = (d) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p); else if (n !== 'index.json' || d !== OUT) files.push(p); } };
walk(OUT);
const sources = {};
for (const group of ['terrain', 'materials', 'leaves', 'models', 'hdri']) for (const a of man[group]) {
  const [kind, id] = a.src.split(':');
  const info = JSON.parse(fs.readFileSync(path.join(ROOT, 'asset-src', kind, id, 'info.json'), 'utf8'));
  sources[`${group}/${a.id}`] = { source: info.source, name: info.name, url: info.url, license: info.license, authors: info.authors, use: a.use };
}
const index = {
  version: 1,
  bytes: files.reduce((s, f) => s + fs.statSync(f).size, 0),
  terrain: man.terrain.map((t) => t.id),
  materials: man.materials.map((t) => t.id),
  vegetation: ['broad', 'broad2', 'beech', 'autumn', 'conifer', 'grass', 'wheat', 'meadow'],
  models: JSON.parse(fs.readFileSync(path.join(OUT, 'models/index.json'), 'utf8')),
  files: files.map((f) => path.relative(OUT, f).replace(/\\/g, '/')).sort(),
  sources,
};
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 1));
console.log(`public/assets: ${files.length} files, ${(index.bytes / 1048576).toFixed(1)} MB`);
