// FLOOR_TIMELINE's host in the room: the floor's clock (floortime.ts), its building (building.ts, drawn by
// hallview.ts and the building's audience), and the one moment t they all show. show(t) is the only way the room's
// moment changes, and what it leaves behind depends on t alone: who is in the room is re-derived from t for exactly the
// people whose state can differ from the last moment shown (those with an arrival or a departure in between; for a
// long jump, everyone), so a drag costs what changed, and no path through the line can leave anyone where they
// wouldn't be had we gone straight there. Everything that moves in the scene's own time (fades, a lamp warming) eases
// toward that state and settles on it.
import * as THREE from 'three/webgpu';
import { floorClock, tableAt, latest, presentAt, uOf, RoomAt, type FloorClock, type TableNow } from './floortime.ts';
import { growPlan, planFloor, type Plan } from './building.ts';
import { R, windows } from './city.ts';
import { HALL_TABLES, type HallView, type TableLook } from './hallview.ts';
import type { Audience } from './audience.ts';
import type { Floor } from './sync.ts';
import type { TableSpot } from './interior.ts';
import { chat, silence, type Chat } from './chatter.ts';

/** a crowd's ripple: someone this far from their table's middle comes in this much later (s per m), up to RIPPLE_MAX */
const RIPPLE = 0.045, RIPPLE_MAX = 0.35;
/** a quiet table this near the one being heard listens to it (m, middle to middle); one in conversation carries on */
const EARSHOT = 8;

export interface FloorState {
  t: number;
  /** who is in the room (1) per person */
  here: Uint8Array;
  /** per table: opened, its comments so far, its latest comment */
  tables: { open: boolean; turns: number; last: number }[];
  /** the latest comment on the floor (-1: none yet) */
  said: number;
}

export class FloorMode {
  clock: FloorClock | null = null;
  plan: Plan | null = null;
  /** every table as a spot (world space), in the floor's table order */
  spots: TableSpot[] = [];
  /** the moment shown (seconds since the story went up) */
  t = 0;
  private room: RoomAt | null = null;
  private delays: Float32Array = new Float32Array(0);
  /** per table: what it is at t (targets), and what's drawn (eased toward them) */
  private now: TableNow[] = [];
  private looks: TableLook[] = [];
  private said = -1;
  /** the floor's story and when it went up (unix s): the clock's zero */
  storyTime = 0;
  yaw = 0;
  roomY = 0;
  /** arrivals ripple out from each table (false under prefers-reduced-motion) */
  ripple = true;
  /** people whose presence was flipped by the last show(), and how many it looked at (for checks) */
  flipped = 0;
  looked = 0;
  /** people who walked in with the last show(), the moment moving forward (the lift's chime: main.ts) */
  arrived = 0;

  constructor(private hall: HallView, private audience: Audience) {}

