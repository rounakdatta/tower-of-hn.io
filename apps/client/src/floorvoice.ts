// The floor's narration on foot (FLOOR_TIMELINE): every comment on the floor, one voice at a time, in the order they
// were written, each said at its own table by whoever wrote it (they step forward to the table's front), heard from
// where that table is in the hall. It keeps the floor's clock: while a comment is said, the room's moment glides from
// it toward the next one, so what you see keeps time with what you hear (people come and go, tables light up as their
// comments land). Let the line go anywhere and it plays from the comment there; sit down and the director takes your
// table, on the same clock.
//
// Its way of fetching and scheduling is the mixer's (mixer.ts), for one sequence that moves between tables: the next
// few comments' words fetched and decoded ahead, or asked of the server while the ones before them are said (a voice takes
// five to ten seconds to make; asked for when it was due, it always came just after it had been given up on). One that
// still hasn't come is waited for briefly, then passed (its table still lights: it was written): the hall is never quiet
// for long (pace.ts: goOn).
import * as THREE from 'three/webgpu';
import type { LiveSync, Sidecar, Turn, Floor } from './sync.ts';
import { emoGain, type AudioEngine } from './audio.ts';
import type { TableSpot } from './interior.ts';
import type { Room } from './room.ts';
import type { Stage } from './stage.ts';
import { Performer, RISE_LEAD, Stirs, tone, type Line, type Stir } from './performer.ts';
import { BEAT, BREATH, HUSH, MORE, goOn, lineEnd, pause, rises, skipTo, startAt, talking } from './pace.ts';
import { relax, restingSmile, type Crowd } from './people.ts';
import { saidAfter, saidBefore, type FloorClock, type Strand } from './floortime.ts';

/** seconds of audio scheduled ahead */
const LEAD = 1.0;
/** comments fetched and decoded, or asked for, ahead of the one playing */
const AHEAD = 3;
/** as many voices as the server takes in one ask */
const ASKS = 4;
/** hearing one person, hours can pass between two things they said: the room drifts on by this much of the clock (s) while
 *  they speak, and is simply there for the next one (else a whole evening would race by behind them) */
const DRIFT = 600;
/** after their comment, a speaker stays at the table's front this long (s), unless they speak again */
const LINGER = 7;
/** you're still up to date with this many comments to hear, if they have all landed since you caught up */
const BEHIND = 4;
/** the newest comment that can be heard is one of this many: a lively floor's last few have no voice yet */
const NEWEST = 12;

/** a comment's words, decoded (`path`: the voicing they're from) */
interface Ready { side: Sidecar; bufs: AudioBuffer[]; path: string }
interface Said extends Line { src: AudioScheduledSourceNode; i: number; spot: TableSpot }

export class FloorVoice {
  private c: FloorClock | null = null;
  private floor: Floor | null = null;
  private spots: TableSpot[] = [];
  private turnOf = new Map<number, Turn>();
  /** the next comment to schedule (an index into the clock's comments) */
  private k = 0;
  private done = 0;
  private cursor = 0;
  private sched: Said[] = [];
  private ready = new Map<number, Ready>();
  /** the comments whose words are kept decoded (by id): the next few, no more (a minute of voice is 6 MB) */
  private wanted = new Set<number>();
  private loading = new Set<string>();
  private perfs = new Map<TableSpot, Performer>();
  /** when the server was last asked for a comment's voice (by id, s) */
  private asked = new Map<number, number>();
  private stage = '';
  private waitFrom = 0;
  /** since when it's been this comment, whatever of it (its voice; and then that, on its way here) */
  private dryFrom = 0;
  /** speakers at a front, and when they last finished (they go home LINGER after) */
  private fronts = new Map<number, number>();
  /** whoever is being let go, since when: back in the audience once they're at their ease */
  private leaving = new Map<number, number>();
  /** (main.ts) the table you're sitting at: who's acting there is the director's */
  seat: () => TableSpot | null = () => null;
  private tmp = new THREE.Vector3();
  playing = false;
  paused = false;
  /** where you're looking from: whoever speaks turns out a little toward you */
  lens: THREE.Vector3 | null = null;
  /** where the narration was started (a comment index): the clock before its first word */
  private from = 0;
  /** only these comments (one person's, heard round the floor); null: everything said */
  only: Strand | null = null;
  /** the comment that's said after comment i (not one that has been already, since you caught up: `said`) */
  private after(i: number) { do i = saidAfter(this.c!, i, this.only); while (this.said.has(i)); return i; }

