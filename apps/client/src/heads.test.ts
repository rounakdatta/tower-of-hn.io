import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Heads, QUICK, TURN } from './heads.ts';

const DEG = 180 / Math.PI;
/** a head shown what `at` says to look at (deg), frame by frame: how far it is round (deg), and the most it moved in a frame */
function watch(at: (t: number) => number, secs: number, fps = 60, h = new Heads()) {
  if (!h.at.length) h.grow(1);
  h.look(0, at(0) / DEG, 0, 0);
  let most = 0, was = h.at[0], eyes = 0;
  const path: number[] = [];
  for (let k = 1; k <= secs * fps; k++) {
    h.look(0, at(k / fps) / DEG, 0, k / fps);
    most = Math.max(most, Math.abs(h.at[0] - was) * DEG); was = h.at[0]; path.push(was * DEG); eyes = h.at[2];
  }
  return { most, path, eyes, end: was * DEG };
}

test('a head comes round to whoever speaks, in the time a head takes, and stays there', () => {
  const r = watch((t) => (t > 0.5 ? 50 : -50), 3), half = r.path.findIndex((x) => x > 0) / 60 - 0.5;
  assert.ok(Math.abs(r.end - 50) < 0.5, `${r.end}`);
  assert.ok(half > 0.15 && half < 0.45, `half way after ${half} s`);
  assert.ok(r.most * 60 < 300, `${r.most * 60} degrees a second at the most`);
  assert.ok(Math.max(...r.path) < 50.5, 'and never past them');
});

test('from over one shoulder to over the other: as fast as a head goes, no faster, and it comes to rest there', () => {
  for (const fps of [20, 60, 120]) {
    const r = watch((t) => (t > 0.5 ? 140 : -140), 3, fps), top = QUICK * DEG;
    assert.ok(r.most * fps < top * 1.001 && r.most * fps > top * 0.9, `${r.most * fps} degrees a second at ${fps} pictures a second`);
    assert.ok(Math.abs(r.end - TURN * DEG) < 0.5 && Math.max(...r.path) < TURN * DEG + 0.5, `${r.end}, and never past it`);
  }
});

test('however short the word that turned it: it sets off again from where it had got to', () => {
  // (somebody new every fifth of a second, on this side and on that)
  const r = watch((t) => (Math.floor(t * 5) % 2 ? 55 : -55), 20);
  assert.ok(r.most * 60 < 330, `${r.most * 60} degrees a second`);
  assert.ok(r.most > 1, 'and it does turn');
});

test('somebody walking round behind them: one shoulder, then the other, once', () => {
  // dead behind them, and a step to either side, over and over
  const r = watch((t) => 178 + Math.sin(t * 7) * 6 - (Math.sin(t * 7) * 6 > 2 ? 360 : 0), 10);
  assert.ok(Math.min(...r.path.slice(120)) > 55, `never back round to the front: ${Math.min(...r.path.slice(120))}`);
  // all the way round: over the right shoulder until they come up on the left
  const all = watch((t) => { const a = Math.min(330, 30 + t * 60); return a > 180 ? a - 360 : a; }, 8);
  assert.ok(Math.abs(all.end + 30) < 1, `${all.end}`);
  assert.ok(all.most * 60 < 330, `${all.most * 60} degrees a second`);
  assert.equal(all.path.filter((x, k) => k && x * all.path[k - 1] < 0).length, 1, 'across once');
});

test('the eyes are there first', () => {
  const h = new Heads(); h.grow(1);
  for (let k = 0; k < 60; k++) h.look(0, 0, 0, k / 60);
  for (let k = 60; k < 66; k++) h.look(0, 0.9, 0, k / 60);
  assert.ok(h.at[2] > 0.7, `the eyes, a tenth of a second on: ${h.at[2]}`);
  assert.ok(h.at[0] < 0.3, `the head: ${h.at[0]}`);
  for (let k = 66; k < 200; k++) h.look(0, 0.9, 0, k / 60);
  assert.ok(Math.abs(h.at[0] - 0.9) < 0.01 && Math.abs(h.at[2] - 0.27) < 0.02, 'and back in the middle as the head comes round, or nearly');
  // (further than a head goes: the eyes go the rest)
  for (let k = 200; k < 400; k++) h.look(0, 1.5, 0, k / 60);
  assert.ok(Math.abs(h.at[0] - TURN) < 0.001 && h.at[2] > 0.9);
});

test('the same however often it is looked after, and at once after a while out of sight', () => {
  const at = (fps: number) => watch((t) => (t > 0.5 ? 40 : -20), 1, fps).end;
  assert.ok(Math.abs(at(20) - at(120)) < 3, `${at(20)} ${at(120)}`);
  const h = new Heads(); h.grow(2);
  h.look(0, -0.8, 0.1, 5);
  assert.ok(Math.abs(h.at[0] + 0.8) < 1e-6 && Math.abs(h.at[1] - 0.1) < 1e-6, 'the first time they are seen they are looking there');
  h.look(0, 0.8, 0, 9);
  assert.ok(Math.abs(h.at[0] - 0.8) < 1e-3, 'and four seconds out of the picture is long enough');
  // an actor who is one of the crowd again: from where they had it
  h.set(1, 0.6, 0.2, 9); h.look(1, -0.6, 0, 9 + 1 / 60);
  assert.ok(h.at[4] > 0.5 && h.at[4] < 0.6);
  h.grow(5); assert.ok(h.at[4] > 0.5, 'more people, and theirs stay as they are');
});

test('far off, a third of them come round in each picture; and in the first one somebody is in, they do', () => {
  const h = new Heads(); h.grow(3);
  const due = (f: number) => [0, 1, 2].filter((i) => h.due(i, f)).length;
  assert.equal(due(1), 3, 'the first anybody is in');
  for (let f = 2; f < 20; f++) assert.equal(due(f), 1, `picture ${f}`);
  // (out of it for one picture is long enough)
  for (let f = 21; f < 40; f += 2) assert.equal(due(f), 3, `back in it, picture ${f}`);
  h.grow(4); assert.equal(due(40), 1, 'more people, and nobody else has been away'); assert.ok(h.due(3, 40));
});
