// The pacer against machines that aren't here: displays of 30 to 165 Hz and GPUs of every speed, each frame up from the
// beat after it's ready. What people see is what's checked: how many frames a second, how even, and how sharp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pacer, beatOf, type Picture } from './pacer.ts';

interface Machine { hz: number; /** ms to draw a frame at a sharpness */ cost: (p: Picture) => number; cap?: number; phone?: boolean; /** a hold-up every so many s, this long (ms) */ hitch?: [number, number] }
/** a machine drawing for `secs`, calm or not as `calm(s)` says: every frame's gap, and how it was drawn */
function run(m: Machine, secs: number, calm: (s: number) => boolean) {
  const beat = 1000 / m.hz, changes: Picture[] = [];
  const p = new Pacer(beat, m.cap ?? 1.75, m.phone ?? true, (x) => changes.push({ dpr: x.dpr, lite: x.lite }));
  const frames: { t: number; gap: number; dt: number; dpr: number; lite: boolean; beats: number }[] = [];
  let free = 0, last = 0, held = 0;
  for (let k = 1; k * beat < secs * 1000; k++) {
    const t = k * beat;
    if (m.hitch && Math.floor(t / 1000 / m.hitch[0]) > held) { held++; free = Math.max(free, t + m.hitch[1]); }
    if (t < free - 1e-6) continue;                         // (the last frame isn't done: this beat goes by)
    const dt = p.tick(t, calm(t / 1000));
    if (!dt) continue;
    frames.push({ t: t / 1000, gap: t - last, dt, dpr: p.dpr, lite: p.lite, beats: p.beats }); last = t;
    free = t + m.cost(p);
  }
  return { p, frames, changes };
}
/** what it looks like over the last `s` seconds: frames a second, the share not up for the usual time, the sharpness */
function look(r: ReturnType<typeof run>, s = 20) {
  const end = r.frames[r.frames.length - 1].t, f = r.frames.filter((x) => x.t > end - s), gaps = f.map((x) => x.gap).sort((a, b) => a - b), usual = gaps[gaps.length >> 1];
  return { fps: Math.round((f.length - 1) / (f[f.length - 1].t - f[0].t)), uneven: f.filter((x) => Math.abs(x.gap - usual) > 1).length / f.length, dpr: f[f.length - 1].dpr, lite: f[f.length - 1].lite };
}
const byPixels = (at1: number) => (p: Picture) => at1 * p.dpr * p.dpr * (p.lite ? 0.7 : 1);

test('a phone with room to spare is smooth at a table too, at its full sharpness, whatever its display', () => {
  for (const [hz, fps] of [[60, 60], [75, 75], [90, 90], [120, 60], [144, 72], [165, 83]] as const) {
    for (const calm of [true, false]) {
      const r = run({ hz, cost: byPixels(1.5) }, 60, () => calm), l = look(r);
      assert.deepEqual([l.fps, l.dpr, l.lite, r.changes.length], [fps, 1.75, false, 0], `${hz} Hz ${JSON.stringify(l)}`);
      assert.ok(l.uneven < 0.01, `${hz} Hz: ${l.uneven}`);
    }
  }
});

test('one that can\'t keeps its sharp picture at a table, at an even 30, and tries again less and less often', () => {
  for (const hz of [60, 90, 120]) {
    const r = run({ hz, cost: () => 21 }, 600, () => true), l = look(r);
    assert.ok(l.fps >= 29 && l.fps <= 31, `${hz} Hz: ${l.fps}`);
    assert.deepEqual([l.dpr, r.changes.length], [1.75, 0]);
    // even all along: only while it finds out (a few seconds in all, over ten minutes) is a frame up longer than the next
    const uneven = r.frames.slice(1).filter((x, i) => Math.abs(x.gap - r.frames[i].gap) > 1).length / r.frames.length;
    assert.ok(uneven < 0.03, `${hz} Hz: ${(uneven * 100).toFixed(1)}% uneven over ten minutes`);
    const most = Math.max(...r.frames.map((x) => x.beats)), tries = r.frames.filter((x, i) => x.beats < most && (i === 0 || r.frames[i - 1].beats === most)).map((x) => x.t);
    assert.ok(tries.length >= 3 && tries.length <= 5, `${hz} Hz: tried at ${tries.map((x) => x.toFixed(0))} s`);
    assert.ok(tries[2] - tries[1] > (tries[1] - tries[0]) * 1.7, 'twice as long each time');
  }
});

