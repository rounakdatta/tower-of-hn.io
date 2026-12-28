// The director: plays a table as a scene. The audio clock is the master clock;
// lips, faces, gestures, subtitles and camera cuts all read from it.
import * as THREE from 'three/webgpu';
import type { LiveSync, Floor, Sidecar, Clip, Turn } from './sync.ts';
import { emoGain, type AudioEngine } from './audio.ts';
import type { Crowd } from './people.ts';
import { FACE, Stirs, tone, RISE_LEAD, Performer, type Plan, type Stir } from './performer.ts';
import { BEAT, BREATH, HUSH, LOOK, MORE, floorLeft, goOn, lineEnd, pause, rises, skipTo, talking } from './pace.ts';
import { sayer } from './caption.ts';
export { FACE };
import type { TableSpot } from './interior.ts';
import { DARK, type Rig } from './rig.ts';
import { FLOOR_H } from './city.ts';
import { ROOM } from './world.ts';
import type { UI } from './ui.ts';
import type { Room } from './room.ts';
import type { Audience } from './audience.ts';
import { HALL } from './hall.ts';

/** a table's clear lane ends this far from its edge: past it, the audience (hall.ts) */
const HALL_LANE_EDGE = HALL.FRONT + HALL.LANE - 0.1;
/** how the camera gets to a shot */
type How = 'cut' | 'glide' | 'dip';

/** How a speaker's face sits for each delivery (the voice moves it from there, syllable by syllable). */

interface Subject { i: number; head: THREE.Vector3; face?: THREE.Vector3; w: number }
/** distance from point c to segment ab, and where along ab (0..1) it is closest */
function segPoint(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): [number, number] {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((c.x - a.x) * abx + (c.y - a.y) * aby + (c.z - a.z) * abz) / (abx * abx + aby * aby + abz * abz || 1)));
  return [Math.hypot(a.x + abx * t - c.x, a.y + aby * t - c.y, a.z + abz * t - c.z), t];
}
/** distance between segment ab and segment (cx,cy,cz)-(dx,dy,dz), and where along ab it is closest (Ericson 5.1.9) */
function segSeg(a: THREE.Vector3, b: THREE.Vector3, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number): [number, number] {
  const d1x = b.x - a.x, d1y = b.y - a.y, d1z = b.z - a.z, d2x = dx - cx, d2y = dy - cy, d2z = dz - cz;
  const rx = a.x - cx, ry = a.y - cy, rz = a.z - cz;
  const A = d1x * d1x + d1y * d1y + d1z * d1z, E = d2x * d2x + d2y * d2y + d2z * d2z, F = d2x * rx + d2y * ry + d2z * rz;
  const C = d1x * rx + d1y * ry + d1z * rz, B = d1x * d2x + d1y * d2y + d1z * d2z, den = A * E - B * B;
  const cl = (x: number) => Math.max(0, Math.min(1, x));
  let s = den > 1e-9 ? cl((B * F - C * E) / den) : 0, t = E > 1e-9 ? (B * s + F) / E : 0;
  if (t < 0) { t = 0; s = cl(-C / A); } else if (t > 1) { t = 1; s = cl((B - C) / A); }
  return [Math.hypot(a.x + d1x * s - cx - d2x * t, a.y + d1y * s - cy - d2y * t, a.z + d1z * s - cz - d2z * t), s];
}

const NO_PLANS = new Map<number, Plan>();
/** how long the camera takes to glide round to a table from beside it (s) */
const GLIDE = 2.2;
/** how long before the first word of somebody who gets up to say it the picture is on them (s) */
const BEFORE_RISE = 1.05;
/** the camera and what it looks at have to go this far for a cut (m): any less, and the picture only twitches */
const TWITCH = 0.3;
interface Scheduled { clip: Clip; side: Sidecar; turn: Turn; start: number; end: number; who: number; src: AudioScheduledSourceNode }

export class Director {
  floor: Floor | null = null;
  spot: TableSpot | null = null;
  private roomY = 0;
  private turnIdx = 0;
  private cursor = 0;
  private sched: Scheduled[] = [];
  private loading = new Map<string, Promise<{ side: Sidecar; bufs: AudioBuffer[] } | null>>();
  /** clips of turns[turnIdx] already scheduled: a long comment that is still being voiced plays as it arrives */
  private clipsDone = 0;
  private partialId = 0;
  private ready = new Map<number, { side: Sidecar; bufs: AudioBuffer[] }>();
  private asked = new Map<string, number>();       // want key -> when we last asked (demand lapses server-side; renew it)
  private current: Scheduled | null = null;
  private shotUntil = 0;
  private reactionAt = 0;
  /** how this table's people act what's said (shared with every other table in earshot: performer.ts) */
  private perf: Performer | null = null;
  private get plans(): Map<number, Plan> { return this.perf?.plans ?? NO_PLANS; }
  private heroAt = 0;
  private heroWho = -1;
  private heroA = -1;
  private staged = new Set<number>();
  /** when the present shot began */
  private cutAt = 0;
  private clockNow = 0;
  private flip = 0;
  private flipSide = false;
  /** exposure for the current shot: stopped down when the lens looks up at someone standing under a lamp */
  exposure = 1;
  /** 0..1: how heated the table is right now (the frame closes in) */
  get tension() { return this.perf?.tension ?? 0; }
  /** what the camera is doing, for vibe tests */
  shot = '';
  pushChair: (chair: number, k: number) => void = () => {};
  /** the head of someone who isn't acting (performer.ts) */
  where: (name: string, out: THREE.Vector3) => THREE.Vector3 | null = () => null;
  playing = false;
  /** play the opener, then jump to this comment (deep links) */
  jumpTo = 0;
  /** demos: comments to leave out (?skip=id,id) */
  skipIds = new Set<number>();
  paused = false;
  others: { pos: THREE.Vector3; turns: Turn[] }[] = [];      // other tables on this floor, for the murmur
  private murmurAt = 0;
  onNewReply: (by: string) => void = () => {};
  /** you (your HN name), so your own line is marked; a speaker's name tapped in the subtitles */
  isMe: (name: string) => boolean = () => false;
  onWho: (name: string, turn?: number) => void = () => {};
  /** someone at this table looks at a point for a while (whoever you're answering, at you) */
  glanceAt(name: string, at: THREE.Vector3, secs: number) {
    const i = this.ix(name);
    if (i >= 0 && this.perf) this.perf.glance(i, at, this.audio.now() + secs);
  }
  /** the room's choreography: speakers walk over to this table before they speak (one person per commenter) */
  room: Room | null = null;
  /** CROWD_V2: everyone else in the room (their heads turn to the speaker, reactions ripple through them, and no shot
   *  is ever taken from inside them) */
  audience: Audience | null = null;
  /** CROWD_V2: galleries above the room (the wide shot looks up at them) */
  galleries = () => 0;
  /** the mixer plays the other tables for real: no random murmur on top */
  ambient = false;
  /** the turn the table has got to */
  get turnAt() { return this.turnIdx; }
  /** what's being said at this table right now (for its lamp) */
  get line() { return this.current; }
  /** what's been said at this table (ids): handed back to the room when we stand up */
  get said() { return this.spot ? this.spot.table.turns.slice(0, this.turnIdx).map((u) => u.id) : []; }
  /** comments that arrived live at this table, said next (ids, in the order they came) */
  private breaking: number[] = [];
  onEnd: () => void = () => {};
  /** (FLOOR_TIMELINE) where a turn of this spot's is on the server's floor now: [its table, its place there] ([-1, -1]:
   *  gone); null: the floor as the director has it */
  live: ((spot: TableSpot, turn: Turn) => [number, number]) | null = null;
  /** a turn is about to be said here (its words are ready): FLOOR_TIMELINE moves the room to its moment */
  onTurnAhead: (turn: Turn) => void = () => {};
  /** (FLOOR_TIMELINE) who isn't in the room yet and will be when these are said (by their place in the audience) */
  due: (turns: Turn[]) => ((i: number) => boolean) | undefined = () => undefined;

  constructor(private sync: LiveSync, private audio: AudioEngine, private crowd: Crowd, private rig: Rig, private ui: UI) {}

