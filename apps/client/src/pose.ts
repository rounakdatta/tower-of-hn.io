// Bodies: where every bone of a person is, from a few numbers (standing or in a chair, how far into a step, where their
// hands are). Hands and feet are placed and the elbows and knees follow, so a hand lies on the table, a chin rests in a
// palm, and feet stay where they're planted. The same solver poses the people who act (people.ts, every frame) and the
// audience (audience.ts, a few resting poses worked out once), so someone looks the same whichever of them draws them.
// Person space: metres, feet at the origin, y up, +z where they face, +x their left hand. Pure numbers, no three.js.

export const BONE = { pelvis: 0, chest: 1, head: 2, upperL: 3, foreL: 4, handL: 5, upperR: 6, foreR: 7, handR: 8, thighL: 9, shinL: 10, footL: 11, thighR: 12, shinR: 13, footR: 14 } as const;
export const BONES = 15;
/** numbers a pose takes: per bone, a position and a spare, and a quaternion */
export const POSE = BONES * 8;
/** where their elbows, hands, knees and feet are in it */
export const LIMBS = [BONE.foreL, BONE.handL, BONE.foreR, BONE.handR, BONE.shinL, BONE.footL, BONE.shinR, BONE.footR] as const;

/** Someone 1 m "tall" in look terms (1.72 m with their hair on), at rest */
export const BODY = {
  /** the middle of the head, standing (1.35 of body and 0.17) and on a chair */
  HEAD: 1.52, SEATED_HEAD: 1.19,
  HIP: 0.8, SEAT: 0.505, HIP_X: 0.074, THIGH: 0.385, SHIN: 0.36, ANKLE: 0.055,
  /** the chest bone (between the shoulders), above the hips; how far out the shoulders are */
  CHEST: 0.385, SHOULDER: 0.16, UPPER: 0.232, FORE: 0.212,
  TABLE: 0.74,
} as const;
/** how a height (look.height) stretches someone: the middle of their head, seated (0) to standing (1) */
export const headY = (height: number, stand: number) => SEAT_LIFT * (1 - stand) + 0.54 * height * (1 + 1.5 * stand) + 0.17;
/** how much a chair lifts someone who takes up only 0.54 m of it (the rest is legs) */
export const SEAT_LIFT = 0.48;

/** One hand: where the wrist is, and which way the palm faces */
export type Hand = readonly [x: number, y: number, z: number, px: number, py: number, pz: number];
export interface Rest { l: Hand; r: Hand; /** weight on one leg: hips to the side */ hip?: number; /** feet: how far apart, how far forward the one that isn't bearing weight */ apart?: number; step?: number; /** what's in the right hand: 1 a mug */ holds?: number }

