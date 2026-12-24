// Faces, and from where they can be seen: how far round someone's gets to whoever they're talking to, and which way to
// film it from, past everyone else's head. For the camera that follows the floor on foot (the director has its own,
// stricter scoring for the shots of a table). Pure numbers.

export interface Dot { x: number; y: number; z: number }

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** How far round someone's face gets for a point `total` to their side (radians): the shoulders, then the neck; the eyes do
 *  the rest */
export function reach(total: number) { const turn = clamp(total * 0.55, -0.85, 0.85); return turn + clamp(total - turn, -1.1, 1.1); }
/** Whether whoever has the floor turns to the one they answer, `total` to their side. Not when that's someone off at another
 *  table (`away`) behind them: this table gets the answer then, not the back of a head for as long as it lasts. */
export const turnsTo = (total: number, away: boolean) => !away || Math.abs(total) < 1.2;
/** how far from a table's edge its own company reaches (m) */
export const COMPANY = 3.2;

/** How much of a face, seen from `eye`, is behind a head at `h`: 0 none of it, 1 all of it (heads are balls, 19 cm in radius) */
export function hidden(eye: Dot, face: Dot, h: Dot): number {
  const dx = face.x - eye.x, dy = face.y - eye.y, dz = face.z - eye.z, l2 = dx * dx + dy * dy + dz * dz || 1e-9;
  const t = ((h.x - eye.x) * dx + (h.y - eye.y) * dy + (h.z - eye.z) * dz) / l2;
  if (t <= 0 || t >= 0.97) return 0;                     // (behind the lens, or no nearer than the face itself)
  const d = Math.hypot(h.x - eye.x - dx * t, h.y - eye.y - dy * t, h.z - eye.z - dz * t), f = 0.19 * t;
  return Math.max(0, Math.min(1, (0.19 + f - d) / (2 * f)));
}

/** how far round from the best angle it's worth going (radians), nearest first: past this the face is a profile */
const ROUND = [0, 0.22, -0.22, 0.44, -0.44, 0.66, -0.66, 0.9, -0.9];
/**
 * The angle round a table's middle `c` (atan2(z, x), `r` out and `y` up) from which to film a face: `a0`, unless someone's
 * head is in the way, and then the nearest that sees past them, or the one that sees most of it. `look`: which way the face
 * will be turned (atan2(x, z)), where that's known: rather its three-quarters than its profile.
 */
export function clearest(c: { x: number; z: number }, r: number, y: number, a0: number, face: Dot, others: readonly Dot[], look?: number): number {
  let best = a0, cost = Infinity;
  for (const off of ROUND) {
    const eye = { x: c.x + Math.cos(a0 + off) * r, y, z: c.z + Math.sin(a0 + off) * r };
    let k = Math.abs(off) * 0.5;
    if (look !== undefined) { const d = look - Math.atan2(eye.x - face.x, eye.z - face.z); k += Math.max(0, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) - 0.35) * 1.4; }
    for (const h of others) {
      k += hidden(eye, face, h) * 3;
      const near = Math.hypot(h.x - eye.x, h.y - eye.y, h.z - eye.z);
      if (near < 0.7) k += (0.7 - near) * 6;             // (nor from the inside of someone)
      // (nor with the side of somebody else's head filling the picture)
      const ahead = (h.x - eye.x) * (face.x - eye.x) + (h.z - eye.z) * (face.z - eye.z) > 0.5 * near * Math.hypot(face.x - eye.x, face.z - eye.z);
      if (ahead && near < 1.2) k += (1.2 - near) * 2.5;
    }
    if (k < cost - 1e-6) { cost = k; best = a0 + off; }
  }
  return best;
}

interface Spot { x: number; z: number }
/** (on the floor plan) Would somebody whose head is at `head`, turned to `c`, have their back to you at `at`, or an ear? */
export function facesAway(at: Spot, head: Spot, c: Spot) {
  const x = at.x - head.x, z = at.z - head.z, u = c.x - head.x, v = c.z - head.z;
  return x * u + z * v < 0.2 * Math.hypot(x, z) * Math.hypot(u, v);
}
/** (on the floor plan) Which way to look from `at` (atan2(x, z)): at `mid`, or turned from there toward `head` just far enough
 *  that they're no more than `most` (radians) to the side. */
export function toSee(at: Spot, mid: Spot, head: Spot, most: number): number {
  const a = Math.atan2(mid.x - at.x, mid.z - at.z), d = Math.atan2(head.x - at.x, head.z - at.z) - a, off = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.abs(off) <= most ? a : a + off - Math.sign(off) * most;
}
/** (on the floor plan) Half way from a to b; or, where the way there goes over `c`, the point beside it, `clear` of it. */
export function past(c: Spot, a: Spot, b: Spot, clear: number): Spot {
  const x = b.x - a.x, z = b.z - a.z, l = Math.hypot(x, z) || 1, along = ((c.x - a.x) * x + (c.z - a.z) * z) / l, side = ((c.x - a.x) * z - (c.z - a.z) * x) / l;
  if (along < 0.1 || along > l - 0.1 || Math.abs(side) >= clear) return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const off = side > 0 ? side - clear : side + clear;
  return { x: a.x + (x * along + z * off) / l, z: a.z + (z * along - x * off) / l };
}
