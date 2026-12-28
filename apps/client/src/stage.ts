// The stage (CROWD_V2): who is where in a room of any size. A table keeps its chairs and a few people standing at
// its front; everyone else on the floor is in the audience, at the place the hall gave them (hall.ts), drawn by
// audience.ts at no cost per frame. Whoever is about to speak steps out of the audience at the edge of the clear lane
// round their table (or, when nobody is looking, is simply there) and walks the last metre or two to a place at the
// front; whoever has been quiet longest goes back to their place when the front is needed. Nobody ever walks
// through the crowd: the lane is always clear, by construction, so nobody gets stuck.
import * as THREE from 'three/webgpu';
import type { Crowd, Pose } from './people.ts';
import type { Audience } from './audience.ts';
import type { Interior, TableSpot } from './interior.ts';
import type { Room } from './room.ts';
import type { Floor } from './sync.ts';
import { Hall, HALL, frontPlaces, type Keep, type HallTable, type Place } from './hall.ts';
import { R } from './city.ts';
import { PLAN, frontOf, type Plan, type PlanPerson } from './building.ts';

/** people standing at a table's front when the room is laid (the rest of its crowd is in the audience) */
const FRONT_START = 4;
/** at most this many stand at a front (besides the chairs): the speaker, the one they answer, the next two, a couple
 *  who just spoke. More, and the front is a crowd again, which is the thing this replaces */
const FRONT_MAX = 6;
/** someone at a front who hasn't spoken for this long (s) goes back to their place, when the front has others */
const QUIET = 40;
/** a front's second ring (inside the lane) is only for a moment when everyone at the first has the floor */
interface Front { x: number; z: number; facing: number; who: number; ring: number }

export class Stage {
  hall: Hall | null = null;
  /** audience index of each name on the floor (the order they joined: earliest comment first) */
  ix = new Map<string, number>();
  private homes: number[] = [];
  private spots: TableSpot[] = [];
  private fronts = new Map<TableSpot, Front[]>();
  private tables: HallTable[] = [];
  /** people walking home (crowd index -> audience index) */
  private homing = new Map<number, number>();
  /** is any of somebody standing there (world) in the picture now? (main.ts: the camera's frustum) */
  seen: (p: THREE.Vector3, within?: number) => boolean = () => true;
  /** is that where you are? (nobody is given a place there) */
  yours: (x: number, z: number) => boolean = () => false;
  /** everyone on the floor (the honest count) */
  people = 0;

  constructor(private crowd: Crowd, private audience: Audience, private interior: Interior, private room: Room) {}

  /** (FLOOR_TIMELINE) the building: every table and person placed for good (building.ts); null: the room and its hall */
  plan: Plan | null = null;
  /** the glass: the tower's, or the building's */
  private R: number = R;

  /**
   * (FLOOR_TIMELINE) Lay a building's people out: everyone on the floor is in the audience, at their place in the plan
   * (a chair at their table, or a place in the rings round it), and who is in the room at a moment is the floor clock's.
   * Nobody starts in the crowd: actors are made only where the camera works (a seat taken, a speaker brought forward).
   */
  build(plan: Plan, spots: TableSpot[], roomY: number) {
    this.plan = plan; this.R = plan.R;
    this.spots = spots; this.fronts.clear(); this.homing.clear(); this.atTable = new Set(); this.hall = null;
    this.tables = [];
    this.ix.clear(); this.homes = [];
    this.audience.set(plan.people.map((p, i) => { this.ix.set(p.name, i); this.homes.push(p.home); return p.name; }), plan.people.map(asPlace));
    this.audience.group.position.y = roomY;
    this.grow();
  }
  /** Whoever and whatever the plan has that we don't (all of its tables, laid out; later, what came while you were here):
   *  the people in the audience, at their places, and each table's front: between its chairs, and a second ring inside the
   *  lane for a busy moment (inside its own lane: a building's tables are an aisle apart, so no front ever reaches another). */
  grow() {
    const plan = this.plan!;
    for (const p of plan.people.slice(this.homes.length)) { this.ix.set(p.name, this.audience.append(p.name, asPlace(p))); this.homes.push(p.home); }
    this.people = this.homes.length;
    const had = this.tables.length;
    for (const s of this.spots.slice(had)) this.tables.push({ x: s.pos.x, z: s.pos.z, r: s.radius });
    for (let k = had; k < this.tables.length; k++) {
      const t = this.tables[k], ring = frontOf(plan.tables[k]), wide = frontPlaces(this.R, { ...t, r: t.r + 0.58 }, this.tables, []);
      this.fronts.set(this.spots[k], [...ring.map((q) => ({ ...q, who: -1, ring: 0 })), ...wide.map((q) => ({ ...q, who: -1, ring: 1 }))]);
    }
  }

