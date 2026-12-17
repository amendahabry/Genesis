// Turns the source models in asset-src/ (Poly Haven glTF, CC0) into runtime GLB files in public/assets/models/:
//   <id>.glb       LOD0: simplified to the manifest's first triangle count, textures at 512 px (WebP)
//   <id>_lod1.glb  LOD1: simplified to the second count, textures at 128 px
// Both are welded, deduplicated, reordered for the vertex cache and compressed with meshopt
// (EXT_meshopt_compression, decoded by three's MeshoptDecoder). Their size in metres is written to the index.
//   node tools/assets/models.mjs
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, weld, simplify, prune, reorder, quantize, textureCompress, getBounds, flatten, join, meshopt } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../..');
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/assets/manifest.json'), 'utf8'));
const OUT = path.join(ROOT, 'public/assets/models');
fs.mkdirSync(OUT, { recursive: true });
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

const tris = (doc) => {
  let n = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) n += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
  return n;
};

const index = {};
for (const m of man.models) {
  const id = m.src.split(':')[1];
  const file = path.join(ROOT, 'asset-src/ph', id, `${id}.gltf`);
  const out = {};
  for (const [lod, target, tex] of [[0, m.tris[0], 512], [1, m.tris[1], 128]]) {
    const doc = await io.read(file);
    doc.setLogger(new Logger(Logger.Verbosity.WARN));
    const before = tris(doc);
    await doc.transform(dedup(), flatten(), join(), weld());
    const ratio = Math.min(1, target / tris(doc));
    await doc.transform(
      simplify({ simplifier: MeshoptSimplifier, ratio, error: lod ? 0.25 : 0.06, lockBorder: false }),
      prune(),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [tex, tex], quality: 85 }),
      reorder({ encoder: MeshoptEncoder }),
      quantize(),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    );
    const name = lod ? `${m.id}_lod1.glb` : `${m.id}.glb`;
    await io.write(path.join(OUT, name), doc);
    const b = getBounds(doc.getRoot().listScenes()[0]);
    out[`lod${lod}`] = { file: `models/${name}`, tris: Math.round(tris(doc)), bytes: fs.statSync(path.join(OUT, name)).size };
    out.size = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]].map((v) => +v.toFixed(3));
    out.min = b.min.map((v) => +v.toFixed(3));
    console.log(`${m.id.padEnd(10)} lod${lod}: ${Math.round(before)} -> ${out[`lod${lod}`].tris} triangles, ${(out[`lod${lod}`].bytes / 1024).toFixed(0)} KB`);
  }
  index[m.id] = out;
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 1));