test('on a desk the picture at a table stays smooth, and gives up sharpness for it', () => {
  const l = look(run({ hz: 60, cost: byPixels(9), phone: false }, 120, () => true));
  assert.deepEqual([l.fps, l.dpr, l.lite], [60, 1.25, false]);
});

test('walking about on it costs sharpness, not smoothness, and never flickers between the two', () => {
  const r = run({ hz: 60, cost: byPixels(9) }, 1200, () => false), l = look(r);      // 27 ms at 1.75, 14 at 1.25
  assert.deepEqual([l.fps, l.dpr, l.lite], [60, 1.25, false]);
  assert.ok(l.uneven < 0.01);
  assert.deepEqual(r.changes.map((c) => c.dpr), [1.5, 1.25, 1.5, 1.25], 'each step once, and one more try in twenty minutes');
});

test('a machine far too slow gives up the glow, then a little more; the glow gets one more try, and no more', () => {
  const down = [{ dpr: 1.5, lite: false }, { dpr: 1.25, lite: false }, { dpr: 1, lite: false }, { dpr: 1, lite: true }, { dpr: 0.75, lite: true }];
  const r = run({ hz: 60, cost: (p) => (p.lite ? 15 : 30) * p.dpr * p.dpr + 3, phone: false }, 600, () => false), l = look(r);
  assert.deepEqual([l.fps, l.dpr, l.lite], [60, 0.75, true]);
  assert.deepEqual(r.changes.slice(0, 7), [...down, { dpr: 0.75, lite: false }, { dpr: 0.75, lite: true }]);
  assert.ok(r.changes.length <= 9, `${JSON.stringify(r.changes)}`);
  const seen = r.frames.filter((f) => f.t > 20 && f.gap > 17).length;
  assert.ok(seen < 200, `${seen} frames late over ten minutes: only while it tried`);
  // one that can have it at that sharpness keeps it
  assert.deepEqual([look(run({ hz: 60, cost: byPixels(24), phone: false }, 600, () => false))].map((x) => [x.fps, x.dpr, x.lite]), [[60, 0.75, false]]);
  // nothing left to give up: it draws what it can and asks for no more changes
  assert.deepEqual(run({ hz: 60, cost: () => 80, phone: false }, 120, () => false).changes, down);
});

test('the first visit on a cold machine, hiccup after hiccup, is not a slow machine', () => {
  // (Apple's M1, virtual, its first time here: 19 of 377 frames late while it arrived, 50 to 120 ms each, in bunches: that
  // was enough to lose the glow for the whole visit)
  for (const cap of [1, 2]) for (const phone of [false, true]) {
    let k = 0;
    const r = run({ hz: 60, cost: () => (++k % 60 < 5 ? 50 + (k % 7) * 12 : 4), cap, phone }, 90, () => k % 1000 < 500);
    assert.equal(r.changes.length, 0, `cap ${cap}: ${JSON.stringify(r.changes)}`);
    assert.ok(r.frames.filter((f) => f.gap > 40).length > 200, 'though there were plenty');
  }
});

test('while shaders are being built nothing is judged, however late; once they are, a slow machine is found out', () => {
  const changes: Picture[] = [], p = new Pacer(1000 / 60, 1, false, (x) => changes.push({ dpr: x.dpr, lite: x.lite }));
  p.building = true;
  let t = 0; for (; t < 20_000; t += 50) p.tick(t, false);
  assert.equal(changes.length, 0);
  p.building = false;
  for (; t < 24_000; t += 50) p.tick(t, false);
  assert.deepEqual(changes[0], { dpr: 1, lite: true });
});

