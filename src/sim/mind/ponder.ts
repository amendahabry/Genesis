// ─── The Awakening: questions that come out of what people notice ────────────
// With a language model, people put their own questions and ideas into words from what
// they have noticed (the thought prompt is given their sightings and their bents). This is
// the part that works without one: a striking sighting sometimes leaves a curious person
// with a question tied to that very thing, and a person who has carried a question a while
// may come to an answer of their own. Which answer depends on who they are: the pious see
// a sign, the counting kind a thing that comes round, the healer's kind the body's own
// doing, the doubter nothing that can be known. So people who saw the same sky end up
// holding different things about it, and none of them need be right.
//
// Every idea is sorted by what kind of idea it is: a matter of fact (that watching could
// settle), of faith, of how to live (philosophy), a liking, or a guess no one could check.

import type { World } from '../world';
import type { Citizen } from '../types';
import { dice, think } from './mind';
import { sway } from './life';
import { offer, ownOf } from './own';
import { bentOf, leaning, type Interest } from './awaken';
import type { Episode, Mind, MindState } from './types';

type Way = 'gods' | 'count' | 'nature' | 'doubt' | 'heart';
interface Puzzle { when: RegExp; ask: string; subj: string; answers: Partial<Record<Way, string>> }

/** Questions a sighting can raise, each with the answers different natures come to. The sighting must match `when`. */
const PUZZLES: Partial<Record<Interest, Puzzle[]>> = {
  sky: [
    { when: /wander|red star|side by side/i, ask: 'Why does the red star wander when all the others keep their places?', subj: 'the wandering star', answers: { gods: 'The wandering star is a god walking among the others, watching us.', count: 'The red star goes round on a path of its own, and comes back to the same place if one counts long enough.', doubt: 'No one can know why the star wanders; we only see that it does.' } },
    { when: /moon/i, ask: 'Is it the same moon every month, or a new one each time?', subj: 'the moon', answers: { count: 'It is the same moon, turning; it grows and shrinks in thirty days, always.', gods: 'The moon dies and is made again each month, as the gods remake all things.', heart: 'The moon is the same, as we are the same, though we wax and wane.' } },
    { when: /dark and red|blood/i, ask: 'What swallows the moon when it goes red and dark?', subj: 'the dark moon', answers: { gods: 'The red moon is the gods\' anger, and something bad will follow it.', count: 'The dark moon is a thing that comes round, like the seasons, and means nothing for us.', doubt: 'Something passed over the moon; what, no one here can say.' } },
    { when: /fell across|falling/i, ask: 'Where do the falling stars go, if none of the others are missing in the morning?', subj: 'falling stars', answers: { gods: 'The falling stars are souls going down to be born.', nature: 'The falling stars are not stars at all, only sparks from something burning high up.', doubt: 'Where they go is past knowing.' } },
    { when: /tail/i, ask: 'Where did the star with the tail come from, and where will it go?', subj: 'the tailed star', answers: { gods: 'The tailed star is an omen; the old ones said such stars come before great changes.', count: 'The tailed star has come before, long ago, and will come again.', doubt: 'It came from nowhere we know, and it will go the same way.' } },
    { when: /stars were so many|first to come out|seven close stars/i, ask: 'How far away are the stars: further than the mountains?', subj: 'the stars', answers: { count: 'The stars are further than anything; they do not move when we walk, so they must be very far.', gods: 'The stars are the fires of the dead, where the ancestors sit.', heart: 'The stars are near enough to watch over us; that is all that matters.' } },
    { when: /sun (came up|went down|is rising)/i, ask: 'Why does the sun rise in a different place as the year turns?', subj: 'the sun', answers: { count: 'The sun walks north and back each year, a little each day, and its path can be counted.', gods: 'The sun goes where it is called, and the year follows it.' } },
  ],
  creatures: [
    { when: /geese|cranes|birds gather|ducks/i, ask: 'Do the birds know where they are going when they leave, or do they only follow each other?', subj: 'the birds leaving', answers: { nature: 'The birds know the way the way we know our own house, from being born to it.', gods: 'Something calls the birds away; they hear what we cannot.', doubt: 'They only follow the first one, and the first one is guessing too.' } },
    { when: /crow|knows my face/i, ask: 'Does the crow remember me the way I remember it?', subj: 'the crow', answers: { heart: 'The crow remembers; beasts have minds like ours, only smaller.', nature: 'The crow remembers only where the food is, not who I am.' } },
    { when: /turned the colour|turning white|hares/i, ask: 'How do the hares know to change colour before the snow comes?', subj: 'the hares', answers: { nature: 'The hares feel the cold coming in their bodies before we see it.', gods: 'The gods dress the hares for winter, as they dress the trees.' } },
    { when: /wolf|wolves|tracks/i, ask: 'Why do the wolves come close to the houses in winter and not in summer?', subj: 'the wolves', answers: { nature: 'The wolves come close when they are hungry, the same as we would.', gods: 'The wolves come to warn us of something.' } },
  ],
  land: [
    { when: /sea|other side/i, ask: 'What is on the other side of the sea?', subj: 'the far shore', answers: { heart: 'There are people over the sea, asking what is on our side.', gods: 'The sea goes to the edge of the world, and past that is where the dead go.', doubt: 'No one who could tell us has ever come back.' } },
    { when: /river/i, ask: 'Where does the river begin, and does it ever end?', subj: 'the river', answers: { nature: 'The river begins in the snow on the mountains and ends in the sea.', gods: 'The river has no beginning; it was always running.' } },
    { when: /stones laid|no one here remembers/i, ask: 'Who laid the old stones, and what became of them?', subj: 'the old stones', answers: { heart: 'People like us laid the stones, and they will be forgotten as we will.', gods: 'The old stones were laid by giants before people came.', count: 'The stones were laid many lifetimes ago; the moss on them says how many.' } },
    { when: /smoke|fires that are not ours/i, ask: 'Who lives where the far smoke rises, and are they like us?', subj: 'the far smoke', answers: { heart: 'They are people like us, who cook and quarrel and bury their dead.', doubt: 'They may be friends or enemies; there is no telling from smoke.' } },
  ],
  healing: [
    { when: /fever|sick|cure/i, ask: 'Why does the same fever pass over one person and kill another?', subj: 'fever', answers: { nature: 'The strong body throws off the fever, the weak one cannot.', gods: 'The fever takes whom the gods let it take.', doubt: 'There is no reason in it; that is what makes it so cruel.' } },
    { when: /close over|knows things before/i, ask: 'How does the body know to mend itself, with no one telling it?', subj: 'the body mending', answers: { nature: 'The body has its own knowing, older than our thinking.', gods: 'A spirit lives in the blood and does the mending.' } },
    { when: /new child|held my finger/i, ask: 'Where does a child come from before it is born?', subj: 'birth', answers: { gods: 'A child is a soul come back from the ancestors.', nature: 'A child grows from its father and mother as a plant grows from seed.', heart: 'A child comes from nowhere; that is why it is a wonder.' } },
  ],
  people: [
    { when: /same mother|unlike|so different/i, ask: 'Why are people so unlike, even children of the same mother?', subj: 'why people differ', answers: { nature: 'People are born as they are; you can see it in babies.', heart: 'People are made by what happens to them; give them the same days and they would be alike.', gods: 'Each person is given a nature by the gods, as each tree is given its own shape.' } },
  ],
  meaning: [
    { when: /dreamed/i, ask: 'Where do we go when we dream?', subj: 'dreams', answers: { gods: 'In dreams the soul goes out of the body and walks where the dead walk.', nature: 'Dreams are only the day going round in a tired head.', heart: 'Dreams show what we want and will not say.' } },
    { when: /grey|hands are not what they were|another year/i, ask: 'Why must we grow old, when the stones do not?', subj: 'growing old', answers: { nature: 'Everything that grows must also wither; that is the price of growing.', gods: 'We grow old so that we are ready to go when we are called.', heart: 'Growing old is how we make room for our children.' } },
    { when: /could not sleep|far away from them/i, ask: 'Why can a person feel alone in a house full of people?', subj: 'being alone', answers: { heart: 'No one can see into another\'s heart, so everyone is a little alone.', gods: 'The gods made us each alone so that we would seek them.' } },
    { when: /laughed|why the sky is blue|steps on their own/i, ask: 'What is happiness, that it comes without being asked and leaves the same way?', subj: 'happiness', answers: { heart: 'Happiness is being with the people you love, and nothing more.', doubt: 'Happiness cannot be held, only noticed while it lasts.', gods: 'Happiness is a gift, and gifts are not ours to keep.' } },
  ],
  music: [{ when: /sang|song|singing/i, ask: 'Why does a song move people who would not be moved by words?', subj: 'songs', answers: { heart: 'A song says what the heart has no words for.', gods: 'Songs were first sung by the gods, and something of them stays in every one.', nature: 'The beat of a song is the beat of the heart, and the body follows it.' } }],
  making: [{ when: /pot|cup|carve|handle|built|walls|temple/i, ask: 'Who first thought of making a thing like that, and how did they know it would work?', subj: 'making things', answers: { heart: 'Someone tried and failed many times, and no one remembers the failures.', gods: 'The first makers were taught by the gods in dreams.', count: 'Every made thing is a small change on an older one, back to the beginning.' } }],
  stories: [{ when: /told the story|first families/i, ask: 'Was it really as the old ones tell it, or does a story change each time it is told?', subj: 'the old stories', answers: { doubt: 'Every telling changes it; what really happened is lost.', heart: 'A story keeps what matters, even if the rest changes.', gods: 'The old stories are true because the gods keep them true.' } }],
  justice: [{ when: /coins|has many times|hungry|chief/i, ask: 'Why should one person have so much more than another who works as hard?', subj: 'what is fair', answers: { heart: 'It is not right, and it does not have to be so.', gods: 'The gods give to some and not to others, for reasons of their own.', nature: 'The strong take more; it has always been so among people and beasts.' } }],
  gods: [{ when: /prayed|flowers|smoke went straight/i, ask: 'Do the gods hear what we only say in our heads?', subj: 'the gods hearing', answers: { gods: 'The gods hear every thought, said or not.', doubt: 'If the gods hear us, they seldom answer.', heart: 'Praying helps the one who prays, whether or not anyone listens.' } }],
  far: [{ when: /faces|strangers|beyond/i, ask: 'Are there people beyond the hills who wonder about us, the way we wonder about them?', subj: 'people far away', answers: { heart: 'Wherever there are people, they wonder the same things.', doubt: 'We cannot know what strangers think.' } }],
};