  constructor(private sync: LiveSync, private audio: AudioEngine, private crowd: Crowd, private room: Room, private stageOf: () => Stage) {}

  /** The floor to narrate (its clock and its tables), and the comment to start from: its first few comments' words are
   *  fetched, or asked for, from here on (on the way in: a voice takes longer to make than the flight). `stay`: as for stop(). */
  open(floor: Floor, c: FloorClock, spots: TableSpot[], from: number, stay: number[] = []) {
    this.stop(stay);
    this.floor = floor; this.c = c; this.spots = spots;
    // (the spots' tables, not the floor's: they carry every voice that has landed since the building was made)
    this.turnOf.clear();
    for (const sp of spots) for (const u of sp.table.turns) this.turnOf.set(u.id, u);
    for (const t of floor.tables) for (const u of t.turns) if (!this.turnOf.has(u.id)) this.turnOf.set(u.id, u);
    this.spans = []; this.announced = -1; this.unsaid = 0; this.fresh = Infinity; this.said.clear(); this.top = -1; this.stirs.again();
    this.from = this.unheard = this.after(Math.max(0, Math.min(c.comments.length, from)) - 1);
    this.goTo(this.from);
  }
  /** ...and narrate it. */
  start(floor: Floor, c: FloorClock, spots: TableSpot[], from: number, stay: number[] = []) {
    this.open(floor, c, spots, from, stay);
    // (a pause anywhere, at a table or here, suspended the sound: what starts now is heard)
    if (!document.hidden) this.audio.wake();
    this.cursor = this.audio.now() + 0.05;
    this.playing = c.comments.length > 0;
  }

  /** ...or nothing: you've heard all there is, and what comes after it is said as it does. */
  rest(floor: Floor, c: FloorClock, spots: TableSpot[]) { this.open(floor, c, spots, c.comments.length); this.over = true; }
  /** (a drag that came to nothing) what you've heard of the newest, and what's still to be, as it was */
  get heard() { return { unheard: this.unheard, fresh: this.fresh, top: this.top, said: [...this.said] }; }
  set heard(x) { this.unheard = x.unheard; this.fresh = x.fresh; this.top = x.top; this.said = new Set(x.said); }

