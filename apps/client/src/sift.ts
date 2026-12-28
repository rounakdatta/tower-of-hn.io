// What there is to hear on a floor, besides all of it: the comments Hacker News ranks highest, and the ones where it got
// heated. Each is a choice of comments (by id), heard in the order they were written, as one person's are.
//
// Hacker News doesn't publish the points a comment has. What it does show is the order they give: the threads from the top
// of the page down, and in each of them the answers to a comment, the best first. That order is what a floor comes in
// (towerd keeps it), so that is what "top" means here, and the page says so.
//
// Pure: no DOM, no three.js.
import type { Turn } from './sync.ts';
import { heated } from './pace.ts';

type Floor = { tables: readonly { turns: readonly Turn[] }[] };

/** the share of a floor's comments that are its top ones, and the fewest and the most there are of them */
const SHARE = 0.2, FEWEST = 6, MOST = 24;
/** a comment without a voice yet is taken to last this long (s), and there's this much between two */
const UNVOICED = 16, BETWEEN = 0.6;

/** The top comments of a floor as Hacker News has it now: those nearest the top of the page. Every step down costs less than
 *  the one before (the second answer is a long way from the first; the twentieth is as good as the twenty-first), and an
 *  answer comes a little after what it answers, so whatever is answered by one of these is one too. None on a floor so
 *  small that they'd be about all there is. */
export function topOf(f: Floor): number[] {
  const all: { id: number; far: number }[] = [];
  f.tables.forEach((t, k) => {
    const far = new Map<number, number>(), answers = new Map<number, number>();
    for (const u of t.turns) {
      const to = u.replyTo ?? -1, nth = (answers.get(to) ?? 0) + 1;
      answers.set(to, nth);
      const d = (far.get(to) ?? Math.log2(k + 1)) + Math.log2(nth) + (u.depth ? 0.6 : 0);
      far.set(u.id, d); all.push({ id: u.id, far: d });
    }
  });
  const n = Math.max(FEWEST, Math.min(MOST, Math.round(all.length * SHARE)));
  return all.length < n * 2 ? [] : all.sort((a, b) => a.far - b.far || a.id - b.id).slice(0, n).map((x) => x.id);
}

/** Is this one said in anger, as much as gets somebody out of their chair? (What the floor knows of how it's said) */
export const hot = (u: Turn) => !!u.v?.[2] && heated({ E: u.v[2], I: u.v[3] ?? 0.4, ST: '', C: [] });

/** The heated ones, each after what set it off. */
export function heatedOf(f: Floor): number[] {
  const ids = new Set<number>();
  for (const t of f.tables) {
    const here = new Set(t.turns.map((u) => u.id));
    for (const u of t.turns) if (hot(u)) { if (u.replyTo !== undefined && here.has(u.replyTo)) ids.add(u.replyTo); ids.add(u.id); }
  }
  return [...ids];
}

/** How long it takes to hear these (s) */
export const lasts = (turns: Iterable<Turn>) => { let s = 0; for (const u of turns) s += (u.v?.[1] ?? UNVOICED) + BETWEEN; return s; };
/** ...as it's said: "under a minute", "4 min", "1 h 5 min". A little under rather than over. */
export function forHow(s: number) {
  const m = Math.floor(s / 60);
  return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}