/** Which way someone's nature turns an answer. */
function wayOf(m: Mind, c: Citizen): Record<Way, number> {
  const t = c.traits, b = (k: Interest) => bentOf(m, k)?.v ?? 0;
  return {
    gods: t.pie * 1.2 + b('gods') * 1.5 + (m.emo.fear ?? 0) * 0.5,
    count: t.int * 0.8 + b('numbers') * 1.5 + b('sky') * 0.3,
    nature: t.int * 0.5 + t.cur * 0.4 + b('healing') * 0.8 + b('creatures') * 0.5,
    doubt: (1 - t.pie) * 0.6 + t.int * 0.3 + (m.psy?.p.trustful !== undefined ? (1 - m.psy.p.trustful) * 0.4 : 0.2),
    heart: t.kind * 0.6 + t.soc * 0.3 + b('people') * 0.8 + b('meaning') * 0.6,
  };
}

/** A striking sighting may leave a curious person with a question about that very thing. */
export function puzzleOver(w: World, M: MindState, m: Mind, c: Citizen, e: Episode) {
  const k = e.wonder;
  if (!k) return;
  const P = (PUZZLES[k] ?? []).filter((p) => p.when.test(e.txt));
  if (!P.length) return;
  const p = dice(M, (r) => r.pick(P));
  if ((m.asks ?? []).some((id) => ownOf(M, id)?.txt === p.ask)) return answerIt(w, M, m, c, p, e);
  const chance = 0.04 + c.traits.cur * 0.08 + c.traits.int * 0.06 + (bentOf(m, k)?.v ?? 0) * 0.1;
  if (!dice(M, (r) => r.chance(chance))) return;
  offer(w, M, m, 'ask', { txt: p.ask, subj: p.subj }, [{ ref: `e${e.id}`, txt: e.txt }], undefined, 'rules');
}

