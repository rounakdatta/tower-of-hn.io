// The building (FLOOR_TIMELINE): one hall that holds a floor's whole conversation, every table and every person on it,
// at places that never move however the floor is scrubbed. A table seats the first few who spoke there (whose first
// comment on the floor was there); everyone else who started at that table stands round it in twos, threes and fours, row
// behind row, beyond a clear lane (where whoever has the floor stands, and the camera works). Tables go down in the order
// they opened, each at the free spot nearest the middle: the first conversation in the centre, the later ones further
// out, so a floor lights up from the middle outward as its thread ages. A comment nobody has answered isn't a
// conversation: whoever wrote it stands at a small high table along the glass, as people do at the edge of any party. The hall is as big as that takes: a floor of five
// people is the tower's own room; the 1Password thread's 58 tables and 356 people need a hall several times as wide.
//
// The plan is a pure function of the floor's structure (who spoke first where, in what order the tables opened):
// the same floor always gets the same building, and nothing in it depends on the moment being shown. People and tables
// that arrive while you're there are added (growPlan) without moving anyone already placed. Pure numbers, no three.js.
import { POSTS } from './city.ts';
import { smooth01 } from './util.ts';

/** room space: metres, y up, the floor at 0, the middle of the hall at x = z = 0 */
export const PLAN = {
  /** the tower's own room: no hall is smaller */
  MIN_R: 7,
  /** chairs: as many as there are people who start at the table (at least one), up to EIGHT */
  SEATS: 8,
  /** a table's top: radius for its chairs */
  TOP: (seats: number) => 0.42 + Math.min(8, Math.max(1, seats)) * 0.055,
  /** chairs at the table's edge + CHAIR; whoever has the floor stands at the edge + FRONT; then a clear LANE */
  CHAIR: 0.3,
  FRONT: 0.95,
  LANE: 0.8,
  /** the standing rings round a table: the first just past the lane, then a row apart, people a SPACING apart */
  RING0: 0.3,
  ROW: 0.66,
  SPACING: 0.6,
  /** between two tables' outermost people: room to walk */
  AISLE: 1.0,
  /** from the outermost table to the glass */
  GLASS: 1.6,
  /** a high table: its top, how far from its edge its person stands, how far its middle is from the glass, and from the
   *  next one along it */
  TALL: 0.3,
  STAND: 0.34,
  WINDOW: 1.2,
  APART: 2.1,
  /** candidates for a table's spot: rings this far apart, points this far apart on each */
  STEP: 0.3,
  /** between two posts of a hall's glass, about */
  POST: 1.6,
} as const;

export interface PlanIn {
  /** each table: when it opened (any number that orders them; Infinity: never), and its people in the order they first
   *  spoke there (indices into `people`) */
  tables: readonly { open: number; people: ArrayLike<number> }[];
  /** each person, and the table they first spoke at (an index into `tables`) */
  people: readonly { name: string; home: number }[];
}

export interface Spot { x: number; z: number; facing: number }
export interface PlanTable {
  index: number;
  x: number; z: number;
  /** the top's radius */
  r: number;
  /** the radius everything of this table's stays inside (its people, its lane) */
  foot: number;
  /** a high table, no chairs: one person stands at it */
  tall: boolean;
  /** its chairs, and who sits in each (an index into people; every chair has someone: a table has as many chairs as
   *  people who start there, up to eight); a high table's one place */
  seats: (Spot & { who: number })[];
  /** standing rings used */
  rings: number;
}
export interface PlanPerson {
  name: string;
  home: number;
  /** where they are when they're in the room: a chair at their table (or a place at a high one), or among those round it */
  x: number; z: number; facing: number;
  seated: boolean;
  /** their place is at the table itself: they say their piece from it */
  own: boolean;
}
export interface Plan {
  /** the glass */
  R: number;
  /** how far it has been turned since it was laid out (the caller's: a building faces the way you came in) */
  yaw: number;
  tables: PlanTable[];
  people: PlanPerson[];
}

