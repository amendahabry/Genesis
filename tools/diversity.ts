// How varied a live run's minds are: what their talks, questions and ideas are about, beyond getting by.
//   npx tsx tools/diversity.ts <live.json> [more.json ...]
// Each text is placed in the domains whose words it uses (a keyword reading, so a rough one); a text that
// touches only food, stores, prices, coins, work and land counts as "getting by".
import { readFileSync } from 'node:fs';

export const DOMAINS: Record<string, RegExp> = {
  'getting by': /\b(food|grain|stores?|storehouse|granar\w*|harvest\w*|hunger|hungry|starv\w*|price\w*|coins?|market|trade|wage\w*|debt|owe\w*|lend|lent|fields?|soil|crops?|seed\w*|larder|bread|corn|rot\w*|work|labou?r|wealth|poor|rich|tax\w*|chief's hand)\b/i,
  'body and health': /\b(sick\w*|ill|illness|fever|plague|heal\w*|wound\w*|pain|body|bones?|blood|herb\w*|cough\w*|cure\w*|old age|ageing|aging|birth|born|pregnan\w*)\b/i,
  'death and grief': /\b(death|dead|die[sd]?|dying|grave\w*|buri\w*|mourn\w*|grief|griev\w*|lost (him|her|them)|ancestors?|spirits? of the dead)\b/i,
  'love and family': /\b(love\w*|marr\w*|wed\w*|husband|wife|child\w*|son|daughter|mother|father|brother|sister|family|kin|courting|beloved|heart)\b/i,
  'friendship and people': /\b(friend\w*|trust\w*|lie[sd]?|lying|betray\w*|promise\w*|quarrel\w*|forgiv\w*|sorry|kind\w*|cruel\w*|people (are|think|say)|why (do|does) (people|men|women|folk))\b/i,
  'justice and power': /\b(just|justice|unjust|unfair|fair|chief|ruler|king|queen|law\w*|punish\w*|power\w*|slave\w*|thie[fv]\w*|stole|steal\w*|equal\w*|right to)\b/i,
  'sky and time': /\b(stars?|moon|sun(rise|set)?|sky|heavens?|night sky|dawn|dusk|seasons?|winter|summer|spring|autumn|eclipse|comet)\b/i,
  'land, water and creatures': /\b(river\w*|mountains?|hills?|sea|ocean|lake|forest\w*|trees?|birds?|beasts?|animals?|deer|wolf|wolves|fish\w*|flowers?|wind|storm\w*|thunder|lightning|rain|snow|earthquake|flood\w*|horizon|far lands?|beyond)\b/i,
  'faith and the unseen': /\b(gods?|goddess\w*|spirit\w*|pray\w*|shrine|temple|sacred|holy|faith|sin\w*|soul\w*|omen\w*|curse\w*|bless\w*|ritual\w*|priest\w*)\b/i,
  'making and beauty': /\b(song\w*|sing\w*|music|drum\w*|danc\w*|carv\w*|paint\w*|draw\w*|pot(s|ter\w*)?|weav\w*|build\w*|craft\w*|tool\w*|beaut\w*|poem\w*|story|stories|tale\w*|art)\b/i,
  'mind and meaning': /\b(dream\w*|why (are|do) we|meaning|purpose|happ(y|iness)|sorrow|fear\w*|memor\w*|forget\w*|mind|truth|wonder\w*|knowledge|wise|wisdom|learn\w*|teach\w*)\b/i,
};

export function domainsOf(txt: string): string[] { return Object.entries(DOMAINS).filter(([, re]) => re.test(txt)).map(([k]) => k); }
/** The domain a text says most about, by how many of its words it uses; undefined if none. */
export function mainOf(txt: string): string | undefined {
  let best: string | undefined, bn = 0;
  for (const [k, re] of Object.entries(DOMAINS)) { const n = txt.match(new RegExp(re.source, 'gi'))?.length ?? 0; if (n > bn) { bn = n; best = k; } }
  return best;
}

const entropy = (counts: number[]) => { const n = counts.reduce((a, b) => a + b, 0); return n ? -counts.reduce((a, c) => a + (c ? (c / n) * Math.log2(c / n) : 0), 0) : 0; };

interface Conv { subj?: string; why: string; lines: { who: number; txt: string }[] }
interface Own { k: string; by: number; txt: string; subj: string }

export function diversity(r: { convs: Conv[]; own?: Own[] }) {
  const talks = r.convs.filter((v) => v.lines.length);
  const tally = (texts: string[]) => {
    const per: Record<string, number> = {}, only = texts.filter((t) => { const d = domainsOf(t); for (const k of d) per[k] = (per[k] ?? 0) + 1; return d.length > 0 && d.every((k) => k === 'getting by'); }).length;
    const beyond = texts.filter((t) => domainsOf(t).some((k) => k !== 'getting by')).length;
    const main: Record<string, number> = {}; for (const t of texts) { const k = mainOf(t) ?? 'nothing'; main[k] = (main[k] ?? 0) + 1; }
    return { n: texts.length, onlyGettingBy: only, beyond, per, main, mainGettingBy: main['getting by'] ?? 0, bits: entropy(Object.entries(main).filter(([k]) => k !== 'nothing').map(([, n]) => n)) };
  };
  const T = tally(talks.map((v) => `${v.subj ?? ''} ${v.why} ${v.lines.map((l) => l.txt).join(' ')}`));
  const subjects = new Set(talks.map((v) => (v.subj ?? '').toLowerCase().replace(/\b(the|a|an|of|and)\b/g, '').replace(/\s+/g, ' ').trim()));
  const Q = tally((r.own ?? []).filter((o) => o.k === 'ask').map((o) => o.txt));
  const V = tally((r.own ?? []).filter((o) => o.k === 'view').map((o) => o.txt));
  // how far one person's questions and ideas differ from another's: domains each touches, compared pairwise
  const byWho = new Map<number, Set<string>>();
  for (const o of r.own ?? []) { const s = byWho.get(o.by) ?? new Set(); for (const d of domainsOf(o.txt)) if (d !== 'getting by') s.add(d); byWho.set(o.by, s); }
  const sets = [...byWho.values()].filter((s) => s.size), pairs: number[] = [];
  for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) { const u = new Set([...sets[i], ...sets[j]]); let n = 0; for (const x of sets[i]) if (sets[j].has(x)) n++; pairs.push(1 - n / u.size); }
  return { talks: T, subjects: subjects.size, questions: Q, views: V, apart: pairs.length ? pairs.reduce((a, b) => a + b, 0) / pairs.length : 0, people: sets.length };
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '-');
if (process.argv[1]?.endsWith('diversity.ts')) for (const f of process.argv.slice(2)) {
  const d = diversity(JSON.parse(readFileSync(f, 'utf8')));
  console.log(`\n${f}`);
  console.log(`  talks ${d.talks.n}, distinct subjects ${d.subjects}; only about getting by ${pct(d.talks.onlyGettingBy, d.talks.n)}; touching anything else ${pct(d.talks.beyond, d.talks.n)}; `);
  console.log(`  questions ${d.questions.n}: only getting by ${pct(d.questions.onlyGettingBy, d.questions.n)}, beyond ${pct(d.questions.beyond, d.questions.n)}, spread ${d.questions.bits.toFixed(2)} bits`);
  console.log(`  ideas ${d.views.n}: only getting by ${pct(d.views.onlyGettingBy, d.views.n)}, beyond ${pct(d.views.beyond, d.views.n)}, spread ${d.views.bits.toFixed(2)} bits`);
  console.log(`  how far apart people's minds are (0 alike .. 1 nothing shared): ${d.apart.toFixed(2)} over ${d.people} people`);
  console.log(`  MAIN subject: talks mostly about getting by ${pct(d.talks.mainGettingBy, d.talks.n)}, questions ${pct(d.questions.mainGettingBy, d.questions.n)}, ideas ${pct(d.views.mainGettingBy, d.views.n)}; spread of main subjects: talks ${d.talks.bits.toFixed(2)}, questions ${d.questions.bits.toFixed(2)}, ideas ${d.views.bits.toFixed(2)} bits`);
  console.log(`  talks by main subject: ${Object.entries(d.talks.main).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(`  questions by main subject: ${Object.entries(d.questions.main).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(`  talks by domain: ${Object.entries(d.talks.per).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(`  questions by domain: ${Object.entries(d.questions.per).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
}
