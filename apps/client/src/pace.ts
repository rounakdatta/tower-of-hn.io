// Turn-taking. People don't wait for each other to finish: an answer usually comes within a fifth of a second, and a good
// many start over the last word of the one before. How soon depends on what's said and how: a heated answer cuts in, a
// comeback is quick, a question gets its answer at once, a joke gets its laugh first, and someone thinking takes a
// moment. Shared by the director, the mixer and the floor's narration. Pure numbers.
import { speech, loud, type Said } from './say.ts';

/** how something is said: the feeling, how strong it is (0..1), what it does to what it answers, what else is in it */
export interface Feel { E: string; I: number; ST: string; C: readonly string[] }
export const heated = (f: Feel) => (f.E === 'angry' && f.I >= 0.45) || (f.I >= 0.82 && (f.ST === 'disagree' || f.ST === 'correct'));
/** ...and so that whoever says it gets out of their chair for it: heated, or a comeback that really stings */
export const rises = (f: Feel) => heated(f) || (f.ST === 'retort' && f.I >= 0.62);

/** The longest silence (s) in the middle of a comment that is still being voiced. Its pieces land every few seconds: this
 *  long without one and whoever was voicing it is gone. It used to be thirty. As long is waited for somebody you asked to
 *  hear, and for the last comments there are: there's nobody else to go on to. */
export const MORE = 12;
/** The longest silence (s) for a comment whose voice hasn't come. Asked for, one takes five to ten seconds (the live tower,
 *  24 Dec 2026), and it was asked for while the ones before it were said. */
export const HUSH = 8;
/** ...and the longest when there's little to wait for: one close by can be heard now, or voices aren't being made */
export const BEAT = 2;
/** how many comments on is close by: they were as good as said together */
export const NEAR = 3;

/**
 * Comment `i` is next, and its voice hasn't come. Where the talk goes on instead: the next comment that has one, `n` when
 * nothing further on has, or -1: be quiet a little longer. (Each used to be waited for in turn, and with a dozen comments
 * in a row not voiced yet a hall was silent for a minute.) `quiet`: how long nobody has spoken (s); `after`: the comment
 * that's said after one (`n`: none); `has`: it has a voice; `coming`: voices land when they're asked for (sync.ts).
 */
export function goOn(i: number, n: number, quiet: number, coming: boolean, after: (i: number) => number, has: (i: number) => boolean): number {
  let to = i, steps = 0;
  do { to = after(to); steps++; } while (to < n && !has(to));
  return to >= n ? n : quiet > (steps <= NEAR || !coming ? BEAT : HUSH) ? to : -1;
}

/** back, once a comment has been going this long (s), is to its own start */
const BACK = 3;
/**
 * Where a skip goes: on (`by` 1) to the comment after this one; back (-1) to its own start or, just after that, to the one
 * before. To one that can be heard (`has`), if there's one close by: a skip into a silence is no skip. `i`: the comment
 * being said or, with nobody speaking, the next (`n`: there's none left); `into`: how long ago it began (s; null: it
 * hasn't); `lined`: its words are lined up, so it's what the pause is before (one that's only waited for is passed over).
 * `n`, or -1: there's nothing that way.
 */
export function skipTo(by: 1 | -1, i: number, n: number, into: number | null, lined: boolean, after: (i: number) => number, before: (i: number) => number, has: (i: number) => boolean): number {
  if (by < 0) {
    if (into !== null && into > BACK) return i;
    let to = before(i);
    while (to >= 0 && !has(to)) to = before(to);
    return to < 0 && into !== null ? i : to;
  }
  const next = into === null && lined ? i : after(i);
  for (let k = 0, to = next; k < NEAR && to < n; k++, to = after(to)) if (has(to)) return to;
  return next;
}

/** the same number for the same comment, 0..1 */
const dice = (n: number) => { const x = Math.sin((n % 99991) * 12.9898) * 43758.5453; return x - Math.floor(x); };