const IN_L: [number, number, number] = [1, 0, 0], IN_R: [number, number, number] = [-1, 0, 0], DOWN: [number, number, number] = [0, -1, 0], BACK: [number, number, number] = [0, 0, -1];
/** How people stand about, listening */
export const STANDING: readonly Rest[] = [
  { l: [-0.222, 0.74, 0.03, ...IN_L], r: [0.222, 0.74, 0.03, ...IN_R], hip: 0.02 },                                     // arms at their sides
  { l: [0.085, 1.015, 0.155, ...BACK], r: [-0.1, 0.985, 0.17, ...BACK], hip: -0.022, apart: 1.15 },                      // arms folded
  { l: [-0.222, 0.745, 0.02, ...IN_L], r: [0.125, 1.0, 0.215, ...IN_R], hip: 0.022, step: 0.05, holds: 1 },              // a mug in one hand
  { l: [-0.165, 0.79, 0.075, 0.6, 0, -0.8], r: [0.222, 0.745, 0.03, ...IN_R], hip: -0.026, step: 0.06 },                 // a hand in a pocket
  { l: [0.045, 1.0, 0.15, 0, 0.5, -0.8], r: [0.055, 1.235, 0.15, -0.3, 0.2, -1], hip: 0.02 },                            // chin in hand, thinking
  { l: [-0.012, 0.845, 0.165, ...BACK], r: [0.03, 0.85, 0.185, ...BACK], apart: 1.05 },                                  // hands clasped
  { l: [-0.03, 0.845, -0.155, 0, 0, 1], r: [0.045, 0.86, -0.165, 0, 0, 1], hip: 0.012, apart: 1.1 },                     // hands behind their back
  { l: [-0.222, 0.74, 0.03, ...IN_L], r: [0.168, 0.885, 0.045, -0.7, 0, -0.5], hip: 0.03, step: 0.05 },                  // a hand on a hip
];
/** How people sit at a table, listening (the table's edge is 0.3 m in front of them, its top at 0.74) */
export const SITTING: readonly Rest[] = [
  { l: [-0.055, 0.775, 0.375, ...DOWN], r: [0.06, 0.785, 0.365, ...DOWN] },                                              // hands together on the table
  { l: [-0.19, 0.772, 0.355, ...DOWN], r: [0.175, 0.772, 0.375, ...DOWN] },                                              // forearms on the table
  { l: [-0.06, 0.775, 0.36, ...DOWN], r: [0.075, 0.965, 0.185, -0.2, 0.3, -1] },                                         // chin in hand
  { l: [0.095, 0.728, 0.135, ...BACK], r: [-0.105, 0.7, 0.15, ...BACK] },                                                  // arms folded, back in the chair
  { l: [-0.1, 0.6, 0.2, ...DOWN], r: [0.15, 0.8, 0.39, ...IN_R], holds: 1 },                                             // a mug
  { l: [-0.095, 0.605, 0.2, ...DOWN], r: [0.095, 0.605, 0.2, ...DOWN] },                                                 // hands in their lap
];

const UP_L: [number, number, number] = [0.35, 0.85, -0.1], UP_R: [number, number, number] = [-0.35, 0.85, -0.1];
/** What hands do while someone talks (they go there and back from how they rest): on their feet, then in a chair */
export const TALKING: readonly Rest[] = [
  { l: [-0.222, 0.745, 0.03, ...IN_L], r: [0.165, 1.03, 0.255, ...UP_R], hip: 0.015 },                                  // a hand held out, palm up
  { l: [-0.14, 1.02, 0.255, ...UP_L], r: [0.145, 1.0, 0.265, ...UP_R] },                                                 // both hands open: "so..."
  { l: [-0.125, 1.13, 0.235, 0.5, 0.1, 0.6], r: [0.222, 0.745, 0.03, ...IN_R], hip: -0.015 },                            // making a point
  { l: [-0.19, 0.772, 0.355, ...DOWN], r: [0.16, 0.945, 0.32, ...UP_R] },
  { l: [-0.145, 0.935, 0.315, ...UP_L], r: [0.15, 0.915, 0.33, ...UP_R] },
  { l: [-0.13, 1.03, 0.27, 0.5, 0.1, 0.6], r: [0.175, 0.772, 0.375, ...DOWN] },
];

/** Everything a pose is made of. The caller keeps one and changes its numbers (nothing here makes garbage). */
export interface Stance {
  /** 0 in a chair, 1 on their feet */
  stand: number; height: number; width: number;
  /** the middle of the head (person space, metres) */
  hx: number; hy: number; hz: number;
  /** the head's own rotation: nod, yaw, roll */
  hp: number; hw: number; hr: number;
  /** which way the shoulders are turned from the feet; shoulders up (a shrug), metres */
  turn: number; shrug: number;
  /** wrists and palms */
  l: Float64Array; r: Float64Array;
  /** how far round a step they are (radians: 2 pi is two steps) and how long a step is (0: standing still) */
  stride: number; reach: number;
  hip: number; apart: number; step: number;
}
export const stance = (): Stance => ({ stand: 1, height: 1, width: 1, hx: 0, hy: BODY.HEAD, hz: 0, hp: 0, hw: 0, hr: 0, turn: 0, shrug: 0,
  l: new Float64Array(6), r: new Float64Array(6), stride: 0, reach: 0, hip: 0, apart: 1, step: 0 });

