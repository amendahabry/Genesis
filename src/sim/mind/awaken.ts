// ─── The Awakening: what a person notices, and what comes to draw them ──────
// Until now the world reached a mind through what it needed: food, coins, the sick,
// the land. Here the rest of the world comes in: the sky, the moon and the turning
// year, the land around and the creatures in it, births and growing old, how people
// differ, what is built and made, songs at a feast, old stones no one remembers,
// who has much and who has nothing, strange things in the sky, and their own body
// and heart.
//
// Each thing noticed is a fact of the simulation, seen by someone placed to see it:
// the moon over their own town, the hills around their own home, a birth in their own
// street, a building in their own town. Nothing from elsewhere comes in this way.
// The sky is the one thing everyone sees alike, and so it is one sky for the world:
// the moon's phase, the wandering star, a falling-star night, an eclipse, a comet,
// all reckoned from the day and the world's seed, the same for every observer.
//
// What someone notices feeds what draws them: a "bent" (an interest) grows with each
// striking thing of its kind, faster in a person whose nature leans that way, and fades
// when nothing feeds it. A bent once strong becomes part of who they are: it turns
// their eye (they notice more of its kind), their free hours (they go and pursue it),
// whom they seek (others who share it), and what they talk and think about. All of
// this works without a language model; with one, the noticed things are what the
// model is given to think about.

import { clamp } from '../../core/util';
import type { World } from '../world';
import { Biome, DAYS_PER_YEAR, type Citizen, type Settlement } from '../types';
import { dice, mindOf, nameOf, remember, think } from './mind';
import { present } from './perceive';
import { puzzleOver } from './ponder';
import { sway } from './life';
import type { Episode, Mind, MindState, Slot } from './types';

export const INTERESTS = ['sky', 'creatures', 'land', 'healing', 'people', 'making', 'music', 'stories', 'past', 'meaning', 'numbers', 'gods', 'justice', 'far'] as const;
export type Interest = (typeof INTERESTS)[number];

/** How each bent is named, what pursuing it looks like, and the words a talk about it uses. */
export const BENT: Record<Interest, { name: string; doing: string; pursuit: string; words: RegExp }> = {
  sky: { name: 'the sky and the stars', doing: 'sits out watching the sky', pursuit: 'watching the sky at night', words: /\b(stars?|moon|sky|sun(rise|set)?|heavens?|comet|eclipse|dawn|dusk|wandering star)\b/i },
  creatures: { name: 'birds and beasts', doing: 'watches the birds and beasts', pursuit: 'watching the creatures', words: /\b(birds?|beasts?|animals?|deer|wol(f|ves)|fox\w*|hares?|owls?|geese|goose|herons?|eagles?|hawks?|goats?|boar|fish|frogs?|nests?|tracks?|bees?|ants?|seals?|gulls?|cranes?|swallows?)\b/i },
  land: { name: 'the land and its shape', doing: 'walks out to look at the land', pursuit: 'walking the land', words: /\b(mountains?|hills?|river\w*|valley|ridge|springs?|rocks?|stones?|cliffs?|coast|shore|sea|lake|marsh|forest|plain)\b/i },
  healing: { name: 'healing and the body', doing: 'gathers herbs and tends the sick', pursuit: 'learning to heal', words: /\b(heal\w*|herbs?|sick\w*|fever|wounds?|body|bones?|blood|birth|cure\w*|medicine|poultice)\b/i },
  people: { name: 'why people are as they are', doing: 'sits where people pass and watches them', pursuit: 'watching people', words: /\b(why (do|does|are|is) (he|she|they|people|folk)|unlike|temper\w*|kindness|cruel\w*|pride|envy|jealous\w*|so different)\b/i },
  making: { name: 'making things well', doing: 'works at something of their own making', pursuit: 'making things', words: /\b(carv\w*|build\w*|walls?|temple|pots?|potter\w*|weav\w*|tools?|craft\w*|made|shap\w*|beams?|stone ?work|houses?)\b/i },
  music: { name: 'songs and music', doing: 'sings and plays on a pipe', pursuit: 'making songs', words: /\b(songs?|sing\w*|sang|music|drums?|pipes?|flute|tune|melod\w*|danc\w*|chant\w*)\b/i },
  stories: { name: 'stories', doing: 'tells stories to whoever will listen', pursuit: 'telling stories', words: /\b(stor(y|ies)|tales?|told of|legends?|myths?|heroes?|once there was)\b/i },
  past: { name: 'the old days', doing: 'sits with the old ones and asks about the past', pursuit: 'learning the past', words: /\b(old days|long ago|ancestors?|founded|founder|ruins?|our fathers|our mothers|first ones|remember\w*|before (my|our) time)\b/i },
  meaning: { name: 'what life is for', doing: 'sits alone, thinking', pursuit: 'thinking things through', words: /\b(why (are|do) we|meaning|purpose|happ(y|iness)|death|dying|dreams?|soul|time|life|alive|what (we|i) am|for what)\b/i },
  numbers: { name: 'counting and measure', doing: 'counts and makes tallies', pursuit: 'counting things', words: /\b(count\w*|number\w*|tall(y|ies)|measur\w*|how many|twice|half|days between|every \w+ days)\b/i },
  gods: { name: 'the gods', doing: 'keeps vigil at the shrine', pursuit: 'seeking the gods', words: /\b(gods?|goddess\w*|spirits?|shrine|temple|pray\w*|omens?|sacred|holy|blessing|curse\w*|offerings?)\b/i },
  justice: { name: 'what is fair', doing: 'talks with others about what is fair', pursuit: 'asking what is fair', words: /\b(fair|unfair|just|justice|unjust|chief|tax\w*|rich|poor|share|right|wrong|law\w*|punish\w*)\b/i },
  far: { name: 'what lies beyond', doing: 'walks further out than anyone goes', pursuit: 'going further', words: /\b(beyond|far\w*|other (towns?|people|lands?)|strangers?|horizon|across the|never been|smoke from)\b/i },
};

