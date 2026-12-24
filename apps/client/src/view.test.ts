import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hidden, clearest, facesAway, past, reach, toSee, turnsTo, type Dot } from './view.ts';

const eye: Dot = { x: 0, y: 1.8, z: 0 }, face: Dot = { x: 3, y: 1.55, z: 0 };
const on = (t: number, up = 0, side = 0): Dot => ({ x: 3 * t, y: 1.8 - 0.25 * t + up, z: side });

test('a head on the line to a face hides it, one beside it, behind it or behind the lens does not', () => {
  assert.equal(hidden(eye, face, on(0.8)), 1);
  assert.equal(hidden(eye, face, on(0.8, 0, 0.5)), 0);
  assert.equal(hidden(eye, face, on(1.2)), 0);
  assert.equal(hidden(eye, face, on(-0.3)), 0);
  assert.equal(hidden(eye, face, face), 0, 'nor their own');
  const half = hidden(eye, face, on(0.8, -0.2));
  assert.ok(half > 0.3 && half < 0.8, `a chin behind someone's hair: ${half}`);
});

test('the camera stays where it would have been when nobody is in the way', () => {
  const beside = [on(0.6, 0, 0.6), on(0.6, 0, -0.6)];
  assert.equal(clearest({ x: 0, z: 0 }, 2, 1.85, 0.3, { x: -1.2, y: 1.55, z: -0.4 }, []), 0.3);
  assert.equal(clearest({ x: 1.5, z: 0 }, 1.5, 1.8, Math.PI, face, beside), Math.PI);
});

test('somebody standing on the near side of the table: it goes round just far enough to see the face', () => {
  // they stand at the far side of a big table; the lens is across it, on their line
  const c = { x: 0, z: 0 }, r = 2.4, y = 1.85, who: Dot = { x: -1.8, y: 1.5, z: 0 }, at = (a: number): Dot => ({ x: Math.cos(a) * r, y, z: Math.sin(a) * r });
  for (const z of [0, 0.15, -0.15]) {
    const other: Dot = { x: 0.6, y: 1.65, z };
    assert.ok(hidden(at(0), who, other) > 0.5, 'in the way to begin with');
    const a = clearest(c, r, y, 0, who, [other]);
    assert.equal(hidden(at(a), who, other), 0, `clear from ${a}`);
    assert.ok(hidden(at(Math.sign(a) * (Math.abs(a) - 0.22)), who, other) > 0, `and no further round than it needed: ${a}`);
  }
});

test('somebody else\'s head never fills the picture while there\'s room to go round it', () => {
  // up from right behind the one person at a high table: beside them, not over their shoulder
  const c = { x: 0, z: 0 }, table: Dot = { x: 0, y: 1.1, z: 0 }, them: Dot = { x: 1.05, y: 1.5, z: 0 }, r = 1.35;
  const far = (a: number) => Math.hypot(Math.cos(a) * r - them.x, Math.sin(a) * r - them.z);
  for (const a0 of [0, 0.1, -0.1]) assert.ok(far(clearest(c, r, 1.5, a0, table, [them])) > 0.95, `an arm's length off, from ${a0}`);
  assert.equal(clearest(c, r, 1.5, Math.PI, table, [them]), Math.PI, 'across from them already: there you stay');
  // (someone as near, but behind you, isn't in it)
  const behind: Dot = { x: -2.2, y: 1.5, z: 0 };
  assert.equal(clearest(c, r, 1.5, Math.PI, table, [behind]), Math.PI);
});

