// The floor's line, to the scrubber (FLOOR_TIMELINE): positions are the floor clock's compressed axis (0..1, a burst of
// comments wide, a quiet night narrow: floortime.ts); the comments are the floor's, in the order they were written;
// the card says how far in on the wall clock, who is in the room, how many tables are talking, whose comment it is.
// Under the line, arrivals rise and departures hang; warm notches across it are tables opening. Seated, the line is
// still the whole floor's (one clock for the room), with your table's stretch lit, and the keys and a release go to
// your table's comments. Hearing only some of them (one person's, the top ones), those are marked, and it goes to those.
// Where it got heated there's a red mark on it.
import { uOf, tOf, latest, floorAt, sayIn, flowIn, stepFloor, seatFrom, floorText, type FloorClock, type Strand } from './floortime.ts';
import type { ScrubModel } from './scrubber.ts';

export interface FloorModel extends ScrubModel {
  clock: FloorClock;
  /** the table it's tied to (seated), or undefined */
  only?: number;
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** `only`: the table you sit at. `some`: the comments being heard, if not all, and what they are ("only pg"). `rows`: the heated
 *  ones (indices). */
export function floorModel(c: FloorClock, only?: number, some?: { what: string; strand: Strand } | null, rows: ArrayLike<number> = []): FloorModel {
  const N = c.comments.length;
  const starts = Float64Array.from(c.comments, (x) => uOf(c, x.at));
  const opens = Float64Array.from(c.opens, (t) => uOf(c, t));                  // (sorted: the clock keeps them so)
  const tb = only !== undefined ? c.tables[only] : undefined, st = tb ?? some?.strand ?? null;
  const red = Float64Array.from(rows, (i) => uOf(c, c.comments[i].at)).sort();
  const marks = !tb && st ? Float64Array.from(st.times, (t) => uOf(c, t)) : null;
  let flows: { n: number; v: ReturnType<typeof flowIn> } | null = null;
  // some of the comments are few and far between: a hand on the line goes for the mark nearest to it (just short of one
  // meant that one, not the one an hour back), and the card tells of the comment it would go to
  const near = (u: number) => { let i = 0; for (let j = 1; j < marks!.length; j++) if (Math.abs(marks![j] - u) <= Math.abs(marks![i] - u)) i = j; return i; };
  const at = (u: number, hand?: boolean) => (hand && marks?.length ? st!.said[near(u)] : st ? seatFrom(st, tOf(c, u)) : Math.max(0, latest(c, tOf(c, u))));
  return {
    clock: c, only, total: 1, count: N, label: tb ? 'Floor timeline, at your table' : marks ? `Floor timeline, ${some!.what}` : 'Floor timeline',
    about: 'The whole floor over time. People arrive with their first comment and leave an hour after their last: Hacker News doesn’t say when anyone stops reading.',
    at, start: (k) => starts[k] ?? 0,
    step: (u, n) => uOf(c, stepFloor(c, tOf(c, u), n, st)),
    home: () => (st?.said.length ? uOf(c, st.times[0]) : starts[0] ?? 0),
    end: () => (st?.said.length ? uOf(c, st.times[st.times.length - 1]) : starts[N - 1] ?? 1),
    flow: (n) => {
      if (!flows || flows.n !== n) flows = { n, v: flowIn(c, n) };
      return { up: flows.v.enters, down: flows.v.leaves, max: flows.v.max };
    },
    ticks: () => opens,
    length: () => sayIn(c.end).replace(/ in$/, ''),
    aria: (u) => { const t = tOf(c, u); return { now: Math.floor(t), max: Math.floor(c.end), text: floorText(c, t) }; },
    card: (u, hand) => {
      if (hand && marks?.length) { const i = near(u); return { when: sayIn(st!.times[i]), around: ` · ${i + 1} of ${marks.length}`, k: st!.said[i], by: c.comments[st!.said[i]].by }; }
      const t = tOf(c, u), f = floorAt(c, t), k = at(u);
      return { when: sayIn(t), around: ` · ${plural(f.people, 'person', 'people')} · ${plural(f.talking, 'table', 'tables')} talking`, k, by: c.comments[k]?.by ?? '' };
    },
    marks: marks ? () => marks : undefined,
    rows: red.length ? () => red : undefined,
    band: () => (tb && tb.said.length ? [uOf(c, tb.open), uOf(c, tb.last)] : null),
  };
}