const TAU = Math.PI * 2;
/** an even spread of k things over n slots, whatever k: the golden ratio's sequence (each new one in the widest gap) */
function spread(n: number): Int32Array {
  const out = new Int32Array(n), used = new Uint8Array(n);
  let m = 0;
  for (let j = 0; m < n; j++) {
    let s = Math.floor(((j * 0.6180339887498949) % 1) * n);
    while (used[s]) s = (s + 1) % n;
    used[s] = 1; out[m++] = s;
  }
  return out;
}

/** the same number for the same thing, 0..1 */
const dice = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

/** row j round a table of top radius r: how far out it is */
const ringR = (r: number, j: number) => r + PLAN.FRONT + PLAN.LANE + PLAN.RING0 + j * PLAN.ROW;
/** ...and its places in the order they fill. People don't stand at even steps like a guard of honour: they stand in small
 *  groups with a gap between, a little in and out of line, turned a little toward whoever they came with. */
interface Stand { a: number; dr: number; lean: number }
const GROUPS = [3, 2, 4, 3, 2, 3, 4];
function ringPlaces(r: number, j: number): Stand[] {
  const n = Math.floor((TAU * ringR(r, j)) / PLAN.SPACING), groups: Stand[][] = [];
  for (let s = 0, g = j * 3; s < n; g++) {
    const k = Math.min(GROUPS[g % GROUPS.length], n - s - 1);
    if (k < 1) break;
    groups.push(Array.from({ length: k }, (_, m) => ({ a: ((s + m) / n) * TAU, dr: m % 2 ? 0.05 : -0.05, lean: ((k - 1) / 2 - m) * 0.2 + (dice(s + m + j * 41) - 0.5) * 0.3 })));
    s += k + 1;
  }
  const order = spread(groups.length);
  return Array.from(order, (g) => groups[g]).flat();
}

/** how many standing rings `standing` people need round a table of top radius r */
function ringsFor(r: number, standing: number) {
  let j = 0, room = 0;
  while (room < standing) room += ringPlaces(r, j++).length;
  return j;
}

/** the radius a table's things stay inside: its outermost ring and a person's half-width, or (nobody standing round
 *  it) whoever stands at its front */
const footOf = (r: number, rings: number) => (rings ? ringR(r, rings - 1) + 0.35 : r + PLAN.FRONT + 0.35);
const TALL_FOOT = PLAN.TALL + PLAN.STAND + 0.31;

/**
 * Where the tables go: each at the free candidate nearest the middle (in the order given), never closer to another
 * than both their feet and an aisle. Candidates are rings STEP apart, points STEP apart on each, each ring's first
 * point turned a little (so tables don't line up along one ray). A candidate too close to a placed table for even the
 * smallest table still to come is dead for good (tables are only ever added), so each search skips what earlier ones
 * ruled out: placing all 58 tables of a floor looks at each candidate about once.
 */
