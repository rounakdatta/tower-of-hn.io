import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BEAT, BREATH, floorLeft, goOn, HUSH, lineEnd, pause, skipTo, startAt, tail, talking, type Feel } from './pace.ts';

const feel = (o: Partial<Feel> = {}): Feel => ({ E: 'mundane', I: 0.4, ST: 'inform', C: [], ...o });
/** two seconds of voice, then `quiet` seconds of nothing, four words */
const clip = (quiet = 0.1, t = 'that is quite wrong') => ({ t, d: 2 + quiet, env: Array.from({ length: Math.round((2 + quiet) * 30) }, (_, i) => (i < 60 ? 180 : 0)) });
const many = (me: Feel, before: Feel | null = null, o: Partial<Parameters<typeof pause>[2]> = {}) => Array.from({ length: 400 }, (_, id) => pause(me, before, { base: 0.22, answers: true, last: clip(), id, ...o }));
const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / a.length;

test('the end of a clip: the silence in it, and its last word', () => {
  const t = tail(clip(0.3));
  assert.ok(Math.abs(t.quiet - 0.3) < 0.05, String(t.quiet));
  assert.ok(t.word > 0.4 && t.word < 1, String(t.word));
  assert.ok(tail(clip(0)).quiet < 0.02);
});

test('nobody ever talks over more than the last word, or for more than half a second (plus the silence at its end)', () => {
  for (const E of ['angry', 'excited', 'mundane', 'sad']) for (const ST of ['disagree', 'retort', 'agree', 'question', 'inform']) for (const q of [0, 0.1, 0.4]) {
    const last = clip(q), { word, quiet } = tail(last);
    for (const g of many(feel({ E, ST, I: 0.9 }), feel({ ST: 'question' }), { last })) { assert.ok(g >= -0.5 - quiet - 1e-9 && g >= -word - quiet, `${E} ${ST}: ${g}`); assert.ok(g < 1.2); }
  }
  // a last word of one short syllable is all there is to talk over
  const short = { ...clip(0), t: 'I certainly would never have expected anything of the kind to go' };
  assert.ok(Math.min(...many(feel({ E: 'angry', I: 1 }), null, { last: short })) > -0.2);
});

test('heated answers cut in, thinking ones take a moment, the rest are close behind and some of them overlap', () => {
  const heard = (me: Feel, before: Feel | null = null) => many(me, before, { last: clip(0) }), hot = heard(feel({ E: 'angry', I: 0.8, ST: 'disagree' })), slow = heard(feel({ E: 'contemplative' })), plain = heard(feel()), keen = heard(feel({ ST: 'agree' }));
  assert.ok(hot.every((g) => g < -0.1));
  assert.ok(slow.every((g) => g > 0.2));
  const over = (a: number[]) => a.filter((g) => g < 0).length / a.length;
  assert.ok(over(plain) > 0.15 && over(plain) < 0.35, String(over(plain)));
  assert.ok(over(keen) > 0.4 && over(keen) < 0.6, String(over(keen)));
  assert.ok(mean(hot) < mean(keen) && mean(keen) < mean(plain) && mean(plain) < mean(slow));
  assert.ok(mean(heard(feel(), feel({ ST: 'question' }))) < mean(plain), 'a question gets its answer sooner');
});

test('a laugh is waited for, someone going on takes a breath, going back to something earlier is a new thought', () => {
  assert.ok(many(feel({ E: 'angry', I: 0.9 }), feel({ C: ['joke'] })).every((g) => g >= 0.7));
  assert.ok(many(feel({ E: 'angry', I: 0.9 }), null, { same: true }).every((g) => g >= 0.5));
  assert.ok(many(feel({ E: 'angry', I: 0.9 }), null, { answers: false, base: 0.8 }).every((g) => g > 0.4));
});

test('the same comment always comes in at the same moment', () => {
  assert.deepEqual(many(feel()), many(feel()));
});

test('a comment starts on its cue, and never in the past', () => {
  assert.equal(startAt(10, 0.4, 9), 10.4);
  assert.equal(startAt(10, -0.4, 9), 9.6);
  assert.ok(Math.abs(startAt(10, -0.4, 10) - 10.05) < 1e-9);   // (its words came too late to cut in)
  assert.ok(Math.abs(startAt(10, 0.4, 12) - 12.45) < 1e-9);
});

test('when two talk at once, whoever came in last has the floor', () => {
  const a = { start: 0, end: 2 }, b = { start: 1.7, end: 4 };
  assert.equal(talking([a, b], 1), a);
  assert.equal(talking([a, b], 1.8), b);
  assert.equal(talking([b, a], 1.8), b);
  assert.equal(talking([a, b], 3), b);
  assert.equal(talking([a, b], 5), null);
});