// scratch space: a vector is an offset into V, a quaternion an offset into Q
const V = new Float64Array(3 * 16), Q = new Float64Array(4 * 4);
const A = 0, B = 3, C = 6, D = 9, X = 12, Y = 15, Z = 18, POLE = 21, HIPS = 24, CHEST = 27;
const put = (o: number, x: number, y: number, z: number) => { V[o] = x; V[o + 1] = y; V[o + 2] = z; };
const norm = (o: number) => { const l = Math.sqrt(V[o] * V[o] + V[o + 1] * V[o + 1] + V[o + 2] * V[o + 2]) || 1; V[o] /= l; V[o + 1] /= l; V[o + 2] /= l; };
const dot = (a: number, b: number) => V[a] * V[b] + V[a + 1] * V[b + 1] + V[a + 2] * V[b + 2];
/** to = a x b */
const cross = (a: number, b: number, to: number) => put(to, V[a + 1] * V[b + 2] - V[a + 2] * V[b + 1], V[a + 2] * V[b] - V[a] * V[b + 2], V[a] * V[b + 1] - V[a + 1] * V[b]);
/** yaw, then pitch, then roll (three's 'YXZ') */
function turnQ(o: number, pitch: number, yaw: number, roll: number) {
  const c1 = Math.cos(pitch / 2), s1 = Math.sin(pitch / 2), c2 = Math.cos(yaw / 2), s2 = Math.sin(yaw / 2), c3 = Math.cos(roll / 2), s3 = Math.sin(roll / 2);
  Q[o] = s1 * c2 * c3 + c1 * s2 * s3; Q[o + 1] = c1 * s2 * c3 - s1 * c2 * s3; Q[o + 2] = c1 * c2 * s3 - s1 * s2 * c3; Q[o + 3] = c1 * c2 * c3 + s1 * s2 * s3;
}
/** the rotation whose axes are the unit vectors X, Y, Z */
function frameQ(o: number) {
  const a = V[X], b = V[Y], c = V[Z], d = V[X + 1], e = V[Y + 1], f = V[Z + 1], g = V[X + 2], h = V[Y + 2], i = V[Z + 2], t = a + e + i;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); Q[o + 3] = 0.25 / s; Q[o] = (h - f) * s; Q[o + 1] = (c - g) * s; Q[o + 2] = (d - b) * s; }
  else if (a > e && a > i) { const s = 2 * Math.sqrt(1 + a - e - i); Q[o + 3] = (h - f) / s; Q[o] = 0.25 * s; Q[o + 1] = (b + d) / s; Q[o + 2] = (c + g) / s; }
  else if (e > i) { const s = 2 * Math.sqrt(1 + e - a - i); Q[o + 3] = (c - g) / s; Q[o] = (b + d) / s; Q[o + 1] = 0.25 * s; Q[o + 2] = (f + h) / s; }
  else { const s = 2 * Math.sqrt(1 + i - a - e); Q[o + 3] = (d - b) / s; Q[o] = (c + g) / s; Q[o + 1] = (f + h) / s; Q[o + 2] = 0.25 * s; }
}
/** V[to] = V[at] + the vector (x, y, z) turned by quaternion q */
function reach(to: number, at: number, q: number, x: number, y: number, z: number) {
  const a = Q[q], b = Q[q + 1], c = Q[q + 2], w = Q[q + 3];
  const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  put(to, V[at] + x + w * tx + b * tz - c * ty, V[at + 1] + y + w * ty + c * tx - a * tz, V[at + 2] + z + w * tz + a * ty - b * tx);
}
function bone(out: Float32Array, o: number, k: number, at: number, q: number) {
  const j = o + k * 8;
  out[j] = V[at]; out[j + 1] = V[at + 1]; out[j + 2] = V[at + 2]; out[j + 3] = 1;
  out[j + 4] = Q[q]; out[j + 5] = Q[q + 1]; out[j + 6] = Q[q + 2]; out[j + 7] = Q[q + 3];
}
/**
 * Two bones from V[A] toward V[B] (l1, then l2 long), bending toward V[POLE]: writes both, leaves the joint in V[C], the
 * end in V[D] (short of B if it's out of reach) and the hinge in V[X]. Limbs hang down -y in their own space, so they
 * share one hinge and the joint between them can be blended without a twist.
 */