/** A bent: how strongly something draws a person, since when it has been theirs, and what began it. */
export interface Bent { k: Interest; v: number; since?: number; focus?: string; from: number[]; last: number; lost?: number }
/** A thing noticed today, before it is taken in. */
interface Sight { k: Interest; txt: string; v: number; w: number; also?: Interest }

const BASE_NOTICE = 0.4; // chance someone notices something beyond their needs on a given day, before their own nature
const HOLD = 0.45, DROP = 0.18;
const GROW = 0.17, FADE = 0.0012, FADE_HELD = 0.0006; // a bent fed a few times a month grows over a season or two; left alone, it fades over a year or more // a bent becomes part of who they are above HOLD; stops being theirs below DROP

// ─── the one sky ─────────────────────────────────────────────────────────────
// Thirty days from new moon to new moon; one wandering star going round in 410 days and another in 1,130;
// a night of falling stars each year; an eclipse in some years and a comet once in a long while,
// reckoned from the world's seed so that every town sees the same sky.
const hash = (a: number, b: number) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function skyOf(w: World, day = w.tick) {
  const seed = w.settings.seed ?? 0, year = Math.floor(day / DAYS_PER_YEAR), d = day % DAYS_PER_YEAR;
  const phase = (day % 30) / 30; // 0 new, 0.5 full
  const moon = phase < 0.07 || phase > 0.93 ? 'new' : Math.abs(phase - 0.5) < 0.07 ? 'full' : phase < 0.5 ? 'waxing' : 'waning';
  const eclipseDay = hash(seed, year * 7 + 1) < 0.35 ? 15 + 30 * Math.floor(hash(seed, year * 7 + 2) * 4) : -1;
  const cometYear = hash(seed, Math.floor(year / 9) * 13 + 5) < 0.6 ? Math.floor(year / 9) * 9 + Math.floor(hash(seed, year + 99) * 9) : -1;
  const wander = (p: number, o: number) => ((day / p + o) % 1 + 1) % 1; // where a wandering star is among the fixed ones, 0..1 round the sky
  const red = wander(410, hash(seed, 3)), pale = wander(1130, hash(seed, 4));
  return {
    moon, phase, year, d,
    eclipse: d === eclipseDay, // the full moon goes dark red
    comet: year === cometYear && d >= 40 && d < 58, // a hairy star in the evening sky for some days
    falling: d >= 70 && d <= 72, // the night of falling stars
    meet: Math.abs(red - pale) < 0.02 || Math.abs(red - pale) > 0.98, // the two wandering stars side by side
    redNearMoon: Math.abs(red - phase) < 0.03,
    long: w.seasonIdx === 1 ? 'the days are long' : w.seasonIdx === 3 ? 'the nights are long' : 'day and night are near even',
  };
}

/** The day's weather over a town, the same for everyone there: from the season, how wet the land is, and the day. */
export function weatherOf(w: World, s: Settlement, day = w.tick) {
  const seed = w.settings.seed ?? 0, r = hash(seed * 31 + s.id, day), g = hash(seed * 17 + s.id, day * 3 + 1);
  const wet = w.rainAt(s.x, s.y), cold = w.seasonIdx === 3 && w.T.temp[w.T.idx(s.x, s.y)] < 0.45;
  const fall = r < Math.min(0.45, 0.08 + wet * 0.18);
  const sky = fall ? (cold ? 'snow is falling' : g < 0.25 ? 'it is raining hard, with thunder' : 'it is raining') : r < 0.12 + wet * 0.3 ? 'the sky is grey and low' : r < 0.25 + wet * 0.35 ? 'clouds come and go' : 'the sky is clear';
  const wind = g < 0.45 ? 'the air is still' : g < 0.82 ? 'a breeze is blowing' : 'a strong wind is blowing';
  return { sky, wind, fall, clear: sky === 'the sky is clear' };
}

// ─── what is around their home ───────────────────────────────────────────────
const DIRS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
const dirOf = (dx: number, dy: number) => DIRS[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8];
/** The shape of the land a person can see from the edge of their town: worked out once a year per town. */
export function landOf(w: World, s: Settlement) {
  const T = w.T, R = 14, cx = Math.round(s.x), cy = Math.round(s.y);
  let hi = -9, hx = 0, hy = 0, river = 0, sea = 0, sx = 0, sy = 0, forest = 0, snow = 0, desert = 0, swamp = 0, n = 0, game = 0;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const x = cx + dx, y = cy + dy;
    if (!T.inb(x, y) || dx * dx + dy * dy > R * R) continue;
    const i = T.idx(x, y), b = T.biome[i]; n++;
    if (T.height[i] > hi) { hi = T.height[i]; hx = dx; hy = dy; }
    if (T.river[i]) river++;
    if (b === Biome.Ocean || b === Biome.DeepOcean) { sea++; sx += dx; sy += dy; }
    if (b === Biome.Forest || b === Biome.Rainforest || b === Biome.Taiga) forest++;
    if (b === Biome.Snow || b === Biome.Mountains) snow++;
    if (b === Biome.Desert) desert++;
    if (b === Biome.Swamp) swamp++;
    game += T.game[i];
  }
  const home = T.inb(cx, cy) ? T.biome[T.idx(cx, cy)] : Biome.Grassland;
  return {
    peak: hi > 0.5 ? { dir: dirOf(hx, hy), snowy: hi > 0.66, far: Math.hypot(hx, hy) } : undefined,
    river: river > 3, sea: sea > 6 ? dirOf(sx, sy) : undefined,
    forest: forest / Math.max(1, n), desert: desert / Math.max(1, n), swamp: swamp / Math.max(1, n), snow: snow > 4,
    game: game / Math.max(1, n), home,
  };
}

