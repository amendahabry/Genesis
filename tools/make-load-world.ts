// Writes populated worlds to disk for the browser load test:
//   npx tsx tools/make-load-world.ts 5000,10000 test-output
import fs from 'node:fs';
import { buildWorld } from './build-world';
import { serializeWorld } from '../src/sim/serialize';

const sizes = (process.argv[2] ?? '5000,10000').split(',').map(Number);
const dir = process.argv[3] ?? 'test-output';
fs.mkdirSync(dir, { recursive: true });
for (const n of sizes) {
  const w = buildWorld(n);
  for (let i = 0; i < 30; i++) w.step();
  fs.writeFileSync(`${dir}/load-${n}.json`, serializeWorld(w));
  console.log(`load-${n}.json: ${w.citizens.length} people, ${w.settlements.length} towns`);
}