class Packer {
  private discs: { x: number; z: number; f: number }[] = [];
  private cells = new Map<number, number[]>();
  private maxF = 0;
  private static C = 4;
  /** candidates: (x, z) pairs, ring by ring; where each ring starts; how many of each ring are still alive */
  private xz: number[] = [];
  private start: number[] = [];
  private alive: number[] = [];
  private dead: Uint8Array = new Uint8Array(0);
  /** the first ring with anyone alive */
  private from = 0;
  private fmin: number;
  constructor(fmin: number) { this.fmin = fmin; }
  private key(i: number, j: number) { return (i + 4096) * 8192 + (j + 4096); }
  /** the nearest placed table's clearance at (x, z) for a disc of radius f: < 0 means it doesn't fit */
  private clear(x: number, z: number, f: number) {
    const C = Packer.C, reach = f + this.maxF + PLAN.AISLE;
    const i0 = Math.floor((x - reach) / C), i1 = Math.floor((x + reach) / C), j0 = Math.floor((z - reach) / C), j1 = Math.floor((z + reach) / C);
    let worst = Infinity;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const list = this.cells.get(this.key(i, j));
      if (list) for (const d of list) { const o = this.discs[d]; worst = Math.min(worst, Math.hypot(o.x - x, o.z - z) - o.f - PLAN.AISLE); }
    }
    return worst - f;
  }
  add(x: number, z: number, f: number) {
    const d = this.discs.length;
    this.discs.push({ x, z, f });
    const C = Packer.C, k = this.key(Math.floor(x / C), Math.floor(z / C));
    (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(d);
    this.maxF = Math.max(this.maxF, f);
  }
  private ring(q: number) {
    while (this.start.length <= q) {
      const ring = this.start.length, r = ring * PLAN.STEP, n = ring ? Math.max(6, Math.floor((TAU * r) / PLAN.STEP)) : 1, a0 = ring * 0.37;
      this.start.push(this.xz.length / 2);
      for (let k = 0; k < n; k++) { const a = a0 + (k / n) * TAU; this.xz.push(Math.cos(a) * r, Math.sin(a) * r); }
      this.alive.push(n);
      if (this.dead.length < this.xz.length / 2) { const d = new Uint8Array(Math.max(1024, this.xz.length)); d.set(this.dead); this.dead = d; }
    }
  }
  /** the free spot nearest the middle for a disc of radius f */
  place(f: number): { x: number; z: number } {
    for (let q = this.from; ; q++) {
      this.ring(q + 1);
      if (!this.alive[q]) { if (q === this.from) this.from++; continue; }
      for (let c = this.start[q], e = this.start[q + 1]; c < e; c++) {
        if (this.dead[c]) continue;
        const x = this.xz[2 * c], z = this.xz[2 * c + 1], room = this.clear(x, z, f);
        if (room >= 0) return { x, z };
        if (room + f - this.fmin < 0) { this.dead[c] = 1; this.alive[q]--; }    // not even the smallest table fits here
      }
    }
  }
}

/** the most posts there are in the glass at once */
export const MOST_POSTS = 420;
/**
 * The posts in the glass, for walls `w` from the middle, on their way between the tower's own and this hall's (`R`): which way
 * out from the middle each stands (in turns), and how thick it is (0..1). The tower's at one end, the hall's at the other. None
 * ever leaves its line; those that are only there at one end grow, or go, on the way. (There were as many as the walls had
 * room for, and each time that was one more, every one of them stood somewhere else, by up to half a gap: coming into a big
 * hall that was forty times in two seconds, and the glass flickered from end to end.)
 */
export function posts(w: number, R: number, put: (turn: number, thick: number) => void) {
  const half = POSTS / 2, m = Math.min(MOST_POSTS / half - 1, Math.max(2, Math.round((TAU * R) / PLAN.POST / half)));
  const grown = smooth01(((w - PLAN.MIN_R) / (R - PLAN.MIN_R) - 0.25) / 0.6);
  for (let i = 0; i < half * m; i++) put(i / (half * m), (2 * i) % m ? grown : 1);
  if (m % 2) for (let i = 1; i < POSTS; i += 2) put(i / POSTS, 1 - grown);      // (every other one of the tower's has no place in this hall)
}

/** The places along the glass for high tables, an aisle from the conversations, clear of the lift (at -x) and, in a small
 *  room, of where we land (+z): in the order they're taken, each in the widest gap. */
function alongGlass(R: number, tables: readonly PlanTable[]): { x: number; z: number }[] {
  const all = windowsOf(R).filter(({ x, z }) => tables.every((t) => Math.hypot(t.x - x, t.z - z) >= t.foot + TALL_FOOT + PLAN.AISLE));
  return Array.from(spread(all.length), (k) => all[k]);
}
/** every place along the glass a high table could have, whatever else is in the hall */
function windowsOf(R: number) {
  const rr = R - PLAN.WINDOW, n = Math.floor((TAU * rr) / PLAN.APART), all: { x: number; z: number }[] = [];
  for (let k = 0; k < n; k++) {
    const a = ((k + 0.5) / n) * TAU, x = Math.sin(a) * rr, z = Math.cos(a) * rr;
    if (Math.hypot(x + rr, z) >= 1.9 && (R >= 9 || Math.hypot(x, z - rr) >= 1.7)) all.push({ x, z });
  }
  return all;
}