/** Seeing the thing again, someone who carries the question may settle on an answer their nature leans to. Not all do, ever. */
function answerIt(w: World, M: MindState, m: Mind, c: Citizen, p: Puzzle, e: Episode) {
  const W = wayOf(m, c), opts = (Object.keys(p.answers) as Way[]).map((x) => [x, W[x] + leaning(c, e.wonder!) * 0.2] as const);
  if (!dice(M, (r) => r.chance(0.18 + c.traits.int * 0.1))) return;
  // one answer to a question is enough; changing it is for talk and time to do
  if ((m.views ?? []).some((v) => ownOf(M, v.i)?.subj === p.subj)) return;
  const way = dice(M, (r) => r.weighted(opts, (x) => Math.max(0.05, x[1]) ** 2))![0];
  offer(w, M, m, 'view', { txt: p.answers[way]!, subj: p.subj }, [{ ref: `e${e.id}`, txt: e.txt }], undefined, 'rules');
}

/** Now and then a person finds they hold two answers to one question that do not sit together: talk
 *  persuaded them of one after they had come to the other. A thoughtful person notices; then they
 *  keep the one their nature leans to, or, if doubt is their way, let go of both. */
const ANSWERED = new Set(Object.values(PUZZLES).flatMap((L) => (L ?? []).map((p) => p.subj)));
const WAY_OF = new Map(Object.values(PUZZLES).flatMap((L) => (L ?? []).flatMap((p) => (Object.entries(p.answers) as [Way, string][]).map(([k, t]) => [t, k] as const))));
export function weighUp(w: World, M: MindState) {
  for (const m of M.minds) {
    const c = w.cById.get(m.id);
    if (!c || !m.awake || (w.tick + m.id) % 10 !== 0 || !m.views || m.views.length < 2) continue;
    const by = new Map<string, { v: NonNullable<Mind['views']>[number]; txt: string }[]>();
    for (const v of m.views) { const o = ownOf(M, v.i); if (o?.k === 'view' && v.c >= 0.38 && ANSWERED.has(o.subj)) { const L = by.get(o.subj) ?? []; L.push({ v, txt: o.txt }); by.set(o.subj, L); } }
    for (const [subj, L] of by) {
      if (L.length < 2 || !L.some((x) => x.v.c >= 0.5) || !dice(M, (r) => r.chance(0.25 + c.traits.int * 0.5))) continue;
      const W = wayOf(m, c), fit = (t: string) => W[WAY_OF.get(t) ?? 'heart'];
      const [a, b] = L.sort((x, y) => y.v.c + fit(y.txt) * 0.3 - (x.v.c + fit(x.txt) * 0.3)).slice(0, 2);
      const pair = `About ${subj}, I find I half believe both that ${low(a.txt)} and that ${low(b.txt)}`;
      if (W.doubt > 0.75 && W.doubt >= Math.max(W.gods, W.heart) && dice(M, (r) => r.chance(0.5))) {
        // doubt as a way: neither, then
        sway(w, M, m, a.v.i, -0.3, 'I could not settle between them, and now I am not sure of either'); sway(w, M, m, b.v.i, -0.4, 'I could not settle between them, and now I am not sure of either');
        think(w, M, m, 'reflection', `${pair}. They pull different ways. Maybe no one can know.`);
      } else if (W.heart > Math.max(W.gods, W.count) && (c.traits.cur + (m.psy?.p.empathy ?? 0.5)) / 2 > 0.55 && dice(M, (r) => r.chance(0.5))) {
        // the open-hearted may find room for both
        sway(w, M, m, b.v.i, 0.15, 'there is room for both');
        think(w, M, m, 'reflection', `${pair}. Perhaps both are so, each in its way.`);
      } else {
        sway(w, M, m, b.v.i, -0.45, `it does not sit with what I hold, that ${low(a.txt)}`);
        think(w, M, m, 'reflection', `${pair}. They pull different ways, and I think it is the first.`);
      }
    }
  }
}
const low = (t: string) => t.replace(/^[A-Z]/, (x) => x.toLowerCase()).replace(/[.;,]+$/, '');