/** The creatures of a kind of country, and what they do through the year (spring, summer, autumn, winter). */
const FAUNA: { when: (b: number) => boolean; beasts: string[][] }[] = [
  { when: (b) => b === Biome.Forest || b === Biome.Rainforest, beasts: [['A doe with a fawn came to the edge of the trees at dusk', 'The woodpeckers have started their knocking again', 'A fox carried something small and still across the path'], ['Bees have made a nest in a hollow tree and the whole tree hums', 'An owl sat on our roof all evening and did not move'], ['The stags are roaring in the woods at night', 'The jays are hiding acorns, one by one, each in its own place'], ['Wolf tracks in the snow came right up to the last house', 'A crow came every morning for the scraps, and it knows my face now']] },
  { when: (b) => b === Biome.Grassland || b === Biome.Savanna, beasts: [['The larks go up singing until you cannot see them', 'Hares were boxing in the long grass, standing up like men'], ['A hawk hung in the air without beating its wings', 'Swallows skim the field low before rain'], ['The geese are going over in long lines, all to the south', 'Wild horses came near the fields and then ran all at once, together'], ['A hawk took a pigeon from the yard and no one saw it come', 'The hares have turned the colour of the dry grass']] },
  { when: (b) => b === Biome.Taiga || b === Biome.Tundra || b === Biome.Snow, beasts: [['The cranes are back, dancing in the wet ground', 'A bear with two cubs crossed the stream above the town'], ['The midges are so thick at dusk that no one goes out', 'The reindeer came through, more than anyone could count'], ['The wolves have begun to howl again at night', 'The snow hares are turning white before the snow'], ['Ravens followed a wolf pack all morning, waiting', 'There are tracks in the snow I do not know']] },
  { when: (b) => b === Biome.Desert, beasts: [['Small lizards come out to lie on the warm stones', 'After the rain the whole ground was suddenly full of flowers and bees'], ['The jackals cry at night like children', 'Vultures went round and round over something out past the stones'], ['Ants carried their eggs up out of the ground before the storm', 'A scorpion was in my sandal in the morning'], ['The birds come to drink at dawn and are gone before the sun is up', 'Gazelles came near, thin and slow']] },
  { when: (b) => b === Biome.Swamp, beasts: [['The frogs are so loud at night no one can sleep', 'A heron stood all morning on one leg and caught three fish'], ['Fireflies were over the marsh last night like fallen stars', 'Dragonflies hunt over the water by the hundred'], ['The eels are going down the stream, all one way', 'Ducks came in from the north in great numbers'], ['The marsh froze and the herons have gone', 'Something large moved in the reeds and did not show itself']] },
  { when: (b) => b === Biome.Mountains || b === Biome.Hills, beasts: [['The goats have their kids on ledges no man could climb to', 'An eagle went over so high its shadow did not reach us'], ['Marmots whistle when anyone comes up the slope', 'The swifts never seem to land at all'], ['The rams fight on the ridge and you can hear the crack across the valley', 'The eagles are teaching their young to fly'], ['The goats come lower down when the snow comes', 'A snow cock called from the white slope above']] },
  { when: () => true, beasts: [['Birds are building under the eaves again', 'The first bees were on the blossom'], ['Crickets sing all night now', 'A swarm of bees settled on a branch over the path'], ['The birds gather on the roofs, as if to leave together', 'Spiders have strung their webs across every gap'], ['A robin comes to the door for crumbs', 'Only the crows stay through the cold']] },
];

// ─── what people notice, by kind ─────────────────────────────────────────────
type Ctx = { w: World; M: MindState; m: Mind; c: Citizen; s: Settlement; slot: Slot; r: () => number };
const pick = <T>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length)];
const others = (_w: World, s: Settlement, c: Citizen) => (s._res ?? []).filter((o) => o.id !== c.id && !o._dead);
const age = (w: World, c: Citizen) => Math.floor((w.tick - c.born) / DAYS_PER_YEAR);
const kinOf = (c: Citizen) => [c.spouse, ...c.children, ...c.parents].filter((x) => x >= 0);
const techs = (w: World, s: Settlement) => w.factions.find((f) => f.id === s.faction)?.techs ?? [];