  /** Whoever was at the table you've just got up from: at their ease, there a little longer, and then back too. (What
   *  they had still to say there is off: they're free to be called to another) */
  linger(who: number[]) { for (const i of who) { relax(this.crowd.target(i)!); this.room.forget(i); this.fronts.set(i, this.audio.now()); } }
  /** Everybody acting, but `stay`, is one of the audience again: at their ease first, as it is. (Swapped for their place
   *  there at once, in the middle of a word, they jumped: a mouth shut, a hand down and a head round in one frame.) */
  letGo(stay: number[] = []) {
    const now = this.audio.now(), was = new Map(this.leaving);
    // (nobody is still leaving who isn't here: those of a floor you had left were looked for among the next one's)
    this.fronts.clear(); this.leaving.clear();
    for (const i of this.crowd.shown()) {
      if (stay.includes(i)) continue;
      if (this.crowd.isWalking(i)) { this.stageOf().sendHome(i, now); continue; }
      if (!was.has(i)) this.room.forget(i);
      this.leaving.set(i, was.get(i) ?? now);
    }
  }
  /** Voices that landed since (comment id → its voicing): the comments still to come play them. */
  voices(v: Map<number, Turn['v']>) {
    for (const [id, x] of v) {
      const u = this.turnOf.get(id), w = u && x && (!u.v || u.v[0] !== x[0]) ? { ...u, v: x } : null;
      if (!w) continue;
      this.turnOf.set(id, w);
      if (this.wanted.has(id)) this.load(w);              // (one of the next few: here by the time it's due)
    }
    this.more();
  }
  /** The floor has more on it (`c`: its clock now, everything that was there where it was; the spots have the new comments
   *  already): they're heard when their time comes, or now, if there was nothing left to say. */
  grow(floor: Floor, c: FloorClock) {
    if (!this.c) return;
    const n = this.c.comments.length;
    this.floor = floor; this.c = c;
    for (const sp of this.spots) for (const u of sp.table.turns) if (!this.turnOf.has(u.id)) this.turnOf.set(u.id, u);
    // (the last of those you chose is being said: what's next is the next of them, not whatever anybody has said since)
    if (this.only && this.k >= n) this.k = this.after(n - 1);
    this.more();
    if (this.playing) this.prefetch();
  }
  /** everything there was to say has been said */
  over = false;
  /** the first of the comments passed over since the last one said: they had no voice yet. (Since you caught up: the first of them
   *  that hasn't been said, whatever has been after it) */
  private unheard = 0;
  /** you caught up with the floor before this comment (it, and what's after it, had no voice then, or hadn't been written): its
   *  writer comes in at once, and is waited for */
  private fresh = Infinity;
  /** ...and those that have been said since. Voices come when they come, not in the order people wrote: whoever is gone on without
   *  is heard when theirs does. (They were forgotten with the next one said: on a busy evening, four of the ten who had just
   *  written were never heard, under "New comments are said as they land") */
  private said = new Set<number>();
  /** ...and the last of them the room has been at: it doesn't go back in time for somebody who's late */
  private top = -1;
  /** the first of those gone on without that has its voice now (`k`: nobody) */
  private get late() { let i = this.unheard; while (i < this.k && (this.said.has(i) || !this.voiced(i))) i++; return i; }
  /** You're up to date: nothing after what's being said can be heard yet, or only what has found its voice since you caught up;
   *  and what does next is said next. */
  get live() {
    if (this.over) return true;
    if (!this.playing || this.at + 1 < this.fresh) return false;
    let n = 0;
    for (let i = this.fresh; i < this.c!.comments.length; i++) if (i !== this.at && this.voiced(i) && !this.said.has(i)) n++;
    return n <= BEHIND;
  }
  /** The newest comment that can be heard; the last one, if none of the last few can. */
  get newest() {
    const n = this.c?.comments.length ?? 0;
    for (let k = n - 1; k >= 0 && k >= n - NEWEST; k--) if (this.voiced(k)) return k;
    return n - 1;
  }
  /** At the end of the floor, and there's something to say after all: a comment has landed, or the voice of one that had none. */
  private more() {
    const c = this.c;
    if (!this.over || !c || !this.sync.play('live')) return;
    const k = this.late;
    if (k >= c.comments.length) return;
    this.over = false; this.playing = true;
    this.cursor = Math.max(this.cursor, this.audio.now() + 0.05);
    this.goTo(k);
  }

  /** what's being said or, with nobody speaking, lined up to be */
  private get line() { return this.current() ?? this.sched.find((s) => s.start > this.audio.now()); }
  /** ...or the comment that's next (the floor's length: there's none) */
  get due() { return this.line?.i ?? this.k; }
  /** comment i can be heard: it has a voice */
  voiced(i: number) { return !!this.turnOf.get(this.c?.comments[i]?.id ?? -1)?.v; }
  /** Where a skip goes, on (1) or back (-1), of what's being heard (pace.ts). -1, or the floor's length: there's nothing that way. */
  skipTo(by: 1 | -1): number {
    if (!this.c) return -1;
    const now = this.audio.now(), at = this.due, s0 = this.spans.find((x) => x.i === at)?.s0 ?? Infinity;
    return skipTo(by, at, this.c.comments.length, now >= s0 ? now - s0 : null, !!this.line, (i) => this.after(i), (i) => saidBefore(i, this.only), (i) => this.voiced(i));
  }
  /** On to comment k, in the middle of whatever is being said: whoever was saying it leaves it there, as if that had been all. */
  hop(k: number) {
    if (!this.c) return;
    const now = this.audio.now(), was = this.due;
    if (this.paused) this.togglePause();
    // (and is free to be called to another table: whoever had the next thing to say too, somewhere else, was held to the end of
    // what they'd been cut off in, and their voice came from a table they weren't at)
    for (const s of this.sched) { try { s.src.stop(); } catch { /* done */ } const i = this.room.who(s.turn.by); this.room.cutOff(i, now); if (this.fronts.has(i)) this.fronts.set(i, now); }
    this.sched = []; this.spans = []; this.announced = -1; this.stirs.again(); this.callOff();
    this.over = false; this.playing = true;
    // (on: that's enough of them, and only of them. Back: it's all said again from there)
    if (k > was) this.said.add(was); else if (k < was) { this.top = -1; for (const i of this.said) if (i >= k) this.said.delete(i); }
    this.unheard = this.unheard < this.fresh ? k : Math.min(this.unheard, k);
    this.from = k; this.cursor = now + 0.05;
    this.goTo(k);
  }

