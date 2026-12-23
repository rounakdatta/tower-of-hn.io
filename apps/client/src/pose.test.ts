// Bodies hold together: limbs keep their length whatever the hands do, hands go where they're put, feet stay where they're
// planted, nobody's hand is in the table, and getting up from a chair is one movement with no jump in it.
// Run with: node --test apps/client/src/pose.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solve, stance, footfall, paceOf, restInto, restPoses, restsOf, shifted, headY, BODY, BONE, BONES, POSE, RESTS, STANDING, SITTING, TALKING, TALK_ROW, TALKS, type Stance } from './pose.ts';
import { rng } from './floorgen.ts';

const out = new Float32Array(POSE);
const at = (b: number, o = out, from = 0) => [o[from + b * 8], o[from + b * 8 + 1], o[from + b * 8 + 2]];
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** someone standing or sitting in any of the ways the page can ask for */
function anyone(r: () => number): Stance {
  const s = stance();
  s.height = 0.9 + r() * 0.2; s.width = 0.9 + r() * 0.25; s.stand = r() < 0.4 ? 1 : r() < 0.5 ? 0 : r();
  s.turn = (r() - 0.5) * 1.6; s.shrug = r() * 0.03; s.reach = r() < 0.3 ? r() * 0.3 : 0; s.stride = r() * 20;
  s.hx = (r() - 0.5) * 0.2; s.hz = (r() - 0.4) * 0.25; s.hy = headY(s.height, s.stand) - r() * 0.04;
  const ids = restsOf(r()); restInto(s, ids, r());
  if (r() < 0.5) { const p = TALKING[Math.floor(r() * TALKING.length)]; s.l.set(p.l); s.r.set(p.r); }
  return s;
}

test('arms and legs keep their length, every joint is somewhere, and every rotation is one', () => {
  const r = rng(7);
  for (let n = 0; n < 3000; n++) {
    const s = anyone(r), k = headY(s.height, 1) / BODY.HEAD, tall = 1 + (k - 1) * s.stand;
    solve(out, 0, s);
    for (const [a, b, long] of [[BONE.upperL, BONE.foreL, BODY.UPPER * k], [BONE.foreL, BONE.handL, BODY.FORE * k], [BONE.upperR, BONE.foreR, BODY.UPPER * k], [BONE.foreR, BONE.handR, BODY.FORE * k],
      [BONE.thighL, BONE.shinL, BODY.THIGH * tall], [BONE.shinL, BONE.footL, BODY.SHIN * tall], [BONE.thighR, BONE.shinR, BODY.THIGH * tall], [BONE.shinR, BONE.footR, BODY.SHIN * tall]] as const) {
      assert.ok(Math.abs(dist(at(a), at(b)) - long) < 1e-3, `bone ${a}: ${dist(at(a), at(b)).toFixed(3)} m, not ${long.toFixed(3)} (${JSON.stringify(s)})`);
    }
    for (let b = 0; b < BONES; b++) {
      const q = Array.from(out.subarray(b * 8 + 4, b * 8 + 8));
      assert.ok(at(b).every(Number.isFinite) && Math.abs(Math.hypot(...q) - 1) < 1e-4, `bone ${b}: ${at(b)} ${q}`);
    }
  }
});

test('a hand at rest is where its pose says, and never in the table', () => {
  const poses = restPoses(), all = [...RESTS, ...TALKING];
  assert.equal(poses.length, all.length * POSE);
  all.forEach((p, i) => {
    const seated = !(i < STANDING.length || (i >= TALK_ROW && i < TALK_ROW + TALKS));
    for (const [hand, want] of [[BONE.handL, p.l], [BONE.handR, p.r]] as const) {
      const h = at(hand, poses, i * POSE);
      assert.ok(dist(h, [want[0], want[1], want[2]]) < 0.012, `pose ${i}: the hand is ${(dist(h, [want[0], want[1], want[2]]) * 100).toFixed(1)} cm from where it should be`);
      // the table's edge is 0.3 m in front of whoever sits, its top 0.715 to 0.765 m up
      if (seated && h[2] > 0.3) assert.ok(h[1] > 0.765, `pose ${i}: a hand at ${h[1].toFixed(3)} m`);
    }
    // (knees go under it, and forward, never back)
    for (const [hip, knee, foot] of [[BONE.thighL, BONE.shinL, BONE.footL], [BONE.thighR, BONE.shinR, BONE.footR]]) {
      const [H, K, F] = [hip, knee, foot].map((b) => at(b, poses, i * POSE));
      if (seated) assert.ok(K[1] < 0.7, `pose ${i}: a knee at ${K[1].toFixed(2)} m`);
      assert.ok(K[2] >= H[2] + (F[2] - H[2]) * ((H[1] - K[1]) / (H[1] - F[1])) - 1e-3, `pose ${i}: a knee bent backwards`);
    }
  });
});