  /** Play a table from turn `from` (where the room had got to while we stood there). `easing`: as for stop(). */
  start(floor: Floor, spot: TableSpot, roomY: number, now: number, from = 0, easing: number[] = []) {
    this.stop(easing);
    this.floor = floor; this.spot = spot; this.roomY = roomY;
    // a table starts unpaused: if a pause had suspended the sound (Space, then N), it comes back with it
    if (this.paused) this.audio.wake();
    this.sync.coming = true;            // (the people you sit down with are worth one wait, whatever came of the last)
    this.turnIdx = Math.max(0, Math.min(from, spot.table.turns.length)); this.playing = true; this.paused = false; this.clipsDone = 0; this.waitSince = 0; this.callingSince = 0; this.breaking = [];
    this.perf?.reset();
    this.perf = new Performer(this.crowd, spot, (n) => this.ix(n), (c, k) => this.pushChair(c, k), (n, v) => this.where(n, v));
    // (a look at a listener that was due at the last table came up here, on top of the view of this one)
    this.heroAt = 0; this.reactionAt = 0; this.staged.clear(); this.stirs.again(); this.turnStart.clear();
    // let the establishing shot breathe (quick: the first voice comes in under the shot, so sitting down is answered at once)
    this.cursor = this.audio.now() + (this.sync.play('quick') ? 0.6 : 1.6);
    for (const s of spot.seats) { const i = this.ix(s.name); if (i >= 0) this.crowd.active.add(i); }
    // (from beside it the camera glides round to it. From across the hall it went that way too, for two seconds at head
    // height through everybody between, the table in the picture only as it got there: that's a cut, as the screen dips
    // dark; and so is any of them under reduced motion, which is the same place, no travel)
    this.wide(now, !this.crowd.calm && this.rig.pos.distanceTo(this.center()) < 4.5 ? 'glide' : 'dip');
    this.shotUntil = now + 2.6;
    this.prefetch();
  }

  /** `easing`: people somebody else looks after from here, who aren't to be calm at once */
  stop(easing: number[] = []) {
    for (const s of this.sched) { try { s.src.stop(); } catch { /* already done */ } }
    this.sched = []; this.current = null; this.playing = false;
    this.glances = []; this.events = []; this.callOff();
    this.rig.drop();                                     // (a cut that was waiting for the dark: the camera is someone else's)
    // only this table's people: the other tables in earshot are acting for themselves now
    this.crowd.settle(this.spot ? this.spot.seats.map((s) => this.ix(s.name)).filter((i) => i >= 0 && !easing.includes(i)) : []);
    this.perf?.reset();
    this.ui.subtitle(null); this.ui.placard(null); this.ui.code(null); this.ui.waiting(null);
  }

  /** (FLOOR_TIMELINE) Voices that landed for this table's comments (comment id → its voicing), in a building: its
   *  turns keep their order (the order written) and pick up the new audio. */
  voices(v: Map<number, Turn['v']>) {
    if (!this.spot) return;
    let changed = false;
    const turns = this.spot.table.turns.map((u) => { const x = v.get(u.id); if (!x || (u.v && u.v[0] === x[0])) return u; changed = true; return { ...u, v: x }; });
    if (!changed) return;
    this.spot.table = { ...this.spot.table, turns };
    this.prefetch();
  }

  /** (FLOOR_TIMELINE) More has been said at this table (its spot has it already, after the rest). */
  grew(more: readonly Turn[]) { for (const u of more) this.onNewReply(u.by); this.prefetch(); }
  /** A newer snapshot of this floor arrived (new turns, or audio became ready). */
  refresh(floor: Floor) {
    if (!this.spot || !this.floor) return;
    this.floor = floor;
    if (this.spot.tableOf) {                         // the bar: one remark from each of several tables
      for (const u of this.spot.table.turns) {
        const ti = this.spot.tableOf.get(u.id);
        const fresh = ti !== undefined ? floor.tables[ti]?.turns.find((x) => x.id === u.id) : undefined;
        if (fresh?.v) u.v = fresh.v;
      }
      this.prefetch();
      return;
    }
    const t = floor.tables.find((x) => x.root === this.spot!.table.root);
    if (!t) return;
    // our order: what we've played (as we played it), the comment in progress, comments that arrived live (said
    // next, as in a real room, in the order they came), then the rest in the thread's order. Taking the server's
    // order instead replayed comments when a late reply landed above them.
    const prev = this.spot.table.turns, playedList = prev.slice(0, this.turnIdx);
    const playedIds = new Set(playedList.map((u) => u.id)), known = new Set(prev.map((u) => u.id));
    const byId = new Map(t.turns.map((u) => [u.id, u]));
    for (const u of t.turns) if (!known.has(u.id)) { this.onNewReply(u.by); this.breaking.push(u.id); }
    const current = this.clipsDone ? byId.get(this.partialId) : undefined;
    if (this.clipsDone && !current) this.clipsDone = 0;
    const head = playedList.map((u) => byId.get(u.id) ?? u);
    const live = this.breaking.map((id) => byId.get(id)).filter((u): u is Turn => !!u && !playedIds.has(u.id) && u !== current);
    const liveIds = new Set(live.map((u) => u.id));
    const rest = t.turns.filter((u) => !playedIds.has(u.id) && !liveIds.has(u.id) && u !== current);
    this.spot.table = { ...t, turns: [...head, ...(current ? [current] : []), ...live, ...rest] };
    this.spot.index = floor.tables.indexOf(t);         // HN reorders threads: asks for voicing must name this one
    this.turnIdx = head.length;
    this.breaking = this.breaking.filter((id) => byId.has(id) && !playedIds.has(id));
    this.prefetch();
  }

  private load(turn: Turn) {
    if (!turn.v) return null;
    const path = turn.v[0];                       // a comment still being voiced gets a new path per clip
    let p = this.loading.get(path);
    if (!p) {
      this.loadingId.set(path, turn.id);
      p = this.sync.sidecar(path).then(async (side) => {
        const loads = side.clips.map((c) => this.audio.load(this.sync.url(c.u)));
        const keep = (r: { side: Sidecar; bufs: AudioBuffer[] }) => {
          const have = this.ready.get(turn.id);
          if (!have || r.side.clips.length >= have.side.clips.length) this.ready.set(turn.id, r);
          return r;
        };
        if (this.sync.play('stream') && loads.length > 1) {
          // stream: playable from its first clip, as a comment still being voiced is; the rest join in order as they
          // decode (milliseconds each, long before the clip before them ends)
          const bufs: AudioBuffer[] = [];
          let r = { side, bufs };
          for (let k = 0; k < loads.length; k++) {
            try { bufs.push(await loads[k]); } catch (e) {
              // a clip that won't come: the comment ends on what was said (as when its last clip failed to voice),
              // rather than the table waiting 30 s in silence for the rest; a later retry can still bring it whole
              if (k) keep({ side: { ...side, clips: side.clips.slice(0, k), partial: false }, bufs: bufs.slice() });
              throw e;
            }
            r = keep({ side: k < loads.length - 1 ? { ...side, clips: side.clips.slice(0, k + 1), partial: true } : side, bufs: bufs.slice() });
          }
          return r;
        }
        return keep({ side, bufs: await Promise.all(loads) });
      }).catch(() => { setTimeout(() => this.loading.delete(path), 5000); return null; });   // retry, but not every frame
      this.loading.set(path, p);
    }
    return p;
  }

  /** Fetch and decode the next few turns while the current one plays; ask for voicing where missing. */
  private prefetch() {
    if (!this.spot || !this.floor) return;
    const turns = this.spot.table.turns;
    for (let k = this.turnIdx; k < Math.min(turns.length, this.turnIdx + 4); k++) {
      const t = turns[k];
      if (this.skipIds.has(t.id)) continue;
      if (t.v) this.load(t);
      // not voiced yet, or still arriving clip by clip: ask, and keep asking (demand lapses server-side unless renewed)
      if (!t.v || /\.p\d+\.json$/.test(t.v[0])) {
        // (FLOOR_TIMELINE: the building keeps its own table order; the server's, where it's asked, may have moved on)
        const live = this.live?.(this.spot, t);
        const server = live ? live[1] : this.floor.tables[this.spot.index]?.turns.findIndex((u) => u.id === t.id) ?? -1;
        const ti = live ? live[0] : this.spot.tableOf?.get(t.id) ?? this.spot.index, from = this.spot.tableOf ? 0 : Math.max(0, server);
        if (ti < 0) continue;
        const key = `${this.floor.story.id}:${ti}:${from}`, last = this.asked.get(key) ?? -1e9, nowS = performance.now() / 1000;
        if (nowS - last > 30) {
          this.asked.set(key, nowS);
          // refused (the server is starting, or busy): ask again in ~5 s rather than 30
          this.sync.want(this.floor.story.id, ti, from).then((ok) => { if (!ok) this.asked.set(key, performance.now() / 1000 - 25); });
        }
      }
    }
  }