function limb(out: Float32Array, o: number, k: number, l1: number, l2: number) {
  let dx = V[B] - V[A], dy = V[B + 1] - V[A + 1], dz = V[B + 2] - V[A + 2];
  const far = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, d = Math.max(Math.abs(l1 - l2) + 0.01, Math.min(far, (l1 + l2) * 0.998));
  dx /= far; dy /= far; dz /= far;
  put(D, V[A] + dx * d, V[A + 1] + dy * d, V[A + 2] + dz * d);
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out1 = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  put(Y, dx, dy, dz);
  let p = dot(POLE, Y);
  put(Z, V[POLE] - dx * p, V[POLE + 1] - dy * p, V[POLE + 2] - dz * p);
  if (dot(Z, Z) < 1e-6) { p = dz; put(Z, -dx * p, -dy * p, 1 - dz * p); }
  norm(Z);
  put(C, V[A] + dx * along + V[Z] * out1, V[A + 1] + dy * along + V[Z + 1] * out1, V[A + 2] + dz * along + V[Z + 2] * out1);
  cross(Z, Y, X); norm(X);                              // the hinge
  const hx = V[X], hy = V[X + 1], hz = V[X + 2];
  for (let n = 0; n < 2; n++) {
    const from = n ? C : A, to = n ? D : C;
    put(Y, V[from] - V[to], V[from + 1] - V[to + 1], V[from + 2] - V[to + 2]); norm(Y);
    put(X, hx, hy, hz);
    cross(X, Y, Z); norm(Z);
    frameQ(8);
    bone(out, o, k + n, from, 8);
  }
}

/**
 * A step: where a foot is, `phase` of the way round (0..2 pi: the first half on the ground, the second in the air).
 * On the ground it goes back at exactly the speed the body goes forward (no skating); in the air it swings through.
 * Returns how far forward (in half steps, 1..-1); STEP[0] how high the ankle lifts (0..1), STEP[1] how the foot tips
 * (+ heel up).
 */
const STEP = new Float64Array(2);
export function footfall(phase: number, out = STEP): number {
  const u = (((phase / (2 * Math.PI)) % 1) + 1) % 1;
  if (u < 0.5) {
    const k = u * 2;                                    // heel down at 0, over it, heel up from 0.7
    const up = Math.max(0, (k - 0.7) / 0.3);
    out[0] = up * up * 0.35; out[1] = up * up * 0.75 - Math.max(0, 1 - k / 0.18) * 0.3;
    return 1 - 2 * k;
  }
  const k = (u - 0.5) * 2, s = k * k * (3 - 2 * k), lift = Math.sin(Math.PI * k);
  out[0] = 0.35 * (1 - k) * (1 - k) + lift * 0.85; out[1] = 0.75 * (1 - k) * (1 - k) * (1 - k) - 0.3 * k * k * k;
  return -1 + 2 * s;
}
/** metres a body moves for each radian of stride, taking half steps `reach` long */
export const paceOf = (reach_: number) => (2 * reach_) / Math.PI;