test('a glow given up in a bad minute comes back', () => {
  let now = 0; const changes: Picture[] = [], p = new Pacer(1000 / 60, 1, true, (x) => changes.push({ dpr: x.dpr, lite: x.lite }));
  for (let t = 0, free = 0; t < 180_000; t += 1000 / 60) { now = t / 1000; if (t < free) continue; if (p.tick(t, false)) free = t + (now < 15 ? 40 : 5); }
  assert.deepEqual([p.dpr, p.lite, p.tried], [1, false, true], JSON.stringify(changes));
});

/** frames by hand, on a desk with nothing sharper to give up than the glow: `gaps` (ms) after one another */
function desk() {
  const p = new Pacer(1000 / 60, 1, false, () => {});
  let t = 0, most = 0;
  return { p, most: () => most, run(...gaps: number[]) { for (const g of gaps) { p.tick(t += g, false); most = Math.max(most, p.late); } } };
}
const smooth = (secs: number) => Array<number>(Math.round(secs * 60)).fill(1000 / 60);
/** twenty frames late out of thirty: a floor arriving on a Mac with three slow cores, the first time ever */
const ROUGH = Array.from({ length: 30 }, (_, k) => (k % 3 ? 33 + (k % 4) * 16 : 1000 / 60));

test('a rough second now and then takes nothing away that you\'d see', () => {
  const m = desk();
  m.run(...smooth(10));
  for (let n = 0; n < 4; n++) m.run(...ROUGH, ...smooth(4));
  assert.ok(m.most() > 0.2, `rough: ${m.most().toFixed(2)} of its frames late`);
  assert.equal(m.p.lite, false);
  // (four seconds of it on end is another matter)
  m.run(...ROUGH, ...ROUGH, ...ROUGH, ...ROUGH);
  assert.equal(m.p.lite, true);
});

test('the glow comes back to a machine that has the odd hiccup and is fine otherwise', () => {
  const m = desk();
  m.run(...smooth(10), ...ROUGH, ...ROUGH, ...ROUGH, ...ROUGH);
  assert.equal(m.p.lite, true);
  // (two late in every hundred or so, never all at once: how a cold Mac went on, a minute into its visit)
  for (let k = 0; k < 80 * 60; k += 100) m.run(...smooth(40 / 60), 34, ...smooth(6 / 60), 51, ...smooth(52 / 60));
  assert.equal(m.p.lite, false);
});

test('a machine drawing without a GPU, a few frames a second, gives up what it can too', () => {
  const r = run({ hz: 60, cost: byPixels(350), phone: false, cap: 2 }, 120, () => false);
  assert.deepEqual([look(r).dpr, look(r).lite], [0.75, true]);
});

test('a phone saving its battery shows 30 a second whatever it draws: that costs it nothing', () => {
  const r = run({ hz: 30, cost: byPixels(2) }, 120, (s) => s % 20 > 6), l = look(r);
  assert.deepEqual([l.fps, l.dpr, l.lite, r.changes.length], [30, 1.75, false, 0]);
});

test('a hold-up now and then (a floor arriving, a tab coming back) changes nothing', () => {
  for (const hitch of [[4, 90], [7, 200], [15, 900]] as [number, number][]) for (const calm of [true, false]) {
    const r = run({ hz: 60, cost: byPixels(2), hitch }, 200, () => calm);
    assert.equal(r.changes.length, 0, `${hitch}`);
    // the only frames up for longer than the rest are the hold-ups themselves
    assert.equal(r.frames.filter((f) => f.gap > 17).length, Math.ceil(200 / hitch[0]) - 1, `${hitch}, ${calm ? 'calm' : 'moving'}`);
  }
});

test('every third frame late is too slow, though most are on time: a judder is seen, an average isn\'t', () => {
  // (ready in 16.6 ms two times out of three: the other takes two beats)
  let k = 0;
  const r = run({ hz: 60, cost: (p) => (++k % 3 ? 10 : p.dpr > 1.25 ? 20 : 12) }, 120, () => false), l = look(r);
  assert.equal(l.dpr, 1.25); assert.equal(l.fps, 60); assert.ok(l.uneven < 0.01);
});