/** The end of a clip: how long before it its last word starts, and how long the voice has already been quiet by then */
export function tail(c: Said): { word: number; quiet: number } {
  let quiet = 0;
  while (quiet < 0.5 && quiet < c.d && loud(c, c.d - quiet) < 0.1) quiet += 1 / 60;
  const sp = speech(c), last = sp.at.length ? sp.at[sp.at.length - 1] : c.d;
  return { word: Math.max(quiet, c.d - last), quiet };
}

/**
 * Seconds from the end of the last clip to the first word of the next comment; less than none, and they come in over the
 * last word. `base`: the thread's own pause (longer when the talk goes back to something earlier); `answers`: it answers
 * the comment just said; `same`: the same person goes on; `last`: the clip it follows; `mine`: how long its own first clip
 * is (a "No." is not over before the one it answers is).
 */
export function pause(me: Feel, before: Feel | null, o: { base: number; answers: boolean; same?: boolean; last?: Said | null; mine?: number; id: number }): number {
  const end = o.last ? tail(o.last) : { word: 0.3, quiet: 0 }, r = dice(o.id), s = dice(o.id * 1.7 + 11);
  // (from the last sound, not the end of the file; over the last word at most, and never more than half a second)
  const at = (gap: number) => Math.max(-Math.min(0.5, end.word * 0.9, (o.mine ?? 9) * 0.6), gap) - (gap < 0.5 ? end.quiet : 0);
  if (o.same) return Math.max(0.5, o.base);
  if (before && (before.ST === 'joke' || before.C.includes('joke'))) return o.base + 0.5;           // the laugh
  if (!o.answers) return at(o.base * (0.8 + 0.5 * r));
  if (heated(me)) return at(-0.18 - 0.3 * r);
  if (me.ST === 'retort') return at(-0.05 - 0.2 * r);
  if (me.C.includes('uncertain') || me.E === 'contemplative' || me.E === 'sad' || me.E === 'nervous') return at(0.28 + 0.4 * r);
  const asked = !!before && (before.ST === 'question' || before.C.includes('question')), keen = me.E === 'excited' || me.E === 'joyful' || me.ST === 'agree' || me.ST === 'praise';
  if (s < (asked ? 0.35 : keen ? 0.5 : 0.25)) return at(-0.05 - 0.17 * r);
  return at(asked ? 0.06 + 0.12 * r : 0.1 + 0.24 * r);
}

/** When a comment starts: that long after the last one ended (or before its end), never sooner than right away */
export const startAt = (end: number, gap: number, now: number) => Math.max(end + gap, now + 0.05 + Math.max(0, gap));

/** between two lines of one comment (s). A line lasts through it, to the start of the next: a breath isn't the end of what
 *  someone is saying (their name went out over the table in every one, and whoever's hour was up went with it) */
export const BREATH = 0.06;
/** when line k of a comment's `n` is over: with the words themselves only if it's the last there'll be */
export const lineEnd = (start: number, d: number, k: number, n: number, more: boolean) => start + d + (k < n - 1 || more ? BREATH : 0);

/** Of the lines scheduled, the one being said: when two overlap, whoever came in last has the floor. */
export function talking<T extends { start: number; end: number }>(lines: readonly T[], at: number): T | null {
  let cur: T | null = null;
  for (const x of lines) if (x.start <= at && x.end > at && (!cur || x.start >= cur.start)) cur = x;
  return cur;
}

/** The shortest look at anybody (s). With less than this left to say they were a face that flashed by, and then the next one. */
export const LOOK = 1;
/** How long whoever says line `cur` still has the floor (s), as far as it's lined up: till the last of their lines is over, or
 *  somebody else comes in. `lead`: how long before a line's first word all eyes are on whoever is going to say it. */
export function floorLeft<T extends { who: number; start: number; end: number }>(lines: readonly T[], cur: T, at: number, lead: (next: T) => number): number {
  let k = lines.indexOf(cur), end = cur.end;
  while (lines[k + 1]?.who === cur.who) end = lines[++k].end;
  const next = lines[k + 1];
  return Math.min(end, next ? next.start - lead(next) : Infinity) - at;
}