test('a line lasts to the next one of its comment: nobody has stopped speaking in a breath', () => {
  // three lines, then the end of the comment; or more of it still on its way
  let t = 5;
  const lines = [2, 1.5, 3].map((d, k) => { const l = { start: t, end: lineEnd(t, d, k, 3, false) }; t += d + BREATH; return l; });
  for (let at = 5; at < 5 + 2 + 1.5 + 3 + 2 * BREATH - 1e-6; at += 0.01) assert.ok(talking(lines, at), `someone is speaking at ${at.toFixed(2)}`);
  assert.equal(talking(lines, 5 + 6.5 + 2 * BREATH + 1e-6), null, 'and is done with the last word');
  assert.ok(lineEnd(0, 2, 2, 3, true) > lineEnd(0, 2, 2, 3, false), 'not done, if there is more to come');
});

test('nobody is waited for long while somebody close by can be heard, nor for ever when the next voice is far off', () => {
  // twenty comments; `voiced` have a voice. When does the talk go on from comment 0, and to which?
  const from = (voiced: number[], coming = true) => {
    for (let quiet = 0; quiet < 60; quiet += 0.1) { const to = goOn(0, 20, quiet, coming, (i) => i + 1, (i) => voiced.includes(i)); if (to >= 0) return { to, quiet: Math.round(quiet) }; }
    return null;
  };
  assert.deepEqual(from([2, 9]), { to: 2, quiet: BEAT }, 'the one after next is here: on to it, not to the next one and another wait');
  assert.deepEqual(from([9, 12]), { to: 9, quiet: HUSH }, 'a voice takes up to ten seconds to make: worth a pause before eight people are passed over');
  assert.deepEqual(from([9, 12], false), { to: 9, quiet: BEAT }, 'none came the last time: no such pause again');
  assert.deepEqual(from([]), { to: 20, quiet: 0 }, 'nothing further on has a voice either: nobody to go on to (the caller waits for this one)');
  // (close by is counted in what will be heard: the fifth and the ninth comment are one person's next two)
  assert.equal(goOn(0, 20, BEAT + 0.1, true, (i) => (i < 5 ? 5 : i < 9 ? 9 : 20), (i) => i === 9), 9);
});

test('a skip goes on to the next there is to hear, never to the same one again; and back to its own start or, just after that, to the one before', () => {
  // eight comments, five of them with a voice
  const n = 8, go = (by: 1 | -1, i: number, into: number | null, lined: boolean, voiced = [0, 1, 2, 4, 7]) => skipTo(by, i, n, into, lined, (i) => Math.min(n, i + 1), (i) => i - 1, (i) => voiced.includes(i));
  assert.equal(go(1, 1, 5, true), 2, 'in the middle of one: the next');
  assert.equal(go(1, 2, null, true), 2, 'in the pause between two: the one that\'s coming');
  assert.equal(go(1, 2, null, false), 4, 'nobody speaking, and the next one\'s words not here yet: past it, and past one with no voice at all');
  assert.equal(go(1, 1, 9, false), 2, 'said as far as it\'s been voiced, the rest of it on its way: the next, not its start again');
  assert.equal(go(1, 0, 5, true, [0]), 1, 'none of the next few has a voice: the next one, and a wait for it');
  assert.deepEqual([go(1, 7, 3, true), go(1, 7, 9, false), go(1, n, null, false)], [n, n, n], 'the last, being said or just over: there is none');
  assert.deepEqual([go(-1, 4, 9, true), go(-1, 4, 9, false)], [4, 4], 'well into it, whether or not the rest has come: its own start');
  assert.equal(go(-1, 4, 1, true), 2, 'only just begun: the last one before it that can be heard');
  assert.equal(go(-1, n, null, false), 7, 'all said: the last one, again');
  assert.deepEqual([go(-1, 0, 1, true), go(-1, 0, null, true)], [0, -1], 'the first: from the top; and nothing before it');
});

test('whoever is speaking has the floor till their last line is over, or somebody else comes in, or everybody turns to who is about to', () => {
  const line = (who: number, start: number, end: number) => ({ who, start, end }), none = () => 0;
  const a = line(1, 0, 3), b = line(1, 3, 5), c = line(2, 4.7, 9), d = line(2, 9.5, 12);
  assert.equal(floorLeft([a], a, 1, none), 2, 'one line, and nothing lined up behind it');
  assert.equal(floorLeft([a, b], a, 1, none), 4, 'their next line is still theirs');
  assert.ok(Math.abs(floorLeft([a, b, c, d], a, 1, none) - 3.7) < 1e-9, 'somebody comes in over the last word of it');
  assert.ok(Math.abs(floorLeft([a, b, c, d], b, 4, none) - 0.7) < 1e-9);
  assert.equal(floorLeft([a, b, c, d], c, 5, none), 7, 'a pause between two comments of the same person isn\'t the end of it');
  assert.ok(Math.abs(floorLeft([a, b, c, d], a, 1, (x) => (x === c ? 1.05 : 0)) - 2.65) < 1e-9, 'they get up to say it: the picture is on them before the first word');
  assert.ok(floorLeft([a, b, c, d], b, 4.9, none) < 0, 'talked over, they don\'t have it any more');
});