const SEEN: Record<string, (x: Ctx) => Sight | undefined> = {
  // the sky: evenings, nights and dawns
  sky({ w, s, slot, r }) {
    const S = skyOf(w), L = landOf(w, s), behind = L.peak ? ` behind the ${L.peak.snowy ? 'mountains' : 'hills'} to the ${L.peak.dir}` : '';
    if (slot.h < 9) return w.seasonIdx === 0 && r() < 0.5 ? { k: 'sky', txt: 'The sun is rising further along the hills than it did in winter, each morning a little more', v: 0.2, w: 0.4, also: 'numbers' } : { k: 'sky', txt: `The sun came up red${behind}, and for a while everything was the colour of fire`, v: 0.3, w: 0.35 };
    if (S.eclipse) return { k: 'sky', txt: 'The full moon went dark and red as blood, and came back again before the middle of the night', v: -0.2, w: 0.9, also: 'gods' };
    if (S.comet) return { k: 'sky', txt: 'There is a star with a long pale tail in the evening sky, where no star was before', v: -0.1, w: 0.8, also: 'gods' };
    if (S.falling) return { k: 'sky', txt: 'Stars fell across the sky all night, one after another, and none of the others were missing in the morning', v: 0.2, w: 0.7 };
    if (S.meet) return { k: 'sky', txt: 'The two wandering stars stand side by side, the red one and the pale one', v: 0.1, w: 0.6, also: 'numbers' };
    if (S.redNearMoon) return { k: 'sky', txt: 'The red star that wanders was beside the moon tonight; it is never where it was a month ago', v: 0.1, w: 0.5, also: 'numbers' };
    if (S.moon === 'full') return { k: 'sky', txt: `The moon was full and rose${behind} so bright that you could see your own shadow`, v: 0.3, w: 0.4 };
    if (S.moon === 'new') return { k: 'sky', txt: 'There was no moon, and the stars were so many that the sky looked white with them', v: 0.3, w: 0.45 };
    return pick(r, [
      { k: 'sky' as const, txt: `The sun went down${behind} and the sky stayed light a long time after`, v: 0.3, w: 0.3 },
      { k: 'sky' as const, txt: w.seasonIdx === 2 ? 'The seven close stars rise at dusk again, as they do when the cold is coming' : 'The same bright star is always the first to come out, low in the west', v: 0.1, w: 0.4, also: 'numbers' as const },
      { k: 'sky' as const, txt: `The moon is ${S.moon === 'waxing' ? 'growing' : 'shrinking'} again; it is never the same two nights together`, v: 0.1, w: 0.35, also: 'numbers' as const },
    ]);
  },
  // the land: walking out
  land({ w, s, r }) {
    const L = landOf(w, s), out: Sight[] = [];
    if (L.peak) out.push({ k: 'land', txt: `From the rise past the last houses you can see the ${L.peak.snowy ? 'mountains to the ' + L.peak.dir + ', white at the top even now' : 'hills to the ' + L.peak.dir + ', blue with distance'}`, v: 0.3, w: 0.4, also: 'far' });
    if (L.river) out.push({ k: 'land', txt: w.rainAt(s.x, s.y) > 1.1 ? 'The river is high and brown and carrying whole trees' : 'I followed the river further than I ever had, and it only grows wider', v: 0.2, w: 0.4, also: 'far' });
    if (L.sea) out.push({ k: 'land', txt: `The sea to the ${L.sea} goes on until it meets the sky, and no one knows what is on the other side`, v: 0.2, w: 0.5, also: 'far' });
    if (L.forest > 0.25) out.push({ k: 'land', txt: 'The forest is so old that the trees are wider than a man can reach round', v: 0.2, w: 0.35 });
    if (L.desert > 0.2) out.push({ k: 'land', txt: 'Out past the fields the land is dry and the stones crack in the heat of the day', v: 0, w: 0.35 });
    if (L.swamp > 0.15) out.push({ k: 'land', txt: 'Lights moved over the marsh at night, and no one was carrying them', v: -0.1, w: 0.5, also: 'gods' });
    const ruin = w.ruins.find((x) => Math.hypot(x.x - s.x, x.y - s.y) < 18);
    if (ruin) out.push({ k: 'past', txt: `Past the hill there are stones laid in rows by people no one here remembers`, v: 0, w: 0.6, also: 'land' });
    const other = w.settlements.find((x) => x.id !== s.id && Math.hypot(x.x - s.x, x.y - s.y) < 26);
    if (other && L.peak) out.push({ k: 'far', txt: `From the top of the rise I saw smoke far off to the ${dirOf(other.x - s.x, other.y - s.y)}, from fires that are not ours`, v: 0, w: 0.55, also: 'land' });
    return out.length ? pick(r, out) : undefined;
  },
  // creatures: outdoors
  creatures({ w, s, r }) {
    const L = landOf(w, s), F = FAUNA.find((f) => f.when(L.home)) ?? FAUNA[FAUNA.length - 1];
    const txt = pick(r, F.beasts[w.seasonIdx]);
    return { k: 'creatures', txt, v: 0.2, w: L.game > 0.3 ? 0.45 : 0.35 };
  },
  // birth, growing up, growing old, the body
  life({ w, c, s, r }) {
    const born = others(w, s, c).filter((o) => w.tick - o.born <= 1 && w.tick >= o.born);
    if (born.length) { const b = born[0], kin = kinOf(c).includes(b.parents[0] ?? -9) || kinOf(c).includes(b.id); return { k: 'healing', txt: `${b.parents.map((p) => nameOf(w, p)).filter((n) => n !== '?')[0] ?? 'A mother here'} has a new child; ${kin ? 'I held it, and it held my finger tight' : 'you could hear it cry from the street'}`, v: 0.5, w: 0.5, also: 'meaning' }; }
    const a = age(w, c), old = others(w, s, c).filter((o) => age(w, o) >= 62);
    if (a >= 38 && (w.tick - c.born) % DAYS_PER_YEAR < 2) return { k: 'meaning', txt: a >= 55 ? 'Another year: my hands are not what they were, and the young ones run past me' : 'There is grey in my hair now; my father had it at this age', v: -0.1, w: 0.45, also: 'healing' };
    const kids = c.children.map((id) => w.cById.get(id)).filter((k): k is Citizen => !!k && age(w, k) < 16);
    if (kids.length && r() < 0.5) { const k = pick(r, kids), ka = age(w, k); return { k: 'meaning', txt: ka < 3 ? `${k.name} took a few steps on their own today and laughed at it` : ka < 9 ? `${k.name} asked me why the sky is blue, and I did not know what to say` : `${k.name} is nearly as tall as me, and has opinions of their own now`, v: 0.5, w: 0.45, also: 'stories' }; }
    if (old.length && r() < 0.5) { const o = pick(r, old); return { k: 'past', txt: `Old ${o.name} told me how things were here before I was born, and some of it I had never heard`, v: 0.2, w: 0.45, also: 'stories' }; }
    return undefined;
  },
  // how people differ
  people({ w, m, c, s, r }) {
    const O = others(w, s, c).filter((o) => o.prof !== 'child');
    if (O.length < 2) return undefined;
    // siblings first: same parents, different people
    const sib = O.find((a) => a.parents.length && O.some((b) => b.id !== a.id && b.parents[0] === a.parents[0]));
    const a = sib ?? pick(r, O), b = sib ? O.find((x) => x.id !== a.id && x.parents[0] === a.parents[0])! : pick(r, O.filter((x) => x.id !== a.id));
    const T: [keyof Citizen['traits'], string, string][] = [['kind', 'gives away whatever they have', 'keeps every scrap for themselves'], ['agg', 'is quick to anger', 'never raises their voice'], ['soc', 'is always among people', 'would rather be alone'], ['pie', 'prays at every meal', 'has not been to the shrine in years'], ['cur', 'wants to know about everything', 'wants nothing new at all'], ['amb', 'is never content', 'is content with very little']];
    const d = T.map(([k, hi, lo]) => ({ k, hi, lo, d: a.traits[k] - b.traits[k] })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d))[0];
    if (Math.abs(d.d) < 0.3) return undefined;
    const [x, y] = d.d > 0 ? [a, b] : [b, a];
    const end = pick(r, ['how can people be so unlike?', 'and they live three doors apart', 'and each thinks the other a fool', 'and I cannot say which of them is happier', 'and I wonder which of them I am more like']);
    if (m.ep.slice(-60).some((e) => e.wonder === 'people' && e.txt.startsWith(`${x.name} ${d.hi}`))) return undefined;
    return { k: 'people', txt: `${x.name} ${d.hi} and ${y.name} ${d.lo}${sib ? ', though they had the same mother' : `, ${end}`}`, v: 0, w: sib ? 0.55 : 0.35, also: 'meaning' };
  },
  // what is built and made
  making({ w, c, s, r }) {
    const T = techs(w, s), recent = s.buildings.filter((b) => w.tick - b.built < 20 && b.type !== 'house');
    if (recent.length) { const b = recent[0]; return { k: 'making', txt: b.type === 'temple' ? 'The new temple is finished; the roof beams are longer than any tree I have seen standing' : b.type === 'walls' ? 'The walls are up; the top stones are heavier than ten men, and still they are up there' : `The new ${b.type} is finished, and it is the finest thing in the town`, v: 0.4, w: 0.55, also: b.type === 'temple' ? 'gods' : 'numbers' }; }
    const maker = others(w, s, c).find((o) => o.prof === 'craftsman');
    if (maker && r() < 0.6) return { k: 'making', txt: T.includes('pottery') && r() < 0.5 ? `I watched ${maker.name} raise a pot out of a lump of wet clay, round and thin, as if it grew` : `I watched ${maker.name} carve a handle; the wood seemed to know what it wanted to be`, v: 0.3, w: 0.4 };
    const temple = s.buildings.find((b) => b.type === 'temple' || b.type === 'walls' || b.type === 'aqueduct');
    if (!temple || r() < 0.4) return { k: 'making', txt: pick(r, ['I mended the handle of my hoe and made it better than it was when it was new', 'Whoever built my house knew which way the wind comes; I never saw it until today', 'I tried to make a cup and it came out crooked; it is harder than it looks']), v: 0.2, w: 0.35 };
    if (temple) return { k: 'making', txt: `The light falls on the ${temple.type} at evening as if it were made for it`, v: 0.3, w: 0.35, also: temple.type === 'temple' ? 'gods' : undefined };
    return undefined;
  },
  // songs: feasts, funerals, children, birds
  music({ w, M, c, r }) {
    const g = (M.gatherings ?? []).find((x) => x.t === w.tick && x.who.includes(c.id) && (x.k === 'wedding' || x.k === 'funeral' || x.k === 'meal'));
    if (g?.k === 'wedding') return { k: 'music', txt: 'At the wedding someone beat a drum and everyone sang, even the ones who never sing', v: 0.6, w: 0.55 };
    if (g?.k === 'funeral') return { k: 'music', txt: 'At the burial the women sang the old low song, and no one could stand still for it', v: -0.3, w: 0.55, also: 'meaning' };
    return r() < 0.5 ? { k: 'music', txt: 'The children made up a song about the miller\'s goat and now the whole town is singing it', v: 0.5, w: 0.35, also: 'stories' } : { k: 'music', txt: 'A bird sang the same five notes over and over at dusk, and I found myself singing them back', v: 0.4, w: 0.35, also: 'creatures' };
  },
  // who has much and who has little
  justice({ w, c, s }) {
    const O = others(w, s, c).filter((o) => o.prof !== 'child');
    if (O.length < 4) return undefined;
    const rich = O.reduce((a, b) => (b.wealth > a.wealth ? b : a)), poor = O.filter((o) => o.hunger > 0.3 || o.wealth < 3);
    const jailed = O.find((o) => o.jailUntil > w.tick);
    if (jailed) return { k: 'justice', txt: `${jailed.name} is locked up; some say they deserve it and some say the chief only wanted them out of the way`, v: -0.3, w: 0.5 };
    if (poor.length && rich.wealth > 60) return { k: 'justice', txt: `${rich.name} has more coins than they could spend in a lifetime, and ${poor[0].name}'s children go to bed hungry, in the same street`, v: -0.3, w: 0.5 };
    if ((s.taxRate ?? 0) > 0.18) return { k: 'justice', txt: 'The chief takes more each season, and no one asked us', v: -0.4, w: 0.45 };
    const least = O.reduce((a, b) => (b.wealth < a.wealth ? b : a));
    if (rich.wealth > least.wealth * 4 + 10) return { k: 'justice', txt: `${rich.name} has many times what ${least.name} has, and works no harder that I can see`, v: -0.2, w: 0.4 };
    return undefined;
  },
  // the gods: shrine, signs
  gods({ w, c, s, r }) {
    const t = s.buildings.some((b) => b.type === 'temple');
    if (c.traits.pie < 0.3 && r() < 0.5) return { k: 'gods', txt: 'I prayed for a thing and it did not come, and I prayed for nothing and good things came', v: -0.1, w: 0.4, also: 'meaning' };
    return { k: 'gods', txt: t ? 'At the temple the smoke went straight up today, and the old ones said that is a good sign' : 'Someone left flowers at the old stone by the path, and no one will say who', v: 0.2, w: 0.35 };
  },
  // their own heart and body
  self({ w, m, c, r }) {
    if (m.emo.sorrow > 0.45) return { k: 'meaning', txt: 'I could not sleep; I lay and listened to the others breathing and felt very far away from them', v: -0.4, w: 0.45 };
    if (m.emo.joy > 0.55) return { k: 'meaning', txt: 'I laughed today until my belly hurt, and I do not even remember what at', v: 0.6, w: 0.35 };
    if (age(w, c) > 45 && w.seasonIdx === 3) return { k: 'healing', txt: 'My knees ache when the cold comes in, before anyone else feels it', v: -0.2, w: 0.35 };
    return r() < 0.5 ? { k: 'meaning', txt: 'I dreamed I was flying over the town and could see every roof, and woke wanting to go back', v: 0.2, w: 0.45, also: 'gods' } : undefined;
  },
  // tending the sick: seen by a neighbour
  healing({ w, c, s, r }) {
    const sick = others(w, s, c).filter((o) => o.disease || o.health < 0.35);
    if (!sick.length) return pick(r, [{ k: 'healing' as const, txt: 'The old women know a leaf for every ache; I have begun to learn which is which', v: 0.1, w: 0.35 }, { k: 'healing' as const, txt: 'I cut my hand at work and watched it close over, day by day, with no one telling it how', v: 0, w: 0.4, also: 'meaning' as const }]);
    const o = pick(r, sick), carer = others(w, s, c).find((x) => kinOf(o).includes(x.id) && !x.disease);
    return { k: 'healing', txt: pick(r, [`${carer ? carer.name : 'Someone'} sat up all night with ${o.name}, cooling the fever with wet cloths, and by morning it had broken`, `${o.name} is sick, and everyone has a different cure: bark, smoke, prayer, leaving them be`, `I saw ${o.name}'s hands shake as they lifted the cup; the body knows things before we do`]), v: -0.1, w: 0.45 };
  },
  // the town's own past, told by its old people: what the chronicle holds of this town, a year and more ago
  stories({ w, c, s, r }) {
    const old = others(w, s, c).filter((o) => age(w, o) >= 50);
    const past = w.chronicle.filter((e) => e.set === s.id && w.tick - e.t > DAYS_PER_YEAR && e.imp >= 3 && !/%|Age\b|:|\d/.test(e.txt));
    if (!old.length) return undefined;
    if (!past.length) return { k: 'stories', txt: `Old ${pick(r, old).name} told how the first families came to this place, and why they stopped here and not further on`, v: 0.2, w: 0.45, also: 'past' };
    const o = pick(r, old), e = pick(r, past), yrs = Math.max(1, Math.round((w.tick - e.t) / DAYS_PER_YEAR));
    return { k: 'stories', txt: `Old ${o.name} told the story of ${yrs} years ago, when ${e.txt.replace(/^[^\p{L}]+/u, '').replace(/\.$/, '').replace(/^[A-Z]/, (x) => x.toLowerCase())}, and told it differently from last time`, v: 0, w: 0.5, also: 'past' };
  },
  // the town itself, changing
  town({ w, M, c, s }) {
    const T = (M.towns ??= {}), was = T[s.id];
    const now = (s._res ?? []).length;
    if (!was || w.tick - was.t >= DAYS_PER_YEAR) { T[s.id] = { t: w.tick, n: now }; if (!was) return undefined; }
    if (!was) return undefined;
    if (now > was.n * 1.2) return { k: 'far', txt: 'There are faces at the well I do not know; the town is bigger than it was a year ago', v: 0.1, w: 0.4 };
    if (now < was.n * 0.8) return { k: 'past', txt: 'Houses stand empty now where there were families a year ago', v: -0.4, w: 0.5, also: 'meaning' };
    void c; return undefined;
  },
  // rare things
  strange({ w, s, r }) {
    const L = landOf(w, s);
    if (w.seasonIdx === 1 && r() < 0.4) return { k: 'sky', txt: 'A storm came over so black it was night at midday, and the lightning struck the tallest tree', v: -0.3, w: 0.55, also: 'gods' };
    if (L.snow && w.seasonIdx === 3 && r() < 0.4) return { k: 'sky', txt: 'Green light hung in the northern sky and moved like cloth in the wind', v: 0, w: 0.75, also: 'gods' };
    if (r() < 0.3) return { k: 'creatures', txt: 'A calf was born with a white mark on its brow like a star, and people came from every house to look', v: 0.1, w: 0.5, also: 'gods' };
    return undefined;
  },
};