  /**
   * Lay the floor's people out: the room (interior.layout) has placed its tables, chairs, front standers and the bar;
   * here the front keeps its first few standers (who the crowd draws: returned), and then (fill) everyone else, every
   * commenter on the floor in the order they first commented, gets a place in the hall.
   */
  trim(spots: TableSpot[], people: { name: string; pose: Pose }[]) {
    this.spots = spots; this.fronts.clear(); this.homing.clear();
    const convo = spots.filter((s) => !s.bar);
    this.tables = convo.map((s) => ({ x: s.pos.x, z: s.pos.z, r: s.radius }));
    // the front keeps its first few standing; the rest of each table's standers go to the audience
    const atTable = this.atTable = new Set<string>();
    for (const sp of convo) {
      let standing = 0;
      sp.seats = sp.seats.filter((st) => st.seated || standing++ < FRONT_START);
      for (const st of sp.seats) atTable.add(st.name);
    }
    for (const sp of spots) if (sp.bar) for (const st of sp.seats) atTable.add(st.name);
    return people.filter((p) => atTable.has(p.name));
  }
  private atTable = new Set<string>();

  /** After the crowd is set (and the spot where you land is known, in `keep`): everyone else gets a place in the hall,
   *  and each table's front its places. */
  fill(floor: Floor, keep: Keep[], roomY: number) {
    this.plan = null; this.R = R;
    const convo = this.spots.filter((s) => !s.bar), atTable = this.atTable;
    // everyone on the floor, by their earliest comment (HN ids rise with time): the first to come stand nearest
    // (their place is near the conversation they first joined among those in the room: the floor's lower threads
    // aren't laid out, and someone who commented there first is still nearest the one here they joined)
    const first = new Map<string, { id: number; table: number; at: number }>();
    floor.tables.forEach((t) => {
      const k = convo.findIndex((s) => s.table.root === t.root);
      for (const u of t.turns) {
        const f = first.get(u.by) ?? { id: Infinity, table: -1, at: Infinity };
        if (u.id < f.id) f.id = u.id;
        if (k >= 0 && u.id < f.at) { f.at = u.id; f.table = k; }
        first.set(u.by, f);
      }
    });
    const order = [...first.entries()].sort((a, b) => a[1].id - b[1].id || (a[0] < b[0] ? -1 : 1));
    this.people = order.length;
    const names: string[] = [];
    this.homes = []; this.ix.clear();
    for (const [name, f] of order) { this.ix.set(name, names.length); names.push(name); this.homes.push(f.table); }
    // (?hall=crowd: the standing-crowd direction, prototyped for comparison: rows fill the floor, no galleries)
    const proto = typeof location !== 'undefined' && new URLSearchParams(location.search).get('hall') === 'crowd';
    // (those at a table get their place the first time they step back, nearest their table then: laid out now, they'd
    // take room the audience needs, and a floor of fifty would grow a gallery it doesn't need)
    const hall = this.hall = new Hall(R, this.tables, keep, names.length - atTable.size, proto ? { rows: 14, tiers: false } : {});
    const places = names.map((n, i) => (atTable.has(n) ? null : hall.add(this.homes[i])));
    this.audience.set(names, places);
    for (let i = 0; i < names.length; i++) if (atTable.has(names[i]) || !places[i]) this.audience.away(i, true, 0, false);
    for (let i = 0; i < names.length; i++) if (!atTable.has(names[i]) && !places[i]) this.ix.delete(names[i]);
    this.audience.group.position.y = roomY;
    this.interior.galleries(hall.used);
    // the places at each table's front: a ring at its edge, and a second one inside the lane for a busy moment
    convo.forEach((sp, k) => {
      const t = this.tables[k], ring = frontPlaces(R, t, this.tables, keep), wide = frontPlaces(R, { ...t, r: t.r + 0.58 }, this.tables, keep);
      const fr: Front[] = [...ring.map((p) => ({ ...p, who: -1, ring: 0 })), ...wide.map((p) => ({ ...p, who: -1, ring: 1 }))];
      // whoever already stands there holds the nearest place
      for (const st of sp.seats) if (!st.seated) {
        const f = nearestFree(fr, st.pos.x, st.pos.z);
        if (f) f.who = this.crowd.index(st.name);
      }
      this.fronts.set(sp, fr);
    });
  }