export type IdeaSort = 'fact' | 'faith' | 'philosophy' | 'taste' | 'guess';
export const SORT_TEXT: Record<IdeaSort, string> = { fact: 'a matter of fact', faith: 'a matter of faith', philosophy: 'a view of life', taste: 'a liking', guess: 'a guess past checking' };
/** What kind of idea this is: one watching could settle, one of faith, of how to live, a liking, or a guess no one here could check. */
export function sortOf(txt: string, tested = false): IdeaSort {
  if (/\b(gods?|goddess|spirits?|souls?|omen|ancestors|the dead (see|walk|sit)|blessed|cursed|sacred|prayer|pray)\b/i.test(txt)) return 'faith';
  if (/\bi (like|love|prefer|would rather)\b|\b(most beautiful|the best|i find .* (beautiful|ugly))\b/i.test(txt)) return 'taste';
  if (tested || /\b(more|less|fewer|grows?|yield|price|stores?|sick|rain|count\w*|every \w+ days|thirty days|path|comes? (back|round))\b/i.test(txt) && !/\b(meaning|happiness|right|wrong|should|fair|unfair|purpose|alone|heart|people|person|strong)\b/i.test(txt)) return 'fact';
  if (/\b(life|death|happiness|happy|good|evil|right|wrong|should|meaning|purpose|fair|unfair|just|love|alone|heart|nature|people are|everyone)\b/i.test(txt)) return 'philosophy';
  return 'guess';
}