  private glances: { i: number; from: number; until: number; at: THREE.Vector3 }[] = [];
  private events: { at: number; fn: () => void }[] = [];
  private later(at: number, fn: () => void) { this.events.push({ at, fn }); }
  /** the chair and the palms of whoever is getting up: how to call them off (the words they go with aren't said after all) */
  private noises: (() => void)[] = [];
  private callOff() { for (const off of this.noises) off(); this.noises = []; }
  private waitSince = 0;
  private callingSince = 0;
  /** person index for a name, if they're at this table (one person per commenter; people come and go) */
  private ix(name: string) {
    if (!this.spot?.seats.some((s) => s.name === name)) return -1;
    return this.crowd.index(name);
  }

  private personFor(name: string, fallback: string) {
    const i = this.ix(name);
    return i >= 0 ? i : this.ix(fallback);
  }

  /** what a decoded comment is for: its turn (so the ones far behind or ahead can be let go) */
  private loadingId = new Map<string, number>();
  private prunedAt = -1;
  /** Let go of decoded audio away from where we are: a few turns back (gaps, glances), a few ahead (prefetch). */
  private prune() {
    if (!this.spot || this.prunedAt === this.turnIdx) return;
    this.prunedAt = this.turnIdx;
    const keep = new Set(this.spot.table.turns.slice(Math.max(0, this.turnIdx - 3), this.turnIdx + 8).map((u) => u.id));
    for (const id of this.ready.keys()) if (!keep.has(id)) this.ready.delete(id);
    for (const [path, id] of this.loadingId) if (!keep.has(id)) { this.loading.delete(path); this.loadingId.delete(path); }
  }

  private scheduleAhead(now: number) {
    if (!this.spot || this.paused) return;
    this.prune();
    const turns = this.spot.table.turns;
    const at = this.audio.now();
    while (this.cursor - at < 2.5 && this.turnIdx < turns.length) {
      const turn = turns[this.turnIdx];
      if (this.skipIds.has(turn.id)) { this.turnIdx++; this.clipsDone = 0; continue; }
      const r = this.ready.get(turn.id);
      // voicing finished with nothing more to say (its last clip failed, or it had none): the turn is over
      if (r && !r.side.partial && r.side.clips.length <= this.clipsDone) {
        this.clipsDone = 0; this.turnIdx++; this.waitSince = 0; this.ui.waiting(null);
        continue;
      }
      if (!r || r.side.clips.length <= this.clipsDone) {
        this.prefetch();
        if (this.cursor < at) {             // we've run dry: show who we're waiting for
          // (the first you sat down to hear, and their own place is at another table: they come over, as whoever is next does
          // while somebody speaks. It was twelve seconds of silence, and nobody to look at)
          if (!this.clipsDone && this.room && !this.spot.bar && this.sync.play('cue')) this.bring(turn.by, at, at + 1);
          const i = this.ix(turn.by);
          this.ui.waiting(i >= 0 ? this.crowd.headPos(i) : null);
          if (!this.waitSince) this.waitSince = now;
          const quiet = now - this.waitSince, on = this.turnIdx + 1, n = turns.length;
          let to = -1;
          // the rest of a comment never came; its words are slow to arrive, and somebody else's are here (or won't arrive);
          // or it has no voice yet, and somebody further on has. If nobody has, each is waited for: the first for as long as
          // a voice can take, and once none came, a beat (the table used to be silent for ever)
          if (this.clipsDone) { if (quiet > MORE) to = on; }
          else if (turn.v) { if (quiet > MORE || (quiet > 4 && turns.slice(on, on + 3).some((u) => this.ready.has(u.id)))) to = on; }
          else {
            to = goOn(this.turnIdx, n, quiet, this.sync.coming, (i) => i + 1, (i) => !!turns[i].v && !this.skipIds.has(turns[i].id));
            if (to === n) to = quiet > (this.sync.coming ? MORE : BEAT) ? on : -1;
          }
          if (to >= 0) {
            if (quiet > HUSH) this.sync.coming = false;
            this.turnIdx = to; this.clipsDone = 0; this.waitSince = 0; this.ui.waiting(null);
            continue;
          }
        }
        return;
      }
      this.waitSince = 0;
      this.ui.waiting(null);
      const fresh = this.clipsDone === 0;
      if (fresh) {
        // audio voiced while HN still showed a placeholder ([delayed]): the real text is being re-voiced; skip it meanwhile
        if (r.side.clips.length === 1 && !r.side.partial && /^\s*\[(delayed|flagged|dead|deleted|removed)\]\s*$/i.test(r.side.clips[0].t)) {
          const live = this.live?.(this.spot, turn);
          if (this.floor && !this.spot.tableOf && (!live || live[0] >= 0)) this.sync.want(this.floor.story.id, live ? live[0] : this.spot.index, live ? Math.max(0, live[1]) : this.turnIdx);
          this.turnIdx++;
          continue;
        }
        // (FLOOR_TIMELINE) the comment's moment comes first: the room moves to it, so its writer is in the room to say it
        this.onTurnAhead(turn);
        // whoever is about to talk comes to the table first (from another table, or out of the lift): the
        // table waits for them, the camera holding the room
        if (this.room && !this.spot.bar) {
          const here = this.room.callOver(turn.by, this.spot, at);
          if (here === 'coming' || here === 'busy') {
            // (its own timer: waitSince is reset every frame the audio is ready, which kept this escape from firing)
            if (!this.callingSince) this.callingSince = now;
            if (now - this.callingSince > 30) { this.turnIdx++; this.callingSince = 0; continue; }   // they never came
            // cue: the table never sits in silence for long: someone on their way starts talking as they come (a
            // beat after), someone busy at another table after two seconds; the voice comes from the table
            if (!this.sync.play('cue') || now - this.callingSince < (here === 'coming' ? 0.8 : 2)) return;
          }
          this.callingSince = 0;
        }
      }
      let t = fresh ? Math.max(this.cursor + (this.sched.length ? this.gapFor(turn, r.side) : 0), at + 0.08) : Math.max(this.cursor + BREATH, at + 0.08);
      if (fresh) this.turnStart.set(turn.id, t);
      r.side.clips.forEach((clip, k) => {
        if (k < this.clipsDone) return;
        const who = this.personFor(clip.who, turn.by);
        const pos = who >= 0 ? this.crowd.headPos(who) : new THREE.Vector3(this.spot!.pos.x, this.roomY + 1.1, this.spot!.pos.z);
        const src = this.audio.voice(r.bufs[k], t, pos, this.sync.url(clip.u), emoGain(r.side.emotion, r.side.intensity));
        this.sched.push({ clip, side: r.side, turn, start: t, end: lineEnd(t, clip.d, k, r.side.clips.length, !!r.side.partial), who, src });
        t += clip.d + (k < r.side.clips.length - 1 ? BREATH : 0);
      });
      this.cursor = Math.max(this.cursor, t);
      // nobody calls them away mid-sentence (nor sends them home as they get here, if they began on the way over)
      if (this.room) { const sp = this.room.who(turn.by); if (sp >= 0 && (this.ix(turn.by) >= 0 || this.room.callOver(turn.by, this.spot, at) === 'coming')) this.room.speaking(sp, t); }
      // cue: whoever speaks next comes over now, while this is said, not when their turn has come
      if (fresh && this.room && !this.spot.bar && this.sync.play('cue')) {
        let until = t;
        for (const u of turns.slice(this.turnIdx + 1, this.turnIdx + 3)) {
          until += (u.v?.[1] ?? 10) + 1;
          if (u.by === turn.by || this.skipIds.has(u.id)) continue;
          this.bring(u.by, at, until);
        }
      }
      if (r.side.partial) { this.clipsDone = r.side.clips.length; this.partialId = turn.id; continue; }   // the rest is on its way
      this.clipsDone = 0;
      this.turnIdx++;
      // a deep link into the middle of a long table: the opener for context, then straight to that reply
      if (this.jumpTo && this.turnIdx === 1) {
        const k = turns.findIndex((u) => u.id === this.jumpTo);
        if (k > 1) this.turnIdx = k;
        this.jumpTo = 0;
      }
      this.prefetch();
    }
    if (this.turnIdx >= turns.length && at > this.cursor + 1.2 && this.sched.every((s) => s.end < at)) {
      this.playing = false;
      this.onEnd();
    }
  }

  /** Theirs is the next word here: they come over. Once here or on their way, no other table calls them away till then (they'd
   *  walk off, and back); someone still busy elsewhere is left free to come when they're done. */
  private bring(name: string, at: number, until: number) {
    const coming = this.room!.callOver(name, this.spot!, at), i = this.room!.who(name);
    if (i >= 0 && (coming === 'here' || coming === 'coming')) this.room!.speaking(i, until);
  }