  /** Stop at once: every scheduled word, every performance; and whoever was acting (but `stay`) is let go. */
  stop(stay: number[] = []) {
    // (a pause of ours suspended the sound: whatever plays next, here or at a table or on the tower, has it back)
    if (this.paused) { this.paused = false; this.audio.ctx?.resume().catch(() => {}); }
    for (const s of this.sched) { try { s.src.stop(); } catch { /* done */ } }
    this.sched = []; this.callOff();
    for (const p of this.perfs.values()) p.reset();
    this.perfs.clear();
    this.letGo(stay);
    this.playing = this.over = false;
  }

  /** The moment on the floor's clock that goes with what's being said: the comment's own moment, gliding toward the
   *  next comment's as it's said (and held just short of it until that one starts). Before a word: where it started. */
  time(): number {
    const c = this.c;
    if (!c || !c.comments.length) return 0;
    const now = this.audio.now(), at = (i: number) => c.comments[Math.min(c.comments.length - 1, i)].at;
    let span: { i: number; s0: number; s1: number; partial: boolean } | null = null;
    for (const x of this.spans) if (x.s0 <= now && (!span || x.s0 >= span.s0)) span = x;
    const last = Math.max(this.announced, this.top), lead = last >= 0 ? at(last) : -Infinity;
    if (!span) return Math.max(at(this.from), lead);
    const to = this.after(span.i), soon = to < c.comments.length ? at(to) : c.end, next = this.only ? Math.min(soon, at(span.i) + DRIFT) : soon;
    const f = Math.min(span.partial ? 0.5 : 1, Math.max(0, (now - span.s0) / Math.max(0.5, span.s1 - span.s0)));
    // (the next comment, once it's on its way, has happened: the room is at its moment until it's said)
    return Math.max(lead, Math.min(next - 0.001, at(span.i) + f * (next - at(span.i))));
  }
  /** the comment whose moment the room has moved to (about to be said, or being said), and who hears of it */
  private announced = -1;
  onComment: (i: number) => void = () => {};
  /** the floor's last comment has been said */
  onEnd: () => void = () => {};
  /** it's getting heated at a table: whoever is about to speak there is getting to their feet, or leaning in on their hands,
   *  and their palms come down on the wood now (`strong`: 0..1) */
  onRow: (spot: TableSpot, strong: number) => void = () => {};
  /** the palms still to come down: when (audio time), and how to call off what would be heard of it */
  private palms: { spot: TableSpot; at: number; strong: number; off: (() => void)[] }[] = [];
  /** (gone on, or away) Nobody is getting up after all. Skipped in the last second before somebody did, their chair scraped
   *  back twice: for the words that were called off, and again for them said. */
  private callOff() { for (const p of this.palms) for (const off of p.off) off(); this.palms = []; }
  /** what's being said stirs the room (performer.ts: Stirs) */
  onStir: (what: Stir, spot: TableSpot) => void = () => {};
  private stirs = new Stirs();
  /** each comment said lately: when its words start and end (audio time) */
  private spans: { i: number; s0: number; s1: number; partial: boolean }[] = [];

  /** (main.ts, the camera following) how soon it can have whoever speaks next, at a table, in the picture (s from now), the
   *  words before theirs being over in `left` s. 0: it isn't following, or it's there already */
  sight: (spot: TableSpot, left: number) => number = () => 0;
  /** The comment that's next (its table, and its writer as an actor, -1 if not one yet), once what's being said now has
   *  less than `lead` s to go: the camera sets off for it, so it's there as it starts. Null: nothing's next yet. */
  ahead(lead: number): { spot: TableSpot; who: number; turn: Turn } | null {
    const c = this.c, a = this.announced;
    if (!c || a < 0 || !this.playing) return null;
    const now = this.audio.now();
    let end = -Infinity;
    for (const s of this.sched) {
      if (s.i === a && s.start <= now) return null;     // (being said already: current() has it)
      if (s.i !== a) end = Math.max(end, s.end);
    }
    if (end - now > lead) return null;
    const said = c.comments[a], spot = this.spots[said.table], turn = this.turnOf.get(said.id);
    // (somebody still at another table: the camera looks to where they'll be, not back at where they are)
    return spot && turn ? { spot, who: this.room.whoFor(spot, turn.by), turn } : null;
  }