/** The building for a floor: every table and every person placed, and the hall round them. */
export function planFloor(f: PlanIn): Plan {
  const plan: Plan = { R: PLAN.MIN_R, yaw: 0, tables: [], people: f.people.map((p) => ({ name: p.name, home: p.home, x: 0, z: 0, facing: 0, seated: false, own: false })) };
  // the tables in the order they opened (ties: the floor's own order)
  const order = f.tables.map((t, k) => k).sort((a, b) => (f.tables[a].open - f.tables[b].open) || a - b);
  // each table's own people: those whose first comment on the floor was there, in the order they first spoke there
  const own: number[][] = f.tables.map(() => []);
  f.tables.forEach((t, k) => { for (let m = 0; m < t.people.length; m++) { const p = t.people[m]; if (f.people[p]?.home === k) own[k].push(p); } });
  // (someone whose home table doesn't list them: theirs anyway, at the end)
  f.people.forEach((p, i) => { if (p.home >= 0 && p.home < own.length && !own[p.home].includes(i)) own[p.home].push(i); });
  const tables: PlanTable[] = new Array(f.tables.length);
  const shape = own.map((people, k) => {
    if (Math.max(people.length, f.tables[k].people.length) <= 1) return { r: PLAN.TALL as number, rings: 0, foot: TALL_FOOT, tall: true };
    const seats = Math.min(PLAN.SEATS, Math.max(1, people.length)), r = PLAN.TOP(seats), rings = ringsFor(r, Math.max(0, people.length - seats));
    return { r, rings, foot: footOf(r, rings), tall: false };
  });
  const put = (k: number, x: number, z: number) => { const { r, rings, foot, tall } = shape[k]; tables[k] = { index: k, x, z, r, foot, tall, seats: [], rings }; };
  const pack = (list: number[]) => {
    if (!list.length) return;
    const packer = new Packer(list.reduce((m, k) => Math.min(m, shape[k].foot), Infinity));
    for (const t of tables) if (t) packer.add(t.x, t.z, t.foot);
    for (const k of list) { const at = packer.place(shape[k].foot); packer.add(at.x, at.z, shape[k].foot); put(k, at.x, at.z); }
  };
  // the conversations from the middle out; the single comments along the glass (past what it has room for, or with no
  // conversation on the floor yet, among the tables)
  const talk = order.filter((k) => !shape[k].tall), single = order.filter((k) => shape[k].tall);
  // (the glass moves out as far as it takes to fit them all, up to a clear walk all the way round behind the conversations)
  const fit = (want: number) => {
    const placed = tables.filter(Boolean), reach = placed.reduce((m, t) => Math.max(m, Math.hypot(t.x, t.z) + t.foot), 0), most = reach + PLAN.AISLE + TALL_FOOT + PLAN.WINDOW;
    let R = Math.max(PLAN.MIN_R, reach + PLAN.GLASS), row = want ? alongGlass(R, placed) : [];
    while (row.length < want && R < most) row = alongGlass((R = Math.min(most, R + 0.25)), placed);
    plan.R = R;
    return row.slice(0, want);
  };
  pack(talk);
  let row = talk.length ? fit(single.length) : [];
  const n = row.length;
  if (n < single.length) { pack(single.slice(n)); row = fit(n); }
  row.forEach((at, j) => put(single[j], at.x, at.z));
  plan.tables = tables;
  for (let k = 0; k < tables.length; k++) seatTable(plan, tables[k], own[k]);
  return plan;
}

/**
 * Whoever and whatever has come since (`f`: the floor as it is now, everybody and every table it had first, in the same
 * order): they get places, and nobody who has one moves. Someone new at a table stands round it, in the next place there is;
 * at a high table, beside whoever is at it. A new conversation begins as a high table by the glass, or, with no window free,
 * wherever there's the most room. `keep`: where nobody is to stand (you, for one: a head that comes up in front of the lens
 * is no welcome).
 */
