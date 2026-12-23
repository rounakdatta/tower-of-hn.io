// When to draw a frame, and how sharp. A display shows pictures on a beat of its own (60 a second, or 90, or 120), and
// motion is only smooth if every frame is up for the same number of beats: so a frame is drawn on a beat, the scene moves
// on by exactly the time between them, and what a machine can't keep up with is changed for good, not frame by frame.
//   Everywhere, about 60 a second: more is work nobody sees. A phone that can't do that at a table, or standing still on a
// floor (where mouths and hands move, not the picture), keeps its sharp picture there at an even 30; anything else that
// comes late costs sharpness, a quarter at a time, then the glow and the soft focus. With room to spare it comes back, but
// never to what was too slow before; but for one more try at all of it (a visit lasts hours, and it may have been a bad
// minute). Pure numbers, no three.js: main.ts draws when it says so.

/** a frame is up for at most this long: smooth (58 a second or more), or steady (29 or more), in ms */
const SMOOTH = 1000 / 58, STEADY = 1000 / 29;
/** too slow: more than this share of the frames late, lately (LATELY s of them); room to spare: hardly any for ROOM s */
const LATE = 0.16, LATELY = 1.2, ROOM = 12;
/** what can be seen to go (the glow, a picture softer than the screen) goes only for a machine that's late for a WHILE (s):
 *  one rough second, a floor arriving on a cold machine, took the glow off a desktop for the rest of the visit. And it's
 *  tried once more after AGAIN s with FEW late */
const WHILE = 4, AGAIN = 60, FEW = 0.05;

export interface Picture {
  /** pixels per CSS pixel, and no glow or soft focus */
  dpr: number; lite: boolean;
}

export class Pacer implements Picture {
  readonly beat: number;
  readonly cap: number;
  private phone: boolean;
  private change: (p: Picture) => void;
  dpr: number;
  lite = false;
  /** beats a frame is up for now */
  beats = 1;
  /** the share of frames late, lately, and over a while */
  late = 0;
  private slow = 0;
  private drawn = -1;
  /** how long hardly any have been late, and few (s) */
  private fine = 0;
  private good = 0;
  /** nothing is judged for a while (s): at the start, and after a change (shaders compile, buffers are made) */
  private settle = 3;
  /** shaders are being built off the frame: frames come late for that, on any machine, the first time it's here */
  building = false;
  /** what was too slow has had its second try (or the glow was asked to stay off) */
  tried = false;
  /** a sharpness that was too slow once; and how it was drawn before a better one that's still to prove itself */
  private never = Infinity;
  private before: Picture | null = null;
  /** calm pictures at the steady rate until then (ms); how long the next time (s), twice as long each time */
  private restTill = -Infinity;
  private rest = 60;

  /** `beat`: the display's, in ms (beatOf). `cap`: the sharpest worth drawing. `phone`: may go steady where it's calm.
   *  `change`: the picture is to be drawn differently from here on. */
  constructor(beat: number, cap: number, phone: boolean, change: (p: Picture) => void) { this.beat = beat; this.cap = this.dpr = cap; this.phone = phone; this.change = change; }

  /** as many beats as fit into `ms` */
  private fit(ms: number) { return Math.max(1, Math.floor(ms / this.beat + 0.05)); }

  /** The display's beat, at t (ms, the animation frame's own time). `calm`: the picture is mostly still. When it's time to
   *  draw, the seconds since the last frame; otherwise 0. */
  tick(t: number, calm: boolean): number {
    const resting = calm && t < this.restTill, n = this.beats = this.fit(resting ? STEADY : SMOOTH);
    const gap = this.drawn < 0 ? this.beat * n : t - this.drawn;
    if (gap < (n - 0.4) * this.beat) return 0;
    this.drawn = t;
    const dt = Math.min(0.05, gap / 1000);
    this.settle = this.building ? 1.5 : this.settle - gap / 1000;
    // (start-up, shaders compiling: no measure of what this machine can do)
    if (this.settle > 0) return dt;
    // (a display may slow its own beat for a still finger, 90 a second to 60: 50 frames a second are never late. A share of
    // the frames, however long each was up: counted by their length, four hiccups in a row were a machine that can't keep up)
    const miss = gap > Math.max((n + 0.5) * this.beat, 20) ? 1 : 0, each = (n * this.beat) / 1000;
    this.late += (miss - this.late) * Math.min(1, each / LATELY);
    this.slow += (miss - this.slow) * Math.min(1, each / WHILE);
    this.fine = this.late < 0.02 ? this.fine + dt : 0;
    this.good = this.slow < FEW ? this.good + dt : 0;
    if (this.fine > ROOM) this.before = null;              // (it's proved itself)
    if (this.late > LATE) this.ease(t, calm && !resting);
    else if (this.fine > ROOM && this.dpr < this.most && this.dpr + 0.25 < this.never) this.better(this.dpr + 0.25, this.lite);
    else if (this.good > AGAIN && !this.tried && (this.lite || this.dpr < this.cap)) { this.tried = true; this.never = Infinity; this.better(this.dpr + (this.lite ? 0 : 0.25), false); }
    return dt;
  }
  private get most() { return this.lite ? 1 : this.cap; }

  private better(dpr: number, lite: boolean) { const was = { dpr: this.dpr, lite: this.lite }; this.to(Math.min(this.cap, dpr), lite); this.before = was; }
  /** too slow: back to how it was, if it has only just got better; otherwise the next thing to give up */
  private ease(t: number, calm: boolean) {
    if (this.before) this.to(this.before.dpr, this.before.lite);
    else if (calm && this.phone && this.fit(STEADY) > this.beats) { this.restTill = t + this.rest * 1000; this.rest = Math.min(960, this.rest * 2); this.again(); }
    else if (this.dpr > 1) this.to(Math.max(1, this.dpr - 0.25), this.lite);
    else if (this.slow < LATE) return;
    else if (!this.lite) this.to(this.dpr, true);
    else if (this.dpr > 0.75) this.to(0.75, true);
    else this.again();                                     // (nothing left to give up)
  }
  private to(dpr: number, lite: boolean) {
    if (dpr < this.dpr) this.never = Math.min(this.never, this.dpr);
    this.dpr = dpr; this.lite = lite; this.before = null;
    this.again();
    this.change(this);
  }
  private again() { this.late = this.slow = 0; this.fine = this.good = 0; this.settle = 1.5; }
}

/**
 * The display's beat (ms), from the times animation frames came at while there was little to draw: the shortest gap that
 * isn't a fluke (two may come together after a hold-up). A phone saving its battery shows 30 a second whatever is drawn:
 * that's its beat, not a machine that can't keep up.
 */
export function beatOf(times: readonly number[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > 3) gaps.push(times[i] - times[i - 1]);
  if (gaps.length < 8) return 1000 / 60;
  gaps.sort((a, b) => a - b);
  return Math.min(1000 / 30, Math.max(1000 / 240, gaps[Math.floor(gaps.length * 0.2)]));
}