  /** what's being said right now (for the caption), or null */
  current(): (Line & { spot: TableSpot; i: number }) | null {
    return talking(this.sched, this.audio.now());
  }
  /** Is crowd person i here to speak: their words, or the rest of them, still to come, or only just said (LINGER)? */
  holds(i: number) { return this.fronts.has(i) || this.sched.some((s) => s.who === i) || (this.playing && this.done > 0 && this.c?.comments[this.k]?.by === this.crowd.people[i]?.name); }
  /** the comment index being said (or about to be) */
  get at() { return this.current()?.i ?? (this.announced >= 0 ? this.announced : this.k); }
  /** (tests) comments whose words are in memory, decoded */
  get held() { return this.ready.size; }
  /** comments passed over since the start: they had no voice to say them with */
  unsaid = 0;
  /** Whose words are being waited for, long enough to wonder (null: nobody's): somebody you asked to hear, or who has just
   *  come in with a new comment, that has no voice yet; or whoever is in the middle of one the rest of which is on its way. */
  get awaited(): string | null {
    if (!this.playing || this.paused || !(this.done || (this.announced === this.k && /^(voice|load)/.test(this.stage))) || this.audio.now() - Math.max(this.dryFrom, this.cursor) < 0.7) return null;
    return this.c!.comments[this.k]?.by ?? null;
  }

  /** Everyone again: what's being said is finished, and the floor goes on from there. */
  everyone() {
    if (!this.only) return;
    this.only = null;
    const a = this.announced;
    // (a comment half fetched goes on; one announced and not started yet is said, its moment being the room's already)
    if (a >= 0 && !this.done) this.k = this.sched.some((s) => s.i === a) || this.spans.some((x) => x.i === a) ? a + 1 : a;
    this.prefetch();
  }

  togglePause() {
    this.paused = !this.paused;
    const ctx = this.audio.ctx;
    if (this.paused) ctx?.suspend(); else ctx?.resume().catch(() => {});
  }

  update(now: number, dt: number) {
    const c = this.c;
    if (!c || !this.floor) return;
    this.sched = this.sched.filter((s) => s.end > now - 0.25);
    if (this.playing && !this.paused) this.feed(now);
    this.join(now);
    while (this.palms.length && now >= this.palms[0].at) { const p = this.palms.shift()!; this.onRow(p.spot, p.strong); }
    // each table someone is speaking at acts it (mouths, hands, someone on their feet)
    for (const [spot, perf] of this.perfs) {
      const lines = this.sched.filter((s) => s.spot === spot), cur = talking(lines, now);
      perf.animate(lines, cur, now, dt, { onCamera: cur?.who, cam: this.lens ?? undefined });
      const what = cur && this.stirs.due(cur.turn.id, perf.plan(cur, lines), now);
      if (what) this.onStir(what, spot);
      if (!lines.length && !this.speakingAt(spot)) { perf.reset(); this.perfs.delete(spot); }
    }
    // speakers who have had their say go back to their places (not while they're due again)
    for (const [i, until] of this.fronts) {
      if (this.crowd.isHidden(i)) { this.fronts.delete(i); continue; }   // (gone from there: the slot may be somebody else's next)
      // (until then they're one of the audience again: they listen as it does, so nothing jumps when they are)
      if (now > until + 0.3 && !this.sched.some((s) => s.who === i) && !this.crowd.isWalking(i)) this.heed(i);
      if (now - until < LINGER || this.sched.some((s) => s.who === i)) continue;
      this.fronts.delete(i);
      this.stageOf().sendHome(i, now);
    }
    for (const [i, since] of this.leaving) {
      // (gone; or wanted after all, here or at the table you've sat down at)
      if (this.crowd.isHidden(i) || this.fronts.has(i) || (this.seat() && this.room.bound(i) === this.seat())) { this.leaving.delete(i); continue; }
      this.heed(i);
      if (!this.crowd.still(i) && now - since < 3) continue;
      this.leaving.delete(i);
      this.stageOf().sendHome(i, now);
    }
  }

  /** Someone who was still coming in when their words were lined up (their first comment: they walk in with it) says them
   *  from the moment they're here. They used to stand there with their mouth shut while the table spoke for them. */
  private join(now: number) {
    const s = this.sched.find((x) => x.who < 0);
    if (!s || this.room.callOver(s.turn.by, s.spot, now) !== 'here') return;
    const i = this.room.who(s.turn.by);
    if (i < 0) return;
    let end = now;
    for (const x of this.sched) if (x.i === s.i) { x.who = i; end = Math.max(end, x.end); }
    this.perfs.get(s.spot)?.plans.delete(s.turn.id);     // (made with nobody in it)
    this.room.speaking(i, end); this.fronts.set(i, end);
  }