/** Every bone of someone standing or sitting like this, into `out` at `o` (POSE numbers) */
export function solve(out: Float32Array, o: number, s: Stance) {
  const { stand, width: w } = s, sit = 1 - stand, k = headY(s.height, 1) / BODY.HEAD, lean = Math.sin(Math.PI * Math.min(1, Math.max(0, stand)));
  const st = Math.sin(s.turn), ct = Math.cos(s.turn), moving = Math.min(1, s.reach / 0.12);
  // feet first (across, up, forward): flat under the knees in a chair, under the hips standing, or part of a step
  const leg = BODY.THIGH + BODY.SHIN, tall = 1 + (k - 1) * stand;
  const F = FEET;
  let hipY = BODY.SEAT * sit + BODY.HIP * k * stand;
  for (let n = 0; n < 2; n++) {
    const side = n ? 1 : -1, f = n * 5;
    const z = s.reach > 0 ? footfall(s.stride + (n ? Math.PI : 0)) : 0, lift = s.reach > 0 ? STEP[0] * moving : 0, tip = s.reach > 0 ? STEP[1] * moving : 0;
    const free = (n ? s.hip < 0 : s.hip > 0) ? 1 : 0;   // the leg that isn't bearing the weight stands a little ahead
    F[f] = side * (BODY.HIP_X * (1 + 0.28 * sit) + 0.012 * s.apart) * (1 - 0.35 * moving);
    F[f + 1] = BODY.ANKLE + lift * 0.1;
    F[f + 2] = 0.285 * sit * (1 - 0.25 * lean) + z * s.reach + free * s.step * (1 - moving) - 0.01 * stand;
    F[f + 3] = tip;
    F[f + 4] = side * (0.2 - 0.16 * moving);
    // hips no higher than the legs reach
    const dz = F[f + 2] * (s.reach > 0 || sit < 0.02 ? 1 : 0), room = leg * tall * 0.996;
    if (stand > 0.98) hipY = Math.min(hipY, F[f + 1] + Math.sqrt(Math.max(0.01, room * room - dz * dz)));
  }
  // hips: over the feet, or in the chair; back a little when the shoulders go forward
  const forward = s.hx * st + s.hz * ct;
  put(HIPS, (s.hip + (moving ? Math.sin(s.stride) * 0.014 * moving : 0)) * stand, hipY, -0.045 * sit - forward * 0.14 * stand);
  put(D, s.hx / w - V[HIPS], s.hy - V[HIPS + 1], s.hz / w - V[HIPS + 2]);
  const fwd = V[D] * st + V[D + 2] * ct, right = V[D] * ct - V[D + 2] * st, bend = Math.atan2(fwd, V[D + 1]), slant = Math.atan2(right, V[D + 1]);
  const twist = moving * Math.sin(s.stride) * 0.12;
  turnQ(0, bend * 0.45 - 0.1 * sit, s.turn * 0.35 + twist, s.hip * 3 * stand);
  bone(out, o, BONE.pelvis, HIPS, 0);
  out[o + 3] = stand;
  const up = BODY.CHEST / (BODY.HEAD - BODY.HIP);
  put(CHEST, V[HIPS] + V[D] * up, V[HIPS + 1] + V[D + 1] * up, V[HIPS + 2] + V[D + 2] * up);
  // (a back in a chair is a little round: the chest sits behind the straight line from hips to head)
  V[CHEST] -= st * 0.022 * (0.4 + sit); V[CHEST + 2] -= ct * 0.022 * (0.4 + sit);
  turnQ(4, bend + 0.03, s.turn - twist * 0.7, -slant);
  bone(out, o, BONE.chest, CHEST, 4);
  put(A, s.hx / w, s.hy, s.hz / w);
  turnQ(8, s.hp, s.hw, s.hr);
  bone(out, o, BONE.head, A, 8);
  // legs
  for (let n = 0; n < 2; n++) {
    const side = n ? 1 : -1, f = n * 5;
    reach(A, HIPS, 0, side * BODY.HIP_X, -0.012, 0);
    put(B, F[f], F[f + 1], F[f + 2]);
    put(POLE, side * (0.16 + 0.1 * sit), 0.05, 1);
    limb(out, o, n ? BONE.thighR : BONE.thighL, BODY.THIGH * tall, BODY.SHIN * tall);
    turnQ(8, F[f + 3], F[f + 4], 0);
    put(A, V[D], V[D + 1], V[D + 2]);
    bone(out, o, n ? BONE.footR : BONE.footL, A, 8);
  }
  // arms: from the shoulders to wherever the hands are
  for (let n = 0; n < 2; n++) {
    const side = n ? 1 : -1, h = n ? s.r : s.l;
    reach(A, CHEST, 4, side * BODY.SHOULDER, -0.016 + s.shrug, 0);
    put(B, h[0] / w, h[1], h[2] / w);
    // elbows hang down, a little out and back; a hand up by the face or out in front brings them forward
    const high = Math.max(0, Math.min(1, (h[1] - V[CHEST + 1] + 0.12) / 0.25)), across = Math.max(0, -side * h[0]) * 3;
    put(POLE, side * (0.42 + across) * ct - 0.35 * (1 - high) * st, -1, -side * (0.42 + across) * st - 0.35 * (1 - high) * ct);
    limb(out, o, n ? BONE.upperR : BONE.upperL, BODY.UPPER * k, BODY.FORE * k);
    // the hand goes on along the forearm, turned about it until the palm faces the way it should
    put(Y, V[C] - V[D], V[C + 1] - V[D + 1], V[C + 2] - V[D + 2]); norm(Y);
    put(Z, h[3], h[4], h[5]);
    const p = dot(Z, Y);
    put(Z, V[Z] - V[Y] * p, V[Z + 1] - V[Y + 1] * p, V[Z + 2] - V[Y + 2] * p);
    if (dot(Z, Z) < 1e-4) { put(X, 1, 0, 0); cross(X, Y, Z); }
    norm(Z); cross(Y, Z, X);
    frameQ(8);
    put(A, V[D], V[D + 1], V[D + 2]);
    bone(out, o, n ? BONE.handR : BONE.handL, A, 8);
  }
}
const FEET = new Float64Array(10);