export function growPlan(plan: Plan, f: PlanIn, keep: readonly { x: number; z: number; r: number }[] = []) {
  const cos = Math.cos(plan.yaw), sin = Math.sin(plan.yaw), turned = ({ x, z }: { x: number; z: number }) => ({ x: x * cos + z * sin, z: z * cos - x * sin });
  /** how far it is from (x, z) to the nearest of these, past what each of them takes up */
  const clear = <T extends { x: number; z: number }>(list: readonly T[], x: number, z: number, takes: (o: T) => number) => list.reduce((m, o) => Math.min(m, Math.hypot(o.x - x, o.z - z) - takes(o)), Infinity);
  /** ...and to the nearest of anybody, if that's within 2 m (there may be thousands of them: by the metre they stand in) */
  const cells = new Map<number, PlanPerson[]>(), cell = (x: number, z: number) => (Math.floor(x) + 4096) * 8192 + Math.floor(z) + 4096;
  const add = (p: PlanPerson) => { const k = cell(p.x, p.z); (cells.get(k) ?? cells.set(k, []).get(k)!).push(p); };
  const alone = (x: number, z: number) => { let m = 2; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const p of cells.get(cell(x + a, z + b)) ?? []) m = Math.min(m, Math.hypot(p.x - x, p.z - z)); return m; };
  plan.people.forEach(add);
  for (let k = plan.tables.length; k < f.tables.length; k++) {
    const room = ({ x, z }: { x: number; z: number }) => Math.min(alone(x, z) - TALL_FOOT - 0.3, clear(keep, x, z, (o) => o.r + TALL_FOOT), clear(plan.tables, x, z, (t) => (t.tall ? PLAN.APART - 0.1 : t.foot + TALL_FOOT + PLAN.AISLE)));
    const open = windowsOf(plan.R).map(turned).filter((q) => room(q) >= 0);
    let at = open[Math.floor(open.length * dice(k + 17))], most = -Infinity;
    if (!at) for (let r = plan.R - PLAN.WINDOW; r >= 0; r -= 0.7) for (let j = 0, n = Math.max(1, Math.floor((TAU * r) / 0.7)); j < n; j++) {
      const q = { x: Math.cos((j / n) * TAU) * r, z: Math.sin((j / n) * TAU) * r }, m = room(q);
      if (m > most) { most = m; at = q; }
    }
    plan.tables.push({ index: k, x: at.x, z: at.z, r: PLAN.TALL, foot: TALL_FOOT, tall: true, seats: [], rings: 0 });
  }
  for (let i = plan.people.length; i < f.people.length; i++) {
    const { name, home } = f.people[i], t = plan.tables[home], p: PlanPerson = { name, home, x: 0, z: 0, facing: 0, seated: false, own: false };
    if (t.tall && !t.seats.length) { plan.people.push(p); seatTable(plan, t, [i]); add(p); continue; }
    let best = -Infinity;
    /** is there room for them here? (kept in mind: the best of the places that aren't quite) */
    const good = (a: number, r: number, lean: number, own: boolean) => {
      const x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r;
      const m = Math.min(plan.R - 0.6 - Math.hypot(x, z), alone(x, z) - 0.52, clear(keep, x, z, (o) => o.r),
        clear(plan.tables, x, z, (o) => (o === t ? 0 : o.r + (o.tall ? PLAN.STAND + 0.3 : PLAN.FRONT + PLAN.LANE + 0.05))));
      if (m > best) { best = m; Object.assign(p, { x, z, facing: Math.atan2(t.x - x, t.z - z) + lean, own }); }
      return m >= 0;
    };
    // the places at a high table's edge, to either side of whoever is at it; then the rings, in the order they fill
    const first = t.seats[0], turn = t.tall ? Math.atan2(first.z - t.z, first.x - t.x) : ((t.index * 0.7) % TAU) - plan.yaw;
    if (!t.tall || ![1.75, -1.75].some((a) => good(turn + a, t.r + PLAN.STAND, 0, true)))
      for (let j = 0; best < 0 && ringR(t.r, j) < 2 * plan.R; j++) ringPlaces(t.r, j).some((s) => good(turn + (j % 2) * 0.11 + s.a, ringR(t.r, j) + s.dr, s.lean, false));
    plan.people.push(p); add(p);
  }
}