  private heed(i: number) {
    const t = this.crowd.target(i), g = this.stageOf().turnOf(i);
    if (!t || !g) return;
    relax(t); t.yaw = g.yaw; t.nod = g.down / 0.35; t.smile = restingSmile(this.crowd.people[i].look.phase);
  }
  private speakingAt(spot: TableSpot) { return this.sched.some((s) => s.spot === spot); }

  /** Keep the next comment scheduled: fetch it, bring its writer to its table, line its words up. */
  private feed(now: number) {
    const c = this.c!;
    if (this.cursor - now > LEAD) return;
    if (!this.done && this.unheard >= this.fresh && this.late < this.k) this.goTo(this.late);
    if (this.k >= c.comments.length) { if (!this.sched.length && this.playing) { this.playing = false; this.over = true; this.onEnd(); } return; }
    const said = c.comments[this.k], turn = this.turnOf.get(said.id), spot = this.spots[said.table];
    if (!turn || !spot) { this.next(); return; }
    if (!turn.v) {
      this.ask();
      // (the room and the camera go to them, and wait there; not to one after another, once voices have stopped coming)
      if (this.only || (this.k >= this.fresh && this.sync.coming)) this.announce(said.i);
      // (one person's words, and the last there are to hear, are waited for one by one: there's nobody to go on to)
      const n = c.comments.length, quiet = now - this.cursor;
      const to = this.only ? n : goOn(this.k, n, quiet, this.sync.coming, (i) => this.after(i), (i) => !!this.turnOf.get(c.comments[i].id)?.v);
      if (to === n && this.waited(`voice:${turn.id}`, now) > (this.only || this.sync.coming ? MORE : BEAT)) { this.sync.coming = false; this.pass(); }
      else if (to >= 0 && to < n) { if (quiet > HUSH) this.sync.coming = false; this.pass(to); }
      return;
    }
    const r = this.load(turn);
    if (!r) { if (this.waited(`load:${turn.id}`, now) > 12) this.drop(); return; }
    // (its moment comes first: the room moves to it, so whoever writes it is in the room to say it)
    this.announce(said.i);
    const here = this.room.callOver(turn.by, spot, now);
    if ((here === 'coming' || here === 'busy') && !this.done) {
      const w = this.waited(`call:${turn.id}`, now);
      if (w > 20) { this.drop(); return; }
      if (w < (here === 'coming' ? 0.8 : 2)) return;    // (cue: they speak as they come, from the table)
    }
    if (r.side.clips.length <= this.done) {
      if (!r.side.partial) { this.next(); return; }
      this.ask();
      if (this.waited(`more:${turn.id}`, now) > MORE) this.next();
      return;
    }
    this.stage = '';
    const i = here === 'here' ? this.room.who(turn.by) : -1;
    const perf = this.perfs.get(spot) ?? this.perfs.set(spot, new Performer(this.crowd, spot, (n) => (spot.seats.some((st) => st.name === n) ? this.crowd.index(n) : -1), () => {}, (n, v) => this.stageOf().headOf(n, v))).get(spot)!;
    const gain = emoGain(r.side.emotion, r.side.intensity);
    // (an answer at the same table comes as answers do: pace.ts. Anywhere else, a breath; longer if the camera is crossing
    // the hall to this one: it has them in the picture as they start. The hall isn't quiet for more than three seconds)
    const before = this.sched[this.sched.length - 1], left = this.cursor - now;
    const gap = this.done || !before ? 0 : before.spot === spot && turn.replyTo === before.turn.id
      ? pause(tone(r.side), tone(before.side), { base: turn.gapMs / 1000, answers: true, same: turn.by === before.turn.by, last: before.clip, mine: r.side.clips[0].d, id: turn.id })
      : Math.max(0.45, Math.min(3, this.sight(spot, left) - left));
    let t = startAt(this.cursor, gap, now);
    r.side.clips.forEach((clip, k) => {
      if (k < this.done) return;
      const pos = i >= 0 ? this.crowd.headPos(i, this.tmp) : this.tmp.set(spot.pos.x, this.crowd.group.position.y + 1.2, spot.pos.z);
      // (the floor's one voice: heard across the hall, from where it is)
      const src = this.audio.voice(r.bufs[k], t, pos, this.sync.url(clip.u), gain, { hrtf: true, ref: 3.5, rolloff: 0.7 });
      this.sched.push({ clip, side: r.side, turn, start: t, end: lineEnd(t, clip.d, k, r.side.clips.length, !!r.side.partial), who: i, src, i: said.i, spot });
      t += clip.d + BREATH;
    });
    // (someone still walking over is at the front too, as far as going home goes)
    const at = i >= 0 ? i : this.room.who(turn.by);
    // (and nobody calls them away; but somebody who isn't on their way here yet is still to be called)
    if (at >= 0) { if (here !== 'busy') this.room.speaking(at, t); this.fronts.set(at, t); }
    const line = this.sched.find((x) => x.i === said.i), first = line?.start ?? t, feel = tone(r.side);
    if (line && !this.done && i >= 0 && rises(feel)) {
      // (as at a table: the chair scrapes back, and both palms come down on the wood)
      const p = this.crowd.people[i].pose.pos, y = this.crowd.group.position.y, up = first - RISE_LEAD;
      const off = [this.audio.sfxAt('thump', { x: spot.pos.x, y: y + 0.76, z: spot.pos.z }, up + 0.3)];
      if (perf.plan(line, this.sched).stand) off.push(this.audio.sfxAt('chair', { x: p.x, y: y + 0.4, z: p.z }, up + 0.05));
      this.palms.push({ spot, at: up + 0.3, strong: feel.I, off });
    }
    const sp = this.spans.find((x) => x.i === said.i);
    if (sp) { sp.s1 = t; sp.partial = !!r.side.partial; } else this.spans.push({ i: said.i, s0: first, s1: t, partial: !!r.side.partial });
    if (this.spans.length > 8) this.spans.shift();
    this.cursor = Math.max(this.cursor, t);
    if (r.side.partial) { this.done = r.side.clips.length; return; }
    this.next();
  }