  /** Every few seconds another table's real conversation drifts across the room. */
  private murmur(at: number) {
    if (at < this.murmurAt || !this.others.length) return;
    this.murmurAt = at + 4 + Math.random() * 5;
    const o = this.others[Math.floor(Math.random() * this.others.length)];
    if (Math.random() < 0.3) this.audio.sfxAt('clink', { x: o.pos.x, y: this.roomY + 0.8, z: o.pos.z }, at + 1 + Math.random() * 2);
    const voiced = o.turns.filter((t) => t.v);
    if (!voiced.length) return;
    const t = voiced[Math.floor(Math.random() * voiced.length)];
    this.sync.sidecar(t.v![0]).then((side) => {
      const c = side.clips[Math.floor(Math.random() * side.clips.length)];
      return this.audio.load(this.sync.url(c.u)).then((b) => this.audio.murmur(b, this.audio.now() + 0.05, { x: o.pos.x, y: this.roomY + 1.1, z: o.pos.z }));
    }).catch(() => {});
  }

  update(now: number, dt: number) {
    if (!this.spot || !this.playing) return;
    this.clockNow = now;
    this.scheduleAhead(now);
    if (!this.paused && !this.ambient) this.murmur(this.audio.now());
    const at = this.audio.now();
    this.sched = this.sched.filter((s) => s.end > at - 0.5);
    this.join(at);
    this.stage(at, now);
    const cur = talking(this.sched, at);
    if (cur !== this.current) {
      this.current = cur;
      if (cur) this.onClip(cur, now);
      else this.ui.subtitle(null);
    }
    const stirred = cur && this.audience ? this.stirs.due(cur.turn.id, this.perf!.plan(cur, this.sched), at) : null;
    if (stirred) this.onStir(stirred, this.spot);
    // whoever speaks in the next few turns, and how: if they're about to push back, they already doubt it
    const upcoming = new Map<number, string>();
    for (let k = this.turnIdx; k < Math.min(this.turnIdx + 3, this.spot.table.turns.length); k++) {
      const t = this.spot.table.turns[k], r = this.ready.get(t.id), i = this.ix(t.by);
      if (r && i >= 0 && !upcoming.has(i)) upcoming.set(i, tone(r.side).ST);
    }
    this.perf!.animate(this.sched, cur, at, dt, { upcoming, onCamera: this.onCamera, cam: this.rig.pos });
    this.perf!.chairs();
    this.glancing(now);
    // how long the picture can stay with whoever is speaking: gone to for their last word, somebody was a face that flashed by
    const left = cur ? this.left(cur, at) : 0;
    if (this.heroAt && now > this.heroAt) {
      this.heroAt = 0;
      // (a "No!" is over by now, and what somebody else says to it has begun. But whoever begins by quoting somebody at the table
      // has them say it, and is on their feet all the same: the one to look at)
      const quoted = !!cur && cur.who !== this.heroWho && this.ix(cur.turn.by) === this.heroWho;
      if (cur && cur.who !== this.heroWho && !quoted) { if (left > LOOK) this.speakerShot(cur.who); return; }
      if (left > LOOK || quoted) this.hero(this.heroWho, this.heroA);
      // after a few seconds of the speaker on their feet, the one on the receiving end
      this.reactionAt = cur && cur.end - at > 5 ? now + 2.8 : 0;
      return;
    }
    // a cutaway to a listener in the middle of a long clip, then back
    if (cur && this.reactionAt && now > this.reactionAt) {
      this.reactionAt = 0;
      const listeners = this.spot.seats.map((s) => this.ix(s.name)).filter((i) => i >= 0 && i !== cur.who);
      if (listeners.length) {
        const replyTo = cur.turn.replyTo ? this.perf!.authorOf(cur.turn.replyTo) : undefined;
        const li = replyTo !== undefined && listeners.includes(replyTo) ? replyTo : listeners[Math.floor(Math.random() * listeners.length)];
        const standing = this.crowd.people[cur.who]?.expr.stand > 0.5;
        if (standing) this.overShoulder(cur.who, li, -0.22, 0.92);   // looking down at them, past the shoulder of the one standing over them
        else this.single(li);
        this.shotUntil = now + 2.2;
      }
    } else if (cur && this.shotUntil && now > this.shotUntil && left > LOOK) {
      this.shotUntil = 0;
      const p = this.plans.get(cur.turn.id);
      this.speakerShot(cur.who, !!p?.gesture && at - p.start < p.gestureLen);
    } else if (cur && this.clear && this.onCamera === cur.who && now - this.cutAt > 1) {
      // somebody new took the chair in front of the lens, or got up there: the back of their head was half the picture, and
      // whoever was speaking behind it. Another angle (once: a shot that was never clear is the best there is), but not two
      // cuts on top of each other: the next one may be due any moment
      this.behind = this.covered(cur.who, this.rig.pos) ? this.behind + dt : 0;
      const due = Math.min(left, cur.end - at, (this.heroAt || Infinity) - now, (this.reactionAt || Infinity) - now);
      if (this.behind > 0.3 && due > LOOK) this.speakerShot(cur.who);
    }
  }
  private clear = false;
  private behind = 0;
  private face = new THREE.Vector3();
  /** Is there a head between the lens and person i's face? */
  private covered(i: number, lens: THREE.Vector3) {
    const face = this.crowd.headPos(i, this.face), h = this.tmp;
    const over = () => { const [d, t] = segPoint(lens, face, h); return t > 0 && t < 0.93 && d < 0.17; };
    for (let j = 0; j < this.crowd.people.length; j++) if (j !== i && !this.crowd.isHidden(j)) { this.crowd.headPos(j, h); if (over()) return true; }
    if (this.audience) for (const j of this.audience.near(lens.x, lens.z, lens.distanceTo(face), this.audNear)) { this.audience.headAt(j, h); h.y += this.roomY; if (over()) return true; }
    return false;
  }

  /** Someone still on their way when their words were lined up says them from the moment they're here */
  private join(at: number) {
    const s = this.sched.find((x) => x.who < 0 && x.end > at);
    if (!s || !this.room || this.spot!.bar || this.room.callOver(s.turn.by, this.spot!, at) !== 'here') return;
    let end = at;
    for (const x of this.sched) if (x.turn.id === s.turn.id) { if (x.who < 0) x.who = this.personFor(x.clip.who, x.turn.by); end = Math.max(end, x.end); }
    this.room.speaking(this.room.who(s.turn.by), end);
    this.plans.delete(s.turn.id);                        // (made with nobody in it)
  }

  /** The quiet before a turn, or how far they come in over the last word (pace.ts) */
  private gapFor(turn: Turn, side: Sidecar) {
    const before = this.sched[this.sched.length - 1];
    return pause(tone(side), tone(before.side), { base: turn.gapMs / 1000, answers: turn.replyTo === before.turn.id, same: turn.by === before.turn.by, last: before.clip, mine: side.clips[0]?.d, id: turn.id });
  }

  /** How long whoever is speaking has the picture for, at most (s) */
  private left(cur: Scheduled, at: number) { return floorLeft(this.sched, cur, at, (x) => (x.side.clips[0] === x.clip && rises(tone(x.side)) ? BEFORE_RISE : 0)); }