/** chairs round the table for its first few, the rest standing round them; at a high table, its one person */
function seatTable(plan: Plan, t: PlanTable, people: number[]) {
  const sit = (who: number, x: number, z: number, facing: number, seated: boolean) => {
    t.seats.push({ x, z, facing, who });
    if (who >= 0) Object.assign(plan.people[who], { x, z, facing, seated, own: true });
  };
  if (t.tall) {
    // (their back to the glass, more or less: from anywhere in the hall you see their face, and the city behind them)
    const a = (Math.hypot(t.x, t.z) > 0.1 ? Math.atan2(t.x, t.z) : 0) + (dice(t.index + 3) - 0.5) * 1.3, d = t.r + PLAN.STAND;
    sit(people[0] ?? -1, t.x + Math.sin(a) * d, t.z + Math.cos(a) * d, a + Math.PI + (dice(t.index + 29) - 0.5) * 0.5, false);
    return;
  }
  const seats = Math.min(PLAN.SEATS, Math.max(1, people.length));
  const turn = (t.index * 0.7) % TAU;
  for (let j = 0; j < seats; j++) {
    const a = turn + (j / seats) * TAU, x = t.x + Math.cos(a) * (t.r + PLAN.CHAIR), z = t.z + Math.sin(a) * (t.r + PLAN.CHAIR);
    sit(people[j] ?? -1, x, z, Math.atan2(t.x - x, t.z - z), true);
  }
  for (let j = 0, m = seats; m < people.length; j++) {
    const rr = ringR(t.r, j), places = ringPlaces(t.r, j);
    for (let s = 0; s < places.length && m < people.length; s++, m++) {
      const p = places[s], a = turn + (j % 2) * 0.11 + p.a, x = t.x + Math.cos(a) * (rr + p.dr), z = t.z + Math.sin(a) * (rr + p.dr);
      Object.assign(plan.people[people[m]], { x, z, facing: Math.atan2(t.x - x, t.z - z) + p.lean, seated: false });
    }
    t.rings = Math.max(t.rings, j + 1);
  }
}

/**
 * The places at a table's front where whoever has the floor stands: at its edge + FRONT and between its chairs, never
 * behind one (the head of whoever sits there was across the speaker's face, from everywhere the camera goes). The middle
 * of each gap, and more to either side of it where the gap is wide. At a high table, all round it.
 */
export function frontOf(t: PlanTable): Spot[] {
  const r = t.r + PLAN.FRONT, apart = 0.7 / r, clear = 0.5 / r, out: Spot[] = [];
  const at = (a: number) => { const x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r; out.push({ x, z, facing: Math.atan2(t.x - x, t.z - z) }); };
  const chairs = t.tall ? [] : t.seats.map((s) => Math.atan2(s.z - t.z, s.x - t.x)).sort((a, b) => a - b);
  if (!chairs.length) { const n = Math.max(6, Math.floor(TAU / apart)); for (let k = 0; k < n; k++) at((k / n) * TAU + 0.2); }
  chairs.forEach((a, j) => {
    const gap = (j + 1 < chairs.length ? chairs[j + 1] : chairs[0] + TAU) - a, side = Math.floor((gap / 2 - clear) / apart);
    for (let k = -side; k <= side; k++) at(a + gap / 2 + k * apart);
  });
  return out;
}

/** how far in from the table's edge a place card stands: past the hands resting there, before the middle */
const CARD_IN = 0.27;
/** Where the place card of whoever has seat s stands (facing: toward them; it has their name on both sides). A high table's
 *  is on the room's side of its lamp. */