/** Which resting poses are `phase`'s own: [in a chair: their usual one, the one they shift to now and then; standing: the
 *  same], as rows of restPoses() */
export function restsOf(phase: number): [sit: number, sit2: number, stand: number, stand2: number] {
  const a = (phase * 13.7) % 1, b = (phase * 29.3) % 1, two = (n: number, base: number) => {
    const u = Math.floor(a * n) % n;
    return [base + u, base + ((u + 1 + (Math.floor(b * (n - 1)) % (n - 1))) % n)] as const;
  };
  const [s, s2] = two(SITTING.length, STANDING.length), [t, t2] = two(STANDING.length, 0);
  return [s, s2, t, t2];
}
/** How far someone has shifted from their usual pose to their other one at time t: every quarter of a minute or so they
 *  change over, in about a second, each in their own time. (audience.ts says the same in the shader) */
export function shifted(phase: number, t: number) {
  const every = 16 + 12 * ((phase * 7.3) % 1), u = t / every + phase * 9, cell = Math.floor(u), k = Math.min(1, ((u - cell) * every) / 1.3), w = k * k * (3 - 2 * k);
  return cell % 2 ? w : 1 - w;
}
export const RESTS: readonly Rest[] = [...STANDING, ...SITTING];
/** restPoses()'s rows: where TALKING starts, and how many there are of each kind (standing, then sitting) */
export const TALK_ROW = RESTS.length, TALKS = TALKING.length / 2;
/** Someone's hands and stance at rest into `s`: between their two poses in a chair (`ids` 0, 1) and on their feet (2, 3), as
 *  far out of the chair as `s.stand` says. Standing, the hands go with the shoulders. Returns how much of a mug they hold. */
export function restInto(s: Stance, ids: ArrayLike<number>, k: number): number {
  const up = s.stand * s.stand * (3 - 2 * s.stand), st = Math.sin(s.turn), ct = Math.cos(s.turn);
  s.l.fill(0); s.r.fill(0); s.hip = s.step = 0; s.apart = 0;
  let mug = 0;
  for (let j = 0; j < 4; j++) {
    const w = (j < 2 ? 1 - up : up) * (j % 2 ? k : 1 - k), p = RESTS[ids[j]], on = j > 1;
    if (w < 1e-4) continue;
    for (let n = 0; n < 2; n++) {
      const h = n ? p.r : p.l, to = n ? s.r : s.l;
      for (let q = 0; q < 6; q += 3) {
        const x = h[q] * s.width, z = h[q + 2] * s.width;
        to[q] += w * (on ? x * ct + z * st + (q ? 0 : s.hx * 0.5) : x);
        to[q + 1] += w * (h[q + 1] * (on && !q ? headY(s.height, 1) / BODY.HEAD : 1));
        to[q + 2] += w * (on ? z * ct - x * st + (q ? 0 : s.hz * 0.5) : z);
      }
    }
    s.hip += w * (p.hip ?? 0); s.apart += w * (p.apart ?? 1); s.step += w * (p.step ?? 0); mug += w * (p.holds ?? 0);
  }
  return mug;
}

/** One hand (n 1: the right) `w` of the way from how it rests, in `s`, to where it's asked to be: `v` from `k` on, the wrist
 *  from the middle of the head, the way the shoulders face, then the palm. What's up by the face goes with the head, the rest
 *  with the chest. And wherever it's coming from, it goes by in front of its own shoulder, not through it: straight up from
 *  behind their back, or down from over their head to their side, the elbow whipped round from one side of the arm to the other
 *  in two frames. */