/** Which kinds of noticing each part of the day allows. Work outdoors and walks see the land and creatures; evenings see the sky. */
function kindsFor(slot: Slot, c: Citizen): string[] {
  const outdoors = ['farmer', 'hunter', 'fisher', 'woodcutter', 'miner'].includes(c.prof);
  switch (slot.k) {
    case 'wake': return ['sky', 'self', 'life', 'gods'];
    case 'work': return outdoors ? ['creatures', 'land', 'strange', 'making', 'music'] : ['people', 'making', 'justice', 'town', 'healing', 'music'];
    case 'wander': case 'gaze': return slot.h >= 18.5 ? ['sky', 'strange', 'creatures'] : ['land', 'creatures', 'strange'];
    case 'visit': case 'family': return ['life', 'people', 'music', 'justice', 'stories', 'healing', 'making', 'gods'];
    case 'pray': return ['gods', 'self'];
    case 'reflect': case 'rest': return ['self', 'life', 'stories'];
    case 'practice': return ['making', 'people'];
    case 'pursue': return [];
    case 'teach': return ['life', 'people', 'stories'];
    case 'eat': return slot.h >= 18 ? ['sky', 'people', 'music', 'town', 'stories', 'gods'] : ['people', 'justice', 'town', 'healing'];
    default: return [];
  }
}
/** What each kind of noticing most often brings to mind. */
const KIND_BENT: Record<string, Interest> = { healing: 'healing', stories: 'stories', sky: 'sky', land: 'land', creatures: 'creatures', life: 'healing', people: 'people', making: 'making', music: 'music', justice: 'justice', gods: 'gods', self: 'meaning', town: 'people', strange: 'sky' };

