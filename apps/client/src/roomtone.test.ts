// What a hall sounds like, checked as numbers: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { WET, echo, ring, seamless, walla } from './roomtone.ts';

const seeded = (s = 7) => () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
const RATE = 24000;
const energy = (x: Float32Array, a = 0, b = x.length) => { let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return e; };

test('a bigger hall rings longer, and never like a cathedral', () => {
  const small = ring(7, 2.23), hall = ring(21, 6.3), huge = ring(60, 20);
  assert.ok(small >= 0.4 && small < 0.6, `the tower's own room: ${small}`);
  assert.ok(hall > small * 1.5 && hall <= 1.4, `a hall for hundreds: ${hall}`);
  assert.equal(huge, 1.4);
});

test('the echo has the energy it should, whatever the size, and dies away in its own time', () => {
  for (const [R, h] of [[7, 2.23], [12, 3.5], [21, 6.3]]) {
    const [l, r] = echo(RATE, R, h, seeded()), t60 = ring(R, h);
    for (const x of [l, r]) {
      const e = energy(x);
      assert.ok(e > WET * 0.7 && e < WET * 1.4, `R ${R}: energy ${e}`);
      // (its energy falls 60 dB in t60: 24 dB between a tenth and half of it, give or take the bounces)
      const at = (t: number) => energy(x, Math.round(t * RATE), Math.round((t + 0.05) * RATE));
      const fell = 10 * Math.log10(at(t60 * 0.3) / at(t60 * 0.8));
      assert.ok(fell > 24 && fell < 42, `R ${R}: fell ${fell} dB over half of its ring`);
    }
  }
});

test('its treble goes first', () => {
  const [l] = echo(RATE, 21, 6.3, seeded());
  // (how much of a stretch is change from sample to sample: high for hiss, low for a rumble)
  const hiss = (a: number, b: number) => { let d = 0; for (let i = Math.round(a * RATE) + 1; i < Math.round(b * RATE); i++) d += (l[i] - l[i - 1]) ** 2; return d / energy(l, Math.round(a * RATE), Math.round(b * RATE)); };
  assert.ok(hiss(0.08, 0.16) > hiss(0.5, 0.7) * 1.4, `${hiss(0.08, 0.16)} early, ${hiss(0.5, 0.7)} late`);
});

test('nobody in the murmur can be followed: short scraps, never one after another from the same clip', () => {
  const lengths = [4.2, 0.6, 7.5, 3.1, 2.2], scraps = walla(lengths, 9.5, 6, seeded(3));
  assert.ok(scraps.length > 20);
  const voices = new Map<number, typeof scraps>();
  for (const s of scraps) (voices.get(s.rate) ?? voices.set(s.rate, []).get(s.rate)!).push(s);
  assert.equal(voices.size, 6);
  for (const run of voices.values()) run.forEach((s, i) => {
    assert.notEqual(s.k, 1, 'a clip too short to take a scrap from');
    assert.ok(s.dur <= 1.81 && s.from >= 0 && s.from + s.dur <= lengths[s.k] + 1e-9, 'a scrap is inside its clip');
    if (i) { assert.notEqual(s.k, run[i - 1].k, 'the same clip twice running'); assert.ok(s.at >= run[i - 1].at + run[i - 1].dur / run[i - 1].rate, 'one voice, one thing at a time'); }
  });
  assert.deepEqual(walla([0.4], 9.5, 6, seeded()), []);
});

test('a loop has no seam, and a level of its own', () => {
  const n = RATE * 2, x = new Float32Array(n + RATE), rnd = seeded(11);
  let y = 0;
  for (let i = 0; i < x.length; i++) { y += (rnd() * 2 - 1 - y) * 0.05; x[i] = y; }
  const loop = seamless(x, n, 0.1);
  assert.equal(loop.length, n);
  assert.ok(Math.abs(Math.sqrt(energy(loop) / n) - 0.1) < 1e-3);
  // (the step from its last sample to its first is no bigger than any other step in it)
  let step = 0;
  for (let i = 1; i < n; i++) step = Math.max(step, Math.abs(loop[i] - loop[i - 1]));
  assert.ok(Math.abs(loop[0] - loop[n - 1]) <= step, 'a click where it comes round');
});
