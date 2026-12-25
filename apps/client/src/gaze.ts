// Where the camera looks on its way from one thing to another. Sliding the point it looks at along a line between the two
// takes that point past the camera itself when the next thing is behind it (a table you sit down at, the next one, whoever
// speaks up behind you), and the picture turned over in a frame or two, by way of the floorboards; or right under it, on a
// long way over the hall, with whoever it was going to out of the picture. A move that would do that turns as a head does
// instead: the short way round, evenly, and down only as far as the tables it passes over.
export interface P3 { x: number; y: number; z: number }

/** faster than this (radians a second) and the picture whips round; further down than this below both what it was looking at
 *  and what it will be (radians), and it dives at the floor: a move like that turns instead */
export const WHIP = 2.1, DIVE = 0.4;
/** how far ahead of it a camera passing over the room looks, m (or as far as what it's looking at, if that's further) */
const AHEAD = 7;

const gaze = (p: P3, t: P3) => { const x = t.x - p.x, y = t.y - p.y, z = t.z - p.z, h = Math.hypot(x, z); return { yaw: Math.atan2(x, z), pitch: Math.atan2(y, h), far: Math.hypot(h, y) }; };
const short = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** What a move of `dur` seconds does to the picture: the fastest it swings (radians a second), and how far down it dives
 *  (radians). `place(k)` is where the camera is, and what it looks at, `k` of its time gone. */
export function ride(place: (k: number) => { p: P3; t: P3 }, dur: number, n = 40) {
  let was = NaN, pitch = 0, ends = 0, low = 0, most = 0;
  for (let k = 0; k <= n; k++) {
    const { p, t } = place(k / n), g = gaze(p, t);
    if (k) most = Math.max(most, Math.hypot(short(g.yaw - was), g.pitch - pitch));
    if (!k || k === n) ends = Math.min(ends, g.pitch);
    low = Math.min(low, g.pitch); was = g.yaw; pitch = g.pitch;
  }
  return { swing: (most * n) / dur, dive: ends - low };
}

/** how far round a turn goes in all (radians), kept from one frame of it to the next */
export interface Way { by?: number }

/** The point to look at from `at`, `e` of the way through a turn that starts at p0 looking at t0, and ends at p1 looking at
 *  t1 (exactly, both). `on` it: the turn is to where t1 is from `at`, so it's in the picture well before the camera gets to
 *  p1 (but a camera on its way over t1 would be spun round by that: then it's to where t1 will be). The way round it set off
 *  is the way it goes: p1 moves a little meanwhile (somebody's standing where you come down), and what was just under half a
 *  turn to the left is then just under half a turn to the right, which was the picture round in one frame. */
export function turned<T extends P3>(e: number, p0: P3, t0: P3, p1: P3, t1: P3, at: P3, on: boolean, out: T, way: Way = {}): T {
  const a = gaze(p0, t0), z = gaze(p1, t1), b = on ? gaze(at, t1) : z, level = a.pitch + (b.pitch - a.pitch) * e;
  const far = a.far + (b.far - a.far) * e, over = at.y - (t0.y + (t1.y - t0.y) * e), down = Math.min(level, -Math.atan2(over, Math.max(AHEAD, far))), k = Math.sin(Math.PI * e) ** 2;
  const round = short(z.yaw - a.yaw) + short(b.yaw - z.yaw), by = way.by = way.by === undefined ? round : way.by + short(round - way.by);
  const pitch = level + (down - level) * k, yaw = a.yaw + by * e, h = Math.cos(pitch) * far;
  out.x = at.x + Math.sin(yaw) * h; out.y = at.y + Math.sin(pitch) * far; out.z = at.z + Math.cos(yaw) * h;
  return out;
}