  /**
   * A floor to show: its clock and its building (once per floor: never while scrubbing), turned to face the way we
   * came in. Null when the floor carries no times (an older server): the room then is the room it always was.
   */
  build(floor: Floor, yaw: number, roomY: number, nowUnix: number): TableSpot[] | null {
    const time = floor.story.time;
    const clock = floorClock(floor, time ? nowUnix - time : undefined);
    if (!clock) return null;
    this.clock = clock; this.storyTime = time ?? 0; this.yaw = yaw; this.roomY = roomY;
    const plan = this.plan = planFloor(clock);
    // room space → world: the room turned to face the way we came in (as the tower's own room is)
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const world = (x: number, z: number) => ({ x: x * c + z * s, z: -x * s + z * c });
    for (const t of plan.tables) { const w = world(t.x, t.z); t.x = w.x; t.z = w.z; for (const st of t.seats) { const q = world(st.x, st.z); st.x = q.x; st.z = q.z; st.facing += yaw; } }
    for (const p of plan.people) { const w = world(p.x, p.z); p.x = w.x; p.z = w.z; p.facing += yaw; }
    plan.yaw = yaw;
    const most = Math.max(HALL_TABLES, clock.tables.length);   // (as many as there can be: tables open while you're here)
    this.room = new RoomAt(clock); this.company = new Uint16Array(most);
    this.spots = []; this.now = []; this.looks = []; this.chats = []; this.places = []; this.lookIn = 0;
    this.settle(floor);
    this.audience.tables(most);
    this.hall.build(plan, roomY);
    return this.spots;
  }
  /** Every table of the floor has a spot (the ones that had one keep it: everybody holds these) with its comments as they are
   *  now, and everyone has a place at one. */
  private settle(floor: Floor) {
    const plan = this.plan!, c = this.clock!, had = this.places.reduce((n, l) => n + l.length, 0);
    plan.tables.forEach((t, k) => {
      if (this.spots[k]) { this.spots[k].table = floor.tables[k]; return; }
      this.spots.push({ index: k, table: floor.tables[k], pos: new THREE.Vector3(t.x, 0, t.z), radius: t.r, seats: [], bar: false });
      this.now.push({ open: false, turns: 0, last: -1, glow: 0, talking: false }); this.looks.push({ lit: 0, glow: 0, focus: 0 });
      this.chats.push(silence()); this.places.push([]);
    });
    c.people.slice(had).forEach((p, i) => this.places[p.home].push(had + i));
    // (reduced motion: everyone at once, a fade and no ripple)
    this.delays = Float32Array.from(plan.people, (p) => {
      const t = plan.tables[p.home];
      return !this.ripple || p.seated || !t ? 0 : Math.max(0, Math.min(RIPPLE_MAX, Math.hypot(p.x - t.x, p.z - t.z) * RIPPLE - (t.r + 2) * RIPPLE));
    });
  }
  /**
   * The floor with what has landed on it since (`floor`: the one we have, grown: floortime.ts), while you're in it. Its clock
   * goes on from the one we had, whoever and whatever is new gets a place (`keep`: where nobody may stand), and the room
   * stays at its moment. The caller has the stage take them in (Stage.grow), and then shows that moment again.
   */
  grow(floor: Floor, nowUnix: number, keep: { x: number; z: number; r: number }[]) {
    const plan = this.plan!, tables = plan.tables.length;
    this.clock = floorClock(floor, this.storyTime ? nowUnix - this.storyTime : undefined)!;
    growPlan(plan, this.clock, keep);
    for (const t of plan.tables.slice(tables)) this.hall.add(t);
    this.settle(floor);
    this.room = new RoomAt(this.clock); this.company.fill(0);
  }

  /** Where you stand when you come in, and with that the window you come in by: just inside the tower's glass the way you came
   *  (`yaw`), or a little either side; in an aisle, clear of every table's people, if there is one, and past nobody who's there
   *  now. (Only the tables were asked about, and all the way round: into one busy floor in ten it was through somebody's head,
   *  and into one in five right across the middle of the room.) */
  landing(yaw: number): { x: number; z: number } {
    const there = this.plan?.people.filter((_, i) => this.here(i)) ?? [];
    let best = { x: 0, z: 0 }, most = -Infinity;
    for (const way of windows(yaw).slice(0, 20)) for (const r of [5.6, 5, 4.4]) {
      const sx = Math.sin(way), sz = Math.cos(way), x = sx * r, z = sz * r;
      const aisle = (this.plan?.tables ?? []).reduce((m, t) => Math.min(m, Math.hypot(x - t.x, z - t.z) - t.foot), 0.45);
      const past = there.reduce((m, p) => { const k = Math.max(r, Math.min(R, p.x * sx + p.z * sz)); return Math.min(m, Math.hypot(p.x - sx * k, p.z - sz * k)); }, Infinity);
      const room = Math.min(aisle, (past - 0.6) * 10);
      if (room > most) { most = room; best = { x, z }; }
      if (room >= 0.45) return best;
    }
    return best;
  }

  /** where the line starts a visit: the floor's first comment (its writer at their table, the first table open) */
  get start() { return this.clock?.comments.length ? this.clock.comments[0].at : 0; }
  get end() { return this.clock?.end ?? 0; }

  /**
   * Show moment t. Everyone whose presence can differ from the moment shown last (an arrival or a departure between
   * the two) is re-derived from t itself; a long jump re-derives everyone. `now`: the scene clock (fades start then).
   */
  show(t: number, now: number) {
    const c = this.clock, room = this.room;
    if (!c || !room) return;
    const forward = t > this.t;
    this.t = t;
    let flips = 0, came = 0;
    this.looked = room.move(t, (i, on) => { this.audience.presence(i, on, now, this.delays[i]); this.company[c.people[i].home] += on ? 1 : -1; flips++; if (on && forward) came++; });
    this.flipped = flips; this.arrived = came;
    for (let k = 0; k < c.tables.length; k++) tableAt(c, k, t, this.now[k]);
    this.said = latest(c, t);
  }

