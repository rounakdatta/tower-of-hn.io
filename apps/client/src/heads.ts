// Where everybody in the crowd has their head. They look at whoever has the word, and that changes from one frame to the
// next: the word goes round their table, somebody cuts in, the whole table turns to the voice the floor is hearing. A head
// doesn't: it's somewhere, on its way somewhere else, and when there's something new to look at it sets off from wherever it
// has got to. (Worked out afresh every frame from who spoke when, as it was, it could only be where a turn left alone would
// have it: in one cut short, or with somebody walking round behind you, heads were elsewhere from one frame to the next, once
// a second in a full hall.) Numbers only, no three.js: audience.ts says what they look at, and draws them.

/** as far as a head turns on its shoulders (rad): the eyes go the rest of the way */
export const TURN = 1.05;
/** further round than this is behind you (rad) */
const BEHIND = 2.5;
/** how quickly a head comes round (1/s, a spring's: nine tenths of the way in four of these), and the eyes, well ahead of it */
const HEAD = 6.5, EYES = 25;
/** and no faster than this, however far it has to go (rad/s): from over one shoulder to over the other, a spring whips it */
export const QUICK = 4.5;

export class Heads {
  /** four numbers each, as the shader reads them: how far round it's turned (rad, from the way they face), how far down, and
   *  where the eyes are in it (-1..1) */
  at = new Float32Array(0);
  /** how fast it's going, round and down (rad/s), and when it was last looked after (s) */
  private v = new Float32Array(0);
  private when = new Float64Array(0);
  /** the last picture each of them was in */
  private last = new Int32Array(0);

  /** Room for `n` heads: those there are stay as they are. */
  grow(n: number) {
    const { at, v, when, last } = this;
    this.at = new Float32Array(n * 4); this.v = new Float32Array(n * 2); this.when = new Float64Array(n).fill(-1e9); this.last = new Int32Array(n).fill(-9);
    this.at.set(at.subarray(0, n * 4)); this.v.set(v.subarray(0, n * 2)); this.when.set(when.subarray(0, n)); this.last.set(last.subarray(0, n));
  }

  /**
   * Person i has something to look at, `yaw` round from the way they face and `down` from level: their head is a little
   * nearer it by `now`, the eyes first. However long since the last time: nobody has to be looked after while they're out of
   * the picture. `pace`: 1, or somebody quicker or slower than most.
   */
  look(i: number, yaw: number, down: number, now: number, pace = 1) {
    const o = i * 4, a = this.at, dt = Math.max(0, now - this.when[i]), w = HEAD * pace, e = Math.exp(-w * dt);
    this.when[i] = now;
    // (behind them, over the shoulder they're looking over already: a step to one side of dead behind, and the head would
    // come all the way round to the other)
    if (Math.abs(yaw) > BEHIND && yaw * a[o] < 0) yaw -= Math.sign(yaw) * 2 * Math.PI;
    this.ease(o, i * 2, Math.max(-TURN, Math.min(TURN, yaw)), w, dt, e);
    this.ease(o + 1, i * 2 + 1, down, w, dt, e);
    const eyes = Math.max(-1, Math.min(1, (yaw - a[o]) * 1.6 + a[o] * 0.3));
    a[o + 2] += (eyes - a[o + 2]) * (1 - Math.exp(-EYES * dt));
  }
  /** (a critically damped spring, as it is `dt` later exactly: any step will do) */
  private ease(o: number, k: number, to: number, w: number, dt: number, e: number) {
    const x = this.at[o] - to, c = this.v[k] + w * x, most = QUICK * dt;
    this.at[o] += Math.max(-most, Math.min(most, (x + c * dt) * e - x));
    this.v[k] = Math.max(-QUICK, Math.min(QUICK, (this.v[k] - c * w * dt) * e));
  }

  /** nobody has looked after person i's head for a while: they weren't in the picture */
  behind(i: number, now: number) { return now - this.when[i] > 0.2; }
  /** Person i, far off, is in the picture numbered `frame`: is it their head's turn? Every third picture, and in the first
   *  they're in again. (After a cut they looked where they had when last seen, and somewhere else a frame later. By the clock
   *  it can't be told: out of it for one frame, and looked after in the one before that, was no time at all, and still a
   *  frame too long.) */
  due(i: number, frame: number) {
    const again = this.last[i] < frame - 1;
    this.last[i] = frame;
    return again || (i + frame) % 3 === 0;
  }

  /** Person i's head is like this now, and still: they were acting, and are one of the crowd again. */
  set(i: number, yaw: number, down: number, now: number) {
    this.at[i * 4] = yaw; this.at[i * 4 + 1] = down; this.at[i * 4 + 2] = yaw * 0.3;
    this.v[i * 2] = this.v[i * 2 + 1] = 0; this.when[i] = now;
  }
}