/** How far a person's nature leans toward each bent, before anything has happened to them. */
export function leanOf(c: Citizen, k: Interest): number {
  const t = c.traits, s = c.skills;
  switch (k) {
    case 'sky': return 0.3 + t.cur * 0.5 + t.int * 0.3;
    case 'creatures': return 0.35 + t.cur * 0.4 + (['hunter', 'fisher'].includes(c.prof) ? 0.2 : 0);
    case 'land': return 0.3 + t.cur * 0.5 + t.str * 0.2;
    case 'healing': return 0.3 + t.kind * 0.5 + t.int * 0.3;
    case 'people': return 0.3 + t.soc * 0.4 + t.cha * 0.3;
    case 'making': return 0.3 + (s?.craft ?? 0) / 100 * 0.6 + t.amb * 0.2 + (c.prof === 'craftsman' ? 0.3 : 0);
    case 'music': return 0.3 + t.cha * 0.5 + t.soc * 0.2;
    case 'stories': return 0.3 + t.cha * 0.4 + (s?.lore ?? 0) / 100 * 0.3;
    case 'past': return 0.25 + t.int * 0.3 + Math.min(0.4, Math.max(0, (c as Citizen & { ageY?: number }).ageY ?? 0) / 150);
    case 'meaning': return 0.25 + t.int * 0.5 + (1 - t.soc) * 0.2;
    case 'numbers': return 0.2 + t.int * 0.5 + (s?.trade ?? 0) / 100 * 0.4 + (c.prof === 'merchant' || c.prof === 'scholar' ? 0.3 : 0);
    case 'gods': return 0.2 + t.pie * 0.8 + (c.prof === 'priest' ? 0.3 : 0);
    case 'justice': return 0.25 + t.kind * 0.3 + t.agg * 0.3;
    case 'far': return 0.2 + t.cur * 0.6 + t.str * 0.1;
  }
}