  /** A heated reply is coming: be on a two-shot before they rise, so the stand-up is seen; then the hero angle. */
  private stage(at: number, now: number) {
    const up = this.sched.find((x) => x.start > at && x.start - at < BEFORE_RISE && x.side.clips[0] === x.clip && !this.staged.has(x.turn.id));
    if (!up) return;
    this.staged.add(up.turn.id);
    const plan = this.perf!.plan(up, this.sched);
    if (!plan.stand) return;
    // (not on top of another cut: the whole table, just sat down at, shows them get up as well)
    const early = now - this.cutAt < LOOK;
    if (!early) this.riseShot(plan.S, plan.A);
    this.heroAt = Math.max(now + (up.start - at) + 1.25, early ? this.shotUntil : 0); this.heroWho = plan.S; this.heroA = plan.A;
    this.shotUntil = 0; this.reactionAt = 0;
    const seat = this.spot!.seats.find((x) => x.name === this.crowd.people[plan.S].name);
    this.noises = seat ? [this.audio.sfxAt('chair', { x: seat.pos.x, y: this.roomY + 0.4, z: seat.pos.z }, up.start - RISE_LEAD + 0.05)] : [];
    // palms hit the table as they push up (a heavy one, if they're furious): sound, and the lens feels it
    const push = up.start - at - RISE_LEAD + 0.3;
    if (plan.I >= 0.6) {
      this.noises.push(this.audio.sfxAt('thump', { x: this.spot!.pos.x, y: this.roomY + 0.76, z: this.spot!.pos.z }, up.start - RISE_LEAD + 0.3));
      this.later(now + push, () => this.rig.shake(0.006 + plan.I * 0.008, 0.4));
    }
    // and the room turns to look: nearest tables first, a ripple outwards
    const riser = this.crowd.headPos(plan.S).add(new THREE.Vector3(0, 0.3, 0));
    const here = new Set(this.spot!.seats.map((st) => this.ix(st.name)));
    for (let j = 0; j < this.crowd.people.length; j++) {
      if (here.has(j) || this.crowd.isHidden(j) || this.crowd.seed(j, 11) > 0.72 || this.glances.some((g) => g.i === j)) continue;
      const d = this.crowd.headPos(j).distanceTo(riser);
      if (d > 7) continue;
      const from = now + push + 0.15 + d * 0.11 + this.crowd.seed(j, 12) * 0.5;
      this.glances.push({ i: j, from, until: from + 2.4 + this.crowd.seed(j, 13) * 2.2, at: riser });
      this.crowd.active.add(j);
    }
  }


  /** Where a link is shown, asked as it's drawn: over whoever is saying it, or is still on their way here to say it (it hung
   *  over the middle of the table, across somebody else's face, for as long as the words lasted); over the table if they
   *  aren't coming (a full room; talking at another one), or have gone since and somebody new has their place in the crowd */
  private over(s: Scheduled, spot: TableSpot) {
    const i = s.who >= 0 ? s.who : this.room?.who(s.turn.by) ?? -1, name = this.crowd.people[i]?.name;
    return (s.who >= 0 && (name === s.clip.who || name === s.turn.by)) || (s.who < 0 && i >= 0 && this.room!.bound(i) === spot)
      ? this.crowd.headPos(i, this.tmp) : this.tmp.set(spot.pos.x, this.roomY + 1.1, spot.pos.z);
  }

  private onClip(s: Scheduled, now: number) {
    const { name, quoting } = sayer(s.clip, s.turn.by, this.crowd.people[s.who]?.name);
    const look = this.crowd.people[s.who]?.look;
    const to = s.clip.who === s.turn.by && s.turn.replyTo ? this.spot?.table.turns.find((u) => u.id === s.turn.replyTo)?.by : undefined;
    const turn = s.turn, spot = this.spot!;
    this.ui.subtitle({ name, to, quoting, text: s.clip.t, clip: s.clip, color: look ? `#${look.outfit.clone().lerp(new THREE.Color(1, 1, 1), 0.45).getHexString()}` : '#ff9a3c', emotion: s.side.emotion, stance: s.side.stance, intensity: s.side.intensity,
      you: this.isMe(name), onWho: () => this.onWho(name, turn.by === name ? turn.id : undefined) });
    // a link said where it stood rides on its sentence's clip (shown as written, with the link's text in it); one standing
    // alone has a clip of its own, shown as its URL
    const link = s.side.links.find((l) => l.url === s.clip.t || (!!l.text && s.clip.t.includes(l.text)));
    this.ui.placard(link ? { url: link.url, domain: link.domain, at: () => this.over(s, spot) } : null);
    this.ui.code(s.side.code.find((c) => c.startsWith(s.clip.t.slice(0, 40))) ?? null);
    // pick a shot
    const first = s.side.clips[0] === s.clip;
    const plan = this.perf!.plan(s, this.sched);
    if (this.audience) this.crowdHears(s, now);
    if (first && plan.stand) {
      if (!this.heroAt || (this.onCamera >= 0 && this.onCamera !== plan.S)) {   // staged too late (audio arrived just in time), or the picture couldn't leave whoever it was on
        this.riseShot(plan.S, plan.A);
        this.heroAt = now + 1.25; this.heroWho = plan.S; this.heroA = plan.A;
      }
      this.shotUntil = 0; this.reactionAt = 0;
      return;
    }
    if (this.heroAt) return;                    // the stand-up is still playing out
    if (now < this.shotUntil && first && this.sched.indexOf(s) === 0) return;          // the establishing shot is still running
    if (s.who < 0) {                            // said from the table by someone the full room couldn't let in: hold the table
      if (first) { this.wide(now); this.shotUntil = now + 2.4; }
      this.reactionAt = 0;
      return;
    }
    const replyTo = s.turn.replyTo ? this.perf!.authorOf(s.turn.replyTo) : undefined;
    const turnNo = this.spot!.table.turns.findIndex((u) => u.id === s.turn.id);
    if (first && turnNo > 0 && turnNo % 5 === 0) { this.wide(now); this.shotUntil = now + 2.4; }
    else if (first && replyTo !== undefined && replyTo >= 0 && replyTo !== s.who && Math.random() < 0.6) { this.overShoulder(replyTo, s.who); this.shotUntil = 0; }
    else {
      const prev = this.sched[this.sched.indexOf(s) - 1];
      if (first || !prev || prev.who !== s.who) { this.speakerShot(s.who, first && !!plan.gesture); this.shotUntil = 0; }
      else if (now - this.cutAt > 6 && this.left(s, this.audio.now()) > LOOK) {
        // a long monologue: a fresh angle on them, or a look at whoever they're talking to
        if (++this.flip % 2) this.speakerShot(s.who);
        else { this.reactionAt = now + 0.01; return; }
      }
    }
    this.reactionAt = s.end - s.start > 7 ? now + (s.end - s.start) * 0.55 : 0;
  }

  /** what's being said stirs the room (performer.ts: Stirs): it ripples out from the table */
  onStir: (what: Stir, spot: TableSpot) => void = () => {};
  private stirs = new Stirs();
  /** The audience hears it too: heads turn to whoever speaks. */
  private crowdHears(s: Scheduled, now: number) {
    const a = this.audience!, sp = this.spot!;
    if (s.who >= 0) a.focus(this.crowd.headPos(s.who, this.tmp), now, s.who);
    else a.focus(this.tmp.set(sp.pos.x, this.roomY + 1.1, sp.pos.z), now);
  }

  // ---------------------------------------------------------------- performance: blocking, gestures, reactions
  /** Each turn gets a plan: who performs it, to whom, whether they stand, their signature gesture. */
  /** Everyone else in the room: heads turn toward a commotion, then drift back to their own table. */
  private glancing(now: number) {
    for (let k = this.events.length - 1; k >= 0; k--) if (this.events[k].at <= now) this.events.splice(k, 1)[0].fn();
    this.glances = this.glances.filter((g) => {
      const t = this.crowd.target(g.i);
      if (!t) return false;
      if (now >= g.from && now < g.until) {
        t.yaw = this.crowd.yawTo(g.i, g.at); t.nod = this.crowd.pitchTo(g.i, g.at); t.brow = 0.4; t.lid = 1.12;
        t.gaze = Math.max(-1, Math.min(1, t.yaw * 0.5)); t.gazeY = Math.max(-1, Math.min(1, -t.nod * 0.35));
      } else if (now >= g.until) { t.yaw = 0; t.nod = 0; t.brow = 0; t.lid = 1; t.gaze = 0; t.gazeY = 0; }
      if (now > g.until + 2) { this.crowd.release(g.i); return false; }
      return true;
    });
  }


  // ---------------------------------------------------------------- shots: a small virtual cinematographer
  private center() { return new THREE.Vector3(this.spot!.pos.x, this.roomY, this.spot!.pos.z); }

  /** Where person i's face is about to point (body turn plus head yaw), flat. Whoever has the floor, or is about to: at the
   *  one they're answering (this very moment they may be glancing at somebody else, and would turn away from the shot). */
  private faceDir(i: number) {
    const p = this.crowd.people[i], t = p.target, soon = this.audio.now() + 1.1;
    const line = this.sched.find((x) => x.who === i && x.start < soon), plan = line && this.plans.get(line.turn.id);
    const a = p.pose.facing + ((plan?.S === i ? this.perf!.toward(plan) : null) ?? t.turn + Math.max(-1.1, Math.min(1.1, t.yaw)));
    return new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
  }