test('room to spare again after a bad start: all of it comes back, a step at a time', () => {
  for (const cap of [1, 1.75]) for (const slow of [14, 40]) {
    // slow for the first 20 s (the phone was hot, the page was still arriving), then quick
    let now = 0; const cost = (p: Picture) => (now < 20 ? slow * p.dpr * p.dpr : 3);
    const beat = 1000 / 60, changes: Picture[] = [], p = new Pacer(beat, cap, false, (x) => changes.push({ dpr: x.dpr, lite: x.lite }));
    for (let t = beat, free = 0; t < 240_000; t += beat) { now = t / 1000; if (t < free) continue; if (p.tick(t, false)) free = t + cost(p); }
    if (slow === 40 || cap > 1) assert.ok(changes.length > 1, 'it had given something up');
    assert.deepEqual([p.dpr, p.lite], [cap, false], `${cap}, ${slow}: ${JSON.stringify(changes)}`);
    const back = changes.slice(changes.findIndex((c, i) => i > 0 && (c.dpr > changes[i - 1].dpr || c.lite !== changes[i - 1].lite && !c.lite)));
    assert.ok(back.every((c, i) => i === 0 || c.dpr >= back[i - 1].dpr), 'and only ever got better from there');
  }
});

test('too slow twice is too slow for good', () => {
  // quick enough only at 1.25, but quick for a spell in the middle that tempts it back up
  let now = 0; const cost = (p: Picture) => (now > 100 && now < 130 ? 3 : 9 * p.dpr * p.dpr);
  const beat = 1000 / 60, changes: { t: number; dpr: number }[] = [], p = new Pacer(beat, 1.75, false, (x) => changes.push({ t: now, dpr: x.dpr }));
  for (let t = beat, free = 0; t < 1_800_000; t += beat) { now = t / 1000; if (t < free) continue; if (p.tick(t, false)) free = t + cost(p); }
  assert.equal(p.dpr, 1.25);
  assert.ok(changes[changes.length - 1].t < 200, `still changing at ${changes[changes.length - 1].t} s`);
});

test('the scene moves on by exactly the time between the frames people see', () => {
  const r = run({ hz: 120, cost: () => 5 }, 10, () => false);
  assert.ok(Math.abs(r.frames.reduce((s, f) => s + f.dt, 0) - r.frames[r.frames.length - 1].t) < 0.02);
  for (const f of r.frames.slice(1)) assert.ok(Math.abs(f.dt - 1 / 60) < 1e-6);
});

test('the display\'s beat is found through a busy start', () => {
  const times = (hz: number, n: number, late: (i: number) => number) => { const out = [0]; for (let i = 1; i < n; i++) out.push(out[i - 1] + (1000 / hz) * (1 + late(i))); return out; };
  for (const hz of [30, 60, 90, 120, 144]) {
    assert.ok(Math.abs(beatOf(times(hz, 40, () => 0)) - 1000 / hz) < 0.01, `${hz}`);
    // two of three frames held up by a beat or three; and now and then two at once
    assert.ok(Math.abs(beatOf(times(hz, 60, (i) => (i % 3 ? i % 4 : 0))) - 1000 / hz) < 0.01, `${hz} busy`);
  }
  assert.equal(beatOf([0, 16]), 1000 / 60, 'too little to go by: 60, as most are');
  assert.equal(beatOf(times(240, 40, () => 0).flatMap((t) => [t, t + 0.5])), 1000 / 240);
});

test('a display that changes its beat on its own is not a slow machine', () => {
  // 90 a second under a finger, 60 when it rests; and one that was timed at 60 and turns out to do 120
  for (const [timed, hz, fps] of [[90, 60, 60], [120, 60, 60], [60, 120, 60], [60, 90, 90]] as const) {
    const changes: Picture[] = [], p = new Pacer(1000 / timed, 1.75, true, (x) => changes.push(x));
    let frames = 0;
    for (let k = 1; k <= hz * 60; k++) if (p.tick((k * 1000) / hz, k % (hz * 20) < hz * 10)) frames++;
    assert.equal(Math.round(frames / 60), fps, `timed at ${timed}, now ${hz}`);
    assert.equal(changes.length, 0);
  }
});