/** About where the leaning toward each bent sits for an ordinary person, so that what counts is how a person differs from others. */
const MEAN_LEAN: Record<Interest, number> = { sky: 0.7, creatures: 0.67, land: 0.65, healing: 0.7, people: 0.65, making: 0.5, music: 0.65, stories: 0.52, past: 0.45, meaning: 0.6, numbers: 0.45, gods: 0.62, justice: 0.55, far: 0.55 };
/** How far a person leans toward a bent compared with others: 0.5 for an ordinary leaning, toward 1 for a strong one. */
export const leaning = (c: Citizen, k: Interest) => clamp(0.5 + (leanOf(c, k) - MEAN_LEAN[k]) * 2, 0.05, 1);

export const bentOf = (m: Mind, k: Interest): Bent | undefined => m.bents?.find((b) => b.k === k);
/** The bents that are part of who they are now, strongest first. */
export const heldBents = (m: Mind): Bent[] => (m.bents ?? []).filter((b) => b.since !== undefined && b.lost === undefined).sort((a, b) => b.v - a.v);

/** Take in something noticed: a memory, a pull toward its kind, and sometimes a question of their own. */
function take(w: World, M: MindState, m: Mind, c: Citizen, x: Sight): Episode {
  const e = remember(w, M, m, { k: 'event', txt: x.txt, v: x.v, w: x.w, who: [], wonder: x.k } as Parameters<typeof remember>[3]);
  feed(w, M, m, c, x.k, x.w, e, x.txt);
  if (x.also) feed(w, M, m, c, x.also, x.w * 0.5, e, x.txt);
  puzzleOver(w, M, m, c, e);
  return e;
}
/** Something of a kind draws them a little more; more if it was striking, their nature leans that way, or the bent is already theirs. */
export function feed(w: World, M: MindState, m: Mind, c: Citizen, k: Interest, wt: number, e: Episode | undefined, txt: string) {
  const B = (m.bents ??= []);
  let b = B.find((x) => x.k === k);
  if (!b) { b = { k, v: 0, from: [], last: w.tick }; B.push(b); }
  // the same kind of thing again and again stirs less each time; and a bent near its height grows slowly
  const lately = m.ep.filter((x) => x.wonder === k && w.tick - x.t < 12).length;
  b.v = clamp(b.v + (wt * GROW * 1.3 * leaning(c, k) * (1 - b.v * 0.75)) / (1 + Math.max(0, lately - 1) * 0.6), 0, 1);
  b.last = w.tick;
  if (e) { b.from.push(e.id); if (b.from.length > 8) b.from.shift(); }
  if (b.since === undefined && b.v >= HOLD) {
    b.since = w.tick; b.focus = txt; delete b.lost;
    think(w, M, m, 'reflection', `I keep coming back to ${BENT[k].name}. It began with this: ${lowFirst(txt)}.`);
    M.feed.push({ id: M.next++, t: w.tick, who: m.id, k: 'interest', txt: `${nameOf(w, m.id)} has come to care about ${BENT[k].name}`, by: 'rules' });
  }
}
const lowFirst = (s: string) => (/^(I|[A-Z][a-z]+ [A-Z])/.test(s) || /^[A-Z][a-z]+\b(?! (is|are|was|were|the)\b)/.test(s) && /^[A-Z][a-z]+ (has|took|asked|told|is|gives|watched)/.test(s) ? s : s[0].toLowerCase() + s.slice(1));