  /**
   * How good is a camera at p for these subjects? -Infinity if it sits inside someone, the table or the walls.
   * Everyone is a capsule (seat or floor to neck) plus a head; anything between the lens and a subject's face
   * costs, so does a big blurry head right in front of the lens, and so does seeing a subject from behind.
   */
  private score(p: THREE.Vector3, subjects: Subject[], near: Set<number>, fov: number) {
    const Y0 = this.roomY;
    if (p.x * p.x + p.z * p.z > (ROOM.R - 0.35) ** 2 || p.y > Y0 + FLOOR_H * 0.88 || p.y < Y0 + 0.55) return -Infinity;
    const tp = this.spot!.pos, tr = this.spot!.bar ? 0 : this.spot!.radius;
    const tx = p.x - tp.x, tz = p.z - tp.z;
    if (tr && tx * tx + tz * tz < (tr + 0.1) ** 2 && p.y < Y0 + 0.88) return -Infinity;
    let sc = 0;
    const look = new THREE.Vector3();
    for (const s of subjects) look.add(s.head);
    look.divideScalar(subjects.length).sub(p).normalize();
    const half = this.rig.halfWidth(fov);                                 // half the horizontal field of view, as the rig will set it
    const h = this.tmp;
    // too close to the subject: their hands fill the lens, or their face the picture (never more than six tenths of its height:
    // the words under it went across their mouth)
    const close = Math.max(0.95, 0.19 / (0.6 * Math.tan((fov * Math.PI) / 360)));
    for (const j of this.nearby) {
      this.crowd.headPos(j, h);
      const per = this.crowd.people[j];
      const bottom = Y0 + (per.pose.seated ? 0.42 * (1 - per.expr.stand) : 0), neck = h.y - 0.2;
      const dh = p.distanceTo(h);
      const ay = Math.max(bottom, Math.min(neck, p.y)), da = Math.hypot(p.x - h.x, p.y - ay, p.z - h.z);
      if (near.has(j)) {
        if (dh < 0.4 || da < 0.33) return -Infinity;
        const subj = subjects.some((s) => s.i === j);
        if (dh < close && subj) return -Infinity;
        // an over-the-shoulder: the shoulder belongs at the edge of the frame, not across a third of it
        if (!subj && dh < 1.2) {
          const ang = Math.acos(Math.max(-1, Math.min(1, h.clone().sub(p).divideScalar(dh).dot(look)))), rad = Math.asin(Math.min(1, 0.27 / dh));
          sc -= (1.2 - dh) * 2.2 * Math.max(0, Math.min(1, (half * 0.75 + rad - ang) / (2 * rad)));
        }
      }
      else {
        if (dh < 0.5 || da < 0.45) return -Infinity;
        // a big out-of-focus head near the lens: how much of it is in the picture, and how close
        if (dh < 1.7) {
          const ang = Math.acos(Math.max(-1, Math.min(1, h.clone().sub(p).divideScalar(dh).dot(look)))), rad = Math.asin(Math.min(1, 0.27 / dh));
          const inFrame = Math.max(0, Math.min(1, (half + rad - ang) / (2 * rad)));
          if (inFrame > 0) sc -= (1.7 - dh) * 4.5 * inFrame;
        }
      }
      for (const s of subjects) {
        if (s.i === j) continue;
        const [d1, t1] = segPoint(p, s.head, h);
        if (t1 < 0.93 && d1 < 0.3) sc -= (0.3 - d1) * 14 * s.w;
        const [d2, t2] = segSeg(p, s.head, h.x, bottom, h.z, h.x, neck, h.z);
        if (t2 < 0.93 && d2 < 0.25) sc -= ((0.25 - d2) * 8 + 0.6) * s.w;
      }
    }
    // (CROWD_V2) the audience standing near the shot: never a lens inside them, nor one of them across a face
    if (this.audience) for (const j of this.audNear) {
      this.audience.headAt(j, h); h.y += Y0;
      const bottom = Y0 + this.audience.places[j].y, neck = h.y - 0.2, dh = p.distanceTo(h);
      const ay = Math.max(bottom, Math.min(neck, p.y)), da = Math.hypot(p.x - h.x, p.y - ay, p.z - h.z);
      if (dh < 0.5 || da < 0.45) return -Infinity;
      if (dh < 1.7) {
        const ang = Math.acos(Math.max(-1, Math.min(1, h.clone().sub(p).divideScalar(dh).dot(look)))), rad = Math.asin(Math.min(1, 0.27 / dh));
        const inFrame = Math.max(0, Math.min(1, (half + rad - ang) / (2 * rad)));
        if (inFrame > 0) sc -= (1.7 - dh) * 4.5 * inFrame;
      }
      for (const s of subjects) {
        const [d1, t1] = segPoint(p, s.head, h);
        if (t1 < 0.93 && d1 < 0.3) sc -= (0.3 - d1) * 14 * s.w;
        const [d2, t2] = segSeg(p, s.head, h.x, bottom, h.z, h.x, neck, h.z);
        if (t2 < 0.93 && d2 < 0.25) sc -= ((0.25 - d2) * 8 + 0.6) * s.w;
      }
    }
    for (const s of subjects) {
      // the sightline must clear the tabletop
      if (tr && p.y < Y0 + 0.8) {
        const k = (Y0 + 0.8 - p.y) / (s.head.y - p.y), x = p.x + (s.head.x - p.x) * k - tp.x, z = p.z + (s.head.z - p.z) * k - tp.z;
        if (k > 0 && k < 1 && x * x + z * z < tr * tr) sc -= 4 * s.w;
      }
      if (s.face) {
        // the face is small on a big round head: past ~55° it reads as a profile, so aim for ~22° off the nose.
        // the one in shot cheats toward the lens (see animate), so count their face as turned that much further
        const v = p.clone().sub(s.head).setY(0).normalize(), raw = Math.acos(Math.max(-1, Math.min(1, v.dot(s.face))));
        const d = Math.cos(s === subjects[0] && s.i >= 0 && raw < 1.5 ? raw - Math.min(0.5, raw * 0.4) : raw);
        if (d < 0.55) sc -= (0.55 - d) * 9 * s.w;
        sc -= Math.abs(d - 0.93) * 1.6 * s.w;
      }
    }
    return sc;
  }
  private tmp = new THREE.Vector3();
  private nearby: number[] = [];
  private audNear: number[] = [];
  /** who the current shot is on (they cheat their face toward the lens) */
  private onCamera = -1;