  /**
   * Where someone steps out of the audience (or back into it): for the standing room along the glass, just in front of
   * its rows, straight in from their place (they come out between the people in front of them); for a gallery, the edge
   * of the clear lane round the table, on their side (they came down).
   */
  private door(a: number, spot: TableSpot | undefined) {
    const home = this.audience.places[a];
    if (this.plan) {
      if (!spot) return new THREE.Vector3(home.x, 0, home.z);
      const t = spot.pos, d = Math.hypot(home.x - t.x, home.z - t.z), lane = spot.radius + PLAN.FRONT + PLAN.LANE;
      // (one of this table's own crowd: they step forward from where they stand)
      if (!home.sit && d < lane + 0.9) return new THREE.Vector3(home.x, 0, home.z);
      // (or a step or two along it, if somebody is there)
      const a0 = Math.atan2(home.z - t.z, home.x - t.x), e = lane - 0.15, at = (s: number) => { const a = a0 + ((s % 2 ? 1 : -1) * Math.ceil(s / 2) * 0.55) / e; return new THREE.Vector3(t.x + Math.cos(a) * e, 0, t.z + Math.sin(a) * e); };
      for (let s = 0; s < 7; s++) { const p = at(s); if (!this.crowd.someone(p.x, p.z)) return p; }
      return at(0);
    }
    // never among a table's chairs or the people standing at its front (whichever table: they're packed close)
    const clear = (x: number, z: number) => this.tables.every((t) => Math.hypot(x - t.x, z - t.z) > t.r + HALL.FRONT + 0.4) && Math.hypot(x, z) < R - 0.65;
    if (home.level === 0 || !spot) {
      const r = Math.hypot(home.x, home.z) || 1, inner = R - HALL.GLASS - (HALL.BAND_ROWS - 1) * HALL.ROW - 0.5;
      // from just inside the standing rows, back toward their place until clear
      for (let k = Math.min(1, inner / r); k < 1; k += 0.1 / r) if (clear(home.x * k, home.z * k)) return new THREE.Vector3(home.x * k, 0, home.z * k);
      return new THREE.Vector3(home.x, 0, home.z);
    }
    // from a gallery: the edge of the lane round the table they're going to, on their side (or the nearest clear point
    // round it, turning either way)
    const t = spot.pos, base = Math.atan2(home.z - t.z, home.x - t.x), edge = spot.radius + HALL.FRONT + HALL.LANE - 0.15;
    for (let s = 0; s <= 12; s++) {
      const a = base + (s % 2 ? 1 : -1) * Math.ceil(s / 2) * 0.26, x = t.x + Math.cos(a) * edge, z = t.z + Math.sin(a) * edge;
      if (clear(x, z)) return new THREE.Vector3(x, 0, z);
    }
    const out = new THREE.Vector3(t.x + Math.cos(base) * edge, 0, t.z + Math.sin(base) * edge), r = Math.hypot(out.x, out.z);
    if (r > R - 0.7) out.multiplyScalar((R - 0.7) / r);
    return out;
  }

  /**
   * Bring someone from the audience into the room's crowd, standing where they'll walk from (door()), or, when neither
   * their place nor that door is in view (or they come from across the hall: `far`), already at the front place they'll
   * be given. Null: not in the hall.
   */
  bring(name: string, spot: TableSpot, now: number, far = false): { i: number; from: THREE.Vector3; quiet: boolean } | null {
    const a = this.ix.get(name);
    if (a === undefined || (!this.hall && !this.plan)) return null;
    const home = this.audience.places[a], t = spot.pos, y = this.crowd.group.position.y;
    const from = this.door(a, spot);
    const quiet = far || this.clock() < this.instantUntil
      || (!this.seen(new THREE.Vector3(home.x, y + home.y, home.z)) && !this.seen(new THREE.Vector3(from.x, y, from.z)));
    // (from their own place they set off as they stood there. Turned to the table at once, over a shoulder further than a neck
    // goes, their head was somewhere else than on the copy of them they take over from)
    const facing = from.x === home.x && from.z === home.z ? home.facing : Math.atan2(t.x - from.x, t.z - from.z), turn = this.audience.placed(a) ? this.audience.headTurn(a, this.clock()) : { yaw: 0, down: 0, busy: undefined }, d = home.facing - facing;
    const i = this.crowd.show(name, { pos: from, facing, seated: false }, { ...turn, yaw: Math.atan2(Math.sin(turn.yaw + d), Math.cos(turn.yaw + d)) });
    if (i < 0) return null;
    if (!quiet) this.crowd.fadeIn(i);
    this.room.forget(i);                                      // (a slot someone else had: nothing of theirs carries over)
    this.audience.away(a, true, this.clock());                // (in the crowd they fade, however far off)
    this.homing.delete(i);
    void now;
    return { i, from, quiet };
  }