  /** Per frame: the tables ease toward the moment's (a lamp warms with its first comment, brightens with each one,
   *  cools as the table goes quiet), the light follows the liveliest, the walls draw back if they're moving. */
  private lit: number[] = [];
  /** the tables the three lamps are over */
  readonly lamps: number[] = [];
  /** each table's own conversation, whose places are at it, and when they're next looked in on */
  private chats: Chat[] = [];
  private places: number[][] = [];
  private lookIn = 0;
  private free = (i: number) => this.here(i) && !this.audience.isAway(i);
  /** the tables there's talk at: the one being heard first, then the liveliest others */
  get liveliest(): readonly number[] { return this.lit; }
  /** `heard`: the table being heard: yours, or the one whoever is speaking is at, to their last word (the floor's clock
   *  has moved on to the next comment by then). -1, nobody speaking: the one the clock is at. `cut`: the picture has cut,
   *  so the lights do too. `mine`: the table you're on your feet beside (-1: none). `row`: how heated what's being said is */
  frame(now: number, dt: number, heard = -1, cut = false, mine = -1, row = 0) {
    const c = this.clock, plan = this.plan;
    if (!c || !plan) return;
    this.hall.update(now);
    const fast = cut ? 1 : 1 - Math.exp(-dt * 5), slow = cut ? 1 : 1 - Math.exp(-dt * 3);
    const first = heard >= 0 ? heard : this.said >= 0 ? c.comments[this.said].table : -1;
    for (let k = 0; k < this.looks.length; k++) {
      const l = this.looks[k], n = this.now[k];
      l.lit += ((n.open ? 1 : 0) - l.lit) * fast;
      l.glow += (n.glow - l.glow) * slow;
      l.focus += ((k === first ? 1 : 0) - l.focus) * fast;
      if (Math.abs(l.lit - (n.open ? 1 : 0)) < 0.002) l.lit = n.open ? 1 : 0;
    }
    this.hall.setTables(this.looks);
    // the room's three warm lights: over the table being heard, whoever speaks is never in the dark; then the two
    // liveliest others (ties: the floor's order)
    let a = -1, b = -1;
    for (let k = 0; k < this.now.length; k++) {
      const g = this.now[k].glow;
      if (!this.now[k].open || k === first) continue;
      if (a < 0 || g > this.now[a].glow) { b = a; a = k; } else if (b < 0 || g > this.now[b].glow) b = k;
    }
    this.lit.length = 0;
    for (const k of [first, a, b]) if (k >= 0) this.lit.push(k);
    // (and over the table you're standing at, before the liveliest: somebody you had just been listening to was left in the
    // dark, white hair and all, as soon as you got up)
    const lamps = this.lamps; lamps.length = 0;
    for (const k of [first, this.now[mine]?.open ? mine : -1, a, b]) if (k >= 0 && lamps.length < 3 && !lamps.includes(k)) lamps.push(k);
    // the other tables' own conversations move on (chatter.ts): ten times a second is plenty
    if (now >= this.lookIn || cut) {
      this.lookIn = now + 0.1;
      const at = plan.tables[first];
      for (let k = 0; k < this.chats.length; k++) {
        const t = plan.tables[k], talking = this.chatting(k), listen = k === first || (!talking && !!at && Math.hypot(t.x - at.x, t.z - at.z) < EARSHOT);
        if (chat(this.chats[k], now, this.places[k], this.free, talking, listen)) this.audience.chat(k, this.chats[k]);
      }
    }
    this.hall.light(plan, lamps, cut ? Infinity : dt, row);
  }

  /** how many are in the room, of those whose place is at each table */
  private company = new Uint16Array(0);
  /** how many are in the room */
  get people() { return this.clock ? presentAt(this.clock, this.t) : 0; }
  /** are people talking at table k (two or more in the room, and someone wrote there not long ago)? */
  chatting(k: number) { return !!this.now[k]?.talking && this.company[k] > 1; }
  /** every table's own conversation (for checks) */
  get talk(): readonly Chat[] { return this.chats; }
  /** is person i in the room at the moment shown */
  here(i: number) { return !!this.room && this.room.here[i] === 1; }
  /** the floor at the moment shown, as the line's card and a screen reader say it */
  get latest() { return this.said; }
  table(k: number) { return this.now[k]; }
  /** how table k looks right now (eased toward the moment's) */
  look(k: number) { return this.looks[k]; }
  /** where moment t is on the line (0..1) */
  u(t = this.t) { return this.clock ? uOf(this.clock, t) : 0; }

  /** Everything the room shows at the moment, as numbers (for the path-independence checks: hash it). */
  state(): FloorState {
    return { t: this.t, here: this.room ? this.room.here.slice() : new Uint8Array(0), tables: this.now.map((x) => ({ open: x.open, turns: x.turns, last: x.last })), said: this.said };
  }

  leave() { this.clock = null; this.plan = null; this.room = null; this.spots = []; this.hall.hide(); }
}