test('they answer someone to their left: the camera goes round toward the way they look, not all the way', () => {
  const c = { x: 0, z: 0 }, r = 2.4, who: Dot = { x: -1.8, y: 1.5, z: 0 };       // facing +x, across the table
  const off = (a: number, look: number) => { const d = look - Math.atan2(Math.cos(a) * r - who.x, Math.sin(a) * r - who.z); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
  for (const side of [1, -1]) {
    const look = Math.PI / 2 - side * reach(1.3), a = clearest(c, r, 1.85, 0, who, [], look);
    assert.ok(off(a, look) < off(0, look) - 0.2, `their face nearer the lens: ${off(0, look)} -> ${off(a, look)}`);
    assert.ok(Math.abs(a) > 0.2 && Math.abs(a) <= 0.9);
  }
  assert.equal(clearest(c, r, 1.85, 0, who, [], Math.PI / 2 + 0.2), 0, 'a face that is nearly to the lens already: no fuss');
});

test('someone off at another table behind them is answered to this one; anyone here is turned to', () => {
  assert.equal(turnsTo(2.4, true), false);
  assert.equal(turnsTo(0.6, true), true);
  assert.equal(turnsTo(2.4, false), true);
  assert.ok(reach(0.4) > 0.39 && reach(0.4) < 0.41, 'the face gets all the way to someone near its front');
  assert.ok(reach(3) < 2 && reach(-3) > -2, 'and no neck goes all the way round');
});

test('a table packed all round: the angle that sees most of them, never one from inside somebody', () => {
  const c = { x: 0, z: 0 }, who: Dot = { x: -1.55, y: 1.5, z: 0 };
  const ring = Array.from({ length: 11 }, (_, i) => { const a = Math.PI + (i - 5) * 0.32; return { x: Math.cos(a) * 1.0, y: 1.55, z: Math.sin(a) * 1.0 }; });
  const stander = { x: 2.15, y: 1.8, z: 0.05 };          // right where the lens would go
  const a = clearest(c, 2.15, 1.85, 0, who, [...ring, stander]);
  assert.ok(Math.hypot(Math.cos(a) * 2.15 - stander.x, Math.sin(a) * 2.15 - stander.z) > 0.4, `clear of the one standing there: ${a}`);
});

test('somebody turned to the table has their back to you behind them, an ear beside them, and their face to you across it', () => {
  const head = { x: 1.6, z: 0 }, c = { x: 0, z: 0 };
  for (const [at, away] of [[{ x: 3, z: 0.2 }, true], [{ x: 1.6, z: 2 }, true], [{ x: 0.5, z: 2.2 }, false], [{ x: -2.3, z: 0 }, false]] as const) assert.equal(facesAway(at, head, c), away, JSON.stringify(at));
});

test('on the way up from a table you go past the lamp over its middle, never through it, and straight there when it isn\'t in the way', () => {
  const lamp = { x: 4, z: -2 }, d = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);
  let round = 0, straight = 0;
  for (let k = 0; k < 400; k++) {
    const p = (r: number, a: number) => ({ x: lamp.x + Math.cos(a) * r, z: lamp.z + Math.sin(a) * r }), a = p(0.3 + (k % 7) * 0.2, k * 0.71), b = p(2.4, k * 1.37), via = past(lamp, a, b, 0.6);
    // (how near the straight way comes, sampled)
    let near = 9; for (let t = 0; t <= 1; t += 0.01) near = Math.min(near, d(lamp, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }));
    if (d(via, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }) < 1e-9) { straight++; assert.ok(near > 0.2, `straight there, ${near.toFixed(2)} m from the lamp`); }
    else { round++; assert.ok(Math.abs(d(via, lamp) - 0.6) < 1e-9, `${d(via, lamp).toFixed(2)} m clear`); assert.ok(d(via, a) < d(a, b) + 0.6 && d(via, b) < d(a, b) + 0.6); }
  }
  assert.ok(round > 50 && straight > 50, `${round} round it, ${straight} straight`);
});

test('up from a table you look at its middle, turned only as far as it takes to have whoever you listened to well in the picture', () => {
  const at = { x: 0, z: 0 }, p = (a: number, r = 2.4) => ({ x: Math.sin(a) * r, z: Math.cos(a) * r }), off = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  let turned = 0;
  // (all the way round, across the seam at half a turn as well)
  for (let k = 0; k < 24; k++) for (const side of [-1.4, -0.4, -0.2, 0, 0.1, 0.31, 0.9]) {
    const mid = k * 0.2618, look = toSee(at, p(mid), p(mid + side, 1.2), 0.3), from = off(look, mid), head = off(mid + side, look);
    assert.ok(Math.abs(head) < 0.3 + 1e-9, `${side} to the side of the middle: ${head.toFixed(2)} to the side of where you look`);
    if (Math.abs(side) <= 0.3) assert.ok(Math.abs(from) < 1e-9, 'in the picture as it is: straight at the middle');
    else { turned++; assert.ok(Math.abs(Math.abs(head) - 0.3) < 1e-9 && Math.sign(from) === Math.sign(side), 'no further than it takes'); }
  }
  assert.equal(turned, 24 * 4);
});