  /** (a building) Crowd person i is needed at this table, and won't be there in time on foot (or a seek cuts to them) */
  tooFar(i: number, spot: TableSpot) {
    const p = this.crowd.people[i].pose.pos;
    return !!this.plan && (this.clock() < this.instantUntil || Math.hypot(p.x - spot.pos.x, p.z - spot.pos.z) > 4.5);
  }

  /** Person i, who came with no walk, is here now: if you can see that, however far off, they fade in (from as much of
   *  them as was there) */
  appear(i: number, at: { x: number; z: number }, from = 0) {
    if (this.seen(new THREE.Vector3(at.x, this.crowd.group.position.y, at.z), Infinity)) this.crowd.fadeIn(i, from);
  }

  /** A place at the front of `spot` for crowd person i, nearest `from`: a free one, or one made free (whoever there has
   *  been quiet longest goes back to their place: a moment later, for somebody who's to be there `already`). Null: the front
   *  is full of people who all have the floor. */
  place(spot: TableSpot, from: THREE.Vector3, i: number, now: number, already = false): THREE.Vector3 | null {
    const fr = this.fronts.get(spot);
    this.homing.delete(i);
    if (!fr) return null;
    for (const f of fr) if (f.who === i) f.who = -1;
    // a full front (or a crowded one) makes room: whoever there has been quiet longest goes back to their place
    const standing = fr.reduce((n, g) => n + (g.who >= 0 ? 1 : 0), 0);
    const ours = fr.filter((g) => !this.yours(g.x, g.z)), free = already ? ours.filter((g) => !this.crowd.someone(g.x, g.z, i)) : ours;
    let f = standing < FRONT_MAX ? nearestFree(free, from.x, from.z, 0) : null;
    if (!f) {
      const worst = this.quietest(fr, now);
      if (worst) { this.sendHome(worst.who, now); if (worst.who === -1 && !already) f = worst; }
    }
    for (const g of [free, ours, fr]) f ??= nearestFree(g, from.x, from.z, 0) ?? nearestFree(g, from.x, from.z, 1);
    if (!f) return null;
    f.who = i;
    return new THREE.Vector3(f.x, 0, f.z);
  }

  /** whoever at this front has been quiet longest (and has nowhere to be) */
  private quietest(fr: Front[], now: number) {
    let worst: Front | null = null, quiet = Infinity;
    for (const g of fr) {
      if (g.who < 0) continue;
      const until = this.room.quietSince(g.who);
      if (until !== null && until < now && until < quiet) { quiet = until; worst = g; }
    }
    return worst;
  }

  /** Every frame: whoever has walked back to their place and turned round is one of the audience again. And every few
   *  seconds, anyone at a front who said their piece a while ago (and isn't due again) goes back to their place, one at a
   *  time, so a front stays the few people the conversation is about right now. */
  private tidyAt = 0;
  tidy(now: number) {
    for (const [i, a] of this.homing) {
      const p = this.crowd.people[i];
      if (p.hidden) this.homing.delete(i);
      if (p.hidden || p.walk || Math.abs(p.gait[2] + p.expr.turn) > 0.04) continue;
      this.homing.delete(i);
      this.rejoin(i, a);
    }
    if (now < this.tidyAt) return;
    this.tidyAt = now + 3;
    for (const fr of this.fronts.values()) {
      let standing = 0;
      for (const g of fr) if (g.who >= 0) standing++;
      if (standing <= 2) continue;
      const w = this.quietest(fr, now);
      if (w && now - (this.room.quietSince(w.who) ?? now) > QUIET) this.sendHome(w.who, now);
    }
  }

  /** until this moment (scene clock) whoever steps forward is simply there: you've just landed, or a seek goes to them
   *  (TIMELINE) */
  instantUntil = -1;