export function cardOf(t: PlanTable, s: Spot): Spot {
  const x = s.x - t.x, z = s.z - t.z, d = Math.hypot(x, z) || 1, r = t.tall ? -t.r * 0.58 : Math.max(0.16, t.r - CARD_IN);
  return { x: t.x + (x / d) * r, z: t.z + (z / d) * r, facing: Math.atan2(x, z) };
}
/**
 * Whose cards are out, for a lens at (x, z): those with a place at the tables within `near` m of it, the nearest table's
 * first, `most` at the most. A table whose cards are out (`out`) keeps them for a metre more: the lens drifts, and a card
 * doesn't bob up and down with it. Indices into plan.people, and the table and seat each is at.
 */
export function cardsNear(plan: Plan, x: number, z: number, near: number, most: number, here: (who: number) => boolean, out: (table: number) => boolean): { who: number; table: number; seat: number }[] {
  const close = plan.tables.map((t) => ({ t, d: Math.hypot(t.x - x, t.z - z) })).filter((c) => c.d < near + (out(c.t.index) ? 1 : 0)).sort((a, b) => a.d - b.d);
  const list: { who: number; table: number; seat: number }[] = [];
  for (const { t } of close) for (let k = 0; k < t.seats.length && list.length < most; k++) if (t.seats[k].who >= 0 && here(t.seats[k].who)) list.push({ who: t.seats[k].who, table: t.index, seat: k });
  return list;
}
/** The table whose top a ray meets first (origin o, direction d, room space), and how far along; null: none. */
export function tableUnder(plan: Plan, o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, top: (t: PlanTable) => number): { table: number; far: number } | null {
  let best: { table: number; far: number } | null = null;
  for (const t of plan.tables) {
    const far = d.y ? (top(t) - o.y) / d.y : -1;
    if (far > 0 && (!best || far < best.far) && Math.hypot(o.x + d.x * far - t.x, o.z + d.z * far - t.z) < t.r) best = { table: t.index, far };
  }
  return best;
}

/** What could break, measured: the closest two people (and who), anyone inside another table's lane, anyone
 *  outside the glass. For tests and for ?plan checks in the browser. */
export function audit(plan: Plan) {
  let closest = Infinity, pair: [number, number] = [-1, -1];
  const cell = new Map<number, number[]>(), key = (x: number, z: number) => (Math.floor(x) + 4096) * 8192 + (Math.floor(z) + 4096);
  plan.people.forEach((p, i) => { const k = key(p.x, p.z); (cell.get(k) ?? cell.set(k, []).get(k)!).push(i); });
  plan.people.forEach((p, i) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of cell.get(key(p.x + a, p.z + b)) ?? []) {
      if (j <= i) continue;
      const d = Math.hypot(p.x - plan.people[j].x, p.z - plan.people[j].z);
      if (d < closest) { closest = d; pair = [i, j]; }
    }
  });
  let inLane = 0, outside = 0;
  for (const p of plan.people) {
    if (Math.hypot(p.x, p.z) > plan.R - 0.5) outside++;
    for (const t of plan.tables) {
      if (!t) continue;
      const d = Math.hypot(p.x - t.x, p.z - t.z);
      // a person's own chair is at the table's edge; anyone else this close is in the way of whoever speaks there
      if (d < t.r + (t.tall ? PLAN.STAND - 0.05 : PLAN.FRONT + PLAN.LANE) && !(p.own && p.home === t.index)) inLane++;
    }
  }
  let tableOverlap = 0;
  for (let a = 0; a < plan.tables.length; a++) for (let b = a + 1; b < plan.tables.length; b++) {
    const A = plan.tables[a], B = plan.tables[b];
    if (Math.hypot(A.x - B.x, A.z - B.z) < A.foot + B.foot + (A.tall && B.tall ? 0.1 : PLAN.AISLE) - 1e-6) tableOverlap++;
  }
  return { closest, pair, inLane, outside, tableOverlap };
}
