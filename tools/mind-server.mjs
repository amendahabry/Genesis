// Start a local language model for the Living Mind, with llama.cpp's server.
//   node tools/mind-server.mjs <path to llama-server> <path to model.gguf> [port] [-- extra llama-server options]
// It listens on this computer only. GENESIS finds it at http://127.0.0.1:8127/v1 once
// "Local language model" is switched on in Settings. Ctrl+C stops it.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const cut = process.argv.indexOf('--');
const [exe, model, port = '8127'] = process.argv.slice(2, cut < 0 ? undefined : cut);
const extra = cut < 0 ? [] : process.argv.slice(cut + 1);
if (!exe || !model || !existsSync(exe) || !existsSync(model) || !/^\d+$/.test(port)) {
  console.error('Usage: node tools/mind-server.mjs <llama-server> <model.gguf> [port] [-- extra options]');
  process.exit(1);
}
// one request at a time is all the game sends; 4096 tokens hold its longest prompt and answer
const child = spawn(exe, ['-m', model, '--host', '127.0.0.1', '--port', port, '-c', '4096', '-np', '1', '-ngl', '99', '--jinja', ...extra], { stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill());