  private announce(i: number) { if (this.announced !== i) { this.announced = i; if (i >= this.fresh) this.top = Math.max(this.top, i); this.onComment(i); } }
  private goTo(k: number) {
    this.k = k; this.done = 0; this.stage = '';
    // (none of the last few can be heard yet: the last of them all is gone to, and seen to be waited for. On one floor in five Live
    // was a silence at the table you happened to be at, and nothing to say whose)
    const last = this.newest;
    if (!this.only && this.sync.play('live') && k >= last) this.fresh = Math.min(this.fresh, this.voiced(last) ? last + 1 : Math.max(0, last));
    this.prefetch();
  }
  /** this one has been said: on to the next */
  private next() {
    const since = this.k >= this.fresh;
    if (since) this.said.add(this.k);
    this.goTo(this.after(this.k));
    if (!since) this.unheard = this.k; else while (this.said.has(this.unheard)) this.unheard++;
  }
  /** on to comment `to`, without the ones up to it: they had no voice */
  private pass(to = this.after(this.k)) {
    for (let k = this.k; k < to; k = this.after(k)) this.unsaid++;
    this.goTo(to);
  }
  /** ...or this one, for good: it has a voice, and can't be heard */
  private drop() { const k = this.k; this.pass(); this.said.add(k); }

  /** the next few comments' words, fetched and decoded (or asked for) while this one plays */
  private prefetch() { this.keepFrom(this.k, AHEAD); this.ask(); }
  /** (scrubbing) comment k is where the finger rests: its words and the next one's, ready for a release there */
  prefetchAt(k: number) { this.keepFrom(Math.max(0, k), 2); }
  /** `many` comments' words from k on, and nobody else's: every place a finger has rested was still in memory */
  private keepFrom(from: number, many: number) {
    const c = this.c, turns: Turn[] = [];
    if (!c) return;
    for (let k = from, n = 0; k < c.comments.length && n < many; k = this.after(k), n++) { const u = this.turnOf.get(c.comments[k].id); if (u) turns.push(u); }
    this.wanted = new Set(turns.map((u) => u.id));
    for (const id of this.ready.keys()) if (!this.wanted.has(id)) { this.ready.delete(id); this.loading.delete(this.turnOf.get(id)?.v?.[0] ?? ''); }
    for (const u of turns) if (u.v) this.load(u);
  }
  /** what we know of comment k's words right now (fetched): for the line's card */
  snippet(k: number): string | null {
    const id = this.c?.comments[k]?.id;
    return (id !== undefined && this.kept.get(id)?.clips.map((x) => x.t).join(' ')) || null;
  }
  /** comment k's first words and who says them, if they're here already (the caption on a release, at once) */
  first(k: number): { who: string; text: string; side: Sidecar } | null {
    const id = this.c?.comments[k]?.id, side = id === undefined ? undefined : this.kept.get(id), clip = side?.clips[0];
    return clip ? { who: clip.who, text: clip.t, side: side! } : null;
  }
  /** (the card's words outlive the playing: a few dozen sidecars, kept by id) */
  private kept = new Map<number, Sidecar>();