  /**
   * A table's front as of a moment (TIMELINE: a seek): everyone standing there who isn't in `keep` (who says this
   * comment, the next two, the one answered) is back in their place, with no walk.
   */
  reset(spot: TableSpot, keep: Set<string>) {
    const fr = this.fronts.get(spot);
    if (!fr) return;
    for (const f of fr) {
      if (f.who < 0) continue;
      const p = this.crowd.people[f.who];
      if (!p || keep.has(p.name)) continue;
      const a = this.ix.get(p.name);
      const i = f.who;
      this.room.leave(i);
      f.who = -1;
      this.homing.delete(i);
      if (a !== undefined && this.ensurePlace(a)) this.rejoin(i, a); else this.crowd.hide(i);
    }
  }

  /** Crowd person i is one of the audience again (a: their place there takes over), their head turned as they had it. If
   *  that isn't just as they are (they've been kept from it, or stepped aside for you, or the hands of either are up), one
   *  fades into the other; and whose hour is up has nobody to take over from them: they fade. */
  rejoin(i: number, a: number) {
    const { way, down } = this.crowd.headWay(i), now = this.clock(), off = this.elsewhere(i, a, now);
    this.audience.turnedFrom(a, way, down, now);
    this.audience.away(a, false, now, off);
    this.crowd.hide(i, off || !this.audience.present(a));
  }
  /** Is anything of crowd person i somewhere else than on the audience's copy of them (a)? Their head by 3 cm, or an elbow, a
   *  hand, a knee or a foot by 6. (With both at rest it's 5 at the most. But people change how they stand now and then: the
   *  crowd's arms are mixed from the two ways, and an actor's worked out from where the hand has got to. On its way from under
   *  their chin, the elbow of one is 20 cm from the other's, and was there from one frame to the next) */
  private elsewhere(i: number, a: number, now: number) {
    const there = this.audience.headAt(a, this.head2), to = this.audience.limbs(a, now);
    there.y += this.audience.group.position.y;
    return this.crowd.headPos(i, this.head1).distanceTo(there) > 0.03 || this.crowd.limbs(i).some((p, k) => Math.hypot(p[0] - to[k][0], p[1] - to[k][1], p[2] - to[k][2]) > 0.06);
  }
  private head1 = new THREE.Vector3();
  private head2 = new THREE.Vector3();

  /** Person i (crowd) leaves wherever they stand at a front (they're going somewhere else). */
  free(i: number) { for (const fr of this.fronts.values()) for (const f of fr) if (f.who === i) f.who = -1; }

  /** Someone new on the floor (they came by the lift: their first comment here just landed) gets a place in the hall,
   *  near the table they spoke at, for when they step back. Their audience index. */
  private join(name: string, near: THREE.Vector3) {
    if (!this.hall) return undefined;
    let home = -1, bd = Infinity;
    this.tables.forEach((t, k) => { const d = Math.hypot(t.x - near.x, t.z - near.z); if (d < bd) { bd = d; home = k; } });
    const place = this.hall.add(home);
    if (!place) return undefined;
    const a = this.audience.append(name, place);
    this.ix.set(name, a); this.people++;
    if (this.hall.used > this.interior.galleryCount) this.interior.galleries(this.hall.used);
    this.audience.away(a, true, 0, false);                 // (they're at a table now: their place waits for them)
    return a;
  }

  /** Someone who has been at a table since the room was laid out has no place yet: theirs now, nearest that table (a
   *  gallery more if the hall is full). False only past MAX_TIERS. Whoever goes into the audience goes through here. */
  ensurePlace(a: number) {
    if (this.audience.placed(a)) return true;
    const place = this.hall?.add(this.homes[a] ?? -1);
    if (!place) return false;
    this.audience.place(a, place);
    if (this.hall!.used > this.interior.galleryCount) this.interior.galleries(this.hall!.used);
    return true;
  }