test('people of every size keep both feet flat on the floor, however they lean and wherever their hands are', () => {
  const r = rng(11);
  for (let n = 0; n < 1000; n++) {
    const s = anyone(r); s.reach = 0; s.stand = 1;
    solve(out, 0, s);
    for (const f of [BONE.footL, BONE.footR]) assert.ok(Math.abs(at(f)[1] - BODY.ANKLE) < 0.004, `a foot at ${at(f)[1].toFixed(3)} m`);
  }
});

test('walking, the foot on the ground stays where it came down: no skating', () => {
  const s = stance(); s.l.set(STANDING[0].l); s.r.set(STANDING[0].r); s.reach = 0.24;
  for (const height of [0.92, 1, 1.08]) {
    s.height = height; s.hy = headY(height, 1);
    let was: number[] | null = null, down = 0, steps = 0;
    for (let phase = 0; phase < Math.PI * 4; phase += 0.02) {
      s.stride = phase; solve(out, 0, s);
      const z = phase * paceOf(s.reach), u = (phase / (2 * Math.PI)) % 1, foot = at(BONE.footL);
      foot[2] += z;                                        // (in the room: the body has come this far)
      // (from flat on the floor until the heel lifts, against where it came down: a slip adds up)
      if (u < 0.33) { if (was) { assert.ok(Math.abs(foot[2] - was[2]) < 0.004, `slid ${((foot[2] - was[2]) * 100).toFixed(1)} cm at ${u.toFixed(2)}`); down++; } else { steps++; was = foot; } } else was = null;
    }
    assert.ok(down > 150 && steps === 2);
  }
  // half a step ahead as it comes down, half a step behind as it leaves, and off the ground in between
  assert.ok(Math.abs(footfall(0) - 1) < 1e-9 && Math.abs(footfall(Math.PI - 1e-9) + 1) < 1e-6);
  const lift = new Float64Array(2); footfall(Math.PI * 1.5, lift); assert.ok(lift[0] > 0.5);
});

test('getting up from a chair is one movement: no bone jumps, for anyone, whatever their hands were doing', () => {
  const now = new Float32Array(POSE), before = new Float32Array(POSE);
  for (let who = 0; who < 40; who++) {
    const s = stance(), ids = restsOf(who / 40);
    s.height = 0.92 + (who % 5) * 0.04; s.width = 0.95 + (who % 3) * 0.06;
    let most = 0;
    for (let k = 0; k <= 200; k++) {
      s.stand = k / 200; s.hy = headY(s.height, s.stand); restInto(s, ids, 0);
      solve(now, 0, s);
      if (k) for (let b = 0; b < BONES; b++) most = Math.max(most, dist(at(b, now), at(b, before)));
      before.set(now);
    }
    // (the head goes up 0.33 m in 200 of these; a hand further, from the table to their side)
    assert.ok(most < 0.025, `${who}: something moved ${(most * 100).toFixed(1)} cm at once`);
  }
});

test('everyone has two ways of their own to sit and to stand, and shifts between them now and then, not all together', () => {
  const pairs = new Set<string>();
  for (let i = 0; i < 400; i++) {
    const [a, b, c, d] = restsOf(i / 400);
    assert.ok(a !== b && c !== d && a >= STANDING.length && b >= STANDING.length && a < RESTS.length && b < RESTS.length && c < STANDING.length && d < STANDING.length);
    pairs.add(`${a},${b},${c},${d}`);
  }
  assert.ok(pairs.size > 60, `${pairs.size} ways to be in a room`);
  // on the move about a tenth of the time, and at any moment few are
  let moving = 0, most = 0;
  for (let t = 0; t < 60; t += 0.25) { let n = 0; for (let i = 0; i < 200; i++) { const k = shifted(i / 200, t); assert.ok(k >= 0 && k <= 1); if (k > 0.02 && k < 0.98) n++; } moving += n; most = Math.max(most, n); }
  assert.ok(moving / (240 * 200) < 0.12 && moving > 0 && most < 40, `${most} of 200 moving at once`);
  // at rest in one pose, the hands are that pose's
  const s = stance(); s.stand = 0; s.hy = headY(1, 0);
  for (let i = 0; i < SITTING.length; i++) { restInto(s, [STANDING.length + i, STANDING.length, 0, 1], 0); assert.ok(dist(Array.from(s.l), [...SITTING[i].l]) < 1e-9 && dist(Array.from(s.r), [...SITTING[i].r]) < 1e-9); }
});
