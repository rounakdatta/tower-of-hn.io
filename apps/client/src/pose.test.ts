// Bodies hold together: limbs keep their length whatever the hands do, hands go where they're put, feet stay where they're
// planted, nobody's hand is in the table, and getting up from a chair is one movement with no jump in it.
// Run with: node --test apps/client/src/pose.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ask, solve, stance, footfall, paceOf, restInto, restPoses, restsOf, shifted, headY, BODY, BONE, BONES, LIMBS, POSE, RESTS, STANDING, SITTING, TALKING, TALK_ROW, TALKS, type Stance } from './pose.ts';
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

test('a hand goes from wherever it rests to wherever it\'s asked, on to the next thing, and back, and its elbow never whips round', () => {
  // (from behind their back to over their head, or from there down to their side, the straight way goes through the shoulder: the
  // elbow was on the other side of the arm two frames later, 34 cm in one of them)
  // the right wrist from the middle of the head, and which way its palm faces, as performer.ts asks for them: arms up, a shrug,
  // the chin, a hand over the face, at the lips, arms crossed, pointing ahead and to either side, open hands, a sweep, at the heart, at their side
  const asked = [[0.26, 0.06, 0.1, 0, 0.2, 1], [0.27, -0.31, 0.18, 0.1, 1, 0.1], [0.045, -0.255, 0.155, -0.2, 0.3, -1], [0.03, -0.115, 0.2, 0, 0, -1], [0.02, -0.19, 0.185, 0, 0, -1], [-0.1, -0.52, 0.17, 0, 0, -1],
    [0.16, -0.2, 0.4, -1, 0, 0], [0.47, -0.2, 0.25, -1, 0, 0], [-0.15, -0.2, 0.25, -1, 0, 0], [0.2, -0.35, 0.26, -0.3, 0.9, 0.15], [0.31, -0.33, 0.2, -0.3, 0.6, 0.5], [-0.02, -0.39, 0.14, 0, 0, -1], [0.215, -0.765, 0.02, -1, 0, 0]];
  const dt = 1 / 60, e = new Float64Array(7), v = new Float64Array(7), seen = new Set<string>();
  let ways = 0, worst = 0;
  RESTS.forEach((_, rest) => {
    const s = stance(); s.stand = rest < STANDING.length ? 1 : 0;
    const ids = s.stand ? [STANDING.length, STANDING.length, rest, rest] : [rest, rest, 0, 0];
    asked.forEach((one, i) => asked.forEach((two, j) => {
      const n = (i + j) % 2, height = (rest + i) % 2 ? 0.92 : 1.08, arm = n ? [BONE.foreR, BONE.handR] : [BONE.foreL, BONE.handL], next = (rest + j) % 2 ? 0.25 : 0.8;
      s.height = height; s.hy = headY(height, s.stand);
      const to = (g: number[], k: number) => (n || (k !== 0 && k !== 3) ? g[k] : -g[k]);
      e.fill(0); v.fill(0); for (let k = 0; k < 6; k++) e[k + 1] = to(one, k);   // (a hand at rest starts for where it's first asked to be: people.ts)
      let was: number[][] | null = null, up = 0;
      for (let f = 0; f < 60 * (next + 1.4); f++) {
        const t = f * dt, g = t < next ? one : two;
        for (let k = 0; k < 7; k++) { const at = k ? to(g, k - 1) : t < next + 0.8 ? 1 : 0, w = k ? 12 : 9, x = e[k] - at, c = v[k] + w * x, z = Math.exp(-w * dt); e[k] = at + (x + c * dt) * z; v[k] = (v[k] - c * w * dt) * z; }
        restInto(s, ids, 0); if (e[0] > 0.002) ask(s, n, e, 1, e[0]);
        solve(out, 0, s);
        const now = arm.map((b) => at(b));
        if (was) for (const q of [0, 1]) { const by = dist(now[q], was[q]); worst = Math.max(worst, by); assert.ok(by < 0.09, `rest ${rest}, to ${one.slice(0, 3)}, then ${two.slice(0, 3)}: the ${q ? 'hand' : 'elbow'} went ${(by * 100).toFixed(1)} cm in one frame, ${t.toFixed(2)} s in`); }
        was = now; up = Math.max(up, e[0]);
        // (held there, it's where it was asked to be, or as far that way as the arm goes)
        if (!i && t > next + 0.75 && t < next + 0.78 && j !== 12) { assert.ok(dist(Array.from(n ? s.r : s.l), [to(two, 0), s.hy + two[1], two[2]]) < 0.02, `${two.slice(0, 3)}: held at ${Array.from(n ? s.r : s.l).slice(0, 3)}`); seen.add(`${j}`); }
      }
      assert.ok(up > 0.9); ways++;
    }));
  });
  assert.ok(ways === RESTS.length * 169 && worst > 0.05 && seen.size === 12, `${ways} ways, ${(worst * 100).toFixed(1)} cm in a frame at the most, ${seen.size} gestures held`);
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

test('an actor and the crowd\'s copy of them hold their arms and legs the same way, so one can take over from the other in one frame: but on their feet, going over from one way of standing to the other, they don\'t', () => {
  // (the crowd's bones are the two poses' mixed, stretched to somebody's height in the shader: audience.ts, limbs(). An actor's
  // hands are mixed, and the arms worked out from there)
  const rows = restPoses(), smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); }, far = { still: 0, chair: 0, between: 0 };
  for (let i = 0; i < 200; i++) for (let t = 0; t < 60; t += 0.25) for (const stand of [0, 1]) {
    const phase = i / 200, k = shifted(phase, t), ids = restsOf(phase), a = ids[stand * 2], b = ids[stand * 2 + 1], s = stance();
    s.stand = stand; s.height = 0.92 + (i % 5) * 0.04; s.width = 0.92 + (i % 4) * 0.06; s.hy = headY(s.height, stand);
    restInto(s, ids, k); solve(out, 0, s);
    const apart = Math.max(...LIMBS.map((l) => {
      const [x, y, z] = [0, 1, 2].map((q) => rows[a * POSE + l * 8 + q] * (1 - k) + rows[b * POSE + l * 8 + q] * k);
      return dist(at(l).map((v, q) => (q === 1 ? v : v * s.width)), [x * s.width, stand ? (y * headY(s.height, 1)) / headY(1, 1) : y + (headY(s.height, 0) - headY(1, 0)) * smooth((y - 0.8) / 0.35), z * s.width]);
    })), when = !stand ? 'chair' : k > 0.04 && k < 0.96 ? 'between' : 'still';
    far[when] = Math.max(far[when], apart);
  }
  assert.ok(far.still < 0.055 && far.chair < 0.09, `${(far.still * 100).toFixed(1)} cm, ${(far.chair * 100).toFixed(1)} in a chair`);
  // (what stage.ts's elsewhere() is there for)
  assert.ok(far.between > 0.15, `${(far.between * 100).toFixed(1)} cm half way`);
});