  private waited(stage: string, now: number) {
    // (its voice has landed: the dots over them went out, and came back for a blink before they spoke)
    if (this.stage !== stage) { if (!this.stage.startsWith('voice')) this.dryFrom = now; this.stage = stage; this.waitFrom = now; }
    return now - this.waitFrom;
  }

  private load(turn: Turn): Ready | null {
    const r = this.ready.get(turn.id), path = turn.v![0];
    this.wanted.add(turn.id);
    // (first words, and the rest has landed: fetched now, while they're said, not when they run out)
    if (r && (!r.side.partial || r.path === path)) return r;
    if (!this.loading.has(path)) {
      this.loading.add(path);
      const keep = (y: Omit<Ready, 'path'>) => {
        const have = this.ready.get(turn.id), x = { ...y, path };
        if (this.wanted.has(turn.id) && (!have || x.side.clips.length >= have.side.clips.length)) this.ready.set(turn.id, x);
        this.kept.set(turn.id, x.side);
        if (this.kept.size > 48) this.kept.delete(this.kept.keys().next().value!);
      };
      this.sync.sidecar(path)
        .then(async (side) => {
          const loads = side.clips.map((cl) => this.audio.load(this.sync.url(cl.u)));
          if (!this.sync.play('stream') || loads.length < 2) return keep({ side, bufs: await Promise.all(loads) });
          const bufs: AudioBuffer[] = [];
          for (let k = 0; k < loads.length; k++) {
            try { bufs.push(await loads[k]); } catch (e) {
              if (k) keep({ side: { ...side, clips: side.clips.slice(0, k), partial: false }, bufs: bufs.slice() });
              throw e;
            }
            keep({ side: k < loads.length - 1 ? { ...side, clips: side.clips.slice(0, k + 1), partial: true } : side, bufs: bufs.slice() });
          }
        })
        .catch(() => { /* asked again when wanted again */ })
        // (one nobody was waiting for any more was let go as it came: wanted after all, it's fetched again at once)
        .finally(() => setTimeout(() => this.loading.delete(path), this.wanted.has(turn.id) ? 3000 : 0));
    }
    return r ?? null;
  }

  /** Ask the server for the next few comments' voices, those that have none (or only their first words) yet, in the order
   *  they'll be said: once each, and again every 30 s while they're still wanted. The ones gone past since aren't: nobody
   *  waits for them now, and they'd be voiced before the one that is waited for. (Since you caught up, somebody does: they come
   *  straight after it) */
  private ask() {
    const c = this.c!, on: number[] = [], late: number[] = [], t = performance.now() / 1000;
    for (let k = this.k; k < c.comments.length && on.length < AHEAD; k = this.after(k)) on.push(k);
    if (this.unheard >= this.fresh) for (let k = this.unheard; k < this.k; k++) if (!this.said.has(k)) late.push(k);
    const want = [...on.slice(0, 1), ...late, ...on.slice(1)].flatMap((k) => { const u = this.turnOf.get(c.comments[k].id); return u && (!u.v || /\.p\d+\.json$/.test(u.v[0])) ? u.id : []; }), next = want.slice(0, ASKS);
    if (!next.some((id) => t - (this.asked.get(id) ?? -1e9) > 30)) return;
    const at = (when: number) => { for (const id of next) this.asked.set(id, when); }, passed = [...this.asked.keys()].filter((id) => !want.includes(id)).slice(-6);
    this.asked.clear(); at(t);
    // (refused, the server starting or busy: again in 5 s)
    void this.sync.wantNext(this.floor!.story.id, next, passed).then((ok) => { if (!ok) at(t - 25); });
  }
}