export function ask(s: Stance, n: number, v: ArrayLike<number>, k: number, w: number) {
  const h = n ? s.r : s.l, ct = Math.cos(s.turn), sn = Math.sin(s.turn), f = 0.55 + 0.45 * Math.max(0, Math.min(1, (v[k + 1] + 0.38) / 0.2)), out = (n ? 1 : -1) * BODY.SHOULDER * s.width;
  h[0] += (s.hx * f + v[k] * ct + v[k + 2] * sn - h[0]) * w; h[1] += (s.hy + v[k + 1] - h[1]) * w; h[2] += (s.hz * f + v[k + 2] * ct - v[k] * sn - h[2]) * w;
  h[3] += (v[k + 3] * ct + v[k + 5] * sn - h[3]) * w; h[4] += (v[k + 4] - h[4]) * w; h[5] += (v[k + 5] * ct - v[k + 3] * sn - h[5]) * w;
  // (from the shoulder: to the side, up, ahead. 1 level with it, 0 from half a metre off)
  const x = h[0] - s.hx * 0.5 - out * ct, y = h[1] - s.hy + 0.34, z = h[2] - s.hz * 0.5 + out * sn, side = x * ct - z * sn, ahead = x * sn + z * ct;
  const level = Math.max(0, 1 - (side * side + y * y) / 0.2) ** 2, by = Math.max(0, CLEAR * level - ahead * Math.min(1, level * 2)) * Math.min(1, w * 4);
  h[0] += by * sn; h[2] += by * ct;
}
/** how far ahead of its shoulder a wrist goes by (m) */
const CLEAR = 0.18;
/** Somebody in the crowd has the word at their table: how far into it they are (0..1), and how far up their hands are, in which
 *  of TALKING's gestures. (audience.ts: busy()) */
export interface Busy { talk: number; up: number; how: number }
/** Where a hand is in TALKING's gesture `how`, as ask() is told it (`v` from `k` on): somebody this tall and this wide, out of
 *  the crowd with their hands up, whose hands are an actor's from here on. */
export function gesturing(how: number, n: number, height: number, width: number, v: Float64Array, k: number) {
  const h = n ? TALKING[how].r : TALKING[how].l, stand = how < TALKS ? 1 : 0, rise = Math.max(0, Math.min(1, (h[1] - 0.8) / 0.35));
  // (the crowd's shader stretches the pose: all of it standing, in a chair what's above the table: audience.ts)
  const y = stand ? (h[1] * headY(height, 1)) / BODY.HEAD : h[1] + (headY(height, 0) - BODY.SEATED_HEAD) * rise * rise * (3 - 2 * rise);
  v[k] = h[0] * width; v[k + 1] = y - headY(height, stand); v[k + 2] = h[2] * width; v[k + 3] = h[3]; v[k + 4] = h[4]; v[k + 5] = h[5];
}

/** The resting poses, solved for someone of average build: STANDING, SITTING, then TALKING, a row each (the audience's shader
 *  reads them). Everyone's head is where it would be anyway: the poses are what the rest of them does. */
export function restPoses(): Float32Array {
  const all = [...RESTS, ...TALKING], out = new Float32Array(all.length * POSE), s = stance();
  all.forEach((p, i) => {
    s.stand = i < STANDING.length || (i >= TALK_ROW && i < TALK_ROW + TALKS) ? 1 : 0;
    s.hy = headY(1, s.stand);
    s.l.set(p.l); s.r.set(p.r); s.hip = p.hip ?? 0; s.apart = p.apart ?? 1; s.step = p.step ?? 0;
    solve(out, i * POSE, s);
    out[i * POSE + BONE.handR * 8 + 3] = p.holds ?? 0;
    // (a rotation has two spellings; everyone uses the first pose's, so two poses can be mixed number by number)
    for (let k = 0; k < BONES; k++) {
      const q = i * POSE + k * 8 + 4, q0 = k * 8 + 4;
      if (out[q] * out[q0] + out[q + 1] * out[q0 + 1] + out[q + 2] * out[q0 + 2] + out[q + 3] * out[q0 + 3] < 0) for (let j = 0; j < 4; j++) out[q + j] *= -1;
    }
  });
  return out;
}
