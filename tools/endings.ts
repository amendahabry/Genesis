// How recorded talks ended: with plans and promises, with goodbyes, or on the matter itself.
//   npx tsx tools/endings.ts test-output/llm/aw2.json [more runs…]
// A talk's ending is its last two lines. Each is sorted by its words:
//   plan  — arranging to meet, go, help, lend or pay; keeping one's word
//   bye   — leaving without a plan
//   other — the talk ended on what it was about
// Also counted: lines anywhere that echo "keep my word" or a debt of coins, and near-identical endings across talks.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const PLAN = /\b(meet (you|me)|i will (go|come|walk|help|meet|be there|bring|pay|repay|lend|take)|we (go|meet|walk|will go|will meet)|let us go|tomorrow|tonight|at dawn|at dusk|keep my word|my word|i promise|ten coins|repay|owe you)\b/i;
const BYE = /\b(goodbye|good day|farewell|i must go|i go (now|back)|leave it|no more talk)\b/i;
const ECHO = /\b(keep (my|your) word|ten coins)\b/i;

interface Line { who: number; act: string; txt: string }
interface Conv { id: number; lines?: Line[] }
const kind = (t: string) => (PLAN.test(t) ? 'plan' : BYE.test(t) ? 'bye' : 'other');
const words = (t: string) => new Set(t.toLowerCase().match(/\p{L}{3,}/gu) ?? []);
const alike = (a: string, b: string) => { const A = words(a), B = words(b); let n = 0; for (const x of A) if (B.has(x)) n++; return n / Math.max(1, Math.min(A.size, B.size)); };

const rows: string[][] = [['run', 'talks', 'ended on a plan', 'ended with a bye', 'ended on the matter', '"my word"/"ten coins" lines', 'endings alike another'] ];
for (const f of process.argv.slice(2)) {
  const r = JSON.parse(readFileSync(f, 'utf8')) as { convs: Conv[] | Record<string, Conv> };
  const convs = (Array.isArray(r.convs) ? r.convs : Object.values(r.convs)).filter((c) => (c.lines?.length ?? 0) >= 2);
  const n = { plan: 0, bye: 0, other: 0 }, ends: string[] = [];
  let echo = 0, lines = 0;
  for (const c of convs) {
    const L = c.lines!, tail = L.slice(-2).map((l) => l.txt).join(' ');
    n[kind(tail) as keyof typeof n]++;
    ends.push(tail);
    for (const l of L) { lines++; if (ECHO.test(l.txt)) echo++; }
  }
  const twins = ends.filter((e, i) => ends.some((o, j) => j !== i && alike(e, o) > 0.6)).length;
  const pc = (x: number, of: number) => `${x} (${Math.round((100 * x) / Math.max(1, of))}%)`;
  rows.push([basename(f, '.json'), String(convs.length), pc(n.plan, convs.length), pc(n.bye, convs.length), pc(n.other, convs.length), pc(echo, lines), pc(twins, convs.length)]);
}
for (const r of rows) console.log('| ' + r.join(' | ') + ' |');