/** Each day: what each awake person noticed beyond their needs, and how their bents grew or faded. */
export function awakenDay(w: World, M: MindState) {
  if (!M.life) return;
  // one who has come to think for themselves keeps what they were taught as a child
  if (M.young) for (const m of M.minds) {
    const y = M.young[String(m.id)], c = w.cById.get(m.id);
    if (!y || !c) continue;
    delete M.young[String(m.id)];
    for (const [k0, v, by] of y.b) {
      if (!(k0 in BENT)) continue;
      const k = k0 as Interest, txt = `${nameOf(w, by)} used to show me ${BENT[k].name} when I was small`;
      const e = remember(w, M, m, { k: 'event', txt, v: 0.3, w: 0.5, who: [by] });
      // a start, as far as their own nature takes to it; what they make of it is up to them
      const B = (m.bents ??= []), b = B.find((x) => x.k === k) ?? (B.push({ k, v: 0, from: [], last: w.tick }), B[B.length - 1]);
      b.v = Math.max(b.v, 0.15 + 0.35 * v * leaning(c, k));
      feed(w, M, m, c, k, 0.3, e, txt);
    }
    for (const [i, by] of y.v) { const o = M.own?.find((x) => x.id === i); if (o && !m.views?.some((z) => z.i === i)) { sway(w, M, m, i, 0.35, `${nameOf(w, by)} taught me so when I was small`, 'told', by); o.pass.push({ t: w.tick, from: by, to: m.id, how: 'taught' }); } }
  }
  for (const m of M.minds) {
    const c = w.cById.get(m.id), s = c && w.sById.get(c.home);
    if (!m.awake || !c || !s || !present(w, c, s)) continue;
    const slots = m.life?.day.t === w.tick ? m.life.day.slots : [];
    // bents fade when nothing feeds them; slowly, for one long held
    for (const b of m.bents ?? []) {
      if (w.tick - b.last > 6) b.v = Math.max(0, b.v - (b.since !== undefined ? FADE_HELD : FADE));
      if (b.since !== undefined && b.lost === undefined && b.v < DROP) { b.lost = w.tick; think(w, M, m, 'reflection', `I used to care about ${BENT[b.k].name}; I hardly think of it now.`); }
      if (b.lost !== undefined && b.v >= HOLD) { delete b.lost; b.since = w.tick; }
    }
    // a day's chances to notice something: one in most days, two for the curious and those whose bents keep them looking
    const held = heldBents(m), tries = 1 + (c.traits.cur > 0.6 || held.length > 1 ? 1 : 0);
    for (let i = 0; i < tries; i++) {
      if (!dice(M, (r) => r.chance(BASE_NOTICE + c.traits.cur * 0.25 + held.length * 0.05))) continue;
      // what they notice is led by their nature and bents, and tires of what it saw just now; then it must be
      // something some part of their day could show them
      const day = slots.length ? slots.filter((x) => x.k !== 'sleep') : [{ h: 19, k: 'eat', txt: '' } as Slot];
      const pursued = day.find((x) => x.k === 'pursue' && x.bent);
      const can = (kind: string) => day.filter((x) => (x.k === 'pursue' && x.bent ? KIND_BENT[kind] === x.bent : kindsFor(x, c).includes(kind)));
      const kind = dice(M, (r) => r.weighted(Object.keys(SEEN), (x) => {
        if (!can(x).length) return 0;
        const k = KIND_BENT[x], l = leaning(c, k), seen = m.ep.slice(-25).filter((e) => e.wonder === k && w.tick - e.t < 6).length;
        return (l * l * l * (1 + 1.5 * (bentOf(m, k)?.v ?? 0)) * (pursued?.bent === k ? 3 : 1)) / (1 + seen * 1.5);
      }));
      if (!kind) continue;
      const slot = dice(M, (r) => r.pick(can(kind)));
      const x = dice(M, (r) => SEEN[kind]?.({ w, M, m, c, s, slot, r: () => r.next() }));
      if (!x) continue;
      if (m.ep.some((e) => e.txt === x.txt && w.tick - e.t < 150)) continue; // the same thing again so soon is not news
      take(w, M, m, c, x);
    }
  }
}

/** Their bents, in their own words, for the model and the life card. */
export function bentsText(w: World, m: Mind): string {
  const H = heldBents(m).slice(0, 3);
  if (!H.length) return '';
  return `What draws you: ${H.map((b) => `${BENT[b.k].name} (since ${yearsAgo(w.tick - b.since!)}${b.focus ? `, when ${lowFirst(b.focus).replace(/\.$/, '')}` : ''})`).join('; ')}.`;
}
const yearsAgo = (d: number) => (d < 10 ? 'lately' : d < 60 ? 'this season' : d < DAYS_PER_YEAR ? 'this year' : d < DAYS_PER_YEAR * 2 ? 'last year' : `${Math.floor(d / DAYS_PER_YEAR)} years ago`);

/** The bent a piece of talk is about, by its words, if any. */
export function bentIn(txt: string, least = 1): Interest | undefined {
  let best: Interest | undefined, bn = least - 1;
  for (const k of INTERESTS) { const n = txt.match(new RegExp(BENT[k].words.source, 'gi'))?.length ?? 0; if (n > bn) { bn = n; best = k; } }
  return best;
}

/** After a talk: each learns what draws the other, if the talk showed it, and a little of it rubs off on a willing listener. */
export function talkBents(w: World, M: MindState, a: number, b: number, said: string) {
  const k = bentIn(said, 3); // a talk mostly about it, not one that only mentions the sun
  if (!k) return;
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const m = mindOf(w, x), c = w.cById.get(x), om = mindOf(w, y);
    if (!m || !c || !om) continue;
    if (om && bentOf(om, k)?.since !== undefined) { const S = m.soc[String(y)]; if (S) { const I = (S.ints ??= []); if (!I.includes(k)) I.push(k); } }
    // a little rubs off, on someone whose nature is open to it
    if (leaning(c, k) > 0.55) feed(w, M, m, c, k, 0.12, undefined, said.slice(0, 120));
  }
}

/** Someone who knows another shares a bent of theirs: kin know it, and so does anyone who has heard them talk of it. */
export function sharesBent(w: World, m: Mind, o: number, k: Interest): boolean {
  const om = mindOf(w, o);
  if (!om || bentOf(om, k)?.since === undefined) return false;
  const c = w.cById.get(m.id);
  return !!c && (kinOf(c).includes(o) || !!m.soc[String(o)]?.ints?.includes(k));
}