  /** Try angles, distances and heights around a preferred direction; cut (glide, or cut as the screen dips dark) to the best. */
  private frame(target: THREE.Vector3, dir: THREE.Vector3, dist: number, lift: number, fov: number, subjects: Subject[], near: Set<number>,
    o: { how?: How; now?: number; dry?: boolean; name?: string; exposure?: number } = {}): number {
    let best: THREE.Vector3 | null = null, bestScore = -Infinity;
    const Y = new THREE.Vector3(0, 1, 0);
    // only people near the shot can block it or crowd the lens (a floor can hold 200): find them once per shot
    const reach = dist * 1.45 + 2, hp = new THREE.Vector3();
    this.nearby = [];
    for (let j = 0; j < this.crowd.people.length; j++) {
      if (this.crowd.isHidden(j)) continue;
      this.crowd.headPos(j, hp);
      if (Math.hypot(hp.x - target.x, hp.z - target.z) < reach || subjects.some((s) => s.i === j)) this.nearby.push(j);
    }
    // (and whoever comes in with the next two comments: a lens behind an empty chair had the back of a head all over the
    // picture as soon as the chair was taken, and whoever was speaking behind it)
    if (this.audience) this.audience.near(target.x, target.z, reach, this.audNear, this.spot ? this.due(this.spot.table.turns.slice(this.turnIdx, this.turnIdx + 2)) : undefined);
    else this.audNear.length = 0;
    for (const a of [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.3, -1.3]) {
      for (const m of [1, 0.85, 1.2, 0.7, 1.45]) {
        for (const h of [lift, lift + 0.22, lift - 0.12]) {
          const p = target.clone().add(dir.clone().applyAxisAngle(Y, a).multiplyScalar(dist * m)).setY(target.y + h);
          const sc = this.score(p, subjects, near, fov) - Math.abs(a) * 0.9 - Math.abs(m - 1) * 0.6 - Math.abs(h - lift) * 0.5;
          if (sc > bestScore) { bestScore = sc; best = p; }
        }
      }
    }
    if (!best && this.audience && this.spot) {
      // (CROWD_V2) nothing round the subject works (a full room): from inside the table's own circle, between its edge
      // and the people at its front, a little above head height, looking at them. That circle is kept clear for this.
      const c = this.spot.pos;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, r = this.spot.radius + 0.62;
        for (const y of [1.55, 1.8, 1.3]) {
          const p = new THREE.Vector3(c.x + Math.cos(a) * r, this.roomY + y, c.z + Math.sin(a) * r);
          const sc = this.score(p, subjects, near, fov) - 1.5;
          if (sc > bestScore) { bestScore = sc; best = p; }
        }
      }
      // and if even that is taken: straight over the middle of the tabletop, which nobody ever stands in
      best ??= new THREE.Vector3(c.x, this.roomY + 1.75, c.z);
    }
    if (o.dry) return bestScore;
    if (!best) best = target.clone().add(dir.clone().multiplyScalar(dist)).setY(target.y + lift);
    // (another angle on the same face, and the best there is comes out where the camera is. Round a head in the way, a hand's
    // breadth will do)
    const same = this.behind <= 0.3 && (o.how ?? 'cut') === 'cut' && !this.rig.waiting && this.rig.fovTarget === fov && this.rig.pos.distanceTo(best) < TWITCH && this.rig.target.distanceTo(target) < TWITCH;
    this.rig.fovTarget = fov;
    this.exposure = o.exposure ?? 1;
    this.onCamera = subjects[0]?.i ?? -1;
    if (o.how === 'glide') this.rig.glide(best, target, GLIDE, o.now ?? 0, 0.2, 0);
    else if (!same) this.rig.cut(best, target, 0.12, o.how === 'dip' ? (o.now ?? 0) + DARK : 0);
    this.cutAt = (o.now ?? this.clockNow) + (o.how === 'glide' ? GLIDE : o.how === 'dip' ? DARK : 0);
    this.clear = this.onCamera >= 0 && !this.covered(this.onCamera, best); this.behind = 0;
    this.shot = `${o.name ?? 'shot'} ${bestScore.toFixed(1)}`;
    return bestScore;
  }

  private subject(i: number, w = 1): Subject { return { i, head: this.crowd.headPos(i), face: this.faceDir(i), w }; }
  /** portrait: no over-the-shoulder shots (the shoulder would fill a narrow frame), more singles */
  private get tall() { return this.rig.camera.aspect < 0.8; }

  private wide(now: number, how: How = 'cut') {
    if (!this.spot) return;
    const c = this.center();
    // stand between the table and the middle of the room, looking out: the city glows behind them. Gliding there, on the
    // side the camera is already: to the far one it went over the table, through everybody's heads
    const inward = how === 'glide' ? this.rig.pos.clone().sub(c).setY(0) : new THREE.Vector3(-c.x, 0, -c.z);
    if (inward.lengthSq() < 0.04) inward.set(0, 0, 1);
    inward.normalize();
    const target = c.clone().setY(this.roomY + 0.95);
    const g = this.galleries();
    if (g > 0) {
      // a hall: from behind the table (the side away from the middle of the room), at the outer edge of its lane and
      // a little above the heads at its front (so they sit low in the frame, not across it), looking past the table and
      // up across the void at the far galleries: all those faces. Higher for a deeper hall; lower on a tall phone,
      // whose lens is already wider upward (the rig widens it), or the frame is mostly skylight.
      const tall = this.rig.camera.aspect < 0.8;
      const up = new THREE.Vector3(c.x * 0.35, this.roomY + 2.1 + 0.3 * Math.min(g, 4) - (tall ? 0.55 : 0), c.z * 0.35);
      const back = c.clone().sub(up).setY(0);
      if (back.lengthSq() < 0.04) back.set(0, 0, 1);
      back.normalize();
      const from = c.clone().addScaledVector(back, this.spot.radius + HALL_LANE_EDGE);
      this.frame(up, back, from.distanceTo(up.clone().setY(from.y)), 1.72 - (up.y - this.roomY), 62, [{ i: -1, head: target, w: 0.3 }], new Set(), { how, now, name: 'wide hall' });
      return;
    }
    this.frame(target, inward, this.spot.radius * 2 + 1.9, 0.85, 52, [{ i: -1, head: target, w: 0.3 }], new Set(), { how, now, name: 'wide' });
  }

  /** A close single on someone's face, from the open side of the table. */
  private single(i: number, medium = false) {
    if (!this.spot || i < 0) return;
    this.medium = medium;
    const s = this.subject(i), target = s.head.clone().add(new THREE.Vector3(0, medium ? -0.05 : -0.02, 0));
    // from the open middle of the table, a little toward where they look: a 3/4 face, never between them and
    // whoever they're talking to (that's where their hands go)
    const toC = this.spot.bar ? s.face!.clone() : this.center().sub(s.head).setY(0).normalize();
    const base = s.face!.clone().add(toC.multiplyScalar(0.4)).normalize();
    // a close-up for faces; a medium shot (head, hands, the table edge) when they're about to gesture
    const [dist, lift, fov, name] = medium ? [1.5, 0.06, 40, 'medium'] : [1.35, 0.04, 31, 'single'];
    const near = new Set([i]), Y = new THREE.Vector3(0, 1, 0);
    // the side we'd like (alternating, for variety), unless the other side is clearly the better picture
    const want = (i % 2 ? 0.22 : -0.22) * (this.flipSide ? -1 : 1);
    const a = this.frame(target, base.clone().applyAxisAngle(Y, want), dist, lift, fov, [s], near, { dry: true });
    const b = this.frame(target, base.clone().applyAxisAngle(Y, -want), dist, lift, fov, [s], near, { dry: true });
    this.frame(target, base.applyAxisAngle(Y, a >= b - 0.6 ? want : -want), dist, lift, fov, [s], near, { name: `${name} ${this.crowd.people[i].name}` });
  }

  /** Low and a little wide: someone stood up to make their point (at `a`, if anyone in particular). */
  private hero(i: number, a = -1) {
    if (!this.spot || i < 0 || !this.crowd.people[i]) return;
    const s = this.subject(i), name = `hero ${this.crowd.people[i].name}`;
    const toC = this.center().sub(s.head).setY(0).normalize();
    const target = s.head.clone().add(new THREE.Vector3(0, -0.15, 0));      // the face sits a little above centre, arms in shot
    if (a >= 0 && this.crowd.people[a]) {
      const sa = this.subject(a, 0.6), toA = sa.head.clone().sub(s.head).setY(0), dA = toA.length();
      toA.normalize();
      // best, when they're close: from just behind the one being told off, at their eye level, looking up at the one
      // standing over them (from across the table that would be a crowd shot: the POV below is better there)
      const lift = sa.head.y + 0.1 - target.y, near = new Set([i, a]);
      if (dA < 1.5 && !this.tall && this.frame(target, toA, dA + 0.6, lift, 42, [s], near, { dry: true }) > -1.6) {
        this.frame(target, toA, dA + 0.6, lift, 42, [s], near, { name: name + ' ots', exposure: 0.9 });
        return;
      }
      // glaring across the table: we sit nearly where they do, taking the heat
      if (dA >= 1.5 || toA.dot(toC) > 0.5) { this.frame(target, toA, Math.min(1.6, dA * 0.62), -0.3, 46, [s], new Set([i]), { name: name + ' pov', exposure: 0.9 }); return; }
      // glaring at a neighbour: both of them, low, from the middle of the table, the one standing bigger
      target.x += (sa.head.x - target.x) * 0.3; target.z += (sa.head.z - target.z) * 0.3;
      this.frame(target, toC, 1.6, -0.3, 50, [s, sa], new Set([i, a]), { name: name + ' two', exposure: 0.9 });
      return;
    }
    // between where they glare and the middle of the table: a 3/4 face
    this.frame(target, s.face!.clone().add(toC).normalize(), 1.6, -0.3, 46, [s], new Set([i]), { name, exposure: 0.9 });
  }

  /** Someone is about to get up: a medium shot from across the table, wide enough to see them rise, with the one they answer in frame. */
  private riseShot(a: number, b: number) {
    if (!this.spot || a < 0) return;
    const sa = this.subject(a), subjects = [sa];
    const toC = this.center().sub(sa.head).setY(0).normalize();
    const target = sa.head.clone();
    target.y += 0.14;                                    // where their head will be halfway up
    if (b >= 0) {
      const sb = this.subject(b, 0.4);
      subjects.push(sb);
      target.x += (sb.head.x - target.x) * 0.25; target.z += (sb.head.z - target.z) * 0.25;
    }
    const n = this.crowd.people[a].name + (b >= 0 ? '+' + this.crowd.people[b].name : '');
    const near = new Set(b >= 0 ? [a, b] : [a]);
    if (this.frame(target, toC, 1.55, 0.06, 54, subjects, near, { dry: true }) > -2) {
      this.frame(target, toC, 1.55, 0.06, 54, subjects, near, { name: `rise ${n}`, exposure: 0.94 });
      return;
    }
    // a crowded table: just them, framed high enough to watch them come up into it
    const solo = this.subject(a), up = solo.head.clone().add(new THREE.Vector3(0, 0.1, 0));
    const dir = solo.face!.clone().add(toC.multiplyScalar(0.4)).normalize();
    this.frame(up, dir, 1.6, 0.0, 48, [solo], new Set([a]), { name: `rise ${this.crowd.people[a].name} solo`, exposure: 0.94 });
  }

  /** Over the shoulder of `over`, onto `at`'s face. A blocked one is worse than a clean single. */
  private overShoulder(over: number, at: number, lift = 0.18, exposure = 1) {
    const ho = this.crowd.headPos(over), sa = this.subject(at);
    const back = ho.clone().sub(sa.head).setY(0);
    const d = back.length();
    back.normalize();
    const target = sa.head.clone().add(new THREE.Vector3(0, -0.04, 0));
    const dir = back.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.22), near = new Set([over, at]);
    const h = ho.y - target.y + lift;
    if (this.tall || this.frame(target, dir, d + 0.7, h, 34, [sa], near, { dry: true }) < -1.2) { this.single(at); return; }
    this.frame(target, dir, d + 0.7, h, 34, [sa], near, { name: `ots ${this.crowd.people[over].name}>${this.crowd.people[at].name}`, exposure });
  }

  /** Whoever is talking: a hero angle if they're on their feet, a single if not. */
  private speakerShot(i: number, medium = false) {
    if (i >= 0 && this.crowd.people[i]?.pose.seated && this.crowd.people[i].expr.stand > 0.5) {
      const p = this.current ? this.plans.get(this.current.turn.id) : undefined;
      this.hero(i, p && p.S === i ? p.A : -1);
      return;
    }
    // coming back to the same speaker: a different side and size each time, so a long comment never sits still
    const turn = this.current?.turn.id ?? -1;
    this.variant = turn === this.variantTurn ? this.variant + 1 : 0;
    this.variantTurn = turn;
    if (this.variant) this.flipSide = !this.flipSide;
    // (from one shot of them to the next, the other size too: there may be only one side to have them from)
    this.single(i, medium || (this.onCamera === i ? !this.medium : this.variant % 2 === 1));
  }
  private medium = false;
  private variant = 0;
  private variantTurn = -1;

  /** the whole timeline so far, for muxing recorded videos */
  timeline() { return this.audio.log; }

  // ---------------------------------------------------------------- the timeline (TIMELINE): where we are, and seeking
  /** when each turn's first words were scheduled (audio time) */
  private turnStart = new Map<number, number>();
  /** The turn being said (or the next, in the pause before it) and how far into it (s): the timeline's playhead. */
  position(): { k: number; into: number } | null {
    if (!this.spot) return null;
    const at = this.audio.now(), turns = this.spot.table.turns;
    const cur = this.sched.find((s) => at >= s.start && at < s.end) ?? this.sched.find((s) => s.start > at);
    if (!cur) return { k: Math.min(this.turnIdx, turns.length - 1), into: 0 };
    const k = turns.findIndex((u) => u.id === cur.turn.id), t0 = this.turnStart.get(cur.turn.id) ?? cur.start;
    return { k: k < 0 ? Math.min(this.turnIdx, turns.length - 1) : k, into: Math.max(0, at - t0) };
  }

  /** Where a skip goes, on (1) or back (-1), along this table's comments (pace.ts). -1, or as many as there are: there's nothing
   *  that way. */
  skipTo(by: 1 | -1): number {
    const turns = this.spot?.table.turns ?? [], now = this.audio.now(), line = talking(this.sched, now) ?? this.sched.find((s) => s.start > now), k = line ? turns.findIndex((u) => u.id === line.turn.id) : -1;
    const at = k < 0 ? this.turnIdx : k, t0 = this.turnStart.get(turns[at]?.id ?? -1) ?? Infinity;
    return skipTo(by, at, turns.length, now >= t0 ? now - t0 : null, !!line, (i) => Math.min(turns.length, i + 1), (i) => i - 1, (i) => !!turns[i].v);
  }

  /** The establishing shot again (scrubbing: the room filling and emptying is the thing to watch). */
  establish(now: number) { if (this.spot) { this.wide(now, this.crowd.calm ? 'cut' : 'glide'); this.shotUntil = 0; this.reactionAt = 0; } }

  /** Scrubbing: hold the conversation (the sound too) until a seek lets it go on from wherever it was taken. */
  hold(on: boolean) {
    if (!this.spot || on === this.held) return;
    this.held = on;
    if (on) { this.resumeAfter = !this.paused; if (!this.paused) { this.paused = true; this.audio.ctx?.suspend(); } }
    // let go without a seek (a second finger cancelled the drag): on from where it was, if it was playing
    else if (this.paused && this.resumeAfter) { this.paused = false; this.waitSince = 0; this.audio.ctx?.resume().catch(() => {}); }
  }
  private held = false;
  /** a scrub began while it was playing (it plays on after); paused before, it stays paused where you let go */
  private resumeAfter = true;

  /** While scrubbing, comment k is where the finger rests: its words and the next comment's, fetched and decoded now,
   *  so a release there starts at once. (Asking the server to voice anything waits for the release: a drag across a
   *  conversation must not queue up voicing for every comment it passes.) Older prefetches go at the next prune. */
  prefetchAt(k: number) {
    if (!this.spot) return;
    for (const t of this.spot.table.turns.slice(Math.max(0, k), k + 2)) if (t.v && !this.skipIds.has(t.id)) this.load(t);
  }
  /** what we know of comment k's words right now (its sidecar, if fetched): for the timeline's preview */
  snippet(k: number): string | null {
    const t = this.spot?.table.turns[k];
    const r = t ? this.ready.get(t.id) : undefined;
    return r ? r.side.clips.map((c) => c.t).join(' ') : null;
  }

  /**
   * Play from turn k, at once (the timeline was let go there, or a key moved it): whatever was scheduled stops, and
   * k's first words start as soon as they're here (now, if they were prefetched while scrubbing). Whoever says k comes
   * to the table with no walk (the cut to them hides it). The server is asked to voice from k on, once.
   */
  seek(k: number, now: number) {
    if (!this.spot || !this.floor) return;
    const turns = this.spot.table.turns;
    if (!turns.length) return;
    k = Math.max(0, Math.min(turns.length - 1, k));
    for (const s of this.sched) { try { s.src.stop(); } catch { /* already done */ } }
    this.sched = []; this.current = null; this.ui.subtitle(null); this.ui.placard(null); this.ui.code(null); this.ui.waiting(null);
    this.glances = []; this.events = []; this.callOff(); this.breaking = []; this.turnStart.clear();
    this.perf?.reset();
    this.turnIdx = k; this.clipsDone = 0; this.waitSince = 0; this.callingSince = 0; this.jumpTo = 0;
    this.heroAt = 0; this.staged.clear(); this.stirs.again(); this.reactionAt = 0; this.shotUntil = 0;
    const play = this.held ? this.resumeAfter : !this.paused;
    this.playing = true; this.held = false;
    if (this.paused && play) { this.paused = false; this.audio.ctx?.resume().catch(() => {}); }
    else if (!play) {
      // paused, it stays paused, but on the comment you chose: its words are there to read, ready for Play
      this.paused = true;
      const r = this.ready.get(turns[k].id), c = r?.side.clips[0];
      if (c) {
        const by = turns[k].by, { name, quoting } = sayer(c, by, this.crowd.people[this.personFor(c.who, by)]?.name);
        this.ui.subtitle({ name, quoting, text: c.t, color: '#e8dccb', emotion: r!.side.emotion, stance: r!.side.stance, intensity: r!.side.intensity, you: this.isMe(name), onWho: () => this.onWho(name) });
      }
    }
    this.cursor = this.audio.now() + 0.03;
    this.seeking = now;
    this.prefetch();
  }
  /** (a seek just happened: the speaker comes straight to the table, without walking over) */
  seeking = -1;

  togglePause() {
    const ctx = this.audio.ctx;
    if (!ctx && !this.audio.virtual) return;        // (no sound yet: nothing to pause)
    this.paused = !this.paused;
    this.waitSince = 0;                              // a pause is not a wait: never skip a line because of one
    // (recordings and tests run on a virtual clock: the narration holds; there is no sound to suspend)
    if (ctx) { if (this.paused) ctx.suspend(); else ctx.resume(); }
  }
}