  /**
   * (FLOOR_TIMELINE) Someone whose place is at this table (a chair, or the one who stands at a high table) says their piece
   * from it: an actor takes over where the audience had them, as much of them as had come in by then (no walk to the
   * front, no empty chair). Their crowd index; null: not theirs. `far`: they were somewhere else till now.
   */
  seat(name: string, spot: TableSpot, far = false): number | null {
    const a = this.ix.get(name), p = a === undefined ? undefined : this.plan?.people[a];
    if (a === undefined || !p?.own || p.home !== spot.index || (this.audience.isAway(a) && !far)) return null;
    const now = this.clock(), here = far ? 0 : this.audience.visible(a, now);
    const i = this.crowd.show(name, { pos: new THREE.Vector3(p.x, 0, p.z), facing: p.facing, seated: p.seated }, this.audience.headTurn(a, now));
    if (i < 0) return null;
    this.room.forget(i);
    this.homing.delete(i);
    const off = this.elsewhere(i, a, now);
    if (off || here < 1) this.appear(i, p, off ? 0 : here);
    this.audience.away(a, true, now, off);
    spot.seats.push({ name, pos: this.crowd.people[i].pose.pos, facing: p.facing, seated: p.seated });
    return i;
  }

  /** Crowd person i walks back toward their place in the audience, and takes it again (they fade back in there). */
  sendHome(i: number, now: number) {
    const p = this.crowd.people[i];
    if (!p || p.hidden) return;                          // (gone already, or somewhere else since)
    const a = this.ix.get(p.name) ?? this.join(p.name, p.pose.pos);
    if (a === undefined) return;
    if (!this.ensurePlace(a)) return;                    // (past MAX_TIERS: they stay where they are)
    // (at their own place at the table, where they spoke from: the audience has them there again, with no walk)
    const at = this.audience.places[a];
    // (whatever they were doing is over: still down as speaking, they were busy when called back, and as on their way
    // somewhere, never there)
    this.room.forget(i);
    if (this.plan?.people[a]?.own && Math.hypot(at.x - p.pose.pos.x, at.z - p.pose.pos.z) < 0.35) {
      this.room.leave(i); this.free(i); this.homing.delete(i);
      this.rejoin(i, a);
      return;
    }
    const pos = p.pose.pos.clone();
    this.room.leave(i);
    this.free(i);
    const home = this.audience.places[a];
    const sp = this.spots.find((s) => !s.bar && Math.hypot(s.pos.x - pos.x, s.pos.z - pos.z) < s.radius + HALL.FRONT + HALL.LANE);
    const to = this.door(a, sp), back = Math.hypot(home.x - to.x, home.z - to.z) < 0.05;
    this.homing.set(i, a);
    this.crowd.walkTo(i, this.room.route(pos, to), back ? home.facing : Math.atan2(home.x - to.x, home.z - to.z), () => {
      // (all the way back: they turn round to the table first (tidy()), as people do. Gone as they got there, still with
      // their back to it, they dissolved into themselves facing the other way)
      if (back || this.homing.get(i) !== a) return;
      this.homing.delete(i);
      this.rejoin(i, a);
    }, 1.1);
    void now;
  }
  clock: () => number = () => 0;

  /** where someone's head is (world), acting or in the audience; null if they're not in the room */
  headOf(name: string, out: THREE.Vector3): THREE.Vector3 | null {
    const i = this.crowd.index(name), a = this.ix.get(name);
    if (i >= 0) return this.crowd.headPos(i, out);
    if (a === undefined || !this.audience.present(a)) return null;
    this.audience.headAt(a, out).y += this.audience.group.position.y;
    return out;
  }
  /** which way someone in the audience would have their head turned now, from the way crowd person i faces */
  turnOf(i: number) {
    const p = this.crowd.people[i], a = p && this.ix.get(p.name);
    if (a === undefined || !this.audience.placed(a)) return null;
    const t = this.audience.headTurn(a, this.clock()), d = this.audience.places[a].facing - p.pose.facing;
    return { yaw: Math.atan2(Math.sin(t.yaw + d), Math.cos(t.yaw + d)), down: t.down };
  }

  /** where crowd person i's audience place is (world), for a glance home */
  placeOf(name: string) { const a = this.ix.get(name); return a === undefined ? null : this.audience.places[a]; }
}

/** someone's place in a building, as the audience has it (the plan is in world space: turned to face the way we came in) */
const asPlace = (p: PlanPerson): Place => ({ x: p.x, z: p.z, y: 0, level: 0, facing: p.facing, sit: p.seated, table: p.home });

function nearestFree(fr: Front[], x: number, z: number, ring = 0) {
  let best: Front | null = null, bd = Infinity;
  for (const f of fr) { if (f.who !== -1 || f.ring !== ring) continue; const d = Math.hypot(f.x - x, f.z - z); if (d < bd) { bd = d; best = f; } }
  return best;
}
