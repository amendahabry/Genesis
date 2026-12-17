// ─── Language models: what may not be said ───────────────────────────────────
// A model has read about the whole world; a citizen has lived in one town. These
// checks keep a rewording inside what the speaker could say: no word for a thing
// their people have not discovered, no name or number that was not in the original,
// nothing about models, games or players, and no turning a no into a yes.

/** Words that name things from no early age. */
const MODERN = /\b(atoms?|atomic|electric\w*|electron\w*|machines?|engines?|computers?|germs?|bacteri\w*|virus\w*|microb\w*|cells?|evolution\w*|gravity|oxygen|nitrogen|nutrients?|molecul\w*|chemical\w*|hydrogen|photosynthes\w*|planets?|galax\w*|universe|percent\w*|okay|ok|minutes?|seconds|technolog\w*|scien(ce|tific|tists?)|econom(y|ic|ics|ies)|data|statistic\w*|systems?|infect\w*|contagio\w*|quarantine|immun\w*|vaccin\w*|democra\w*|capitalis\w*|communis\w*|socialis\w*|psycholog\w*|subconscious|stress(ed)?|trauma\w*|process(ing)? (this|that|it)|phones?|photos?|robots?|guns?|rifles?|trains?|cars?|planes?|plastic|factor(y|ies)|police|hospital\w*|america\w*|europe\w*|chin(a|ese)|egypt\w*|rom(e|an|ans)|gree(ce|k|ks)|christ\w*|jesus|allah|buddh\w*|bible|quran|zeus)\b/i;
/** Words that need a discovery first. */
const NEEDS: [RegExp, string][] = [
  [/\b(books?|papers?|writ(e|es|ing|ten|er)|wrote|letters?|scrolls?|ink|read(ing|er)?)\b/i, 'writing'], [/\b(bronze)\b/i, 'bronze'], [/\b(iron|steel)\b/i, 'iron'], [/\b(wheels?|carts?|wagons?)\b/i, 'wheel'],
  [/\b(sail(s|ing|ors?)?|ships?)\b/i, 'sailing'], [/\b(physicians?|doctors?|medicines?)\b/i, 'medicine'], [/\b(printed|printing|press(es)?)\b/i, 'printing'], [/\b(gunpowder|cannons?|muskets?)\b/i, 'gunpowder'], [/\b(telescopes?|astronom\w*)\b/i, 'astronomy'], [/\b(aqueducts?|sewers?)\b/i, 'engineering'],
];
const OUTSIDE = /\b(a\.?i\.?|language model|assistant|simulat\w*|npcs?|players?|the game|prompts?|json|schema|characters?|role-?play\w*|roleplay)\b/i;
const YES = /^(yes|agreed|you are right|i agree|of course|true)\b/i, NO = /^(no\b|never|i disagree|you are wrong|that is not)/i;
const DENIES = new Set(['oppose', 'doubt', 'refuse', 'dismiss', 'guard', 'weary']), GRANTS = new Set(['agree', 'accept', 'grant', 'yield', 'forgive']);

/** Acts whose content matters, and not only their tone. */
const CARRIES = new Set(['ask', 'claim', 'tell', 'report', 'request', 'correct', 'suggest', 'resolve', 'propose']);
const stems = (s: string) => new Set(((s.toLowerCase().match(/\p{L}{4,}/gu) ?? []) as string[]).filter((x) => !/^(that|this|with|have|what|when|they|them|there|then|than|your|from|been|were|will|would|think|believe|tell|know|about|said|something)$/.test(x)).map((x) => x.slice(0, 4)));

export interface Bounds { techs: readonly string[]; knownTechs: readonly string[]; names: ReadonlySet<string> }

const wordsOf = (s: string): string[] => s.match(/[\p{L}’'-]+/gu) ?? [];
const COMMON = new Set(['I', 'God', 'Gods', 'The', 'Good', 'Spring', 'Summer', 'Autumn', 'Winter']);

/** Why these words could not be anyone's here, whatever they say: for thoughts with no original to compare them to. */
export function unfit(s: string, b: Bounds): string | undefined {
  if (/[<>{}\[\]|*_#`\\]|https?:/.test(s)) return 'it held markup';
  if (/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{Zs}]/u.test(s)) return 'it held strange letters';
  const m = MODERN.exec(s); if (m) return `no one here knows the word “${m[0]}”`;
  const o = OUTSIDE.exec(s); if (o) return `it spoke from outside the world (“${o[0]}”)`;
  for (const [re, tech] of NEEDS) { const x = re.exec(s); if (x && b.knownTechs.includes(tech) && !b.techs.includes(tech)) return `“${x[0]}” is not known to them yet`; }
  return undefined;
}

/** Why a piece of wording may not stand, or undefined if it may. `was` is what it rewords. */
export function objection(txt: string, was: string, act: string, b: Bounds): string | undefined {
  const s = txt.trim();
  if (!s) return 'it was empty';
  if (s.length > Math.min(320, was.length * 1.8 + 60)) return 'it was too long';
  if (/[<>{}\[\]|*_#`\\]|https?:/.test(s)) return 'it held markup';
  if (/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{Zs}]/u.test(s)) return 'it held strange letters';
  const m = MODERN.exec(s); if (m) return `no one here knows the word “${m[0]}”`;
  const o = OUTSIDE.exec(s); if (o && !new RegExp(`\\b${o[0]}\\b`, 'i').test(was)) return `it spoke from outside the world (“${o[0]}”)`;
  for (const [re, tech] of NEEDS) { const x = re.exec(s); if (x && b.knownTechs.includes(tech) && !b.techs.includes(tech) && !re.test(was)) return `“${x[0]}” is not known to them yet`; }
  // names: any word with a capital inside a sentence must be one that was given
  const body = s.replace(/(^|[.!?…:]["”’]?\s+|["“‘]\s*)\p{Lu}/gu, (x) => x.toLowerCase());
  for (const x of wordsOf(body)) { const n = x.replace(/[’']s$/, ''); if (/^\p{Lu}/u.test(n) && !COMMON.has(n) && !b.names.has(n) && !wordsOf(was).includes(n)) return `it named “${n}”, whom they have no reason to speak of`; }
  // numbers are facts
  const given = new Set(was.match(/\d+(\.\d+)?/g) ?? []);
  for (const n of s.match(/\d+(\.\d+)?/g) ?? []) if (!given.has(n)) return `it made up a number (${n})`;
  // what was said must still be said: some of its own words have to survive
  if (CARRIES.has(act)) { const a = stems(was), c = stems(s); if (a.size > 1 && ![...a].some((x) => c.has(x))) return 'it lost what was being said'; }
  if (DENIES.has(act) && YES.test(s)) return 'it turned a no into a yes';
  if (GRANTS.has(act) && NO.test(s)) return 'it turned a yes into a no';
  return undefined;
}
