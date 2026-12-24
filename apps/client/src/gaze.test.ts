import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIVE, ride, turned, WHIP, type P3, type Way } from './gaze.ts';

const DEG = 180 / Math.PI, ease = (k: number) => k * k * k * (k * (k * 6 - 15) + 10);
const lerp = (a: P3, b: P3) => (e: number) => ({ x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, z: a.z + (b.z - a.z) * e });
const v = (x: number, y: number, z: number): P3 => ({ x, y, z });
const near = (a: P3, b: P3, why: string) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-9, `${why}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
/** from a table to one behind you, as it went: 12 m in 2.2 s, looking the other way at the end of it */
const p0 = v(-2.4, 1.9, -0.1), t0 = v(1.1, 1.2, 0.1), p1 = v(-7.6, 1.8, 1.6), t1 = v(-11.4, 0.95, 2.7);
const pitch = (p: P3, t: P3) => Math.atan2(t.y - p.y, Math.hypot(t.x - p.x, t.z - p.z)) * DEG;

test('sliding the point looked at to something behind the camera turns the picture over; a turn there never does', () => {
  const at = lerp(p0, p1), look = lerp(t0, t1), slid = ride((k) => ({ p: at(ease(k)), t: look(ease(k)) }), 2.2).swing;
  assert.ok(slid > 3 * WHIP, `slid: ${(slid * DEG).toFixed(0)} degrees a second`);
  for (const on of [false, true]) {
    const evenly = ride((k) => { const e = ease(k), p = at(e); return { p, t: turned(e, p0, t0, p1, t1, p, on, v(0, 0, 0)) }; }, 2.2).swing;
    assert.ok(evenly * DEG < 190, `turned${on ? ' on to it' : ''}: ${(evenly * DEG).toFixed(0)}`);
  }
});

test('a turn starts and ends on exactly what the camera looked at, and will', () => {
  for (const on of [false, true]) { near(turned(0, p0, t0, p1, t1, p0, on, v(0, 0, 0)), t0, 'to begin with'); near(turned(1, p0, t0, p1, t1, p1, on, v(0, 0, 0)), t1, 'in the end'); }
});

test('turned on to something, the camera has it in the picture with a metre still to go; to where it will be, it doesn\'t', () => {
  // 25 m across the hall to someone 4 m from where it ends up, off to one side of the way there
  const a = v(-12, 1.85, 0), la = v(-16, 1.55, 0), b = v(12, 1.85, 2), lb = v(12, 1.55, 6), e = 0.945, p = lerp(a, b)(e);
  const off = (on: boolean) => { const t = turned(e, a, la, b, lb, p, on, v(0, 0, 0)), u = [t.x - p.x, t.z - p.z], w = [lb.x - p.x, lb.z - p.z]; return Math.abs(Math.atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1])) * DEG; };
  assert.ok(off(true) < 12, `on to them: ${off(true).toFixed(0)} degrees off`);
  assert.ok(off(false) > 18, `to where they'll be: ${off(false).toFixed(0)}`);
});

test('it goes the short way round, whichever side that is', () => {
  // looking a little left of behind, then a little right of it: through behind, not all the way round by the front
  const o = v(0, 1.7, 0), l = v(-1, 1.7, -4), r = v(1, 1.7, -4);
  for (const [a, b] of [[l, r], [r, l]]) for (let e = 0; e <= 1; e += 0.1) assert.ok(turned(e, o, a, o, b, o, true, v(0, 0, 0)).z < -3.9, `${e.toFixed(1)} of the way`);
});

test('the way round it sets off is the way it goes, though where it ends moves a little meanwhile and makes the other way the shorter', () => {
  // from facing away from a table to standing at it: just under half a turn; and half way there somebody's in the place
  const o = v(0, 1.7, 0), l = v(0, 1.7, -3), table = v(0, 1.3, 4);
  for (const on of [false, true]) for (const side of [-0.1, 0.1]) {
    const way: Way = {}; let was = NaN, most = 0, t = l, end = o;
    for (let k = 0; k <= 30; k++) {
      const e = ease(k / 30); end = v(side - 2 * side * e, 1.7, 2.2);
      const p = lerp(o, end)(e); t = turned(e, o, l, end, table, p, on, v(0, 0, 0), way);
      const yaw = Math.atan2(t.x - p.x, t.z - p.z);
      if (k) most = Math.max(most, Math.abs(Math.atan2(Math.sin(yaw - was), Math.cos(yaw - was))) * DEG);
      was = yaw;
    }
    assert.ok(most < 15, `${most.toFixed(0)} degrees in a thirtieth of the way`);
    near(t, table, 'and it ends on the table');
  }
});

test('low down it keeps its eyes up; high over the hall it looks down at the tables, never straight down', () => {
  const at = lerp(p0, p1);
  for (let e = 0; e <= 1.001; e += 0.05) { const p = at(e); assert.ok(pitch(p, turned(e, p0, t0, p1, t1, p, false, v(0, 0, 0))) > -16, `at eye height, ${e.toFixed(2)} of the way`); }
  const over = (e: number) => ({ ...at(e), y: at(e).y + 5 * Math.sin(Math.PI * e) }), mid = pitch(over(0.5), turned(0.5, p0, t0, p1, t1, over(0.5), false, v(0, 0, 0)));
  assert.ok(mid < -25 && mid > -50, `five metres up: ${mid.toFixed(0)} degrees`);
});

test('a camera going round what it looks at isn\'t turned: it keeps looking at it', () => {
  const at = lerp(v(3, 1.8, 0), v(0, 1.8, 3)), t = v(0, 1.2, 0);
  const r = ride((k) => ({ p: at(ease(k)), t }), 2.2);
  assert.ok(r.swing < WHIP && r.dive < DIVE, JSON.stringify(r));
});

test('sliding from a face at one table to a face at another, up over the hall, dives at the floor half way; looking up or down at what it goes to doesn\'t', () => {
  // from table to table, 25 m, 3.6 m up on the way: hardly a turn, and at its middle the point looked at was right below
  const a = v(11, 1.9, -12), la = v(8, 1.55, -10), b = v(-9, 1.9, 4), lb = v(-13, 1.4, 1.7);
  const hop = ride((k) => { const e = ease(k), p = lerp(a, b)(e); return { p: { ...p, y: p.y + 3.6 * Math.sin(Math.PI * e) }, t: lerp(la, lb)(e) }; }, 3.1);
  assert.ok(hop.swing < WHIP && hop.dive > DIVE, JSON.stringify(hop));
  const up = ride((k) => ({ p: v(0, 1.7 + 4 * ease(k), 0), t: v(0, 1.5, -5) }), 1.5);
  assert.ok(up.dive < 0.01, JSON.stringify(up));
});
